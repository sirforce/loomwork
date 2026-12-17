import { describe, it, expect } from 'vitest';
import {
  defaultConfig,
  volumePresets,
  getVolumeConfig,
  parseCliArgs,
  mergeConfig,
  type IntegrationTestConfig,
} from '../../integration/config.js';

describe('Integration Test Config', () => {
  describe('defaultConfig', () => {
    it('has correct default values', () => {
      expect(defaultConfig.volume).toBe('moderate');
      expect(defaultConfig.cleanup).toBe(true);
      expect(defaultConfig.verbose).toBe(false);
      expect(defaultConfig.parallelism).toBe(5);
      expect(defaultConfig.timeout).toBe(30000);
    });

    it('includes all phases by default', () => {
      expect(defaultConfig.phases).toEqual(['setup', 'seed', 'verify', 'write', 'cleanup']);
    });

    it('uses default API URLs', () => {
      expect(defaultConfig.apiBaseUrl).toBe('http://localhost:3800');
      expect(defaultConfig.adminBaseUrl).toBe('http://localhost:3801');
    });
  });

  describe('volumePresets', () => {
    it('defines minimal preset', () => {
      expect(volumePresets.minimal).toEqual({
        pages: 10,
        posts: 30,
        collectionItems: 10,
        mediaFiles: 5,
      });
    });

    it('defines moderate preset', () => {
      expect(volumePresets.moderate).toEqual({
        pages: 50,
        posts: 400,
        collectionItems: 50,
        mediaFiles: 20,
      });
    });

    it('defines stress preset', () => {
      expect(volumePresets.stress).toEqual({
        pages: 200,
        posts: 4500,
        collectionItems: 300,
        mediaFiles: 100,
      });
    });
  });

  describe('getVolumeConfig', () => {
    it('returns preset config for standard volume', () => {
      const config = { ...defaultConfig, volume: 'minimal' as const };
      expect(getVolumeConfig(config)).toEqual(volumePresets.minimal);
    });

    it('returns custom config when volume is custom', () => {
      const customVolume = {
        pages: 100,
        posts: 200,
        collectionItems: 75,
        mediaFiles: 30,
      };
      const config = {
        ...defaultConfig,
        volume: 'custom' as const,
        customVolume,
      };
      expect(getVolumeConfig(config)).toEqual(customVolume);
    });

    it('falls back to moderate for unknown volume', () => {
      const config = { ...defaultConfig, volume: 'unknown' as any };
      expect(getVolumeConfig(config)).toEqual(volumePresets.moderate);
    });
  });

  describe('parseCliArgs', () => {
    it('parses --volume flag', () => {
      const result = parseCliArgs(['--volume', 'minimal']);
      expect(result.volume).toBe('minimal');
    });

    it('parses --volume stress', () => {
      const result = parseCliArgs(['--volume', 'stress']);
      expect(result.volume).toBe('stress');
    });

    it('parses --pages flag with custom volume', () => {
      const result = parseCliArgs(['--pages', '100']);
      expect(result.volume).toBe('custom');
      expect(result.customVolume?.pages).toBe(100);
    });

    it('parses --posts flag with custom volume', () => {
      const result = parseCliArgs(['--posts', '1000']);
      expect(result.volume).toBe('custom');
      expect(result.customVolume?.posts).toBe(1000);
    });

    it('parses --collections flag with custom volume', () => {
      const result = parseCliArgs(['--collections', '50']);
      expect(result.volume).toBe('custom');
      expect(result.customVolume?.collectionItems).toBe(50);
    });

    it('parses --media flag with custom volume', () => {
      const result = parseCliArgs(['--media', '25']);
      expect(result.volume).toBe('custom');
      expect(result.customVolume?.mediaFiles).toBe(25);
    });

    it('parses --only flag for phases', () => {
      const result = parseCliArgs(['--only', 'setup,seed']);
      expect(result.phases).toEqual(['setup', 'seed']);
    });

    it('parses --no-cleanup flag', () => {
      const result = parseCliArgs(['--no-cleanup']);
      expect(result.cleanup).toBe(false);
    });

    it('parses --tenant-id flag', () => {
      const result = parseCliArgs(['--tenant-id', 'tenant_123']);
      expect(result.existingTenantId).toBe('tenant_123');
    });

    it('parses --verbose flag', () => {
      const result = parseCliArgs(['--verbose']);
      expect(result.verbose).toBe(true);
    });

    it('parses --report flag', () => {
      const result = parseCliArgs(['--report', 'json']);
      expect(result.reportFormat).toBe('json');
    });

    it('parses --timeout flag', () => {
      const result = parseCliArgs(['--timeout', '60000']);
      expect(result.timeout).toBe(60000);
    });

    it('parses --parallelism flag', () => {
      const result = parseCliArgs(['--parallelism', '10']);
      expect(result.parallelism).toBe(10);
    });

    it('parses --api-url flag', () => {
      const result = parseCliArgs(['--api-url', 'http://api.example.com']);
      expect(result.apiBaseUrl).toBe('http://api.example.com');
    });

    it('parses --admin-url flag', () => {
      const result = parseCliArgs(['--admin-url', 'http://admin.example.com']);
      expect(result.adminBaseUrl).toBe('http://admin.example.com');
    });

    it('parses multiple flags together', () => {
      const result = parseCliArgs([
        '--volume', 'stress',
        '--verbose',
        '--no-cleanup',
        '--timeout', '90000',
      ]);
      expect(result.volume).toBe('stress');
      expect(result.verbose).toBe(true);
      expect(result.cleanup).toBe(false);
      expect(result.timeout).toBe(90000);
    });

    it('handles empty args', () => {
      const result = parseCliArgs([]);
      expect(result).toEqual({});
    });
  });

  describe('mergeConfig', () => {
    it('merges overrides into base config', () => {
      const overrides = { verbose: true, timeout: 60000 };
      const result = mergeConfig(defaultConfig, overrides);

      expect(result.verbose).toBe(true);
      expect(result.timeout).toBe(60000);
      expect(result.cleanup).toBe(true); // unchanged from base
    });

    it('preserves customVolume from overrides', () => {
      const customVolume = { pages: 100, posts: 200, collectionItems: 50, mediaFiles: 10 };
      const result = mergeConfig(defaultConfig, { customVolume });

      expect(result.customVolume).toEqual(customVolume);
    });

    it('preserves phases from overrides', () => {
      const phases = ['setup', 'verify'] as const;
      const result = mergeConfig(defaultConfig, { phases: [...phases] });

      expect(result.phases).toEqual(['setup', 'verify']);
    });

    it('uses base phases when not overridden', () => {
      const result = mergeConfig(defaultConfig, { verbose: true });

      expect(result.phases).toEqual(defaultConfig.phases);
    });
  });
});
