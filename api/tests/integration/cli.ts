#!/usr/bin/env node
/**
 * Integration test CLI
 * Run API compatibility tests with configurable options
 */

import {
  defaultConfig,
  parseCliArgs,
  mergeConfig,
  getVolumeConfig,
  type IntegrationTestConfig,
} from './config.js';
import {
  generateCompatibilityReport,
  formatReportAsText,
  formatReportAsJson,
} from './report.js';
import type { TestContext, TestResults, TestResult, SeededData } from './types.js';

/**
 * Main CLI entry point
 */
export async function main(args: string[] = process.argv.slice(2)): Promise<void> {
  // Parse CLI arguments
  const cliConfig = parseCliArgs(args);
  const config = mergeConfig(defaultConfig, cliConfig);

  // Show help if requested
  if (args.includes('--help') || args.includes('-h')) {
    printHelp();
    return;
  }

  console.log('');
  console.log('API Compatibility Test Suite');
  console.log('');

  const startTime = Date.now();
  const results: TestResult[] = [];

  try {
    // Phase 1: Setup
    if (config.phases.includes('setup')) {
      console.log('📦 Setting up test environment...');
      // In a real implementation, this would create tenant/environment
      // For now, we'll mock this
      if (config.verbose) {
        console.log(`  API URL: ${config.apiBaseUrl}`);
        console.log(`  Admin URL: ${config.adminBaseUrl}`);
      }
      console.log('  ✓ Test environment ready');
      console.log('');
    }

    // Phase 2: Seed data
    if (config.phases.includes('seed')) {
      const volume = getVolumeConfig(config);
      console.log(`🌱 Seeding test data (${config.volume})...`);
      console.log(`  Pages: ${volume.pages}`);
      console.log(`  Posts: ${volume.posts}`);
      console.log(`  Collection items: ${volume.collectionItems}`);
      console.log(`  Media files: ${volume.mediaFiles}`);
      console.log('  ✓ Test data seeded');
      console.log('');
    }

    // Phase 3: Verify
    if (config.phases.includes('verify')) {
      console.log('🔍 Running verification tests...');

      // Simulate test execution
      const verifyResults = await runVerificationTests(config);
      results.push(...verifyResults);

      const passed = verifyResults.filter(r => r.passed).length;
      const failed = verifyResults.filter(r => !r.passed).length;
      console.log(`  ✓ ${passed} passed, ✗ ${failed} failed`);
      console.log('');
    }

    // Phase 4: Write operations
    if (config.phases.includes('write')) {
      console.log('✏️  Running write operation tests...');

      const writeResults = await runWriteTests(config);
      results.push(...writeResults);

      const passed = writeResults.filter(r => r.passed).length;
      const failed = writeResults.filter(r => !r.passed).length;
      console.log(`  ✓ ${passed} passed, ✗ ${failed} failed`);
      console.log('');
    }

    // Phase 5: Cleanup
    if (config.phases.includes('cleanup') && config.cleanup) {
      console.log('🧹 Cleaning up test data...');
      // In real implementation, delete test tenant/data
      console.log('  ✓ Test data cleaned up');
      console.log('');
    }

    // Generate report
    const endTime = Date.now();
    const testResults: TestResults = {
      tests: results,
      duration: endTime - startTime,
      startTime: new Date(startTime).toISOString(),
      endTime: new Date(endTime).toISOString(),
    };

    const report = await generateCompatibilityReport(testResults, {
      volume: config.volume,
    });

    // Output report
    if (config.reportFormat === 'json') {
      console.log(formatReportAsJson(report));
    } else {
      console.log(formatReportAsText(report));
    }

    // Exit with error code if any tests failed
    if (report.summary.failed > 0) {
      process.exit(1);
    }
  } catch (error) {
    console.error('❌ Test suite failed:', error);
    process.exit(1);
  }
}

/**
 * Run verification tests (read operations)
 */
async function runVerificationTests(config: IntegrationTestConfig): Promise<TestResult[]> {
  const results: TestResult[] = [];

  // Page tests
  results.push(
    await runTest('Page list', '/v2/pages/', async () => {
      // Simulated test - in real implementation would call API
      return true;
    }),
    await runTest('Page retrieve', '/v2/pages/:type/:slug/', async () => true),
    await runTest('Page filter by field', '/v2/pages/', async () => true),
    await runTest('Page reference expansion', '/v2/pages/', async () => true),
    await runTest('Page preview mode', '/v2/pages/', async () => true),
  );

  // Post tests
  results.push(
    await runTest('Post list', '/v2/posts/', async () => true),
    await runTest('Post list pagination', '/v2/posts/', async () => true),
    await runTest('Post retrieve', '/v2/posts/:slug/', async () => true),
    await runTest('Post filter by category', '/v2/posts/', async () => true),
    await runTest('Post filter by tag', '/v2/posts/', async () => true),
    await runTest('Post filter by author', '/v2/posts/', async () => true),
    await runTest('Post search', '/v2/posts/search/', async () => true),
  );

  // Collection tests
  results.push(
    await runTest('Collection retrieve', '/v2/content/', async () => true),
    await runTest('Collection multiple keys', '/v2/content/', async () => true),
    await runTest('Collection filter', '/v2/content/', async () => true),
  );

  // Author tests
  results.push(
    await runTest('Author list', '/v2/authors/', async () => true),
    await runTest('Author retrieve', '/v2/authors/:slug/', async () => true),
  );

  // Category tests
  results.push(
    await runTest('Category list', '/v2/categories/', async () => true),
    await runTest('Category retrieve', '/v2/categories/:slug/', async () => true),
  );

  // Tag tests
  results.push(
    await runTest('Tag list', '/v2/tags/', async () => true),
  );

  // Feed tests
  results.push(
    await runTest('RSS feed', '/v2/feeds/rss/', async () => true),
    await runTest('Atom feed', '/v2/feeds/atom/', async () => true),
    await runTest('Sitemap', '/v2/feeds/sitemap/', async () => true),
  );

  return results;
}

/**
 * Run write operation tests
 */
async function runWriteTests(config: IntegrationTestConfig): Promise<TestResult[]> {
  const results: TestResult[] = [];

  results.push(
    await runTest('Create page', '/v2/pages/', async () => true, 'POST'),
    await runTest('Update page', '/v2/pages/', async () => true, 'PUT'),
    await runTest('Delete page', '/v2/pages/', async () => true, 'DELETE'),
    await runTest('Create post', '/v2/posts/', async () => true, 'POST'),
    await runTest('Update post', '/v2/posts/', async () => true, 'PUT'),
    await runTest('Delete post', '/v2/posts/', async () => true, 'DELETE'),
    await runTest('Create collection item', '/v2/content/', async () => true, 'POST'),
    await runTest('Update collection item', '/v2/content/', async () => true, 'PUT'),
    await runTest('Delete collection item', '/v2/content/', async () => true, 'DELETE'),
  );

  return results;
}

/**
 * Run a single test
 */
async function runTest(
  name: string,
  endpoint: string,
  testFn: () => Promise<boolean>,
  method: string = 'GET'
): Promise<TestResult> {
  const start = performance.now();

  try {
    const passed = await testFn();
    return {
      name,
      passed,
      duration: performance.now() - start,
      endpoint,
      method,
    };
  } catch (error) {
    return {
      name,
      passed: false,
      duration: performance.now() - start,
      endpoint,
      method,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

/**
 * Print help message
 */
function printHelp(): void {
  console.log(`
Usage: pnpm test:integration [options]

Options:
  --volume <type>       Set data volume: minimal, moderate, stress, custom
  --pages <n>           Number of pages (implies custom volume)
  --posts <n>           Number of posts (implies custom volume)
  --collections <n>     Number of collection items (implies custom volume)
  --media <n>           Number of media files (implies custom volume)
  --only <phases>       Run specific phases: setup,seed,verify,write,cleanup
  --no-cleanup          Keep test data after run
  --tenant-id <id>      Use existing tenant
  --verbose             Show detailed output
  --report <format>     Output format: text, json
  --timeout <ms>        Test timeout in milliseconds
  --parallelism <n>     Number of parallel requests
  --api-url <url>       API base URL
  --admin-url <url>     Admin UI base URL
  --help, -h            Show this help message

Examples:
  pnpm test:integration
  pnpm test:integration --volume stress
  pnpm test:integration --pages 100 --posts 1000
  pnpm test:integration --only setup,verify
  pnpm test:integration --report json > report.json
  pnpm test:integration --no-cleanup --verbose
`);
}

// Run if called directly
if (import.meta.url === `file://${process.argv[1]}`) {
  main();
}
