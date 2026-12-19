// A stand-in for someone's HTTP gate, for the spec 067 fresh-install proof. It checks the signature of every
// request the way a real gate would, remembers what it was sent, and answers the way the proof tells it to.
//
//   POST /hook      what Loomwork calls
//   POST /control   { secret?, mode?, message?, patch? }   mode: allow | refuse | hang | error | garbage
//   GET  /log       what was received (never the secret)
//   POST /reset     forget the log
import { createServer } from 'node:http';
import { createHmac, timingSafeEqual } from 'node:crypto';

const state = { secret: '', mode: 'allow', message: '', patch: null };
let log = [];

const read = (req) =>
  new Promise((resolve) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
  });

function verified(raw, headers) {
  const signature = String(headers['x-loomwork-signature'] ?? '');
  const timestamp = Number(headers['x-loomwork-timestamp']);
  if (!state.secret || !signature || !Number.isFinite(timestamp)) return false;
  if (Math.abs(Date.now() / 1000 - timestamp) > 300) return false;
  const expected = `sha256=${createHmac('sha256', state.secret).update(`${timestamp}.${raw}`).digest('hex')}`;
  return expected.length === signature.length && timingSafeEqual(Buffer.from(expected), Buffer.from(signature));
}

const send = (res, status, body) => {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(body));
};

createServer(async (req, res) => {
  const raw = await read(req);
  if (req.method === 'POST' && req.url === '/control') {
    Object.assign(state, JSON.parse(raw || '{}'));
    return send(res, 200, { ok: true });
  }
  if (req.method === 'POST' && req.url === '/reset') {
    log = [];
    return send(res, 200, { ok: true });
  }
  if (req.method === 'GET' && req.url === '/log') return send(res, 200, { log });
  if (req.method === 'POST' && req.url === '/hook') {
    const ok = verified(raw, req.headers);
    let body = null;
    try {
      body = JSON.parse(raw);
    } catch {
      /* not JSON */
    }
    log.push({ verified: ok, event: req.headers['x-loomwork-event'], hook: req.headers['x-loomwork-hook'], body });
    // A real gate refuses what it cannot verify
    if (!ok) return send(res, 401, { error: 'bad signature' });
    if (state.mode === 'hang') return; // never answers
    if (state.mode === 'error') return send(res, 500, { error: 'down' });
    if (state.mode === 'garbage') return send(res, 200, { allow: 'yes', also: 'this' });
    if (state.mode === 'refuse') return send(res, 200, { allow: false, ...(state.message && { message: state.message }) });
    return send(res, 200, { allow: true, ...(state.message && { message: state.message }), ...(state.patch && { patch: state.patch }) });
  }
  send(res, 404, { error: 'not found' });
}).listen(8080, '0.0.0.0', () => console.log('gate listening on 8080'));
