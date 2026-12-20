'use strict';
/* بوت الصانع: بيوَدّي المستخدم في ٣ خطوات — يختار قالب، ياخد توكن من BotFather، يبعته، والبوت بتاعه يشتغل. */

const crypto = require('crypto');
const store = require('./lib/store');
const templates = require('./templates');
const { call } = require('./lib/tg');
const { send, edit, ack } = require('./lib/view');
const { encrypt } = require('./lib/crypto');

const ADMIN_IDS = (process.env.ADMIN_IDS || '').split(',').map((s) => s.trim()).filter(Boolean);
const CAP = parseInt(process.env.MAX_BOTS || '50', 10);
const PER_USER = parseInt(process.env.MAX_PER_USER || '2', 10);
const TOKEN_RE = /^\d{6,12}:[A-Za-z0-9_-]{30,}$/;
// وضع العرض: مفيش تسجيل بوتات ومفيش استلام توكنات في الشات
const DEMO = (process.env.DEMO_MODE || '1') === '1';

const pending = new Map();        // chatId -> templateId المختار
const pendingToken = new Map();   // chatId -> التوكن (في الذاكرة بس، عمره ما بيتكتب في لوج)
const pendingConfirm = new Map(); // chatId -> {token, tplId, url} لو البوت مربوط بخدمة تانية

const BASE = () => (process.env.PUBLIC_BASE || process.env.RENDER_EXTERNAL_URL || '').replace(/\/$/, '');
const isAdmin = (id) => ADMIN_IDS.includes(String(id));

function esc(s) {
  return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function startView(userId) {
  if (DEMO) {
    const rows = [
      [
        { text: '🎬 شوف تحميل الفيديو', callback_data: 'demo:video' },
        { text: '📱 شوف العروض', callback_data: 'demo:offers' }
      ],
      [
        { text: 'ℹ️ إزاي هيشتغل', callback_data: 'how' },
        { text: '⚖️ الشروط', callback_data: 'terms' }
      ]
    ];
    if (isAdmin(userId)) rows.push([{ text: '🛠 لوحة الإدارة', callback_data: 'adm:panel' }]);
    return {
      text:
        'أهلاً بيك 👋\n\n' +
        'أنا <b>BOTVERSE</b> — بوت بيعمل بوتات تيليجرام من قوالب جاهزة.\n\n' +
        '🚧 <b>وضع العرض:</b> لسه مش بنسجّل بوتات. تقدر تشوف القوالب هنا، والتسجيل هيتفتح بتدفق إعداد آمن على صفحة محمية — <b>مش بلزق توكن في الشات</b>.\n\n' +
        '⚠️ أي حد يطلب منك تلزق توكن BotFather في شات — متعملش كده. ولو توكن اتسرب في أي شات، اعمله /revoke في @BotFather فورًا.\n\n' +
        '⚖️ أي بوت بيتعمل من الخدمة مسؤولية صاحبه، وملتزم بقواعد تيليجرام.',
      keyboard: rows
    };
  }
  const rows = [
    [
      { text: '🚀 اعمل بوتي', callback_data: 'new' },
      { text: '🤖 البوتات بتاعي', callback_data: 'mine' }
    ],
    [
      { text: 'ℹ️ إزاي بيشتغل', callback_data: 'how' },
      { text: '⚖️ الشروط', callback_data: 'terms' }
    ]
  ];
  if (isAdmin(userId)) rows.push([{ text: '🛠 لوحة الإدارة', callback_data: 'adm:panel' }]);
  return {
    text:
      'أهلاً بيك 👋\n\n' +
      'أنا <b>BOTVERSE</b> — بعملك بوت تيليجرام شغال في ٣ خطوات:\n\n' +
      '١️⃣ تختار شكل البوت (قالب)\n' +
      '٢️⃣ تفتح @BotFather وتاخد توكن البوت بتاعك\n' +
      '٣️⃣ تسجّله من صفحة الإعداد المحمية — وبوتك يشتغل على طول\n\n' +
      'مفيش كود، ومفيش سيرفر، ومفيش فلوس.\n\n' +
      '⚖️ باستخدامك الخدمة أنت مسؤول عن بوتك وملتزم بقواعد تيليجرام: مفيش محتوى مخالف ولا سبام. أي بوت مخالف بيتوقف.',
    keyboard: rows
  };
}

function demoView(tpl) {
  const inner = tpl.start();
  return {
    text:
      '👁 <b>معاينة: ' + tpl.emoji + ' ' + tpl.label + '</b>\n\n' +
      'دي بالظبط شاشة البوت اللي هيتعمل من القالب ده. البوت ده لسه مش بتاعك — معاينة بس.\n\n' +
      '— — —\n\n' + inner.text,
    keyboard: [[{ text: '⬅️ رجوع للقوالب', callback_data: 'new' }]]
  };
}

function templatesView() {
  const rows = templates.list.map((t) => [{
    text: t.emoji + ' ' + t.label,
    callback_data: (DEMO ? 'demo:' : 'tpl:') + t.id
  }]);
  rows.push([{ text: '⬅️ رجوع', callback_data: 'back' }]);
  return {
    text:
      (DEMO ? 'القوالب المتاحة 👇 (معاينة — مش تسجيل)\n\n' : 'اختار القالب 👇\n\n') +
      templates.list.map((t) => t.emoji + ' <b>' + t.label + '</b>\n' + t.blurb).join('\n\n'),
    keyboard: rows
  };
}

function termsView() {
  return {
    text:
      '⚖️ <b>الشروط — باختصار</b>\n\n' +
      '• البوت اللي بتعمله هنا مسؤوليتك أنت، والتوكن بتاعه عندك.\n' +
      '• ممنوع تستخدمه في: سبام، إعلانات مزعجة، محتوى مخالف لقواعد تيليجرام، انتحال شخصية، أو أي حاجة بتضر الناس.\n' +
      '• ممنوع تخالف حقوق النشر أو تستخدمه في تحميل محتوى مش مسموح لك بيه.\n' +
      '• إحنا بنحتفظ بالتوكن مشفّر عشان البوت يفضل شغال. مش بنعرضه ولا بنقراه في أي لوج.\n' +
      '• أي بوت مخالف بيتوقف من غير إشعار.\n\n' +
      'تيليجرام نفسها بتمنع البوتات اللي بتخالف شروطها، وده ممكن يخلي الحساب نفسه يتقفل.',
    keyboard: [[{ text: '✅ تمام', callback_data: 'back' }]]
  };
}

function howView() {
  return {
    text:
      'ℹ️ <b>إزاي BOTVERSE بيشتغل</b>\n\n' +
      '١. تختار قالب من الاتنين.\n' +
      '٢. تفتح @BotFather في تيليجرام → /newbot → تختار اسم ويوزرنيم → تاخد التوكن.\n' +
      '٣. تسجّله من صفحة إعداد محمية على الموقع (مش في الشات). الخدمة بتتأكد منه مع تيليجرام، بتربط ويب هوك البوت بمسار سرّي مخصص للبوت ده، وبعدها بيشتغل.\n\n' +
      (DEMO ? '🚧 التسجيل مقفول دلوقتي — وضع عرض بس.\n\n' : '') +
      'بعد كده أي حد يفتح بوتك يلاقيه شغال — من غير ما تفتح سيرفر ولا تدفع.\n\n' +
      '• تقدر توقف بوتك أو تحذفه في أي وقت من /my.\n' +
      '• الحد: ' + PER_USER + ' بوت لكل شخص، و' + CAP + ' بوت للخدمة كلها.\n\n' +
      '🔒 التوكن سر البوت. أنا بمسح رسالتك اللي فيها التوكن بعد ما أستلمه، وبخزنه مشفّر.',
    keyboard: [[{ text: '🚀 يلا نعمل بوت', callback_data: 'new' }]]
  };
}

function askTokenView(tpl) {
  return {
    text:
      'تمام، اخترت ' + tpl.emoji + ' <b>' + tpl.label + '</b>\n\n' +
      'دلوقتي هات التوكن بتاعك:\n\n' +
      '١. افتح @BotFather\n' +
      '٢. ابعت /newbot\n' +
      '٣. اختار اسم للبوت، وبعدين يوزرنيم ينتهي بـ <code>bot</code>\n' +
      '٤. هيبعتلك سطر فيه التوكن — انسخه وابعته هنا في رسالة\n\n' +
      '🔒 مش هعرضه ولا هكتبه في أي لوج، وهمسح رسالتك بعد ما أستلمه.',
    keyboard: [
      [{ text: '🤖 افتح BotFather', url: 'https://t.me/BotFather' }],
      [{ text: '⬅️ رجوع', callback_data: 'back' }]
    ]
  };
}

function botLines(bot) {
  const tpl = templates.get(bot.template);
  return (tpl ? tpl.emoji + ' ' : '') + '<b>@' + esc(bot.username) + '</b>\n' +
    '📦 ' + (tpl ? tpl.label : bot.template) + '\n' +
    '📊 ' + (bot.status === 'live' ? 'شغال ✅' : 'موقوف ⏸');
}

function myBotsView(bots) {
  if (!bots.length) {
    return {
      text: 'مفيش بوتات ليك لحد دلوقتي.\n\nاعمل أول بوت في ٣ خطوات 👇',
      keyboard: [[{ text: '🚀 اعمل بوت', callback_data: 'new' }]]
    };
  }
  const rows = [];
  for (const b of bots) {
    rows.push([
      { text: '🔗 فتح', url: 'https://t.me/' + b.username },
      b.status === 'live'
        ? { text: '⏹ إيقاف', callback_data: 'b:stop:' + b.key }
        : { text: '▶️ تشغيل', callback_data: 'b:run:' + b.key }
    ]);
    rows.push([{ text: '🗑 حذف @' + b.username, callback_data: 'b:del:' + b.key }]);
  }
  rows.push([{ text: '🚀 بوت جديد', callback_data: 'new' }]);
  return {
    text: '🤖 <b>البوتات بتاعتك</b> (' + bots.length + ' من ' + PER_USER + ')\n\n' +
      bots.map(botLines).join('\n\n'),
    keyboard: rows
  };
}

function successView(bot) {
  const tpl = templates.get(bot.template);
  return {
    text:
      '✅ <b>بوتك شغال!</b>\n\n' +
      '🤖 @' + esc(bot.username) + '\n' +
      '📦 القالب: ' + (tpl ? tpl.emoji + ' ' + tpl.label : bot.template) + '\n' +
      '🔗 https://t.me/' + bot.username + '\n\n' +
      (tpl ? 'جرّبه: ' + tpl.usage + '\n\n' : '') +
      '⚠️ خلي التوكن سر. لو حسّيت إنه اتسرب، اعمل /revoke في @BotFather وقولي أظبطه من جديد.',
    keyboard: [
      [{ text: '🔗 افتح البوت', url: 'https://t.me/' + bot.username }],
      [{ text: '🤖 البوتات بتاعي', callback_data: 'mine' }]
    ]
  };
}

function adminPanelView(state) {
  const bots = store.allBots(state);
  const live = bots.filter((b) => b.status === 'live').length;
  return {
    text:
      '🛠 <b>لوحة الإدارة</b>\n\n' +
      'البوتات المستضافة: <b>' + bots.length + '</b> / ' + CAP + '\n' +
      'شغالة دلوقتي: <b>' + live + '</b>\n' +
      'موقوفة: <b>' + (bots.length - live) + '</b>\n' +
      'مستخدمين: <b>' + Object.keys(state.users || {}).length + '</b>',
    keyboard: [
      [{ text: '📋 كل البوتات', callback_data: 'adm:list:0' }],
      [{ text: '⏹ إيقاف الكل', callback_data: 'adm:stopall' }]
    ]
  };
}

function adminListView(state, page) {
  const bots = store.allBots(state).sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
  const per = 8;
  const pages = Math.max(1, Math.ceil(bots.length / per));
  const p = Math.min(Math.max(0, page), pages - 1);
  const slice = bots.slice(p * per, p * per + per);
  const rows = [];
  for (const b of slice) {
    rows.push([{ text: '🔗 @' + b.username, url: 'https://t.me/' + b.username }]);
    rows.push([
      b.status === 'live'
        ? { text: '⏹ إيقاف @' + b.username, callback_data: 'adm:stop:' + b.key }
        : { text: '▶️ تشغيل @' + b.username, callback_data: 'adm:run:' + b.key }
    ]);
    rows.push([{ text: '🗑 حذف @' + b.username, callback_data: 'adm:del:' + b.key }]);
  }
  if (pages > 1) {
    const nav = [];
    if (p > 0) nav.push({ text: '⬅️', callback_data: 'adm:list:' + (p - 1) });
    nav.push({ text: (p + 1) + '/' + pages, callback_data: 'adm:list:' + p });
    if (p < pages - 1) nav.push({ text: '➡️', callback_data: 'adm:list:' + (p + 1) });
    rows.push(nav);
  }
  rows.push([{ text: '⬅️ رجوع', callback_data: 'adm:panel' }]);
  const text = bots.length
    ? '📋 <b>البوتات</b> (' + bots.length + ')\n\n' + slice.map((b) =>
        (b.status === 'live' ? '✅' : '⏸') + ' @' + esc(b.username) + ' — ' +
        (templates.get(b.template) ? templates.get(b.template).label : b.template) +
        ' — مالك: <code>' + esc(b.ownerId) + '</code>').join('\n')
    : 'مفيش بوتات مستضافة.';
  return { text, keyboard: rows };
}

async function tgFor(bot) {
  return require('./lib/tg').bind(require('./lib/crypto').decrypt(bot.tokenEnc));
}

async function setBotStatus(bot, status) {
  const api = await tgFor(bot);
  if (status === 'live') {
    await api('setWebhook', {
      url: bot.webhookUrl,
      secret_token: bot.secret,
      allowed_updates: ['message', 'callback_query'],
      drop_pending_updates: true
    });
    const info = await api('getWebhookInfo', {});
    if (!info || info.url !== bot.webhookUrl) throw new Error('الويب هوك مش اتسجل');
  } else {
    await api('deleteWebhook', { drop_pending_updates: true });
  }
  await store.mutate((s) => {
    const b = s.bots[bot.key];
    if (b) { b.status = status; b.statusAt = new Date().toISOString(); }
  });
}

async function removeBot(bot) {
  try {
    const api = await tgFor(bot);
    await api('deleteWebhook', { drop_pending_updates: true });
  } catch { /* التوكن ممكن يكون متلغي */ }
  await store.mutate((s) => { delete s.bots[bot.key]; });
}

async function onboard(api, chatId, userId, userName, token, tplId, opts) {
  const tpl = templates.get(tplId);
  if (!tpl) return send(api, chatId, templatesView());

  const state = await store.load(true);
  const all = store.allBots(state);
  if (all.length >= CAP) {
    return send(api, chatId, {
      text: '🚧 <b>الخدمة مليانة دلوقتي</b>\n\nوصلنا الحد الأقصى (' + CAP + ' بوت مستضاف).\nمش هقدر أستضيف بوت جديد لحد ما حد يشيل بوت قديم. جرب تاني بعدين.',
      keyboard: [[{ text: '⬅️ رجوع', callback_data: 'back' }]]
    });
  }
  if (!TOKEN_RE.test(token)) {
    return send(api, chatId, {
      text: '⚠️ الشكل ده مش شكل توكن.\n\nالتوكن بيبقى كده: <code>123456789:AAxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx</code>\nانسخه من @BotFather زي ما هو وابعته في رسالة لوحده.',
      keyboard: [[{ text: '🤖 افتح BotFather', url: 'https://t.me/BotFather' }]]
    });
  }
  const mine = store.userBots(state, userId);
  if (mine.length >= PER_USER) {
    return send(api, chatId, {
      text: '⚠️ عندك ' + mine.length + ' بوت بالفعل — الحد لكل شخص ' + PER_USER + '.\nاقفل واحد الأول من /my وبعدين ابعت التوكن.',
      keyboard: [[{ text: '🤖 البوتات بتاعي', callback_data: 'mine' }]]
    });
  }

  let me;
  try {
    me = await call(token, 'getMe', {}, { timeout: 15000 });
  } catch (e) {
    if (e.code === 401 || e.code === 404) {
      return send(api, chatId, {
        text: '❌ تيليجرام رفض التوكن ده.\n\nمعناه إنه غلط أو متلغي. افتح @BotFather، ابعت /mybots، واختار بوتك → API Token، أو اعمل /newbot جديد، وابعت التوكن الصحيح.',
        keyboard: [[{ text: '🤖 افتح BotFather', url: 'https://t.me/BotFather' }]]
      });
    }
    return send(api, chatId, {
      text: '⚠️ مش قادر أوصل تيليجرام دلوقتي للتحقق من التوكن. جرب تاني بعد شوية.',
      keyboard: []
    });
  }

  const dup = all.find((b) => String(b.botId) === String(me.id));
  if (dup) {
    return send(api, chatId, {
      text: 'ℹ️ البوت <b>@' + esc(me.username) + '</b> متسجل عندنا بالفعل.\n\nشوفه من /my، أو احذفه الأول لو عايز تسجله من جديد.',
      keyboard: [[{ text: '🤖 البوتات بتاعي', callback_data: 'mine' }]]
    });
  }

  // لو البوت مربوط بخدمة تانية: مش بناخده بالعافية، بنسأل الأول
  if (!(opts && opts.confirmed)) {
    let hook = null;
    try { hook = await call(token, 'getWebhookInfo', {}); } catch { hook = null; }
    if (hook && hook.url && !String(hook.url).startsWith(BASE() + '/tg/')) {
      pendingConfirm.set(chatId, { token, tplId, url: hook.url });
      return send(api, chatId, {
        text: '⚠️ البوت <b>@' + esc(me.username) + '</b> مربوط دلوقتي بخدمة تانية:\n' +
          '<code>' + esc(hook.url) + '</code>\n\n' +
          'لو كمّلت، هيتم نقله لـBOTVERSE وهيتوقف عن الشغل على الخدمة القديمة.\n\nمتأكد؟',
        keyboard: [
          [{ text: '✅ انقله لـBOTVERSE', callback_data: 'confirm:yes' }],
          [{ text: '⬅️ إلغاء', callback_data: 'confirm:no' }]
        ]
      });
    }
  }

  const key = crypto.randomBytes(6).toString('hex');
  const secret = crypto.randomBytes(16).toString('hex');
  const url = BASE() + '/tg/' + key + '/' + secret;

  try {
    await call(token, 'setWebhook', {
      url,
      secret_token: secret,
      allowed_updates: ['message', 'callback_query'],
      drop_pending_updates: true
    });
  } catch (e) {
    return send(api, chatId, {
      text: '⚠️ التوكن صح (البوت @' + esc(me.username) + ') بس تيليجرام رفض تسجيل الويب هوك.\n\nالسبب: ' + esc(e.description || e.message) + '\n\nجرب تاني بعد شوية.',
      keyboard: []
    });
  }

  let info = null;
  try { info = await call(token, 'getWebhookInfo', {}); } catch { info = null; }
  if (!info || info.url !== url) {
    await call(token, 'deleteWebhook', { drop_pending_updates: true }).catch(() => {});
    return send(api, chatId, {
      text: '⚠️ الويب هوك مش اتسجل صح، فمش هقولك إن البوت شغال. جرب تاني بعد شوية.',
      keyboard: []
    });
  }

  const bot = {
    key,
    secret,
    ownerId: String(userId),
    ownerName: userName || '',
    template: tplId,
    botId: me.id,
    username: me.username || '',
    tokenEnc: encrypt(token),
    status: 'live',
    createdAt: new Date().toISOString(),
    webhookUrl: url
  };
  await store.mutate((s) => {
    s.bots[key] = bot;
    s.users[String(userId)] = s.users[String(userId)] || { name: userName || '', createdAt: new Date().toISOString() };
  });
  pending.delete(chatId);
  pendingToken.delete(chatId);
  pendingConfirm.delete(chatId);
  return send(api, chatId, successView(bot));
}

async function onMessage(api, msg) {
  const chatId = msg.chat.id;
  const fromId = msg.from ? msg.from.id : chatId;
  const userName = msg.from ? [msg.from.first_name, msg.from.last_name].filter(Boolean).join(' ') : '';
  const text = (msg.text || '').trim();

  const loginMatch = text.match(/^\/(?:start|login)(?:@\w+)?\s+login_([A-Za-z0-9]{16,64})$/);
  if (loginMatch) {
    const ok = require('./setup').confirmLogin(loginMatch[1], fromId);
    return send(api, chatId, {
      text: ok
        ? '✅ تمام، اتأكدت هويتك. ارجع لصفحة الإعداد في المتصفح وكمّل.'
        : '⌛ اللينك ده انتهت صلاحيته. افتح صفحة الإعداد من جديد.',
      keyboard: []
    });
  }
  if (text === '/start' || text === '/menu') { pending.delete(chatId); return send(api, chatId, startView(fromId)); }
  if (text === '/my' || text === '/bots') {
    const s = await store.load();
    return send(api, chatId, myBotsView(store.userBots(s, fromId)));
  }
  if (text === '/terms') return send(api, chatId, termsView());
  if (text === '/help') return send(api, chatId, howView());
  if (text === '/admin' || text === '/panel') {
    if (!isAdmin(fromId)) return send(api, chatId, startView(fromId));
    const s = await store.load(true);
    return send(api, chatId, adminPanelView(s));
  }

  if (TOKEN_RE.test(text)) {
    try { await api('deleteMessage', { chat_id: chatId, message_id: msg.message_id }); } catch { /* مش مشكلة */ }
    if (DEMO) {
      return send(api, chatId, {
        text: '⚠️ مسحت الرسالة.\n\n' +
          'إحنا <b>مش بنستلم توكنات في الشات</b> — لا هنا ولا في أي بوت. الرسالة بتفضل على سيرفرات تيليجرام، والحذف مش بيضمن اختفاءها.\n\n' +
          'لو التوكن ده حقيقي: افتح @BotFather → /revoke واعمله توكن جديد فورًا.\n\n' +
          'التسجيل هيتفتح بتدفق إعداد آمن على صفحة محمية، مربوط بصاحب البوت.',
        keyboard: [[{ text: 'ℹ️ إزاي هيشتغل', callback_data: 'how' }]]
      });
    }
    const tplId = pending.get(chatId);
    if (tplId) {
      return onboard(api, chatId, fromId, userName, text, tplId);
    }
    pendingToken.set(chatId, text);
    return send(api, chatId, {
      text: '📥 استلمت التوكن ومسحت الرسالة.\n\nاختار القالب الأول، وبعدها هكمّل على طول:',
      keyboard: templatesView().keyboard
    });
  }

  if (text.startsWith('/')) return send(api, chatId, startView(fromId));
  const waiting = pending.get(chatId);
  if (waiting) return send(api, chatId, askTokenView(templates.get(waiting)));
  return send(api, chatId, startView(fromId));
}

async function onCallback(api, cb) {
  const chatId = cb.message.chat.id;
  const mid = cb.message.message_id;
  const fromId = cb.from ? cb.from.id : chatId;
  const userName = cb.from ? [cb.from.first_name, cb.from.last_name].filter(Boolean).join(' ') : '';
  const data = cb.data || '';
  const show = async (view) => {
    await ack(api, cb.id);
    try { await edit(api, chatId, mid, view); } catch { await send(api, chatId, view); }
  };

  if (data === 'confirm:yes' || data === 'confirm:no') {
    const held = pendingConfirm.get(chatId);
    pendingConfirm.delete(chatId);
    if (!held || data === 'confirm:no') {
      pending.delete(chatId);
      pendingToken.delete(chatId);
      await ack(api, cb.id, data === 'confirm:no' ? 'اتلغى' : '');
      return show(startView(fromId));
    }
    await ack(api, cb.id, 'بنقله...');
    return onboard(api, chatId, fromId, userName, held.token, held.tplId, { confirmed: true });
  }
  if (data === 'new') { await ack(api, cb.id); return show(templatesView()); }
  if (data === 'how') return show(howView());
  if (data === 'terms') return show(termsView());
  if (data === 'back') { pending.delete(chatId); return show(startView(fromId)); }
  if (data === 'mine') {
    const s = await store.load(true);
    return show(myBotsView(store.userBots(s, fromId)));
  }

  if (data.startsWith('demo:')) {
    const tpl = templates.get(data.slice(5));
    await ack(api, cb.id);
    return show(tpl ? demoView(tpl) : templatesView());
  }
  if (data.startsWith('tpl:')) {
    if (DEMO) {
      const tpl0 = templates.get(data.slice(4));
      await ack(api, cb.id);
      return show(tpl0 ? demoView(tpl0) : templatesView());
    }
    const tpl = templates.get(data.slice(4));
    if (!tpl) return show(templatesView());
    const held = pendingToken.get(chatId);
    if (held) {
      pendingToken.delete(chatId);
      await ack(api, cb.id);
      return onboard(api, chatId, fromId, userName, held, tpl.id);
    }
    pending.set(chatId, tpl.id);
    return show(askTokenView(tpl));
  }

  if (data.startsWith('b:')) {
    const [, action, key] = data.split(':');
    const s = await store.load(true);
    const bot = s.bots[key];
    if (!bot) return show(myBotsView(store.userBots(s, fromId)));
    if (String(bot.ownerId) !== String(fromId) && !isAdmin(fromId)) {
      return show(myBotsView(store.userBots(s, fromId)));
    }
    if (action === 'del') {
      await ack(api, cb.id);
      return show({
        text: 'متأكد إنك عايز تحذف بوت <b>@' + esc(bot.username) + '</b>؟\n\nهيتوقف فوراً وهيتشال من الخدمة. التوكن هيتحذف من عندنا (البوت نفسه في تيليجرام مش هيتحذف — ده من @BotFather).',
        keyboard: [
          [{ text: '🗑 أيوه احذفه', callback_data: 'b:del2:' + key }],
          [{ text: '⬅️ لا، رجوع', callback_data: 'mine' }]
        ]
      });
    }
    if (action === 'del2') {
      await ack(api, cb.id, 'اتحذف');
      await removeBot(bot);
      const s2 = await store.load(true);
      return show(myBotsView(store.userBots(s2, fromId)));
    }
    if (action === 'stop' || action === 'run') {
      const next = action === 'stop' ? 'stopped' : 'live';
      try {
        await setBotStatus(bot, next);
        await ack(api, cb.id, next === 'live' ? 'شغال' : 'اتوقف');
      } catch (e) {
        await ack(api, cb.id, 'مش عارف أظبطه دلوقتي');
      }
      const s2 = await store.load(true);
      return show(myBotsView(store.userBots(s2, fromId)));
    }
  }

  if (data.startsWith('adm:')) {
    if (!isAdmin(fromId)) return show(startView(fromId));
    const parts = data.split(':');
    if (parts[1] === 'panel') {
      const s = await store.load(true);
      return show(adminPanelView(s));
    }
    if (parts[1] === 'list') {
      const s = await store.load(true);
      return show(adminListView(s, parseInt(parts[2] || '0', 10)));
    }
    if (parts[1] === 'stopall') {
      await ack(api, cb.id);
      const s = await store.load(true);
      const live = store.allBots(s).filter((b) => b.status === 'live');
      return show({
        text: '⚠️ هتوقف <b>' + live.length + '</b> بوت شغال دلوقتي (كل البوتات المستضافة).\n\nمتأكد؟',
        keyboard: [
          [{ text: '⏹ أيوه أوقف الكل', callback_data: 'adm:stopall2' }],
          [{ text: '⬅️ رجوع', callback_data: 'adm:panel' }]
        ]
      });
    }
    if (parts[1] === 'stopall2') {
      await ack(api, cb.id, 'بوقف الكل...');
      const s = await store.load(true);
      const live = store.allBots(s).filter((b) => b.status === 'live');
      let stopped = 0;
      for (const b of live) {
        try { await setBotStatus(b, 'stopped'); stopped++; } catch { /* skip */ }
      }
      const s2 = await store.load(true);
      await show({
        text: '⏹ اتوقف <b>' + stopped + '</b> بوت من ' + live.length + '.',
        keyboard: [[{ text: '⬅️ رجوع للوحة', callback_data: 'adm:panel' }]]
      });
      return;
    }
    if (parts[1] === 'stop' || parts[1] === 'run' || parts[1] === 'del') {
      const key = parts[2];
      const s = await store.load(true);
      const bot = s.bots[key];
      if (!bot) return show(adminListView(s, 0));
      if (parts[1] === 'del') {
        await ack(api, cb.id, 'اتحذف');
        await removeBot(bot);
      } else {
        try {
          await setBotStatus(bot, parts[1] === 'stop' ? 'stopped' : 'live');
          await ack(api, cb.id, parts[1] === 'stop' ? 'اتوقف' : 'شغال');
        } catch { await ack(api, cb.id, 'فشل'); }
      }
      const s2 = await store.load(true);
      return show(adminListView(s2, 0));
    }
  }

  await ack(api, cb.id);
}

async function handleUpdate(api, update) {
  if (update.message) return onMessage(api, update.message);
  if (update.callback_query) return onCallback(api, update.callback_query);
}

module.exports = { handleUpdate, startView, myBotsView, adminPanelView, TOKEN_RE };
