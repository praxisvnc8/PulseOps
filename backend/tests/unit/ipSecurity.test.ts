import { describe, expect, it } from 'vitest';
import {
  isBlockedHostname,
  isBlockedIpAddress,
  validateUrlSyntaxAndStaticTarget,
} from '../../src/utils/ipSecurity';

describe('ipSecurity', () => {
  it('blocks loopback, private, link-local, metadata, and reserved IPv4 addresses', () => {
    const blocked = [
      '0.0.0.0',
      '10.0.0.1',
      '10.255.255.255',
      '100.64.0.1',
      '127.0.0.1',
      '127.0.1.1',
      '169.254.169.254',
      '172.16.0.1',
      '172.31.255.255',
      '192.168.1.10',
      '198.18.0.1',
      '224.0.0.1',
      '255.255.255.255',
    ];
    for (const ip of blocked) {
      expect(isBlockedIpAddress(ip), `expected ${ip} to be blocked`).toBe(true);
    }
  });

  it('blocks loopback, unspecified, ULA, link-local, NAT64, and IPv4-mapped IPv6 addresses', () => {
    const blocked = [
      '::',
      '::1',
      '::ffff:127.0.0.1',
      '::ffff:7f00:1',
      '::ffff:169.254.169.254',
      '::ffff:10.0.0.5',
      '64:ff9b::127.0.0.1',
      'fc00::1',
      'fd12:3456::1',
      'fe80::1',
      'ff02::1',
      'fe80::1%eth0',
    ];
    for (const ip of blocked) {
      expect(isBlockedIpAddress(ip), `expected ${ip} to be blocked`).toBe(true);
    }
  });

  it('allows public IPv4 and IPv6 addresses', () => {
    const allowed = [
      '1.1.1.1',
      '8.8.8.8',
      '93.184.216.34',
      '2606:2800:220:1:248:1893:25c8:1946',
      '::ffff:93.184.216.34',
    ];
    for (const ip of allowed) {
      expect(isBlockedIpAddress(ip), `expected ${ip} to be allowed`).toBe(false);
    }
  });

  it('blocks internal hostnames', () => {
    expect(isBlockedHostname('localhost')).toBe(true);
    expect(isBlockedHostname('LOCALHOST.')).toBe(true);
    expect(isBlockedHostname('api.localhost')).toBe(true);
    expect(isBlockedHostname('metadata.google.internal')).toBe(true);
    expect(isBlockedHostname('service.internal')).toBe(true);
    expect(isBlockedHostname('api.example.com')).toBe(false);
  });

  it('validates URL syntax, protocol, embedded credentials, and private targets', () => {
    expect(validateUrlSyntaxAndStaticTarget('ftp://example.com', false).allowed).toBe(false);
    expect(validateUrlSyntaxAndStaticTarget('file:///etc/passwd', false).allowed).toBe(false);
    expect(validateUrlSyntaxAndStaticTarget('http://user:pass@example.com', false).allowed).toBe(false);
    expect(validateUrlSyntaxAndStaticTarget('http://127.0.0.1:4000/health', false).allowed).toBe(false);
    expect(validateUrlSyntaxAndStaticTarget('http://[::1]:4000/health', false).allowed).toBe(false);
    expect(validateUrlSyntaxAndStaticTarget('http://169.254.169.254/latest/meta-data/', false).allowed).toBe(false);
    expect(validateUrlSyntaxAndStaticTarget('https://api.example.com/health', false).allowed).toBe(true);
    // Explicit test-only opt-in permits local fixtures
    expect(validateUrlSyntaxAndStaticTarget('http://127.0.0.1:4000/health', true).allowed).toBe(true);
  });
});
