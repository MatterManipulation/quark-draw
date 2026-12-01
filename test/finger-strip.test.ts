// The narrow toolbar's strip as the editor's own CSS lays it out in Electron:
// how much room each editor width gives the tools under a finger, the room
// `test/finger.test.tsx` counts the toolbar's targets in.
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";

/** The bottom bar as the editor draws it on a phone, the strip in its Island. */
const BAR = `<div class="excalidraw excalidraw--mobile" id="editor" style="position:relative;height:700px"><div class="App-bottom-bar"><div class="Island App-toolbar"><div class="mobile-toolbar"></div></div></div></div>`;

/** The strip's width in an editor `width` px wide, each laid out under a finger. */
function stripWidths(widths: readonly number[]): number[] {
  const folder = mkdtempSync(join(tmpdir(), "draw-finger-strip-"));
  try {
    const css = [
      "../editor/excalidraw/css/styles.css",
      "../editor/excalidraw/components/Island.css",
      "../editor/excalidraw/components/MobileToolbar.css",
    ]
      .map((file) => readFileSync(new URL(file, import.meta.url), "utf8"))
      .join("\n");
    const html = `<style>*{box-sizing:border-box}body{margin:0}${css}</style>${BAR}`;
    const measure = `(() => ${JSON.stringify(widths)}.map((width) => {
      document.getElementById("editor").style.width = width + "px";
      return document.querySelector(".mobile-toolbar").getBoundingClientRect().width;
    }))()`;
    const main = join(folder, "strip.cjs");
    writeFileSync(
      main,
      `const {app,BrowserWindow}=require('electron');
app.setPath('userData',${JSON.stringify(join(folder, "home"))});
// A run that stalls ends, failed, rather than holding the suite.
setTimeout(()=>app.exit(2),60000).unref();
app.whenReady().then(async()=>{try{
const win=new BrowserWindow({show:false,width:600,height:800,webPreferences:{backgroundThrottling:false}});
await win.loadURL('data:text/html,'+encodeURIComponent(${JSON.stringify(html)}));
win.webContents.debugger.attach('1.3');
await win.webContents.debugger.sendCommand('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:5});
require('node:fs').writeFileSync(${JSON.stringify(join(folder, "widths.json"))},JSON.stringify(await win.webContents.executeJavaScript(${JSON.stringify(measure)})));
}catch(error){console.error(error);process.exitCode=1;}finally{app.quit();}});`,
    );
    const { ELECTRON_RUN_AS_NODE: _node, ...env } = process.env;
    const electron = [process.execPath, "--no-sandbox", "--disable-gpu", main];
    const ran =
      process.platform === "linux"
        ? spawnSync("xvfb-run", ["-a", "-s", "-screen 0 800x900x24 -noreset", ...electron], {
            env,
            encoding: "utf8",
          })
        : spawnSync(process.execPath, electron.slice(1), { env, encoding: "utf8" });
    expect(ran.status, ran.stderr).toBe(0);
    return JSON.parse(readFileSync(join(folder, "widths.json"), "utf8")) as number[];
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

test("a 320, 360 and 412 px editor give the strip 284, 324 and 376 px", () => {
  expect(stripWidths([320, 360, 412])).toEqual([284, 324, 376]);
});
