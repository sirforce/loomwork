/**
 * Round-trip against a real Azurite instance (docker compose service "azurite").
 * Skipped when Azurite is not reachable, so unit runs stay self-contained.
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { AzureBlobDriver } from '../../../src/shared/storage/azure.driver.js';

const CONN =
  process.env.AZURE_STORAGE_CONNECTION_STRING ??
  'DefaultEndpointsProtocol=http;AccountName=devstoreaccount1;AccountKey=Eby8vdM02xNOcqFlqUwJPLlmEtlCDXJ1OUzFT50uSRZ6IFsuFq2UVErCz4I6tq/K1SZFPTOtr/KBHBeksoGMGw==;BlobEndpoint=http://127.0.0.1:10000/devstoreaccount1;';

async function azuriteUp(): Promise<boolean> {
  try {
    const res = await fetch('http://127.0.0.1:10000/devstoreaccount1?comp=list', { signal: AbortSignal.timeout(1500) });
    return res.status > 0;
  } catch {
    return false;
  }
}

const up = await azuriteUp();

describe.skipIf(!up)('AzureBlobDriver (Azurite)', () => {
  const container = `test-${Date.now()}`;
  let driver: AzureBlobDriver;

  beforeAll(async () => {
    driver = new AzureBlobDriver({
      driver: 'azure',
      connectionString: CONN,
      container,
      publicUrl: `http://127.0.0.1:10000/devstoreaccount1/${container}`,
    });
    await driver.ensureReady();
  });

  it('stores, describes, serves publicly and deletes a file', async () => {
    const key = 'org-1/uploads/hello.txt';
    await driver.put(key, Buffer.from('hello loomwork'), 'text/plain');

    expect(await driver.head(key)).toEqual({ size: 14, contentType: 'text/plain' });

    const url = driver.publicUrl(key);
    expect(url).toBe(`http://127.0.0.1:10000/devstoreaccount1/${container}/org-1/uploads/hello.txt`);
    const res = await fetch(url);
    expect(res.status).toBe(200);
    expect(await res.text()).toBe('hello loomwork');

    await driver.delete(key);
    expect((await fetch(url)).status).toBe(404);
  });
});
