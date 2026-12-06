// src/engine.ts
var PYX_ICEDCOFFEE = { durationMs: 1850, pull: 1, bend: 0.6, cellPx: 6, intensity: 1.5, spread: 0.5, aberrationPx: 10.5, glitch: 0.65, tingle: 1 };
var HOLD_AT = 0.37;
var REVEAL_DONE = 0.56;
var clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
var seg = (u, a, b) => clamp((u - a) / (b - a));
var smooth = (x) => x * x * (3 - 2 * x);
function spring(t, w = 8.5, z = 0.72) {
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  const wd = w * Math.sqrt(1 - z * z);
  return 1 - Math.exp(-z * w * t) * (Math.cos(wd * t) + z * w / wd * Math.sin(wd * t));
}
var hash = (x, y, s) => {
  let h = x * 374761393 + y * 668265263 + s * 2147483647 | 0;
  h = Math.imul(h ^ h >>> 13, 1274126177);
  return ((h ^ h >>> 16) >>> 0) / 4294967296;
};
var BAYER8 = [
  [0, 32, 8, 40, 2, 34, 10, 42],
  [48, 16, 56, 24, 50, 18, 58, 26],
  [12, 44, 4, 36, 14, 46, 6, 38],
  [60, 28, 52, 20, 62, 30, 54, 22],
  [3, 35, 11, 43, 1, 33, 9, 41],
  [51, 19, 59, 27, 49, 17, 57, 25],
  [15, 47, 7, 39, 13, 45, 5, 37],
  [63, 31, 55, 23, 61, 29, 53, 21]
].map((r) => r.map((v) => (v + 0.5) / 64));
function parseColor(c) {
  if (!c) return null;
  const s = c.trim();
  let m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(s);
  if (m) {
    const h = m[1].length === 3 ? [...m[1]].map((x) => x + x).join("") : m[1];
    return "#" + h.toUpperCase();
  }
  m = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:[\s,/]+([\d.]+%?))?\s*\)$/i.exec(s);
  if (m) {
    const a = m[4] === void 0 ? 1 : m[4].endsWith("%") ? parseFloat(m[4]) / 100 : parseFloat(m[4]);
    if (a < 0.5) return null;
    return rgb2hex([+m[1] / 255, +m[2] / 255, +m[3] / 255]);
  }
  return null;
}
var hex2rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
var rgb2hex = (c) => "#" + c.map((v) => Math.round(clamp(v) * 255).toString(16).padStart(2, "0")).join("").toUpperCase();
function rgb2hsl([r, g, b]) {
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2;
  if (mx === mn) return [0, 0, l];
  const d = mx - mn, s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
  const h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, s, l];
}
function hsl2rgb([h, s, l]) {
  const k = (n) => (n + h / 30) % 12, a = s * Math.min(l, 1 - l);
  const f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return [f(0), f(8), f(4)];
}
var lum = (hex) => {
  const [r, g, b] = hex2rgb(hex).map((v) => v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
var contrast = (a, b) => {
  const x = lum(a), y = lum(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
};
function isNeutral(hex) {
  const c = hex2rgb(hex), [, , l] = rgb2hsl(c);
  return Math.max(...c) - Math.min(...c) < 0.12 || l < 0.14 || l > 0.94;
}
var complement = (hex) => {
  const [h, s, l] = rgb2hsl(hex2rgb(hex));
  return rgb2hex(hsl2rgb([(h + 180) % 360, s, l]));
};
var hueOf = (hex) => rgb2hsl(hex2rgb(hex))[0];
var sameish = (a, b) => {
  const [h1, , l1] = rgb2hsl(hex2rgb(a)), [h2, , l2] = rgb2hsl(hex2rgb(b));
  const dh = Math.min(Math.abs(h1 - h2), 360 - Math.abs(h1 - h2));
  return dh < 10 && Math.abs(l1 - l2) < 0.12;
};
function relight(hex, surface) {
  const dark = lum(surface) < 0.25;
  let [h, s, l] = rgb2hsl(hex2rgb(hex)), out = hex;
  for (let i = 0; i < 40 && contrast(out, surface) < (dark ? 4.5 : 2.6); i++) {
    l = dark ? Math.min(0.92, l + 0.025) : Math.max(0.08, l - 0.025);
    s = s > 0.08 ? Math.max(s, 0.45) : s;
    out = rgb2hex(hsl2rgb([h, s, l]));
  }
  return out;
}
function themeBloom(themeColors, brand, surface, complements = true) {
  const chromatic = [];
  for (const c0 of themeColors) {
    const c = parseColor(c0);
    if (!c || isNeutral(c) || chromatic.some((x) => sameish(x, c))) continue;
    chromatic.push(c);
  }
  const list = [];
  chromatic.forEach((c, i) => {
    list.push(c);
    if (i === 0) list.push(c);
    if (complements) list.push(complement(c));
  });
  for (const c0 of brand) {
    const c = parseColor(c0);
    if (c && !isNeutral(c) && !list.some((x) => sameish(x, c))) list.push(c);
  }
  if (!list.length) list.push("#FFAF43");
  const surf = parseColor(surface) || "#FFFFFF";
  return list.map((c) => relight(c, surf)).sort((a, b) => hueOf(a) - hueOf(b));
}
function pyxU(at, readyAt, durationMs) {
  const holdStart = HOLD_AT * durationMs;
  if (at <= holdStart) return Math.max(0, at) / durationMs;
  if (readyAt == null) return HOLD_AT;
  const resume = Math.max(holdStart, readyAt);
  return at <= resume ? HOLD_AT : Math.min(1, HOLD_AT + (at - resume) / durationMs);
}
function pyxDoneAt(readyAt, durationMs) {
  return readyAt == null ? null : Math.max(HOLD_AT * durationMs, readyAt) + (1 - HOLD_AT) * durationMs;
}
function pyxButton(u) {
  const ht = seg(u, 0, 0.1), gone = smooth(seg(u, 0.1, 0.26)), back = smooth(seg(u, 0.3, 0.38));
  return { on: u > 5e-3 && u < 0.38, v: clamp((1 - 0.55 * ht) * (1 - gone * 0.6) + back) };
}
function pyxSide(T, b, force) {
  let side;
  if (force) side = force;
  else if (b.y < T.y) side = "top";
  else if (b.y > T.y + T.h) side = "bottom";
  else if (b.x < T.x) side = "left";
  else if (b.x > T.x + T.w) side = "right";
  else {
    const ds = { top: b.y - T.y, bottom: T.y + T.h - b.y, left: b.x - T.x, right: T.x + T.w - b.x };
    side = Object.keys(ds).reduce((a, c) => ds[a] <= ds[c] ? a : c);
  }
  const cx = clamp(b.x, T.x, T.x + T.w), cy = clamp(b.y, T.y, T.y + T.h);
  return {
    top: { side, nx: 0, ny: 1, ox: cx, oy: T.y },
    bottom: { side, nx: 0, ny: -1, ox: cx, oy: T.y + T.h },
    left: { side, nx: 1, ny: 0, ox: T.x, oy: cy },
    right: { side, nx: -1, ny: 0, ox: T.x + T.w, oy: cy }
  }[side];
}
function pyxGrid(T, o, s, radius = 0) {
  const cell = Math.max(1, s.cellPx), K = 0.7 + 0.9 * s.bend, cols = Math.max(1, Math.ceil(T.w / cell)), rows = Math.max(1, Math.ceil(T.h / cell)), n = cols * rows;
  const g = {
    T,
    o,
    cell,
    cols,
    rows,
    n,
    depthMax: o.nx ? T.w : T.h,
    maxD: 0,
    maxLat: 1,
    diag: Math.hypot(T.w, T.h),
    depth: new Float32Array(n),
    lat: new Float32Array(n),
    d: new Float32Array(n),
    e: new Float32Array(n),
    corner: new Float32Array(n),
    bay: new Float32Array(n),
    bay2: new Float32Array(n),
    rnd: new Float32Array(n),
    inside: new Uint8Array(n)
  };
  const r = Math.min(radius, T.w / 2, T.h / 2);
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    const k = j * cols + i, lx = (i + 0.5) * cell, ly = (j + 0.5) * cell, px = T.x + lx - o.ox, py = T.y + ly - o.oy;
    g.depth[k] = px * o.nx + py * o.ny;
    g.lat[k] = Math.abs(-px * o.ny + py * o.nx);
    g.d[k] = Math.hypot(g.depth[k], g.lat[k] * K);
    const qx = Math.abs(lx - T.w / 2) - (T.w / 2 - r), qy = Math.abs(ly - T.h / 2) - (T.h / 2 - r);
    const sd = Math.min(Math.max(qx, qy), 0) + Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) - r;
    g.e[k] = -sd;
    g.inside[k] = sd < 0 ? 1 : 0;
    g.corner[k] = Math.min(Math.hypot(lx, ly), Math.hypot(T.w - lx, ly), Math.hypot(lx, T.h - ly), Math.hypot(T.w - lx, T.h - ly));
    g.bay[k] = BAYER8[j & 7][i & 7];
    g.bay2[k] = BAYER8[j + 3 & 7][i + 5 & 7];
    g.rnd[k] = hash(i, j, 7);
    if (g.inside[k]) {
      g.maxD = Math.max(g.maxD, g.d[k]);
      g.maxLat = Math.max(g.maxLat, g.lat[k]);
    }
  }
  g.maxD = Math.max(1, g.maxD);
  return g;
}
function pyxDome(g, u, s) {
  const burst = seg(u, 0.23, HOLD_AT), grow = 1 - (1 - burst) ** 4;
  return { R: grow * g.maxD * 1.04, soft: (0.1 + 0.25 * s.spread) * g.depthMax };
}
var vn = (x, seed) => {
  const i0 = Math.floor(x), fr = x - i0, e = fr * fr * (3 - 2 * fr);
  return hash(i0, 0, seed) * (1 - e) + hash(i0 + 1, 0, seed) * e;
};
function pyxRise(g, k, u, s) {
  const sd = g.o, cell = g.cell, T = g.T, along = (sd.nx ? Math.floor(k / g.cols) : k % g.cols) * cell, L = sd.nx ? T.h : T.w;
  const t = Math.min(u, 0.23) * s.durationMs / 1e3, w = Math.max(16, L / 9);
  const n = 0.6 * vn(along / w + t * 0.8, 51) + 0.4 * vn(along / (w * 0.4) - t * 1.7, 53) + 0.08 * Math.sin(along / (w * 0.3) + t * 7);
  const rv = s.riseVariance ?? 1, reach = Math.max(0.06, 0.825 + (n - 0.5) * 1.05 * rv);
  const h = (0.32 + 0.3 * s.pull) * g.depthMax * smooth(seg(u, 0.03, 0.23));
  return { top: Math.max(1, h * reach * (1 - 0.22 * (g.lat[k] / g.maxLat) ** 2)), n };
}
function pyxInto(g, k, u, s, R) {
  if (u < 0.23) return -1;
  const x = g.lat[k] * (0.7 + 0.9 * s.bend) / Math.max(1, R), dome = R * Math.max(0, 1 - 0.5 * x * x);
  const r = pyxRise(g, k, u, s);
  return r.top + dome * (1 + 0.45 * Math.max(0, r.n) * (s.riseVariance ?? 1)) - g.depth[k];
}
function pyxReveal(g, u, s, out, invert = false) {
  const { R, soft } = pyxDome(g, u, s), all = u >= REVEAL_DONE, none = u < 0.23;
  for (let k = 0; k < g.n; k++) {
    const on = g.inside[k] && (all || !none && clamp((pyxInto(g, k, u, s, R) - soft * 0.5) / (soft * 0.8)) > g.bay2[k]);
    out[k * 4 + 3] = on !== invert ? 255 : 0;
  }
}
var dot = (path, x, y, cell, v) => {
  const s = Math.max(1, Math.min(cell - 0.6, cell * (0.28 + 0.72 * v)));
  path.rect(x + (cell - s) / 2, y + (cell - s) / 2, s, s);
};
var bandAt = (ci, b, n) => {
  const f = (ci % 1 + 1) % 1 * n, a0 = Math.floor(f);
  return b < f - a0 ? (a0 + 1) % n : a0;
};
function drawPyx(ctx, g, u, ms, s, colors, o = {}) {
  const cell = g.cell, T = g.T, sd = g.o, nB = Math.max(1, colors.length), ring = (f) => f * 0.85;
  const pull = seg(u, 0.02, 0.26), pe = 1 - (1 - pull) ** 2, snap = 1 - spring(seg(u, 0.26, 0.36), 9, 0.55);
  const amt = u < 0.26 ? pe : snap, sm = s.pull * amt;
  const env2 = smooth(seg(u, 0.34, 0.42)) * (1 - smooth(seg(u, 0.5, 0.8)));
  const b = o.before;
  if (b && u < REVEAL_DONE) {
    const tx = -sd.nx, ty = -sd.ny, step = Math.floor(ms / 45);
    ctx.save();
    ctx.beginPath();
    ctx.rect(T.x, T.y, T.w, T.h);
    ctx.clip();
    ctx.fillStyle = o.paper || "#FFFFFF";
    ctx.fillRect(T.x, T.y, T.w, T.h);
    ctx.translate(sd.ox + tx * 16 * sm, sd.oy + ty * 16 * sm);
    ctx.scale(sd.nx ? 1 + 0.1 * sm : 1, sd.ny ? 1 + 0.1 * sm : 1);
    ctx.translate(-sd.ox, -sd.oy);
    const bx = b.box, horiz = !sd.nx;
    const strips = Math.max(1, Math.round((horiz ? bx.h : bx.w) / 22));
    const drawStrips = (img, dx, dy, alpha, op) => {
      const iw = img.width || bx.w, ih = img.height || bx.h;
      ctx.globalAlpha = alpha;
      ctx.globalCompositeOperation = op;
      for (let j = 0; j < strips; j++) {
        const a0 = j / strips, a1 = (j + 1) / strips;
        const tilt = (hash(j, 1, 17) - 0.5) * 2 * 6 * s.bend * sm * Math.PI / 180;
        const go = hash(j, step, 3) < s.glitch * sm * 0.5, jit = go ? (hash(j, step, 9) - 0.5) * 2 * (3 + 10 * s.glitch) : 0;
        const sx = horiz ? 0 : a0 * iw, sy = horiz ? a0 * ih : 0, sw = horiz ? iw : (a1 - a0) * iw, sh = horiz ? (a1 - a0) * ih : ih;
        const x = bx.x + (horiz ? 0 : a0 * bx.w), y = bx.y + (horiz ? a0 * bx.h : 0), w = horiz ? bx.w : (a1 - a0) * bx.w, h = horiz ? (a1 - a0) * bx.h : bx.h;
        ctx.save();
        ctx.translate(x + w / 2 + dx + (horiz ? jit : 0), y + h / 2 + dy + (horiz ? 0 : jit));
        if (tilt) ctx.rotate(tilt);
        ctx.drawImage(img, sx, sy, sw, sh, -w / 2, -h / 2, w, h);
        ctx.restore();
      }
    };
    const ea = amt * (0.4 + s.pull);
    if (ea > 0.02 && b.echoes.length) {
      const n = 4;
      for (let i = n; i >= 1; i--) {
        const off = i * s.aberrationPx * 0.7 * ea, img = b.echoes[Math.floor((i - 1) / n * b.echoes.length) % b.echoes.length];
        drawStrips(img, tx * off + i * (s.echoX ?? 0) * ea, ty * off + i * (s.echoY ?? 0) * ea, 1, "source-over");
      }
      const back = s.aberrationPx * 0.25 * ea;
      drawStrips(b.echoes[Math.floor(b.echoes.length / 2)], -tx * back, -ty * back, 1, "source-over");
      drawStrips(b.image, 0, 0, 1, "multiply");
    } else drawStrips(b.image, 0, 0, 1, "source-over");
    ctx.restore();
  }
  const bandFade = 1 - smooth(seg(u, 0.26, 0.34)), bandOn = u > 0.03 && bandFade > 0;
  const { R, soft } = pyxDome(g, u, s);
  const clear = smooth(seg(u, HOLD_AT, 0.55)), clearR = clear * g.maxD * 1.15;
  const tAmp = smooth(seg(u, 0.42, 0.54)) * s.tingle * 1.5, tail = seg(u, 0.5, 0.985);
  const tStep = Math.floor(ms / 80), flick = Math.floor(ms / 50);
  const paths = Array.from({ length: nB }, () => new Path2D());
  const mctx = b && o.mask && u >= 0.23 && u < REVEAL_DONE ? o.mask.getContext("2d") : null;
  let mimg = null;
  if (mctx && o.mask) {
    if (o.mask.width !== g.cols || o.mask.height !== g.rows) {
      o.mask.width = g.cols;
      o.mask.height = g.rows;
    }
    mimg = mctx.createImageData(g.cols, g.rows);
    pyxReveal(g, u, s, mimg.data);
  }
  for (let k = 0; k < g.n; k++) {
    if (!g.inside[k]) continue;
    const x = T.x + k % g.cols * cell, y = T.y + Math.floor(k / g.cols) * cell;
    const rise = bandOn || u >= 0.23 ? pyxRise(g, k, u, s) : null, into = rise && u >= 0.23 ? pyxInto(g, k, u, s, R) : -1;
    let v = 0, ci = 0, sparkle = false;
    if (rise && bandOn) {
      const n = rise.n, top = rise.top * bandFade, f = g.depth[k] / top, absorbed = into > 0 ? clamp(1 - into / (0.5 * soft)) : 1;
      if (f < 1.12) {
        v = 0.55 * Math.max(0, 1 - f) ** 0.9 + 0.55 * Math.exp(-(((f - 0.86) / 0.17) ** 2));
        v *= 0.7 + 0.6 * hash(k, Math.floor(ms / 90), 23);
        if (s.glitch && hash(k, flick, 5) < 0.12 * s.glitch) v *= 0.3;
        v *= absorbed;
        ci = ring(clamp((1.1 - f) / 0.8)) + 0.3 * n + g.rnd[k] * 0.05;
      } else if (f < 2 && hash(k, Math.floor(ms / 70), 37) < 0.06 * (2 - f)) {
        v = 0.6;
        ci = ring(0.05 + 0.2 * g.rnd[k]) + 0.3 * n;
      }
    }
    if (rise && into > 0) {
      const f = clamp(g.depth[k] / (g.depth[k] + into)), front = 0.88 * Math.exp(-((into / soft - 0.45) ** 2) * 2), body = (0.4 + 0.25 * s.spread) * (0.45 + 0.55 * f);
      let dv = Math.max(front, body);
      const keep = Math.min(1, Math.exp(-g.e[k] / (8 * cell)) * (1 + Math.exp(-g.corner[k] / (12 * cell))));
      if (clear > 0) dv *= Math.max(clamp((g.d[k] - clearR) / soft), keep * (1 - clear * 0.5));
      if (s.glitch) dv += (hash(k, flick, 7) - 0.5) * 0.25 * s.glitch * Math.max(env2, u >= HOLD_AT && clear === 0 ? 0.6 : 0);
      if (dv > v) {
        v = dv;
        ci = ring(clamp(1 - f)) + 0.3 * rise.n + g.rnd[k] * 0.05;
      }
    }
    if (tAmp > 0) {
      const edge = Math.exp(-g.e[k] / (3 * cell)) * (0.7 + 1.4 * Math.exp(-g.corner[k] / (14 * cell)));
      const tv = edge * tAmp * (0.5 + 0.5 * hash(k, tStep, 13));
      const outline = g.e[k] < cell * 1.1 && k + Math.floor(k / g.cols) & 1 ? tAmp * 0.9 : 0;
      const best = Math.max(tv, outline);
      if (best > v) {
        v = best;
        ci = hash(k, 1, 19) * 0.3 + g.corner[k] / g.diag + u * 0.5;
        sparkle = true;
      }
    }
    if (tail > 0 && v > 0) {
      const life = 0.06 + 0.94 * hash(k, 0, 29) ** 1.5;
      if (tail >= life) continue;
      const left = (life - tail) / life;
      if (left < 0.4 && hash(k, tStep, 31) < 0.5 * (1 - left / 0.4) + 0.15) continue;
      v *= 0.6 + 0.4 * Math.min(1, left / 0.4);
    }
    v *= s.intensity;
    if (v < 0.14 || v <= g.bay[k] * 0.55) continue;
    const jit = s.sizeJitter ? 1 + (hash(k, 0, 41) * 2 - 1) * s.sizeJitter : 1;
    dot(paths[bandAt(ci, g.bay2[k], nB)], x, y, cell, (sparkle ? 1 : Math.min(1, v)) * jit);
  }
  if (mctx && mimg && o.mask) {
    mctx.putImageData(mimg, 0, 0);
    ctx.save();
    ctx.globalCompositeOperation = "destination-out";
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(o.mask, 0, 0, g.cols, g.rows, T.x, T.y, g.cols * cell, g.rows * cell);
    ctx.restore();
  }
  colors.forEach((c, i) => {
    ctx.fillStyle = c;
    ctx.fill(paths[i]);
  });
}
function drawPyxGlow(ctx, g, amount, ms, s, colors, at, from, hole) {
  if (amount <= 5e-3) return;
  const cell = g.cell, T = g.T, nB = Math.max(1, colors.length), paths = Array.from({ length: nB }, () => new Path2D());
  const L = (0.08 + 0.5 * amount) * Math.max(T.w, T.h), step = Math.floor(ms / 110), flick = Math.floor(ms / 50), ring01 = (f) => f * 0.85;
  for (let k = 0; k < g.n; k++) {
    if (!g.inside[k]) continue;
    const i = k % g.cols, j = Math.floor(k / g.cols), x = T.x + i * cell, y = T.y + j * cell;
    const cx = x + cell / 2, cy = y + cell / 2;
    if (hole) {
      const hx = Math.abs(cx - (hole.x + hole.w / 2)) - (hole.w / 2 - hole.r), hy = Math.abs(cy - (hole.y + hole.h / 2)) - (hole.h / 2 - hole.r);
      if (Math.hypot(Math.max(hx, 0), Math.max(hy, 0)) + Math.min(Math.max(hx, hy), 0) - hole.r < cell * 0.75) continue;
    }
    let v = 0, ci, organic = false;
    if (from) {
      organic = true;
      const tsec = ms / 1e3, ax = Math.abs(cx - at.x), q = Math.abs(cy - at.y), side = cx < at.x ? 0 : 1;
      const lw = Math.max(2 * cell, T.h / 3);
      const n = 0.6 * vn(cy / lw + tsec * 0.9 + side * 17, 71) + 0.4 * vn(cy / (lw * 0.45) - tsec * 1.6 + side * 29, 73);
      const rv = s.riseVariance ?? 1, base = Math.max(3 * cell, (0.12 + 0.55 * amount) * Math.max(T.w, T.h));
      const reach = base * Math.max(0.15, 0.8 + (n - 0.5) * 1.1 * Math.max(0.35, rv)), t = 1 - ax / reach;
      const W = Math.max(2 * cell, (0.45 + 0.75 * amount) * T.h * 0.55 * (0.8 + 0.4 * n));
      const lane = Math.exp(-((q / W) ** 2));
      if (t > 0) {
        const tip = Math.exp(-(((t - 0.1) / 0.09) ** 2));
        v = (0.55 * clamp(t) ** 0.8 + 0.55 * tip) * lane;
        v *= 0.55 + 0.9 * vn(ax / (5 * cell) + tsec * 9, 77 + side);
        v *= 0.7 + 0.6 * hash(k, Math.floor(ms / 90), 23);
        v *= 0.45 + 0.75 * amount;
      } else if (t > -0.7 && hash(k, Math.floor(ms / 70), 37) < 0.07 * (1 + t / 0.7) * lane * (0.4 + amount)) {
        v = 0.6;
      }
      ci = ring01(clamp((1.1 - (1 - t)) / 0.8)) + 0.3 * n + g.rnd[k] * 0.05;
    } else {
      const f = Math.hypot(cx - at.x, cy - at.y) / L;
      v = amount * Math.exp(-(f ** 1.6)) * (0.8 + 0.4 * hash(k, step, 61));
      ci = clamp(f * 0.6) * 0.85 + g.rnd[k] * 0.05;
    }
    if (s.glitch && hash(k, flick, 63) < 0.08 * s.glitch) v *= 0.3;
    v *= s.intensity;
    if (v < 0.14 || v <= (organic ? 0.45 * g.bay[k] + 0.55 * hash(k, 0, 79) : g.bay[k]) * (organic ? 0.75 : 0.9)) continue;
    const jit = s.sizeJitter ? 1 + (hash(k, 0, 41) * 2 - 1) * s.sizeJitter : 1;
    dot(paths[bandAt(ci, g.bay2[k], nB)], x, y, cell, Math.min(1, v) * jit);
  }
  colors.forEach((c, i) => {
    ctx.fillStyle = c;
    ctx.fill(paths[i]);
  });
}
function drawPyxCalm(ctx, T, p, accent) {
  const a = Math.sin(Math.PI * clamp(p));
  if (a <= 0.01) return;
  ctx.save();
  ctx.globalAlpha = 0.7 * a;
  ctx.strokeStyle = accent;
  ctx.lineWidth = 1.5;
  ctx.strokeRect(T.x + 0.75, T.y + 0.75, T.w - 1.5, T.h - 1.5);
  ctx.restore();
}

// src/pyxlate.ts
var PYX_DEFAULTS = { ...PYX_ICEDCOFFEE, sizeJitter: 0, echoX: 0, echoY: 0, riseVariance: 1 };
var PYX_COLORS = ["#FF3366", "#FF9933", "#33CCFF", "#9966FF"];
var STYLE_ID = "pyxlator-style";
var BTN = "pyx-btn";
function injectStyle() {
  if (document.getElementById(STYLE_ID)) return;
  const st = document.createElement("style");
  st.id = STYLE_ID;
  st.textContent = `.${BTN}{background-color:transparent!important;box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--pyx-ink,currentColor) 45%,transparent)!important;background-image:radial-gradient(circle at center,var(--pyx-ink,currentColor) calc(var(--pyx-v,1)*var(--pyx-cell,4px)*.5),transparent calc(var(--pyx-v,1)*var(--pyx-cell,4px)*.5 + .6px))!important;background-size:var(--pyx-cell,4px) var(--pyx-cell,4px)!important;background-position:center!important}.pyx-before{position:absolute;inset:0;overflow:hidden;pointer-events:none;z-index:2147483000;box-sizing:border-box}.pyx-before>.pyx-inner{position:absolute;inset:0;box-sizing:border-box;will-change:transform}`;
  document.head.append(st);
}
var COPY_LAYOUT = [
  "display",
  "flexDirection",
  "flexWrap",
  "alignItems",
  "alignContent",
  "justifyContent",
  "justifyItems",
  "gap",
  "rowGap",
  "columnGap",
  "gridTemplateColumns",
  "gridTemplateRows",
  "gridTemplateAreas",
  "gridAutoFlow",
  "paddingTop",
  "paddingRight",
  "paddingBottom",
  "paddingLeft",
  "textAlign"
];
function solidBackground(el) {
  for (let e = el; e; e = e.parentElement) {
    const c = getComputedStyle(e).backgroundColor, p = parseColor(c);
    if (p) return c;
  }
  return matchMedia("(prefers-color-scheme: dark)").matches ? "#000000" : "#FFFFFF";
}
var smooth2 = (x) => x * x * (3 - 2 * x);
var pathTo = (root, el) => {
  const out = [];
  for (let e = el; e && e !== root; e = e.parentElement) {
    const p = e.parentElement;
    if (!p) return null;
    out.unshift([...p.children].indexOf(e));
  }
  return el && root.contains(el) ? out : null;
};
var follow = (root, path) => path.reduce((e, i) => e?.children[i] ?? null, root);
function pyxlate(target, options = {}) {
  let opts = { ...options };
  let current = null;
  let glowStop = null, glowTo = 0, glowFrom = null, glowEase = null;
  function glow(amount, from) {
    glowTo = Math.max(0, Math.min(1, amount));
    if (from) glowFrom = from;
    if (glowStop || glowTo === 0 || current) return;
    if (opts.reducedMotion ?? matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const s = { ...PYX_DEFAULTS, ...pick(opts) }, cs = getComputedStyle(target), bg = solidBackground(target);
    const colors = (opts.colors?.length ? opts.colors : PYX_COLORS).map((c) => parseColor(c) || "#FF9933").map((c) => opts.relight === false ? c : relight(c, parseColor(bg) || "#FFFFFF"));
    const radius = opts.radius ?? (parseFloat(cs.borderTopLeftRadius) || 0);
    const canvas = document.createElement("canvas"), ctx = canvas.getContext("2d");
    canvas.setAttribute("aria-hidden", "true");
    Object.assign(canvas.style, { position: "fixed", inset: "0", width: "100vw", height: "100vh", pointerEvents: "none", zIndex: "2147483646" });
    document.body.append(canvas);
    let g = null, gw = -1, gh = -1, shown = 0, last = performance.now(), raf = 0;
    const t0 = last;
    const stop = () => {
      cancelAnimationFrame(raf);
      canvas.remove();
      glowStop = null;
      glowEase = null;
    };
    glowStop = stop;
    const frame = (now) => {
      if (!ctx) return stop();
      const dt = Math.min(64, now - last);
      last = now;
      shown += (glowTo - shown) * (1 - Math.exp(-dt / (glowTo > shown ? 70 : 160)));
      if (glowTo === 0 && shown < 0.01) return stop();
      const dpr = window.devicePixelRatio || 1, r = target.getBoundingClientRect();
      if (canvas.width !== Math.round(innerWidth * dpr) || canvas.height !== Math.round(innerHeight * dpr)) {
        canvas.width = Math.round(innerWidth * dpr);
        canvas.height = Math.round(innerHeight * dpr);
      }
      const b = opts.button?.getBoundingClientRect();
      const at = b ? { x: b.left + b.width / 2 - r.left, y: b.top + b.height / 2 - r.top } : { x: r.width / 2, y: 0 };
      if (!g || Math.abs(r.width - gw) > 0.5 || Math.abs(r.height - gh) > 0.5) {
        gw = r.width;
        gh = r.height;
        const T = { x: 0, y: 0, w: r.width, h: r.height };
        g = pyxGrid(T, pyxSide(T, at, opts.side), s, radius);
      }
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.setTransform(dpr, 0, 0, dpr, r.left * dpr, r.top * dpr);
      const pf = glowFrom ? { x: glowFrom.x - r.left, y: glowFrom.y - r.top } : null;
      if (pf) {
        glowEase ?? (glowEase = pf);
        const e = 1 - Math.exp(-dt / 60);
        glowEase = { x: glowEase.x + (pf.x - glowEase.x) * e, y: glowEase.y + (pf.y - glowEase.y) * e };
      }
      const hole = b ? { x: b.left - r.left, y: b.top - r.top, w: b.width, h: b.height, r: Math.min(b.height / 2, parseFloat(getComputedStyle(opts.button).borderTopLeftRadius) || 0) } : null;
      drawPyxGlow(ctx, g, shown, now - t0, s, colors, at, pf ? glowEase : null, hole);
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
  }
  function play(p = {}) {
    current?.cancel();
    glowStop?.();
    glowTo = 0;
    injectStyle();
    const s = { ...PYX_DEFAULTS, ...pick(opts) };
    const reduced = opts.reducedMotion ?? matchMedia("(prefers-reduced-motion: reduce)").matches;
    const D = reduced ? Math.min(900, s.durationMs) : s.durationMs;
    const cs = getComputedStyle(target), bg = solidBackground(target);
    const colors = (opts.colors?.length ? opts.colors : PYX_COLORS).map((c) => parseColor(c) || "#FF9933").map((c) => opts.relight === false ? c : relight(c, parseColor(bg) || "#FFFFFF"));
    const radius = opts.radius ?? (parseFloat(cs.borderTopLeftRadius) || 0);
    const btn = p.from ? null : opts.button ?? null;
    const r0 = target.getBoundingClientRect(), fromAt = p.from ? { x: p.from.x - r0.left, y: p.from.y - r0.top } : null;
    const restorePos = cs.position === "static" ? target.style.position : null;
    if (restorePos !== null) target.style.position = "relative";
    const layer = document.createElement("div"), inner = document.createElement("div");
    layer.className = "pyx-before";
    layer.setAttribute("aria-hidden", "true");
    layer.inert = true;
    inner.className = "pyx-inner";
    layer.style.background = bg;
    layer.style.borderRadius = `${Math.max(0, radius - (parseFloat(cs.borderTopWidth) || 0))}px`;
    if (cs.backgroundImage && cs.backgroundImage !== "none") {
      layer.style.backgroundImage = cs.backgroundImage;
      layer.style.backgroundSize = cs.backgroundSize;
      layer.style.backgroundPosition = cs.backgroundPosition;
    }
    for (const k of COPY_LAYOUT) inner.style[k] = cs[k];
    for (const n of [...target.childNodes]) inner.append(n.cloneNode(true));
    inner.querySelectorAll("[id]").forEach((e) => e.removeAttribute("id"));
    layer.append(inner);
    target.append(layer);
    const btnPath = pathTo(target, btn), btnCopy = btnPath ? follow(inner, btnPath) : null;
    const rows = [...inner.children];
    const canvas = document.createElement("canvas");
    canvas.setAttribute("aria-hidden", "true");
    Object.assign(canvas.style, { position: "fixed", inset: "0", width: "100vw", height: "100vh", pointerEvents: "none", zIndex: "2147483646" });
    document.body.append(canvas);
    const ctx = canvas.getContext("2d");
    const fit = () => {
      const dpr = window.devicePixelRatio || 1;
      canvas.width = Math.round(innerWidth * dpr);
      canvas.height = Math.round(innerHeight * dpr);
    };
    fit();
    addEventListener("resize", fit);
    const mask = document.createElement("canvas"), mctx = mask.getContext("2d");
    let T = { x: 0, y: 0, w: 0, h: 0 }, g, mimg;
    const liveButton = () => btn && btn.isConnected ? btn : btnPath ? follow(target, btnPath) : null;
    const buildGrid = (r) => {
      T = { x: 0, y: 0, w: r.width, h: r.height };
      let at = { x: r.width / 2, y: -1 };
      const b0 = liveButton();
      if (fromAt) at = { x: fromAt.x * (r.width / Math.max(1, r0.width)), y: fromAt.y * (r.height / Math.max(1, r0.height)) };
      else if (b0) {
        const b = b0.getBoundingClientRect();
        at = { x: b.left + b.width / 2 - r.left, y: b.top + b.height / 2 - r.top };
      }
      g = pyxGrid(T, pyxSide(T, at, fromAt ? void 0 : opts.side ?? (btn ? void 0 : "top")), s, radius);
      mask.width = g.cols;
      mask.height = g.rows;
      mimg = mctx?.createImageData(g.cols, g.rows);
    };
    buildGrid(target.getBoundingClientRect());
    const from = { w: target.offsetWidth, h: target.offsetHeight };
    const bl = parseFloat(cs.borderLeftWidth) || 0, bt = parseFloat(cs.borderTopWidth) || 0;
    const ink = (() => {
      if (!btn) return null;
      const b = getComputedStyle(btn);
      return parseColor(b.backgroundColor) || b.color;
    })();
    const btns = [btn, btnCopy].filter(Boolean);
    const savedScale = btn?.style.scale ?? "", savedShadow = target.style.textShadow;
    const setButton = (u) => {
      const b = pyxButton(Math.max(u, 0.01));
      for (const el of btns) {
        el.classList.toggle(BTN, !reduced && b.on);
        if (ink) el.style.setProperty("--pyx-ink", ink);
        el.style.setProperty("--pyx-v", b.v.toFixed(3));
        el.style.setProperty("--pyx-cell", `${Math.max(3, Math.round(s.cellPx * 0.6))}px`);
      }
      if (btn && !reduced) btn.style.scale = String(1 - 0.03 * Math.sin(Math.PI * seg(u, 0, 0.08)));
    };
    const t0 = performance.now();
    let readyAt = p.hold ? null : 0, swapped = false, done = false, raf = 0, fadeFrom = 0, maskBusy = false;
    let grow = null;
    const GROW_MS = Math.max(380, 0.32 * D);
    const growDone = () => {
      if (!grow) return;
      [target.style.width, target.style.height, target.style.boxSizing, target.style.overflow] = grow.saved;
      grow = null;
    };
    let resolve;
    const finished = new Promise((r) => resolve = r);
    const doSwap = () => {
      if (swapped) return;
      swapped = true;
      try {
        p.swap?.();
      } catch (e) {
        console.error(e);
      }
      if (!done && !layer.isConnected) target.append(layer);
      const to = { w: target.offsetWidth, h: target.offsetHeight };
      if (!done && !reduced && opts.resize !== false && (Math.abs(to.w - from.w) > 0.5 || Math.abs(to.h - from.h) > 0.5)) {
        const st = target.style;
        grow = { from, to, at: performance.now() - t0, saved: [st.width, st.height, st.boxSizing, st.overflow] };
        st.boxSizing = "border-box";
        st.overflow = "hidden";
        if (Math.abs(to.w - from.w) > 0.5) st.width = `${from.w}px`;
        if (Math.abs(to.h - from.h) > 0.5) st.height = `${from.h}px`;
      }
    };
    const end = () => {
      if (done) return;
      done = true;
      cancelAnimationFrame(raf);
      removeEventListener("resize", fit);
      doSwap();
      growDone();
      layer.remove();
      canvas.remove();
      for (const el of btns) {
        el.classList.remove(BTN);
        for (const v of ["--pyx-v", "--pyx-cell", "--pyx-ink"]) el.style.removeProperty(v);
      }
      if (btn) btn.style.scale = savedScale;
      target.style.textShadow = savedShadow;
      if (restorePos !== null) target.style.position = restorePos;
      if (current === run) current = null;
      resolve();
    };
    const frame = (now) => {
      if (done) return;
      const ms = now - t0, dpr = window.devicePixelRatio || 1;
      if (!ctx) return end();
      if (grow) {
        const k = springTo((ms - grow.at) / GROW_MS, 8.5, 0.72), st = target.style;
        if (st.width) st.width = `${grow.from.w + (grow.to.w - grow.from.w) * k}px`;
        if (st.height) st.height = `${grow.from.h + (grow.to.h - grow.from.h) * k}px`;
        if (ms - grow.at >= GROW_MS) growDone();
      }
      const r = target.getBoundingClientRect();
      if (Math.abs(r.width - T.w) > 0.5 || Math.abs(r.height - T.h) > 0.5) buildGrid(r);
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.setTransform(dpr, 0, 0, dpr, r.left * dpr, r.top * dpr);
      if (reduced) {
        if (readyAt != null && !swapped && ms >= 120) {
          doSwap();
          fadeFrom = ms;
        }
        const fade = swapped ? smooth2(seg(ms - fadeFrom, 0, 400)) : 0;
        layer.style.opacity = String(1 - fade);
        drawPyxCalm(ctx, T, Math.min(1, ms / D), colors[0]);
        if (swapped && ms - fadeFrom >= 420 && ms >= D) return end();
        raf = requestAnimationFrame(frame);
        return;
      }
      const u = pyxU(ms, readyAt, D);
      if (u >= 1) return end();
      setButton(u);
      if (readyAt != null && u >= 0.23) doSwap();
      const o = g.o, tx = -o.nx, ty = -o.ny;
      const pull = seg(u, 0.02, 0.26), pe = 1 - (1 - pull) ** 2, snap = 1 - springTo(seg(u, 0.26, 0.36));
      const amt = u < 0.26 ? pe : snap, sm = s.pull * amt;
      inner.style.transformOrigin = `${o.ox - bl}px ${o.oy - bt}px`;
      inner.style.transform = sm > 1e-3 ? `translate(${(tx * 16 * sm).toFixed(2)}px, ${(ty * 16 * sm).toFixed(2)}px) scale(${o.nx ? 1 + 0.1 * sm : 1}, ${o.ny ? 1 + 0.1 * sm : 1})` : "";
      const ea = amt * (0.4 + s.pull);
      inner.style.textShadow = ea > 0.02 ? echoes(tx, ty, s.aberrationPx * 0.7 * ea, colors, (s.echoX ?? 0) * ea, (s.echoY ?? 0) * ea) : "";
      const step = Math.floor(ms / 45);
      rows.forEach((el, i) => {
        const tilt = (hashN(i, 1, 17) - 0.5) * 2 * 6 * s.bend * sm, go = hashN(i, step, 3) < s.glitch * sm * 0.5;
        const j = go ? (hashN(i, step, 9) - 0.5) * 2 * (3 + 10 * s.glitch) : 0;
        el.style.transform = sm > 0.01 ? `translate(${(o.ny ? j : 0).toFixed(1)}px, ${(o.nx ? j : 0).toFixed(1)}px) rotate(${tilt.toFixed(2)}deg)` : "";
      });
      const env2 = smooth2(seg(u, 0.34, 0.42)) * (1 - smooth2(seg(u, 0.5, 0.8)));
      const ab = s.aberrationPx * 0.35 * env2;
      target.style.textShadow = swapped && env2 > 0.02 ? `${(-ab).toFixed(2)}px 0 0 ${colors[0]}, ${ab.toFixed(2)}px 0 0 ${colors[Math.floor(colors.length / 2)]}` : savedShadow;
      if (u >= REVEAL_DONE && swapped) layer.style.display = "none";
      else if (swapped && u >= 0.23 && mctx && mimg) {
        if (!maskBusy) {
          pyxReveal(g, u, s, mimg.data, true);
          mctx.putImageData(mimg, 0, 0);
          const src = mask.toDataURL(), img = new Image();
          maskBusy = true;
          img.onload = img.onerror = () => {
            maskBusy = false;
            if (done || layer.style.display === "none") return;
            const url = `url(${src})`, size = `${g.cols * g.cell}px ${g.rows * g.cell}px`;
            Object.assign(layer.style, { maskImage: url, webkitMaskImage: url, maskSize: size, webkitMaskSize: size, maskRepeat: "no-repeat", webkitMaskRepeat: "no-repeat", maskPosition: `${-bl}px ${-bt}px`, webkitMaskPosition: `${-bl}px ${-bt}px` });
          };
          img.src = src;
        }
      }
      drawPyx(ctx, g, u, ms, s, colors);
      raf = requestAnimationFrame(frame);
    };
    setButton(0.01);
    raf = requestAnimationFrame(frame);
    const run = {
      release() {
        if (readyAt == null) readyAt = performance.now() - t0;
      },
      cancel: end,
      finished,
      then: (a, b) => finished.then(a, b)
    };
    current = run;
    return run;
  }
  return {
    play,
    glow,
    set(o) {
      opts = { ...opts, ...o };
    },
    destroy() {
      current?.cancel();
      current = null;
      glowStop?.();
    }
  };
}
function pick(o) {
  const out = {};
  for (const k of Object.keys(PYX_DEFAULTS)) if (typeof o[k] === "number" && Number.isFinite(o[k])) out[k] = o[k];
  return out;
}
function springTo(t, w = 9, z = 0.55) {
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  const wd = w * Math.sqrt(1 - z * z);
  return 1 - Math.exp(-z * w * t) * (Math.cos(wd * t) + z * w / wd * Math.sin(wd * t));
}
function hashN(x, y, s) {
  let h = x * 374761393 + y * 668265263 + s * 2147483647 | 0;
  h = Math.imul(h ^ h >>> 13, 1274126177);
  return ((h ^ h >>> 16) >>> 0) / 4294967296;
}
function echoes(tx, ty, gap, colors, ex = 0, ey = 0) {
  const out = [], n = 4;
  for (let i = 1; i <= n; i++) {
    const c = colors[Math.floor((i - 1) / n * colors.length) % colors.length];
    out.push(`${(tx * gap * i + ex * i).toFixed(2)}px ${(ty * gap * i + ey * i).toFixed(2)}px 0 ${c}`);
  }
  out.push(`${(-tx * gap * 0.35).toFixed(2)}px ${(-ty * gap * 0.35).toFixed(2)}px 0 ${colors[Math.floor(colors.length / 2)]}`);
  return out.join(", ");
}
export {
  HOLD_AT,
  PYX_COLORS,
  PYX_DEFAULTS,
  PYX_ICEDCOFFEE,
  REVEAL_DONE,
  complement,
  contrast,
  drawPyx,
  drawPyxCalm,
  drawPyxGlow,
  isNeutral,
  parseColor,
  pyxButton,
  pyxDome,
  pyxDoneAt,
  pyxGrid,
  pyxReveal,
  pyxSide,
  pyxU,
  pyxlate,
  relight,
  themeBloom
};
