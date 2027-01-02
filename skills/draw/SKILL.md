---
name: draw
description: Use when the person wants something drawn, laid out or changed on a whiteboard in Matter (a diagram, a flow, notes to sort, a plan in boxes), or points at a Draw board and talks about what is on it.
---

# Drawing on a Draw board with the person

A board is shared: the person sees each change as you make it, and moves and fixes things by hand between your calls. Treat what they did as the truth, never as noise to undo.

**Read first, every time.** `matter_draw_outline({board})` gives each thing's id, kind, text, place and size, the frame holding it, each arrow's ends, and what the person has selected. "This one" or "these two" usually means the selection. The person may have changed the board since your last read, so read again before acting on old ids.

**Act in a few calls.** `matter_draw_add` makes several things and the arrows between them at once. Give each new thing a `ref` (up to 32 ASCII characters) and join refs or existing ids with `arrows` (each may carry `text`, and a `fontSize` for it). One call takes up to 200 each of `things`, `arrows` and `elements`, `edit` 200 `changes` and `erase` 200 ids: draw or tidy a whole board in a call or two. Use `edit` for text, its size and alignment, colour (`stroke`, `fill`), place, size and turn (`angle`), and `erase` to remove (arrows attached to a removed thing go with it; it answers how many things and arrows went).

**Place with intent.** Give `at` when the layout matters, as a person would: its top left, or its middle with `"center": true` (centre a title or caption that way, as you can't measure text), and `near` when something just belongs beside another thing. Give neither when you don't care: Draw puts it in free space. Leave sizes alone unless asked: boxes grow to fit their text, measured in the real hand-drawn font. `fontSize` (16, 20 by default, 28, 36: the editor's S, M, L, XL) and `textAlign` (`"left"`, `"center"`, `"right"`) size and align a text's or label's words (not a frame's name), on `things` and with `edit`; a label re-wraps and its shape re-fits.

**Taste.**
- Short labels: a few words per box. Put longer thoughts on notes.
- Aim for a clear reading direction (left to right, or top down), even gaps and aligned rows.
- Use frames for groups. A frame holds what lies wholly inside it once the call's things are placed, whatever their order in the call (arrows too), and moving it moves its things.
- Colour should mean something (one colour per kind of thing), not decorate.

**Look when layout matters.** Give `look: true` with the `add` or `edit` that finishes the layout: its answer then has a picture of what changed. `matter_draw_look` pictures the board, or the area around the things you name, when the person talks about how it looks.

**Show the person what you mean.** `matter_draw_show({board, things})` moves the board's window to those things, or to the whole board without `things`; nothing on the board changes. The board must be open: `matter_window_open` with quark `draw`, view `board`, params `{id}`. `matter_screenshot` then pictures what the person sees, which is the way to see live items as they are drawn (`look` shows each as a named box).

**When a change fails.** `THING_CHANGED` means the person changed what you were changing (a thing you changed or placed by): nothing was written, so read the outline and do it again on what is there now. If it fails that way again, the person is busy on those same things: stop, and tell them what you were about to do, rather than trying again and again. `PAGE_UNANSWERED` means Matter's window didn't answer: try once more, then tell the person. The person can't undo your changes with Undo, so when they ask to take something back, change it back yourself.

## Live items

A live item is another quark's thing held on the board and drawn live by its owner: a terminal, a browser tab, a PDF, a Code thread. Find it with `matter_gluons`, which answers `{quark: {id, …}, gluons: [{kind, id, title}]}`, and put it in `add`'s `things` as `{"ref": "term", "item": {"quark": <quark.id>, "kind": <kind>, "id": <id>}}`, with `at` and `near` as any thing. A tile takes its item's shape: 480 wide unless you give `size.w`, and as tall as its owner's picture of it once a window draws it (a terminal about 480×282, a PDF 480×444), whatever `size.h` says. Its tile's id comes back by `ref`, and `near` and `arrows` in the same call can name it, so "my terminal and that PDF next to the plan" is one call.

- An item is on a board once: naming one already there answers its tile's id and moves nothing (`edit` it). A board holds at most 24 (`LIVE_ITEMS_FULL`).
- The outline names a tile by its title, kind and owner: `item "Home" (terminal-session of Terminal)`.
- A tile is moved, sized (it keeps its shape), joined by arrows and erased as any thing; erasing takes it off the board, and the item stays its owner's. It has no text or colour and never turns.
- Holding it grants nothing: use the item through its own quark's tools.
- Matter's refusals come back as they are, with nothing written: `GLUON_GONE`, `GLUON_KIND_UNKNOWN`, `DEPENDENCY_UNAVAILABLE` (its quark isn't running).

## Drawing anything the editor draws

`things` covers boxes, notes, texts and frames placed for you. For anything else (a line, a pen stroke, a dashed outline, a thick red arrow with a dot at its start, a closed shape of lines), give `add` an `elements` list: the editor's own element JSON. The editor's code checks and completes each one, so give only what matters; a field left out takes what a person's new one would have. Nothing given is trusted as is: each gets a new id, and a malformed one fails `ELEMENT_MALFORMED` with a line saying which and why, with nothing written.

**Naming.** Give an element a `ref` to refer to it in the same call, as with `things`; its `id` is not kept. `containerId`, `startBinding.elementId` and `endBinding.elementId` take a ref of this call (an element's or a thing's) or an id on the board; a label's id or ref stands for the thing it labels. `groupIds` are names of your own: elements sharing one move together. What holds a thing in a frame follows from where it lies.

**Coordinates.** The board's units are the outline's. y grows downward. `x` and `y` are a thing's top left, before it is turned. `angle` is in radians, clockwise around its centre (`Math.PI / 2` is a quarter turn). A line's or pen stroke's `points` are `[x, y]` pairs relative to its `x` and `y`, the first `[0, 0]`.

**Fields every element takes.** `type`, `x`, `y`, `width`, `height`, `angle`, `strokeColor`, `backgroundColor`, `fillStyle` (`"solid"`, `"hachure"`, `"cross-hatch"`, `"zigzag"`), `strokeWidth` (1 thin, 2 medium, 4 bold), `strokeStyle` (`"solid"`, `"dashed"`, `"dotted"`), `roughness` (0 neat, 1 hand-drawn, 2 rough), `opacity` (0 to 100), `roundness` (`null` for sharp corners, `{"type": 3}` round for boxes, `{"type": 2}` for lines and diamonds), `groupIds`, `link`, `locked`.

**By type.**
- `rectangle`, `ellipse`, `diamond`: the common fields.
- `stickynote`: a note; always filled, its `strokeColor` is its text's ink.
- `text`: `text` (its words; `originalText` follows from it and isn't taken), `fontSize` (20 by default), `fontFamily` (5 hand-drawn, the default; 6 plain; 8 code), `textAlign` (`"left"`, `"center"`, `"right"`), `verticalAlign` (`"top"`, `"middle"`, `"bottom"`). Its size is measured for you; with `autoResize: false` and a `width` it wraps at that width. With `containerId` it is the label of that box, ellipse, diamond, note or arrow (one label each), centred in it unless it says otherwise.
- `line`: `points` (two or more), `startArrowhead`, `endArrowhead`, and `polygon: true` to close it into a shape that takes a fill (its last point the same as its first).
- `arrow`: as a line, and `startBinding` / `endBinding` (`{"elementId": ...}`, nothing more is needed) to attach an end to a thing, which moves the end onto its outline. An end attaches to what a person's arrow attaches to: a box, ellipse, diamond, note, text, frame, picture or live item, never a line, another arrow or a pen stroke (that is refused). To point at one of those, end the arrow beside it with no binding, and give both the same `groupIds` name so they move together; `elbowed: true` for right-angled routing. Arrowheads: `null`, `"arrow"`, `"bar"`, `"circle"`, `"circle_outline"`, `"triangle"`, `"triangle_outline"`, `"diamond"`, `"diamond_outline"`, and `"cardinality_one"`, `"cardinality_many"`, `"cardinality_one_or_many"`, `"cardinality_exactly_one"`, `"cardinality_zero_or_one"`, `"cardinality_zero_or_many"` for data diagrams.
- `freedraw`: a pen stroke. `points` along the stroke; `pressures` (0 to 1, one per point) for a real hand's line, else its pressure is simulated. It is a brush, not a line: drawn about four times as thick as a line of the same `strokeWidth` (1 is already bold), swelling and thinning along its way. Keep it for handwriting and marks made by hand. For an even wavy or coiled line (a spring, a wave, a squiggle) use a `line` with many `points` and `"roundness": {"type": 2}`, which draws one smooth curve through them.
- `frame`: `name`. It takes in what lies wholly inside it.

Pictures aren't drawn this way: the person drops them. Live items go in `things` (below).

**Colours.** Any CSS colour (`"#e03131"`, `"rgb(…)"`, `"transparent"`). The editor's palette, which the person picks from, and which `color`, `stroke` and `fill` take by name:

| Name | Fill | Ink |
| --- | --- | --- |
| black | `#1e1e1e` | `#1e1e1e` |
| white | `#ffffff` | `#ffffff` |
| gray | `#e9ecef` | `#343a40` |
| red | `#ffc9c9` | `#e03131` |
| pink | `#fcc2d7` | `#c2255c` |
| grape | `#eebefa` | `#9c36b5` |
| violet | `#d0bfff` | `#6741d9` |
| blue | `#a5d8ff` | `#1971c2` |
| cyan | `#99e9f2` | `#0c8599` |
| teal | `#96f2d7` | `#099268` |
| green | `#b2f2bb` | `#2f9e44` |
| yellow | `#ffec99` | `#f08c00` |
| orange | `#ffd8a8` | `#e8590c` |
| bronze | `#eaddd7` | `#846358` |

A name in `edit`'s `fill` (or `add`'s `color` on a shape) takes the fill shade; in `stroke`, the ink. Write hex values in `elements`.

**A line**, dashed and red, from 100,100 over to 400,100 and down to 400,250:

```json
{"type": "line", "x": 100, "y": 100, "points": [[0, 0], [300, 0], [300, 150]],
 "strokeColor": "#e03131", "strokeStyle": "dashed", "strokeWidth": 2}
```

**A pen stroke**, a short underline under something at 100,300:

```json
{"type": "freedraw", "x": 100, "y": 300, "strokeColor": "#1971c2",
 "points": [[0, 0], [40, 3], [90, 4], [140, 2], [180, 6]]}
```

**Turning and recolouring.** `edit` with `angle` turns a thing to that angle (radians, absolute; the outline says each thing's turn), and its label and arrows follow; frames and live items stay upright. `stroke` or `fill` recolours it: `stroke` is a shape's outline and its label's ink, or a text's, line's or arrow's colour; `fill` is inside a shape or note. A text, an arrow or a frame has no fill.

