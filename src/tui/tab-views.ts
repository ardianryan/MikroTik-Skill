import chalk from 'chalk';
import { truncate, padRight, renderGauge, formatBytes } from './utils.js';
import { listProfiles } from '../config/profile.js';
import type { FleetStore } from '../config/fleet.js';
import type { AuditItem, InterfaceItem, InterfaceTrafficMonitor } from '../client/types.js';
import type { LintResult } from '../safety/linter.js';
import type { WireGuardProvisionResult } from '../safety/wireguard.js';
import { ConfigSanitizer } from '../safety/sanitizer.js';
import { renderAttributionFooter, type AddRouterForm } from './gateway-view.js';
import {
  renderNocDoctorContent,
  renderV7HubContent,
  type NocViewContext,
} from './noc-view.js';
import { renderWinboxContent, type WinboxState } from './winbox-view.js';
import { TerminalScreen } from './screen.js';

export type TuiTab =
  | 'telemetry'
  | 'audit'
  | 'pcc'
  | 'wireguard'
  | 'hotspot'
  | 'monitor'
  | 'fleet'
  | 'linter'
  | 'profiles'
  | 'noc'
  | 'v7hub'
  | 'winbox';

export interface NavItem {
  id: TuiTab;
  title: string;
  icon: string;
  shortcut: string;
}

export const NAV_ITEMS: NavItem[] = [
  { id: 'telemetry', title: 'System Telemetry', icon: '📊', shortcut: '1' },
  { id: 'audit', title: '10-Pillar Audit', icon: '🛡️', shortcut: '2' },
  { id: 'pcc', title: 'Multi-WAN PCC', icon: '🔀', shortcut: '3' },
  { id: 'wireguard', title: 'WireGuard Studio', icon: '🔑', shortcut: '4' },
  { id: 'hotspot', title: 'Hotspot Studio', icon: '📶', shortcut: '5' },
  { id: 'monitor', title: 'Traffic Monitor', icon: '📈', shortcut: '6' },
  { id: 'fleet', title: 'Fleet & Multi-Router', icon: '🖧', shortcut: '7' },
  { id: 'linter', title: 'Config Linter', icon: '🔍', shortcut: '8' },
  { id: 'profiles', title: 'Profiles & MCP', icon: '⚙️', shortcut: '9' },
  { id: 'noc', title: 'NOC Doctor', icon: '🩺', shortcut: '0' },
  { id: 'v7hub', title: 'RouterOS v7 Hub', icon: '⚡', shortcut: 'v' },
  { id: 'winbox', title: 'Winbox 1:1 Explorer', icon: '🪟', shortcut: 'w' },
];

export function renderHeader(
  screen: TerminalScreen,
  cols: number,
  host: string,
  connectionStatus: 'connected' | 'connecting' | 'offline',
  targetName: string,
  boardModel: string,
  routerOsVersion: string
): void {
  const title = ' MikroTik NetDevOps Suite v2.0.0 ';
  const connBadge =
    connectionStatus === 'connected'
      ? chalk.bgGreen.black(' ONLINE ')
      : connectionStatus === 'connecting'
      ? chalk.bgYellow.black(' CONNECTING ')
      : chalk.bgRed.white(' OFFLINE ');

  const activeRouterName = chalk.bold.cyan(`[${targetName.toUpperCase()}]`);
  const hardwareBadge = chalk.gray(`| HW: ${chalk.cyan(boardModel)} | OS: ${chalk.cyan(routerOsVersion)}`);
  const targetBadge = chalk.gray(`| Target: ${activeRouterName} ${chalk.white(host)}`);

  screen.moveTo(1, 1);
  screen.drawBox(1, 1, 3, cols, {
    borderColor: chalk.cyan,
    lines: [`${chalk.bold.cyan(title)} ${targetBadge} ${hardwareBadge}  ${connBadge}`],
  });
}

export function renderNavigation(
  screen: TerminalScreen,
  width: number,
  height: number,
  selectedNavIndex: number,
  focused: boolean
): void {
  const lines: string[] = [];
  const compact = height <= NAV_ITEMS.length * 2 + 2;
  NAV_ITEMS.forEach((item, idx) => {
    const isSelected = idx === selectedNavIndex;
    const prefix = isSelected ? chalk.cyan.bold('▶') : ' ';
    const label = `[${item.shortcut}] ${item.title}`;
    if (isSelected) {
      lines.push(chalk.bgCyan.black(` ${prefix} ${padRight(truncate(label, width - 8), width - 8)} `));
    } else {
      lines.push(chalk.white(` ${prefix} ${padRight(truncate(label, width - 8), width - 8)}`));
    }
    if (!compact) lines.push('');
  });

  screen.drawBox(4, 1, height, width, {
    title: 'NAVIGATION',
    focused,
    lines,
  });
}

export function renderFooter(screen: TerminalScreen, rows: number, cols: number): void {
  screen.moveTo(rows - 1, 1);
  const navHelp = chalk.cyan('[1-9/0/v/w] Nav');
  const paletteHelp = chalk.green('[/] Palette');
  const guideHelp = chalk.yellow('[?] Guide');
  const tabHelp = chalk.white('[Tab] Pane');
  const actionHelp = chalk.green('[Enter] Run');
  const switchHelp = chalk.magenta.bold('[l] Router');
  const quitHelp = chalk.red('[q] Quit');

  const footerText = ` ${navHelp}  ${paletteHelp}  ${guideHelp}  ${tabHelp}  ${actionHelp}  ${switchHelp}  ${quitHelp} `;
  const paddedFooter = padRight(truncate(footerText, cols), cols);
  screen.write(chalk.bgGray.black(paddedFooter));

  renderAttributionFooter(screen, rows, cols);
}

export interface LiveTrafficSample {
  iface: InterfaceItem;
  traffic: InterfaceTrafficMonitor;
}

export interface TabViewsContext extends NocViewContext {
  cpuLoad: number;
  totalMemory: number;
  freeMemory: number;
  boardModel: string;
  routerOsVersion: string;
  uptime: string;
  isAuditing: boolean;
  auditFindings: AuditItem[];
  auditSelectedIndex: number;
  trafficSamples: LiveTrafficSample[];
  isLoadingTraffic: boolean;
  wizardResult: string | null;
  wireguardResult: WireGuardProvisionResult | null;
  wizardData: Record<string, string>;
  wizardMode: 'pcc' | 'wireguard' | 'hotspot' | 'add-router' | null;
  fleetStore: FleetStore;
  selectedFleetIndex: number;
  addRouterForm: AddRouterForm;
  addRouterField: number;
  lintResult: LintResult | null;
  lintIndex: number;
  winboxState: WinboxState;
}

export function renderTelemetryContent(lines: string[], width: number, ctx: TabViewsContext): void {
  if (ctx.offline) {
    lines.push('Offline tools — no router connection is opened.', 'Choose PCC, WireGuard, Hotspot, or Config Linter.', 'Router telemetry is unavailable in offline mode.');
    return;
  }
  lines.push(chalk.cyan.bold('Hardware Architecture & Resource Utilization:'));
  lines.push('');

  const cpuGauge = renderGauge(ctx.cpuLoad, 20);
  const cpuLine = `  CPU Utilization : [${chalk.yellow(cpuGauge)}] ${chalk.bold(`${ctx.cpuLoad}%`)}`;
  lines.push(cpuLine);

  const memPercent = ctx.totalMemory > 0 ? ((ctx.totalMemory - ctx.freeMemory) / ctx.totalMemory) * 100 : 0;
  const memGauge = renderGauge(memPercent, 20);
  const memLine = `  Memory Usage    : [${chalk.green(memGauge)}] ${formatBytes(ctx.totalMemory - ctx.freeMemory)} / ${formatBytes(ctx.totalMemory)} (${Math.round(memPercent)}%)`;
  lines.push(memLine);

  lines.push(`  Board Model     : ${chalk.bold.white(ctx.boardModel)}`);
  lines.push(`  RouterOS Kernel : ${chalk.bold.white(ctx.routerOsVersion)}`);
  lines.push(`  System Uptime   : ${chalk.bold.white(ctx.uptime)}`);
  lines.push('');
  lines.push(chalk.gray('─'.repeat(Math.max(10, width - 8))));
  lines.push(chalk.yellow.bold('Quick NOC Actions (Easier than Winbox):'));
  lines.push(`  ${chalk.cyan('[0]')} NOC Doctor (Auto Crash/Error/Thermal/Link Audit)`);
  lines.push(`  ${chalk.cyan('[2]')} 10-Pillar Security Audit + [f] Safe Auto-Fix`);
  lines.push(`  ${chalk.cyan('[6]')} Live Port Traffic & Errors   ${chalk.cyan('[v]')} v7 Hub (WG/Docker/CAKE/PoE)`);
  lines.push(chalk.gray('Press [/] for Command Palette, [?] for Beginner Guide, or [r] to refresh.'));
}

export function renderAuditContent(lines: string[], ctx: TabViewsContext): void {
  lines.push(chalk.cyan.bold('10-Pillar Certified Security Audit Engine:'));
  lines.push(chalk.gray('Evaluates DNS resolvers, open service ports, IPv6 parity, bridge STP, and Mangle leaks.'));
  lines.push('');

  if (ctx.isAuditing) {
    lines.push(chalk.yellow.bold('⏳ Auditing live router security posture... please wait...'));
    return;
  }

  if (ctx.auditFindings.length === 0) {
    lines.push(chalk.white('No active audit results loaded.'));
    lines.push('');
    lines.push(chalk.bgCyan.black(' Press [Space] or [Enter] to run 10-Pillar Audit against active router '));
    return;
  }

  lines.push(chalk.bold(`Audit Complete — ${ctx.auditFindings.length} Checks  ([↑/↓] Inspect, [f] Safe-Fix, [Space] Re-run):`));
  lines.push('');

  const sel = Math.max(0, Math.min(ctx.auditSelectedIndex, ctx.auditFindings.length - 1));
  const start = Math.max(0, sel - 3);
  const windowItems = ctx.auditFindings.slice(start, start + 6);

  windowItems.forEach((f, offset) => {
    const idx = start + offset;
    const pointer = idx === sel ? chalk.cyan.bold('▶ ') : '  ';
    const badge =
      f.status === 'CRITICAL'
        ? chalk.bgRed.white.bold(' CRITICAL ')
        : f.status === 'WARN'
        ? chalk.bgYellow.black.bold(' WARN ')
        : f.status === 'PASS' ? chalk.bgGreen.black.bold(' PASS ') : f.status === 'UNKNOWN' ? chalk.bgYellow.black.bold(' UNKNOWN ') : chalk.bgBlue.white.bold(' INFO ');

    const fixable = f.remediationCommand && (f.status === 'CRITICAL' || f.status === 'WARN') ? chalk.green(' [FIX]') : '';
    lines.push(`${pointer}${badge} ${chalk.bold.white(f.id || 'CHECK')}: ${f.title}${fixable}`);
  });

  const active = ctx.auditFindings[sel];
  if (active) {
    lines.push('');
    lines.push(`  Detail: ${truncate(active.detail, 72)}`);
    if (active.recommendation) lines.push(`  Rec   : ${chalk.cyan(truncate(active.recommendation, 72))}`);
    if (active.remediationCommand && (active.status === 'CRITICAL' || active.status === 'WARN')) {
      lines.push(`  ${chalk.bgGreen.black.bold(' Press [f] to Dry-Run & Safe-Fix ')} ${chalk.gray(truncate(active.remediationCommand, 48))}`);
    }
  }
}

export function renderPccContent(lines: string[], ctx: TabViewsContext): void {
  lines.push(chalk.cyan.bold('Multi-WAN PCC generator (offline)'));
  lines.push('Enter WAN names, positive weights, gateways, and LAN interface.');
  if (!ctx.wizardResult) lines.push('[Enter] Configure WANs and generate a local script');
  else {
    lines.push('Generated configuration — review before applying to a router.');
    lines.push(...ctx.wizardResult.split('\n').slice(0, 9).map((line) => ConfigSanitizer.sanitizeText(line)));
  }
}

export function renderWireguardContent(lines: string[], ctx: TabViewsContext): void {
  lines.push(chalk.cyan.bold('WireGuard client provisioning (offline)'));
  if (!ctx.wireguardResult) lines.push('[Enter] Configure client and server public key');
  else {
    lines.push('WireGuard Keys Provisioned');
    lines.push(`Client public key: ${ctx.wireguardResult.clientPublicKey}`);
    lines.push('Private and preshared keys: hidden; export provisioning files to use.');
    lines.push(ConfigSanitizer.sanitizeText(ctx.wireguardResult.routerPeerCommand));
  }
}

export function renderHotspotContent(lines: string[], ctx: TabViewsContext): void {
  lines.push(chalk.cyan.bold('Hotspot portal generator (offline)'));
  lines.push('[1] All-in-one  [2] Voucher  [3] Member  [4] Dual');
  lines.push(`Selected: ${ctx.wizardData.authModel || 'all-in-one'}`);
  lines.push('[Enter] Edit venue, model, portal DNS, authentication URL, and trial');
  if (ctx.wizardResult) lines.push(...ctx.wizardResult.split('\n'));
}

function formatRateBps(bpsRaw: number | string | undefined): string {
  const bps = Number(bpsRaw || 0);
  if (!Number.isFinite(bps) || bps <= 0) return '0 Kbps';
  if (bps >= 1_000_000_000) return `${(bps / 1_000_000_000).toFixed(2)} Gbps`;
  if (bps >= 1_000_000) return `${(bps / 1_000_000).toFixed(2)} Mbps`;
  return `${(bps / 1000).toFixed(1)} Kbps`;
}

export function renderMonitorContent(lines: string[], ctx: TabViewsContext): void {
  lines.push(chalk.cyan.bold('Interface traffic monitor'));
  if (ctx.offline) {
    lines.push('No traffic samples available in this TUI yet.');
    lines.push('Live router monitoring is unavailable in offline mode.');
    return;
  }
  if (ctx.isLoadingTraffic) {
    lines.push(chalk.yellow('⏳ Polling live interface throughput & error counters...'));
    return;
  }
  if (ctx.trafficSamples.length === 0) {
    lines.push('No traffic samples available in this TUI yet.');
    lines.push(chalk.bgCyan.black(' Press [Enter] or [r] to poll live RX/TX traffic & port errors '));
    return;
  }

  lines.push(chalk.gray('Live RouterOS port throughput, link status, flaps, and errors ([Enter]/[r] to refresh):'));
  lines.push('');
  lines.push('  Port             State   RX Rate       TX Rate       Flaps   Err');
  lines.push('  ───────────────────────────────────────────────────────────────────');
  for (const sample of ctx.trafficSamples.slice(0, 9)) {
    const running = sample.iface.running === true || sample.iface.running === 'true';
    const state = running ? chalk.green('UP  ') : chalk.red('DOWN');
    const name = padRight(truncate(sample.iface.name, 15), 15);
    const rx = padRight(formatRateBps(sample.traffic['rx-bits-per-second']), 12);
    const tx = padRight(formatRateBps(sample.traffic['tx-bits-per-second']), 12);
    const flaps = String(sample.iface['link-downs'] ?? 0).padEnd(6, ' ');
    const errs = Number(sample.iface['rx-error'] || 0) + Number(sample.iface['tx-error'] || 0);
    lines.push(`  ${chalk.bold(name)}  ${state}    ${chalk.green(rx)}  ${chalk.blue(tx)}  ${flaps}  ${errs > 0 ? chalk.red(String(errs)) : chalk.gray('0')}`);
  }
}

export { renderNocDoctorContent, renderV7HubContent, renderWinboxContent };

export function renderAddRouterWizard(lines: string[], ctx: TabViewsContext): void {
  lines.push(chalk.yellow.bold('★ Interactive Onboarding: Add Router to Fleet'));
  lines.push(chalk.gray('Credentials will be securely encrypted with AES-256 in ~/.mikrotik-skill/fleet.json'));
  lines.push('');

  const fields: Array<{ key: keyof AddRouterForm; label: string; placeholder: string; isPassword?: boolean }> = [
    { key: 'name', label: '1. Router Name Identifier', placeholder: 'e.g. noc-e60iugs, home-hex' },
    { key: 'host', label: '2. Target IP Address / Domain', placeholder: 'e.g. 192.168.88.1' },
    { key: 'preferBinary', label: '3. Transport', placeholder: 'Space toggles REST / Binary API' },
    { key: 'port', label: '4. Router Port', placeholder: '443 (HTTPS) or 8729 (API TLS)' },
    { key: 'user', label: '5. Username', placeholder: 'admin' },
    { key: 'password', label: '6. Password', placeholder: '••••••••', isPassword: true },
    { key: 'model', label: '7. Hardware Model', placeholder: 'e.g. E60iUGS (hEX S 2024)' },
  ];

  fields.forEach((f, idx) => {
    const isFocused = idx === ctx.addRouterField;
    const rawVal = f.key === 'preferBinary' ? (ctx.addRouterForm.preferBinary ? 'Binary API' : 'REST API') : String(ctx.addRouterForm[f.key] || '');
    const displayVal = f.isPassword ? '•'.repeat(rawVal.length) : rawVal;

    const cursor = isFocused ? chalk.cyan.bold(' ▶ ') : '   ';
    const labelText = isFocused ? chalk.bold.white(f.label) : chalk.gray(f.label);
    lines.push(`${cursor}${labelText}: ${displayVal || f.placeholder}${isFocused ? '█' : ''}`);
  });

  lines.push(chalk.gray('Press [Enter] for next field / save. [Up/Down] to navigate. [Esc] to cancel.'));
}

export function renderFleetContent(lines: string[], ctx: TabViewsContext): void {
  if (ctx.wizardMode === 'add-router') {
    renderAddRouterWizard(lines, ctx);
    return;
  }

  lines.push(chalk.cyan.bold('Multi-Router Fleet Inventory (~/.mikrotik-skill/fleet.json):'));
  lines.push(chalk.gray('Select any router and press [s] or [Enter] to immediately switch target without restart.'));
  lines.push('');

  const devices = ctx.fleetStore.devices;
  lines.push('  #   Status     Router Name         Target Host:Port          User     Model');
  lines.push('  ──────────────────────────────────────────────────────────────────────────────');

  devices.forEach((d, idx) => {
    const isSelected = idx === ctx.selectedFleetIndex;
    const isActive = d.name === ctx.fleetStore.activeDevice;

    const cursor = isSelected ? chalk.cyan.bold('▶ ') : '  ';
    const statusBadge = isActive ? chalk.bgGreen.black.bold(' ACTIVE ') : chalk.gray(' IDLE   ');
    const nameCol = padRight(d.name, 18);
    const hostCol = padRight(`${d.host}:${d.port}`, 24);
    const userCol = padRight(d.user, 8);
    const modelCol = chalk.gray(d.model || 'MikroTik');

    const rowText = `${cursor}${statusBadge}  ${chalk.white.bold(nameCol)}  ${chalk.cyan(hostCol)}  ${userCol} ${modelCol}`;
    if (isSelected) {
      lines.push(chalk.bgGray.black(rowText));
    } else {
      lines.push(rowText);
    }
  });

  lines.push('');
  lines.push(chalk.gray('──────────────────────────────────────────────────────────────────────────────'));
  lines.push(`  ${chalk.green.bold('[s] / [Enter]')} Switch Active   ${chalk.cyan.bold('[a]')} Add Router   ${chalk.red.bold('[d]')} Delete Router   ${chalk.yellow.bold('[r]')} Refresh`);
  lines.push('');
  lines.push(chalk.gray('Quick CLI launch shortcut: run `mtik <router-name>` anytime in your shell!'));
}

export function renderLinterContent(lines: string[], ctx: TabViewsContext): void {
  lines.push(chalk.cyan.bold('Offline RouterOS configuration linter'));
  lines.push('[Enter/o] Open .rsc file  [↑/↓] Findings  [e] Export report');
  lines.push('Static checks do not replace a live router audit.');
  if (!ctx.lintResult) {
    lines.push('No file reviewed. Choose a local configuration (maximum 128 KiB).');
    return;
  }
  const { summary, findings } = ctx.lintResult;
  lines.push(`${summary.total} findings: ${summary.critical} critical, ${summary.high} high, ${summary.warn} warnings`);
  if (!findings.length) {
    lines.push('No findings detected by the supported static checks.');
    return;
  }
  const finding = findings[ctx.lintIndex]!;
  lines.push(`Finding ${ctx.lintIndex + 1}/${findings.length}: ${finding.id} [${finding.severity}]`);
  lines.push(`Line ${finding.line}: ${finding.rule}`, finding.message, finding.rawLine, `Suggested action: ${finding.remediation}`);
}

export function renderProfilesContent(lines: string[]): void {
  lines.push(chalk.cyan.bold('Router Profiles & Model Context Protocol (MCP) Setup:'));
  lines.push(chalk.gray('Manage multi-router credentials and register MCP server in local IDEs.'));
  lines.push('');

  const profiles = listProfiles();
  lines.push(chalk.bold(`Saved Profiles (${profiles.length}):`));
  profiles.forEach((p) => {
    lines.push(`  • ${chalk.bold.white(p.name)} (${p.host})`);
  });

  lines.push('');
  lines.push(chalk.bold('IDE MCP Integrations Supported (Git / Local Build):'));
  lines.push(`  ${chalk.cyan('Cursor')}         : .cursor/mcp.json -> command: mtik-mcp (or node dist/mcp/index.js)`);
  lines.push(`  ${chalk.cyan('Antigravity')}    : ~/.gemini/config/mcp_config.json + skills synced from Git`);
  lines.push(`  ${chalk.cyan('Claude Desktop')} : claude_desktop_config.json`);
  lines.push(`  ${chalk.cyan('Windsurf')}       : ~/.codeium/windsurf/mcp_config.json`);
  lines.push('');
  lines.push(chalk.gray('Auto-install via Git repo: `mtik install-mcp --global` or `./install.sh`'));
}
