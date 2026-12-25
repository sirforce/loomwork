/**
 * What the worker process must hear of besides its queues.
 *
 * The API registers these through its routes. The worker has no routes, and saves content too (a scheduled
 * publish): without this its saves would be told to nobody, and an editor that has the item open would go on
 * as if nothing had happened until its own next save was refused as stale.
 */
import { listenForContentSaves } from '../modules/presence/presence.service.js';

export function registerWorkerListeners(): void {
  // Who has an item open is told of a save. Across processes this needs the shared store (Valkey:
  // `PRESENCE_STORE=redis`, the default in production); with the in-memory store each process has its own.
  listenForContentSaves();
}
