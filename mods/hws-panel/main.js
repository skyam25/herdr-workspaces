// The current workspace: what it is, what is open and what it made.
// One copy runs per use. A pane shows the panel, a dialog copy shows the close
// decision or Promote, a `mod.open` copy toggles the pane and closes itself, a
// layout block with `view: "sidebar"` shows the Workspaces section, and a popup
// copy shows the workspace menu, a space's menu, the stage menu or an artifact's menu.
// Dialog copies also show Unfiled work and move a surface or artifact to a workspace.

import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { agents, panes, spaces, focused, props, exec, hc, theme, run, openOverlay, closeOverlay, readTextFile, shared, setShared, watchFolder } from "herdr";
import { hws, message, submitDialog, openWorkspaceForm, checkFolder, fillParent, makeInput, focusField, formKeys, dialogRoot, dialogFooter, labeled, field, areaField, button, folderRow, problemLine, tilde } from "./hws.js";
import { evidenceLines, initProject, renderProject } from "./project.js";
import { initSearch, openSearch } from "./search.js";
import { SurfaceDock, dockView } from "./dock.js";
import { Navigation } from "./navigation.js";
import { initSwitcher, renderPicker } from "./picker.js";
import { startSidebar, drawSidebar } from "./sidebar.js";
import { everyWhileShown } from "./visible.js";
import { initRename, renderConfirm, renderRename, renderRowMenu, renderStageMenu } from "./rowmenu.js";
import { ROLES, ROLE_DEFAULTS, SUGGEST_PROMPT, agentName, noteLines, lifetimeLabel, placeRows, resolvePath, taskCounts, typeLabel, validScratchReport, validStatus, SCRATCH_GROUPS } from "./context.js";
import { openCite, openExternally, revealPath, showBoard } from "./cites.js";
import { renderArtifactMenu } from "./artifactmenu.js";
import { initMoveSpace, initSpaceMenu, renderMoveSpace, renderSpaceMenu, spaceRef } from "./spacemenu.js";
import { initMoveItem, initUnfiled, renderMoveItem, renderUnfiled } from "./unfiled.js";
import { agentsSection, artifactsSection, currentSection, headerSection, historySection, relatedSection, notesSection, placesSection, readerView, recordSection, scratchView, sectionTitle, sinceSection } from "./sections.js";

const MOD = "hws-panel";
const REFRESH_MS = 20000;
const INSTRUCTIONS_HINT = "How agents should work and organize context here.";

// A plain space offers at most this many workspaces that hold its folder.
const MATCH_LIMIT = 3;

const openDialog = (width, height, dialogProps) => openOverlay({ mod: MOD, kind: "dialog", modal: true, width, height, props: dialogProps });

// Reading the panel must never create the workspace's scratch directory.
async function scratchInfo(scratch) {
  if (!scratch) return {};
  const found = await exec("test", ["-d", scratch]).catch(() => null);
  return { scratch, scratchExists: found?.code === 0 };
}

export default class Panel extends View {
  init(_props, cx) {
    const p = props() ?? {};
    this.view = p.view ?? (p.overlay ? "toggle" : "panel");
    this.busy = null;
    this.problem = null;
    this.handle = cx.focus_handle();
    this.values = {};
    this.inputs = {};
    this.focusedField = null;

    if (this.view === "toggle") {
      cx.spawn(async () => this.toggle());
    } else if (this.view === "sidebar") {
      this.dock = new SurfaceDock();
      this.sidebar = startSidebar(cx);
      this.navigation = new Navigation(this.sidebar, cx, openSearch);
    } else if (this.view === "dock") {
      // The sidebar holds the connection while the slot is hidden.
    } else if (this.view === "catch-up" || this.view === "connections") {
      initProject(this, cx, p);
    } else if (this.view === "search") {
      initSearch(this, cx, p);
    } else if (this.view === "switcher") {
      initSwitcher(this, cx, p);
    } else if (this.view === "promote") {
      const submit = (cx) => this.promote(cx);
      makeInput(this, "name", { value: p.name ?? "", placeholder: "Untitled workspace", submit });
      makeInput(this, "folder", { submit });
      fillParent(this, cx);
      focusField(this, "name", cx);
    } else if (this.view === "add-space") {
      makeInput(this, "name", { placeholder: "Space name", submit: (cx) => this.addSpace(cx) });
      focusField(this, "name", cx);
    } else if (this.view === "instructions") {
      makeInput(this, "instructions", { rows: 9, value: p.instructions ?? "", placeholder: INSTRUCTIONS_HINT });
      focusField(this, "instructions", cx);
    } else if (this.view === "rename") {
      initRename(this, cx);
    } else if (this.view === "space-menu") {
      initSpaceMenu(this, cx);
    } else if (this.view === "move-space") {
      initMoveSpace(this, cx);
    } else if (this.view === "unfiled") {
      initUnfiled(this, cx);
    } else if (this.view === "move-item") {
      initMoveItem(this, cx);
    } else if (this.view === "row-menu" || this.view === "stage-menu" || this.view === "artifact-menu") {
      // The menu draws from its props.
    } else if (this.view === "decide" || this.view === "confirm") {
      this.handle.focus();
    } else {
      this.manifests = null;
      this.spaceId = focused()?.space ?? null;
      this.lastAgent = new Map(p.terminal && this.spaceId ? [[this.spaceId, p.terminal]] : []);
      this.note = null;
      this.context = null;
      this.tasks = null;
      this.tasksAsk = 0;
      this.agentLog = null;
      this.agentsAsk = 0;
      this.showAllAgents = false;
      this.contextTrail = [];
      this.relatedAt = shared("hws.related")?.at;
      this.showHistory = false;
      this.match = null;
      this.folded = new Set();
      this.expandedLists = new Set();
      this.showRounds = new Set();
      this.showAllBacklog = false;
      this.showPlaces = false;
      this.showWholeNote = false;
      this.reading = null;

      // GPUI creates input state only outside render, so each role's input is made once here.
      this.placeSaved = Object.fromEntries(ROLES.map((role) => [role, ""]));
      for (const role of ROLES) makeInput(this, `place-${role}`, { placeholder: ROLE_DEFAULTS[role], submit: (cx) => this.savePlace(this.placesFor, role, cx) });
      this.placesFor = null;
      this.watching = new Map();
      this.refresh(cx);
      everyWhileShown(cx, REFRESH_MS, (cx) => this.refresh(cx));
    }
  }

  // Runs from `mod.open:hws-panel`. Closes the tab's panel, or opens one beside the terminal.
  toggle() {
    const f = focused();
    const seated = panes().find((p) => p.mod === MOD && p.tab === f?.tab);
    closeOverlay(props().overlay);
    if (seated) {
      run("pane.close", { pane: seated.pane });
      return;
    }
    const anchor = f?.pane ?? panes().find((p) => p.tab === f?.tab && p.terminal)?.pane;
    if (!anchor) return;
    run("pane.split", { direction: "right", pane: anchor, mod: MOD, props: f?.terminal ? { terminal: f.terminal } : {} });
    if (f?.terminal) run("pane.focus", { terminal: f.terminal });
  }

  refresh(cx) {
    if (this.fetching) {
      this.fetchAgain = true;
      return;
    }
    this.fetching = true;
    cx.spawn(async (cx) => {
      try {
        this.manifests = await hws(["list"]);
        this.problem = null;

        // The list paints first, so slow context calls cannot hold up the panel.
        cx.notify();
        const workspace = this.manifests.find((m) => m.spaces.includes(this.spaceId));
        this.loadTasks(workspace, cx);
        this.loadAgents(workspace, cx);
        if (!workspace) this.match = await this.loadMatch(this.spaceId);
        this.context = await this.loadContext(workspace);
        if (workspace && workspace.kind !== "throwaway") this.syncPlaces(workspace);
      } catch (e) {
        this.problem = message(e);
      }
      this.fetching = false;
      if (this.fetchAgain) {
        this.fetchAgain = false;
        this.refresh(cx);
      }
      cx.notify();
    });
  }

  // What the context sections read. A kept workspace reads `hws tidy status`,
  // which carries the `--line` sentence and every resolved place, then the
  // current note. A throwaway reads its scratch folder, which a reopen records
  // in `places` because `folder` then names the recreated empty folder.
  async loadContext(workspace) {
    if (!workspace) return null;
    if (workspace.kind === "throwaway") {
      const { path } = placeRows(workspace).find((row) => row.role === "scratch");
      const scratch = path ? resolvePath(path, workspace.folder) : workspace.folder;
      return { workspaceId: workspace.id, ...await scratchInfo(scratch) };
    }
    let status = null;
    let statusProblem = null;
    try {
      status = validStatus(await hws(["tidy", "status", "--workspace", workspace.id]));
    } catch (e) {
      statusProblem = message(e);
    }

    // `hws place current` creates nothing, so it can stand in when status fails.
    const fallback = status ? null : await hws(["place", "current", "--workspace", workspace.id]).catch(() => null);
    const currentPath = status?.places?.current ?? fallback?.path ?? null;
    const [text, scratch] = await Promise.all([
      currentPath ? readTextFile(currentPath).catch(() => null) : null,
      scratchInfo(status?.places?.scratch),
    ]);
    return {
      workspaceId: workspace.id,
      ...scratch,
      status,
      statusProblem,
      line: typeof status?.line === "string" ? status.line : "",
      currentPath,
      current: typeof text === "string" ? noteLines(text) : null,
    };
  }

  // Runs beside the context, so a slow task list never holds up the panel.
  // Only the newest answer lands.
  loadTasks(workspace, cx) {
    if (!workspace?.board || workspace.kind === "throwaway") {
      this.tasks = null;
      return;
    }
    this.tasksAsk += 1;
    const ask = this.tasksAsk;
    cx.spawn(async (cx) => {
      const list = await hws(["todo", "list", "--space", workspace.board.space, "--counts"]).catch(() => null);
      if (ask !== this.tasksAsk) return;
      this.tasks = { workspaceId: workspace.id, counts: list ? list.counts ?? taskCounts(list.items) : null };
      cx.notify();
    });
  }

  // Runs beside the context like the task list. A failure keeps the last answer.
  loadAgents(workspace, cx) {
    if (!workspace) {
      this.agentLog = null;
      return;
    }
    this.agentsAsk += 1;
    const ask = this.agentsAsk;
    cx.spawn(async (cx) => {
      const answer = await hws(["agents", "--workspace", workspace.id, ...(workspace.kind === "throwaway" ? [] : ["--context"])]).catch(() => null);
      if (ask !== this.agentsAsk || !Array.isArray(answer?.agents)) return;
      this.agentLog = { workspaceId: workspace.id, agents: answer.agents, entries: answer.context ?? [], error: answer.contextError };
      cx.notify();
    });
  }

  // The workspaces whose folder holds a plain space's folder. A failure offers none.
  async loadMatch(spaceId) {
    if (!spaceId) return null;
    const answer = await hws(["space", "match", "--space", spaceId]).catch(() => null);
    const candidates = Array.isArray(answer?.candidates) ? answer.candidates.slice(0, MATCH_LIMIT) : [];
    return { spaceId, candidates };
  }

  joinWorkspace(candidate, cx) {
    const space = this.spaceId;
    this.act(`join-${candidate.id}`, async (cx) => {
      await hws(["space", "move", "--space", space, "--workspace", candidate.id]);
      this.refresh(cx);
    }, cx);
  }

  // Shows Tasks once the Board exists, as the sidebar's Add tasks does.
  addTasks(workspace, cx) {
    this.act("add-tasks", async (cx) => {
      showBoard(await hws(["board", "add", "--workspace", workspace.id]));
      this.refresh(cx);
    }, cx);
  }

  // Reloads when this workspace's manifest changes. Surfaces write constantly
  // under the same folder, so other paths are ignored. A missing folder ends
  // the watch, and the next render arms it again. Switching folders cancels
  // the old watch, because pending watches share a limit of 64 folders.
  watch(dir, cx) {
    this.watchDir = dir;
    for (const [other, pending] of this.watching) if (other !== dir) pending?.cancel?.();
    if (this.watching.has(dir)) return;
    this.watching.set(dir, null);
    cx.spawn(async (cx) => {
      try {
        while (this.watchDir === dir) {
          const pending = watchFolder(dir);
          this.watching.set(dir, pending);
          const changed = await pending;
          if (this.watchDir === dir && changed.some((p) => p === dir || p.endsWith("/workspace.json"))) this.refresh(cx);
        }
      } catch {
        // The timer keeps the panel current without a watch.
      }
      this.watching.delete(dir);
    });
  }

  // Runs one action at a time. `work` may return a note to show when it finishes.
  act(key, work, cx) {
    if (this.busy) return;
    this.busy = key;
    this.note = null;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const text = await work(cx);
        this.note = text ? { text, isError: false } : null;
      } catch (e) {
        this.note = { text: message(e), isError: true };
      }
      this.busy = null;
      cx.notify();
    });
  }

  // The agent a new surface attaches to. The panel takes focus when clicked,
  // so the last agent focused in this space stands in for the focused one.
  trackAgent(spaceId) {
    const f = focused();
    const inSpace = agents().filter((a) => a.space === spaceId);
    const now = inSpace.find((a) => a.focused) ?? inSpace.find((a) => a.address === f?.terminal);
    if (now) this.lastAgent.set(spaceId, now.address);
    return inSpace.find((a) => a.address === this.lastAgent.get(spaceId)) ?? null;
  }

  // Shows the first candidate file that can be read. A newer open wins over a slow read.
  openReader({ candidates, ...reading }, cx) {
    const opened = { ...reading, text: null, isLoading: true };
    this.reading = opened;
    this.note = null;
    cx.notify();
    cx.spawn(async (cx) => {
      let text = null;
      for (const path of candidates) {
        text = await readTextFile(path).catch(() => null);
        if (typeof text === "string") break;
      }
      opened.text = typeof text === "string" ? text : null;
      opened.isLoading = false;
      cx.notify();
    });
  }

  closeReader(cx) {
    this.reading = null;
    this.note = null;
    cx.notify();
  }

  reveal(path, cx) {
    this.act(`reveal-${path}`, () => revealPath(path), cx);
  }

  compareRound(round, cx) {
    const workspace = this.manifests.find(w => w.spaces.includes(this.spaceId));
    if (!workspace) return;
    const reading = { title: "Changes since review", reveal: round.file, isLoading: true };
    this.reading = reading;
    cx.notify();
    cx.spawn(async cx => {
      try {
        const result = await hws(["artifact", "changes", round.id, "--workspace", workspace.id]);
        const warning = "The file has changed since Done. Check earlier comments against the current text.";
        const fence = "~".repeat(Math.max(3, ...(result.diff.match(/~+/g) ?? []).map(s => s.length + 1)));
        reading.text = result.changed ? [warning, fence + "diff", result.diff, fence,
          result.truncated ? "Showing the first 24,000 characters." : ""].join("\n") : "No changes since this review.";
      } catch (e) {
        reading.text = message(e);
      }
      reading.isLoading = false;
      cx.notify();
    });
  }

  projectDialog(view, workspace) {
    openDialog(530, 505, { view, name: workspace.name, workspace: workspace.id, folder: workspace.folder,
      space: this.spaceId, board: workspace.board?.space, settings: workspace.catchUp,
      files: workspace.organizedFolders ?? [], history: workspace.historyFolders ?? [], startup: !!workspace.autoContext });
  }

  previewEvidence(workspace, cx, session) {
    const reading = { title: session ? "Conversation history" : "Workspace brief", isLoading: true };
    this.reading = reading;
    cx.notify();
    cx.spawn(async cx => {
      try {
        const result = await hws([...(session ? ["session", "read", session, "--tool", "codex", "--turns", "1-12"] : ["catch-up"]), "--workspace", workspace.id]);
        const text = session ? [result.count > 12 ? "Showing the first 12 turns." : "", ...result.turns.map(turn =>
          "You · " + turn.prompt + "\nCodex · " + turn.reply)] : evidenceLines(result);
        const full = text.filter(Boolean).join("\n\n");
        const body = full.length > 24000 ? full.slice(0, 23900) + "\nPreview shortened. Search the workspace for more." : full;
        const fence = "~".repeat(Math.max(3, ...(body.match(/~+/g) ?? []).map(s => s.length + 1)));
        reading.text = fence + "\n" + body + "\n" + fence;
      } catch (e) { reading.text = message(e); }
      reading.isLoading = false;
      cx.notify();
    });
  }

  searchWorkspace(workspace) {
    openSearch(workspace, this.spaceId);
  }

  recordRelated() {
    const pane = panes().find(p => p.tab === focused()?.tab && p.mod === MOD);
    if (!pane) return;
    this.relatedAt = Date.now();
    setShared("hws.related", { pane: pane.pane, ref: this.contextTrail.at(-1) ?? null, at: this.relatedAt });
  }

  citeAction(cite, workspace, cx) {
    if (cite.readOnly) return this.previewEvidence(workspace, cx, cite.value);
    if (cite.kind === "topic" || cite.kind === "decision") {
      this.contextTrail = [cite.kind + ":" + cite.value];
      this.recordRelated();
      cx.notify();
      return;
    }
    this.act(`cite-${cite.kind}-${cite.value}`, () => openCite(cite, { workspace, target: this.trackAgent(this.spaceId), space: this.spaceId }), cx);
  }

  openCurrent(target, cx) {
    const file = this.context?.currentPath;
    if (!file) return;
    if (!target) {
      this.openReader({ title: "Current note", candidates: [file], reveal: file }, cx);
      return;
    }
    this.act("open-current", async (cx) => {
      await hws(["surface", "open", "--type", "note", "--file", file, "--terminal", target.address]);
      this.refresh(cx);
    }, cx);
  }

  // The workspace stops counting the session. `hws agent add` brings it back.
  dropAgent(workspace, agent, cx) {
    this.act(`drop-${agent.session}`, async (cx) => {
      await hws(["agent", "remove", "--session", agent.session, "--workspace", workspace.id]);
      this.refresh(cx);
      return "Removed the session from this workspace. Its transcript stays.";
    }, cx);
  }

  // With a pass already live, hws asks it to read the packet again.
  startTidy(workspace, cx) {
    this.act("tidy", async (cx) => {
      const seat = panes().find((p) => p.mod === MOD && p.tab === focused()?.tab);
      const { started } = (await hws(["tidy", "start", "--workspace", workspace.id, ...(seat ? ["--pane", seat.pane] : [])])) ?? {};
      this.refresh(cx);
      return started === false ? "Asked the tidy pass to read the packet again." : "Tidy started in a terminal. Answer any questions there.";
    }, cx);
  }

  // Fills the fields from the manifest. Another workspace replaces every field.
  // A value saved elsewhere replaces a field unless it holds an unsaved edit.
  syncPlaces(workspace) {
    const isNew = this.placesFor !== workspace.id;
    this.placesFor = workspace.id;
    for (const row of placeRows(workspace)) {
      const key = `place-${row.role}`;
      const saved = this.placeSaved[row.role];
      if (isNew || (saved !== row.path && this.values[key] === saved)) {
        this.inputs[key].set_value(row.path);
        this.values[key] = row.path;
      }
      this.placeSaved[row.role] = row.path;
    }
  }

  // An empty field drops the role from the manifest, so it falls back to its default.
  savePlace(workspaceId, role, cx) {
    const key = `place-${role}`;
    const path = this.values[key].trim();
    if (!workspaceId || path === this.placeSaved[role]) return;
    this.act(key, async (cx) => {
      await hws(["set", "--workspace", workspaceId, "--place", `${role}=${path}`]);
      this.placeSaved[role] = path;
      this.values[key] = path;
      this.refresh(cx);
      return path ? `Saved the ${role} place.` : `Cleared the ${role} place.`;
    }, cx);
  }

  suggestPlaces(target, cx) {
    if (!target) return;
    this.act("suggest-places", async () => {
      const r = await hc(["send", target.address, SUGGEST_PROMPT]);
      if (r.code !== 0) throw new Error(r.stderr.trim() || `Could not send to ${target.address}.`);
      return `Asked ${agentName(target)} to propose places.`;
    }, cx);
  }

  openScratch(workspace, context, cx) {
    this.act("open-scratch", async (cx) => {
      if (context.scratchExists) return openExternally(context.scratch);
      const place = await hws(["place", "scratch", "--workspace", workspace.id]);
      this.refresh(cx);
      if (!place?.path) throw new Error("No scratch folder is configured.");
      return openExternally(place.path);
    }, cx);
  }

  // Each scan owns its own view. A late response cannot replace a newer
  // request or take the user back into a review they have already closed.
  reviewScratch(workspace, cx) {
    const review = { workspaceId: workspace.id, isLoading: true, expanded: new Set(), limits: {} };
    this.reading = { review };
    this.note = null;
    cx.notify();
    cx.spawn(async cx => {
      try {
        const report = await hws(["scratch", "review", "--workspace", workspace.id]);
        if (!validScratchReport(report, workspace.id)) {
          throw new Error("Could not verify this workspace’s scratch review.");
        }
        review.report = report;
        const first = Object.keys(SCRATCH_GROUPS).find(key => report.groups[key].count);
        if (first) review.expanded.add(first);
      } catch (e) {
        review.error = message(e) || "Could not review the scratch folder.";
      }
      review.isLoading = false;
      cx.notify();
    });
  }

  openPromote(workspace) {
    openDialog(460, 270, { view: "promote", workspace: workspace.id, name: workspace.name });
  }

  openInstructions(workspace) {
    openDialog(520, 340, { view: "instructions", workspace: workspace.id, instructions: workspace.instructions ?? "" });
  }

  // Runs in the instructions dialog.
  saveInstructions(cx) {
    submitDialog(this, "instructions", () => hws(["set", "--workspace", props().workspace, "--instructions", this.values.instructions.trim()]), cx);
  }

  renderInstructions(t) {
    return dialogRoot(t, "hws-instructions")
      .child(
        v_flex()
          .flex_1()
          .min_h(0)
          .p(18)
          .gap(12)
          .child(div().text_size(15).font_semibold().child("Workspace instructions"))
          .child(div().text_size(11.5).text_color(t.dim).child("Agents read these when a session starts in this workspace."))
          .child(areaField(t, this, "instructions"))
          .when(Boolean(this.problem), (el) => el.child(problemLine(t, this.problem))),
      )
      .child(
        dialogFooter()
          .child(button(t, "cancel", "Cancel", false, () => closeOverlay(props().overlay)))
          .child(button(t, "save-instructions", this.busy ? "Saving…" : "Save", true, (_e, cx) => this.saveInstructions(cx), !this.busy)),
      );
  }

  // Runs in the decide dialog.
  decide(flag, cx) {
    submitDialog(this, flag, () => hws(["close", "--workspace", props().workspace, `--${flag}`]), cx);
  }

  // Runs in the Promote dialog.
  promote(cx) {
    submitDialog(this, "promote", async () => {
      const path = await checkFolder(this.values.folder);
      await hws(["promote", "--workspace", props().workspace, "--name", this.values.name.trim() || "Untitled workspace", "--folder", path]);
    }, cx);
  }

  // Runs in the Add space dialog.
  addSpace(cx) {
    const name = this.values.name.trim();
    submitDialog(this, "add", async () => {
      await hws(["space", "add", "--workspace", props().workspace, ...(name ? ["--name", name] : [])]);
    }, cx);
  }

  moveSpace(space, cx) {
    submitDialog(this, `move-${space.id}`, async () => {
      await hws(["space", "move", "--space", space.id, "--workspace", props().workspace]);
    }, cx);
  }

  // Shown only while something is open.
  surfacesSection(t, workspace) {
    const surfaces = workspace.surfaces ?? [];
    if (surfaces.length === 0) return null;
    const livePanes = new Set(panes().map((p) => p.pane));
    const drafts = new Set((shared("hws-pane.boards") ?? []).filter((b) => !b.open).map((b) => b.id));
    const owner = (s) => (s.terminal ? agents().find((a) => a.address === s.terminal) : null);
    const now = Date.now();
    const detail = (s) => [typeLabel(s.type), owner(s) ? agentName(owner(s)) : !s.terminal && "standalone", drafts.has(s.id) && "draft", lifetimeLabel(s, now)].filter(Boolean).join(" · ");
    return v_flex()
      .flex_none()
      .gap(1)
      .child(sectionTitle(t, "Open now"))
      .children(
        surfaces.map((s) =>
          h_flex()
            .id(`surface-${s.id}`)
            .h(24)
            .px(8)
            .gap(8)
            .items_center()
            .rounded(6)
            .when(livePanes.has(s.pane), (el) => el.cursor_pointer().hover((st) => st.bg(t.hover)).on_click(() => run("pane.focus", { pane: s.pane })))
            .when(Boolean(s.host), (el) => el.cursor_pointer().hover((st) => st.bg(t.hover)).on_click(() => { hws(["surface", "resume", "--id", s.id]).catch(() => {}); }))
            .child(div().flex_1().min_w(0).truncate().child(!s.title || s.title === s.type ? typeLabel(s.type) : s.title))
            .child(div().flex_none().text_size(11).text_color(t.dim).child(detail(s))),
        ),
      );
  }

  // Keep files in reach even when the current note spans several screens.
  renderWorkspace(t, workspace) {
    const view = { t, host: this, workspace, target: this.trackAgent(this.spaceId), now: Date.now() };
    if (this.reading?.review?.workspaceId === workspace.id) return scratchView(view, this.reading.review);
    if (this.reading?.review) this.reading = null;
    if (this.reading) return readerView(view);
    const isThrowaway = workspace.kind === "throwaway";
    const open = this.surfacesSection(t, workspace);
    const related = isThrowaway ? null : relatedSection(view);
    const sections = (isThrowaway ? [recordSection(view), open] : [
      this.contextTrail.length ? related : null,
      notesSection(view), artifactsSection(view), open,
      this.contextTrail.length ? null : related,
      currentSection(view), sinceSection(view), agentsSection(view), historySection(view), placesSection(view),
    ]).filter(Boolean);
    return v_flex()
      .id("hws-panel")
      .size_full()
      .min_h(0)
      .bg(t.background)
      .text_color(t.foreground)
      .text_size(13)
      .child(headerSection(view))
      .child(
        v_flex()
          .id("hws-panel-body")
          .flex_1()
          .min_h(0)
          .overflow_y_scrollbar()
          .p(10)
          .children(sections.map((section, i) => v_flex().flex_none().when(i > 0, (el) => el.mt(8).pt(8).border_t(1).border_color(t.border)).child(section))),
      )
      .when(Boolean(this.note), (el) => el.child(this.noteLine(t)));
  }

  noteLine(t) {
    return div().flex_none().px(14).py(4).text_size(11).text_color(this.note.isError ? t.blocked : t.dim).whitespace_normal().child(this.note.text);
  }

  messageRoot(t) {
    return v_flex().id("hws-panel").size_full().min_h(0).p(14).gap(12).bg(t.background).text_color(t.dim).text_size(13);
  }

  renderMessage(t, text) {
    return this.messageRoot(t).child(text);
  }

  // A plain space. When workspaces hold its folder, it offers to join one.
  // Opening a suggestion leaves the current space outside the workspace.
  renderOutside(t) {
    const match = this.match?.spaceId === this.spaceId ? this.match : null;
    const candidates = match?.candidates ?? [];
    const text = candidates.length ? "Suggested for this folder" : "Keep working here or create a workspace.";
    const space = this.spaceId;
    const actions = (c) => {
      const available = () => {
        const ws = this.manifests.find(m => m.id === c.id && !m.archived);
        return ws?.spaces?.find(id => id !== ws.board?.space && spaces().some(s => s.id === id && !s.machine));
      };
      const controls = h_flex().items_center().gap(6)
        .when(Boolean(available()), el => el.child(button(t, "open-" + c.id, "Open", candidates.length === 1, () => {
          const target = available();
          if (target && focused()?.space === space) run("space.select", { id: target });
        }, !this.busy).tooltip("Switch workspaces and leave this space here")))
        .child(button(t, "join-" + c.id, this.busy === "join-" + c.id ? "Adding…" : "Add this space", false, (_e, cx) => {
          if (focused()?.space === space && this.spaceId === space) this.joinWorkspace(c, cx);
        }, !this.busy).tooltip("Add this space and all its tabs to " + c.name + ". Folder permissions stay the same."));
      return v_flex().gap(4).flex_none()
        .child(div().id("suggestion-" + c.id).truncate().font_medium().text_color(t.foreground).tooltip(c.name).child(c.name))
        .child(div().id("suggestion-path-" + c.id).truncate().text_ellipsis_middle().text_size(11).tooltip(c.folder).child(tilde(c.folder)))
        .child(controls);
    };
    return this.messageRoot(t).overflow_y_scrollbar()
      .child(
        v_flex()
          .gap(4)
          .child(div().id("outside-title").text_size(11.5).font_medium().text_color(t.dim).child("Not in a workspace"))
          .child(div().text_color(t.muted).whitespace_normal().child(text)),
      )
      .child(
        v_flex()
          .flex_none().gap(12)
          .children(candidates.map(actions))
          .child(h_flex().child(button(t, "new-workspace", "Create workspace here…", false, () => openWorkspaceForm(spaceRef(space)), Boolean(space)))),
      )
      .when(Boolean(this.note), (el) => el.child(div().text_size(11).text_color(this.note.isError ? t.blocked : t.dim).whitespace_normal().child(this.note.text)));
  }

  renderPanel(t, cx) {
    const f = focused();
    const spaceId = f?.space ?? null;
    if (spaceId !== this.spaceId) {
      this.spaceId = spaceId;
      this.contextTrail = [];
      this.showAllAgents = false;
      this.showHistory = false;
      this.note = null;
      this.folded = new Set();
      this.expandedLists = new Set();
      this.showRounds = new Set();
      this.showAllBacklog = false;
      this.showPlaces = false;
      this.showWholeNote = false;
      this.reading = null;
      this.refresh(cx);
    }
    if (this.problem) return this.renderMessage(t, this.problem);
    if (this.manifests === null) return this.renderMessage(t, "Loading…");
    const workspace = this.manifests.find((m) => m.spaces.includes(spaceId));
    if (!workspace) return this.renderOutside(t);
    const dest = shared("hws.related");
    if (dest?.pane && dest.pane === f?.pane && dest.at !== this.relatedAt) {
      this.relatedAt = dest.at;
      this.contextTrail = dest.ref ? [dest.ref] : [];
      this.reading = null;
    }
    this.watch(workspace.dir, cx);
    return this.renderWorkspace(t, workspace);
  }

  renderAddSpace(t) {
    const members = props().spaces ?? [];
    const movable = spaces().filter((s) => !s.machine && !members.includes(s.id));
    const moveRow = (s) => h_flex()
      .id(`move-${s.id}`)
      .h(32)
      .flex_none()
      .px(8)
      .gap(8)
      .items_center()
      .rounded(6)
      .cursor_pointer()
      .hover((st) => st.bg(t.hover))
      .on_click((_e, cx) => this.moveSpace(s, cx))
      .child(svg("mods/workspace-chrome/terminal.svg").size(12).flex_none().text_color(t.dim))
      .child(div().flex_1().min_w(0).truncate().child(s.name))
      .child(div().flex_none().text_size(11.5).text_color(t.dim).child(`${s.tabs.length} ${s.tabs.length === 1 ? "tab" : "tabs"}`));

    return dialogRoot(t, "hws-add-space")
      .track_focus(this.handle)
      .on_key_down(formKeys(this, () => closeOverlay(props().overlay)))
      .child(
        v_flex()
          .id("hws-add-space-body")
          .flex_1()
          .min_h(0)
          .overflow_y_scrollbar()
          .p(18)
          .gap(12)
          .child(div().text_size(15).font_semibold().child(`Add a space to ${props().name}`))
          .child(labeled(t, "New space", field(t, this, "name")))
          .when(movable.length > 0, (el) => el.child(labeled(t, "Or move an open space here", v_flex().children(movable.map(moveRow)))))
          .when(Boolean(this.problem), (el) => el.child(problemLine(t, this.problem))),
      )
      .child(
        dialogFooter()
          .child(button(t, "cancel", "Cancel", false, () => closeOverlay(props().overlay)))
          .child(button(t, "add-space-yes", this.busy === "add" ? "Adding…" : "Add space", true, (_e, cx) => this.addSpace(cx), !this.busy)),
      );
  }

  renderDecide(t) {
    const p = props() ?? {};
    const artifacts = p.artifacts ?? [];
    return dialogRoot(t, "hws-decide")
      .track_focus(this.handle)
      .on_key_down((e, cx) => {
        if (e.key !== "escape") return;
        closeOverlay(props().overlay);
        cx.stop_propagation();
      })
      .child(
        v_flex()
          .flex_none()
          .p(18)
          .pb(10)
          .gap(4)
          .child(div().text_size(15).font_semibold().child(`Close ${p.name ?? "this throwaway"}?`))
          .child(div().text_color(t.muted).whitespace_normal().child("This throwaway made these. Keep leaves them on disk. Trash moves them to the macOS Trash.")),
      )
      .child(
        v_flex()
          .id("hws-decide-list")
          .flex_1()
          .min_h(0)
          .overflow_y_scrollbar()
          .px(18)
          .gap(4)
          .children(
            artifacts.map((a) =>
              h_flex()
                .flex_none()
                .gap(8)
                .child(div().flex_1().min_w(0).truncate().child(a.title || a.id))
                .child(div().flex_none().text_size(11).text_color(t.dim).child(typeLabel(a.type))),
            ),
          )
          .when(Boolean(p.scratch), (el) =>
            el.child(
              h_flex()
                .flex_none()
                .gap(8)
                .child(div().flex_none().child("Scratch folder"))
                .child(div().flex_1().min_w(0).truncate().text_size(11).text_color(t.dim).child(tilde(p.scratch))),
            ),
          ),
      )
      .when(Boolean(this.problem), (el) => el.child(div().flex_none().px(18).pt(8).child(problemLine(t, this.problem))))
      .child(
        dialogFooter()
          .child(button(t, "cancel", "Cancel", false, () => closeOverlay(props().overlay)))
          .child(button(t, "trash", this.busy === "trash" ? "Moving…" : "Trash", false, (_e, cx) => this.decide("trash", cx), !this.busy))
          .child(button(t, "keep", this.busy === "keep" ? "Keeping…" : "Keep", true, (_e, cx) => this.decide("keep", cx), !this.busy)),
      );
  }

  renderPromote(t) {
    return dialogRoot(t, "hws-promote")
      .track_focus(this.handle)
      .on_key_down(formKeys(this, () => closeOverlay(props().overlay)))
      .child(
        v_flex()
          .id("hws-promote-body")
          .flex_1()
          .min_h(0)
          .overflow_y_scrollbar()
          .p(18)
          .gap(12)
          .child(div().text_size(15).font_semibold().child("Promote to a workspace"))
          .child(labeled(t, "Name", field(t, this, "name")))
          .child(labeled(t, "Folder", folderRow(t, this)))
          .when(Boolean(this.problem), (el) => el.child(problemLine(t, this.problem))),
      )
      .child(
        dialogFooter()
          .child(button(t, "cancel", "Cancel", false, () => closeOverlay(props().overlay)))
          .child(button(t, "promote-yes", this.busy ? "Promoting…" : "Promote", true, (_e, cx) => this.promote(cx), !this.busy)),
      );
  }

  render(cx) {
    const t = theme();
    if (this.view === "toggle") return div();
    if (this.view === "dock") return dockView(t);
    if (this.view === "sidebar") {
      this.dock.observe(cx);
      this.navigation.observe();
      return drawSidebar(this.sidebar, cx);
    }
    if (this.view === "catch-up" || this.view === "connections") return renderProject(this, t);
    if (this.view === "switcher" || this.view === "search") return renderPicker(t, this);
    if (this.view === "decide") return this.renderDecide(t);
    if (this.view === "promote") return this.renderPromote(t);
    if (this.view === "add-space") return this.renderAddSpace(t);
    if (this.view === "instructions") return this.renderInstructions(t);
    if (this.view === "row-menu") return renderRowMenu(t);
    if (this.view === "stage-menu") return renderStageMenu(t);
    if (this.view === "artifact-menu") return renderArtifactMenu(t, this);
    if (this.view === "rename") return renderRename(t, this);
    if (this.view === "confirm") return renderConfirm(t, this);
    if (this.view === "space-menu") return renderSpaceMenu(t, this);
    if (this.view === "move-space") return renderMoveSpace(t, this);
    if (this.view === "unfiled") return renderUnfiled(t, this);
    if (this.view === "move-item") return renderMoveItem(t, this);
    return this.renderPanel(t, cx);
  }
}
