'use strict';
/* وضع العرض: مفيش استلام توكنات في الشات */
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const PORT = 8103;
const MOCK = 8104;
const BUILDER = '111111:EEEEEEEEEEEEEEEEEEEEEEEEEEEEEE';
const botsMap = { [BUILDER]: { id: 1111, username: 'builder_bot' } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const res = [];
const check = (n, ok, x) => { res.push({ n, ok }); console.log((ok ? 'PASS ' : 'FAIL ') + n + (ok ? '' : ' :: ' + JSON.stringify(x || '').slice(0, 300))); };

async function post(url, body, h) {
  const r = await fetch(url, { method: 'POST', headers: Object.assign({ 'content-type': 'application/json' }, h || {}), body: JSON.stringify(body) });
  return await r.text();
}
const calls = async () => await (await fetch('http://127.0.0.1:' + MOCK + '/_calls')).json();
const last = (cs) => cs.filter((c) => c.method === 'sendMessage' || c.method === 'editMessageText').pop() || {};

(async () => {
  const mock = spawn('node', [path.join(__dirname, 'mock-tg.js')], { env: Object.assign({}, process.env, { MOCK_PORT: String(MOCK), MOCK_BOTS: JSON.stringify(botsMap) }), stdio: 'inherit' });
  await sleep(400);
  const app = spawn('node', [path.join(ROOT, 'server.js')], {
    env: Object.assign({}, process.env, {
      PORT: String(PORT), TG_API_BASE: 'http://127.0.0.1:' + MOCK, BUILDER_TOKEN: BUILDER, BUILDER_SECRET: 'dsec',
      PUBLIC_BASE: 'http://127.0.0.1:' + PORT, STORE_FILE: '/tmp/bv-demo-state.json', MASTER_KEY: 'c'.repeat(64), ADMIN_IDS: '1',
      MAX_BOTS: '3', DEMO_MODE: '1'
    }), stdio: 'inherit'
  });
  await sleep(1500);
  const base = 'http://127.0.0.1:' + PORT;
  const h = { 'x-telegram-bot-api-secret-token': 'dsec' };

  await post(base + '/builder/dsec', { update_id: 1, message: { message_id: 1, date: 1, chat: { id: 555, type: 'private' }, from: { id: 555, first_name: 'X' }, text: '/start' } }, h);
  await sleep(400);
  let c = last(await calls());
  check('welcome mentions demo mode', /وضع العرض/.test(c.payload.text), c.payload.text.slice(0, 120));
  check('welcome never asks to paste a token', !/ابعته هنا|ابعتلي التوكن|لصق التوكن/.test(c.payload.text), c.payload.text.slice(0, 200));
  check('welcome warns not to paste tokens in chat', /متبعتش|متلزقش|متعملش كده|تلزق توكن/.test(c.payload.text), c.payload.text.slice(0, 200));

  await post(base + '/builder/dsec', { update_id: 2, callback_query: { id: 'cb1', from: { id: 555 }, data: 'demo:video', message: { message_id: 2, chat: { id: 555, type: 'private' } } } }, h);
  await sleep(400);
  c = last(await calls());
  check('demo preview of video template', /معاينة/.test(c.payload.text) && /تحميل الفيديو/.test(c.payload.text), c.payload.text.slice(0, 100));

  const tok = '999999:' + 'Z'.repeat(35);
  await post(base + '/builder/dsec', { update_id: 3, message: { message_id: 3, date: 1, chat: { id: 555, type: 'private' }, from: { id: 555, first_name: 'X' }, text: tok } }, h);
  await sleep(500);
  const cs = await calls();
  check('token message deleted', cs.some((x) => x.method === 'deleteMessage'), 'no deleteMessage');
  c = last(cs);
  check('token refused with revoke advice', /مش بنستلم توكنات/.test(c.payload.text) && /revoke/.test(c.payload.text), c.payload.text.slice(0, 120));
  check('no setWebhook attempted in demo', !cs.some((x) => x.method === 'setWebhook' && !x.token.startsWith('1111')), 'setWebhook found');
  const st = fs.existsSync('/tmp/bv-demo-state.json') ? JSON.parse(fs.readFileSync('/tmp/bv-demo-state.json', 'utf8')) : { bots: {} };
  check('no bot stored in demo', Object.keys(st.bots || {}).length === 0, Object.keys(st.bots || {}).length);

  const failed = res.filter((r) => !r.ok).length;
  console.log('== ' + (res.length - failed) + '/' + res.length + ' passed ==');
  app.kill(); mock.kill();
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error('CRASH', e); process.exit(2); });
