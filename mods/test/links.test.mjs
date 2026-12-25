import test from "node:test";
import assert from "node:assert/strict";
import { linksIn, mountedTarget, canOpen } from "../hws-links/targets.js";
import { handleLink } from "../hws-links/link.js";
import Chat from "../hws-chat/main.js";
import { setup, mount } from "./harness.mjs";

const path="/home/test/demo/index.html";
const map={remote:"/home/test",local:"/Volumes/test"};
const text=`[Listen](${path}) and [results](https://example.net/a(b)?x=1#row).`;

test("messages preserve exact destinations, ordering and labels",()=>{
  assert.deepEqual(linksIn(text+" "+path+"."),[{raw:path,label:"Listen"},{raw:"https://example.net/a(b)?x=1#row",label:"results"}]);
  assert.equal(linksIn("[one](<./with spaces/a.pdf>)")[0].raw,"./with spaces/a.pdf");
  assert.equal(linksIn("Visit https://example.org/page.")[0].raw,"https://example.org/page");
});

test("mounts require a configured root and never follow traversal or executable targets",()=>{
  assert.equal(mountedTarget("file:///home/test/a%20b.html#chapter",null,map),"/Volumes/test/a b.html");
  assert.equal(mountedTarget("./x.md:15","/home/test",map),"/Volumes/test/x.md");
  for (const bad of ["/home/testing/a.md","/home/test/%2e%2e/x.md","file://server/home/test/x.md","//host/page","javascript:alert(1)"]) assert.equal(mountedTarget(bad,"/home/test",map),null);
  assert.equal(canOpen("/Volumes/test/app.command"),false);
});

test("right-click a remote response, copy its path, mounted path or next URL",async()=>{
  const H = setup({files:{"/Users/me/.config/herdr-app/remote-paths.json":JSON.stringify({dev:map})}});
  Chat.prototype.messageLinks.call({machine:"dev"},"reply",[{id:"reply",text}]);
  const m=await mount("hws-links", H.overlays[0].props);
  assert.match(m.text(),/Listen/);
  assert.ok(m.has("link-file"));
  await m.click("link-copy");
  assert.equal(H.clipboard,path);
  await m.click("link-local");
  assert.equal(H.clipboard,"/Volumes/test/demo/index.html");
  await m.click("link-next");
  await m.click("link-copy");
  assert.equal(H.clipboard,"https://example.net/a(b)?x=1#row");
  assert.deepEqual(H.calls,[]);
});

test("terminal uses exact remote OSC destination, passes local clicks, reads only a requested screen",async()=>{
  const H=setup({hcCalls:[]});
  const link={kind:"file",raw:path,path:null};
  assert.equal(handleLink({source:{machine:null},link}),"pass");
  assert.equal(handleLink({source:{machine:"dev"},link}),"handled");
  assert.equal(H.overlays[0].props.target,path);
  H.hc=()=>({code:0,stdout:"See https://example.com/download"});
  const m=await mount("hws-links",{terminal:"dev/t4",machine:"dev"});
  await m.click("link-copy");
  assert.deepEqual(H.hcCalls,[["read","dev/t4"]]);
  assert.equal(H.clipboard,"https://example.com/download");
});

import { destinationLines, remoteRows } from "../hws-chat/destinations.js";
import { readFileSync } from "node:fs";

test("a remote path is visible next to its paragraph and each row selects its own destination",async()=>{
  const first = "/home/test/very-long-directory/" + "file".repeat(30) + ".html";
  const message = {kind:"agent",id:"a1",text:`Summary.\n\n[Listen](${first}) — try it.\n\n|Results|\n|---|\n|Pass|\n\n[Details](${path})`};
  const rows = remoteRows(message);
  assert.deepEqual(rows.map(x=>x.kind),["agent","links","agent","links"]);
  assert.equal(rows[1].text,first);
  assert.ok(rows[2].text.startsWith("|Results|"));
  assert.equal(new Set(rows.map(x=>x.id)).size,4);
  const H = setup({files:{"/Users/me/.config/herdr-app/remote-paths.json":JSON.stringify({dev:map})}});
  Chat.prototype.messageLinks.call({machine:"dev"},rows[3].id,rows);
  const m=await mount("hws-links", H.overlays[0].props);
  assert.match(m.text(),/Details/);
  assert.ok(m.text().includes("/Volumes/test/demo/index.html"));
  await m.click("link-copy");
  assert.equal(H.clipboard,path);
});

test("long URLs and paths wrap without losing the filename, query or fragment",async()=>{
  assert.equal(readFileSync(new URL("../hws-chat/destinations.js",import.meta.url),"utf8"),readFileSync(new URL("../hws-links/destinations.js",import.meta.url),"utf8"));
  const url="https://example.net/"+ "abc".repeat(60)+"/report.html?q=one&test=two#details";
  for (const raw of [url,path,"/a/"+"音".repeat(80)+".html"]) {
    const lines=destinationLines(raw,12);
    assert.ok(lines.length>1);
    assert.equal(lines.join(""),raw);
  }
  const H=setup();
  const m=await mount("hws-links",{text:"[Report]("+url+")"});
  assert.ok(m.text().includes("#details"));
  assert.ok(m.has("link-open"));
  await m.click("link-copy");
  assert.equal(H.clipboard,url);
  const webRow={id:"web",kind:"agent",text:"[Report]("+url+")"};
  assert.deepEqual(remoteRows(webRow),[webRow]);
});

import { preview } from "../hws-links/destinations.js";
import { directHost, sshTarget } from "../hws-links/targets.js";

test("only remote preview authorities are replaced and the rest stays byte-for-byte",()=>{
  for (const name of ["localhost","LOCALHOST.","127.0.0.1","127.0.1.1","[::1]","[::]","0.0.0.0"]) {
    const tail = ":8080/a%2F b?where=localhost&x=a+b#here".replace(" ","%20");
    const parsed = preview("https://"+name+tail);
    assert.equal(parsed.port,8080);
    assert.equal(parsed.replace("[fd00::7]"),"https://[fd00::7]"+tail);
  }
  assert.equal(preview("http://localhost").port,80);
  assert.equal(preview("https://localhost?q=1").port,443);
  for (const address of ["http://localhost.example.com","http://localhost@somewhere.com","http://user@localhost","http://localhost:0/","https://127.0.0.300:8","http://0.0.0.0:70000","file:///tmp/index.html","/home/test/file","https://example.org/?q=http://localhost:4000"]) assert.equal(preview(address),null);
  assert.equal(sshTarget([{name:"prod",target:"dev@host:2222"}],"prod"),"host");
  assert.equal(sshTarget([{name:"prod",target:"-other"}],"prod"),null);
  assert.equal(sshTarget([{name:"prod",target:"alias",via:true}],"prod"),null);
  assert.equal(directHost("hostname host\nproxyjump internal"),null);
  assert.equal(directHost("hostname 127.0.0.1"),null);
  assert.equal(directHost("hostname fd00::3"),"[fd00::3]");
});

function previewWorld(result) {
  const H=setup({hcCalls:[], other:(cmd,args) => {
    if(cmd==="ssh")return {code:0,stdout:"hostname 192.0.2.44\nport 22\n"};
    if(cmd==="python3")return typeof result === "function" ? result(args) : {code:0,stdout:result};
    throw new Error(cmd);
  }});
  H.hc=()=>({code:0,stdout:JSON.stringify({machines:[{name:"dev",target:"test@alias:2222",via:false}]})});
  return H;
}
test("remote URL actions appear after one reachable port check and never pass page data to the checker",async()=>{
  const H=previewWorld("reachable");
  const raw="http://localhost:5200/results?q=private#test";
  const rows=remoteRows({kind:"agent",id:"test",text:"[Result]("+raw+")"});
  assert.equal(rows[0].kind,"links");
  assert.ok(rows[0].preview);
  Chat.prototype.messageLinks.call({machine:"dev"},"test",rows);
  const m=await mount("hws-links",H.overlays[0].props);
  assert.deepEqual(H.hcCalls,[["machine","ls","--json"]]);
  assert.deepEqual(H.calls[0].args,["-G","--","alias"]);
  assert.deepEqual(H.calls[1].args.slice(-2),["192.0.2.44","5200"]);
  assert.ok(!JSON.stringify(H.calls).includes("private"));
  const opened=[];
  m.cx.open_url=url=>opened.push(url);
  assert.ok(m.has("link-remote"));
  assert.deepEqual(opened,[]);
  await m.click("link-remote");
  assert.deepEqual(opened,["http://192.0.2.44:5200/results?q=private#test"]);
  await m.click("link-copy-remote");
  assert.equal(H.clipboard,opened[0]);
  await m.click("link-copy");
  assert.equal(H.clipboard,raw);
});

test("unreachable and unknown remote hosts explain forwarding and leave the original intact",async()=>{
  const H=previewWorld("unreachable");
  for (const machine of ["dev","other"]) {
    const m=await mount("hws-links",{machine,target:"http://localhost:3000/"});
    assert.match(m.text(),/forward/i);
    assert.ok(!m.has("link-remote"));
    assert.ok(m.has("link-retry"));
    await m.click("link-copy");
    assert.equal(H.clipboard,"http://localhost:3000/");
  }
  assert.equal(H.calls.length,2);
});

test("an old check cannot replace a new selection, public and local URLs never trigger a port check",async()=>{
  let finish;
  const H=previewWorld(()=>new Promise(r=>{finish=r;}));
  const m=await mount("hws-links",{machine:"dev",text:"http://localhost:4000/ https://example.org/"});
  await m.click("link-next");
  finish({code:0,stdout:"reachable"});
  await m.settle();
  assert.equal(m.view.remote,null);
  assert.ok(!m.has("link-remote"));
  assert.ok(m.has("link-open"));
  await mount("hws-links",{target:"http://localhost:4000/"});
  assert.equal(H.hcCalls.length,1);
  assert.equal(H.calls.length,2);
});
