// A stand-in for the site a blog export came from (spec 074 fresh-install proof). It serves a few files, keeps a
// list of what was asked of it and under which host name, and answers to two names on the stack's network:
// `old-site.test` (the source site) and `other-site.test` (somewhere else, which must never be asked).
import { createServer } from 'node:http';

const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01]);
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01, 0x08, 0x02, 0x00, 0x00, 0x00, 0x90, 0x77, 0x53, 0xde]);
const asked = [];

createServer((req, res) => {
  const host = (req.headers.host ?? '').split(':')[0];
  const path = (req.url ?? '/').split('?')[0];
  if (path === '/_asked') return res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(asked));
  if (path === '/_reset') return void (asked.length = 0, res.writeHead(204).end());
  asked.push({ host, path });
  if (path === '/uploads/ice.jpg') return res.writeHead(200, { 'Content-Type': 'image/jpeg' }).end(JPEG);
  if (path === '/uploads/plan.png') return res.writeHead(200, { 'Content-Type': 'image/png' }).end(PNG);
  if (path === '/uploads/moved.png') return res.writeHead(301, { Location: 'http://old-site.test/uploads/plan.png' }).end();
  if (path === '/uploads/elsewhere.png') return res.writeHead(302, { Location: 'http://other-site.test/uploads/plan.png' }).end();
  if (path === '/uploads/not-an-image.jpg') return res.writeHead(200, { 'Content-Type': 'image/jpeg' }).end('<html><script>alert(1)</script></html>');
  if (path === '/uploads/huge.jpg') return res.writeHead(200, { 'Content-Type': 'image/jpeg' }).end(Buffer.concat([JPEG, Buffer.alloc(11 * 1024 * 1024)]));
  res.writeHead(404).end('not found');
}).listen(80, () => console.log('old site listening on 80'));
