use base64::Engine;
use rustls::RootCertStore;
use rustls_pki_types::{CertificateDer, ServerName};
use serde_json::{Map, Value};
use std::fs;
use std::sync::Arc;
use std::time::Duration;
use tokio::io::{AsyncRead, AsyncReadExt, AsyncWrite, AsyncWriteExt};
use tokio::net::TcpStream;
use tokio::time::timeout;
use tokio_rustls::TlsConnector;
use uuid::Uuid;

use crate::fleet::RouterConfig;
use crate::sanitizer::sanitize_text;

const IO_TIMEOUT: Duration = Duration::from_secs(8);

trait ApiStream: AsyncRead + AsyncWrite + Unpin + Send {}
impl<T: AsyncRead + AsyncWrite + Unpin + Send> ApiStream for T {}

pub fn encode_word_length(len: usize) -> Vec<u8> {
    if len < 0x80 {
        vec![len as u8]
    } else if len < 0x4000 {
        let v = (len as u16) | 0x8000;
        v.to_be_bytes().to_vec()
    } else if len < 0x20_0000 {
        let v = (len as u32) | 0xC0_0000;
        vec![((v >> 16) & 0xFF) as u8, ((v >> 8) & 0xFF) as u8, (v & 0xFF) as u8]
    } else if len < 0x1000_0000 {
        let v = (len as u32) | 0xE000_0000;
        v.to_be_bytes().to_vec()
    } else {
        let mut out = vec![0xF0];
        out.extend_from_slice(&(len as u32).to_be_bytes());
        out
    }
}

async fn write_sentence<S: AsyncWrite + Unpin>(stream: &mut S, words: &[&str]) -> Result<(), String> {
    let mut buf = Vec::with_capacity(128);
    for w in words {
        if w.contains('\0') {
            return Err("Binary API word cannot contain NUL byte".to_string());
        }
        let bytes = w.as_bytes();
        buf.extend_from_slice(&encode_word_length(bytes.len()));
        buf.extend_from_slice(bytes);
    }
    buf.push(0);
    timeout(IO_TIMEOUT, stream.write_all(&buf))
        .await
        .map_err(|_| "RouterOS Binary API write timed out".to_string())?
        .map_err(|e| format!("Binary API write error: {e}"))?;
    timeout(IO_TIMEOUT, stream.flush())
        .await
        .map_err(|_| "RouterOS Binary API flush timed out".to_string())?
        .map_err(|e| format!("Binary API flush error: {e}"))?;
    Ok(())
}

async fn read_length<S: AsyncRead + Unpin>(stream: &mut S) -> Result<usize, String> {
    let mut b0 = [0u8; 1];
    timeout(IO_TIMEOUT, stream.read_exact(&mut b0))
        .await
        .map_err(|_| "RouterOS Binary API read timed out".to_string())?
        .map_err(|e| format!("Binary API read error: {e}"))?;
    let c0 = b0[0];
    if (c0 & 0x80) == 0 {
        return Ok(c0 as usize);
    }
    if (c0 & 0xC0) == 0x80 {
        let mut b1 = [0u8; 1];
        timeout(IO_TIMEOUT, stream.read_exact(&mut b1))
            .await
            .map_err(|_| "RouterOS Binary API read timed out".to_string())?
            .map_err(|e| format!("Binary API read error: {e}"))?;
        return Ok((((c0 & !0xC0) as usize) << 8) + b1[0] as usize);
    }
    if (c0 & 0xE0) == 0xC0 {
        let mut rest = [0u8; 2];
        timeout(IO_TIMEOUT, stream.read_exact(&mut rest))
            .await
            .map_err(|_| "RouterOS Binary API read timed out".to_string())?
            .map_err(|e| format!("Binary API read error: {e}"))?;
        return Ok((((c0 & !0xE0) as usize) << 16) + ((rest[0] as usize) << 8) + rest[1] as usize);
    }
    if (c0 & 0xF0) == 0xE0 {
        let mut rest = [0u8; 3];
        timeout(IO_TIMEOUT, stream.read_exact(&mut rest))
            .await
            .map_err(|_| "RouterOS Binary API read timed out".to_string())?
            .map_err(|e| format!("Binary API read error: {e}"))?;
        return Ok((((c0 & !0xF0) as usize) << 24)
            + ((rest[0] as usize) << 16)
            + ((rest[1] as usize) << 8)
            + rest[2] as usize);
    }
    let mut rest = [0u8; 4];
    timeout(IO_TIMEOUT, stream.read_exact(&mut rest))
        .await
        .map_err(|_| "RouterOS Binary API read timed out".to_string())?
        .map_err(|e| format!("Binary API read error: {e}"))?;
    Ok(u32::from_be_bytes(rest) as usize)
}

async fn read_sentence<S: AsyncRead + Unpin>(stream: &mut S) -> Result<Vec<String>, String> {
    let mut words = Vec::new();
    loop {
        let len = read_length(stream).await?;
        if len == 0 {
            break;
        }
        if len > 16 * 1024 * 1024 {
            return Err("Binary API frame exceeded 16 MiB safety limit".to_string());
        }
        let mut data = vec![0u8; len];
        timeout(IO_TIMEOUT, stream.read_exact(&mut data))
            .await
            .map_err(|_| "RouterOS Binary API payload read timed out".to_string())?
            .map_err(|e| format!("Binary API payload read error: {e}"))?;
        words.push(String::from_utf8_lossy(&data).into_owned());
    }
    Ok(words)
}

fn parse_sentence_attributes(words: &[String]) -> Map<String, Value> {
    let mut map = Map::new();
    for w in words {
        if let Some(rest) = w.strip_prefix('=')
            && let Some(eq_idx) = rest.find('=')
        {
            let key = &rest[..eq_idx];
            let val = &rest[eq_idx + 1..];
            map.insert(key.to_string(), Value::String(val.to_string()));
        }
    }
    map
}

async fn run_command_on_stream<S: AsyncRead + AsyncWrite + Unpin>(
    stream: &mut S,
    words: &[String],
) -> Result<Vec<Value>, String> {
    let refs: Vec<&str> = words.iter().map(String::as_str).collect();
    write_sentence(stream, &refs).await?;

    let mut rows = Vec::new();
    let mut last_trap: Option<String> = None;

    loop {
        let sentence = read_sentence(stream).await?;
        if sentence.is_empty() {
            continue;
        }
        match sentence[0].as_str() {
            "!re" => {
                rows.push(Value::Object(parse_sentence_attributes(&sentence[1..])));
            }
            "!empty" => {
                // Benign RouterOS v7 empty indicator
                return Ok(Vec::new());
            }
            "!done" => {
                if let Some(err) = last_trap {
                    return Err(err);
                }
                if rows.is_empty() {
                    let tail = parse_sentence_attributes(&sentence[1..]);
                    if !tail.is_empty() {
                        rows.push(Value::Object(tail));
                    }
                }
                return Ok(rows);
            }
            "!trap" => {
                let attrs = parse_sentence_attributes(&sentence[1..]);
                let msg = attrs
                    .get("message")
                    .and_then(|v| v.as_str())
                    .unwrap_or("RouterOS API trap error");
                last_trap = Some(sanitize_text(&format!("RouterOS Binary API Error: {msg}")));
            }
            "!fatal" => {
                let reason = sentence.get(1).map(String::as_str).unwrap_or("Fatal disconnect");
                return Err(sanitize_text(&format!("RouterOS Binary API Fatal: {reason}")));
            }
            _ => {}
        }
    }
}

fn load_pem_certs(pem: &str) -> Result<Vec<CertificateDer<'static>>, String> {
    let mut certs = Vec::new();
    let mut collecting = false;
    let mut current = String::new();
    for line in pem.lines() {
        let trimmed = line.trim();
        if trimmed == "-----BEGIN CERTIFICATE-----" {
            collecting = true;
            current.clear();
        } else if trimmed == "-----END CERTIFICATE-----" {
            collecting = false;
            let der = base64::engine::general_purpose::STANDARD
                .decode(current.as_bytes())
                .map_err(|e| format!("Invalid CA base64 certificate block: {e}"))?;
            certs.push(CertificateDer::from(der));
        } else if collecting {
            current.push_str(trimmed);
        }
    }
    if certs.is_empty() {
        return Err("No PEM certificates found in CA file".to_string());
    }
    Ok(certs)
}

async fn connect_and_login(config: &RouterConfig) -> Result<Box<dyn ApiStream>, String> {
    let port = if config.use_ssl {
        config.api_ssl_port
    } else {
        config.api_port
    };
    let addr = format!("{}:{port}", config.host);
    let tcp = timeout(IO_TIMEOUT, TcpStream::connect(&addr))
        .await
        .map_err(|_| format!("Connection timed out to {addr} (Binary API)"))?
        .map_err(|e| sanitize_text(&format!("Connection failed to {addr}: {e}")))?;

    let mut stream: Box<dyn ApiStream> = if config.use_ssl {
        let mut root_store = RootCertStore::empty();
        root_store.extend(webpki_roots::TLS_SERVER_ROOTS.iter().cloned());
        if let Some(ca_path) = &config.ca_file
            && !ca_path.trim().is_empty()
        {
            let pem = fs::read_to_string(ca_path).map_err(|e| format!("Failed reading CA file: {e}"))?;
            for cert in load_pem_certs(&pem)? {
                root_store.add(cert).map_err(|e| format!("Invalid CA certificate: {e}"))?;
            }
        }
        let tls_cfg = rustls::ClientConfig::builder()
            .with_root_certificates(root_store)
            .with_no_client_auth();
        let connector = TlsConnector::from(Arc::new(tls_cfg));
        let server_name = ServerName::try_from(config.host.clone())
            .map_err(|_| format!("Invalid TLS host name for API-SSL: {}", config.host))?;
        let tls_stream = timeout(IO_TIMEOUT, connector.connect(server_name, tcp))
            .await
            .map_err(|_| format!("TLS handshake timed out to {addr}"))?
            .map_err(|e| sanitize_text(&format!("Binary API TLS failed: {e}")))?;
        Box::new(tls_stream)
    } else {
        Box::new(tcp)
    };

    let login_cmd = vec![
        "/login".to_string(),
        format!("=name={}", config.user),
        format!("=password={}", config.password),
    ];
    run_command_on_stream(&mut stream, &login_cmd).await?;
    Ok(stream)
}

pub async fn exec_binary_words(config: &RouterConfig, words: &[String]) -> Result<Vec<Value>, String> {
    let mut stream = connect_and_login(config).await?;
    run_command_on_stream(&mut stream, words).await
}

pub async fn exec_binary_script(config: &RouterConfig, script: &str) -> Result<Value, String> {
    let mut stream = connect_and_login(config).await?;
    let temp_name = format!("mtik_tmp_{}", Uuid::new_v4().simple());
    run_command_on_stream(
        &mut stream,
        &[
            "/system/script/add".to_string(),
            format!("=name={temp_name}"),
            format!("=source={script}"),
        ],
    )
    .await?;

    let run_res = run_command_on_stream(
        &mut stream,
        &["/system/script/run".to_string(), format!("=numbers={temp_name}")],
    )
    .await;
    let _ = run_command_on_stream(
        &mut stream,
        &["/system/script/remove".to_string(), format!("=numbers={temp_name}")],
    )
    .await;

    let rows = run_res?;
    Ok(Value::Array(rows))
}
