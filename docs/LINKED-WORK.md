# Following related work

Suppose the team is preparing a store launch. Design and Engineering work in separate Herdr spaces. Both need to know whether guests have to enter an email address. Put the spaces in **one Store launch workspace**, with one task list, a current note and a decision log. Give the work a durable name, `[topic:guest-checkout]`. It can outlive any particular chat or run.

The examples here use fictional projects. [The checkout test](../core/test/context.test.js) builds the records in isolation. [The panel simulation](../mods/test/simulate.test.mjs) checks the navigation.

## What shows up

A compact view of the example in **Workspace → Related work** looks like this.

~~~text
Needs you   guest checkout                          ›
            2 tasks · 1 done · 1 waiting · Is email optional?
Topic       tax                                     ›
            1 task · 1 in progress
~~~

Open **guest checkout** to see the waiting task first. Open the archived **Guest form** task to see its report, then follow **Cites** to the preview. **Feedback** leads to the review. Back returns through the same items. Looking at the report or session details starts no agent. Choose **View task** for the complete card or **Open or resume session** to continue a conversation.

~~~mermaid
flowchart LR
    guest["Guest checkout"] --- form["Guest form · done"]
    guest --- copy["Consent text · waiting"]
    guest --- old["D-001 · Require email"]
    guest --- choice["D-002 · Optional email"]
    old -->|replaced by| choice
    form -->|cites| old
    copy -->|cites| form
    form -->|cites| preview["form.html"]
    review["Consent review"] -->|reviews| preview
    copy -->|worked on by| writer["Claude · writer"]
    form -->|worked on by| worker["Codex · shared"]
    tax["Tax"] --- receipt["Tax receipt"]
    receipt -->|worked on by| worker
~~~

Notice two useful boundaries. The form still points at the decision it was built against. Following **Replaced by** shows what changed and why. The shared Codex conversation leads to both the form and tax receipt. Opening the guest-checkout topic itself never pulls in tax work just because the same person or agent worked on both.

## How to create those links

| Where | Example entry | What it connects |
| --- | --- | --- |
| Tasks → Notes | `Check the consent copy. [topic:guest-checkout] [card:form]` | The task belongs to the topic and points at the form task. |
| Task report | `Preview passed. [file:form.html] [commit:abcd123]` | A tracked file relative to the workspace folder and a commit you can copy. |
| Decision log | `--cites topic:guest-checkout,card:form --replaces D-001` | A new decision, its evidence and the choice it replaces. |
| Current note | `- Review consent [topic:guest-checkout] [artifact:comments]` | A specific note line, topic and feedback. |
| Task or decision | `[session:codex:shared]` | A specific conversation. Use `[session:ID]` when only one provider has that ID. |

Replace the illustrative IDs with actual IDs from Tasks, `hws agents`, `hws decision list` and `hws artifact list`. Use the exact same topic spelling. Keep the tag in task **Notes** so the next progress update cannot overwrite it. Tags support letters, numbers, dots, underscores and hyphens up to 64 characters. For file paths containing spaces, use the artifact ID. Keep these references in workspace records and out of deliverables.

From a terminal in the workspace, inspect the topic first. Pick a reference from the result to see its neighbors and the reason for each link.

~~~sh
hws context --ref topic:guest-checkout
hws context --ref card:form
hws context --ref decision:D-001
hws context --ref artifact:preview
hws context --ref session:codex:shared
~~~

From outside the workspace, add `--workspace ID`. Use `--json` for structured entries. A missing link contributes no evidence. A matching title, similar path or conversation in another workspace creates no link. Tracked declarations, review rounds, replacements, saved sessions and new worker runs connect automatically. No existing card or transcript needs to be rewritten.

## Choosing the structure

| Choose | When | Store launch | A second example, a research brief |
| --- | --- | --- | --- |
| Workspace | People or agents need one current note, decision history and task list | Store launch | Autumn interview study |
| Space | You want a separate set of tabs for a part of the work | Design, Engineering | Interviews, Analysis |
| Topic | A question or deliverable spans multiple spaces or sessions | Guest checkout, tax | Onboarding friction, pricing |
| Run | A group of workers executes one plan | Update the form and consent copy | Code the second batch of interviews |
| Task | Someone can finish and report a specific result | Check the email label | Verify three quotes against the source |
| Artifact | A file or link is worth keeping and reviewing | Form preview | Interview synthesis |

For the study, one interview might cover both pricing and onboarding. Put both topic tags on the summary task only if it contributes to both. Cite the same tracked source from the two separate decisions. Each decision then leads back to the evidence without sharing every conversation. When a new project needs its own task list or decision history, give it a separate workspace. There is no automatic cross-workspace linking.

## What gets condensed

A run can include several workers. Each worker can take up to five simple related tasks. Runs group by the plan's ID. Older records group by exact provider and session. Active agents stay visible. Completed, archived work with reports moves down in the panel and remains accessible through history.

Chat folds a recognized worker brief and identifiable completed progress. In the [synthetic chat test](../mods/test/condensed.test.mjs) the visible turn becomes three rows.

~~~text
You       Check consent
          ▸ 6 updates · 6 actions
Agent     The email field is optional. Preview passed.
~~~

Expand the middle row or use Find to inspect the details. Questions, identified failures, unfinished calls and ambiguous messages remain visible. The provider still has the original conversation. Folding does not shrink the model context or merge provider threads.

## Optional Codex registration

Workspace launches use [`--no-daemon`](https://developers.openai.com/codex/cli/reference/) so each Codex terminal keeps its own identity. This applies to new workers and resumed sessions.

After installing Herdr Workspaces or running `hws update`, opt in once for each account that uses Codex. Use a Codex CLI that supports `--no-daemon` and [SessionStart hooks](https://developers.openai.com/codex/hooks/).

1. Run `hws codex install-hook`. It finds the [script](../plugin/hooks/codex-start.mjs) in your checkout and adds a command to `$CODEX_HOME/hooks.json`, normally `~/.codex/hooks.json`. It leaves existing hooks in place and skips a second copy. If you already defined this command in `config.toml` or a project hook, keep just one registration.
2. Open Codex and use `/hooks` to review and trust the new SessionStart command. Review is per user. Until then Codex skips it. The installer never changes hook trust.
3. Start Codex in a Herdr workspace and run `hws agents` there to check that the session is listed. You can disable the hook in `/hooks`. If you relocate the checkout, remove the obsolete Herdr entry from `hooks.json` and repeat setup.

The normal installation and update commands leave Codex configuration alone. Claude Code provides the bundled skills and orchestrator. The optional Codex hook handles session identity only.

The hook calls `hws register --tool codex` only inside a Herdr terminal for a root session. A Codex worker reporting its own task can also identify itself from its environment. An unverified live terminal blocks a reply. Check which agent is running before reassigning anything. In particular, after an interrupted launch, check for the named worker before moving the card from Waiting back to To do.
