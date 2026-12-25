// Kept identical in hws-chat and hws-links. Break display lines at path
// boundaries when possible. The clipboard always receives the original string.
export function destinationLines(raw, columns) {
  const lines = [];
  const chars = Array.from(raw);
  let start = 0;
  while (start < chars.length) {
    let end = start, last = start, width = 0;
    while (end < chars.length && width < columns) {
      const c = chars[end++];
      width += c.codePointAt(0) > 255 ? 2 : 1;
      if ("/?&#".includes(c)) last = end;
    }
    if (end < chars.length && last - start > (end - start) / 2) end = last;
    lines.push(chars.slice(start, end).join(""));
    start = end;
  }
  return lines;
}

export const markdownLinks = () => /\[([^\]\n]+)\]\(\s*(?:<([^>\n]+)>|((?:[^\s()]|\([^()\n]*\))+))(?:\s+"[^"\n]*")?\s*\)/g;

// Preserve the source spelling for Copy link. Ignore link-like punctuation
// at the end of a sentence without dropping balanced parentheses in URLs.
export function linksIn(text) {
  const found = new Map();
  const plain = /(?:https?:\/\/|file:\/\/|(?:^|[\s`"'(])(?:\.\.?|~)?\/)[^\s<>"'`]+/;
  const pattern = new RegExp(markdownLinks().source + "|" + plain.source, "gim");
  for (const m of String(text ?? "").matchAll(pattern)) {
    let raw = m[2] ?? m[3] ?? m[0].trim().replace(/^[`"'(]/, "").replace(/[.,;:!?}]+$/, "");
    if (!m[1]) {
      if (raw.endsWith("]") && !raw.endsWith("[::1]") && !raw.endsWith("[::]")) raw = raw.slice(0,-1);
      const extra = raw.split(")").length - raw.split("(").length;
      if (extra > 0) raw = raw.replace(/\)+$/, end => end.slice(0, -extra));
    }
    if (!raw || raw.length > 8192 || /[\x00-\x1f]/.test(raw) || found.has(raw)) continue;
    found.set(raw, { raw, label: m[1] ?? "" });
  }
  return [...found.values()];
}

// Only a loopback or wildcard HTTP(S) authority is eligible. Retain the exact
// spelling of the path, query, fragment and explicit port, even for signed URLs.
export function preview(raw) {
  const m = /^(https?:\/\/)(localhost\.?|127(?:\.\d{1,3}){3}|0\.0\.0\.0|\[::1?\])(:\d{1,5})?([/?#][^\s\\]*)?$/i.exec(raw);
  if (!m || (m[2].startsWith("127") && m[2].split(".").some(n => Number(n)>255))) return null;
  const port = m[3] ? Number(m[3].slice(1)) : /^https:/i.test(raw) ? 443 : 80;
  if (!port || port > 65535) return null;
  return { port, replace: host => m[1] + host + (m[3] ?? "") + (m[4] ?? "") };
}

export const hasTargets = text => /\]\(|https?:\/\/(?:localhost|127\.|0\.0\.0\.0|\[::)/i.test(text);

// Only split at paragraph breaks. Keep Markdown tables and lists intact.
export function remoteRows(row) {
  if (!hasTargets(row.text) || row.clip) return [row];
  const out = [];
  let at = 0;
  for (const paragraph of row.text.matchAll(/[^\n].*?(?=\n\s*\n|$)/gs)) {
    if (!hasTargets(paragraph[0])) continue;
    const targets = linksIn(paragraph[0]).filter(({raw,label}) => preview(raw) ||
      (label && label !== raw && /^(?:file:\/\/|\.{0,2}\/|~\/)/i.test(raw)));
    if (!targets.length) continue;
    const end = paragraph.index + paragraph[0].length;
    const text = row.text.slice(at,end).trim();
    // A native localhost link would send the user to the wrong computer.
    // Keep its source for Copy and Find. The dedicated row opens its menu.
    let display = text.replace(markdownLinks(), (whole,label,angle,url) =>
      preview(angle ?? url) ? "**" + label + "**" : whole);
    for (const {raw,label} of targets) {
      if (preview(raw) && !label) display = display.replaceAll(raw, "local preview");
    }
    const standalone = targets.length === 1 && preview(targets[0].raw) &&
      (text === targets[0].raw || text === "<"+targets[0].raw+">" ||
       (text.startsWith("[") && text.match(markdownLinks())?.[0] === text));
    if (!standalone) out.push({ ...row, id: at ? row.id + ":md" + at : row.id, text, display });
    at = end;
    for (const {raw,label} of targets) out.push({ kind: "links", id: !out.length ? row.id : row.id + ":link" + out.length, text: raw, label, preview: Boolean(preview(raw)) });
  }
  if (!at) return [row];
  const tail = row.text.slice(at).trim();
  if (tail) out.push({ ...row, id: row.id + ":md" + at, text: tail });
  return out;
}
