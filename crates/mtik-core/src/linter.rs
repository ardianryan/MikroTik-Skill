use regex::Regex;
use serde::{Deserialize, Serialize};
use std::collections::HashSet;

use crate::sanitizer::sanitize_text;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "UPPERCASE")]
pub enum LintSeverity {
    Critical,
    High,
    Warn,
    Info,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LintFinding {
    pub id: String,
    pub severity: LintSeverity,
    pub line: usize,
    pub raw_line: String,
    pub rule: String,
    pub message: String,
    pub remediation: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LintSummary {
    pub critical: usize,
    pub high: usize,
    pub warn: usize,
    pub info: usize,
    pub total: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LintResult {
    pub passed: bool,
    pub findings: Vec<LintFinding>,
    pub summary: LintSummary,
}

pub fn lint_script(script: &str) -> Result<LintResult, String> {
    if script.trim().is_empty() || script.len() > 128 * 1024 {
        return Err("Script must be between 1 byte and 128 KiB".to_string());
    }
    let re_user_pw = Regex::new(r#"(?i)/user\s+add\b.*?\bpassword=["']?([^"'\s]+)["']?"#).expect("valid");
    let re_wg_priv = Regex::new(r#"(?i)private-key=["']?([A-Za-z0-9+/=]{44})["']?"#).expect("valid");
    let re_psk = Regex::new(r#"(?i)\b(secret|pre-shared-key|wpa2-pre-shared-key|passphrase)=["']?([^"'\s]+)["']?"#).expect("valid");
    let re_fib_table = Regex::new(r#"(?i)^/routing\s+table\s+add\b.*\bname=["']?([^"'\s]+)["']?.*\bfib\b"#).expect("valid");
    let re_mark_routing = Regex::new(r#"(?i)new-routing-mark=["']?([^"'\s]+)["']?"#).expect("valid");

    let mut findings = Vec::new();
    let mut allow_remote_dns = false;
    let mut allow_remote_line = 0usize;
    let mut drops_wan_dns = false;
    let mut defined_tables = HashSet::new();
    let mut used_marks: Vec<(String, usize, String)> = Vec::new();
    let mut seen_est = false;

    for (idx, raw) in script.lines().enumerate() {
        let line_num = idx + 1;
        let trimmed = raw.trim();
        if trimmed.is_empty() || trimmed.starts_with('#') {
            continue;
        }
        let lower = trimmed.to_ascii_lowercase();

        if let Some(cap) = re_user_pw.captures(trimmed) {
            let pw = &cap[1];
            if !pw.starts_with('$') && pw != "***" && pw != "********" {
                findings.push(LintFinding {
                    id: "LINT-SEC-01".to_string(),
                    severity: LintSeverity::Critical,
                    line: line_num,
                    raw_line: sanitize_text(raw),
                    rule: "Hardcoded Plaintext User Password".to_string(),
                    message: "Hardcoded router administrative password detected in configuration script.".to_string(),
                    remediation: "Remove the hardcoded password and assign credentials via secure vault or interactive prompt.".to_string(),
                });
            }
        }

        if let Some(cap) = re_wg_priv.captures(trimmed)
            && !cap[1].chars().all(|c| c == '*')
        {
            findings.push(LintFinding {
                id: "LINT-SEC-02".to_string(),
                severity: LintSeverity::Critical,
                line: line_num,
                raw_line: sanitize_text(raw),
                rule: "Exposed WireGuard Private Key".to_string(),
                message: "Raw WireGuard private key exposed in cleartext inside script.".to_string(),
                remediation: "Generate keys on device or keep private keys out of shared .rsc scripts.".to_string(),
            });
        }

        if let Some(cap) = re_psk.captures(trimmed) {
            let sec = &cap[2];
            if !sec.starts_with('$') && sec != "***" && sec != "********" && sec.len() > 1 {
                findings.push(LintFinding {
                    id: "LINT-SEC-03".to_string(),
                    severity: LintSeverity::High,
                    line: line_num,
                    raw_line: sanitize_text(raw),
                    rule: "Plaintext Pre-Shared Secret".to_string(),
                    message: format!("Plaintext credential found for parameter \"{}\".", &cap[1]),
                    remediation: "Mask or tokenize pre-shared secrets prior to committing scripts.".to_string(),
                });
            }
        }

        if lower.contains("allow-remote-requests=yes") || lower.contains("allow-remote-requests=true") {
            allow_remote_dns = true;
            allow_remote_line = line_num;
        }
        if lower.contains("chain=input") && lower.contains("action=drop") && lower.contains("dst-port=53") {
            drops_wan_dns = true;
        }
        if lower.starts_with("/routing filter add") {
            findings.push(LintFinding {
                id: "LINT-SYN-01".to_string(),
                severity: LintSeverity::Warn,
                line: line_num,
                raw_line: sanitize_text(raw),
                rule: "Legacy v6 Routing Filter Syntax".to_string(),
                message: "RouterOS v7 requires `/routing filter rule add`.".to_string(),
                remediation: "Migrate to `/routing filter rule add chain=... rule=\"if (...) { ... }\"`.".to_string(),
            });
        }
        if lower.contains("rest-plain=yes") {
            findings.push(LintFinding {
                id: "LINT-SEC-05".to_string(),
                severity: LintSeverity::Warn,
                line: line_num,
                raw_line: sanitize_text(raw),
                rule: "Cleartext REST API Enabled (rest-plain=yes)".to_string(),
                message: "Unencrypted HTTP REST sub-service exposes Basic Auth credentials.".to_string(),
                remediation: "Set `/ip service webserver set rest-plain=no`.".to_string(),
            });
        }
        if lower.contains("dhcp-snooping=yes") && !lower.contains("arp-inspection=yes") {
            findings.push(LintFinding {
                id: "LINT-L2-01".to_string(),
                severity: LintSeverity::Warn,
                line: line_num,
                raw_line: sanitize_text(raw),
                rule: "Bridge DHCP Snooping Without Dynamic ARP Inspection".to_string(),
                message: "DHCP snooping enabled without `arp-inspection=yes` leaves LAN exposed to ARP spoofing.".to_string(),
                remediation: "Append `arp-inspection=yes` on the bridge.".to_string(),
            });
        }
        if let Some(cap) = re_fib_table.captures(trimmed) {
            defined_tables.insert(cap[1].to_string());
        }
        if let Some(cap) = re_mark_routing.captures(trimmed) {
            used_marks.push((cap[1].to_string(), line_num, sanitize_text(raw)));
        }
        if lower.contains("/ip firewall filter") && lower.contains("connection-state=established") && lower.contains("action=accept") {
            seen_est = true;
        } else if lower.contains("/ip firewall filter") && lower.contains("action=drop") && !seen_est && !lower.contains("connection-state=invalid") {
            findings.push(LintFinding {
                id: "LINT-FW-01".to_string(),
                severity: LintSeverity::Warn,
                line: line_num,
                raw_line: sanitize_text(raw),
                rule: "Potential Firewall Drop Before Established Accept".to_string(),
                message: "Drop rule appears before established/related accept rule.".to_string(),
                remediation: "Place `connection-state=established,related action=accept` before broad drop rules.".to_string(),
            });
        }
    }

    if allow_remote_dns && !drops_wan_dns {
        findings.push(LintFinding {
            id: "LINT-SEC-04".to_string(),
            severity: LintSeverity::Critical,
            line: allow_remote_line,
            raw_line: "/ip dns set allow-remote-requests=yes".to_string(),
            rule: "Open DNS Resolver Risk".to_string(),
            message: "Remote DNS requests enabled without WAN UDP/53 drop rule.".to_string(),
            remediation: "Add `/ip firewall filter add chain=input in-interface-list=WAN protocol=udp dst-port=53 action=drop`.".to_string(),
        });
    }

    for (mark, line, raw) in used_marks {
        if mark != "main" && !defined_tables.contains(&mark) {
            findings.push(LintFinding {
                id: "LINT-RT-01".to_string(),
                severity: LintSeverity::High,
                line,
                raw_line: raw,
                rule: "Missing RouterOS v7 FIB Routing Table".to_string(),
                message: format!("Routing mark '{mark}' used without `/routing table add name=\"{mark}\" fib`."),
                remediation: format!("Add `/routing table add name=\"{mark}\" fib`."),
            });
        }
    }

    let critical = findings.iter().filter(|f| f.severity == LintSeverity::Critical).count();
    let high = findings.iter().filter(|f| f.severity == LintSeverity::High).count();
    let warn = findings.iter().filter(|f| f.severity == LintSeverity::Warn).count();
    let info = findings.iter().filter(|f| f.severity == LintSeverity::Info).count();
    let total = findings.len();

    Ok(LintResult {
        passed: critical == 0 && high == 0,
        findings,
        summary: LintSummary { critical, high, warn, info, total },
    })
}
