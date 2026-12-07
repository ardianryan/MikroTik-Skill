import { ConnectionManager } from '../client/connection-manager.js';
import type { RouterConfig } from '../config/profile.js';
import { validateWinboxMenuPath, WINBOX_MENUS } from '../safety/winbox-catalog.js';
import type { PendingSafeMutation } from './noc-view.js';
import {
  activeWinboxMenu,
  createWinboxAddMutation,
  createWinboxPatchMutation,
  createWinboxRemoveMutation,
  filteredWinboxRows,
  type WinboxState,
} from './winbox-view.js';

export interface WinboxControllerHost {
  offline: boolean;
  routerConfig: RouterConfig;
  targetName: string;
  winboxState: WinboxState;
  pendingMutation: PendingSafeMutation | null;
  uiError: string | null;
  getRevision: () => number;
  isAlive: (revision: number) => boolean;
  trackConnection: (conn: ConnectionManager) => void;
  closeConnection: (conn: ConnectionManager) => Promise<void>;
  openForm: (
    title: string,
    fields: Array<{ key: string; label: string; value: string }>,
    submit: (values: Record<string, string>) => void | Promise<void>
  ) => void;
  render: () => void;
}

export async function loadActiveWinboxMenu(host: WinboxControllerHost): Promise<void> {
  if (host.offline || host.winboxState.isLoading) return;
  const menu = activeWinboxMenu(host.winboxState);
  host.winboxState.isLoading = true;
  host.winboxState.pingOutput = [];
  const revision = host.getRevision();
  host.render();
  const conn = new ConnectionManager(host.routerConfig);
  host.trackConnection(conn);
  try {
    const rows = await conn.listMenu(menu.path);
    if (host.isAlive(revision)) {
      host.winboxState.rows = rows;
      host.winboxState.rowIndex = 0;
      host.winboxState.pane = 'rows';
    }
  } finally {
    await host.closeConnection(conn);
    if (host.getRevision() === revision) host.winboxState.isLoading = false;
    host.render();
  }
}

export async function handleWinboxTabKey(host: WinboxControllerHost, key: { name: string }): Promise<void> {
  const st = host.winboxState;
  if (key.name === 'w' || key.name === 'm') {
    st.pane = 'tree';
    st.pingOutput = [];
    host.render();
    return;
  }

  if (key.name === 'u') {
    host.openForm('Open Any RouterOS v7 Menu Path (Universal Explorer)', [
      { key: 'path', label: 'Menu Path', value: st.customPath || '/ip/address' },
    ], async (values) => {
      st.customPath = validateWinboxMenuPath(values.path || '');
      await loadActiveWinboxMenu(host);
    });
    return;
  }

  if (key.name === 'p') {
    if (host.offline) { host.uiError = 'Ping/Torch diagnostics require a live router connection.'; host.render(); return; }
    host.openForm('Router Diagnostics: Ping or Torch', [
      { key: 'mode', label: 'Tool (ping/torch)', value: 'ping' },
      { key: 'target', label: 'IP/Host or Iface', value: '1.1.1.1' },
    ], async (values) => {
      const conn = new ConnectionManager(host.routerConfig);
      host.trackConnection(conn);
      try {
        const mode = (values.mode || 'ping').trim().toLowerCase();
        const target = (values.target || '').trim();
        if (mode === 'torch') {
          const rows = await conn.runTorch(target || 'ether1');
          st.pingOutput = rows.slice(0, 6).map((r) => `src=${r['src-address'] || '-'} dst=${r['dst-address'] || '-'} tx=${r.tx || '-'} rx=${r.rx || '-'}`);
          if (st.pingOutput.length === 0) st.pingOutput = [`Torch on ${target || 'ether1'} completed (no active flows captured).`];
        } else {
          const rows = await conn.runPing(target || '1.1.1.1', 4);
          st.pingOutput = rows.slice(0, 6).map((r) => `seq=${r.seq ?? '-'} host=${r.host || target} time=${r.time || r.status || 'timeout'} ttl=${r.ttl ?? '-'}`);
          if (st.pingOutput.length === 0) st.pingOutput = [`Ping to ${target} returned no reply.`];
        }
      } finally {
        await host.closeConnection(conn);
        host.render();
      }
    });
    return;
  }

  if (st.pane === 'tree') {
    if (key.name === 'down' || key.name === 'j') {
      st.customPath = null;
      st.menuIndex = (st.menuIndex + 1) % WINBOX_MENUS.length;
      host.render();
    } else if (key.name === 'up' || key.name === 'k') {
      st.customPath = null;
      st.menuIndex = (st.menuIndex - 1 + WINBOX_MENUS.length) % WINBOX_MENUS.length;
      host.render();
    } else if (['return', 'enter', 'space'].includes(key.name)) {
      if (host.offline) { host.uiError = 'Connect to a router to load live Winbox menu tables.'; host.render(); return; }
      await loadActiveWinboxMenu(host);
    }
    return;
  }

  const rows = filteredWinboxRows(st);
  if (key.name === 'down' || key.name === 'j') {
    st.rowIndex = Math.min(Math.max(0, rows.length - 1), st.rowIndex + 1);
    host.render();
    return;
  }
  if (key.name === 'up' || key.name === 'k') {
    st.rowIndex = Math.max(0, st.rowIndex - 1);
    host.render();
    return;
  }
  if (key.name === 's') {
    host.openForm('Filter Winbox Table Rows', [{ key: 'q', label: 'Filter text', value: st.filterText }], (values) => {
      st.filterText = values.q || '';
      st.rowIndex = 0;
    });
    return;
  }
  if (['return', 'enter', 'space'].includes(key.name)) {
    if (!host.offline) await loadActiveWinboxMenu(host);
    return;
  }
  if (host.offline) { host.uiError = 'Connect to a router to modify Winbox records.'; host.render(); return; }

  const menu = activeWinboxMenu(st);
  const selected = rows[Math.max(0, Math.min(st.rowIndex, rows.length - 1))];

  if (key.name === 'a' && menu.creatable) {
    const fields = menu.fields.length > 0 ? menu.fields : [{ key: 'comment', label: 'Comment' }];
    host.openForm(`Add record in ${menu.path}`, fields.map((f) => ({ key: f.key, label: f.label, value: f.defaultValue || '' })), (values) => {
      host.pendingMutation = createWinboxAddMutation(host.routerConfig, host.targetName, menu.path, values);
    });
  } else if (key.name === 'e' && selected) {
    const fields = menu.fields.length > 0 ? menu.fields : [{ key: 'comment', label: 'Comment' }];
    host.openForm(
      `Edit ${menu.path} (${String(selected['.id'] || '-')})`,
      fields.map((f) => ({ key: f.key, label: f.label, value: String(selected[f.key] ?? '') })),
      (values) => {
        host.pendingMutation = createWinboxPatchMutation(host.routerConfig, host.targetName, menu.path, selected, values, 'Edit Record');
      }
    );
  } else if (key.name === 't' && selected && menu.toggleable) {
    const currentlyDisabled = selected.disabled === true || selected.disabled === 'true';
    const nextDisabled = currentlyDisabled ? 'no' : 'yes';
    host.pendingMutation = createWinboxPatchMutation(
      host.routerConfig,
      host.targetName,
      menu.path,
      selected,
      { disabled: nextDisabled },
      currentlyDisabled ? 'Enable Record' : 'Disable Record'
    );
    host.render();
  } else if (key.name === 'd' && selected && menu.removable) {
    host.pendingMutation = createWinboxRemoveMutation(host.routerConfig, host.targetName, menu.path, selected);
    host.render();
  }
}
