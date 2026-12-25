// These agents update existing messages and can change branches. Read a bounded
// snapshot on their own machine, and skip the body when the source hasn't changed.
export const transcriptNames = { agy: "Antigravity", pi: "Pi", opencode: "OpenCode" };

// OpenCode reports the selected tab as the root OSC 7501 status and its
// sessions as records keyed by id. The launch arguments can be for an old tab.
export function openCodeTarget(t) {
  const status = t.status;
  if (status?.app !== "opencode") return "";
  if (status.state === "idle" && !status.title && t.title === "OpenCode") return "home";
  const sessions = Object.entries(t.records ?? {}).filter(([id, r]) =>
    /^ses_[a-zA-Z0-9_-]+$/.test(id) && r?.app === "opencode");
  if (!sessions.length) return ""; // Older clients: use the CLI selector or conservative lookup.
  const matches = sessions.filter(([, r]) => (r.title ?? "") === (status.title ?? ""));
  return matches.length === 1 ? matches[0][0] : "ambiguous";
}

export function transcriptArgs(kind, t, revision = "", target = kind === "opencode" ? openCodeTarget(t) : "") {
  if (target === "home" || target === "ambiguous") return null;
  const fg = t.foreground;
  const argv = fg.argv ?? [];
  const flag = (...names) => {
    for (let i = 1; i < argv.length && argv[i] !== "--"; i++) {
      for (const name of names) {
        if (argv[i] === name) return argv[i + 1] ?? "";
        if (argv[i].startsWith(name + "=")) return argv[i].slice(name.length + 1);
      }
    }
    return "";
  };
  const session = kind === "pi" ? flag("--session", "--session-id") : kind === "opencode" ? target || flag("-s", "--session") : "";
  const dir = kind === "pi" ? flag("--session-dir") : "";
  const resume = argv.some(a => ["--resume", "-r", "-c", "--continue", "--fork", "--no-session", "attach"].includes(a));
  return ["-I", "-S", "-c", SNAPSHOT, kind, String(fg.pid), fg.cwd ?? t.cwd ?? "", session, dir, resume ? "1" : "0", revision];
}

// Pass only process metadata and session selectors. No prompts or other argv options.
export const SNAPSHOT = String.raw`
import datetime, json, os, re, sqlite3, subprocess, sys, time
from pathlib import Path

kind, pid, cwd, session, directory, resume, old = sys.argv[1:]
if kind == "opencode":
    previous, _, old = old.partition("|")
home = Path.home()
items = []
def command(*args):
    return subprocess.run(args, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True, timeout=3).stdout

def start_ms():
    elapsed = command("ps", "-p", pid, "-o", "etime=").strip()
    parts = list(map(int, re.split("[-:]", elapsed)))[::-1]
    return int(1000 * (time.time() - sum(n*s for n,s in zip(parts,[1,60,3600,86400])) - 2))

# Another foreground CLI can be started here before the first one saves.
# Without an explicit id, don't attach the first file that appears to both.
def shared_folder():
    for peer in command("pgrep", "-x", kind).split():
        if peer == pid: continue
        try:
            if Path("/proc").is_dir(): other = os.readlink("/proc/"+peer+"/cwd")
            else: other = next((s[1:] for s in command("lsof","-a","-p",peer,"-d","cwd","-Fn").splitlines() if s.startswith("n/")),None)
            if other == cwd: return True
        except OSError: continue
    return False

def opened():
    proc = Path("/proc") / pid / "fd"
    if not proc.is_dir():
        return {Path(l[1:]) for l in command("lsof", "-p", pid, "-Fn").splitlines() if l.startswith("n/")}
    files = set()
    for link in proc.iterdir():
        try: files.add(Path(os.readlink(link)))
        except OSError: pass
    return files

def unique(xs):
    xs = list(xs)
    if len(xs) != 1: sys.exit()
    return xs[0]

def changed(file, key):
    global revision
    def stamp(p):
        s = p.stat()
        return [s.st_ino, s.st_mtime_ns, s.st_size]
    wal = Path(str(file)+"-wal")
    revision = json.dumps([key,stamp(file),stamp(wal) if wal.is_file() else None], separators=(",",":"))
    if revision == old:
        print('{"unchanged":true}')
        sys.exit()

def database(file):
    uri = file.resolve().as_uri() + "?mode=ro"
    # Closed WAL databases without sidecars otherwise require creating them.
    if not Path(str(file)+"-wal").exists(): uri += "&immutable=1"
    return sqlite3.connect(uri, uri=True, timeout=1)

def add(key, role, text, at):
    if role in ("user","assistant") and isinstance(text,str) and text.strip():
        items.append(dict(id=kind+"-"+str(key), kind="user" if role=="user" else "agent", text=text, at=at))

# Antigravity's presence lock names the active conversation even with a shared
# server. Its SQLite steps contain protobuf messages. Read only displayed text.
def fields(buf):
    pos = 0
    def number():
        nonlocal pos
        n = 0
        for shift in range(0,70,7):
            b = buf[pos]
            pos += 1
            n |= (b & 127) << shift
            if b < 128: return n
        raise ValueError()
    while pos < len(buf):
        tag = number()
        wire = tag & 7
        if wire == 0: yield tag >> 3, number()
        elif wire in (1,2,5):
            size = number() if wire == 2 else 8 if wire == 1 else 4
            if size > len(buf)-pos: raise ValueError()
            yield tag >> 3, buf[pos:pos+size]
            pos += size
        else: raise ValueError()

def agy():
    base = home/".gemini/antigravity-cli"
    key = unique(p.stem for p in opened() if p.parent == base/"presence" and re.fullmatch(r"[a-fA-F0-9-]{36}\.lock",p.name))
    file = base/"conversations"/(key+".db")
    changed(file,key)
    db = database(file)
    for idx, typ, payload, meta in db.execute("select idx,step_type,step_payload,metadata from steps where step_type in (14,15) and length(step_payload)<=4194304 order by idx desc limit 500"):
        try:
            user = typ == 14
            msg = dict(fields(dict(fields(payload))[19 if user else 20]))
            body = msg.get(2 if user else 1, b"")
            if not body: continue
            stamp = dict(fields(dict(fields(meta or b"")).get(1,b"")))
            at = stamp.get(1,0)*1000 + stamp.get(2,0)//1000000
            add(idx, "user" if user else "assistant", body.decode(), at)
        except (ValueError, KeyError, TypeError, IndexError, AttributeError): continue
        if len(items) >= 200: break
    items.reverse()

def timestamp(value):
    return int(datetime.datetime.fromisoformat(value.replace("Z","+00:00")).timestamp()*1000)

def pi():
    base = Path(os.environ.get("PI_CODING_AGENT_DIR") or home/".pi/agent")
    folder = Path(cwd)/Path(directory).expanduser() if directory else base/"sessions"/("--"+re.sub(r"[/\\:]","-",cwd.lstrip("/"))+"--")
    if not session and (resume == "1" or shared_folder()): return
    explicit = session.endswith(".jsonl")
    paths = [Path(cwd)/Path(session).expanduser()] if explicit else folder.glob("*.jsonl")
    since = 0 if session else start_ms()
    def candidates():
        for f in paths:
            if not f.is_file() or (not session and f.stat().st_mtime*1000 < since): continue
            try:
                with f.open() as stream: head = json.loads(stream.readline(65536))
                if head.get("type")!="session" or head.get("cwd")!=cwd: continue
                if session:
                    if explicit or head["id"].startswith(session): yield f
                elif timestamp(head["timestamp"]) >= since: yield f
            except (OSError,ValueError,KeyError): continue
    file = unique(candidates())
    changed(file,file.name)
    # Follow parentId to exclude abandoned branches. Keep only the recent tail.
    entries = {}
    with file.open("rb") as stream:
        if file.stat().st_size > 8388608:
            stream.seek(-8388608,2)
            stream.readline()
        for line in stream:
            try: e = json.loads(line)
            except ValueError: continue
            if e.get("id"): entries[e["id"]] = e
    key = next(reversed(entries),None)
    while key in entries and len(items)<200:
        e = entries.pop(key)
        key = e.get("parentId")
        if e.get("type")!="message": continue
        m = e["message"]
        body = m.get("content","")
        if isinstance(body,list): body = "\n".join(p.get("text","") for p in body if p.get("type")=="text")
        add(e["id"],m.get("role"),body,m.get("timestamp") or timestamp(e["timestamp"]))
    items.reverse()

def opencode_files():
    data = Path(os.environ.get("XDG_DATA_HOME") or home/".local/share")/"opencode"
    default = data/(os.environ.get("OPENCODE_DB") or "opencode.db")
    # The shared service holds the DB, not the TUI. With an exact id, avoid
    # walking the TUI's descriptors unless the configured DB lacks that session.
    first = session.startswith("ses_") and default.is_file()
    if first: yield default
    files = [p for p in opened() if p.name.startswith("opencode") and p.suffix==".db"]
    file = unique(files) if files else default
    if not first or file != default: yield file

def opencode():
    if not session and (resume == "1" or shared_folder()): return
    where, arg = ("id=?",session) if session else ("time_created>=?",start_ms())
    for file in opencode_files():
        db = database(file)
        tables = {r[0] for r in db.execute("select name from sqlite_master where type='table'")}
        v2 = {"session_v2","session_message","session_part"} <= tables
        table = "session_v2" if v2 else "session"
        if table not in tables: continue
        rows = db.execute("select id from "+table+" where directory=? and parent_id is null and "+where+" limit 2",(cwd,arg)).fetchall()
        if rows: break
    else: return
    key = unique(rows)[0]
    changed(file,key)
    if v2:
        # Current versions store user input on the message, assistant text in parts.
        sql = """select m.id,m.type,m.time_created,p.type,coalesce(p.data,m.data)
                 from session_message m left join session_part p on p.message_id=m.id and p.type='text'
                 where m.session_id=? and (m.type='user' or p.type='text')
                 order by m.seq desc,p.ordinal desc limit 500"""
    else:
        sql = "select m.id,json_extract(m.data,'$.role'),m.time_created,json_extract(p.data,'$.type'),p.data from message m join part p on p.message_id=m.id where m.session_id=? and json_extract(p.data,'$.type')='text' order by m.time_created desc,m.id desc,p.id desc limit 500"
    for mid,role,at,typ,data in db.execute(sql,(key,)):
        part = json.loads(data)
        if part.get("synthetic") or part.get("ignored"): continue
        text = part.get("text","")
        if typ is None and role=="user":
            content = part.get("content",part.get("parts",part.get("prompt",text)))
            if isinstance(content,str): text = content
            if isinstance(content,list):
                text = "\n".join(p.get("text","") for p in content if p.get("type")=="text" and not p.get("synthetic") and not p.get("ignored"))
        if not text: continue
        if items and items[-1]["id"] == kind+"-"+str(mid):
            items[-1]["text"] = text+"\n"+items[-1]["text"]
        else: add(mid,role,text,at)
        if len(items)>=200: break
    items.reverse()
    return key

key = {"agy":agy,"pi":pi,"opencode":opencode}[kind]()
if items or key:
    total = 0
    for i,item in enumerate(reversed(items)):
        total += len(item["text"].encode())
        if total>512000:
            if not i: sys.exit()
            items = items[-i:]
            break
    if kind == "opencode":
        # WAL writes include tool activity and other sessions. Send a new
        # file stamp but no message body when the visible transcript is identical.
        import hashlib
        body = json.dumps([key,items],ensure_ascii=False,separators=(",",":"))
        digest = hashlib.blake2s(body.encode()).hexdigest()
        revision = digest+"|"+revision
        if digest == previous:
            print(json.dumps(dict(revision=revision,unchanged=True)))
            sys.exit()
    print(json.dumps(dict(revision=revision,items=items),ensure_ascii=False))
`;

export function transcriptKind(t) {
  const fg = t?.foreground;
  if (!fg?.pid || /^(?:-?(?:ba|z|fi)?sh|nu|pwsh)$/.test(fg.name)) return null;
  const script = /^(node|bun|deno)$/.test(fg.name) ? fg.argv?.[1]?.split("/").pop() : null;
  for (const key of [t.status?.app, fg.name, fg.argv?.[0]?.split("/").pop(), script]) {
    if (key === "antigravity" || key === "antigravity-cli" || key === "agy") return "agy";
    if (key === "pi" || key === "pi-coding-agent") return "pi";
    if (key === "opencode" || key === "opencode-cli") return "opencode";
  }
  return null;
}
