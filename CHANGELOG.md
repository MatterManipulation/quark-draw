# Changes

## Unreleased

- An agent changes up to 200 things in one call, all or none: `edit` takes a list of changes and also moves, resizes and turns, so `move` is gone.
- An arrow between two things that lay on each other joins them again once they part, rather than staying behind with no length.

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
