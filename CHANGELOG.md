# Changes

## Unreleased

- On a phone a board has the whole page. Its tools are in Matter's bar: select, pen, shape (tap it again for the others), text, eraser and colour. Undo is at the top, and everything else in the "…" beside it.
- On a phone a finger that starts at the screen's left edge goes back to your boards, and draws nothing.
- On a phone each board in the list has a small picture of what is on it, and holding one renames or deletes it.
- On a touch screen a second finger no longer stretches the line being drawn, or leaves a shape you didn't draw. Undo after a zoom isn't lost, and a tool or Undo tapped right after a stroke is always taken.

## 0.2.0

- An agent adding many things to a big board no longer holds it up: 200 boxes on a board of 5,000 things go in about 0.15 seconds, where they took 1.5.
- Moving everything on a big board is saved in under half the time, and "Not saved yet" goes away sooner. A small move on a big board no longer makes it stutter as it is saved.
- Zooming and pinching a board with live items on it is over twice as smooth: the items are no longer drawn again at each step. A board shown inside another can look slightly soft while you zoom.
- Undo and redo of a change to many things no longer freeze a big board.
- Undo takes back a move made with the arrow keys. It passed over it before.
- When an agent puts many boxes beside one thing, they no longer land on top of each other after the first hundred.

## 0.1.1

- Renaming a board by keyboard returns focus to its row right away, so opening another board's rename right after keeps the new field open.

## 0.1.0

- Draw's first version: boards to draw on by hand and with agents, live items from other quarks held on a board, and Excalidraw's editor in Matter's look.
