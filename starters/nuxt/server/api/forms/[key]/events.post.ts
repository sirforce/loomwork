/** `view` and `start` events for a form's completion funnel, forwarded with the server-held key. */
import { forwardFormEvent } from '../../../../shared/loomwork/forms';

export default defineEventHandler(async (event) => {
  const key = getRouterParam(event, 'key') ?? '';
  const body = await readBody(event).catch(() => null);
  const { status } = await forwardFormEvent(useForms(), key, body);
  setResponseStatus(event, status);
  return null;
});
