# Pyxlator

Press a button and the content pulls into it, a halftone dome bursts out of the nearest edge, and the last dots twinkle away.

One file, no dependencies, about 7 KB gzipped. MIT.

**Live demo:** coming soon to [qmanning.com/experiments/pyxlator](https://qmanning.com/experiments/pyxlator). Until then, run it locally (below).

## What it does

You give it an element and the button that acts on it. When you call `play()`:

1. **Press.** The button's fill turns into dots of its own color.
2. **Pull.** The content smears toward the button. Rainbow echoes trail it, its rows lean, and a band of dots rises along the edge nearest the button.
3. **Burst.** The content springs back as a filled dome of dots shoots out of that edge to the far side: warm colors at the front, cool inside.
4. **Reveal.** The dome clears from the button's side outward and shows the new content under it (if you swapped it).
5. **Twinkle.** The dots left at the edges and corners sparkle, then wink out one by one until none are left. It never stops all at once.

It works for three common layouts, and picks the right edge for you:

- a button **inside** the element (a card with its own button)
- a button **outside** it (a toolbar above a page)
- a **toggle row** (Join and Leave), where you name the side: `side: "right"`

Waiting on real work, like an upload or an export? Ask it to **hold**: the dome stays full and shimmers until you call `release()`, so it never pretends to be done.

## How it works

- The dots are drawn on one canvas laid over the window (`pointer-events: none`), from a cell grid over your element.
- The "pull" happens to a **copy** of your element's content, laid over it. Your real content is never moved, so you can change it under the copy at any time.
- `swap()` is called under the dome. You change your content there, and the reveal cuts the copy away dot by dot to show it.
- If the new content is a different size, the element springs from the old size to the new one, and the dots follow it.
- Every color is adjusted to read on your element's background (4.5:1 on dark, 2.6:1 on light) unless you turn that off.
- When the run ends, everything it added is removed: the copy, the canvas, the button's class.

## Install

Copy `dist/pyxlator.js` into your project. That's it.

Or install it from GitHub:

```sh
npm install github:qmanning/pyxlator
```

## Use

```js
import { pyxlate } from "./pyxlator.js";

const card = document.querySelector(".card");
const button = card.querySelector("button");
const fx = pyxlate(card, { button });

button.addEventListener("click", () => {
    fx.play({ swap: () => { card.querySelector("h2").textContent = "Saved!"; } });
});
```

### Waiting on real work

```js
const run = fx.play({ hold: true });   // the dome holds once it's full
await uploadTheFile();
run.release();                          // now it clears and twinkles away
await run;                              // resolves when everything is put back
```

### On hover

Pass where the pointer came in, and the burst grows from that spot on the nearest edge. Nothing needs to change underneath:

```js
card.addEventListener("pointerenter", (e) => {
    pyxlate(card).play({ from: { x: e.clientX, y: e.clientY } });
});
```

### A glow before the press

`fx.glow(amount, from)` (0 to 1) streams dots level into the button from both sides, mirrored at it (pass `from`, the pointer, to turn this on): short and sparse at low amounts, longer and filled in near 1. The button stays clear, on top. It eases to each new value, and a `play()` takes over from it. For a row, tie it to how close the pointer is to the button:

```js
row.addEventListener("pointermove", (e) => {
    const r = row.getBoundingClientRect(), b = button.getBoundingClientRect();
    const d = Math.hypot(e.clientX - (b.left + b.width / 2), e.clientY - (b.top + b.height / 2));
    fx.glow(0.18 + 0.82 * Math.max(0, 1 - d / r.width), { x: e.clientX, y: e.clientY });
});
row.addEventListener("pointerleave", () => fx.glow(0));
```

### React

Copy `react/usePyxlator.ts` beside `pyxlator.js` (or install the package):

```tsx
import { usePyxlator } from "./usePyxlator";

export function JoinRow() {
    const [joined, setJoined] = useState(false);
    const { target, button, play } = usePyxlator<HTMLDivElement, HTMLButtonElement>({ side: "right" });
    return (
        <div ref={target} className="row">
            <span>Design crit, Thursday at 2</span>
            <button ref={button} onClick={() => play({ swap: () => setJoined((j) => !j) })}>{joined ? "Leave" : "Join"}</button>
        </div>
    );
}
```

Set your state in `swap`. React draws the new content while the old copy is still covering it.

## Options

`pyxlate(element, options)` takes these. Change them later with `fx.set({ ... })`.

| Option | Default | Range or values | What it does |
|---|---|---|---|
| `button` | none | an element | The button that starts it. The dome grows from the element's edge nearest it. Without one, from the top |
| `colors` | `#FF3366 #FF9933 #33CCFF #9966FF` | any hex or rgb | The dots' colors, sorted into rings |
| `relight` | `true` | true, false | Adjust each color to read on the element's background |
| `side` | nearest edge | `top` `bottom` `left` `right` | Force the edge the dome grows from |
| `radius` | the element's border-radius | px | Corner radius for the dots' outline |
| `reducedMotion` | follows the system | true, false | The calm version: a fade and a soft outline, nothing moves |
| `durationMs` | 1850 | 600 to 4000 | One run, not counting a hold |
| `pull` | 1 | 0 to 1 | How hard the content is pulled toward the button |
| `bend` | 0.6 | 0 to 1 | The dome's shape, and how far rows lean |
| `cellPx` | 6 | 2 to 16 | The halftone cell, in CSS px |
| `intensity` | 1.5 | 0.3 to 1.5 | How dense the dots are |
| `spread` | 0.5 | 0 to 1 | How wide the dome's front is |
| `aberrationPx` | 10.5 | 0 to 16 | Spacing of the rainbow echoes, in CSS px |
| `glitch` | 0.65 | 0 to 1 | Jitter and flicker |
| `tingle` | 1 | 0 to 1 | The edge sparkle at the end |
| `riseVariance` | 1 | 0 to 2 | How uneven the build-up's tongues are. 0: one even line, 2: wild |
| `echoX` | 0 | -24 to 24 | Pushes each echo further sideways, in CSS px (+ is right), on top of trailing toward the button |
| `echoY` | 0 | -24 to 24 | Pushes each echo further up or down, in CSS px (+ is down) |
| `sizeJitter` | 0 | 0 to 1 | How much the dots' sizes vary, edge tingle included. 0: all alike. Each dot keeps its own size |
| `resize` | `true` | true, false | When the new content is a different size, the element springs to it (the dots follow) |

The demo's **Copy settings** gives JSON you can pass straight to `pyxlate()`.

`fx.play({ swap, hold, from })` returns a run you can `await`, with `release()` and `cancel()`. `from` (window coordinates) starts the burst there instead of at the button. `fx.glow(amount)` shows the hover glow. `fx.destroy()` stops any run.

## Reduced motion

If the person has asked their system for less motion, nothing moves: a soft outline comes and goes and the old content fades to the new one. Pass `reducedMotion: true` to see it.

## Performance

Each frame is one pass over the element's cells, drawn as one path per color.

Average time to draw one frame on an Apple silicon Mac (Chrome):

| Size | 6 px cells (default) | 2 px cells |
|---|---|---|
| A card, 380 x 190 | 0.2 ms | 1.7 ms |
| A page, 520 x 700 | 1.0 ms | 8.2 ms |

Bigger targets and smaller cells cost more, roughly with the number of cells. Below 2 px it gets slow, so the demo stops there.

## Browser support

Current Chrome, Edge, Safari and Firefox. It uses canvas 2D, `Path2D`, CSS masks and the CSS `scale` property.

## Run the demo locally

```sh
npm install
npm run demo
```

Then open http://localhost:5241/demo/.

## Under the hood

`dist/pyxlator.js` also exports the frame-by-frame engine (`pyxGrid`, `pyxSide`, `pyxU`, `drawPyx` and friends) if you want to drive the canvas yourself. IcedCoffee's export uses that engine directly.

## License

MIT.

---

Made by [Q Manning](https://qmanning.com) · [Source on GitHub](https://github.com/qmanning/pyxlator)
