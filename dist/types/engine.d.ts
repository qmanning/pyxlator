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
     *  Default 0, 0 */ echoX?: number;
    echoY?: number;
    /** 0..2: how uneven the build-up's tongues are. 0: one even line, 1: the default, 2: wild */ riseVariance?: number;
}
/** IcedCoffee's export (Q, Dec 5: the lab's "button outside target", the Composer's toolbar above the page) */
export declare const PYX_ICEDCOFFEE: PyxSettings;
/** the dome is full here: a run that waits (an export not written yet) holds at this u */
export declare const HOLD_AT = 0.37;
/** from here on, what was under the effect shows through everywhere */
export declare const REVEAL_DONE = 0.56;
export declare const seg: (u: number, a: number, b: number) => number;
export declare const hash: (x: number, y: number, s: number) => number;
export type RGB = [number, number, number];
export declare function parseColor(c: string | null | undefined): string | null;
export declare const contrast: (a: string, b: string) => number;
/** grays, near-blacks and creams: no useful complement, so they sit the bloom out */
export declare function isNeutral(hex: string): boolean;
export declare const complement: (hex: string) => string;
/** lightened (on a dark surface) or darkened (on a light one) until it reads: 4.5:1 on dark, 2.6:1 on light; grays stay gray */
export declare function relight(hex: string, surface: string): string;
/** the bloom's colors from a theme, as the lab's "From the theme" makes them: the theme's chromatic colors (the first, its accent,
 *  counts twice) each with its complement, then the brand's own colors that aren't already there; neutrals skipped; re-lit for
 *  `surface`; hue-sorted so the rings read as one rainbow */
export declare function themeBloom(themeColors: (string | null | undefined)[], brand: (string | null | undefined)[], surface: string, complements?: boolean): string[];
/** u (0..1) at `at` ms since the start, when the work was done at `readyAt` (null: not yet). It plays to HOLD_AT, holds there while
 *  it waits, then plays on from the moment the work is done. Never a jump */
export declare function pyxU(at: number, readyAt: number | null, durationMs: number): number;
/** when the run ends (null while the work isn't done) */
export declare function pyxDoneAt(readyAt: number | null, durationMs: number): number | null;
/** the button's own halftone at u: `on` while it's dots; `v` 0..1 the dots' size (it opens up on the press, thins while the
 *  content is pulled, and fills back in after the burst) */
export declare function pyxButton(u: number): {
    on: boolean;
    v: number;
};
export type PyxSide = "top" | "bottom" | "left" | "right";
export interface PyxRect {
    x: number;
    y: number;
    w: number;
    h: number;
}
export interface PyxOrigin {
    side: PyxSide;
    nx: number;
    ny: number;
    ox: number;
    oy: number;
}
/** which side of `T` the point `b` (the button's center) is on, as that edge's inward normal and where on the edge the dome starts */
export declare function pyxSide(T: PyxRect, b: {
    x: number;
    y: number;
}, force?: PyxSide): PyxOrigin;
/** the target's cell grid: per cell its depth from the button's edge, its distance along it, its dome distance, its distance in from
 *  the target's (rounded) edge and from the nearest corner, two dither thresholds and a random */
export interface PyxGrid {
    T: PyxRect;
    o: PyxOrigin;
    cell: number;
    cols: number;
    rows: number;
    n: number;
    depthMax: number;
    maxD: number;
    maxLat: number;
    diag: number;
    depth: Float32Array;
    lat: Float32Array;
    d: Float32Array;
    e: Float32Array;
    corner: Float32Array;
    bay: Float32Array;
    bay2: Float32Array;
    rnd: Float32Array;
    inside: Uint8Array;
}
export declare function pyxGrid(T: PyxRect, o: PyxOrigin, s: Pick<PyxSettings, "cellPx" | "bend">, radius?: number): PyxGrid;
export interface PyxBefore {
    /** the content, as it looked when the run began, sized to the target's box (`box`, the same units as the grid) */
    image: CanvasImageSource;
    box: PyxRect;
    /** the content's ink (its dark parts) in each echo color, the same size as `image` */ echoes: CanvasImageSource[];
}
/** `image`'s ink in each of `colors` (alpha from how much darker than `paper` each pixel is), made once per run */
export declare function pyxInk(image: HTMLCanvasElement, paper: string, colors: string[]): HTMLCanvasElement[];
/** the dome's front at u: its radius `R` (in the grid's units, from the button's edge) and how soft its front is */
export declare function pyxDome(g: PyxGrid, u: number, s: Pick<PyxSettings, "spread">): {
    R: number;
    soft: number;
};
type RiseS = Pick<PyxSettings, "spread" | "pull" | "bend" | "durationMs" | "riseVariance">;
/** the build-up at cell `k`: how high its tongue reaches there (`top`, before the band fades) and the lumpy noise behind it (`n`).
 *  Its clock is the run's (not the wall's) and stops when the burst starts, so the burst launches from exactly these tongues */
export declare function pyxRise(g: PyxGrid, k: number, u: number, s: RiseS): {
    top: number;
    n: number;
};
/** how far the dome's front is past cell `k` (> 0: inside the dome). The front starts as the build-up's tongues and the dome
 *  pushes them out, the middle first, so the burst is the build-up going on, not a second shape */
export declare function pyxInto(g: PyxGrid, k: number, u: number, s: RiseS, R: number): number;
/** the reveal at u, one RGBA pixel per cell (`out`: cols x rows x 4): alpha 255 where what's under the effect shows (the dome's middle
 *  has passed), 0 where the old content stays; `invert` flips it (a mask that keeps the old content) */
export declare function pyxReveal(g: PyxGrid, u: number, s: RiseS, out: Uint8ClampedArray, invert?: boolean): void;
/** draws the run at `u` into `ctx` (its units: the grid's), `ms` its wall time (the sparkle's steps follow it, so a held dome keeps
 *  shimmering). `before` (optional) is what was there: drawn pulled, echoed and leaning, and cut away where the dome has revealed what's
 *  under it; without it the dots alone play over the live content. `paper` fills behind the picture while it moves. `mask` is a scratch
 *  canvas the reveal is drawn into (one px per cell) */
export declare function drawPyx(ctx: CanvasRenderingContext2D, g: PyxGrid, u: number, ms: number, s: PyxSettings, colors: string[], o?: {
    before?: PyxBefore | null;
    paper?: string;
    mask?: HTMLCanvasElement;
}): void;
/** a standing glow of dots for a hover that hasn't pressed anything yet. `at` is the button's center (the grid's units); `hole`
 *  (the button's box) is left clear so the button stays on top.
 *  With `from` (a hover is on: the pointer) the dots stream level into the button from both sides, mirrored at it (straight
 *  across, they never turn to follow the pointer), thickest at the button; without it they gather round the button. `amount` 0..1: at 0 nothing; as it rises there are more of them, bigger.
 *  Warm by the button, cool further out. They move with `ms`, so a held hover stays alive */
export declare function drawPyxGlow(ctx: CanvasRenderingContext2D, g: PyxGrid, amount: number, ms: number, s: PyxSettings, colors: string[], at: {
    x: number;
    y: number;
}, from?: {
    x: number;
    y: number;
} | null, hole?: {
    x: number;
    y: number;
    w: number;
    h: number;
    r: number;
} | null): void;
/** reduced motion: nothing moves. A soft accent edge comes and goes over `T` while it runs (`p` 0..1) */
export declare function drawPyxCalm(ctx: CanvasRenderingContext2D, T: PyxRect, p: number, accent: string): void;
export {};
