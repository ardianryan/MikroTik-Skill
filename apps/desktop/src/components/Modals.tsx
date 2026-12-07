import { useEffect, useState } from 'preact/hooks';
import type { PendingMutation, WinboxMenuEntry } from '../types';

interface GuardedModalProps {
  mutation: PendingMutation | null;
  applying: boolean;
  onClose: () => void;
  onConfirm: (m: PendingMutation) => Promise<void>;
}

export function GuardedMutationModal({
  mutation,
  applying,
  onClose,
  onConfirm,
}: GuardedModalProps) {
  if (!mutation) return null;

  return (
    <div
      class="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="guarded-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !applying) onClose();
      }}
    >
      <div class="modal">
        <div class="modal-header">
          <div>
            <h2 id="guarded-title" class="card-title">
              Review Change: {mutation.title}
            </h2>
            <p class="card-sub">
              Protected by a 30-second router watchdog. If connectivity drops during apply, the router runs the undo command below automatically.
            </p>
          </div>
          <button type="button" class="btn btn-sm" disabled={applying} onClick={onClose}>
            Esc
          </button>
        </div>

        <div class="modal-body">
          <div>
            <div class="metric-label">Risk & Reason</div>
            <div class="mt-xs">
              <span class={`badge ${mutation.risk}`}>{mutation.risk}</span> {mutation.reason}
            </div>
          </div>

          <div>
            <div class="metric-label mb-xs">Command to Apply</div>
            <pre class="code-block">{mutation.command}</pre>
          </div>

          <div>
            <div class="metric-label mb-xs">Automatic 30s Recovery Command</div>
            <pre class="code-block">{mutation.rollback || '(No automatic undo command provided)'}</pre>
          </div>
        </div>

        <div class="modal-footer">
          <button type="button" class="btn" disabled={applying} onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            class="btn btn-primary"
            disabled={applying}
            onClick={() => void onConfirm(mutation)}
          >
            {applying ? 'Applying Safely...' : 'Apply with 30s Protection'}
          </button>
        </div>
      </div>
    </div>
  );
}

export interface PaletteAction {
  id: string;
  label: string;
  detail: string;
  group: string;
  run: () => void;
}

interface CommandPaletteProps {
  open: boolean;
  actions: PaletteAction[];
  menus: WinboxMenuEntry[];
  onOpenWinboxMenu: (menu: WinboxMenuEntry) => void;
  onClose: () => void;
}

export function CommandPaletteModal({
  open,
  actions,
  menus,
  onOpenWinboxMenu,
  onClose,
}: CommandPaletteProps) {
  const [query, setQuery] = useState('');

  useEffect(() => {
    if (open) setQuery('');
  }, [open]);

  if (!open) return null;

  const q = query.trim().toLowerCase();
  const matchedActions = actions.filter(
    (a) =>
      !q ||
      a.label.toLowerCase().includes(q) ||
      a.detail.toLowerCase().includes(q) ||
      a.group.toLowerCase().includes(q)
  );
  const matchedMenus = menus
    .filter(
      (m) =>
        !q ||
        m.label.toLowerCase().includes(q) ||
        m.path.toLowerCase().includes(q) ||
        m.category.toLowerCase().includes(q)
    )
    .slice(0, 12);

  return (
    <div
      class="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Search Tools and Winbox Menus"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div class="modal">
        <div class="modal-header">
          <input
            class="input"
            autofocus
            placeholder="Jump to any tool or Winbox menu (e.g. firewall, dhcp, wireguard, queue)..."
            value={query}
            onInput={(e) => setQuery((e.target as HTMLInputElement).value)}
          />
        </div>
        <div class="modal-body palette-body">
          {matchedActions.length === 0 && matchedMenus.length === 0 && (
            <div class="empty-state">
              <span>No matching tools or Winbox menus for "{query}".</span>
            </div>
          )}

          {matchedActions.map((act) => (
            <button
              key={act.id}
              type="button"
              class="tree-item"
              onClick={() => {
                act.run();
                onClose();
              }}
            >
              <span>
                <strong>{act.label}</strong> <span class="brand-sub">{act.detail}</span>
              </span>
              <span class="badge info">{act.group}</span>
            </button>
          ))}

          {matchedMenus.map((menu) => (
            <button
              key={menu.id}
              type="button"
              class="tree-item"
              onClick={() => {
                onOpenWinboxMenu(menu);
                onClose();
              }}
            >
              <span>
                <strong>{menu.label}</strong> <span class="mono brand-sub">{menu.path}</span>
              </span>
              <span class="badge ok">{menu.category}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
