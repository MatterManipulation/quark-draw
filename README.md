<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset=".github/readme/icon-dark.svg">
    <img src=".github/readme/icon-light.svg" width="72" height="72" alt="">
  </picture>
</p>

<h1 align="center">Draw</h1>

<p align="center">
  Boards you and your agents draw on, with live items from your other quarks.<br>
  A quark for <a href="https://mattermanipulation.com">Matter</a>: get it in Matter’s <b>Marketplace</b>.
</p>

<p align="center">
  <img src=".github/readme/board.png" alt="A Draw board titled Stage II downlink, as it works today: boxes for Frame built, Ring buffer, Primary link?, Ground station B and Relay handoff joined by labelled arrows, beside two sticky notes about ROCK-114 and frame size">
</p>

A whiteboard you and your agent both draw on. Boxes, arrows, notes and pen strokes sit beside live terminals, PDFs, browser tabs and other boards.

## Draw on a board

Pick a tool in the bar at the top, or press its key: each tool's tooltip names it. Double-click a shape to write in it. Drag from one thing to another with the arrow tool and the arrow stays attached as you move things. Group related parts in a frame, and select any thing to change its colour, stroke and text size in the panel that opens beside it.

On a phone the bar keeps its seven most used tools in reach; Arrow, Line and Text are under **More tools**.

![Draw open on the Flight 9 plan board with two frames, Thursday review and Launch morning, shapes for Lin Sato, Milo Reed and Ada Novak, sticky notes, and the style panel open beside the selected 11:00 Launch window box](screenshots/2-style-and-frames.png)

## Work with an agent

Ask an agent for a diagram, a flow or a plan in boxes, and it draws on the board you have open while you watch. Move a box, or select two and say "split these": the agent reads what changed and what is selected before it acts, and treats what you did by hand as the truth.

An agent can ask Draw to show you a place on the board; your window moves there and nothing on the board changes.

## Put live items on a board

Choose **Add from a quark** in the tool bar to put something of another quark on the board: a terminal, a PDF, a browser tab or another board. The tile shows the item as its own quark draws it, takes its shape, and joins anything on the board with attached arrows. Its head names it and moves it. Zoomed far out, a tile shows its name alone.

Erasing a tile takes it off the board. The item itself stays in its own quark.

![Draw open on Flight 9 review with a live Flight 9 brief PDF tile linked by an arrow labelled describes to a live Downlink flow Draw tile, a green Sign off Thursday box and a sticky note](screenshots/3-live-items.png)

## Use a live item in place

Press the view under a tile's head to work in the item at full size right on the board. **Done**, Escape or a press outside returns to the board.

![Flight readiness brief PDF opened at full size inside the Flight 9 review board, showing its v1 pages and the Done button at the top right of the tile](screenshots/4-use-live-item.png)

## Your boards

Keep as many boards as you like, listed at the left, and find one by its name. **+** makes a board, a double-click on a name renames it, and a right click (or the button at the end of its row) offers **Rename board…** and **Delete board…**. With Matter on several computers, each computer's boards are listed under its name, and a board opens on its own computer and is drawn on from any device; beside **+** you choose which computer a new one is made on.

What you draw is saved to the board's computer as you go, and the board says "Not saved on" that computer "yet." while it hasn't reached it. While that computer is away, the board says "Waiting to save on" it, and what waits is kept in the page and goes by itself once it is back, the board closed or not. A save its board refuses, as a full board does, is said on the board with **Try saving again**. A page that ends first, such as a phone closing it, loses what was still waiting.

## What your agent can do

- Read a board as a list of its things, and see what you have selected.
- Draw a whole diagram in a call or two, then change, move or erase its parts.
- Place live items from your other quarks and join them with arrows.
- Look at a picture of a board, and move your window to the part it means.

## Built on Excalidraw

Draw's editor is [Excalidraw](https://github.com/excalidraw/excalidraw)'s, copied into `editor/` and changed there to fit Matter. `EDITOR.md` says what was changed, and `THIRD-PARTY-NOTICES.md` holds its licence and those of the fonts.
