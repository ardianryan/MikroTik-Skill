import chalk from 'chalk';
import type { TuiTab } from './tab-views.js';
import { padRight, truncate } from './utils.js';

export interface PaletteAction {
  id: string;
  label: string;
  description: string;
  keywords: string;
  tab?: TuiTab;
  offlineAllowed: boolean;
}

export const PALETTE_ACTIONS: PaletteAction[] = [
  {
    id: 'winbox-explorer',
    label: 'Winbox 1:1 Menu Explorer (All RouterOS v7 Menus + Ping/Torch)',
    description: 'Browse Interfaces, Bridge, Firewall, NAT, Mangle, Routes, PPP, Queues & custom paths',
    keywords: 'winbox explorer menu firewall nat route bridge interface ppp ping torch',
    tab: 'winbox',
    offlineAllowed: true,
  },
  {
    id: 'run-noc-doctor',
    label: 'Run NOC Failure & Error Audit (NOC Doctor)',
    description: 'Scan crashes, brute-force logs, thermal/flash, link flaps, WG, Netwatch & FastTrack',
    keywords: 'noc doctor audit error crash fail log health thermal cpu disk bug diagnose',
    tab: 'noc',
    offlineAllowed: false,
  },
  {
    id: 'run-security-audit',
    label: 'Run 10-Pillar Security Audit',
    description: 'Check DNS open resolver, Winbox/API exposure, IPv6, RSTP, DAI, and Mangle order',
    keywords: 'security audit firewall dns winbox port dai bridge stp',
    tab: 'audit',
    offlineAllowed: false,
  },
  {
    id: 'live-traffic-monitor',
    label: 'Live Interface Traffic & Errors',
    description: 'Watch real-time RX/TX bps, UP/DOWN ports, link flaps, and packet errors',
    keywords: 'traffic monitor bandwidth speed interface rx tx drop error',
    tab: 'monitor',
    offlineAllowed: false,
  },
  {
    id: 'v7-wireguard',
    label: 'RouterOS v7: Live WireGuard Peers & Handshakes',
    description: 'Check active VPN tunnels, endpoints, and stale handshakes',
    keywords: 'wireguard vpn tunnel peer handshake v7',
    tab: 'v7hub',
    offlineAllowed: false,
  },
  {
    id: 'v7-containers',
    label: 'RouterOS v7: Docker Containers Control',
    description: 'Inspect running/stopped containers and safely restart with 30s watchdog',
    keywords: 'docker container restart start stop pihole cloudflared v7',
    tab: 'v7hub',
    offlineAllowed: false,
  },
  {
    id: 'v7-adlist',
    label: 'RouterOS v7: DNS Adblock (Adlist) & DoH',
    description: 'View active DNS adlists, DoH verification, and add blocklist feeds',
    keywords: 'adblock adlist dns doh privacy filter v7',
    tab: 'v7hub',
    offlineAllowed: false,
  },
  {
    id: 'v7-cake',
    label: 'RouterOS v7: CAKE SQM Anti-Bufferbloat',
    description: 'Eliminate latency spikes and bufferbloat with guided CAKE QoS provisioning',
    keywords: 'cake qos queue slow lag ping gaming bufferbloat bandwidth v7',
    tab: 'v7hub',
    offlineAllowed: false,
  },
  {
    id: 'v7-poe',
    label: 'RouterOS v7: PoE Power & Netwatch Failover',
    description: 'Check PoE watts/faults, power-cycle AP/CCTV ports, and Netwatch targets',
    keywords: 'poe power cycle restart ap camera netwatch failover v7',
    tab: 'v7hub',
    offlineAllowed: false,
  },
  {
    id: 'quick-rollback',
    label: 'Quick Rollback (Undo Last Applied Router Change)',
    description: 'Preview and execute the saved rollback script for the latest change with 30s Watchdog',
    keywords: 'rollback undo revert restore fail recovery safe',
    offlineAllowed: false,
  },
  {
    id: 'gen-pcc',
    label: 'Multi-WAN PCC Load Balancer Generator',
    description: 'Compute asymmetric multi-ISP weights and generate clean RouterOS v7 Mangle/FIB script',
    keywords: 'pcc dual wan multi isp load balance failover generator',
    tab: 'pcc',
    offlineAllowed: true,
  },
  {
    id: 'gen-wireguard',
    label: 'WireGuard Client & QR Provisioner',
    description: 'Generate Curve25519 keys, client .conf, router peer command, and private export',
    keywords: 'wireguard client qr keypair road warrior generator',
    tab: 'wireguard',
    offlineAllowed: true,
  },
  {
    id: 'gen-hotspot',
    label: 'Hotspot Captive Portal Generator',
    description: 'Generate Voucher, Member, Dual, or Social captive portal HTML + Walled Garden script',
    keywords: 'hotspot captive portal voucher wifi guest login html',
    tab: 'hotspot',
    offlineAllowed: true,
  },
  {
    id: 'lint-rsc',
    label: 'Config Linter (.rsc Offline Security Scan)',
    description: 'Detect plaintext secrets, v6 syntax, missing FIB tables, and firewall order bugs',
    keywords: 'lint rsc config check secret password script audit',
    tab: 'linter',
    offlineAllowed: true,
  },
  {
    id: 'fleet-switch',
    label: 'Fleet & Multi-Router Inventory',
    description: 'Add, remove, or switch active MikroTik routers in AES-256 encrypted fleet',
    keywords: 'fleet router switch add delete inventory multi',
    tab: 'fleet',
    offlineAllowed: true,
  },
];

export function filterPaletteActions(query: string, offline: boolean): PaletteAction[] {
  const tokens = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  return PALETTE_ACTIONS.filter((action) => {
    if (offline && !action.offlineAllowed) return false;
    if (tokens.length === 0) return true;
    const haystack = `${action.label} ${action.description} ${action.keywords}`.toLowerCase();
    return tokens.every((tok) => haystack.includes(tok));
  });
}

export function renderCommandPaletteLines(query: string, selectedIndex: number, offline: boolean, width: number): string[] {
  const matches = filterPaletteActions(query, offline);
  const lines: string[] = [];
  lines.push(chalk.cyan.bold('⚡ Quick Command Palette — Type what you want to do (e.g. "slow", "error", "poe", "adblock")'));
  lines.push(`  Search: ${chalk.bgBlack.white(` ${query}█ `)}  ${chalk.gray(`(${matches.length} matching actions)`)}`);
  lines.push('');

  if (matches.length === 0) {
    lines.push(chalk.yellow('  No matching command found. Try keywords like: audit, error, cake, wireguard, poe, lint.'));
  } else {
    matches.slice(0, 10).forEach((item, idx) => {
      const active = idx === selectedIndex;
      const prefix = active ? chalk.cyan.bold(' ▶ ') : '   ';
      const title = truncate(item.label, Math.max(20, width - 10));
      lines.push(active ? chalk.bgCyan.black(`${prefix}${padRight(title, Math.max(20, width - 8))}`) : chalk.white(`${prefix}${title}`));
      if (active) {
        lines.push(`     ${chalk.gray(truncate(item.description, Math.max(20, width - 10)))}`);
      }
    });
  }

  lines.push('');
  lines.push(chalk.gray('  [↑/↓] Select   [Enter] Run Action   [Backspace] Edit   [Esc] Close Palette'));
  return lines;
}

export function renderHelpGuideLines(width: number): string[] {
  const lines: string[] = [];
  lines.push(chalk.cyan.bold('🧭 MikroTik TUI Guide — Designed for Both Beginners & Pro NOCs'));
  lines.push(chalk.gray(truncate('Stop hunting through nested Winbox windows. Pick what you need by goal:', width - 4)));
  lines.push('');
  lines.push(chalk.yellow.bold('  Everyday NOC Goals ("What do you want to fix today?")'));
  lines.push(`  • ${chalk.bold('Router crashes, lag, or errors?')}   Press ${chalk.cyan('[0]')} NOC Doctor -> [Enter] to auto-diagnose`);
  lines.push(`  • ${chalk.bold('Check firewall & security leaks?')}  Press ${chalk.cyan('[2]')} 10-Pillar Audit -> [f] to safe-fix`);
  lines.push(`  • ${chalk.bold('See real-time port speed/errors?')}  Press ${chalk.cyan('[6]')} Traffic Monitor -> [Enter] to poll`);
  lines.push(`  • ${chalk.bold('Control v7 WG/Docker/CAKE/PoE?')}    Press ${chalk.cyan('[v]')} RouterOS v7 Hub -> [1..5]`);
  lines.push(`  • ${chalk.bold('Dual-ISP load balance / VPN / WiFi?')} Press ${chalk.cyan('[3]')} PCC, ${chalk.cyan('[4]')} WireGuard, ${chalk.cyan('[5]')} Hotspot`);
  lines.push(`  • ${chalk.bold('Not sure where a setting lives?')}   Press ${chalk.cyan('[/]')} or ${chalk.cyan('[Ctrl+K]')} to search by plain goal`);
  lines.push('');
  lines.push(chalk.yellow.bold('  Safety Guarantee (Zero Blind Changes)'));
  lines.push('  • All live fixes first show a Dry-Run Diff + Rollback command before touching the router.');
  lines.push('  • Applying a live change automatically arms a 30-second Safe-Mode Watchdog.');
  lines.push('');
  lines.push(chalk.gray('  Press [Esc] or [?] to close this guide.'));
  return lines;
}
