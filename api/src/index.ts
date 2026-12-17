import { config } from 'dotenv';

// Load environment variables from .env.local or .env
config({ path: '.env.local' });
config({ path: '.env' });
import { buildApp } from './app.js';
import { getConfig } from './config/index.js';
import { startInlineSweep } from './modules/forms/runner.js';
import { getAuditWriter } from './shared/audit/writer.js';

async function main(): Promise<void> {
  const config = getConfig();
  const app = await buildApp();

  try {
    await app.listen({
      port: config.server.port,
      host: config.server.host,
    });

    console.log(`Server listening on http://${config.server.host}:${config.server.port}`);
    // Forms (spec 053): without the queue, resume delayed pipelines and send review reminders from here
    startInlineSweep();
    console.log(`API Documentation: http://localhost:${config.server.port}/docs`);
  } catch (err) {
    app.log.error(err);
    process.exit(1);
  }
}

// Graceful shutdown
const signals: NodeJS.Signals[] = ['SIGINT', 'SIGTERM'];
signals.forEach((signal) => {
  process.on(signal, async () => {
    console.log(`\nReceived ${signal}, shutting down gracefully...`);
    await getAuditWriter().flush(); // Spec 056: write buffered audit events
    process.exit(0);
  });
});

main();
