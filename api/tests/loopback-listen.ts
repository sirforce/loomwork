/**
 * Keep the servers under test off ports that another program on this machine is listening on.
 *
 * supertest starts the server under test with `listen(0)` (any free port, on every address) and then calls
 * 127.0.0.1 on that port. On macOS another program may already be listening on that very port on 127.0.0.1
 * (desktop apps do, in the same port range), and the bind on every address still succeeds. The test's request
 * then goes to the other program, which answers 404 or 501: a test fails for a reason that has nothing to do
 * with it, a different test each run.
 *
 * supertest reads the port straight after `listen`, so the bind has to stay synchronous, which rules out
 * binding to 127.0.0.1 by name. Instead: the ports with a listener are read once, when the test file starts, and
 * a `listen(0)` is given the next port of this worker's own slice that is not among them, and the one after it
 * when that port turns out to be taken all the same. Where the ports cannot be read (no `lsof`), nothing changes.
 */
import { execFileSync } from 'node:child_process';
import { Server } from 'node:http';

// The system's own range for "any port", cut into slices: test files that run side by side (one worker each)
// take ports from different slices, so they cannot hand each other's port out.
const RANGE_FIRST = 49152;
const SLICES = 32;
const SLICE_SIZE = 512;
const slice = (Number(process.env.VITEST_POOL_ID) || 0) % SLICES;
const FIRST = RANGE_FIRST + slice * SLICE_SIZE;
let next = Math.floor(Math.random() * SLICE_SIZE);

function listeningPorts(): Set<number> | null {
  try {
    const out = execFileSync('lsof', ['-nP', '-iTCP', '-sTCP:LISTEN', '-Fn'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 5000 });
    const ports = new Set<number>();
    for (const line of out.split('\n')) {
      const match = /:(\d+)$/.exec(line);
      if (line.startsWith('n') && match) ports.add(Number(match[1]));
    }
    return ports;
  } catch {
    return null;
  }
}

const marked = Server.prototype as unknown as { avoidsBusyPorts?: boolean };
if (!marked.avoidsBusyPorts) {
  marked.avoidsBusyPorts = true;
  const busy = listeningPorts();
  const listen = Server.prototype.listen as (...args: unknown[]) => Server;
  Server.prototype.listen = function (this: Server, ...args: unknown[]): Server {
    // listen(0) and listen(0, callback): any port, no host
    if (busy && args[0] === 0 && (args.length === 1 || typeof args[1] === 'function')) {
      if (typeof args[1] === 'function') this.once('listening', args[1] as () => void);
      for (let tries = 0; tries < SLICE_SIZE; tries++) {
        const port = FIRST + (next++ % SLICE_SIZE);
        if (busy.has(port)) continue;
        // A port can be taken although nothing was listening on it when this file started (a server of the
        // run before, not quite gone). The bind then fails at once and the error arrives a moment later: it
        // is taken here, and the next port is tried.
        const taken = (error: NodeJS.ErrnoException) => {
          if (error.code !== 'EADDRINUSE') throw error;
        };
        this.once('error', taken);
        listen.call(this, port);
        if (this.address()) {
          this.removeListener('error', taken);
          return this;
        }
        busy.add(port);
      }
    }
    return listen.apply(this, args);
  } as typeof Server.prototype.listen;
}
