// src/engine.ts: the Pyxlator engine (canvas, no dependencies). The same file runs in IcedCoffee's export (src/pyxlator.ts there),
// so a fix lands in both. Most people want pyxlate() in ./pyxlate.ts instead; this is the frame-by-frame layer under it.
//
// Tuned live in a lab, Dec 2026. One run, as fractions u of its duration:
//   0.00-0.10  press      the button turns to a halftone of its own color
//   0.02-0.26  pull in    the content smears toward the button: rainbow echoes on that side, rows lean, it stretches; a sparse
//                         halftone band rises along the edge nearest the button
//   0.26-0.36  snap       the content springs back as the band bursts
//   0.23-0.37  burst      the tongues surge on as a FILLED dome (quartic ease out) to the far edge: concentric rings, warm at the front
//   0.37       hold       (the app's export: the dome holds here, shimmering, until the file is written: HOLD_AT)
//   0.37-0.56  clear      the dome clears from the button's side out, revealing what's under it; edges and corners keep their dots
//   0.42-1.00  tingle     the dots left sparkle, a dotted outline runs round the edge, and every dot winks out on its own until none are left
// Written for canvas + requestAnimationFrame. No dependencies.

/** what to tune (the lab's Copy settings gives these names) */
export interface PyxSettings {
    durationMs: number;
    /** 0..1: how hard the content is pulled toward the button */ pull: number;
    /** 0..1: the dome's shape (narrower) and how far rows lean */ bend: number;
    /** halftone cell, css px */ cellPx: number;
    /** 0..1.5: dot density */ intensity: number;
    /** 0..1: the dome front's width */ spread: number;
    /** chromatic echoes' spacing, css px */ aberrationPx: number;
    /** 0..1 */ glitch: number;
    /** 0..1: the edge sparkle at the end */ tingle: number;
    /** 0..1: how much each dot's size varies from the others (each dot keeps its own size). Default 0: all alike */ sizeJitter?: number;
    /** css px: each echo is pushed this much further sideways (+ right) and down (+ down), on top of trailing toward the button.
     *  Default 0, 0 */ echoX?: number; echoY?: number;
    /** 0..2: how uneven the build-up's tongues are. 0: one even line, 1: the default, 2: wild */ riseVariance?: number;
}
/** IcedCoffee's export (Q, Dec 5: the lab's "button outside target", the Composer's toolbar above the page) */
export const PYX_ICEDCOFFEE: PyxSettings = { durationMs: 1850, pull: 1, bend: 0.6, cellPx: 6, intensity: 1.5, spread: 0.5, aberrationPx: 10.5, glitch: 0.65, tingle: 1 };
/** the dome is full here: a run that waits (an export not written yet) holds at this u */
export const HOLD_AT = 0.37;
/** from here on, what was under the effect shows through everywhere */
export const REVEAL_DONE = 0.56;

/* ---- small math ---- */
const clamp = (x: number, a = 0, b = 1) => Math.max(a, Math.min(b, x));
export const seg = (u: number, a: number, b: number) => clamp((u - a) / (b - a));
const smooth = (x: number) => x * x * (3 - 2 * x);
/** a damped spring from 0 to 1 over t in 0..1 (a touch of overshoot, settled by the end) */
function spring(t: number, w = 8.5, z = 0.72) {
    if (t <= 0) return 0; if (t >= 1) return 1;
    const wd = w * Math.sqrt(1 - z * z);
    return 1 - Math.exp(-z * w * t) * (Math.cos(wd * t) + ((z * w) / wd) * Math.sin(wd * t));
}
export const hash = (x: number, y: number, s: number) => { let h = (x * 374761393 + y * 668265263 + s * 2147483647) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
const BAYER8 = [[0, 32, 8, 40, 2, 34, 10, 42], [48, 16, 56, 24, 50, 18, 58, 26], [12, 44, 4, 36, 14, 46, 6, 38], [60, 28, 52, 20, 62, 30, 54, 22],
    [3, 35, 11, 43, 1, 33, 9, 41], [51, 19, 59, 27, 49, 17, 57, 25], [15, 47, 7, 39, 13, 45, 5, 37], [63, 31, 55, 23, 61, 29, 53, 21]].map((r) => r.map((v) => (v + 0.5) / 64));

/* ---- colors ---- */
export type RGB = [number, number, number];
export function parseColor(c: string | null | undefined): string | null {
    if (!c) return null;
    const s = c.trim();
    let m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(s);
    if (m) { const h = m[1].length === 3 ? [...m[1]].map((x) => x + x).join("") : m[1]; return "#" + h.toUpperCase(); }
    m = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:[\s,/]+([\d.]+%?))?\s*\)$/i.exec(s);
    if (m) {
        const a = m[4] === undefined ? 1 : m[4].endsWith("%") ? parseFloat(m[4]) / 100 : parseFloat(m[4]);
        if (a < 0.5) return null;   // a see-through color isn't one the bloom can use
        return rgb2hex([+m[1] / 255, +m[2] / 255, +m[3] / 255]);
    }
    return null;
}
const hex2rgb = (h: string): RGB => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255) as RGB;
const rgb2hex = (c: RGB) => "#" + c.map((v) => Math.round(clamp(v) * 255).toString(16).padStart(2, "0")).join("").toUpperCase();
function rgb2hsl([r, g, b]: RGB): RGB {
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2;
    if (mx === mn) return [0, 0, l];
    const d = mx - mn, s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
    const h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return [h * 60, s, l];
}
function hsl2rgb([h, s, l]: RGB): RGB {
    const k = (n: number) => (n + h / 30) % 12, a = s * Math.min(l, 1 - l);
    const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
    return [f(0), f(8), f(4)];
}
const lum = (hex: string) => { const [r, g, b] = hex2rgb(hex).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
export const contrast = (a: string, b: string) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
/** grays, near-blacks and creams: no useful complement, so they sit the bloom out */
export function isNeutral(hex: string) { const c = hex2rgb(hex), [, , l] = rgb2hsl(c); return Math.max(...c) - Math.min(...c) < 0.12 || l < 0.14 || l > 0.94; }
export const complement = (hex: string) => { const [h, s, l] = rgb2hsl(hex2rgb(hex)); return rgb2hex(hsl2rgb([(h + 180) % 360, s, l])); };
const hueOf = (hex: string) => rgb2hsl(hex2rgb(hex))[0];
const sameish = (a: string, b: string) => { const [h1, , l1] = rgb2hsl(hex2rgb(a)), [h2, , l2] = rgb2hsl(hex2rgb(b)); const dh = Math.min(Math.abs(h1 - h2), 360 - Math.abs(h1 - h2)); return dh < 10 && Math.abs(l1 - l2) < 0.12; };
/** lightened (on a dark surface) or darkened (on a light one) until it reads: 4.5:1 on dark, 2.6:1 on light; grays stay gray */
export function relight(hex: string, surface: string): string {
    const dark = lum(surface) < 0.25;
    let [h, s, l] = rgb2hsl(hex2rgb(hex)), out = hex;
    for (let i = 0; i < 40 && contrast(out, surface) < (dark ? 4.5 : 2.6); i++) {
        l = dark ? Math.min(0.92, l + 0.025) : Math.max(0.08, l - 0.025); s = s > 0.08 ? Math.max(s, 0.45) : s;
        out = rgb2hex(hsl2rgb([h, s, l]));
    }
    return out;
}
/** the bloom's colors from a theme, as the lab's "From the theme" makes them: the theme's chromatic colors (the first, its accent,
 *  counts twice) each with its complement, then the brand's own colors that aren't already there; neutrals skipped; re-lit for
 *  `surface`; hue-sorted so the rings read as one rainbow */
export function themeBloom(themeColors: (string | null | undefined)[], brand: (string | null | undefined)[], surface: string, complements = true): string[] {
    const chromatic: string[] = [];
    for (const c0 of themeColors) { const c = parseColor(c0); if (!c || isNeutral(c) || chromatic.some((x) => sameish(x, c))) continue; chromatic.push(c); }
    const list: string[] = [];
    chromatic.forEach((c, i) => { list.push(c); if (i === 0) list.push(c); if (complements) list.push(complement(c)); });
    for (const c0 of brand) { const c = parseColor(c0); if (c && !isNeutral(c) && !list.some((x) => sameish(x, c))) list.push(c); }
    if (!list.length) list.push("#FFAF43");
    const surf = parseColor(surface) || "#FFFFFF";
    return list.map((c) => relight(c, surf)).sort((a, b) => hueOf(a) - hueOf(b));
}

/* ---- the timeline of a run that may wait ---- */
/** u (0..1) at `at` ms since the start, when the work was done at `readyAt` (null: not yet). It plays to HOLD_AT, holds there while
 *  it waits, then plays on from the moment the work is done. Never a jump */
export function pyxU(at: number, readyAt: number | null, durationMs: number): number {
    const holdStart = HOLD_AT * durationMs;
    if (at <= holdStart) return Math.max(0, at) / durationMs;
    if (readyAt == null) return HOLD_AT;
    const resume = Math.max(holdStart, readyAt);
    return at <= resume ? HOLD_AT : Math.min(1, HOLD_AT + (at - resume) / durationMs);
}
/** when the run ends (null while the work isn't done) */
export function pyxDoneAt(readyAt: number | null, durationMs: number): number | null {
    return readyAt == null ? null : Math.max(HOLD_AT * durationMs, readyAt) + (1 - HOLD_AT) * durationMs;
}

/* ---- the button ---- */
/** the button's own halftone at u: `on` while it's dots; `v` 0..1 the dots' size (it opens up on the press, thins while the
 *  content is pulled, and fills back in after the burst) */
export function pyxButton(u: number): { on: boolean; v: number } {
    const ht = seg(u, 0, 0.1), gone = smooth(seg(u, 0.1, 0.26)), back = smooth(seg(u, 0.3, 0.38));
    return { on: u > 0.005 && u < 0.38, v: clamp((1 - 0.55 * ht) * (1 - gone * 0.6) + back) };
}

/* ---- geometry ---- */
export type PyxSide = "top" | "bottom" | "left" | "right";
export interface PyxRect { x: number; y: number; w: number; h: number }
export interface PyxOrigin { side: PyxSide; nx: number; ny: number; ox: number; oy: number }
/** which side of `T` the point `b` (the button's center) is on, as that edge's inward normal and where on the edge the dome starts */
export function pyxSide(T: PyxRect, b: { x: number; y: number }, force?: PyxSide): PyxOrigin {
    let side: PyxSide;
    if (force) side = force;
    else if (b.y < T.y) side = "top"; else if (b.y > T.y + T.h) side = "bottom"; else if (b.x < T.x) side = "left"; else if (b.x > T.x + T.w) side = "right";
    else { const ds: Record<PyxSide, number> = { top: b.y - T.y, bottom: T.y + T.h - b.y, left: b.x - T.x, right: T.x + T.w - b.x }; side = (Object.keys(ds) as PyxSide[]).reduce((a, c) => (ds[a] <= ds[c] ? a : c)); }
    const cx = clamp(b.x, T.x, T.x + T.w), cy = clamp(b.y, T.y, T.y + T.h);
    return ({
        top: { side, nx: 0, ny: 1, ox: cx, oy: T.y }, bottom: { side, nx: 0, ny: -1, ox: cx, oy: T.y + T.h },
        left: { side, nx: 1, ny: 0, ox: T.x, oy: cy }, right: { side, nx: -1, ny: 0, ox: T.x + T.w, oy: cy },
    } as Record<PyxSide, PyxOrigin>)[side];
}
/** the target's cell grid: per cell its depth from the button's edge, its distance along it, its dome distance, its distance in from
 *  the target's (rounded) edge and from the nearest corner, two dither thresholds and a random */
export interface PyxGrid {
    T: PyxRect; o: PyxOrigin; cell: number; cols: number; rows: number; n: number; depthMax: number; maxD: number; maxLat: number; diag: number;
    depth: Float32Array; lat: Float32Array; d: Float32Array; e: Float32Array; corner: Float32Array; bay: Float32Array; bay2: Float32Array; rnd: Float32Array; inside: Uint8Array;
}
export function pyxGrid(T: PyxRect, o: PyxOrigin, s: Pick<PyxSettings, "cellPx" | "bend">, radius = 0): PyxGrid {
    const cell = Math.max(1, s.cellPx), K = 0.7 + 0.9 * s.bend, cols = Math.max(1, Math.ceil(T.w / cell)), rows = Math.max(1, Math.ceil(T.h / cell)), n = cols * rows;
    const g: PyxGrid = { T, o, cell, cols, rows, n, depthMax: o.nx ? T.w : T.h, maxD: 0, maxLat: 1, diag: Math.hypot(T.w, T.h),
        depth: new Float32Array(n), lat: new Float32Array(n), d: new Float32Array(n), e: new Float32Array(n), corner: new Float32Array(n),
        bay: new Float32Array(n), bay2: new Float32Array(n), rnd: new Float32Array(n), inside: new Uint8Array(n) };
    const r = Math.min(radius, T.w / 2, T.h / 2);
    for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
        const k = j * cols + i, lx = (i + 0.5) * cell, ly = (j + 0.5) * cell, px = T.x + lx - o.ox, py = T.y + ly - o.oy;
        g.depth[k] = px * o.nx + py * o.ny;
        g.lat[k] = Math.abs(-px * o.ny + py * o.nx);
        g.d[k] = Math.hypot(g.depth[k], g.lat[k] * K);
        const qx = Math.abs(lx - T.w / 2) - (T.w / 2 - r), qy = Math.abs(ly - T.h / 2) - (T.h / 2 - r);
        const sd = Math.min(Math.max(qx, qy), 0) + Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) - r;
        g.e[k] = -sd; g.inside[k] = sd < 0 ? 1 : 0;
        g.corner[k] = Math.min(Math.hypot(lx, ly), Math.hypot(T.w - lx, ly), Math.hypot(lx, T.h - ly), Math.hypot(T.w - lx, T.h - ly));
        g.bay[k] = BAYER8[j & 7][i & 7]; g.bay2[k] = BAYER8[(j + 3) & 7][(i + 5) & 7]; g.rnd[k] = hash(i, j, 7);
        if (g.inside[k]) { g.maxD = Math.max(g.maxD, g.d[k]); g.maxLat = Math.max(g.maxLat, g.lat[k]); }
    }
    g.maxD = Math.max(1, g.maxD);
    return g;
}

/* ---- what was there before, as pictures (the page doesn't move: its picture does) ---- */
export interface PyxBefore {
    /** the content, as it looked when the run began, sized to the target's box (`box`, the same units as the grid) */
    image: CanvasImageSource; box: PyxRect;
    /** the content's ink (its dark parts) in each echo color, the same size as `image` */ echoes: CanvasImageSource[];
}
/** `image`'s ink in each of `colors` (alpha from how much darker than `paper` each pixel is), made once per run */
export function pyxInk(image: HTMLCanvasElement, paper: string, colors: string[]): HTMLCanvasElement[] {
    const w = image.width, h = image.height, src = image.getContext("2d")?.getImageData(0, 0, w, h);
    if (!src) return [];
    const pl = Math.max(0.05, lum(parseColor(paper) || "#FFFFFF")), a = new Uint8ClampedArray(w * h);
    for (let i = 0, p = 0; i < a.length; i++, p += 4) {
        const d = src.data, l = (0.2126 * d[p] + 0.7152 * d[p + 1] + 0.0722 * d[p + 2]) / 255;
        a[i] = Math.round(clamp(((pl - l * l) / pl) * 1.6) * (d[p + 3] / 255) * 255);
    }
    return colors.map((c) => {
        const cv = document.createElement("canvas"); cv.width = w; cv.height = h;
        const x = cv.getContext("2d"); if (!x) return cv;
        const out = x.createImageData(w, h), [r, g, b] = hex2rgb(parseColor(c) || "#FFAF43").map((v) => Math.round(v * 255));
        for (let i = 0, p = 0; i < a.length; i++, p += 4) { out.data[p] = r; out.data[p + 1] = g; out.data[p + 2] = b; out.data[p + 3] = a[i]; }
        x.putImageData(out, 0, 0);
        return cv;
    });
}

/* ---- the dome and the reveal ---- */
/** the dome's front at u: its radius `R` (in the grid's units, from the button's edge) and how soft its front is */
export function pyxDome(g: PyxGrid, u: number, s: Pick<PyxSettings, "spread">): { R: number; soft: number } {
    const burst = seg(u, 0.23, HOLD_AT), grow = 1 - (1 - burst) ** 4;
    return { R: grow * g.maxD * 1.04, soft: (0.1 + 0.25 * s.spread) * g.depthMax };
}
type RiseS = Pick<PyxSettings, "spread" | "pull" | "bend" | "durationMs" | "riseVariance">;
const vn = (x: number, seed: number) => { const i0 = Math.floor(x), fr = x - i0, e = fr * fr * (3 - 2 * fr); return hash(i0, 0, seed) * (1 - e) + hash(i0 + 1, 0, seed) * e; };
/** the build-up at cell `k`: how high its tongue reaches there (`top`, before the band fades) and the lumpy noise behind it (`n`).
 *  Its clock is the run's (not the wall's) and stops when the burst starts, so the burst launches from exactly these tongues */
export function pyxRise(g: PyxGrid, k: number, u: number, s: RiseS): { top: number; n: number } {
    const sd = g.o, cell = g.cell, T = g.T, along = (sd.nx ? Math.floor(k / g.cols) : k % g.cols) * cell, L = sd.nx ? T.h : T.w;
    const t = Math.min(u, 0.23) * s.durationMs / 1000, w = Math.max(16, L / 9);
    // lumpy value noise along the edge (two layers sliding opposite ways) plus a wobble: some parts surge, others lag
    const n = 0.6 * vn(along / w + t * 0.8, 51) + 0.4 * vn(along / (w * 0.4) - t * 1.7, 53) + 0.08 * Math.sin(along / (w * 0.3) + t * 7);
    const rv = s.riseVariance ?? 1, reach = Math.max(0.06, 0.825 + (n - 0.5) * 1.05 * rv);   // rv 0: all one height
    const h = (0.32 + 0.3 * s.pull) * g.depthMax * smooth(seg(u, 0.03, 0.23));
    return { top: Math.max(1, h * reach * (1 - 0.22 * (g.lat[k] / g.maxLat) ** 2)), n };
}
/** how far the dome's front is past cell `k` (> 0: inside the dome). The front starts as the build-up's tongues and the dome
 *  pushes them out, the middle first, so the burst is the build-up going on, not a second shape */
export function pyxInto(g: PyxGrid, k: number, u: number, s: RiseS, R: number): number {
    if (u < 0.23) return -1;
    // a soft hump, not a circle: no steep walls, so every tongue is pushed on, the middle most (it still covers all the circle did)
    const x = (g.lat[k] * (0.7 + 0.9 * s.bend)) / Math.max(1, R), dome = R * Math.max(0, 1 - 0.5 * x * x);
    // the tongues' lumps carry on into the front (never shrinking it, so it still covers everything by the end)
    const r = pyxRise(g, k, u, s);
    return r.top + dome * (1 + 0.45 * Math.max(0, r.n) * (s.riseVariance ?? 1)) - g.depth[k];
}
/** the reveal at u, one RGBA pixel per cell (`out`: cols x rows x 4): alpha 255 where what's under the effect shows (the dome's middle
 *  has passed), 0 where the old content stays; `invert` flips it (a mask that keeps the old content) */
export function pyxReveal(g: PyxGrid, u: number, s: RiseS, out: Uint8ClampedArray, invert = false) {
    const { R, soft } = pyxDome(g, u, s), all = u >= REVEAL_DONE, none = u < 0.23;
    for (let k = 0; k < g.n; k++) {
        const on = g.inside[k] && (all || (!none && clamp((pyxInto(g, k, u, s, R) - soft * 0.5) / (soft * 0.8)) > g.bay2[k]));
        out[k * 4 + 3] = on !== invert ? 255 : 0;
    }
}

/* ---- one frame ---- */
const dot = (path: Path2D, x: number, y: number, cell: number, v: number) => { const s = Math.max(1, Math.min(cell - 0.6, cell * (0.28 + 0.72 * v))); path.rect(x + (cell - s) / 2, y + (cell - s) / 2, s, s); };
const bandAt = (ci: number, b: number, n: number) => { const f = (((ci % 1) + 1) % 1) * n, a0 = Math.floor(f); return b < f - a0 ? (a0 + 1) % n : a0; };

/** draws the run at `u` into `ctx` (its units: the grid's), `ms` its wall time (the sparkle's steps follow it, so a held dome keeps
 *  shimmering). `before` (optional) is what was there: drawn pulled, echoed and leaning, and cut away where the dome has revealed what's
 *  under it; without it the dots alone play over the live content. `paper` fills behind the picture while it moves. `mask` is a scratch
 *  canvas the reveal is drawn into (one px per cell) */
export function drawPyx(ctx: CanvasRenderingContext2D, g: PyxGrid, u: number, ms: number, s: PyxSettings, colors: string[], o: { before?: PyxBefore | null; paper?: string; mask?: HTMLCanvasElement } = {}) {
    const cell = g.cell, T = g.T, sd = g.o, nB = Math.max(1, colors.length), ring = (f: number) => f * 0.85;
    // ---- the content, as it was: pulled toward the button (it stretches, its rows lean, echoes trail it), then it springs back ----
    const pull = seg(u, 0.02, 0.26), pe = 1 - (1 - pull) ** 2, snap = 1 - spring(seg(u, 0.26, 0.36), 9, 0.55);
    const amt = u < 0.26 ? pe : snap, sm = s.pull * amt;
    const env2 = smooth(seg(u, 0.34, 0.42)) * (1 - smooth(seg(u, 0.5, 0.8)));
    const b = o.before;
    if (b && u < REVEAL_DONE) {
        const tx = -sd.nx, ty = -sd.ny, step = Math.floor(ms / 45);
        ctx.save();
        ctx.beginPath(); ctx.rect(T.x, T.y, T.w, T.h); ctx.clip();
        ctx.fillStyle = o.paper || "#FFFFFF"; ctx.fillRect(T.x, T.y, T.w, T.h);
        // stretch toward the button, from the button's edge
        ctx.translate(sd.ox + tx * 16 * sm, sd.oy + ty * 16 * sm);
        ctx.scale(sd.nx ? 1 + 0.1 * sm : 1, sd.ny ? 1 + 0.1 * sm : 1);
        ctx.translate(-sd.ox, -sd.oy);
        const bx = b.box, horiz = !sd.nx;   // rows run across the button's edge: strips of the picture lean, each its own way
        const strips = Math.max(1, Math.round((horiz ? bx.h : bx.w) / 22));
        const drawStrips = (img: CanvasImageSource, dx: number, dy: number, alpha: number, op: GlobalCompositeOperation) => {
            const iw = (img as HTMLCanvasElement).width || bx.w, ih = (img as HTMLCanvasElement).height || bx.h;   // (the echoes are smaller pictures)
            ctx.globalAlpha = alpha; ctx.globalCompositeOperation = op;
            for (let j = 0; j < strips; j++) {
                const a0 = j / strips, a1 = (j + 1) / strips;
                const tilt = ((hash(j, 1, 17) - 0.5) * 2 * 6 * s.bend * sm * Math.PI) / 180;
                const go = hash(j, step, 3) < s.glitch * sm * 0.5, jit = go ? (hash(j, step, 9) - 0.5) * 2 * (3 + 10 * s.glitch) : 0;
                const sx = horiz ? 0 : a0 * iw, sy = horiz ? a0 * ih : 0, sw = horiz ? iw : (a1 - a0) * iw, sh = horiz ? (a1 - a0) * ih : ih;
                const x = bx.x + (horiz ? 0 : a0 * bx.w), y = bx.y + (horiz ? a0 * bx.h : 0), w = horiz ? bx.w : (a1 - a0) * bx.w, h = horiz ? (a1 - a0) * bx.h : bx.h;
                ctx.save();
                ctx.translate(x + w / 2 + dx + (horiz ? jit : 0), y + h / 2 + dy + (horiz ? 0 : jit)); if (tilt) ctx.rotate(tilt);
                ctx.drawImage(img, sx, sy, sw, sh, -w / 2, -h / 2, w, h);
                ctx.restore();
            }
        };
        // the echoes first (the source's stacked rainbow copies on the button's side), then the content multiplied over them, so its
        // ink stays dark and its paper lets the colors through (as a text-shadow sits behind the text)
        const ea = amt * (0.4 + s.pull);
        if (ea > 0.02 && b.echoes.length) {
            const n = 4;
            for (let i = n; i >= 1; i--) {
                const off = i * s.aberrationPx * 0.7 * ea, img = b.echoes[Math.floor(((i - 1) / n) * b.echoes.length) % b.echoes.length];
                drawStrips(img, tx * off + i * (s.echoX ?? 0) * ea, ty * off + i * (s.echoY ?? 0) * ea, 1, "source-over");
            }
            const back = s.aberrationPx * 0.25 * ea;
            drawStrips(b.echoes[Math.floor(b.echoes.length / 2)], -tx * back, -ty * back, 1, "source-over");
            drawStrips(b.image, 0, 0, 1, "multiply");
        } else drawStrips(b.image, 0, 0, 1, "source-over");
        ctx.restore();
    }

    // ---- band, dome, reveal, tingle: one pass over the cells ----
    const bandFade = 1 - smooth(seg(u, 0.26, 0.34)), bandOn = u > 0.03 && bandFade > 0;
    const { R, soft } = pyxDome(g, u, s);
    const clear = smooth(seg(u, HOLD_AT, 0.55)), clearR = clear * g.maxD * 1.15;
    const tAmp = smooth(seg(u, 0.42, 0.54)) * s.tingle * 1.5, tail = seg(u, 0.5, 0.985);
    const tStep = Math.floor(ms / 80), flick = Math.floor(ms / 50);
    const paths = Array.from({ length: nB }, () => new Path2D());
    const mctx = b && o.mask && u >= 0.23 && u < REVEAL_DONE ? o.mask.getContext("2d") : null;
    let mimg: ImageData | null = null;
    if (mctx && o.mask) { if (o.mask.width !== g.cols || o.mask.height !== g.rows) { o.mask.width = g.cols; o.mask.height = g.rows; } mimg = mctx.createImageData(g.cols, g.rows); pyxReveal(g, u, s, mimg.data); }
    for (let k = 0; k < g.n; k++) {
        if (!g.inside[k]) continue;
        const x = T.x + (k % g.cols) * cell, y = T.y + Math.floor(k / g.cols) * cell;
        const rise = bandOn || u >= 0.23 ? pyxRise(g, k, u, s) : null, into = rise && u >= 0.23 ? pyxInto(g, k, u, s, R) : -1;
        let v = 0, ci = 0, sparkle = false;
        if (rise && bandOn) {   // the build-up along the button's edge: uneven tongues of dots, a bright crest, embers ahead
            const n = rise.n, top = rise.top * bandFade, f = g.depth[k] / top, absorbed = into > 0 ? clamp(1 - into / (0.5 * soft)) : 1;
            if (f < 1.12) {
                // dense at the edge, thinning upward, then a bright crest at the top of each tongue (it reads even when sparse)
                v = 0.55 * Math.max(0, 1 - f) ** 0.9 + 0.55 * Math.exp(-(((f - 0.86) / 0.17) ** 2));
                v *= 0.7 + 0.6 * hash(k, Math.floor(ms / 90), 23);   // grain: not every dot the same strength
                if (s.glitch && hash(k, flick, 5) < 0.12 * s.glitch) v *= 0.3;
                v *= absorbed;   // where the dome has passed, the tongue is now its front
                ci = ring(clamp((1.1 - f) / 0.8)) + 0.3 * n + g.rnd[k] * 0.05;   // the tallest tongues shift hue
            } else if (f < 2 && hash(k, Math.floor(ms / 70), 37) < 0.06 * (2 - f)) {   // embers: loose dots flicking up ahead of it
                v = 0.6; ci = ring(0.05 + 0.2 * g.rnd[k]) + 0.3 * n;
            }
        }
        if (rise && into > 0) {   // the dome: grows out of the tongues; filled rings, warm at the front; clears from the button's side out
            const f = clamp(g.depth[k] / (g.depth[k] + into)), front = 0.88 * Math.exp(-((into / soft - 0.45) ** 2) * 2), body = (0.4 + 0.25 * s.spread) * (0.45 + 0.55 * f);
            let dv = Math.max(front, body);
            const keep = Math.min(1, Math.exp(-g.e[k] / (8 * cell)) * (1 + Math.exp(-g.corner[k] / (12 * cell))));
            if (clear > 0) dv *= Math.max(clamp((g.d[k] - clearR) / soft), keep * (1 - clear * 0.5));
            if (s.glitch) dv += (hash(k, flick, 7) - 0.5) * 0.25 * s.glitch * Math.max(env2, u >= HOLD_AT && clear === 0 ? 0.6 : 0);
            if (dv > v) { v = dv; ci = ring(clamp(1 - f)) + 0.3 * rise.n + g.rnd[k] * 0.05; }   // the tongues' hues carry on
        }
        if (tAmp > 0) {   // the edges and corners sparkle, plus a dotted outline
            const edge = Math.exp(-g.e[k] / (3 * cell)) * (0.7 + 1.4 * Math.exp(-g.corner[k] / (14 * cell)));
            const tv = edge * tAmp * (0.5 + 0.5 * hash(k, tStep, 13));
            const outline = g.e[k] < cell * 1.1 && (k + Math.floor(k / g.cols)) & 1 ? tAmp * 0.9 : 0;
            const best = Math.max(tv, outline);
            if (best > v) { v = best; ci = hash(k, 1, 19) * 0.3 + g.corner[k] / g.diag + u * 0.5; sparkle = true; }
        }
        if (tail > 0 && v > 0) {   // every dot left winks out at its own moment, blinking as it goes: never a sudden stop
            const life = 0.06 + 0.94 * hash(k, 0, 29) ** 1.5;
            if (tail >= life) continue;
            const left = (life - tail) / life;
            if (left < 0.4 && hash(k, tStep, 31) < 0.5 * (1 - left / 0.4) + 0.15) continue;
            v *= 0.6 + 0.4 * Math.min(1, left / 0.4);
        }
        v *= s.intensity;
        if (v < 0.14 || v <= g.bay[k] * 0.55) continue;
        // each dot its own size, the same every frame. Applied after the cap, so dots that are already full size (the edge
        // tingle, the dome's front) vary too instead of all clamping to one size
        const jit = s.sizeJitter ? 1 + (hash(k, 0, 41) * 2 - 1) * s.sizeJitter : 1;
        // a sparkle's strength only decides whether it shows: every sparkle is one size (sizeJitter alone varies it)
        dot(paths[bandAt(ci, g.bay2[k], nB)], x, y, cell, (sparkle ? 1 : Math.min(1, v)) * jit);
    }
    // the reveal: what's under the effect shows where the dome has passed (the picture of the old content is cut away there)
    if (mctx && mimg && o.mask) {
        mctx.putImageData(mimg, 0, 0);
        ctx.save(); ctx.globalCompositeOperation = "destination-out"; ctx.imageSmoothingEnabled = false;
        ctx.drawImage(o.mask, 0, 0, g.cols, g.rows, T.x, T.y, g.cols * cell, g.rows * cell);
        ctx.restore();
    }
    colors.forEach((c, i) => { ctx.fillStyle = c; ctx.fill(paths[i]); });
}

/** a standing glow of dots for a hover that hasn't pressed anything yet. `at` is the button's center (the grid's units); `hole`
 *  (the button's box) is left clear so the button stays on top.
 *  With `from` (a hover is on: the pointer) the dots stream level into the button from both sides, mirrored at it (straight
 *  across, they never turn to follow the pointer), thickest at the button; without it they gather round the button. `amount` 0..1: at 0 nothing; as it rises there are more of them, bigger.
 *  Warm by the button, cool further out. They move with `ms`, so a held hover stays alive */
export function drawPyxGlow(ctx: CanvasRenderingContext2D, g: PyxGrid, amount: number, ms: number, s: PyxSettings, colors: string[], at: { x: number; y: number }, from?: { x: number; y: number } | null, hole?: { x: number; y: number; w: number; h: number; r: number } | null) {
    if (amount <= 0.005) return;
    const cell = g.cell, T = g.T, nB = Math.max(1, colors.length), paths = Array.from({ length: nB }, () => new Path2D());
    const L = (0.08 + 0.5 * amount) * Math.max(T.w, T.h), step = Math.floor(ms / 110), flick = Math.floor(ms / 50), ring01 = (f: number) => f * 0.85;
    for (let k = 0; k < g.n; k++) {
        if (!g.inside[k]) continue;
        const i = k % g.cols, j = Math.floor(k / g.cols), x = T.x + i * cell, y = T.y + j * cell;
        const cx = x + cell / 2, cy = y + cell / 2;
        if (hole) {   // the button stays clear, above the dots (a rounded box with a little air round it)
            const hx = Math.abs(cx - (hole.x + hole.w / 2)) - (hole.w / 2 - hole.r), hy = Math.abs(cy - (hole.y + hole.h / 2)) - (hole.h / 2 - hole.r);
            if (Math.hypot(Math.max(hx, 0), Math.max(hy, 0)) + Math.min(Math.max(hx, hy), 0) - hole.r < cell * 0.75) continue;
        }
        let v = 0, ci: number, organic = false;
        if (from) {
            // tongues of dots running level into the button from both sides, mirrored at it: like the build-up, every lane reaches
            // its own length (lumpy noise sliding over time), with grain, a bright tip, clumps drifting in and embers flicking out
            // ahead. They reach further out (and fill in) as the amount rises
            organic = true;
            const tsec = ms / 1000, ax = Math.abs(cx - at.x), q = Math.abs(cy - at.y), side = cx < at.x ? 0 : 1;
            const lw = Math.max(2 * cell, T.h / 3);
            const n = 0.6 * vn(cy / lw + tsec * 0.9 + side * 17, 71) + 0.4 * vn(cy / (lw * 0.45) - tsec * 1.6 + side * 29, 73);
            const rv = s.riseVariance ?? 1, base = Math.max(3 * cell, (0.12 + 0.55 * amount) * Math.max(T.w, T.h));
            const reach = base * Math.max(0.15, 0.8 + (n - 0.5) * 1.1 * Math.max(0.35, rv)), t = 1 - ax / reach;
            const W = Math.max(2 * cell, (0.45 + 0.75 * amount) * T.h * 0.55 * (0.8 + 0.4 * n));
            const lane = Math.exp(-((q / W) ** 2));
            if (t > 0) {
                const tip = Math.exp(-(((t - 0.1) / 0.09) ** 2));   // the bright tip of each tongue
                v = (0.55 * clamp(t) ** 0.8 + 0.55 * tip) * lane;
                v *= 0.55 + 0.9 * vn(ax / (5 * cell) + tsec * 9, 77 + side);   // clumps drifting in toward the button
                v *= 0.7 + 0.6 * hash(k, Math.floor(ms / 90), 23);              // grain
                v *= 0.45 + 0.75 * amount;
            } else if (t > -0.7 && hash(k, Math.floor(ms / 70), 37) < 0.07 * (1 + t / 0.7) * lane * (0.4 + amount)) {
                v = 0.6;   // embers flicking out ahead of the tongues
            }
            ci = ring01(clamp((1.1 - (1 - t)) / 0.8)) + 0.3 * n + g.rnd[k] * 0.05;
        } else {
            const f = Math.hypot(cx - at.x, cy - at.y) / L;
            v = amount * Math.exp(-(f ** 1.6)) * (0.8 + 0.4 * hash(k, step, 61));
            ci = clamp(f * 0.6) * 0.85 + g.rnd[k] * 0.05;
        }
        if (s.glitch && hash(k, flick, 63) < 0.08 * s.glitch) v *= 0.3;
        v *= s.intensity;
        // the ordered dither fills in evenly; the tongues mix in a random threshold so they never read as a pattern
        if (v < 0.14 || v <= (organic ? 0.45 * g.bay[k] + 0.55 * hash(k, 0, 79) : g.bay[k]) * (organic ? 0.75 : 0.9)) continue;
        const jit = s.sizeJitter ? 1 + (hash(k, 0, 41) * 2 - 1) * s.sizeJitter : 1;
        dot(paths[bandAt(ci, g.bay2[k], nB)], x, y, cell, Math.min(1, v) * jit);
    }
    colors.forEach((c, i) => { ctx.fillStyle = c; ctx.fill(paths[i]); });
}

/** reduced motion: nothing moves. A soft accent edge comes and goes over `T` while it runs (`p` 0..1) */
export function drawPyxCalm(ctx: CanvasRenderingContext2D, T: PyxRect, p: number, accent: string) {
    const a = Math.sin(Math.PI * clamp(p));
    if (a <= 0.01) return;
    ctx.save(); ctx.globalAlpha = 0.7 * a; ctx.strokeStyle = accent; ctx.lineWidth = 1.5;
    ctx.strokeRect(T.x + 0.75, T.y + 0.75, T.w - 1.5, T.h - 1.5);
    ctx.restore();
}
