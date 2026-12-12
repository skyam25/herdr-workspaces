// Tabbed in-Herdr file viewer pane for images, Markdown, PDFs, Office docs and text/code.
// Reused per tab by Cmd-click (link.js), `hws view` (CLI inbox) and Outputs.

import { View, div, image, svg } from "gpui-kit";
import { Editor, EditorState, ScrollHandle, TextView, h_flex, v_flex } from "gpui-base";
import {
  checking,
  exec,
  focused,
  nextCommand,
  notify,
  panes,
  pickFiles,
  props,
  readTextFile,
  run,
  setShared,
  settings,
  shared,
  spaces,
  terminals,
  theme,
  watchFolder,
  writeTextFile,
} from "herdr";
import {
  SHARED_TABS,
  closeTab,
  fileName,
  formatBadge,
  formatBytes,
  kindOf,
  langOf,
  mergeTabs,
  tabName,
  lineRange,
  stepTab,
} from "./files.js";
import {
  copyImageFile,
  dataDir,
  inboxFile,
  openExternally,
  openPageSurface,
  panesFile,
  prepareDocPreview,
  prepareDocText,
  prepareImage,
  prepareText,
  revealInFinder,
} from "./open.js";

const TAB_BAR_H = 34;
const META_BAR_H = 30;
const PATH_BAR_H = 26;
const FOOTER_H = 26;
const MARGIN = 20;
const STEP = 1.25;
const MAX_SCALE = 8;
// Each text preview can hold 400,000 characters in the shared mod engine.
const CACHE_FILES = 6;

const readJson = async (path) => {
  const raw = await readTextFile(path).catch(() => null);
  if (!raw) return null;
  try { return JSON.parse(raw); } catch { return null; }
};

export default class FileViewer extends View {
  init(_props, cx) {
    const initial = props() ?? {};
    this.tabId = initial.tab ?? this.myTab() ?? focused()?.tab ?? "default";
    this.tabs = [];
    this.active = null;
    this.lastSharedSeq = 0;
    this.lastInboxSeq = 0;
    this.showPath = false;
    this.mdSource = false;
    this.positions = new Map();
    this.strip = ScrollHandle.new();
    this.copied = null;
    this.stageSize = { width: 720, height: 520 };
    this.content = new Map();
    this.loadingPath = null;
    this.editor = null;
    this.editorPath = null;
    this.editorText = null;
    this.resetZoom();

    this.handle = cx.focus_handle();

    // Seed from initial props or the shared map for this tab.
    const fromShared = this.sharedEntry();
    const initialFiles = Array.isArray(initial.files) ? initial.files : initial.file ? [initial.file] : [];
    if (initialFiles.length > 0) {
      const merged = mergeTabs([], initialFiles, initial.active, initial.line, initial.terminal);
      this.tabs = merged.tabs;
      this.active = merged.active;
      if (fromShared?.seq) this.lastSharedSeq = fromShared.seq;
    } else if (!initial.pick && fromShared?.tabs?.length) {
      this.tabs = fromShared.tabs;
      this.active = fromShared.active ?? fromShared.tabs.at(-1)?.path ?? null;
      this.lastSharedSeq = fromShared.seq ?? 0;
    }

    this.restorePosition(true);
    if (checking()) return;

    cx.timer.after(0, () => this.handle.focus());
    this.syncShared(false);
    this.registerPane(cx);
    this.startWatch(cx);
    this.listenCommands(cx);

    if (this.active) this.loadActive(cx);
    else if (initial.pick) this.pickMore(cx);
  }

  async close() {
    this.closed = true;
    this.content.clear();
    this.editor?.release();
    this.editor = null;
    this.strip.release();
    this.watchPending?.cancel();
    if (checking()) return;
    const paneId = this.myPaneId();
    if (!paneId) return;
    const all = shared(SHARED_TABS);
    // Keep persisted tabs on a reload or quit while the layout still has a viewer.
    if (all?.[this.tabId]?.seq === this.lastSharedSeq && !panes().some((p) => p.tab === this.tabId && p.mod === "hws-view")) {
      const next = { ...all };
      delete next[this.tabId];
      setShared(SHARED_TABS, next);
    }
    try {
      const file = panesFile();
      const raw = await readTextFile(file).catch(() => null);
      if (!raw) return;
      const map = JSON.parse(raw);
      if (!map || typeof map !== "object") return;
      let changed = false;
      for (const [k, v] of Object.entries(map)) {
        if (v === paneId) { delete map[k]; changed = true; }
      }
      if (changed) await writeTextFile(file, JSON.stringify(map), raw).catch(() => {});
    } catch { /* best-effort cleanup */ }
  }

  myPane() {
    const id = props()?.pane;
    if (id) return panes().find((p) => p.pane === id) ?? null;
    return panes().find((p) => p.mod === "hws-view" && p.tab === this.tabId) ?? null;
  }

  myPaneId() {
    return props()?.pane ?? this.myPane()?.pane ?? null;
  }

  myTab() {
    return this.myPane()?.tab ?? null;
  }

  sharedEntry() {
    const all = shared(SHARED_TABS);
    if (!all || typeof all !== "object" || Array.isArray(all)) return null;
    return all[this.tabId] ?? null;
  }

  // Keeps shared("hws-view.tabs")[tabId] aligned so Cmd-clicks merge into our live tabs.
  syncShared(bump = false) {
    if (checking()) return;
    const all = shared(SHARED_TABS);
    const map = all && typeof all === "object" && !Array.isArray(all) ? all : {};
    const seq = bump ? Date.now() : this.lastSharedSeq || Date.now();
    this.lastSharedSeq = seq;
    setShared(SHARED_TABS, { ...map, [this.tabId]: { tabs: this.tabs, active: this.active, seq } });
  }

  registerPane(cx) {
    cx.spawn(async (cx) => {
      // Wait a tick for Herdr to populate our pane id if newly split.
      await cx.sleep(30);
      const paneId = this.myPaneId();
      const tab = this.myTab() ?? this.tabId;
      if (!paneId) return;
      this.tabId = tab;
      await this.readInbox(cx);
      await exec("mkdir", ["-p", dataDir()]).catch(() => {});
      const file = panesFile();
      const raw = await readTextFile(file).catch(() => null);
      let map = {};
      if (raw) { try { map = JSON.parse(raw) || {}; } catch { map = {}; } }
      if (map[tab] === paneId) return;
      map[tab] = paneId;
      await writeTextFile(file, JSON.stringify(map), raw).catch(() => {});
    });
  }

  startWatch(cx) {
    cx.spawn(async (cx) => {
      await exec("mkdir", ["-p", dataDir()]).catch(() => {});
      await this.readInbox(cx);
      try {
        while (!this.closed) {
          this.watchPending = watchFolder(dataDir());
          const changed = await this.watchPending;
          if (this.closed) break;
          if (!changed.length) await cx.sleep(1000);
          await this.readInbox(cx);
        }
      } catch { /* watch ended on close */ }
    });
  }

  listenCommands(cx) {
    cx.spawn(async (cx) => {
      for (;;) {
        const cmd = await nextCommand();
        if (cmd === "focus") {
          this.handle.focus();
          cx.notify();
        } else if (cmd === "sync") {
          await this.readInbox(cx);
        } else if (cmd === "pick") {
          this.pickMore(cx);
        }
      }
    });
  }

  async readInbox(cx) {
    const data = await readJson(inboxFile(this.tabId));
    // An inbox can outlive its pane, even when the tab stays open.
    if (this.closed || !data?.pane || data.pane !== this.myPaneId() || data.tab !== this.tabId) return;
    if (!data.seq || data.seq <= this.lastInboxSeq) return;
    this.lastInboxSeq = data.seq;
    const files = Array.isArray(data.files) ? data.files : [];
    if (files.length === 0) return;
    this.addFiles(files, data.active, data.line, cx, data.terminal);
  }

  // Pulls updates published by link.js into shared state during render.
  pullShared(cx) {
    const entry = this.sharedEntry();
    if (!entry || !entry.seq || entry.seq <= this.lastSharedSeq) return;
    this.lastSharedSeq = entry.seq;
    if (!entry.tabs?.length) return;
    const merged = mergeTabs(entry.tabs, [], entry.active);
    this.activate(merged, true);
    this.loadActive(cx, true);
  }

  addFiles(paths, active, line, cx, terminal = null) {
    const merged = mergeTabs(this.tabs, paths, active, line, terminal);
    for (const path of paths) this.content.delete(path);
    this.activate(merged, true);
    this.syncShared(false);
    this.loadActive(cx, true);
    cx.notify();
  }

  selectTab(path, cx) {
    if (!path || path === this.active) return;
    this.activate({ tabs: this.tabs, active: path });
    this.syncShared(false);
    this.loadActive(cx);
    cx.notify();
  }

  removeTab(path, cx) {
    this.content.delete(path);
    const next = closeTab(this.tabs, this.active, path);
    this.activate(next);
    this.positions.delete(path);
    this.syncShared(false);
    if (this.tabs.length === 0) {
      this.closePane();
      return;
    }
    this.loadActive(cx);
    cx.notify();
  }

  activate({ tabs, active }, reopening = false) {
    if (this.active) {
      const { fit, scale, ox, oy, mdSource } = this;
      this.positions.set(this.active, { fit, scale, ox, oy, mdSource });
    }
    this.tabs = tabs;
    this.active = active;
    this.restorePosition(reopening);
  }

  restorePosition(reopening) {
    this.resetZoom();
    this.mdSource = false;
    Object.assign(this, this.positions.get(this.active));
    if (reopening && this.activeTabEntry()?.line && kindOf(this.active) === "markdown") this.mdSource = true;
    const index = this.tabs.findIndex((tab) => tab.path === this.active);
    if (index >= 0) this.strip.scroll_to_item(index);
  }

  closePane() {
    const pane = this.myPaneId();
    if (pane) run("pane.close", { pane });
    else run("pane.close");
  }

  // ---- file loading ----------------------------------------------------------------------

  loadActive(cx, force = false) {
    const path = this.active;
    if (!path) return;
    const request = this.request = {};
    if (!force && this.content.has(path)) {
      const cached = this.content.get(path);
      this.content.delete(path);
      this.content.set(path, cached);
      this.loadingPath = null;
      this.syncEditor();
      return;
    }
    this.loadingPath = path;
    const kind = kindOf(path);
    cx.spawn(async (cx) => {
      let loaded;
      try {
        if (kind === "image") loaded = await prepareImage(path);
        else if (kind === "doc-preview") loaded = await prepareDocPreview(path);
        else if (kind === "doc-text") loaded = await prepareDocText(path);
        else loaded = await prepareText(path);
      } catch (e) {
        loaded = { kind: "error", message: String(e?.message ?? e) };
      }
      if (this.closed || request !== this.request || this.active !== path) return;
      this.content.delete(path);
      this.content.set(path, loaded);
      if (this.content.size > CACHE_FILES) this.content.delete(this.content.keys().next().value);
      if (this.loadingPath === path) this.loadingPath = null;
      if (this.active === path) this.syncEditor();
      cx.notify();
    });
  }

  syncEditor() {
    const path = this.active;
    const data = path ? this.content.get(path) : null;
    const kind = path ? kindOf(path) : null;
    const wantsEditor = data?.kind === "text" && (kind !== "markdown" || this.mdSource);
    const line = this.activeTabEntry()?.line ?? null;
    if (wantsEditor && path === this.editorPath && data.text === this.editorText && line === this.editorLine) {
      const range = lineRange(data.text, line);
      if (range) this.editor.set_selected_range(range);
      return;
    }
    this.editor?.release();
    this.editor = null;
    this.editorPath = null;
    this.editorText = null;
    if (!wantsEditor) return;
    const t = theme();
    this.editor = EditorState.new({
      language: data.extracted ? "txt" : langOf(path),
      readonly: true,
      value: data.text,
      syntax: {
        keyword: t.ansi5,
        string: t.ansi2,
        comment: t.dim,
        function: t.ansi4,
        type: t.ansi3,
        number: t.ansi1,
        constant: t.ansi6,
      },
    });
    this.editorPath = path;
    this.editorText = data.text;
    this.editorLine = line;
    const range = lineRange(data.text, line);
    if (range) this.editor.set_selected_range(range);
  }

  // ---- actions ---------------------------------------------------------------------------

  activeData() {
    return this.active ? this.content.get(this.active) ?? null : null;
  }

  activeTabEntry() {
    return this.tabs.find((t) => t.path === this.active) ?? null;
  }

  // Only the terminal that opened this file can receive its review.
  reviewOwner() {
    const terminal = this.activeTabEntry()?.terminal;
    if (!terminal) return {};
    const info = terminals().find((t) => t.address === terminal);
    if (info && (info.state !== "live" || info.exit_code != null)) return {};
    const chat = info?.labels?.["herdr.chat"];
    const present = panes().some((p) => p.tab === this.tabId &&
      (p.terminal === terminal || (chat && p.pane === chat) || (info?.parent && p.terminal === info.parent)));
    if (!present) return {};
    const space = spaces().find((s) => s.tabs.some((x) => x.id === this.tabId))?.id ?? null;
    return { terminal, space };
  }

  pickMore(cx) {
    cx.spawn(async (cx) => {
      const picked = await pickFiles({ prompt: "Open in Viewer", multiple: true }).catch(() => null);
      if (!picked?.length) return;
      const htmls = picked.filter((p) => kindOf(p) === "html");
      const rest = picked.filter((p) => kindOf(p) !== "html");
      for (const file of htmls) {
        openPageSurface(file).catch((e) => {
          notify({ title: `Couldn't open ${fileName(file)}`, body: String(e?.message ?? e), level: "error" });
        });
      }
      if (rest.length > 0) this.addFiles(rest, rest.at(-1), null, cx);
    });
  }

  reviewActive(cx) {
    if (!this.active) return;
    const path = this.active;
    const owner = this.reviewOwner();
    cx.spawn(async () => {
      try {
        await openPageSurface(path, owner);
      } catch (e) {
        notify({ title: `Couldn't review ${fileName(path)}`, body: String(e?.message ?? e), level: "error" });
      }
    });
  }

  copyPath(cx) {
    if (!this.active) return;
    cx.write_to_clipboard(this.active);
    this.flashCopied("path", cx);
    notify({ title: "Copied path", body: fileName(this.active), timeout: 1800 });
  }

  copyImage(cx) {
    if (!this.active) return;
    const p = this.active;
    cx.spawn(async (cx) => {
      const r = await copyImageFile(p).catch(() => ({ code: 1 }));
      if (r?.code && r.code !== 0) {
        notify({ title: "Couldn't copy image", level: "error" });
        return;
      }
      this.flashCopied("image", cx);
      notify({ title: "Copied image", body: fileName(p), timeout: 1800 });
    });
  }

  flashCopied(what, cx) {
    this.copied = what;
    cx.notify();
    cx.timer.after(1400, (cx) => {
      if (this.copied === what) { this.copied = null; cx.notify(); }
    });
  }

  // ---- image zoom & pan ------------------------------------------------------------------

  resetZoom() {
    this.fit = true;
    this.scale = 1;
    this.ox = 0;
    this.oy = 0;
    this.press = null;
    this.dragging = false;
  }

  fitScale(img) {
    const w = Math.max(80, this.stageSize.width - MARGIN * 2);
    const h = Math.max(80, this.stageSize.height - MARGIN * 2);
    return Math.min(1, w / img.w, h / img.h);
  }

  shownScale(img) {
    return this.fit ? this.fitScale(img) : this.scale;
  }

  minScale(img) {
    return Math.min(this.fitScale(img), 1) / 4;
  }

  imageRect(img) {
    const k = this.shownScale(img);
    const w = img.w * k;
    const h = img.h * k;
    return { w, h, left: this.stageSize.width / 2 + this.ox - w / 2, top: this.stageSize.height / 2 + this.oy - h / 2 };
  }

  clamp(img) {
    const k = this.shownScale(img);
    const lx = Math.max(0, (img.w * k - this.stageSize.width) / 2);
    const ly = Math.max(0, (img.h * k - this.stageSize.height) / 2);
    this.ox = Math.max(-lx, Math.min(lx, this.ox));
    this.oy = Math.max(-ly, Math.min(ly, this.oy));
  }

  canPan(img) {
    const k = this.shownScale(img);
    return img.w * k > this.stageSize.width + 0.5 || img.h * k > this.stageSize.height + 0.5;
  }

  zoomTo(img, to, at) {
    const from = this.shownScale(img);
    const next = Math.max(this.minScale(img), Math.min(MAX_SCALE, to));
    const px = (at?.x ?? this.stageSize.width / 2) - this.stageSize.width / 2;
    const py = (at?.y ?? this.stageSize.height / 2) - this.stageSize.height / 2;
    this.ox = px - (px - this.ox) * (next / from);
    this.oy = py - (py - this.oy) * (next / from);
    this.fit = false;
    this.scale = next;
    this.clamp(img);
  }

  toggleActual(img, at) {
    if (this.fit && Math.abs(this.fitScale(img) - 1) > 0.001) this.zoomTo(img, 1, at);
    else this.resetZoom();
  }

  // ---- keyboard & pointer ----------------------------------------------------------------

  onKey(e, cx) {
    const k = e.key;
    const mod = e.modifiers?.control || e.modifiers?.platform;
    const data = this.activeData();
    const isImg = data?.kind === "image";

    if (k === "escape") { this.closePane(); cx.stop_propagation(); return; }
    if (!mod && !e.modifiers?.shift && k === "left" && this.tabs.length > 1) { this.selectTab(stepTab(this.tabs, this.active, -1), cx); cx.stop_propagation(); return; }
    if (!mod && !e.modifiers?.shift && k === "right" && this.tabs.length > 1) { this.selectTab(stepTab(this.tabs, this.active, 1), cx); cx.stop_propagation(); return; }
    if (k === "c" && mod && isImg && !data.preview) { this.copyImage(cx); cx.stop_propagation(); return; }
    if (k === "c" && !mod) { this.copyPath(cx); cx.stop_propagation(); return; }
    if (k === "p" && !mod) { this.showPath = !this.showPath; cx.stop_propagation(); cx.notify(); return; }
    if (k === "o" && !mod && this.active) { openExternally(this.active); cx.stop_propagation(); return; }
    if (k === "r" && !mod && this.active) { revealInFinder(this.active); cx.stop_propagation(); return; }
    if (k === "x" && !mod && this.active) { this.removeTab(this.active, cx); cx.stop_propagation(); return; }
    if (isImg) {
      if (k === "=" || k === "+") this.zoomTo(data, this.shownScale(data) * STEP);
      else if (k === "-") this.zoomTo(data, this.shownScale(data) / STEP);
      else if (k === "0") this.resetZoom();
      else if (k === "1") this.zoomTo(data, 1);
      else return;
      cx.stop_propagation();
      cx.notify();
    }
  }

  onStageDown(img, e, cx) {
    const at = e.local_position;
    if (!at) return;
    if (e.click_count === 2) {
      this.press = null;
      this.toggleActual(img, at);
      cx.notify();
      return;
    }
    this.press = { x: e.position.x, y: e.position.y, ox: this.ox, oy: this.oy };
    if (this.canPan(img)) { this.dragging = true; cx.notify(); }
  }

  onStageMove(img, e, cx) {
    if (!this.press || !this.dragging) return;
    this.ox = this.press.ox + (e.position.x - this.press.x);
    this.oy = this.press.oy + (e.position.y - this.press.y);
    this.clamp(img);
    cx.notify();
  }

  onStageUp(cx) {
    this.press = null;
    if (this.dragging) { this.dragging = false; cx.notify(); }
  }

  onStageWheel(img, e, cx) {
    const at = e.local_position;
    const lines = e.delta_lines && (e.delta_lines.x || e.delta_lines.y);
    const zoomKey = e.modifiers?.control || e.modifiers?.platform;
    if (zoomKey || lines) {
      const dy = lines ? e.delta_lines.y * 40 : e.delta.y;
      if (!dy) return;
      this.zoomTo(img, this.shownScale(img) * Math.exp(Math.max(-1, Math.min(1, dy * 0.004))), at);
    } else if (this.canPan(img)) {
      this.ox += e.delta.x;
      this.oy += e.delta.y;
      this.clamp(img);
    } else return;
    cx.stop_propagation();
    cx.notify();
  }

  // ---- rendering -------------------------------------------------------------------------

  iconBtn(id, icon, tooltip, onClick, t) {
    return div()
      .id(id)
      .size(24)
      .flex_none()
      .flex()
      .items_center()
      .justify_center()
      .rounded(5)
      .cursor_pointer()
      .text_color(t.muted)
      .tooltip(tooltip)
      .hover((s) => s.bg(t.hover).text_color(t.foreground))
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => { cx.stop_propagation(); onClick(cx); cx.notify(); })
      .child(svg(`mods/hws-view/${icon}.svg`).size(14));
  }

  pillBtn(id, label, onClick, t, active = false) {
    return div()
      .id(id)
      .h(22)
      .px(8)
      .flex_none()
      .flex()
      .items_center()
      .rounded(5)
      .cursor_pointer()
      .text_size(11)
      .when(active, (el) => el.bg(t.selected).text_color(t.foreground))
      .when(!active, (el) => el.text_color(t.muted).hover((s) => s.bg(t.hover).text_color(t.foreground)))
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => { cx.stop_propagation(); onClick(cx); cx.notify(); })
      .child(label);
  }

  tabBar(t) {
    return h_flex()
      .id("view-tabs")
      .w_full()
      .h(TAB_BAR_H)
      .flex_none()
      .px(8)
      .gap(4)
      .items_center()
      .bg(t.surface)
      .border_b(1)
      .border_color(t.border)
      .child(
        h_flex()
          .id("view-tab-strip")
          .flex_1()
          .min_w(0)
          .gap(4)
          .items_center()
          .overflow_x_scroll()
          .track_scroll(this.strip)
          .children(
            this.tabs.map((tab, index) => {
              const isActive = tab.path === this.active;
              return h_flex()
                .id(`view-tab-${index}`)
                .h(24)
                .pl(8)
                .pr(4)
                .gap(6)
                .flex_none()
                .items_center()
                .rounded(5)
                .cursor_pointer()
                .text_size(12)
                .tooltip(tab.path)
                .when(isActive, (el) => el.on_size_change(() => this.strip.scroll_to_item(index)))
                .when(isActive, (el) => el.bg(t.accent).text_color(t.accent_foreground).font_medium())
                .when(!isActive, (el) => el.bg(t.raised).text_color(t.muted).hover((s) => s.bg(t.hover).text_color(t.foreground)))
                .on_click((_e, cx) => this.selectTab(tab.path, cx))
                .child(div().whitespace_nowrap().child(tabName(tab.path, this.tabs)))
                .child(
                  div()
                    .id(`view-tab-close-${index}`)
                    .size(16)
                    .flex()
                    .items_center()
                    .justify_center()
                    .rounded(3)
                    .cursor_pointer()
                    .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
                    .on_click((_e, cx) => { cx.stop_propagation(); this.removeTab(tab.path, cx); })
                    .child("×"),
                );
            }),
          ),
      )
      .child(this.iconBtn("view-add", "plus", "Open files…", (cx) => this.pickMore(cx), t));
  }

  metaText(data) {
    if (!this.active) return "No file open";
    const parts = [formatBadge(this.active)];
    if (data?.kind === "image") {
      if (data.preview) parts.push("Quick Look");
      else if (!data.svg) parts.push(`${data.w} × ${data.h}`);
    } else if (data?.kind === "text") {
      parts.push(`${data.lines} ${data.lines === 1 ? "line" : "lines"}`);
      if (data.extracted) parts.push("extracted text");
    }
    if (data?.bytes) parts.push(formatBytes(data.bytes));
    const line = this.activeTabEntry()?.line;
    if (line) parts.push(`:${line}`);
    return parts.join(" · ");
  }

  metaBar(data, t) {
    const isImg = data?.kind === "image";
    const isMd = Boolean(this.active) && kindOf(this.active) === "markdown";
    const isHtml = Boolean(this.active) && kindOf(this.active) === "html";
    const pct = isImg ? `${Math.round(this.shownScale(data) * 100)}%` : "";

    return h_flex()
      .id("view-meta")
      .w_full()
      .h(META_BAR_H)
      .flex_none()
      .px(10)
      .gap(4)
      .items_center()
      .bg(t.background)
      .border_b(1)
      .border_color(t.border)
      .child(div().flex_1().min_w(0).truncate().text_size(11.5).text_color(t.muted).child(this.metaText(data)))
      .when(isImg, (el) => el
        .child(this.iconBtn("view-zoom-out", "zoom-out", "Zoom out (-)", () => this.zoomTo(data, this.shownScale(data) / STEP), t))
        .child(this.pillBtn("view-zoom-pct", pct, () => this.toggleActual(data), t))
        .child(this.iconBtn("view-zoom-in", "zoom-in", "Zoom in (+)", () => this.zoomTo(data, this.shownScale(data) * STEP), t)))
      .when(isMd && data?.kind === "text", (el) => el
        .child(this.pillBtn("view-md-mode", this.mdSource ? "Preview" : "Source", () => { this.mdSource = !this.mdSource; this.syncEditor(); }, t, this.mdSource)))
      .when(isMd || isHtml, (el) => el
        .child(this.pillBtn("view-review", "Review", (cx) => this.reviewActive(cx), t)))
      .when(Boolean(this.active), (el) => el
        .child(this.iconBtn("view-copy", this.copied === "path" ? "check" : "copy", "Copy path (c)", (cx) => this.copyPath(cx), t))
        .child(this.iconBtn("view-open", "external-link", "Open in default app (o)", () => openExternally(this.active), t))
        .child(this.iconBtn("view-reveal", "folder-open", "Show in Finder (r)", () => revealInFinder(this.active), t)));
  }

  pathBar(t) {
    return h_flex()
      .id("view-path")
      .w_full()
      .h(PATH_BAR_H)
      .flex_none()
      .px(10)
      .items_center()
      .bg(t.surface)
      .border_b(1)
      .border_color(t.border)
      .cursor_pointer()
      .on_click((_e, cx) => this.copyPath(cx))
      .child(div().flex_1().min_w(0).truncate().text_size(11).text_color(t.muted).font_family(settings()?.font_family ?? "JetBrains Mono").child(this.active ?? ""));
  }

  imageStage(data, t) {
    if (!this.fit) this.clamp(data);
    const r = this.imageRect(data);
    const grab = this.canPan(data);
    return div()
      .id("view-stage")
      .relative()
      .w_full()
      .flex_1()
      .min_h(0)
      .overflow_hidden()
      .bg(t.background)
      .on_size_change((size, cx) => {
        if (size.width > 0 && size.height > 0 && (size.width !== this.stageSize.width || size.height !== this.stageSize.height)) {
          this.stageSize = size;
          this.clamp(data);
          cx.notify();
        }
      })
      .when(grab, (el) => (this.dragging ? el.cursor_grabbing() : el.cursor_grab()))
      .on_mouse_down("left", (e, cx) => this.onStageDown(data, e, cx))
      .on_mouse_move((e, cx) => this.onStageMove(data, e, cx))
      .on_mouse_up("left", (_e, cx) => this.onStageUp(cx))
      .on_scroll_wheel((e, cx) => this.onStageWheel(data, e, cx))
      .child(
        div()
          .absolute()
          .left(Math.round(r.left))
          .top(Math.round(r.top))
          .w(Math.round(r.w))
          .h(Math.round(r.h))
          .rounded(this.fit ? 4 : 0)
          .overflow_hidden()
          .child(image(data.rel).size_full()),
      );
  }

  body(data, t) {
    if (!this.active) {
      return v_flex()
        .id("view-empty")
        .flex_1()
        .min_h(0)
        .items_center()
        .justify_center()
        .gap(10)
        .p(20)
        .child(div().text_size(13).text_color(t.muted).child("No file open"))
        .child(this.pillBtn("view-pick-empty", "Open files…", (cx) => this.pickMore(cx), t, true));
    }
    if (!data || this.loadingPath === this.active) {
      return v_flex().id("view-loading").flex_1().min_h(0).items_center().justify_center()
        .child(div().text_size(12.5).text_color(t.dim).child(`Loading ${fileName(this.active)}…`));
    }
    if (data.kind === "image") return this.imageStage(data, t);
    if (data.kind === "text") {
      if (kindOf(this.active) === "markdown" && !this.mdSource) {
        return div()
          .id("view-md")
          .flex_1()
          .min_h(0)
          .p(16)
          .overflow_y_scrollbar()
          .text_size(13.5)
          .text_color(t.foreground)
          .child(TextView.markdown(`view-md-doc-${this.active}`, data.text || " ").selectable(true));
      }
      if (this.editor) {
        const s = settings();
        return Editor.new(this.editor)
          .font_family(s?.font_family ?? "JetBrains Mono")
          .text_size(s?.font_size ?? 13)
          .flex_1()
          .min_h(0);
      }
    }
    return v_flex()
      .id("view-fallback")
      .flex_1()
      .min_h(0)
      .items_center()
      .justify_center()
      .gap(10)
      .p(24)
      .child(div().text_size(14).font_medium().text_color(t.foreground).child(fileName(this.active)))
      .child(div().text_size(12).text_color(t.muted).child(data.message ?? data.note ?? "Cannot preview this file"))
      .child(
        h_flex()
          .gap(8)
          .pt(4)
          .child(this.pillBtn("view-fallback-open", "Open in default app", () => openExternally(this.active), t, true))
          .child(this.pillBtn("view-fallback-reveal", "Show in Finder", () => revealInFinder(this.active), t)),
      );
  }

  footer(data, t) {
    const hints = ["x close tab", "esc close Viewer", "c copy path", "p show path", "o open"];
    if (data?.kind === "image") hints.splice(2, 0, "+/-/0 zoom");
    if (this.tabs.length > 1) hints.unshift("←/→ tabs");
    return h_flex()
      .id("view-footer")
      .w_full()
      .h(FOOTER_H)
      .flex_none()
      .px(10)
      .items_center()
      .bg(t.surface)
      .border_t(1)
      .border_color(t.border)
      .child(div().flex_1().min_w(0).truncate().text_size(11).text_color(t.dim).child(hints.join(" · ")));
  }

  render(cx) {
    if (!checking()) this.pullShared(cx);
    const t = theme();
    const data = this.activeData();
    return v_flex()
      .id("hws-view")
      .size_full()
      .min_h(0)
      .overflow_hidden()
      .bg(t.background)
      .text_color(t.foreground)
      .track_focus(this.handle)
      .on_click(() => this.handle.focus())
      .on_key_down((e, cx) => this.onKey(e, cx))
      .child(this.tabBar(t))
      .child(this.metaBar(data, t))
      .when(this.showPath && Boolean(this.active), (el) => el.child(this.pathBar(t)))
      .child(this.body(data, t))
      .child(this.footer(data, t));
  }
}
