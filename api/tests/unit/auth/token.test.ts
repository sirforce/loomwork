import { describe, it, expect } from 'vitest';
import {
  generateApiToken,
  hashToken,
  getTokenType,
  isValidTokenFormat,
  extractToken,
  writeKeyInQuery,
  TOKEN_PREFIX,
} from '../../../src/shared/auth/token.js';

describe('Token Utilities', () => {
  describe('generateApiToken', () => {
    it('generates a read token with correct prefix', () => {
      const token = generateApiToken('READ');
      expect(token).toMatch(/^cms_read_[a-f0-9]{32}$/);
    });

    it('generates a write token with correct prefix', () => {
      const token = generateApiToken('WRITE');
      expect(token).toMatch(/^cms_write_[a-f0-9]{32}$/);
    });

    it('generates unique tokens each time', () => {
      const token1 = generateApiToken('READ');
      const token2 = generateApiToken('READ');
      expect(token1).not.toBe(token2);
    });
  });

  describe('hashToken', () => {
    it('returns SHA-256 hash of token', () => {
      const token = 'cms_read_abcdef1234567890abcdef1234567890';
      const hash = hashToken(token);

      // SHA-256 produces 64 character hex string
      expect(hash).toHaveLength(64);
      expect(hash).toMatch(/^[a-f0-9]{64}$/);
    });

    it('produces consistent hash for same input', () => {
      const token = 'cms_read_abcdef1234567890abcdef1234567890';
      const hash1 = hashToken(token);
      const hash2 = hashToken(token);
      expect(hash1).toBe(hash2);
    });

    it('produces different hashes for different inputs', () => {
      const token1 = 'cms_read_abcdef1234567890abcdef1234567890';
      const token2 = 'cms_read_1234567890abcdef1234567890abcdef';
      const hash1 = hashToken(token1);
      const hash2 = hashToken(token2);
      expect(hash1).not.toBe(hash2);
    });
  });

  describe('getTokenType', () => {
    it('returns READ for read tokens', () => {
      const token = 'cms_read_abcdef1234567890abcdef1234567890';
      expect(getTokenType(token)).toBe('READ');
    });

    it('returns WRITE for write tokens', () => {
      const token = 'cms_write_abcdef1234567890abcdef1234567890';
      expect(getTokenType(token)).toBe('WRITE');
    });

    it('returns null for invalid tokens', () => {
      expect(getTokenType('invalid_token')).toBeNull();
      expect(getTokenType('cms_invalid_abcdef')).toBeNull();
      expect(getTokenType('')).toBeNull();
    });
  });

  describe('isValidTokenFormat', () => {
    it('validates correct read token format', () => {
      const token = 'cms_read_abcdef1234567890abcdef1234567890';
      expect(isValidTokenFormat(token)).toBe(true);
    });

    it('validates correct write token format', () => {
      const token = 'cms_write_abcdef1234567890abcdef1234567890';
      expect(isValidTokenFormat(token)).toBe(true);
    });

    it('rejects tokens with wrong prefix', () => {
      expect(isValidTokenFormat('xxx_read_abcdef1234567890abcdef1234567890')).toBe(false);
    });

    it('rejects tokens with wrong suffix length', () => {
      expect(isValidTokenFormat('cms_read_short')).toBe(false);
      expect(isValidTokenFormat('cms_read_toolongabcdef1234567890abcdef1234567890extra')).toBe(false);
    });

    it('rejects tokens with invalid characters in suffix', () => {
      expect(isValidTokenFormat('cms_read_ABCDEF1234567890abcdef1234567890')).toBe(false);
      expect(isValidTokenFormat('cms_read_ghijk!1234567890abcdef1234567890')).toBe(false);
    });

    it('rejects empty and undefined', () => {
      expect(isValidTokenFormat('')).toBe(false);
      expect(isValidTokenFormat(undefined as unknown as string)).toBe(false);
    });
  });

  describe('TOKEN_PREFIX', () => {
    it('exports correct prefixes', () => {
      expect(TOKEN_PREFIX.READ).toBe('cms_read_');
      expect(TOKEN_PREFIX.WRITE).toBe('cms_write_');
    });
  });

  describe('extractToken', () => {
    it('prefers the Authorization header', () => {
      const write = generateApiToken('WRITE');
      expect(extractToken(`Bearer ${write}`, generateApiToken('READ'))).toBe(write);
    });

    it('accepts a read key in the query string', () => {
      const read = generateApiToken('READ');
      expect(extractToken(undefined, read)).toBe(read);
    });

    it('refuses a write key in the query string', () => {
      const write = generateApiToken('WRITE');
      expect(extractToken(undefined, write)).toBeNull();
      expect(writeKeyInQuery(write)).toBe(true);
      expect(writeKeyInQuery(generateApiToken('READ'))).toBe(false);
    });
  });
});
