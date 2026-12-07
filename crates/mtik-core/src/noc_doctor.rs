use chrono::Utc;
use regex::Regex;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::BTreeMap;
use std::net::IpAddr;

use crate::client::RouterClient;
use crate::sanitizer::sanitize_text;
use crate::validation::validate_name;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NocAutoFix {
    pub title: String,
    pub command: String,
    pub rollback: String,
    pub risk: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NocFinding {
    pub id: String,
    pub category: String,
    pub severity: String,
    pub title: String,
    pub plain_impact: String,
    pub technical_detail: String,
    pub recommendation: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub auto_fix: Option<NocAutoFix>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NocSummary {
    pub board_model: String,
    pub version: String,
    pub uptime: String,
    pub cpu_load: u64,
    pub memory_used_percent: u64,
    pub max_temp_c: Option<f64>,
    pub active_interfaces: usize,
    pub total_interfaces: usize,
    pub netwatch_down: usize,
    pub wg_peers_total: usize,
    pub wg_peers_stale: usize,
    pub containers_running: usize,
    pub containers_stopped: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NocErrorLog {
    pub time: String,
    pub topics: String,
    pub message: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NocReport {
    pub timestamp: String,
    pub overall_health: String,
    pub summary: NocSummary,
    pub findings: Vec<NocFinding>,
    pub recent_errors: Vec<NocErrorLog>,
}

fn is_true(v: Option<&Value>) -> bool {
    match v {
        Some(Value::Bool(b)) => *b,
        Some(Value::String(s)) => s == "true" || s == "yes",
        _ => false,
    }
}

fn num_val(v: Option<&Value>) -> f64 {
    match v {
        Some(Value::Number(n)) => n.as_f64().unwrap_or(0.0),
        Some(Value::String(s)) => s.parse::<f64>().unwrap_or(0.0),
        _ => 0.0,
    }
}

fn str_val(v: Option<&Value>) -> &str {
    v.and_then(|x| x.as_str()).unwrap_or("")
}

pub fn parse_duration_seconds(raw: &str) -> Option<u64> {
    let trimmed = raw.trim().to_ascii_lowercase();
    if trimmed.is_empty() || trimmed == "never" {
        return None;
    }
    let re = Regex::new(r"([0-9]+)\s*(w|d|h|m|s)").ok()?;
    let mut total = 0u64;
    let mut matched = false;
    for cap in re.captures_iter(&trimmed) {
        matched = true;
        let amount = cap[1].parse::<u64>().unwrap_or(0);
        match &cap[2] {
            "w" => total += amount * 7 * 86400,
            "d" => total += amount * 86400,
            "h" => total += amount * 3600,
            "m" => total += amount * 60,
            "s" => total += amount,
            _ => {}
        }
    }
    if matched { Some(total) } else { None }
}

pub async fn run_noc_diagnose(client: &RouterClient) -> Result<NocReport, String> {
    let resource = client.get_object("/system/resource").await?;
    let health = client.get_array("/system/health").await.unwrap_or_default();
    let interfaces = client.get_array("/interface").await.unwrap_or_default();
    let routes = client.get_array("/ip/route").await.unwrap_or_default();
    let netwatch = client.get_array("/tool/netwatch").await.unwrap_or_default();
    let wg_peers = client.get_array("/interface/wireguard/peers").await.unwrap_or_default();
    let containers = client.get_array("/container").await.unwrap_or_default();
    let certs = client.get_array("/certificate").await.unwrap_or_default();
    let files = client.get_array("/file").await.unwrap_or_default();
    let logs = client.get_array("/log").await.unwrap_or_default();
    let filters = client.get_array("/ip/firewall/filter").await.unwrap_or_default();
    let mangle = client.get_array("/ip/firewall/mangle").await.unwrap_or_default();
    let queues = client.get_array("/queue/simple").await.unwrap_or_default();
    let poe = client.get_array("/interface/ethernet/poe").await.unwrap_or_default();
    let dns = client.get_object("/ip/dns").await.unwrap_or_default();

    let mut findings: Vec<NocFinding> = Vec::new();
    let mut recent_errors = Vec::new();

    let cpu_load = num_val(resource.get("cpu-load")) as u64;
    let total_mem = num_val(resource.get("total-memory"));
    let free_mem = num_val(resource.get("free-memory"));
    let mem_used_pct = if total_mem > 0.0 {
        (((total_mem - free_mem) / total_mem) * 100.0).round() as u64
    } else {
        0
    };

    if cpu_load >= 85 {
        findings.push(NocFinding {
            id: String::new(),
            category: "HARDWARE".into(),
            severity: if cpu_load >= 92 { "CRITICAL" } else { "WARN" }.into(),
            title: format!("High CPU Load ({cpu_load}%)"),
            plain_impact: "Router CPU is overloaded; clients may experience packet loss or sluggish Winbox/API.".into(),
            technical_detail: format!("Reported cpu-load={cpu_load}%."),
            recommendation: "Check FastTrack, queue complexity, and `/tool profile`.".into(),
            auto_fix: None,
        });
    }

    let mut max_temp: Option<f64> = None;
    for sensor in &health {
        let name = str_val(sensor.get("name")).to_ascii_lowercase();
        let s_type = str_val(sensor.get("type")).to_ascii_lowercase();
        let temp = if sensor.get("temperature").is_some() {
            num_val(sensor.get("temperature"))
        } else if s_type == "c" || name.contains("temp") {
            num_val(sensor.get("value"))
        } else {
            0.0
        };
        if temp > 0.0 {
            max_temp = Some(max_temp.map_or(temp, |m| m.max(temp)));
            if temp >= 70.0 {
                findings.push(NocFinding {
                    id: String::new(),
                    category: "HARDWARE".into(),
                    severity: if temp >= 82.0 { "CRITICAL" } else { "WARN" }.into(),
                    title: format!("Elevated Temperature [{name}]: {temp:.1}°C"),
                    plain_impact: "Hardware is running hot and risks thermal throttling or SFP dropouts.".into(),
                    technical_detail: format!("Health sensor '{name}' = {temp:.1}°C."),
                    recommendation: "Verify airflow, fans, and SFP module cooling.".into(),
                    auto_fix: None,
                });
            }
        }
    }

    if files.iter().any(|f| str_val(f.get("name")).to_ascii_lowercase().contains("autosupout.rif")) {
        findings.push(NocFinding {
            id: String::new(),
            category: "CRASH_LOG".into(),
            severity: "CRITICAL".into(),
            title: "Crash Dump Found (autosupout.rif)".into(),
            plain_impact: "Router previously suffered a kernel panic or forced crash.".into(),
            technical_detail: "autosupout.rif present in /file.".into(),
            recommendation: "Download autosupout.rif, inspect power/thermal stability, and upgrade RouterOS.".into(),
            auto_fix: None,
        });
    }

    let mut brute_ips: BTreeMap<String, usize> = BTreeMap::new();
    let mut reboot_count = 0usize;
    let mut rogue_dhcp = 0usize;
    let ip_re = Regex::new(r"\bfrom\s+([0-9a-fA-F:.]+)").ok();

    for entry in logs.iter().rev().take(250).rev() {
        let topics = str_val(entry.get("topics")).to_ascii_lowercase();
        let msg = str_val(entry.get("message"));
        let msg_lower = msg.to_ascii_lowercase();
        if topics.contains("error") || topics.contains("critical") || topics.contains("warning") {
            recent_errors.push(NocErrorLog {
                time: str_val(entry.get("time")).to_string(),
                topics: str_val(entry.get("topics")).to_string(),
                message: sanitize_text(msg),
            });
        }
        if msg_lower.contains("rebooted without proper shutdown") || msg_lower.contains("watchdog") {
            reboot_count += 1;
        }
        if msg_lower.contains("login failure")
            && let Some(re) = &ip_re
            && let Some(cap) = re.captures(msg)
            && cap[1].parse::<IpAddr>().is_ok()
        {
            *brute_ips.entry(cap[1].to_string()).or_insert(0) += 1;
        }
        if msg_lower.contains("dhcp alert") || msg_lower.contains("rogue") {
            rogue_dhcp += 1;
        }
    }

    if reboot_count > 0 {
        findings.push(NocFinding {
            id: String::new(),
            category: "CRASH_LOG".into(),
            severity: "CRITICAL".into(),
            title: format!("Unexpected / Watchdog Reboot ({reboot_count}x)"),
            plain_impact: "Router restarted unexpectedly, interrupting all active sessions.".into(),
            technical_detail: "Log contains watchdog/improper-shutdown event.".into(),
            recommendation: "Check PSU stability, thermal sensors, and crash dumps.".into(),
            auto_fix: None,
        });
    }

    if let Some((top_ip, count)) = brute_ips.iter().max_by_key(|(_, c)| *c)
        && *count >= 3
    {
        findings.push(NocFinding {
            id: String::new(),
            category: "SECURITY_LOG".into(),
            severity: "HIGH".into(),
            title: format!("Brute-Force Login Attempts from {top_ip} ({count}x)"),
            plain_impact: "Unauthorized host is hammering router login ports.".into(),
            technical_detail: format!("Detected {count} failed logins from {top_ip}."),
            recommendation: "Block offending IP in input firewall and restrict /ip/service.".into(),
            auto_fix: Some(NocAutoFix {
                title: format!("Drop brute-force IP {top_ip}"),
                command: format!("/ip firewall address-list add list=NOC_BLOCKED address={top_ip} timeout=7d comment=\"NOC auto-block\"; /ip firewall filter add chain=input src-address-list=NOC_BLOCKED action=drop place-before=0 comment=\"Drop NOC_BLOCKED\""),
                rollback: format!("/ip firewall filter remove [find where comment=\"Drop NOC_BLOCKED\"]; /ip firewall address-list remove [find where list=NOC_BLOCKED and address={top_ip}]"),
                risk: "LOW".into(),
            }),
        });
    }

    if rogue_dhcp > 0 {
        findings.push(NocFinding {
            id: String::new(),
            category: "SECURITY_LOG".into(),
            severity: "CRITICAL".into(),
            title: format!("Rogue DHCP Server Detected ({rogue_dhcp}x)"),
            plain_impact: "Unauthorized DHCP server on LAN is giving clients wrong gateways.".into(),
            technical_detail: "DHCP alert detected in router logs.".into(),
            recommendation: "Enable dhcp-snooping=yes + arp-inspection=yes and trust only official uplink.".into(),
            auto_fix: None,
        });
    }

    for iface in &interfaces {
        if is_true(iface.get("disabled")) {
            continue;
        }
        let name = str_val(iface.get("name"));
        let downs = num_val(iface.get("link-downs")) as u64;
        let errs = (num_val(iface.get("rx-error")) + num_val(iface.get("tx-error"))) as u64;
        if downs >= 5 {
            findings.push(NocFinding {
                id: String::new(),
                category: "INTERFACE".into(),
                severity: "WARN".into(),
                title: format!("Interface [{name}] Flapping ({downs} link-downs)"),
                plain_impact: format!("Port {name} keeps disconnecting and reconnecting."),
                technical_detail: format!("link-downs={downs} on {name}."),
                recommendation: "Check cable, SFP optic, or auto-negotiation.".into(),
                auto_fix: None,
            });
        }
        if errs > 0 {
            findings.push(NocFinding {
                id: String::new(),
                category: "INTERFACE".into(),
                severity: "WARN".into(),
                title: format!("Interface [{name}] Packet Errors ({errs})"),
                plain_impact: format!("Corrupted frames on {name} degrade throughput."),
                technical_detail: format!("rx/tx-error={errs} on {name}."),
                recommendation: "Inspect patch cord, SFP module, and duplex.".into(),
                auto_fix: None,
            });
        }
    }

    for p in &poe {
        let status = str_val(p.get("poe-out-status")).to_ascii_lowercase();
        let name = str_val(p.get("name"));
        if status.contains("short") || status.contains("overload") || status.contains("fault") {
            let valid_name = validate_name(name).is_ok();
            findings.push(NocFinding {
                id: String::new(),
                category: "INTERFACE".into(),
                severity: "CRITICAL".into(),
                title: format!("PoE Fault on [{name}]: {status}"),
                plain_impact: format!("Connected AP/camera on {name} lost PoE power."),
                technical_detail: format!("poe-out-status={status}"),
                recommendation: "Check cable or power-cycle PoE port.".into(),
                auto_fix: if valid_name {
                    Some(NocAutoFix {
                        title: format!("Power-cycle PoE port {name}"),
                        command: format!("/interface ethernet poe power-cycle {name}"),
                        rollback: format!("/interface ethernet poe set {name} poe-out=auto-on"),
                        risk: "MEDIUM".into(),
                    })
                } else {
                    None
                },
            });
        }
    }

    let unmarked_ft = filters
        .iter()
        .any(|f| !is_true(f.get("disabled")) && str_val(f.get("action")) == "fasttrack-connection" && str_val(f.get("connection-mark")).is_empty());
    let has_policy = mangle.iter().any(|m| !is_true(m.get("disabled")) && !str_val(m.get("new-routing-mark")).is_empty());
    let has_queues = queues.iter().any(|q| !is_true(q.get("disabled")));
    if unmarked_ft && (has_policy || has_queues) {
        findings.push(NocFinding {
            id: String::new(),
            category: "ROUTING_WAN".into(),
            severity: "HIGH".into(),
            title: "FastTrack Bypasses Policy Routing / CAKE QoS".into(),
            plain_impact: "Multi-WAN PCC or CAKE bandwidth limits are silently bypassed.".into(),
            technical_detail: "fasttrack-connection missing connection-mark=no-mark.".into(),
            recommendation: "Set connection-mark=no-mark on FastTrack rule.".into(),
            auto_fix: Some(NocAutoFix {
                title: "Exempt marked traffic from FastTrack".into(),
                command: "/ip firewall filter set [find action=fasttrack-connection] connection-mark=no-mark".into(),
                rollback: "/ip firewall filter set [find action=fasttrack-connection] !connection-mark".into(),
                risk: "MEDIUM".into(),
            }),
        });
    }

    let default_routes: Vec<&Value> = routes
        .iter()
        .filter(|r| str_val(r.get("dst-address")) == "0.0.0.0/0" && matches!(str_val(r.get("routing-table")), "" | "main"))
        .collect();
    if !default_routes.is_empty() && !default_routes.iter().any(|r| !is_true(r.get("disabled")) && is_true(r.get("active"))) {
        findings.push(NocFinding {
            id: String::new(),
            category: "ROUTING_WAN".into(),
            severity: "CRITICAL".into(),
            title: "No Active Default Gateway Route (0.0.0.0/0)".into(),
            plain_impact: "Internet uplink is down because no default route is reachable.".into(),
            technical_detail: "All main-table 0.0.0.0/0 routes are inactive or disabled.".into(),
            recommendation: "Check WAN physical link, PPPoE, and gateway ping.".into(),
            auto_fix: None,
        });
    }

    let netwatch_down = netwatch
        .iter()
        .filter(|n| !is_true(n.get("disabled")) && str_val(n.get("status")).eq_ignore_ascii_case("down"))
        .count();

    let mut wg_stale = 0usize;
    for peer in &wg_peers {
        if !is_true(peer.get("disabled")) && !str_val(peer.get("endpoint-address")).is_empty() {
            let age = parse_duration_seconds(str_val(peer.get("last-handshake")));
            if age.is_none_or(|s| s > 300) {
                wg_stale += 1;
            }
        }
    }
    if wg_stale > 0 {
        findings.push(NocFinding {
            id: String::new(),
            category: "VPN_WG".into(),
            severity: "WARN".into(),
            title: format!("{wg_stale} WireGuard Peer(s) Offline / Stale"),
            plain_impact: "Site-to-site or remote VPN tunnel has no recent handshake.".into(),
            technical_detail: format!("{wg_stale} active endpoint peer(s) stale > 5m."),
            recommendation: "Verify UDP listen-port firewall rule and peer keys.".into(),
            auto_fix: None,
        });
    }

    let containers_running = containers
        .iter()
        .filter(|c| str_val(c.get("status")).eq_ignore_ascii_case("running"))
        .count();
    let containers_stopped = containers.len().saturating_sub(containers_running);

    if !str_val(dns.get("use-doh-server")).is_empty() && !is_true(dns.get("verify-doh-cert")) {
        findings.push(NocFinding {
            id: String::new(),
            category: "CONTAINER_DNS".into(),
            severity: "WARN".into(),
            title: "DoH TLS Certificate Verification Disabled".into(),
            plain_impact: "Encrypted DNS-over-HTTPS traffic is not validating server identity.".into(),
            technical_detail: "verify-doh-cert=no while use-doh-server is active.".into(),
            recommendation: "Import CA bundle and enable verify-doh-cert=yes.".into(),
            auto_fix: Some(NocAutoFix {
                title: "Enable verify-doh-cert=yes".into(),
                command: "/ip dns set verify-doh-cert=yes".into(),
                rollback: "/ip dns set verify-doh-cert=no".into(),
                risk: "LOW".into(),
            }),
        });
    }

    for cert in &certs {
        if is_true(cert.get("expired")) {
            let name = str_val(cert.get("name"));
            findings.push(NocFinding {
                id: String::new(),
                category: "CERT_DHCP".into(),
                severity: "CRITICAL".into(),
                title: format!("Expired Certificate: {name}"),
                plain_impact: "HTTPS API, WebFig, or VPN TLS sessions using this cert will fail.".into(),
                technical_detail: format!("Certificate '{name}' expired=yes."),
                recommendation: "Renew or re-issue TLS certificate.".into(),
                auto_fix: None,
            });
        }
    }

    if findings.is_empty() {
        findings.push(NocFinding {
            id: "NOC-01".into(),
            category: "HARDWARE".into(),
            severity: "OK".into(),
            title: "All Inspected Subsystems Healthy".into(),
            plain_impact: "No crash dumps, thermal alerts, link flaps, or security log storms detected.".into(),
            technical_detail: "Checked resources, health sensors, interfaces, routes, WireGuard, containers, and logs.".into(),
            recommendation: "Keep periodic sanitized backups.".into(),
            auto_fix: None,
        });
    } else {
        for (idx, item) in findings.iter_mut().enumerate() {
            item.id = format!("NOC-{:02}", idx + 1);
        }
    }

    let overall_health = if findings.iter().any(|f| f.severity == "CRITICAL") {
        "CRITICAL"
    } else if findings.iter().any(|f| f.severity == "HIGH" || f.severity == "WARN") {
        "DEGRADED"
    } else {
        "HEALTHY"
    };

    let active_interfaces = interfaces
        .iter()
        .filter(|i| !is_true(i.get("disabled")) && is_true(i.get("running")))
        .count();

    recent_errors.reverse();
    recent_errors.truncate(15);

    Ok(NocReport {
        timestamp: Utc::now().to_rfc3339(),
        overall_health: overall_health.to_string(),
        summary: NocSummary {
            board_model: str_val(resource.get("board")).to_string(),
            version: str_val(resource.get("version")).to_string(),
            uptime: str_val(resource.get("uptime")).to_string(),
            cpu_load,
            memory_used_percent: mem_used_pct,
            max_temp_c: max_temp,
            active_interfaces,
            total_interfaces: interfaces.len(),
            netwatch_down,
            wg_peers_total: wg_peers.len(),
            wg_peers_stale: wg_stale,
            containers_running,
            containers_stopped,
        },
        findings,
        recent_errors,
    })
}
