---
name: tidy
description: This skill should be used when a prompt names the herdr-workspaces:tidy skill, asks to tidy a workspace's current note, or, in a Herdr workspace, asks to update the current note or the current state, refresh it, or catch up on where the work stands. Explains how to read the tidy packet, ask what is unclear, rewrite the current note, log decisions, propose demotions and open the proposal for the person to review.
---

# Tidy the current note

A workspace keeps three layers. The current note says what is true now. The decision log records what was decided and what replaced it. The stream holds everything else, such as transcripts, artifacts, commits and cards. A tidy pass reads what the stream gained since the last pass and proposes a new note and any new decisions. You propose, the person reviews, and `hws` applies. You never edit the note or the log or move files yourself.

A pass runs in one of two places. The Tidy button opens a terminal beside the workspace and names the packet in its first prompt. An agent the person is already talking to runs the pass in that same session. Either way, ask here when something is unclear.

Call `hws` by name. Use `~/.local/bin/hws` only when session start says `hws` is not on PATH, or the shell reports command not found.

## Steps

1. Read the packet, starting one if the prompt names none.
2. Offer to adopt existing work the packet lists under `candidates`.
3. Read the current note, every stream item and every live artifact that bears on the note.
4. Check for conflicts against the live artifacts and decisions.
5. Ask the person what the evidence does not settle.
6. Write `proposal.json` and `proposal.md` in the packet's folder.
7. Open `proposal.md` in a page surface and end the turn.
8. On Done, apply the proposal.

## Read the packet

The first prompt names the packet when the Tidy button started the pass. Otherwise run `hws tidy start --here`, which writes a fresh packet and prints its path, and carry on in this session. It sits at `<state>/workspaces/<id>/tidy/packet.json`.

| Field | Use |
|---|---|
| `revision` | Copy this exact value into the proposal. A refreshed packet invalidates earlier proposals |
| `folder` | Where agents run. `[file:PATH]` cites are relative to it |
| `home` | Where the workspace's files live, the same as `folder` unless it has its own |
| `stage` | How to treat options and contradictions, below |
| `places` | Absolute path per role. `null` means the role is unset |
| `writers` | The tool that owns a place, or `null` when `hws` writes it |
| `instructions` | The workspace instructions. Follow them |
| `current` | The note's `path`, whether it `exists`, its `hash`, and the last pass's `tidiedAt` and `covers` |
| `live.artifacts` | Every artifact not yet superseded, including old ones the stream no longer lists |
| `live.decisions` | The decision log's `path` and the entries still `inForce` |
| `live.cards` | Open cards with notes, replies and owner. Reuse existing waiting cards. A possible volunteer remains unconfirmed until the original evidence says otherwise |
| `warnings` | Gaps in session coverage. Explain any that affect the answer |
| `sources` | Optional local source report. Check each relevant suggestion’s path, version, line, quote and scope against the original before proposing a decision. Follow `reviewInputs` on affected deliverables to identify the sections to check. Review possible duplicates before creating a file. Never merge or delete them automatically |
| `since` | Stream items newer than the last pass, by source. An artifact with `editedAt` changed after the last pass. Every card in `since.cards` is Done |
| `candidates` | Up to 40 adoption suggestions. `more` counts omitted suggestions. Use the full source report for connected folders |
| `cutoff` | What the pass covers. `hws` stamps it when writing the note, so leave it alone |

| Stage | Do |
|---|---|
| `discovery` | Keep competing options under Open questions. Log only what the person clearly decided |
| `deciding` | Name each contradiction under Open questions, with cites to both sides |
| `building` | Record decisions, and flag only what contradicts one in force |
| `settled` | Keep the note short, and flag anything that reopens a decision |
| missing | Treat it as `discovery` |

## Adopt existing work

A workspace tracks what `hws` recorded, so other work shows up under `candidates`. Each one has an `origin`.

| `origin` | Means | Do |
|---|---|---|
| `output` | A session of this workspace declared it with `hws output add` | Register it. It is this workspace's own work |
| `place` | A document sits loose in the workspace's artifacts or notes place | Register it. It is this workspace's own work |
| `folder` or `linked`, or a link with none | A folder scan found it, or a document names it | Ask first, and never register one without the person's yes |

Only ask about relevant candidates that need a yes. Use AskUserQuestion when available or ask in chat. Name each by title and path. Keep unrelated sources in place. After you register anything, run `hws tidy start --here` again so the packet lists it.

| Candidate | Register with |
|---|---|
| `kind` `file` | `hws artifact add --file PATH --in-place --title X`, which leaves the file where it is |
| `kind` `link` | `hws artifact add --url URL --title X` |

If you cannot ask, register nothing and read the candidates whose titles bear on the note anyway. Name them in the summary so the person can adopt them later.

## Read the stream

| Source | Read |
|---|---|
| `since.sessions` | Run `hws session read ID --tool codex` for Codex and `hws session read ID --tool claude` for Claude. Read original user turns in sequence. Folder history is read-only. It grants no permission to resume a session or send input. Never parse the JSONL at `transcript` yourself. For Claude, add `--tools` to see tool calls, such as the link of a web document a turn made. For a long session, read the last turns first with `--turns A-B`, where decisions land, then read back far enough to learn what they replaced |
| `since.artifacts` | The file at `path`. A bundle folder holds `prompt.md`, and `comments.md` when someone commented. An item with `type` `note` is a written note, so weigh it like one of the person's own documents |
| `since.commits` | `subject` first. Run `git -C <folder> show --stat <sha>` when the subject is not enough |
| `since.cards` | `notes`, `note`, `report` and `replies` are inline. A Done card's `report` says what happened. Group by `run` and saved session when present. Read each relevant conversation once, even when several cards share it. Follow `hws context --ref card:ID` for linked decisions and outputs |

Read the whole current note when `current.exists` is true. Read only what you need to decide what is true now. You are not writing a log.

Keep existing `[topic:slug]` and `[decision:D-001]` links with the facts they support. Use the same topic slug across related work. Never assume that all cards handled by one agent are about the same subject.

A shared original can govern only its listed scope. Treat a link as unverified until the person authorizes access and you can verify the source. Keep tentative edits and open questions local. Never automatically fetch external links or publish changes. When the person requests access, use the matching reader.

| Artifact | Read it with |
|---|---|
| `type` `link`, a claude.ai artifact | The Artifact tool with `action` `read`. List its published files with `scope` `files` and read any bundled page by `path`. A Claude Doc reads through the Claude Docs connector's `read` tool instead, so use that when the Artifact tool is missing or says the link is a Doc |
| Another `type` `link` | The connector or web tool that reaches it |
| `.pptx`, `.docx`, `.xlsx` or `.pdf` | The matching document skill, or a text extraction when no skill is listed |
| A file with a `<file>.feedback.md` beside it | Read that log too, because it holds the review decisions |

If an unavailable source affects a decision, name it under Open questions. Do not claim its content is unchanged.

## Decide what counts

Exploring is not deciding. Most of a discovery session should change nothing in the log.

| Evidence | Goes in |
|---|---|
| The person accepts a direction, such as "we're going with X" or "we landed on X" | Decisions in force and the log |
| A Done card whose report states a choice | Decisions in force and the log |
| A commit that ships something | Now. Add a decision only when it closes off an alternative that was discussed |
| A question, a "what if", a "maybe" or an option being compared | Open questions |
| A draft artifact | Open questions, never Now |
| A `current` artifact that recommends something against a decision in force | Ask, below |
| Something an assistant suggested and the person did not accept, or set aside with "park that" | Nothing |

Recency settles a conflict only when the newer item clearly reverses the older one. A draft or an exploring session never overrides a decision in force.

For each new fact, ask whether it would leave two live answers to the same question. Compare it with the current note, `live.decisions.inForce` and the titles in `live.artifacts`, and read any live artifact a new decision could contradict.

| Result | Do |
|---|---|
| The new item clearly replaces the old one | Rewrite the note to the new answer. Add a decision with `replaces`. Mark a contradicted artifact `superseded` |
| You cannot tell which holds | Ask, below |

These checks come before the stage rules. Ask about any conflict with a decision in force. Options that touch no decision in force go straight under Open questions, in `discovery` without asking.

Mark an artifact `superseded` when someone acting on it would now do the wrong thing, even if part of it still holds. The log and the note carry the parts that hold.

When a decision replaces another, also rewrite every note line that depended on the old one.

## Ask what is unclear

Before you write the proposal, ask the person with the AskUserQuestion tool when an answer would change the note or the log. A pass asks in the session it runs in, so use `hws ask` only when that tool is missing. Ask about these and nothing else.

- Two sources give different answers and the evidence does not settle which holds.
- You cannot tell whether something is decided or still being explored.
- You cannot tell whether a new artifact replaces an older one.

Ask at most four questions, in one round. Each question stands alone, names the things it asks about and says where each side came from. Offer the concrete answers as options, and explain what each one does to the note. Never ask about wording or format.

Skip this step when the evidence settles everything. When the person says something is still open, it goes under Open questions, citing both sides. When an answer settles a conflict, cite the stream items it settled.

## Write the note

The note has five fixed headings, in this order.

```markdown
# Current

## Goal
- Customers get a receipt they can keep [file:README.md]

## Now
- Sketches and notes open in their own window [commit:ba7d965]

## Decisions in force
- 2026-11-06 The task list is separate from orchestration [commit:2a12556]

## Open questions
- Should partial refunds list only the returned items? [artifact:a1]

## Next
- Pick a panel treatment [file:docs/panel-options.md]
```

- Rewrite the whole note. Never append to the old one.
- Keep each line short, one fact per line, with at least one cite at the end.
- Keep the note to about one screen, 40 lines at most. Detail belongs in artifacts and the log.
- Say only what is true now. Never write "previously", "no longer" or "we used to". The log and history hold the past.
- Start each decision line with the date it was made, `YYYY-MM-DD`.
- Keep the dated lines agents added during sessions when they still hold. Drop a decision once a later one replaces it.
- Point a kept line at another source when this pass supersedes the artifact it cites. Use [decision:D-001] for an existing decision and include its evidence. Preserve topic links across rewrites. A topic alone is not evidence.
- Build Next from `live.cards` and what the stream says comes next.
- Move finished items out of Next. Drop Now lines that stopped being true. Drop an open question once it is answered.
- Add nothing the stream does not support.
- Write for a later reader and never as "I". State what is unknown as a fact about the work.
- Say how strong the evidence is. A rough estimate or a placeholder is never a verified fact, and a page cannot verify itself.

| Cite | Points at |
|---|---|
| `[topic:slug]` | A line of work spanning tasks, decisions and sessions |
| `[decision:D-001]` | A specific choice in the decision log |
| `[card:ID]` | A card on the task list |
| `[session:ID]` | A session id from `since.sessions`, or one the note already cites. Use `[session:codex:ID]` for Codex, and identify the supporting turn in the review |
| `[commit:SHA]` | A short commit sha |
| `[artifact:ID]` | An artifact id |
| `[file:PATH]` | A file, relative to `folder` |

## Log decisions

Add one `decisions` entry for each decision the stream gained. Leave out anything already in `live.decisions.inForce`. Log a decision only when it closes off an alternative or sets a direction others must follow. Corrections and copy edits are not decisions.

| Field | Holds |
|---|---|
| `title` | The decision in one line |
| `why` | The reason, in one to three sentences |
| `decidedAt` | The day it was made, `YYYY-MM-DD`, from the source's own timestamp and never today by default. For a card, use a date its report states, else `updatedAt` |
| `cites` | Cites without brackets, such as `card:t1a2b3` |
| `scope` | Optional single line naming the area this applies to. Preserve the existing scope on a replacement. Leave other scopes intact |
| `replaces` | Ids from `live.decisions.inForce` that this overturns within the same scope. Omit when none |

When `writers.decisions` names another tool, leave `decisions` empty and keep the lines in the note.

## Demote, mark and archive

Demote a file when the new note absorbs it or a decision replaces it, and nobody needs to read it by default. Set `to` to `history`, which is the default place for anything outdated. Use `trash` only for a file with no record value, such as a stray copy.

Never demote the current note, source code, files outside `folder` and `home`, any folder a place names, or a file already under the history place. Change an artifact's `status` instead of demoting its file.

| Proposal field | Holds |
|---|---|
| `demote` | Files to move, each with `to` and a `reason` that cites the line that replaced it |
| `artifacts` | Status changes. Mark `superseded` what a newer artifact or a new decision replaces, and set `supersedes` on a newer artifact |
| `cards` | Done cards the note now covers, to archive |

## Write the proposal

Write both files in the packet's folder.

`proposal.json`:

```json
{
  "version": 1,
  "workspace": "<packet.workspace>",
  "revision": "<packet.revision>",
  "packet": "/abs/packet.json",
  "summary": "What changed since the last pass, in one paragraph for the person",
  "current": "Full text of the new current note",
  "decisions": [{ "title": "Email receipts use HTML", "why": "PDFs fail on older phones", "decidedAt": "2026-11-06", "cites": ["card:t1a2b3"], "replaces": ["D-001"] }],
  "demote": [{ "path": "/abs/docs/panel-options.md", "to": "history", "reason": "Decided Nov 8, see D line" }],
  "artifacts": [{ "id": "a1", "status": "superseded", "supersedes": null }],
  "cards": ["card ids to archive"]
}
```

Use empty arrays when nothing changes. Never substitute a newer revision into an older proposal. After a refresh, check the updated evidence, recreate both files and request review again. The summary stays in the workspace's update log, so say what changed and name any pivot. `proposal.md` holds these sections.

1. The summary.
2. The note as a diff in a `diff` block, from `diff -u old new`. Show the full note when none exists yet.
3. Each new decision with its reason and anything it replaces.
4. Each demotion with its path, destination and reason.
5. Artifact status changes and cards to archive.

## Review and apply

Open the proposal and end the turn.

```bash
hws surface open --type page --file <packet folder>/proposal.md --title "Current note proposal, press Done to apply" --terminal $HC_TERMINAL_ID
```

Tell the person that the note stays as it is until they press Done. Do not poll. The person reads the page and presses Done, and their feedback arrives as your next prompt.

| Feedback | Do |
|---|---|
| `I reviewed proposal.md in Herdr and changed nothing`, or accepts in words | `hws tidy apply --file <packet folder>/proposal.json` |
| Turns down whole parts | Add `--skip` with any of `current`, `decisions`, `demote`, `artifacts`, `cards` |
| `My edited copy of proposal.md`, comments, or asks for changes | Carry the changes into both files and open the page again. `hws tidy apply` reads only `proposal.json` |
| Cancels | `hws tidy stop`, or just end the turn when you started with `--here` |

`hws tidy apply` saves the previous note to history and adds an entry to the update log. It rejects a stale or consumed revision, changed evidence, a moved current note, a card that left Done, or a conflicting replacement. If validation fails, refresh the packet and get a fresh review before applying. Skipping the note preserves its earlier coverage. When apply succeeds, report what it printed and end the turn.
