import { accepts, actor, bool, data, documentRoutes, int, list, nullable, obj, oneOf, str, time } from '../../shared/http/route-docs.js';
import { createPreviewSchema, feedbackSchema, listPreviewQuery, verifyCodeSchema, verifyEmailSchema } from './preview.types.js';

const link = {
  id: str,
  preview_url: { ...str, description: 'The address to share. It holds the link\'s secret: treat it like a password.' },
  content: obj({ type: oneOf('page', 'post', 'collection_item'), id: str }),
  access_type: oneOf('public', 'login_required', 'email_allowlist'),
  allowed_emails: list(str),
  password_protected: bool,
  expires_at: nullable(time),
  expired: bool,
  version_number: nullable(int),
  workflow_stage_id: nullable(str),
  title: nullable(str),
  message: nullable(str),
  view_count: int,
  last_viewed_at: nullable(time),
  created_at: time,
  created_by: actor,
};
export const previewLinkShape = obj(link, 'A link that shows one item\'s draft to people outside the team');
const view = obj({ viewer_email: nullable(str), 'viewer?': actor, viewed_at: time, feedback: nullable(str), feedback_comment: nullable(str) });
/** What a reviewer sees: the item as it would be published, never keys or other items */
export const previewContentShape = { type: 'object', description: 'The item as it would be published, with the link\'s title and message.', additionalProperties: true };

documentRoutes({
  'POST /v2/content/:contentType/:contentId/preview/': { body: accepts(createPreviewSchema), response: { 201: data(previewLinkShape) } },
  'GET /v2/content/:contentType/:contentId/preview/': { querystring: accepts(listPreviewQuery), response: { 200: obj({ data: list(previewLinkShape), meta: obj({ count: int }) }) } },
  'GET /v2/preview/:previewId/': { response: { 200: data(obj({ ...link, views: list(view) })) } },
  'GET /v2/preview/:previewId/content/': { response: { 200: data(previewContentShape) } },
  'DELETE /v2/preview/:previewId/': { response: { 204: { type: 'null', description: 'Deleted' } } },
  'GET /preview/:token': { response: { 200: data(previewContentShape) } },
  'POST /preview/:token/verify-email/': { body: accepts(verifyEmailSchema), response: { 202: data(obj({ message: str })) } },
  'POST /preview/:token/verify-code/': { body: accepts(verifyCodeSchema), response: { 200: data(obj({ valid: bool, pass: str, expires_at: time })) } },
  'POST /preview/:token/feedback/': { body: accepts(feedbackSchema), response: { 201: data(obj({ status: oneOf('recorded'), feedback: str })) } },
});
