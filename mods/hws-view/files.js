// Pure file classification and tab-list helpers for hws-view. Nothing here calls Herdr.

export const SHARED_TABS = "hws-view.tabs";

export const IMAGE_EXTS = new Set(["png", "jpg", "jpeg", "gif", "webp", "bmp", "tif", "tiff", "heic", "svg"]);
export const CONVERT_IMAGE_EXTS = new Set(["heic", "tif", "tiff", "bmp"]);
export const HTML_EXTS = new Set(["html", "htm"]);
export const MARKDOWN_EXTS = new Set(["md", "markdown", "mdx"]);
export const DOC_TEXT_EXTS = new Set(["docx", "doc", "rtf", "odt", "webarchive"]);
export const DOC_PREVIEW_EXTS = new Set(["pdf", "pptx", "ppt", "xlsx", "xls", "pages", "key", "numbers"]);

const LANG = {
  ts: "js",
  tsx: "js",
  mts: "js",
  cts: "js",
  jsx: "js",
  mjs: "js",
  cjs: "js",
  toml: "yaml",
  yml: "yaml",
  jsonc: "json",
  svelte: "html",
  vue: "html",
  htm: "html",
  zsh: "bash",
  sh: "bash",
  py: "python",
  rb: "ruby",
  rs: "rust",
  md: "markdown",
  mdx: "markdown",
  txt: "txt",
};

export function fileName(path) {
  if (!path) return "";
  const clean = String(path).replace(/\/+$/, "");
  return clean.split("/").pop() || clean;
}

export function extOf(path) {
  const name = fileName(path);
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : "";
}

export function kindOf(path) {
  const ext = extOf(path);
  if (HTML_EXTS.has(ext)) return "html";
  if (IMAGE_EXTS.has(ext)) return "image";
  if (MARKDOWN_EXTS.has(ext)) return "markdown";
  if (DOC_TEXT_EXTS.has(ext)) return "doc-text";
  if (DOC_PREVIEW_EXTS.has(ext)) return "doc-preview";
  return "text";
}

export function formatBadge(path) {
  const ext = extOf(path);
  if (!ext) return "FILE";
  if (ext === "jpeg") return "JPG";
  if (ext === "markdown") return "MD";
  if (ext === "htm") return "HTML";
  if (ext === "yml") return "YAML";
  return ext.toUpperCase();
}

export function langOf(path) {
  const ext = extOf(path);
  return LANG[ext] ?? (ext || "txt");
}

export function shortTabName(path, max = 24) {
  const name = fileName(path);
  if (name.length <= max) return name;
  const keepRight = Math.max(8, Math.floor((max - 1) / 2));
  const keepLeft = Math.max(4, max - 1 - keepRight);
  return `${name.slice(0, keepLeft)}…${name.slice(-keepRight)}`;
}

// Include just enough folder context to distinguish files with the same name.
export function tabName(path, tabs) {
  const parts = path.split("/");
  const others = tabs.filter((tab) => tab.path !== path && fileName(tab.path) === fileName(path));
  if (!others.length) return shortTabName(path);
  let depth = 2;
  while (depth < parts.length && others.some((tab) => tab.path.endsWith("/" + parts.slice(-depth).join("/")))) depth++;
  return parts.slice(-depth, -1).join("/") + "/" + shortTabName(path);
}

// EditorState uses UTF-16 offsets. Exclude the newline, including a Windows CR.
export function lineRange(text, line) {
  if (!Number.isSafeInteger(line) || line < 1) return null;
  let start = 0;
  for (let i = 1; i < line; i++) {
    start = text.indexOf("\n", start) + 1;
    if (!start) return null;
  }
  const next = text.indexOf("\n", start);
  const end = next < 0 ? text.length : next;
  return { start, end: end > start && text[end - 1] === "\r" ? end - 1 : end };
}

export function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes < 0) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(bytes < 10 * 1024 ? 1 : 0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function sanitizeKey(id) {
  return String(id || "default").replace(/[^A-Za-z0-9._-]/g, "_");
}

// Merges incoming file paths into an existing tab list without duplicates.
// Reopening a path transfers Review to the latest opener. Picker files have no owner.
export function mergeTabs(existing, incoming, active = null, line = null, terminal = null) {
  const tabs = Array.isArray(existing)
    ? existing.map((item) => (typeof item === "string" ? { path: item, line: null, terminal: null } : { ...item })).filter((x) => x.path)
    : [];
  const list = Array.isArray(incoming) ? incoming.filter((p) => typeof p === "string" && p.length > 0) : [];
  for (const path of list) {
    const found = tabs.find((t) => t.path === path);
    if (found) {
      found.terminal = terminal;
      found.line = path === (active ?? list.at(-1)) ? line : null;
    } else {
      tabs.push({ path, line: path === (active ?? list.at(-1)) ? line : null, terminal });
    }
  }
  const chosen = active && tabs.some((t) => t.path === active) ? active : list.at(-1) ?? tabs.at(-1)?.path ?? null;
  return { tabs, active: chosen };
}

export function closeTab(tabs, active, path) {
  const index = tabs.findIndex((t) => t.path === path);
  if (index === -1) return { tabs, active };
  const next = tabs.filter((t) => t.path !== path);
  if (next.length === 0) return { tabs: [], active: null };
  if (active !== path) return { tabs: next, active };
  return { tabs: next, active: next[Math.min(index, next.length - 1)].path };
}

export function stepTab(tabs, active, delta) {
  if (tabs.length <= 1) return active;
  const index = Math.max(0, tabs.findIndex((t) => t.path === active));
  return tabs[(index + delta + tabs.length) % tabs.length].path;
}
