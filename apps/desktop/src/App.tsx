import { useEffect, useMemo, useState } from 'preact/hooks';
import { invoke } from '@tauri-apps/api/core';
import type {
  ConnectionStatus,
  ExperienceLevel,
  PendingMutation,
  SafeFleetDevice,
  ThemeMode,
  WinboxMenuEntry,
} from './types';
import { GatewayView } from './components/GatewayView';
import { EasyNocView } from './components/EasyNocView';
import { WinboxProView, type WinboxTab } from './components/WinboxProView';
import {
  CommandPaletteModal,
  GuardedMutationModal,
  type PaletteAction,
} from './components/Modals';

type AppMode = 'gateway' | 'easy' | 'winbox';

function loadStoredTheme(): ThemeMode {
  try {
    return window.localStorage.getItem('mtik_theme') === 'light' ? 'light' : 'dark';
  } catch {
    return 'dark';
  }
}

function loadStoredExperience(): ExperienceLevel {
  try {
    return window.localStorage.getItem('mtik_level') === 'engineer' ? 'engineer' : 'summary';
  } catch {
    return 'summary';
  }
}

export function App() {
  const [mode, setMode] = useState<AppMode>('gateway');
  const [theme, setTheme] = useState<ThemeMode>(loadStoredTheme);
  const [experience, setExperience] = useState<ExperienceLevel>(loadStoredExperience);

  const [fleet, setFleet] = useState<SafeFleetDevice[]>([]);
  const [activeDevice, setActiveDevice] = useState<string | undefined>(undefined);
  const [status, setStatus] = useState<ConnectionStatus | null>(null);
  const [connecting, setConnecting] = useState(false);

  const [menus, setMenus] = useState<WinboxMenuEntry[]>([]);
  const [tabs, setTabs] = useState<WinboxTab[]>([]);
  const [activeTabId, setActiveTabId] = useState('');

  const [pendingMutation, setPendingMutation] = useState<PendingMutation | null>(null);
  const [applyingMutation, setApplyingMutation] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);

  const [toast, setToast] = useState<{ text: string; kind: 'ok' | 'error' } | null>(null);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    try {
      window.localStorage.setItem('mtik_theme', theme);
    } catch {
      // Ignore storage failures in restricted contexts
    }
  }, [theme]);

  useEffect(() => {
    try {
      window.localStorage.setItem('mtik_level', experience);
    } catch {
      // Ignore storage failures in restricted contexts
    }
  }, [experience]);

  function notify(text: string, kind: 'ok' | 'error' = 'ok') {
    setToast({ text, kind });
  }

  useEffect(() => {
    if (!toast) return;
    const id = window.setTimeout(() => setToast(null), 5000);
    return () => window.clearTimeout(id);
  }, [toast]);

  async function refreshFleet() {
    try {
      const list = await invoke<SafeFleetDevice[]>('fleet_list');
      setFleet(list);
      const act = list.find((d) => d.active);
      if (act && !activeDevice) setActiveDevice(act.name);
    } catch (err) {
      notify(String(err), 'error');
    }
  }

  useEffect(() => {
    void refreshFleet();
    void invoke<WinboxMenuEntry[]>('winbox_catalog')
      .then((catalog) => {
        setMenus(catalog);
        if (catalog.length > 0) {
          const first = catalog[0];
          const firstTab: WinboxTab = {
            id: `menu:${first.path}`,
            title: first.label,
            path: first.path,
            kind: 'menu',
            menu: first,
          };
          setTabs([firstTab]);
          setActiveTabId(firstTab.id);
        }
      })
      .catch((err) => notify(String(err), 'error'));
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((p) => !p);
      } else if (e.key === 'Escape') {
        if (paletteOpen) setPaletteOpen(false);
        else if (pendingMutation && !applyingMutation) setPendingMutation(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [paletteOpen, pendingMutation, applyingMutation]);

  async function handleConnect(deviceName?: string) {
    setConnecting(true);
    try {
      const res = await invoke<ConnectionStatus>('connect_router', { deviceName });
      setStatus(res);
      if (deviceName) setActiveDevice(deviceName);
      if (res.successful) {
        notify(`Connected to ${res.host} (${res.boardModel}, RouterOS ${res.routerOsVersion})`, 'ok');
        await refreshFleet();
        setMode('easy');
      } else {
        notify(res.error || `Failed to connect to ${res.host}`, 'error');
      }
    } catch (err) {
      notify(String(err), 'error');
    } finally {
      setConnecting(false);
    }
  }

  function openMenuTab(menu: WinboxMenuEntry) {
    const id = `menu:${menu.path}`;
    setTabs((prev) =>
      prev.some((t) => t.id === id)
        ? prev
        : [...prev, { id, title: menu.label, path: menu.path, kind: 'menu', menu }]
    );
    setActiveTabId(id);
    setMode('winbox');
  }

  function openCustomPathTab(rawPath: string) {
    const normalized = rawPath.startsWith('/') ? rawPath : `/${rawPath}`;
    const existing = menus.find((m) => m.path === normalized);
    if (existing) {
      openMenuTab(existing);
      return;
    }
    const id = `menu:${normalized}`;
    setTabs((prev) =>
      prev.some((t) => t.id === id)
        ? prev
        : [...prev, { id, title: normalized, path: normalized, kind: 'menu' }]
    );
    setActiveTabId(id);
    setMode('winbox');
  }

  function openDiagnosticsTab() {
    const id = 'diag:ping-torch';
    setTabs((prev) =>
      prev.some((t) => t.id === id)
        ? prev
        : [...prev, { id, title: 'Ping & Torch', path: '/tool', kind: 'diagnostics' }]
    );
    setActiveTabId(id);
    setMode('winbox');
  }

  function closeTab(id: string) {
    setTabs((prev) => {
      const next = prev.filter((t) => t.id !== id);
      if (activeTabId === id && next.length > 0) {
        setActiveTabId(next[0].id);
      }
      return next;
    });
  }

  async function handleConfirmMutation(m: PendingMutation) {
    setApplyingMutation(true);
    try {
      const msg = m.rollbackEntryId
        ? await invoke<string>('execute_rollback', {
            deviceName: activeDevice,
            entryId: m.rollbackEntryId,
          })
        : await invoke<string>('apply_guarded_mutation', {
            deviceName: activeDevice,
            title: m.title,
            command: m.command,
            rollback: m.rollback,
            reason: m.reason,
          });
      setPendingMutation(null);
      notify(msg, 'ok');
    } catch (err) {
      notify(String(err), 'error');
    } finally {
      setApplyingMutation(false);
    }
  }

  const paletteActions: PaletteAction[] = useMemo(
    () => [
      {
        id: 'mode-gateway',
        label: 'Routers & LAN Discovery',
        detail: 'Manage saved routers or scan local MNDP neighbors',
        group: 'Navigation',
        run: () => setMode('gateway'),
      },
      {
        id: 'mode-easy',
        label: 'Diagnostics & Tools',
        detail: 'System check, security audit, live traffic, calculators, undo history',
        group: 'Mode',
        run: () => setMode('easy'),
      },
      {
        id: 'mode-winbox',
        label: 'Winbox Explorer',
        detail: 'Direct router configuration tables, Ping, and Torch',
        group: 'Mode',
        run: () => setMode('winbox'),
      },
      {
        id: 'diag-tab',
        label: 'Open Ping & Torch',
        detail: 'Run connectivity checks and packet sniffing from the router',
        group: 'Tools',
        run: () => openDiagnosticsTab(),
      },
    ],
    []
  );

  const connected = Boolean(status?.successful);

  return (
    <div class="app-shell">
      <header class="topbar">
        <div class="brand-group">
          <div class="brand-mark" aria-hidden="true">MT</div>
          <div>
            <div class="brand-title">MikroTik NetDevOps</div>
            <div class="brand-sub">RouterOS v7 Operations Studio</div>
          </div>
        </div>

        <nav class="mode-switch" aria-label="Workspace Mode">
          <button
            type="button"
            class={`mode-btn ${mode === 'gateway' ? 'active' : ''}`}
            onClick={() => setMode('gateway')}
          >
            Routers & LAN
          </button>
          <button
            type="button"
            class={`mode-btn ${mode === 'easy' ? 'active' : ''}`}
            onClick={() => setMode('easy')}
          >
            Diagnostics & Tools
          </button>
          <button
            type="button"
            class={`mode-btn ${mode === 'winbox' ? 'active' : ''}`}
            onClick={() => setMode('winbox')}
          >
            Winbox Explorer
          </button>
        </nav>

        <div class="topbar-right">
          <div class="segmented" role="group" aria-label="Detail Level">
            <button
              type="button"
              class={`seg-btn ${experience === 'summary' ? 'active' : ''}`}
              onClick={() => setExperience('summary')}
            >
              Summary
            </button>
            <button
              type="button"
              class={`seg-btn ${experience === 'engineer' ? 'active' : ''}`}
              onClick={() => setExperience('engineer')}
            >
              Engineer
            </button>
          </div>

          <button
            type="button"
            class="btn btn-sm"
            onClick={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
            aria-label="Toggle Light or Dark Theme"
          >
            {theme === 'dark' ? 'Light Theme' : 'Dark Theme'}
          </button>

          <button type="button" class="btn btn-sm" onClick={() => setPaletteOpen(true)}>
            Search (Ctrl+K)
          </button>

          <button
            type="button"
            class="status-pill"
            onClick={() => setMode('gateway')}
            title="Manage active router connection"
          >
            <span class={`dot ${connected ? 'ok' : status ? 'crit' : ''}`} />
            {connected && status ? (
              <span class="mono">
                {activeDevice || status.host} | ROS {status.routerOsVersion} | CPU {status.cpuLoad}% |{' '}
                {status.latencyMs}ms
              </span>
            ) : (
              <span>Offline | Connect Router</span>
            )}
          </button>
        </div>
      </header>

      <main class="main-area">
        {mode === 'gateway' && (
          <GatewayView
            fleet={fleet}
            activeDevice={activeDevice}
            connecting={connecting}
            experience={experience}
            onRefreshFleet={refreshFleet}
            onConnect={handleConnect}
            onNotify={notify}
          />
        )}

        {mode === 'easy' && (
          <EasyNocView
            activeDevice={activeDevice}
            connected={connected}
            experience={experience}
            onGoGateway={() => setMode('gateway')}
            onQueueMutation={setPendingMutation}
            onOpenWinboxPath={openCustomPathTab}
            onNotify={notify}
          />
        )}

        {mode === 'winbox' && (
          <WinboxProView
            activeDevice={activeDevice}
            connected={connected}
            experience={experience}
            menus={menus}
            tabs={tabs}
            activeTabId={activeTabId}
            onGoGateway={() => setMode('gateway')}
            onSelectTab={setActiveTabId}
            onCloseTab={closeTab}
            onOpenMenu={openMenuTab}
            onOpenCustomPath={openCustomPathTab}
            onOpenDiagnosticsTab={openDiagnosticsTab}
            onQueueMutation={setPendingMutation}
            onNotify={notify}
          />
        )}
      </main>

      <GuardedMutationModal
        mutation={pendingMutation}
        applying={applyingMutation}
        onClose={() => setPendingMutation(null)}
        onConfirm={handleConfirmMutation}
      />

      <CommandPaletteModal
        open={paletteOpen}
        actions={paletteActions}
        menus={menus}
        onOpenWinboxMenu={openMenuTab}
        onClose={() => setPaletteOpen(false)}
      />

      {toast && (
        <div class={`toast ${toast.kind}`} role="status">
          {toast.text}
        </div>
      )}
    </div>
  );
}
