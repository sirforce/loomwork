import type { H3Event } from 'h3';
import type { TextOutput } from '../../shared/loomwork/loader';

/** Proxy one of the API's text outputs, with the CMS base URL swapped for SITE_URL. */
export async function sendTextOutput(event: H3Event, output: TextOutput, type: string) {
  const res = await useLoomwork().text(output);
  if (res.status !== 200) throw createError({ statusCode: res.status === 404 ? 404 : 502, statusMessage: 'Not available' });
  setResponseHeader(event, 'content-type', type);
  return res.body;
}
