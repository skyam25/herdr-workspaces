import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { closeOverlay, props } from "herdr";
import { dialogRoot, field, focusField, makeInput, problemLine } from "./hws.js";
import { destinations, visit } from "./navigation.js";
import { Flipped } from "./flipped.js";

const PAGE = 6;
const statusLabel = { waiting: "Tasks", blocked: "Needs you", done: "Done", working: "Working", idle: "Idle" };
const dismiss = () => closeOverlay(props()?.overlay);

export function initSwitcher(view, cx, { rows, boards }) {
  initPicker(view, cx, "Switch agent", "Filter by agent, space, status or address", row => {
    // Focus may have changed or a session may have closed under the dialog.
    const target = destinations(new Flipped(), boards).find(r => r.key === row.key && r.pane === row.pane);
    if (!target) {
      view.problem = "That pane closed or changed. Open the switcher again.";
      cx.notify();
      return;
    }
    dismiss();
    visit(target);
  }, query => {
    const words = query.toLowerCase().split(/\s+/);
    view.rows = rows.filter(r => {
      const text = [r.name, r.detail, r.status, statusLabel[r.status]].join(" ").toLowerCase();
      return words.every(w => text.includes(w));
    });
  });
}

export function initPicker(view, cx, title, placeholder, pick, search) {
  view.heading = title;
  view.rows = [];
  view.at = 0;
  view.pick = pick;
  makeInput(view, "query", { placeholder,
    submit: cx => { if (view.rows[view.at]) pick(view.rows[view.at], cx); },
    change: cx => {
      view.at = 0;
      search(view.values.query.trim(), cx);
    },
  });
  search("", cx);
  focusField(view, "query", cx);
}

export function renderPicker(t, view) {
  const count = view.rows.length;
  const selected = view.rows[view.at];
  const start = Math.floor(view.at / PAGE) * PAGE;
  const onKey = (e, cx) => {
    if (e.key === "escape" && view.detail) view.detail = null;
    else if (e.key === "escape") dismiss();
    else if (count && ["up", "down"].includes(e.key)) view.at = (view.at + (e.key === "up" ? -1 : 1) + count) % count;
    else return;
    view.detail = null;
    cx.stop_propagation();
    cx.notify();
  };
  const row = (r, i) => h_flex().id("pick-" + r.key).h(46).flex_none().items_center().px(10).gap(8).rounded(7)
    .when(start + i === view.at, el => el.bg(t.selected)).hover(s => s.bg(t.hover)).cursor_pointer()
    .on_click((_e, cx) => view.pick(r, cx))
    .child(v_flex().flex_1().min_w(0).gap(3)
      .child(div().truncate().font_medium().child(r.name))
      .child(div().truncate().text_color(t.muted).text_size(11).child(r.detail)))
    .child(div().flex_none().text_size(11).text_color((r.status && t[r.status]) || t.dim).child(r.label ?? statusLabel[r.status] ?? ""));
  return dialogRoot(t, "hws-picker").on_key_down(onKey).p(16).gap(8)
    .child(h_flex().items_center().child(div().flex_1().font_semibold().text_size(15).child(view.heading))
      .child(div().text_size(11).text_color(t.dim).child(count ? (view.at + 1) + " of " + count : "")))
    .child(field(t, view, "query"))
    .when(Boolean(view.detail), el => el.child(v_flex().id("selected-detail").flex_1().min_h(0).overflow_y_scrollbar().p(8).gap(8)
      .child(div().font_semibold().whitespace_normal().child(view.detail.name))
      .child(div().whitespace_normal().child(view.detail.detail))))
    .when(!view.detail, el => el.child(v_flex().flex_1().gap(2).children(view.rows.slice(start, start + PAGE).map(row))
      .when(!count && !view.problem, el => el.child(div().p(10).text_color(t.muted).child(view.loading ? "Searching…" : "No matches")))))
    .when(Boolean(selected?.preview && !view.detail), el => el.child(div().id("pick-preview").h(100).overflow_y_scrollbar().text_size(12)
      .whitespace_normal().child(selected.preview)))
    .when(Boolean(view.problem), el => el.child(problemLine(t, view.problem)))
    .child(h_flex().items_center().gap(10).text_size(11).text_color(t.dim)
      .child(div().flex_1().child(view.busy ? "Opening…" : view.detail ? "Esc  Back to results" : "↑ ↓  Select       Enter  Open       Esc  Close"))
      .when(!view.detail && count > PAGE, el => el.children([-1, 1].map(step =>
        div().id(step < 0 ? "previous-page" : "next-page").cursor_pointer().text_color(t.accent)
          .on_click((_e, cx) => {
            const pages = Math.ceil(count / PAGE);
            view.at = ((start / PAGE + step + pages) % pages) * PAGE;
            cx.notify();
          }).child(step < 0 ? "‹ Previous" : "Next ›")))));
}
