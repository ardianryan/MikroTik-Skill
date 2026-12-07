use chrono::Utc;
use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::client::RouterClient;
use crate::sanitizer::sanitize_text;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AuditItem {
    pub id: String,
    pub pillar: String,
    pub title: String,
    pub status: String,
    pub detail: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub recommendation: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub remediation_command: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub remediation_rollback: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AuditReport {
    pub timestamp: String,
    pub router_identity: String,
    pub firmware_version: String,
    pub overall_score: String,
    pub items: Vec<AuditItem>,
}

fn is_true(v: Option<&Value>) -> bool {
    match v {
        Some(Value::Bool(b)) => *b,
        Some(Value::String(s)) => s == "true" || s == "yes",
        _ => false,
    }
}

fn str_val(v: Option<&Value>) -> &str {
    v.and_then(|x| x.as_str()).unwrap_or("")
}

pub async fn run_full_security_audit(client: &RouterClient) -> Result<AuditReport, String> {
    let resource = client.get_object("/system/resource").await?;
    let mut incomplete = false;
    let mut items = Vec::new();

    let dns = match client.get_object("/ip/dns").await {
        Ok(val) => Some(val),
        Err(err) => {
            incomplete = true;
            items.push(AuditItem {
                id: String::new(),
                pillar: "Pillar 1: DNS Protection".into(),
                title: "DNS Settings Read".into(),
                status: "UNKNOWN".into(),
                detail: format!("Failed to read /ip/dns: {}", sanitize_text(&err)),
                recommendation: Some("Verify read permissions and retry the audit.".into()),
                remediation_command: None,
                remediation_rollback: None,
            });
            None
        }
    };
    let services = match client.get_array("/ip/service").await {
        Ok(val) => val,
        Err(err) => {
            incomplete = true;
            items.push(AuditItem {
                id: String::new(),
                pillar: "Pillar 2: Service Hardening".into(),
                title: "Router Services Read".into(),
                status: "UNKNOWN".into(),
                detail: format!("Failed to read /ip/service: {}", sanitize_text(&err)),
                recommendation: Some("Verify read permissions for /ip/service.".into()),
                remediation_command: None,
                remediation_rollback: None,
            });
            Vec::new()
        }
    };
    let filters = match client.get_array("/ip/firewall/filter").await {
        Ok(val) => val,
        Err(err) => {
            incomplete = true;
            items.push(AuditItem {
                id: String::new(),
                pillar: "Pillar 3: Firewall Input Filters".into(),
                title: "Firewall Filter Read".into(),
                status: "UNKNOWN".into(),
                detail: format!("Failed to read /ip/firewall/filter: {}", sanitize_text(&err)),
                recommendation: Some("Verify read permissions for /ip/firewall/filter.".into()),
                remediation_command: None,
                remediation_rollback: None,
            });
            Vec::new()
        }
    };
    let mangle = client.get_array("/ip/firewall/mangle").await.unwrap_or_default();
    let tables = client.get_array("/routing/table").await.unwrap_or_default();
    let ntp = client.get_object("/system/ntp/client").await.unwrap_or_default();
    let bridges = client.get_array("/interface/bridge").await.unwrap_or_default();
    let ipv6_filters = client.get_array("/ipv6/firewall/filter").await.unwrap_or_default();
    let webserver = client.get_object("/ip/service/webserver").await.ok();

    if let Some(dns) = dns.as_ref() {
        if is_true(dns.get("allow-remote-requests")) {
            let drops_dns = filters.iter().any(|f| {
                str_val(f.get("chain")) == "input"
                    && !is_true(f.get("disabled"))
                    && str_val(f.get("action")) == "drop"
                    && str_val(f.get("dst-port")).contains("53")
                    && str_val(f.get("in-interface-list")).eq_ignore_ascii_case("wan")
            });
            if drops_dns {
                items.push(AuditItem {
                    id: String::new(),
                    pillar: "Pillar 1: DNS Protection".into(),
                    title: "DNS Open Resolver".into(),
                    status: "PASS".into(),
                    detail: "Remote DNS queries allowed, and WAN UDP/53 is dropped.".into(),
                    recommendation: None,
                    remediation_command: None,
                    remediation_rollback: None,
                });
            } else {
                items.push(AuditItem {
                    id: String::new(),
                    pillar: "Pillar 1: DNS Protection".into(),
                    title: "DNS Open Resolver".into(),
                    status: "CRITICAL".into(),
                    detail: "allow-remote-requests=yes without a WAN UDP/53 drop rule.".into(),
                    recommendation: Some("Drop incoming UDP port 53 from WAN interfaces.".into()),
                    remediation_command: Some("/ip firewall filter add chain=input in-interface-list=WAN protocol=udp dst-port=53 action=drop comment=\"Drop WAN DNS\"".into()),
                    remediation_rollback: Some("/ip firewall filter remove [find comment=\"Drop WAN DNS\"]".into()),
                });
            }
        } else {
            items.push(AuditItem {
                id: String::new(),
                pillar: "Pillar 1: DNS Protection".into(),
                title: "DNS Open Resolver".into(),
                status: "PASS".into(),
                detail: "Remote DNS requests are disabled.".into(),
                recommendation: None,
                remediation_command: None,
                remediation_rollback: None,
            });
        }
    }

    for srv_name in ["winbox", "api", "api-ssl", "ssh", "www", "www-ssl"] {
        if let Some(srv) = services.iter().find(|s| str_val(s.get("name")) == srv_name && !is_true(s.get("disabled"))) {
            let addr = str_val(srv.get("available-from")).trim();
            let addr = if addr.is_empty() { str_val(srv.get("address")).trim() } else { addr };
            if !addr.is_empty() && addr != "0.0.0.0/0" {
                items.push(AuditItem {
                    id: String::new(),
                    pillar: "Pillar 2: Service Hardening".into(),
                    title: format!("Service [{srv_name}] Access"),
                    status: "PASS".into(),
                    detail: format!("Service '{srv_name}' restricted to {addr}."),
                    recommendation: None,
                    remediation_command: None,
                    remediation_rollback: None,
                });
            } else {
                items.push(AuditItem {
                    id: String::new(),
                    pillar: "Pillar 2: Service Hardening".into(),
                    title: format!("Service [{srv_name}] Exposure"),
                    status: "WARN".into(),
                    detail: format!("Service '{srv_name}' is active with no management subnet restriction."),
                    recommendation: Some(format!("Restrict '{srv_name}' to your management LAN.")),
                    remediation_command: Some(format!("/ip service set {srv_name} address=192.168.88.0/24")),
                    remediation_rollback: Some(format!("/ip service set {srv_name} address=\"\"")),
                });
            }
        }
    }

    if let Some(ws) = webserver
        && is_true(ws.get("rest-plain"))
    {
        items.push(AuditItem {
            id: String::new(),
            pillar: "Pillar 2: Service Hardening".into(),
            title: "REST API Cleartext Transport (rest-plain)".into(),
            status: "WARN".into(),
            detail: "rest-plain=yes exposes HTTP REST credentials.".into(),
            recommendation: Some("Disable cleartext REST transport.".into()),
            remediation_command: Some("/ip service webserver set rest-plain=no".into()),
            remediation_rollback: Some("/ip service webserver set rest-plain=yes".into()),
        });
    }

    for rule in &mangle {
        let mark = str_val(rule.get("new-routing-mark"));
        if !mark.is_empty() {
            let has_table = tables.iter().any(|t| str_val(t.get("name")) == mark && is_true(t.get("fib")));
            items.push(if has_table {
                AuditItem {
                    id: String::new(),
                    pillar: "Pillar 4: Routing FIB Integrity".into(),
                    title: format!("Routing Table '{mark}' FIB"),
                    status: "PASS".into(),
                    detail: format!("Table '{mark}' registered with fib=yes."),
                    recommendation: None,
                    remediation_command: None,
                    remediation_rollback: None,
                }
            } else {
                AuditItem {
                    id: String::new(),
                    pillar: "Pillar 4: Routing FIB Integrity".into(),
                    title: format!("Routing Mark '{mark}' Missing FIB"),
                    status: "CRITICAL".into(),
                    detail: format!("Routing mark '{mark}' lacks fib=yes in /routing/table."),
                    recommendation: Some(format!("Register '{mark}' in /routing/table.")),
                    remediation_command: Some(format!("/routing table add name=\"{mark}\" fib")),
                    remediation_rollback: Some(format!("/routing table remove [find name=\"{mark}\"]")),
                }
            });
        }
    }

    if !is_true(ntp.get("enabled")) {
        items.push(AuditItem {
            id: String::new(),
            pillar: "Pillar 5: Time Synchronization".into(),
            title: "NTP Client Status".into(),
            status: "WARN".into(),
            detail: "NTP client is disabled; clock drift breaks TLS and logs.".into(),
            recommendation: Some("Enable NTP client.".into()),
            remediation_command: Some("/system ntp client set enabled=yes servers=0.pool.ntp.org,1.pool.ntp.org".into()),
            remediation_rollback: Some("/system ntp client set enabled=no".into()),
        });
    }

    if ipv6_filters.is_empty() {
        items.push(AuditItem {
            id: String::new(),
            pillar: "Pillar 8: IPv6 Security".into(),
            title: "IPv6 Firewall Filter Absence".into(),
            status: "WARN".into(),
            detail: "No IPv6 firewall rules configured.".into(),
            recommendation: Some("Add IPv6 input WAN drop rule.".into()),
            remediation_command: Some("/ipv6 firewall filter add chain=input connection-state=established,related action=accept comment=\"Allow Est/Rel IPv6\"; /ipv6 firewall filter add chain=input in-interface-list=!LAN action=drop comment=\"Drop WAN IPv6\"".into()),
            remediation_rollback: Some("/ipv6 firewall filter remove [find comment=\"Drop WAN IPv6\"]; /ipv6 firewall filter remove [find comment=\"Allow Est/Rel IPv6\"]".into()),
        });
    }

    for b in &bridges {
        let name = str_val(b.get("name"));
        if str_val(b.get("protocol-mode")) == "none" {
            items.push(AuditItem {
                id: String::new(),
                pillar: "Pillar 9: Layer 2 Loop Protection".into(),
                title: format!("Bridge [{name}] STP Disabled"),
                status: "CRITICAL".into(),
                detail: format!("Bridge '{name}' has protocol-mode=none."),
                recommendation: Some("Enable RSTP on bridge.".into()),
                remediation_command: Some(format!("/interface bridge set [find name=\"{name}\"] protocol-mode=rstp")),
                remediation_rollback: Some(format!("/interface bridge set [find name=\"{name}\"] protocol-mode=none")),
            });
        }
        if is_true(b.get("dhcp-snooping")) && !is_true(b.get("arp-inspection")) {
            items.push(AuditItem {
                id: String::new(),
                pillar: "Pillar 9: Layer 2 Loop Protection".into(),
                title: format!("Bridge [{name}] Missing DAI"),
                status: "WARN".into(),
                detail: format!("Bridge '{name}' has dhcp-snooping=yes without arp-inspection=yes."),
                recommendation: Some("Enable Dynamic ARP Inspection.".into()),
                remediation_command: Some(format!("/interface bridge set [find name=\"{name}\"] arp-inspection=yes")),
                remediation_rollback: Some(format!("/interface bridge set [find name=\"{name}\"] arp-inspection=no")),
            });
        }
    }

    for (idx, item) in items.iter_mut().enumerate() {
        item.id = format!("F-{:02}", idx + 1);
        item.detail = sanitize_text(&item.detail);
    }

    let overall_score = if items.iter().any(|i| i.status == "CRITICAL") {
        "VULNERABLE"
    } else if incomplete || items.iter().any(|i| i.status == "UNKNOWN") {
        "INCOMPLETE"
    } else if items.iter().any(|i| i.status == "WARN") {
        "NEEDS_ATTENTION"
    } else {
        "SECURE"
    };

    let board = str_val(resource.get("board-name"));
    let router_identity = if board.is_empty() {
        str_val(resource.get("board"))
    } else {
        board
    };

    Ok(AuditReport {
        timestamp: Utc::now().to_rfc3339(),
        router_identity: router_identity.to_string(),
        firmware_version: str_val(resource.get("version")).to_string(),
        overall_score: overall_score.to_string(),
        items,
    })
}
