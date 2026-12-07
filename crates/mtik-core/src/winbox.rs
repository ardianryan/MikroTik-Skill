use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

use crate::validation::{quote_routeros, validate_menu_path, validate_row_id};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WinboxFieldSpec {
    pub key: String,
    pub label: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub default_value: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WinboxMenuEntry {
    pub id: String,
    pub category: String,
    pub label: String,
    pub path: String,
    pub columns: Vec<String>,
    pub fields: Vec<WinboxFieldSpec>,
    pub creatable: bool,
    pub toggleable: bool,
    pub removable: bool,
    pub description: String,
}

fn f(key: &str, label: &str, default_value: Option<&str>) -> WinboxFieldSpec {
    WinboxFieldSpec {
        key: key.to_string(),
        label: label.to_string(),
        default_value: default_value.map(str::to_string),
    }
}

#[allow(clippy::too_many_arguments)]
fn m(
    id: &str,
    category: &str,
    label: &str,
    path: &str,
    columns: &[&str],
    fields: Vec<WinboxFieldSpec>,
    creatable: bool,
    toggleable: bool,
    removable: bool,
    description: &str,
) -> WinboxMenuEntry {
    WinboxMenuEntry {
        id: id.to_string(),
        category: category.to_string(),
        label: label.to_string(),
        path: path.to_string(),
        columns: columns.iter().map(|s| (*s).to_string()).collect(),
        fields,
        creatable,
        toggleable,
        removable,
        description: description.to_string(),
    }
}

pub fn catalog_menus() -> Vec<WinboxMenuEntry> {
    vec![
        m("interfaces", "Interfaces", "Interface List", "/interface", &["name", "type", "running", "disabled", "comment"], vec![f("comment", "Comment", None)], false, true, false, "Physical, VLAN, bridge, and tunnel interfaces"),
        m("ethernet", "Interfaces", "Ethernet Ports", "/interface/ethernet", &["name", "mac-address", "speed", "running", "comment"], vec![f("comment", "Comment", None)], false, true, false, "Physical Ethernet ports"),
        m("vlan", "Interfaces", "VLAN Interfaces", "/interface/vlan", &["name", "vlan-id", "interface", "disabled", "comment"], vec![f("name", "Name", Some("vlan10")), f("vlan-id", "VLAN ID", Some("10")), f("interface", "Interface", Some("bridge-lan")), f("comment", "Comment", None)], true, true, true, "802.1Q VLAN interfaces"),
        m("bridge", "Bridge", "Bridges", "/interface/bridge", &["name", "protocol-mode", "vlan-filtering", "dhcp-snooping", "arp-inspection"], vec![f("name", "Name", Some("bridge-lan")), f("protocol-mode", "STP Mode", Some("rstp")), f("vlan-filtering", "VLAN Filtering", Some("no")), f("comment", "Comment", None)], true, true, true, "Layer 2 bridges & loop protection"),
        m("bridge-port", "Bridge", "Bridge Ports", "/interface/bridge/port", &["interface", "bridge", "pvid", "hw", "trusted"], vec![f("interface", "Interface", Some("ether2")), f("bridge", "Bridge", Some("bridge-lan")), f("pvid", "PVID", Some("1")), f("comment", "Comment", None)], true, true, true, "Bridge member ports & PVID"),
        m("wireguard", "WireGuard", "WireGuard Interfaces", "/interface/wireguard", &["name", "listen-port", "mtu", "running", "comment"], vec![f("name", "Name", Some("wg0")), f("listen-port", "Listen Port", Some("13231")), f("mtu", "MTU", Some("1420")), f("comment", "Comment", None)], true, true, true, "WireGuard VPN interfaces"),
        m("wireguard-peers", "WireGuard", "WireGuard Peers", "/interface/wireguard/peers", &["name", "interface", "allowed-address", "endpoint-address", "last-handshake"], vec![f("interface", "Interface", Some("wg0")), f("public-key", "Public Key", None), f("allowed-address", "Allowed Address", Some("10.10.0.2/32")), f("comment", "Comment", None)], true, true, true, "WireGuard VPN peers"),
        m("wifi", "WiFi / Wireless", "WiFi Interfaces (v7)", "/interface/wifi", &["name", "ssid", "running", "disabled", "comment"], vec![f("comment", "Comment", None)], false, true, false, "RouterOS v7 WiFi radios"),
        m("wifi-clients", "WiFi / Wireless", "WiFi Registration Table", "/interface/wifi/registration-table", &["interface", "mac-address", "signal", "tx-rate", "uptime"], vec![], false, false, false, "Connected WiFi clients"),
        m("ppp-secret", "PPP", "PPP / PPPoE Secrets", "/ppp/secret", &["name", "service", "profile", "remote-address", "disabled"], vec![f("name", "Username", None), f("service", "Service", Some("pppoe")), f("profile", "Profile", Some("default")), f("comment", "Comment", None)], true, true, true, "PPPoE & VPN user secrets"),
        m("ppp-active", "PPP", "PPP Active Connections", "/ppp/active", &["name", "service", "caller-id", "address", "uptime"], vec![], false, false, true, "Live active PPP sessions"),
        m("ip-address", "IP", "IP -> Addresses", "/ip/address", &["address", "network", "interface", "disabled", "comment"], vec![f("address", "Address/CIDR", Some("192.168.88.1/24")), f("interface", "Interface", Some("bridge-lan")), f("comment", "Comment", None)], true, true, true, "IPv4 interface addresses"),
        m("ip-arp", "IP", "IP -> ARP Table", "/ip/arp", &["address", "mac-address", "interface", "status", "comment"], vec![f("address", "IP Address", None), f("mac-address", "MAC Address", None), f("interface", "Interface", None), f("comment", "Comment", None)], true, true, true, "ARP table entries"),
        m("dhcp-client", "IP", "IP -> DHCP Client", "/ip/dhcp-client", &["interface", "status", "address", "gateway", "disabled"], vec![f("interface", "Interface", Some("ether1")), f("add-default-route", "Default Route", Some("yes")), f("comment", "Comment", None)], true, true, true, "WAN DHCP clients"),
        m("dhcp-lease", "IP", "IP -> DHCP Leases", "/ip/dhcp-server/lease", &["address", "mac-address", "host-name", "status", "comment"], vec![f("address", "IP Address", None), f("mac-address", "MAC Address", None), f("comment", "Comment", None)], true, true, true, "DHCP server leases"),
        m("ip-adlist", "IP", "IP -> DNS Adlist", "/ip/dns/adlist", &["url", "ssl-verify", "disabled", "match-count"], vec![f("url", "HTTPS Feed URL", Some("https://raw.githubusercontent.com/StevenBlack/hosts/master/hosts")), f("ssl-verify", "SSL Verify", Some("yes"))], true, true, true, "Native RouterOS v7 DNS adblock feeds"),
        m("fw-filter", "IP", "Firewall -> Filter Rules", "/ip/firewall/filter", &["chain", "action", "protocol", "dst-port", "comment"], vec![f("chain", "Chain", Some("input")), f("action", "Action", Some("drop")), f("protocol", "Protocol", Some("tcp")), f("dst-port", "Dst Port", None), f("comment", "Comment", None)], true, true, true, "Firewall packet filter rules"),
        m("fw-nat", "IP", "Firewall -> NAT Rules", "/ip/firewall/nat", &["chain", "action", "out-interface-list", "dst-port", "comment"], vec![f("chain", "Chain", Some("srcnat")), f("action", "Action", Some("masquerade")), f("out-interface-list", "Out IF List", Some("WAN")), f("comment", "Comment", None)], true, true, true, "NAT & masquerade rules"),
        m("fw-mangle", "IP", "Firewall -> Mangle", "/ip/firewall/mangle", &["chain", "action", "new-routing-mark", "per-connection-classifier", "comment"], vec![f("comment", "Comment", None)], false, true, true, "Policy routing & PCC mangle rules"),
        m("fw-addrlist", "IP", "Firewall -> Address Lists", "/ip/firewall/address-list", &["list", "address", "timeout", "disabled", "comment"], vec![f("list", "List Name", Some("LOCAL_BYPASS")), f("address", "IP / CIDR", None), f("comment", "Comment", None)], true, true, true, "Firewall address lists"),
        m("ip-route", "IP", "IP -> Routes", "/ip/route", &["dst-address", "gateway", "routing-table", "distance", "active"], vec![f("dst-address", "Dst Address", Some("0.0.0.0/0")), f("gateway", "Gateway", None), f("routing-table", "Routing Table", Some("main")), f("distance", "Distance", Some("1")), f("comment", "Comment", None)], true, true, true, "FIB routing table entries"),
        m("ip-service", "IP", "IP -> Services", "/ip/service", &["name", "port", "address", "disabled"], vec![f("address", "Available From", None), f("port", "Port", None)], false, true, false, "Management service ports"),
        m("routing-table", "Routing", "Routing -> Tables", "/routing/table", &["name", "fib", "disabled", "comment"], vec![f("name", "Table Name", Some("to_ISP1")), f("fib", "FIB", Some("yes")), f("comment", "Comment", None)], true, true, true, "RouterOS v7 explicit FIB tables"),
        m("queue-simple", "Queues", "Simple Queues", "/queue/simple", &["name", "target", "max-limit", "queue", "disabled"], vec![f("name", "Name", Some("limit-client")), f("target", "Target CIDR", Some("192.168.88.0/24")), f("max-limit", "Max Up/Down", Some("50M/100M")), f("comment", "Comment", None)], true, true, true, "Simple & CAKE SQM queues"),
        m("containers", "System", "Docker Containers", "/container", &["name", "tag", "status", "interface", "root-dir"], vec![f("comment", "Comment", None)], false, false, false, "RouterOS v7 OCI containers"),
        m("poe", "Interfaces", "Ethernet PoE", "/interface/ethernet/poe", &["name", "poe-out", "poe-out-status", "poe-voltage", "poe-power"], vec![], false, false, false, "PoE-out port status & watts"),
        m("sys-scheduler", "System", "System -> Scheduler", "/system/scheduler", &["name", "interval", "next-run", "disabled"], vec![f("name", "Name", None), f("interval", "Interval", Some("00:05:00")), f("on-event", "Script / Event", None)], true, true, true, "Scheduled scripts & watchdogs"),
        m("tool-netwatch", "Tools", "Tools -> Netwatch", "/tool/netwatch", &["host", "type", "status", "since", "comment"], vec![f("host", "Target IP", Some("1.1.1.1")), f("type", "Probe Type", Some("icmp")), f("interval", "Interval", Some("00:00:10")), f("comment", "Comment", None)], true, true, true, "Automated host reachability monitors"),
        m("sys-logs", "System", "System -> Logs", "/log", &["time", "topics", "message"], vec![], false, false, false, "RouterOS system & error logs"),
    ]
}

pub fn menu_path_to_cli_prefix(menu_path: &str) -> Result<String, String> {
    let valid = validate_menu_path(menu_path)?;
    Ok(valid.replace('/', " ").trim().to_string())
}

pub fn build_menu_add_command(menu_path: &str, payload: &BTreeMap<String, String>) -> Result<String, String> {
    let prefix = format!("/{}", menu_path_to_cli_prefix(menu_path)?);
    let mut args = Vec::new();
    for (k, v) in payload {
        if !v.is_empty() {
            args.push(format!("{k}={}", quote_routeros(v)?));
        }
    }
    Ok(format!("{prefix} add {}", args.join(" ")).trim().to_string())
}

pub fn build_menu_set_command(menu_path: &str, id: &str, patch: &BTreeMap<String, String>) -> Result<String, String> {
    let prefix = format!("/{}", menu_path_to_cli_prefix(menu_path)?);
    let clean_id = validate_row_id(id)?;
    let mut args = Vec::new();
    for (k, v) in patch {
        args.push(format!("{k}={}", quote_routeros(v)?));
    }
    Ok(format!("{prefix} set {clean_id} {}", args.join(" ")).trim().to_string())
}

pub fn build_menu_remove_command(menu_path: &str, id: &str) -> Result<String, String> {
    let prefix = format!("/{}", menu_path_to_cli_prefix(menu_path)?);
    let clean_id = validate_row_id(id)?;
    Ok(format!("{prefix} remove {clean_id}"))
}
