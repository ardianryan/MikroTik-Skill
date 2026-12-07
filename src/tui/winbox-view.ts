import chalk from 'chalk';
import { ConnectionManager } from '../client/connection-manager.js';
import type { RouterConfig } from '../config/profile.js';
import { recordRollbackEntry } from '../safety/rollback-journal.js';
import { ConfigSanitizer } from '../safety/sanitizer.js';
import { quoteRouterOs } from '../safety/validation.js';
import {
  buildMenuAddCommand,
  buildMenuRemoveCommand,
  buildMenuSetCommand,
  menuPathToCliPrefix,
  validateRowId,
  validateWinboxMenuPath,
  WINBOX_MENUS,
  type WinboxMenuEntry,
} from '../safety/winbox-catalog.js';
import type { PendingSafeMutation } from './noc-view.js';
import { padRight, truncate } from './utils.js';

export interface WinboxState {
  pane: 'tree' | 'rows';
  menuIndex: number;
  customPath: string | null;
  rows: Array<Record<string, unknown>>;
  rowIndex: number;
  filterText: string;
  isLoading: boolean;
  pingOutput: string[];
}

export function createInitialWinboxState(): WinboxState {
  return {
    pane: 'tree',
    menuIndex: 0,
    customPath: null,
    rows: [],
    rowIndex: 0,
    filterText: '',
    isLoading: false,
    pingOutput: [],
  };
}

export function activeWinboxMenu(state: WinboxState): WinboxMenuEntry {
  if (state.customPath) {
    return {
      id: 'custom',
      category: 'System',
      label: `Custom (${state.customPath})`,
      path: state.customPath,
      columns: ['name', 'address', 'status', 'disabled', 'comment'],
      fields: [{ key: 'comment', label: 'Comment' }],
      creatable: true,
      toggleable: true,
      removable: true,
      description: 'Universal RouterOS v7 Menu Path',
    };
  }
  return WINBOX_MENUS[Math.max(0, Math.min(state.menuIndex, WINBOX_MENUS.length - 1))]!;
}

export function filteredWinboxRows(state: WinboxState): Array<Record<string, unknown>> {
  const q = state.filterText.trim().toLowerCase();
  if (!q) return state.rows;
  return state.rows.filter((row) => JSON.stringify(row).toLowerCase().includes(q));
}

export function renderWinboxContent(lines: string[], width: number, offline: boolean, state: WinboxState): void {
  const maxW = Math.max(30, width - 6);
  const menu = activeWinboxMenu(state);
  lines.push(chalk.cyan.bold('🪟 Winbox 1:1 Menu Explorer — All RouterOS v7 Menus + Safe-Mode Guard'));

  if (offline) {
    lines.push(chalk.yellow('Offline mode active — browse menu catalog below; connect to a router to load/edit live rows.'));
  }

  lines.push(
    `Pane: ${state.pane === 'tree' ? chalk.bgCyan.black(' [w] Menu Tree ') : chalk.gray(' [w] Menu Tree ')} ${state.pane === 'rows' ? chalk.bgCyan.black(' [Enter] Live Table ') : chalk.gray(' [Enter] Live Table ')}  Active: ${chalk.bold.white(menu.path)}  ${chalk.gray('[u] Custom Path  [p] Ping/Torch')}`
  );
  lines.push(chalk.gray('─'.repeat(Math.min(maxW, 78))));

  if (state.isLoading) {
    lines.push('');
    lines.push(chalk.yellow(`⏳ Querying ${menu.path} from router...`));
    return;
  }

  if (state.pingOutput.length > 0) {
    lines.push(chalk.green.bold('Diagnostic Output ([Esc] or [Enter] to clear):'));
    state.pingOutput.slice(0, 8).forEach((line) => lines.push(truncate(`  ${line}`, maxW)));
    lines.push('');
  }

  if (state.pane === 'tree') {
    const start = Math.max(0, state.menuIndex - 4);
    WINBOX_MENUS.slice(start, start + 9).forEach((item, offset) => {
      const idx = start + offset;
      const sel = idx === state.menuIndex;
      const pointer = sel ? chalk.cyan.bold('▶ ') : '  ';
      const cat = chalk.yellow(padRight(item.category, 14));
      const lbl = padRight(item.label, 28);
      const pth = chalk.gray(item.path);
      lines.push(truncate(`${pointer}${cat} ${sel ? chalk.bold.white(lbl) : lbl} ${pth}`, maxW));
    });
    lines.push('');
    lines.push(chalk.gray('[↑/↓] Choose Menu   [Enter] Open Live Table   [u] Enter Any /rest Path   [p] Ping/Torch'));
    return;
  }

  const rows = filteredWinboxRows(state);
  const filterNote = state.filterText ? ` (filter: "${state.filterText}")` : '';
  lines.push(
    chalk.bold(`${menu.label} — ${rows.length} record(s)${filterNote}  ${chalk.gray('[a] Add  [e] Edit  [t] Toggle  [d] Del  [s] Filter  [m] Menus')}`)
  );

  if (rows.length === 0) {
    lines.push(chalk.gray('  No records returned for this menu. Press [a] to add or [m] to return to Menu Tree.'));
    return;
  }

  const selIdx = Math.max(0, Math.min(state.rowIndex, rows.length - 1));
  const cols = menu.columns.slice(0, 4);
  const colW = Math.max(9, Math.floor((maxW - 10) / Math.max(1, cols.length)));
  const header = cols.map((c) => padRight(truncate(c, colW), colW)).join(' ');
  lines.push(chalk.gray(truncate(`      ${header}`, maxW)));

  const start = Math.max(0, selIdx - 2);
  rows.slice(start, start + 6).forEach((row, offset) => {
    const idx = start + offset;
    const isSel = idx === selIdx;
    const pointer = isSel ? chalk.cyan.bold('▶ ') : '  ';
    const disabled = row.disabled === true || row.disabled === 'true' ? chalk.red('[X]') : chalk.green('[✓]');
    const cells = cols.map((c) => padRight(truncate(String(row[c] ?? '-'), colW), colW)).join(' ');
    lines.push(truncate(`${pointer}${disabled} ${isSel ? chalk.bold.white(cells) : cells}`, maxW));
  });

  const selected = rows[selIdx];
  if (selected) {
    lines.push(chalk.gray('─'.repeat(Math.min(maxW, 78))));
    const idStr = String(selected['.id'] ?? '-');
    const commentPart = selected.comment ? `comment=${String(selected.comment)}  ` : '';
    const summary = Object.entries(selected)
      .filter(([k]) => k !== '.id' && k !== 'comment')
      .slice(0, 4)
      .map(([k, v]) => `${k}=${String(v)}`)
      .join('  ');
    lines.push(truncate(`  ID:${chalk.cyan(idStr)}  ${ConfigSanitizer.sanitizeText(commentPart + summary)}`, maxW));
  }
}

export function createWinboxAddMutation(
  config: RouterConfig,
  targetName: string,
  menuPath: string,
  payload: Record<string, string>
): PendingSafeMutation {
  const cleanPath = validateWinboxMenuPath(menuPath);
  const command = buildMenuAddCommand(cleanPath, payload);
  const firstEntry = Object.entries(payload).find(([, v]) => v !== '');
  const rollback = firstEntry
    ? `/${menuPathToCliPrefix(cleanPath)} remove [find where ${firstEntry[0]}=${quoteRouterOs(firstEntry[1])}]`
    : `/log warning "Review manual removal in ${cleanPath}"`;
  const reason = `Winbox Explorer add record in ${cleanPath}`;
  return {
    title: `Add record in ${cleanPath}`,
    targetName,
    command,
    rollback,
    reason,
    risk: 'MEDIUM',
    execute: async () => {
      const conn = new ConnectionManager(config, { dryRun: false, reason, rollback, confirm: async () => true });
      try {
        await conn.addMenuRecord(cleanPath, payload, rollback);
        recordRollbackEntry({ routerName: targetName, host: config.host, actionTitle: `Winbox Add ${cleanPath}`, command, rollback });
        return `Added record in ${cleanPath} under 30s Safe-Mode Watchdog.`;
      } finally {
        await conn.close().catch(() => {});
      }
    },
  };
}

export function createWinboxPatchMutation(
  config: RouterConfig,
  targetName: string,
  menuPath: string,
  row: Record<string, unknown>,
  patch: Record<string, string>,
  label: string
): PendingSafeMutation {
  const cleanPath = validateWinboxMenuPath(menuPath);
  const id = validateRowId(String(row['.id'] || ''));
  const command = buildMenuSetCommand(cleanPath, id, patch);
  const prevPatch: Record<string, string> = {};
  for (const key of Object.keys(patch)) {
    const prevVal = row[key];
    prevPatch[key] = prevVal === undefined ? '' : String(prevVal);
  }
  const rollback = buildMenuSetCommand(cleanPath, id, prevPatch);
  const reason = `Winbox Explorer ${label} in ${cleanPath} (${id})`;
  return {
    title: `${label} in ${cleanPath} (${id})`,
    targetName,
    command,
    rollback,
    reason,
    risk: 'MEDIUM',
    execute: async () => {
      const conn = new ConnectionManager(config, { dryRun: false, reason, rollback, confirm: async () => true });
      try {
        await conn.setMenuRecord(cleanPath, id, patch, rollback);
        recordRollbackEntry({ routerName: targetName, host: config.host, actionTitle: `Winbox ${label} ${cleanPath}`, command, rollback });
        return `Updated ${cleanPath} (${id}) under 30s Safe-Mode Watchdog.`;
      } finally {
        await conn.close().catch(() => {});
      }
    },
  };
}

export function createWinboxRemoveMutation(
  config: RouterConfig,
  targetName: string,
  menuPath: string,
  row: Record<string, unknown>
): PendingSafeMutation {
  const cleanPath = validateWinboxMenuPath(menuPath);
  const id = validateRowId(String(row['.id'] || ''));
  const command = buildMenuRemoveCommand(cleanPath, id);
  const restoreFields: Record<string, string> = {};
  for (const [k, v] of Object.entries(row)) {
    if (!k.startsWith('.') && v !== undefined && v !== null && typeof v !== 'object') {
      restoreFields[k] = String(v);
    }
  }
  const rollback = Object.keys(restoreFields).length > 0
    ? buildMenuAddCommand(cleanPath, restoreFields)
    : `/log warning "Removed ${id} from ${cleanPath}"`;
  const reason = `Winbox Explorer remove ${id} from ${cleanPath}`;
  return {
    title: `Remove ${id} from ${cleanPath}`,
    targetName,
    command,
    rollback,
    reason,
    risk: 'HIGH',
    execute: async () => {
      const conn = new ConnectionManager(config, { dryRun: false, reason, rollback, confirm: async () => true });
      try {
        await conn.removeMenuRecord(cleanPath, id, rollback);
        recordRollbackEntry({ routerName: targetName, host: config.host, actionTitle: `Winbox Remove ${cleanPath}`, command, rollback });
        return `Removed ${id} from ${cleanPath} under 30s Safe-Mode Watchdog.`;
      } finally {
        await conn.close().catch(() => {});
      }
    },
  };
}
