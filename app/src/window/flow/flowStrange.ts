// The question before a workflow of a tab out of an archive starts anything: all that it would start, in a list that scrolls.
import type { FlowShot } from "../../flowTypes.js";
import { confirmYesNo } from "../confirmDialogs.js";
import { h } from "../helpers.js";
import { t } from "../i18n.js";
import type { FlowApi } from "./flowApi.js";

const open = new Set<string>();
/** title: of the tab. Asked once for as long as main waits for the answer. */
export function askStrange(api: FlowApi, id: string, title: string, shot: FlowShot | undefined) {
  if (!shot?.strange || open.has(id)) return;
  open.add(id);
  const list = h("div", "confirm-list flow-strange");
  for (const [what, text] of shot.strange) { const row = h("div", "confirm-row"); row.append(h("span", "flow-strange-what", what), h("span", "flow-strange-text", text)); list.append(row); }
  void confirmYesNo(t("flow.strange", { title }), t("flow.strangeWhy"), list).then((yes) => { open.delete(id); api.flowStrange(id, yes); });
}
