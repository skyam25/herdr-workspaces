// Optional Codex SessionStart hook. Never let a native subagent take over
// the Herdr terminal's root session or receive project context.
import { homedir } from "node:os";
import { join } from "node:path";
import { hws, parse } from "./hws.mjs";
import { readStdin } from "./stdin.mjs";

const terminal = process.env.HC_TERMINAL_ID;
if (terminal) {
  const event = parse(await readStdin());
  if (event?.hook_event_name === "SessionStart" && !event.agent_id && !event.agent_type &&
      typeof event.cwd === "string" && event.cwd && typeof event.session_id === "string" && event.session_id) {
    const env = { ...process.env, HWS_STARTUP_BRIEF: "1", PATH: join(homedir(), ".local", "bin") + ":" + process.env.PATH };
    const result = parse(await hws(["register", "--tool", "codex", "--terminal", terminal, "--session", event.session_id, "--folder", event.cwd, "--json"], { env }));
    if (result?.registered && result.terminal === terminal && result.session === event.session_id && typeof result.brief === "string") {
      console.log(JSON.stringify({ hookSpecificOutput: { hookEventName: "SessionStart", additionalContext: result.brief } }));
    }
  }
}
