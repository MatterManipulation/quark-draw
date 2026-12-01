import { defineUi } from "@matter/sdk/window";
import "./styles.css";
import { BoardsWindow } from "./BoardsWindow.js";
import { Controller } from "./Controller.js";
import { HeldBoard } from "./HeldBoard.js";
import { views } from "./views.js";

export default defineUi({
  views,
  components: { board: BoardsWindow, "held-board": HeldBoard },
  Controller,
});
