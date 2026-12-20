'use strict';
/* صفحة الإعداد الآمنة: تسجيل دخول تيليجرام -> تسجيل -> ربط ملكية -> قفل */
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const PORT = 8105, PORT2 = 8107, MOCK = 8106;
const STATE = '/tmp/bv-setup-state.json';
const BUILDER = '111111:EEEEEEEEEEEEEEEEEEEEEEEEEEEEEE';
const T1 = '222222:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';
const T2 = '333333:BBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
const OTHER = 'https://other-service.example/hook';
const botsMap = { [BUILDER]: { id: 1111, username: 'builder_bot' }, [T1]: { id: 2222, username: 'setup_one_bot' }, [T2]: { id: 3333, username: 'setup_two_bot' } };

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const res = [];
const check = (n, ok, x) => { res.push({ n, ok }); console.log((ok ? 'PASS ' : 'FAIL ') + n + (ok ? '' : ' :: ' + JSON.stringify(x || '').slice(0, 400))); };

async function post(url, body, h) {
  const r = await fetch(url, { method: 'POST', headers: Object.assign({ 'content-type': 'application/json' }, h || {}), body: JSON.stringify(body) });
  return { status: r.status, json: await r.json().catch(() => null), text: '' };
}
const calls = async () => await (await fetch('http://127.0.0.1:' + MOCK + '/_calls')).json();

(async () => {
  try { fs.unlinkSync(STATE); } catch {}
  const mock = spawn('node', [path.join(__dirname, 'mock-tg.js')], { env: Object.assign({}, process.env, { MOCK_PORT: String(MOCK), MOCK_BOTS: JSON.stringify(botsMap), MOCK_HOOKS: JSON.stringify({ [T2]: OTHER }) }), stdio: 'inherit' });
  await sleep(400);
  const envBase = {
    TG_API_BASE: 'http://127.0.0.1:' + MOCK, BUILDER_TOKEN: BUILDER, BUILDER_SECRET: 'ssec',
    STORE_FILE: STATE, MASTER_KEY: 'd'.repeat(64), ADMIN_IDS: '1', MAX_BOTS: '10', MAX_PER_USER: '2', DEMO_MODE: '1'
  };
  const app = spawn('node', [path.join(ROOT, 'server.js')], { env: Object.assign({}, process.env, envBase, { PORT: String(PORT), PUBLIC_BASE: 'http://127.0.0.1:' + PORT, SETUP_ENABLED: '1', SETUP_SECRET: 'sssh' }), stdio: 'inherit' });
  await sleep(1600);
  const base = 'http://127.0.0.1:' + PORT;

  // 1) page renders with deep link
  const page = await (await fetch(base + '/setup')).text();
  const m = page.match(/start=login_([a-f0-9]{32})/);
  check('setup page renders with telegram deep link', !!m, page.slice(0, 200));
  const nonce = m && m[1];
  check('page warns about pasting tokens in chats', /مش في أي شات|متلزق/.test(page), 'no warning');

  // 2) state before login
  let st = await (await fetch(base + '/setup/state?n=' + nonce)).json();
  check('not verified before login', st.verified === false, st);

  // 3) register blocked before login
  let r = await post(base + '/setup/register', { n: nonce, template: 'video', token: T1 });
  check('register refused before identity proof', r.json && r.json.ok === false, r.json);

  // 4) telegram login via builder bot deep link
  await post(base + '/builder/ssec', { update_id: 1, message: { message_id: 1, date: 1, chat: { id: 5150, type: 'private' }, from: { id: 5150, first_name: 'Owner' }, text: '/start login_' + nonce } }, { 'x-telegram-bot-api-secret-token': 'ssec' });
  await sleep(500);
  st = await (await fetch(base + '/setup/state?n=' + nonce)).json();
  check('verified after telegram login', st.verified === true, st);

  // 5) register with real-shaped token
  r = await post(base + '/setup/register', { n: nonce, template: 'video', token: T1 });
  check('registration succeeds', r.json && r.json.ok === true && r.json.username === 'setup_one_bot', r.json);
  check('claim code returned', !!(r.json && r.json.claimCode), r.json);
  check('token never echoed back', r.json && !JSON.stringify(r.json).includes('AAAA'), r.json);
  const state = JSON.parse(fs.readFileSync(STATE, 'utf8'));
  const bot = Object.values(state.bots)[0];
  check('bot stored bound to telegram id', bot && bot.ownerId === '5150', bot && bot.ownerId);
  check('token encrypted at rest', bot && bot.tokenEnc.startsWith('v1:') && !JSON.stringify(state).includes('AAAA'), 'not encrypted');
  check('owner not claimed yet', bot && bot.ownerClaimed === false, bot && bot.ownerClaimed);

  // 6) claim via the bot itself
  await post(base + '/tg/' + bot.key + '/' + bot.secret, { update_id: 2, message: { message_id: 2, date: 1, chat: { id: 5150, type: 'private' }, from: { id: 5150 }, text: '/claim ' + r.json.claimCode } }, { 'x-telegram-bot-api-secret-token': bot.secret });
  await sleep(600);
  const state2 = JSON.parse(fs.readFileSync(STATE, 'utf8'));
  const bot2 = Object.values(state2.bots)[0];
  check('ownership claimed by owner chat', bot2 && bot2.ownerClaimed === true && bot2.ownerChatId === '5150', bot2 && [bot2.ownerClaimed, bot2.ownerChatId]);

  // 7) nonce cannot be reused
  r = await post(base + '/setup/register', { n: nonce, template: 'video', token: T2 });
  check('nonce cannot be reused', r.json && r.json.ok === false, r.json);

  // 8) takeover guard on the page
  const page2 = await (await fetch(base + '/setup')).text();
  const nonce2 = page2.match(/start=login_([a-f0-9]{32})/)[1];
  await post(base + '/builder/ssec', { update_id: 3, message: { message_id: 3, date: 1, chat: { id: 5151, type: 'private' }, from: { id: 5151, first_name: 'Owner2' }, text: '/start login_' + nonce2 } }, { 'x-telegram-bot-api-secret-token': 'ssec' });
  await sleep(500);
  r = await post(base + '/setup/register', { n: nonce2, template: 'offers', token: T2 });
  check('takeover needs explicit confirmation', r.json && r.json.ok === false && r.json.needConfirm === true, r.json);
  const s3 = JSON.parse(fs.readFileSync(STATE, 'utf8'));
  check('no bot stored before confirmation', Object.keys(s3.bots).length === 1, Object.keys(s3.bots).length);
  r = await post(base + '/setup/register', { n: nonce2, template: 'offers', token: T2, confirmTakeover: true });
  check('registers after explicit confirmation', r.json && r.json.ok === true && r.json.username === 'setup_two_bot', r.json);

  // 9) locked when flag is off
  const app2 = spawn('node', [path.join(ROOT, 'server.js')], { env: Object.assign({}, process.env, envBase, { PORT: String(PORT2), PUBLIC_BASE: 'http://127.0.0.1:' + PORT2, STORE_FILE: '/tmp/bv-setup-state2.json' }), stdio: 'inherit' });
  await sleep(1500);
  const locked = await (await fetch('http://127.0.0.1:' + PORT2 + '/setup')).text();
  check('locked page when SETUP_ENABLED off', /الإعداد مقفول/.test(locked), locked.slice(0, 120));
  const reg = await fetch('http://127.0.0.1:' + PORT2 + '/setup/register', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
  check('register endpoint 404 when off', reg.status === 404, reg.status);

  const failed = res.filter((x) => !x.ok).length;
  console.log('== ' + (res.length - failed) + '/' + res.length + ' passed ==');
  app.kill(); app2.kill(); mock.kill();
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error('CRASH', e); process.exit(2); });
