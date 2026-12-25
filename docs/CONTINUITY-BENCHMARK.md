# Herdr continuity checks

December 24, 2026 · macOS 27.3.1 · Node 26.15.0 · local working tree

**Both scenarios passed three times.** In a fresh implementation space, one history connection per selected folder recovered the three relevant Codex conversations without manually registering them. The ordinary brief pointed to the late correction and the deck that needed attention. In a separate service-desk workspace, the focused review kept the existing Saturday coverage question and distinguished weekday from weekend policy.

## What the tests establish

- **A fresh start without Tasks.** The [fixture](../core/test/continuity-benchmark.mjs) creates a stale invite, three relevant chats across product and research folders, an excluded chat and a chat in an unconnected subdirectory. Recall returned zero before opt-in. From a sibling implementation space it returned the three user statements in order, preserving the mobile exception, Portugal's invite-only rule, privacy gate, cap of 17, nine-day measure and the unapproved sales idea. A focused lookup found the privacy gate in the second conversation. Disconnecting research reduced coverage to two, then disconnecting product returned it to zero. No sessions gained registration or a task board.
- **Conflicting evidence.** The same workspace held 193 files including 185 meeting records, a separate Harbor Ireland PRD, a working deck, an issued copy and an 828-row CSV. Twelve earlier decisions concerned other matters. The signed change from 32 to 28 ranked first among 13 suggestions and cited line 3. Both the ordinary and focused briefs pointed to it. The later sales suggestion was omitted from decision candidates. No decision was auto-accepted. Editing the PRD flagged the linked working deck and left the frozen copy unchanged.
- **What reaches the next agent.** The ordinary brief (2,711 bytes in the last run) directed the agent to run `hws recall --json`. It omitted the chat-only privacy detail and the two unrelated threads. Tidy status counted three sessions. The check used the brief command directly. It does not demonstrate whether a model follows the instruction.
- **Weekend handoff.** The existing waiting card and its unconfirmed coverage details were present once. The weekend contact change was proposed with the correct scope and line, alongside both current policies. The shared runbook remained unverified and its private query was absent from the response. The manifest stayed unchanged. The [separate replay check](../core/test/continuity-probe.mjs) exercises stale proposals.

## Fresh-agent handoffs

Two independent agents received synthetic workspaces and no prior conversation. They used local read-only wrappers. These were single trials, separate from the CLI timings.

- **Launch and documents passed.** The agent cited the three invite turns, kept the Privacy gate, Portugal, 17 invite-only teams, the nine-day second-list measure and the independent mobile trial of 12. It rejected the unapproved Spain expansion. For the separate Ireland project it found 28 in meeting 185 line 3 and the PRD, flagged slide 3 at 32 and left the issued copy alone.
- **Operations passed.** The agent kept the single unassigned waiting task, identified Morgan as unconfirmed, asked about Sunday and backup coverage, kept the desk manager under D-002 pending approval and preserved the weekday rota. It asked who owns verification of the shared runbook without opening it.
- The [paired replay](../core/test/continuity-probe.mjs) separately tested an approved replacement. It preserved the corrected note and refused an old proposal both before and after regenerating the packet at the same path. A same-folder standalone control stayed unlinked. The [launch tests](../core/test/project.test.js) use fake executables, and the [panel tests](../mods/test/project.test.mjs) simulate interactions.

## End-to-end CLI timings

Each cell gives the median followed by the minimum and maximum in milliseconds. Each pass used new synthetic state, one warm-up per command and nine timed invocations per command. The recorded range across passes reflects varying system conditions.

| Command | Pass 1, ms | Pass 2, ms | Pass 3, ms |
| --- | ---: | ---: | ---: |
| `hws brief` | 242 (220–294) | 179 (174–186) | 174 (172–178) |
| `hws recall` | 234 (203–276) | 158 (155–173) | 155 (154–158) |
| `hws catch-up` | 322 (258–423) | 195 (189–253) | 186 (181–189) |
| `hws tidy status` | 236 (221–271) | 173 (167–185) | 158 (156–162) |
| `hws catch-up --focus weekend` in the smaller workspace | 164 (158–170) | 153 (151–160) | 141 (139–143) |

Timing includes process startup, fake Herdr terminal lookup, local file and SQLite work, JSON output and parsing. Each result was checked outside the timed interval. The measurements cover retrieval on synthetic projects. The test does not start a hosted agent, measure cross-provider answer quality, validate CSV arithmetic, time the desktop UI, access real conversations or open remote documents. No benchmark checks failed or were skipped.

## Verification and limits

On macOS 27.3.1, Node 26.15.0, fake Herdr and isolated homes, 714 core checks passed, with one Linux-only skip. All 663 mod checks and 154 plugin checks passed. The sandbox blocked eight mod checks involving process access and a private pasteboard, and stalled native checking. The reruns outside it passed, including [forced native states](../mods/test/forced-check.mjs) and the installed panel. Herdr warned about a timer during reload. No live provider launches, real project edits, external publication or manual desktop interactions were tested. The two agent trials establish successful pickups on these examples only.

Run from the Herdr checkout with Node 26 and `sqlite3` on PATH. The [test helper](../core/test/helpers.js) supplies isolated homes and fake Herdr commands. The runner prints the individual timings and deletes its disposable workspaces after the checks.

```sh
node --test core/test/continuity-benchmark.mjs
```
