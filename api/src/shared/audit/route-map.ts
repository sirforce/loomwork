/**
 * Route table for automatic audit events (spec 056): method + route pattern →
 * action and resource. Every mutating route under /v2/ (and the public preview
 * pages) must have an entry; a test fails when one is missing. A route that is
 * somehow not listed is still recorded, with the generic action `api.<method>`.
 */

export interface AuditRouteSpec {
  action: string;
  /** Fixed resource type, e.g. "page" */
  resourceType?: string;
  /** Take the resource type from this route parameter instead */
  resourceTypeParam?: string;
  /** Route parameter(s) holding the resource id; several are joined with "/" */
  resourceIdParam?: string | string[];
  /** Path holds a credential (preview token, key hash): record the route pattern, not the URL */
  sensitivePath?: boolean;
  /**
   * Mapped but not recorded on success: the route is a POST that only reads (say why). Denials are
   * still recorded. Keeps the "every mutating route is mapped" check meaningful.
   */
  skip?: string;
}

const r = (
  action: string,
  resourceType?: string,
  resourceIdParam?: string | string[],
  extra: Partial<AuditRouteSpec> = {}
): AuditRouteSpec => ({ action, ...(resourceType && { resourceType }), ...(resourceIdParam && { resourceIdParam }), ...extra });

export const AUDIT_ROUTES: Record<string, AuditRouteSpec> = {
  // Content: pages, posts, collection items
  'POST /v2/pages': r('content.page.created', 'page'),
  'PUT /v2/pages/:pageType/:slug/': r('content.page.replaced', 'page', ['pageType', 'slug']),
  'PATCH /v2/pages/:pageType/:slug/': r('content.page.updated', 'page', ['pageType', 'slug']),
  'DELETE /v2/pages/:pageType/:slug/': r('content.page.deleted', 'page', ['pageType', 'slug']),
  'POST /v2/posts': r('content.post.created', 'post'),
  'PATCH /v2/posts/:slug/': r('content.post.updated', 'post', 'slug'),
  'DELETE /v2/posts/:slug/': r('content.post.deleted', 'post', 'slug'),
  'POST /v2/content': r('content.collection_item.created', 'collection_item'),
  'PUT /v2/content/:collectionKey/:itemId/': r('content.collection_item.replaced', 'collection_item', ['collectionKey', 'itemId']),
  'PATCH /v2/content/:collectionKey/:itemId/': r('content.collection_item.updated', 'collection_item', ['collectionKey', 'itemId']),
  'DELETE /v2/content/:collectionKey/:itemId/': r('content.collection_item.deleted', 'collection_item', ['collectionKey', 'itemId']),

  // Versions, scheduling, workflow, preview links
  'POST /v2/content/:contentType/:contentId/versions/:versionNumber/restore/': r('content.version.restored', undefined, 'contentId', { resourceTypeParam: 'contentType' }),
  'POST /v2/content/:contentType/:contentId/schedule/': r('content.schedule.created', undefined, 'contentId', { resourceTypeParam: 'contentType' }),
  'DELETE /v2/content/:contentType/:contentId/schedule/': r('content.schedule.cancelled', undefined, 'contentId', { resourceTypeParam: 'contentType' }),

  // Media
  'POST /v2/media': r('media.uploaded', 'media'),
  'DELETE /v2/media/:id/': r('media.deleted', 'media', 'id'),
  'PATCH /v2/media/:id/': r('media.updated', 'media', 'id'),

  // Workflow (specs 015, 051)
  'POST /v2/workflows': r('workflow.definition.created', 'workflow'),
  'PATCH /v2/workflows/:workflowId/': r('workflow.definition.updated', 'workflow', 'workflowId'),
  'DELETE /v2/workflows/:workflowId/': r('workflow.definition.deleted', 'workflow', 'workflowId'),
  // Spec 071: review notes. The note's id is the resource; never its text
  'POST /v2/content/:contentType/:contentId/notes/': r('content.note.created', 'content_note'),
  'PATCH /v2/content/:contentType/:contentId/notes/:noteId/': r('content.note.updated', 'content_note', 'noteId'),
  'POST /v2/content/:contentType/:contentId/notes/:noteId/resolve/': r('content.note.resolved', 'content_note', 'noteId'),
  'POST /v2/content/:contentType/:contentId/notes/:noteId/reopen/': r('content.note.reopened', 'content_note', 'noteId'),
  'DELETE /v2/content/:contentType/:contentId/notes/:noteId/': r('content.note.deleted', 'content_note', 'noteId'),
  'POST /v2/content/:contentType/:contentId/notes/:noteId/replies/': r('content.note.reply_created', 'content_note', 'noteId'),
  'PATCH /v2/content/:contentType/:contentId/notes/:noteId/replies/:replyId/': r('content.note.reply_updated', 'content_note', 'noteId'),
  'DELETE /v2/content/:contentType/:contentId/notes/:noteId/replies/:replyId/': r('content.note.reply_deleted', 'content_note', 'noteId'),
  'POST /v2/content/:contentType/:contentId/workflow/start/': r('workflow.started', undefined, 'contentId', { resourceTypeParam: 'contentType' }),
  'POST /v2/content/:contentType/:contentId/workflow/action/': r('workflow.action_taken', undefined, 'contentId', { resourceTypeParam: 'contentType' }),
  'POST /v2/content/:contentType/:contentId/workflow/reassign/': r('workflow.reassigned', undefined, 'contentId', { resourceTypeParam: 'contentType' }),
  'POST /v2/content/:contentType/:contentId/workflow/notify/': r('workflow.reviewers_notified', undefined, 'contentId', { resourceTypeParam: 'contentType' }),
  'POST /v2/content/:contentType/:contentId/workflow/cancel/': r('workflow.cancelled', undefined, 'contentId', { resourceTypeParam: 'contentType' }),

  // Preview links (specs 016, 051). The public routes carry the link token in the path: never recorded.
  'POST /v2/content/:contentType/:contentId/preview/': r('preview.link.created', undefined, 'contentId', { resourceTypeParam: 'contentType' }),
  'DELETE /v2/preview/:previewId/': r('preview.link.deleted', 'preview_link', 'previewId'),
  'POST /v2/preview/open/': r('preview.link.opened', 'preview_link'),
  'POST /v2/preview/open/feedback/': r('preview.feedback.submitted', 'preview_link'),
  'POST /v2/internal/preview-links/locate/': r('preview.link.located', 'preview_link', undefined, { skip: 'a look-up by the Admin UI: changes nothing' }),
  'POST /preview/:token/unlock/': r('preview.password.checked', 'preview_link', undefined, { sensitivePath: true }),
  'POST /preview/:token/verify-email/': r('preview.code.requested', 'preview_link', undefined, { sensitivePath: true }),
  'POST /preview/:token/verify-code/': r('preview.code.checked', 'preview_link', undefined, { sensitivePath: true }),
  'POST /preview/:token/feedback/': r('preview.feedback.submitted', 'preview_link', undefined, { sensitivePath: true }),

  // Bulk operations (specs 017, 051)
  'POST /v2/bulk': r('bulk.started', 'bulk_operation'),
  'POST /v2/bulk/:bulkId/cancel/': r('bulk.cancelled', 'bulk_operation', 'bulkId'),
  'POST /v2/admin/hooks/gates/': r('hooks.gate.created', 'hook_gate'),
  'PATCH /v2/admin/hooks/gates/:gateId/': r('hooks.gate.updated', 'hook_gate', 'gateId'),
  'DELETE /v2/admin/hooks/gates/:gateId/': r('hooks.gate.deleted', 'hook_gate', 'gateId'),
  'POST /v2/admin/hooks/gates/:gateId/rotate-secret/': r('hooks.gate.secret_rotated', 'hook_gate', 'gateId'),
  'POST /v2/admin/hooks/gates/:gateId/test/': r('hooks.gate.tested', 'hook_gate', 'gateId'),
  'GET /v2/bulk/:bulkId/download/': r('bulk.export.downloaded', 'bulk_operation', 'bulkId'),

  // Forms
  'POST /v2/forms/:form/submissions/': r('forms.submission.received', 'form', 'form'),
  'POST /v2/forms/:form/events/': r('forms.event.recorded', 'form', 'form'),
  'POST /v2/forms/:form/files/': r('forms.file.uploaded', 'form', 'form'),
  'POST /v2/forms/:form/drafts/': r('forms.draft.saved', 'form', 'form'),
  // Admin: forms (spec 053)
  'POST /v2/admin/forms': r('forms.form.created', 'form'),
  'POST /v2/admin/forms/from-template/': r('forms.form.created_from_template', 'form'),
  'POST /v2/admin/forms/import/': r('forms.form.imported', 'form'),
  'PATCH /v2/admin/forms/:id/': r('forms.form.updated', 'form', 'id'),
  'DELETE /v2/admin/forms/:id/': r('forms.form.deleted', 'form', 'id'),
  'POST /v2/admin/forms/:id/publish/': r('forms.form.published', 'form', 'id'),
  'POST /v2/admin/forms/:id/close/': r('forms.form.closed', 'form', 'id'),
  'POST /v2/admin/forms/:id/duplicate/': r('forms.form.duplicated', 'form', 'id'),
  'POST /v2/admin/forms/:id/pipeline/test/': r('forms.pipeline.tested', 'form', 'id'),
  'PATCH /v2/admin/forms/:id/submissions/': r('forms.submission.bulk_updated', 'form', 'id'),
  // Spec 082: a response's file read by a person, and the sweep of uploads run on request (counts in metadata)
  'GET /v2/admin/forms/:id/submissions/:submissionId/files/:field/': r('forms.submission.file_downloaded', 'form_submission', 'submissionId'),
  'POST /v2/admin/forms/uploads/reconcile/': r('forms.uploads.reconciled', 'form_upload'),
  'PATCH /v2/admin/forms/submissions/:sid/': r('forms.submission.updated', 'form_submission', 'sid'),
  'POST /v2/admin/forms/submissions/:sid/notes/': r('forms.submission.note_added', 'form_submission', 'sid'),
  'POST /v2/admin/forms/submissions/:sid/review/': r('forms.submission.reviewed', 'form_submission', 'sid'),
  'POST /v2/admin/forms/submissions/:sid/review/link/': r('forms.submission.review_link_checked', 'form_submission', 'sid'),
  'POST /v2/admin/forms/submissions/:sid/rerun/': r('forms.submission.rerun', 'form_submission', 'sid'),
  'POST /v2/admin/forms/submissions/:sid/resend/': r('forms.submission.notifications_resent', 'form_submission', 'sid'),

  // Commerce (spec 057): public checkout and provider webhooks
  // A quote prices a cart on every change and stores nothing (spec 058 §7)
  'POST /v2/commerce/quote/': r('commerce.cart.quoted', 'cart', undefined, { skip: 'read-only quote' }),
  'POST /v2/commerce/checkout/': r('commerce.checkout.started', 'order'),
  'POST /v2/commerce/checkout/paypal/capture/': r('commerce.payment.captured', 'order'),
  'POST /v2/commerce/webhooks/:provider/:environmentRef': r('commerce.provider_webhook.received', 'provider', 'provider'),
  // Admin: commerce (spec 057). Credential values are never recorded (field names only)
  'PATCH /v2/admin/commerce/providers/:provider/': r('commerce.provider.updated', 'commerce_provider', 'provider'),
  'DELETE /v2/admin/commerce/providers/:provider/': r('commerce.provider.removed', 'commerce_provider', 'provider'),
  'POST /v2/admin/commerce/providers/:provider/test/': r('commerce.provider.tested', 'commerce_provider', 'provider'),
  'POST /v2/admin/commerce/providers/:provider/webhook-check/': r('commerce.provider.webhook_checked', 'commerce_provider', 'provider'),
  'POST /v2/admin/commerce/catalog/install/': r('commerce.catalog.installed', 'collection'),
  'PATCH /v2/admin/commerce/orders/:id/': r('commerce.order.updated', 'order', 'id'),
  'GET /v2/admin/commerce/orders/export.csv': r('commerce.orders.exported', 'order'),
  'GET /v2/admin/commerce/orders/export.csv/': r('commerce.orders.exported', 'order'),

  // Admin: API auth and users
  'POST /v2/admin/auth/login': r('auth.login', 'session'),
  'POST /v2/admin/auth/logout': r('auth.logout', 'session'),
  'POST /v2/admin/auth/password': r('auth.password.changed', 'user'),
  'POST /v2/admin/users/invite': r('people.user.invited', 'user'),
  'PATCH /v2/admin/users/:id': r('people.user.updated', 'user', 'id'),
  'DELETE /v2/admin/users/:id': r('people.user.deleted', 'user', 'id'),

  // Admin: keys
  'POST /v2/admin/tokens': r('keys.token.created', 'api_key'),
  'DELETE /v2/admin/tokens/:id': r('keys.token.revoked', 'api_key', 'id'),

  // Admin: settings and schemas
  'PATCH /v2/admin/organization': r('settings.organization.updated', 'organization'),
  'POST /v2/admin/locales': r('settings.locale.added', 'locale'),
  'PATCH /v2/admin/locales/default': r('settings.locale.default_changed', 'locale'),
  'POST /v2/admin/page-types': r('schema.page_type.created', 'page_type'),
  'PATCH /v2/admin/page-types/:id': r('schema.page_type.updated', 'page_type', 'id'),
  'DELETE /v2/admin/page-types/:id': r('schema.page_type.deleted', 'page_type', 'id'),
  'POST /v2/admin/page-types/:id/versions/:number/preview/': r('schema.page_type.restore_previewed', 'page_type', 'id', { skip: 'a preview: changes nothing' }),
  'POST /v2/admin/page-types/:id/versions/:number/restore/': r('schema.page_type.version_restored', 'page_type', 'id'),
  'POST /v2/admin/page-types/:id/preview/': r('schema.page_type.previewed', 'page_type', 'id', { skip: 'a preview: changes nothing' }),
  'POST /v2/admin/page-types/:id/retired-fields/:fieldId/restore/': r('schema.page_type.field_restored', 'page_type', 'id'),
  'DELETE /v2/admin/page-types/:id/retired-fields/:fieldId/': r('schema.page_type.field_purged', 'page_type', 'id'),
  'POST /v2/admin/page-types/:id/components/:key/separate/': r('schema.page_type.component_separated', 'page_type', 'id'),
  'POST /v2/admin/components': r('schema.component.created', 'component'),
  'PATCH /v2/admin/components/:key/': r('schema.component.updated', 'component', 'key'),
  'DELETE /v2/admin/components/:key/': r('schema.component.deleted', 'component', 'key'),
  'POST /v2/admin/components/:key/versions/:number/preview/': r('schema.component.restore_previewed', 'component', 'key', { skip: 'a preview: changes nothing' }),
  'POST /v2/admin/components/:key/versions/:number/restore/': r('schema.component.version_restored', 'component', 'key'),
  'POST /v2/admin/components/:key/preview/': r('schema.component.previewed', 'component', 'key', { skip: 'a preview: changes nothing' }),
  'POST /v2/admin/components/:key/retired-fields/:fieldId/restore/': r('schema.component.field_restored', 'component', 'key'),
  'DELETE /v2/admin/components/:key/retired-fields/:fieldId/': r('schema.component.field_purged', 'component', 'key'),
  'POST /v2/admin/collections': r('schema.collection.created', 'collection'),
  'PATCH /v2/admin/collections/:id': r('schema.collection.updated', 'collection', 'id'),
  'DELETE /v2/admin/collections/:id': r('schema.collection.deleted', 'collection', 'id'),
  'POST /v2/admin/collections/:id/versions/:number/preview/': r('schema.collection.restore_previewed', 'collection', 'id', { skip: 'a preview: changes nothing' }),
  'POST /v2/admin/collections/:id/versions/:number/restore/': r('schema.collection.version_restored', 'collection', 'id'),
  'POST /v2/admin/collections/:id/preview/': r('schema.collection.previewed', 'collection', 'id', { skip: 'a preview: changes nothing' }),
  'POST /v2/admin/collections/:id/retired-fields/:fieldId/restore/': r('schema.collection.field_restored', 'collection', 'id'),
  'DELETE /v2/admin/collections/:id/retired-fields/:fieldId/': r('schema.collection.field_purged', 'collection', 'id'),
  'POST /v2/admin/authors': r('content.author.created', 'author'),
  'PATCH /v2/admin/authors/:id': r('content.author.updated', 'author', 'id'),
  'DELETE /v2/admin/authors/:id': r('content.author.deleted', 'author', 'id'),

  // Admin: webhooks
  'POST /v2/admin/webhooks': r('webhook.created', 'webhook'),
  'PATCH /v2/admin/webhooks/:id': r('webhook.updated', 'webhook', 'id'),
  'DELETE /v2/admin/webhooks/:id': r('webhook.deleted', 'webhook', 'id'),
  'POST /v2/admin/webhooks/:id/test': r('webhook.tested', 'webhook', 'id'),

  // Admin: SEO
  'PUT /v2/admin/seo/site/': r('seo.site.updated', 'site_settings'),
  'POST /v2/admin/seo/share-cards/redraw/': r('seo.share_cards.redraw_requested', 'share_cards'),
  // Spec 076: presence is not a change to anything (a heartbeat every ten seconds per open editor); taking
  // over the edit lock is
  'POST /v2/content/:contentType/:contentId/presence/': r('content.presence.heartbeat', undefined, 'contentId', { resourceTypeParam: 'contentType', skip: 'a heartbeat: who is present changes nothing and expires by itself' }),
  'DELETE /v2/content/:contentType/:contentId/presence/': r('content.presence.left', undefined, 'contentId', { resourceTypeParam: 'contentType', skip: 'leaving: who is present changes nothing' }),
  'POST /v2/content/:contentType/:contentId/presence/take-over/': r('content.lock.taken_over', undefined, 'contentId', { resourceTypeParam: 'contentType' }),
  // Spec 079 §6: the same on a page type, a collection and a component
  ...Object.fromEntries(([['page_type', 'page-types/:id', 'id'], ['collection', 'collections/:id', 'id'], ['component', 'components/:key', 'key']] as const).flatMap(([kind, of, param]) => [
    [`POST /v2/admin/${of}/presence/`, r(`schema.${kind}.presence.heartbeat`, kind, param, { skip: 'a heartbeat: who is present changes nothing and expires by itself' })],
    [`DELETE /v2/admin/${of}/presence/`, r(`schema.${kind}.presence.left`, kind, param, { skip: 'leaving: who is present changes nothing' })],
    [`POST /v2/admin/${of}/presence/take-over/`, r(`schema.${kind}.lock_taken_over`, kind, param)],
  ])),
  'POST /v2/content/:contentType/:contentId/validate/': r('content.validated', undefined, 'contentId', { resourceTypeParam: 'contentType', skip: 'a check: nothing is saved' }),
  'POST /v2/content/:contentType/:contentId/draft/discard/': r('content.draft.discarded', undefined, 'contentId', { resourceTypeParam: 'contentType' }),
  // Spec 075
  'POST /v2/admin/docs': r('docs.workspace.created', 'doc_workspace'),
  'PATCH /v2/admin/docs/:workspace/': r('docs.workspace.updated', 'doc_workspace', 'workspace'),
  'DELETE /v2/admin/docs/:workspace/': r('docs.workspace.deleted', 'doc_workspace', 'workspace'),
  'POST /v2/admin/docs/:workspace/versions/': r('docs.version.created', 'doc_version', 'workspace'),
  'PATCH /v2/admin/docs/:workspace/versions/:label/': r('docs.version.updated', 'doc_version', ['workspace', 'label']),
  'DELETE /v2/admin/docs/:workspace/versions/:label/': r('docs.version.deleted', 'doc_version', ['workspace', 'label']),
  'POST /v2/admin/docs/:workspace/versions/:label/make-latest/': r('docs.version.made_latest', 'doc_version', ['workspace', 'label']),
  'POST /v2/admin/docs/:workspace/versions/:label/pages/': r('docs.page.created', 'doc_page', ['workspace', 'label']),
  'PATCH /v2/admin/docs/:workspace/versions/:label/pages/:slug/': r('docs.page.updated', 'doc_page', ['workspace', 'label', 'slug']),
  'DELETE /v2/admin/docs/:workspace/versions/:label/pages/:slug/': r('docs.page.deleted', 'doc_page', ['workspace', 'label', 'slug']),
  'POST /v2/admin/docs/review-workflow/': r('docs.review_workflow.installed', 'workflow'),
  // Spec 074
  'POST /v2/admin/imports/blog/': r('import.uploaded', 'content_import'),
  'POST /v2/admin/imports/:importId/start/': r('import.started', 'content_import', 'importId'),
  'POST /v2/admin/imports/:importId/cancel/': r('import.cancel_requested', 'content_import', 'importId'),
  'DELETE /v2/admin/imports/:importId/': r('import.deleted', 'content_import', 'importId'),
  // Spec 073
  'POST /v2/admin/visitor-access/secret/': r('visitor_access.secret.created', 'visitor_access'),
  'POST /v2/admin/visitor-access/secret/rotate/': r('visitor_access.secret.rotated', 'visitor_access'),
  'DELETE /v2/admin/visitor-access/secret/previous/': r('visitor_access.secret.previous_revoked', 'visitor_access'),
  'DELETE /v2/admin/visitor-access/secret/': r('visitor_access.secret.removed', 'visitor_access'),
  'POST /v2/admin/redirects': r('seo.redirect.created', 'redirect'),
  'PATCH /v2/admin/redirects/:id/': r('seo.redirect.updated', 'redirect', 'id'),
  'DELETE /v2/admin/redirects/:id/': r('seo.redirect.deleted', 'redirect', 'id'),

  // Admin: data (export, import, backups)
  'POST /v2/admin/export/': r('data.exported', 'package'),
  'POST /v2/admin/import/': r('data.imported', 'package'),
  // Spec 078: copy and sync between environments. Counts and environment names; never content
  // Spec 079: counts only; never content
  'POST /v2/admin/content-model/repair-references/': r('content.references.repaired', 'environment'),
  'POST /v2/admin/sync/compare/': r('environment.compared', 'environment', undefined, { skip: 'a comparison: changes nothing' }),
  'POST /v2/admin/sync/package/': r('environment.sync.packaged', 'environment'),
  'POST /v2/admin/sync/run/': r('environment.synced', 'environment'),
  'POST /v2/admin/sync/record/': r('environment.sync.sent', 'environment'),
  'POST /v2/admin/verify/': r('data.package.verified', 'package'),
  'POST /v2/admin/contents/': r('data.package.browsed', 'package'),
  'POST /v2/admin/backups/': r('data.backup.created', 'backup'),
  'GET /v2/admin/backups/:id/': r('data.backup.downloaded', 'backup', 'id'),
  'POST /v2/admin/backups/:id/restore/': r('data.backup.restored', 'backup', 'id'),
  'DELETE /v2/admin/backups/:id/': r('data.backup.deleted', 'backup', 'id'),
  'POST /v2/admin/backups/nightly/:date/restore/': r('data.backup.nightly_restored', 'nightly_backup', 'date'),

  // Audit log export
  'GET /v2/admin/audit/export.csv': r('audit.exported', 'audit_log'),

  // Internal provisioning from the Admin UI (spec 049)
  'PUT /v2/internal/organizations/:externalId': r('provisioning.organization.upserted', 'environment', 'externalId'),
  'POST /v2/internal/organizations/:externalId/tokens': r('provisioning.token.registered', 'environment', 'externalId'),
  'DELETE /v2/internal/organizations/:externalId/tokens/:hash': r('provisioning.token.removed', 'environment', 'externalId', { sensitivePath: true }),
  'PUT /v2/internal/organizations/:externalId/site-defaults': r('provisioning.site_defaults.applied', 'environment', 'externalId'),
  'PUT /v2/internal/organizations/:externalId/audit-retention': r('settings.audit_retention.updated', 'environment', 'externalId'),
  'PUT /v2/internal/organizations/:externalId/backup-key': r('settings.backup_key.set', 'environment', 'externalId'),
  'DELETE /v2/internal/organizations/:externalId/backup-key': r('settings.backup_key.removed', 'environment', 'externalId'),
  'PUT /v2/internal/organizations/:externalId/retention': r('settings.retention.updated', 'environment', 'externalId'),
  'PUT /v2/internal/organizations/:externalId/forms-settings': r('settings.forms.updated', 'environment', 'externalId'),
};

/** GET routes that hand out data in bulk; these are recorded like mutations. */
const AUDITED_GETS = new Set(
  Object.keys(AUDIT_ROUTES)
    .filter((key) => key.startsWith('GET '))
    .map((key) => key.slice(4))
);

/** Routes under these prefixes are subject to automatic audit events. */
export function isAuditScope(url: string): boolean {
  return url === '/v2' || url.startsWith('/v2/') || url.startsWith('/preview/');
}

/**
 * The entry for a route, with or without its trailing slash. A `/` route under a prefix answers at both
 * `/v2/pages` and `/v2/pages/` and is listed here once; the documented form has the slash. (Since the move to
 * Fastify 5 a create sent with the slash was recorded under the generic `api.post`: spec 051.)
 */
function entryFor(method: string, routeUrl: string): AuditRouteSpec | undefined {
  return AUDIT_ROUTES[`${method} ${routeUrl}`] ?? AUDIT_ROUTES[`${method} ${routeUrl.endsWith('/') ? routeUrl.slice(0, -1) : `${routeUrl}/`}`];
}

/** Whether a successful request to this route is recorded (every non-GET, plus export GETs). */
export function isAuditedRoute(method: string, routeUrl: string): boolean {
  if (!isAuditScope(routeUrl)) return false;
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return AUDITED_GETS.has(routeUrl);
  return entryFor(method, routeUrl)?.skip === undefined;
}

/** The mapping for a route, or the generic `api.<method>` action. */
export function resolveAuditRoute(method: string, routeUrl: string): AuditRouteSpec {
  return entryFor(method, routeUrl) ?? { action: `api.${method.toLowerCase()}` };
}

export function resourceFor(
  spec: AuditRouteSpec,
  params: Record<string, string> | undefined
): { resourceType?: string; resourceId?: string } {
  const p = params ?? {};
  const resourceType = spec.resourceTypeParam ? p[spec.resourceTypeParam] : spec.resourceType;
  const idParams = spec.resourceIdParam === undefined ? [] : Array.isArray(spec.resourceIdParam) ? spec.resourceIdParam : [spec.resourceIdParam];
  const ids = idParams.map((name) => p[name]).filter((v): v is string => typeof v === 'string' && v.length > 0);
  return {
    ...(resourceType && { resourceType }),
    ...(ids.length && { resourceId: ids.join('/') }),
  };
}
