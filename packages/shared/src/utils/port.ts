import { createServer } from 'net';

/**
 * Check if a port is available
 */
export async function isPortAvailable(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const server = createServer();
    server.once('error', () => resolve(false));
    server.once('listening', () => {
      server.close();
      resolve(true);
    });
    server.listen(port);
  });
}

/**
 * Find an available port starting from the given port
 * @param startPort - The port to start searching from
 * @param maxAttempts - Maximum number of ports to try (default: 100)
 */
export async function findAvailablePort(
  startPort: number,
  maxAttempts: number = 100
): Promise<number> {
  let port = startPort;
  while (!(await isPortAvailable(port))) {
    port++;
    if (port > startPort + maxAttempts) {
      throw new Error(
        `No available port found in range ${startPort}-${port - 1}`
      );
    }
  }
  return port;
}
