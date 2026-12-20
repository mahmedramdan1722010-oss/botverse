'use strict';
/* نفس ستايل أزرار بوتات حمو: style = success / primary / danger
   أحمر للحاجات الخطيرة بس (حذف / إيقاف / إلغاء)، والباقي بالتبادل أزرق وأخضر. */

const DANGER_RE = /delete|remove|clear|reset|cancel|stop|block|ban|wipe|danger|broken|unsupported|disabled|\u062d\u0630\u0641|\u0627\u0645\u0633\u062d|\u0645\u0633\u062d|\u0625\u0644\u063a\u0627\u0621|\u0627\u0644\u063a\u0627\u0621|\u0623\u0648\u0642\u0641|\u0625\u064a\u0642\u0627\u0641|\u0627\u064a\u0642\u0627\u0641|\u0628\u0644\u0651\u063a|\u0628\u0644\u0627\u063a|\u062e\u0637\u0631|\u0645\u0634 \u0645\u062f\u0639\u0648\u0645|\u063a\u064a\u0631 \u0645\u062f\u0639\u0648\u0645|\u0645\u062a\u0639\u0637\u0644|\u0645\u0634 \u0634\u063a\u0627\u0644|\u0645\u0634\u0643\u0644\u0629|\u062a\u0639\u0630\u0651\u0631/i;
const SAFE_CYCLE = ['primary', 'success'];

function isDanger(btn) {
  const hay = String(btn.text || '') + ' ' + String(btn.callback_data || '') + ' ' + String(btn.url || '');
  return DANGER_RE.test(hay);
}

function paintMarkup(markup) {
  if (!markup || !Array.isArray(markup.inline_keyboard)) return markup;
  const rows = [];
  for (let r = 0; r < markup.inline_keyboard.length; r++) {
    const row = markup.inline_keyboard[r];
    const list = Array.isArray(row) ? row : [row];
    const out = [];
    for (const btn of list) {
      if (!btn || typeof btn !== 'object' || btn.style !== undefined) { out.push(btn); continue; }
      out.push(Object.assign({}, btn, { style: isDanger(btn) ? 'danger' : SAFE_CYCLE[r % SAFE_CYCLE.length] }));
    }
    rows.push(out);
  }
  return Object.assign({}, markup, { inline_keyboard: rows });
}

function paint(payload) {
  if (payload && payload.reply_markup) payload.reply_markup = paintMarkup(payload.reply_markup);
  return payload;
}

module.exports = { paintMarkup, paint, isDanger };
