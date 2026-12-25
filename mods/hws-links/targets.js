export { linksIn } from "./destinations.js";
export const web = raw => /^https?:\/\/[^\s/]+/i.test(raw);

// A mapping is local configuration, never an agent-provided mount or command.
export function mountedTarget(raw, cwd, map) {
  if (!map || ![map.remote, map.local].every(s => typeof s === "string" && s.startsWith("/") && s.length > 1)) return null;
  if (!/^file:\/\/(?:localhost)?\//i.test(raw) && /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(raw)) return null;
  let path;
  try { path = decodeURIComponent(raw.replace(/^file:\/\/(?:localhost)?/i, "").split(/[?#]/)[0]).replace(/:\d+(?::\d+)?$/, ""); }
  catch { return null; }
  if (!path.startsWith("/") && cwd?.startsWith("/")) path = cwd + "/" + path.replace(/^\.\//, "");
  if (/[\x00-\x1f\\]/.test(path) || path.split("/").includes("..")) return null;
  const prefix = map.remote.replace(/\/+$/, "") + "/";
  if (!path.startsWith(prefix)) return null;
  return map.local.replace(/\/+$/, "") + "/" + path.slice(prefix.length);
}

export const canOpen = path => /\.(?:html?|md|txt|pdf|csv|json|png|jpe?g|gif|webp|mp[34]|mov|wav|m4[ab])$/i.test(path);

// Check again on Open. A symlink on the server must not escape to a local file.
export const CHECK_MOUNT = String.raw`
import os, sys
root, path = sys.argv[1:]
if (os.path.ismount(root) and os.path.realpath(root)==root and
        os.path.realpath(path)==path and os.path.isfile(path)):
    print("ok")
`;

// Use Herdr's target for the selected machine. Never take a new host or SSH
// option from the clicked URL. ssh -G reads the effective alias without login.
export function sshTarget(machines, machine) {
  const row = machines?.find(m => m.name === machine);
  if (!row || row.via || typeof row.target !== "string") return null;
  const m = /^(?:[\w.-]+@)?([a-z0-9][\w.-]*|\[[a-f0-9:]+\])(?::\d{1,5})?$/i.exec(row.target);
  return m?.[1].replace(/^\[|\]$/g,"") ?? null;
}

export function directHost(config) {
  if (/^proxy(?:jump|command)\s+(?!none$)/im.test(config)) return null;
  const host = /^hostname[ \t]+(\S+)$/im.exec(config)?.[1];
  if (!host || /^(?:localhost\.?|127\..*|0\.0\.0\.0|::1?)$/i.test(host)) return null;
  if (/^[a-f0-9:]+$/i.test(host) && host.includes(":")) return "["+host+"]";
  return /^[a-z0-9][a-z0-9.-]*$/i.test(host) ? host : null;
}

// A single TCP connection from the computer that will open the browser.
// Never send an HTTP request, URL path, cookies or query parameters.
export const PORT_CHECK = `
import socket, sys
try:
    with socket.create_connection((sys.argv[1], int(sys.argv[2])), timeout=1.5):
        print("reachable")
except OSError:
    print("unreachable")
`;

export async function resolvePreview(machine, link, { hc, exec }) {
  const listing = await hc(["machine","ls","--json"]);
  if (listing.code !== 0) return null;
  const target = sshTarget(JSON.parse(listing.stdout).machines, machine);
  if (!target) return null;
  const config = await exec("ssh", ["-G","--",target], {timeout:3000});
  const host = config.code === 0 && directHost(config.stdout);
  if (!host) return null;
  const check = await exec("python3", ["-I","-S","-c", PORT_CHECK,host.replace(/^\[|\]$/g,""),String(link.port)], {timeout:3500});
  return { url: link.replace(host), reachable: check.code === 0 && check.stdout.trim() === "reachable" };
}
