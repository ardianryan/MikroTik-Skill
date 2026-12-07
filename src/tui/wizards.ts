import {
  addFleetDevice,
  fleetDeviceToRouterConfig,
  getActiveFleetDevice,
  getFleetStore,
  removeFleetDevice,
  type FleetDevice,
  type FleetStore,
} from '../config/fleet.js';
import { loadRouterConfig, type RouterConfig } from '../config/profile.js';
import { HotspotPortalGenerator, type HotspotAuthModel } from '../safety/hotspot-generator.js';
import type { AddRouterForm } from './gateway-view.js';
import type { LintResult } from '../safety/linter.js';
import { lintLocalFile, lintReport, type LocalArtifact } from '../safety/local-artifacts.js';
import { PccCalculator } from '../safety/pcc-calculator.js';
import { HotspotSchema, PccSchema, WireGuardSchema } from '../safety/validation.js';
import { WireGuardProvisioner, type WireGuardProvisionResult } from '../safety/wireguard.js';

export interface WizardHost {
  wizardData: Record<string, string>;
  wizardResult: string | null;
  wireguardResult: WireGuardProvisionResult | null;
  artifacts: LocalArtifact[];
  exportMessage: string | null;
  lintResult: LintResult | null;
  lintIndex: number;
  getRevision: () => number;
  isAlive: (revision: number) => boolean;
  render: () => void;
  openForm: (
    title: string,
    fields: Array<{ key: string; label: string; value: string }>,
    submit: (values: Record<string, string>) => void | Promise<void>
  ) => void;
}

export function triggerPccWizard(host: WizardHost, keyName: string): void {
  if (!['w', 'return', 'enter'].includes(keyName)) return;
  host.openForm(
    'PCC generator — WAN rows: name:weight:gateway, separated by commas',
    [
      { key: 'wans', label: 'WANs', value: host.wizardData.wans || 'ISP1:2:192.168.1.1,ISP2:1:192.168.2.1' },
      { key: 'lan', label: 'LAN interface', value: host.wizardData.lan || 'bridge-lan' },
      { key: 'classifier', label: 'Classifier', value: host.wizardData.classifier || 'both-addresses-and-ports' },
    ],
    (values) => {
      const wans = (values.wans || '').split(',').map((row) => {
        const match = /^([^:]+):(\d+):(.+)$/.exec(row.trim());
        if (!match) throw new Error('WAN format: ISP1:2:192.168.1.1,ISP2:1:192.168.2.1');
        return { name: match[1]!, weight: Number(match[2]), gateway: match[3]! };
      });
      const options = PccSchema.parse({ wans, lanInterface: values.lan, classifier: values.classifier });
      const result = PccCalculator.calculate(options);
      host.wizardData = values;
      host.wizardResult = result.script;
      host.artifacts = [{ name: 'pcc.rsc', content: result.script }];
      host.exportMessage = `${result.totalStreams} streams: ${Object.entries(result.streamsPerWan)
        .map(([name, streams]) => `${name}=${streams.length}`)
        .join(', ')}`;
    }
  );
}

export function triggerWireguardWizard(host: WizardHost, keyName: string): void {
  if (!['g', 'return', 'enter'].includes(keyName)) return;
  host.openForm(
    'WireGuard client — local provisioning only',
    [
      { key: 'serverPublicKey', label: 'Server public key', value: host.wizardData.serverPublicKey || '' },
      { key: 'clientName', label: 'Client name', value: host.wizardData.clientName || 'wg-client-phone' },
      { key: 'clientIp', label: 'Client IP/CIDR', value: host.wizardData.clientIp || '10.10.0.2/32' },
      { key: 'serverEndpoint', label: 'Server host:port', value: host.wizardData.serverEndpoint || 'vpn.example.com:13231' },
      { key: 'interfaceName', label: 'Router interface', value: host.wizardData.interfaceName || 'wg0' },
      { key: 'dns', label: 'DNS IPs', value: host.wizardData.dns || '10.10.0.1' },
      { key: 'allowedIps', label: 'Allowed IPs', value: host.wizardData.allowedIps || '0.0.0.0/0, ::/0' },
    ],
    async (values) => {
      if (!WireGuardSchema.shape.serverPublicKey.safeParse(values.serverPublicKey).success) {
        throw new Error('Enter a valid 44-character base64 server public key.');
      }
      const options = WireGuardSchema.parse(values);
      const revision = host.getRevision();
      const result = await WireGuardProvisioner.provisionClient(options);
      if (!host.isAlive(revision)) return;
      host.wizardData = values;
      host.wireguardResult = result;
      host.artifacts = [
        { name: 'client.conf', content: result.clientConfig },
        { name: 'router-peer.rsc', content: result.routerPeerCommand },
      ];
      host.exportMessage = 'Provisioning files contain private/preshared keys; stored with permission 0600.';
    }
  );
}

export function triggerHotspotWizard(host: WizardHost, keyName: string): void {
  if (['1', '2', '3', '4'].includes(keyName)) {
    const models: HotspotAuthModel[] = ['all-in-one', 'voucher', 'member', 'dual'];
    host.wizardData.authModel = models[Number(keyName) - 1]!;
    host.render();
    return;
  }
  if (!['w', 'return', 'enter'].includes(keyName)) return;
  host.openForm(
    'Hotspot portal bundle',
    [
      { key: 'venueName', label: 'Venue name', value: host.wizardData.venueName || 'Guest Wi-Fi' },
      { key: 'model', label: 'Auth model', value: host.wizardData.authModel || 'all-in-one' },
      { key: 'dnsName', label: 'Portal DNS name', value: host.wizardData.dnsName || 'wifi.venue.lan' },
      { key: 'googleAuthUrl', label: 'HTTPS auth URL', value: host.wizardData.googleAuthUrl || '' },
      { key: 'enableTrial', label: 'Trial (yes/no)', value: host.wizardData.enableTrial || 'no' },
    ],
    (values) => {
      if (!['yes', 'no'].includes(values.enableTrial || '')) throw new Error('Trial must be yes or no');
      if (values.model === 'all-in-one' && !values.googleAuthUrl) {
        throw new Error('All-in-one requires your HTTPS authentication URL; choose voucher/member/dual otherwise');
      }
      const options = HotspotSchema.parse({
        ...values,
        googleAuthUrl: values.googleAuthUrl || undefined,
        enableTrial: values.enableTrial === 'yes',
      });
      const result = HotspotPortalGenerator.generate(options);
      host.wizardData = { ...values, authModel: options.model || 'all-in-one' };
      host.wizardResult = `Auth Model: ${options.model?.toUpperCase()}\nLogin HTML: ${Buffer.byteLength(result.loginHtml)} bytes\nStatus HTML: ${Buffer.byteLength(result.statusHtml)} bytes`;
      host.artifacts = [
        { name: 'login.html', content: result.loginHtml },
        { name: 'status.html', content: result.statusHtml },
        { name: 'hotspot_config.rsc', content: result.routerOsScript },
      ];
      host.exportMessage = null;
    }
  );
}

export function triggerLinterKey(host: WizardHost, keyName: string): void {
  if (keyName === 'down') host.lintIndex = Math.min((host.lintResult?.findings.length || 1) - 1, host.lintIndex + 1);
  else if (keyName === 'up') host.lintIndex = Math.max(0, host.lintIndex - 1);
  else if (['return', 'enter', 'o'].includes(keyName)) {
    host.openForm('Offline configuration linter (maximum 128 KiB)', [{ key: 'path', label: '.rsc file', value: '' }], (values) => {
      const result = lintLocalFile(values.path || '');
      host.lintResult = result;
      host.lintIndex = 0;
      host.artifacts = [{ name: 'lint-report.json', content: lintReport(result) }];
      host.exportMessage = null;
    });
  }
  host.render();
}

export interface FleetHost {
  offline: boolean;
  fleetStore: FleetStore;
  selectedFleetIndex: number;
  routerConfig: RouterConfig;
  focus: 'nav' | 'content' | 'wizard';
  wizardMode: 'pcc' | 'wireguard' | 'hotspot' | 'add-router' | null;
  addRouterField: number;
  addRouterForm: AddRouterForm;
  uiError: string | null;
  render: () => void;
  attemptConnectDevice: (dev: FleetStore['devices'][number]) => Promise<void>;
  fetchSystemTelemetry: () => Promise<void>;
  runAction: (action: () => void | Promise<void>) => void;
}

export function triggerFleetKey(host: FleetHost, keyName: string): void {
  if (host.offline) { host.uiError = 'Restart without --offline to manage router credentials.'; host.render(); return; }
  const devices = host.fleetStore.devices;
  if (keyName === 'up' || keyName === 'k') {
    if (devices.length > 0) { host.selectedFleetIndex = (host.selectedFleetIndex - 1 + devices.length) % devices.length; host.render(); }
  } else if (keyName === 'down' || keyName === 'j') {
    if (devices.length > 0) { host.selectedFleetIndex = (host.selectedFleetIndex + 1) % devices.length; host.render(); }
  } else if (keyName === 's' || keyName === 'return' || keyName === 'enter') {
    const targetDev = devices[host.selectedFleetIndex];
    if (targetDev) host.runAction(() => host.attemptConnectDevice(targetDev));
  } else if (keyName === 'a') {
    host.focus = 'wizard';
    host.wizardMode = 'add-router';
    host.addRouterField = 0;
    host.addRouterForm = { name: `router-${devices.length + 1}`, host: '192.168.88.1', port: '443', user: 'admin', password: '', model: 'E60iUGS', preferBinary: false };
    host.render();
  } else if (keyName === 'd') {
    const targetDev = devices[host.selectedFleetIndex];
    if (targetDev && devices.length > 1) {
      removeFleetDevice(targetDev.name);
      host.fleetStore = getFleetStore();
      host.selectedFleetIndex = Math.max(0, host.selectedFleetIndex - 1);
      const active = getActiveFleetDevice();
      if (active) {
        host.routerConfig = fleetDeviceToRouterConfig(active);
        host.runAction(() => host.fetchSystemTelemetry());
      }
      host.render();
    }
  }
}

export function saveAddRouterForm(form: AddRouterForm): FleetDevice {
  const name = (form.name || `router-${Date.now().toString(36)}`).trim();
  const host = (form.host || '192.168.88.1').trim();
  const preferBinary = Boolean(form.preferBinary);
  const portText = form.port.trim();
  if (!/^\d+$/.test(portText)) throw new Error('Port must be an integer between 1 and 65535');
  const port = Number(portText);
  const user = (form.user || 'admin').trim();
  loadRouterConfig({ host, user, password: form.password, restPort: port });
  return addFleetDevice({
    name,
    host,
    port,
    user,
    password: form.password,
    model: (form.model || 'MikroTik E60iUGS').trim(),
    preferBinary,
    useSsl: preferBinary ? port === 8729 : port === 443 || port === 8443,
  });
}
