// The Workspaces block stays alive when another tab takes the slot's space.
// Only the short request crosses mod boundaries. The private
// host path and its compare-and-swap token never go into Herdr's shared state.
import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { checking, exec, focused, hc, layout, notify, panes, run, setShared, shared, terminals, window, writeTextFile } from "herdr";
import { hws, message } from "./hws.js";

const KEY = "hws.dock";
// Herdr shares this module across copies. Avoid a shared.json write per resize.
let size;
const SLOT = "surface-dock";
const HEADER = 42;

export function dockView(t) {
  const request = shared(KEY);
  return v_flex().id(SLOT).size_full()
    .on_size_change(({ width, height }) => {
      if (checking() || !request) return;
      size = { at: request.at, width, height };
    })
    .child(h_flex().h(HEADER).px(12).items_center().gap(10).text_size(13)
      .child(div().text_color(t.muted).child("Surface"))
      .child(div().flex_1().truncate().child(request?.title ?? ""))
      .child(div().id("undock").cursor_pointer().rounded(6).px(9).py(4).bg(t.selected)
        .hover(s => s.bg(t.hover)).on_click(() => setShared(KEY, null)).child("Undock")))
    .child(v_flex().flex_1().items_center().justify_center().text_color(t.muted)
      .child("Waiting for the surface window…"));
}

export function ownsFocus(request, term, focus, live) {
  if (!focus?.pane || focus.tab !== request.tab || focus.space !== request.space) return false;
  const pane = live.find(p => p.pane === focus.pane && p.tab === focus.tab);
  return pane?.terminal === request.terminal ||
    (pane?.mod === "hws-chat" && term.labels?.["herdr.chat"] === pane.pane);
}

export class SurfaceDock {
  observe(cx) {
    if (checking()) return;
    const request = shared(KEY);
    if (!request && !this.timer) {
      if (this.initialized) return;
      this.initialized = true;
      const slot = layout()?.children?.at(-1);
      if (slot?.id !== SLOT || slot.hidden) return;
    }
    try {
      this.viewport = globalThis.window.viewport_size();
      this.covered = globalThis.window.has_active_dialog?.() || globalThis.window.has_active_sheet?.();
    } catch {
      this.viewport = null;
    }
    if (!this.timer) this.timer = cx.timer.every(150, cx => cx.spawn(() => this.tick()));
  }

  async tick() {
    if (this.busy) return;
    this.busy = true;
    try {
      const request = shared(KEY);
      const tree = layout();
      const slot = tree?.children?.at(-1);
      if (this.request && this.request.at !== request?.at) await this.release();
      if (!request) return;
      const app = window();
      if (slot?.id !== SLOT || tree.type !== "row" || tree.padding || app?.platform !== "macos" ||
          app.titlebar !== "none" || !this.viewport || app.fullscreen)
        throw new Error("Docking needs the windowed macOS hws layout.");
      if (!this.request) {
        if (Math.abs(Date.now() - request.at) > 5000) return setShared(KEY, null);
        this.request = request;
        this.connection = await hws(["surface", "dock", "--id", request.id, "--terminal", request.terminal]);
        this.identity = JSON.parse(this.connection.expected);
        this.checked = Date.now();
      }
      const { host, pid } = this.connection;
      const live = terminals();
      const term = live.find(t => t.address === request.terminal && t.state === "live");
      if (!term || !live.some(t => t.address === host && t.state === "live")) return setShared(KEY, null);
      if (term.foreground?.pid != null && term.foreground.pid !== pid) throw new Error("The original session ended.");
      // hc ls does not always include foreground information.
      if (Date.now() - this.checked >= 2000) {
        const info = await hc(["get", request.terminal, "--json"]);
        if (info.code || JSON.parse(info.stdout)?.foreground?.pid !== pid) throw new Error("The original session ended.");
        this.checked = Date.now();
      }
      if (shared(KEY)?.at !== request.at) return;
      const here = ownsFocus(request, term, focused(), panes());
      if (Boolean(slot.hidden) === here) run(here ? "layout.show" : "layout.hide", { id: SLOT });
      const { width, height } = this.viewport;
      const measured = size?.at === request.at && Math.abs(size.height - height) <= 2;
      if (here && app.visible && !measured) {
        if (Date.now() - (this.waiting ??= Date.now()) > 3000) throw new Error("Could not measure the dock.");
      } else this.waiting = null;
      const shown = here && !slot.hidden && measured && app.visible && !this.covered;
      // Herdr popups and the palette are drawn inside its window. CoreGraphics
      // cannot distinguish them. Check before showing and while Herdr has focus.
      if (!shown) this.inspected = 0;
      else if (!this.inspected || (app.active && Date.now() - this.inspected > 400)) {
        const result = await exec("herdr-app", ["status"], { timeout: 1500 });
        const status = result.code === 0 && JSON.parse(result.stdout);
        if (!Array.isArray(status?.overlays)) throw new Error("Could not check Herdr overlays.");
        this.overlay = status.overlays.length > 0 || status.tab !== request.tab || status.space !== request.space;
        this.inspected = Date.now();
      }
      if (shared(KEY)?.at !== request.at) return;
      const frame = shown && !this.overlay && ownsFocus(request, term, focused(), panes())
        ? { width, height, slot: size.width, header: HEADER } : null;
      const key = JSON.stringify(frame);
      if (key === this.last && Date.now() - this.sent < 1000) return;
      await this.send("dock", frame);
      this.sent = Date.now();
      this.last = key;
    } catch (error) {
      if (!this.request || shared(KEY)?.at === this.request.at) setShared(KEY, null);
      notify({ title: "Surface returned to its window", body: message(error), level: "error" });
      await this.release();
    } finally {
      if (!shared(KEY)) {
        await this.release();
        this.timer?.cancel();
        this.timer = null;
        if (layout()?.children?.at(-1)?.id === SLOT) run("layout.hide", { id: SLOT });
      }
      this.busy = false;
    }
  }

  async send(state, frame) {
    const c = this.connection;
    const text = JSON.stringify({ ...this.identity, state, frame, time: Date.now() });
    await writeTextFile(c.path, text, c.expected);
    c.expected = text;
  }

  async release() {
    if (this.identity) await this.send("release", null).catch(() => {});
    this.request = this.connection = this.identity = this.last = this.inspected = this.waiting = null;
  }
}
