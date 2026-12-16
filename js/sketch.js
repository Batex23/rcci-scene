// Éditeur de croquis / schéma : main levée, trait, flèche, rectangle, ellipse, texte
import { h, modal } from './ui.js';

const COLORS = ['#CE0019', '#021F5F', '#131226', '#E6A200', '#4D915E', '#16769F', '#FFFFFF'];

export async function openSketch({ title = 'Croquis', background = null, width = 1400, height = 900 } = {}) {
  let bg = null;
  if (background) { bg = new Image(); bg.src = background; await bg.decode().catch(() => { bg = null; }); }
  if (bg) { const k = Math.min(1, 1800 / bg.naturalWidth); width = Math.round(bg.naturalWidth * k); height = Math.round(bg.naturalHeight * k); }

  const canvas = h('canvas', { class: 'sketch-canvas', width, height });
  const ctx = canvas.getContext('2d');
  const shapes = []; let redo = [];
  const st = { tool: 'pen', color: COLORS[0], size: 4, cur: null };

  const toolBtn = (id, label) => h('button', { class: 'btn small' + (st.tool === id ? ' on' : ''), 'data-tool': id, onclick: () => { st.tool = id; bar.querySelectorAll('[data-tool]').forEach(b => b.classList.toggle('on', b.dataset.tool === id)); } }, label);
  const colorBtns = h('div', { class: 'swatches' }, COLORS.map(c => h('button', { style: { background: c }, class: c === st.color ? 'on' : '', title: c, onclick: (e) => { st.color = c; colorBtns.querySelectorAll('button').forEach(b => b.classList.toggle('on', b === e.currentTarget)); } })));
  const sizeIn = h('input', { type: 'range', min: 1, max: 20, value: st.size, style: { width: '90px' }, oninput: e => st.size = +e.target.value });
  const bar = h('div', { class: 'sketch-tools' },
    toolBtn('pen', '✎ Main levée'), toolBtn('line', '╱ Trait'), toolBtn('arrow', '➜ Flèche'), toolBtn('rect', '▭ Rectangle'), toolBtn('ellipse', '◯ Ellipse'), toolBtn('text', 'T Texte'), toolBtn('num', '① Repère'),
    h('span', { style: { width: '10px' } }), colorBtns, h('span', { class: 'hint' }, 'Épaisseur'), sizeIn,
    h('button', { class: 'btn small', onclick: () => { if (shapes.length) { redo.push(shapes.pop()); paint(); } } }, '↶ Annuler'),
    h('button', { class: 'btn small', onclick: () => { if (redo.length) { shapes.push(redo.pop()); paint(); } } }, '↷'),
    h('button', { class: 'btn small danger', onclick: () => { shapes.length = 0; redo = []; paint(); } }, 'Tout effacer'));

  function drawShape(s) {
    ctx.strokeStyle = s.color; ctx.fillStyle = s.color; ctx.lineWidth = s.size; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    const [a, b] = [s.pts[0], s.pts.at(-1)];
    ctx.beginPath();
    switch (s.tool) {
      case 'pen': s.pts.forEach((q, i) => i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y)); ctx.stroke(); break;
      case 'line': ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke(); break;
      case 'arrow': {
        ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
        const ang = Math.atan2(b.y - a.y, b.x - a.x), L = 10 + s.size * 3;
        ctx.beginPath(); ctx.moveTo(b.x, b.y);
        ctx.lineTo(b.x - L * Math.cos(ang - 0.4), b.y - L * Math.sin(ang - 0.4));
        ctx.lineTo(b.x - L * Math.cos(ang + 0.4), b.y - L * Math.sin(ang + 0.4)); ctx.closePath(); ctx.fill(); break;
      }
      case 'rect': ctx.strokeRect(a.x, a.y, b.x - a.x, b.y - a.y); break;
      case 'ellipse': ctx.ellipse((a.x + b.x) / 2, (a.y + b.y) / 2, Math.abs(b.x - a.x) / 2, Math.abs(b.y - a.y) / 2, 0, 0, Math.PI * 2); ctx.stroke(); break;
      case 'text': {
        const fs = 12 + s.size * 3;
        ctx.font = `700 ${fs}px "Nunito Sans", sans-serif`; ctx.textBaseline = 'top';
        const tw = ctx.measureText(s.text).width;
        ctx.fillStyle = s.color === '#FFFFFF' ? 'rgba(19,18,38,.7)' : 'rgba(255,255,255,.85)';
        ctx.fillRect(a.x - 4, a.y - 3, tw + 8, fs + 6);
        ctx.fillStyle = s.color; ctx.fillText(s.text, a.x, a.y); break;
      }
      case 'num': {
        const r = 12 + s.size * 1.5;
        ctx.arc(a.x, a.y, r, 0, Math.PI * 2); ctx.fill(); ctx.lineWidth = 3; ctx.strokeStyle = '#fff'; ctx.stroke();
        ctx.fillStyle = s.color === '#FFFFFF' ? '#131226' : '#fff'; ctx.font = `800 ${r * 1.1}px "Nunito Sans", sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(s.text, a.x, a.y + 1); ctx.textAlign = 'start'; break;
      }
    }
  }
  function paint() {
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, width, height);
    if (bg) ctx.drawImage(bg, 0, 0, width, height);
    else { // quadrillage léger type papier millimétré
      ctx.strokeStyle = '#EEF0F5'; ctx.lineWidth = 1;
      for (let x = 0; x < width; x += 25) { ctx.beginPath(); ctx.moveTo(x + .5, 0); ctx.lineTo(x + .5, height); ctx.stroke(); }
      for (let y = 0; y < height; y += 25) { ctx.beginPath(); ctx.moveTo(0, y + .5); ctx.lineTo(width, y + .5); ctx.stroke(); }
    }
    shapes.forEach(drawShape);
    if (st.cur) drawShape(st.cur);
  }
  const pos = (e) => { const r = canvas.getBoundingClientRect(); return { x: (e.clientX - r.left) * width / r.width, y: (e.clientY - r.top) * height / r.height }; };
  canvas.addEventListener('pointerdown', e => {
    canvas.setPointerCapture(e.pointerId);
    const p = pos(e);
    if (st.tool === 'text') {
      const t = window.prompt('Texte :'); if (t) { shapes.push({ tool: 'text', color: st.color, size: st.size, pts: [p], text: t }); redo = []; paint(); }
      return;
    }
    if (st.tool === 'num') {
      const n = shapes.filter(s => s.tool === 'num').length + 1;
      shapes.push({ tool: 'num', color: st.color, size: st.size, pts: [p], text: String(n) }); redo = []; paint(); return;
    }
    st.cur = { tool: st.tool, color: st.color, size: st.size, pts: [p, p] };
  });
  canvas.addEventListener('pointermove', e => {
    if (!st.cur) return; const p = pos(e);
    if (st.cur.tool === 'pen') st.cur.pts.push(p); else st.cur.pts[1] = p;
    paint();
  });
  canvas.addEventListener('pointerup', () => { if (st.cur) { shapes.push(st.cur); st.cur = null; redo = []; paint(); } });
  paint();

  const body = h('div', { class: 'sketch-wrap' }, bar, canvas,
    h('div', { class: 'hint' }, bg ? 'Dessinez par-dessus la capture. ' : 'Fond quadrillé. ', 'Le croquis est enregistré en image (PNG) et peut être envoyé au rapport.'));
  const ok = await modal({ title, body, large: true, actions: [{ label: 'Annuler', value: false }, { label: 'Enregistrer le croquis', class: 'primary', value: true }] });
  if (!ok) return null;
  st.cur = null; paint();
  return new Promise(res => canvas.toBlob(res, 'image/png'));
}
