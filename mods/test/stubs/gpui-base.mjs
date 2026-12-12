import { element, inputState } from "../harness.mjs";

export const v_flex = () => element("v_flex");
export const h_flex = () => element("h_flex");
export const InputState = { new: inputState };
export const Input = { new: (state) => element("input", { state }) };
export const TextareaState = { new: inputState };
export const Textarea = { new: (state) => element("textarea", { state }) };
export const Scrollbar = { new: () => element("scrollbar") };
export const VirtualListScrollHandle = { new: () => ({}) };
export const ScrollHandle = { new: () => ({ scrolledTo: [], scroll_to_item(index) { this.scrolledTo.push(index); }, release() { this.released = true; } }) };
export const TextView = { markdown: (_id, text) => element("textview").child(text) };
export const EditorState = {
  new: (options = {}) => ({
    options,
    released: false,
    set_selected_range(range) { this.selection = range; },
    release() { this.released = true; },
  }),
};
export const Editor = { new: (state) => element("editor", { state }) };
export const v_virtual_list = () => element("virtual_list");
