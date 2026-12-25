// These dialogs work from an explicit workspace snapshot. Nothing runs on render.
import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { closeOverlay, focused, props } from "herdr";
import { button, checkFolder, dialogFooter, dialogRoot, field, focusField, folderRow, formKeys, hws, labeled, makeInput, message, problemLine, submitDialog, tilde } from "./hws.js";

const engines = { codex: "Codex", claude: "Claude Code", pi: "Pi", opencode: "OpenCode" };
const dismiss = () => closeOverlay(props().overlay);
const hint = (t, text) => div().text_color(t.muted).text_size(12).whitespace_normal().child(text);
const row = () => h_flex().gap(6).items_center();

export function initProject(view, cx, p) {
  if (p.view === "connections") {
    view.access = p;
    view.roots = [...new Set([...p.files, ...p.history])];
    makeInput(view, "folder", { value: view.roots.includes(p.folder) ? "" : p.folder, placeholder: "Choose another folder" });
    focusField(view, "folder", cx);
    return;
  }
  view.tool = p.settings?.tool ?? "codex";
  view.mode = p.settings?.mode ?? "brief";
  view.models = { ...p.settings?.models };
  makeInput(view, "focus", { placeholder: "Optional topic for this session" });
  makeInput(view, "model", { value: view.models[view.tool] ?? "", placeholder: "Use engine default", change: () => { view.saved = false; } });
  focusField(view, "focus", cx);
}

function dialog(view, t, title, content, actions = []) {
  const catchUp = view.view === "catch-up";
  const keys = formKeys(view, () => { if (!view.busy) dismiss(); });
  return dialogRoot(t, "project-dialog").track_focus(view.handle).on_key_down((e, cx) => {
    if (e.key === "tab" && catchUp && (!view.customize || view.tool === "opencode")) {
      view.inputs.focus.focus();
      cx.stop_propagation();
      return;
    }
    keys(e, cx);
  })
    .child(div().id("project-title").px(18).pt(16).truncate().font_semibold().tooltip(title).child(title))
    .child(content.id("project-body").flex_1().min_h(0).overflow_y_scrollbar().p(18).gap(12))
    .when(Boolean(view.problem), el => el.child(div().px(18).child(problemLine(t, view.problem).whitespace_normal())))
    .when(catchUp, el => el.child(hint(t, "The provider may receive notes, decisions, tasks, connected files and selected Codex excerpts.").flex_none().px(18)))
    .child(dialogFooter().child(button(t, "cancel", catchUp ? "Close" : "Done", false, dismiss, !view.busy)).children(actions));
}

// Saving a preference should leave the other controls and any one-time focus intact.
function update(view, key, work, cx) {
  if (view.busy) return;
  view.busy = key;
  view.problem = null;
  cx.notify();
  cx.spawn(async cx => {
    try { await work(); }
    catch (e) { view.problem = message(e); }
    finally { view.busy = null; cx.notify(); }
  });
}

function connections(view, t, p) {
  const access = view.access;
  const change = (id, args, cx, adding = false) => {
    const typed = view.values.folder;
    update(view, id, async () => {
      const folder = adding ? ["--folder", await checkFolder(typed)] : [];
      const next = await hws(["connect", "--workspace", p.workspace, ...folder, ...args]);
      if (next.workspace !== p.workspace || !Array.isArray(next.files) || !Array.isArray(next.history)) {
        throw new Error("Reopen Folders to check which settings were saved.");
      }
      view.access = next;
      // Keep a stable order while editing, including a just-disconnected folder.
      view.roots = [...new Set([...view.roots, ...next.files, ...next.history])];
      if (adding && typed === view.values.folder) {
        view.values.folder = "";
        view.inputs.folder.set_value("");
      }
      view.problem = next.warnings?.[0] ?? null;
    }, cx);
  };
  const toggle = (id, label, on, prefix, flag) => button(t, id,
    label + " · " + (view.busy === id ? "Saving…" : on ? "On" : "Off"), on,
    (_e, cx) => change(id, [...prefix, flag, on ? "off" : "on"], cx), !view.busy)
    .tooltip((on ? "Turn off " : "Turn on ") + label.toLowerCase());
  const add = (key, label) => button(t, key, label, false,
    (_e, cx) => change(key, ["--" + key, "on"], cx, true), !view.busy && Boolean(view.values.folder.trim()));
  const body = v_flex()
    .child(hint(t, "Files include subfolders. Codex history includes standalone chats in the exact folder. Changes save immediately."))
    .children(view.roots.map((folder, i) => v_flex().flex_none().gap(6)
      .child(div().id("root-" + i).truncate().text_ellipsis_middle().tooltip(folder).child(tilde(folder)))
      .child(row()
        .child(toggle("files-" + i, "Files", access.files.includes(folder), ["--folder", folder], "--files"))
        .child(toggle("history-" + i, "Codex history", access.history.includes(folder), ["--folder", folder], "--history")))))
    .child(labeled(t, "Add a folder", folderRow(t, view)))
    .child(row().child(add("files", "Connect files")).child(add("history", "Connect Codex history")))
    .child(row().child(toggle("startup", "Share brief at startup", access.startup, [], "--startup")))
    .child(hint(t, "Verified agents receive a short note, decisions and references. Chat excerpts stay out of the startup brief."));
  return dialog(view, t, "Folders and access · " + p.name, body);
}

export function renderProject(view, t) {
  const p = props();
  if (p.view === "connections") return connections(view, t, p);
  const choose = (key, choices) => row().children(Object.entries(choices).map(([id, name]) =>
    button(t, key + "-" + id, name, view[key] === id, (_e, cx) => {
      if (key === "tool") {
        view.models[view.tool] = view.values.model;
        view.values.model = view.models[id] ?? "";
        view.inputs.model.set_value(view.values.model);
      }
      if (view[key] !== id) view.saved = false;
      view[key] = id;
      view.problem = null;
      cx.notify();
    }, !view.busy)));
  const submit = (save, cx) => {
    const args = ["catch-up", "--workspace", p.workspace, "--tool", view.tool, "--mode", view.mode];
    const model = view.values.model.trim();
    if (view.tool !== "opencode") args.push("--model", model);
    if (save) return update(view, "save", async () => {
      await hws([...args, "--save"]);
      view.saved = model === view.values.model.trim();
    }, cx);
    submitDialog(view, "open", async () => {
      if (focused()?.space !== p.space) throw new Error("The active space changed. Open Catch me up again.");
      args.push("--open");
      if (p.space !== p.board) args.push("--space", p.space);
      if (view.values.focus.trim()) args.push("--focus", view.values.focus.trim());
      await hws(args);
    }, cx);
  };
  const brief = view.mode === "brief";
  const engine = [engines[view.tool], view.tool === "opencode" ? "" : view.values.model.trim()].filter(Boolean).join(" · ");
  const body = v_flex().child(choose("mode", { brief: "Brief only", review: "Review updates" }))
    .child(hint(t, brief ? "Get a summary with sources and open questions. No workspace updates." :
      "Review proposed changes to your note, tasks and decisions before approving them."))
    .child(labeled(t, "Focus", field(t, view, "focus")))
    .child(row().child(div().id("engine-summary").flex_1().min_w(0).truncate().tooltip(engine).child(engine))
      .child(button(t, "customize", view.customize ? "Hide settings" : "Agent settings…", false, (_e, cx) => {
        view.customize = !view.customize;
        cx.notify();
      }, !view.busy)));
  if (view.customize) body
    .child(choose("tool", engines))
    .child(view.tool === "opencode" ? hint(t, "Choose your model in OpenCode settings.") : labeled(t, "Model", field(t, view, "model")))
    .child(row().child(button(t, "save-default", view.saved ? "Defaults saved" : "Save defaults", false,
      (_e, cx) => submit(true, cx), !view.busy && !view.saved))
      .child(hint(t, "Saves mode and agent settings. Focus applies once.").flex_1().min_w(0)));
  return dialog(view, t, "Catch me up · " + p.name, body, [
    button(t, "start-review", view.busy === "open" ? "Starting…" : brief ? "Start briefing" : "Start review", true,
      (_e, cx) => submit(false, cx), !view.busy),
  ]);
}

// Render source text as literal evidence in the panel's fenced reader.
export function evidenceLines(result) {
  const { history, sources, suggestions, links, decisions, cards, duplicates } = result;
  const affected = sources.filter(s => s.affected || s.missing);
  const lines = [
    "Conversations · " + history.represented + " of " + history.threads + "    Files · " + sources.length,
    ...result.warnings, ...history.warnings,
  ];
  const group = (label, items, limit, describe) => {
    if (!items.length) return;
    lines.push(label + " · " + items.length, ...items.slice(0, limit).map(describe));
    if (items.length > limit) lines.push((items.length - limit) + " more in hws catch-up --json");
  };
  group("Check these files", affected, 6, s => (s.missing ? "Missing · " : "") + s.path +
    s.reviewInputs.map(input => "\n  " + (input.missing ? "Missing" : "Changed") + " · " + input.path).join(""));
  group("Current decisions", decisions, 10, d => [d.id, d.scope, d.title].filter(Boolean).join(" · "));
  group("Unconfirmed suggestions", suggestions, 6, s => [s.scope, s.text, s.path + " line " + s.line].filter(Boolean).join(" · "));
  group("Shared originals, unverified", links.filter(l => l.shared), 5, l => [l.scope, l.title, l.id].filter(Boolean).join(" · "));
  group("Open tasks", cards, 5, c => c.column + " · " + c.title + (c.notes ? "\n" + String(c.notes).slice(0, 320) : ""));
  if (result.current) lines.push("Working note\n" + result.current.slice(0, 1800));
  group("Conversation excerpts", history.excerpts, 8, e => [e.role, e.session, e.turn ? "turn " + e.turn : e.anchor.slice(0, 12)].join(" · ") + "\n" + e.text);
  group("Possible duplicates", duplicates, 8, pair => pair.left + " and " + pair.right);
  group("Sources", sources, 12, s => s.category + " · " + s.path);
  return lines;
}
