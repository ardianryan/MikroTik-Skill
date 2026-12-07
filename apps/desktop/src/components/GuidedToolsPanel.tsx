import { useState } from 'preact/hooks';
import { invoke } from '@tauri-apps/api/core';
import type { PendingMutation } from '../types';

type ToolSubTab = 'pcc' | 'wireguard' | 'hotspot' | 'linter';

interface GuidedToolsPanelProps {
  connected: boolean;
  onQueueMutation: (m: PendingMutation) => void;
  onNotify: (message: string, kind?: 'ok' | 'error') => void;
}

export function GuidedToolsPanel({
  connected,
  onQueueMutation,
  onNotify,
}: GuidedToolsPanelProps) {
  const [toolTab, setToolTab] = useState<ToolSubTab>('pcc');

  // Vendor-neutral WAN labels (ISP1 / ISP2)
  const [wan1Name, setWan1Name] = useState('ISP1');
  const [wan1Gw, setWan1Gw] = useState('192.0.2.1');
  const [wan1Weight, setWan1Weight] = useState('2');
  const [wan2Name, setWan2Name] = useState('ISP2');
  const [wan2Gw, setWan2Gw] = useState('198.51.100.1');
  const [wan2Weight, setWan2Weight] = useState('1');
  const [lanBridge, setLanBridge] = useState('bridge-lan');
  const [pccClassifier, setPccClassifier] = useState('both-addresses-and-ports');
  const [pccOutput, setPccOutput] = useState('');

  const [wgClientName, setWgClientName] = useState('laptop-noc');
  const [wgClientIp, setWgClientIp] = useState('10.10.0.2/32');
  const [wgEndpoint, setWgEndpoint] = useState('vpn.example.com:13231');
  const [wgServerKey, setWgServerKey] = useState('AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=');
  const [wgInterface, setWgInterface] = useState('wg-noc');
  const [wgResult, setWgResult] = useState<{
    clientPublicKey: string;
    clientConfig: string;
    routerPeerCommand: string;
    qrSvg: string;
  } | null>(null);

  const [hsVenue, setHsVenue] = useState('Public Hotspot');
  const [hsModel, setHsModel] = useState('voucher');
  const [hsDns, setHsDns] = useState('hotspot.local');
  const [hsTrial, setHsTrial] = useState(true);
  const [hsResult, setHsResult] = useState<{
    loginHtml: string;
    statusHtml: string;
    routerOsScript: string;
  } | null>(null);

  const [lintScript, setLintScript] = useState(
    '/ip service set telnet disabled=no\n/ip firewall filter add chain=input action=accept'
  );
  const [lintReport, setLintReport] = useState<{
    passed: boolean;
    findings: Array<{
      id: string;
      severity: string;
      line: number;
      rawLine: string;
      rule: string;
      message: string;
      remediation: string;
    }>;
    summary: { critical: number; high: number; warn: number; info: number; total: number };
  } | null>(null);

  async function handleGeneratePcc() {
    try {
      const res = await invoke<{ script: string; totalStreams: number }>('generate_pcc', {
        options: {
          wans: [
            { name: wan1Name, gateway: wan1Gw, weight: Number.parseInt(wan1Weight, 10) || 1 },
            { name: wan2Name, gateway: wan2Gw, weight: Number.parseInt(wan2Weight, 10) || 1 },
          ],
          lanInterface: lanBridge,
          classifier: pccClassifier,
        },
      });
      setPccOutput(res.script);
      onNotify(`Generated ${res.totalStreams}-stream load balancing script.`, 'ok');
    } catch (err) {
      onNotify(String(err), 'error');
    }
  }

  async function handleProvisionWg() {
    try {
      const res = await invoke<NonNullable<typeof wgResult>>('provision_wireguard', {
        input: {
          clientName: wgClientName,
          clientIp: wgClientIp,
          serverEndpoint: wgEndpoint,
          serverPublicKey: wgServerKey,
          interfaceName: wgInterface,
        },
      });
      setWgResult(res);
      onNotify('Generated WireGuard keypair, client config, and QR code locally.', 'ok');
    } catch (err) {
      onNotify(String(err), 'error');
    }
  }

  async function handleGenerateHotspot() {
    try {
      const res = await invoke<NonNullable<typeof hsResult>>('generate_hotspot', {
        input: {
          venueName: hsVenue,
          model: hsModel,
          dnsName: hsDns,
          enableTrial: hsTrial,
          trialUptime: '00:30:00',
          voucherRateLimit: '5M/10M',
        },
      });
      setHsResult(res);
      onNotify('Generated Hotspot portal HTML and RouterOS setup script.', 'ok');
    } catch (err) {
      onNotify(String(err), 'error');
    }
  }

  async function handleLintScript() {
    try {
      const res = await invoke<NonNullable<typeof lintReport>>('lint_rsc', { script: lintScript });
      setLintReport(res);
    } catch (err) {
      onNotify(String(err), 'error');
    }
  }

  return (
    <div class="card">
      <div class="card-header">
        <div>
          <h2 class="card-title">Configuration Generators & Script Checker</h2>
          <p class="card-sub">
            Works completely offline. Generate scripts to review locally or apply safely when connected.
          </p>
        </div>
        <div class="toolbar-group">
          {(['pcc', 'wireguard', 'hotspot', 'linter'] as ToolSubTab[]).map((t) => (
            <button
              key={t}
              type="button"
              class={`btn btn-sm ${toolTab === t ? 'btn-primary' : ''}`}
              onClick={() => setToolTab(t)}
            >
              {t === 'pcc'
                ? 'Dual-WAN Balancer'
                : t === 'wireguard'
                  ? 'WireGuard QR'
                  : t === 'hotspot'
                    ? 'Hotspot Portal'
                    : 'Script Checker'}
            </button>
          ))}
        </div>
      </div>

      {toolTab === 'pcc' && (
        <div class="finding-list">
          <div class="field-grid">
            <div class="field">
              <label>Primary WAN Label</label>
              <input
                class="input"
                value={wan1Name}
                onInput={(e) => setWan1Name((e.target as HTMLInputElement).value)}
              />
            </div>
            <div class="field">
              <label>WAN1 Gateway IP</label>
              <input
                class="input mono"
                value={wan1Gw}
                onInput={(e) => setWan1Gw((e.target as HTMLInputElement).value)}
              />
            </div>
            <div class="field">
              <label>WAN1 Ratio Weight</label>
              <input
                class="input mono"
                type="number"
                value={wan1Weight}
                onInput={(e) => setWan1Weight((e.target as HTMLInputElement).value)}
              />
            </div>
            <div class="field">
              <label>Secondary WAN Label</label>
              <input
                class="input"
                value={wan2Name}
                onInput={(e) => setWan2Name((e.target as HTMLInputElement).value)}
              />
            </div>
            <div class="field">
              <label>WAN2 Gateway IP</label>
              <input
                class="input mono"
                value={wan2Gw}
                onInput={(e) => setWan2Gw((e.target as HTMLInputElement).value)}
              />
            </div>
            <div class="field">
              <label>WAN2 Ratio Weight</label>
              <input
                class="input mono"
                type="number"
                value={wan2Weight}
                onInput={(e) => setWan2Weight((e.target as HTMLInputElement).value)}
              />
            </div>
            <div class="field">
              <label>LAN Bridge Interface</label>
              <input
                class="input mono"
                value={lanBridge}
                onInput={(e) => setLanBridge((e.target as HTMLInputElement).value)}
              />
            </div>
            <div class="field">
              <label>Traffic Split Classifier</label>
              <select
                class="select"
                value={pccClassifier}
                onChange={(e) => setPccClassifier((e.target as HTMLSelectElement).value)}
              >
                <option value="both-addresses-and-ports">Both Addresses & Ports (Highest throughput)</option>
                <option value="both-addresses">Both Addresses (Safer for HTTPS / banking)</option>
                <option value="src-address">Source IP Only (Strict session sticky)</option>
              </select>
            </div>
          </div>
          <div class="toolbar">
            <button type="button" class="btn btn-primary" onClick={() => void handleGeneratePcc()}>
              Generate PCC Script
            </button>
            {pccOutput && (
              <button
                type="button"
                class="btn"
                onClick={() => void navigator.clipboard.writeText(pccOutput)}
              >
                Copy Script
              </button>
            )}
          </div>
          {pccOutput && <pre class="code-block">{pccOutput}</pre>}
        </div>
      )}

      {toolTab === 'wireguard' && (
        <div class="finding-list">
          <div class="field-grid">
            <div class="field">
              <label>Client Name</label>
              <input
                class="input"
                value={wgClientName}
                onInput={(e) => setWgClientName((e.target as HTMLInputElement).value)}
              />
            </div>
            <div class="field">
              <label>Client Tunnel IP</label>
              <input
                class="input mono"
                value={wgClientIp}
                onInput={(e) => setWgClientIp((e.target as HTMLInputElement).value)}
              />
            </div>
            <div class="field">
              <label>Router Endpoint Host:Port</label>
              <input
                class="input mono"
                value={wgEndpoint}
                onInput={(e) => setWgEndpoint((e.target as HTMLInputElement).value)}
              />
            </div>
            <div class="field">
              <label>Router WireGuard Public Key</label>
              <input
                class="input mono"
                value={wgServerKey}
                onInput={(e) => setWgServerKey((e.target as HTMLInputElement).value)}
              />
            </div>
            <div class="field">
              <label>Router Interface Name</label>
              <input
                class="input mono"
                value={wgInterface}
                onInput={(e) => setWgInterface((e.target as HTMLInputElement).value)}
              />
            </div>
          </div>
          <div>
            <button type="button" class="btn btn-primary" onClick={() => void handleProvisionWg()}>
              Generate WireGuard Config & QR
            </button>
          </div>
          {wgResult && (
            <div class="grid-2">
              <div>
                <div class="metric-label mb-xs">Scan with WireGuard Mobile App</div>
                <div class="qr-preview">
                  <img
                    class="qr-image"
                    src={`data:image/svg+xml;utf8,${encodeURIComponent(wgResult.qrSvg)}`}
                    alt={`WireGuard QR Code for ${wgClientName}`}
                  />
                </div>
              </div>
              <div class="finding-list">
                <div>
                  <div class="metric-label">Client Config (.conf)</div>
                  <pre class="code-block">{wgResult.clientConfig}</pre>
                </div>
                <div>
                  <div class="metric-label">Router Peer Command</div>
                  <pre class="code-block">{wgResult.routerPeerCommand}</pre>
                  {connected && (
                    <button
                      type="button"
                      class="btn btn-primary btn-sm mt-sm"
                      onClick={() =>
                        onQueueMutation({
                          title: `Add WireGuard Peer ${wgClientName}`,
                          command: wgResult.routerPeerCommand,
                          rollback: `/interface wireguard peers remove [find comment="${wgClientName}"]`,
                          reason: 'Add WireGuard peer from Desktop generator',
                          risk: 'low',
                        })
                      }
                    >
                      Apply Peer to Router
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {toolTab === 'hotspot' && (
        <div class="finding-list">
          <div class="field-grid">
            <div class="field">
              <label>Venue Name</label>
              <input
                class="input"
                value={hsVenue}
                onInput={(e) => setHsVenue((e.target as HTMLInputElement).value)}
              />
            </div>
            <div class="field">
              <label>Login Mode</label>
              <select
                class="select"
                value={hsModel}
                onChange={(e) => setHsModel((e.target as HTMLSelectElement).value)}
              >
                <option value="voucher">Voucher Code</option>
                <option value="trial">Free Trial Only</option>
                <option value="user-pass">Username & Password</option>
                <option value="hybrid">Combined (Voucher + Login)</option>
              </select>
            </div>
            <div class="field">
              <label>Portal Domain Name</label>
              <input
                class="input mono"
                value={hsDns}
                onInput={(e) => setHsDns((e.target as HTMLInputElement).value)}
              />
            </div>
            <div class="field justify-end">
              <label class="checkbox-row">
                <input
                  type="checkbox"
                  checked={hsTrial}
                  onChange={(e) => setHsTrial((e.target as HTMLInputElement).checked)}
                />
                Allow Free Trial Login
              </label>
            </div>
          </div>
          <div>
            <button type="button" class="btn btn-primary" onClick={() => void handleGenerateHotspot()}>
              Build Hotspot Bundle
            </button>
          </div>
          {hsResult && (
            <div class="finding-list">
              <div>
                <div class="metric-label">RouterOS Setup Script</div>
                <pre class="code-block">{hsResult.routerOsScript}</pre>
              </div>
              <div>
                <div class="metric-label">login.html</div>
                <pre class="code-block">{hsResult.loginHtml}</pre>
              </div>
            </div>
          )}
        </div>
      )}

      {toolTab === 'linter' && (
        <div class="finding-list">
          <textarea
            class="textarea"
            aria-label="RouterOS configuration script input"
            value={lintScript}
            onInput={(e) => setLintScript((e.target as HTMLTextAreaElement).value)}
          />
          <div>
            <button type="button" class="btn btn-primary" onClick={() => void handleLintScript()}>
              Check Script for Issues
            </button>
          </div>
          {lintReport && (
            <div class="finding-list">
              <div class="toolbar">
                <span class={`badge ${lintReport.passed ? 'ok' : 'crit'}`}>
                  {lintReport.passed ? 'Clean Script' : 'Warnings Found'}
                </span>
                <span class="mono brand-sub">
                  Critical: {lintReport.summary.critical} | High: {lintReport.summary.high} | Warn:{' '}
                  {lintReport.summary.warn}
                </span>
              </div>
              {lintReport.findings.map((f, idx) => (
                <div key={`${f.id}-${idx}`} class="finding-card">
                  <span class={`badge ${f.severity}`}>{f.severity}</span>{' '}
                  <span class="mono">
                    Line {f.line} [{f.id}]
                  </span>{' '}
                  <strong>{f.rule}</strong>
                  <div class="mt-xs">{f.message}</div>
                  <div class="brand-sub mt-xs">Fix: {f.remediation}</div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
