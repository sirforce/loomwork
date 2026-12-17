/**
 * Integration Test Suite
 * Entry point for all integration test modules
 */

// Configuration
export * from './config.js';

// Types
export * from './types.js';

// Report generation
export * from './report.js';

// Data generators
export * from './seeders/generators.js';

// Benchmarks
export {
  runBenchmark,
  formatBenchmarkResults,
  performanceThresholds,
  checkThresholds,
} from './benchmarks.js';

// CLI
export { main as runIntegrationTests } from './cli.js';
