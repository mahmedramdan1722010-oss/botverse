'use strict';
/* اختبار خط الفيديو: لينك حقيقي -> yt-dlp -> رفع الملف (تيليجرام مزيّف) */
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const PORT = 8101;
const MOCK = 8102;
const STATE = '/tmp/bv-video-state.json';
const MASTER = 'b'.repeat(64);
const BUILDER = '111111:EEEEEEEEEEEEEEEEEEEEEEEEEEEEEE';
const SUB = '777777:GGGGGGGGGGGGGGGGGGGGGGGGGGGGGG';
const URL_VIDEO = process.env.TEST_URL || 'https://download.samplelib.com/mp4/sample-5s.mp4';

const botsMap = { [BUILDER]: { id: 1111, username: 'builder_bot' }, [SUB]: { id: 7777, username: 'video_test_bot' } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const out = [];
function log(s) { out.push(s); console.log(s); }

async function post(url, body, headers) {
  const r = await fetch(url, { method: 'POST', headers: Object.assign({ 'content-type': 'application/json' }, headers || {}), body: JSON.stringify(body) });
  return { status: r.status, text: await r.text() };
}

(async () => {
  try { fs.unlinkSync(STATE); } catch {}
  const mock = spawn('node', [path.join(__dirname, 'mock-tg.js')], {
    env: Object.assign({}, process.env, { MOCK_PORT: String(MOCK), MOCK_BOTS: JSON.stringify(botsMap) }), stdio: 'inherit'
  });
  await sleep(400);
  const app = spawn('node', [path.join(ROOT, 'server.js')], {
    env: Object.assign({}, process.env, {
      PORT: String(PORT), TG_API_BASE: 'http://127.0.0.1:' + MOCK, BUILDER_TOKEN: BUILDER, BUILDER_SECRET: 'vsec',
      PUBLIC_BASE: 'http://127.0.0.1:' + PORT, STORE_FILE: STATE, MASTER_KEY: MASTER, ADMIN_IDS: '1', MAX_BOTS: '3', MAX_PER_USER: '2'
    }), stdio: 'inherit'
  });
  await sleep(1500);
  const base = 'http://127.0.0.1:' + PORT;
  const bh = { 'x-telegram-bot-api-secret-token': 'vsec' };

  log('== onboard video bot');
  await post(base + '/builder/vsec', { update_id: 1, callback_query: { id: 'c1', from: { id: 4242, first_name: 'T' }, data: 'tpl:video', message: { message_id: 1, chat: { id: 4242, type: 'private' } } } }, bh);
  await sleep(300);
  await post(base + '/builder/vsec', { update_id: 2, message: { message_id: 2, date: 1, chat: { id: 4242, type: 'private' }, from: { id: 4242, first_name: 'T' }, text: SUB } }, bh);
  await sleep(1200);
  const st = JSON.parse(fs.readFileSync(STATE, 'utf8'));
  const key = Object.keys(st.bots)[0];
  if (!key) { log('FAIL onboard'); app.kill(); mock.kill(); process.exit(1); }
  const bot = st.bots[key];
  log('onboarded @' + bot.username + ' template=' + bot.template + ' status=' + bot.status);

  const subH = { 'x-telegram-bot-api-secret-token': bot.secret };
  const subUrl = base + '/tg/' + key + '/' + bot.secret;

  log('== send real URL: ' + URL_VIDEO);
  await post(subUrl, { update_id: 3, message: { message_id: 3, date: 1, chat: { id: 4242, type: 'private' }, from: { id: 4242 }, text: URL_VIDEO } }, subH);

  let calls = [];
  let menu = null;
  for (let i = 0; i < 40; i++) {
    await sleep(1500);
    calls = await (await fetch('http://127.0.0.1:' + MOCK + '/_calls')).json();
    const edits = calls.filter((c) => c.method === 'editMessageText' || c.method === 'sendMessage');
    const last = edits[edits.length - 1];
    if (last && /اختار الجودة/.test(last.payload.text || '')) { menu = last; break; }
    if (last && /⚠️/.test(last.payload.text || '')) { log('probe failed: ' + last.payload.text); break; }
  }
  if (!menu) {
    log('FAIL no quality menu (probe)');
    log('last: ' + JSON.stringify(calls[calls.length - 1] || {}).slice(0, 300));
    app.kill(); mock.kill(); process.exit(1);
  }
  log('PASS quality menu: ' + menu.payload.text.replace(/\n/g, ' | ').slice(0, 160));
  const btns = menu.payload.reply_markup.inline_keyboard.flat();
  log('buttons: ' + btns.map((b) => b.text + ' -> ' + b.callback_data).join(' ; '));
  const pick = btns.find((b) => /360/.test(b.text)) || btns.find((b) => /أفضل/.test(b.text));
  if (!pick) { log('FAIL no quality buttons'); app.kill(); mock.kill(); process.exit(1); }

  log('== pick ' + pick.text);
  await post(subUrl, { update_id: 4, callback_query: { id: 'cb4', from: { id: 4242 }, data: pick.callback_data, message: { message_id: 5, chat: { id: 4242, type: 'private' } } } }, subH);

  let uploaded = null;
  for (let i = 0; i < 70; i++) {
    await sleep(2000);
    calls = await (await fetch('http://127.0.0.1:' + MOCK + '/_calls')).json();
    uploaded = calls.find((c) => (c.method === 'sendVideo' || c.method === 'sendAudio') && c.payload.multipart);
    if (uploaded) break;
    const last = calls.filter((c) => c.method === 'editMessageText').pop();
    if (last && /⚠️/.test(last.payload.text || '') && /مش عارف|أكبر|خاص|مدعوم/.test(last.payload.text || '')) {
      log('download/upload error: ' + last.payload.text.replace(/\n/g, ' '));
      break;
    }
  }
  if (uploaded) log('PASS ' + uploaded.method + ' uploaded, bytes=' + uploaded.payload.bytes + ' caption=' + (uploaded.payload.caption || '').slice(0, 60));
  else log('FAIL no upload observed');

  app.kill(); mock.kill();
  process.exit(uploaded ? 0 : 1);
})().catch((e) => { console.error('CRASH', e); process.exit(2); });
