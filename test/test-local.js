'use strict';
/* اختبار محلي كامل: بوت الصانع + الراوتر + التخزين المشفّر + الحد الأقصى + مفتاح الإيقاف */
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const PORT = 8099;
const MOCK = 8098;
const STATE = '/tmp/bv-test-state.json';
const MASTER = 'a'.repeat(64);
const T1 = '222222:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';
const T2 = '333333:BBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
const T3 = '444444:CCCCCCCCCCCCCCCCCCCCCCCCCCCCCC';
const T4 = '555555:DDDDDDDDDDDDDDDDDDDDDDDDDDDDDD';
const T5 = '888888:HHHHHHHHHHHHHHHHHHHHHHHHHHHHHH';
const OTHER_HOOK = 'https://someone-elses-service.example/tg/abc/def';
const BUILDER = '111111:EEEEEEEEEEEEEEEEEEEEEEEEEEEEEE';
const ADMIN = '8668731985';

const botsMap = {};
botsMap[BUILDER] = { id: 1111, username: 'builder_bot' };
botsMap[T1] = { id: 2222, username: 'test_two_bot' };
botsMap[T2] = { id: 3333, username: 'test_three_bot' };
botsMap[T3] = { id: 4444, username: 'test_four_bot' };
botsMap[T4] = { id: 5555, username: 'test_five_bot' };
botsMap[T5] = { id: 8888, username: 'test_takeover_bot' };

const results = [];
function check(name, ok, extra) {
  results.push({ name, ok, extra: extra || '' });
  console.log((ok ? 'PASS ' : 'FAIL ') + name + (ok ? '' : ' :: ' + JSON.stringify(extra || '').slice(0, 400)));
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function post(url, body, headers) {
  const r = await fetch(url, {
    method: 'POST',
    headers: Object.assign({ 'content-type': 'application/json' }, headers || {}),
    body: JSON.stringify(body)
  });
  return { status: r.status, text: await r.text() };
}

async function mockCalls() {
  const r = await fetch('http://127.0.0.1:' + MOCK + '/_calls');
  return await r.json();
}

function lastSent(calls, tokenPrefix) {
  for (let i = calls.length - 1; i >= 0; i--) {
    const c = calls[i];
    if (c.method === 'sendMessage' || c.method === 'editMessageText') {
      if (!tokenPrefix || c.token.startsWith(tokenPrefix)) return c;
    }
  }
  return null;
}

function viewText(c) {
  return (c && c.payload && c.payload.text) || '';
}

function markupOf(c) {
  return (c && c.payload && c.payload.reply_markup) || null;
}

function btns(c) {
  const m = markupOf(c);
  if (!m) return [];
  return (m.inline_keyboard || []).flat().map((b) => b.text + '|' + (b.callback_data || b.url || '') + '|' + (b.style || ''));
}

(async () => {
  try { fs.unlinkSync(STATE); } catch {}

  const mock = spawn('node', [path.join(__dirname, 'mock-tg.js')], {
    env: Object.assign({}, process.env, { MOCK_PORT: String(MOCK), MOCK_BOTS: JSON.stringify(botsMap), MOCK_HOOKS: JSON.stringify({ [T5]: OTHER_HOOK }) }),
    stdio: 'inherit'
  });
  await sleep(400);

  const app = spawn('node', [path.join(ROOT, 'server.js')], {
    env: Object.assign({}, process.env, {
      PORT: String(PORT),
      TG_API_BASE: 'http://127.0.0.1:' + MOCK,
      BUILDER_TOKEN: BUILDER,
      BUILDER_SECRET: 'bsecret',
      PUBLIC_BASE: 'http://127.0.0.1:' + PORT,
      STORE_FILE: STATE,
      MASTER_KEY: MASTER,
      ADMIN_IDS: ADMIN,
      MAX_BOTS: '4',
      DEMO_MODE: '0',
      MAX_PER_USER: '2'
    }),
    stdio: 'inherit'
  });
  await sleep(1500);

  const base = 'http://127.0.0.1:' + PORT;
  const bh = { 'x-telegram-bot-api-secret-token': 'bsecret' };
  let uid = 900;

  const send = async (chatId, text, fromId, extra) => {
    uid++;
    const r = await post(base + '/builder/bsecret', Object.assign({
      update_id: uid,
      message: { message_id: uid, date: 1, chat: { id: chatId, type: 'private' }, from: { id: fromId || chatId, first_name: 'Hamo' }, text }
    }, extra || {}), bh);
    await sleep(250);
    return r;
  };
  const press = async (chatId, data, fromId) => {
    uid++;
    await post(base + '/builder/bsecret', {
      update_id: uid,
      callback_query: { id: 'cb' + uid, from: { id: fromId || chatId, first_name: 'Hamo' }, data, message: { message_id: 500, chat: { id: chatId, type: 'private' } } }
    }, bh);
    await sleep(300);
  };

  // 1) health
  const h = await (await fetch(base + '/health')).json();
  check('health ok + builder username', h.ok === true && h.builder.username === 'builder_bot', h);
  check('builder webhook registered', h.builder.webhook && h.builder.webhook.ok === true, h.builder);

  // 2) /start
  await send(7001, '/start');
  let calls = await mockCalls();
  let c = lastSent(calls, '1111');
  check('start welcome sent', /BOTVERSE/.test(viewText(c)), viewText(c).slice(0, 80));
  check('start has coloured buttons + 2 per row', btns(c).length >= 4 && /primary|success/.test(btns(c)[0]), btns(c));
  check('first row has 2 buttons', (markupOf(c).inline_keyboard[0] || []).length === 2, markupOf(c).inline_keyboard[0]);

  // 3) new -> templates
  await press(7001, 'new');
  calls = await mockCalls();
  c = lastSent(calls, '1111');
  check('templates shown', /اختار القالب/.test(viewText(c)), viewText(c).slice(0, 60));
  check('two templates offered', btns(c).filter((b) => b.startsWith('🎬') || b.startsWith('📱')).length === 2, btns(c));

  // 4) choose video -> ask token
  await press(7001, 'tpl:video');
  calls = await mockCalls();
  c = lastSent(calls, '1111');
  check('asks for token', /التوكن/.test(viewText(c)) && btns(c).some((b) => b.includes('BotFather')), btns(c));

  // 5) invalid token shape
  await send(7001, 'not-a-token');
  calls = await mockCalls();
  check('non-token text does not onboard', !calls.some((x) => x.method === 'setWebhook' && !x.token.startsWith('1111')), calls.filter((x) => x.method === 'setWebhook').length);

  // 6) invalid token (mock 401)
  await send(7001, '999999:ZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZ');
  calls = await mockCalls();
  c = lastSent(calls, '1111');
  check('invalid token rejected in Arabic', /رفض التوكن/.test(viewText(c)), viewText(c).slice(0, 80));

  // 7) real token -> onboard
  await send(7001, T1);
  await sleep(700);
  calls = await mockCalls();
  c = lastSent(calls, '1111');
  check('success message after setWebhook', /بوتك شغال/.test(viewText(c)), viewText(c).slice(0, 90));
  const setHook = calls.find((x) => x.method === 'setWebhook' && x.token.startsWith('2222'));
  check('setWebhook called on user bot with secret path', !!setHook && /\/tg\/[0-9a-f]{12}\/[0-9a-f]{32}$/.test(setHook.payload.url), setHook && setHook.payload);
  check('deleteMessage used on the token message', calls.some((x) => x.method === 'deleteMessage'), 'no deleteMessage');
  const state = JSON.parse(fs.readFileSync(STATE, 'utf8'));
  const keys = Object.keys(state.bots);
  check('bot stored', keys.length === 1, keys.length);
  const bot = state.bots[keys[0]];
  check('token stored encrypted, not plaintext', !!bot.tokenEnc && !JSON.stringify(state).includes('AAAA'), bot.tokenEnc ? 'enc' : 'none');
  check('bot record has username + template', bot.username === 'test_two_bot' && bot.template === 'video', bot);

  // 8) router: /start on the hosted bot
  const path1 = '/tg/' + bot.key + '/' + bot.secret;
  uid++;
  await post(base + path1, {
    update_id: uid,
    message: { message_id: uid, date: 1, chat: { id: 8001, type: 'private' }, from: { id: 8001, first_name: 'X' }, text: '/start' }
  }, { 'x-telegram-bot-api-secret-token': bot.secret });
  await sleep(400);
  calls = await mockCalls();
  c = lastSent(calls, '2222');
  check('hosted video bot answers /start', /تحميل الفيديو/.test(viewText(c)), viewText(c).slice(0, 60));

  // 9) wrong secret rejected
  const bad = await post(base + '/tg/' + bot.key + '/deadbeef', {
    update_id: ++uid, message: { message_id: 1, chat: { id: 8001 }, from: { id: 8001 }, text: '/start' }
  });
  check('wrong secret rejected', JSON.parse(bad.text).ok === false, bad.text);

  // 9b) takeover guard
  await press(7010, 'tpl:video');
  await send(7010, T5);
  await sleep(700);
  calls = await mockCalls();
  c = lastSent(calls, '1111');
  check('asks before taking over a bot wired elsewhere', /مربوط دلوقتي بخدمة تانية/.test(viewText(c)), viewText(c).slice(0, 100));
  check('no success message before confirmation', !/بوتك شغال/.test(viewText(c)), viewText(c).slice(0, 60));
  let sT = JSON.parse(fs.readFileSync(STATE, 'utf8'));
  check('takeover bot not stored before confirm', !Object.values(sT.bots).some((b) => b.username === 'test_takeover_bot'), Object.keys(sT.bots).length);
  await press(7010, 'confirm:yes');
  await sleep(900);
  calls = await mockCalls();
  c = lastSent(calls, '1111');
  check('after confirm: live message', /بوتك شغال/.test(viewText(c)), viewText(c).slice(0, 80));
  sT = JSON.parse(fs.readFileSync(STATE, 'utf8'));
  const tb = Object.values(sT.bots).find((b) => b.username === 'test_takeover_bot');
  check('takeover bot stored live after confirm', !!tb && tb.status === 'live', tb && tb.status);

  // 10) offers template onboard for user 2
  await press(7002, 'tpl:offers');
  await send(7002, T2);
  await sleep(600);
  const state2 = JSON.parse(fs.readFileSync(STATE, 'utf8'));
  const offersBot = Object.values(state2.bots).find((b) => b.template === 'offers');
  check('offers bot onboarded', !!offersBot && offersBot.username === 'test_three_bot', Object.keys(state2.bots));
  uid++;
  await post(base + '/tg/' + offersBot.key + '/' + offersBot.secret, {
    update_id: uid, message: { message_id: uid, date: 1, chat: { id: 8002 }, from: { id: 8002 }, text: '/start' }
  }, { 'x-telegram-bot-api-secret-token': offersBot.secret });
  await sleep(400);
  calls = await mockCalls();
  c = lastSent(calls, '3333');
  check('offers bot shows carriers', /اورنج|اتصالات/.test(viewText(c)), viewText(c).slice(0, 60));
  check('offers buttons painted', btns(c).some((b) => /primary|success/.test(b)), btns(c).slice(0, 4));

  // 11) cap: third bot ok (3 total), fourth refused
  await press(7003, 'tpl:video');
  await send(7003, T3);
  await sleep(700);
  const s3 = JSON.parse(fs.readFileSync(STATE, 'utf8'));
  check('fourth bot added (cap 4)', Object.keys(s3.bots).length === 4, Object.keys(s3.bots).length);
  await press(7004, 'tpl:video');
  await send(7004, T4);
  await sleep(500);
  calls = await mockCalls();
  c = lastSent(calls, '1111');
  check('cap reached message', /مليانة|الحد الأقصى/.test(viewText(c)), viewText(c).slice(0, 80));
  const s4 = JSON.parse(fs.readFileSync(STATE, 'utf8'));
  check('no fifth bot stored', Object.keys(s4.bots).length === 4, Object.keys(s4.bots).length);

  // 12) per-user limit
  await press(7001, 'tpl:video');
  await send(7001, T4);
  await sleep(500);
  calls = await mockCalls();
  c = lastSent(calls, '1111');
  check('per-user or cap message', /الحد|مليانة/.test(viewText(c)), viewText(c).slice(0, 80));

  // 13) /my
  await send(7001, '/my');
  calls = await mockCalls();
  c = lastSent(calls, '1111');
  check('/my lists bot', /test_two_bot/.test(viewText(c)), viewText(c).slice(0, 80));
  check('/my has stop + delete buttons', btns(c).some((b) => b.startsWith('⏹')) && btns(c).some((b) => b.startsWith('🗑')), btns(c));

  // 14) stop own bot
  await press(7001, 'b:stop:' + bot.key);
  await sleep(500);
  calls = await mockCalls();
  check('deleteWebhook called when stopping', calls.some((x) => x.method === 'deleteWebhook' && x.token.startsWith('2222')), 'no deleteWebhook');
  const s5 = JSON.parse(fs.readFileSync(STATE, 'utf8'));
  check('bot marked stopped', s5.bots[bot.key].status === 'stopped', s5.bots[bot.key].status);

  // 15) admin panel + stop all
  await send(ADMIN, '/admin', ADMIN);
  calls = await mockCalls();
  c = lastSent(calls, '1111');
  check('admin panel for admin id', /لوحة الإدارة/.test(viewText(c)), viewText(c).slice(0, 60));
  await press(ADMIN, 'adm:stopall2', ADMIN);
  await sleep(900);
  const s6 = JSON.parse(fs.readFileSync(STATE, 'utf8'));
  check('kill switch stopped every live bot', Object.values(s6.bots).every((b) => b.status === 'stopped'), Object.values(s6.bots).map((b) => b.status));

  // 16) non-admin cannot reach admin
  await send(7009, '/admin', 7009);
  calls = await mockCalls();
  c = lastSent(calls, '1111');
  check('non-admin gets normal menu', !/لوحة الإدارة/.test(viewText(c)), viewText(c).slice(0, 60));

  // 18) landing page
  const land = await fetch(base + '/');
  const landTxt = await land.text();
  check('landing page has bot link', /t\.me\/builder_bot/.test(landTxt), landTxt.slice(0, 80));

  const failed = results.filter((r) => !r.ok);
  console.log('\n== ' + (results.length - failed.length) + '/' + results.length + ' passed ==');
  if (failed.length) console.log('FAILED: ' + failed.map((f) => f.name).join(' | '));
  app.kill();
  mock.kill();
  process.exit(failed.length ? 1 : 0);
})().catch((e) => {
  console.error('TEST CRASH', e);
  process.exit(2);
});
