import { useEffect, useMemo, useState } from 'preact/hooks';
import { invoke } from '@tauri-apps/api/core';
import type { ExperienceLevel, PendingMutation, WinboxMenuEntry } from '../types';

export interface WinboxTab {
  id: string;
  title: string;
  path: string;
  kind: 'menu' | 'diagnostics';
  menu?: WinboxMenuEntry;
}

interface WinboxProViewProps {
  activeDevice?: string;
  connected: boolean;
  experience: ExperienceLevel;
  menus: WinboxMenuEntry[];
  tabs: WinboxTab[];
  activeTabId: string;
  onGoGateway: () => void;
  onSelectTab: (id: string) => void;
  onCloseTab: (id: string) => void;
  onOpenMenu: (menu: WinboxMenuEntry) => void;
  onOpenCustomPath: (path: string) => void;
  onOpenDiagnosticsTab: () => void;
  onQueueMutation: (m: PendingMutation) => void;
  onNotify: (message: string, kind?: 'ok' | 'error') => void;
}

type RowRecord = Record<string, unknown>;

function formatCell(val: unknown): string {
  if (val === undefined || val === null) return '';
  if (typeof val === 'object') return JSON.stringify(val);
  return String(val);
}

export function WinboxProView({
  activeDevice,
  connected,
  experience,
  menus,
  tabs,
  activeTabId,
  onGoGateway,
  onSelectTab,
  onCloseTab,
  onOpenMenu,
  onOpenCustomPath,
  onOpenDiagnosticsTab,
  onQueueMutation,
  onNotify,
}: WinboxProViewProps) {
  const [treeFilter, setTreeFilter] = useState('');
  const [customPath, setCustomPath] = useState('/ip/firewall/raw');
  const [collapsedCats, setCollapsedCats] = useState<Record<string, boolean>>({});
  const [drawerOpen, setDrawerOpen] = useState(false);

  const [rowsByTab, setRowsByTab] = useState<Record<string, RowRecord[]>>({});
  const [loadingTab, setLoadingTab] = useState<string | null>(null);
  const [rowFilter, setRowFilter] = useState('');
  const [selectedIndexByTab, setSelectedIndexByTab] = useState<Record<string, number>>({});

  const [showAddForm, setShowAddForm] = useState(false);
  const [addValues, setAddValues] = useState<Record<string, string>>({});
  const [customAddRaw, setCustomAddRaw] = useState('');
  const [editMode, setEditMode] = useState(false);
  const [editValues, setEditValues] = useState<Record<string, string>>({});

  const [pingTarget, setPingTarget] = useState('1.1.1.1');
  const [pingCount, setPingCount] = useState('4');
  const [pingResults, setPingResults] = useState<RowRecord[]>([]);
  const [torchIface, setTorchIface] = useState('ether1');
  const [torchResults, setTorchResults] = useState<RowRecord[]>([]);
  const [runningDiag, setRunningDiag] = useState(false);

  const activeTab = useMemo(
    () => tabs.find((t) => t.id === activeTabId) || tabs[0],
    [tabs, activeTabId]
  );

  const groupedMenus = useMemo(() => {
    const q = treeFilter.trim().toLowerCase();
    const map = new Map<string, WinboxMenuEntry[]>();
    for (const m of menus) {
      if (
        q &&
        !m.label.toLowerCase().includes(q) &&
        !m.path.toLowerCase().includes(q) &&
        !m.category.toLowerCase().includes(q)
      ) {
        continue;
      }
      const list = map.get(m.category) || [];
      list.push(m);
      map.set(m.category, list);
    }
    return Array.from(map.entries());
  }, [menus, treeFilter]);

  async function refreshTab(tab: WinboxTab) {
    if (!connected || tab.kind !== 'menu') return;
    setLoadingTab(tab.id);
    try {
      const rows = await invoke<RowRecord[]>('winbox_list_menu', {
        deviceName: activeDevice,
        menuPath: tab.path,
      });
      setRowsByTab((prev) => ({ ...prev, [tab.id]: rows }));
    } catch (err) {
      onNotify(String(err), 'error');
    } finally {
      setLoadingTab(null);
    }
  }

  useEffect(() => {
    if (!activeTab || activeTab.kind !== 'menu' || !connected) return;
    setShowAddForm(false);
    setEditMode(false);
    const initial: Record<string, string> = {};
    for (const f of activeTab.menu?.fields || []) {
      if (f.defaultValue !== undefined) initial[f.key] = f.defaultValue;
    }
    setAddValues(initial);
    if (!rowsByTab[activeTab.id]) {
      void refreshTab(activeTab);
    }
  }, [activeTab?.id, connected, activeDevice]);

  const currentRows = activeTab ? rowsByTab[activeTab.id] || [] : [];
  const filteredRows = useMemo(() => {
    const q = rowFilter.trim().toLowerCase();
    if (!q) return currentRows;
    return currentRows.filter((row) => JSON.stringify(row).toLowerCase().includes(q));
  }, [currentRows, rowFilter]);

  const selectedIdx = activeTab ? (selectedIndexByTab[activeTab.id] ?? 0) : 0;
  const selectedRow = filteredRows[selectedIdx] || null;

  const displayColumns = useMemo(() => {
    if (activeTab?.menu?.columns?.length) return activeTab.menu.columns;
    if (filteredRows.length === 0) return ['.id', 'name', 'comment'];
    const keys = Object.keys(filteredRows[0]).slice(0, 7);
    return keys.length > 0 ? keys : ['.id'];
  }, [activeTab, filteredRows]);

  async function handlePreviewAdd(e: Event) {
    e.preventDefault();
    if (!activeTab) return;
    const payload: Record<string, string> = {};
    if (activeTab.menu?.fields?.length) {
      for (const f of activeTab.menu.fields) {
        const val = (addValues[f.key] || '').trim();
        if (val) payload[f.key] = val;
      }
    } else {
      for (const pair of customAddRaw.split('\n')) {
        const eq = pair.indexOf('=');
        if (eq > 0) {
          const k = pair.slice(0, eq).trim();
          const v = pair.slice(eq + 1).trim();
          if (k && v) payload[k] = v;
        }
      }
    }
    try {
      const preview = await invoke<{ command: string; rollback: string }>('winbox_preview_add', {
        menuPath: activeTab.path,
        payload,
      });
      onQueueMutation({
        title: `Add to ${activeTab.path}`,
        command: preview.command,
        rollback: preview.rollback,
        reason: `Create record in ${activeTab.title}`,
        risk: 'medium',
      });
    } catch (err) {
      onNotify(String(err), 'error');
    }
  }

  async function handleToggleRow(row: RowRecord) {
    if (!activeTab) return;
    const rowId = formatCell(row['.id']);
    if (!rowId) {
      onNotify('Selected row has no .id field.', 'error');
      return;
    }
    const isDisabled = String(row['disabled'] ?? 'false') === 'true';
    const nextDisabled = isDisabled ? 'no' : 'yes';
    const prevMap: Record<string, string> = {};
    for (const [k, v] of Object.entries(row)) {
      prevMap[k] = formatCell(v);
    }
    try {
      const preview = await invoke<{ command: string; rollback: string }>('winbox_preview_set', {
        menuPath: activeTab.path,
        id: rowId,
        patch: { disabled: nextDisabled },
        previous: prevMap,
      });
      onQueueMutation({
        title: `${isDisabled ? 'Enable' : 'Disable'} ${rowId} in ${activeTab.path}`,
        command: preview.command,
        rollback: preview.rollback,
        reason: 'Toggle entry active state',
        risk: 'medium',
      });
    } catch (err) {
      onNotify(String(err), 'error');
    }
  }

  async function handlePreviewEdit(e: Event) {
    e.preventDefault();
    if (!activeTab || !selectedRow) return;
    const rowId = formatCell(selectedRow['.id']);
    if (!rowId) {
      onNotify('Selected row has no .id field.', 'error');
      return;
    }
    const prevMap: Record<string, string> = {};
    const patch: Record<string, string> = {};
    for (const [k, v] of Object.entries(selectedRow)) {
      const orig = formatCell(v);
      prevMap[k] = orig;
      if (k !== '.id' && editValues[k] !== undefined && editValues[k] !== orig) {
        patch[k] = editValues[k];
      }
    }
    if (Object.keys(patch).length === 0) {
      onNotify('No modified fields to apply.', 'error');
      return;
    }
    try {
      const preview = await invoke<{ command: string; rollback: string }>('winbox_preview_set', {
        menuPath: activeTab.path,
        id: rowId,
        patch,
        previous: prevMap,
      });
      onQueueMutation({
        title: `Update ${rowId} in ${activeTab.path}`,
        command: preview.command,
        rollback: preview.rollback,
        reason: 'Modify selected entry fields',
        risk: 'medium',
      });
    } catch (err) {
      onNotify(String(err), 'error');
    }
  }

  async function handlePreviewRemove(row: RowRecord) {
    if (!activeTab) return;
    const rowId = formatCell(row['.id']);
    if (!rowId) {
      onNotify('Selected row has no .id field.', 'error');
      return;
    }
    try {
      const preview = await invoke<{ command: string; rollback: string }>('winbox_preview_remove', {
        menuPath: activeTab.path,
        id: rowId,
      });
      onQueueMutation({
        title: `Remove ${rowId} from ${activeTab.path}`,
        command: preview.command,
        rollback: preview.rollback,
        reason: `Delete record from ${activeTab.title}`,
        risk: 'high',
      });
    } catch (err) {
      onNotify(String(err), 'error');
    }
  }

  async function executePing(e: Event) {
    e.preventDefault();
    setRunningDiag(true);
    try {
      const rows = await invoke<RowRecord[]>('run_ping', {
        deviceName: activeDevice,
        target: pingTarget.trim(),
        count: Number.parseInt(pingCount, 10) || 4,
      });
      setPingResults(rows);
    } catch (err) {
      onNotify(String(err), 'error');
    } finally {
      setRunningDiag(false);
    }
  }

  async function executeTorch(e: Event) {
    e.preventDefault();
    setRunningDiag(true);
    try {
      const rows = await invoke<RowRecord[]>('run_torch', {
        deviceName: activeDevice,
        iface: torchIface.trim(),
      });
      setTorchResults(rows);
    } catch (err) {
      onNotify(String(err), 'error');
    } finally {
      setRunningDiag(false);
    }
  }

  return (
    <div class="winbox-layout">
      <div class="winbox-drawer-bar">
        <strong>{activeTab ? activeTab.title : 'Winbox Explorer'}</strong>
        <button
          type="button"
          class="btn btn-sm"
          onClick={() => setDrawerOpen((d) => !d)}
        >
          {drawerOpen ? 'Hide Menu Tree' : 'Browse Winbox Menus'}
        </button>
      </div>

      <aside
        class={`winbox-sidebar ${drawerOpen ? '' : 'collapsed'}`}
        aria-label="Winbox Menu Tree"
      >
        <input
          class="input"
          placeholder="Filter Winbox menus..."
          value={treeFilter}
          onInput={(e) => setTreeFilter((e.target as HTMLInputElement).value)}
        />

        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (customPath.trim()) {
              onOpenCustomPath(customPath.trim());
              setDrawerOpen(false);
            }
          }}
          class="inline-row"
        >
          <input
            class="input mono"
            value={customPath}
            onInput={(e) => setCustomPath((e.target as HTMLInputElement).value)}
            placeholder="/ip/..."
            title="Open any RouterOS menu path"
          />
          <button type="submit" class="btn btn-sm">
            Go
          </button>
        </form>

        <button
          type="button"
          class={`tree-item ${activeTab?.kind === 'diagnostics' ? 'active' : ''}`}
          onClick={() => {
            onOpenDiagnosticsTab();
            setDrawerOpen(false);
          }}
        >
          <span>Tools: Ping & Torch</span>
          <span class="badge info">Live</span>
        </button>

        <div>
          {groupedMenus.map(([cat, list]) => {
            const isCollapsed = Boolean(collapsedCats[cat]) && !treeFilter.trim();
            return (
              <div key={cat}>
                <button
                  type="button"
                  class="tree-group-title"
                  onClick={() => setCollapsedCats((p) => ({ ...p, [cat]: !p[cat] }))}
                >
                  <span>{cat}</span>
                  <span>{isCollapsed ? '+' : '-'}</span>
                </button>
                {!isCollapsed &&
                  list.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      class={`tree-item ${activeTab?.path === m.path ? 'active' : ''}`}
                      onClick={() => {
                        onOpenMenu(m);
                        setDrawerOpen(false);
                      }}
                      title={m.description}
                    >
                      <span>{m.label}</span>
                      {experience === 'engineer' && (
                        <span class="mono brand-sub tree-path-hint">
                          {m.path.split('/').slice(-1)[0]}
                        </span>
                      )}
                    </button>
                  ))}
              </div>
            );
          })}
        </div>
      </aside>

      <section class="winbox-workspace">
        <div class="tab-bar" role="tablist" aria-label="Open Winbox Tabs">
          {tabs.map((t) => (
            <div
              key={t.id}
              class={`tab-chip ${t.id === activeTab?.id ? 'active' : ''}`}
              role="tab"
              aria-selected={t.id === activeTab?.id}
            >
              <button
                type="button"
                class="btn-link"
                onClick={() => onSelectTab(t.id)}
              >
                {t.title}
              </button>
              {tabs.length > 1 && (
                <button
                  type="button"
                  class="tab-close"
                  aria-label={`Close ${t.title}`}
                  onClick={() => onCloseTab(t.id)}
                >
                  x
                </button>
              )}
            </div>
          ))}
        </div>

        {!activeTab ? (
          <div class="scroll-pane">
            <div class="empty-state">
              <span>Select any Winbox menu from the navigation tree.</span>
            </div>
          </div>
        ) : activeTab.kind === 'diagnostics' ? (
          <div class="scroll-pane">
            {!connected && (
              <div class="empty-state mb-md">
                <span>Connect to a router first to run Ping or Torch from the device.</span>
                <button type="button" class="btn btn-primary btn-sm" onClick={onGoGateway}>
                  Open Router Connections
                </button>
              </div>
            )}
            <div class="grid-2">
              <div class="card">
                <h3 class="card-title">Router Ping</h3>
                <p class="card-sub mb-sm">
                  Sends ICMP echo requests directly from the router to verify reachability.
                </p>
                <form onSubmit={(e) => void executePing(e)} class="toolbar-group mb-sm">
                  <input
                    class="input mono w-target"
                    value={pingTarget}
                    onInput={(e) => setPingTarget((e.target as HTMLInputElement).value)}
                    placeholder="IP or Hostname"
                  />
                  <input
                    class="input mono w-count"
                    type="number"
                    value={pingCount}
                    onInput={(e) => setPingCount((e.target as HTMLInputElement).value)}
                  />
                  <button type="submit" class="btn btn-primary" disabled={!connected || runningDiag}>
                    Ping
                  </button>
                </form>
                {pingResults.length > 0 && (
                  <pre class="code-block">{JSON.stringify(pingResults, null, 2)}</pre>
                )}
              </div>

              <div class="card">
                <h3 class="card-title">Torch Packet Monitor</h3>
                <p class="card-sub mb-sm">
                  Captures top active source/destination traffic flows on a router port.
                </p>
                <form onSubmit={(e) => void executeTorch(e)} class="toolbar-group mb-sm">
                  <input
                    class="input mono w-target"
                    value={torchIface}
                    onInput={(e) => setTorchIface((e.target as HTMLInputElement).value)}
                    placeholder="Interface (e.g. ether1)"
                  />
                  <button type="submit" class="btn btn-primary" disabled={!connected || runningDiag}>
                    Capture Torch
                  </button>
                </form>
                {torchResults.length > 0 && (
                  <pre class="code-block">{JSON.stringify(torchResults, null, 2)}</pre>
                )}
              </div>
            </div>
          </div>
        ) : (
          <div class="winbox-pane">
            <div class="toolbar">
              <div class="toolbar-group">
                <strong class="mono">{activeTab.path}</strong>
                {activeTab.menu && <span class="brand-sub">{activeTab.menu.description}</span>}
              </div>
              <div class="toolbar-group">
                <input
                  class="input w-filter"
                  placeholder="Filter table..."
                  value={rowFilter}
                  onInput={(e) => setRowFilter((e.target as HTMLInputElement).value)}
                />
                <button
                  type="button"
                  class="btn btn-sm"
                  disabled={!connected || loadingTab === activeTab.id}
                  onClick={() => void refreshTab(activeTab)}
                >
                  {loadingTab === activeTab.id ? 'Loading...' : 'Refresh'}
                </button>
                {(activeTab.menu ? activeTab.menu.creatable : true) && (
                  <button
                    type="button"
                    class="btn btn-primary btn-sm"
                    disabled={!connected}
                    onClick={() => setShowAddForm((s) => !s)}
                  >
                    {showAddForm ? 'Close Add' : '+ New Entry'}
                  </button>
                )}
              </div>
            </div>

            {showAddForm && (
              <form class="card" onSubmit={(e) => void handlePreviewAdd(e)}>
                <div class="card-header">
                  <strong class="card-title">New Entry in {activeTab.path}</strong>
                  <button type="submit" class="btn btn-primary btn-sm">
                    Preview Safe-Mode Add
                  </button>
                </div>
                {activeTab.menu?.fields?.length ? (
                  <div class="field-grid">
                    {activeTab.menu.fields.map((f) => (
                      <div key={f.key} class="field">
                        <label>
                          {f.label} <span class="mono brand-sub">({f.key})</span>
                        </label>
                        <input
                          class="input mono"
                          value={addValues[f.key] ?? ''}
                          onInput={(e) =>
                            setAddValues((prev) => ({
                              ...prev,
                              [f.key]: (e.target as HTMLInputElement).value,
                            }))
                          }
                        />
                      </div>
                    ))}
                  </div>
                ) : (
                  <div class="field">
                    <label>Key=Value lines for Custom RouterOS Menu Add</label>
                    <textarea
                      class="textarea"
                      value={customAddRaw}
                      onInput={(e) => setCustomAddRaw((e.target as HTMLTextAreaElement).value)}
                      placeholder={'chain=prerouting\naction=notrack\ncomment=bypass'}
                    />
                  </div>
                )}
              </form>
            )}

            {!connected ? (
              <div class="empty-state">
                <span>Connect to a router to load and edit live {activeTab.title} entries.</span>
                <button type="button" class="btn btn-primary btn-sm" onClick={onGoGateway}>
                  Open Router Connections
                </button>
              </div>
            ) : filteredRows.length === 0 ? (
              <div class="empty-state">
                <span>
                  {loadingTab === activeTab.id
                    ? `Reading ${activeTab.path} from router...`
                    : 'No entries match the current view or filter.'}
                </span>
              </div>
            ) : (
              <>
                <div class="table-wrap flex-grow-table">
                  <table>
                    <thead>
                      <tr>
                        {displayColumns.map((col) => (
                          <th key={col}>{col}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {filteredRows.map((row, idx) => (
                        <tr
                          key={formatCell(row['.id']) || String(idx)}
                          class={idx === selectedIdx ? 'selected' : ''}
                          onClick={() => {
                            setSelectedIndexByTab((p) => ({ ...p, [activeTab.id]: idx }));
                            setEditMode(false);
                          }}
                        >
                          {displayColumns.map((col) => (
                            <td key={col} class="mono">
                              {formatCell(row[col])}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {selectedRow && (
                  <div class="inspector-box">
                    <div class="toolbar mb-sm">
                      <div>
                        <strong>Selected Entry:</strong>{' '}
                        <span class="mono">{formatCell(selectedRow['.id']) || 'Row'}</span>
                      </div>
                      <div class="toolbar-group">
                        {(activeTab.menu?.toggleable || selectedRow['disabled'] !== undefined) && (
                          <button
                            type="button"
                            class="btn btn-sm"
                            onClick={() => void handleToggleRow(selectedRow)}
                          >
                            {String(selectedRow['disabled']) === 'true' ? 'Enable' : 'Disable'}
                          </button>
                        )}
                        <button
                          type="button"
                          class="btn btn-sm"
                          onClick={() => {
                            const nextVals: Record<string, string> = {};
                            for (const [k, v] of Object.entries(selectedRow)) {
                              nextVals[k] = formatCell(v);
                            }
                            setEditValues(nextVals);
                            setEditMode((m) => !m);
                          }}
                        >
                          {editMode ? 'Cancel Edit' : 'Edit Fields'}
                        </button>
                        {(activeTab.menu ? activeTab.menu.removable : Boolean(selectedRow['.id'])) && (
                          <button
                            type="button"
                            class="btn btn-danger btn-sm"
                            onClick={() => void handlePreviewRemove(selectedRow)}
                          >
                            Delete
                          </button>
                        )}
                      </div>
                    </div>

                    {editMode ? (
                      <form onSubmit={(e) => void handlePreviewEdit(e)}>
                        <div class="field-grid">
                          {Object.keys(editValues)
                            .filter((k) => k !== '.id')
                            .slice(0, 12)
                            .map((k) => (
                              <div key={k} class="field">
                                <label class="mono">{k}</label>
                                <input
                                  class="input mono"
                                  value={editValues[k] ?? ''}
                                  onInput={(e) =>
                                    setEditValues((p) => ({
                                      ...p,
                                      [k]: (e.target as HTMLInputElement).value,
                                    }))
                                  }
                                />
                              </div>
                            ))}
                        </div>
                        <div class="mt-sm">
                          <button type="submit" class="btn btn-primary btn-sm">
                            Preview Safe-Mode Update
                          </button>
                        </div>
                      </form>
                    ) : (
                      <pre class="code-block">{JSON.stringify(selectedRow, null, 2)}</pre>
                    )}
                  </div>
                )}
              </>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
