// Géométrie des calques : transformations image (pixels) → plan (mètres)
// H est une matrice 3×3 (tableau de 9 nombres, ligne par ligne).

export const I3 = () => [1, 0, 0, 0, 1, 0, 0, 0, 1];

export function apply(H, u, v) {
  const w = H[6] * u + H[7] * v + H[8];
  return { x: (H[0] * u + H[1] * v + H[2]) / w, y: (H[3] * u + H[4] * v + H[5]) / w };
}
export function mul(A, B) {
  const C = new Array(9).fill(0);
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) for (let k = 0; k < 3; k++) C[i * 3 + j] += A[i * 3 + k] * B[k * 3 + j];
  return C;
}
export function invert(m) {
  const [a, b, c, d, e, f, g, h, i] = m;
  const A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g;
  const det = a * A + b * B + c * C;
  if (Math.abs(det) < 1e-15) return null;
  return [A / det, -(b * i - c * h) / det, (b * f - c * e) / det,
    B / det, (a * i - c * g) / det, -(a * f - c * d) / det,
    C / det, -(a * h - b * g) / det, (a * e - b * d) / det];
}
export const isAffine = (H) => Math.abs(H[6]) < 1e-12 && Math.abs(H[7]) < 1e-12;
export const translate = (tx, ty) => [1, 0, tx, 0, 1, ty, 0, 0, 1];

// Résolution d'un système linéaire (moindres carrés via équations normales)
function solveLS(A, b) {
  const n = A[0].length;
  const M = Array.from({ length: n }, () => new Array(n + 1).fill(0));
  for (let r = 0; r < A.length; r++) for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) M[i][j] += A[r][i] * A[r][j];
    M[i][n] += A[r][i] * b[r];
  }
  for (let c = 0; c < n; c++) {
    let p = c; for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    [M[c], M[p]] = [M[p], M[c]];
    if (Math.abs(M[c][c]) < 1e-14) return null;
    for (let r = 0; r < n; r++) if (r !== c) { const f = M[r][c] / M[c][c]; for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k]; }
  }
  return M.map((row, i) => row[n] / row[i]);
}

// Transformation à partir de correspondances [{u,v,x,y}] :
// 2 points → similitude (échelle + rotation), 3 → affine, 4 et plus → perspective (homographie)
export function fromAnchors(pairs) {
  const n = pairs.length;
  if (n < 2) return null;
  // normalisation des coordonnées image pour la stabilité numérique
  const mu = pairs.reduce((s, p) => s + p.u, 0) / n, mv = pairs.reduce((s, p) => s + p.v, 0) / n;
  const su = Math.max(1, Math.sqrt(pairs.reduce((s, p) => s + (p.u - mu) ** 2 + (p.v - mv) ** 2, 0) / n));
  const N = [1 / su, 0, -mu / su, 0, 1 / su, -mv / su, 0, 0, 1];
  const P = pairs.map(p => ({ u: (p.u - mu) / su, v: (p.v - mv) / su, x: p.x, y: p.y }));
  let H;
  if (n === 2) {
    // x = a u - b v + c ; y = b u + a v + d
    const A = [], b = [];
    for (const p of P) { A.push([p.u, -p.v, 1, 0]); b.push(p.x); A.push([p.v, p.u, 0, 1]); b.push(p.y); }
    const s = solveLS(A, b); if (!s) return null;
    H = [s[0], -s[1], s[2], s[1], s[0], s[3], 0, 0, 1];
  } else if (n === 3) {
    const A = [], b = [];
    for (const p of P) { A.push([p.u, p.v, 1, 0, 0, 0]); b.push(p.x); A.push([0, 0, 0, p.u, p.v, 1]); b.push(p.y); }
    const s = solveLS(A, b); if (!s) return null;
    H = [s[0], s[1], s[2], s[3], s[4], s[5], 0, 0, 1];
  } else {
    // h8 = 1 ; 8 inconnues
    const mx = P.reduce((s, p) => s + p.x, 0) / n, my = P.reduce((s, p) => s + p.y, 0) / n;
    const sx = Math.max(1e-6, Math.sqrt(P.reduce((s, p) => s + (p.x - mx) ** 2 + (p.y - my) ** 2, 0) / n));
    const A = [], b = [];
    for (const p of P) {
      const X = (p.x - mx) / sx, Y = (p.y - my) / sx;
      A.push([p.u, p.v, 1, 0, 0, 0, -p.u * X, -p.v * X]); b.push(X);
      A.push([0, 0, 0, p.u, p.v, 1, -p.u * Y, -p.v * Y]); b.push(Y);
    }
    const s = solveLS(A, b); if (!s) return null;
    const Hn = [s[0], s[1], s[2], s[3], s[4], s[5], s[6], s[7], 1];
    const D = [sx, 0, mx, 0, sx, my, 0, 0, 1];
    H = mul(D, Hn);
  }
  return mul(H, N);
}

// Erreur résiduelle de chaque ancrage (en mètres)
export function anchorErrors(H, pairs) {
  return pairs.map(p => { const q = apply(H, p.u, p.v); return Math.hypot(q.x - p.x, q.y - p.y); });
}

// Image redressée dans le repère du plan (pour les calques en perspective et l'affichage 3D)
export function rectify(img, H, maxSide = 2048) {
  const W = img.naturalWidth || img.width, Hh = img.naturalHeight || img.height;
  const cs = [[0, 0], [W, 0], [W, Hh], [0, Hh]].map(([u, v]) => apply(H, u, v));
  if (cs.some(c => !isFinite(c.x) || !isFinite(c.y))) return null;
  const minX = Math.min(...cs.map(c => c.x)), maxX = Math.max(...cs.map(c => c.x));
  const minY = Math.min(...cs.map(c => c.y)), maxY = Math.max(...cs.map(c => c.y));
  const bw = maxX - minX, bh = maxY - minY;
  if (!(bw > 0 && bh > 0)) return null;
  const k = maxSide / Math.max(bw, bh); // pixels par mètre
  const ow = Math.max(1, Math.round(bw * k)), oh = Math.max(1, Math.round(bh * k));
  const out = document.createElement('canvas'); out.width = ow; out.height = oh;
  const octx = out.getContext('2d');
  if (isAffine(H)) {
    octx.setTransform(k * H[0], k * H[3], k * H[1], k * H[4], k * (H[2] - minX), k * (H[5] - minY));
    octx.drawImage(img, 0, 0);
  } else {
    const src = document.createElement('canvas');
    const sk = Math.min(1, 3000 / Math.max(W, Hh));
    src.width = Math.round(W * sk); src.height = Math.round(Hh * sk);
    const sctx = src.getContext('2d'); sctx.drawImage(img, 0, 0, src.width, src.height);
    const sd = sctx.getImageData(0, 0, src.width, src.height).data;
    const od = octx.createImageData(ow, oh); const o = od.data;
    const Hi = invert(H);
    for (let j = 0; j < oh; j++) {
      const y = minY + (j + 0.5) / k;
      for (let i = 0; i < ow; i++) {
        const x = minX + (i + 0.5) / k;
        const w = Hi[6] * x + Hi[7] * y + Hi[8];
        const u = ((Hi[0] * x + Hi[1] * y + Hi[2]) / w) * sk, v = ((Hi[3] * x + Hi[4] * y + Hi[5]) / w) * sk;
        if (u < 0 || v < 0 || u >= src.width - 1 || v >= src.height - 1) continue;
        const ui = u | 0, vi = v | 0, fu = u - ui, fv = v - vi;
        const i00 = (vi * src.width + ui) * 4, i10 = i00 + 4, i01 = i00 + src.width * 4, i11 = i01 + 4;
        const t = (j * ow + i) * 4;
        for (let c = 0; c < 4; c++) o[t + c] = (sd[i00 + c] * (1 - fu) + sd[i10 + c] * fu) * (1 - fv) + (sd[i01 + c] * (1 - fu) + sd[i11 + c] * fu) * fv;
      }
    }
    octx.putImageData(od, 0, 0);
  }
  return { canvas: out, minX, minY, w: bw, h: bh };
}
