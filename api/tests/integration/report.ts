/**
 * Compatibility report generator
 * Generates comprehensive reports about API compatibility with client SDKs
 */

import type {
  TestResult,
  TestResults,
  EndpointReport,
  Issue,
  CompatibilityReport,
} from './types.js';

/**
 * Generate a comprehensive compatibility report from test results
 */
export async function generateCompatibilityReport(
  results: TestResults,
  config: { volume: string; apiVersion?: string }
): Promise<CompatibilityReport> {
  return {
    timestamp: new Date().toISOString(),
    apiVersion: config.apiVersion || '2.0.0',
    testVolume: config.volume,
    duration: results.duration,
    summary: {
      total: results.tests.length,
      passed: results.tests.filter(t => t.passed).length,
      failed: results.tests.filter(t => !t.passed).length,
      skipped: results.tests.filter(t => t.skipped).length,
    },
    endpoints: groupTestsByEndpoint(results.tests),
    issues: extractIssues(results.tests),
  };
}

/**
 * Group test results by endpoint
 */
export function groupTestsByEndpoint(tests: TestResult[]): EndpointReport[] {
  const endpointMap = new Map<string, TestResult[]>();

  for (const test of tests) {
    const endpoint = test.endpoint || 'general';
    const existing = endpointMap.get(endpoint) || [];
    existing.push(test);
    endpointMap.set(endpoint, existing);
  }

  const reports: EndpointReport[] = [];

  for (const [endpoint, endpointTests] of endpointMap) {
    const allPassed = endpointTests.every(t => t.passed || t.skipped);
    const method = endpointTests[0]?.method || 'GET';

    reports.push({
      endpoint,
      method,
      compatible: allPassed,
      tests: endpointTests,
      notes: allPassed ? undefined : `${endpointTests.filter(t => !t.passed).length} tests failed`,
    });
  }

  return reports.sort((a, b) => a.endpoint.localeCompare(b.endpoint));
}

/**
 * Extract issues from failed tests
 */
export function extractIssues(tests: TestResult[]): Issue[] {
  const issues: Issue[] = [];

  for (const test of tests) {
    if (!test.passed && !test.skipped) {
      issues.push({
        severity: 'error',
        endpoint: test.endpoint || 'unknown',
        description: test.error || `Test "${test.name}" failed`,
      });
    }
  }

  return issues;
}

/**
 * Format report as text for console output
 */
export function formatReportAsText(report: CompatibilityReport): string {
  const lines: string[] = [];

  lines.push('');
  lines.push('='.repeat(60));
  lines.push('  API COMPATIBILITY REPORT');
  lines.push('='.repeat(60));
  lines.push('');
  lines.push(`Timestamp:       ${report.timestamp}`);
  lines.push(`API Version:     ${report.apiVersion}`);
  lines.push(`Test Volume:     ${report.testVolume}`);
  lines.push(`Duration:        ${formatDuration(report.duration)}`);
  lines.push('');
  lines.push('-'.repeat(60));
  lines.push('  SUMMARY');
  lines.push('-'.repeat(60));
  lines.push('');
  lines.push(`Total Tests:     ${report.summary.total}`);
  lines.push(`Passed:          ${report.summary.passed} ✓`);
  lines.push(`Failed:          ${report.summary.failed} ✗`);
  lines.push(`Skipped:         ${report.summary.skipped} ○`);
  lines.push('');

  const passRate = ((report.summary.passed / report.summary.total) * 100).toFixed(1);
  lines.push(`Pass Rate:       ${passRate}%`);
  lines.push('');

  lines.push('-'.repeat(60));
  lines.push('  ENDPOINTS');
  lines.push('-'.repeat(60));
  lines.push('');

  for (const endpoint of report.endpoints) {
    const status = endpoint.compatible ? '✓' : '✗';
    const passed = endpoint.tests.filter(t => t.passed).length;
    const total = endpoint.tests.length;
    lines.push(`${status} ${endpoint.method.padEnd(6)} ${endpoint.endpoint.padEnd(35)} ${passed}/${total}`);
  }

  if (report.issues.length > 0) {
    lines.push('');
    lines.push('-'.repeat(60));
    lines.push('  ISSUES');
    lines.push('-'.repeat(60));
    lines.push('');

    for (const issue of report.issues) {
      const icon = issue.severity === 'error' ? '✗' : issue.severity === 'warning' ? '⚠' : 'ℹ';
      lines.push(`${icon} [${issue.endpoint}] ${issue.description}`);
    }
  }

  lines.push('');
  lines.push('='.repeat(60));
  lines.push('');

  return lines.join('\n');
}

/**
 * Format report as JSON
 */
export function formatReportAsJson(report: CompatibilityReport): string {
  return JSON.stringify(report, null, 2);
}

/**
 * Format duration in human-readable format
 */
function formatDuration(ms: number): string {
  if (ms < 1000) {
    return `${ms}ms`;
  }
  if (ms < 60000) {
    return `${(ms / 1000).toFixed(1)}s`;
  }
  const minutes = Math.floor(ms / 60000);
  const seconds = ((ms % 60000) / 1000).toFixed(0);
  return `${minutes}m ${seconds}s`;
}

/**
 * Calculate percentile from array of numbers
 */
export function percentile(values: number[], p: number): number {
  if (values.length === 0) return 0;

  const sorted = [...values].sort((a, b) => a - b);
  const index = Math.ceil((p / 100) * sorted.length) - 1;
  return sorted[Math.max(0, index)];
}

/**
 * Calculate statistics from performance measurements
 */
export function calculateStats(values: number[]): {
  min: number;
  max: number;
  mean: number;
  median: number;
  p95: number;
  p99: number;
} {
  if (values.length === 0) {
    return { min: 0, max: 0, mean: 0, median: 0, p95: 0, p99: 0 };
  }

  const sorted = [...values].sort((a, b) => a - b);
  const sum = sorted.reduce((a, b) => a + b, 0);

  return {
    min: sorted[0],
    max: sorted[sorted.length - 1],
    mean: sum / sorted.length,
    median: sorted[Math.floor(sorted.length / 2)],
    p95: percentile(sorted, 95),
    p99: percentile(sorted, 99),
  };
}
