'use strict';
/* صفحة الإعداد الآمنة — مقفولة بـSETUP_ENABLED=0 افتراضياً.
   التوكن بيتبعت في جسم POST على HTTPS، مش في URL ولا في شات، ومش بيتكتب في لوج. */

const crypto = require('crypto');
const store = require('./lib/store');
const { call } = require('./lib/tg');
const { encrypt } = require('./lib/crypto');

const ENABLED = (process.env.SETUP_ENABLED || '0') === '1';
const CAP = parseInt(process.env.MAX_BOTS || '50', 10);
const PER_USER = parseInt(process.env.MAX_PER_USER || '2', 10);
const TOKEN_RE = /^\d{6,12}:[A-Za-z0-9_-]{30,}$/;
const TTL_MS = 10 * 60 * 1000;

const nonces = new Map();   // nonce -> {at, tgId, verifiedAt, attempts, done}
let builderUsername = process.env.BUILDER_USERNAME || '';

function setBuilderUsername(u) { builderUsername = u || ''; }
function base() { return (process.env.PUBLIC_BASE || process.env.RENDER_EXTERNAL_URL || '').replace(/\/$/, ''); }
function enabled() { return ENABLED && !!process.env.SETUP_SECRET; }

function newNonce() {
  const n = crypto.randomBytes(16).toString('hex');
  nonces.set(n, { at: Date.now(), tgId: null, verifiedAt: null, attempts: 0, done: false });
  if (nonces.size > 500) {
    for (const [k, v] of nonces) if (Date.now() - v.at > TTL_MS) nonces.delete(k);
  }
  return n;
}

function getNonce(n) {
  const rec = nonces.get(String(n || ''));
  if (!rec) return null;
  if (Date.now() - rec.at > TTL_MS) { nonces.delete(String(n)); return null; }
  return rec;
}

// بيتنادى من بوت الصانع لما حد يفتح لينك /start login_<nonce>
function confirmLogin(nonce, tgId) {
  const rec = getNonce(nonce);
  if (!rec || rec.done) return false;
  rec.tgId = String(tgId);
  rec.verifiedAt = Date.now();
  return true;
}

function esc(s) {
  return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

const STYLE =
  ':root{--bg:#0b1020;--card:#141a2f;--tx:#eef2ff;--mut:#9aa6c4;--acc:#3b82f6;--ok:#22c55e;--bad:#ef4444}' +
  '*{box-sizing:border-box}body{margin:0;background:radial-gradient(900px 500px at 50% -10%,#1b2550,#0b1020 60%);color:var(--tx);font-family:system-ui,-apple-system,"Segoe UI",Tahoma,sans-serif}' +
  '.wrap{max-width:560px;margin:0 auto;padding:40px 18px 70px}.logo{font-size:32px;font-weight:800;text-align:center;background:linear-gradient(90deg,#60a5fa,#22c55e);-webkit-background-clip:text;background-clip:text;color:transparent}' +
  '.card{background:var(--card);border:1px solid #222c4d;border-radius:16px;padding:22px;margin-top:22px}' +
  'h2{font-size:18px;margin:0 0 10px}p,label{color:var(--mut);font-size:14px;line-height:1.8}' +
  'a.btn,button.btn{display:block;width:100%;text-align:center;background:linear-gradient(90deg,#3b82f6,#22c55e);color:#fff;text-decoration:none;padding:14px;border-radius:12px;font-size:16px;font-weight:700;border:0;margin-top:14px;cursor:pointer}' +
  'input,select{width:100%;padding:12px;border-radius:10px;border:1px solid #2b3763;background:#0e1428;color:var(--tx);font-size:15px;margin-top:6px}' +
  '.warn{color:#fbbf24;font-size:13px;line-height:1.7;margin-top:10px}.ok{color:var(--ok)}.bad{color:var(--bad)}' +
  'code{background:#0e1428;padding:2px 6px;border-radius:6px;font-size:13px}' +
  '.small{font-size:12px;color:#66739a;margin-top:16px;line-height:1.8}';

function page(title, body, script) {
  return '<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width,initial-scale=1"><title>' + esc(title) + '</title>' +
    '<style>' + STYLE + '</style></head><body><div class="wrap"><div class="logo">BOTVERSE</div>' + body + '</div>' +
    (script ? '<script>' + script + '</script>' : '') + '</body></html>';
}

function lockedPage() {
  return page('مقفول', '<div class="card"><h2>الإعداد مقفول</h2><p>صفحة الإعداد الآمنة مش مفعّلة دلوقتي. BOTVERSE في وضع عرض: مفيش تسجيل بوتات.</p>' +
    '<p class="warn">لو حد طلب منك تلزق توكن BotFather في أي شات — متعملش كده.</p></div>');
}

function loginPage(nonce) {
  const link = 'https://t.me/' + (builderUsername || '') + '?start=login_' + nonce;
  return page('تسجيل الدخول',
    '<div class="card"><h2>١. أثبت إنك صاحب الحساب</h2>' +
    '<p>افتح بوت الصانع من الزرار ده، واضغط Start. ده بيثبت لنا إنك صاحب حساب تيليجرام — من غير أي كلمة سر.</p>' +
    '<a class="btn" href="' + esc(link) + '" target="_blank" rel="noopener">افتح @' + esc(builderUsername) + '</a>' +
    '<p id="st" class="warn">مستنيين تأكيد تيليجرام…</p></div>' +
    '<div id="step2" style="display:none" class="card"><h2>٢. سجّل بوتك</h2>' +
    '<p>اختار القالب، والصق التوكن من @BotFather هنا — <b>مش في أي شات</b>. التوكن بيتحقق منه مع تيليجرام، وبيتخزن مشفّر، ومش بيرجع في أي رد.</p>' +
    '<label>القالب</label><select id="tpl"><option value="video">🎬 تحميل فيديو</option><option value="offers">📱 عروض الباقات</option></select>' +
    '<label>توكن البوت</label><input id="tok" type="password" autocomplete="off" spellcheck="false" placeholder="123456789:AA…">' +
    '<button class="btn" id="go">سجّل البوت</button><p id="msg" class="warn"></p></div>',
    'const N=' + JSON.stringify(nonce) + ';' +
    'const st=document.getElementById("st");' +
    'async function poll(){try{const r=await fetch("/setup/state?n="+encodeURIComponent(N));const j=await r.json();' +
    'if(j.verified){st.className="ok";st.textContent="✅ اتأكدت هويتك: "+j.name;document.getElementById("step2").style.display="block";return;}' +
    '}catch(e){}setTimeout(poll,2500);}poll();' +
    'document.getElementById("go").onclick=async function(){const m=document.getElementById("msg");m.className="warn";m.textContent="بنتحقق…";' +
    'try{const r=await fetch("/setup/register",{method:"POST",headers:{"content-type":"application/json"},' +
    'body:JSON.stringify({n:N,template:document.getElementById("tpl").value,token:document.getElementById("tok").value})});' +
    'const j=await r.json();if(j.ok){m.className="ok";m.innerHTML="✅ بوتك شغال: <b>@"+j.username+"</b><br>افتحه وابعت <code>/claim "+j.claimCode+"</code> لربط الملكية.<br><a class=\\"btn\\" href=\\""+j.url+"\\" target=\\"_blank\\">افتح البوت</a>";}' +
    'else if(j.needConfirm){m.className="bad";m.innerHTML="⚠️ البوت ده مربوط بخدمة تانية:<br><code>"+(j.currentUrl||"")+"</code><br><button class=\\"btn\\" id=\\"cf\\">انقله لـBOTVERSE</button>";' +
    'document.getElementById("cf").onclick=()=>send(true);}' +
    'else{m.className="bad";m.textContent="⚠️ "+(j.error||"فشل التسجيل");}}catch(e){m.className="bad";m.textContent="⚠️ مش قادر أوصل الخدمة";}};' +
    'async function send(confirm){const m=document.getElementById("msg");' +
    'const r=await fetch("/setup/register",{method:"POST",headers:{"content-type":"application/json"},' +
    'body:JSON.stringify({n:N,template:document.getElementById("tpl").value,token:document.getElementById("tok").value,confirmTakeover:!!confirm})});' +
    'const j=await r.json();if(j.ok){m.className="ok";m.innerHTML="✅ بوتك شغال: <b>@"+j.username+"</b><br>افتحه وابعت <code>/claim "+j.claimCode+"</code> لربط الملكية.";}else{m.className="bad";m.textContent="⚠️ "+(j.error||"فشل");}}');
}

function stateOf(nonce) {
  const rec = getNonce(nonce);
  if (!rec) return { verified: false, expired: true };
  if (!rec.verifiedAt) return { verified: false };
  return { verified: true, name: 'حساب تيليجرام #' + String(rec.tgId).slice(0, 4) + '…' };
}

async function register(body) {
  const rec = getNonce(body && body.n);
  if (!rec || !rec.verifiedAt) return { ok: false, error: 'لازم تأكد هويتك الأول من بوت الصانع.' };
  if (rec.done) return { ok: false, error: 'التسجيل ده اتستخدم بالفعل.' };
  rec.attempts++;
  if (rec.attempts > 6) return { ok: false, error: 'محاولات كتير. افتح الصفحة من جديد.' };

  const template = String(body.template || '');
  const token = String(body.token || '').trim();
  if (!['video', 'offers'].includes(template)) return { ok: false, error: 'قالب غير معروف.' };
  if (!TOKEN_RE.test(token)) return { ok: false, error: 'الشكل ده مش شكل توكن. انسخه من @BotFather زي ما هو.' };

  const state = await store.load(true);
  const all = store.allBots(state);
  if (all.length >= CAP) return { ok: false, error: 'الخدمة وصلت الحد الأقصى (' + CAP + ' بوت).' };
  const mine = store.userBots(state, rec.tgId);
  if (mine.length >= PER_USER) return { ok: false, error: 'عندك ' + mine.length + ' بوت بالفعل (الحد ' + PER_USER + ').' };

  let me;
  try { me = await call(token, 'getMe', {}, { timeout: 15000 }); }
  catch (e) {
    if (e.code === 401 || e.code === 404) return { ok: false, error: 'تيليجرام رفض التوكن ده (غلط أو متلغي).' };
    return { ok: false, error: 'مش قادر أوصل تيليجرام للتحقق.' };
  }
  if (all.some((b) => String(b.botId) === String(me.id))) return { ok: false, error: 'البوت @' + me.username + ' متسجل عندنا بالفعل.' };

  if (!body.confirmTakeover) {
    let hook = null;
    try { hook = await call(token, 'getWebhookInfo', {}); } catch { hook = null; }
    if (hook && hook.url && !String(hook.url).startsWith(base() + '/tg/')) {
      return { ok: false, needConfirm: true, currentUrl: hook.url, error: 'البوت مربوط بخدمة تانية.' };
    }
  }

  const key = crypto.randomBytes(6).toString('hex');
  const secret = crypto.randomBytes(16).toString('hex');
  const url = base() + '/tg/' + key + '/' + secret;
  try {
    await call(token, 'setWebhook', { url, secret_token: secret, allowed_updates: ['message', 'callback_query'], drop_pending_updates: true });
  } catch (e) {
    return { ok: false, error: 'تيليجرام رفض تسجيل الويب هوك: ' + (e.description || e.message) };
  }
  let info = null;
  try { info = await call(token, 'getWebhookInfo', {}); } catch { info = null; }
  if (!info || info.url !== url) {
    await call(token, 'deleteWebhook', { drop_pending_updates: true }).catch(() => {});
    return { ok: false, error: 'الويب هوك مش اتسجل صح، فمش هنقول إن البوت شغال.' };
  }

  const claimCode = crypto.randomBytes(4).toString('hex');
  const bot = {
    key, secret, ownerId: String(rec.tgId), ownerName: '', template,
    botId: me.id, username: me.username || '', tokenEnc: encrypt(token),
    status: 'live', createdAt: new Date().toISOString(), webhookUrl: url,
    claimCode, ownerClaimed: false, source: 'setup-page'
  };
  await store.mutate((s) => {
    s.bots[key] = bot;
    s.users[String(rec.tgId)] = s.users[String(rec.tgId)] || { name: '', createdAt: new Date().toISOString() };
  });
  rec.done = true;
  return { ok: true, username: bot.username, url: 'https://t.me/' + bot.username, claimCode };
}

async function claim(bot, chatId, code) {
  if (!bot.claimCode) return { ok: false, reason: 'no-code' };
  if (String(code) !== String(bot.claimCode)) return { ok: false, reason: 'bad-code' };
  await store.mutate((s) => {
    const b = s.bots[bot.key];
    if (b) { b.ownerClaimed = true; b.ownerChatId = String(chatId); b.claimedAt = new Date().toISOString(); b.claimCode = ''; }
  });
  return { ok: true };
}

module.exports = { enabled, newNonce, confirmLogin, stateOf, register, claim, loginPage, lockedPage, page, setBuilderUsername, esc };
