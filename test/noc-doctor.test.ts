import { after, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const previousHome = process.env.HOME;
const fixtureHome = fs.mkdtempSync(path.join(os.tmpdir(), 'mtik-noc-fixture-'));
process.env.HOME = fixtureHome;

const { NocDoctor, parseRouterOsDurationSeconds } = await import('../src/safety/noc-doctor.js');
const { recordRollbackEntry, listRollbackEntries, markRollbackExecuted } = await import('../src/safety/rollback-journal.js');
import type { ConnectionManager } from '../src/client/connection-manager.js';

after(() => {
  process.env.HOME = previousHome;
  fs.rmSync(fixtureHome, { recursive: true, force: true });
});

function buildMockConn(overrides: Partial<ConnectionManager> = {}): ConnectionManager {
  const base = {
    getResource: async () => ({ version: '7.25', board: 'RB5009UG+S+IN', 'cpu-load': 18, 'total-memory': 1024 * 1024 * 1024, 'free-memory': 700 * 1024 * 1024, 'total-hdd-space': 128 * 1024 * 1024, 'free-hdd-space': 96 * 1024 * 1024, uptime: '4d12h' }),
    getRouterBoard: async () => ({ 'current-firmware': '7.25', 'upgrade-firmware': '7.25' }),
    getSystemHealth: async () => [{ name: 'cpu-temperature', value: 46, type: 'C' }],
    getInterfaces: async () => [{ name: 'ether1', running: true, disabled: false, 'link-downs': 0, 'rx-error': 0, 'tx-error': 0 }],
    getRoutes: async () => [{ 'dst-address': '0.0.0.0/0', gateway: '192.0.2.1', 'routing-table': 'main', active: true, disabled: false }],
    getNetwatch: async () => [{ host: '1.1.1.1', status: 'up', disabled: false }],
    getWireguardPeers: async () => [],
    getContainers: async () => [],
    getCertificates: async () => [],
    getFiles: async () => [],
    getLogs: async () => [],
    getFirewallFilters: async () => [],
    getMangleRules: async () => [],
    getQueues: async () => [],
    getPoeStatus: async () => [],
    getDhcpServers: async () => [],
    getDhcpLeases: async () => [],
    getDnsSettings: async () => ({ 'allow-remote-requests': false }),
  };
  return { ...base, ...overrides } as unknown as ConnectionManager;
}

describe('NocDoctor Failure Audit & Log Forensics', () => {
  test('parses RouterOS duration strings accurately', () => {
    assert.equal(parseRouterOsDurationSeconds('45s'), 45);
    assert.equal(parseRouterOsDurationSeconds('5m10s'), 310);
    assert.equal(parseRouterOsDurationSeconds('1h2m3s'), 3723);
    assert.equal(parseRouterOsDurationSeconds('never'), null);
  });

  test('reports HEALTHY when all inspected subsystems are nominal', async () => {
    const report = await NocDoctor.diagnose(buildMockConn());
    assert.equal(report.overallHealth, 'HEALTHY');
    assert.equal(report.findings.length, 1);
    assert.equal(report.findings[0]!.severity, 'OK');
  });

  test('detects crashes, brute-force, FastTrack conflict, PoE fault, stale WG, stopped container, DoH & thermal', async () => {
    const conn = buildMockConn({
      getSystemHealth: async () => [{ name: 'cpu-temperature', value: 85, type: 'C' }],
      getFiles: async () => [{ name: 'autosupout.rif', type: '.rif file', size: 12000 }],
      getLogs: async () => [
        { time: '10:00:01', topics: 'system,error,critical', message: 'router was rebooted without proper shutdown' },
        { time: '10:01:01', topics: 'system,error,account', message: 'login failure for user admin from 203.0.113.55 via ssh' },
        { time: '10:01:02', topics: 'system,error,account', message: 'login failure for user admin from 203.0.113.55 via ssh' },
        { time: '10:01:03', topics: 'system,error,account', message: 'login failure for user admin from 203.0.113.55 via ssh password="leak-me"' },
        { time: '10:02:00', topics: 'dhcp,warning', message: 'DHCP alert on bridge1: offered IP 192.168.88.5 from rogue server AA:BB:CC:DD:EE:FF' },
      ],
      getFirewallFilters: async () => [{ chain: 'forward', action: 'fasttrack-connection', disabled: false }],
      getMangleRules: async () => [{ chain: 'prerouting', action: 'mark-routing', 'new-routing-mark': 'to_ISP1', disabled: false }],
      getPoeStatus: async () => [{ name: 'ether2', 'poe-out-status': 'short-circuit' }],
      getWireguardPeers: async () => [{ name: 'branch-1', interface: 'wg0', 'endpoint-address': '198.51.100.10', 'last-handshake': '12m30s', disabled: false }],
      getContainers: async () => [{ '.id': '*1', name: 'pihole', status: 'stopped', interface: 'veth1' }],
      getDnsSettings: async () => ({ 'use-doh-server': 'https://dns.quad9.net/dns-query', 'verify-doh-cert': false }),
    });

    const report = await NocDoctor.diagnose(conn);
    assert.equal(report.overallHealth, 'CRITICAL');
    assert.ok(report.findings.some((f) => f.title.includes('Overheating')));
    assert.ok(report.findings.some((f) => f.title.includes('Crash Dump')));
    assert.ok(report.findings.some((f) => f.title.includes('Unexpected Reboot')));
    assert.ok(report.findings.some((f) => f.title.includes('Brute-Force') && f.autoFix?.command.includes('203.0.113.55')));
    assert.ok(report.findings.some((f) => f.title.includes('Rogue DHCP')));
    assert.ok(report.findings.some((f) => f.title.includes('FastTrack') && f.autoFix?.command.includes('connection-mark=no-mark')));
    assert.ok(report.findings.some((f) => f.title.includes('PoE Fault') && f.autoFix?.command.includes('power-cycle ether2')));
    assert.ok(report.findings.some((f) => f.title.includes('WireGuard Peer Offline')));
    assert.ok(report.findings.some((f) => f.title.includes('Docker Container Stopped') && f.autoFix?.command.includes('/container start *1')));
    assert.ok(report.findings.some((f) => f.title.includes('DoH')));
    assert.ok(!JSON.stringify(report).includes('leak-me'));
  });
});

describe('RollbackJournal', () => {
  test('records, lists, sanitizes, enforces 0600 permissions, and marks executed', () => {
    const entry = recordRollbackEntry({
      routerName: 'noc-core',
      host: '192.0.2.10',
      actionTitle: 'FastTrack exemption',
      command: '/ip firewall filter set [find action=fasttrack-connection] connection-mark=no-mark password="secret-value"',
      rollback: '/ip firewall filter set [find action=fasttrack-connection] !connection-mark',
    });

    assert.equal(entry.status, 'APPLIED');
    assert.ok(!entry.command.includes('secret-value'));
    const file = path.join(fixtureHome, '.mikrotik-skill', 'rollback-journal.json');
    assert.equal(fs.statSync(file).mode & 0o777, 0o600);

    const listed = listRollbackEntries('192.0.2.10');
    assert.equal(listed.length, 1);
    assert.equal(listed[0]!.id, entry.id);

    markRollbackExecuted(entry.id);
    const updated = listRollbackEntries('192.0.2.10');
    assert.equal(updated[0]!.status, 'ROLLED_BACK');
  });
});
