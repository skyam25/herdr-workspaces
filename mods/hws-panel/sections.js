// The panel's sections, one function each.
//
// Each takes `{ t, host, workspace, target, now }`. `t` is the theme, `target` the
// agent new surfaces attach to (or null) and `host` the Panel view that owns the state.

import { div, svg } from "gpui-kit";
import { v_flex, h_flex, Input, TextView } from "gpui-base";
import { run } from "herdr";
import { tilde } from "./hws.js";
import { revealLabel, showBoard } from "./cites.js";
import { openArtifactMenu } from "./artifactmenu.js";
import { openRowMenu, openStageMenu } from "./rowmenu.js";
import { BACKLOG_ROWS, FRESHNESS_COLOR, SCRATCH_GROUPS, agentName, ago, artifactGroups, backlog, citeLabel, countsLine, feedbackRounds, freshness, isNote, linkCite, livePass, placeRows, recordedSessions, lifetimeLabel, roundFiles, tasksLine, typeLabel } from "./context.js";

const STATUS_COLOR = { draft: "ansi3", current: "ansi2", superseded: "dim" };

// A small dim label, so a section title never reads as one of the note's headings.
export function sectionTitle(t, title) {
  return div().px(8).pb(4).text_size(11.5).font_medium().text_color(t.dim).child(title);
}

function toggle(set, key, cx) {
  if (set.has(key)) set.delete(key);
  else set.add(key);
  cx.notify();
}

function disclosure(t, id, title, expanded, action, count) {
  return h_flex()
    .id(id)
    .h(22)
    .px(8)
    .gap(6)
    .items_center()
    .rounded(6)
    .cursor_pointer()
    .text_size(11.5)
    .font_medium()
    .text_color(t.dim)
    .hover((s) => s.bg(t.hover).text_color(t.foreground))
    .on_click(action)
    .child(svg(`mods/workspace-chrome/chevron-${expanded ? "down" : "right"}.svg`).size(10).flex_none())
    .child(div().text_color(t.dim).child(title))
    .when(count != null, (el) => el.child(div().text_size(11).child(String(count))));
}

function sectionHeading(t, host, key, title, count) {
  return disclosure(t, key + "-toggle", title, !host.folded.has(key), (_e, cx) => toggle(host.folded, key, cx), count);
}

function smallButton(t, id, text, action, enabled = true) {
  return div()
    .id(id)
    .flex_none()
    .px(6)
    .h(20)
    .flex()
    .items_center()
    .rounded(5)
    .border_1()
    .border_color(t.border)
    .text_size(11)
    .text_color(enabled ? t.muted : t.dim)
    .when(enabled, (el) => el.cursor_pointer().hover((s) => s.bg(t.raised).text_color(t.foreground)).on_click(action))
    .child(text);
}

// The one filled button in the panel, for its main action.
function filledButton(t, id, text, action, enabled = true) {
  return div()
    .id(id)
    .flex_none()
    .px(8)
    .h(20)
    .flex()
    .items_center()
    .rounded(5)
    .border_1()
    .border_color(t.solid)
    .bg(t.solid)
    .text_size(11)
    .font_medium()
    .text_color(t.solid_foreground)
    .opacity(enabled ? 1 : 0.5)
    .when(enabled, (el) => el.cursor_pointer().hover((s) => s.opacity(0.88)).on_click(action))
    .child(text);
}

// A ring, so it never reads as the agent status dot beside it.
export const freshnessDot = (t, level) => div().size(8).flex_none().rounded(4).border_1().border_color(t[FRESHNESS_COLOR[level]]);

const dimLine = (t, text) => div().px(8).text_size(12).text_color(t.dim).whitespace_normal().child(text);

function pill(t, text, color = t.muted) {
  return div().flex_none().px(5).rounded(4).border_1().border_color(t.border).text_size(10).text_color(color).child(text);
}

function chip(t, id, text, action) {
  return div()
    .id(id)
    .flex_none()
    .px(5)
    .h(18)
    .flex()
    .items_center()
    .rounded(4)
    .bg(t.raised)
    .text_size(10.5)
    .text_color(t.muted)
    .cursor_pointer()
    .hover((s) => s.bg(t.hover).text_color(t.foreground))
    .on_click(action)
    .child(text);
}

const isCurrentFor = (host, workspace) => (host.context?.workspaceId === workspace.id ? host.context : null);

// Header

function freshnessRow({ t, host, workspace, target }) {
  const context = isCurrentFor(host, workspace);
  const level = freshness(context?.status);
  const sentence = context ? context.line || "Freshness unknown" : "Checking…";
  const live = livePass(context?.status);
  return h_flex()
    .h(22)
    .gap(6)
    .items_center()
    .when(Boolean(level), (el) => el.child(freshnessDot(t, level)))
    .child(div().id("freshness").flex_1().min_w(0).truncate().text_size(11.5).text_color(t.muted).tooltip(sentence).child(sentence))
    .child(filledButton(t, "tidy", live ? "Tidy again" : "Tidy", (_e, cx) => host.startTidy(workspace, cx), !host.busy).tooltip("Review updates to the current note with Claude Code"))
    .when(Boolean(context?.currentPath && context.current), el => el.child(smallButton(t, "open-current", "Open note", (_e, cx) => host.openCurrent(target, cx), !host.busy)));
}

// A Board only takes up a header row once it exists.
function tasksRow({ t, host, workspace }) {
  const tasks = host.tasks?.workspaceId === workspace.id ? host.tasks : null;
  const counts = !tasks ? "Checking…" : tasks.counts ? tasksLine(tasks.counts) : "";
  return h_flex()
    .id("tasks-row")
    .h(22)
    .gap(8)
    .items_center()
    .rounded(5)
    .cursor_pointer()
    .hover((s) => s.bg(t.hover))
    .on_click(() => showBoard(workspace.board))
    .child(div().flex_none().text_size(11.5).font_medium().text_color(t.foreground).child("Tasks"))
    .child(div().flex_1().min_w(0).truncate().text_size(11.5).text_color(t.muted).child(counts));
}

// The folder name sits at the end, so the middle gives way first.
const pathText = (t, path) => div().flex_1().min_w(0).truncate().text_ellipsis_middle().text_color(t.dim).child(tilde(path));

const labeledPath = (t, id, label, path, help) => h_flex().id(id).gap(6).items_center().text_size(11).text_color(t.dim)
  .child(div().flex_none().w(76).text_color(t.muted).when(Boolean(help), (el) => el.id(id + "-label").tooltip(help)).child(label))
  .child(pathText(t, path).id(id + "-path").tooltip(path));

// A separate home gets a line of its own, so each path gives way only once.
function folderLines(t, workspace) {
  if (!workspace.home) return [labeledPath(t, "header-folder", "Project", workspace.folder)];
  return [labeledPath(t, "header-runs-in", "Runs in", workspace.folder), labeledPath(t, "header-files-in", "Files in", workspace.home)];
}

function scratchRow(t, host, workspace) {
  const context = isCurrentFor(host, workspace);
  if (!context?.scratch) return dimLine(t, context ? "Scratch folder unavailable" : "Locating scratch folder…");
  const help = workspace.kind === "throwaway"
    ? "Idle throwaways can close after 24 hours. Scratch files go to Trash 30 days after closing unless you choose Keep."
    : "Working files here don’t expire, even after archiving. Unsaved drafts can expire separately.";
  const row = labeledPath(t, "header-scratch", "Scratch folder", context.scratch, help);
  const { writer } = placeRows(workspace, context.status).find((row) => row.role === "scratch");
  if (!context.scratchExists && (workspace.kind === "throwaway" || writer)) {
    return row.child(div().flex_none().child("Unavailable"));
  }
  const label = host.busy === "open-scratch" ? "Opening…" : context.scratchExists ? "Open" : "Create & open";
  if (context.scratchExists) {
    row.child(smallButton(t, "scratch-review", "Review…", (_e, cx) => host.reviewScratch(workspace, cx))
      .tooltip("Review cleanup suggestions without changing files"));
  }
  return row.child(smallButton(t, "open-scratch", label, (_e, cx) => host.openScratch(workspace, context, cx), !host.busy)
    .tooltip(help));
}

function workspaceMenu(workspace) {
  openRowMenu({ workspace: workspace.id, name: workspace.name, kind: workspace.kind, archived: false, space: null });
}

// What the workspace is sits above a gap, and how its context stands sits below.
export function headerSection(view) {
  const { t, host, workspace } = view;
  const isThrowaway = workspace.kind === "throwaway";
  const firstLine = workspace.instructions ? workspace.instructions.split("\n")[0] : "";
  const expanded = host.expandedLists.has("workspace-details");
  const search = () => smallButton(t, "workspace-search", "Search…", () => host.searchWorkspace(workspace)).tooltip("Search workspace");
  const instructions = () => h_flex().gap(6).items_center()
    .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(t.muted).child(firstLine))
    .child(smallButton(t, "edit-instructions", firstLine ? "Instructions…" : "Add instructions…", () => host.openInstructions(workspace)))
    .when(isThrowaway, el => el.child(search()))
    .when(!isThrowaway && !workspace.board, el => el.child(smallButton(t, "add-tasks",
      host.busy === "add-tasks" ? "Adding…" : "Add tasks", (_e, cx) => host.addTasks(workspace, cx), !host.busy)));
  const identity = v_flex().id("header-identity").gap(3).child(
    h_flex().gap(6).items_center()
      .child(div().flex_1().min_w(0).truncate().font_semibold().child(workspace.name))
      .child(isThrowaway ? div().flex_none().text_size(11).text_color(t.dim).child("Throwaway") : smallButton(t, "stage", workspace.stage || "Set stage", () => openStageMenu(workspace)))
      .child(smallButton(t, "workspace-menu", "···", () => workspaceMenu(workspace)).tooltip(isThrowaway ? "Rename or close" : "Rename or archive")),
  );
  const header = v_flex().flex_none().px(14).py(10).border_b(1).border_color(t.border).child(identity);
  if (isThrowaway) return header.child(scratchRow(t, host, workspace)).child(instructions());
  const state = v_flex().id("header-state").mt(6).gap(3)
    .child(freshnessRow(view))
    .child(h_flex().h(22).gap(6).items_center()
      .child(search())
      .child(smallButton(t, "brief", "Local preview", (_e, cx) => host.previewEvidence(workspace, cx)).tooltip("Read workspace evidence without starting an agent"))
      .child(smallButton(t, "catch-up", "Catch me up…", () => host.projectDialog("catch-up", workspace)).tooltip("Choose an agent for a briefing or review")))
    .when(Boolean(workspace.board), el => el.child(tasksRow(view)))
    .child(h_flex().gap(6).items_center()
      .child(disclosure(t, "workspace-details", "Details", expanded, (_e, cx) => toggle(host.expandedLists, "workspace-details", cx))
        .flex_none().tooltip("Project paths, scratch folder, instructions and task setup"))
      .child(expanded ? div().flex_1() : pathText(t, workspace.folder).id("project-path").text_size(11).tooltip(workspace.folder))
      .child(smallButton(t, "connections", "Folders…", () => host.projectDialog("connections", workspace)).tooltip("Connected files, Codex history and startup sharing")));
  if (expanded) state.children(folderLines(t, workspace)).child(scratchRow(t, host, workspace)).child(instructions());
  return header.child(state);
}

// Current

function citeChips(t, host, workspace, key, cites) {
  return cites.map((cite, i) => chip(t, `cite-${key}-${i}`, citeLabel(cite, workspace), (_e, cx) => host.citeAction(cite, workspace, cx)));
}

function noteMarkdown(host, workspace, line, i) {
  return TextView.markdown(`note-${workspace.id}-${i}`, line.text || " ")
    .selectable(true)
    .on_link_click((url, cx) => {
      const cite = linkCite(url, host.context?.currentPath);
      if (cite) host.citeAction(cite, workspace, cx);
    });
}

function noteLine(t, host, workspace, line, i) {
  if (line.kind === "table") {
    return v_flex()
      .flex_none()
      .px(8)
      .py(4)
      .gap(4)
      .text_size(12)
      .text_color(t.foreground)
      .child(noteMarkdown(host, workspace, line, i))
      .when(line.cites.length > 0, (el) => el.child(h_flex().flex_wrap().gap(4).children(citeChips(t, host, workspace, i, line.cites))));
  }
  const words = div()
    .flex_1()
    .min_w(0)
    .whitespace_normal()
    .when(line.kind === "heading", (el) => el.pt(8).font_semibold().text_color(t.foreground).text_size(line.level === 1 ? 15 : 14).child(line.text || " "))
    .when(line.kind !== "heading", (el) => el.text_size(12).text_color(t.foreground).child(noteMarkdown(host, workspace, line, i)));
  return h_flex()
    .flex_none()
    .px(8)
    .gap(6)
    .items_start()
    .when(line.kind === "bullet", (el) => el.child(div().flex_none().text_size(12).text_color(t.dim).child("•")))
    .child(words)
    .children(citeChips(t, host, workspace, i, line.cites));
}

// The note's own "# Current" title would repeat the section title.
const isNoteTitle = (line, i) => i === 0 && line.kind === "heading" && /^current$/i.test(line.text);

export function currentSection({ t, host, workspace }) {
  const context = isCurrentFor(host, workspace);
  const note = context?.current;
  const lines = host.showWholeNote ? note?.all : note?.lines;
  const section = v_flex().flex_none().gap(3).child(sectionHeading(t, host, "current", "Current note"));
  if (host.folded.has("current")) return section;
  return section
    .when(!context, (el) => el.child(dimLine(t, "Loading…")))
    .when(Boolean(context) && !note, (el) => el.child(dimLine(t, context.currentPath ? `A short summary of where this work stands. Tidy writes it to ${tilde(context.currentPath)}.` : "A short summary of where this work stands. Tidy writes it.")))
    .when(Boolean(note), (el) =>
      el
        .children(lines.map((line, i) => (isNoteTitle(line, i) ? null : noteLine(t, host, workspace, line, i))).filter(Boolean))
        .when(note.more > 0, (inner) =>
          inner.child(smallButtonRow(t, "note-more", host.showWholeNote ? "Show fewer" : `${note.more} more ${note.more === 1 ? "line" : "lines"}`, (_e, cx) => {
            host.showWholeNote = !host.showWholeNote;
            cx.notify();
          })),
        ),
    );
}

// Since last tidy

function backlogRowView(t, host, workspace, row, i, now) {
  return h_flex()
    .id(`since-${i}`)
    .h(22)
    .px(8)
    .gap(8)
    .items_center()
    .rounded(6)
    .when(Boolean(row.cite), (el) => el.cursor_pointer().hover((s) => s.bg(t.hover)).on_click((_e, cx) => host.citeAction(row.cite, workspace, cx)))
    .child(div().flex_none().w(52).text_size(11).text_color(t.dim).child(row.source))
    .child(div().flex_1().min_w(0).truncate().text_size(12).child(row.title))
    .when(Boolean(row.at), (el) => el.child(div().flex_none().text_size(11).text_color(t.dim).child(ago(now - row.at))));
}

export function sinceSection({ t, host, workspace, now }) {
  const context = isCurrentFor(host, workspace);
  const status = context?.status ?? null;
  const rows = backlog(status);
  const shown = host.showAllBacklog ? rows : rows.slice(0, BACKLOG_ROWS);
  const live = livePass(status);
  if (status && !status.warnings?.length && !live && !rows.length && !Object.values(status.behind).some(Boolean)) return null;
  const section = v_flex().flex_none().gap(1).child(sectionHeading(t, host, "since", "Not in the note yet"));
  if (host.folded.has("since")) return section;
  return section
    .when(!context, (el) => el.child(dimLine(t, "Loading…")))
    .when(Boolean(context) && !status, (el) => el.child(dimLine(t, context.statusProblem ? `Freshness unavailable. ${context.statusProblem}` : "Freshness unavailable.")))
    .when(Boolean(status), (el) =>
      el
        .child(div().px(8).pb(2).text_size(11.5).text_color(t.muted).child(countsLine(status.behind)))
        .children((status.warnings ?? []).slice(0, 2).map(text => dimLine(t, text)))
        .when(Boolean(live), (inner) =>
          inner.child(
            h_flex()
              .id("tidy-live")
              .h(22)
              .px(8)
              .items_center()
              .rounded(6)
              .text_size(12)
              .text_color(t.working)
              .cursor_pointer()
              .hover((s) => s.bg(t.hover))
              .on_click(() => run("agent.focus", { terminal: live.terminal }))
              .child("A tidy pass is running. Click to go to it."),
          ),
        )
        .children(shown.map((row, i) => backlogRowView(t, host, workspace, row, i, now)))
        .when(rows.length > BACKLOG_ROWS, (inner) =>
          inner.child(smallButtonRow(t, "since-more", host.showAllBacklog ? "Show fewer" : `${rows.length - BACKLOG_ROWS} more`, (_e, cx) => {
            host.showAllBacklog = !host.showAllBacklog;
            cx.notify();
          })),
        ),
    );
}

const smallButtonRow = (t, id, text, action) => h_flex().px(8).pt(2).child(smallButton(t, id, text, action));

// A short row that opens something in the reader. A muted row brightens on hover.
function readerRow(t, { id, label, detail, open, muted = false, indent = false }) {
  return h_flex()
    .id(id)
    .flex_none()
    .h(22)
    .px(8)
    .gap(8)
    .items_center()
    .rounded(6)
    .cursor_pointer()
    .when(muted, (el) => el.text_color(t.muted))
    .hover((s) => (muted ? s.bg(t.hover).text_color(t.foreground) : s.bg(t.hover)))
    .on_click(open)
    .when(indent, (el) => el.child(div().flex_none().w(8)))
    .child(div().flex_1().min_w(0).truncate().text_size(12).child(label))
    .when(Boolean(detail), (el) => el.child(div().flex_none().text_size(11).text_color(t.dim).child(detail)));
}

// History

// The decision log and update log a past pass left behind.
export function historySection({ t, host, workspace }) {
  const record = isCurrentFor(host, workspace)?.status?.record;
  if (!record?.decisions && !record?.updates) return null;
  const row = (id, title, detail, path) => readerRow(t, { id, label: title, detail, open: (_e, cx) => host.openReader({ title, candidates: [path], reveal: path }, cx) });
  const { decisions, updates } = record;
  return v_flex()
    .flex_none()
    .gap(1)
    .child(sectionTitle(t, "History"))
    .when(Boolean(decisions), (el) => el.child(row("history-decisions", "Decision log", decisions ? `${decisions.inForce} in force · ${decisions.replaced} replaced` : "", decisions?.path)))
    .when(Boolean(updates), (el) => el.child(row("history-updates", "Updates", "", updates)));
}

// Artifacts

// A round of feedback is a message to the agent, so it reads in the panel and takes no comments.
// `label` is its own title when it stands alone, and "Feedback" under the page it reviews.
function roundRow(t, host, round, now, label) {
  const open = (_e, cx) => host.openReader({ title: round.title || "Feedback", candidates: roundFiles(round), reveal: round.prompt ?? round.path }, cx);
  const row = readerRow(t, { id: `round-${round.id}`, label: label ?? "Feedback", detail: ago(now - (round.createdAt ?? now)), open, muted: true, indent: !label });
  if (!round.sourceHash) return row;
  return v_flex().flex_none().child(row).child(smallButtonRow(t, "compare-" + round.id, "Changes since this review", (_e, cx) => host.compareRound(round, cx)));
}

// Keep the title above the details so a long name never competes with status and feedback.
// A page with feedback gains a count that unfolds its rounds beneath it.
function artifactRow(t, host, workspace, artifact, now, rounds = []) {
  const { status } = artifact;
  const lifetime = lifetimeLabel(artifact, now);
  const open = (_e, cx) => host.citeAction({ kind: "artifact", value: artifact.id }, workspace, cx);
  const unfolded = rounds.length > 0 && host.showRounds.has(artifact.id);
  // Dragging the title into a terminal types the same path Copy for Claude gives.
  const file = artifact.type === "link" ? null : (artifact.prompt ?? artifact.path);
  const title = div()
    .id(`artifact-open-${artifact.id}`)
    .when(Boolean(file?.startsWith("/")), (el) => el.drag_paths([file]))
    .truncate()
    .text_size(12.5)
    .font_medium()
    .cursor_pointer()
    .tooltip(artifact.title || artifact.id)
    .text_color(status === "superseded" ? t.muted : t.foreground)
    .hover((s) => s.text_color(t.accent))
    .on_click(open)
    .child(artifact.title || artifact.id);
  const details = h_flex().gap(6).items_center().flex_wrap()
    .when(Boolean(lifetime), (el) => el.child(div().id(`lifetime-${artifact.id}`).flex_none().text_size(11).text_color(t.dim).child(lifetime)))
    .when(Boolean(status) && status !== "current", (el) => el.child(pill(t, status, t[STATUS_COLOR[status]])))
    .when(rounds.length > 0, (el) =>
      el.child(
        div()
          .id(`rounds-toggle-${artifact.id}`)
          .flex_none()
          .text_size(11)
          .text_color(unfolded ? t.foreground : t.dim)
          .cursor_pointer()
          .hover((s) => s.text_color(t.accent))
          .on_click((_e, cx) => toggle(host.showRounds, artifact.id, cx))
          .child(`${rounds.length} feedback`),
      ),
    )
    .child(div().flex_none().text_size(11).text_color(t.dim).child(`${typeLabel(artifact.type)} · ${ago(now - (artifact.createdAt ?? now))}`));
  const row = h_flex()
    .flex_none()
    .px(8)
    .py(3)
    .gap(6)
    .items_center()
    .child(v_flex().flex_1().min_w(0).child(title).child(details))
    .child(smallButton(t, `open-${artifact.id}`, "Open", open))
    .child(smallButton(t, `more-${artifact.id}`, "···", () => openArtifactMenu(artifact)).tooltip("More ways to open"));
  return unfolded ? [row, ...rounds.map((round) => roundRow(t, host, round, now))] : [row];
}

const FILE_PREVIEW = 5;

// Current and draft items, then one row that folds the superseded ones.
// `rounds` maps an artifact's id to the feedback filed under it.
function artifactRows(t, host, workspace, now, items, suffix = "", rounds = {}) {
  const { shown, superseded } = artifactGroups(items);
  const rowsOf = (list) => list.flatMap((a) => artifactRow(t, host, workspace, a, now, rounds[a.id]));
  const more = `files-more${suffix}`;
  const all = host.expandedLists.has(more);
  const rows = rowsOf(all ? shown : shown.slice(0, FILE_PREVIEW));
  if (shown.length > FILE_PREVIEW) {
    rows.push(smallButtonRow(t, more, all ? "Show fewer" : `Show ${shown.length - FILE_PREVIEW} more`,
      (_e, cx) => toggle(host.expandedLists, more, cx)));
  }
  if (superseded.length === 0) return rows;
  const expanded = host.expandedLists.has(`superseded${suffix}`);
  const fold = disclosure(t, `superseded-toggle${suffix}`, `${expanded ? "Hide" : "Show"} ${superseded.length} superseded`,
    expanded, (_e, cx) => toggle(host.expandedLists, `superseded${suffix}`, cx));
  return [...rows, fold, ...(expanded ? rowsOf(superseded) : [])];
}

const notesPlaceOf = (host, workspace) => isCurrentFor(host, workspace)?.status?.places?.notes ?? null;

// Notes have their own folder, so they get their own list when there are any.
export function notesSection({ t, host, workspace, now }) {
  const place = notesPlaceOf(host, workspace);
  const notes = (workspace.artifacts ?? []).filter((a) => isNote(a, place));
  if (notes.length === 0) return null;
  return v_flex().flex_none().gap(2)
    .child(sectionHeading(t, host, "notes", "Notes", notes.length))
    .when(!host.folded.has("notes"), (el) => el.children(artifactRows(t, host, workspace, now, notes, "-notes", feedbackRounds(workspace.artifacts).under)));
}

export function artifactsSection({ t, host, workspace, now }) {
  const { under, loose } = feedbackRounds(workspace.artifacts);
  const place = notesPlaceOf(host, workspace);
  const items = (workspace.artifacts ?? []).filter((a) => !isNote(a, place) && !a.role);
  const count = items.length + loose.length;
  if (!count) return h_flex().gap(4).child(sectionTitle(t, "Artifacts")).child(dimLine(t, "None yet."));
  return v_flex().flex_none().gap(2)
    .child(sectionHeading(t, host, "artifacts", "Artifacts", count))
    .when(!host.folded.has("artifacts"), (el) => el
      .children(artifactRows(t, host, workspace, now, items, "", under))
      .children(loose.map((round) => roundRow(t, host, round, now, round.title || round.id))));
}

// Agents

const AGENT_ROWS = 5;

// One row per logged session. A click focuses a running one or resumes it in its own folder.
// An ended one can leave the workspace's count, which keeps its transcript.
function agentRow(t, host, workspace, agent, now) {
  const isActive = agent.status === "active";
  const title = (agent.title ?? "").replace(/\s+/g, " ").trim() || `Session ${agent.session.slice(0, 8)}`;
  const also = agent.alsoIn?.length ? `also in ${agent.alsoIn.map((w) => w.name).join(", ")}` : null;
  const when = isActive ? "running" : agent.activeAt ? ago(now - agent.activeAt) : null;
  const open = h_flex()
    .id(`agent-${agent.session}`)
    .flex_1()
    .min_w(0)
    .h(22)
    .px(8)
    .gap(6)
    .items_center()
    .rounded(6)
    .cursor_pointer()
    .hover((st) => st.bg(t.hover))
    .on_click((_e, cx) => host.citeAction({ kind: "session", value: agent.session, folder: agent.folder, tool: agent.tool ?? 'claude' }, workspace, cx))
    .child(div().size(6).rounded(3).flex_none().bg(isActive ? t.ansi2 : t.border))
    .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(isActive ? t.foreground : t.muted).child(title))
    .when(Boolean(agent.role), (el) => el.child(pill(t, agent.role)))
    .child(div().flex_none().text_size(11).text_color(t.dim).child([also, when].filter(Boolean).join(" · ")));
  if (isActive) return open;
  const drop = div()
    .id(`agent-drop-${agent.session}`)
    .flex_none()
    .w(18)
    .h(18)
    .flex()
    .items_center()
    .justify_center()
    .rounded(5)
    .text_size(12)
    .text_color(t.dim)
    .cursor_pointer()
    .hover((st) => st.bg(t.hover).text_color(t.foreground))
    .tooltip("Remove from this workspace. The session's transcript stays.")
    .on_click((_e, cx) => host.dropAgent(workspace, agent, cx))
    .child("×");
  return h_flex().gap(2).items_center().child(open).child(drop);
}

const agentLogFor = (host, workspace) => (host.agentLog?.workspaceId === workspace.id ? host.agentLog.agents : null);

// Every session the workspace has seen. Running ones first, then the newest ended ones.
export function agentsSection({ t, host, workspace, now }) {
  const log = agentLogFor(host, workspace);
  if (!log || log.length === 0) return null;
  const active = log.filter((a) => a.status === "active");
  const ended = log.filter((a) => a.status !== "active");
  const entries = new Map((host.agentLog.entries ?? []).map((x) => [x.ref, x]));
  const recent = ended.filter((a) => {
    const n = entries.get(`session:${a.tool ?? "claude"}:${a.session}`);
    const cards = n?.related.filter((e) => e.ref.startsWith("card:")).map((e) => entries.get(e.ref)) ?? [];
    return !cards.length || !cards.every((c) => c?.archived && c.status === "done" && c.hasReport)
      || cards.every((c) => (a.activeAt ?? 0) > c.at);
  });
  const limit = Math.min(AGENT_ROWS, recent.length);
  const shown = host.showAllAgents ? ended : recent.slice(0, limit);
  return v_flex()
    .flex_none()
    .gap(1)
    .child(sectionTitle(t, "Agents"))
    .child(div().px(8).pb(2).text_size(11.5).text_color(t.muted).child([active.length && `${active.length} running`, ended.length && `${ended.length} ended`].filter(Boolean).join(" · ")))
    .children(active.map((a) => agentRow(t, host, workspace, a, now)))
    .children(shown.map((a) => agentRow(t, host, workspace, a, now)))
    .when(ended.length > limit, (el) =>
      el.child(smallButtonRow(t, "agents-more", host.showAllAgents ? "Show fewer" : `${ended.length - limit} more`, (_e, cx) => {
        host.showAllAgents = !host.showAllAgents;
        cx.notify();
      })),
    );
}

// Reader

// A document opened from the panel, rendered in place of the panel's sections.
export function readerView({ t, host }) {
  const { title, text, reveal, isLoading } = host.reading;
  return v_flex()
    .id("hws-reader")
    .size_full()
    .min_h(0)
    .bg(t.background)
    .text_color(t.foreground)
    .text_size(13)
    .child(
      h_flex()
        .flex_none()
        .px(14)
        .py(8)
        .gap(8)
        .items_center()
        .border_b(1)
        .border_color(t.border)
        .child(smallButton(t, "reader-back", "Back", (_e, cx) => host.closeReader(cx)))
        .child(div().flex_1().min_w(0).truncate().font_semibold().child(title))
        .when(Boolean(reveal), el => el.child(smallButton(t, "reader-reveal", revealLabel(), (_e, cx) => host.reveal(reveal, cx)))),
    )
    .child(
      v_flex()
        .id("hws-reader-body")
        .flex_1()
        .min_h(0)
        .overflow_y_scrollbar()
        .p(18)
        .when(isLoading, (el) => el.child(div().text_color(t.dim).child("Loading…")))
        .when(!isLoading && text === null, (el) => el.child(div().text_color(t.dim).child("This file is missing or can't be read.")))
        .when(typeof text === "string", (el) => el.child(TextView.markdown("reader-text", text || " ").selectable(true))),
    )
    .when(Boolean(host.note), (el) => el.child(div().flex_none().px(14).py(4).text_size(11).text_color(host.note.isError ? t.blocked : t.dim).whitespace_normal().child(host.note.text)));
}

// Scratch review is a snapshot. No file contents are loaded by the panel.
const REVIEW_PAGE = 25;

function sizeLabel(bytes) {
  if (bytes < 1024) return bytes + " B";
  const unit = Math.min(4, Math.floor(Math.log(bytes) / Math.log(1024)));
  return (bytes / 1024 ** unit).toFixed(1) + " " + ["B", "KB", "MB", "GB", "TB"][unit];
}

function scratchGroup({ t, host, now }, review, key) {
  const { report, expanded, limits } = review;
  const { count, bytes } = report.groups[key];
  const title = SCRATCH_GROUPS[key] + " · " + count + " · " + sizeLabel(bytes);
  const root = v_flex().flex_none().gap(3);
  if (!count) return root.child(sectionTitle(t, title));
  root.child(disclosure(t, "scratch-" + key, title, expanded.has(key), (_e, cx) => toggle(expanded, key, cx)));
  if (!expanded.has(key)) return root;
  const limit = limits[key] || REVIEW_PAGE;
  const files = report.items.filter(item => item.group === key);
  root.children(files.slice(0, limit).map((item, i) => {
    const path = report.root.replace(/\/+$/, "") + "/" + item.path;
    return v_flex().flex_none().gap(2).px(8).py(5).rounded(6)
      .id("scratch-" + key + "-" + i)
      .cursor_pointer().hover(s => s.bg(t.hover))
      .tooltip(revealLabel() + " · " + path)
      .on_click((_e, cx) => host.reveal(path, cx))
      .child(h_flex().gap(8).items_center()
        .child(div().flex_1().min_w(0).truncate().text_ellipsis_middle().font_medium().text_size(12).child(item.path))
        .child(div().flex_none().text_size(11).text_color(t.muted).child(sizeLabel(item.size))))
      .child(div().text_size(11.5).text_color(t.muted).whitespace_normal().child(item.reason))
      .child(div().text_size(11).text_color(t.dim).child("Modified " + ago(now - item.modifiedAt)));
  }));
  if (count > REVIEW_PAGE) {
    root.child(smallButtonRow(t, "scratch-more-" + key, count > limit ? "Show more" : "Show fewer", (_e, cx) => {
      limits[key] = count > limit ? limit + REVIEW_PAGE : REVIEW_PAGE;
      cx.notify();
    }));
  }
  return root;
}

export function scratchView(view, review) {
  const { t, host, workspace } = view;
  const { report, error, isLoading } = review;
  const body = v_flex().id("scratch-list").flex_1().min_h(0).overflow_y_scrollbar().p(10).gap(8);
  if (isLoading) body.child(dimLine(t, "Checking files and workspace references…"));
  else if (!report) body.child(dimLine(t, error || "Could not review the scratch folder."));
  else {
    const count = report.items.length;
    body.child(div().px(8).font_semibold().text_size(15)
      .child(sizeLabel(report.bytes) + " · " + count + (count === 1 ? " file" : " files")))
      .child(div().px(8).id("scratch-path").text_size(11).text_color(t.muted).truncate().text_ellipsis_middle()
        .tooltip(report.root).child(tilde(report.root)))
      .child(dimLine(t, "Read only. Select a file to reveal it in its folder."));
    if (report.warnings?.length) {
      body.child(div().px(8).text_size(12).whitespace_normal().text_color(t.ansi3)
        .child("Suggestions paused. " + report.warnings.join(" ")));
    }
    if (!count) body.child(dimLine(t, report.exists ? "No regular files found." : "The scratch folder no longer exists."));
    else {
      body.child(dimLine(t, "Only copies and caches at least 30 days old qualify. Protected files can still expire under existing rules."));
      body.children(Object.keys(SCRATCH_GROUPS).map(key => scratchGroup(view, review, key)));
    }
  }
  return v_flex().id("scratch-review-body").size_full().min_h(0).bg(t.background).text_color(t.foreground).text_size(13)
    .child(h_flex().flex_none().px(14).py(8).gap(8).items_center().border_b(1).border_color(t.border)
      .child(smallButton(t, "scratch-back", "Back", (_e, cx) => host.closeReader(cx)))
      .child(div().flex_1().min_w(0).truncate().font_semibold().child("Scratch cleanup"))
      .child(smallButton(t, "scratch-refresh", "Refresh", (_e, cx) => host.reviewScratch(workspace, cx), !isLoading)))
    .child(body)
    .when(Boolean(host.note), el => el.child(host.noteLine(t)));
}

// Places

// The label's tooltip shows where the role lands now. A place another tool
// writes is read only, because hws only reads there.
function placeRow(t, host, workspace, row) {
  const label = div()
    .id(`place-label-${row.role}`)
    .flex_none()
    .w(72)
    .text_size(12)
    .text_color(t.muted)
    .tooltip(row.resolved ? tilde(row.resolved) : "Unset")
    .child(row.role);
  if (row.writer) {
    return h_flex()
      .id(`place-${row.role}`)
      .h(28)
      .px(8)
      .gap(8)
      .items_center()
      .child(label)
      .child(div().flex_1().min_w(0).truncate().text_size(12).child(row.path || tilde(row.resolved ?? "")))
      .child(div().flex_none().text_size(11).text_color(t.dim).child(`written by ${row.writer}`));
  }
  const key = `place-${row.role}`;
  const typed = host.values[key].trim();
  const isDirty = typed !== host.placeSaved[row.role];
  const isFocused = host.focusedField === key;
  return h_flex()
    .id(`place-${row.role}`)
    .h(28)
    .px(8)
    .gap(8)
    .items_center()
    .child(label)
    .child(
      Input.new(host.inputs[key])
        .flex_1()
        .min_w(0)
        .h(24)
        .px(6)
        .rounded(5)
        .border_1()
        .border_color(isFocused ? t.accent : t.input)
        .bg(t.background)
        .text_size(12),
    )
    .when(isDirty, (el) => el.child(smallButton(t, `place-save-${row.role}`, host.busy === key ? "Saving…" : typed ? "Save" : "Clear", (_e, cx) => host.savePlace(workspace.id, row.role, cx), !host.busy)));
}

const PLACES_HELP = "The folder each kind of file is written to. A blank row keeps the default, and hovering a label shows the folder in use.";

// Setup that rarely changes, so it starts folded.
function placesToggle(t, host) {
  return disclosure(t, "places-toggle", "Where files go", host.showPlaces, (_e, cx) => {
    host.showPlaces = !host.showPlaces;
    cx.notify();
  });
}

export function placesSection({ t, host, workspace, target }) {
  return v_flex()
    .flex_none()
    .gap(1)
    .child(placesToggle(t, host))
    .when(host.showPlaces, (el) =>
      el
        .child(div().px(8).pb(4).text_size(11).text_color(t.dim).whitespace_normal().child(PLACES_HELP))
        .children(placeRows(workspace, isCurrentFor(host, workspace)?.status).map((row) => placeRow(t, host, workspace, row)))
        .child(
          h_flex()
            .px(8)
            .pt(4)
            .gap(6)
            .items_center()
            .child(smallButton(t, "suggest-places", "Suggest from folder", (_e, cx) => host.suggestPlaces(target, cx), Boolean(target) && !host.busy))
            .child(div().flex_1().min_w(0).truncate().text_size(11).text_color(t.dim).child(target ? `Asks ${agentName(target)} to propose where files go` : "Needs an agent. Click one first.")),
        ),
    );
}

// Record, a throwaway's stand-in for Current and Places

export function recordSection({ t, host, workspace, now }) {
  const log = agentLogFor(host, workspace);
  const sessions = log ? [] : recordedSessions(workspace);
  const artifacts = artifactRows(t, host, workspace, now, workspace.artifacts ?? []);
  return v_flex()
    .flex_none()
    .gap(4)
    .child(sectionTitle(t, "Record"))
    .child(div().px(8).text_size(11).text_color(t.dim).child("Sessions"))
    .when(sessions.length === 0 && !log?.length, (el) => el.child(dimLine(t, "None recorded.")))
    .children((log ?? []).map((a) => agentRow(t, host, workspace, a, now)))
    .children(
      sessions.map((s) =>
        h_flex()
          .id(`session-${s.sessionId}`)
          .h(22)
          .px(8)
          .gap(8)
          .items_center()
          .rounded(6)
          .cursor_pointer()
          .hover((st) => st.bg(t.hover))
          .on_click((_e, cx) => host.citeAction({ kind: "session", value: s.sessionId }, workspace, cx))
          .child(div().flex_1().min_w(0).truncate().text_size(12).child([s.role, s.terminal].filter(Boolean).join(" · ") || "Session"))
          .child(div().flex_none().text_size(11).text_color(t.dim).child(s.sessionId.slice(0, 8))),
      ),
    )
    .child(div().px(8).pt(4).text_size(11).text_color(t.dim).child("Artifacts"))
    .when(artifacts.length === 0, (el) => el.child(dimLine(t, "None yet.")))
    .children(artifacts)
    .child(h_flex().px(8).pt(6).child(smallButton(t, "promote", "Promote…", () => host.openPromote(workspace))));
}

// Each step reveals only direct links. Back follows the actual path, even
// when two topics share a decision or several cards used the same worker.
export function relatedSection({ t, host, workspace }) {
  const log = host.agentLog?.workspaceId === workspace.id ? host.agentLog : null;
  if (log?.error) return dimLine(t, "Related work unavailable. " + log.error);
  if (!log?.entries?.length) return null;
  const nodes = new Map(log.entries.map((n) => [n.ref, n]));
  const kind = (n) => n.ref.split(":")[0];
  const linked = (n) => n.related.map((edge) => nodes.get(edge.ref)).filter(Boolean);
  const covered = (c) => c.related.some((edge) => edge.ref.startsWith("topic:"));
  const counts = (tasks) => {
    const done = tasks.filter((c) => c.status === "done").length;
    const waiting = tasks.filter((c) => c.status === "waiting" && !c.archived).length;
    const doing = tasks.filter((c) => c.status === "doing" && !c.archived).length;
    return [tasks.length + (tasks.length === 1 ? " task" : " tasks"), done && done + " done",
      waiting && waiting + " waiting", doing && doing + " in progress"].filter(Boolean).join(" · ");
  };
  const priority = (c) => c.archived ? 4 : ({ waiting: 0, doing: 1, todo: 2, done: 3 }[c.status] ?? 5);
  const byPriority = (a, b) => priority(a) - priority(b) || (b.at ?? 0) - (a.at ?? 0);
  const focus = nodes.get(host.contextTrail.at(-1));
  const root = v_flex().flex_none().gap(3).child(sectionTitle(t, "Related work"));
  const row = (n, prefix, detail, emphasis = false) => v_flex().flex_none().gap(2).px(8).py(4).rounded(5)
    .id("related-" + n.ref).cursor_pointer().hover((s) => s.bg(t.hover))
    .on_click((_e, cx) => {
      const existing = host.contextTrail.indexOf(n.ref);
      if (existing >= 0) host.contextTrail = host.contextTrail.slice(0, existing);
      host.contextTrail.push(n.ref);
      host.recordRelated();
      cx.notify();
    })
    .child(h_flex().gap(6).items_center()
      .child(div().flex_none().text_size(11).text_color(emphasis ? t.ansi3 : t.dim).child(prefix))
      .child(div().flex_1().min_w(0).truncate().text_size(12).child(n.title))
      .child(div().flex_none().text_color(t.dim).child("›")))
    .when(Boolean(detail), (el) => el.child(div().truncate().text_size(11).text_color(t.muted).child(detail)));
  if (host.contextTrail.length) {
    root.child(smallButtonRow(t, "related-back", "‹ Back", (_e, cx) => { host.contextTrail.pop(); host.recordRelated(); cx.notify(); }));
    if (!focus) return root.child(dimLine(t, "This item is no longer linked."));
    const type = kind(focus);
    const value = focus.id ?? focus.ref.slice(type.length + 1);
    root.child(div().px(8).text_size(13).font_medium().whitespace_normal().child(focus.title));
    root.child(dimLine(t, [type, focus.archived ? "archived" : focus.status].filter(Boolean).join(" · ")));
    if (focus.detail) root.child(dimLine(t, focus.detail));
    if (["topic", "run", "session"].includes(type)) {
      const tasks = linked(focus).filter((x) => kind(x) === "card");
      if (tasks.length) root.child(dimLine(t, counts(tasks)));
    }
    if (["session", "card", "artifact", "commit"].includes(type)) {
      const label = { session: focus.status === "active" ? "Show session" : "Open or resume session", card: "View task", artifact: "Open artifact", commit: "Copy commit" }[type];
      root.child(smallButtonRow(t, "related-open", label, (_e, cx) => host.citeAction({ kind: type, value, tool: focus.tool }, workspace, cx)));
    }
    if (type === "decision" || type === "current") {
      const context = isCurrentFor(host, workspace);
      const file = type === "decision" ? context?.status?.record?.decisions?.path : context?.currentPath;
      if (file) root.child(smallButtonRow(t, "related-read", type === "decision" ? "Read decisions" : "Read current note",
        (_e, cx) => host.openReader({ title: focus.title, candidates: [file], reveal: file }, cx)));
    }
    const reasons = new Map(focus.related.map((e) => [e.ref, e.reason]));
    return root.children(linked(focus).sort(byPriority).map((n) => row(n, reasons.get(n.ref) + " · " + kind(n),
      [n.archived ? "archived" : n.status, n.detail].filter(Boolean).join(" · "), n.status === "waiting" && !n.archived)));
  }
  const groups = [], history = [];
  for (const n of nodes.values()) {
    const type = kind(n);
    if (!["topic", "run", "session", "decision", "current", "card", "artifact"].includes(type)) continue;
    const peers = linked(n);
    if (type === "session" && !peers.some((x) => kind(x) === "card" && !x.related.some((e) => e.ref.startsWith("run:")))) continue;
    if (type === "card" && peers.some((x) => ["run", "session", "topic"].includes(kind(x)))) continue;
    if (type === "artifact" && peers.some((x) => ["topic", "decision", "current", "card"].includes(kind(x)))) continue;
    if (type === "current" && peers.some((x) => ["card", "decision", "topic"].includes(kind(x)))) continue;
    const tasks = (type === "card" ? [n] : peers.filter((x) => kind(x) === "card")).sort(byPriority);
    // When a topic covers the entire run, show the run through its tasks.
    if (["run", "session"].includes(type) && tasks.length && tasks.every(covered)) continue;
    if (type === "decision" && peers.some((x) => kind(x) === "topic")) continue;
    const waiting = tasks.find((c) => !c.archived && c.status === "waiting" && (type === "topic" || !covered(c)));
    const label = type[0].toUpperCase() + type.slice(1);
    const title = ["Session", "Run"].includes(label) ? (waiting ?? tasks[0])?.title ?? n.title : n.title;
    const summary = tasks.length ? [counts(tasks), waiting?.detail || tasks[0].detail].filter(Boolean).join(" · ") : n.status || peers.length + " linked";
    const archivedTasks = tasks.length && tasks.every((c) => c.archived && c.status === "done" && c.hasReport);
    const active = (x) => x.status === "active" || kind(x) === "current" ||
      (kind(x) === "session" && tasks.every((c) => (x.at ?? 0) > c.at));
    const archived = n.status === "replaced" || n.status === "superseded" ||
      (archivedTasks && type !== "decision" && !active(n) && !peers.some(active));
    (archived ? history : groups).push({ node: { ...n, title }, label, summary, waiting, rank: waiting ? 0 : type === "topic" ? 1 : tasks.some((x) => x.status === "doing") ? 2 : 3, at: tasks[0]?.at ?? n.at ?? 0 });
  }
  const draw = (g) => row(g.node, g.waiting ? "Needs you" : g.label, g.summary, Boolean(g.waiting));
  groups.sort((a, b) => a.rank - b.rank || b.at - a.at);
  const limit = Math.max(5, groups.filter((g) => g.waiting).length);
  root.children(groups.slice(0, limit).map(draw));
  const more = [...groups.slice(limit), ...history.sort((a, b) => b.at - a.at)];
  if (more.length) {
    root.child(smallButtonRow(t, "related-more", host.showHistory ? "Show fewer" : `More work and history (${more.length})`, (_e, cx) => {
      host.showHistory = !host.showHistory;
      cx.notify();
    }));
    if (host.showHistory) root.children(more.map(draw));
  }
  return root;
}
