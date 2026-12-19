// A stand-in for the mail service in test stacks: it accepts what the API would hand to Resend and keeps it, so
// a test can read the email a person would have received. Nothing is sent anywhere.
//
//   POST   /emails     what the API posts (the Resend API's shape)
//   GET    /messages   everything received, oldest first
//   DELETE /messages   forget it all
import { createServer } from 'node:http';

let messages = [];
const send = (res, status, body) => {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(body));
};

createServer((req, res) => {
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    if (req.method === 'POST' && req.url === '/emails') {
      try {
        const m = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        messages.push({ to: m.to, cc: m.cc ?? [], from: m.from, subject: m.subject, text: m.text, at: new Date().toISOString() });
        return send(res, 200, { id: `caught-${messages.length}` });
      } catch {
        return send(res, 400, { error: 'not JSON' });
      }
    }
    if (req.method === 'GET' && req.url === '/messages') return send(res, 200, { messages });
    if (req.method === 'DELETE' && req.url === '/messages') {
      messages = [];
      return send(res, 200, { ok: true });
    }
    send(res, 404, { error: 'not found' });
  });
}).listen(8025, '0.0.0.0', () => console.log('mail catcher listening on 8025'));
