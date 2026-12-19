// Set required environment variables BEFORE any imports that might trigger config loading
process.env.DATABASE_URL = process.env.DATABASE_URL ?? 'postgresql://cms:cms_dev_password@localhost:5480/cms_content';
process.env.NODE_ENV = 'test';

import './loopback-listen.js';
import { beforeAll, afterAll, beforeEach } from 'vitest';
import { resetEnvCache } from '../src/config/env.js';
import { resetConfigCache } from '../src/config/index.js';
import { AuditWriter, setAuditWriter } from '../src/shared/audit/writer.js';

// Unit and integration tests never write audit events to a database (spec 056); tests that
// look at them install their own writer.
setAuditWriter(new AuditWriter({ sink: { write: async () => {} } }));

// Set up test environment variables
beforeAll(async () => {
  // Additional setup that needs to run before all tests
});

afterAll(async () => {
  // Cleanup after all tests
});

beforeEach(async () => {
  // Reset config caches between tests to ensure clean state
  resetEnvCache();
  resetConfigCache();
});
