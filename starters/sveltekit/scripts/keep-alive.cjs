/**
 * Preloaded by the Docker image (NODE_OPTIONS=--require=/app/keep-alive.cjs).
 *
 * Node closes idle keep-alive connections after 5 seconds. A proxy in front of the site (Railway, a load balancer,
 * a tunnel) keeps its upstream connections open longer, so it can reuse one just as Node closes it and get an
 * incomplete response. Proxies retry GET requests but not POSTs, so form submissions failed now and then. Every
 * HTTP server this process starts keeps idle connections open longer than such proxies do.
 *
 * KEEP_ALIVE_TIMEOUT (milliseconds) overrides the default of 65 seconds.
 */
'use strict';
const http = require('node:http');

const ms = Number(process.env.KEEP_ALIVE_TIMEOUT) || 65_000;
const listen = http.Server.prototype.listen;
http.Server.prototype.listen = function keepAliveListen(...args) {
  if (this.keepAliveTimeout < ms) this.keepAliveTimeout = ms;
  // Headers must be allowed to arrive for longer than a connection may sit idle
  if (!(this.headersTimeout > this.keepAliveTimeout)) this.headersTimeout = this.keepAliveTimeout + 1_000;
  return listen.apply(this, args);
};
