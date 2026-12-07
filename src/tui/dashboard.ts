import { ConfigSanitizer } from '../safety/sanitizer.js';
import chalk from 'chalk';
import { TextForm, type FormKey } from './form.js';
import { exportLocalArtifacts, type LocalArtifact } from '../safety/local-artifacts.js';
import type { LintResult } from '../safety/linter.js';
import { z } from 'zod';
import { TerminalScreen } from './screen.js';
import { truncate } from './utils.js';
import { saveAddRouterForm, triggerFleetKey, triggerHotspotWizard, triggerLinterKey, triggerPccWizard, triggerWireguardWizard, type WizardHost } from './wizards.js';
import type { AuditItem } from '../client/types.js';
import { renderGatewayView, handleGatewayKey, type AddRouterForm, type GatewayRenderContext } from './gateway-view.js';
import {
  renderHeader, renderNavigation, renderFooter, renderTelemetryContent, renderAuditContent,
  renderPccContent, renderWireguardContent, renderHotspotContent, renderMonitorContent,
  renderFleetContent, renderLinterContent, renderProfilesContent, renderNocDoctorContent,
  renderV7HubContent, renderWinboxContent, NAV_ITEMS,
  type LiveTrafficSample, type TuiTab, type TabViewsContext,
} from './tab-views.js';
import type { NocReport } from '../safety/noc-doctor.js';
import {
  renderCommandPaletteLines,
  renderHelpGuideLines,
} from './palette.js';
import {
  renderSafeMutationModal,
  type PendingSafeMutation,
  type V7HubSnapshot,
  type V7SubTab,
} from './noc-view.js';
import {
  handleAuditTabKey,
  handleNocTabKey,
  handlePaletteKey,
  handlePendingMutationKey,
  handleV7TabKey,
  loadV7Hub,
  pollLiveTraffic,
  runNocDiagnose,
  triggerQuickRollback,
  type NocControllerHost,
} from './noc-controller.js';
import { ConnectionManager } from '../client/connection-manager.js';
import { sanitizeConfig, getDeviceConfig, RouterConfigSchema, type RouterConfig } from '../config/profile.js';
import { getFleetStore, setActiveFleetDevice, type FleetStore } from '../config/fleet.js';
import type { WireGuardProvisionResult } from '../safety/wireguard.js';
import { createInitialWinboxState, type WinboxState } from './winbox-view.js';
import { handleWinboxTabKey, loadActiveWinboxMenu, type WinboxControllerHost } from './winbox-controller.js';
import { discoverMndpNeighbors, type MndpNeighbor } from '../client/mndp.js';

export interface TuiDashboardOptions {
  device?: string;
  offline?: boolean;
  screen?: TerminalScreen;
}

/**
 * Main Fullscreen Terminal User Interface (TUI) Dashboard & Wizard Engine.
 */
export class TuiDashboard {
  private screen: TerminalScreen;
  private offline: boolean;
  private form: TextForm | null = null;
  private submitForm: ((values: Record<string, string>) => void | Promise<void>) | null = null;
  private artifacts: LocalArtifact[] = [];
  private exportMessage: string | null = null;
  private lintResult: LintResult | null = null;
  private lintIndex = 0;
  private activeTab: TuiTab = 'telemetry';
  private selectedNavIndex = 0;
  private isRunning = false;
  private finish: (() => void) | null = null;
  private revision = 0;
  private uiError: string | null = null;
  private isGenerating = false;
  private telemetryPending: number | null = null;
  private targetName: string;
  private connections = new Set<ConnectionManager>();
  private focus: 'nav' | 'content' | 'wizard' = 'nav';

  // Top-Level View State: 'gateway' (Login / Router Selector) vs 'dashboard' (Full Sidebar TUI)
  private currentView: 'gateway' | 'dashboard' = 'gateway';
  private gatewayMode: 'select' | 'add' | 'neighbors' = 'select';
  private neighbors: MndpNeighbor[] = [];
  private selectedNeighborIndex = 0;
  private isScanningNeighbors = false;
  private gatewayError: string | null = null;
  private isConnecting = false;
  private connectingTargetName = '';

  // Multi-Router Fleet State
  private fleetStore: FleetStore;
  private selectedFleetIndex = 0;
  private wizardMode: 'pcc' | 'wireguard' | 'hotspot' | 'add-router' | null = null;
  private addRouterField = 0;
  private addRouterForm: AddRouterForm = {
    name: '',
    host: '192.168.88.1',
    port: '443',
    user: 'admin',
    password: '',
    model: 'E60iUGS',
    preferBinary: false,
  };

  // Live Router Telemetry
  private routerConfig: RouterConfig;
  private connectionStatus: 'connected' | 'connecting' | 'offline' = 'connecting';
  private routerOsVersion = 'RouterOS v7';
  private boardModel = 'MikroTik Hardware';
  private uptime = '-';
  private cpuLoad = 0;
  private freeMemory = 0;
  private totalMemory = 0;

  // Wizard States
  private wizardData: Record<string, string> = {};
  private wizardResult: string | null = null;
  private wireguardResult: WireGuardProvisionResult | null = null;
  private auditFindings: AuditItem[] = [];
  private auditSelectedIndex = 0;
  private isAuditing = false;

  // Live Traffic, NOC Doctor, RouterOS v7 Hub & Overlays
  private trafficSamples: LiveTrafficSample[] = [];
  private isLoadingTraffic = false;
  private isDiagnosing = false;
  private nocReport: NocReport | null = null;
  private nocMode: 'findings' | 'logs' = 'findings';
  private nocSelectedIndex = 0;
  private v7SubTab: V7SubTab = 'wireguard';
  private v7SelectedIndex = 0;
  private isLoadingV7 = false;
  private v7Snapshot: V7HubSnapshot | null = null;
  private lastActionResult: string | null = null;
  private pendingMutation: PendingSafeMutation | null = null;
  private paletteOpen = false;
  private paletteQuery = '';
  private paletteIndex = 0;
  private showHelp = false;
  private winboxState: WinboxState = createInitialWinboxState();

  constructor(options: TuiDashboardOptions = {}) {
    this.screen = options.screen ?? new TerminalScreen();
    this.offline = options.offline === true;
    if (this.offline && options.device) throw new Error('Offline mode cannot select a router target');
    this.fleetStore = this.offline ? { devices: [], activeDevice: '' } : getFleetStore();

    this.routerConfig = this.offline ? RouterConfigSchema.parse({ host: 'localhost', user: 'offline', password: '' }) : getDeviceConfig(options.device);
    this.targetName = this.offline ? 'Offline tools' : options.device || this.routerConfig.host;
    this.currentView = options.device || this.offline ? 'dashboard' : 'gateway';
    if (this.offline) this.connectionStatus = 'offline';
    this.gatewayMode = 'select';

  }

  /**
   * Start TUI and initiate asynchronous connection polling.
   */
  public async start(): Promise<void> {
    if (this.isRunning) throw new Error('TUI is already running');
    this.isRunning = true;
    const finished = new Promise<void>((resolve) => { this.finish = resolve; });
    try {
      this.screen.enter();
      this.screen.onInterrupt(() => this.stop());
      this.setupKeyBindings();
      this.screen.onResize(() => this.render());
      this.render();
      if (this.currentView === 'dashboard' && !this.offline) this.runAction(() => this.fetchSystemTelemetry());
      await finished;
    } finally { this.stop(); }
  }

  public stop(): void {
    this.isRunning = false;
    this.revision++;
    this.screen.leave();
    this.finish?.();
    this.finish = null;
    for (const conn of this.connections) void conn.close().catch(() => {});
    this.connections.clear();
  }

  private runAction(action: () => void | Promise<void>): void {
    const revision = this.revision;
    void Promise.resolve().then(action).catch((error: unknown) => {
      if (!this.isRunning || revision !== this.revision) return;
      this.uiError = ConfigSanitizer.sanitizeText(error instanceof z.ZodError ? error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('; ') : error instanceof Error ? error.message : String(error));
      this.gatewayError = this.uiError;
      this.isConnecting = false;
      this.isGenerating = false;
      this.render();
    });
  }

  private async closeConnection(conn: ConnectionManager): Promise<void> {
    this.connections.delete(conn);
    await conn.close().catch(() => {});
  }

  private async fetchSystemTelemetry(): Promise<void> {
    if (this.offline || this.telemetryPending === this.revision || !this.isRunning) return;
    const revision = this.revision;
    this.telemetryPending = revision;
    const config = this.routerConfig;
    this.connectionStatus = 'connecting';
    this.render();
    const conn = new ConnectionManager(config);
    this.connections.add(conn);
    try {
      const test = await conn.testConnection();
      if (!this.isRunning || revision !== this.revision) return;
      this.connectionStatus = test.successful ? 'connected' : 'offline';
      if (test.successful) {
        this.routerOsVersion = test.routerOsVersion || 'v7.x';
        this.boardModel = test.boardModel || 'MikroTik';
        this.uptime = test.uptime || '-';
        const resource = await conn.getResource();
        if (!this.isRunning || revision !== this.revision) return;
        this.cpuLoad = Number(resource['cpu-load']) || 0;
        this.freeMemory = Number(resource['free-memory']) || 0;
        this.totalMemory = Number(resource['total-memory']) || 0;
      } else this.uiError = ConfigSanitizer.sanitizeText(test.error || 'Router is offline');
    } catch (error) {
      if (this.isRunning && revision === this.revision) {
        this.connectionStatus = 'offline';
        this.uiError = ConfigSanitizer.sanitizeText(error instanceof z.ZodError ? error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('; ') : error instanceof Error ? error.message : String(error));
      }
    } finally {
      await this.closeConnection(conn);
      if (this.telemetryPending === revision) this.telemetryPending = null;
      if (revision === this.revision) this.render();
    }
  }

  private async attemptConnectDevice(dev: { name: string; host: string; port: number; user: string; model?: string; preferBinary?: boolean }): Promise<void> {
    if (this.offline) throw new Error('Restart TUI without --offline to connect to a router');
    if (this.isConnecting) return;
    this.isConnecting = true;
    this.gatewayError = null;
    this.connectingTargetName = `${dev.name} (${dev.host}:${dev.port})`;
    const revision = ++this.revision;
    this.render();
    let conn: ConnectionManager | undefined;
    try {
      const config = getDeviceConfig(dev.name);
      conn = new ConnectionManager(config);
      this.connections.add(conn);
      const result = await conn.testConnection();
      if (!this.isRunning || revision !== this.revision) return;
      if (!result.successful) throw new Error(result.error || 'Router connection failed');
      setActiveFleetDevice(dev.name);
      this.fleetStore = getFleetStore();
      this.routerConfig = config;
      this.targetName = dev.name;
      this.auditFindings = [];
      this.auditSelectedIndex = 0;
      this.isAuditing = false;
      this.trafficSamples = [];
      this.nocReport = null;
      this.nocSelectedIndex = 0;
      this.v7Snapshot = null;
      this.v7SelectedIndex = 0;
      this.pendingMutation = null;
      this.lastActionResult = null;
      this.currentView = 'dashboard';
      this.resetWizardState();
      this.activeTab = 'telemetry';
      this.selectedNavIndex = 0;
      this.focus = 'content';
      this.connectionStatus = 'connected';
      this.uiError = null;
      this.runAction(() => this.fetchSystemTelemetry());
    } catch (error) {
      if (this.isRunning && revision === this.revision) {
        this.gatewayError = ConfigSanitizer.sanitizeText(error instanceof Error ? error.message : String(error));
        this.uiError = this.gatewayError;
        this.connectionStatus = 'offline';
      }
    } finally {
      if (conn) await this.closeConnection(conn);
      if (revision === this.revision) this.isConnecting = false;
      this.render();
    }
  }

  private async submitAddRouterForm(): Promise<void> {
    const newDev = saveAddRouterForm(this.addRouterForm);
    this.fleetStore = getFleetStore();
    if (this.wizardMode === 'add-router') { this.wizardMode = null; this.focus = 'content'; }
    await this.attemptConnectDevice(newDev);
  }

  private handleGatewayKey(key: { name: string; sequence: string; ctrl?: boolean; shift?: boolean }): void {
    const self = this;
    handleGatewayKey({
      get gatewayMode() { return self.gatewayMode; },
      set gatewayMode(v) { self.gatewayMode = v; },
      get fleetStore() { return self.fleetStore; },
      set fleetStore(v) { self.fleetStore = v; },
      get selectedFleetIndex() { return self.selectedFleetIndex; },
      set selectedFleetIndex(v) { self.selectedFleetIndex = v; },
      get neighbors() { return self.neighbors; },
      get selectedNeighborIndex() { return self.selectedNeighborIndex; },
      set selectedNeighborIndex(v) { self.selectedNeighborIndex = v; },
      get isScanningNeighbors() { return self.isScanningNeighbors; },
      get gatewayError() { return self.gatewayError; },
      set gatewayError(v) { self.gatewayError = v; },
      get addRouterField() { return self.addRouterField; },
      set addRouterField(v) { self.addRouterField = v; },
      get addRouterForm() { return self.addRouterForm; },
      set addRouterForm(v) { self.addRouterForm = v; },
      get isConnecting() { return self.isConnecting; },
      set isConnecting(v) { self.isConnecting = v; },
      stop: () => self.stop(),
      render: () => self.render(),
      runAction: (action) => self.runAction(action),
      scanNeighbors: async () => { self.isScanningNeighbors = true; self.render(); try { self.neighbors = await discoverMndpNeighbors(); self.selectedNeighborIndex = 0; } finally { self.isScanningNeighbors = false; self.render(); } },
      attemptConnectDevice: (dev) => self.attemptConnectDevice(dev),
      submitAddRouterForm: () => self.submitAddRouterForm(),
    }, key);
  }

  private setupKeyBindings(): void {
    this.screen.onKey((key) => this.runAction(async () => {
      if (key.ctrl && key.name === 'q') { this.stop(); return; }
      if (this.pendingMutation) { await handlePendingMutationKey(this.getNocHost(), key); return; }
      if (this.showHelp) {
        if (key.name === 'escape' || key.sequence === '?' || key.name === 'return') { this.showHelp = false; this.render(); }
        return;
      }
      if (this.paletteOpen) { await handlePaletteKey(this.getNocHost(), key); return; }
      if (this.form) { await this.handleFormKey(key); return; }
      if (this.currentView === 'gateway' && key.ctrl && key.name === 'o') {
        this.offline = true; this.revision++; this.connectionStatus = 'offline'; this.targetName = 'Offline tools';
        this.currentView = 'dashboard'; this.render(); return;
      }
      if (this.currentView === 'gateway') {
        this.handleGatewayKey(key);
        return;
      }

      if (key.name === 'q' && this.focus !== 'wizard') {
        this.stop();
        return;
      }

      if ((key.name === 'l' || key.name === 'L') && this.focus !== 'wizard') {
        if (this.offline) { this.uiError = 'Restart without --offline to connect to a router.'; this.render(); return; }
        this.revision++;
        this.auditFindings = [];
        this.isAuditing = false;
        this.currentView = 'gateway';
        this.gatewayMode = 'select';
        this.gatewayError = null;
        this.render();
        return;
      }

      if (this.focus === 'wizard' && this.wizardMode === 'add-router') {
        this.handleAddRouterKey(key);
        return;
      }

      if (this.focus === 'content' && this.activeTab === 'hotspot' && /^[1-4]$/.test(key.name)) { this.handleHotspotWizardKey(key); return; }
      if (this.focus === 'content' && this.activeTab === 'v7hub' && /^[1-5]$/.test(key.name)) { await handleV7TabKey(this.getNocHost(), key); return; }

      if (this.focus !== 'wizard' && (key.sequence === '/' || (key.ctrl && key.name === 'k'))) {
        this.paletteOpen = true; this.paletteQuery = ''; this.paletteIndex = 0; this.render(); return;
      }
      if (this.focus !== 'wizard' && key.sequence === '?') {
        this.showHelp = !this.showHelp; this.render(); return;
      }
      if (this.focus !== 'wizard' && key.name === 'b') {
        triggerQuickRollback(this.getNocHost()); return;
      }

      if (key.name === 'tab') {
        this.focus = this.focus === 'nav' ? 'content' : 'nav';
        this.render();
        return;
      }

      if (this.focus !== 'wizard' && (key.name === '0' || key.name === 'v' || key.name === 'w' || (key.name && /^[1-9]$/.test(key.name)))) {
        const idx = key.name === '0' ? 9 : key.name === 'v' ? 10 : key.name === 'w' ? 11 : parseInt(key.name, 10) - 1;
        const targetNav = NAV_ITEMS[idx];
        if (targetNav) {
          this.selectedNavIndex = idx;
          this.activeTab = targetNav.id;
          this.resetWizardState();
          this.render();
          return;
        }
      }

      if (key.name === 'r' && this.focus !== 'wizard') {
        if (this.activeTab === 'monitor' && !this.offline) this.runAction(() => pollLiveTraffic(this.getNocHost()));
        else if (this.activeTab === 'noc' && !this.offline) this.runAction(() => runNocDiagnose(this.getNocHost()));
        else if (this.activeTab === 'v7hub' && !this.offline) this.runAction(() => loadV7Hub(this.getNocHost()));
        else if (this.activeTab === 'winbox' && !this.offline) this.runAction(() => loadActiveWinboxMenu(this.getWinboxHost()));
        else this.runAction(() => this.fetchSystemTelemetry());
        return;
      }

      // Navigation Pane Focus
      if (this.focus === 'nav') {
        if (key.name === 'up' || key.name === 'k') {
          this.selectedNavIndex = (this.selectedNavIndex - 1 + NAV_ITEMS.length) % NAV_ITEMS.length;
          const nav = NAV_ITEMS[this.selectedNavIndex];
          if (nav) this.activeTab = nav.id;
          this.resetWizardState();
          this.render();
        } else if (key.name === 'down' || key.name === 'j') {
          this.selectedNavIndex = (this.selectedNavIndex + 1) % NAV_ITEMS.length;
          const nav = NAV_ITEMS[this.selectedNavIndex];
          if (nav) this.activeTab = nav.id;
          this.resetWizardState();
          this.render();
        } else if (key.name === 'return' || key.name === 'enter' || key.name === 'space') {
          this.focus = 'content';
          this.render();
        }
        return;
      }

      // Content / Wizard Pane Focus
      if (this.focus === 'content' || this.focus === 'wizard') {
        this.handleContentKey(key);
      }
    }));
  }

  private resetWizardState(): void {
    this.artifacts = []; this.exportMessage = null; this.form = null; this.submitForm = null;
    this.lintResult = null; this.lintIndex = 0;
    this.wizardData = {};
    this.wizardResult = null;
    this.wireguardResult = null;
    this.wizardMode = null;
    this.uiError = null;
    this.focus = 'nav';
  }

  private handleContentKey(key: { name: string; sequence: string }): void {
    if (key.name === 'escape') {
      this.resetWizardState();
      this.render();
      return;
    }

    if (key.name === 'e' && this.artifacts.length) { this.openExportForm(); return; }
    if (this.activeTab === 'linter') { this.handleLinterKey(key); return; }
    if (this.activeTab === 'fleet') this.handleFleetKey(key);
    else if (this.activeTab === 'pcc') this.handlePccWizardKey(key);
    else if (this.activeTab === 'wireguard') this.runAction(() => this.handleWireguardWizardKey(key));
    else if (this.activeTab === 'hotspot') this.handleHotspotWizardKey(key);
    else if (this.activeTab === 'audit') this.runAction(() => handleAuditTabKey(this.getNocHost(), key));
    else if (this.activeTab === 'monitor') {
      if (['return', 'enter', 'space'].includes(key.name) && !this.offline) this.runAction(() => pollLiveTraffic(this.getNocHost()));
    } else if (this.activeTab === 'noc') this.runAction(() => handleNocTabKey(this.getNocHost(), key));
    else if (this.activeTab === 'v7hub') this.runAction(() => handleV7TabKey(this.getNocHost(), key));
    else if (this.activeTab === 'winbox') this.runAction(() => handleWinboxTabKey(this.getWinboxHost(), key));
  }

  private getWinboxHost(): WinboxControllerHost {
    const self = this;
    return {
      get offline() { return self.offline; },
      get routerConfig() { return self.routerConfig; },
      get targetName() { return self.targetName; },
      get winboxState() { return self.winboxState; },
      get pendingMutation() { return self.pendingMutation; },
      set pendingMutation(v) { self.pendingMutation = v; },
      get uiError() { return self.uiError; },
      set uiError(v) { self.uiError = v; },
      getRevision: () => self.revision,
      isAlive: (rev) => self.isRunning && rev === self.revision,
      trackConnection: (conn) => { self.connections.add(conn); },
      closeConnection: (conn) => self.closeConnection(conn),
      openForm: (title, fields, submit) => self.openForm(title, fields, submit),
      render: () => self.render(),
    };
  }

  private handleFleetKey(key: { name: string }): void {
    const self = this;
    triggerFleetKey({
      get offline() { return self.offline; },
      get fleetStore() { return self.fleetStore; },
      set fleetStore(v) { self.fleetStore = v; },
      get selectedFleetIndex() { return self.selectedFleetIndex; },
      set selectedFleetIndex(v) { self.selectedFleetIndex = v; },
      get routerConfig() { return self.routerConfig; },
      set routerConfig(v) { self.routerConfig = v; },
      get focus() { return self.focus; },
      set focus(v) { self.focus = v; },
      get wizardMode() { return self.wizardMode; },
      set wizardMode(v) { self.wizardMode = v; },
      get addRouterField() { return self.addRouterField; },
      set addRouterField(v) { self.addRouterField = v; },
      get addRouterForm() { return self.addRouterForm; },
      set addRouterForm(v) { self.addRouterForm = v; },
      get uiError() { return self.uiError; },
      set uiError(v) { self.uiError = v; },
      render: () => self.render(),
      attemptConnectDevice: (dev) => self.attemptConnectDevice(dev),
      fetchSystemTelemetry: () => self.fetchSystemTelemetry(),
      runAction: (action) => self.runAction(action),
    }, key.name);
  }

  private handleAddRouterKey(key: { name: string; sequence: string; ctrl?: boolean; shift?: boolean }): void {
    if (key.name === 'escape') { this.focus = 'content'; this.wizardMode = null; this.uiError = null; this.render(); return; }
    this.handleGatewayFormKey(key);
  }

  private handleGatewayFormKey(key: { name: string; sequence: string; ctrl?: boolean; shift?: boolean }): void {
    const previousMode = this.gatewayMode;
    this.gatewayMode = 'add';
    try { this.handleGatewayKey(key); } finally { this.gatewayMode = previousMode; }
  }

  private openForm(title: string, fields: Array<{ key: string; label: string; value: string }>, submit: (values: Record<string, string>) => void | Promise<void>): void {
    this.form = new TextForm(title, fields); this.submitForm = submit; this.focus = 'wizard'; this.uiError = null; this.render();
  }

  private async handleFormKey(key: FormKey): Promise<void> {
    const form = this.form;
    if (!form || this.isGenerating) return;
    const action = form.handle(key);
    this.uiError = null;
    if (action === 'cancel') { this.form = null; this.submitForm = null; this.focus = 'content'; }
    if (action === 'submit' && this.submitForm) {
      this.isGenerating = true;
      try {
        await this.submitForm(form.values());
        if (this.form === form) { this.form = null; this.submitForm = null; this.focus = 'content'; }
      } finally { this.isGenerating = false; }
    }
    this.render();
  }

  private openExportForm(): void {
    this.openForm('Export to a NEW directory (existing paths are never overwritten)', [
      { key: 'path', label: 'Directory', value: '' },
    ], (values) => {
      if (!values.path) throw new Error('Enter a destination directory');
      this.exportMessage = `Saved ${this.artifacts.length} files to ${exportLocalArtifacts(values.path, this.artifacts)}`;
    });
  }

  private getWizardHost(): WizardHost {
    const self = this;
    return {
      get wizardData() { return self.wizardData; },
      set wizardData(v) { self.wizardData = v; },
      get wizardResult() { return self.wizardResult; },
      set wizardResult(v) { self.wizardResult = v; },
      get wireguardResult() { return self.wireguardResult; },
      set wireguardResult(v) { self.wireguardResult = v; },
      get artifacts() { return self.artifacts; },
      set artifacts(v) { self.artifacts = v; },
      get exportMessage() { return self.exportMessage; },
      set exportMessage(v) { self.exportMessage = v; },
      get lintResult() { return self.lintResult; },
      set lintResult(v) { self.lintResult = v; },
      get lintIndex() { return self.lintIndex; },
      set lintIndex(v) { self.lintIndex = v; },
      getRevision: () => self.revision,
      isAlive: (rev) => self.isRunning && rev === self.revision,
      render: () => self.render(),
      openForm: (title, fields, submit) => self.openForm(title, fields, submit),
    };
  }

  private handlePccWizardKey(key: { name: string }): void {
    triggerPccWizard(this.getWizardHost(), key.name);
  }

  private async handleWireguardWizardKey(key: { name: string }): Promise<void> {
    triggerWireguardWizard(this.getWizardHost(), key.name);
  }

  private handleHotspotWizardKey(key: { name: string }): void {
    triggerHotspotWizard(this.getWizardHost(), key.name);
  }

  private handleLinterKey(key: { name: string }): void {
    triggerLinterKey(this.getWizardHost(), key.name);
  }

  private getNocHost(): NocControllerHost {
    const self = this;
    return {
      get offline() { return self.offline; },
      get routerConfig() { return self.routerConfig; },
      get targetName() { return self.targetName; },
      get activeTab() { return self.activeTab; },
      set activeTab(v) { self.activeTab = v; },
      get selectedNavIndex() { return self.selectedNavIndex; },
      set selectedNavIndex(v) { self.selectedNavIndex = v; },
      get focus() { return self.focus; },
      set focus(v) { self.focus = v; },
      get uiError() { return self.uiError; },
      set uiError(v) { self.uiError = v; },
      get exportMessage() { return self.exportMessage; },
      set exportMessage(v) { self.exportMessage = v; },
      get artifacts() { return self.artifacts; },
      set artifacts(v) { self.artifacts = v; },
      get isGenerating() { return self.isGenerating; },
      set isGenerating(v) { self.isGenerating = v; },
      get trafficSamples() { return self.trafficSamples; },
      set trafficSamples(v) { self.trafficSamples = v; },
      get isLoadingTraffic() { return self.isLoadingTraffic; },
      set isLoadingTraffic(v) { self.isLoadingTraffic = v; },
      get isDiagnosing() { return self.isDiagnosing; },
      set isDiagnosing(v) { self.isDiagnosing = v; },
      get nocReport() { return self.nocReport; },
      set nocReport(v) { self.nocReport = v; },
      get nocMode() { return self.nocMode; },
      set nocMode(v) { self.nocMode = v; },
      get nocSelectedIndex() { return self.nocSelectedIndex; },
      set nocSelectedIndex(v) { self.nocSelectedIndex = v; },
      get v7SubTab() { return self.v7SubTab; },
      set v7SubTab(v) { self.v7SubTab = v; },
      get v7SelectedIndex() { return self.v7SelectedIndex; },
      set v7SelectedIndex(v) { self.v7SelectedIndex = v; },
      get isLoadingV7() { return self.isLoadingV7; },
      set isLoadingV7(v) { self.isLoadingV7 = v; },
      get v7Snapshot() { return self.v7Snapshot; },
      set v7Snapshot(v) { self.v7Snapshot = v; },
      get lastActionResult() { return self.lastActionResult; },
      set lastActionResult(v) { self.lastActionResult = v; },
      get pendingMutation() { return self.pendingMutation; },
      set pendingMutation(v) { self.pendingMutation = v; },
      get paletteOpen() { return self.paletteOpen; },
      set paletteOpen(v) { self.paletteOpen = v; },
      get paletteQuery() { return self.paletteQuery; },
      set paletteQuery(v) { self.paletteQuery = v; },
      get paletteIndex() { return self.paletteIndex; },
      set paletteIndex(v) { self.paletteIndex = v; },
      get isAuditing() { return self.isAuditing; },
      set isAuditing(v) { self.isAuditing = v; },
      get auditFindings() { return self.auditFindings; },
      set auditFindings(v) { self.auditFindings = v; },
      get auditSelectedIndex() { return self.auditSelectedIndex; },
      set auditSelectedIndex(v) { self.auditSelectedIndex = v; },
      getRevision: () => self.revision,
      isAlive: (rev) => self.isRunning && rev === self.revision,
      trackConnection: (conn) => { self.connections.add(conn); },
      closeConnection: (conn) => self.closeConnection(conn),
      resetWizardState: () => self.resetWizardState(),
      openForm: (title, fields, submit) => self.openForm(title, fields, submit),
      render: () => self.render(),
    };
  }

  /**
   * Render complete dashboard frame.
   */
  private getGatewayContext(): GatewayRenderContext {
    return {
      gatewayMode: this.gatewayMode,
      fleetStore: this.fleetStore,
      selectedFleetIndex: this.selectedFleetIndex,
      neighbors: this.neighbors,
      selectedNeighborIndex: this.selectedNeighborIndex,
      isScanningNeighbors: this.isScanningNeighbors,
      isConnecting: this.isConnecting,
      connectingTargetName: this.connectingTargetName,
      gatewayError: this.gatewayError,
      addRouterForm: this.addRouterForm,
      addRouterField: this.addRouterField,
    };
  }

  private getTabContext(): TabViewsContext {
    return {
      offline: this.offline,
      cpuLoad: this.cpuLoad,
      totalMemory: this.totalMemory,
      freeMemory: this.freeMemory,
      boardModel: this.boardModel,
      routerOsVersion: this.routerOsVersion,
      uptime: this.uptime,
      isAuditing: this.isAuditing,
      auditFindings: this.auditFindings,
      auditSelectedIndex: this.auditSelectedIndex,
      trafficSamples: this.trafficSamples,
      isLoadingTraffic: this.isLoadingTraffic,
      isDiagnosing: this.isDiagnosing,
      nocReport: this.nocReport,
      nocMode: this.nocMode,
      nocSelectedIndex: this.nocSelectedIndex,
      v7SubTab: this.v7SubTab,
      v7SelectedIndex: this.v7SelectedIndex,
      isLoadingV7: this.isLoadingV7,
      v7Snapshot: this.v7Snapshot,
      lastActionResult: this.lastActionResult,
      wizardResult: this.wizardResult,
      wireguardResult: this.wireguardResult,
      wizardData: this.wizardData,
      wizardMode: this.wizardMode,
      fleetStore: this.fleetStore,
      selectedFleetIndex: this.selectedFleetIndex,
      addRouterForm: this.addRouterForm,
      addRouterField: this.addRouterField,
      lintResult: this.lintResult,
      lintIndex: this.lintIndex,
      winboxState: this.winboxState,
    };
  }

  public render(): void {
    if (!this.isRunning) return;
    const { rows, cols } = this.screen.getDimensions();
    this.screen.clear();
    if (cols < 60 || rows < 24) { this.screen.write(truncate('Terminal too small: use at least 60 columns and 24 rows. Ctrl+C exits.', cols)); return; }

    if (this.currentView === 'gateway') {
      renderGatewayView(this.screen, this.getGatewayContext(), rows, cols);
      return;
    }

    const safeCfg = sanitizeConfig(this.routerConfig);
    const navWidth = Math.min(26, Math.floor(cols * 0.28));
    const contentWidth = cols - navWidth - 3;
    const mainHeight = rows - 5;

    renderHeader(
      this.screen,
      cols,
      safeCfg.host,
      this.connectionStatus,
      this.targetName,
      this.boardModel,
      this.routerOsVersion
    );
    renderNavigation(this.screen, navWidth, mainHeight, this.selectedNavIndex, this.focus === 'nav');
    this.renderMainContent(navWidth + 3, mainHeight, contentWidth);
    renderFooter(this.screen, rows, cols);
  }

  private renderMainContent(startCol: number, height: number, width: number): void {
    const lines: string[] = [];
    if (this.uiError) lines.push(chalk.red(truncate(this.uiError, width - 4)));
    if (this.exportMessage) lines.push(chalk.yellow(truncate(this.exportMessage, width - 4)));
    if (this.artifacts.length && !this.form) lines.push('[e] Export bundle  [Enter] Edit/generate  [Esc] Reset');
    const activeItem = NAV_ITEMS[this.selectedNavIndex] || NAV_ITEMS[0]!;

    if (this.pendingMutation) lines.push(...renderSafeMutationModal(this.pendingMutation, width));
    else if (this.showHelp) lines.push(...renderHelpGuideLines(width));
    else if (this.paletteOpen) lines.push(...renderCommandPaletteLines(this.paletteQuery, this.paletteIndex, this.offline, width));
    else if (this.form) lines.push(...this.form.lines(Math.max(1, height - lines.length - 7), width - 4));
    else {
      const ctx = this.getTabContext();
      const renderers: Record<TuiTab, (out: string[], w: number, c: TabViewsContext) => void> = {
        telemetry: renderTelemetryContent,
        audit: (out, _w, c) => renderAuditContent(out, c),
        pcc: (out, _w, c) => renderPccContent(out, c),
        wireguard: (out, _w, c) => renderWireguardContent(out, c),
        hotspot: (out, _w, c) => renderHotspotContent(out, c),
        monitor: (out, _w, c) => renderMonitorContent(out, c),
        fleet: (out, _w, c) => renderFleetContent(out, c),
        linter: (out, _w, c) => renderLinterContent(out, c),
        profiles: (out) => renderProfilesContent(out),
        noc: renderNocDoctorContent,
        v7hub: renderV7HubContent,
        winbox: (out, w, c) => renderWinboxContent(out, w, c.offline, c.winboxState),
      };
      renderers[this.activeTab](lines, width, ctx);
    }

    this.screen.drawBox(4, startCol, height, width, {
      title: `${activeItem.icon} ${activeItem.title.toUpperCase()}`,
      focused: this.focus === 'content' || this.focus === 'wizard',
      lines,
    });
  }
}
