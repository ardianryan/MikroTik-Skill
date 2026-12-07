export interface SafeFleetDevice {
  id: string;
  name: string;
  host: string;
  port: number;
  user: string;
  useSsl: boolean;
  preferBinary: boolean;
  model?: string;
  active: boolean;
}

export interface MndpNeighbor {
  macAddress: string;
  ipAddress: string;
  ipv6Address?: string;
  identity: string;
  version: string;
  platform: string;
  board: string;
  interfaceName: string;
  uptimeSeconds: number;
  uptime: string;
}

export interface ConnectionStatus {
  successful: boolean;
  host: string;
  port: number;
  transport: string;
  routerOsVersion: string;
  boardModel: string;
  uptime: string;
  cpuLoad: number;
  freeMemory: number;
  totalMemory: number;
  latencyMs: number;
  error?: string;
}

export interface WinboxFieldSpec {
  key: string;
  label: string;
  defaultValue?: string;
}

export interface WinboxMenuEntry {
  id: string;
  category: string;
  label: string;
  path: string;
  columns: string[];
  fields: WinboxFieldSpec[];
  creatable: boolean;
  toggleable: boolean;
  removable: boolean;
  description: string;
}

export type ExperienceLevel = 'summary' | 'engineer';
export type ThemeMode = 'dark' | 'light';

export interface AuditItem {
  id: string;
  pillar: string;
  title: string;
  status: string;
  detail: string;
  recommendation?: string;
  remediationCommand?: string;
  remediationRollback?: string;
}

export interface AuditReport {
  timestamp: string;
  routerIdentity: string;
  firmwareVersion: string;
  overallScore: string;
  items: AuditItem[];
}

export interface NocAutoFix {
  title: string;
  command: string;
  rollback: string;
  risk: string;
}

export interface NocFinding {
  id: string;
  category: string;
  severity: string;
  title: string;
  plainImpact: string;
  technicalDetail: string;
  recommendation: string;
  autoFix?: NocAutoFix;
}

export interface NocReport {
  timestamp: string;
  overallHealth: string;
  summary: {
    boardModel: string;
    version: string;
    uptime: string;
    cpuLoad: number;
    memoryUsedPercent: number;
    maxTempC?: number;
    activeInterfaces: number;
    totalInterfaces: number;
    netwatchDown: number;
    wgPeersTotal: number;
    wgPeersStale: number;
    containersRunning: number;
    containersStopped: number;
  };
  findings: NocFinding[];
  recentErrors: Array<{ time: string; topics: string; message: string }>;
}

export interface RollbackEntry {
  id: string;
  timestamp: string;
  routerName: string;
  host: string;
  actionTitle: string;
  command: string;
  rollback: string;
  status: string;
}

export interface PendingMutation {
  title: string;
  command: string;
  rollback: string;
  reason: string;
  risk: string;
  rollbackEntryId?: string;
}
