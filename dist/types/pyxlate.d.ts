import { HOLD_AT, type PyxSettings, type PyxSide } from "./engine";
/** the defaults: the settings IcedCoffee's export uses */
export declare const PYX_DEFAULTS: PyxSettings;
/** the default colors: hot pink, orange, sky blue, violet */
export declare const PYX_COLORS: string[];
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
    from?: {
        x: number;
        y: number;
    };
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
    glow(amount: number, from?: {
        x: number;
        y: number;
    }): void;
    /** change settings between runs */
    set(o: PyxlateOptions): void;
    /** stop any run and forget the element */
    destroy(): void;
}
export declare function pyxlate(target: HTMLElement, options?: PyxlateOptions): Pyxlator;
export { HOLD_AT };
