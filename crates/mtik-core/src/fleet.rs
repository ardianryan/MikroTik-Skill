use aes_gcm::aead::{Aead, KeyInit};
use aes_gcm::{Aes256Gcm, Nonce};
use chrono::Utc;
use rand::rngs::OsRng;
use rand::RngCore;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::fs;
use std::path::PathBuf;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FleetDevice {
    pub id: String,
    pub name: String,
    pub host: String,
    pub port: u16,
    pub user: String,
    pub password_encrypted: String,
    pub use_ssl: bool,
    pub prefer_binary: bool,
    #[serde(default)]
    pub model: Option<String>,
    #[serde(default)]
    pub tags: Option<Vec<String>>,
    #[serde(default)]
    pub last_seen: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct FleetStore {
    pub active_device: String,
    pub devices: Vec<FleetDevice>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RouterConfig {
    pub host: String,
    pub user: String,
    pub password: String,
    pub rest_port: u16,
    pub use_ssl: bool,
    pub api_port: u16,
    pub api_ssl_port: u16,
    pub prefer_binary: bool,
    pub ca_file: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SafeFleetDeviceView {
    pub id: String,
    pub name: String,
    pub host: String,
    pub port: u16,
    pub user: String,
    pub use_ssl: bool,
    pub prefer_binary: bool,
    pub model: Option<String>,
    pub active: bool,
}

fn fleet_paths() -> Option<(PathBuf, PathBuf)> {
    let home = dirs::home_dir()?;
    let dir = home.join(".mikrotik-skill");
    let file = dir.join("fleet.json");
    Some((dir, file))
}

fn resolve_hostname() -> String {
    if let Ok(out) = std::process::Command::new("hostname").output()
        && out.status.success()
    {
        let s = String::from_utf8_lossy(&out.stdout).trim().to_string();
        if !s.is_empty() {
            return s;
        }
    }
    std::env::var("HOSTNAME")
        .or_else(|_| std::env::var("COMPUTERNAME"))
        .unwrap_or_else(|_| "localhost".to_string())
}

fn derive_key_for_host(host: &str) -> [u8; 32] {
    let user = std::env::var("USER")
        .or_else(|_| std::env::var("USERNAME"))
        .unwrap_or_else(|_| "user".to_string());
    let seed = format!("{host}-{user}-mikrotik-fleet-v1");
    let mut hasher = Sha256::new();
    hasher.update(seed.as_bytes());
    hasher.finalize().into()
}

fn derive_key() -> [u8; 32] {
    static HOST: std::sync::LazyLock<String> = std::sync::LazyLock::new(resolve_hostname);
    derive_key_for_host(&HOST)
}

pub fn encrypt_password(plaintext: &str) -> Result<String, String> {
    if plaintext.is_empty() {
        return Ok(String::new());
    }
    let key = derive_key();
    let cipher = Aes256Gcm::new_from_slice(&key).map_err(|e| format!("Cipher init failed: {e}"))?;
    let mut iv = [0u8; 12];
    OsRng.fill_bytes(&mut iv);
    let nonce = Nonce::from_slice(&iv);
    let ct_with_tag = cipher
        .encrypt(nonce, plaintext.as_bytes())
        .map_err(|e| format!("Encryption failed: {e}"))?;
    if ct_with_tag.len() < 16 {
        return Err("Invalid ciphertext".to_string());
    }
    let split = ct_with_tag.len() - 16;
    let ct_hex = hex::encode(&ct_with_tag[..split]);
    let tag_hex = hex::encode(&ct_with_tag[split..]);
    let iv_hex = hex::encode(iv);
    Ok(format!("{iv_hex}:{tag_hex}:{ct_hex}"))
}

pub fn decrypt_password(ciphertext: &str) -> String {
    if ciphertext.is_empty() {
        return String::new();
    }
    let parts: Vec<&str> = ciphertext.split(':').collect();
    if parts.len() != 3 {
        return ciphertext.to_string();
    }
    let (Ok(iv), Ok(tag), Ok(ct)) = (hex::decode(parts[0]), hex::decode(parts[1]), hex::decode(parts[2])) else {
        return String::new();
    };
    if iv.len() != 12 || tag.len() != 16 {
        return String::new();
    }
    let key = derive_key();
    let Ok(cipher) = Aes256Gcm::new_from_slice(&key) else {
        return String::new();
    };
    let mut payload = ct;
    payload.extend_from_slice(&tag);
    if let Some(plain) = cipher
        .decrypt(Nonce::from_slice(&iv), payload.as_ref())
        .ok()
        .and_then(|bytes| String::from_utf8(bytes).ok())
    {
        return plain;
    }

    // Fallback if encrypted while HOSTNAME env var was unset
    let fallback_key = derive_key_for_host("localhost");
    if let Ok(fallback_cipher) = Aes256Gcm::new_from_slice(&fallback_key)
        && let Some(plain) = fallback_cipher
            .decrypt(Nonce::from_slice(&iv), payload.as_ref())
            .ok()
            .and_then(|bytes| String::from_utf8(bytes).ok())
    {
        return plain;
    }

    String::new()
}

pub fn get_fleet_store() -> FleetStore {
    let Some((_, file)) = fleet_paths() else {
        return FleetStore::default();
    };
    if !file.exists() {
        return FleetStore::default();
    }
    fs::read_to_string(file)
        .ok()
        .and_then(|raw| serde_json::from_str::<FleetStore>(&raw).ok())
        .unwrap_or_default()
}

fn save_fleet_store(store: &FleetStore) -> Result<(), String> {
    let Some((dir, file)) = fleet_paths() else {
        return Err("Home directory unavailable".to_string());
    };
    if !dir.exists() {
        fs::create_dir_all(&dir).map_err(|e| format!("Failed creating fleet dir: {e}"))?;
    }
    let text = serde_json::to_string_pretty(store).map_err(|e| format!("Serialize error: {e}"))?;
    fs::write(&file, text).map_err(|e| format!("Failed writing fleet store: {e}"))?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = fs::set_permissions(&dir, fs::Permissions::from_mode(0o700));
        let _ = fs::set_permissions(&file, fs::Permissions::from_mode(0o600));
    }
    Ok(())
}

pub fn list_safe_fleet_devices() -> Vec<SafeFleetDeviceView> {
    let store = get_fleet_store();
    store
        .devices
        .into_iter()
        .map(|d| SafeFleetDeviceView {
            active: d.name == store.active_device,
            id: d.id,
            name: d.name,
            host: d.host,
            port: d.port,
            user: d.user,
            use_ssl: d.use_ssl,
            prefer_binary: d.prefer_binary,
            model: d.model,
        })
        .collect()
}

#[allow(clippy::too_many_arguments)]
pub fn add_fleet_device(
    name: &str,
    host: &str,
    port: u16,
    user: &str,
    password: &str,
    use_ssl: bool,
    prefer_binary: bool,
    model: Option<String>,
) -> Result<SafeFleetDeviceView, String> {
    let clean_name: String = name
        .trim()
        .to_ascii_lowercase()
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() || c == '_' || c == '-' { c } else { '-' })
        .collect();
    if clean_name.is_empty() {
        return Err("Device name cannot be empty".to_string());
    }
    let clean_host = host.trim();
    if clean_host.is_empty()
        || clean_host.chars().any(|c| c.is_whitespace() || c.is_control() || c == '/' || c == '@')
    {
        return Err("Invalid router host or IP address".to_string());
    }
    let clean_user = user.trim();
    if clean_user.is_empty() || clean_user.chars().any(char::is_control) {
        return Err("Invalid router username".to_string());
    }
    let mut store = get_fleet_store();
    let enc = encrypt_password(password)?;
    let dev = FleetDevice {
        id: format!("dev-{}", Utc::now().timestamp_millis()),
        name: clean_name.clone(),
        host: clean_host.to_string(),
        port: if port == 0 {
            if prefer_binary {
                if use_ssl { 8729 } else { 8728 }
            } else if use_ssl {
                443
            } else {
                80
            }
        } else {
            port
        },
        user: clean_user.to_string(),
        password_encrypted: enc,
        use_ssl,
        prefer_binary,
        model: model.or_else(|| Some("MikroTik Router".to_string())),
        tags: Some(vec!["noc".to_string()]),
        last_seen: Some(Utc::now().to_rfc3339()),
    };

    if let Some(pos) = store.devices.iter().position(|d| d.name == clean_name) {
        store.devices[pos] = dev.clone();
    } else {
        store.devices.push(dev.clone());
    }
    store.active_device = clean_name;
    save_fleet_store(&store)?;

    Ok(SafeFleetDeviceView {
        id: dev.id,
        name: dev.name,
        host: dev.host,
        port: dev.port,
        user: dev.user,
        use_ssl: dev.use_ssl,
        prefer_binary: dev.prefer_binary,
        model: dev.model,
        active: true,
    })
}

pub fn remove_fleet_device(name: &str) -> Result<bool, String> {
    let target = name.trim().to_ascii_lowercase();
    let mut store = get_fleet_store();
    let before = store.devices.len();
    store.devices.retain(|d| d.name != target);
    if store.devices.len() < before {
        if store.active_device == target {
            store.active_device = store.devices.first().map(|d| d.name.clone()).unwrap_or_default();
        }
        save_fleet_store(&store)?;
        return Ok(true);
    }
    Ok(false)
}

pub fn resolve_router_config(name: Option<&str>) -> Result<RouterConfig, String> {
    let store = get_fleet_store();
    let dev = match name {
        Some(n) => store
            .devices
            .iter()
            .find(|d| d.name == n.trim().to_ascii_lowercase())
            .ok_or_else(|| format!("Router '{n}' not found in fleet store"))?,
        None => store
            .devices
            .iter()
            .find(|d| d.name == store.active_device)
            .or_else(|| store.devices.first())
            .ok_or_else(|| "No router configured in fleet store".to_string())?,
    };

    Ok(RouterConfig {
        host: dev.host.clone(),
        user: dev.user.clone(),
        password: decrypt_password(&dev.password_encrypted),
        rest_port: dev.port,
        use_ssl: dev.use_ssl,
        api_port: if dev.prefer_binary && !dev.use_ssl { dev.port } else { 8728 },
        api_ssl_port: if dev.prefer_binary && dev.use_ssl { dev.port } else { 8729 },
        prefer_binary: dev.prefer_binary,
        ca_file: std::env::var("ROUTEROS_CA_FILE").ok(),
    })
}
