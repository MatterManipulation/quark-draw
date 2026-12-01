import "vitest-canvas-mock";
import { configure } from "@testing-library/react";
import { afterEach, beforeEach, vi } from "vitest";

// Browser services jsdom lacks; the editor, store, history and actions stay real.
class TestFontFace {
  readonly status = "loaded";
  readonly unicodeRange: string;
  constructor(
    readonly family: string,
    readonly source: string,
    descriptors?: FontFaceDescriptors,
  ) {
    this.unicodeRange = descriptors?.unicodeRange ?? "U+0000-10FFFF";
  }
  async load() {
    return this;
  }
}

Object.defineProperty(document, "fonts", {
  configurable: true,
  value: { check: () => true, has: () => true, add: () => {}, load: async () => [] },
});
vi.stubGlobal("FontFace", TestFontFace);
vi.stubGlobal(
  "ResizeObserver",
  class {
    observe() {}
    unobserve() {}
    disconnect() {}
  },
);
window.matchMedia = (media) => ({
  matches: false,
  media,
  onchange: null,
  addListener() {},
  removeListener() {},
  addEventListener() {},
  removeEventListener() {},
  dispatchEvent: () => true,
});
HTMLElement.prototype.setPointerCapture = () => {};
HTMLElement.prototype.releasePointerCapture = () => {};
HTMLElement.prototype.hasPointerCapture = () => false;

configure({ getElementError: (message) => new Error(message ?? "Element not found") });

beforeEach(() => {
  vi.spyOn(HTMLDivElement.prototype, "getBoundingClientRect").mockImplementation(
    () => new DOMRect(0, 0, 1000, 800),
  );
});
afterEach(() => vi.restoreAllMocks());
