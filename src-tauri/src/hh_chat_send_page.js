// B795: one reply in the candidate's hh.ru chat, by the request hh.ru's own chat client sends
// (study: B795-hh-send-study.md). The page is the response list, never a chat page. The script is
// polled: a call that may start sends the request, later calls only report it. A document that was
// replaced meanwhile has no record, and nothing is sent again.
/* eslint-disable no-undef -- two placeholders are replaced with JSON literals by the app. */
(function () {
  var request = __REQUEST__;
  var runs = (window.__oqChatSend = window.__oqChatSend || {});
  var key = request.idempotencyKey;
  if (runs[key]) return { code: runs[key] };
  if (!__MAY_START__) return { code: 'unknown' };
  if (location.origin !== 'https://hh.ru') return { code: 'foreign_page' };
  if (document.querySelector('[data-qa*="captcha"]')) return { code: 'captcha' };
  var token = /(?:^|;\s*)_xsrf=([^;]+)/.exec(document.cookie);
  if (!document.querySelector(__SIGNED_IN_SELECTOR__) || !token) return { code: 'logged_out' };
  runs[key] = 'waiting';
  var settle = function (code) {
    runs[key] = code;
  };
  fetch('https://chatik.hh.ru/chatik/api/send', {
    method: 'POST',
    credentials: 'include',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      'X-Xsrftoken': decodeURIComponent(token[1]),
    },
    body: JSON.stringify({
      chatId: Number(request.chatId),
      idempotencyKey: key,
      text: request.text,
    }),
  }).then(
    function (response) {
      settle(response.ok ? 'sent' : response.status === 403 ? 'refused' : 'error');
    },
    // The request may or may not have reached hh.ru: the same key makes a retry safe.
    function () {
      settle('unknown');
    },
  );
  return { code: 'waiting' };
})();
