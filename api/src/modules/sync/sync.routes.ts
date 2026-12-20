/**
 * Copy and sync between environments (spec 078). Registered under /v2/admin.
 *
 * Every route needs a write key. A person named by the Admin UI needs Editor or above; what an Editor may do is
 * narrowed in the service (one page, post or item, arriving as a draft). A bare write key is an Admin of its
 * environment, as everywhere.
 */
import type { FastifyInstance } from 'fastify';
import { adminAuth } from '../../shared/middleware/admin-auth.js';
import { actorWith, parsed } from '../../shared/actor/route.js';
import { importBodyLimit } from '../transfer/transfer.routes.js';
import { rememberTenant } from '../transfer/tenant-link.js';
import type { SyncManifest } from './manifest.js';
import { auditOf, buildPackage, compare, manifest, manifestSchema, packageRequestSchema, recordSchema, recordSent, run, runSchema } from './sync.service.js';
import { z } from 'zod';

const tags = ['Copy and sync'];
const security = [{ bearerAuth: [] }];
const anyObject = { type: 'object', additionalProperties: true } as const;
const compareSchema = z.object({ manifest: manifestSchema });

export function syncRoutes(fastify: FastifyInstance): Promise<void> {
  const auth = adminAuth();
  // The Admin UI vouches for the environment's tenant on these routes; siblings are told apart by it
  const preHandler = Array.isArray(auth) ? [...auth, rememberTenant] : [auth, rememberTenant];
  const bodyLimit = importBodyLimit();
  const org = (request: { organization?: { id: string } }) => request.organization!.id;

  fastify.get('/sync/manifest/', {
    preHandler,
    schema: { tags, security, summary: 'What this environment holds, as names and checksums', description: 'Editor role. Every page, post, collection item, file, form, type, collection, author, redirect, banner and the theme, each with a key that is the same in every environment it was copied to and a checksum that is the same when the content is. No field values. Hand it to the `compare` route of another environment of the same tenant.' },
  }, async (request) => {
    actorWith(request, 'EDITOR', 'comparing environments');
    return { data: await manifest(org(request)) };
  });

  fastify.post('/sync/compare/', {
    preHandler, bodyLimit,
    schema: { tags, security, summary: "Compare another environment's manifest with this one", description: 'Editor role. Changes nothing. For each thing: `only_source`, `only_target`, `same`, `pending` (the source\'s text waits here as a draft), `source_changed`, `target_changed`, `conflict` (changed on both sides since the last sync) or `different`, with the names of the parts that differ, never their values.', body: anyObject },
  }, async (request) => {
    actorWith(request, 'EDITOR', 'comparing environments');
    return { data: await compare(org(request), parsed(compareSchema, request.body).manifest as SyncManifest) };
  });

  fastify.post('/sync/package/', {
    preHandler, bodyLimit,
    schema: { tags, security, summary: 'The chosen things of this environment, ready for another one', description: 'Editor role for one page, post or collection item; Admin for more. `items` are keys from the manifest; `have` are the keys the target already has, so that what a chosen thing refers to comes along only when the target lacks it. The answer (`package` and `sync`) goes to the target\'s `run` route as it is. Files are named, not included: the target reads them itself.', body: anyObject },
  }, async (request) => {
    const actor = actorWith(request, 'EDITOR', 'copying content to another environment');
    const body = parsed(packageRequestSchema, request.body);
    const data = await buildPackage(org(request), body, actor);
    request.auditContext = { ...request.auditContext, metadata: { items: body.items.length, came_along: data.sync.added.length } };
    return { data };
  });

  fastify.post('/sync/run/', {
    preHandler, bodyLimit,
    schema: { tags, security, summary: 'Preview or apply a copy or sync into this environment', description: 'Editor role for one page, post or collection item arriving as a draft; Admin for everything else. Send what the source\'s `package` route answered. `dry_run: true` changes nothing and answers with what would happen, including price changes, variants and products with orders. Anything else needs `confirm` with this environment\'s slug. `arrive`: `draft` (default) or `keep`. `remove` and `replace_all` need the source\'s `manifest`. Things changed here since the last sync need a choice in `resolutions`, or the answer is 409 `SYNC_CONFLICTS`. Stock here is never changed. A backup of this environment is made first. Send the answer\'s `record` to the source\'s `record` route.', body: anyObject },
  }, async (request) => {
    const actor = actorWith(request, 'EDITOR', 'copying content into this environment');
    const report = await run(org(request), parsed(runSchema, request.body), actor);
    request.auditContext = { ...request.auditContext, metadata: { ...auditOf(report), ...(report.dry_run && { dry_run: true }) } };
    return { data: report };
  });

  fastify.post('/sync/record/', {
    preHandler, bodyLimit,
    schema: { tags, security, summary: "Keep this environment's side of the record of a sync", description: 'Editor role. Send the `record` that the target\'s `run` answered. Stores checksums (so the next comparison can tell which side changed) and writes this side\'s audit entry. No content.', body: anyObject },
  }, async (request) => {
    actorWith(request, 'EDITOR', 'recording a sync');
    const body = parsed(recordSchema, request.body);
    request.auditContext = { ...request.auditContext, metadata: { target: body.peer.slug, arrive: body.arrive, ...body.counts } };
    return { data: await recordSent(org(request), body) };
  });
  return Promise.resolve();
}
