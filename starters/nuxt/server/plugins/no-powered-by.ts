/**
 * Nuxt adds `X-Powered-By: Nuxt` to every page it renders, after the server middleware has run, so the header is
 * taken off here, on the rendered response. (server/middleware/security-headers.ts covers every other response.)
 */
export default defineNitroPlugin((nitro) => {
  nitro.hooks.hook('render:response', (response) => {
    const headers = response.headers;
    if (!headers) return;
    for (const name of Object.keys(headers)) {
      if (name.toLowerCase() === 'x-powered-by') delete headers[name];
    }
  });
});
