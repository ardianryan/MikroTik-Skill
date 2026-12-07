import chalk from 'chalk';
import type {
  AdlistItem,
  ContainerItem,
  DnsSettings,
  NetwatchItem,
  PoeItem,
  QueueItem,
  WireguardInterfaceItem,
  WireguardPeerItem,
} from '../client/types.js';
import type { NocReport, NocSeverity } from '../safety/noc-doctor.js';
import { ConfigSanitizer } from '../safety/sanitizer.js';
import { padRight, truncate } from './utils.js';

export type V7SubTab = 'wireguard' | 'containers' | 'adlist' | 'cake' | 'poe';

export interface V7HubSnapshot {
  fetchedAt: string;
  wgInterfaces: WireguardInterfaceItem[];
  wgPeers: WireguardPeerItem[];
  containers: ContainerItem[];
  adlists: AdlistItem[];
  dns: DnsSettings;
  queues: QueueItem[];
  poe: PoeItem[];
  netwatch: NetwatchItem[];
}

export interface PendingSafeMutation {
  title: string;
  targetName: string;
  command: string;
  rollback: string;
  reason: string;
  findingId?: string;
  risk: 'LOW' | 'MEDIUM' | 'HIGH';
  execute: () => Promise<string>;
}

export interface NocViewContext {
  offline: boolean;
  isDiagnosing: boolean;
  nocReport: NocReport | null;
  nocMode: 'findings' | 'logs';
  nocSelectedIndex: number;
  v7SubTab: V7SubTab;
  v7SelectedIndex: number;
  isLoadingV7: boolean;
  v7Snapshot: V7HubSnapshot | null;
  lastActionResult: string | null;
}

function severityBadge(severity: NocSeverity): string {
  switch (severity) {
    case 'CRITICAL':
      return chalk.bgRed.white.bold(' CRITICAL ');
    case 'HIGH':
      return chalk.bgMagenta.white.bold(' HIGH ');
    case 'WARN':
      return chalk.bgYellow.black.bold(' WARN ');
    case 'INFO':
      return chalk.bgBlue.white.bold(' INFO ');
    case 'OK':
      return chalk.bgGreen.black.bold(' OK ');
  }
}

export function renderNocDoctorContent(lines: string[], width: number, ctx: NocViewContext): void {
  const maxW = Math.max(30, width - 6);
  lines.push(chalk.cyan.bold('🩺 NOC Doctor — Automatic System Failure, Crash & Log Forensic Audit'));

  if (ctx.offline) {
    lines.push(chalk.yellow('Offline mode active — router connection is required to run NOC Doctor.'));
    lines.push('Use [8] Config Linter to inspect local .rsc scripts offline, or restart without --offline.');
    return;
  }

  if (ctx.isDiagnosing) {
    lines.push('');
    lines.push(chalk.yellow.bold('⏳ Scanning hardware, thermal sensors, crash dumps, logs, routes, WireGuard & PoE...'));
    return;
  }

  if (!ctx.nocReport) {
    lines.push(chalk.gray('Detects kernel crashes (autosupout.rif), brute-force attacks, rogue DHCP, link flaps,'));
    lines.push(chalk.gray('overheating, FastTrack+Mangle conflicts, stale WireGuard tunnels, and stopped containers.'));
    lines.push('');
    lines.push(chalk.bgCyan.black(' Press [Enter] or [Space] to run full NOC Failure Audit '));
    return;
  }

  const r = ctx.nocReport;
  const s = r.summary;
  const healthBadge =
    r.overallHealth === 'CRITICAL'
      ? chalk.bgRed.white.bold(' CRITICAL ')
      : r.overallHealth === 'DEGRADED'
      ? chalk.bgYellow.black.bold(' DEGRADED ')
      : chalk.bgGreen.black.bold(' HEALTHY ');

  const tempStr = s.maxTempC !== null ? `${s.maxTempC}°C` : 'N/A';
  const hddStr = s.hddFreePercent !== null ? `${s.hddFreePercent}% free` : 'N/A';
  lines.push(
    `Status: ${healthBadge}  CPU: ${chalk.bold(`${s.cpuLoad}%`)}  RAM: ${chalk.bold(`${s.memoryUsedPercent}%`)}  Flash: ${chalk.bold(hddStr)}  Temp: ${chalk.bold(tempStr)}`
  );
  lines.push(
    `Links: ${chalk.green(`${s.activeInterfaces}/${s.totalInterfaces} UP`)}  Netwatch Down: ${s.netwatchDown > 0 ? chalk.red(String(s.netwatchDown)) : chalk.green('0')}  WG Stale: ${s.wgPeersStale > 0 ? chalk.yellow(`${s.wgPeersStale}/${s.wgPeersTotal}`) : chalk.green(`0/${s.wgPeersTotal}`)}  Containers: ${chalk.cyan(`${s.containersRunning} run / ${s.containersStopped} stop`)}`
  );
  lines.push(
    `View: ${ctx.nocMode === 'findings' ? chalk.bgCyan.black(' [g] Findings ') : chalk.gray(' [g] Findings ')} ${ctx.nocMode === 'logs' ? chalk.bgCyan.black(' [g] Error Logs ') : chalk.gray(' [g] Error Logs ')}   ${chalk.gray('[↑/↓] Select  [f] Safe Auto-Fix  [e] Export MD  [Enter] Re-scan')}`
  );
  lines.push(chalk.gray('─'.repeat(Math.min(maxW, 78))));

  if (ctx.nocMode === 'logs') {
    if (r.logSignatures.length > 0) {
      lines.push(chalk.yellow.bold('Detected Incident Signatures:'));
      r.logSignatures.slice(0, 4).forEach((sig) => {
        lines.push(`  ${severityBadge(sig.severity)} ${chalk.bold(sig.signature)} (${sig.count}x)`);
      });
      lines.push('');
    }
    lines.push(chalk.cyan.bold(`Recent Error / Warning Logs (${r.recentErrors.length}):`));
    if (r.recentErrors.length === 0) {
      lines.push(chalk.green('  No recent error, critical, or warning log entries found.'));
    } else {
      r.recentErrors.slice(0, 8).forEach((entry) => {
        lines.push(truncate(`  ${chalk.gray(entry.time)} ${chalk.yellow(`[${entry.topics}]`)} ${ConfigSanitizer.sanitizeText(entry.message)}`, maxW));
      });
    }
    return;
  }

  const findings = r.findings;
  const selectedIdx = Math.max(0, Math.min(ctx.nocSelectedIndex, findings.length - 1));
  const start = Math.max(0, selectedIdx - 2);
  const windowItems = findings.slice(start, start + 5);

  windowItems.forEach((f, offset) => {
    const idx = start + offset;
    const isSel = idx === selectedIdx;
    const pointer = isSel ? chalk.cyan.bold('▶ ') : '  ';
    const fixTag = f.autoFix ? chalk.green(' [FIX]') : '';
    lines.push(truncate(`${pointer}${severityBadge(f.severity)} ${chalk.bold(f.id)}: ${f.title}${fixTag}`, maxW));
  });

  const selected = findings[selectedIdx];
  if (selected) {
    lines.push(chalk.gray('─'.repeat(Math.min(maxW, 78))));
    lines.push(truncate(`${chalk.yellow('Why it matters (Noob):')} ${selected.plainImpact}`, maxW));
    lines.push(truncate(`${chalk.cyan('Root cause (Pro):')} ${selected.technicalDetail}`, maxW));
    lines.push(truncate(`${chalk.green('Recommended action:')} ${selected.recommendation}`, maxW));
    if (selected.autoFix) {
      lines.push(truncate(`${chalk.bgGreen.black.bold(' Press [f] to Safe-Fix ')} ${selected.autoFix.title} (${selected.autoFix.risk} risk, 30s Watchdog)`, maxW));
    }
  }
}

export function renderV7HubContent(lines: string[], width: number, ctx: NocViewContext): void {
  const maxW = Math.max(30, width - 6);
  lines.push(chalk.cyan.bold('⚡ RouterOS v7 Control Hub — Fast Winbox Alternative'));

  if (ctx.offline) {
    lines.push(chalk.yellow('Offline mode active — connect to a router to manage live v7 services.'));
    lines.push('Offline generators are ready on tabs [3] PCC, [4] WireGuard, [5] Hotspot, [8] Linter.');
    return;
  }

  const tabs: Array<{ key: string; id: V7SubTab; label: string }> = [
    { key: '1', id: 'wireguard', label: 'WireGuard' },
    { key: '2', id: 'containers', label: 'Docker' },
    { key: '3', id: 'adlist', label: 'DNS Adlist' },
    { key: '4', id: 'cake', label: 'CAKE QoS' },
    { key: '5', id: 'poe', label: 'PoE/Netwatch' },
  ];

  const bar = tabs
    .map((t) => (ctx.v7SubTab === t.id ? chalk.bgCyan.black.bold(` [${t.key}] ${t.label} `) : chalk.gray(` [${t.key}] ${t.label} `)))
    .join(' ');
  lines.push(bar);

  if (ctx.lastActionResult) {
    lines.push(truncate(chalk.green(`✔ ${ctx.lastActionResult}`), maxW));
  }

  if (ctx.isLoadingV7) {
    lines.push('');
    lines.push(chalk.yellow('⏳ Fetching live RouterOS v7 state...'));
    return;
  }

  if (!ctx.v7Snapshot) {
    lines.push('');
    lines.push(chalk.bgCyan.black(' Press [Enter] to load live WireGuard, Docker, DNS Adlist, CAKE & PoE state '));
    return;
  }

  const snap = ctx.v7Snapshot;
  lines.push(chalk.gray(`Synced at ${snap.fetchedAt}  |  [1-5] Switch module  [↑/↓] Select  [Enter] Refresh`));
  lines.push(chalk.gray('─'.repeat(Math.min(maxW, 78))));

  if (ctx.v7SubTab === 'wireguard') {
    lines.push(chalk.bold(`WireGuard Interfaces (${snap.wgInterfaces.length}) & Live Peers (${snap.wgPeers.length}):`));
    if (snap.wgPeers.length === 0) {
      lines.push(chalk.gray('  No WireGuard peers configured. Use [4] WireGuard Studio to provision a Road-Warrior peer.'));
      return;
    }
    snap.wgPeers.slice(0, 8).forEach((p, idx) => {
      const sel = idx === ctx.v7SelectedIndex ? chalk.cyan.bold('▶ ') : '  ';
      const label = padRight(p.name || p.comment || p['allowed-address'] || 'peer', 20);
      const endpoint = padRight(p['endpoint-address'] ? `${p['endpoint-address']}:${p['endpoint-port'] || ''}` : 'roaming', 22);
      const hs = p['last-handshake'] || 'never';
      lines.push(truncate(`${sel}${chalk.white.bold(label)}  IF:${p.interface || 'wg0'}  EP:${endpoint}  Handshake:${chalk.cyan(hs)}`, maxW));
    });
    return;
  }

  if (ctx.v7SubTab === 'containers') {
    lines.push(chalk.bold(`Docker Containers (${snap.containers.length}):  ${chalk.green('[x] Guarded Restart Selected')}`));
    if (snap.containers.length === 0) {
      lines.push(chalk.gray('  No containers installed on this router.'));
      return;
    }
    snap.containers.slice(0, 8).forEach((c, idx) => {
      const sel = idx === ctx.v7SelectedIndex ? chalk.cyan.bold('▶ ') : '  ';
      const running = (c.status || '').toLowerCase() === 'running';
      const badge = running ? chalk.bgGreen.black(' RUNNING ') : chalk.bgYellow.black(` ${(c.status || 'STOPPED').toUpperCase()} `);
      lines.push(truncate(`${sel}${badge} ${chalk.bold(c.name || c.comment || c.tag || c['.id'] || 'container')}  veth:${c.interface || '-'}  root:${c['root-dir'] || '-'}`, maxW));
    });
    return;
  }

  if (ctx.v7SubTab === 'adlist') {
    const doh = snap.dns['use-doh-server'] ? chalk.green(snap.dns['use-doh-server']) : chalk.gray('Disabled');
    const verify = snap.dns['verify-doh-cert'] === true || snap.dns['verify-doh-cert'] === 'true' || snap.dns['verify-doh-cert'] === 'yes';
    lines.push(`DoH Server: ${doh}  |  Verify Cert: ${verify ? chalk.green('YES') : chalk.yellow('NO')}`);
    lines.push(chalk.bold(`DNS Adlists (${snap.adlists.length}):  ${chalk.green('[a] Add HTTPS Adlist Feed (Guarded)')}`));
    if (snap.adlists.length === 0) {
      lines.push(chalk.gray('  No DNS adlists configured. Press [a] to add a network-wide adblock feed.'));
      return;
    }
    snap.adlists.slice(0, 7).forEach((a, idx) => {
      const sel = idx === ctx.v7SelectedIndex ? chalk.cyan.bold('▶ ') : '  ';
      const active = !(a.disabled === true || a.disabled === 'true');
      const badge = active ? chalk.green('[ON] ') : chalk.red('[OFF]');
      lines.push(truncate(`${sel}${badge} ${a.url}`, maxW));
    });
    return;
  }

  if (ctx.v7SubTab === 'cake') {
    lines.push(chalk.bold(`Simple Queues & CAKE SQM (${snap.queues.length}):  ${chalk.green('[c] Provision CAKE Anti-Bufferbloat (Guarded)')}`));
    if (snap.queues.length === 0) {
      lines.push(chalk.gray('  No simple queues active. Press [c] to deploy CAKE SQM for low-latency gaming/calls.'));
      return;
    }
    snap.queues.slice(0, 8).forEach((q, idx) => {
      const sel = idx === ctx.v7SelectedIndex ? chalk.cyan.bold('▶ ') : '  ';
      lines.push(truncate(`${sel}${chalk.bold(padRight(q.name, 16))} Target:${padRight(q.target || '-', 16)} Max:${chalk.green(q['max-limit'] || '-')} Queue:${chalk.cyan(q.queue || 'default')}`, maxW));
    });
    return;
  }

  lines.push(chalk.bold(`PoE Ports (${snap.poe.length}) & Netwatch (${snap.netwatch.length}):  ${chalk.green('[p] Power-Cycle Selected PoE (Guarded)')}`));
  if (snap.poe.length === 0 && snap.netwatch.length === 0) {
    lines.push(chalk.gray('  No PoE ports or Netwatch monitors reported on this router.'));
    return;
  }
  snap.poe.slice(0, 5).forEach((p, idx) => {
    const sel = idx === ctx.v7SelectedIndex ? chalk.cyan.bold('▶ ') : '  ';
    lines.push(truncate(`${sel}PoE ${chalk.bold(padRight(p.name || 'port', 10))} Status:${chalk.cyan(p['poe-out-status'] || 'off')}  ${p['poe-voltage'] || '-'}V  ${p['poe-power'] || '-'}W`, maxW));
  });
  snap.netwatch.slice(0, 4).forEach((n) => {
    const up = (n.status || '').toLowerCase() === 'up';
    const badge = up ? chalk.bgGreen.black(' UP ') : chalk.bgRed.white(' DOWN ');
    lines.push(truncate(`  Netwatch ${badge} ${n.host || '-'} (${n.type || 'icmp'}) ${n.comment || ''}`, maxW));
  });
}

export function renderSafeMutationModal(pending: PendingSafeMutation, width: number): string[] {
  const maxW = Math.max(30, width - 6);
  const lines: string[] = [];
  lines.push(chalk.bgYellow.black.bold(' ⚠ DRY-RUN PREVIEW & SAFE-MODE CONFIRMATION '));
  lines.push('');
  lines.push(`  Target Router : ${chalk.cyan.bold(pending.targetName)}`);
  lines.push(`  Action        : ${chalk.bold.white(pending.title)}`);
  lines.push(`  Risk Level    : ${pending.risk === 'HIGH' ? chalk.red.bold(pending.risk) : pending.risk === 'MEDIUM' ? chalk.yellow.bold(pending.risk) : chalk.green.bold(pending.risk)}`);
  if (pending.findingId) lines.push(`  Finding ID    : ${chalk.cyan(pending.findingId)}`);
  lines.push(`  Reason        : ${truncate(pending.reason, maxW - 18)}`);
  lines.push('');
  lines.push(chalk.green.bold('  RouterOS v7 Command to Execute:'));
  lines.push(truncate(`    ${ConfigSanitizer.sanitizeText(pending.command)}`, maxW));
  lines.push('');
  lines.push(chalk.yellow.bold('  Automatic 30s Watchdog Rollback Script:'));
  lines.push(truncate(`    ${ConfigSanitizer.sanitizeText(pending.rollback)}`, maxW));
  lines.push('');
  lines.push(chalk.gray('  This change runs under guardMutation() with a 30-second Safe-Mode Watchdog.'));
  lines.push(chalk.gray('  If connectivity drops after applying, RouterOS automatically reverts the change.'));
  lines.push('');
  lines.push(`  ${chalk.bgGreen.black.bold(' [y] / [Enter] Confirm & Apply ')}    ${chalk.bgRed.white.bold(' [n] / [Esc] Cancel ')}`);
  return lines;
}
