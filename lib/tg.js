'use strict';
const { paint } = require('./buttons');

function base() {
  return (process.env.TG_API_BASE || 'https://api.telegram.org').replace(/\/$/, '');
}

class TgError extends Error {
  constructor(method, code, description) {
    super(method + ': ' + (description || code));
    this.method = method;
    this.code = code;
    this.description = description || '';
  }
}

async function call(token, method, payload, opts) {
  opts = opts || {};
  const url = base() + '/bot' + token + '/' + method;
  const r = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(paint(payload || {})),
    signal: AbortSignal.timeout(opts.timeout || 20000)
  });
  const j = await r.json().catch(() => ({}));
  if (!j.ok) throw new TgError(method, j.error_code || r.status, j.description || '');
  return j.result;
}

async function upload(token, method, form, opts) {
  opts = opts || {};
  const url = base() + '/bot' + token + '/' + method;
  const r = await fetch(url, { method: 'POST', body: form, signal: AbortSignal.timeout(opts.timeout || 300000) });
  const j = await r.json().catch(() => ({}));
  if (!j.ok) throw new TgError(method, j.error_code || r.status, j.description || '');
  return j.result;
}

function bind(token) {
  const api = (method, payload, opts) => call(token, method, payload, opts);
  api.token = token;
  api.upload = (method, form, opts) => upload(token, method, form, opts);
  return api;
}

module.exports = { call, upload, bind, TgError, base };
