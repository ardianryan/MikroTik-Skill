import { isIP } from 'node:net';
import type { ConnectionManager } from '../client/connection-manager.js';
import type {
  CertificateItem,
  ContainerItem,
  DhcpLease,
  DhcpServerItem,
  DnsSettings,
  FileItem,
  FirewallFilterRule,
  InterfaceItem,
  LogItem,
  MangleRule,
  NetwatchItem,
  PoeItem,
  QueueItem,
  RouteItem,
  RouterBoard,
  SystemHealthSensor,
  SystemResource,
  WireguardPeerItem,
} from '../client/types.js';
import { ConfigSanitizer } from './sanitizer.js';
import { NameSchema } from './validation.js';

export type NocSeverity = 'CRITICAL' | 'HIGH' | 'WARN' | 'INFO' | 'OK';

export type NocCategory =
  | 'HARDWARE'
  | 'CRASH_LOG'
  | 'INTERFACE'
  | 'ROUTING_WAN'
  | 'SECURITY_LOG'
  | 'VPN_WG'
  | 'CONTAINER_DNS'
  | 'CERT_DHCP';

export interface NocAutoFix {
  title: string;
  command: string;
  rollback: string;
  risk: 'LOW' | 'MEDIUM' | 'HIGH';
}

export interface NocFinding {
  id: string;
  category: NocCategory;
  severity: NocSeverity;
  title: string;
  plainImpact: string;
  technicalDetail: string;
  recommendation: string;
  autoFix?: NocAutoFix;
}

export interface NocLogSignature {
  signature: string;
  count: number;
  severity: NocSeverity;
  sample: string;
}

export interface NocSnapshotSummary {
  boardModel: string;
  version: string;
  uptime: string;
  cpuLoad: number;
  memoryUsedPercent: number;
  hddFreePercent: number | null;
  maxTempC: number | null;
  activeInterfaces: number;
  totalInterfaces: number;
  netwatchDown: number;
  wgPeersTotal: number;
  wgPeersStale: number;
  containersRunning: number;
  containersStopped: number;
}

export interface NocReport {
  timestamp: string;
  overallHealth: 'HEALTHY' | 'DEGRADED' | 'CRITICAL';
  summary: NocSnapshotSummary;
  findings: NocFinding[];
  logSignatures: NocLogSignature[];
  recentErrors: Array<{ time: string; topics: string; message: string }>;
}

function isEnabledFlag(value: boolean | string | undefined): boolean {
  return value === true || value === 'true' || value === 'yes';
}

export function parseRouterOsDurationSeconds(raw?: string): number | null {
  if (!raw) return null;
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed || trimmed === 'never') return null;
  let total = 0;
  let matched = false;
  const pattern = /(\d+)\s*(w|d|h|m|s)/g;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(trimmed)) !== null) {
    matched = true;
    const amount = Number(match[1]);
    const unit = match[2];
    if (unit === 'w') total += amount * 7 * 86400;
    else if (unit === 'd') total += amount * 86400;
    else if (unit === 'h') total += amount * 3600;
    else if (unit === 'm') total += amount * 60;
    else if (unit === 's') total += amount;
  }
  return matched ? total : null;
}

function safeNumber(value: number | string | undefined): number {
  const num = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(num) ? num : 0;
}

function extractTemperatureC(sensor: SystemHealthSensor): number | null {
  const name = (sensor.name || '').toLowerCase();
  const type = (sensor.type || '').toLowerCase();
  if (sensor.temperature !== undefined) {
    const t = safeNumber(sensor.temperature);
    return t > 0 ? t : null;
  }
  if (type === 'c' || name.includes('temp')) {
    const val = safeNumber(sensor.value);
    return val > 0 ? val : null;
  }
  return null;
}

function collectFindingsFromLogs(
  logs: LogItem[],
  findings: NocFinding[],
  signatures: NocLogSignature[],
  recentErrors: Array<{ time: string; topics: string; message: string }>
): void {
  const bruteIps = new Map<string, number>();
  let rebootCount = 0;
  let rogueDhcpCount = 0;
  let wgFailCount = 0;
  let routingFlapCount = 0;
  let dfsRadarCount = 0;
  let otherErrorCount = 0;

  let rebootSample = '';
  let rogueSample = '';
  let wgSample = '';
  let routingSample = '';
  let dfsSample = '';

  for (const entry of logs) {
    const msg = entry.message || '';
    const msgLower = msg.toLowerCase();
    const topics = (entry.topics || '').toLowerCase();

    if (topics.includes('error') || topics.includes('critical') || topics.includes('warning')) {
      recentErrors.push({
        time: entry.time || '-',
        topics: entry.topics || 'system',
        message: msg,
      });
    }

    if (msgLower.includes('rebooted without proper shutdown') || msgLower.includes('watchdog') || msgLower.includes('kernel failure')) {
      rebootCount++;
      rebootSample = msg;
      continue;
    }

    if (msgLower.includes('login failure')) {
      otherErrorCount++;
      const ipMatch = msg.match(/\bfrom\s+([0-9a-fA-F:.]+)/i);
      if (ipMatch && ipMatch[1] && isIP(ipMatch[1]) !== 0) {
        bruteIps.set(ipMatch[1], (bruteIps.get(ipMatch[1]) || 0) + 1);
      }
      continue;
    }

    if (msgLower.includes('dhcp alert') || msgLower.includes('rogue') || msgLower.includes('offered ip')) {
      rogueDhcpCount++;
      rogueSample = msg;
      continue;
    }

    if ((topics.includes('wireguard') || msgLower.includes('wireguard')) && (msgLower.includes('handshake') || msgLower.includes('invalid source') || msgLower.includes('timed out'))) {
      wgFailCount++;
      wgSample = msg;
      continue;
    }

    if ((topics.includes('ospf') || topics.includes('bgp') || topics.includes('route')) && (msgLower.includes('down') || msgLower.includes('hold timer') || msgLower.includes('flap'))) {
      routingFlapCount++;
      routingSample = msg;
      continue;
    }

    if (msgLower.includes('radar detected') || msgLower.includes('extensive data loss')) {
      dfsRadarCount++;
      dfsSample = msg;
      continue;
    }

    if (topics.includes('error') || topics.includes('critical')) {
      otherErrorCount++;
    }
  }

  if (rebootCount > 0) {
    signatures.push({ signature: 'Unexpected / Watchdog Reboot', count: rebootCount, severity: 'CRITICAL', sample: rebootSample });
    findings.push({
      id: '',
      category: 'CRASH_LOG',
      severity: 'CRITICAL',
      title: `Unexpected Reboot / Watchdog Reset (${rebootCount}x)`,
      plainImpact: 'Router restarted unexpectedly, causing an immediate network outage for all users.',
      technicalDetail: `Log signature detected: "${rebootSample}".`,
      recommendation: 'Inspect power supply stability, thermal sensors, and check flash for autosupout.rif crash dumps.',
    });
  }

  const hotAttackers = [...bruteIps.entries()].filter(([, count]) => count >= 3);
  const totalFailedLogins = [...bruteIps.values()].reduce((a, b) => a + b, 0);
  if (hotAttackers.length > 0 || totalFailedLogins >= 5) {
    const topList = hotAttackers.slice(0, 5).map(([ip, count]) => `${ip} (${count}x)`).join(', ') || `${totalFailedLogins} failures`;
    signatures.push({ signature: 'Login Brute-Force Attempts', count: totalFailedLogins, severity: 'HIGH', sample: topList });
    const firstIp = hotAttackers[0]?.[0];
    findings.push({
      id: '',
      category: 'SECURITY_LOG',
      severity: 'HIGH',
      title: `Brute-Force Login Attempts Detected (${totalFailedLogins} failures)`,
      plainImpact: 'External or rogue hosts are repeatedly guessing router passwords, risking CPU spikes and unauthorized takeover.',
      technicalDetail: `Repeated login failures from: ${topList}.`,
      recommendation: 'Restrict /ip service access to trusted management subnets and drop offending IPs in input chain.',
      autoFix: firstIp
        ? {
            title: `Block top brute-force IP (${firstIp}) in firewall input`,
            command: `/ip firewall address-list add list=NOC_BLOCKED address=${firstIp} timeout=7d comment="NOC auto-block brute-force"; /ip firewall filter add chain=input src-address-list=NOC_BLOCKED action=drop place-before=0 comment="Drop NOC_BLOCKED"`,
            rollback: `/ip firewall filter remove [find where comment="Drop NOC_BLOCKED"]; /ip firewall address-list remove [find where list=NOC_BLOCKED and address=${firstIp}]`,
            risk: 'LOW',
          }
        : undefined,
    });
  }

  if (rogueDhcpCount > 0) {
    signatures.push({ signature: 'Rogue DHCP Server Alert', count: rogueDhcpCount, severity: 'CRITICAL', sample: rogueSample });
    findings.push({
      id: '',
      category: 'SECURITY_LOG',
      severity: 'CRITICAL',
      title: `Rogue DHCP Server Detected (${rogueDhcpCount}x)`,
      plainImpact: 'Another unauthorized device on the LAN is handing out wrong IP addresses, breaking internet for clients.',
      technicalDetail: `DHCP alert signature: "${rogueSample}".`,
      recommendation: 'Enable DHCP Snooping and Dynamic ARP Inspection on the bridge, and mark only the genuine uplink port as trusted=yes.',
    });
  }

  if (wgFailCount > 0) {
    signatures.push({ signature: 'WireGuard Handshake / Key Error', count: wgFailCount, severity: 'WARN', sample: wgSample });
    findings.push({
      id: '',
      category: 'VPN_WG',
      severity: 'WARN',
      title: `WireGuard Handshake Errors in Logs (${wgFailCount}x)`,
      plainImpact: 'VPN users or site-to-site tunnels are failing to connect or dropping packets.',
      technicalDetail: `WireGuard log signature: "${wgSample}".`,
      recommendation: 'Verify peer public keys, allowed-address CIDRs, and UDP listen-port firewall input allow rule.',
    });
  }

  if (routingFlapCount > 0) {
    signatures.push({ signature: 'BGP/OSPF Routing Adjacency Flap', count: routingFlapCount, severity: 'HIGH', sample: routingSample });
    findings.push({
      id: '',
      category: 'ROUTING_WAN',
      severity: 'HIGH',
      title: `Dynamic Routing Flap Detected (${routingFlapCount}x)`,
      plainImpact: 'Upstream or site-to-site routing sessions are dropping and reconverging, causing intermittent packet loss.',
      technicalDetail: `Routing log signature: "${routingSample}".`,
      recommendation: 'Check underlying L2 link quality, MTU/MSS mismatch, and BGP/OSPF hold-timer settings.',
    });
  }

  if (dfsRadarCount > 0) {
    signatures.push({ signature: 'Wi-Fi 5GHz DFS Radar / Deauth', count: dfsRadarCount, severity: 'WARN', sample: dfsSample });
    findings.push({
      id: '',
      category: 'INTERFACE',
      severity: 'WARN',
      title: `Wi-Fi DFS Radar or Deauth Storm (${dfsRadarCount}x)`,
      plainImpact: '5 GHz wireless clients experience sudden disconnects or 30-minute channel blackouts.',
      technicalDetail: `Wireless log signature: "${dfsSample}".`,
      recommendation: 'Move 5 GHz AP channel to a non-DFS frequency (e.g. 5180 MHz / UNII-1) or inspect client SNR.',
    });
  }

  if (otherErrorCount >= 5) {
    signatures.push({ signature: 'Uncategorized System Errors', count: otherErrorCount, severity: 'WARN', sample: 'Multiple error/critical log events' });
    findings.push({
      id: '',
      category: 'CRASH_LOG',
      severity: 'WARN',
      title: `Elevated Error Log Volume (${otherErrorCount} error events)`,
      plainImpact: 'The router is logging recurring errors that may indicate misconfigured scripts, DNS timeouts, or failing tasks.',
      technicalDetail: `Found ${otherErrorCount} uncategorized error/critical entries in recent router logs.`,
      recommendation: 'Review the Recent Error Logs panel in NOC Doctor or run `mtik logs -t error,critical`.',
    });
  }
}

export class NocDoctor {
  static async diagnose(conn: ConnectionManager): Promise<NocReport> {
    const [
      resource,
      routerboard,
      health,
      interfaces,
      routes,
      netwatch,
      wgPeers,
      containers,
      certs,
      files,
      logs,
      filters,
      mangle,
      queues,
      poe,
      dhcpServers,
      dhcpLeases,
      dns,
    ] = await Promise.all([
      conn.getResource().catch(() => ({} as SystemResource)),
      conn.getRouterBoard().catch(() => ({} as RouterBoard)),
      conn.getSystemHealth().catch(() => [] as SystemHealthSensor[]),
      conn.getInterfaces().catch(() => [] as InterfaceItem[]),
      conn.getRoutes().catch(() => [] as RouteItem[]),
      conn.getNetwatch().catch(() => [] as NetwatchItem[]),
      conn.getWireguardPeers().catch(() => [] as WireguardPeerItem[]),
      conn.getContainers().catch(() => [] as ContainerItem[]),
      conn.getCertificates().catch(() => [] as CertificateItem[]),
      conn.getFiles().catch(() => [] as FileItem[]),
      conn.getLogs({ limit: 250 }).catch(() => [] as LogItem[]),
      conn.getFirewallFilters().catch(() => [] as FirewallFilterRule[]),
      conn.getMangleRules().catch(() => [] as MangleRule[]),
      conn.getQueues().catch(() => [] as QueueItem[]),
      conn.getPoeStatus().catch(() => [] as PoeItem[]),
      conn.getDhcpServers().catch(() => [] as DhcpServerItem[]),
      conn.getDhcpLeases().catch(() => [] as DhcpLease[]),
      conn.getDnsSettings().catch(() => ({} as DnsSettings)),
    ]);

    if (!resource.version && !resource.board && !resource.platform) {
      throw new Error('Router unreachable or returned empty system resources. Verify host, port, and credentials.');
    }

    const findings: NocFinding[] = [];
    const logSignatures: NocLogSignature[] = [];
    const recentErrors: Array<{ time: string; topics: string; message: string }> = [];

    const cpuLoad = safeNumber(resource['cpu-load']);
    const totalMem = safeNumber(resource['total-memory']);
    const freeMem = safeNumber(resource['free-memory']);
    const memUsedPercent = totalMem > 0 ? Math.round(((totalMem - freeMem) / totalMem) * 100) : 0;

    const totalHdd = safeNumber(resource['total-hdd-space']);
    const freeHdd = safeNumber(resource['free-hdd-space']);
    const hddFreePercent = totalHdd > 0 ? Math.round((freeHdd / totalHdd) * 100) : null;
    const badBlocks = safeNumber(resource['bad-blocks']);

    if (cpuLoad >= 90) {
      findings.push({
        id: '',
        category: 'HARDWARE',
        severity: 'CRITICAL',
        title: `Critical CPU Saturation (${cpuLoad}%)`,
        plainImpact: 'Router CPU is pegged; users will experience severe lag, packet drops, and slow Winbox/API responses.',
        technicalDetail: `System CPU load is ${cpuLoad}% across ${resource['cpu-count'] || 1} core(s).`,
        recommendation: 'Verify FastTrack is enabled for ordinary traffic, disable heavy logging to disk, or check `/tool profile` for packet floods.',
      });
    } else if (cpuLoad >= 75) {
      findings.push({
        id: '',
        category: 'HARDWARE',
        severity: 'WARN',
        title: `Elevated CPU Utilization (${cpuLoad}%)`,
        plainImpact: 'Router CPU is running hot; peak traffic bursts may cause jitter.',
        technicalDetail: `CPU load measured at ${cpuLoad}%.`,
        recommendation: 'Inspect active queues, bridge hardware offloading, and firewall filter complexity.',
      });
    }

    if (totalMem > 0 && memUsedPercent >= 88) {
      findings.push({
        id: '',
        category: 'HARDWARE',
        severity: memUsedPercent >= 94 ? 'CRITICAL' : 'WARN',
        title: `Low Free Memory (${100 - memUsedPercent}% free)`,
        plainImpact: 'Router may run out of RAM and trigger OOM kills or watchdog reboots.',
        technicalDetail: `Memory usage is ${memUsedPercent}% (${Math.round(freeMem / 1024 / 1024)} MiB free of ${Math.round(totalMem / 1024 / 1024)} MiB).`,
        recommendation: 'Reduce DNS cache size, trim memory log lines, or move heavy containers off this router.',
      });
    }

    if (hddFreePercent !== null && hddFreePercent < 15) {
      findings.push({
        id: '',
        category: 'HARDWARE',
        severity: hddFreePercent < 5 ? 'CRITICAL' : 'WARN',
        title: `Flash / Storage Space Critically Low (${hddFreePercent}% free)`,
        plainImpact: 'RouterOS upgrades, backups, and config saves can fail when storage is nearly full.',
        technicalDetail: `Free storage is ${Math.round(freeHdd / 1024 / 1024)} MiB of ${Math.round(totalHdd / 1024 / 1024)} MiB.`,
        recommendation: 'Remove stale .rsc backups, old packages, or autosupout.rif files from `/file`.',
      });
    }

    if (badBlocks > 0) {
      findings.push({
        id: '',
        category: 'HARDWARE',
        severity: 'WARN',
        title: `NAND Flash Bad Blocks Detected (${badBlocks})`,
        plainImpact: 'Hardware flash memory shows wear; avoid logging to disk to prevent failure.',
        technicalDetail: `/system/resource reports bad-blocks=${badBlocks}.`,
        recommendation: 'Ensure all `/system/logging` rules write to memory or remote syslog instead of disk, and keep an off-device backup.',
      });
    }

    let maxTempC: number | null = null;
    for (const sensor of health) {
      const temp = extractTemperatureC(sensor);
      if (temp !== null) {
        maxTempC = maxTempC === null ? temp : Math.max(maxTempC, temp);
        if (temp >= 82) {
          findings.push({
            id: '',
            category: 'HARDWARE',
            severity: 'CRITICAL',
            title: `Overheating Sensor [${sensor.name || 'temp'}]: ${temp}°C`,
            plainImpact: 'Hardware is overheating and risks thermal throttling, SFP link drops, or shutdown.',
            technicalDetail: `Sensor "${sensor.name || 'temperature'}" reported ${temp}°C (threshold 82°C).`,
            recommendation: 'Check rack airflow, cooling fans, and SFP+ transceiver modules immediately.',
          });
        } else if (temp >= 70) {
          findings.push({
            id: '',
            category: 'HARDWARE',
            severity: 'WARN',
            title: `High Temperature [${sensor.name || 'temp'}]: ${temp}°C`,
            plainImpact: 'Device thermal margin is getting narrow under load.',
            technicalDetail: `Sensor "${sensor.name || 'temperature'}" reported ${temp}°C.`,
            recommendation: 'Verify ventilation and fan RPM.',
          });
        }
      }
    }

    if (routerboard['current-firmware'] && routerboard['upgrade-firmware'] && routerboard['current-firmware'] !== routerboard['upgrade-firmware']) {
      findings.push({
        id: '',
        category: 'HARDWARE',
        severity: 'INFO',
        title: `RouterBOOT Firmware Upgrade Pending (${routerboard['current-firmware']} -> ${routerboard['upgrade-firmware']})`,
        plainImpact: 'RouterOS was updated, but bootloader firmware is still on an older version.',
        technicalDetail: `current-firmware=${routerboard['current-firmware']}, upgrade-firmware=${routerboard['upgrade-firmware']}.`,
        recommendation: 'Schedule a maintenance window and run `/system routerboard upgrade` followed by a reboot.',
      });
    }

    const crashDumps = files.filter((f) => (f.name || '').toLowerCase().includes('autosupout.rif'));
    if (crashDumps.length > 0) {
      findings.push({
        id: '',
        category: 'CRASH_LOG',
        severity: 'CRITICAL',
        title: `Kernel / System Crash Dump Found (${crashDumps.map((f) => f.name).join(', ')})`,
        plainImpact: 'The router previously crashed or froze hard enough to generate a diagnostic crash file.',
        technicalDetail: `Found ${crashDumps.length} autosupout.rif file(s) in /file.`,
        recommendation: 'Download the .rif file for MikroTik support, check thermal/power health, and ensure RouterOS v7 is on the latest stable release.',
      });
    }

    collectFindingsFromLogs(logs, findings, logSignatures, recentErrors);

    for (const iface of interfaces) {
      if (isEnabledFlag(iface.disabled)) continue;
      const downs = safeNumber(iface['link-downs']);
      const errors = safeNumber(iface['rx-error']) + safeNumber(iface['tx-error']);
      const drops = safeNumber(iface['rx-drop']) + safeNumber(iface['tx-drop']);
      if (downs >= 5) {
        findings.push({
          id: '',
          category: 'INTERFACE',
          severity: 'WARN',
          title: `Interface [${iface.name}] Link Flapping (${downs} link-downs)`,
          plainImpact: `Port ${iface.name} keeps disconnecting and reconnecting, causing brief drops for users or WAN uplinks.`,
          technicalDetail: `Interface "${iface.name}" (${iface.type || 'port'}) recorded ${downs} link-down transitions.`,
          recommendation: 'Inspect RJ45 patch cable, SFP module optical Rx power, PoE budget, or auto-negotiation speed.',
        });
      }
      if (errors > 0 || drops > 500) {
        findings.push({
          id: '',
          category: 'INTERFACE',
          severity: errors >= 20 ? 'HIGH' : 'WARN',
          title: `Interface [${iface.name}] Packet Errors/Drops (err=${errors}, drop=${drops})`,
          plainImpact: `Corrupted or dropped frames on ${iface.name} slow down TCP throughput and cause retries.`,
          technicalDetail: `rx/tx-error=${errors}, rx/tx-drop=${drops} on ${iface.name}.`,
          recommendation: 'Check cable termination, SFP compatibility, MTU/L2MTU settings, and hardware switch offload.',
        });
      }
    }

    for (const p of poe) {
      const status = (p['poe-out-status'] || '').toLowerCase();
      if (status.includes('short') || status.includes('overload') || status.includes('fault') || status.includes('too-low')) {
        const portName = p.name || 'ether';
        const validPort = NameSchema.safeParse(portName).success;
        findings.push({
          id: '',
          category: 'INTERFACE',
          severity: 'CRITICAL',
          title: `PoE Fault on [${portName}]: ${p['poe-out-status']}`,
          plainImpact: `Connected Access Point or CCTV camera on ${portName} is unpowered due to a PoE electrical fault.`,
          technicalDetail: `PoE status="${p['poe-out-status']}", voltage=${p['poe-voltage'] || '-'}V, power=${p['poe-power'] || '-'}W.`,
          recommendation: 'Check cable for shorts, verify total PoE PSU budget, or power-cycle the port.',
          autoFix: validPort
            ? {
                title: `Power-cycle PoE port ${portName}`,
                command: `/interface ethernet poe power-cycle ${portName}`,
                rollback: `/interface ethernet poe set ${portName} poe-out=auto-on`,
                risk: 'MEDIUM',
              }
            : undefined,
        });
      }
    }

    const defaultRoutes = routes.filter((r) => r['dst-address'] === '0.0.0.0/0' && (!r['routing-table'] || r['routing-table'] === 'main'));
    if (routes.length > 0 && defaultRoutes.length > 0 && !defaultRoutes.some((r) => !isEnabledFlag(r.disabled) && isEnabledFlag(r.active))) {
      findings.push({
        id: '',
        category: 'ROUTING_WAN',
        severity: 'CRITICAL',
        title: 'No Active Default Gateway Route (0.0.0.0/0)',
        plainImpact: 'Internet connectivity is completely down from the router because no default route is reachable.',
        technicalDetail: `Evaluated ${defaultRoutes.length} default route(s) in main table; none are active.`,
        recommendation: 'Check WAN interface physical link, PPPoE/DHCP client status, and gateway reachability.',
      });
    }

    const downNetwatch = netwatch.filter((n) => !isEnabledFlag(n.disabled) && (n.status || '').toLowerCase() === 'down');
    for (const nw of downNetwatch) {
      findings.push({
        id: '',
        category: 'ROUTING_WAN',
        severity: 'HIGH',
        title: `Netwatch Monitor DOWN: ${nw.host || nw.comment || 'target'}`,
        plainImpact: `A monitored WAN gateway, server, or link (${nw.host}) is currently unreachable.`,
        technicalDetail: `Netwatch host=${nw.host} (${nw.type || 'icmp'}) status=down since ${nw.since || 'unknown'}.`,
        recommendation: 'Verify upstream connectivity or failover routing status for this target.',
      });
    }

    const activeFastTrack = filters.filter((f) => !isEnabledFlag(f.disabled) && f.action === 'fasttrack-connection');
    const hasUnmarkedFastTrack = activeFastTrack.some((f) => !f['connection-mark']);
    const hasPolicyRouting = mangle.some((m) => !isEnabledFlag(m.disabled) && Boolean(m['new-routing-mark']));
    const hasActiveQueues = queues.some((q) => !isEnabledFlag(q.disabled));
    if (hasUnmarkedFastTrack && (hasPolicyRouting || hasActiveQueues)) {
      findings.push({
        id: '',
        category: 'ROUTING_WAN',
        severity: 'HIGH',
        title: 'FastTrack Bypasses Policy Routing / CAKE QoS',
        plainImpact: 'Multi-WAN load balancing or bandwidth/CAKE QoS limits are silently skipped for established connections.',
        technicalDetail: 'Active fasttrack-connection rule lacks connection-mark=no-mark while Mangle mark-routing or Simple Queues are active.',
        recommendation: 'Exempt marked connections from FastTrack so policy routing and QoS queues process packets deterministically.',
        autoFix: {
          title: 'Set connection-mark=no-mark on FastTrack rule',
          command: '/ip firewall filter set [find action=fasttrack-connection] connection-mark=no-mark',
          rollback: '/ip firewall filter set [find action=fasttrack-connection] !connection-mark',
          risk: 'MEDIUM',
        },
      });
    }

    let wgStale = 0;
    for (const peer of wgPeers) {
      if (isEnabledFlag(peer.disabled)) continue;
      if (peer['endpoint-address']) {
        const handshakeAge = parseRouterOsDurationSeconds(peer['last-handshake']);
        if (handshakeAge === null || handshakeAge > 300) {
          wgStale++;
          findings.push({
            id: '',
            category: 'VPN_WG',
            severity: 'WARN',
            title: `WireGuard Peer Offline / Stale (${peer.name || peer.comment || peer['interface'] || 'peer'})`,
            plainImpact: 'Site-to-site or remote WireGuard tunnel has not completed a handshake recently.',
            technicalDetail: `Peer on ${peer.interface || 'wg'} endpoint=${peer['endpoint-address']} last-handshake="${peer['last-handshake'] || 'never'}".`,
            recommendation: 'Check peer endpoint reachability, UDP port forwarding, and matching public/preshared keys.',
          });
        }
      }
    }

    const runningContainers = containers.filter((c) => (c.status || '').toLowerCase() === 'running').length;
    const stoppedContainers = containers.filter((c) => (c.status || '').toLowerCase() !== 'running');
    for (const c of stoppedContainers) {
      const label = c.name || c.comment || c.tag || c['.id'] || 'container';
      const cid = c['.id'];
      const safeCid = Boolean(cid && (/^\*[0-9a-fA-F]+$/.test(cid) || NameSchema.safeParse(cid).success));
      findings.push({
        id: '',
        category: 'CONTAINER_DNS',
        severity: 'WARN',
        title: `Docker Container Stopped: ${label}`,
        plainImpact: `Local microservice "${label}" (e.g. Pi-hole, cloudflared, exporter) is not running.`,
        technicalDetail: `Container ${label} status="${c.status || 'stopped'}" on interface ${c.interface || '-'}.`,
        recommendation: 'Check container root-dir storage space and start/restart the container.',
        autoFix: safeCid && cid
          ? {
              title: `Start / Restart container ${label}`,
              command: `/container start ${cid}`,
              rollback: `/container stop ${cid}`,
              risk: 'LOW',
            }
          : undefined,
      });
    }

    if (dns['use-doh-server'] && !isEnabledFlag(dns['verify-doh-cert'])) {
      findings.push({
        id: '',
        category: 'CONTAINER_DNS',
        severity: 'WARN',
        title: 'DNS-over-HTTPS (DoH) Certificate Verification Disabled',
        plainImpact: 'Encrypted DNS queries are vulnerable to man-in-the-middle interception without certificate validation.',
        technicalDetail: `use-doh-server="${dns['use-doh-server']}" with verify-doh-cert=no.`,
        recommendation: 'Import CA certificates and enable verify-doh-cert=yes.',
        autoFix: {
          title: 'Enable DoH TLS certificate verification',
          command: '/ip dns set verify-doh-cert=yes',
          rollback: '/ip dns set verify-doh-cert=no',
          risk: 'LOW',
        },
      });
    }

    for (const cert of certs) {
      const daysLeft = cert['days-left'] !== undefined ? safeNumber(cert['days-left']) : null;
      const expired = isEnabledFlag(cert.expired) || (daysLeft !== null && daysLeft <= 0);
      if (expired) {
        findings.push({
          id: '',
          category: 'CERT_DHCP',
          severity: 'CRITICAL',
          title: `Expired TLS Certificate: ${cert.name || cert['common-name'] || 'cert'}`,
          plainImpact: 'HTTPS WebFig/REST API, SSTP, or Hotspot TLS connections using this certificate will fail.',
          technicalDetail: `Certificate "${cert.name}" is expired (days-left=${cert['days-left'] ?? 0}).`,
          recommendation: 'Renew or regenerate the certificate (e.g. Let\'s Encrypt `/certificate enable-ssl-certificate`).',
        });
      } else if (daysLeft !== null && daysLeft <= 14) {
        findings.push({
          id: '',
          category: 'CERT_DHCP',
          severity: 'WARN',
          title: `Certificate Expiring Soon (${daysLeft}d): ${cert.name || 'cert'}`,
          plainImpact: 'Service certificate expires within two weeks.',
          technicalDetail: `Certificate "${cert.name}" has ${daysLeft} day(s) remaining.`,
          recommendation: 'Renew certificate before expiration.',
        });
      }
    }

    for (const srv of dhcpServers) {
      if (!isEnabledFlag(srv.disabled) && isEnabledFlag(srv.invalid)) {
        findings.push({
          id: '',
          category: 'CERT_DHCP',
          severity: 'CRITICAL',
          title: `Invalid DHCP Server [${srv.name || srv.interface || 'dhcp'}]`,
          plainImpact: 'Clients on this LAN segment cannot obtain IP addresses automatically.',
          technicalDetail: `DHCP server "${srv.name}" on interface "${srv.interface}" is marked invalid (missing IP/network or disabled slave port).`,
          recommendation: 'Verify the bridge/interface has an active IP address and matching `/ip dhcp-server network`.',
        });
      }
    }

    const conflictLeases = dhcpLeases.filter((l) => (l.status || '').toLowerCase() === 'conflict');
    if (conflictLeases.length > 0) {
      findings.push({
        id: '',
        category: 'CERT_DHCP',
        severity: 'WARN',
        title: `IP Address Conflicts Detected (${conflictLeases.length})`,
        plainImpact: 'Two devices are claiming the same IP address on the network, causing intermittent drops.',
        technicalDetail: `Conflict lease IPs: ${conflictLeases.slice(0, 5).map((l) => l.address).join(', ')}.`,
        recommendation: 'Locate the device with a hardcoded static IP colliding with the DHCP pool.',
      });
    }

    if (findings.length === 0) {
      findings.push({
        id: 'NOC-01',
        category: 'HARDWARE',
        severity: 'OK',
        title: 'All Inspected Subsystems Healthy',
        plainImpact: 'No hardware faults, crash dumps, link flaps, or critical log errors were detected.',
        technicalDetail: 'Evaluated system resources, health sensors, interfaces, routes, netwatch, WireGuard, containers, certificates, and logs.',
        recommendation: 'Keep periodic backups sanitized with `mtik backup --sanitize`.',
      });
    } else {
      const rank: Record<NocSeverity, number> = { CRITICAL: 0, HIGH: 1, WARN: 2, INFO: 3, OK: 4 };
      findings.sort((a, b) => rank[a.severity] - rank[b.severity]);
      findings.forEach((f, idx) => {
        f.id = `NOC-${String(idx + 1).padStart(2, '0')}`;
      });
    }

    const hasCritical = findings.some((f) => f.severity === 'CRITICAL');
    const hasDegraded = findings.some((f) => f.severity === 'HIGH' || f.severity === 'WARN');

    const activeInterfaces = interfaces.filter((i) => !isEnabledFlag(i.disabled) && isEnabledFlag(i.running)).length;

    const report: NocReport = {
      timestamp: new Date().toISOString(),
      overallHealth: hasCritical ? 'CRITICAL' : hasDegraded ? 'DEGRADED' : 'HEALTHY',
      summary: {
        boardModel: resource.board || resource.platform || 'MikroTik RouterOS',
        version: resource.version || 'v7.x',
        uptime: resource.uptime || '-',
        cpuLoad,
        memoryUsedPercent: memUsedPercent,
        hddFreePercent,
        maxTempC,
        activeInterfaces,
        totalInterfaces: interfaces.length,
        netwatchDown: downNetwatch.length,
        wgPeersTotal: wgPeers.length,
        wgPeersStale: wgStale,
        containersRunning: runningContainers,
        containersStopped: stoppedContainers.length,
      },
      findings,
      logSignatures,
      recentErrors: recentErrors.slice(-15).reverse(),
    };

    return ConfigSanitizer.sanitizeJson(report);
  }

  static sanitizeFindingCommand(cmd: string): string {
    return ConfigSanitizer.sanitizeText(cmd);
  }

  static formatMarkdownReport(report: NocReport): string {
    const lines: string[] = [];
    lines.push('# MikroTik NOC Failure & Health Diagnostic Report');
    lines.push(`\n**Device:** \`${report.summary.boardModel}\` | **RouterOS:** \`${report.summary.version}\` | **Status:** **${report.overallHealth}**`);
    lines.push(`**Uptime:** \`${report.summary.uptime}\` | **CPU:** ${report.summary.cpuLoad}% | **RAM:** ${report.summary.memoryUsedPercent}% | **Temp:** ${report.summary.maxTempC !== null ? `${report.summary.maxTempC}°C` : 'N/A'}\n`);
    lines.push('## Findings\n');
    for (const f of report.findings) {
      lines.push(`### [${f.id}] (${f.severity}) ${f.title}`);
      lines.push(`- **Impact:** ${f.plainImpact}`);
      lines.push(`- **Detail:** ${f.technicalDetail}`);
      lines.push(`- **Action:** ${f.recommendation}`);
      if (f.autoFix) {
        lines.push(`- **Auto-Fix (${f.autoFix.risk} risk):** \`${f.autoFix.command}\``);
      }
      lines.push('');
    }
    return ConfigSanitizer.sanitizeText(lines.join('\n'));
  }
}
