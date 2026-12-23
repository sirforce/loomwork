/**
 * Website wrapper around the shared loomwork sanitizer (H1). Docs Markdown is not passed through here.
 * Re-exports the starters' allowlist so CMS HTML is cleaned the same way on www and the demos.
 */
export { sanitizeCmsHtml, sanitizeEndingHtml, type SanitizeOptions } from './loomwork/html';
