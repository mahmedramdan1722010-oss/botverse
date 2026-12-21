'use strict';
/* BOTVERSE — خدمة واحدة بتستضيف بوتات كتير.
   - بوت الصانع: /builder/<BUILDER_SECRET>
   - راوتر البوتات المستضافة: /tg/<userKey>/<secret>
   كل بوت مستضاف بيتكلم بنفس الخدمة، والتوكن بتاعه مخزّن مشفّر. */

const http = require('http');
const { execFile } = require('child_process');
const store = require('./lib/store');
const templates = require('./templates');
const builder = require('./builder');
const setup = require('./setup');
const { bind, call } = require('./lib/tg');
const { decrypt } = require('./lib/crypto');
const { send } = require('./lib/view');

const PORT = parseInt(process.env.PORT || '8080', 10);
const BUILDER_TOKEN = (process.env.BUILDER_TOKEN || '').trim();
const BUILDER_SECRET = (process.env.BUILDER_SECRET || '').trim();
const STARTED = new Date().toISOString();
const CAP = parseInt(process.env.MAX_BOTS || '50', 10);

const builderInfo = { username: '', webhook: null };
const toolInfo = { ytdlp: null, ffmpeg: null };

function probeTools() {
  execFile('yt-dlp', ['--version'], { timeout: 15000 }, (e, out) => {
    toolInfo.ytdlp = e ? 'missing' : String(out).trim().slice(0, 20);
  });
  execFile('ffmpeg', ['-version'], { timeout: 15000 }, (e, out) => {
    toolInfo.ffmpeg = e ? 'missing' : (String(out).split('\n')[0] || '').slice(0, 40);
  });
}
const seen = new Set();
const counts = { builder: 0, sub: 0, errors: 0, lastAt: null };
const lastError = { at: null, where: '', message: '' };

function noteError(where, e) {
  counts.errors++;
  // مفيش توكنات في الرسائل دي، وبنشيل أي شكل يشبه التوكن احتياطي
  const msg = String((e && (e.message || e.description)) || e || '').replace(/\d{6,12}:[A-Za-z0-9_-]{20,}/g, '<token>').slice(0, 300);
  lastError.at = new Date().toISOString();
  lastError.where = where;
  lastError.message = msg;
}

function BASE() {
  return (process.env.PUBLIC_BASE || process.env.RENDER_EXTERNAL_URL || '').replace(/\/$/, '');
}

function seenBefore(id) {
  if (!id) return false;
  if (seen.has(id)) return true;
  seen.add(id);
  if (seen.size > 3000) seen.clear();
  return false;
}

function readBody(req, limit) {
  return new Promise((resolve) => {
    let body = '';
    req.on('data', (c) => {
      body += c;
      if (body.length > (limit || 1e6)) { body = body.slice(0, limit || 1e6); }
    });
    req.on('end', () => resolve(body));
    req.on('error', () => resolve(''));
  });
}

function json(res, code, obj) {
  res.writeHead(code, { 'content-type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(obj));
}

function html(res, code, body) {
  res.writeHead(code, { 'content-type': 'text/html; charset=utf-8' });
  res.end(body);
}

function landing() {
  const u = builderInfo.username;
  const link = u ? 'https://t.me/' + u : 'https://t.me';
  return '<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<title>BOTVERSE — بوتك في ٣ خطوات</title>' +
    '<style>' +
    ':root{--bg:#0b1020;--card:#141a2f;--tx:#eef2ff;--mut:#9aa6c4;--acc:#3b82f6;--ok:#22c55e}' +
    '*{box-sizing:border-box}body{margin:0;background:radial-gradient(1000px 600px at 50% -10%,#1b2550,#0b1020 60%);color:var(--tx);font-family:system-ui,-apple-system,"Segoe UI",Tahoma,sans-serif}' +
    '.wrap{max-width:760px;margin:0 auto;padding:56px 20px 80px;text-align:center}' +
    '.logo{font-size:44px;font-weight:800;letter-spacing:-1px;background:linear-gradient(90deg,#60a5fa,#22c55e);-webkit-background-clip:text;background-clip:text;color:transparent}' +
    'p.sub{color:var(--mut);font-size:18px;line-height:1.7;margin:14px 0 30px}' +
    '.cta{display:inline-block;background:linear-gradient(90deg,#3b82f6,#22c55e);color:#fff;text-decoration:none;padding:16px 34px;border-radius:14px;font-size:19px;font-weight:700;box-shadow:0 10px 30px rgba(59,130,246,.35)}' +
    '.steps{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:14px;margin:44px 0 10px}' +
    '.step{background:var(--card);border:1px solid #222c4d;border-radius:16px;padding:20px;text-align:right}' +
    '.step b{display:block;font-size:17px;margin-bottom:6px}.step span{color:var(--mut);font-size:14px;line-height:1.6}' +
    '.foot{color:#66739a;font-size:13px;margin-top:40px;line-height:1.8}' +
    '</style></head><body><div class="wrap">' +
    '<div class="logo">BOTVERSE</div>' +
    '<p class="sub">بوت بيصنع بوتات تيليجرام من قوالب جاهزة.<br>وضع العرض دلوقتي: تقدر تشوف القوالب — والتسجيل هيتفتح بتدفق إعداد آمن على صفحة محمية، مش بلزق توكن في الشات.</p>' +
    '<a class="cta" href="' + link + '">🚀 ابدأ من تيليجرام</a>' +
    '<div class="steps">' +
    '<div class="step"><b>١. اختار القالب</b><span>تحميل فيديو أو عروض باقات الموبايل.</span></div>' +
    '<div class="step"><b>٢. اعمل بوت في BotFather</b><span>/newbot وبيطلع لك توكن — خليه عندك، متبعتهوش في أي شات.</span></div>' +
    '<div class="step"><b>٣. سجّله من صفحة الإعداد</b><span>صفحة محمية بتتحقق منك، وبتأكد التوكن مع تيليجرام قبل أي وعد بالتشغيل.</span></div>' +
    '</div>' +
    '<div class="foot">مفيش كود ومفيش سيرفر ومفيش فلوس · الحد ' + CAP + ' بوت للخدمة<br>' +
    'باستخدامك الخدمة أنت مسؤول عن بوتك وملتزم بقواعد تيليجرام.</div>' +
    '</div></body></html>';
}

async function handleBuilderUpdate(update) {
  const api = bind(BUILDER_TOKEN);
  counts.builder++;
  counts.lastAt = new Date().toISOString();
  try {
    await builder.handleUpdate(api, update);
  } catch (e) {
    noteError('builder', e);
    console.error('[builder-error]', e.message);
  }
}

async function handleSubUpdate(bot, update) {
  const tpl = templates.get(bot.template);
  if (!tpl) return;
  if (bot.status !== 'live') return;
  const api = bind(decrypt(bot.tokenEnc));
  const cmdRe = /^\/(start|menu)(@\w+)?$/i;
  if (update.message) {
    const text = (update.message.text || '').trim();
    const claimMatch = text.match(/^\/claim(?:@\w+)?\s+([A-Za-z0-9]{4,16})$/);
    if (claimMatch) {
      const r = await setup.claim(bot, update.message.chat.id, claimMatch[1]);
      const msg = r.ok
        ? '✅ اتأكد إن البوت ده بتاعك. أهلاً بيك.'
        : (r.reason === 'no-code' ? 'البوت ده مش محتاج كود ربط.' : 'الكود مش صح.');
      return send(api, update.message.chat.id, { text: msg, keyboard: [] });
    }
    if (cmdRe.test(text)) {
      return send(api, update.message.chat.id, tpl.start(bot));
    }
    return tpl.onMessage({ bot, api, msg: update.message });
  }
  if (update.callback_query) return tpl.onCallback({ bot, api, cb: update.callback_query });
}

const server = http.createServer(async (req, res) => {
  const url = (req.url || '/').split('?')[0];
  const method = req.method || 'GET';

  if (method === 'GET' && (url === '/' || url === '/index.html')) {
    return html(res, 200, landing());
  }

  if (method === 'GET' && url === '/health') {
    let state = null;
    try { state = await store.load(true); } catch { state = null; }
    const bots = state ? store.allBots(state) : [];
    return json(res, 200, {
      ok: true,
      service: 'botverse',
      started: STARTED,
      uptime_sec: Math.round(process.uptime()),
      builder: {
        username: builderInfo.username,
        webhook_registered: !!(builderInfo.webhook && builderInfo.webhook.ok),
        pending: builderInfo.webhook ? builderInfo.webhook.pending : null,
        last_error: !!(builderInfo.webhook && builderInfo.webhook.last_error)
      },
      bots: bots.length,
      live: bots.filter((b) => b.status === 'live').length,
      cap: CAP,
      templates: templates.list.map((t) => t.id),
      demo_mode: (process.env.DEMO_MODE || '1') === '1',
      setup_enabled: setup.enabled(),
      counts,
      lastError,
      tools: toolInfo
    });
  }

  if (method === 'GET' && url === '/setup') {
    if (!setup.enabled()) return html(res, 200, setup.lockedPage());
    return html(res, 200, setup.loginPage(setup.newNonce()));
  }

  if (method === 'GET' && url === '/setup/state') {
    if (!setup.enabled()) return json(res, 404, { ok: false });
    const q = new URLSearchParams((req.url.split('?')[1] || ''));
    return json(res, 200, setup.stateOf(q.get('n')));
  }

  if (method === 'POST' && url === '/setup/register') {
    if (!setup.enabled()) return json(res, 404, { ok: false, error: 'مقفول' });
    const body = await readBody(req, 20000);
    let payload;
    try { payload = JSON.parse(body || '{}'); } catch { return json(res, 400, { ok: false, error: 'طلب غير صالح' }); }
    try {
      const out = await setup.register(payload);
      return json(res, 200, out);
    } catch (e) {
      noteError('setup', e);
      return json(res, 200, { ok: false, error: 'حصل خطأ غير متوقع.' });
    }
  }

  if (method === 'POST' && url.startsWith('/builder/')) {
    const secret = url.slice('/builder/'.length);
    const hdr = req.headers['x-telegram-bot-api-secret-token'];
    if (!BUILDER_SECRET || secret !== BUILDER_SECRET || (hdr && hdr !== BUILDER_SECRET)) {
      return json(res, 403, { ok: false });
    }
    const body = await readBody(req);
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end('{"ok":true}');
    let update;
    try { update = JSON.parse(body || '{}'); } catch { return; }
    if (seenBefore(update.update_id)) return;
    handleBuilderUpdate(update);
    return;
  }

  if (method === 'POST' && url.startsWith('/tg/')) {
    const parts = url.split('/').filter(Boolean); // ['tg', key, secret]
    const key = parts[1];
    const secret = parts[2];
    const hdr = req.headers['x-telegram-bot-api-secret-token'];
    let bot = null;
    try {
      const state = await store.load();
      bot = state.bots[key] || null;
    } catch (e) {
      noteError('store', e);
      return json(res, 200, { ok: false });
    }
    if (!bot || !secret || bot.secret !== secret || (hdr && hdr !== bot.secret)) {
      return json(res, 200, { ok: false });
    }
    const body = await readBody(req);
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end('{"ok":true}');
    let update;
    try { update = JSON.parse(body || '{}'); } catch { return; }
    if (seenBefore(update.update_id)) return;
    counts.sub++;
    counts.lastAt = new Date().toISOString();
    handleSubUpdate(bot, update).catch((e) => {
      noteError('sub:' + (bot.username || ''), e);
      console.error('[sub-error]', bot.username, e.message);
    });
    return;
  }

  return json(res, 404, { ok: false });
});

async function healSubBots() {
  let state;
  try { state = await store.load(true); } catch { return; }
  const live = store.allBots(state).filter((b) => b.status === 'live');
  let fixed = 0;
  for (const bot of live) {
    try {
      const api = bind(decrypt(bot.tokenEnc));
      const info = await api('getWebhookInfo', {});
      if (info.url !== bot.webhookUrl) {
        await api('setWebhook', {
          url: bot.webhookUrl,
          secret_token: bot.secret,
          allowed_updates: ['message', 'callback_query'],
          drop_pending_updates: false
        });
        fixed++;
      }
    } catch (e) {
      console.error('[heal]', bot.username, e.message);
    }
  }
  if (live.length) console.log('[heal] live bots:', live.length, 'fixed:', fixed);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// أول نداء شبكة بعد صحوة الحاوية بيفشل أحيانًا (fetch failed). بنعيد المحاولة بدل ما نسيب البوت من غير ويب هوك.
async function retry(fn, tries, label) {
  let lastErr = null;
  for (let i = 0; i < (tries || 4); i++) {
    try { return await fn(); }
    catch (e) {
      lastErr = e;
      console.error('[' + label + '] attempt ' + (i + 1) + ' failed: ' + (e && e.message));
      await sleep(1500 * (i + 1));
    }
  }
  throw lastErr;
}

async function boot() {
  if (!BUILDER_TOKEN || !BUILDER_SECRET) {
    console.error('[boot] مفيش BUILDER_TOKEN أو BUILDER_SECRET');
    return;
  }
  try {
    const me = await retry(() => call(BUILDER_TOKEN, 'getMe', {}, { timeout: 15000 }), 4, 'boot-getMe');
    builderInfo.username = me.username || '';
    setup.setBuilderUsername(builderInfo.username);
    console.log('[boot] builder @' + builderInfo.username);
  } catch (e) {
    console.error('[boot] getMe failed:', e.message);
  }
  const base = BASE();
  if (!base) {
    console.error('[boot] مفيش RENDER_EXTERNAL_URL / PUBLIC_BASE');
    return;
  }
  const url = base + '/builder/' + BUILDER_SECRET;
  try {
    await retry(() => call(BUILDER_TOKEN, 'setWebhook', {
      url,
      secret_token: BUILDER_SECRET,
      allowed_updates: ['message', 'callback_query'],
      drop_pending_updates: false
    }, { timeout: 15000 }), 5, 'boot-setWebhook');
    const info = await call(BUILDER_TOKEN, 'getWebhookInfo', {});
    builderInfo.webhook = {
      ok: info.url === url,
      pending: info.pending_update_count,
      last_error: info.last_error_message || null
    };
    console.log('[boot] builder webhook registered:', info.url === url, 'pending:', info.pending_update_count);
  } catch (e) {
    builderInfo.webhook = { ok: false, error: e.message };
    console.error('[boot] builder webhook failed:', e.message);
  }
  healSubBots().catch(() => {});
}

process.on('unhandledRejection', (e) => console.error('[unhandled]', e && e.message));
process.on('uncaughtException', (e) => console.error('[uncaught]', e && e.message));

server.listen(PORT, () => {
  console.log('botverse listening on ' + PORT);
  probeTools();
  boot();
});
