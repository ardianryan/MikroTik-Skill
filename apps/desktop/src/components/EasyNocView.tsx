import { useEffect, useState } from 'preact/hooks';
import { invoke } from '@tauri-apps/api/core';
import type {
  AuditReport,
  ExperienceLevel,
  NocReport,
  PendingMutation,
  RollbackEntry,
} from '../types';
import { GuidedToolsPanel } from './GuidedToolsPanel';

type EasyTab = 'doctor' | 'audit' | 'traffic' | 'tools' | 'rollback';

interface EasyNocViewProps {
  activeDevice?: string;
  connected: boolean;
  experience: ExperienceLevel;
  onGoGateway: () => void;
  onQueueMutation: (m: PendingMutation) => void;
  onOpenWinboxPath: (path: string) => void;
  onNotify: (message: string, kind?: 'ok' | 'error') => void;
}

interface TrafficRow {
  name: string;
  running?: unknown;
  disabled?: unknown;
  linkDowns?: unknown;
  rxBps?: unknown;
  txBps?: unknown;
}

function formatBps(raw: unknown): string {
  const num = Number(raw ?? 0);
  if (!Number.isFinite(num) || num <= 0) return '0 bps';
  if (num >= 1_000_000_000) return `${(num / 1_000_000_000).toFixed(2)} Gbps`;
  if (num >= 1_000_000) return `${(num / 1_000_000).toFixed(2)} Mbps`;
  if (num >= 1_000) return `${(num / 1_000).toFixed(1)} Kbps`;
  return `${Math.round(num)} bps`;
}

export function EasyNocView({
  activeDevice,
  connected,
  experience,
  onGoGateway,
  onQueueMutation,
  onOpenWinboxPath,
  onNotify,
}: EasyNocViewProps) {
  const [tab, setTab] = useState<EasyTab>('doctor');

  const [nocReport, setNocReport] = useState<NocReport | null>(null);
  const [loadingDoctor, setLoadingDoctor] = useState(false);

  const [auditReport, setAuditReport] = useState<AuditReport | null>(null);
  const [loadingAudit, setLoadingAudit] = useState(false);

  const [trafficRows, setTrafficRows] = useState<TrafficRow[]>([]);
  const [pollingTraffic, setPollingTraffic] = useState(false);

  const [rollbacks, setRollbacks] = useState<RollbackEntry[]>([]);
  const [loadingRollbacks, setLoadingRollbacks] = useState(false);

  async function runDoctor() {
    setLoadingDoctor(true);
    try {
      const report = await invoke<NocReport>('run_noc_doctor', { deviceName: activeDevice });
      setNocReport(report);
    } catch (err) {
      onNotify(String(err), 'error');
    } finally {
      setLoadingDoctor(false);
    }
  }

  async function runAudit() {
    setLoadingAudit(true);
    try {
      const report = await invoke<AuditReport>('run_security_audit', { deviceName: activeDevice });
      setAuditReport(report);
    } catch (err) {
      onNotify(String(err), 'error');
    } finally {
      setLoadingAudit(false);
    }
  }

  async function refreshRollbacks() {
    setLoadingRollbacks(true);
    try {
      const list = await invoke<RollbackEntry[]>('list_rollbacks', { host: undefined });
      setRollbacks(list);
    } catch (err) {
      onNotify(String(err), 'error');
    } finally {
      setLoadingRollbacks(false);
    }
  }

  useEffect(() => {
    if (!connected || tab !== 'traffic' || !pollingTraffic) return;
    let cancelled = false;
    const poll = async () => {
      try {
        const rows = await invoke<TrafficRow[]>('live_traffic_poll', { deviceName: activeDevice });
        if (!cancelled) setTrafficRows(rows);
      } catch (err) {
        if (!cancelled) {
          setPollingTraffic(false);
          onNotify(String(err), 'error');
        }
      }
    };
    void poll();
    const timer = window.setInterval(() => void poll(), 1800);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [connected, tab, pollingTraffic, activeDevice]);

  useEffect(() => {
    if (tab === 'rollback') {
      void refreshRollbacks();
    }
  }, [tab]);

  function OfflineNotice({ detail }: { detail: string }) {
    return (
      <div class="empty-state">
        <span>{detail}</span>
        <button type="button" class="btn btn-primary btn-sm" onClick={onGoGateway}>
          Open Router Connections
        </button>
      </div>
    );
  }

  return (
    <div class="main-area">
      <div class="subnav" role="tablist" aria-label="Diagnostic and Tool Views">
        <button
          type="button"
          class={`subnav-btn ${tab === 'doctor' ? 'active' : ''}`}
          onClick={() => setTab('doctor')}
        >
          System Health
        </button>
        <button
          type="button"
          class={`subnav-btn ${tab === 'audit' ? 'active' : ''}`}
          onClick={() => setTab('audit')}
        >
          Security Check
        </button>
        <button
          type="button"
          class={`subnav-btn ${tab === 'traffic' ? 'active' : ''}`}
          onClick={() => setTab('traffic')}
        >
          Live Traffic
        </button>
        <button
          type="button"
          class={`subnav-btn ${tab === 'tools' ? 'active' : ''}`}
          onClick={() => setTab('tools')}
        >
          Configuration Tools
        </button>
        <button
          type="button"
          class={`subnav-btn ${tab === 'rollback' ? 'active' : ''}`}
          onClick={() => setTab('rollback')}
        >
          Undo History
        </button>
      </div>

      <div class="scroll-pane">
        {tab === 'doctor' && (
          <div class="finding-list">
            <div class="card">
              <div class="card-header">
                <div>
                  <h2 class="card-title">System Health Check (NOC Doctor)</h2>
                  <p class="card-sub">
                    Scans hardware load, down links, WireGuard tunnels, containers, and router error logs with guided safe fixes.
                  </p>
                </div>
                <button
                  type="button"
                  class="btn btn-primary"
                  disabled={!connected || loadingDoctor}
                  onClick={() => void runDoctor()}
                >
                  {loadingDoctor ? 'Checking Router...' : 'Run Health Check'}
                </button>
              </div>

              {!connected && (
                <OfflineNotice detail="No router connected. Connect to a router profile first to run live health diagnostics." />
              )}

              {nocReport && (
                <>
                  <div class="grid-metrics">
                    <div class="metric-box">
                      <div class="metric-label">Status</div>
                      <div class="metric-value">
                        <span class={`badge ${nocReport.overallHealth}`}>{nocReport.overallHealth}</span>
                      </div>
                    </div>
                    <div class="metric-box">
                      <div class="metric-label">CPU / Memory</div>
                      <div class="metric-value mono">
                        {nocReport.summary.cpuLoad}% / {nocReport.summary.memoryUsedPercent}%
                      </div>
                    </div>
                    <div class="metric-box">
                      <div class="metric-label">Active Ports</div>
                      <div class="metric-value mono">
                        {nocReport.summary.activeInterfaces} / {nocReport.summary.totalInterfaces}
                      </div>
                    </div>
                    <div class="metric-box">
                      <div class="metric-label">Netwatch Down</div>
                      <div class="metric-value mono">{nocReport.summary.netwatchDown}</div>
                    </div>
                    <div class="metric-box">
                      <div class="metric-label">WireGuard Stale</div>
                      <div class="metric-value mono">
                        {nocReport.summary.wgPeersStale} / {nocReport.summary.wgPeersTotal}
                      </div>
                    </div>
                    <div class="metric-box">
                      <div class="metric-label">Temperature / Uptime</div>
                      <div class="metric-value mono">
                        {nocReport.summary.maxTempC != null ? `${nocReport.summary.maxTempC}C` : 'N/A'} |{' '}
                        {nocReport.summary.uptime}
                      </div>
                    </div>
                  </div>

                  <div class="finding-list">
                    {nocReport.findings.map((f) => (
                      <div key={f.id} class="finding-card">
                        <div class="toolbar">
                          <div>
                            <span class={`badge ${f.severity}`}>{f.severity}</span>{' '}
                            <span class="mono brand-sub">[{f.id}]</span> <strong>{f.title}</strong>
                          </div>
                          {f.autoFix && (
                            <button
                              type="button"
                              class="btn btn-primary btn-sm"
                              onClick={() =>
                                onQueueMutation({
                                  title: f.autoFix!.title,
                                  command: f.autoFix!.command,
                                  rollback: f.autoFix!.rollback,
                                  reason: `[${f.id}] ${f.title}`,
                                  risk: f.autoFix!.risk || 'medium',
                                })
                              }
                            >
                              Preview Fix: {f.autoFix.title}
                            </button>
                          )}
                        </div>
                        <div class="mt-sm">
                          <strong>Summary:</strong> {f.plainImpact}
                        </div>
                        {experience === 'engineer' && (
                          <div class="mt-xs finding-detail">
                            <strong>Technical Detail:</strong> {f.technicalDetail}
                          </div>
                        )}
                        <div class="mt-xs finding-action">
                          <strong>Next Step:</strong> {f.recommendation}
                        </div>
                      </div>
                    ))}
                  </div>

                  {nocReport.recentErrors.length > 0 && (
                    <div class="card mt-md">
                      <h3 class="card-title mb-sm">Recent Router Error Logs</h3>
                      <div class="table-wrap">
                        <table>
                          <thead>
                            <tr>
                              <th>Time</th>
                              <th>Topics</th>
                              <th>Message</th>
                            </tr>
                          </thead>
                          <tbody>
                            {nocReport.recentErrors.map((log, idx) => (
                              <tr key={`${log.time}-${idx}`}>
                                <td class="mono">{log.time}</td>
                                <td class="mono">{log.topics}</td>
                                <td>{log.message}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        )}

        {tab === 'audit' && (
          <div class="card">
            <div class="card-header">
              <div>
                <h2 class="card-title">Security Audit</h2>
                <p class="card-sub">
                  Checks exposed services, open DNS resolvers, firewall filters, bridge loop protection, and unencrypted REST settings.
                </p>
              </div>
              <button
                type="button"
                class="btn btn-primary"
                disabled={!connected || loadingAudit}
                onClick={() => void runAudit()}
              >
                {loadingAudit ? 'Auditing...' : 'Run Security Check'}
              </button>
            </div>

            {!connected && (
              <OfflineNotice detail="Connect to a router first to inspect its firewall and service security posture." />
            )}

            {auditReport && (
              <>
                <div class="toolbar mb-md">
                  <div>
                    <strong>{auditReport.routerIdentity || 'MikroTik Router'}</strong>{' '}
                    <span class="mono brand-sub">RouterOS {auditReport.firmwareVersion}</span>
                  </div>
                  <div class={`badge ${auditReport.overallScore.toLowerCase()}`}>
                    Result: {auditReport.overallScore}
                  </div>
                </div>
                <div class="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>ID</th>
                        <th>Area</th>
                        <th>Status</th>
                        <th>Finding</th>
                        <th>Fix Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {auditReport.items.map((item) => (
                        <tr key={item.id}>
                          <td class="mono">{item.id}</td>
                          <td>{item.pillar}</td>
                          <td>
                            <span class={`badge ${item.status.toLowerCase()}`}>{item.status}</span>
                          </td>
                          <td>
                            <div>
                              <strong>{item.title}</strong>
                            </div>
                            <div class="brand-sub">{item.detail}</div>
                          </td>
                          <td>
                            {item.remediationCommand ? (
                              <button
                                type="button"
                                class="btn btn-primary btn-sm"
                                onClick={() =>
                                  onQueueMutation({
                                    title: `Fix ${item.id}: ${item.title}`,
                                    command: item.remediationCommand!,
                                    rollback:
                                      item.remediationRollback ||
                                      `/log warning "Manual verification required after ${item.id}"`,
                                    reason: item.recommendation || item.detail,
                                    risk: item.status === 'CRITICAL' ? 'high' : 'medium',
                                  })
                                }
                              >
                                Preview Safe Fix
                              </button>
                            ) : (
                              <span class="brand-sub">{item.recommendation || 'No action needed'}</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>
        )}

        {tab === 'traffic' && (
          <div class="card">
            <div class="card-header">
              <div>
                <h2 class="card-title">Live Interface Traffic</h2>
                <p class="card-sub">Monitors real-time receive and transmit bitrates across active router ports.</p>
              </div>
              <button
                type="button"
                class={`btn ${pollingTraffic ? 'btn-danger' : 'btn-primary'}`}
                disabled={!connected}
                onClick={() => setPollingTraffic((p) => !p)}
              >
                {pollingTraffic ? 'Stop Monitoring' : 'Start Monitoring'}
              </button>
            </div>

            {!connected ? (
              <OfflineNotice detail="Connect to a router to stream live interface throughput." />
            ) : trafficRows.length === 0 ? (
              <div class="empty-state">
                <span>Press Start Monitoring to begin sampling router interface rates.</span>
              </div>
            ) : (
              <div class="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Interface</th>
                      <th>Link</th>
                      <th>Download (RX)</th>
                      <th>Upload (TX)</th>
                      <th>Link Drops</th>
                      <th>Inspect</th>
                    </tr>
                  </thead>
                  <tbody>
                    {trafficRows.map((row) => (
                      <tr key={row.name}>
                        <td class="mono">
                          <strong>{row.name}</strong>
                        </td>
                        <td>
                          {String(row.disabled) === 'true' ? (
                            <span class="badge warn">Disabled</span>
                          ) : String(row.running) === 'true' ? (
                            <span class="badge ok">Up</span>
                          ) : (
                            <span class="badge crit">No Link</span>
                          )}
                        </td>
                        <td class="mono">{formatBps(row.rxBps)}</td>
                        <td class="mono">{formatBps(row.txBps)}</td>
                        <td class="mono">{String(row.linkDowns ?? 0)}</td>
                        <td>
                          <button
                            type="button"
                            class="btn btn-sm"
                            onClick={() => onOpenWinboxPath('/interface')}
                          >
                            Open in Winbox Explorer
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {tab === 'tools' && (
          <GuidedToolsPanel
            connected={connected}
            onQueueMutation={onQueueMutation}
            onNotify={onNotify}
          />
        )}

        {tab === 'rollback' && (
          <div class="card">
            <div class="card-header">
              <div>
                <h2 class="card-title">Configuration Undo History</h2>
                <p class="card-sub">
                  Each applied configuration saves a reversible command so you can restore the previous state safely.
                </p>
              </div>
              <button
                type="button"
                class="btn btn-sm"
                disabled={loadingRollbacks}
                onClick={() => void refreshRollbacks()}
              >
                Refresh History
              </button>
            </div>

            {rollbacks.length === 0 ? (
              <div class="empty-state">
                <span>No recorded changes yet. Mutations applied through Safe-Mode will appear here.</span>
              </div>
            ) : (
              <div class="finding-list">
                {rollbacks.map((entry) => (
                  <div key={entry.id} class="finding-card">
                    <div class="toolbar">
                      <div>
                        <span class={`badge ${entry.status === 'rolled-back' ? 'ok' : 'info'}`}>
                          {entry.status}
                        </span>{' '}
                        <strong>{entry.actionTitle}</strong>{' '}
                        <span class="mono brand-sub">
                          ({entry.host}) {entry.timestamp}
                        </span>
                      </div>
                      <button
                        type="button"
                        class="btn btn-primary btn-sm"
                        disabled={!connected || !entry.rollback}
                        onClick={() =>
                          onQueueMutation({
                            title: `Undo: ${entry.actionTitle}`,
                            command: entry.rollback,
                            rollback: entry.command,
                            reason: `Undo journal entry ${entry.id}`,
                            risk: 'medium',
                            rollbackEntryId: entry.id,
                          })
                        }
                      >
                        Preview Undo
                      </button>
                    </div>
                    {experience === 'engineer' && (
                      <pre class="code-block mt-sm">
                        Applied: {entry.command}
                        {'\n'}
                        Undo: {entry.rollback || '(none)'}
                      </pre>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
