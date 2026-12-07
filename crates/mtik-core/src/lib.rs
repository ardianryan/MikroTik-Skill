pub mod auditor;
pub mod binary_api;
pub mod client;
pub mod fleet;
pub mod hotspot;
pub mod linter;
pub mod mndp;
pub mod mutation;
pub mod noc_doctor;
pub mod pcc;
pub mod rollback;
pub mod sanitizer;
pub mod validation;
pub mod winbox;
pub mod wireguard;

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_sanitizer_and_validation() {
        let cleaned = sanitizer::sanitize_text(r#"password="my secret" private-key=abcdef123456"#);
        assert!(!cleaned.contains("my secret"));
        assert!(!cleaned.contains("abcdef123456"));
        assert!(validation::validate_address("192.168.88.0/24").is_ok());
        assert!(validation::validate_address("999.0.0.1/24").is_err());
        assert!(validation::validate_menu_path("/ip/../system").is_err());
        assert_eq!(validation::validate_menu_path("ip/address").unwrap(), "/ip/address");
    }

    #[test]
    fn test_pcc_and_wireguard_and_hotspot() {
        let res = pcc::calculate_pcc(&pcc::PccOptions {
            wans: vec![
                pcc::WanInput { name: "ISP1".into(), gateway: Some("192.0.2.1".into()), weight: Some(2) },
                pcc::WanInput { name: "ISP2".into(), gateway: Some("198.51.100.1".into()), weight: Some(1) },
            ],
            lan_interface: Some("bridge-lan".into()),
            classifier: None,
            local_bypass_list: None,
        })
        .unwrap();
        assert_eq!(res.total_streams, 3);
        assert!(res.script.contains("both-addresses-and-ports:3/2"));

        let wg = wireguard::provision_wireguard_client(&wireguard::WireGuardProvisionInput {
            client_name: "laptop-noc".into(),
            client_ip: "10.10.0.2/32".into(),
            server_endpoint: "vpn.example.com:13231".into(),
            server_public_key: "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=".into(),
            interface_name: None,
            dns: None,
            allowed_ips: None,
            persistent_keepalive: None,
        })
        .unwrap();
        assert_eq!(wg.client_public_key.len(), 44);
        assert!(wg.qr_svg.contains("<svg"));

        let hs = hotspot::generate_hotspot_bundle(&hotspot::HotspotInput {
            venue_name: "Lobby <Guest>".into(),
            model: "voucher".into(),
            dns_name: "wifi.venue.lan".into(),
            enable_trial: false,
            trial_uptime: None,
            voucher_rate_limit: None,
        })
        .unwrap();
        assert!(hs.login_html.contains("Lobby &lt;Guest&gt;"));
    }

    #[test]
    fn test_mndp_parser_and_fleet_crypto() {
        let mut pkt = vec![0u8, 0, 0, 1];
        pkt.extend_from_slice(&[0x00, 0x01, 0x00, 0x06, 0xAA, 0xBB, 0xCC, 0x11, 0x22, 0x33]);
        pkt.extend_from_slice(&[0x00, 0x05, 0x00, 0x05, b'N', b'O', b'C', b'-', b'1']);
        pkt.extend_from_slice(&[0x00, 0x0e, 0x00, 0x04, 192, 168, 88, 1]);
        let parsed = mndp::parse_mndp_packet(&pkt, "").unwrap();
        assert_eq!(parsed.mac_address, "AA:BB:CC:11:22:33");
        assert_eq!(parsed.identity, "NOC-1");
        assert_eq!(parsed.ip_address, "192.168.88.1");

        let enc = fleet::encrypt_password("super-secret-pass").unwrap();
        assert_ne!(enc, "super-secret-pass");
        assert_eq!(fleet::decrypt_password(&enc), "super-secret-pass");
    }

    #[test]
    fn test_binary_api_word_encoding() {
        assert_eq!(binary_api::encode_word_length(6), vec![6]);
        assert_eq!(binary_api::encode_word_length(0x100), vec![0x81, 0x00]);
        assert_eq!(binary_api::encode_word_length(0x4000), vec![0xC0, 0x40, 0x00]);
    }
}
