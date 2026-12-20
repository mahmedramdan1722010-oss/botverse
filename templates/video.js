'use strict';
/* قالب تحميل الفيديو — yt-dlp + ffmpeg جوّه الحاوية.
   المستخدم بيبعت لينك، البوت بيجيب الجودات المتاحة، بينزّل، وبيبعت الملف. */

const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { send, edit, ack } = require('../lib/view');

const MAX_BYTES = 49 * 1024 * 1024;      // سقف تيليجرام 50 ميجا، بنسيب هامش
const CONCURRENCY = 2;
const URL_RE = /https?:\/\/[^\s<>"']+/i;

const jobs = new Map();   // jobId -> {chatId, url, title, duration, heights, at}
const lastJob = new Map(); // chatId -> jobId
let running = 0;

function run(cmd, args, timeoutMs) {
  return new Promise((resolve) => {
    let p;
    try { p = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'] }); }
    catch (e) { return resolve({ code: -1, out: '', err: String(e.message) }); }
    let out = '';
    let err = '';
    const t = setTimeout(() => { try { p.kill('SIGKILL'); } catch {} }, timeoutMs || 120000);
    p.stdout.on('data', (d) => { out += d; if (out.length > 8e6) out = out.slice(-8e6); });
    p.stderr.on('data', (d) => { err += d; if (err.length > 1e5) err = err.slice(-1e5); });
    p.on('close', (code) => { clearTimeout(t); resolve({ code, out, err }); });
    p.on('error', (e) => { clearTimeout(t); resolve({ code: -1, out, err: String(e.message) }); });
  });
}

const fmtBytes = (n) => (n / (1024 * 1024)).toFixed(1) + ' ميجا';
const fmtDur = (s) => {
  s = Math.round(Number(s) || 0);
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), ss = s % 60;
  return (h ? h + ':' + String(m).padStart(2, '0') : String(m)) + ':' + String(ss).padStart(2, '0');
};

function esc(s) {
  return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function siteOf(url) {
  try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return ''; }
}

function start() {
  return {
    text:
      '🎬 <b>بوت تحميل الفيديو</b>\n\n' +
      'ابعتلي لينك فيديو وأنا هنزّله لك وأبعته هنا على تيليجرام.\n\n' +
      'بيشتغل مع: يوتيوب · تيك توك · فيسبوك · انستجرام · تويتر/X · تيليجرام · وأكتر من ١٠٠٠ موقع تاني.\n\n' +
      'طريقة الاستخدام:\n' +
      '١. من التطبيق: Share ← Copy link\n' +
      '٢. الصق اللينك هنا وابعته\n' +
      '٣. اختار الجودة (٣٦٠ / ٧٢٠ / أفضل جودة / صوت فقط)\n\n' +
      'حد تيليجرام للبوتات ٥٠ ميجا، فلو الفيديو أكبر من كده هطلب منك جودة أقل.',
    keyboard: [[{ text: 'ℹ️ مساعدة', callback_data: 'v:help' }]]
  };
}

function helpView() {
  return {
    text:
      'ℹ️ <b>إزاي تستخدم البوت</b>\n\n' +
      '• ابعت لينك الفيديو زي ما هو.\n' +
      '• البوت بيقرا اللينك وبيقولك الجودات المتاحة.\n' +
      '• تختار الجودة، وهو ينزّل ويبعت الملف.\n\n' +
      'مش بينفع:\n' +
      '• فيديوهات خاصة أو محتاجة تسجيل دخول.\n' +
      '• بث مباشر.\n' +
      '• أي حاجة أكبر من ٥٠ ميجا (حد تيليجرام).\n\n' +
      'حمّل بس المحتوى اللي مسموح لك تحمّله، واحترم حقوق النشر.',
    keyboard: [[{ text: '⬅️ رجوع', callback_data: 'v:back' }]]
  };
}

function explain(err) {
  const e = String(err || '');
  if (/Unsupported URL/i.test(e)) return 'الموقع ده مش مدعوم.';
  if (/Private video|login required|Sign in|requires authentication|This video is private/i.test(e)) return 'الفيديو ده خاص أو محتاج تسجيل دخول، فمش هقدر أوصله.';
  if (/Video unavailable|not available|has been removed|no longer available/i.test(e)) return 'الفيديو مش متاح (ممكن يكون اتشال).';
  if (/HTTP Error 404|404 Not Found/i.test(e)) return 'اللينك مش شغال (404).';
  if (/timed out|timeout|ETIMEDOUT/i.test(e)) return 'الموقع اتأخر في الرد. جرب تاني.';
  if (/geo|country|blocked/i.test(e)) return 'الفيديو ده محجوب في بلد السيرفر.';
  if (/ffmpeg/i.test(e)) return 'مشكلة في معالجة الملف. جرب جودة أقل.';
  return 'مش عارف أنزّل اللينك ده. جرب لينك تاني.';
}

async function probe(url) {
  const r = await run('yt-dlp', ['-J', '--no-warnings', '--no-playlist', '--socket-timeout', '15', url], 70000);
  if (r.code !== 0) throw new Error(r.err || 'probe failed');
  let info;
  try { info = JSON.parse(r.out); } catch { throw new Error('bad json from yt-dlp'); }
  return info;
}

function heightsOf(info) {
  const hs = new Set();
  for (const f of info.formats || []) {
    if (f.vcodec && f.vcodec !== 'none' && f.height) hs.add(f.height);
  }
  return [...hs].sort((a, b) => a - b);
}

function formatFor(mode) {
  if (mode === '360') return 'bv*[height<=360]+ba/b[height<=360]/b';
  if (mode === '720') return 'bv*[height<=720]+ba/b[height<=720]/b';
  return 'bv*+ba/b';
}

async function download(job, mode, outdir) {
  const out = path.join(outdir, 'v.%(ext)s');
  const args = ['--no-playlist', '--no-warnings', '--no-progress', '--no-part', '-o', out];
  if (mode === 'audio') {
    args.push('-f', 'ba/b', '-x', '--audio-format', 'mp3');
  } else {
    args.push('-f', formatFor(mode), '--merge-output-format', 'mp4');
  }
  args.push(job.url);
  const r = await run('yt-dlp', args, 300000);
  if (r.code !== 0) throw new Error(r.err || 'download failed');
  const files = fs.readdirSync(outdir).filter((f) => f.startsWith('v.'));
  if (!files.length) throw new Error('no output file');
  const file = path.join(outdir, files[0]);
  return { file, size: fs.statSync(file).size };
}

async function uploadFile(api, chatId, file, mode, caption) {
  const buf = fs.readFileSync(file);
  const name = mode === 'audio' ? 'audio.mp3' : 'video.mp4';
  const fd = new FormData();
  fd.append('chat_id', String(chatId));
  fd.append('caption', caption);
  fd.append('parse_mode', 'HTML');
  if (mode === 'audio') {
    fd.append('title', caption.replace(/<[^>]+>/g, '').slice(0, 60));
    fd.append('audio', new Blob([buf]), name);
    return api.upload('sendAudio', fd, { timeout: 300000 });
  }
  fd.append('supports_streaming', 'true');
  fd.append('video', new Blob([buf]), name);
  return api.upload('sendVideo', fd, { timeout: 300000 });
}

function qualityMenu(job) {
  const hs = job.heights || [];
  const has360 = hs.some((h) => h <= 360);
  const has720 = hs.some((h) => h > 360 && h <= 720);
  const rows = [];
  const top = [job.title, job.duration ? '⏱ ' + fmtDur(job.duration) : '', siteOf(job.url)].filter(Boolean).join(' · ');
  if (has360 || has720) {
    const row = [];
    if (has360) row.push({ text: '🎬 ٣٦٠', callback_data: 'v:dl:' + job.id + ':360' });
    if (has720) row.push({ text: '🎬 ٧٢٠', callback_data: 'v:dl:' + job.id + ':720' });
    rows.push(row);
  }
  rows.push([
    { text: '⭐ أفضل جودة', callback_data: 'v:dl:' + job.id + ':best' },
    { text: '🎵 صوت فقط', callback_data: 'v:dl:' + job.id + ':audio' }
  ]);
  rows.push([{ text: '❌ إلغاء', callback_data: 'v:dl:' + job.id + ':cancel' }]);
  return {
    text: '🎬 <b>' + esc(top) + '</b>\n\nاختار الجودة اللي عايزها:\n⚠️ حد تيليجرام ٥٠ ميجا للملف الواحد.',
    keyboard: rows
  };
}

async function handleLink(api, chatId, url) {
  if (running >= CONCURRENCY) {
    return send(api, chatId, { text: '⏳ فيه فيديوهات بتتنزل دلوقتي. ابعت اللينك تاني بعد شوية.', keyboard: [] });
  }
  const msg = await send(api, chatId, { text: '🔎 بجيب معلومات الفيديو...', keyboard: [] });
  let info;
  try {
    info = await probe(url);
  } catch (e) {
    const why = explain(e.message);
    return edit(api, chatId, msg.message_id, {
      text: '⚠️ ' + why,
      keyboard: [[{ text: '🔁 جرب لينك تاني', callback_data: 'v:back' }]]
    }).catch(() => send(api, chatId, { text: '⚠️ ' + why, keyboard: [] }));
  }
  if (info._type === 'playlist' && Array.isArray(info.entries) && info.entries.length) {
    info = Object.assign({}, info.entries[0]);
  }
  const job = {
    id: Math.random().toString(36).slice(2, 10),
    chatId,
    url,
    title: info.title || 'فيديو',
    duration: info.duration || 0,
    heights: heightsOf(info),
    at: Date.now()
  };
  jobs.set(job.id, job);
  lastJob.set(chatId, job.id);
  if (jobs.size > 200) {
    for (const [k, v] of jobs) { if (Date.now() - v.at > 3600000) jobs.delete(k); }
  }
  return edit(api, chatId, msg.message_id, qualityMenu(job));
}

async function runJob(api, chatId, job, mode, messageId) {
  running++;
  const outdir = fs.mkdtempSync(path.join(os.tmpdir(), 'bv-'));
  try {
    await edit(api, chatId, messageId, {
      text: '⬇️ بنزّل الفيديو... (' + (mode === 'audio' ? 'صوت' : mode === 'best' ? 'أفضل جودة' : mode + 'p') + ')',
      keyboard: []
    });
    const { file, size } = await download(job, mode, outdir);
    if (size > MAX_BYTES) {
      await edit(api, chatId, messageId, {
        text: '⚠️ الملف طلع ' + fmtBytes(size) + ' — أكبر من حد تيليجرام (٥٠ ميجا).\nجرب جودة أقل.',
        keyboard: mode === 'audio' ? [] : [[
          { text: '🎬 ٣٦٠', callback_data: 'v:dl:' + job.id + ':360' },
          { text: '🎬 ٧٢٠', callback_data: 'v:dl:' + job.id + ':720' }
        ]]
      });
      return;
    }
    const caption = esc(job.title).slice(0, 900) + '\n📥 ' + siteOf(job.url);
    await uploadFile(api, chatId, file, mode, caption);
    await edit(api, chatId, messageId, {
      text: '✅ تم.\n\nابعت لينك تاني لو عايز فيديو كمان.',
      keyboard: [[{ text: '🎬 فيديو تاني', callback_data: 'v:back' }]]
    }).catch(() => {});
  } catch (e) {
    await edit(api, chatId, messageId, {
      text: '⚠️ ' + explain(e.message),
      keyboard: [[{ text: '🔁 جرب تاني', callback_data: 'v:dl:' + job.id + ':' + mode }]]
    }).catch(() => {});
  } finally {
    running--;
    jobs.delete(job.id);
    try { fs.rmSync(outdir, { recursive: true, force: true }); } catch {}
  }
}

module.exports = {
  id: 'video',
  emoji: '🎬',
  label: 'تحميل فيديو',
  blurb: 'أي حد يبعت لينك فيديو، البوت ينزّله ويبعته',
  usage: 'ابعت لينك فيديو وهتلاقي اختيارات الجودة.',
  start,
  async onMessage({ api, msg }) {
    const chatId = msg.chat.id;
    const text = (msg.text || '').trim();
    if (text === '/help' || text === '/about') return send(api, chatId, helpView());
    const m = text.match(URL_RE);
    if (m) return handleLink(api, chatId, m[0]);
    return send(api, chatId, start());
  },
  async onCallback({ api, cb }) {
    const chatId = cb.message.chat.id;
    const mid = cb.message.message_id;
    const data = cb.data || '';
    if (data === 'v:help') { await ack(api, cb.id); return edit(api, chatId, mid, helpView()).catch(() => {}); }
    if (data === 'v:back') { await ack(api, cb.id); return edit(api, chatId, mid, start()).catch(() => {}); }
    if (data.startsWith('v:dl:')) {
      const p = data.split(':');
      const job = jobs.get(p[2]);
      await ack(api, cb.id);
      if (!job) {
        return edit(api, chatId, mid, {
          text: '⌛ اللينك ده انتهت صلاحيته. ابعت اللينك تاني.',
          keyboard: [[{ text: '🔁 ابعت لينك جديد', callback_data: 'v:back' }]]
        }).catch(() => {});
      }
      if (p[3] === 'cancel') {
        jobs.delete(p[2]);
        return edit(api, chatId, mid, { text: '❌ اتلغى.', keyboard: [[{ text: '🎬 فيديو تاني', callback_data: 'v:back' }]] }).catch(() => {});
      }
      if (running >= CONCURRENCY) {
        return edit(api, chatId, mid, { text: '⏳ فيه فيديوهات بتتنزل دلوقتي. جرب بعد شوية.', keyboard: [] }).catch(() => {});
      }
      return runJob(api, chatId, job, p[3], mid);
    }
    await ack(api, cb.id);
  }
};
