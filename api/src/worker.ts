import 'dotenv/config';

// Placeholder for background worker
// Will be implemented in spec 011-async-job-processing

console.log('Worker starting...');
console.log('Worker ready to process jobs');

// Keep process alive
process.on('SIGTERM', () => {
  console.log('Worker shutting down...');
  process.exit(0);
});
