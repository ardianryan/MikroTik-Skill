import { quoteRouterOs } from './validation.js';

export type WinboxCategory =
  | 'Interfaces'
  | 'Bridge'
  | 'WireGuard'
  | 'WiFi / Wireless'
  | 'PPP'
  | 'IP'
  | 'Routing'
  | 'Queues'
  | 'System'
  | 'Tools';

export interface WinboxFieldSpec {
  key: string;
  label: string;
  defaultValue?: string;
}

export interface WinboxMenuEntry {
  id: string;
  category: WinboxCategory;
  label: string;
  path: string;
  columns: string[];
  fields: WinboxFieldSpec[];
  creatable: boolean;
  toggleable: boolean;
  removable: boolean;
  description: string;
}

export const WINBOX_MENUS: WinboxMenuEntry[] = [
  {
    id: 'interfaces',
    category: 'Interfaces',
    label: 'Interface List',
    path: '/interface',
    columns: ['name', 'type', 'running', 'disabled', 'comment'],
    fields: [{ key: 'comment', label: 'Comment' }],
    creatable: false,
    toggleable: true,
    removable: false,
    description: 'Physical, VLAN, bridge, and tunnel interfaces',
  },
  {
    id: 'ethernet',
    category: 'Interfaces',
    label: 'Ethernet Ports',
    path: '/interface/ethernet',
    columns: ['name', 'mac-address', 'speed', 'running', 'comment'],
    fields: [{ key: 'comment', label: 'Comment' }],
    creatable: false,
    toggleable: true,
    removable: false,
    description: 'Physical Ethernet link speed, MAC, and PoE ports',
  },
  {
    id: 'vlan',
    category: 'Interfaces',
    label: 'VLAN Interfaces',
    path: '/interface/vlan',
    columns: ['name', 'vlan-id', 'interface', 'disabled', 'comment'],
    fields: [
      { key: 'name', label: 'Name', defaultValue: 'vlan10' },
      { key: 'vlan-id', label: 'VLAN ID', defaultValue: '10' },
      { key: 'interface', label: 'Interface', defaultValue: 'bridge1' },
      { key: 'comment', label: 'Comment' },
    ],
    creatable: true,
    toggleable: true,
    removable: true,
    description: '802.1Q VLAN tagged virtual interfaces',
  },
  {
    id: 'bridge',
    category: 'Bridge',
    label: 'Bridges',
    path: '/interface/bridge',
    columns: ['name', 'protocol-mode', 'vlan-filtering', 'dhcp-snooping', 'arp-inspection'],
    fields: [
      { key: 'name', label: 'Bridge Name', defaultValue: 'bridge-lan' },
      { key: 'protocol-mode', label: 'STP Mode', defaultValue: 'rstp' },
      { key: 'vlan-filtering', label: 'VLAN Filtering', defaultValue: 'no' },
      { key: 'comment', label: 'Comment' },
    ],
    creatable: true,
    toggleable: true,
    removable: true,
    description: 'Layer 2 bridges, STP/RSTP, DHCP Snooping, and DAI',
  },
  {
    id: 'bridge-port',
    category: 'Bridge',
    label: 'Bridge Ports',
    path: '/interface/bridge/port',
    columns: ['interface', 'bridge', 'pvid', 'hw', 'trusted'],
    fields: [
      { key: 'interface', label: 'Interface', defaultValue: 'ether2' },
      { key: 'bridge', label: 'Bridge', defaultValue: 'bridge-lan' },
      { key: 'pvid', label: 'PVID', defaultValue: '1' },
      { key: 'comment', label: 'Comment' },
    ],
    creatable: true,
    toggleable: true,
    removable: true,
    description: 'Assign Ethernet/WiFi ports to bridge with PVID & HW offload',
  },
  {
    id: 'wireguard',
    category: 'WireGuard',
    label: 'WireGuard Interfaces',
    path: '/interface/wireguard',
    columns: ['name', 'listen-port', 'mtu', 'running', 'comment'],
    fields: [
      { key: 'name', label: 'Name', defaultValue: 'wg0' },
      { key: 'listen-port', label: 'Listen Port', defaultValue: '13231' },
      { key: 'mtu', label: 'MTU', defaultValue: '1420' },
      { key: 'comment', label: 'Comment' },
    ],
    creatable: true,
    toggleable: true,
    removable: true,
    description: 'RouterOS v7 WireGuard VPN server/tunnel interfaces',
  },
  {
    id: 'wireguard-peers',
    category: 'WireGuard',
    label: 'WireGuard Peers',
    path: '/interface/wireguard/peers',
    columns: ['name', 'interface', 'allowed-address', 'endpoint-address', 'last-handshake'],
    fields: [
      { key: 'interface', label: 'Interface', defaultValue: 'wg0' },
      { key: 'public-key', label: 'Public Key' },
      { key: 'allowed-address', label: 'Allowed Address', defaultValue: '10.10.0.2/32' },
      { key: 'comment', label: 'Comment' },
    ],
    creatable: true,
    toggleable: true,
    removable: true,
    description: 'Active WireGuard client and site-to-site peer status',
  },
  {
    id: 'wifi',
    category: 'WiFi / Wireless',
    label: 'WiFi Interfaces (v7)',
    path: '/interface/wifi',
    columns: ['name', 'ssid', 'channel.band', 'running', 'disabled'],
    fields: [{ key: 'comment', label: 'Comment' }],
    creatable: false,
    toggleable: true,
    removable: false,
    description: 'RouterOS v7 wifi/wifi-qcom radio interfaces',
  },
  {
    id: 'wifi-clients',
    category: 'WiFi / Wireless',
    label: 'WiFi Registration Table',
    path: '/interface/wifi/registration-table',
    columns: ['interface', 'mac-address', 'signal', 'tx-rate', 'uptime'],
    fields: [],
    creatable: false,
    toggleable: false,
    removable: false,
    description: 'Connected wireless clients and signal metrics',
  },
  {
    id: 'ppp-secret',
    category: 'PPP',
    label: 'PPP / PPPoE Secrets',
    path: '/ppp/secret',
    columns: ['name', 'service', 'profile', 'remote-address', 'disabled'],
    fields: [
      { key: 'name', label: 'Username' },
      { key: 'service', label: 'Service', defaultValue: 'pppoe' },
      { key: 'profile', label: 'Profile', defaultValue: 'default' },
      { key: 'comment', label: 'Comment' },
    ],
    creatable: true,
    toggleable: true,
    removable: true,
    description: 'PPPoE/L2TP/VPN subscriber credentials and profiles',
  },
  {
    id: 'ppp-active',
    category: 'PPP',
    label: 'PPP Active Connections',
    path: '/ppp/active',
    columns: ['name', 'service', 'caller-id', 'address', 'uptime'],
    fields: [],
    creatable: false,
    toggleable: false,
    removable: true,
    description: 'Live active PPPoE/VPN sessions',
  },
  {
    id: 'ip-address',
    category: 'IP',
    label: 'IP -> Addresses',
    path: '/ip/address',
    columns: ['address', 'network', 'interface', 'disabled', 'comment'],
    fields: [
      { key: 'address', label: 'Address/CIDR', defaultValue: '192.168.88.1/24' },
      { key: 'interface', label: 'Interface', defaultValue: 'bridge-lan' },
      { key: 'comment', label: 'Comment' },
    ],
    creatable: true,
    toggleable: true,
    removable: true,
    description: 'IPv4 addresses assigned to router interfaces',
  },
  {
    id: 'ip-arp',
    category: 'IP',
    label: 'IP -> ARP Table',
    path: '/ip/arp',
    columns: ['address', 'mac-address', 'interface', 'status', 'comment'],
    fields: [
      { key: 'address', label: 'IP Address' },
      { key: 'mac-address', label: 'MAC Address' },
      { key: 'interface', label: 'Interface' },
      { key: 'comment', label: 'Comment' },
    ],
    creatable: true,
    toggleable: true,
    removable: true,
    description: 'IPv4-to-MAC ARP bindings',
  },
  {
    id: 'dhcp-client',
    category: 'IP',
    label: 'IP -> DHCP Client',
    path: '/ip/dhcp-client',
    columns: ['interface', 'status', 'address', 'gateway', 'disabled'],
    fields: [
      { key: 'interface', label: 'Interface', defaultValue: 'ether1' },
      { key: 'add-default-route', label: 'Default Route', defaultValue: 'yes' },
      { key: 'comment', label: 'Comment' },
    ],
    creatable: true,
    toggleable: true,
    removable: true,
    description: 'WAN DHCP clients',
  },
  {
    id: 'dhcp-lease',
    category: 'IP',
    label: 'IP -> DHCP Leases',
    path: '/ip/dhcp-server/lease',
    columns: ['address', 'mac-address', 'host-name', 'status', 'comment'],
    fields: [
      { key: 'address', label: 'IP Address' },
      { key: 'mac-address', label: 'MAC Address' },
      { key: 'comment', label: 'Comment' },
    ],
    creatable: true,
    toggleable: true,
    removable: true,
    description: 'Dynamic and static DHCP client leases',
  },
  {
    id: 'ip-dns',
    category: 'IP',
    label: 'IP -> DNS Adlist',
    path: '/ip/dns/adlist',
    columns: ['url', 'ssl-verify', 'disabled', 'match-count'],
    fields: [
      { key: 'url', label: 'HTTPS Feed URL', defaultValue: 'https://raw.githubusercontent.com/StevenBlack/hosts/master/hosts' },
      { key: 'ssl-verify', label: 'SSL Verify', defaultValue: 'yes' },
    ],
    creatable: true,
    toggleable: true,
    removable: true,
    description: 'RouterOS v7 native DNS adblock feeds',
  },
  {
    id: 'fw-filter',
    category: 'IP',
    label: 'Firewall -> Filter Rules',
    path: '/ip/firewall/filter',
    columns: ['chain', 'action', 'protocol', 'dst-port', 'comment'],
    fields: [
      { key: 'chain', label: 'Chain', defaultValue: 'input' },
      { key: 'action', label: 'Action', defaultValue: 'drop' },
      { key: 'protocol', label: 'Protocol', defaultValue: 'tcp' },
      { key: 'dst-port', label: 'Dst Port' },
      { key: 'comment', label: 'Comment' },
    ],
    creatable: true,
    toggleable: true,
    removable: true,
    description: 'Input, forward, and output packet filter rules',
  },
  {
    id: 'fw-nat',
    category: 'IP',
    label: 'Firewall -> NAT Rules',
    path: '/ip/firewall/nat',
    columns: ['chain', 'action', 'out-interface-list', 'dst-port', 'comment'],
    fields: [
      { key: 'chain', label: 'Chain', defaultValue: 'srcnat' },
      { key: 'action', label: 'Action', defaultValue: 'masquerade' },
      { key: 'out-interface-list', label: 'Out IF List', defaultValue: 'WAN' },
      { key: 'comment', label: 'Comment' },
    ],
    creatable: true,
    toggleable: true,
    removable: true,
    description: 'Masquerade, srcnat, and port-forwarding dstnat rules',
  },
  {
    id: 'fw-mangle',
    category: 'IP',
    label: 'Firewall -> Mangle',
    path: '/ip/firewall/mangle',
    columns: ['chain', 'action', 'new-routing-mark', 'per-connection-classifier', 'comment'],
    fields: [{ key: 'comment', label: 'Comment' }],
    creatable: false,
    toggleable: true,
    removable: true,
    description: 'Policy routing, PCC connection marking, and MSS clamping',
  },
  {
    id: 'fw-addrlist',
    category: 'IP',
    label: 'Firewall -> Address Lists',
    path: '/ip/firewall/address-list',
    columns: ['list', 'address', 'timeout', 'disabled', 'comment'],
    fields: [
      { key: 'list', label: 'List Name', defaultValue: 'LOCAL_BYPASS' },
      { key: 'address', label: 'IP / CIDR' },
      { key: 'comment', label: 'Comment' },
    ],
    creatable: true,
    toggleable: true,
    removable: true,
    description: 'Reusable IP address groups for firewall and mangle',
  },
  {
    id: 'ip-route',
    category: 'IP',
    label: 'IP -> Routes',
    path: '/ip/route',
    columns: ['dst-address', 'gateway', 'routing-table', 'distance', 'active'],
    fields: [
      { key: 'dst-address', label: 'Dst Address', defaultValue: '0.0.0.0/0' },
      { key: 'gateway', label: 'Gateway' },
      { key: 'routing-table', label: 'Routing Table', defaultValue: 'main' },
      { key: 'distance', label: 'Distance', defaultValue: '1' },
      { key: 'comment', label: 'Comment' },
    ],
    creatable: true,
    toggleable: true,
    removable: true,
    description: 'Static and dynamic FIB routing entries',
  },
  {
    id: 'ip-service',
    category: 'IP',
    label: 'IP -> Services',
    path: '/ip/service',
    columns: ['name', 'port', 'address', 'disabled'],
    fields: [
      { key: 'address', label: 'Available From' },
      { key: 'port', label: 'Port' },
    ],
    creatable: false,
    toggleable: true,
    removable: false,
    description: 'Winbox, SSH, REST/WWW, and API management services',
  },
  {
    id: 'routing-table',
    category: 'Routing',
    label: 'Routing -> Tables',
    path: '/routing/table',
    columns: ['name', 'fib', 'disabled', 'comment'],
    fields: [
      { key: 'name', label: 'Table Name', defaultValue: 'to_ISP1' },
      { key: 'fib', label: 'FIB', defaultValue: 'yes' },
      { key: 'comment', label: 'Comment' },
    ],
    creatable: true,
    toggleable: true,
    removable: true,
    description: 'RouterOS v7 explicit FIB routing tables',
  },
  {
    id: 'queue-simple',
    category: 'Queues',
    label: 'Simple Queues',
    path: '/queue/simple',
    columns: ['name', 'target', 'max-limit', 'queue', 'disabled'],
    fields: [
      { key: 'name', label: 'Name', defaultValue: 'limit-client' },
      { key: 'target', label: 'Target CIDR', defaultValue: '192.168.88.0/24' },
      { key: 'max-limit', label: 'Max Up/Down', defaultValue: '50M/100M' },
      { key: 'comment', label: 'Comment' },
    ],
    creatable: true,
    toggleable: true,
    removable: true,
    description: 'Bandwidth limits and CAKE SQM queues',
  },
  {
    id: 'sys-scheduler',
    category: 'System',
    label: 'System -> Scheduler',
    path: '/system/scheduler',
    columns: ['name', 'interval', 'next-run', 'disabled'],
    fields: [
      { key: 'name', label: 'Name' },
      { key: 'interval', label: 'Interval', defaultValue: '00:05:00' },
      { key: 'on-event', label: 'Script / Event' },
    ],
    creatable: true,
    toggleable: true,
    removable: true,
    description: 'Automated scheduled tasks and watchdog timers',
  },
  {
    id: 'tool-netwatch',
    category: 'Tools',
    label: 'Tools -> Netwatch',
    path: '/tool/netwatch',
    columns: ['host', 'type', 'status', 'since', 'comment'],
    fields: [
      { key: 'host', label: 'Target IP', defaultValue: '1.1.1.1' },
      { key: 'type', label: 'Probe Type', defaultValue: 'icmp' },
      { key: 'interval', label: 'Interval', defaultValue: '00:00:10' },
      { key: 'comment', label: 'Comment' },
    ],
    creatable: true,
    toggleable: true,
    removable: true,
    description: 'Automated uplink and host reachability monitors',
  },
  {
    id: 'sys-logs',
    category: 'System',
    label: 'System -> Logs',
    path: '/log',
    columns: ['time', 'topics', 'message'],
    fields: [],
    creatable: false,
    toggleable: false,
    removable: false,
    description: 'Live RouterOS system, firewall, and auth log buffer',
  },
];

export function validateWinboxMenuPath(rawPath: string): string {
  const normalized = rawPath.trim().startsWith('/') ? rawPath.trim() : `/${rawPath.trim()}`;
  if (
    normalized.length < 2 ||
    normalized.length > 128 ||
    !/^\/[a-zA-Z0-9_-]+(?:\/[a-zA-Z0-9_-]+)*$/.test(normalized) ||
    normalized.includes('..')
  ) {
    throw new Error('Invalid RouterOS menu path. Example: /ip/address or /routing/bgp/connection');
  }
  return normalized;
}

export function menuPathToCliPrefix(menuPath: string): string {
  return validateWinboxMenuPath(menuPath).replaceAll('/', ' ').trim();
}

export function validateRowId(id: string): string {
  const clean = id.trim();
  if (!clean || clean.length > 64 || !/^[*a-zA-Z0-9_.:-]+$/.test(clean)) {
    throw new Error('Invalid RouterOS record ID');
  }
  return clean;
}

export function buildMenuAddCommand(menuPath: string, payload: Record<string, string>): string {
  const prefix = `/${menuPathToCliPrefix(menuPath)}`;
  const args = Object.entries(payload)
    .filter(([, v]) => v !== '')
    .map(([k, v]) => `${k}=${quoteRouterOs(v)}`);
  return `${prefix} add ${args.join(' ')}`.trim();
}

export function buildMenuSetCommand(menuPath: string, id: string, patch: Record<string, string>): string {
  const prefix = `/${menuPathToCliPrefix(menuPath)}`;
  const cleanId = validateRowId(id);
  const args = Object.entries(patch).map(([k, v]) => `${k}=${quoteRouterOs(v)}`);
  return `${prefix} set ${cleanId} ${args.join(' ')}`.trim();
}

export function buildMenuRemoveCommand(menuPath: string, id: string): string {
  const prefix = `/${menuPathToCliPrefix(menuPath)}`;
  return `${prefix} remove ${validateRowId(id)}`;
}
