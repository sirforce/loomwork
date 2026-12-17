import type { FastifyInstance } from 'fastify';
import fp from 'fastify-plugin';

/**
 * Security headers plugin
 * Adds security-related HTTP headers to all responses
 */
async function securityHeadersPlugin(fastify: FastifyInstance): Promise<void> {
  const isProduction = process.env.NODE_ENV === 'production';

  fastify.addHook('onSend', async (_request, reply) => {
    // Prevent clickjacking
    reply.header('X-Frame-Options', 'DENY');

    // Prevent MIME type sniffing
    reply.header('X-Content-Type-Options', 'nosniff');

    // XSS protection (legacy browsers)
    reply.header('X-XSS-Protection', '1; mode=block');

    // HTTP Strict Transport Security (production only)
    if (isProduction) {
      reply.header('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }

    // Content Security Policy for API
    reply.header('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'");

    // Referrer policy
    reply.header('Referrer-Policy', 'strict-origin-when-cross-origin');

    // Permissions policy (deny all browser features)
    reply.header('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');

    // Remove server identification headers
    reply.removeHeader('X-Powered-By');
    reply.removeHeader('Server');
  });
}

export default fp(securityHeadersPlugin, {
  name: 'security-headers',
});
