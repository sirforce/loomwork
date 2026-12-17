import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { main } from '../../integration/cli.js';

describe('Integration Test CLI', () => {
  let originalLog: typeof console.log;
  let originalError: typeof console.error;
  let originalExit: typeof process.exit;
  let logOutput: string[];
  let errorOutput: string[];

  beforeEach(() => {
    logOutput = [];
    errorOutput = [];

    originalLog = console.log;
    originalError = console.error;
    originalExit = process.exit;

    console.log = (...args: any[]) => {
      logOutput.push(args.join(' '));
    };
    console.error = (...args: any[]) => {
      errorOutput.push(args.join(' '));
    };
    // Mock process.exit to prevent test termination
    process.exit = vi.fn() as any;
  });

  afterEach(() => {
    console.log = originalLog;
    console.error = originalError;
    process.exit = originalExit;
  });

  describe('help', () => {
    it('prints help with --help flag', async () => {
      await main(['--help']);

      const output = logOutput.join('\n');
      expect(output).toContain('Usage:');
      expect(output).toContain('--volume');
      expect(output).toContain('--pages');
      expect(output).toContain('--verbose');
    });

    it('prints help with -h flag', async () => {
      await main(['-h']);

      const output = logOutput.join('\n');
      expect(output).toContain('Usage:');
    });

    it('includes example commands', async () => {
      await main(['--help']);

      const output = logOutput.join('\n');
      expect(output).toContain('Examples:');
      expect(output).toContain('pnpm test:integration');
    });
  });

  describe('default run', () => {
    it('prints header', async () => {
      await main([]);

      const output = logOutput.join('\n');
      expect(output).toContain('API Compatibility Test Suite');
    });

    it('shows setup phase', async () => {
      await main([]);

      const output = logOutput.join('\n');
      expect(output).toContain('Setting up test environment');
    });

    it('shows seed phase', async () => {
      await main([]);

      const output = logOutput.join('\n');
      expect(output).toContain('Seeding test data');
    });

    it('shows verify phase', async () => {
      await main([]);

      const output = logOutput.join('\n');
      expect(output).toContain('Running verification tests');
    });

    it('shows write phase', async () => {
      await main([]);

      const output = logOutput.join('\n');
      expect(output).toContain('Running write operation tests');
    });

    it('shows cleanup phase', async () => {
      await main([]);

      const output = logOutput.join('\n');
      expect(output).toContain('Cleaning up test data');
    });

    it('generates report', async () => {
      await main([]);

      const output = logOutput.join('\n');
      expect(output).toContain('API COMPATIBILITY REPORT');
    });
  });

  describe('volume flag', () => {
    it('uses minimal volume', async () => {
      await main(['--volume', 'minimal']);

      const output = logOutput.join('\n');
      expect(output).toContain('Pages: 10');
      expect(output).toContain('Posts: 30');
    });

    it('uses stress volume', async () => {
      await main(['--volume', 'stress']);

      const output = logOutput.join('\n');
      expect(output).toContain('Pages: 200');
      expect(output).toContain('Posts: 4500');
    });

    it('shows volume in report', async () => {
      await main(['--volume', 'minimal']);

      const output = logOutput.join('\n');
      expect(output).toContain('minimal');
    });
  });

  describe('custom volume', () => {
    it('accepts custom page count', async () => {
      await main(['--pages', '100']);

      const output = logOutput.join('\n');
      expect(output).toContain('Pages: 100');
    });

    it('accepts custom post count', async () => {
      await main(['--posts', '500']);

      const output = logOutput.join('\n');
      expect(output).toContain('Posts: 500');
    });

    it('accepts multiple custom values', async () => {
      await main(['--pages', '100', '--posts', '500', '--collections', '75']);

      const output = logOutput.join('\n');
      expect(output).toContain('Pages: 100');
      expect(output).toContain('Posts: 500');
      expect(output).toContain('Collection items: 75');
    });
  });

  describe('--only flag', () => {
    it('runs only specified phases', async () => {
      await main(['--only', 'setup,verify']);

      const output = logOutput.join('\n');
      expect(output).toContain('Setting up test environment');
      expect(output).toContain('Running verification tests');
      expect(output).not.toContain('Seeding test data');
      expect(output).not.toContain('Running write operation tests');
    });

    it('can run only seed phase', async () => {
      await main(['--only', 'seed']);

      const output = logOutput.join('\n');
      expect(output).toContain('Seeding test data');
      expect(output).not.toContain('Setting up test environment');
    });
  });

  describe('--no-cleanup flag', () => {
    it('skips cleanup when specified', async () => {
      await main(['--no-cleanup']);

      const output = logOutput.join('\n');
      expect(output).not.toContain('Cleaning up test data');
    });
  });

  describe('--verbose flag', () => {
    it('shows additional details', async () => {
      await main(['--verbose']);

      const output = logOutput.join('\n');
      expect(output).toContain('API URL:');
      expect(output).toContain('Admin URL:');
    });
  });

  describe('--report flag', () => {
    it('outputs JSON when specified', async () => {
      await main(['--report', 'json']);

      const output = logOutput.join('\n');
      // Should contain JSON structure
      expect(output).toContain('"timestamp"');
      expect(output).toContain('"summary"');
    });

    it('outputs text by default', async () => {
      await main([]);

      const output = logOutput.join('\n');
      expect(output).toContain('API COMPATIBILITY REPORT');
      expect(output).toContain('=====');
    });
  });

  describe('test results', () => {
    it('shows passed and failed counts', async () => {
      await main([]);

      const output = logOutput.join('\n');
      expect(output).toMatch(/\d+ passed/);
    });

    it('includes endpoint section in report', async () => {
      await main([]);

      const output = logOutput.join('\n');
      expect(output).toContain('ENDPOINTS');
      expect(output).toContain('/v2/pages/');
      expect(output).toContain('/v2/posts/');
    });

    it('shows pass rate', async () => {
      await main([]);

      const output = logOutput.join('\n');
      expect(output).toContain('Pass Rate:');
    });
  });
});
