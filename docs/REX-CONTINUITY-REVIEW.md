# Can Herdr pick up a project where you left it?

**Pre-fix baseline.** See the [follow-up results](CONTINUITY-BENCHMARK.md) and [panel recommendations](WORKSPACE-PANEL.md) for current behavior.

December 24, 2026 · Review of the working trees for Herdr Workspaces and Rex Workspaces

**Keep Herdr’s native panel and workspace model. Prioritize the reliability of the current note, then make earlier conversations and source changes easy to find.** Herdr already groups work across folders and can follow explicit references. The largest gap appears when the user has done no filing and asks for a deliverable in a fresh session.

The left Rex pane described a project that can stay in research, design or operations indefinitely. A meeting can change one decision, a chat can clarify another, and a presentation can reuse a PRD. The test is whether someone can ask for an update once, see the original evidence and resolve only consequential ambiguity. A task board, recap after each conversation and fixed expiration date for relevance should all remain optional.

## What the mocks showed

The [repeatable probe](../core/test/continuity-probe.mjs) uses synthetic data. The first two comparisons ran both projects on the same inputs. The third exercised Herdr directly and used Rex's own catch-up tests as controls.

| Scenario | Herdr today | Rex Workspaces today |
| --- | --- | --- |
| Start in a different folder with an old invite and three pre-workspace Codex conversations | Search found **0 of 3** initially and **3 of 3** from the implementation space after three manual additions. No board was needed. Tidy status and its review packet still counted **0 of 3**. Adding a Claude control put only that control in the packet. | **0 of 3** with history off. One exact-folder opt-in returned **3 of 3** user statements in order. |
| Find a signed correction in meeting 185 | The artifact scan missed the loose Markdown meeting. It also missed a single loose meeting in an otherwise empty folder. In-place tracking and a manual decision citation worked. | With Auto-organize enabled, the correction appeared as a suggestion citing line 2. No decision was accepted automatically. |
| Reuse an existing deck after the PRD changes | Scan found both Markdown files through explicit links. Tracking them kept both originals, but Related work had no deck-to-PRD link. The deck still showed current after the PRD changed from 32 to 28. | The same link made the deck show up as affected after the edit. |
| Change weekend escalations while preserving weekdays | Manual replacement preserved the separate weekday decision. The packet had the runbook URL and the existing waiting card, with just ID, title and column. It missed the loose meeting and omitted the task detail about unconfirmed coverage. | The operations tests cover scoped decisions, an unverified shared original, task details, explicit approval guidance and rejection of stale writes. |

The invite file said 80 public workspaces in France. Session two supplied Portugal, invite-only eligibility and a privacy gate. Session three changed the cap to 17, defined a second shared list within nine days and identified a sales proposal for 120 in Spain as unapproved. The 12-account mobile trial stayed separate. This is why resuming only the latest thread or reading only the draft can miss necessary evidence. These checks measure what software retrieves. They do not score a model’s interpretation.

**Keep workspace membership optional.** A plain Herdr space in the same directory suggested the matching workspace, and registering its Codex session left the workspace log untouched. Preserve that behavior. When folder history is enabled, let people exclude unrelated threads in the same folder. Discovery should never join a space, resume an agent or grant delivery rights.

## Fix first — a stale proposal can replace a newer note

1. Prepare a Tidy proposal naming the desk manager. Track the meeting and replace the weekend decision with the on-call lead. Save that correction in the current note.
2. Apply the older proposal. Herdr rejects it because the note changed. The correction survives.
3. Run `hws tidy start --here` again, then apply the **same old proposal**. It succeeds. The current note names the desk manager, the decision log says on-call lead, every backlog count is zero and the panel’s status says “Current is up to date”. A history snapshot preserved the corrected note.

[Packet creation](../core/commands/tidy.js#L350) rewrites a single file per workspace. The proposal refers to its path. [Validation](../core/commands/tidy.js#L526) reads the refreshed file and checks the new note hash. [Apply](../core/commands/tidy.js#L676) then stamps the refreshed cutoff on the old text.

Give each proposal the immutable revision it reviewed. Under the write lock, reject a superseded revision, changed note, changed referenced decision, changed task or changed cited input before writing. Only advance coverage for reviewed evidence. Preserve the current snapshot behavior. Turn the replay into a required regression test that checks the note, log, tasks and coverage remain unchanged after rejection. Until fixed, discard any outstanding proposal when refreshing Tidy and review a newly generated one.

## What to change next

| Order | User-facing change | Existing parts to reuse and acceptance check |
| --- | --- | --- |
| 1 | Show registered Codex work in Tidy and the Agents list. Report missing or ambiguous transcripts. | [Tidy excludes Codex](../core/commands/tidy.js#L112) and [Agents omits its title and activity](../core/commands/agents.js#L43). Use [verified transcripts](../core/codex-turns.js) for metadata and [turn reads](../core/commands/session.js) on demand. Preserve dropped sessions and exclude the reviewing session. Three logged chats should yield three identifiable entries. Avoid reading whole logs on sidebar refresh. |
| 2 | Add **Connected folders** inside Workspace. Offer separate controls for discovering files, connecting history and sharing a brief at startup. | Keep [space membership](../core/commands/spaces.js) and the separate workspace home. An implementation space can already start in another directory. A folder match only suggests a connection. Require explicit selection of each exact root, keep discovered references separate from live recipients and remove discovery access on disconnect. Verify a fresh launch recovers all invite facts without manual additions or including a neighboring folder. |
| 3 | Offer **Catch me up** in the existing panel with **Brief only** and **Review updates**, optional focus, and a visible count of included and omitted threads. | Reuse the [Tidy review flow](../plugin/skills/tidy/SKILL.md) and [Related work](LINKED-WORK.md). Start with a read-only brief that links original turns and prioritizes direct user corrections. Reuse the Saturday card, ask who owns the runbook update, preserve weekday rules and leave Confluence untouched. Require approval for local changes. |
| 4 | Show changed evidence, candidate decisions and affected deliverables together. | Extend [artifact discovery](../core/scan.js) and [direct links](../core/commands/context.js). Index selected folders on access, track in place, cite a specific line or turn, and record scope and input versions. Distinguish a related draft, a replacement and an issued copy. Surface likely duplicates for review. A changed PRD should flag the working deck, with a separate check when reusing an issued copy. |

**Engine support belongs with catch-up.** The [Codex hook](../plugin/hooks/codex-start.mjs) registers identity silently. The [Claude hook](../plugin/hooks/session-start.sh) supplies context. The [Tidy button](../core/commands/tidy.js#L405) uses the [Claude-only orchestrator](../core/commands/models.js). Codex, Pi and OpenCode were on this shell’s PATH. Claude was absent. Offer a per-workspace review engine and model, a one-time override and a missing-engine check before opening a pane. Start with Codex and Claude. Pi and OpenCode can consume the same approved material without implying history import or verified delivery for those engines. Leave ordinary task orchestration independent.

**Keep the native controls.** Herdr already has the workspace sidebar, Search, Related work, agent resume and reviewed changes. The [installed panel layout](../mods/hws-panel/sections.js) is a sensible place for a short row such as “3 connected chats · 1 decision to check · 1 affected deck”. Open the evidence on demand. The Rex session picker is a proposal in its navigation walkthrough. Its browser streaming and scroll fixes address a different UI. No reason emerged to port the browser or force every project into one live session.

**Keep originals where they live.** A local PRD can govern the work. If Confluence governs a subject, label that scope, keep private questions and suggested edits local and show when the external page has not been verified. The current Tidy skill directs readers to check live links. Give shared references an explicit access choice before opening them. Leave Slack and Granola retrieval manual. No automatic publishing, duplicate documents or routine chat summaries.

## Verification and limits

- macOS 27.3.1, Node 26.15.0, Herdr checkout based on `28a1b68`, Rex Workspaces based on `c21f1dd`. Both included local changes. The installed hws link points to this checkout. Panel main, sections and search matched their installed files. Read-only Rex inspection found the conversation in the left split of a general session. The separately named project session held a shell.
- **446 existing Herdr checks passed** across CLI, Tidy skill, navigation, shell and panel simulations. **27 Rex checks passed** across recall, organization, insights, catch-up and role models. Three additional diagnostics completed both with and without the optional Rex checkout. A successful diagnostic means the observation ran, including the stale-write reproduction. The first replay assertion looked at stderr for a JSON error returned on stdout. The corrected control passed.
- Tests used fake Herdr and hc, private state, synthetic transcripts and an isolated SQLite index for the direct comparison. No changes to real workspaces, preferences, hooks or installed software. No live UI gestures, provider calls, external page access or rerun of paid model benchmarks. Existing Rex trials found a smaller benefit when all evidence was already in files. They do not establish a universal speed or model advantage.
- The next live evaluation should give a fresh agent the ordinary request “Draft a launch update with evidence and blockers” without mentioning recall. Compare files alone, a resumed last thread and connected history. Score the correct source for each fact, unchanged mobile scope, no duplicate document, time and cost. Then repeat with the weekend handoff on new material. Run this after retrieval works.

### Reproduce from the Herdr checkout

```sh
node --test core/test/{session,context,tidy,agents,spaces,codex-registration,artifact-pointers}.test.js plugin/tests/tidy-skill.test.mjs
(cd mods && node --import ./test/register.mjs --test test/{navigation,simulate,shell}.test.mjs)
node --test core/test/continuity-probe.mjs

# Optional local comparison with the sibling Rex Workspaces checkout on Node 26
RWS_CHECKOUT=../rex-workspaces node --test core/test/continuity-probe.mjs
(cd ../rex-workspaces && node --test test/{recall,organize,catch-up,insights,role-models}.test.mjs)
```

The comparison uses the sibling checkout’s `docs/WORKSPACE-REQUIREMENTS.md`, `docs/FOLDER-RECALL.md`, `docs/LONG-HISTORY.md`, `docs/AGENT-BENCHMARK.md`, `docs/MODELS.md`, `docs/REX-SESSION-MAP.html` and `docs/QA.md`. The newer folder tests and direct probe confirm that the earlier long-history miss for decision discovery was addressed in the Rex working tree.
