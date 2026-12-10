// Сверка с макетами: одна функция замера для сборки (Playwright) и для макетов v2 (страница макета в браузере).
// Тот же текст вставляется в страницу макета при снятии эталонов (scripts/parity/README.md).
export const MEASURE_SOURCE = `((ROOT) => {
  const root = document.querySelector(ROOT);
  if (!root) return null;
  const rb = root.getBoundingClientRect();
  const SEL = 'h1,h2,h3,button,summary.btn,a.btn,a.row-act,a.ib,a.chip,input:not([type=hidden]),textarea,select,[role=tab],.card,.chip,.tag,.pill,.tabs a,.sec-tabs a,.td-tags li,.pf-chip,.vw-chip,.next>p,.td-next>p';
  const shown = (e) => {
    if (e.closest('[hidden],[aria-hidden=true],template')) return false;
    const s = getComputedStyle(e);
    if (s.display === 'none' || s.visibility === 'hidden') return false;
    // Закрытый <details> прячет содержимое: пункты его меню не на экране.
    if (e.checkVisibility && !e.checkVisibility()) return false;
    const b = e.getBoundingClientRect();
    return b.width > 1 && b.height > 1;
  };
  const norm = (s) => s.replace(/\\s+/g, ' ').trim().toLowerCase().replace(/ё/g, 'е');
  // Видимый заголовок окна отклика в сборке — h2 (h1 страницы один, в оболочке); в макете это h1.
  const role = (e) => e.matches('select') && e.closest('.apx-tz') ? 'btn'
    : e.matches('.ap-hero > h2') ? 'h1'
    : e.matches('h1,h2,h3') ? e.tagName.toLowerCase()
    : e.matches('input,textarea,select') ? 'field'
    : e.matches('.next>p,.td-next>p') ? 'txt'
    : e.matches('span.vw-chip') ? 'chip'
    : e.matches('button,summary.btn,a.btn,a.row-act,a.ib,a.chip') ? 'btn'
    : e.matches('.card') ? 'card'
    : e.matches('.chip,.tag,.pill,.td-tags li,.pf-chip') ? 'chip' : 'tab';
  // Число справа («Устройства 2») и скрытая точка для чтеца в макете лежат вне заголовка: в текст и бокс не входят.
  const aux = (e) => e.querySelector('.scx-n');
  const headText = (e) => {
    if (!e.matches('h1,h2,h3')) return '';
    const copy = e.cloneNode(true);
    copy.querySelectorAll('.scx-n,.vh').forEach((n) => n.remove());
    return copy.textContent || '';
  };
  const textBox = (e) => {
    const range = document.createRange();
    range.selectNodeContents(e);
    if (aux(e)) range.setEndBefore(aux(e));
    const r = range.getBoundingClientRect();
    return r.width > 0 && r.height > 0 ? r : e.getBoundingClientRect();
  };
  const out = [];
  // Вкладки раздела оболочка рисует над страницей, в макете они внутри неё: меряем и их, от той же точки.
  const outer = [...document.querySelectorAll('.sec-tabs a')].filter((e) => !root.contains(e));
  // Лист или диалог стоит рядом со страницей, а не в ней (макеты g08p, g08s): меряем и его, от той же точки.
  const dialogs = [...document.querySelectorAll('[role=dialog][aria-modal=true]')].filter((d) => !root.contains(d));
  const inDialogs = dialogs.flatMap((d) => [...d.querySelectorAll(SEL)]);
  for (const e of [...outer, ...root.querySelectorAll(SEL), ...inDialogs]) {
    if (!shown(e)) continue;
    const c = getComputedStyle(e);
    // Заголовок меряем по тексту: в сборке h2 — полоса карточки с отступами, в макете — сам текст.
    const b = e.matches('h1,h2,h3') ? textBox(e) : e.getBoundingClientRect();
    const tz = e.matches('select') ? e.closest('.apx-tz')?.querySelector('[aria-hidden=true]') : null;
    const t = norm(headText(e) || (tz && tz.textContent) || e.innerText || e.value || e.getAttribute('aria-label') || '').slice(0, 48);
    out.push({ r: role(e), t, x: Math.round(b.x - rb.x), y: Math.round(b.y - (e.closest('[role=dialog][aria-modal=true]') ? 0 : rb.y)), w: Math.round(b.width), h: Math.round(b.height),
      dbg: e.matches('h1') ? e.parentElement.className + '|' + e.className + '|' + e.outerHTML.slice(0, 160) + '|' + c.opacity + '|' + c.position : '', fs: c.fontSize, ff: c.fontFamily.slice(0, 40), mw: c.maxWidth, d0: (() => { const sp = document.createElement('span'); sp.textContent = '0000000000'; sp.style.cssText = 'position:absolute;visibility:hidden;white-space:pre'; e.appendChild(sp); const w = sp.getBoundingClientRect().width; sp.remove(); return w + '|' + c.fontStretch + '|' + c.fontSizeAdjust + '|' + c.fontOpticalSizing + '|' + c.fontWeight + '|' + c.fontSize; })(), fv: c.fontVariantNumeric + '|' + c.fontFeatureSettings + '|' + c.letterSpacing + '|' + c.fontKerning, fw: c.fontWeight, lh: c.lineHeight, p: c.padding, br: c.borderRadius, bg: c.backgroundColor, bd: c.borderTopWidth + ' ' + c.borderTopColor });
  }
  return out.slice(0, 120);
})`;
