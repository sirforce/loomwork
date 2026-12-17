import { describe, it, expect } from 'vitest';
import {
  hashPassword,
  verifyPassword,
  validatePasswordStrength,
  PASSWORD_MIN_LENGTH,
} from '../../../src/shared/auth/password.js';

describe('Password Utilities', () => {
  describe('hashPassword', () => {
    it('returns a bcrypt hash', async () => {
      const password = 'secure-password-12345';
      const hash = await hashPassword(password);

      // bcrypt hashes start with $2b$ and are 60 characters
      expect(hash).toMatch(/^\$2[aby]\$/);
      expect(hash).toHaveLength(60);
    });

    it('produces different hashes for same password (salt)', async () => {
      const password = 'secure-password-12345';
      const hash1 = await hashPassword(password);
      const hash2 = await hashPassword(password);
      expect(hash1).not.toBe(hash2);
    });
  });

  describe('verifyPassword', () => {
    it('returns true for correct password', async () => {
      const password = 'secure-password-12345';
      const hash = await hashPassword(password);
      const isValid = await verifyPassword(password, hash);
      expect(isValid).toBe(true);
    });

    it('returns false for incorrect password', async () => {
      const password = 'secure-password-12345';
      const hash = await hashPassword(password);
      const isValid = await verifyPassword('wrong-password', hash);
      expect(isValid).toBe(false);
    });

    it('returns false for empty password', async () => {
      const hash = await hashPassword('secure-password-12345');
      const isValid = await verifyPassword('', hash);
      expect(isValid).toBe(false);
    });
  });

  describe('validatePasswordStrength', () => {
    it('accepts passwords meeting minimum length', () => {
      const result = validatePasswordStrength('a'.repeat(PASSWORD_MIN_LENGTH));
      expect(result.valid).toBe(true);
      expect(result.errors).toHaveLength(0);
    });

    it('rejects passwords below minimum length', () => {
      const result = validatePasswordStrength('short');
      expect(result.valid).toBe(false);
      expect(result.errors).toContain(`Password must be at least ${PASSWORD_MIN_LENGTH} characters`);
    });

    it('rejects empty passwords', () => {
      const result = validatePasswordStrength('');
      expect(result.valid).toBe(false);
      expect(result.errors.length).toBeGreaterThan(0);
    });

    it('accepts long passwords', () => {
      const result = validatePasswordStrength('a'.repeat(100));
      expect(result.valid).toBe(true);
    });
  });

  describe('PASSWORD_MIN_LENGTH', () => {
    it('is 12 characters as per spec', () => {
      expect(PASSWORD_MIN_LENGTH).toBe(12);
    });
  });
});
