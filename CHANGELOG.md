# Changes

## 0.3.0

- Agents draw and change boards in fewer steps, for about a third to half the tokens: they change many things in one call, read a board in less than half the words, and can see what they changed in the same answer.
- Agents name a board by its title, and start a new one and draw on it in one step.
- Agents see the colours of what is on a board, so "make the red ones green" works without a picture.
- When an agent makes room for something, it moves the notes beside it too.
- An arrow between two things that lay on each other comes back when they are moved apart. It stayed a dot before.
- Frames an agent adds without saying where no longer land on each other.
- Agents are told what is wrong with an arrow, a name or a colour they gave, and what to do instead.
- For agents: `matter_draw_edit` now moves, resizes and turns things too, and `matter_draw_add` makes boards. `matter_draw_move` and `matter_draw_create` are gone.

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
