import { useState } from 'preact/hooks';
import { invoke } from '@tauri-apps/api/core';
import type { ExperienceLevel, MndpNeighbor, SafeFleetDevice } from '../types';

interface GatewayViewProps {
  fleet: SafeFleetDevice[];
  activeDevice?: string;
  connecting: boolean;
  experience: ExperienceLevel;
  onRefreshFleet: () => Promise<void>;
  onConnect: (deviceName?: string) => Promise<void>;
  onNotify: (message: string, kind?: 'ok' | 'error') => void;
}

export function GatewayView({
  fleet,
  activeDevice,
  connecting,
  experience,
  onRefreshFleet,
  onConnect,
  onNotify,
}: GatewayViewProps) {
  const [name, setName] = useState('core-router');
  const [host, setHost] = useState('192.168.88.1');
  const [port, setPort] = useState('443');
  const [user, setUser] = useState('admin');
  const [password, setPassword] = useState('');
  const [useSsl, setUseSsl] = useState(true);
  const [preferBinary, setPreferBinary] = useState(false);
  const [model, setModel] = useState('');
  const [saving, setSaving] = useState(false);

  const [neighbors, setNeighbors] = useState<MndpNeighbor[]>([]);
  const [scanning, setScanning] = useState(false);
  const [scanError, setScanError] = useState('');

  async function handleSaveRouter(e: Event) {
    e.preventDefault();
    setSaving(true);
    try {
      const fallbackPort = preferBinary ? (useSsl ? 8729 : 8728) : useSsl ? 443 : 80;
      const parsedPort = Number.parseInt(port, 10) || fallbackPort;
      await invoke<SafeFleetDevice>('fleet_save', {
        name: name.trim(),
        host: host.trim(),
        port: parsedPort,
        user: user.trim(),
        password,
        useSsl,
        preferBinary,
        model: model.trim() || undefined,
      });
      setPassword('');
      await onRefreshFleet();
      onNotify(`Saved router profile "${name.trim()}".`, 'ok');
    } catch (err) {
      onNotify(String(err), 'error');
    } finally {
      setSaving(false);
    }
  }

  async function handleRemove(profileName: string) {
    try {
      await invoke<boolean>('fleet_remove', { name: profileName });
      await onRefreshFleet();
      onNotify(`Removed "${profileName}" from saved routers.`, 'ok');
    } catch (err) {
      onNotify(String(err), 'error');
    }
  }

  async function handleMndpScan() {
    setScanning(true);
    setScanError('');
    try {
      const found = await invoke<MndpNeighbor[]>('discover_neighbors', { timeoutMs: 2500 });
      setNeighbors(found);
      onNotify(
        found.length > 0
          ? `Found ${found.length} MikroTik router(s) on the local network.`
          : 'No MikroTik discovery broadcasts heard within 2.5 seconds.',
        'ok'
      );
    } catch (err) {
      setScanError(String(err));
      onNotify(String(err), 'error');
    } finally {
      setScanning(false);
    }
  }

  function applyNeighborToForm(n: MndpNeighbor) {
    const cleanName =
      (n.identity || n.board || 'mikrotik-lan')
        .toLowerCase()
        .replace(/[^a-z0-9_-]+/g, '-')
        .replace(/^-|-$/g, '') || 'mikrotik-lan';
    setName(cleanName);
    setHost(n.ipAddress || '192.168.88.1');
    setModel(n.board || n.platform || '');
    onNotify(`Loaded ${n.identity || n.macAddress} into the router form.`, 'ok');
  }

  return (
    <div class="scroll-pane">
      <div class="grid-2">
        <section class="card">
          <div class="card-header">
            <div>
              <h2 class="card-title">Saved Routers</h2>
              <p class="card-sub">
                {experience === 'summary'
                  ? 'Choose a saved router below to inspect health and edit settings.'
                  : 'AES-256-GCM encrypted store shared with the CLI (~/.mikrotik-skill/fleet.json).'}
              </p>
            </div>
            <button type="button" class="btn btn-sm" onClick={() => void onRefreshFleet()}>
              Refresh
            </button>
          </div>

          {fleet.length === 0 ? (
            <div class="empty-state">
              <span>No saved routers yet. Add a router on the right or scan your local network below.</span>
            </div>
          ) : (
            <div class="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Name</th>
                    <th>Address</th>
                    <th>User</th>
                    <th>Protocol</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {fleet.map((dev) => {
                    const isCurrent = dev.name === activeDevice || dev.active;
                    return (
                      <tr key={dev.id} class={isCurrent ? 'selected' : ''}>
                        <td>
                          <strong>{dev.name}</strong>{' '}
                          {isCurrent && <span class="badge ok">Active</span>}
                          {dev.model && <div class="brand-sub">{dev.model}</div>}
                        </td>
                        <td class="mono">
                          {dev.host}:{dev.port}
                        </td>
                        <td class="mono">{dev.user}</td>
                        <td>{dev.preferBinary ? (dev.useSsl ? 'API-SSL' : 'Binary API') : dev.useSsl ? 'HTTPS REST' : 'HTTP REST'}</td>
                        <td>
                          <div class="toolbar-group">
                            <button
                              type="button"
                              class="btn btn-primary btn-sm"
                              disabled={connecting}
                              onClick={() => void onConnect(dev.name)}
                            >
                              {connecting ? 'Connecting...' : 'Connect'}
                            </button>
                            <button
                              type="button"
                              class="btn btn-danger btn-sm"
                              onClick={() => void handleRemove(dev.name)}
                            >
                              Delete
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section class="card">
          <div class="card-header">
            <div>
              <h2 class="card-title">Add or Update Router</h2>
              <p class="card-sub">Passwords are encrypted locally before saving to disk.</p>
            </div>
          </div>

          <form onSubmit={(e) => void handleSaveRouter(e)} class="finding-list">
            <div class="field-grid">
              <div class="field">
                <label for="gw-name">Profile Name</label>
                <input
                  id="gw-name"
                  class="input"
                  value={name}
                  onInput={(e) => setName((e.target as HTMLInputElement).value)}
                  required
                />
              </div>
              <div class="field">
                <label for="gw-host">Router IP or Hostname</label>
                <input
                  id="gw-host"
                  class="input mono"
                  value={host}
                  onInput={(e) => setHost((e.target as HTMLInputElement).value)}
                  required
                />
              </div>
              <div class="field">
                <label for="gw-port">Port</label>
                <input
                  id="gw-port"
                  class="input mono"
                  type="number"
                  value={port}
                  onInput={(e) => setPort((e.target as HTMLInputElement).value)}
                />
              </div>
              <div class="field">
                <label for="gw-user">Username</label>
                <input
                  id="gw-user"
                  class="input mono"
                  value={user}
                  onInput={(e) => setUser((e.target as HTMLInputElement).value)}
                  required
                />
              </div>
              <div class="field">
                <label for="gw-pass">Password</label>
                <input
                  id="gw-pass"
                  class="input"
                  type="password"
                  value={password}
                  onInput={(e) => setPassword((e.target as HTMLInputElement).value)}
                  placeholder="Router account password"
                />
              </div>
              <div class="field">
                <label for="gw-model">Hardware Model (Optional)</label>
                <input
                  id="gw-model"
                  class="input"
                  value={model}
                  onInput={(e) => setModel((e.target as HTMLInputElement).value)}
                  placeholder="e.g. RB5009UG+S+"
                />
              </div>
            </div>

            <div class="toolbar">
              <div class="toolbar-group">
                <label class="checkbox-row">
                  <input
                    type="checkbox"
                    checked={useSsl}
                    onChange={(e) => {
                      const next = (e.target as HTMLInputElement).checked;
                      setUseSsl(next);
                      setPort(preferBinary ? (next ? '8729' : '8728') : next ? '443' : '80');
                    }}
                  />
                  Encrypt Connection (TLS/SSL)
                </label>
                <label class="checkbox-row">
                  <input
                    type="checkbox"
                    checked={preferBinary}
                    onChange={(e) => {
                      const next = (e.target as HTMLInputElement).checked;
                      setPreferBinary(next);
                      setPort(next ? (useSsl ? '8729' : '8728') : useSsl ? '443' : '80');
                    }}
                  />
                  Use Binary API (8728/8729)
                </label>
              </div>
              <button type="submit" class="btn btn-primary" disabled={saving}>
                {saving ? 'Saving...' : 'Save Router'}
              </button>
            </div>
          </form>
        </section>
      </div>

      <section class="card mt-md">
        <div class="card-header">
          <div>
            <h2 class="card-title">Local Network Discovery (MNDP)</h2>
            <p class="card-sub">
              Listens on UDP port 5678 for MikroTik routers announcing themselves on the same LAN.
            </p>
          </div>
          <button
            type="button"
            class="btn btn-primary"
            disabled={scanning}
            onClick={() => void handleMndpScan()}
          >
            {scanning ? 'Scanning (2.5s)...' : 'Scan Local Network'}
          </button>
        </div>

        {scanError && <div class="badge crit mb-sm">{scanError}</div>}

        {neighbors.length === 0 ? (
          <div class="empty-state">
            <span>No neighbors listed yet. Run a network scan to detect nearby MikroTik routers.</span>
          </div>
        ) : (
          <div class="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Identity</th>
                  <th>IPv4 Address</th>
                  <th>MAC Address</th>
                  <th>Board / Platform</th>
                  <th>RouterOS</th>
                  <th>Uptime</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {neighbors.map((n) => (
                  <tr key={`${n.macAddress}-${n.ipAddress}`}>
                    <td>
                      <strong>{n.identity || '(unnamed)'}</strong>
                    </td>
                    <td class="mono">{n.ipAddress || '-'}</td>
                    <td class="mono">{n.macAddress}</td>
                    <td>
                      {n.board || '-'} <span class="brand-sub">{n.platform}</span>
                    </td>
                    <td class="mono">{n.version || '-'}</td>
                    <td class="mono">{n.uptime || '-'}</td>
                    <td>
                      <button
                        type="button"
                        class="btn btn-sm"
                        onClick={() => applyNeighborToForm(n)}
                      >
                        Fill Router Form
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
