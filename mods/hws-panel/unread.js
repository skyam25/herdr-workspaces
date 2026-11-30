// Spaces the person marked unread from the space menu, to come back to.
// The marks live in `shared("hws.space.unread")`, an object keyed by space id.
// hws-spaces reads the same key to draw its dot.
//
// A mark clears when its space is shown again after the person has been elsewhere.
// Marking the space on screen holds until they leave it and come back.

import { setShared, shared, spaces } from "herdr";

export const UNREAD = "hws.space.unread";

const RANK = ["blocked", "done", "working", "idle"];

function marks() {
  const value = shared(UNREAD);
  return value && typeof value === "object" && !Array.isArray(value) ? value : {};
}

export const isMarked = (id) => Boolean(marks()[id]);

export function setMarked(id, on) {
  const next = { ...marks() };
  if (on) next[id] = { away: !spaces().find((s) => s.id === id)?.active };
  else delete next[id];
  setShared(UNREAD, next);
}

// A marked space shows Done, unless its agents already show something more urgent.
export function shownStatus(space) {
  if (!isMarked(space.id)) return space.status;
  const rank = RANK.indexOf(space.status);
  return rank !== -1 && rank < RANK.indexOf("done") ? space.status : "done";
}

// Runs on each sidebar draw and writes only on change. A mark whose space has
// closed is dropped once the local spaces have loaded.
export function settleMarks(shown = spaces()) {
  const current = marks();
  const loaded = shown.some((s) => !s.machine);
  const next = {};
  for (const [id, mark] of Object.entries(current)) {
    const space = shown.find((s) => s.id === id);
    if (!space) {
      if (!loaded) next[id] = mark;
      continue;
    }
    if (space.active && mark.away) continue;
    next[id] = space.active ? mark : { away: true };
  }
  if (JSON.stringify(next) !== JSON.stringify(current)) setShared(UNREAD, next);
}
