import { ConnectionManager } from '../client/connection-manager.js';
import type { AuditItem } from '../client/types.js';
import type { RouterConfig } from '../config/profile.js';
import type { MutationOptions } from '../safety/mutation.js';
import type { NocFinding } from '../safety/noc-doctor.js';
import {
  listRollbackEntries,
  markRollbackExecuted,
  recordRollbackEntry,
  type RollbackEntry,
} from '../safety/rollback-journal.js';
import { ConfigSanitizer } from '../safety/sanitizer.js';
import { AddressSchema, NameSchema, RateSchema, ScriptSchema } from '../safety/validation.js';
import type { PendingSafeMutation, V7HubSnapshot } from './noc-view.js';
import type { LiveTrafficSample } from './tab-views.js';

export async function fetchLiveTrafficSamples(config: RouterConfig): Promise<LiveTrafficSample[]> {
  const conn = new ConnectionManager(config);
  try {
    const ifaces = await conn.getInterfaces();
    const active = ifaces.filter((i) => i.disabled !== true && i.disabled !== 'true').slice(0, 9);
    const results = await Promise.all(
      active.map(async (iface) => {
        const traffic = await conn.getInterfaceTraffic(iface.name).catch(() => ({ name: iface.name }));
        return { iface, traffic };
      })
    );
    return results;
  } finally {
    await conn.close().catch(() => {});
  }
}

export async function fetchV7HubSnapshot(config: RouterConfig): Promise<V7HubSnapshot> {
  const conn = new ConnectionManager(config);
  try {
    const [wgInterfaces, wgPeers, containers, adlists, dns, queues, poe, netwatch] = await Promise.all([
      conn.getWireguardInterfaces(),
      conn.getWireguardPeers(),
      conn.getContainers(),
      conn.getDnsAdlists().catch(() => []),
      conn.getDnsSettings().catch(() => ({})),
      conn.getQueues(),
      conn.getPoeStatus(),
      conn.getNetwatch(),
    ]);
    return {
      fetchedAt: new Date().toLocaleTimeString(),
      wgInterfaces,
      wgPeers,
      containers,
      adlists,
      dns,
      queues,
      poe,
      netwatch,
    };
  } finally {
    await conn.close().catch(() => {});
  }
}

function buildGuardedConn(config: RouterConfig, opts: MutationOptions): ConnectionManager {
  return new ConnectionManager(config, opts);
}

export function createAuditAutoFixMutation(
  config: RouterConfig,
  targetName: string,
  finding: AuditItem
): PendingSafeMutation {
  if (!finding.remediationCommand) {
    throw new Error('Selected audit finding has no automated remediation command.');
  }
  const command = ScriptSchema.parse(finding.remediationCommand);
  const rollback = `/log warning "NOC rollback placeholder for ${finding.id || 'audit'}: review ${finding.title.replace(/["$]/g, '')}"`;
  const reason = `TUI 10-Pillar remediation for ${finding.id || 'finding'}: ${finding.title}`;
  return {
    title: `Remediate ${finding.id || 'Finding'}: ${finding.title}`,
    targetName,
    command,
    rollback,
    reason,
    findingId: finding.id,
    risk: finding.status === 'CRITICAL' ? 'MEDIUM' : 'LOW',
    execute: async () => {
      const conn = buildGuardedConn(config, {
        dryRun: false,
        reason,
        findingIds: finding.id ? [finding.id] : undefined,
        rollback,
        confirm: async () => true,
      });
      try {
        await conn.executeScript(command);
        recordRollbackEntry({ routerName: targetName, host: config.host, actionTitle: `Remediate ${finding.id || 'Finding'}: ${finding.title}`, command, rollback });
        return `Applied ${finding.id || 'fix'} under 30s Safe-Mode Watchdog (rollback point saved).`;
      } finally {
        await conn.close().catch(() => {});
      }
    },
  };
}

export function createNocAutoFixMutation(
  config: RouterConfig,
  targetName: string,
  finding: NocFinding
): PendingSafeMutation {
  if (!finding.autoFix) {
    throw new Error('Selected NOC finding requires manual inspection and has no automatic fix.');
  }
  const command = ScriptSchema.parse(finding.autoFix.command);
  const rollback = ScriptSchema.parse(finding.autoFix.rollback);
  const reason = `TUI NOC Doctor remediation ${finding.id}: ${finding.autoFix.title}`;
  return {
    title: finding.autoFix.title,
    targetName,
    command,
    rollback,
    reason,
    findingId: finding.id,
    risk: finding.autoFix.risk,
    execute: async () => {
      const conn = buildGuardedConn(config, {
        dryRun: false,
        reason,
        rollback,
        confirm: async () => true,
      });
      try {
        await conn.executeScript(command);
        recordRollbackEntry({ routerName: targetName, host: config.host, actionTitle: finding.autoFix!.title, command, rollback });
        return `Applied ${finding.id} (${finding.autoFix!.title}) under 30s Watchdog (rollback point saved).`;
      } finally {
        await conn.close().catch(() => {});
      }
    },
  };
}

export function createContainerRestartMutation(
  config: RouterConfig,
  targetName: string,
  containerIdOrName: string
): PendingSafeMutation {
  const cleanId = NameSchema.parse(containerIdOrName);
  const reason = `TUI v7 Hub container restart: ${cleanId}`;
  const rollback = `/container start ${cleanId}`;
  return {
    title: `Restart Docker Container "${cleanId}"`,
    targetName,
    command: `/container stop ${cleanId}; /container start ${cleanId}`,
    rollback,
    reason,
    risk: 'LOW',
    execute: async () => {
      const conn = buildGuardedConn(config, {
        dryRun: false,
        reason,
        rollback,
        confirm: async () => true,
      });
      try {
        await conn.restartContainer(cleanId);
        recordRollbackEntry({ routerName: targetName, host: config.host, actionTitle: `Restart container ${cleanId}`, command: `/container stop ${cleanId}; /container start ${cleanId}`, rollback });
        return `Restarted container "${cleanId}" with 30s Watchdog verification.`;
      } finally {
        await conn.close().catch(() => {});
      }
    },
  };
}

export function createPoeCycleMutation(
  config: RouterConfig,
  targetName: string,
  ifaceName: string
): PendingSafeMutation {
  const cleanIface = NameSchema.parse(ifaceName);
  const reason = `TUI v7 Hub PoE power-cycle on ${cleanIface}`;
  const rollback = `/interface ethernet poe set ${cleanIface} poe-out=auto-on`;
  return {
    title: `Power-Cycle PoE Port "${cleanIface}"`,
    targetName,
    command: `/interface ethernet poe power-cycle ${cleanIface}`,
    rollback,
    reason,
    risk: 'MEDIUM',
    execute: async () => {
      const conn = buildGuardedConn(config, {
        dryRun: false,
        reason,
        rollback,
        confirm: async () => true,
      });
      try {
        await conn.cyclePoePower(cleanIface);
        recordRollbackEntry({ routerName: targetName, host: config.host, actionTitle: `PoE power-cycle ${cleanIface}`, command: `/interface ethernet poe power-cycle ${cleanIface}`, rollback });
        return `PoE power-cycle dispatched on ${cleanIface}.`;
      } finally {
        await conn.close().catch(() => {});
      }
    },
  };
}

export function createAdlistMutation(
  config: RouterConfig,
  targetName: string,
  url: string
): PendingSafeMutation {
  const parsed = new URL(url.trim());
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password) {
    throw new Error('Adlist URL must use HTTPS without embedded credentials.');
  }
  const cleanUrl = parsed.toString();
  const reason = `TUI v7 Hub add DNS Adlist feed`;
  const rollback = `/ip dns adlist remove [find where url="${cleanUrl.replace(/["$]/g, '')}"]`;
  return {
    title: `Add DNS Adlist Feed`,
    targetName,
    command: `/ip dns adlist add url="${cleanUrl}" ssl-verify=yes`,
    rollback,
    reason,
    risk: 'LOW',
    execute: async () => {
      const conn = buildGuardedConn(config, {
        dryRun: false,
        reason,
        rollback,
        confirm: async () => true,
      });
      try {
        await conn.addDnsAdlist(cleanUrl, true);
        recordRollbackEntry({ routerName: targetName, host: config.host, actionTitle: 'Add DNS Adlist feed', command: `/ip dns adlist add url="${cleanUrl}" ssl-verify=yes`, rollback });
        return ConfigSanitizer.sanitizeText(`Added DNS Adlist feed ${cleanUrl} (rollback point saved).`);
      } finally {
        await conn.close().catch(() => {});
      }
    },
  };
}

export function createCakeQueueMutation(
  config: RouterConfig,
  targetName: string,
  opts: { name: string; target: string; upload: string; download: string }
): PendingSafeMutation {
  const name = NameSchema.parse(opts.name);
  const target = AddressSchema.parse(opts.target);
  const upload = RateSchema.parse(opts.upload);
  const download = RateSchema.parse(opts.download);
  const reason = `TUI v7 Hub provision CAKE SQM queue "${name}"`;
  const command = `/queue type add name=${name}_cake kind=cake; /queue simple add name=${name} target=${target} max-limit=${upload}/${download} queue=${name}_cake/${name}_cake`;
  const rollback = `/queue simple remove [find where name=${name}]; /queue type remove [find where name=${name}_cake]`;
  return {
    title: `Provision CAKE SQM Queue "${name}" (${upload}/${download})`,
    targetName,
    command,
    rollback,
    reason,
    risk: 'LOW',
    execute: async () => {
      const conn = buildGuardedConn(config, {
        dryRun: false,
        reason,
        rollback,
        confirm: async () => true,
      });
      try {
        await conn.createCakeQueue({ name, target, upload, download });
        recordRollbackEntry({ routerName: targetName, host: config.host, actionTitle: `Provision CAKE queue ${name}`, command, rollback });
        return `Provisioned CAKE SQM queue "${name}" (${upload}/${download}) — rollback point saved.`;
      } finally {
        await conn.close().catch(() => {});
      }
    },
  };
}

export function getLatestRollbackEntry(host: string): RollbackEntry | null {
  const entries = listRollbackEntries(host);
  return entries.find((entry) => entry.status === 'APPLIED') || entries[0] || null;
}

export function createQuickRollbackMutation(
  config: RouterConfig,
  targetName: string,
  entry: RollbackEntry
): PendingSafeMutation {
  const rollbackScript = ScriptSchema.parse(entry.rollback);
  const undoOfRollback = ScriptSchema.parse(entry.command);
  const reason = `Quick Rollback [${entry.id}] for "${entry.actionTitle}"`;
  return {
    title: `Quick Rollback: ${entry.actionTitle}`,
    targetName,
    command: rollbackScript,
    rollback: undoOfRollback,
    reason,
    findingId: entry.id,
    risk: 'MEDIUM',
    execute: async () => {
      const conn = buildGuardedConn(config, {
        dryRun: false,
        reason,
        rollback: undoOfRollback,
        confirm: async () => true,
      });
      try {
        await conn.executeScript(rollbackScript);
        markRollbackExecuted(entry.id);
        return `Rolled back "${entry.actionTitle}" [${entry.id}] under 30s Safe-Mode Watchdog.`;
      } finally {
        await conn.close().catch(() => {});
      }
    },
  };
}
