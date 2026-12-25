import { View, div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { appHome, checking, closeOverlay, exec, hc, notify, props, readTextFile, theme, window } from "herdr";
import { destinationLines, preview } from "./destinations.js";
import { linksIn, web, mountedTarget, canOpen, CHECK_MOUNT, resolvePreview } from "./targets.js";

export default class Links extends View {
  init(_props, cx) {
    const p = props() ?? {};
    this.index = 0;
    this.machine = p.machine;
    this.request = 0;
    this.columns = 55;
    this.links = p.target ? [{ raw: p.target, label: p.label }] : linksIn(p.text);
    this.loading = Boolean(p.terminal);
    if (!checking() && (this.loading || p.machine)) cx.spawn(async cx => {
      try {
        if (p.terminal) {
          const r = await hc(["read", p.terminal]);
          if (r.code === 0) this.links = linksIn(r.stdout);
        }
        if (p.machine) {
          const mappings = JSON.parse(await readTextFile(appHome() + "/remote-paths.json") ?? "{}");
          this.map = mappings[p.machine];
        }
      } catch {}
      this.loading = false;
      this.checkPreview(cx);
      cx.notify();
    });
  }

  checkPreview(cx) {
    const request = ++this.request;
    this.remote = null;
    const link = this.machine && preview(this.links[this.index]?.raw);
    this.checkingPort = Boolean(link && !checking());
    if (!this.checkingPort) return;
    cx.spawn(async cx => {
      const result = await resolvePreview(this.machine, link, { hc, exec }).catch(() => null);
      if (request !== this.request) return;
      this.remote = result;
      this.checkingPort = false;
      cx.notify();
    });
  }

  async open(path) {
    try {
      const checked = await exec("python3", ["-I", "-S", "-c", CHECK_MOUNT, this.map.local, path]);
      if (checked.code !== 0 || checked.stdout.trim() !== "ok") throw new Error("Check that the share is mounted and the file exists.");
      const result = await exec(window()?.platform === "macos" ? "/usr/bin/open" : "xdg-open", [path]);
      if (result.code !== 0) throw new Error("The system could not open the file.");
      closeOverlay(props().overlay);
    } catch (e) { notify({ title: "Couldn’t open mounted file", body: String(e.message ?? e), level: "error" }); }
  }

  render() {
    const t = theme(), p = props() ?? {};
    const link = this.links[this.index], n = this.links.length;
    const local = link && mountedTarget(link.raw, p.cwd, this.map);
    const action = (id, title, fn) => h_flex().id("link-" + id).h(30).flex_none().px(9).gap(6).items_center().rounded(6)
      .text_color(t.foreground).cursor_pointer().hover(s => s.bg(t.hover)).child(title)
      .on_click((_e, cx) => fn(cx));
    const copy = text => cx => { cx.write_to_clipboard(text); closeOverlay(p.overlay); };
    const page = by => cx => { this.index = (this.index + by + n) % n; this.checkPreview(cx); cx.notify(); };
    const root = v_flex().size_full().p(8).gap(2).bg(t.surface).text_size(13)
      .on_size_change((size, cx) => {
        const columns = Math.max(12, Math.floor((size.width - 52) / 8));
        if (this.columns !== columns) { this.columns = columns; cx.notify(); }
      })
      .child(h_flex().h(30).flex_none().items_center().gap(4).pl(8)
        .child(div().flex_1().truncate().font_medium().text_color(t.muted).child(p.machine || "Links"))
        .when(n > 1, el => el.child(action("prev", "‹", page(-1)))
          .child(div().text_color(t.muted).child((this.index + 1) + " of " + n)).child(action("next", "›", page(1)))));
    if (!link) return root.child(div().px(8).text_color(t.muted).child(this.loading ? "Reading links…" : "No links found"))
      .when(Boolean(p.text), el => el.child(action("text", "Copy message", copy(p.text))));
    const url = web(link.raw);
    const loopback = p.machine && preview(link.raw);
    const openUrl = url => cx => { cx.open_url(url); closeOverlay(p.overlay); };
    const remote = this.remote;
    const status = !loopback ? "" : this.checkingPort ? `Checking port ${loopback.port} on ${p.machine}…`
      : remote?.reachable ? `Port ${loopback.port} is reachable from this computer.`
      : remote ? `Can’t reach port ${loopback.port}. Check the server or forward the port and open the original link.`
      : `No direct address for ${p.machine}. Forward port ${loopback.port} to use the original link.`;
    const destination = (value, heading) => v_flex().flex_none().gap(2).px(8).py(4)
      .child(div().font_medium().text_size(11).text_color(t.muted).child(heading))
      .children(destinationLines(value, this.columns).map(line => div().font_family("Menlo")
        .text_size(12).line_height("17px").text_color(t.foreground).child(line)));
    return root
      .when(Boolean(link.label), el => el.child(div().flex_none().px(8).truncate().font_medium().text_color(t.foreground).child(link.label)))
      .child(v_flex().id("destinations-" + this.index).flex_1().min_h(0).overflow_y_scrollbar()
        .when(Boolean(loopback && remote), el => el.child(destination(remote.url, `On ${p.machine}`)))
        .child(destination(link.raw, loopback ? "Original URL" : url ? "URL" : p.machine ? "Remote path" : "Path"))
        .when(Boolean(local), el => el.child(destination(local, "Mounted path"))))
      .when(Boolean(loopback), el => el.child(div().px(8).py(3).flex_none().text_size(12).whitespace_normal()
        .text_color(remote?.reachable ? t.muted : t.foreground).child(status)))
      .when(Boolean(loopback && remote?.reachable), el => el.child(h_flex().gap(4)
        .child(action("remote", `Open on ${p.machine}`, openUrl(remote.url)))
        .child(action("copy-remote", "Copy remote URL", copy(remote.url)))))
      .when(Boolean(loopback && !remote?.reachable && !this.checkingPort), el => el.child(action("retry", "Check again", cx => {
        this.checkPreview(cx); cx.notify();
      })))
      .when(Boolean(loopback), el => el.child(h_flex().gap(4)
        .child(action("copy", "Copy original URL", copy(link.raw)))
        .child(action("open", "Open original on this computer", openUrl(link.raw)))))
      .when(!loopback, el => el.child(action("copy", url || /^file:/i.test(link.raw) ? "Copy link" : "Copy path", copy(link.raw))))
      .when(Boolean(url && !loopback), el => el.child(action("open", "Open in browser", openUrl(link.raw))))
      .when(Boolean(local), el => el.child(action("local", "Copy mounted path", copy(local))))
      .when(Boolean(local && canOpen(local)), el => el.child(action("file", "Open mounted file", () => this.open(local))))
      .when(Boolean(!local && !url && p.machine), el => el.child(div().px(8).text_size(12).text_color(t.dim).child("File path only. Mount the share or use a preview URL.")));
  }
}
