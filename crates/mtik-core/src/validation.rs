use std::net::IpAddr;

pub fn validate_name(name: &str) -> Result<String, String> {
    if name.is_empty()
        || name.len() > 64
        || !name
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'_' | b'.' | b':' | b'-'))
    {
        return Err(format!("Invalid identifier: '{name}'"));
    }
    Ok(name.to_string())
}

pub fn validate_address(value: &str) -> Result<String, String> {
    if value.is_empty() || value.len() > 64 {
        return Err("Invalid IP address or CIDR".to_string());
    }
    let mut parts = value.split('/');
    let Some(addr) = parts.next() else {
        return Err("Invalid IP address or CIDR".to_string());
    };
    let mask_opt = parts.next();
    if parts.next().is_some() {
        return Err("Invalid IP address or CIDR".to_string());
    }
    let ip: IpAddr = addr.parse().map_err(|_| "Invalid IP address or CIDR".to_string())?;
    if let Some(mask) = mask_opt {
        if mask.is_empty() || !mask.bytes().all(|b| b.is_ascii_digit()) {
            return Err("Invalid CIDR mask".to_string());
        }
        let prefix: u32 = mask.parse().map_err(|_| "Invalid CIDR mask".to_string())?;
        let max_bits = match ip {
            IpAddr::V4(_) => 32,
            IpAddr::V6(_) => 128,
        };
        if prefix > max_bits {
            return Err("CIDR prefix out of range".to_string());
        }
    }
    Ok(value.to_string())
}

pub fn validate_rate(rate: &str) -> Result<String, String> {
    if rate.is_empty() || rate.len() > 16 {
        return Err("Invalid bandwidth rate".to_string());
    }
    let bytes = rate.as_bytes();
    let last = *bytes.last().unwrap_or(&0);
    let digits = if matches!(last, b'k' | b'K' | b'M' | b'G' | b'T') {
        &bytes[..bytes.len() - 1]
    } else {
        bytes
    };
    if digits.is_empty() || !digits.iter().all(|b| b.is_ascii_digit()) {
        return Err("Invalid bandwidth rate (e.g. 50M, 100M)".to_string());
    }
    Ok(rate.to_string())
}

pub fn validate_text_label(value: &str) -> Result<String, String> {
    if value.len() > 256 || value.chars().any(|c| matches!(c as u32, 0x00..=0x1f | 0x7f)) {
        return Err("Control characters or oversized labels are not allowed".to_string());
    }
    Ok(value.to_string())
}

pub fn quote_routeros(value: &str) -> Result<String, String> {
    if value.chars().any(|c| matches!(c as u32, 0x00..=0x1f | 0x7f)) {
        return Err("Control characters are not allowed in RouterOS values".to_string());
    }
    let mut out = String::with_capacity(value.len() + 2);
    out.push('"');
    for ch in value.chars() {
        if matches!(ch, '\\' | '"' | '$') {
            out.push('\\');
        }
        out.push(ch);
    }
    out.push('"');
    Ok(out)
}

pub fn escape_html(value: &str) -> String {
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
    out
}

pub fn validate_menu_path(raw_path: &str) -> Result<String, String> {
    let trimmed = raw_path.trim();
    let normalized = if trimmed.starts_with('/') {
        trimmed.to_string()
    } else {
        format!("/{trimmed}")
    };
    if normalized.len() < 2
        || normalized.len() > 128
        || normalized.contains("..")
        || !normalized
            .split('/')
            .skip(1)
            .all(|seg| !seg.is_empty() && seg.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-'))
    {
        return Err("Invalid RouterOS menu path (e.g. /ip/address)".to_string());
    }
    Ok(normalized)
}

pub fn validate_row_id(id: &str) -> Result<String, String> {
    let clean = id.trim();
    if clean.is_empty()
        || clean.len() > 64
        || !clean
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'*' | b'_' | b'.' | b':' | b'-'))
    {
        return Err("Invalid RouterOS record ID".to_string());
    }
    Ok(clean.to_string())
}
