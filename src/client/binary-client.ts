import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import { RouterOSAPI } from 'node-routeros';
import { Channel } from 'node-routeros/dist/Channel.js';
import { Receiver } from 'node-routeros/dist/connector/Receiver.js';
import type { RouterConfig } from '../config/profile.js';

// Patch node-routeros Channel to gracefully treat RouterOS v7 '!empty' replies as empty result sets
const proto = Channel.prototype as unknown as Record<string, unknown>;
if (typeof proto.onUnknown === 'function') {
  const originalOnUnknown = proto.onUnknown as (this: { emit: (event: string, data?: unknown) => void; close: () => void }, reply: string) => void;
  proto.onUnknown = function (this: { emit: (event: string, data?: unknown) => void; close: () => void }, reply: string) {
    if (reply === '!empty') {
      this.emit('done', []);
      this.close();
      return;
    }
    return originalOnUnknown.call(this, reply);
  };
}

// Patch node-routeros Receiver to gracefully ignore late trailing packets on already-closed tags
const receiverProto = Receiver.prototype as unknown as Record<string, unknown>;
if (typeof receiverProto.sendTagData === 'function') {
  const origSendTagData = receiverProto.sendTagData as (this: { tags: Map<unknown, { callback: (p: unknown) => void }>; cleanUp: () => void }, currentTag: unknown) => void;
  receiverProto.sendTagData = function (this: { tags: Map<unknown, { callback: (p: unknown) => void }>; cleanUp: () => void }, currentTag: unknown) {
    if (!this.tags.has(currentTag)) {
      this.cleanUp();
      return;
    }
    return origSendTagData.call(this, currentTag);
  };
}
import type {
  SystemResource,
  RouterBoard,
  MangleRule,
  DhcpLease,
  RoutingTable,
  FirewallFilterRule,
  IpService,
  NtpClient,
  DnsSettings,
  InterfaceItem,
  BridgeItem,
  ContainerItem,
  AdlistItem,
  InterfaceTrafficMonitor,
  WebServerSettings,
  LogItem,
  SystemHealthSensor,
  RouteItem,
  NetwatchItem,
  WireguardInterfaceItem,
  WireguardPeerItem,
  CertificateItem,
  FileItem,
  DhcpServerItem,
} from './types.js';

export class RouterOsBinaryClient {
  private config: RouterConfig;
  private api: RouterOSAPI | null = null;
  private isConnected = false;
  private connectingPromise: Promise<void> | null = null;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(config: RouterConfig) {
    this.config = config;
  }

  async connect(): Promise<void> {
    if (this.isConnected && this.api) {
      return;
    }
    if (this.connectingPromise) {
      return this.connectingPromise;
    }

    this.connectingPromise = (async () => {
      const port = this.config.useSsl ? this.config.apiSslPort : this.config.apiPort;
      const api = new RouterOSAPI({
        host: this.config.host,
        user: this.config.user,
        password: this.config.password,
        port,
        tls: this.config.useSsl ? { rejectUnauthorized: true, ...(this.config.caFile ? { ca: fs.readFileSync(this.config.caFile) } : {}) } : undefined,
        timeout: 10,
      });

      // Suppress unhandled event crashes for benign RouterOS v7 words (e.g. !empty)
      api.on('error', (err: Error & { reply?: string; errno?: string }) => {
        if (err.message?.includes('!empty') || err.reply === '!empty' || err.errno === 'UNKNOWNREPLY') {
          return;
        }
      });

      try {
        await api.connect();
        this.api = api;
        this.isConnected = true;
      } finally {
        this.connectingPromise = null;
      }
    })();

    return this.connectingPromise;
  }

  async close(): Promise<void> {
    if (this.api && this.isConnected) {
      const api = this.api;
      this.isConnected = false;
      this.api = null;
      await api.close();
    }
  }

  private async writeQuery<T>(command: string, params?: Record<string, string>): Promise<T[]> {
    return new Promise<T[]>((resolve, reject) => {
      this.queue = this.queue.then(async () => {
        try {
          await this.connect();
          if (!this.api) {
            throw new Error('RouterOS binary API is not connected');
          }

          const commandParts: string[] = [command];
          if (params) {
            for (const [key, value] of Object.entries(params)) {
              commandParts.push(`?${key}=${value}`);
            }
          }

          const result = await this.api.write(commandParts);
          resolve(result as T[]);
        } catch (err: unknown) {
          const msg = err instanceof Error ? err.message : String(err);
          if (msg.includes('!empty') || msg.includes('UNKNOWNREPLY')) {
            resolve([]);
          } else {
            reject(err);
          }
        }
      }).catch((err) => {
        reject(err);
      });
    });
  }

  async getResource(): Promise<SystemResource> {
    const res = await this.writeQuery<SystemResource>('/system/resource/print');
    return res[0] || {};
  }

  async getRouterBoard(): Promise<RouterBoard> {
    const res = await this.writeQuery<RouterBoard>('/system/routerboard/print');
    return res[0] || {};
  }

  async getMangleRules(): Promise<MangleRule[]> {
    return this.writeQuery<MangleRule>('/ip/firewall/mangle/print');
  }

  async addMangleRule(rule: Partial<MangleRule>): Promise<unknown> {
    await this.connect();
    if (!this.api) throw new Error('Not connected');
    const parts: string[] = ['/ip/firewall/mangle/add'];
    for (const [key, val] of Object.entries(rule)) {
      if (val !== undefined && key !== '.id') {
        parts.push(`=${key}=${val}`);
      }
    }
    return this.api.write(parts);
  }

  async setMangleRule(id: string, patch: Partial<MangleRule>): Promise<unknown> {
    await this.connect();
    if (!this.api) throw new Error('Not connected');
    const parts: string[] = ['/ip/firewall/mangle/set', `=numbers=${id}`];
    for (const [key, val] of Object.entries(patch)) {
      if (val !== undefined && key !== '.id') {
        parts.push(`=${key}=${val}`);
      }
    }
    return this.api.write(parts);
  }

  async removeMangleRule(id: string): Promise<unknown> {
    await this.connect();
    if (!this.api) throw new Error('Not connected');
    return this.api.write(['/ip/firewall/mangle/remove', `=numbers=${id}`]);
  }

  async getDhcpLeases(): Promise<DhcpLease[]> {
    return this.writeQuery<DhcpLease>('/ip/dhcp-server/lease/print');
  }

  async addDhcpLease(lease: Partial<DhcpLease>): Promise<unknown> {
    await this.connect();
    if (!this.api) throw new Error('Not connected');
    const parts: string[] = ['/ip/dhcp-server/lease/add'];
    for (const [key, val] of Object.entries(lease)) {
      if (val !== undefined && key !== '.id') {
        parts.push(`=${key}=${val}`);
      }
    }
    return this.api.write(parts);
  }

  async getRoutingTables(): Promise<RoutingTable[]> {
    return this.writeQuery<RoutingTable>('/routing/table/print');
  }

  async getFirewallFilters(): Promise<FirewallFilterRule[]> {
    return this.writeQuery<FirewallFilterRule>('/ip/firewall/filter/print');
  }

  async getIpServices(): Promise<IpService[]> {
    return this.writeQuery<IpService>('/ip/service/print');
  }

  async getNtpClient(): Promise<NtpClient> {
    const res = await this.writeQuery<NtpClient>('/system/ntp/client/print');
    return res[0] || {};
  }

  async getDnsSettings(): Promise<DnsSettings> {
    const res = await this.writeQuery<DnsSettings>('/ip/dns/print');
    return res[0] || {};
  }

  async getInterfaces(): Promise<InterfaceItem[]> {
    return this.writeQuery<InterfaceItem>('/interface/print');
  }

  async getClock(): Promise<{ date: string; time: string }> {
    const rows = await this.writeQuery<{ date: string; time: string }>('/system/clock/print');
    if (!rows[0]) throw new Error('Router clock is unavailable');
    return rows[0];
  }

  async addScheduler(name: string, interval: string, onEvent: string, start: { 'start-date': string; 'start-time': string }): Promise<unknown> {
    await this.connect();
    if (!this.api) throw new Error('Not connected');
    return this.api.write([
      '/system/scheduler/add',
      `=name=${name}`,
      `=interval=${interval}`,
      `=on-event=${onEvent}`,
      `=start-date=${start['start-date']}`,
      `=start-time=${start['start-time']}`,
    ]);
  }

  async removeScheduler(name: string): Promise<unknown> {
    await this.connect();
    if (!this.api) throw new Error('Not connected');
    return this.api.write(['/system/scheduler/remove', `=numbers=${name}`]);
  }

  async exportConfig(): Promise<unknown> {
    await this.connect();
    if (!this.api) throw new Error('Not connected');
    return this.api.write(['/export', '=compact=']);
  }

  async getSchedulers(): Promise<Array<{ '.id'?: string; name: string; 'on-event'?: string; disabled?: string | boolean }>> {
    return this.writeQuery('/system/scheduler/print');
  }

  async getContainers(): Promise<ContainerItem[]> {
    return this.writeQuery<ContainerItem>('/container/print');
  }

  async restartContainer(nameOrId: string): Promise<unknown> {
    await this.connect();
    if (!this.api) throw new Error('Not connected');
    await this.api.write(['/container/stop', `=numbers=${nameOrId}`]);
    return this.api.write(['/container/start', `=numbers=${nameOrId}`]);
  }

  async getDnsAdlists(): Promise<AdlistItem[]> {
    return this.writeQuery<AdlistItem>('/ip/dns/adlist/print');
  }

  async addDnsAdlist(url: string, sslVerify: boolean = true): Promise<unknown> {
    await this.connect();
    if (!this.api) throw new Error('Not connected');
    return this.api.write([
      '/ip/dns/adlist/add',
      `=url=${url}`,
      `=ssl-verify=${sslVerify ? 'yes' : 'no'}`,
    ]);
  }

  async getInterfaceTraffic(interfaceName: string): Promise<InterfaceTrafficMonitor> {
    await this.connect();
    if (!this.api) throw new Error('Not connected');
    const res = await this.api.write([
      '/interface/monitor-traffic',
      `=interface=${interfaceName}`,
      '=once=',
    ]);
    const row = res[0] as InterfaceTrafficMonitor | undefined;
    return row || { name: interfaceName };
  }

  async getBridges(): Promise<BridgeItem[]> {
    return this.writeQuery<BridgeItem>('/interface/bridge/print');
  }

  async getIpv6Filters(): Promise<FirewallFilterRule[]> {
    return this.writeQuery<FirewallFilterRule>('/ipv6/firewall/filter/print');
  }

  async getWebServerSettings(): Promise<WebServerSettings | null> {
    try {
      const res = await this.writeQuery<WebServerSettings>('/ip/service/webserver/print');
      return res[0] || null;
    } catch {
      return null;
    }
  }

  async getLogs(): Promise<LogItem[]> {
    return this.writeQuery<LogItem>('/log/print');
  }

  async getSystemHealth(): Promise<SystemHealthSensor[]> {
    return this.writeQuery<SystemHealthSensor>('/system/health/print');
  }

  async getRoutes(): Promise<RouteItem[]> {
    return this.writeQuery<RouteItem>('/ip/route/print');
  }

  async getNetwatch(): Promise<NetwatchItem[]> {
    return this.writeQuery<NetwatchItem>('/tool/netwatch/print');
  }

  async getWireguardInterfaces(): Promise<WireguardInterfaceItem[]> {
    return this.writeQuery<WireguardInterfaceItem>('/interface/wireguard/print');
  }

  async getWireguardPeers(): Promise<WireguardPeerItem[]> {
    return this.writeQuery<WireguardPeerItem>('/interface/wireguard/peers/print');
  }

  async getCertificates(): Promise<CertificateItem[]> {
    return this.writeQuery<CertificateItem>('/certificate/print');
  }

  async getFiles(): Promise<FileItem[]> {
    return this.writeQuery<FileItem>('/file/print');
  }

  async getDhcpServers(): Promise<DhcpServerItem[]> {
    return this.writeQuery<DhcpServerItem>('/ip/dhcp-server/print');
  }

  async listMenu(menuPath: string): Promise<Array<Record<string, unknown>>> {
    const clean = menuPath.startsWith('/') ? menuPath : `/${menuPath}`;
    return this.writeQuery<Record<string, unknown>>(`${clean}/print`);
  }

  async addMenuRecord(menuPath: string, payload: Record<string, string>): Promise<unknown> {
    await this.connect();
    if (!this.api) throw new Error('Not connected');
    const clean = menuPath.startsWith('/') ? menuPath : `/${menuPath}`;
    const parts: string[] = [`${clean}/add`];
    for (const [k, v] of Object.entries(payload)) parts.push(`=${k}=${v}`);
    return this.api.write(parts);
  }

  async setMenuRecord(menuPath: string, id: string, patch: Record<string, string>): Promise<unknown> {
    await this.connect();
    if (!this.api) throw new Error('Not connected');
    const clean = menuPath.startsWith('/') ? menuPath : `/${menuPath}`;
    const parts: string[] = [`${clean}/set`, `=numbers=${id}`];
    for (const [k, v] of Object.entries(patch)) parts.push(`=${k}=${v}`);
    return this.api.write(parts);
  }

  async removeMenuRecord(menuPath: string, id: string): Promise<unknown> {
    await this.connect();
    if (!this.api) throw new Error('Not connected');
    const clean = menuPath.startsWith('/') ? menuPath : `/${menuPath}`;
    return this.api.write([`${clean}/remove`, `=numbers=${id}`]);
  }

  async runPing(address: string, count: number = 4): Promise<Array<Record<string, unknown>>> {
    await this.connect();
    if (!this.api) throw new Error('Not connected');
    return (await this.api.write(['/ping', `=address=${address}`, `=count=${count}`])) as Array<Record<string, unknown>>;
  }

  async runTorch(iface: string, duration: string = '2s'): Promise<Array<Record<string, unknown>>> {
    await this.connect();
    if (!this.api) throw new Error('Not connected');
    return (await this.api.write(['/tool/torch', `=interface=${iface}`, `=duration=${duration}`])) as Array<Record<string, unknown>>;
  }

  async executeScript(script: string): Promise<unknown> {
    await this.connect();
    if (!this.api) throw new Error('Not connected');
    const tempName = `mtik_tmp_${randomUUID().replaceAll('-', '')}`;
    await this.api.write(['/system/script/add', `=name=${tempName}`, `=source=${script}`]);
    try {
      return await this.api.write(['/system/script/run', `=numbers=${tempName}`]);
    } finally {
      await this.api.write(['/system/script/remove', `=numbers=${tempName}`]).catch(() => {});
    }
  }
}
