// react/usePyxlator.ts: the Pyxlator as a React hook. Copy this file beside pyxlator.js (or install the package).
//
//   const { target, button, play } = usePyxlator<HTMLDivElement, HTMLButtonElement>({ colors: ["#FF3366", "#33CCFF"] });
//   <div ref={target}> ... <button ref={button} onClick={() => play({ swap: () => setJoined(true) })}>Join</button></div>
//
// swap runs under the dome: set your state there and React draws the new content while the old one is still covering it.
import { useCallback, useEffect, useRef } from "react";
// copied pyxlator.js beside this file instead of installing? import from "./pyxlator.js" here
import { pyxlate, type PyxlateOptions, type PyxPlay, type PyxRun, type Pyxlator } from "pyxlator";

export function usePyxlator<T extends HTMLElement = HTMLElement, B extends HTMLElement = HTMLElement>(options: Omit<PyxlateOptions, "button"> = {}) {
    const target = useRef<T>(null), button = useRef<B>(null), fx = useRef<Pyxlator | null>(null), opts = useRef(options);
    opts.current = options;
    useEffect(() => {
        if (!target.current) return;
        fx.current = pyxlate(target.current, { ...opts.current, button: button.current });
        return () => { fx.current?.destroy(); fx.current = null; };
    }, []);
    // settings may change between runs
    useEffect(() => { fx.current?.set({ ...options, button: button.current }); });
    const play = useCallback((p?: PyxPlay): PyxRun | undefined => fx.current?.play(p), []);
    return { target, button, play };
}
