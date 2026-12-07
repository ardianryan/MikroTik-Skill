import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { ConfigSanitizer } from './sanitizer.js';

export interface RollbackEntry {
  id: string;
  timestamp: string;
  routerName: string;
  host: string;
  actionTitle: string;
  command: string;
  rollback: string;
  status: 'APPLIED' | 'ROLLED_BACK';
}

function journalPath(): { dir: string; file: string } {
  const dir = path.join(os.homedir(), '.mikrotik-skill');
  return { dir, file: path.join(dir, 'rollback-journal.json') };
}

export function listRollbackEntries(host?: string): RollbackEntry[] {
  const { file } = journalPath();
  if (!fs.existsSync(file)) return [];
  try {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8')) as unknown;
    if (!Array.isArray(parsed)) return [];
    const entries = parsed.filter((item): item is RollbackEntry =>
      Boolean(item && typeof item === 'object' && typeof (item as RollbackEntry).id === 'string' && typeof (item as RollbackEntry).rollback === 'string')
    );
    return host ? entries.filter((e) => e.host === host) : entries;
  } catch {
    return [];
  }
}

export function recordRollbackEntry(entry: Omit<RollbackEntry, 'id' | 'timestamp' | 'status'>): RollbackEntry {
  const { dir, file } = journalPath();
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  }
  const created: RollbackEntry = {
    id: `rb-${randomUUID().slice(0, 8)}`,
    timestamp: new Date().toISOString(),
    routerName: ConfigSanitizer.sanitizeText(entry.routerName),
    host: ConfigSanitizer.sanitizeText(entry.host),
    actionTitle: ConfigSanitizer.sanitizeText(entry.actionTitle),
    command: ConfigSanitizer.sanitizeText(entry.command),
    rollback: entry.rollback,
    status: 'APPLIED',
  };
  const existing = listRollbackEntries();
  const next = [created, ...existing].slice(0, 30);
  fs.writeFileSync(file, JSON.stringify(next, null, 2), { encoding: 'utf8', mode: 0o600 });
  fs.chmodSync(file, 0o600);
  return created;
}

export function markRollbackExecuted(id: string): void {
  const { dir, file } = journalPath();
  const existing = listRollbackEntries();
  const next = existing.map((item) => (item.id === id ? { ...item, status: 'ROLLED_BACK' as const } : item));
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  }
  fs.writeFileSync(file, JSON.stringify(next, null, 2), { encoding: 'utf8', mode: 0o600 });
  fs.chmodSync(file, 0o600);
}
