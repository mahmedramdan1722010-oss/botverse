'use strict';
/* تيليجرام مزيّف للاختبار المحلي */
const http = require('http');
const fs = require('fs');

const calls = [];
const hooks = new Map();
const bots = JSON.parse(process.env.MOCK_BOTS || '{}');
const presetHooks = JSON.parse(process.env.MOCK_HOOKS || '{}');
for (const [t, u] of Object.entries(presetHooks)) hooks.set(t, u);

const srv = http.createServer((req, res) => {
  let body = '';
  req.on('data', (c) => (body += c));
  req.on('end', () => {
    if (req.url === '/_calls') {
      res.writeHead(200, { 'content-type': 'application/json' });
      return res.end(JSON.stringify(calls));
    }
    const m = req.url.match(/^\/bot([^/]+)\/([A-Za-z]+)$/);
    const out = (o) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
    if (!m) return out({ ok: false, error_code: 404, description: 'Not Found' });
    const token = m[1];
    const method = m[2];
    let p = {};
    const ctype = String(req.headers['content-type'] || '');
    if (ctype.includes('multipart/form-data')) {
      let caption = '';
      const i = body.indexOf('name="caption"');
      if (i >= 0) {
        const start = body.indexOf('\r\n\r\n', i);
        if (start >= 0) caption = body.slice(start + 4, start + 400).split('\r\n')[0];
      }
      p = { multipart: true, bytes: Buffer.byteLength(body, 'binary'), caption: caption.replace(/[^\x20-\uFFFF]/g, '').slice(0, 120) };
    } else {
      try { p = JSON.parse(body || '{}'); } catch { p = { _raw: body.slice(0, 100) }; }
    }
    calls.push({ token: token.slice(0, 4) + '…', method, payload: p });
    if (method === 'getMe') {
      if (!bots[token]) return out({ ok: false, error_code: 401, description: 'Unauthorized' });
      return out({ ok: true, result: { id: bots[token].id, is_bot: true, first_name: 'Test', username: bots[token].username } });
    }
    if (method === 'setWebhook') { hooks.set(token, p.url); return out({ ok: true, result: true }); }
    if (method === 'deleteWebhook') { hooks.delete(token); return out({ ok: true, result: true }); }
    if (method === 'getWebhookInfo') return out({ ok: true, result: { url: hooks.get(token) || '', pending_update_count: 0, has_custom_certificate: false } });
    if (method === 'sendMessage') return out({ ok: true, result: { message_id: 1000 + calls.length, chat: { id: p.chat_id } } });
    if (method === 'editMessageText') return out({ ok: true, result: { message_id: p.message_id } });
    if (method === 'answerCallbackQuery') return out({ ok: true, result: true });
    if (method === 'deleteMessage') return out({ ok: true, result: true });
    return out({ ok: true, result: true });
  });
});

const port = parseInt(process.env.MOCK_PORT || '8098', 10);
srv.listen(port, () => console.log('mock tg on ' + port));
