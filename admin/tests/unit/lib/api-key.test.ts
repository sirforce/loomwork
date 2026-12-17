import { describe, it, expect, vi } from 'vitest';
import { generateApiKey, hashApiKey, getKeyPrefix } from '../../../src/lib/api-key';

// Mock prisma
vi.mock('../../../src/lib/db', () => ({
  prisma: {
    apiKey: {
      create: vi.fn(),
      findMany: vi.fn(),
      findUnique: vi.fn(),
      findFirst: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    },
  },
}));

describe('API Key Utilities', () => {
  describe('generateApiKey', () => {
    it('generates a read key with correct prefix', () => {
      const key = generateApiKey('READ');
      expect(key).toMatch(/^cms_read_[a-f0-9]{32}$/);
    });

    it('generates a write key with correct prefix', () => {
      const key = generateApiKey('WRITE');
      expect(key).toMatch(/^cms_write_[a-f0-9]{32}$/);
    });

    it('generates unique keys each time', () => {
      const key1 = generateApiKey('READ');
      const key2 = generateApiKey('READ');
      expect(key1).not.toBe(key2);
    });

    it('generates keys of appropriate length', () => {
      const key = generateApiKey('READ');
      // "cms_read_" (9 chars) + 32 hex characters, as the CMS API requires
      expect(key.length).toBe(41);
    });
  });

  describe('hashApiKey', () => {
    it('returns a SHA-256 hex string', () => {
      const hash = hashApiKey('test-key');
      // SHA-256 produces 64 hex characters
      expect(hash).toMatch(/^[a-f0-9]{64}$/);
    });

    it('produces consistent hashes for same input', () => {
      const hash1 = hashApiKey('test-key');
      const hash2 = hashApiKey('test-key');
      expect(hash1).toBe(hash2);
    });

    it('produces different hashes for different inputs', () => {
      const hash1 = hashApiKey('test-key-1');
      const hash2 = hashApiKey('test-key-2');
      expect(hash1).not.toBe(hash2);
    });
  });

  describe('getKeyPrefix', () => {
    it('returns the first 16 characters of the key', () => {
      const key = 'cms_read_abcdefghijklmnopqrstuvwxyz';
      const prefix = getKeyPrefix(key);
      expect(prefix).toBe('cms_read_abcdefg');
      expect(prefix.length).toBe(16);
    });

    it('returns full key if shorter than 12 chars', () => {
      const key = 'short';
      const prefix = getKeyPrefix(key);
      expect(prefix).toBe('short');
    });
  });
});
