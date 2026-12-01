# The editor

`editor/` is Excalidraw's editor (MIT, `editor/LICENSE`), cloned at upstream commit `82d5847e57dcb6fb5982833ea9ec2137fe0b2bd5` and Draw's own since. It is built with the rest of the quark: `tsconfig.json`'s `paths` point `@excalidraw/*` at it, and Vitest reads the same paths. A fix wanted from upstream is brought over by hand.

Each folder is one of upstream's packages, at the same path under `packages/`: `common`, `element`, `excalidraw`, `math`, `fractional-indexing`, `laser-pointer`, and `utils/src/shape.ts` alone from `utils`. Their tests, build files and per-package `package.json`s stay upstream. Every change from upstream is listed here.

## Building it

The editor has no build of its own: it is built, checked and tested with the rest of Draw. From a checkout of this repository, with Matter installed (its `bin` on PATH, `~/.matter/bin` by default) and npm 12 or later:

1. `npm install`, then `matter-quark link`, which links the checkout to the installed Matter's kit.
2. `npm run typecheck` (`matter-quark check`) type-checks `src/`, `ui/`, `test/` and `editor/` together, through `tsconfig.json`'s `paths`.
3. `npx biome check .` holds the quark to its style rules; `biome.json` turns the style and unused-code rules off for `editor/`.
4. `matter-quark build` bundles the backend and the window, the editor inside it, into `dist/`.

## Updating it from upstream

Draw follows no upstream branch. To bring a fix over:

1. Clone https://github.com/excalidraw/excalidraw and check out `82d5847e57dcb6fb5982833ea9ec2137fe0b2bd5` to see the editor as it was cloned. Upstream's `packages/excalidraw` is `editor/excalidraw`; each other package's `packages/<package>/src` is `editor/<package>/src`; `packages/utils/src/shape.ts` is `editor/utils/src/shape.ts`. `diff` between the two shows Draw's changes to a file.
2. In the Excalidraw clone, write the fix's change to the packages: `git show <commit> -- packages > fix.patch`.
3. In this repository, apply it to `editor/`, without upstream's tests and changelog: `git apply -p2 --directory=editor --reject --exclude='*/tests/*' --exclude='*.test.ts' --exclude='*.test.tsx' --exclude='*CHANGELOG.md' fix.patch`. Each hunk that fits is applied; each one Draw's changes are in the way of is left in a `.rej` file beside its file, to make by hand. Delete the `.rej` files when done.
   An upstream commit that changes a `.scss` file reports it missing (`No such file or directory`), as Draw keeps only the compiled `.css`: port a style change to the `.css` by hand.
4. Add a test under `test/` for what the fix changes, list the change in this file, and run the checks above and `npm test`.

## Before the move

Made before the editor's source moved into Draw. What reached `editor/`:

**English only.** `excalidraw/i18n.ts` uses the static English dictionary and offers only English; every other `locales/*.json` is gone. The editor root declares English and left-to-right direction; the page keeps its own language and direction.

**No generation or Mermaid.** The text-to-diagram dialog, the diagram-to-code plugin and `mermaid.ts` are gone, with their exports, mounting, tunnel, toolbar, mobile toolbar and command palette entries. `components/App.tsx` and `types.ts` drop plugin registration, generation and the magic frame's controls; asking for the old magic-frame tool shows an error. Stored element types and their drawing stay. `App.clipboard.ts` pastes a diagram's text as text.

**No website tool.** `components/Tools.tsx` and both toolbars drop it; pasted or dropped URLs stay text, and a request for the tool explains it is gone. `element/src/embeddable.ts` has an empty built-in website allowlist. The host's validator and drawing stay. Its shared hostname helper now reads the set it is given, so a host-allowed embed keeps its sandbox permissions.

**No hosted services.** The live-collaboration trigger, share-link dialog and share menu items are null components. `JSONExportDialog.tsx` drops server export; `LibraryMenuBrowseButton.tsx`, `LibraryMenuHeaderContent.tsx` and `PublishLibrary.tsx` drop browsing and publishing libraries online; `HelpDialog.tsx` drops the blog link. `reconcileElements`, the store and increments, collaborators' cursors and the local library stay.

**No welcome screen or tracking.** The welcome components are gone and no longer drawn; saved state that asks for them is still read. `analytics.ts` keeps a tracking function that does nothing.

**Dependencies.** Mermaid, its CodeMirror and Lezer packages and the PWA shim are dropped. `nanoid` is pinned at 3.3.18 (the earlier one had advisories). The editor's package called itself `0.18.1-matter.0`.

## In Draw

**Built from source.** `import.meta.env` was Vite's: the mode is now the bundler's `NODE_ENV` (`common/src/utils.ts`, `isProdEnv`, `isDevEnv`, `isTestEnv`), which Matter's build sets to `production` and Vitest to `test`. The outline of text containers behind `VITE_APP_DEBUG_ENABLE_TEXT_CONTAINER_BOUNDING_BOX` is gone (`element/src/renderElement.ts`). `components/Stats/MultiDimension.tsx` takes `getCommonBounds` from `@excalidraw/element`, where `utils` took it. The custom CSS properties are typed on React's `CSSProperties` (`excalidraw/css.d.ts`).

**One bundle.** Matter's window bundle is one file, so nothing runs as a worker or loads as a chunk. Glyph subsetting is gone with its HarfBuzz and WOFF2 code (`excalidraw/subset/`) and the worker pool (`excalidraw/workers.ts`, its errors in `errors.ts`): an SVG exported with its fonts embeds each face it uses whole. The minimap draws on the main thread, as its fallback did; `minimap-worker.chunk.ts` is gone. Dynamic imports still in the code are bundled in place.

**Fonts from the package.** Each kept face's files are listed in `quark.json`'s `files` and loaded from `files/` beside the bundle (`excalidraw/fonts/packaged.ts`). `ExcalidrawFontFace.ts` reads that URL alone: the `esm.sh` fallback and `EXCALIDRAW_ASSET_PATH` are gone. Kept: Excalifont, Nunito, Comic Shanns, and Lilita One (charts' titles). Gone: Xiaolai (the 12 MB CJK handwriting), Virgil and Cascadia (which Excalidraw had deprecated), and Assistant (the controls' font; they take Matter's). Excalifont's stack no longer names Xiaolai: CJK characters fall back to the system's fonts. A stored Virgil or Cascadia text draws in a fallback face.

**Styles.** Each SCSS file was compiled once with the editor's sass (1.51.0); the `.css` beside each component is the source now, and the imports name it. `components/Button.css` took the theme's mixins through the theme, which repeated its variables; it takes them from the variables module. Then, held to a quark's rules:

- `:root` became `.excalidraw`; right-to-left rules and rules on the page's `body` are gone.
- The quark's `@keyframes` names, focus-guard class and tooltip ids start with `draw-`.
- The controls' font is `var(--matter-font)`, and a monospace one `var(--matter-font-mono)`.
- The theme's variables, where `css/styles.css` defines them, take Matter's roles, so the controls follow the person's theme in dark and light. A dark theme only flips the greys. The controls' sizes and corners are Matter's.
- Every other colour is a Matter role: accent for the editor's blues, danger for its reds, the shadow colour for shadows, borders and faint text for its greys. Rules that only darkened a control in a dark theme are gone, as are the unused select styles.

What a person draws keeps its colours: the palette is in `common/src/colors.ts`, untouched.

**Type checking.** `noUncheckedIndexedAccess` is on for the whole quark. Compiler-reported indexed reads in `editor/` carry non-null assertions, which change no emitted code. Five destructuring sites need type-only tuple assertions instead: `element/src/resizeElements.ts` (arrow direction), `excalidraw/wysiwyg/textWysiwyg.tsx` (caret bounds), `element/src/image.ts` (SVG dimensions), `element/src/listMarker.ts` (numbered marker), and `excalidraw/scene/scrollbars.ts` (hit results).

**Loaded by the backend.** Agents' tools make things with `element`, `common` and `math` in the quark's process, which has no `window` and starts no timers of its own. `element/src/Scene.ts` checks `typeof window` before reading its debug flag. Three window-only helpers left the `common` barrel, which the backend reaches, and are imported by path where the window uses them: `Debug` (`common/debug.ts`), `PromisePool` (`common/src/promise-pool.ts`, by `excalidraw/fonts/Fonts.ts`) and `debounce` (moved from `common/src/utils.ts` to `common/src/debounce.ts`, by `components/App.tsx`, `App.viewport.ts` and `FontPicker/FontPickerList.tsx`).

**Styles as lists.** `element/src/types.ts` had the fill and stroke styles and the arrowheads only as types; each is now a list (`FILL_STYLES`, `STROKE_STYLES`, `ARROWHEADS` with `CARDINALITY_ARROWHEADS`), and its type is the list's, so the two can't differ. Draw checks an agent's element against them (`src/elements.ts`).

**Turning a thing to an angle.** `element/src/resizeElements.ts` splits the rotation handle's turn in two: `rotateSingleElement` still reads the pointer, and hands the angle to the new `rotateElement(element, scene, angle)`, which does what it did (an arrow lets go of its ends, a shape's label turns with it). `canRotateElement` says what the handle may turn: not a frame, a live item or an elbow arrow. Agents' `move` turns a thing through both, then the arrows follow by `updateBoundElements`, as after a person's turn. The backend also loads `excalidraw/data/restore.ts` for `restoreElement`, which checks and completes an agent's raw elements; its imports (`appState.ts`, `scene/`) read no `window` when loaded.

**The ? key closes Keyboard shortcuts as well as opening it.** `components/App.tsx` had its own branch for the key that only ever opened the dialog, ahead of the action that toggles it (`toggleShortcuts`, `actions/actionMenu.tsx`). The branch is gone, so the action answers the key: a second press closes the dialog and gives the keyboard back to the board (`test/editor-ui.test.tsx`).

**A narrow editor draws its compact layout at once.** `components/App.tsx` (`refreshEditorInterface`) measured itself but drew nothing again when only its layout changed: the first measure after mounting found the size already in the state, so a board under 600 px wide kept the wide toolbar, cut off at its edge, until the next unrelated change. It now draws again when the form factor, the sidebar's fit, the orientation or the desktop mode changed.

**The compact toolbar honours `UIOptions.tools.image`.** `components/MobileToolbar.tsx` offered the picture tool whatever the host said; the wide toolbar already left it out.

**Menus stay inside the editor's box.** `components/dropdownMenu/DropdownMenuContent.tsx`, `DropdownMenuSubContent.tsx` and `components/TopPicksDnD/TopPicksContextMenu.tsx` give Radix the editor's container as the collision boundary (the popovers already did): the page around a board is far larger than the board, and a menu near the board's edge ran past it.

**A tooltip goes on a press and on any key.** `hooks/useControlTooltips.ts` hid one only when the pointer left or Escape was pressed, and showed it again from the focus a press gives, so it lay over the menu its control had just opened. A press hides it and keeps it away while the pointer rests there, also on the control drawn in its place once it toggled; keyboard focus still names a control (`:focus-visible`), and focus a panel gives its first control as it opens doesn't.

**A live item is offered its order and its removal, nothing else.** `components/shapeActionPredicates.ts` turns off the styling, link and duplicate predicates for a selection of live items alone (`isLiveEmbed`), and `components/Actions.tsx` draws Duplicate by that predicate. Its owner draws it, it has no link of its own, and it is on a board once.

**A press on a live item's view uses it.** A live item took no hover and was used by a double press only. `components/App.tsx` now treats a live item as upstream treats an embed's middle third, with the item's whole view in its place (`isLiveItemView`): hovering it shows the pointing hand, a press there (no drag, no modifier, the selection tool) uses it; a press on its head (`LIVE_HEAD`, `element/src/typeChecks.ts`, 26 px on screen at any zoom) selects and moves it as any thing. The embed's "click to interact" hint isn't drawn over a live item.

**Words on a filled button.** Upstream writes them in its lowest surface colour, which here is the window's ground and can be see-through, so Export image's PNG, SVG and Copy to clipboard and the chosen scale were blank blocks. `components/FilledButton.css` and `components/RadioGroup.css` use `--matter-on-accent`.

**Sharp while zooming.** While the zoom moves, the editor draws each thing from the picture it made at the zoom before, scaled, and draws it anew 300 ms after the zoom rests: soft, then sharp. `components/canvases/StaticCanvas.tsx` now draws anew at every step while at most 100 things are in view (about an eighth of a millisecond a thing, measured), and `components/App.tsx` waits 120 ms, not 300, on a fuller view.

**The compact style row.** `components/Actions.tsx`: the button that opens fill, stroke width, stroke style, sloppiness, edges and opacity was named "Stroke", as the colour button beside it is; it is "Shape style", and isn't drawn when it would open empty. `components/App.tsx` gives a selection of live items alone a short right-click menu: its pictures, its place in the order, its lock and its removal.

**Under a finger** (`useFinger`, `@matter/ui`; with a mouse nothing changes). `components/MobileToolbar.tsx` counts its tools 40 wide and keeps seven in sight where seven fit: Arrow (with Line) goes into More tools first, then Text, each back as room allows, and More tools lists them first when they are in it; where seven don't fit (a 320 px phone's strip is 284), Hand goes too. Its More tools list opens above the bar and keeps clear of the board's top row (Menu, Library), scrolling in the room left, which on a phone lying down is little (`MobileToolbar.css`); `dropdownMenu/DropdownMenuContent.tsx` takes the `side` and `collisionPadding` for it. `css/styles.css` raises the button sizes, the compact toolbar's icons, Undo and Redo, the menus' rows, Scroll back to content, the colour swatches and the opacity range to 40. `components/LibraryMenuItems.tsx` gives its search no focus as it opens, so no keyboard rises. The Menu's and Library's plates are edged with the border colour, not the shadow's (`css/styles.css`, `components/Sidebar/SidebarTrigger.css`), which nearly vanished on a light board, under a finger or not.

**Words.** `locales/en.json` says "board" where it said "canvas" for the drawing surface ("Clear the board", "Pick color from the board", "Drawing board"), and the Library's empty hint no longer points at a public repository Draw doesn't offer.

**Editor lint exceptions** (only `editor/**`; other rules keep the quark's settings):
- `style/*`, `complexity/*`: upstream syntax, formatting idioms and CSS structure; includes `noNonNullAssertion`.
- `correctness/noUnusedFunctionParameters`, `noUnusedVariables`, `noUnusedImports`, `noUnusedPrivateClassMembers`: upstream signatures and unused declarations, without changing runtime evaluation.
- `suspicious/noExplicitAny`, `noConfusingVoidType`, `noApproximativeNumericConstant`, `noAssignInExpressions`, `noExtraNonNullAssertion`: upstream type notation, deliberate drawing approximations and expression idioms.

**Liberation Sans removed.** The private upstream face was registered for server-side PDF/PNG export; Draw selects no text in it. Its WOFF2 file, module, registration and package-file entry are gone. Stored font identifier 9 and its metrics remain for existing text: `getFontFamilyString` resolves it directly to `sans-serif, Segoe UI Emoji`, without loading or embedding a face. This also covers SVG text. The browser chooses its system sans-serif; appearance can vary by system.

**Live items.** A live item is an embed whose `customData.liveItem` (`LIVE_ITEM_KEY`) holds Matter's reference to a gluon; Draw reads and writes it in `ui/live-items.ts`, and the editor reads only its title (`liveItemTitle`, `isLiveEmbed`, `element/src/typeChecks.ts`). The changes it took:

- Valid by holding a reference, with no link (`updateEmbeddables`, `components/App.tsx`), and drawn only by the host's `renderEmbeddable`, never as a web frame (`renderEmbeddables`).
- Its container is never scaled: its box is its size on screen, and the host scales what it draws there. Its picture is laid out `LIVE_WIDE` (480) wide in its own pixels with a head of `LIVE_HEAD` (26), enlarged on screen as `liveHeadScale` says (never under 22 pixels), which is also where a press stops selecting and starts using (`isLiveItemView`). It is as tall as its picture: `fitLiveItem(id, tall)`, new on the editor's API, sets its height from the picture's and moves its arrows (`updateBoundElements`), as a shape grows to fit its label; and a resize keeps that shape whatever is held (`components/App.selectionTool.ts`). Never rotated: no rotation handle (`element/src/transformHandles.ts`), a turn leaves its angle at 0 or, among others, leaves it where it is (`element/src/resizeElements.ts`), and Stats offer no angle (`components/Stats/utils.ts`), as for frames.
- Mounted only while in view: an embed once seen stays mounted, a live item doesn't (`renderEmbeddables`).
- Arranging and using apart: a press selects it (no hover hint, no use on a single press), a double press or Enter uses it, Escape or a press outside goes back to the board. No link popup or link action for it (`components/App.tsx`, `actions/actionLink.tsx`).
- What happens inside any embed in use is the embed's: keys (`onKeyDown`, `onKeyUp`, through `isInEmbed`), the wheel (`components/App.wheel.ts`), and copy, cut and paste (`components/App.clipboard.ts`). Escape there goes back to the board unless the embed took it.
- A picture of the board draws it as a box with its title (`createPlaceholderEmbeddableLabel`, `element/src/embeddable.ts`), with no link or frame in an SVG (`renderer/staticSvgScene.ts`).
- `renderToolbarEnd`, a new prop (`types.ts`, `index.tsx`): the host's own tools at the end of the toolbar (`components/Toolbar.tsx`, `components/MobileToolbar.tsx`). Draw puts Add from a quark there.
- What the host draws in the editor carries `excalidraw-foreign` (each live item's container, Draw's popover): the editor's rules on bare elements (buttons, links, fields, canvases, scrollbars) skip it, and its inherited colour, cursor and text selection are set back (`css/styles.css`).

## Suppressions

Every retained Biome suppression and TypeScript expected-error annotation is listed below, including unchanged-in-behavior cases. “not verified” identifies a behavior change left for separate investigation. The compiler checks that every expected-error annotation still covers an actual diagnostic.

| File and line | Rule or annotation | Reason |
| --- | --- | --- |
| [editor/element/src/delta.ts:928](editor/element/src/delta.ts#L928) | `lint/correctness/noUnsafeFinally` | not verified: moving this return would expose exceptions currently swallowed during delta recovery. |
| [editor/element/src/delta.ts:1890](editor/element/src/delta.ts#L1890) | `lint/correctness/noUnsafeFinally` | not verified: moving this return would expose exceptions currently swallowed during delta recovery. |
| [editor/element/src/delta.ts:2030](editor/element/src/delta.ts#L2030) | `lint/correctness/noUnsafeFinally` | not verified: moving this return would expose exceptions currently swallowed during delta recovery. |
| [editor/element/src/linearElementEditor.ts:170](editor/element/src/linearElementEditor.ts#L170) | `@ts-expect-error` | Deprecated compatibility field is intentionally uninitialized. |
| [editor/element/src/newElement.ts:121](editor/element/src/newElement.ts#L121) | `@ts-expect-error` | The diagnostic payload may include linear-element points. |
| [editor/element/src/textWrapping.ts:297](editor/element/src/textWrapping.ts#L297) | `lint/correctness/noComponentHookFactories` | This factory builds regular expressions, not React components or hooks. |
| [editor/element/src/textWrapping.ts:307](editor/element/src/textWrapping.ts#L307) | `lint/correctness/noComponentHookFactories` | This factory builds regular expressions, not React components or hooks. |
| [editor/element/src/textWrapping.ts:317](editor/element/src/textWrapping.ts#L317) | `lint/correctness/noComponentHookFactories` | This factory builds regular expressions, not React components or hooks. |
| [editor/element/src/textWrapping.ts:327](editor/element/src/textWrapping.ts#L327) | `lint/correctness/noComponentHookFactories` | This factory builds regular expressions, not React components or hooks. |
| [editor/excalidraw/actions/actionDeleteSelected.tsx:239](editor/excalidraw/actions/actionDeleteSelected.tsx#L239) | `lint/suspicious/noNonNullAssertedOptionalChain` | Undefined compares false here; the optional read preserves an absent point selection. |
| [editor/excalidraw/actions/actionExport.tsx:186](editor/excalidraw/actions/actionExport.tsx#L186) | `lint/suspicious/noAsyncPromiseExecutor` | not verified: replacing this executor may change promise settlement timing. |
| [editor/excalidraw/actions/actionHistory.tsx:67](editor/excalidraw/actions/actionHistory.tsx#L67) | `lint/correctness/noComponentHookFactories` | not verified: changing history-bound component identity may alter mounted state. |
| [editor/excalidraw/actions/actionHistory.tsx:105](editor/excalidraw/actions/actionHistory.tsx#L105) | `lint/correctness/noComponentHookFactories` | not verified: changing history-bound component identity may alter mounted state. |
| [editor/excalidraw/actions/actionNavigate.tsx:91](editor/excalidraw/actions/actionNavigate.tsx#L91) | `lint/a11y/noStaticElementInteractions` | not verified: changing this pointer control may alter keyboard, focus, or drag behavior. |
| [editor/excalidraw/actions/actionNavigate.tsx:92](editor/excalidraw/actions/actionNavigate.tsx#L92) | `lint/a11y/useKeyWithClickEvents` | not verified: changing this pointer control may alter keyboard, focus, or drag behavior. |
| [editor/excalidraw/actions/actionProperties.tsx:361](editor/excalidraw/actions/actionProperties.tsx#L361) | `lint/a11y/useHeadingContent` | Visual group headings are hidden; the controls have their own accessible labels. |
| [editor/excalidraw/actions/actionProperties.tsx:463](editor/excalidraw/actions/actionProperties.tsx#L463) | `lint/a11y/useHeadingContent` | Visual group headings are hidden; the controls have their own accessible labels. |
| [editor/excalidraw/actions/actionProperties.tsx:514](editor/excalidraw/actions/actionProperties.tsx#L514) | `lint/a11y/useHeadingContent` | Visual group headings are hidden; the controls have their own accessible labels. |
| [editor/excalidraw/actions/actionProperties.tsx:1300](editor/excalidraw/actions/actionProperties.tsx#L1300) | `lint/correctness/useExhaustiveDependencies` | not verified: changing update dependencies may repeat batched editor actions. |
| [editor/excalidraw/clipboard.ts:264](editor/excalidraw/clipboard.ts#L264) | `@ts-expect-error` | Clipboard availability varies by browser despite the required DOM method type. |
| [editor/excalidraw/components/App.tsx:2069](editor/excalidraw/components/App.tsx#L2069) | `lint/a11y/noAutofocus` | Opening this inline editor intentionally focuses its text field. |
| [editor/excalidraw/components/App.tsx:2114](editor/excalidraw/components/App.tsx#L2114) | `lint/a11y/noStaticElementInteractions` | not verified: changing this pointer control may alter keyboard, focus, or drag behavior. |
| [editor/excalidraw/components/App.tsx:2222](editor/excalidraw/components/App.tsx#L2222) | `lint/a11y/noStaticElementInteractions` | The editor surface routes keyboard and pointer events to canvas tools. |
| [editor/excalidraw/components/App.tsx:2254](editor/excalidraw/components/App.tsx#L2254) | `lint/a11y/noNoninteractiveTabindex` | The editor surface is the keyboard target for canvas commands. |
| [editor/excalidraw/components/App.tsx:6036](editor/excalidraw/components/App.tsx#L6036) | `lint/suspicious/noNonNullAssertedOptionalChain` | Chunks are created with an element; only the entire chunk may be absent. |
| [editor/excalidraw/components/App.tsx:9339](editor/excalidraw/components/App.tsx#L9339) | `lint/suspicious/noAsyncPromiseExecutor` | not verified: replacing this executor may change promise settlement timing. |
| [editor/excalidraw/components/Avatar.tsx:22](editor/excalidraw/components/Avatar.tsx#L22) | `lint/a11y/noStaticElementInteractions` | not verified: changing this pointer control may alter keyboard, focus, or drag behavior. |
| [editor/excalidraw/components/Avatar.tsx:23](editor/excalidraw/components/Avatar.tsx#L23) | `lint/a11y/useKeyWithClickEvents` | not verified: changing this pointer control may alter keyboard, focus, or drag behavior. |
| [editor/excalidraw/components/CheckboxItem.tsx:15](editor/excalidraw/components/CheckboxItem.tsx#L15) | `lint/a11y/noStaticElementInteractions` | The nested checkbox button supplies keyboard activation; this wrapper expands its pointer hit area. |
| [editor/excalidraw/components/CheckboxItem.tsx:16](editor/excalidraw/components/CheckboxItem.tsx#L16) | `lint/a11y/useKeyWithClickEvents` | The nested checkbox button supplies keyboard activation; this wrapper expands its pointer hit area. |
| [editor/excalidraw/components/CheckboxItem.tsx:28](editor/excalidraw/components/CheckboxItem.tsx#L28) | `lint/a11y/useSemanticElements` | not verified: replacing this custom control may alter focus, activation, or layout. |
| [editor/excalidraw/components/ColorPicker/CustomColorList.tsx:60](editor/excalidraw/components/ColorPicker/CustomColorList.tsx#L60) | `lint/suspicious/noArrayIndexKey` | Palette slots keep their position and focus when their displayed color changes. |
| [editor/excalidraw/components/ColorPicker/Picker.tsx:149](editor/excalidraw/components/ColorPicker/Picker.tsx#L149) | `lint/a11y/noStaticElementInteractions` | This wrapper delegates keyboard navigation to its color-picker controls. |
| [editor/excalidraw/components/ColorPicker/ShadeList.tsx:53](editor/excalidraw/components/ColorPicker/ShadeList.tsx#L53) | `lint/suspicious/noArrayIndexKey` | Palette slots keep their position and focus when their displayed color changes. |
| [editor/excalidraw/components/CommandPalette/CommandPalette.tsx:862](editor/excalidraw/components/CommandPalette/CommandPalette.tsx#L862) | `lint/a11y/noStaticElementInteractions` | The command palette owns keyboard navigation and activation of its pointer rows. |
| [editor/excalidraw/components/CommandPalette/CommandPalette.tsx:863](editor/excalidraw/components/CommandPalette/CommandPalette.tsx#L863) | `lint/a11y/useKeyWithClickEvents` | The command palette owns keyboard navigation and activation of its pointer rows. |
| [editor/excalidraw/components/ContextMenu.tsx:69](editor/excalidraw/components/ContextMenu.tsx#L69) | `lint/suspicious/noArrayIndexKey` | not verified: changing menu row identity may alter focus while the menu is open. |
| [editor/excalidraw/components/ContextMenu.tsx:89](editor/excalidraw/components/ContextMenu.tsx#L89) | `lint/a11y/useKeyWithClickEvents` | The nested native button receives keyboard activation and bubbles its click to this row. |
| [editor/excalidraw/components/ContextMenu.tsx:91](editor/excalidraw/components/ContextMenu.tsx#L91) | `lint/suspicious/noArrayIndexKey` | not verified: changing menu row identity may alter focus while the menu is open. |
| [editor/excalidraw/components/ExcalidrawLogo.tsx:4](editor/excalidraw/components/ExcalidrawLogo.tsx#L4) | `lint/a11y/noSvgWithoutTitle` | not verified: naming this exported logo requires its embedding context. |
| [editor/excalidraw/components/ExcalidrawLogo.tsx:19](editor/excalidraw/components/ExcalidrawLogo.tsx#L19) | `lint/a11y/noSvgWithoutTitle` | not verified: naming this exported logo requires its embedding context. |
| [editor/excalidraw/components/FontPicker/FontPickerList.tsx:129](editor/excalidraw/components/FontPicker/FontPickerList.tsx#L129) | `lint/correctness/useExhaustiveDependencies` | not verified: changing picker dependencies may alter hover caching or open-close timing. |
| [editor/excalidraw/components/FontPicker/FontPickerList.tsx:234](editor/excalidraw/components/FontPicker/FontPickerList.tsx#L234) | `lint/correctness/useExhaustiveDependencies` | not verified: changing picker dependencies may alter hover caching or open-close timing. |
| [editor/excalidraw/components/FontPicker/FontPickerList.tsx:254](editor/excalidraw/components/FontPicker/FontPickerList.tsx#L254) | `lint/correctness/noComponentHookFactories` | not verified: lifting this nested component may alter focus and remount behavior. |
| [editor/excalidraw/components/HintViewer.tsx:298](editor/excalidraw/components/HintViewer.tsx#L298) | `lint/suspicious/noArrayIndexKey` | Shortcut text fragments have no local component state. |
| [editor/excalidraw/components/IconPicker.tsx:222](editor/excalidraw/components/IconPicker.tsx#L222) | `lint/suspicious/noArrayIndexKey` | not verified: section names may repeat, and changing keys may remount picker controls. |
| [editor/excalidraw/components/IconPicker.tsx:229](editor/excalidraw/components/IconPicker.tsx#L229) | `lint/suspicious/noArrayIndexKey` | not verified: section names may repeat, and changing keys may remount picker controls. |
| [editor/excalidraw/components/LibraryMenuItems.tsx:62](editor/excalidraw/components/LibraryMenuItems.tsx#L62) | `lint/correctness/useExhaustiveDependencies` | not verified: this effect intentionally restores scroll only on mount. |
| [editor/excalidraw/components/LibraryMenuItems.tsx:285](editor/excalidraw/components/LibraryMenuItems.tsx#L285) | `lint/a11y/noStaticElementInteractions` | not verified: changing this pointer control may alter keyboard, focus, or drag behavior. |
| [editor/excalidraw/components/LibraryMenuItems.tsx:286](editor/excalidraw/components/LibraryMenuItems.tsx#L286) | `lint/a11y/useKeyWithClickEvents` | not verified: changing this pointer control may alter keyboard, focus, or drag behavior. |
| [editor/excalidraw/components/LibraryMenuSection.tsx:89](editor/excalidraw/components/LibraryMenuSection.tsx#L89) | `lint/suspicious/noArrayIndexKey` | These empty placeholders have fixed positions and no item identity. |
| [editor/excalidraw/components/LibraryUnit.tsx:51](editor/excalidraw/components/LibraryUnit.tsx#L51) | `lint/a11y/noStaticElementInteractions` | not verified: changing this pointer control may alter keyboard, focus, or drag behavior. |
| [editor/excalidraw/components/LibraryUnit.tsx:84](editor/excalidraw/components/LibraryUnit.tsx#L84) | `lint/a11y/noStaticElementInteractions` | not verified: changing this pointer control may alter keyboard, focus, or drag behavior. |
| [editor/excalidraw/components/LibraryUnit.tsx:85](editor/excalidraw/components/LibraryUnit.tsx#L85) | `lint/a11y/useKeyWithClickEvents` | not verified: changing this pointer control may alter keyboard, focus, or drag behavior. |
| [editor/excalidraw/components/Modal.tsx:55](editor/excalidraw/components/Modal.tsx#L55) | `lint/a11y/noStaticElementInteractions` | The backdrop handles pointer dismissal; the dialog handles Escape and its close button. |
| [editor/excalidraw/components/Modal.tsx:56](editor/excalidraw/components/Modal.tsx#L56) | `lint/a11y/useKeyWithClickEvents` | The backdrop handles pointer dismissal; the dialog handles Escape and its close button. |
| [editor/excalidraw/components/Modal.tsx:63](editor/excalidraw/components/Modal.tsx#L63) | `lint/a11y/noNoninteractiveTabindex` | Modal content participates in the dialog keyboard focus cycle. |
| [editor/excalidraw/components/PasteChartDialog.tsx:219](editor/excalidraw/components/PasteChartDialog.tsx#L219) | `lint/a11y/useSemanticElements` | not verified: replacing this custom control may alter focus, activation, or layout. |
| [editor/excalidraw/components/SVGLayer.tsx:27](editor/excalidraw/components/SVGLayer.tsx#L27) | `lint/correctness/useExhaustiveDependencies` | not verified: changing trail dependencies may restart active animations. |
| [editor/excalidraw/components/SearchMenu.tsx:409](editor/excalidraw/components/SearchMenu.tsx#L409) | `lint/a11y/noStaticElementInteractions` | The search input owns keyboard selection and activation of result rows. |
| [editor/excalidraw/components/SearchMenu.tsx:410](editor/excalidraw/components/SearchMenu.tsx#L410) | `lint/a11y/useKeyWithClickEvents` | The search input owns keyboard selection and activation of result rows. |
| [editor/excalidraw/components/SearchMenu.tsx:425](editor/excalidraw/components/SearchMenu.tsx#L425) | `lint/suspicious/noArrayIndexKey` | Highlight segments use fixed text positions and contain no component state. |
| [editor/excalidraw/components/Stats/Collapsible.tsx:26](editor/excalidraw/components/Stats/Collapsible.tsx#L26) | `lint/a11y/noStaticElementInteractions` | not verified: changing this pointer control may alter keyboard, focus, or drag behavior. |
| [editor/excalidraw/components/Stats/Collapsible.tsx:27](editor/excalidraw/components/Stats/Collapsible.tsx#L27) | `lint/a11y/useKeyWithClickEvents` | not verified: changing this pointer control may alter keyboard, focus, or drag behavior. |
| [editor/excalidraw/components/Stats/index.tsx:176](editor/excalidraw/components/Stats/index.tsx#L176) | `lint/a11y/noStaticElementInteractions` | not verified: changing this pointer control may alter keyboard, focus, or drag behavior. |
| [editor/excalidraw/components/Stats/index.tsx:177](editor/excalidraw/components/Stats/index.tsx#L177) | `lint/a11y/useKeyWithClickEvents` | not verified: changing this pointer control may alter keyboard, focus, or drag behavior. |
| [editor/excalidraw/components/TextField.tsx:61](editor/excalidraw/components/TextField.tsx#L61) | `lint/a11y/noStaticElementInteractions` | The nested text input owns keyboard input; clicking this wrapper only focuses it. |
| [editor/excalidraw/components/TextField.tsx:62](editor/excalidraw/components/TextField.tsx#L62) | `lint/a11y/useKeyWithClickEvents` | The nested text input owns keyboard input; clicking this wrapper only focuses it. |
| [editor/excalidraw/components/Tools.tsx:245](editor/excalidraw/components/Tools.tsx#L245) | `lint/correctness/noComponentHookFactories` | Tool component factories run once at module initialization. |
| [editor/excalidraw/components/UnlockPopup.tsx:53](editor/excalidraw/components/UnlockPopup.tsx#L53) | `lint/a11y/noStaticElementInteractions` | not verified: changing this pointer control may alter keyboard, focus, or drag behavior. |
| [editor/excalidraw/components/UnlockPopup.tsx:54](editor/excalidraw/components/UnlockPopup.tsx#L54) | `lint/a11y/useKeyWithClickEvents` | not verified: changing this pointer control may alter keyboard, focus, or drag behavior. |
| [editor/excalidraw/components/dropdownMenu/dropdownMenuUtils.ts:8](editor/excalidraw/components/dropdownMenu/dropdownMenuUtils.ts#L8) | `@ts-expect-error` | React component constructors can carry displayName at runtime. |
| [editor/excalidraw/components/dropdownMenu/dropdownMenuUtils.ts:10](editor/excalidraw/components/dropdownMenu/dropdownMenuUtils.ts#L10) | `@ts-expect-error` | React component constructors can carry displayName at runtime. |
| [editor/excalidraw/components/hyperlink/Hyperlink.tsx:283](editor/excalidraw/components/hyperlink/Hyperlink.tsx#L283) | `lint/a11y/noAutofocus` | Opening this inline editor intentionally focuses its text field. |
| [editor/excalidraw/components/icons.tsx:100](editor/excalidraw/components/icons.tsx#L100) | `lint/a11y/noSvgWithoutTitle` | This nested SVG is inside createIcon, whose outer SVG is aria-hidden. |
| [editor/excalidraw/components/icons.tsx:133](editor/excalidraw/components/icons.tsx#L133) | `lint/a11y/noSvgWithoutTitle` | This nested SVG is inside createIcon, whose outer SVG is aria-hidden. |
| [editor/excalidraw/components/icons.tsx:1294](editor/excalidraw/components/icons.tsx#L1294) | `lint/a11y/noSvgWithoutTitle` | This nested SVG is inside createIcon, whose outer SVG is aria-hidden. |
| [editor/excalidraw/css/styles.css:258](editor/excalidraw/css/styles.css#L258) | `lint/suspicious/noDuplicateProperties` | Vendor-specific image-rendering values are ordered browser fallbacks. |
| [editor/excalidraw/data/blob.ts:220](editor/excalidraw/data/blob.ts#L220) | `lint/suspicious/noAsyncPromiseExecutor` | not verified: replacing this executor may change promise settlement timing. |
| [editor/excalidraw/data/library.ts:252](editor/excalidraw/data/library.ts#L252) | `lint/suspicious/noAsyncPromiseExecutor` | not verified: replacing this executor may change promise settlement timing. |
| [editor/excalidraw/data/library.ts:290](editor/excalidraw/data/library.ts#L290) | `lint/suspicious/noAsyncPromiseExecutor` | not verified: replacing this executor may change promise settlement timing. |
| [editor/excalidraw/data/library.ts:351](editor/excalidraw/data/library.ts#L351) | `lint/suspicious/noAsyncPromiseExecutor` | not verified: replacing this executor may change promise settlement timing. |
| [editor/excalidraw/data/library.ts:527](editor/excalidraw/data/library.ts#L527) | `lint/suspicious/noAsyncPromiseExecutor` | not verified: replacing this executor may change promise settlement timing. |
| [editor/excalidraw/data/library.ts:695](editor/excalidraw/data/library.ts#L695) | `lint/suspicious/noAsyncPromiseExecutor` | not verified: replacing this executor may change promise settlement timing. |
| [editor/excalidraw/data/restore.ts:415](editor/excalidraw/data/restore.ts#L415) | `@ts-expect-error` | TS complains here but type checks the call sites fine. |
| [editor/excalidraw/data/restore.ts:568](editor/excalidraw/data/restore.ts#L568) | `@ts-expect-error` | LEGACY type |
| [editor/excalidraw/index.tsx:158](editor/excalidraw/index.tsx#L158) | `@ts-expect-error` | The bundled roundRect polyfill has no TypeScript declarations. |
| [editor/excalidraw/index.tsx:170](editor/excalidraw/index.tsx#L170) | `@ts-expect-error` | Safari gesture events expose scale outside the DOM event type. |
| [editor/excalidraw/reactUtils.ts:27](editor/excalidraw/reactUtils.ts#L27) | `@ts-expect-error` | The generic callback cast bridges zero-argument and event-argument wrappers. |
| [editor/excalidraw/renderer/staticSvgScene.ts:719](editor/excalidraw/renderer/staticSvgScene.ts#L719) | `@ts-expect-error` | Keep the runtime error for values outside the exhaustive element union. |


## Board UI ownership and names

The editor root owns its UI and Jotai store. `hooks/useControlTooltips.ts` reads controls' explicit tooltip, title or accessible label on hover and focus. Pointer hits on labels resolve to their associated controls, including radio options. Labels stay at their controls; `Tooltip.tsx` owns their presentation and local coordinates. Dismissal requires an editor owner, including pending hover timers, so another editor's teardown or input cannot hide them. The UI tests are `test/editor-ui.test.tsx`; they mount the real editor through `test/editor/setup` and `test/editor/harness`.

### Attachments and page writes

Paths below are relative to `editor/`.

| Former attachment to the page | Current owner |
| --- | --- |
| `excalidraw/components/Tooltip.tsx`: tooltip div, also used for hyperlink tips | Direct child of that editor's root; coordinates account for the root's offset and scale |
| `excalidraw/hooks/useCreatePortalContainer.ts`: dialogs and modal containers | That editor's root; the eyedropper's explicit parent stays under it |
| `excalidraw/wysiwyg/textWysiwyg.tsx`: caret-measurement mirror | The textarea's parent inside the editor |
| `excalidraw/components/TopPicksDnD/topPicksDnD.tsx`: drag ghost | Source editor's root, using the same local coordinates and scaled dimensions during movement, drop and cancellation |
| `excalidraw/clipboard.ts`: legacy clipboard textarea | Requesting editor's root; removed and focus restored after copying; unavailable clipboard access raises an actionable error |
| `element/src/renderElement.ts`: temporary RTL render canvas | Removed; drawing sets canvas context direction explicitly |
| Radix's menu and popover focus guards | `excalidraw/radix/focus-guards.ts` keeps them inside each editor, with ownership counted per root |
| Radix's default portal destination | `excalidraw/radix/portal.tsx` requires the editor context and keeps its destination inside that root |
| `browser-fs-access`'s legacy file input | `excalidraw/data/filesystem.ts` creates the input inside the requesting editor, removing it on selection, cancel or opening failure; the native picker remains available |

Cut waits for a successful clipboard write before deleting. Clipboard-event data and the programmatic text writer are tried first; the legacy selected-textarea path stays inside the requesting editor. If all paths fail, the selection stays and the editor shows an actionable error. `test/editor-clipboard.test.tsx` exercises failure, fallback copy and pending writes.

The visible board textarea already attached to `.excalidraw-textEditorContainer` inside the editor; it stays there and is named “Board text”. The tests characterize this existing guarantee as well as the repaired paths. SVG export builds a detached SVG tree, not page UI. The minimap and animation trail already attach to editor-owned containers.

`i18n.ts` no longer writes page `dir` or `lang`; the English UI declares them on the editor root. Overscroll, palette animation, resize cursor and drag classes belong to the editor. Modal backdrops cover that editor. Remaining page-body references read geometry, observe removal, or register input events; they append no UI and set no page attributes.

### Store ownership

`index.tsx` creates one Jotai store and SVG cache per mounted editor and passes the store to `App` through internal `AppProps`. React hooks and direct writers use that same instance. Library updates, confirmations, shape conversion, eyedroppers, dock state and command-palette state no longer share a store between boards. The cross-editor confirmation test fails with the former shared store.

### Names on controls

| Controls | Names shown, with their existing keys where available |
| --- | --- |
| Drawing tools | Hand (H), Selection (V or 1), Rectangle (R or 2), Diamond (D or 3), Ellipse (O or 4), Arrow (A or 5), Line (L or 6), Draw (P or 7), Text (T or 8), Sticky note (N), Eraser (E or 0) |
| More tools | Insert image (9), Frame (F), Draw to shape (Shift+X), Laser pointer (K), Bucket fill (B), Lasso selection |
| Toolbar options | Keep tool active (Q), Pen mode, More tools, Add from a quark |
| Menu and Library | Menu; Library; Keep sidebar open; Close; library actions retain their visible names |
| View and history | Zoom, Zoom in, Zoom out, Reset zoom, Zoom to fit, Zoom to selection; Minimap; Undo; Redo; Exit zen mode |
| Shortcut help | Keyboard shortcuts (?) for the button and dialog title; the key lists stay and external links go |
| Selection colors | Stroke; Background; Pick color from canvas (I or Alt); Stroke: Black/Red/Green/Blue/Yellow; Background: Transparent/Red/Green/Blue/Yellow; custom colors identify their value; palette shades identify their shade |
| Selection properties | Hachure (Alt-Click), Cross-hatch, Solid; Thin, Bold, Extra bold; Solid, Dashed, Dotted; Architect, Artist, Cartoonist; Sharp, Round; Sharp arrow, Curved arrow, Elbow arrow; Start arrowhead, End arrowhead; Opacity |
| Selection text | Small, Medium, Large, Very large; Hand-drawn, Normal, Code; Show font picker; Left, Center, Right; Top, Middle, Bottom where applicable |
| Selection actions | Send to back, Send backward, Bring forward, Bring to front; Align left/right/top/bottom, Center horizontally/vertically; Distribute horizontally/vertically; Duplicate, Delete, Add link/Edit link, Edit arrow, Group selection/Ungroup selection, Add to library where applicable |
| Numeric fields | Horizontal position, Vertical position, Width, Height, Rotation, Font size, Grid spacing |

Previously missing or inadequate names: the main menu had none (now “Menu”); top color picks exposed only hex values (now their property and palette name); radio inputs relied on a parent's title (now explicit option names); arrowhead triggers exposed `arrowhead_start/end` (now “Start arrowhead” and “End arrowhead”); opacity included its numeric readouts in the name (now “Opacity”); the eyedropper was a pointer-only div (now a named, focusable button in the common tooltip path); property inputs and the cycling icon lacked accessible names (now property and current-option names); the board textarea had none (now “Board text”). Existing title-only controls now show the same quiet tooltip on keyboard focus. Library and Add from a quark retain those names. Tools carry their keys in tooltips, with no key badges on either toolbar. Tests compare each toolbar tooltip's complete name and shortcut, including numeric alternatives; removing Rectangle's shortcut was observed passing the former substring assertions and failing all three strengthened tooltip tests.

The instructional hint component and CSS, Toolbar hints command and preference, action registration, stored-state key, type and translation are removed. Find-on-board's action and shortcut, Library tab, default and Draw menu entries, command-palette entry and shortcut-help row are removed. The Library remains. `ui/BoardEditor.tsx` changes only by deleting its search menu item; synchronization code is untouched.

### Local Radix source

`excalidraw/radix/` holds the four installed MIT modules: menu 2.1.16, dropdown-menu 2.1.16, context-menu 2.2.16, popover 1.1.15. Their declarations re-export the pinned packages' types; `LICENSE` preserves WorkOS's notice. The source redirects menu imports to the local menu and replaces focus-guard and portal imports with the root-owned versions. All other behavior is retained. Editor consumers use these local modules; Tabs stays upstream. This keeps keyboard and positioning behavior while removing hidden body attachments. Menus are nonmodal so Radix does not set the page's pointer-events or scroll styles.

### Changed source paths

Every path below is relative to `editor/`. Grouped paths share the stated change.

**Instance UI state.** `excalidraw/actions/actionToggleShapeSwitch.tsx`, `excalidraw/components/App.bucketFill.ts`, `excalidraw/components/App.host.ts`, `excalidraw/components/OverwriteConfirm/OverwriteConfirmState.ts`, `excalidraw/data/library.ts`, `excalidraw/editor-jotai.ts`, `excalidraw/index.tsx`, `excalidraw/types.ts`.

**Containment and page ownership.** `excalidraw/actions/actionToggleMinimap.tsx`, `excalidraw/components/LibraryUnit.tsx`, `excalidraw/actions/actionClipboard.tsx`, `element/src/renderElement.ts`, `excalidraw/actions/actionExport.tsx`, `excalidraw/clipboard.ts`, `excalidraw/components/App.tsx`, `excalidraw/components/LibraryMenuHeaderContent.tsx`, `excalidraw/components/Modal.css`, `excalidraw/components/Modal.tsx`, `excalidraw/components/PropertiesPopover.tsx`, `excalidraw/components/TopPicksDnD/TopPicksContextMenu.tsx`, `excalidraw/components/TopPicksDnD/TopPicksDnD.css`, `excalidraw/components/TopPicksDnD/topPicksDnD.tsx`, `excalidraw/components/hyperlink/Hyperlink.tsx`, `excalidraw/data/filesystem.ts`, `excalidraw/data/json.ts`, `excalidraw/hooks/useCreatePortalContainer.ts`, `excalidraw/i18n.ts`, `excalidraw/wysiwyg/textWysiwyg.tsx`.

**Control names, tooltips and keyboard hints.** `excalidraw/actions/actionLink.tsx`, `excalidraw/actions/actionProperties.tsx`, `excalidraw/actions/actionZindex.tsx`, `excalidraw/components/Actions.css`, `excalidraw/components/Actions.tsx`, `excalidraw/components/ButtonIconCycle.tsx`, `excalidraw/components/ColorPicker/ColorPicker.tsx`, `excalidraw/components/ColorPicker/ColorInput.tsx`, `excalidraw/components/ColorPicker/CustomColorList.tsx`, `excalidraw/components/ColorPicker/ShadeList.tsx`, `excalidraw/components/ColorPicker/TopPicks.tsx`, `excalidraw/components/ColorPicker/colorPickerUtils.ts`, `excalidraw/components/Dialog.tsx`, `excalidraw/components/EyeDropper.css`, `excalidraw/components/IconButton.tsx`, `excalidraw/components/MobileToolbar.tsx`, `excalidraw/components/RadioButton.tsx`, `excalidraw/components/RadioSelection.tsx`, `excalidraw/components/Range.tsx`, `excalidraw/components/Sidebar/SidebarTrigger.tsx`, `excalidraw/components/Stats/DragInput.tsx`, `excalidraw/components/ToolIcon.css`, `excalidraw/components/ToolPopover.tsx`, `excalidraw/components/Tools.tsx`, `excalidraw/components/Tooltip.css`, `excalidraw/components/Tooltip.tsx`, `excalidraw/components/main-menu/MainMenu.tsx`, `excalidraw/css/styles.css`, `excalidraw/hooks/useControlTooltips.ts`, `excalidraw/locales/en.json`.

**Removed instructional and search UI; shortcuts help.** `excalidraw/actions/actionToggleShowHints.tsx`, `excalidraw/appState.ts`, `excalidraw/actions/actionToggleSearchMenu.ts`, `excalidraw/actions/index.ts`, `excalidraw/actions/shortcuts.ts`, `excalidraw/actions/types.ts`, `excalidraw/components/CommandPalette/CommandPalette.tsx`, `excalidraw/components/DefaultSidebar.tsx`, `excalidraw/components/HelpDialog.css`, `excalidraw/components/HelpDialog.tsx`, `excalidraw/components/HintViewer.css`, `excalidraw/components/HintViewer.tsx`, `excalidraw/components/LayerUI.tsx`, `excalidraw/components/Toolbar.css`, `excalidraw/components/Toolbar.tsx`, `excalidraw/components/main-menu/DefaultItems.tsx`.

**Scoped Radix imports and menu labels.** `excalidraw/components/FontPicker/FontPicker.tsx`, `excalidraw/components/FontPicker/FontPickerTrigger.tsx`, `excalidraw/components/IconPicker.tsx`, `excalidraw/components/UserList.tsx`, `excalidraw/components/dropdownMenu/DropdownMenu.tsx`, `excalidraw/components/dropdownMenu/DropdownMenuContent.tsx`, `excalidraw/components/dropdownMenu/DropdownMenuItem.tsx`, `excalidraw/components/dropdownMenu/DropdownMenuItemLink.tsx`, `excalidraw/components/dropdownMenu/DropdownMenuSub.tsx`, `excalidraw/components/dropdownMenu/DropdownMenuSubContent.tsx`, `excalidraw/components/dropdownMenu/DropdownMenuSubTrigger.tsx`, `excalidraw/components/dropdownMenu/DropdownMenuTrigger.tsx`.

**Local Radix source and root-owned guards/portals.** `excalidraw/radix/LICENSE`, `excalidraw/radix/context-menu.d.ts`, `excalidraw/radix/context-menu.js`, `excalidraw/radix/dropdown-menu.d.ts`, `excalidraw/radix/dropdown-menu.js`, `excalidraw/radix/focus-guards.ts`, `excalidraw/radix/index.ts`, `excalidraw/radix/menu.d.ts`, `excalidraw/radix/menu.js`, `excalidraw/radix/popover.d.ts`, `excalidraw/radix/popover.js`, `excalidraw/radix/portal.tsx`.

### Tests and what to look at

`test/editor-ui.test.tsx` exercises the real editor's complete tooltip text on hover and focus, radio-label hover, sibling tooltip ownership during teardown (visible and pending), the focusable eyedropper, absence of obsolete toolbar-hints controls, dialog and textarea containment, untouched page language/direction/styles, independent confirmation dialogs, absence of menu and color-picker body attachments (including Radix guards), plain control names and arrowhead/opacity names, shortcut-help contents, Library without find-on-board, and the file input's owner and cleanup. `test/editor-clipboard.test.tsx` covers Cut failure, fallback ownership and waiting for a pending write; `test/top-picks-dnd.test.tsx` covers drop, pointer cancel and Escape with an offset, scaled editor. These exercise browser-service boundaries in jsdom, not native clipboard permissions or animation pixels.

The tests can't see everything. In a running Matter, look at hover and Tab focus in light/dark themes and narrow/wide windows; tooltips near board edges at different density and zoom; two boards with independent menus/dialogs; typing including mixed RTL/LTR; selected shape/text/arrow/multiple-item controls; palette and font dragging; Library; image/library import, cancel and clipboard permissions; and the Keyboard shortcuts dialog with no external links, toolbar letters, hint line or find-on-board entry.
