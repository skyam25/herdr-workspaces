import { openOverlay } from "herdr";

// Terminal right-click events have no target URL. Cmd/Ctrl-click does, even
// for an OSC 8 link whose displayed text is unrelated to its destination.
export function handleLink({ source, link }) {
  if (!source?.machine || !link?.raw || !["file", "url"].includes(link.kind)) return "pass";
  openOverlay({ mod: "hws-links", kind: "popup", width: 496, height: 300,
    props: { machine: source.machine, cwd: source.cwd, target: link.raw } });
  return "handled";
}
