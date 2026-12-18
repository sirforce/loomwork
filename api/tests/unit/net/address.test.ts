import { describe, it, expect } from 'vitest';
import { addressInCidrs, isInternalAddress, parseCidr, parseIp } from '../../../src/shared/net/address.js';

describe('parseIp', () => {
  it('parses IPv4 and IPv6, including :: and a dotted tail', () => {
    expect(Array.from(parseIp('10.1.2.3')!)).toEqual([10, 1, 2, 3]);
    expect(Array.from(parseIp('::1')!)).toEqual([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1]);
    expect(Array.from(parseIp('[::ffff:127.0.0.1]')!).slice(10)).toEqual([0xff, 0xff, 127, 0, 0, 1]);
    expect(Array.from(parseIp('::ffff:7f00:1')!).slice(10)).toEqual([0xff, 0xff, 127, 0, 0, 1]);
    expect(Array.from(parseIp('2001:db8::8:800:200c:417a')!).slice(0, 4)).toEqual([0x20, 0x01, 0x0d, 0xb8]);
    expect(Array.from(parseIp('fe80::1%eth0')!).slice(0, 2)).toEqual([0xfe, 0x80]);
    expect(Array.from(parseIp('64:ff9b::10.0.0.1')!).slice(12)).toEqual([10, 0, 0, 1]);
    expect(Array.from(parseIp('1:2:3:4:5:6:7:8')!)).toHaveLength(16);
  });

  it('returns null for anything that is not an address', () => {
    for (const bad of ['', 'example.com', '1.2.3', '1.2.3.4.5', '256.1.1.1', ':::', '1::2::3', 'g::1']) {
      expect(parseIp(bad), bad).toBeNull();
    }
  });
});

describe('isInternalAddress', () => {
  it.each([
    '127.0.0.1',
    '127.255.255.254',
    '0.0.0.0',
    '10.0.0.5',
    '172.16.0.1',
    '172.31.255.255',
    '192.168.1.1',
    '169.254.169.254', // cloud metadata
    '100.64.0.1', // carrier-grade NAT
    '100.100.100.200', // metadata on one cloud
    '192.0.0.192',
    '198.18.0.1',
    '224.0.0.1',
    '255.255.255.255',
    '::',
    '::1',
    '::ffff:127.0.0.1',
    '::ffff:7f00:1',
    '::ffff:10.0.0.1',
    '::ffff:a9fe:a9fe', // 169.254.169.254
    '::127.0.0.1', // IPv4-compatible
    '64:ff9b::7f00:1', // NAT64 of 127.0.0.1
    '64:ff9b::169.254.169.254',
    '2002:7f00:1::', // 6to4 of 127.0.0.1
    '2002:a00:1::1', // 6to4 of 10.0.0.1
    'fc00::1',
    'fd00:ec2::254', // metadata over IPv6
    'fe80::1',
    'fe80::1%eth0',
    'fec0::1',
    'ff02::1',
    '2001:db8::1',
    '2001::1',
    'not-an-ip',
  ])('refuses %s', (ip) => {
    expect(isInternalAddress(ip)).toBe(true);
  });

  it.each([
    '1.1.1.1',
    '8.8.8.8',
    '93.184.216.34',
    '172.15.255.255',
    '172.32.0.1',
    '100.63.255.255',
    '100.128.0.1',
    '169.253.1.1',
    '192.167.1.1',
    '::ffff:8.8.8.8',
    '64:ff9b::808:808',
    '2002:808:808::1',
    '2606:4700:4700::1111',
    '2a00:1450:4001:81b::200e',
  ])('allows %s', (ip) => {
    expect(isInternalAddress(ip)).toBe(false);
  });
});

describe('CIDR rules', () => {
  it('parses ranges and single addresses, rejects the rest', () => {
    expect(parseCidr('10.0.0.0/8')).toMatchObject({ prefix: 8 });
    expect(parseCidr('10.1.2.3')).toMatchObject({ prefix: 32 });
    expect(parseCidr('fd00::/8')).toMatchObject({ prefix: 8 });
    expect(parseCidr('::1')).toMatchObject({ prefix: 128 });
    for (const bad of ['10.0.0.0/33', 'fd00::/129', 'example.com', '10.0.0.0/8/1', '10.0.0.0/x', '']) {
      expect(parseCidr(bad), bad).toBeNull();
    }
  });

  it('matches addresses, including IPv4 carried in IPv6', () => {
    const rules = [parseCidr('10.0.0.0/8')!, parseCidr('fd12::/16')!, parseCidr('192.168.5.7')!];
    expect(addressInCidrs('10.200.1.1', rules)).toBe(true);
    expect(addressInCidrs('::ffff:10.200.1.1', rules)).toBe(true);
    expect(addressInCidrs('11.0.0.1', rules)).toBe(false);
    expect(addressInCidrs('fd12:3456::1', rules)).toBe(true);
    expect(addressInCidrs('fd13::1', rules)).toBe(false);
    expect(addressInCidrs('192.168.5.7', rules)).toBe(true);
    expect(addressInCidrs('192.168.5.8', rules)).toBe(false);
    expect(addressInCidrs('nope', rules)).toBe(false);
  });
});
