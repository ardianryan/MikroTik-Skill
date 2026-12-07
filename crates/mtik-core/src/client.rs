use reqwest::{Client, Method};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::BTreeMap;
use std::fs;
use std::time::Duration;

use crate::binary_api::{exec_binary_script, exec_binary_words};
use crate::fleet::RouterConfig;
use crate::sanitizer::{sanitize_json, sanitize_text};
use crate::validation::{validate_address, validate_menu_path, validate_name, validate_row_id};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ConnectionStatus {
    pub successful: bool,
    pub host: String,
    pub port: u16,
    pub transport: String,
    pub router_os_version: String,
    pub board_model: String,
    pub uptime: String,
    pub cpu_load: u64,
    pub free_memory: u64,
    pub total_memory: u64,
    pub latency_ms: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

pub struct RouterClient {
    config: RouterConfig,
    http: Client,
}

impl RouterClient {
    pub fn new(config: RouterConfig) -> Result<Self, String> {
        let mut builder = Client::builder()
            .timeout(Duration::from_secs(7))
            .redirect(reqwest::redirect::Policy::none());

        if config.use_ssl
            && let Some(ca_path) = &config.ca_file
            && !ca_path.trim().is_empty()
        {
            let pem = fs::read(ca_path).map_err(|e| format!("Failed reading CA file: {e}"))?;
            let cert = reqwest::Certificate::from_pem(&pem).map_err(|e| format!("Invalid CA PEM: {e}"))?;
            builder = builder.add_root_certificate(cert);
        }

        let http = builder.build().map_err(|e| format!("HTTP client build error: {e}"))?;
        Ok(Self { config, http })
    }

    fn base_url(&self) -> String {
        let proto = if self.config.use_ssl { "https" } else { "http" };
        format!("{proto}://{}:{}/rest", self.config.host, self.config.rest_port)
    }

    pub async fn request(&self, method: Method, endpoint: &str, body: Option<Value>) -> Result<Value, String> {
        let clean = if endpoint.starts_with('/') {
            endpoint.to_string()
        } else {
            format!("/{endpoint}")
        };
        if clean.contains("..") {
            return Err("Invalid endpoint path".to_string());
        }
        let url = format!("{}{}", self.base_url(), clean);
        let mut req = self
            .http
            .request(method, &url)
            .basic_auth(&self.config.user, Some(&self.config.password))
            .header("Content-Type", "application/json");
        if let Some(payload) = body {
            req = req.json(&payload);
        }
        let resp = req
            .send()
            .await
            .map_err(|e| sanitize_text(&format!("Connection failed: {e}")))?;
        let status = resp.status();
        let text = resp.text().await.unwrap_or_default();
        if !status.is_success() {
            if status.as_u16() == 401 {
                return Err("401 Unauthorized: Invalid username or password".to_string());
            }
            return Err(sanitize_text(&format!("RouterOS REST Error ({}): {text}", status.as_u16())));
        }
        if text.trim().is_empty() {
            return Ok(Value::Null);
        }
        serde_json::from_str(&text).map_err(|_| "Invalid JSON response from router".to_string())
    }

    fn active_transport(&self) -> (&'static str, u16) {
        if self.config.prefer_binary {
            if self.config.use_ssl {
                ("api-ssl", self.config.api_ssl_port)
            } else {
                ("binary-api", self.config.api_port)
            }
        } else {
            ("rest", self.config.rest_port)
        }
    }

    pub async fn get_array(&self, endpoint: &str) -> Result<Vec<Value>, String> {
        let clean = if endpoint.starts_with('/') {
            endpoint.to_string()
        } else {
            format!("/{endpoint}")
        };
        if clean.contains("..") {
            return Err("Invalid endpoint path".to_string());
        }
        if self.config.prefer_binary {
            let cmd = if clean.ends_with("/print") {
                clean
            } else {
                format!("{clean}/print")
            };
            return exec_binary_words(&self.config, &[cmd]).await;
        }
        match self.request(Method::GET, &clean, None).await? {
            Value::Array(items) => Ok(items),
            Value::Object(map) => Ok(vec![Value::Object(map)]),
            _ => Ok(Vec::new()),
        }
    }

    pub async fn get_object(&self, endpoint: &str) -> Result<Value, String> {
        let mut items = self.get_array(endpoint).await?;
        Ok(items.pop().unwrap_or(Value::Object(Default::default())))
    }

    pub async fn test_connection(&self) -> ConnectionStatus {
        let started = std::time::Instant::now();
        let (transport_label, port) = self.active_transport();
        match self.get_object("/system/resource").await {
            Ok(res) => {
                let latency_ms = started.elapsed().as_millis() as u64;
                let str_field = |k: &str| {
                    res.get(k)
                        .and_then(|v| v.as_str())
                        .unwrap_or("")
                        .to_string()
                };
                let num_field = |k: &str| -> u64 {
                    res.get(k)
                        .and_then(|v| v.as_u64().or_else(|| v.as_str().and_then(|s| s.parse().ok())))
                        .unwrap_or(0)
                };
                ConnectionStatus {
                    successful: true,
                    host: self.config.host.clone(),
                    port,
                    transport: transport_label.to_string(),
                    router_os_version: {
                        let v = str_field("version");
                        if v.is_empty() { "v7.x".to_string() } else { v }
                    },
                    board_model: {
                        let bn = str_field("board-name");
                        let b = if !bn.is_empty() { bn } else { str_field("board") };
                        let p = str_field("platform");
                        if !b.is_empty() { b } else if !p.is_empty() { p } else { "MikroTik".to_string() }
                    },
                    uptime: str_field("uptime"),
                    cpu_load: num_field("cpu-load"),
                    free_memory: num_field("free-memory"),
                    total_memory: num_field("total-memory"),
                    latency_ms,
                    error: None,
                }
            }
            Err(err) => ConnectionStatus {
                successful: false,
                host: self.config.host.clone(),
                port,
                transport: transport_label.to_string(),
                router_os_version: String::new(),
                board_model: String::new(),
                uptime: String::new(),
                cpu_load: 0,
                free_memory: 0,
                total_memory: 0,
                latency_ms: started.elapsed().as_millis() as u64,
                error: Some(err),
            },
        }
    }

    pub async fn list_menu(&self, menu_path: &str) -> Result<Vec<Value>, String> {
        let clean = validate_menu_path(menu_path)?;
        let rows = self.get_array(&clean).await?;
        Ok(rows.iter().map(sanitize_json).collect())
    }

    pub async fn add_menu_record(&self, menu_path: &str, payload: &BTreeMap<String, String>) -> Result<Value, String> {
        let clean = validate_menu_path(menu_path)?;
        let mut body = serde_json::Map::new();
        let mut words = vec![format!("{clean}/add")];
        for (k, v) in payload {
            validate_name(k)?;
            if !v.is_empty() {
                body.insert(k.clone(), Value::String(v.clone()));
                words.push(format!("={k}={v}"));
            }
        }
        if self.config.prefer_binary {
            return Ok(Value::Array(exec_binary_words(&self.config, &words).await?));
        }
        self.request(Method::PUT, &clean, Some(Value::Object(body))).await
    }

    pub async fn set_menu_record(&self, menu_path: &str, id: &str, patch: &BTreeMap<String, String>) -> Result<Value, String> {
        let clean = validate_menu_path(menu_path)?;
        let clean_id = validate_row_id(id)?;
        let mut body = serde_json::Map::new();
        let mut words = vec![format!("{clean}/set"), format!("=numbers={clean_id}")];
        for (k, v) in patch {
            validate_name(k)?;
            body.insert(k.clone(), Value::String(v.clone()));
            words.push(format!("={k}={v}"));
        }
        if self.config.prefer_binary {
            return Ok(Value::Array(exec_binary_words(&self.config, &words).await?));
        }
        self.request(Method::PATCH, &format!("{clean}/{clean_id}"), Some(Value::Object(body)))
            .await
    }

    pub async fn remove_menu_record(&self, menu_path: &str, id: &str) -> Result<Value, String> {
        let clean = validate_menu_path(menu_path)?;
        let clean_id = validate_row_id(id)?;
        if self.config.prefer_binary {
            return Ok(Value::Array(
                exec_binary_words(&self.config, &[format!("{clean}/remove"), format!("=numbers={clean_id}")])
                    .await?,
            ));
        }
        self.request(Method::DELETE, &format!("{clean}/{clean_id}"), None).await
    }

    pub async fn execute_script(&self, script: &str) -> Result<Value, String> {
        if script.trim().is_empty() || script.len() > 128 * 1024 {
            return Err("Script must be 1..131072 bytes".to_string());
        }
        if self.config.prefer_binary {
            return exec_binary_script(&self.config, script).await;
        }
        self.request(Method::POST, "/execute", Some(json!({ "script": script })))
            .await
    }

    pub async fn run_ping(&self, target: &str, count: u8) -> Result<Vec<Value>, String> {
        let clean = if validate_address(target).is_ok() {
            target.to_string()
        } else {
            validate_name(target)?
        };
        let bounded = count.clamp(1, 10);
        if self.config.prefer_binary {
            let rows = exec_binary_words(
                &self.config,
                &["/ping".to_string(), format!("=address={clean}"), format!("=count={bounded}")],
            )
            .await?;
            return Ok(rows.iter().map(sanitize_json).collect());
        }
        match self
            .request(Method::POST, "/ping", Some(json!({ "address": clean, "count": bounded })))
            .await?
        {
            Value::Array(arr) => Ok(arr.iter().map(sanitize_json).collect()),
            other => Ok(vec![sanitize_json(&other)]),
        }
    }

    pub async fn run_torch(&self, iface: &str) -> Result<Vec<Value>, String> {
        let clean = validate_name(iface)?;
        if self.config.prefer_binary {
            let rows = exec_binary_words(
                &self.config,
                &[
                    "/tool/torch".to_string(),
                    format!("=interface={clean}"),
                    "=duration=2s".to_string(),
                ],
            )
            .await?;
            return Ok(rows.iter().map(sanitize_json).collect());
        }
        match self
            .request(
                Method::POST,
                "/tool/torch",
                Some(json!({ "interface": clean, "duration": "2s" })),
            )
            .await?
        {
            Value::Array(arr) => Ok(arr.iter().map(sanitize_json).collect()),
            other => Ok(vec![sanitize_json(&other)]),
        }
    }

    pub async fn monitor_interface_traffic(&self, iface: &str) -> Result<Value, String> {
        let clean = validate_name(iface)?;
        if self.config.prefer_binary {
            let mut rows = exec_binary_words(
                &self.config,
                &[
                    "/interface/monitor-traffic".to_string(),
                    format!("=interface={clean}"),
                    "=once=".to_string(),
                ],
            )
            .await?;
            return Ok(rows.pop().unwrap_or(json!({ "name": clean })));
        }
        match self
            .request(
                Method::POST,
                "/interface/monitor-traffic",
                Some(json!({ "interface": clean, "once": true })),
            )
            .await?
        {
            Value::Array(mut arr) => Ok(arr.pop().unwrap_or(json!({ "name": clean }))),
            other => Ok(other),
        }
    }

    pub async fn export_compact(&self) -> Result<Value, String> {
        if self.config.prefer_binary {
            return Ok(Value::Array(
                exec_binary_words(&self.config, &["/export".to_string(), "=compact=".to_string()]).await?,
            ));
        }
        self.request(Method::POST, "/export", Some(json!({ "compact": "" })))
            .await
    }

    pub async fn get_clock(&self) -> Result<(String, String), String> {
        let clock = self.get_object("/system/clock").await?;
        let date = clock.get("date").and_then(|v| v.as_str()).unwrap_or("").to_string();
        let time = clock.get("time").and_then(|v| v.as_str()).unwrap_or("").to_string();
        Ok((date, time))
    }

    pub async fn add_scheduler(&self, name: &str, interval: &str, on_event: &str, start_date: &str, start_time: &str) -> Result<Value, String> {
        if self.config.prefer_binary {
            return Ok(Value::Array(
                exec_binary_words(
                    &self.config,
                    &[
                        "/system/scheduler/add".to_string(),
                        format!("=name={name}"),
                        format!("=interval={interval}"),
                        format!("=on-event={on_event}"),
                        format!("=start-date={start_date}"),
                        format!("=start-time={start_time}"),
                    ],
                )
                .await?,
            ));
        }
        self.request(
            Method::PUT,
            "/system/scheduler",
            Some(json!({
                "name": name,
                "interval": interval,
                "on-event": on_event,
                "start-date": start_date,
                "start-time": start_time,
            })),
        )
        .await
    }

    pub async fn remove_scheduler(&self, id: &str) -> Result<Value, String> {
        if self.config.prefer_binary {
            return Ok(Value::Array(
                exec_binary_words(
                    &self.config,
                    &["/system/scheduler/remove".to_string(), format!("=numbers={id}")],
                )
                .await?,
            ));
        }
        self.request(Method::DELETE, &format!("/system/scheduler/{id}"), None)
            .await
    }
}
