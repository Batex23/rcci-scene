// Petits utilitaires d'interface (modales, toasts, création d'éléments)
export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (k === 'html') el.innerHTML = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat()) {
    if (c == null || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

export function toast(msg, ms = 2600) {
  const t = h('div', { class: 'toast', role: 'status' }, msg);
  document.body.append(t);
  setTimeout(() => t.remove(), ms);
}

export function modal({ title, body, actions = [], large = false, onClose }) {
  return new Promise(resolve => {
    const back = h('div', { class: 'modal-back' });
    const close = (v) => { back.remove(); document.removeEventListener('keydown', onKey); onClose?.(); resolve(v); };
    const onKey = (e) => { if (e.key === 'Escape') close(null); };
    document.addEventListener('keydown', onKey);
    const foot = h('footer', {}, actions.map(a => h('button', {
      class: 'btn ' + (a.class || ''), onclick: async () => {
        if (a.onClick) { const r = await a.onClick(); if (r === false) return; close(r ?? a.value); }
        else close(a.value);
      }
    }, a.label)));
    const m = h('div', { class: 'modal' + (large ? ' large' : ''), role: 'dialog', 'aria-label': title },
      h('header', {}, h('h2', {}, title), h('button', { class: 'btn ghost', onclick: () => close(null), 'aria-label': 'Fermer' }, '✕')),
      h('div', { class: 'body' }, body),
      actions.length ? foot : null);
    back.append(m);
    back.addEventListener('mousedown', (e) => { if (e.target === back) close(null); });
    document.body.append(back);
    setTimeout(() => m.querySelector('input,textarea,select')?.focus(), 30);
  });
}

export async function prompt(title, fields) {
  // fields: [{key,label,value,type,options}]
  const inputs = {};
  const body = h('div', {}, fields.map(f => {
    let inp;
    if (f.type === 'textarea') inp = h('textarea', { rows: f.rows || 3 }, f.value ?? '');
    else if (f.type === 'select') inp = h('select', {}, f.options.map(o => h('option', { value: o.value, selected: o.value === f.value }, o.label)));
    else inp = h('input', { type: f.type || 'text', value: f.value ?? '', step: f.step || 'any' });
    inputs[f.key] = inp;
    return h('label', { class: 'field' }, h('span', {}, f.label), inp, f.hint ? h('div', { class: 'hint' }, f.hint) : null);
  }));
  const r = await modal({
    title, body, actions: [
      { label: 'Annuler', value: null },
      { label: 'Valider', class: 'primary', onClick: () => Object.fromEntries(Object.entries(inputs).map(([k, i]) => [k, i.type === 'number' ? parseFloat(i.value) : i.value])) },
    ]
  });
  return r;
}

export function confirmBox(title, text, okLabel = 'Confirmer') {
  return modal({ title, body: h('p', {}, text), actions: [{ label: 'Annuler', value: false }, { label: okLabel, class: 'primary', value: true }] });
}

export function pickFile(accept = 'image/*', multiple = false) {
  return new Promise(resolve => {
    const i = h('input', { type: 'file', accept, multiple, style: { display: 'none' } });
    i.addEventListener('change', () => { resolve(multiple ? [...i.files] : i.files[0] || null); i.remove(); });
    document.body.append(i);
    i.click();
  });
}

export function download(blob, name) {
  const a = h('a', { href: URL.createObjectURL(blob), download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

export const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
