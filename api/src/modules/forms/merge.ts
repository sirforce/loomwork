/** Merge tags in emails, endings and redirect URLs (spec 053), through the engine's renderTemplate. */
import { renderTemplate, type Ending, type FormDefinition, type TemplateData } from '@loomwork-cms/forms';

const TAG = /\{([a-z_$][a-z0-9_.]*)(?::(label))?\}/gi;

/** Plain text (emails are plain text). */
export const renderText = (template: string, def: FormDefinition, data: TemplateData, singleLine = false) =>
  renderTemplate(template, def, data, { singleLine });

/** A URL: every merged value is URL-encoded; the result must still be http(s). */
export function renderUrl(template: string, def: FormDefinition, data: TemplateData): string {
  const out = template.replace(TAG, (tag) => encodeURIComponent(renderTemplate(tag, def, data, { singleLine: true })));
  return /^https?:\/\/[^\s]+$/i.test(out) ? out : template.replace(TAG, '');
}

export interface PublicEnding {
  id: string;
  title: string | null;
  message: string | null;
  redirect_url: string | null;
}

export function renderEnding(ending: Ending, def: FormDefinition, data: TemplateData, redirectOverride?: string): PublicEnding {
  const redirect = redirectOverride ?? ending.redirect_url;
  return {
    id: ending.id,
    title: ending.title ? renderText(ending.title, def, data, true) : null,
    message: ending.message ? renderText(ending.message, def, data) : null,
    redirect_url: redirect ? renderUrl(redirect, def, data) : null,
  };
}
