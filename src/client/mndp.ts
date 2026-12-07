import dgram from 'node:dgram';
import { ConfigSanitizer } from '../safety/sanitizer.js';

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

function formatUptime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return '0s';
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  const secs = seconds % 60;
  const parts: string[] = [];
  if (days > 0) parts.push(`${days}d`);
  if (hours > 0) parts.push(`${hours}h`);
  if (mins > 0) parts.push(`${mins}m`);
  if (secs > 0 || parts.length === 0) parts.push(`${secs}s`);
  return parts.join('');
}

function formatIpv6(bytes: Buffer): string {
  const groups: string[] = [];
  for (let i = 0; i < 16; i += 2) {
    groups.push(bytes.readUInt16BE(i).toString(16));
  }
  return groups.join(':');
}

export function parseMndpPacket(packet: Buffer, remoteAddress = ''): MndpNeighbor | null {
  if (packet.length < 8) return null;

  let offset = 4;
  let macAddress = '';
  let ipAddress = remoteAddress;
  let ipv6Address: string | undefined;
  let identity = '';
  let version = '';
  let platform = '';
  let board = '';
  let interfaceName = '';
  let uptimeSeconds = 0;

  while (offset + 4 <= packet.length) {
    const tlvType = packet.readUInt16BE(offset);
    const tlvLen = packet.readUInt16BE(offset + 2);
    offset += 4;
    if (offset + tlvLen > packet.length) break;

    const val = packet.subarray(offset, offset + tlvLen);
    offset += tlvLen;

    switch (tlvType) {
      case 0x0001:
        if (val.length === 6) {
          macAddress = Array.from(val)
            .map((b) => b.toString(16).padStart(2, '0').toUpperCase())
            .join(':');
        }
        break;
      case 0x0005:
        identity = val.toString('utf8').replace(/\0/g, '').trim();
        break;
      case 0x0007:
        version = val.toString('utf8').replace(/\0/g, '').trim();
        break;
      case 0x0008:
        platform = val.toString('utf8').replace(/\0/g, '').trim();
        break;
      case 0x000a:
        if (val.length === 4) {
          uptimeSeconds = val.readUInt32LE(0);
        }
        break;
      case 0x000c:
        board = val.toString('utf8').replace(/\0/g, '').trim();
        break;
      case 0x000e:
        if (val.length === 4) {
          ipAddress = `${val[0]}.${val[1]}.${val[2]}.${val[3]}`;
        }
        break;
      case 0x000f:
        if (val.length === 16) {
          ipv6Address = formatIpv6(val);
        }
        break;
      case 0x0010:
        interfaceName = val.toString('utf8').replace(/\0/g, '').trim();
        break;
      default:
        break;
    }
  }

  if (!macAddress && !identity && !ipAddress) return null;

  return {
    macAddress: macAddress || '00:00:00:00:00:00',
    ipAddress: ipAddress || '0.0.0.0',
    ipv6Address,
    identity: ConfigSanitizer.sanitizeText(identity || 'MikroTik'),
    version: ConfigSanitizer.sanitizeText(version || 'RouterOS'),
    platform: ConfigSanitizer.sanitizeText(platform || 'MikroTik'),
    board: ConfigSanitizer.sanitizeText(board || platform || 'RouterBoard'),
    interfaceName: ConfigSanitizer.sanitizeText(interfaceName || '-'),
    uptimeSeconds,
    uptime: formatUptime(uptimeSeconds),
  };
}

export async function discoverMndpNeighbors(timeoutMs = 2200): Promise<MndpNeighbor[]> {
  const boundedTimeout = Math.max(300, Math.min(timeoutMs, 10_000));
  const found = new Map<string, MndpNeighbor>();

  return new Promise<MndpNeighbor[]>((resolve) => {
    const socket = dgram.createSocket({ type: 'udp4', reuseAddr: true });
    let closed = false;

    const finish = () => {
      if (closed) return;
      closed = true;
      try {
        socket.close();
      } catch {
        // Socket may already be closed
      }
      resolve([...found.values()]);
    };

    const timer = setTimeout(finish, boundedTimeout);
    timer.unref();

    socket.on('error', () => {
      clearTimeout(timer);
      finish();
    });

    socket.on('message', (msg, rinfo) => {
      const parsed = parseMndpPacket(msg, rinfo.address);
      if (parsed) {
        const key = `${parsed.macAddress}-${parsed.ipAddress}`;
        found.set(key, parsed);
      }
    });

    socket.bind(5678, () => {
      try {
        socket.setBroadcast(true);
        const probe = Buffer.from([0x00, 0x00, 0x00, 0x00]);
        socket.send(probe, 5678, '255.255.255.255');
      } catch {
        // Passive receive remains active even if broadcast fails
      }
    });
  });
}
