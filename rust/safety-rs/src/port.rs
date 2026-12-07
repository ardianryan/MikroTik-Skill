//! The Rust port of `src/safety/`.

#![forbid(unsafe_code)]

use chrono::{Duration, NaiveDate, NaiveDateTime, NaiveTime};
use regex::Regex;
use std::collections::HashSet;
use std::net::IpAddr;

fn js_stringify(val: &serde_json::Value) -> String {
    match val {
        serde_json::Value::Null => "null".to_string(),
        serde_json::Value::Bool(b) => b.to_string(),
        serde_json::Value::Number(n) => {
            if let Some(i) = n.as_i64() {
                i.to_string()
            } else if let Some(u) = n.as_u64() {
                u.to_string()
            } else if let Some(f) = n.as_f64() {
                if f == 0.0 {
                    "0".to_string()
                } else {
                    f.to_string()
                }
            } else {
                n.to_string()
            }
        }
        serde_json::Value::String(s) => s.clone(),
        serde_json::Value::Array(arr) => arr.iter().map(js_stringify).collect::<Vec<_>>().join(","),
        serde_json::Value::Object(_) => "[object Object]".to_string(),
    }
}

fn compile_regex(pattern: &str) -> Result<Regex, String> {
    Regex::new(pattern).map_err(|e| format!("Regex error: {e}"))
}

fn sanitize_text_basic(text: &str) -> Result<String, String> {
    let mut out = text.to_string();
    let quoted_re = compile_regex(
        r#"\b(?i:password|passphrase|secret|private-key|preshared-key|shared-secret|token|authorization)\s*=\s*"([^"]*)""#,
    )?;
    out = quoted_re.replace_all(&out, r#"$1="********""#).into_owned();

    let single_re = compile_regex(
        r"\b(?i:password|passphrase|secret|private-key|preshared-key|shared-secret|token|authorization)\s*=\s*'([^']*)'",
    )?;
    out = single_re.replace_all(&out, "$1='********'").into_owned();

    let unquoted_re = compile_regex(
        r"\b(?i:password|passphrase|secret|private-key|preshared-key|shared-secret|token|authorization)\s*=\s*([^\s;]+)",
    )?;
    out = unquoted_re.replace_all(&out, "$1=********").into_owned();

    let mac_re = compile_regex(r"\b([0-9A-Fa-f]{2}[:-]){5}[0-9A-Fa-f]{2}\b")?;
    out = mac_re.replace_all(&out, "XX:XX:XX:XX:XX:XX").into_owned();
    Ok(out)
}

fn ordered_entries(
    obj: &serde_json::Map<String, serde_json::Value>,
) -> Vec<(&String, &serde_json::Value)> {
    let mut int_keys: Vec<(u64, &String, &serde_json::Value)> = Vec::new();
    let mut str_keys: Vec<(&String, &serde_json::Value)> = Vec::new();
    for (k, v) in obj {
        if !k.is_empty()
            && k.bytes().all(|b| b.is_ascii_digit())
            && let Ok(idx) = k.parse::<u64>()
            && idx.to_string() == *k
            && idx < u32::MAX as u64
        {
            int_keys.push((idx, k, v));
            continue;
        }
        str_keys.push((k, v));
    }
    int_keys.sort_by_key(|(idx, _, _)| *idx);
    let mut result: Vec<(&String, &serde_json::Value)> =
        int_keys.into_iter().map(|(_, k, v)| (k, v)).collect();
    result.extend(str_keys);
    result
}

fn js_trim(s: &str) -> &str {
    s.trim_matches(|c: char| c.is_whitespace() || c == '\u{FEFF}')
}

fn js_strict_ne(a: &serde_json::Value, b: &serde_json::Value) -> bool {
    match (a, b) {
        (serde_json::Value::Array(_), serde_json::Value::Array(_))
        | (serde_json::Value::Object(_), serde_json::Value::Object(_)) => true,
        _ => a != b,
    }
}

fn js_object_entries(val: &serde_json::Value) -> Result<Vec<(String, serde_json::Value)>, String> {
    match val {
        serde_json::Value::Null => {
            Err("TypeError: Cannot convert undefined or null to object".to_string())
        }
        serde_json::Value::Object(obj) => Ok(ordered_entries(obj)
            .into_iter()
            .map(|(k, v)| (k.clone(), v.clone()))
            .collect()),
        serde_json::Value::Array(arr) => Ok(arr
            .iter()
            .enumerate()
            .map(|(i, v)| (i.to_string(), v.clone()))
            .collect()),
        serde_json::Value::String(s) => Ok(s
            .encode_utf16()
            .enumerate()
            .map(|(i, u)| {
                (
                    i.to_string(),
                    serde_json::Value::String(String::from_utf16_lossy(&[u])),
                )
            })
            .collect()),
        _ => Ok(Vec::new()),
    }
}

/// Port of `formatRuleDiff` (`src/safety/diff.ts:11`).
pub fn format_rule_diff(diff: serde_json::Value) -> Result<String, String> {
    if diff.is_null() {
        return Err("TypeError: Cannot read properties of null".to_string());
    }
    let Some(obj) = diff.as_object() else {
        return Ok(String::new());
    };
    let diff_type = obj.get("type").and_then(|v| v.as_str()).unwrap_or("");
    let target = obj
        .get("target")
        .map(js_stringify)
        .unwrap_or_else(|| "undefined".to_string());

    let mut lines: Vec<String> = Vec::new();
    match diff_type {
        "ADD" => {
            let details = obj.get("details").ok_or_else(|| {
                "TypeError: Cannot convert undefined or null to object".to_string()
            })?;
            lines.push(format!("+ ADD [{target}]"));
            for (k, v) in js_object_entries(details)? {
                lines.push(format!("  + {k}: {}", js_stringify(&v)));
            }
        }
        "DELETE" => {
            let details = obj.get("details").ok_or_else(|| {
                "TypeError: Cannot convert undefined or null to object".to_string()
            })?;
            lines.push(format!("- DELETE [{target}]"));
            for (k, v) in js_object_entries(details)? {
                lines.push(format!("  - {k}: {}", js_stringify(&v)));
            }
        }
        "MODIFY" => {
            lines.push(format!("~ MODIFY [{target}]"));
            if let Some(prev) = obj.get("previous")
                && !prev.is_null()
            {
                let details = obj.get("details").and_then(|v| v.as_object());
                for (k, prev_val) in js_object_entries(prev)? {
                    if let Some(new_val) = details.and_then(|d| d.get(&k))
                        && js_strict_ne(new_val, &prev_val)
                    {
                        lines.push(format!("  - {k}: {}", js_stringify(&prev_val)));
                        lines.push(format!("  + {k}: {}", js_stringify(new_val)));
                    }
                }
            }
        }
        "MOVE" => {
            let details = obj.get("details").ok_or_else(|| {
                "TypeError: Cannot convert undefined or null to object".to_string()
            })?;
            lines.push(format!("> MOVE [{target}]"));
            for (k, v) in js_object_entries(details)? {
                lines.push(format!("  > {k}: {}", js_stringify(&v)));
            }
        }
        _ => {}
    }
    sanitize_text_basic(&lines.join("\n"))
}

/// Port of `formatBatchDiff` (`src/safety/diff.ts:53`).
pub fn format_batch_diff(diffs: Vec<serde_json::Value>) -> Result<String, String> {
    if diffs.is_empty() {
        return Ok("No changes detected (identical state).".to_string());
    }
    let border = "--------------------------------------------------".to_string();
    let mut parts = Vec::with_capacity(diffs.len() + 2);
    parts.push(border.clone());
    for d in diffs {
        parts.push(format_rule_diff(d)?);
    }
    parts.push(border);
    Ok(parts.join("\n"))
}

/// Port of `parseRouterOsDurationSeconds` (`src/safety/noc-doctor.ts:93`).
pub fn parse_router_os_duration_seconds(raw: Option<String>) -> Result<Option<f64>, String> {
    let Some(raw) = raw else {
        return Ok(None);
    };
    let trimmed = raw.trim().to_ascii_lowercase();
    if trimmed.is_empty() || trimmed == "never" {
        return Ok(None);
    }
    let re = compile_regex(r"([0-9]+)\s*(w|d|h|m|s)")?;
    let mut total: f64 = 0.0;
    let mut matched = false;
    for cap in re.captures_iter(&trimmed) {
        matched = true;
        let amount: f64 = cap[1].parse::<f64>().unwrap_or(0.0);
        match &cap[2] {
            "w" => total += amount * 7.0 * 86400.0,
            "d" => total += amount * 86400.0,
            "h" => total += amount * 3600.0,
            "m" => total += amount * 60.0,
            "s" => total += amount,
            _ => {}
        }
    }
    Ok(if matched { Some(total) } else { None })
}

fn is_valid_name(name: &str) -> bool {
    !name.is_empty()
        && name.len() <= 64
        && name
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'_' | b'.' | b':' | b'-'))
}

fn is_valid_cidr(value: &str) -> bool {
    if value.len() > 64 {
        return false;
    }
    let mut parts = value.split('/');
    let Some(addr_str) = parts.next() else {
        return false;
    };
    let mask_opt = parts.next();
    if parts.next().is_some() {
        return false;
    }
    let Ok(ip) = addr_str.parse::<IpAddr>() else {
        return false;
    };
    match mask_opt {
        None => true,
        Some(mask) => {
            if mask.is_empty() || !mask.bytes().all(|b| b.is_ascii_digit()) {
                return false;
            }
            let Ok(prefix) = mask.parse::<u32>() else {
                return false;
            };
            prefix
                <= match ip {
                    IpAddr::V4(_) => 32,
                    IpAddr::V6(_) => 128,
                }
        }
    }
}

/// Port of `parsePccWanSpecs` (`src/safety/pcc-calculator.ts:22`).
pub fn parse_pcc_wan_specs(specs: String) -> Result<Vec<serde_json::Value>, String> {
    let re = compile_regex(r"^([^=@,\s]+)=([0-9]+)(?:@([^@,\s]+))?$")?;
    let mut out = Vec::new();
    let mut seen_names = HashSet::new();

    for part in specs.split(',') {
        let trimmed = part.trim();
        let Some(cap) = re.captures(trimmed) else {
            return Err("WAN format: ISP1=2@192.0.2.1,ISP2=1@198.51.100.1".to_string());
        };
        let name = cap[1].to_string();
        if !is_valid_name(&name) {
            return Err("Invalid WAN name".to_string());
        }
        let weight: i64 = cap[2]
            .parse()
            .map_err(|_| "Invalid WAN weight".to_string())?;
        if !(1..=10_000).contains(&weight) {
            return Err("Weight must be between 1 and 10000".to_string());
        }
        if !seen_names.insert(name.clone()) {
            return Err("WAN names must be unique".to_string());
        }
        let mut obj = serde_json::Map::new();
        obj.insert("name".to_string(), serde_json::Value::String(name));
        if let Some(gw) = cap.get(3) {
            let gw_str = gw.as_str();
            if !is_valid_cidr(gw_str) {
                return Err("Invalid IP address or CIDR".to_string());
            }
            obj.insert(
                "gateway".to_string(),
                serde_json::Value::String(gw_str.to_string()),
            );
        }
        obj.insert("weight".to_string(), serde_json::json!(weight));
        out.push(serde_json::Value::Object(obj));
    }

    if out.len() < 2 || out.len() > 16 {
        return Err("PCC requires between 2 and 16 WANs".to_string());
    }
    Ok(out)
}

/// Port of `quoteRouterOs` (`src/safety/validation.ts:93`).
pub fn quote_router_os(value: String) -> Result<String, String> {
    if value
        .chars()
        .any(|c| matches!(c as u32, 0x00..=0x1f | 0x7f))
    {
        return Err("Control characters are not allowed in RouterOS values".to_string());
    }
    let mut escaped = String::with_capacity(value.len() + 2);
    escaped.push('"');
    for ch in value.chars() {
        if matches!(ch, '\\' | '"' | '$') {
            escaped.push('\\');
        }
        escaped.push(ch);
    }
    escaped.push('"');
    Ok(escaped)
}

/// Port of `escapeHtml` (`src/safety/validation.ts:98`).
pub fn escape_html(value: String) -> Result<String, String> {
    let mut out = String::with_capacity(value.len());
    for ch in value.chars() {
        match ch {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '"' => out.push_str("&quot;"),
            '\'' => out.push_str("&#39;"),
            _ => out.push(ch),
        }
    }
    Ok(out)
}

/// Port of `schedulerStart` (`src/safety/watchdog.ts:11`).
pub fn scheduler_start(date: String, time: String) -> Result<serde_json::Value, String> {
    let mut normalized_date = date;
    let legacy_re = compile_regex(r"(?i-u)^([a-z]{3})/([0-9]{1,2})/([0-9]{4})$")?;
    if let Some(cap) = legacy_re.captures(&normalized_date) {
        let months = [
            "jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec",
        ];
        let m_lower = cap[1].to_ascii_lowercase();
        if let Some(idx) = months.iter().position(|&m| m == m_lower) {
            let day: u32 = cap[2].parse().unwrap_or(0);
            normalized_date = format!("{}-{:02}-{:02}", &cap[3], idx + 1, day);
        } else {
            normalized_date = format!("{}-00-{:0>2}", &cap[3], &cap[2]);
        }
    }

    let date_re = compile_regex(r"^[0-9]{4}-[0-9]{2}-[0-9]{2}$")?;
    let time_re = compile_regex(r"^[0-9]{2}:[0-9]{2}:[0-9]{2}$")?;
    if !date_re.is_match(&normalized_date) || !time_re.is_match(&time) {
        return Err("Router clock cannot be used to schedule rollback".to_string());
    }

    let parsed_date = NaiveDate::parse_from_str(&normalized_date, "%Y-%m-%d")
        .map_err(|_| "Invalid router clock".to_string())?;
    let parsed_time = NaiveTime::parse_from_str(&time, "%H:%M:%S")
        .map_err(|_| "Invalid router clock".to_string())?;
    let dt = NaiveDateTime::new(parsed_date, parsed_time) + Duration::seconds(30);

    Ok(serde_json::json!({
        "start-date": dt.date().format("%Y-%m-%d").to_string(),
        "start-time": dt.time().format("%H:%M:%S").to_string(),
    }))
}

/// Port of `validateWinboxMenuPath` (`src/safety/winbox-catalog.ts:453`).
pub fn validate_winbox_menu_path(raw_path: String) -> Result<String, String> {
    let trimmed = js_trim(&raw_path);
    let normalized = if trimmed.starts_with('/') {
        trimmed.to_string()
    } else {
        format!("/{trimmed}")
    };
    let path_re = compile_regex(r"^/[a-zA-Z0-9_-]+(?:/[a-zA-Z0-9_-]+)*$")?;
    if normalized.len() < 2
        || normalized.len() > 128
        || !path_re.is_match(&normalized)
        || normalized.contains("..")
    {
        return Err(
            "Invalid RouterOS menu path. Example: /ip/address or /routing/bgp/connection"
                .to_string(),
        );
    }
    Ok(normalized)
}

/// Port of `menuPathToCliPrefix` (`src/safety/winbox-catalog.ts:466`).
pub fn menu_path_to_cli_prefix(menu_path: String) -> Result<String, String> {
    let valid = validate_winbox_menu_path(menu_path)?;
    Ok(js_trim(&valid.replace('/', " ")).to_string())
}

/// Port of `validateRowId` (`src/safety/winbox-catalog.ts:470`).
pub fn validate_row_id(id: String) -> Result<String, String> {
    let clean = js_trim(&id).to_string();
    let id_re = compile_regex(r"^[*a-zA-Z0-9_.:-]+$")?;
    if clean.is_empty() || clean.len() > 64 || !id_re.is_match(&clean) {
        return Err("Invalid RouterOS record ID".to_string());
    }
    Ok(clean)
}

/// Port of `buildMenuAddCommand` (`src/safety/winbox-catalog.ts:478`).
pub fn build_menu_add_command(
    menu_path: String,
    payload: serde_json::Value,
) -> Result<String, String> {
    let prefix = format!("/{}", menu_path_to_cli_prefix(menu_path)?);
    let mut args = Vec::new();
    for (k, v) in js_object_entries(&payload)? {
        let Some(s) = v.as_str() else {
            return Err("TypeError: value.replace is not a function".to_string());
        };
        if !s.is_empty() {
            args.push(format!("{k}={}", quote_router_os(s.to_string())?));
        }
    }
    Ok(js_trim(&format!("{prefix} add {}", args.join(" "))).to_string())
}

/// Port of `buildMenuSetCommand` (`src/safety/winbox-catalog.ts:486`).
pub fn build_menu_set_command(
    menu_path: String,
    id: String,
    patch: serde_json::Value,
) -> Result<String, String> {
    let prefix = format!("/{}", menu_path_to_cli_prefix(menu_path)?);
    let clean_id = validate_row_id(id)?;
    let mut args = Vec::new();
    for (k, v) in js_object_entries(&patch)? {
        let Some(s) = v.as_str() else {
            return Err("TypeError: value.replace is not a function".to_string());
        };
        args.push(format!("{k}={}", quote_router_os(s.to_string())?));
    }
    Ok(js_trim(&format!("{prefix} set {clean_id} {}", args.join(" "))).to_string())
}

/// Port of `buildMenuRemoveCommand` (`src/safety/winbox-catalog.ts:493`).
pub fn build_menu_remove_command(menu_path: String, id: String) -> Result<String, String> {
    let prefix = format!("/{}", menu_path_to_cli_prefix(menu_path)?);
    let clean_id = validate_row_id(id)?;
    Ok(format!("{prefix} remove {clean_id}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_winbox_and_pcc_ports() {
        assert_eq!(
            validate_winbox_menu_path("ip/address".into()).unwrap(),
            "/ip/address"
        );
        assert!(validate_winbox_menu_path("../etc".into()).is_err());
        assert_eq!(
            parse_router_os_duration_seconds(Some("5m10s".into())).unwrap(),
            Some(310.0)
        );
        let wans = parse_pcc_wan_specs("ISP1=2@192.0.2.1,ISP2=1@198.51.100.1".into()).unwrap();
        assert_eq!(wans.len(), 2);
    }
}
