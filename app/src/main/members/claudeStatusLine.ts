// What Claude Code tells its status line: the context left, the model, the account's limits.
import type { Member } from "../tabs/tabs";
import { seenAwake } from "./claudeHooks";
import { limitWin, takeLineLimits } from "./limits";
import { showMember } from "./memberState";

export let claudeVersion = ""; // Claude Code's version from its status line

/** The status line command's stdin: context, model and effort of this Claude, the limits of its account. */
export function takeStatusLine(m: Member, body: string) {
  let j: any;
  try { j = JSON.parse(body); } catch { return; }
  if (typeof j?.version === "string") claudeVersion = m.version = j.version;
  const ctx = j?.context_window?.used_percentage, md = j?.model, eff = j?.effort?.level;
  if (typeof ctx === "number") m.ctx = ctx;
  if (md && (md.display_name || md.id))
    m.model = { name: String(md.display_name || md.id), id: String(md.id || ""), effort: typeof eff === "string" ? eff : null, fast: j?.fast_mode === true };
  showMember(m);
  seenAwake(m, j?.session_id);
  takeLineLimits(m, limitWin(j?.rate_limits?.five_hour), limitWin(j?.rate_limits?.seven_day));
}
