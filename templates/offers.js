'use strict';
/* قالب عروض الباقات — نفس كود بوت عروض الباقات بتاع حمو، متحوّل لقالب بيشتغل جوّه BOTVERSE.
   بيعرض الباقات الرسمية بس: الاسم، السعر، الصلاحية، ولينك صفحة الشركة. */

const DATA = require('./offers-data.json');
const { send, edit, ack } = require('../lib/view');

const money = (n) => String(n) + ' جنيه';
const carrierById = (id) => DATA.carriers.find((c) => c.id === id);
const CAT_EMOJI = { internet: '🌐', minutes: '📞', social: '💬' };

function updatedLine() {
  return '🕒 <b>آخر تحديث للأسعار:</b> ' + DATA.updated_label;
}

function mainView() {
  const rows = [];
  const cs = DATA.carriers;
  for (let i = 0; i < cs.length; i += 2) {
    rows.push(cs.slice(i, i + 2).map((c) => ({ text: c.emoji + ' ' + c.name, callback_data: 'c:' + c.id })));
  }
  rows.push([{ text: '🕒 آخر تحديث', callback_data: 'u' }, { text: 'ℹ️ البوت بيعمل إيه', callback_data: 'a' }]);
  return {
    text:
      'أهلاً بيك 👋\n\n' +
      'البوت ده بيعرض <b>الباقات الرسمية</b> للموبايل من اورنج واتصالات وفودافون وWE: الاسم، السعر، الصلاحية، ولينك صفحة الشركة تشتري منها.\n\n' +
      'إحنا مش بنبيع ومش بنفعّل أي حاجة، و<b>عمرنا ما بنطلب</b> رقم موبايل أو باسورد أو كود تحقق.\n\n' +
      updatedLine() +
      '\n⚠️ الأسعار والشروط ممكن تتغير من الشركة في أي وقت، والشراء من موقع الشركة نفسه.' +
      '\n\nاختار الشركة:',
    keyboard: rows
  };
}

function carrierView(id) {
  const c = carrierById(id);
  if (!c) return mainView();
  const rows = [];
  for (const key of ['internet', 'minutes', 'social']) {
    const cat = c.categories[key];
    if (!cat) continue;
    const n = cat.bundles.length;
    rows.push([{
      text: CAT_EMOJI[key] + ' ' + cat.label + (n ? ' (' + n + ')' : ' — قريباً'),
      callback_data: 'k:' + c.id + ':' + key
    }]);
  }
  rows.push([{ text: '🌐 صفحة الشركة الرسمية', url: c.site }]);
  rows.push([{ text: '⬅️ رجوع', callback_data: 'm' }]);
  return { text: c.emoji + ' <b>' + c.name + '</b>\n\nاختار القسم اللي يهمك:', keyboard: rows };
}

function categoryView(id, key) {
  const c = carrierById(id);
  if (!c || !c.categories[key]) return mainView();
  const cat = c.categories[key];
  if (!cat.bundles.length) {
    return {
      text: c.emoji + ' <b>' + c.name + '</b> — ' + CAT_EMOJI[key] + ' ' + cat.label + '\n\n' +
        'مفيش باقات في القسم ده قدرت أتأكد من سعرها من الموقع الرسمي لحد دلوقتي.\n' +
        'أحسن ما أحط رقم مش متأكد منه، سيبته فاضي — هيتضاف أول ما يتأكد.\n\n' + updatedLine(),
      keyboard: [
        [{ text: '🌐 صفحة الشركة الرسمية', url: c.site }],
        [{ text: '⬅️ رجوع', callback_data: 'c:' + c.id }]
      ]
    };
  }
  const rows = cat.bundles.map((b) => [{
    text: b.name + ' — ' + money(b.price) + ' / ' + b.validity,
    callback_data: 'b:' + c.id + ':' + key + ':' + b.id
  }]);
  rows.push([{ text: '⬅️ رجوع', callback_data: 'c:' + c.id }]);
  return {
    text: c.emoji + ' <b>' + c.name + '</b> — ' + CAT_EMOJI[key] + ' ' + cat.label + '\n\n' +
      'اختار الباقة (' + cat.bundles.length + ' باقة):\n' + updatedLine(),
    keyboard: rows
  };
}

function bundleView(id, key, bid) {
  const c = carrierById(id);
  if (!c) return mainView();
  const cat = c.categories[key];
  const b = cat && cat.bundles.find((x) => x.id === bid);
  if (!b) return categoryView(id, key);
  const lines = [
    c.emoji + ' <b>' + c.name + '</b> — ' + cat.label,
    '',
    '📦 <b>' + b.name + '</b>',
    '💰 السعر: <b>' + money(b.price) + '</b>',
    '⏳ الصلاحية: ' + b.validity,
    b.desc ? '📄 ' + b.desc : null,
    b.code ? '☎️ كود الاشتراك: <code>' + b.code + '</code>' : null,
    '',
    '🔗 التفاصيل والشراء من صفحة الشركة نفسها (الزرار تحت) — الأسعار والشروط ممكن تتغير من الشركة في أي وقت.',
    '🕒 السعر ده متقرأ من الموقع الرسمي يوم <b>' + DATA.updated_label + '</b>.',
    '🔗 المصدر: ' + b.url,
    '',
    '⚠️ البوت مش بيفعّل حاجة ومش بيطلب منك رقم ولا باسورد ولا كود تحقق.'
  ].filter(Boolean);
  return {
    text: lines.join('\n'),
    keyboard: [
      [{ text: '🌐 افتح صفحة الشركة', url: b.url }],
      [{ text: '⬅️ رجوع للقائمة', callback_data: 'k:' + c.id + ':' + key }]
    ]
  };
}

function updatedView() {
  return {
    text: '🕒 <b>آخر تحديث للأسعار:</b> ' + DATA.updated_label + '\n\n' + DATA.note + '\n\n' +
      DATA.carriers.map((c) => {
        const n = ['internet', 'minutes', 'social']
          .reduce((s, k) => s + (c.categories[k] ? c.categories[k].bundles.length : 0), 0);
        return c.emoji + ' ' + c.name + ': ' + n + ' باقة';
      }).join('\n'),
    keyboard: [[{ text: '⬅️ رجوع', callback_data: 'm' }]]
  };
}

function aboutView() {
  return {
    text:
      'ℹ️ <b>البوت ده بيعمل إيه</b>\n\n' +
      '• بيعرض الباقات الرسمية للشركات الأربعة: الاسم، السعر بالجنيه، الصلاحية، ولينك صفحة الشركة.\n' +
      '• كل سعر مكتوب جنبه تاريخ قراءته من الموقع الرسمي.\n' +
      '• لو سعر باقة مش متأكدين منه، الباقة مش بتتعرض.\n\n' +
      '<b>اللي البوت عمره ما بيعمله:</b>\n' +
      '• مش بيطلب رقم موبايل، ولا باسورد حساب، ولا كود تحقق OTP.\n' +
      '• مش بيدخل على حسابك، ومش بيفعّل أي باقة بدالك.\n' +
      '• مش بيوعد بإنترنت مجاني ولا باقات «تم تفعيلها».\n\n' +
      'أي حد يطلب منك رقمك أو الباسورد باسم البوت ده — يبقى مش إحنا.',
    keyboard: [[{ text: '⬅️ رجوع', callback_data: 'm' }]]
  };
}

module.exports = {
  id: 'offers',
  emoji: '📱',
  label: 'عروض الباقات',
  blurb: 'باقات الموبايل في مصر: السعر والصلاحية ولينك الشركة',
  usage: 'ابعت /start واختار الشركة.',
  start() { return mainView(); },
  async onMessage({ api, msg }) {
    const chatId = msg.chat.id;
    const text = (msg.text || '').trim();
    if (text === '/help' || text === '/about') return send(api, chatId, aboutView());
    if (text === '/prices' || text === '/update') return send(api, chatId, updatedView());
    return send(api, chatId, mainView());
  },
  async onCallback({ api, cb }) {
    const chatId = cb.message.chat.id;
    const mid = cb.message.message_id;
    const data = cb.data || '';
    let v;
    if (data === 'm') v = mainView();
    else if (data === 'u') v = updatedView();
    else if (data === 'a') v = aboutView();
    else if (data.startsWith('c:')) v = carrierView(data.split(':')[1]);
    else if (data.startsWith('k:')) v = categoryView(data.split(':')[1], data.split(':')[2]);
    else if (data.startsWith('b:')) {
      const p = data.split(':');
      v = bundleView(p[1], p[2], p[3]);
    } else v = mainView();
    await ack(api, cb.id);
    try { await edit(api, chatId, mid, v); } catch { await send(api, chatId, v); }
  }
};
