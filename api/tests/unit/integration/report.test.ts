import { describe, it, expect } from 'vitest';
import {
  groupTestsByEndpoint,
  extractIssues,
  formatReportAsText,
  formatReportAsJson,
  percentile,
  calculateStats,
} from '../../integration/report.js';
import type { TestResult, CompatibilityReport } from '../../integration/types.js';

describe('Report Generator', () => {
  describe('groupTestsByEndpoint', () => {
    it('groups tests by endpoint', () => {
      const tests: TestResult[] = [
        { name: 'test1', passed: true, duration: 10, endpoint: '/v2/pages/' },
        { name: 'test2', passed: true, duration: 15, endpoint: '/v2/pages/' },
        { name: 'test3', passed: true, duration: 20, endpoint: '/v2/posts/' },
      ];

      const grouped = groupTestsByEndpoint(tests);

      expect(grouped).toHaveLength(2);
      expect(grouped.find(g => g.endpoint === '/v2/pages/')?.tests).toHaveLength(2);
      expect(grouped.find(g => g.endpoint === '/v2/posts/')?.tests).toHaveLength(1);
    });

    it('marks endpoint as compatible when all tests pass', () => {
      const tests: TestResult[] = [
        { name: 'test1', passed: true, duration: 10, endpoint: '/v2/pages/' },
        { name: 'test2', passed: true, duration: 15, endpoint: '/v2/pages/' },
      ];

      const grouped = groupTestsByEndpoint(tests);

      expect(grouped[0].compatible).toBe(true);
    });

    it('marks endpoint as incompatible when any test fails', () => {
      const tests: TestResult[] = [
        { name: 'test1', passed: true, duration: 10, endpoint: '/v2/pages/' },
        { name: 'test2', passed: false, duration: 15, endpoint: '/v2/pages/', error: 'Failed' },
      ];

      const grouped = groupTestsByEndpoint(tests);

      expect(grouped[0].compatible).toBe(false);
      expect(grouped[0].notes).toContain('1 tests failed');
    });

    it('groups tests without endpoint as general', () => {
      const tests: TestResult[] = [
        { name: 'test1', passed: true, duration: 10 },
        { name: 'test2', passed: true, duration: 15 },
      ];

      const grouped = groupTestsByEndpoint(tests);

      expect(grouped[0].endpoint).toBe('general');
    });

    it('sorts endpoints alphabetically', () => {
      const tests: TestResult[] = [
        { name: 'test1', passed: true, duration: 10, endpoint: '/v2/posts/' },
        { name: 'test2', passed: true, duration: 15, endpoint: '/v2/authors/' },
        { name: 'test3', passed: true, duration: 20, endpoint: '/v2/pages/' },
      ];

      const grouped = groupTestsByEndpoint(tests);

      expect(grouped[0].endpoint).toBe('/v2/authors/');
      expect(grouped[1].endpoint).toBe('/v2/pages/');
      expect(grouped[2].endpoint).toBe('/v2/posts/');
    });
  });

  describe('extractIssues', () => {
    it('extracts issues from failed tests', () => {
      const tests: TestResult[] = [
        { name: 'test1', passed: true, duration: 10 },
        { name: 'test2', passed: false, duration: 15, endpoint: '/v2/pages/', error: 'Response mismatch' },
        { name: 'test3', passed: false, duration: 20, endpoint: '/v2/posts/', error: 'Timeout' },
      ];

      const issues = extractIssues(tests);

      expect(issues).toHaveLength(2);
      expect(issues[0].severity).toBe('error');
      expect(issues[0].endpoint).toBe('/v2/pages/');
      expect(issues[0].description).toBe('Response mismatch');
    });

    it('ignores passed tests', () => {
      const tests: TestResult[] = [
        { name: 'test1', passed: true, duration: 10 },
        { name: 'test2', passed: true, duration: 15 },
      ];

      const issues = extractIssues(tests);

      expect(issues).toHaveLength(0);
    });

    it('ignores skipped tests', () => {
      const tests: TestResult[] = [
        { name: 'test1', passed: false, skipped: true, duration: 0 },
      ];

      const issues = extractIssues(tests);

      expect(issues).toHaveLength(0);
    });

    it('uses test name when error message is missing', () => {
      const tests: TestResult[] = [
        { name: 'test-without-error', passed: false, duration: 10 },
      ];

      const issues = extractIssues(tests);

      expect(issues[0].description).toContain('test-without-error');
    });
  });

  describe('formatReportAsText', () => {
    const sampleReport: CompatibilityReport = {
      timestamp: '2024-01-15T10:30:00.000Z',
      apiVersion: '2.0.0',
      testVolume: 'minimal',
      duration: 5000,
      summary: {
        total: 100,
        passed: 95,
        failed: 3,
        skipped: 2,
      },
      endpoints: [
        {
          endpoint: '/v2/pages/',
          method: 'GET',
          compatible: true,
          tests: [
            { name: 'test1', passed: true, duration: 10 },
            { name: 'test2', passed: true, duration: 15 },
          ],
        },
      ],
      issues: [
        {
          severity: 'error',
          endpoint: '/v2/posts/',
          description: 'Response structure mismatch',
        },
      ],
    };

    it('includes report header', () => {
      const text = formatReportAsText(sampleReport);

      expect(text).toContain('API COMPATIBILITY REPORT');
    });

    it('includes timestamp', () => {
      const text = formatReportAsText(sampleReport);

      expect(text).toContain('2024-01-15T10:30:00.000Z');
    });

    it('includes version info', () => {
      const text = formatReportAsText(sampleReport);

      expect(text).toContain('API Version:');
      expect(text).toContain('2.0.0');
    });

    it('includes summary section', () => {
      const text = formatReportAsText(sampleReport);

      expect(text).toContain('SUMMARY');
      expect(text).toContain('Total Tests:     100');
      expect(text).toContain('Passed:          95');
      expect(text).toContain('Failed:          3');
    });

    it('includes pass rate', () => {
      const text = formatReportAsText(sampleReport);

      expect(text).toContain('Pass Rate:       95.0%');
    });

    it('includes endpoints section', () => {
      const text = formatReportAsText(sampleReport);

      expect(text).toContain('ENDPOINTS');
      expect(text).toContain('/v2/pages/');
    });

    it('includes issues section when there are issues', () => {
      const text = formatReportAsText(sampleReport);

      expect(text).toContain('ISSUES');
      expect(text).toContain('Response structure mismatch');
    });

    it('shows compatible endpoint with checkmark', () => {
      const text = formatReportAsText(sampleReport);

      expect(text).toContain('✓ GET');
    });

    it('formats duration in seconds', () => {
      const text = formatReportAsText(sampleReport);

      expect(text).toContain('5.0s');
    });

    it('formats duration in minutes for long tests', () => {
      const report = { ...sampleReport, duration: 125000 };
      const text = formatReportAsText(report);

      expect(text).toContain('2m 5s');
    });
  });

  describe('formatReportAsJson', () => {
    it('returns valid JSON', () => {
      const report: CompatibilityReport = {
        timestamp: '2024-01-15T10:30:00.000Z',
        apiVersion: '2.0.0',
        testVolume: 'minimal',
        duration: 5000,
        summary: { total: 10, passed: 10, failed: 0, skipped: 0 },
        endpoints: [],
        issues: [],
      };

      const json = formatReportAsJson(report);
      const parsed = JSON.parse(json);

      expect(parsed.timestamp).toBe('2024-01-15T10:30:00.000Z');
      expect(parsed.summary.total).toBe(10);
    });

    it('formats with indentation', () => {
      const report: CompatibilityReport = {
        timestamp: '2024-01-15T10:30:00.000Z',
        apiVersion: '2.0.0',
        testVolume: 'minimal',
        duration: 5000,
        summary: { total: 10, passed: 10, failed: 0, skipped: 0 },
        endpoints: [],
        issues: [],
      };

      const json = formatReportAsJson(report);

      expect(json).toContain('\n');
      expect(json).toContain('  ');
    });
  });

  describe('percentile', () => {
    it('calculates p50 (median)', () => {
      const values = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

      expect(percentile(values, 50)).toBe(5);
    });

    it('calculates p95', () => {
      const values = Array.from({ length: 100 }, (_, i) => i + 1);

      expect(percentile(values, 95)).toBe(95);
    });

    it('calculates p99', () => {
      const values = Array.from({ length: 100 }, (_, i) => i + 1);

      expect(percentile(values, 99)).toBe(99);
    });

    it('returns 0 for empty array', () => {
      expect(percentile([], 50)).toBe(0);
    });

    it('handles single value', () => {
      expect(percentile([42], 50)).toBe(42);
      expect(percentile([42], 95)).toBe(42);
    });

    it('handles unsorted input', () => {
      const values = [5, 2, 8, 1, 9, 3, 7, 4, 6, 10];

      expect(percentile(values, 50)).toBe(5);
    });
  });

  describe('calculateStats', () => {
    it('calculates all statistics', () => {
      const values = [10, 20, 30, 40, 50, 60, 70, 80, 90, 100];
      const stats = calculateStats(values);

      expect(stats.min).toBe(10);
      expect(stats.max).toBe(100);
      expect(stats.mean).toBe(55);
      expect(stats.median).toBe(60);
    });

    it('returns zeros for empty array', () => {
      const stats = calculateStats([]);

      expect(stats.min).toBe(0);
      expect(stats.max).toBe(0);
      expect(stats.mean).toBe(0);
      expect(stats.median).toBe(0);
      expect(stats.p95).toBe(0);
      expect(stats.p99).toBe(0);
    });

    it('handles single value', () => {
      const stats = calculateStats([42]);

      expect(stats.min).toBe(42);
      expect(stats.max).toBe(42);
      expect(stats.mean).toBe(42);
      expect(stats.median).toBe(42);
    });

    it('calculates p95 and p99', () => {
      const values = Array.from({ length: 100 }, (_, i) => i + 1);
      const stats = calculateStats(values);

      expect(stats.p95).toBe(95);
      expect(stats.p99).toBe(99);
    });
  });
});
