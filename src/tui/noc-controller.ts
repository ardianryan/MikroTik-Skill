import { ConnectionManager } from '../client/connection-manager.js';
import type { AuditItem } from '../client/types.js';
import type { RouterConfig } from '../config/profile.js';
import type { LocalArtifact } from '../safety/local-artifacts.js';
import { SecurityAuditor } from '../safety/auditor.js';
import { ConfigSanitizer } from '../safety/sanitizer.js';
import { NocDoctor, type NocReport } from '../safety/noc-doctor.js';
import {
  createAdlistMutation,
  createAuditAutoFixMutation,
  createCakeQueueMutation,
  createContainerRestartMutation,
  createNocAutoFixMutation,
  createPoeCycleMutation,
  createQuickRollbackMutation,
  fetchLiveTrafficSamples,
  fetchV7HubSnapshot,
  getLatestRollbackEntry,
} from './noc-actions.js';
import type { PendingSafeMutation, V7HubSnapshot, V7SubTab } from './noc-view.js';
import { filterPaletteActions, type PaletteAction } from './palette.js';
import { NAV_ITEMS, type LiveTrafficSample, type TuiTab } from './tab-views.js';

export interface NocControllerHost {
  offline: boolean;
  routerConfig: RouterConfig;
  targetName: string;
  activeTab: TuiTab;
  selectedNavIndex: number;
  focus: 'nav' | 'content' | 'wizard';
  uiError: string | null;
  exportMessage: string | null;
  artifacts: LocalArtifact[];
  isGenerating: boolean;
  trafficSamples: LiveTrafficSample[];
  isLoadingTraffic: boolean;
  isDiagnosing: boolean;
  nocReport: NocReport | null;
  nocMode: 'findings' | 'logs';
  nocSelectedIndex: number;
  v7SubTab: V7SubTab;
  v7SelectedIndex: number;
  isLoadingV7: boolean;
  v7Snapshot: V7HubSnapshot | null;
  lastActionResult: string | null;
  pendingMutation: PendingSafeMutation | null;
  paletteOpen: boolean;
  paletteQuery: string;
  paletteIndex: number;
  isAuditing: boolean;
  auditFindings: AuditItem[];
  auditSelectedIndex: number;
  getRevision: () => number;
  isAlive: (revision: number) => boolean;
  trackConnection: (conn: ConnectionManager) => void;
  closeConnection: (conn: ConnectionManager) => Promise<void>;
  resetWizardState: () => void;
  openForm: (
    title: string,
    fields: Array<{ key: string; label: string; value: string }>,
    submit: (values: Record<string, string>) => void | Promise<void>
  ) => void;
  render: () => void;
}

export async function pollLiveTraffic(host: NocControllerHost): Promise<void> {
  if (host.offline || host.isLoadingTraffic) return;
  host.isLoadingTraffic = true;
  const revision = host.getRevision();
  host.render();
  try {
    const samples = await fetchLiveTrafficSamples(host.routerConfig);
    if (host.isAlive(revision)) host.trafficSamples = samples;
  } finally {
    if (host.getRevision() === revision) host.isLoadingTraffic = false;
    host.render();
  }
}

export async function runNocDiagnose(host: NocControllerHost): Promise<void> {
  if (host.offline || host.isDiagnosing) return;
  host.isDiagnosing = true;
  const revision = host.getRevision();
  host.render();
  const conn = new ConnectionManager(host.routerConfig);
  host.trackConnection(conn);
  try {
    const report = await NocDoctor.diagnose(conn);
    if (host.isAlive(revision)) {
      host.nocReport = report;
      host.nocSelectedIndex = 0;
      host.artifacts = [{ name: 'noc-diagnostic-report.md', content: NocDoctor.formatMarkdownReport(report) }];
    }
  } finally {
    await host.closeConnection(conn);
    if (host.getRevision() === revision) host.isDiagnosing = false;
    host.render();
  }
}

export async function loadV7Hub(host: NocControllerHost): Promise<void> {
  if (host.offline || host.isLoadingV7) return;
  host.isLoadingV7 = true;
  const revision = host.getRevision();
  host.render();
  try {
    const snap = await fetchV7HubSnapshot(host.routerConfig);
    if (host.isAlive(revision)) {
      host.v7Snapshot = snap;
      host.v7SelectedIndex = 0;
    }
  } finally {
    if (host.getRevision() === revision) host.isLoadingV7 = false;
    host.render();
  }
}

export async function handleNocTabKey(host: NocControllerHost, key: { name: string }): Promise<void> {
  if (key.name === 'g') {
    host.nocMode = host.nocMode === 'findings' ? 'logs' : 'findings';
    host.render();
    return;
  }
  if (key.name === 'down' || key.name === 'j') {
    const len = host.nocReport?.findings.length || 1;
    host.nocSelectedIndex = Math.min(len - 1, host.nocSelectedIndex + 1);
    host.render();
    return;
  }
  if (key.name === 'up' || key.name === 'k') {
    host.nocSelectedIndex = Math.max(0, host.nocSelectedIndex - 1);
    host.render();
    return;
  }
  if (key.name === 'f' && host.nocReport) {
    const finding = host.nocReport.findings[host.nocSelectedIndex];
    if (finding) host.pendingMutation = createNocAutoFixMutation(host.routerConfig, host.targetName, finding);
    host.render();
    return;
  }
  if (key.name === 'return' || key.name === 'enter' || key.name === 'space') {
    await runNocDiagnose(host);
  }
}

export async function handleV7TabKey(host: NocControllerHost, key: { name: string }): Promise<void> {
  const subTabs: Record<string, V7SubTab> = { '1': 'wireguard', '2': 'containers', '3': 'adlist', '4': 'cake', '5': 'poe' };
  if (subTabs[key.name]) {
    host.v7SubTab = subTabs[key.name]!;
    host.v7SelectedIndex = 0;
    host.render();
    return;
  }
  if (key.name === 'down' || key.name === 'j') { host.v7SelectedIndex++; host.render(); return; }
  if (key.name === 'up' || key.name === 'k') { host.v7SelectedIndex = Math.max(0, host.v7SelectedIndex - 1); host.render(); return; }
  if (key.name === 'return' || key.name === 'enter' || key.name === 'space') { await loadV7Hub(host); return; }
  if (host.offline) { host.uiError = 'Connect to a router to manage live RouterOS v7 features.'; host.render(); return; }

  if (host.v7SubTab === 'containers' && key.name === 'x' && host.v7Snapshot?.containers.length) {
    const target = host.v7Snapshot.containers[Math.min(host.v7SelectedIndex, host.v7Snapshot.containers.length - 1)]!;
    const id = target['.id'] || target.name || target.tag;
    if (id) host.pendingMutation = createContainerRestartMutation(host.routerConfig, host.targetName, id);
    host.render();
  } else if (host.v7SubTab === 'poe' && key.name === 'p' && host.v7Snapshot?.poe.length) {
    const target = host.v7Snapshot.poe[Math.min(host.v7SelectedIndex, host.v7Snapshot.poe.length - 1)]!;
    if (target.name) host.pendingMutation = createPoeCycleMutation(host.routerConfig, host.targetName, target.name);
    host.render();
  } else if (host.v7SubTab === 'adlist' && key.name === 'a') {
    host.openForm('Add HTTPS DNS Adlist Feed (Guarded)', [
      { key: 'url', label: 'HTTPS Feed URL', value: 'https://raw.githubusercontent.com/StevenBlack/hosts/master/hosts' },
    ], (values) => {
      host.pendingMutation = createAdlistMutation(host.routerConfig, host.targetName, values.url || '');
    });
  } else if (host.v7SubTab === 'cake' && key.name === 'c') {
    host.openForm('Provision CAKE SQM Queue (Anti-Bufferbloat)', [
      { key: 'name', label: 'Queue Name', value: 'cake-sqm' },
      { key: 'target', label: 'Target CIDR', value: '192.168.88.0/24' },
      { key: 'upload', label: 'Max Upload', value: '50M' },
      { key: 'download', label: 'Max Download', value: '100M' },
    ], (values) => {
      host.pendingMutation = createCakeQueueMutation(host.routerConfig, host.targetName, {
        name: values.name || 'cake-sqm',
        target: values.target || '192.168.88.0/24',
        upload: values.upload || '50M',
        download: values.download || '100M',
      });
    });
  }
}

export function triggerQuickRollback(host: NocControllerHost): void {
  if (host.offline) { host.uiError = 'Quick Rollback requires a live router connection.'; host.render(); return; }
  const latest = getLatestRollbackEntry(host.routerConfig.host);
  if (!latest) {
    host.uiError = `No saved rollback points found for ${host.routerConfig.host} yet.`;
    host.render();
    return;
  }
  host.pendingMutation = createQuickRollbackMutation(host.routerConfig, host.targetName, latest);
  host.render();
}

export function stageAuditAutoFix(host: NocControllerHost): void {
  const target = host.auditFindings[host.auditSelectedIndex];
  if (target) host.pendingMutation = createAuditAutoFixMutation(host.routerConfig, host.targetName, target);
  host.render();
}

export async function handleAuditTabKey(host: NocControllerHost, key: { name: string }): Promise<void> {
  if (key.name === 'down' || key.name === 'j') {
    if (host.auditFindings.length > 0) {
      host.auditSelectedIndex = Math.min(host.auditFindings.length - 1, host.auditSelectedIndex + 1);
      host.render();
    }
    return;
  }
  if (key.name === 'up' || key.name === 'k') {
    host.auditSelectedIndex = Math.max(0, host.auditSelectedIndex - 1);
    host.render();
    return;
  }
  if (host.offline) { host.uiError = 'Router audit requires a connection; use Config Linter for offline files.'; host.render(); return; }
  if (key.name === 'f' && host.auditFindings.length > 0) {
    stageAuditAutoFix(host);
    return;
  }
  if ((key.name === 'space' || key.name === 'return') && !host.isAuditing) {
    host.isAuditing = true;
    const revision = host.getRevision();
    host.render();
    const conn = new ConnectionManager(host.routerConfig);
    host.trackConnection(conn);
    try {
      const report = await new SecurityAuditor(conn).runFullAudit();
      if (host.isAlive(revision)) {
        host.auditFindings = report.items;
        host.auditSelectedIndex = 0;
      }
    } catch (err) {
      if (!host.isAlive(revision)) return;
      host.auditFindings = [
        {
          id: 'F-ERR',
          pillar: 'Pillar 1: System Baseline',
          title: 'Audit Connection Failed',
          status: 'UNKNOWN',
          detail: `Could not connect to router at ${host.routerConfig.host}: ${ConfigSanitizer.sanitizeText(err instanceof Error ? err.message : String(err))}`,
          recommendation: '# Verify router IP, REST API port 443, and credentials in fleet.json or .env',
        },
      ];
    } finally {
      await host.closeConnection(conn);
      if (host.getRevision() === revision) host.isAuditing = false;
      host.render();
    }
  }
}

export async function handlePendingMutationKey(host: NocControllerHost, key: { name: string }): Promise<void> {
  const pending = host.pendingMutation;
  if (!pending) return;
  if (key.name === 'n' || key.name === 'escape') {
    host.pendingMutation = null;
    host.render();
    return;
  }
  if (key.name === 'y' || key.name === 'return' || key.name === 'enter') {
    host.pendingMutation = null;
    host.isGenerating = true;
    host.render();
    try {
      host.lastActionResult = await pending.execute();
      host.exportMessage = host.lastActionResult;
    } finally {
      host.isGenerating = false;
      host.render();
    }
  }
}

export async function handlePaletteKey(host: NocControllerHost, key: { name: string; sequence: string; ctrl?: boolean }): Promise<void> {
  if (key.name === 'escape') { host.paletteOpen = false; host.render(); return; }
  const matches = filterPaletteActions(host.paletteQuery, host.offline);
  if (key.name === 'down') { host.paletteIndex = Math.min(Math.max(0, matches.length - 1), host.paletteIndex + 1); host.render(); return; }
  if (key.name === 'up') { host.paletteIndex = Math.max(0, host.paletteIndex - 1); host.render(); return; }
  if (key.name === 'backspace') {
    host.paletteQuery = [...host.paletteQuery].slice(0, -1).join('');
    host.paletteIndex = 0;
    host.render();
    return;
  }
  if (key.name === 'return' || key.name === 'enter') {
    const chosen = matches[host.paletteIndex];
    host.paletteOpen = false;
    if (chosen) await runPaletteAction(host, chosen);
    else host.render();
    return;
  }
  if (key.sequence && key.sequence.length === 1 && !key.ctrl && !/[\x00-\x1f\x7f-\x9f]/.test(key.sequence)) {
    host.paletteQuery += key.sequence;
    host.paletteIndex = 0;
    host.render();
  }
}

async function runPaletteAction(host: NocControllerHost, action: PaletteAction): Promise<void> {
  if (action.id === 'quick-rollback') { triggerQuickRollback(host); return; }
  if (action.tab) {
    const idx = NAV_ITEMS.findIndex((i) => i.id === action.tab);
    if (idx >= 0) {
      host.selectedNavIndex = idx;
      host.activeTab = action.tab;
      host.resetWizardState();
      host.focus = 'content';
    }
  }
  if (action.id === 'run-noc-doctor') await runNocDiagnose(host);
  else if (action.id === 'live-traffic-monitor') await pollLiveTraffic(host);
  else if (action.id.startsWith('v7-')) {
    const map: Record<string, V7SubTab> = {
      'v7-wireguard': 'wireguard',
      'v7-containers': 'containers',
      'v7-adlist': 'adlist',
      'v7-cake': 'cake',
      'v7-poe': 'poe',
    };
    if (map[action.id]) host.v7SubTab = map[action.id]!;
    await loadV7Hub(host);
  } else host.render();
}
