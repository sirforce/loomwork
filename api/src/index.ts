import { config } from 'dotenv';

// Load environment variables from .env.local or .env
config({ path: '.env.local' });
config({ path: '.env' });
import { buildApp } from './app.js';
import { getConfig } from './config/index.js';
import { startInlineSweep } from './modules/forms/runner.js';
import { getAuditWriter } from './shared/audit/writer.js';
import { initCodeHooks } from './shared/hooks/index.js';

async function main(): Promise<void> {
  const config = getConfig();
  // Spec 067: a hook module that is listed and cannot be loaded stops startup (a gate must not silently vanish)
  let hooks;
  try {
    hooks = await initCodeHooks();
  } catch (error) {
    console.error(`The API did not start: ${error instanceof Error ? error.message : 'a hook module could not be loaded'}`);
    process.exit(1);
  }
  if (hooks.length) console.log(`Hooks loaded: ${hooks.map((h) => `${h.name} (${h.kind})`).join(', ')}`);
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

// main() handles its own failures and exits
void main();
