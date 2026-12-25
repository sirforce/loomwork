import { accepts, actor, bool, data, documentRoutes, int, list, nullable, obj, oneOf, str, time } from '../../shared/http/route-docs.js';
import { createPreviewSchema, feedbackSchema, listPreviewQuery, memberFeedbackSchema, openMemberSchema, verifyCodeSchema, verifyEmailSchema } from './preview.types.js';

const link = {
  id: str,
  preview_url: { ...nullable(str), description: 'The address to share. It holds the link\'s secret: treat it like a password. Null for a Viewer (see `address_withheld`).' },
  address_withheld: { ...bool, description: 'True when `preview_url` was left out because the reader is a Viewer: Editors and above (and write keys) get the address.' },
  opens: { ...oneOf('page', 'data'), description: 'What the address shows a person: `page` (the Admin UI\'s preview page, or the page `PREVIEW_BASE_URL` names) or `data` (this API\'s JSON: the server does not know the Admin UI\'s address).' },
  content: obj({ type: oneOf('page', 'post', 'collection_item'), id: str }),
  access_type: oneOf('public', 'login_required', 'email_allowlist'),
  allowed_emails: { ...list(str), description: 'Empty for a Viewer: who the reviewers are is for Editors and above' },
  people_count: { ...int, description: 'How many addresses are on the list' },
  from_name: { ...nullable(str), description: 'The name the link was made with: a reviewer is told the preview is from this person, after the gate' },
  responses: obj({ approved: int, changes_requested: int, neutral: int }, 'How many responses the link has, by verdict'),
  password_protected: bool,
  expires_at: nullable(time),
  expired: bool,
  version_number: { ...nullable(int), description: 'The version the link is pinned to; null: the newest draft, whatever it is when the link is opened.' },
  locale: { ...nullable(str), description: 'The language shown; null: the most recently changed version, in whatever language. Always set on a pinned link.' },
  workflow_stage_id: nullable(str),
  title: nullable(str),
  message: nullable(str),
  view_count: int,
  last_viewed_at: nullable(time),
  created_at: time,
  created_by: actor,
};
export const previewLinkShape = obj(link, 'A link that shows one item\'s draft to people outside the team');
const view = obj({ viewer_email: nullable(str), viewer_name: { ...nullable(str), description: 'A name an anonymous reviewer gave with their response. Not checked' }, 'viewer?': actor, viewed_at: time, feedback: nullable(str), feedback_comment: nullable(str) });
/** What a reviewer sees: the item as it would be published, never keys or other items */
export const previewContentShape = { type: 'object', description: 'The item as it would be published: `title`, `slug`, `status`, `locale`, `version_number`, `fields`, `last_modified`; `preview` (the link\'s `title`, `message`, `expires_at`, and `pinned`: whether it shows one version whatever is saved later); and `model` (the keys, labels, types and choices of the item\'s fields, so a page can name them; null for a post).', additionalProperties: true };

documentRoutes({
  'POST /v2/content/:contentType/:contentId/preview/': { body: accepts(createPreviewSchema), response: { 201: data(previewLinkShape) } },
  'GET /v2/content/:contentType/:contentId/preview/': { querystring: accepts(listPreviewQuery), response: { 200: obj({ data: list(previewLinkShape), meta: obj({ count: int, can_email: { ...bool, description: 'Whether this server can send verification codes, so that an `email_allowlist` link can be made' }, most: { ...int, description: 'How many live links one item may have' }, opens: { ...oneOf('page', 'data'), description: 'What a new link would open' }, team_links: { ...bool, description: 'Whether a `login_required` link has a page to open on' } }) }) } },
  'GET /v2/preview/:previewId/': { response: { 200: data(obj({ ...link, reviewers_hidden: { ...bool, description: 'True for a Viewer: views carry when and the verdict, not who viewed or what they wrote' }, views: list(view) })) } },
  'GET /v2/preview/:previewId/content/': { response: { 200: data(previewContentShape) } },
  'POST /v2/preview/open/': { body: accepts(openMemberSchema), response: { 200: data(previewContentShape) } },
  'POST /v2/preview/open/feedback/': { body: accepts(memberFeedbackSchema), response: { 201: data(obj({ status: oneOf('recorded'), feedback: str })) } },
  'POST /preview/:token/unlock/': { response: { 200: data(obj({ open: bool })) } },
  'DELETE /v2/preview/:previewId/': { response: { 204: { type: 'null', description: 'Deleted' } } },
  'GET /preview/:token': { response: { 200: data(previewContentShape) } },
  'POST /preview/:token/verify-email/': { body: accepts(verifyEmailSchema), response: { 202: data(obj({ message: str })) } },
  'POST /preview/:token/verify-code/': { body: accepts(verifyCodeSchema), response: { 200: data(obj({ valid: bool, pass: str, expires_at: time })) } },
  'POST /preview/:token/feedback/': { body: accepts(feedbackSchema), response: { 201: data(obj({ status: oneOf('recorded'), feedback: str, response_id: str })) } },
});
