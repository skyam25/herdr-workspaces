# Workspace panel decisions

December 24, 2026. Compared Herdr’s current native controls with the latest [Rex workspace menu](../../rex-workspaces/docs/REX.md#workspace-menu) at `da7a43c` after the follow-up scenarios. The Rex link requires a sibling checkout.

**Keep casual work independent.** Rex now lets a person stay standalone, open a suggestion, link a whole session, move a tab or unlink. Herdr already groups multiple spaces, with separate Tasks, Outputs and agent navigation. Keep those. A folder match suggests where to go. Connection settings decide what an agent can read.

## Changes in this build

| Moment | Herdr behavior | Reference observed on Mobbin |
| --- | --- | --- |
| A plain space matches a project | **Open** switches to an available working space. **Add this space** stays secondary. Creating a workspace is separate. Nothing is required. | [Vercel](https://mobbin.com/screens/27a86801-1069-48d3-88d0-64ac3fffd167?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) puts the check beside the current team and separates existing destinations from Create Team. [ClickUp](https://mobbin.com/screens/0878a865-26cb-45ae-b90c-5541edeef988?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) groups Switch Workspaces above Create Workspace. |
| Returning to a project | **Local preview** opens local evidence in the existing reader. Counts for conversations represented and files come first. **Catch me up…** is the separate engine action. | [ChatGPT](https://mobbin.com/screens/73833b79-1dd5-4354-8fc4-a2e99c33a75e?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) leaves the conversation visible beside a narrow panel with Activity and a counted Sources tab. |
| Checking a claim | A changed deck names its input. Suggestions carry the file and line. Excerpts carry a thread and turn or anchor. Search keeps historical results read-only. | [Dropbox Dash](https://mobbin.com/screens/fc54be30-29ff-430c-9554-7858c47373e8?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) places a document reference next to each claim. [Sana](https://mobbin.com/screens/67047d63-2ae6-44e0-a2a2-8d6989a14819?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) distinguishes formal minutes from transcript context. |

## Simplification pass

A kept project without Tasks or a current note previously showed seven fixed rows with a single project folder. It now shows four. The project path stays visible, and **Details** expands the scratch tools, instructions, optional task setup and separate home path. **Open note** appears when there is a note. **Folders…** stays visible so people can check access at any time.

A suggestion names the project once and shows its folder, which helps distinguish similar names. **Open** leaves the current space alone. **Add this space** includes every tab. The sidebar uses a folder icon for creating a workspace and a tooltip for the general launcher.

File discovery, Codex history and startup sharing now show independent states and save each change immediately in the same dialog. Catch-up keeps the current agent and provider disclosure visible. **Agent settings…** holds the model and defaults. Saving leaves the one-time focus ready for the chosen action.

## Next changes, in order

1. **Make citations actionable in Local preview.** Use the existing reader and Back control. Open a file at the cited line or show the cited turn. Keep a shared URL behind an explicit open action. Test that meeting 185 opens at line 3, a historical conversation never resumes and Back preserves position. Today the preview has text citations and Search provides a separate lookup.
2. **Show what moving includes.** Extend the existing space menu with a confirmation listing tabs, pane folders, task destination and the workspace being left. Keep Open immediate. Preserve Herdr’s restrictions on the last working space and the board. Test a mixed space with an unrelated split and cancel before any change. Rex moves an entire tab with its splits. Herdr’s existing move command handles a whole space.
3. **Keep evidence controls near their consequences.** Add a per-thread exclusion action beside a history result, plus a review action beside a changed input. Show the affected section, last reviewed version and outstanding decisions before acknowledgement. Recheck the version on click. Today use the [CLI](CONTRACT.md#project-evidence-and-catch-up) for exclusions, input links and acknowledgement.

Test the next pass with a narrow panel and long project names. Keep Tidy, Search, freshness, optional Tasks and Outputs where people already find them. Keep agent launch explicit, including the engine, model and what the provider may receive. No new global shortcut or background scanning is needed.
