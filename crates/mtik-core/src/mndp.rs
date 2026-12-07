use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::time::Duration;
use tokio::net::UdpSocket;
use tokio::time::Instant;

use crate::sanitizer::sanitize_text;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MndpNeighbor {
    pub mac_address: String,
    pub ip_address: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub ipv6_address: Option<String>,
    pub identity: String,
    pub version: String,
    pub platform: String,
    pub board: String,
    pub interface_name: String,
    pub uptime_seconds: u32,
    pub uptime: String,
}

fn format_uptime(seconds: u32) -> String {
    if seconds == 0 {
        return "0s".to_string();
    }
    let days = seconds / 86400;
    let hours = (seconds % 86400) / 3600;
    let mins = (seconds % 3600) / 60;
    let secs = seconds % 60;
    let mut parts = Vec::new();
    if days > 0 {
        parts.push(format!("{days}d"));
    }
    if hours > 0 {
        parts.push(format!("{hours}h"));
    }
    if mins > 0 {
        parts.push(format!("{mins}m"));
    }
    if secs > 0 || parts.is_empty() {
        parts.push(format!("{secs}s"));
    }
    parts.join("")
}

pub fn parse_mndp_packet(packet: &[u8], remote_address: &str) -> Option<MndpNeighbor> {
    if packet.len() < 8 {
        return None;
    }

    let mut offset = 4usize;
    let mut mac_address = String::new();
    let mut ip_address = remote_address.to_string();
    let mut ipv6_address: Option<String> = None;
    let mut identity = String::new();
    let mut version = String::new();
    let mut platform = String::new();
    let mut board = String::new();
    let mut interface_name = String::new();
    let mut uptime_seconds = 0u32;

    while offset + 4 <= packet.len() {
        let tlv_type = u16::from_be_bytes([packet[offset], packet[offset + 1]]);
        let tlv_len = u16::from_be_bytes([packet[offset + 2], packet[offset + 3]]) as usize;
        offset += 4;
        if offset + tlv_len > packet.len() {
            break;
        }
        let val = &packet[offset..offset + tlv_len];
        offset += tlv_len;

        match tlv_type {
            0x0001 if val.len() == 6 => {
                mac_address = val
                    .iter()
                    .map(|b| format!("{b:02X}"))
                    .collect::<Vec<_>>()
                    .join(":");
            }
            0x0005 => identity = String::from_utf8_lossy(val).trim_matches('\0').trim().to_string(),
            0x0007 => version = String::from_utf8_lossy(val).trim_matches('\0').trim().to_string(),
            0x0008 => platform = String::from_utf8_lossy(val).trim_matches('\0').trim().to_string(),
            0x000a if val.len() == 4 => {
                uptime_seconds = u32::from_le_bytes([val[0], val[1], val[2], val[3]]);
            }
            0x000c => board = String::from_utf8_lossy(val).trim_matches('\0').trim().to_string(),
            0x000e if val.len() == 4 => {
                ip_address = format!("{}.{}.{}.{}", val[0], val[1], val[2], val[3]);
            }
            0x000f if val.len() == 16 => {
                let groups: Vec<String> = val
                    .as_chunks::<2>()
                    .0
                    .iter()
                    .map(|c| format!("{:x}", u16::from_be_bytes(*c)))
                    .collect();
                ipv6_address = Some(groups.join(":"));
            }
            0x0010 => interface_name = String::from_utf8_lossy(val).trim_matches('\0').trim().to_string(),
            _ => {}
        }
    }

    if mac_address.is_empty() && identity.is_empty() && ip_address.is_empty() {
        return None;
    }

    let resolved_platform = if platform.is_empty() { "MikroTik".to_string() } else { platform };
    let resolved_board = if board.is_empty() { resolved_platform.clone() } else { board };

    Some(MndpNeighbor {
        mac_address: if mac_address.is_empty() { "00:00:00:00:00:00".to_string() } else { mac_address },
        ip_address: if ip_address.is_empty() { "0.0.0.0".to_string() } else { ip_address },
        ipv6_address,
        identity: sanitize_text(if identity.is_empty() { "MikroTik" } else { &identity }),
        version: sanitize_text(if version.is_empty() { "RouterOS" } else { &version }),
        platform: sanitize_text(&resolved_platform),
        board: sanitize_text(&resolved_board),
        interface_name: sanitize_text(if interface_name.is_empty() { "-" } else { &interface_name }),
        uptime_seconds,
        uptime: format_uptime(uptime_seconds),
    })
}

pub async fn discover_mndp_neighbors(timeout_ms: u64) -> Vec<MndpNeighbor> {
    let bounded = timeout_ms.clamp(300, 10_000);
    let socket = match UdpSocket::bind("0.0.0.0:5678").await {
        Ok(s) => s,
        Err(_) => match UdpSocket::bind("0.0.0.0:0").await {
            Ok(s) => s,
            Err(_) => return Vec::new(),
        },
    };
    let _ = socket.set_broadcast(true);
    let _ = socket.send_to(&[0x00, 0x00, 0x00, 0x00], "255.255.255.255:5678").await;

    let deadline = Instant::now() + Duration::from_millis(bounded);
    let mut found = BTreeMap::new();
    let mut buf = [0u8; 2048];

    loop {
        let now = Instant::now();
        if now >= deadline {
            break;
        }
        let remaining = deadline - now;
        match tokio::time::timeout(remaining, socket.recv_from(&mut buf)).await {
            Ok(Ok((len, addr))) => {
                if let Some(n) = parse_mndp_packet(&buf[..len], &addr.ip().to_string()) {
                    let key = format!("{}-{}", n.mac_address, n.ip_address);
                    found.insert(key, n);
                }
            }
            _ => break,
        }
    }

    found.into_values().collect()
}
