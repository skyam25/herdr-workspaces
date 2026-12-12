import { watchFolder } from "herdr";

// A quiet folder can stay unchanged for days. End the watch on every poll
// instead of attaching another Promise.race callback to the same promise.
export async function waitForChange(cx, dir, ms) {
  const poll = cx.sleep(ms);
  let watch;
  try {
    watch = watchFolder(dir);
    const paths = await Promise.race([watch, poll]);
    // A reclaimed watch returns an empty batch. Avoid retrying in a tight loop.
    if (!paths?.length) await poll;
  } catch {
    // A missing folder or a full watch pool still gets the regular poll.
    await poll;
  } finally {
    watch?.cancel();
  }
}
