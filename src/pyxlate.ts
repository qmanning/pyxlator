// src/pyxlate.ts: pyxlate(), the Pyxlator on any element. Press a button: the element's content is pulled toward it, a halftone
// dome bursts out of the edge nearest the button, clears to show the new content, and the last dots twinkle away.
//
// Your page is never restyled for good. While a run plays, pyxlate() adds:
//   - a copy of the element's content, laid over it (that copy is what gets pulled, echoed and cut away), removed at the end
//   - one canvas over the window for the dots (pointer-events: none), removed at the end
//   - a class and three custom properties on the button (its fill turns to dots of its own color), taken off at the end
//   - position: relative on the element, only if it was static, put back at the end
import {
    PYX_ICEDCOFFEE, HOLD_AT, REVEAL_DONE, pyxU, pyxButton, pyxSide, pyxGrid, pyxReveal, drawPyx, drawPyxCalm, drawPyxGlow, parseColor, relight, seg,
    type PyxSettings, type PyxSide, type PyxGrid,
} from "./engine";

/** the defaults: the settings IcedCoffee's export uses */
export const PYX_DEFAULTS: PyxSettings = { ...PYX_ICEDCOFFEE, sizeJitter: 0, echoX: 0, echoY: 0, riseVariance: 1 };
/** the default colors: hot pink, orange, sky blue, violet */
export const PYX_COLORS = ["#FF3366", "#FF9933", "#33CCFF", "#9966FF"];

export interface PyxlateOptions extends Partial<PyxSettings> {
    /** the button that starts it. The dome grows from the element's edge nearest it, from where the button is along that edge.
     *  Without one, it grows from the top, in the middle */
    button?: HTMLElement | null;
    /** the dots' colors (any CSS hex or rgb). Default: PYX_COLORS */
    colors?: string[];
    /** lighten or darken each color until it reads on the element's background (4.5:1 on dark, 2.6:1 on light). Default: true */
    relight?: boolean;
    /** force the edge the dome grows from. Useful for a short row whose button sits at one end: "right" */
    side?: PyxSide;
    /** corner radius of the element, px. Default: read from its border-radius */
    radius?: number;
    /** true: the calm version (a fade and a soft outline, nothing moves). Default: follows prefers-reduced-motion */
    reducedMotion?: boolean;
    /** when the new content is a different size, the element springs from its old size to its new one. Default: true */
    resize?: boolean;
}
export interface PyxPlay {
    /** called once, under the dome, to change the element's content to its new state (Join turns into Leave, a form into "Sent") */
    swap?: () => void;
    /** true: the dome holds once it's full (it keeps shimmering) until you call release(), for real work that takes a while */
    hold?: boolean;
    /** grow from this point instead of the button (window coordinates, like a pointer event's clientX and clientY): the dome
     *  starts on the element's edge nearest it. For a hover: pass where the pointer came in. The button isn't pressed */
    from?: { x: number; y: number };
}
export interface PyxRun extends PromiseLike<void> {
    /** the work is done: the dome clears and the run finishes */
    release(): void;
    /** stop now and put everything back (swap is still called if it hadn't been, so the content ends in its new state) */
    cancel(): void;
    /** resolves when the run has finished and everything is put back */
    finished: Promise<void>;
}
export interface Pyxlator {
    play(o?: PyxPlay): PyxRun;
    /** a standing glow of dots, 0..1, for a hover before the press (say, how close the pointer is to the button). Pass `from` (the
     *  pointer, window coordinates) and the dots stream from its side toward the button; without it they gather round the button.
     *  It eases to each new value; 0 fades it out and removes it. A play() takes over from it. Nothing with reduced motion */
    glow(amount: number, from?: { x: number; y: number }): void;
    /** change settings between runs */
    set(o: PyxlateOptions): void;
    /** stop any run and forget the element */
    destroy(): void;
}

const STYLE_ID = "pyxlator-style";
const BTN = "pyx-btn";
function injectStyle() {
    if (document.getElementById(STYLE_ID)) return;
    const st = document.createElement("style"); st.id = STYLE_ID;
    st.textContent = `.${BTN}{background-color:transparent!important;box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--pyx-ink,currentColor) 45%,transparent)!important;`
        + `background-image:radial-gradient(circle at center,var(--pyx-ink,currentColor) calc(var(--pyx-v,1)*var(--pyx-cell,4px)*.5),transparent calc(var(--pyx-v,1)*var(--pyx-cell,4px)*.5 + .6px))!important;`
        + `background-size:var(--pyx-cell,4px) var(--pyx-cell,4px)!important;background-position:center!important}`
        + `.pyx-before{position:absolute;inset:0;overflow:hidden;pointer-events:none;z-index:2147483000;box-sizing:border-box}`
        + `.pyx-before>.pyx-inner{position:absolute;inset:0;box-sizing:border-box;will-change:transform}`;
    document.head.append(st);
}

const COPY_LAYOUT = ["display", "flexDirection", "flexWrap", "alignItems", "alignContent", "justifyContent", "justifyItems", "gap", "rowGap", "columnGap",
    "gridTemplateColumns", "gridTemplateRows", "gridTemplateAreas", "gridAutoFlow", "paddingTop", "paddingRight", "paddingBottom", "paddingLeft", "textAlign"] as const;

/** the first solid background behind `el` (its own, else its ancestors'), so the copy hides what's under it */
function solidBackground(el: Element | null): string {
    for (let e = el; e; e = e.parentElement) {
        const c = getComputedStyle(e).backgroundColor, p = parseColor(c);
        if (p) return c;
    }
    return matchMedia("(prefers-color-scheme: dark)").matches ? "#000000" : "#FFFFFF";
}
const smooth = (x: number) => x * x * (3 - 2 * x);
const pathTo = (root: Element, el: Element | null | undefined): number[] | null => {
    const out: number[] = [];
    for (let e = el; e && e !== root; e = e.parentElement) { const p = e.parentElement; if (!p) return null; out.unshift([...p.children].indexOf(e)); }
    return el && root.contains(el) ? out : null;
};
const follow = (root: Element, path: number[]): HTMLElement | null => path.reduce<Element | null>((e, i) => e?.children[i] ?? null, root) as HTMLElement | null;

export function pyxlate(target: HTMLElement, options: PyxlateOptions = {}): Pyxlator {
    let opts = { ...options };
    let current: PyxRun | null = null;
    let glowStop: (() => void) | null = null, glowTo = 0, glowFrom: { x: number; y: number } | null = null, glowEase: { x: number; y: number } | null = null;

    function glow(amount: number, from?: { x: number; y: number }) {
        glowTo = Math.max(0, Math.min(1, amount));
        if (from) glowFrom = from;
        if (glowStop || glowTo === 0 || current) return;
        if (opts.reducedMotion ?? matchMedia("(prefers-reduced-motion: reduce)").matches) return;
        const s: PyxSettings = { ...PYX_DEFAULTS, ...pick(opts) }, cs = getComputedStyle(target), bg = solidBackground(target);
        const colors = (opts.colors?.length ? opts.colors : PYX_COLORS).map((c) => parseColor(c) || "#FF9933").map((c) => (opts.relight === false ? c : relight(c, parseColor(bg) || "#FFFFFF")));
        const radius = opts.radius ?? (parseFloat(cs.borderTopLeftRadius) || 0);
        const canvas = document.createElement("canvas"), ctx = canvas.getContext("2d");
        canvas.setAttribute("aria-hidden", "true");
        Object.assign(canvas.style, { position: "fixed", inset: "0", width: "100vw", height: "100vh", pointerEvents: "none", zIndex: "2147483646" });
        document.body.append(canvas);
        let g: PyxGrid | null = null, gw = -1, gh = -1, shown = 0, last = performance.now(), raf = 0;
        const t0 = last;
        const stop = () => { cancelAnimationFrame(raf); canvas.remove(); glowStop = null; glowEase = null; };
        glowStop = stop;
        const frame = (now: number) => {
            if (!ctx) return stop();
            // eases toward the latest value (quick to rise, a little slower to fall), never a jump
            const dt = Math.min(64, now - last); last = now;
            shown += (glowTo - shown) * (1 - Math.exp(-dt / (glowTo > shown ? 70 : 160)));
            if (glowTo === 0 && shown < 0.01) return stop();
            const dpr = window.devicePixelRatio || 1, r = target.getBoundingClientRect();
            if (canvas.width !== Math.round(innerWidth * dpr) || canvas.height !== Math.round(innerHeight * dpr)) { canvas.width = Math.round(innerWidth * dpr); canvas.height = Math.round(innerHeight * dpr); }
            const b = opts.button?.getBoundingClientRect();
            const at = b ? { x: b.left + b.width / 2 - r.left, y: b.top + b.height / 2 - r.top } : { x: r.width / 2, y: 0 };
            if (!g || Math.abs(r.width - gw) > 0.5 || Math.abs(r.height - gh) > 0.5) {
                gw = r.width; gh = r.height;
                const T = { x: 0, y: 0, w: r.width, h: r.height };
                g = pyxGrid(T, pyxSide(T, at, opts.side), s, radius);
            }
            ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, canvas.width, canvas.height);
            ctx.setTransform(dpr, 0, 0, dpr, r.left * dpr, r.top * dpr);
            // the pointer, in the element's units, eased so the stream swings round smoothly
            const pf = glowFrom ? { x: glowFrom.x - r.left, y: glowFrom.y - r.top } : null;
            if (pf) { glowEase ??= pf; const e = 1 - Math.exp(-dt / 60); glowEase = { x: glowEase.x + (pf.x - glowEase.x) * e, y: glowEase.y + (pf.y - glowEase.y) * e }; }
            const hole = b ? { x: b.left - r.left, y: b.top - r.top, w: b.width, h: b.height, r: Math.min(b.height / 2, parseFloat(getComputedStyle(opts.button!).borderTopLeftRadius) || 0) } : null;
            drawPyxGlow(ctx, g, shown, now - t0, s, colors, at, pf ? glowEase : null, hole);
            raf = requestAnimationFrame(frame);
        };
        raf = requestAnimationFrame(frame);
    }

    function play(p: PyxPlay = {}): PyxRun {
        current?.cancel();
        glowStop?.(); glowTo = 0;   // the run takes over from a hover glow
        injectStyle();
        const s: PyxSettings = { ...PYX_DEFAULTS, ...pick(opts) };
        const reduced = opts.reducedMotion ?? matchMedia("(prefers-reduced-motion: reduce)").matches;
        const D = reduced ? Math.min(900, s.durationMs) : s.durationMs;
        const cs = getComputedStyle(target), bg = solidBackground(target);
        const colors = (opts.colors?.length ? opts.colors : PYX_COLORS).map((c) => parseColor(c) || "#FF9933").map((c) => (opts.relight === false ? c : relight(c, parseColor(bg) || "#FFFFFF")));
        const radius = opts.radius ?? (parseFloat(cs.borderTopLeftRadius) || 0);
        const btn = p.from ? null : opts.button ?? null;
        const r0 = target.getBoundingClientRect(), fromAt = p.from ? { x: p.from.x - r0.left, y: p.from.y - r0.top } : null;

        // ---- the copy: what was there, laid over the element ----
        const restorePos = cs.position === "static" ? target.style.position : null;
        if (restorePos !== null) target.style.position = "relative";
        const layer = document.createElement("div"), inner = document.createElement("div");
        layer.className = "pyx-before"; layer.setAttribute("aria-hidden", "true"); layer.inert = true;
        inner.className = "pyx-inner";
        layer.style.background = bg; layer.style.borderRadius = `${Math.max(0, radius - (parseFloat(cs.borderTopWidth) || 0))}px`;
        if (cs.backgroundImage && cs.backgroundImage !== "none") { layer.style.backgroundImage = cs.backgroundImage; layer.style.backgroundSize = cs.backgroundSize; layer.style.backgroundPosition = cs.backgroundPosition; }
        for (const k of COPY_LAYOUT) (inner.style as unknown as Record<string, string>)[k] = cs[k] as string;
        for (const n of [...target.childNodes]) inner.append(n.cloneNode(true));
        inner.querySelectorAll("[id]").forEach((e) => e.removeAttribute("id"));
        layer.append(inner);
        target.append(layer);
        const btnPath = pathTo(target, btn), btnCopy = btnPath ? follow(inner, btnPath) : null;   // a button inside the element: its copy halftones too
        const rows = [...inner.children] as HTMLElement[];

        // ---- the dots: one canvas over the window ----
        const canvas = document.createElement("canvas");
        canvas.setAttribute("aria-hidden", "true");
        Object.assign(canvas.style, { position: "fixed", inset: "0", width: "100vw", height: "100vh", pointerEvents: "none", zIndex: "2147483646" });
        document.body.append(canvas);
        const ctx = canvas.getContext("2d");
        const fit = () => { const dpr = window.devicePixelRatio || 1; canvas.width = Math.round(innerWidth * dpr); canvas.height = Math.round(innerHeight * dpr); };
        fit(); addEventListener("resize", fit);

        // ---- the grid, in the element's own box ----
        // (rebuilt whenever the element changes size, so the dots always fill it)
        const mask = document.createElement("canvas"), mctx = mask.getContext("2d");
        let T = { x: 0, y: 0, w: 0, h: 0 }, g!: PyxGrid, mimg: ImageData | undefined;
        const liveButton = () => (btn && btn.isConnected ? btn : btnPath ? follow(target, btnPath) : null);
        const buildGrid = (r: DOMRect) => {
            T = { x: 0, y: 0, w: r.width, h: r.height };
            let at = { x: r.width / 2, y: -1 };
            const b0 = liveButton();
            if (fromAt) at = { x: fromAt.x * (r.width / Math.max(1, r0.width)), y: fromAt.y * (r.height / Math.max(1, r0.height)) };
            else if (b0) { const b = b0.getBoundingClientRect(); at = { x: b.left + b.width / 2 - r.left, y: b.top + b.height / 2 - r.top }; }
            g = pyxGrid(T, pyxSide(T, at, fromAt ? undefined : opts.side ?? (btn ? undefined : "top")), s, radius);
            mask.width = g.cols; mask.height = g.rows; mimg = mctx?.createImageData(g.cols, g.rows);
        };
        buildGrid(target.getBoundingClientRect());
        const from = { w: target.offsetWidth, h: target.offsetHeight };
        const bl = parseFloat(cs.borderLeftWidth) || 0, bt = parseFloat(cs.borderTopWidth) || 0;

        // ---- the button: dots of its own fill ----
        const ink = (() => { if (!btn) return null; const b = getComputedStyle(btn); return parseColor(b.backgroundColor) || b.color; })();
        const btns = [btn, btnCopy].filter(Boolean) as HTMLElement[];
        const savedScale = btn?.style.scale ?? "", savedShadow = target.style.textShadow;
        const setButton = (u: number) => {
            const b = pyxButton(Math.max(u, 0.01));
            for (const el of btns) {
                el.classList.toggle(BTN, !reduced && b.on);
                if (ink) el.style.setProperty("--pyx-ink", ink);
                el.style.setProperty("--pyx-v", b.v.toFixed(3));
                el.style.setProperty("--pyx-cell", `${Math.max(3, Math.round(s.cellPx * 0.6))}px`);
            }
            if (btn && !reduced) btn.style.scale = String(1 - 0.03 * Math.sin(Math.PI * seg(u, 0, 0.08)));
        };

        // ---- the run ----
        const t0 = performance.now();
        let readyAt: number | null = p.hold ? null : 0, swapped = false, done = false, raf = 0, fadeFrom = 0, maskBusy = false;
        // the new content is a different size: the element springs from its old size to its new one (and whatever is around it moves too)
        let grow: { from: { w: number; h: number }; to: { w: number; h: number }; at: number; saved: string[] } | null = null;
        const GROW_MS = Math.max(380, 0.32 * D);
        const growDone = () => {
            if (!grow) return;
            [target.style.width, target.style.height, target.style.boxSizing, target.style.overflow] = grow.saved; grow = null;
        };
        let resolve!: () => void;
        const finished = new Promise<void>((r) => (resolve = r));
        const doSwap = () => {
            if (swapped) return; swapped = true;
            try { p.swap?.(); } catch (e) { console.error(e); }
            if (!done && !layer.isConnected) target.append(layer);   // a swap that rewrote the element's HTML took the copy with it
            const to = { w: target.offsetWidth, h: target.offsetHeight };
            if (!done && !reduced && opts.resize !== false && (Math.abs(to.w - from.w) > 0.5 || Math.abs(to.h - from.h) > 0.5)) {
                const st = target.style;
                grow = { from, to, at: performance.now() - t0, saved: [st.width, st.height, st.boxSizing, st.overflow] };
                st.boxSizing = "border-box"; st.overflow = "hidden";
                if (Math.abs(to.w - from.w) > 0.5) st.width = `${from.w}px`;
                if (Math.abs(to.h - from.h) > 0.5) st.height = `${from.h}px`;
            }
        };
        const end = () => {
            if (done) return; done = true;
            cancelAnimationFrame(raf); removeEventListener("resize", fit);
            doSwap(); growDone();
            layer.remove(); canvas.remove();
            for (const el of btns) { el.classList.remove(BTN); for (const v of ["--pyx-v", "--pyx-cell", "--pyx-ink"]) el.style.removeProperty(v); }
            if (btn) btn.style.scale = savedScale;
            target.style.textShadow = savedShadow;
            if (restorePos !== null) target.style.position = restorePos;
            if (current === run) current = null;
            resolve();
        };
        const frame = (now: number) => {
            if (done) return;
            const ms = now - t0, dpr = window.devicePixelRatio || 1;
            if (!ctx) return end();
            if (grow) {   // a spring, never a jump: a touch of overshoot, settled by the end
                const k = springTo((ms - grow.at) / GROW_MS, 8.5, 0.72), st = target.style;
                if (st.width) st.width = `${grow.from.w + (grow.to.w - grow.from.w) * k}px`;
                if (st.height) st.height = `${grow.from.h + (grow.to.h - grow.from.h) * k}px`;
                if (ms - grow.at >= GROW_MS) growDone();
            }
            const r = target.getBoundingClientRect();
            if (Math.abs(r.width - T.w) > 0.5 || Math.abs(r.height - T.h) > 0.5) buildGrid(r);   // the dots follow the size
            ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, canvas.width, canvas.height);
            ctx.setTransform(dpr, 0, 0, dpr, r.left * dpr, r.top * dpr);

            if (reduced) {   // nothing moves: a soft outline, then the copy fades to the new content
                if (readyAt != null && !swapped && ms >= 120) { doSwap(); fadeFrom = ms; }
                const fade = swapped ? smooth(seg(ms - fadeFrom, 0, 400)) : 0;
                layer.style.opacity = String(1 - fade);
                drawPyxCalm(ctx, T, Math.min(1, ms / D), colors[0]);
                if (swapped && ms - fadeFrom >= 420 && ms >= D) return end();
                raf = requestAnimationFrame(frame); return;
            }

            const u = pyxU(ms, readyAt, D);
            if (u >= 1) return end();
            setButton(u);
            if (readyAt != null && u >= 0.23) doSwap();

            // the copy: pulled toward the button, echoed in the colors, rows leaning; then it springs back
            const o = g.o, tx = -o.nx, ty = -o.ny;
            const pull = seg(u, 0.02, 0.26), pe = 1 - (1 - pull) ** 2, snap = 1 - springTo(seg(u, 0.26, 0.36));
            const amt = u < 0.26 ? pe : snap, sm = s.pull * amt;
            inner.style.transformOrigin = `${o.ox - bl}px ${o.oy - bt}px`;
            inner.style.transform = sm > 0.001
                ? `translate(${(tx * 16 * sm).toFixed(2)}px, ${(ty * 16 * sm).toFixed(2)}px) scale(${o.nx ? 1 + 0.1 * sm : 1}, ${o.ny ? 1 + 0.1 * sm : 1})` : "";
            const ea = amt * (0.4 + s.pull);
            inner.style.textShadow = ea > 0.02 ? echoes(tx, ty, s.aberrationPx * 0.7 * ea, colors, (s.echoX ?? 0) * ea, (s.echoY ?? 0) * ea) : "";
            const step = Math.floor(ms / 45);
            rows.forEach((el, i) => {
                const tilt = (hashN(i, 1, 17) - 0.5) * 2 * 6 * s.bend * sm, go = hashN(i, step, 3) < s.glitch * sm * 0.5;
                const j = go ? (hashN(i, step, 9) - 0.5) * 2 * (3 + 10 * s.glitch) : 0;
                el.style.transform = sm > 0.01 ? `translate(${(o.ny ? j : 0).toFixed(1)}px, ${(o.nx ? j : 0).toFixed(1)}px) rotate(${tilt.toFixed(2)}deg)` : "";
            });
            // the new content shimmers in two colors while the dome clears
            const env2 = smooth(seg(u, 0.34, 0.42)) * (1 - smooth(seg(u, 0.5, 0.8)));
            const ab = s.aberrationPx * 0.35 * env2;
            target.style.textShadow = swapped && env2 > 0.02 ? `${(-ab).toFixed(2)}px 0 0 ${colors[0]}, ${ab.toFixed(2)}px 0 0 ${colors[Math.floor(colors.length / 2)]}` : savedShadow;

            // the reveal: the copy is cut away where the dome has passed (only once there's something new to show)
            if (u >= REVEAL_DONE && swapped) layer.style.display = "none";
            else if (swapped && u >= 0.23 && mctx && mimg) {
                // a mask image applied before it has loaded hides the whole copy for a frame: apply each one once it's decoded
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

        const run: PyxRun = {
            release() { if (readyAt == null) readyAt = performance.now() - t0; },
            cancel: end,
            finished,
            then: (a, b) => finished.then(a, b),
        };
        current = run;
        return run;
    }

    return {
        play,
        glow,
        set(o) { opts = { ...opts, ...o }; },
        destroy() { current?.cancel(); current = null; glowStop?.(); },
    };
}

/* ---- small helpers ---- */
function pick(o: PyxlateOptions): Partial<PyxSettings> {
    const out: Partial<PyxSettings> = {};
    for (const k of Object.keys(PYX_DEFAULTS) as (keyof PyxSettings)[]) if (typeof o[k] === "number" && Number.isFinite(o[k])) out[k] = o[k] as number;
    return out;
}
function springTo(t: number, w = 9, z = 0.55) {
    if (t <= 0) return 0; if (t >= 1) return 1;
    const wd = w * Math.sqrt(1 - z * z);
    return 1 - Math.exp(-z * w * t) * (Math.cos(wd * t) + ((z * w) / wd) * Math.sin(wd * t));
}
function hashN(x: number, y: number, s: number) { let h = (x * 374761393 + y * 668265263 + s * 2147483647) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
/** stacked copies of the text in the colors, trailing toward the button, plus one the other way */
function echoes(tx: number, ty: number, gap: number, colors: string[], ex = 0, ey = 0) {
    const out: string[] = [], n = 4;   // ex, ey: each echo pushed that much further sideways and down (echoX, echoY)
    for (let i = 1; i <= n; i++) { const c = colors[Math.floor(((i - 1) / n) * colors.length) % colors.length]; out.push(`${(tx * gap * i + ex * i).toFixed(2)}px ${(ty * gap * i + ey * i).toFixed(2)}px 0 ${c}`); }
    out.push(`${(-tx * gap * 0.35).toFixed(2)}px ${(-ty * gap * 0.35).toFixed(2)}px 0 ${colors[Math.floor(colors.length / 2)]}`);
    return out.join(", ");
}
export { HOLD_AT };
