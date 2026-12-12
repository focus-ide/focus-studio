// Focus Duo: the Board panel - the shared whiteboard of the user and both agents.
import { t } from "./i18n.js";

const h = (tag: string, cls?: string, text?: string) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};

export class DuoBoard {
  readonly root = h("section", "duo-board");
  readonly head = h("div", "duo-phead");
  private readonly body = h("div", "duo-bbody");

  constructor(private readonly id: string) {
    this.head.append(h("span", "duo-ptitle", t("duo.board")));
    this.root.append(this.head, this.body);
  }

  dispose() { this.body.replaceChildren(); }
}
