// Keep this file identical in hws-panel and hws-agents. Each mod loads its own copy.
import { div } from "gpui-kit";

function cancelDrag(state, cx) {
  if (!state.drag) return;
  state.drag = null;
  cx.notify();
}

// Like the Spaces list, dropping on a row takes its position. Only rows in
// the source group participate. A click or a little jitter stays a click.
export function draggable(row, t, state, group, id, order, inset, onDrop) {
  const drag = state.drag;
  const marker = drag?.group === group && drag.over === id;
  return row.relative()
    .when(drag?.moved && drag.source === id, (el) => el.opacity(0.5))
    .when(marker, (el) => el.child(div().absolute().left(inset).right(4).h(2).bg(t.accent)
      .when(drag.before, (line) => line.top(0))
      .when(!drag.before, (line) => line.bottom(0))))
    .on_mouse_down("left", (e, cx) => {
      state.drag = { group, source: id, y: e.position.y };
      cx.notify();
    })
    .on_mouse_move((e, cx) => {
      const d = state.drag;
      if (!d || e.pressed_button !== "left" || d.group !== group || d.source === id) return;
      if (!order.includes(d.source)) return cancelDrag(state, cx);
      if (!d.moved && Math.abs(e.position.y - d.y) < 4) return;
      d.moved = true;
      d.bounds = e.bounds;
      if (d.over === id) return;
      d.over = id;
      d.before = order.indexOf(d.source) > order.indexOf(id);
      cx.notify();
    })
    .on_mouse_up("left", (_e, cx) => {
      const d = state.drag;
      cancelDrag(state, cx);
      if (d?.group !== group || d.over !== id || !order.includes(d.source)) return;
      onDrop(d.source, d.before, cx);
    });
}

function inside({ x, y }, bounds) {
  return bounds && x >= bounds.x && x < bounds.x + bounds.width && y >= bounds.y && y < bounds.y + bounds.height;
}

// Releases over a row reach that row first. Watch outside the list too,
// including a button released outside the window and reported on reentry.
export function dragList(list, state) {
  return list
    .on_mouse_up("left", (_e, cx) => cancelDrag(state, cx))
    .when(state.drag, (el) => el
      .on_window_mouse_up("left", (e, cx) => {
        if (!inside(e.position, e.bounds)) cancelDrag(state, cx);
      })
      .on_window_mouse_move((e, cx) => {
        if (e.pressed_button !== "left") return cancelDrag(state, cx);
        const d = state.drag;
        if (d?.over && !inside(e.position, d.bounds)) {
          d.over = null;
          cx.notify();
        }
      }));
}
