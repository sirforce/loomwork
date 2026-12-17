import { describe, it, expect, vi } from 'vitest';
import { generateSlug, ensureUniqueSlug } from './slug.js';

describe('slug utilities', () => {
  describe('generateSlug', () => {
    it('should convert text to lowercase', () => {
      expect(generateSlug('Hello World')).toBe('hello-world');
    });

    it('should replace spaces with hyphens', () => {
      expect(generateSlug('hello world')).toBe('hello-world');
    });

    it('should remove special characters', () => {
      expect(generateSlug('Hello, World!')).toBe('hello-world');
    });

    it('should handle multiple spaces', () => {
      expect(generateSlug('hello   world')).toBe('hello-world');
    });

    it('should trim whitespace', () => {
      expect(generateSlug('  hello world  ')).toBe('hello-world');
    });

    it('should handle underscores', () => {
      expect(generateSlug('hello_world')).toBe('hello-world');
    });

    it('should remove leading/trailing hyphens', () => {
      expect(generateSlug('-hello-world-')).toBe('hello-world');
    });
  });

  describe('ensureUniqueSlug', () => {
    it('should return base slug if it does not exist', async () => {
      const checkExists = vi.fn().mockResolvedValue(false);
      const result = await ensureUniqueSlug('hello-world', checkExists);
      expect(result).toBe('hello-world');
      expect(checkExists).toHaveBeenCalledWith('hello-world');
    });

    it('should append number if slug exists', async () => {
      const checkExists = vi
        .fn()
        .mockResolvedValueOnce(true)
        .mockResolvedValueOnce(false);

      const result = await ensureUniqueSlug('hello-world', checkExists);
      expect(result).toBe('hello-world-1');
    });

    it('should increment number until unique', async () => {
      const checkExists = vi
        .fn()
        .mockResolvedValueOnce(true)
        .mockResolvedValueOnce(true)
        .mockResolvedValueOnce(true)
        .mockResolvedValueOnce(false);

      const result = await ensureUniqueSlug('hello-world', checkExists);
      expect(result).toBe('hello-world-3');
    });
  });
});
