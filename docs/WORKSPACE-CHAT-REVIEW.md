# Workspace and agent chat review

December 14, 2026 · [v0.5.23 checkout](https://github.com/skyam25/herdr-workspaces/commit/529160b)

**Give each run one expandable row.** Show what finished, what failed and who needs an answer. Use the reports already on the cards. Keep the original sessions available for inspection and follow-up. First fix how Tasks identifies the agent receiving a reply and how it starts or resumes workers.

This is the original review of v0.5.23. See [the implemented workflow](LINKED-WORK.md) and [verification notes](NEXT-STEPS.md#linked-work-and-condensed-chat) for the subsequent changes.

## What the records show

Archived [task records](https://github.com/skyam25/herdr-workspaces/blob/529160ba0d5c377a2f9ca8b10cf4d2a8c81a4aa8/core/commands/todo.js) showed two patterns worth supporting. Several cards can share one conversation, and a completed card can have a report without a saved session. Show the report on each card and group the linked [agent entries](https://github.com/skyam25/herdr-workspaces/blob/529160ba0d5c377a2f9ca8b10cf4d2a8c81a4aa8/core/agents.js) by session. Check for later activity and live sessions before moving anything into history.

The [Agents panel](https://github.com/skyam25/herdr-workspaces/blob/529160ba0d5c377a2f9ca8b10cf4d2a8c81a4aa8/mods/hws-panel/sections.js#L456) already limits ended sessions to five by default. Grouping would make those five slots more relevant. Archived examples alone cannot establish current load.

## Fix before grouping

These cases reproduced with synthetic cards, fake terminals and in-memory storage. They describe possible behavior, with no evidence that a real reply went astray.

| Priority | Reproduction and result | Recommended change |
| --- | --- | --- |
| High | [Task reply](https://github.com/skyam25/herdr-workspaces/blob/529160ba0d5c377a2f9ca8b10cf4d2a8c81a4aa8/core/commands/todo.js#L409) treated a live terminal running `zsh` as the saved agent and attempted to send the reply. [Task send](https://github.com/skyam25/herdr-workspaces/blob/529160ba0d5c377a2f9ca8b10cf4d2a8c81a4aa8/core/commands/todo.js#L393) also checks only liveness. A shell can execute pasted text. | Share the [surface recipient checks](https://github.com/skyam25/herdr-workspaces/blob/529160ba0d5c377a2f9ca8b10cf4d2a8c81a4aa8/core/commands/surface.js#L113). Verify the foreground agent and, for replies, the saved session immediately before sending. If identity is uncertain, keep the draft and offer a verified resume or copy. |
| High | Two overlapping [worker starts](https://github.com/skyam25/herdr-workspaces/blob/529160ba0d5c377a2f9ca8b10cf4d2a8c81a4aa8/core/commands/todo.js#L345) for one ready card both launched. Only the last address survived. In a separate case, changing the owner to Mine during launch still left the card assigned to the new worker. | Reserve the entire group under the board lock before launch. Check ownership, column and existing reservations together. Launch outside the lock and finalize only the matching reservation. Handle failed and interrupted launches without starting a second worker. |
| High | [Resuming](https://github.com/skyam25/herdr-workspaces/blob/529160ba0d5c377a2f9ca8b10cf4d2a8c81a4aa8/core/commands/todo.js#L445) two cards from the same ended session opened two tabs for the same ID. A [Codex session link](https://github.com/skyam25/herdr-workspaces/blob/529160ba0d5c377a2f9ca8b10cf4d2a8c81a4aa8/mods/hws-panel/cites.js#L100) requested `claude --resume`. | Resolve by workspace, provider and session ID across cards, tabs and parked chats. Serialize opens for that key, focus a verified live match, otherwise use the [provider’s resume command](https://github.com/skyam25/herdr-workspaces/blob/529160ba0d5c377a2f9ca8b10cf4d2a8c81a4aa8/core/agent-tools.js). Keep card-specific reports and replies separate. |
| Medium | Chat skipped a synthetic Claude compaction summary and a transcript-only entry. [Recall](https://github.com/skyam25/herdr-workspaces/blob/529160ba0d5c377a2f9ca8b10cf4d2a8c81a4aa8/core/commands/session.js#L50) counted both as user turns and search attributed the summary to “You.” | Align the [prompt filter](https://github.com/skyam25/herdr-workspaces/blob/529160ba0d5c377a2f9ca8b10cf4d2a8c81a4aa8/core/retired.js#L40) with [Chat](https://github.com/skyam25/herdr-workspaces/blob/529160ba0d5c377a2f9ca8b10cf4d2a8c81a4aa8/mods/hws-chat/core/chat-log.js#L910). Keep genuine review deliveries. Test turn numbering, search and titles against the same fixture. |

## What a shorter chat would look like

Illustrative collapsed view for one run

~~~text
Update onboarding                 3 done · 1 waiting
  Needs you     Which account types should see the new step?
  Done          Updated the guide and screenshots. Preview passed.
  ▸ 2 worker sessions · 4 cards · 3 outputs
~~~

1. **Start with the generated brief.** [Worker launch](https://github.com/skyam25/herdr-workspaces/blob/529160ba0d5c377a2f9ca8b10cf4d2a8c81a4aa8/core/commands/todo.js#L362) sets `hws.todo`. [Chat](https://github.com/skyam25/herdr-workspaces/blob/529160ba0d5c377a2f9ca8b10cf4d2a8c81a4aa8/mods/hws-chat/main.js#L3136) checks `herdr.task` for its existing [Task brief row](https://github.com/skyam25/herdr-workspaces/blob/529160ba0d5c377a2f9ca8b10cf4d2a8c81a4aa8/mods/hws-chat/core/chat-view.js#L253). In a template-free fixture, a one-card prompt of 1,894 characters got no label. Passing the task flag returned “Task brief.” Recognize both labels for this display decision. Use the card title as the preview and expand to show the complete instructions. Only fold a verified launch message at the start of the log.
2. **Fold completed activity.** Keep the user request and final answer visible. A synthetic Codex turn with six progress updates interleaved with six tool calls produced 14 conversation items. The proposed view would show three sections, with the middle one opening to all 12 intermediate items. [The parser](https://github.com/skyam25/herdr-workspaces/blob/529160ba0d5c377a2f9ca8b10cf4d2a8c81a4aa8/mods/hws-chat/core/chat-log.js#L1000) discards the message phase today. Retain it when present and leave ambiguous messages visible. Always show unresolved questions, approvals, errors, interrupted work and outputs. Expand matches during Find.
3. **Group sessions in Workspace.** For existing records, match exact provider and session IDs within one workspace, including archived cards. Keep unmatched sessions separate. For new runs, record a run ID on dispatch, a worker ID per launch and the parent orchestrator. One orchestrator can handle multiple runs. Keep active, waiting and newly changed work above history. Opening a report should be read-only, with Resume a separate action.

[Herdr core](https://herdr.dev/core/) runs workers in child terminals. A Claude orchestrator can start an independent Codex CLI, so the provider’s own subagent tree cannot identify every Herdr run. The [Herdr Agent Inbox](https://github.com/douglascorrea/herdr-agent-inbox) offers a useful precedent for moving reviewed work down and bringing it back when activity resumes.

## Reduce recurring work

* **Avoid fetching reports for counts.** [Outputs](https://github.com/skyam25/herdr-workspaces/blob/529160ba0d5c377a2f9ca8b10cf4d2a8c81a4aa8/mods/hws-work/main.js#L117) asks for the full board to get its spaces. The [panel](https://github.com/skyam25/herdr-workspaces/blob/529160ba0d5c377a2f9ca8b10cf4d2a8c81a4aa8/mods/hws-panel/main.js#L183) and [sidebar](https://github.com/skyam25/herdr-workspaces/blob/529160ba0d5c377a2f9ca8b10cf4d2a8c81a4aa8/mods/hws-panel/sidebar.js#L131) fetch it for counts. Only [the counts](https://github.com/skyam25/herdr-workspaces/blob/529160ba0d5c377a2f9ca8b10cf4d2a8c81a4aa8/mods/hws-panel/context.js#L86) are needed for these badges. The latency effect remains unmeasured. Return membership and counts together, refresh on changes and keep a fallback poll. Fetch full reports when opened.
* **Check each terminal once per status request.** Five in-progress cards assigned to one worker triggered five identical `hc get` calls in [status](https://github.com/skyam25/herdr-workspaces/blob/529160ba0d5c377a2f9ca8b10cf4d2a8c81a4aa8/core/commands/todo.js#L428). Cache the result for that request only.
* **Start fewer workers.** The [orchestration instructions](https://github.com/skyam25/herdr-workspaces/blob/529160ba0d5c377a2f9ca8b10cf4d2a8c81a4aa8/plugin/skills/orchestrate/SKILL.md) already allow up to five simple related cards together, despite the opening instruction to start one worker per card. Make the grouping rule consistent. Use separate workers for risky or open-ended work.
* **Reduce repeated context.** On [Claude compaction](https://code.claude.com/docs/en/hooks), the [start hook](https://github.com/skyam25/herdr-workspaces/blob/529160ba0d5c377a2f9ca8b10cf4d2a8c81a4aa8/plugin/hooks/session-start.mjs#L251) can repeat five CLI calls. Preserve instructions, current ownership and unresolved questions, then load optional inventories on demand. For Tidy, include the session ID alongside each [card report](https://github.com/skyam25/herdr-workspaces/blob/529160ba0d5c377a2f9ca8b10cf4d2a8c81a4aa8/core/commands/tidy.js#L206) so the agent can identify related evidence and read each relevant conversation once.
* **Identify Codex sessions directly.** [Codex hooks](https://developers.openai.com/codex/hooks/) could register root session IDs after adding provider support to [registration](https://github.com/skyam25/herdr-workspaces/blob/529160ba0d5c377a2f9ca8b10cf4d2a8c81a4aa8/core/commands/info.js#L42). Verify version support and distinguish native subagents before relying on them. This would reduce dependence on [matching by folder and start time](https://github.com/skyam25/herdr-workspaces/blob/529160ba0d5c377a2f9ca8b10cf4d2a8c81a4aa8/core/agent-session.js#L30).

## Available today

| Goal | Action |
| --- | --- |
| See less activity in Claude’s terminal | Use [`/focus`](https://code.claude.com/docs/en/commands) in fullscreen mode. It persists across sessions. Herdr Chat renders the log independently. |
| Free model context within one session | Both [Claude Code](https://code.claude.com/docs/en/commands) and [Codex](https://developers.openai.com/codex/cli/slash-commands/) offer `/compact`. Claude accepts instructions such as `/compact keep decisions, open questions, changed files and test results`. [Claude’s rewind menu](https://code.claude.com/docs/en/checkpointing) can summarize only part of a conversation. |
| Reduce finished work in view | Review Done reports in [Tidy](https://github.com/skyam25/herdr-workspaces/blob/529160ba0d5c377a2f9ca8b10cf4d2a8c81a4aa8/plugin/skills/tidy/SKILL.md) before archiving cards. [Tidy excludes archived cards](https://github.com/skyam25/herdr-workspaces/blob/529160ba0d5c377a2f9ca8b10cf4d2a8c81a4aa8/core/commands/tidy.js#L206). Ask the current Claude agent to run Tidy in place to avoid another tab. [Codex archive and unarchive](https://developers.openai.com/codex/cli/slash-commands/) manage the Codex picker separately. Avoid automatic archiving while cards still need Resume. |

## Verification

macOS 27.2.1 on Apple silicon, Node 26.15.0, Herdr 0.1.21, hc 0.1.23 and Codex CLI 0.177.4. The [panel simulations](https://github.com/skyam25/herdr-workspaces/blob/529160ba0d5c377a2f9ca8b10cf4d2a8c81a4aa8/mods/test/simulate.test.mjs) and [Tasks and Outputs tests](https://github.com/skyam25/herdr-workspaces/blob/529160ba0d5c377a2f9ca8b10cf4d2a8c81a4aa8/mods/test/work.test.mjs) passed 408 of 408 with no skips. The additional reproductions above used stubbed process calls and synthetic messages. Claude CLI and its default transcript directory were unavailable in this environment. No live sends, provider compactions, archive operations, window tests or performance benchmarks were run. Application behavior and saved workspace data are unchanged.
