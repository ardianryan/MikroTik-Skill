use base64::{engine::general_purpose::STANDARD, Engine};
use qrcode::{render::svg, QrCode};
use rand::rngs::OsRng;
use rand::RngCore;
use serde::{Deserialize, Serialize};
use x25519_dalek::{PublicKey, StaticSecret};

use crate::validation::{quote_routeros, validate_address, validate_name, validate_text_label};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WireGuardProvisionInput {
    pub client_name: String,
    pub client_ip: String,
    pub server_endpoint: String,
    pub server_public_key: String,
    #[serde(default)]
    pub interface_name: Option<String>,
    #[serde(default)]
    pub dns: Option<String>,
    #[serde(default)]
    pub allowed_ips: Option<String>,
    #[serde(default)]
    pub persistent_keepalive: Option<u16>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WireGuardProvisionResult {
    pub client_public_key: String,
    pub client_config: String,
    pub router_peer_command: String,
    pub qr_svg: String,
}

pub fn provision_wireguard_client(input: &WireGuardProvisionInput) -> Result<WireGuardProvisionResult, String> {
    let client_name = validate_text_label(input.client_name.trim())?;
    if client_name.is_empty() {
        return Err("Client name cannot be empty".to_string());
    }
    let client_ip = validate_address(input.client_ip.trim())?;
    let iface = match &input.interface_name {
        Some(v) if !v.trim().is_empty() => validate_name(v.trim())?,
        _ => "wg0".to_string(),
    };

    let srv_pub_bytes = STANDARD
        .decode(input.server_public_key.trim())
        .map_err(|_| "Invalid 44-char base64 server public key".to_string())?;
    if srv_pub_bytes.len() != 32 {
        return Err("Server public key must decode to 32 bytes".to_string());
    }

    let secret = StaticSecret::random_from_rng(OsRng);
    let public = PublicKey::from(&secret);
    let mut psk = [0u8; 32];
    OsRng.fill_bytes(&mut psk);

    let priv_b64 = STANDARD.encode(secret.to_bytes());
    let pub_b64 = STANDARD.encode(public.as_bytes());
    let psk_b64 = STANDARD.encode(psk);

    let dns = input.dns.as_deref().unwrap_or("1.1.1.1").trim();
    let allowed = input.allowed_ips.as_deref().unwrap_or("0.0.0.0/0, ::/0").trim();
    let keepalive = input.persistent_keepalive.unwrap_or(25);
    let endpoint = input.server_endpoint.trim();

    let client_config = format!(
        "[Interface]\n# Client: {client_name}\nPrivateKey = {priv_b64}\nAddress = {client_ip}\nDNS = {dns}\n\n[Peer]\nPublicKey = {}\nPresharedKey = {psk_b64}\nEndpoint = {endpoint}\nAllowedIPs = {allowed}\nPersistentKeepalive = {keepalive}\n",
        input.server_public_key.trim()
    );

    let comment = quote_routeros(&client_name)?;
    let router_peer_command = format!(
        "/interface wireguard peers add interface={iface} public-key=\"{pub_b64}\" preshared-key=\"{psk_b64}\" allowed-address={client_ip} comment={comment}"
    );

    let qr = QrCode::new(client_config.as_bytes()).map_err(|e| format!("QR generation failed: {e}"))?;
    let qr_svg = qr
        .render::<svg::Color>()
        .min_dimensions(200, 200)
        .dark_color(svg::Color("#0f172a"))
        .light_color(svg::Color("#ffffff"))
        .build();

    Ok(WireGuardProvisionResult {
        client_public_key: pub_b64,
        client_config,
        router_peer_command,
        qr_svg,
    })
}
