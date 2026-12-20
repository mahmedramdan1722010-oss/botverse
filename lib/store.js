'use strict';
const fs = require('fs');

const CF = {
  account: process.env.CF_ACCOUNT_ID || '',
  ns: process.env.CF_KV_NS || '',
  token: process.env.CF_API_TOKEN || ''
};
const FILE = process.env.STORE_FILE || '';
const CAP = parseInt(process.env.MAX_BOTS || '50', 10);

let cache = null;
let cacheAt = 0;
let chain = Promise.resolve();

const empty = () => ({ v: 1, bots: {}, users: {} });

function kvUrl(key) {
  return 'https://api.cloudflare.com/client/v4/accounts/' + CF.account +
    '/storage/kv/namespaces/' + CF.ns + '/values/' + encodeURIComponent(key);
}

async function kvGet() {
  const r = await fetch(kvUrl('state'), {
    headers: { authorization: 'Bearer ' + CF.token },
    signal: AbortSignal.timeout(15000)
  });
  if (r.status === 404) return '';
  if (!r.ok) throw new Error('kv get ' + r.status);
  return await r.text();
}

async function kvPut(text) {
  const r = await fetch(kvUrl('state'), {
    method: 'PUT',
    headers: { authorization: 'Bearer ' + CF.token, 'content-type': 'text/plain' },
    body: text,
    signal: AbortSignal.timeout(15000)
  });
  if (!r.ok) throw new Error('kv put ' + r.status + ' ' + (await r.text()).slice(0, 200));
}

async function readRaw() {
  if (FILE) {
    try { return fs.readFileSync(FILE, 'utf8'); } catch { return ''; }
  }
  if (!CF.account || !CF.ns || !CF.token) throw new Error('مفيش مخزن بيانات مضبوط (CF_KV_* أو STORE_FILE)');
  return kvGet();
}

async function writeRaw(text) {
  if (FILE) { fs.writeFileSync(FILE, text); return; }
  await kvPut(text);
}

function normalize(s) {
  if (!s || typeof s !== 'object' || !s.bots || typeof s.bots !== 'object') return empty();
  if (!s.users || typeof s.users !== 'object') s.users = {};
  return s;
}

async function load(force) {
  if (!force && cache && Date.now() - cacheAt < 20000) return cache;
  let s;
  try { s = JSON.parse(await readRaw()); } catch { s = empty(); }
  cache = normalize(s);
  cacheAt = Date.now();
  return cache;
}

async function mutate(fn) {
  const run = chain.then(async () => {
    const s = await load(false);
    const out = await fn(s);
    await writeRaw(JSON.stringify(s));
    cache = s;
    cacheAt = Date.now();
    return out;
  });
  chain = run.catch(() => {});
  return run;
}

function allBots(s) { return Object.values(s.bots || {}); }
function liveCount(s) { return allBots(s).filter((b) => b.status === 'live').length; }
function userBots(s, userId) { return allBots(s).filter((b) => String(b.ownerId) === String(userId)); }

module.exports = { load, mutate, allBots, liveCount, userBots, CAP };
