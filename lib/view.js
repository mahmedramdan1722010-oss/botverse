'use strict';

function markup(view) {
  return view && view.keyboard ? { inline_keyboard: view.keyboard } : undefined;
}

async function send(api, chatId, view, extra) {
  return api('sendMessage', Object.assign({
    chat_id: chatId,
    text: view.text,
    parse_mode: 'HTML',
    disable_web_page_preview: true,
    reply_markup: markup(view)
  }, extra || {}));
}

async function edit(api, chatId, messageId, view) {
  try {
    return await api('editMessageText', {
      chat_id: chatId,
      message_id: messageId,
      text: view.text,
      parse_mode: 'HTML',
      disable_web_page_preview: true,
      reply_markup: markup(view)
    });
  } catch (e) {
    if (String(e.description || e.message).includes('message is not modified')) return null;
    throw e;
  }
}

async function ack(api, callbackId, text) {
  try {
    await api('answerCallbackQuery', { callback_query_id: callbackId, text: text || undefined });
  } catch { /* ignore */ }
}

module.exports = { send, edit, ack, markup };
