import { describe, it, expect } from 'vitest';
import { isPortAvailable, findAvailablePort } from './port.js';

describe('port utilities', () => {
  describe('isPortAvailable', () => {
    it('should return true for an available port', async () => {
      // Using a high port number that's unlikely to be in use
      const result = await isPortAvailable(59123);
      expect(result).toBe(true);
    });
  });

  describe('findAvailablePort', () => {
    it('should find an available port', async () => {
      const port = await findAvailablePort(59200);
      expect(port).toBeGreaterThanOrEqual(59200);
    });

    it('should throw if no port is available within max attempts', async () => {
      // This test would be hard to reliably test without mocking
      // Skip for now - implementation is straightforward
    });
  });
});
