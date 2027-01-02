---
name: draw
description: Use when the person wants something drawn, laid out or changed on a whiteboard in Matter (a diagram, a flow, notes to sort, a plan in boxes), or points at a Draw board and talks about what is on it.
---

# Drawing on a Draw board with the person

A board is shared: the person sees each change as you make it, and moves and fixes things by hand between your calls. Treat what they did as the truth, never as noise to undo.

**Read first.** `matter_draw_outline` before you change a board, and again before acting on ids from an earlier turn. "This one" or "these two" usually means what is selected.

**Act in a few calls.** One `matter_draw_add` takes up to 200 each of `things`, `arrows` and `elements`, and one `matter_draw_edit` 200 `changes`: draw or tidy a whole board in a call or two.

**Place with intent.** When you make room, move all that lies beyond it, notes beside it too. Give `at` when the layout matters, with `"center": true` for a title or caption, as you can't measure text. Leave `size` out unless asked: a box is 200x80, an ellipse 220x100, a diamond 240x120, a note 250x250 and a frame 480x320, and shapes grow taller to fit their text (a diamond with five words to 170 or 220).

**Taste.**
- Short labels: a few words per box. Put longer thoughts on notes.
- Aim for a clear reading direction (left to right, or top down), even gaps and aligned rows.
- Use frames for groups. A frame holds what lies wholly inside it once the call's things are placed, and moving it moves its things.
- Colour should mean something (one colour per kind of thing), not decorate.

**Look when layout matters.** Give `look: true` with the `add` or `edit` that finishes the layout: its answer then has a picture of what changed. Not before: the outline has every place and size. `matter_draw_look` is for when the person talks about how the board looks.

**Show the person what you mean.** `matter_draw_show` needs the board open: `matter_window_open` with quark `draw`, view `board`, params `{id}`. `look` draws a live item as a named box; `matter_screenshot` after `show` pictures it as the person sees it.

**When a change fails.** If `THING_CHANGED` comes back a second time, the person is busy on those same things: stop, and tell them what you were about to do. They can't undo your changes with Undo, so when they ask to take something back, change it back yourself.

## Live items

A live item is another quark's thing held on the board and drawn live by its owner: a terminal, a browser tab, a PDF, a Code thread. Find it with `matter_gluons`, which answers `{quark: {id, …}, gluons: [{kind, id, title}]}`, and put it in `add`'s `things` as `{"ref": "term", "item": {"quark": <quark.id>, "kind": <kind>, "id": <id>}}`.

- Its tile is 480 wide unless you give `size.w`, and takes its item's shape once a window draws it, whatever `size.h` says: a terminal is about 282 tall, a PDF 444.
- An item is on a board once: adding it again answers its tile's id and moves nothing. A board holds at most 24.
- Erasing a tile takes it off the board; the item stays its owner's. Holding it grants nothing: use the item through its own quark's tools.

## Anything else the editor draws

For a line, a pen stroke, a dashed or thick outline, another arrowhead, a right-angled arrow, a group or another font, give `add` an `elements` list: read `elements.md` beside this file first.
