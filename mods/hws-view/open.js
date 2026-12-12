// File preparation and external/Herdr open helpers for hws-view.

import { appHome, checking, exec, home, panes, readTextFile, terminals, window as win } from "herdr";
import { CONVERT_IMAGE_EXTS, extOf, sanitizeKey } from "./files.js";

const MAX_TEXT = 400_000;
let hwsBin = null;

export const dataDir = () => `${appHome()}/data/hws-view`;
export const cacheDir = () => `${dataDir()}/cache`;
export const panesFile = () => `${dataDir()}/panes.json`;
export const inboxFile = (tabId) => `${dataDir()}/inbox-${sanitizeKey(tabId)}.json`;

export async function runHws(args) {
  if (checking()) throw new Error("hws does not run during a check.");
  for (const bin of hwsBin ? [hwsBin] : [`${home()}/.local/bin/hws`, "hws"]) {
    try {
      const r = await exec(bin, [...args, "--json"]);
      if (r.code !== 126 && r.code !== 127) {
        hwsBin = bin;
        if (r.code !== 0) {
          let message = r.stderr.trim().split("\n")[0] || `hws ${args.slice(0, 2).join(" ")} failed`;
          try { message = JSON.parse(r.stdout).error || message; } catch { /* plain stderr */ }
          throw new Error(message);
        }
        try { return JSON.parse(r.stdout); } catch { return {}; }
      }
    } catch (error) {
      if (hwsBin) throw error;
    }
  }
  throw new Error("Could not run hws.");
}

// Opens an HTML or Markdown file in Herdr's interactive page review surface.
// Glues it to the calling local terminal (or its chat pane when flipped), else standalone.
export async function openPageSurface(path, { terminal = null, space = null } = {}) {
  const args = ["surface", "open", "--type", "page", "--file", path];
  if (terminal && !terminal.includes("/")) {
    args.push("--terminal", terminal);
    const chat = terminals().find((x) => x.address === terminal)?.labels?.["herdr.chat"];
    if (chat && panes().some((p) => p.pane === chat) && space) {
      args.push("--beside-pane", chat, "--space", space);
    }
  } else {
    args.push("--standalone");
  }
  const result = await runHws(args);
  if (result.warning) throw new Error(result.warning);
  return result;
}

// Links, copies, or converts a local image into data/hws-view/cache and reports its pixel size + byte size.
// Filename includes mtime + size so re-exported files refresh cleanly without showing stale cache.
const IMAGE_PREP = `
d="$1"; p="$2"; conv="$3"
[ -f "$p" ] || exit 2
mkdir -p "$d"
find "$d" -type f -mmin +1440 -delete 2>/dev/null || true
meta=$(stat -f '%m-%z' "$p" 2>/dev/null || stat -c '%Y-%s' "$p" 2>/dev/null || printf '0-0')
bytes="\${meta#*-}"
hash=$(printf '%s|%s' "$p" "$meta" | cksum | cut -d' ' -f1)
base=$(printf '%s' "\${p##*/}" | tr -c 'A-Za-z0-9._-' '_')
if [ "$conv" = "1" ]; then
  out="$hash-$base.png"
  if [ ! -f "$d/$out" ]; then
    sips -s format png "$p" --out "$d/$out" >/dev/null 2>&1 || magick "$p[0]" "$d/$out" >/dev/null 2>&1 || exit 3
  fi
else
  out="$hash-$base"
  if [ ! -f "$d/$out" ]; then
    ln -f "$p" "$d/$out" 2>/dev/null || cp "$p" "$d/$out" 2>/dev/null || exit 3
  fi
fi
dims=$(sips -g pixelWidth -g pixelHeight "$d/$out" 2>/dev/null | awk '/pixelWidth/{w=$2} /pixelHeight/{h=$2} END{if(w&&h)print w, h}')
[ -n "$dims" ] || dims=$(magick identify -format '%w %h' "$d/$out[0]" 2>/dev/null) || dims=$(ffprobe -v error -select_streams v:0 -show_entries stream=width,height -of csv=p=0:s=' ' "$d/$out" 2>/dev/null) || dims="0 0"
printf '%s\\t%s\\t%s\\n' "$out" "$dims" "$bytes"
`;

export async function prepareImage(path) {
  const ext = extOf(path);
  const convert = CONVERT_IMAGE_EXTS.has(ext) ? "1" : "0";
  const r = await exec("sh", ["-c", IMAGE_PREP, "hws-view-img", cacheDir(), path, convert]);
  if (r.code === 2) return { kind: "error", message: "File not found" };
  if (r.code !== 0) return { kind: "fallback", note: "Could not render this image in Herdr" };
  const [name, dims, rawBytes] = r.stdout.trim().split("\t");
  const [w, h] = (dims ?? "").split(/\s+/).map(Number);
  const bytes = Number(rawBytes);
  if (!name) return { kind: "fallback", note: "Could not load this image" };
  // SVGs have no raster sips dimensions; default to a clean aspect box so fitScale works.
  const width = w > 0 ? w : ext === "svg" ? 1200 : 0;
  const height = h > 0 ? h : ext === "svg" ? 900 : 0;
  if (!width || !height) return { kind: "fallback", bytes: Number.isFinite(bytes) ? bytes : null, note: "Could not read image dimensions" };
  return { kind: "image", rel: `data/hws-view/cache/${name}`, w: width, h: height, bytes: Number.isFinite(bytes) ? bytes : null, svg: ext === "svg" };
}

// Renders a macOS Quick Look thumbnail PNG for PDF / PPTX / XLSX / Pages / Keynote / Numbers.
const DOC_PREVIEW = `
d="$1"; p="$2"
[ -f "$p" ] || exit 2
mkdir -p "$d"
meta=$(stat -f '%m-%z' "$p" 2>/dev/null || stat -c '%Y-%s' "$p" 2>/dev/null || printf '0-0')
bytes="\${meta#*-}"
hash=$(printf '%s|%s' "$p" "$meta" | cksum | cut -d' ' -f1)
out="$hash-preview.png"
if [ ! -f "$d/$out" ]; then
  if command -v qlmanage >/dev/null 2>&1; then
    tmp=$(mktemp -d "$d/ql-XXXXXX")
    qlmanage -t -s 1800 -o "$tmp" "$p" >/dev/null 2>&1 || true
    gen=$(ls "$tmp"/*.png 2>/dev/null | head -n 1)
    if [ -n "$gen" ] && [ -f "$gen" ]; then
      mv -f "$gen" "$d/$out"
    fi
    rm -rf "$tmp"
  fi
fi
if [ ! -f "$d/$out" ]; then
  printf '\\t0 0\\t%s\\n' "$bytes"
  exit 0
fi
dims=$(sips -g pixelWidth -g pixelHeight "$d/$out" 2>/dev/null | awk '/pixelWidth/{w=$2} /pixelHeight/{h=$2} END{if(w&&h)print w, h}')
[ -n "$dims" ] || dims="0 0"
printf '%s\\t%s\\t%s\\n' "$out" "$dims" "$bytes"
`;

export async function prepareDocPreview(path) {
  const r = await exec("sh", ["-c", DOC_PREVIEW, "hws-view-doc", cacheDir(), path]);
  if (r.code === 2) return { kind: "error", message: "File not found" };
  const [name, dims, rawBytes] = (r.stdout ?? "").trim().split("\t");
  const [w, h] = (dims ?? "").split(/\s+/).map(Number);
  const bytes = Number(rawBytes);
  const size = Number.isFinite(bytes) ? bytes : null;
  if (name && w > 0 && h > 0) {
    return { kind: "image", rel: `data/hws-view/cache/${name}`, w, h, bytes: size, preview: true };
  }
  return { kind: "fallback", bytes: size, note: "Preview unavailable here — press o to open in its default app" };
}

// Extracts readable plain text from DOCX / DOC / RTF / ODT on macOS using textutil.
const DOC_TEXT = `
p="$1"
[ -f "$p" ] || exit 2
bytes=$(stat -f '%z' "$p" 2>/dev/null || stat -c '%s' "$p" 2>/dev/null || printf '0')
if command -v textutil >/dev/null 2>&1; then
  text=$(textutil -convert txt -stdout "$p" 2>/dev/null) || exit 3
  printf '%s\\n---HWS-VIEW-BYTES---\\n%s' "$bytes" "$text"
  exit 0
fi
exit 3
`;

export async function prepareDocText(path) {
  const r = await exec("sh", ["-c", DOC_TEXT, "hws-view-textutil", path]);
  if (r.code === 2) return { kind: "error", message: "File not found" };
  if (r.code !== 0) return { kind: "fallback", note: "Press o to open this document in its default app" };
  const marker = "\n---HWS-VIEW-BYTES---\n";
  const split = r.stdout.indexOf(marker);
  const bytes = split === -1 ? null : Number(r.stdout.slice(0, split));
  const raw = split === -1 ? r.stdout : r.stdout.slice(split + marker.length);
  const text = raw.length > MAX_TEXT ? `${raw.slice(0, MAX_TEXT)}\n… (document truncated)` : raw;
  return { kind: "text", text, lines: text.split("\n").length, bytes: Number.isFinite(bytes) ? bytes : null, extracted: true };
}

export async function prepareText(path) {
  const text = await readTextFile(path).catch(() => null);
  if (text === null) return { kind: "error", message: "Could not read this file (missing, unreadable, or over 1 MB)" };
  if (text.includes("\0")) return { kind: "fallback", note: "Binary file — press o to open in its default app" };
  const clipped = text.length > MAX_TEXT ? `${text.slice(0, MAX_TEXT)}\n… (file truncated)` : text;
  return { kind: "text", text: clipped, lines: clipped.split("\n").length, bytes: text.length };
}

export function openExternally(path) {
  const os = win()?.platform;
  const cmd = os === "windows" ? exec("cmd", ["/c", "start", "", path]) : exec(os === "linux" ? "xdg-open" : "open", [path]);
  return cmd.catch(() => {});
}

export function revealInFinder(path) {
  const os = win()?.platform;
  if (os === "windows") return exec("explorer", [`/select,${path}`]).catch(() => {});
  if (os === "linux") {
    return exec("sh", ["-c", 'dbus-send --session --print-reply --dest=org.freedesktop.FileManager1 /org/freedesktop/FileManager1 org.freedesktop.FileManager1.ShowItems array:string:"file://$1" string:"" >/dev/null 2>&1 || xdg-open "$(dirname "$1")"', "reveal", path]).catch(() => {});
  }
  return exec("open", ["-R", path]).catch(() => {});
}

export function copyImageFile(path) {
  const os = win()?.platform;
  if (os === "windows") {
    return exec("powershell", ["-NoProfile", "-Command", "Add-Type -AssemblyName System.Windows.Forms; [Windows.Forms.Clipboard]::SetImage([Drawing.Image]::FromFile($args[0]))", path]);
  }
  if (os === "linux") {
    return exec("sh", ["-c", 'if [ -n "$WAYLAND_DISPLAY" ] && command -v wl-copy >/dev/null; then wl-copy < "$1" >/dev/null 2>&1; else xclip -selection clipboard -t "$(file -b --mime-type "$1")" -i "$1" >/dev/null 2>&1; fi', "copy", path]);
  }
  return exec("osascript", ["-e", `set the clipboard to (read (POSIX file "${path.replace(/"/g, '\\"')}") as «class PNGf»)`]);
}
