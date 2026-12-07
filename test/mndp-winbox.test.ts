import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { parseMndpPacket } from '../src/client/mndp.js';
import {
  buildMenuAddCommand,
  buildMenuRemoveCommand,
  buildMenuSetCommand,
  validateWinboxMenuPath,
  WINBOX_MENUS,
} from '../src/safety/winbox-catalog.js';

function buildMndpTlv(type: number, value: Buffer): Buffer {
  const header = Buffer.alloc(4);
  header.writeUInt16BE(type, 0);
  header.writeUInt16BE(value.length, 2);
  return Buffer.concat([header, value]);
}

describe('MNDP Neighbor Discovery & Winbox 1:1 Catalog', () => {
  test('parses valid MNDP TLV packets into sanitized neighbor info', () => {
    const uptimeBuf = Buffer.alloc(4);
    uptimeBuf.writeUInt32LE(90061, 0);
    const packet = Buffer.concat([
      Buffer.from([0x00, 0x00, 0x00, 0x01]),
      buildMndpTlv(0x0001, Buffer.from([0xd4, 0x01, 0xc3, 0x11, 0x22, 0x33])),
      buildMndpTlv(0x0005, Buffer.from('NOC-Core-RB5009')),
      buildMndpTlv(0x0007, Buffer.from('7.25')),
      buildMndpTlv(0x0008, Buffer.from('MikroTik')),
      buildMndpTlv(0x000a, uptimeBuf),
      buildMndpTlv(0x000c, Buffer.from('RB5009UG+S+IN')),
      buildMndpTlv(0x000e, Buffer.from([192, 168, 88, 1])),
      buildMndpTlv(0x0010, Buffer.from('ether1')),
    ]);

    const parsed = parseMndpPacket(packet);
    assert.ok(parsed);
    assert.equal(parsed.macAddress, 'D4:01:C3:11:22:33');
    assert.equal(parsed.ipAddress, '192.168.88.1');
    assert.equal(parsed.identity, 'NOC-Core-RB5009');
    assert.equal(parsed.version, '7.25');
    assert.equal(parsed.board, 'RB5009UG+S+IN');
    assert.equal(parsed.interfaceName, 'ether1');
    assert.equal(parsed.uptime, '1d1h1m1s');
  });

  test('validates Winbox menu paths and rejects traversal/injection', () => {
    assert.ok(WINBOX_MENUS.length >= 25);
    assert.equal(validateWinboxMenuPath('ip/address'), '/ip/address');
    assert.equal(validateWinboxMenuPath('/routing/bgp/connection'), '/routing/bgp/connection');
    assert.throws(() => validateWinboxMenuPath('/ip/../system'));
    assert.throws(() => validateWinboxMenuPath('/ip/address; /system reboot'));
  });

  test('builds quoted RouterOS CLI add/set/remove commands safely', () => {
    const addCmd = buildMenuAddCommand('/ip/address', { address: '10.0.0.1/24', interface: 'bridge-lan', comment: 'LAN $1' });
    assert.match(addCmd, /^\/ip address add /);
    assert.match(addCmd, /comment="LAN \\\$1"/);

    const setCmd = buildMenuSetCommand('/ip/firewall/filter', '*1A', { disabled: 'yes' });
    assert.equal(setCmd, '/ip firewall filter set *1A disabled="yes"');

    const delCmd = buildMenuRemoveCommand('/ip/firewall/filter', '*1A');
    assert.equal(delCmd, '/ip firewall filter remove *1A');
  });
});
