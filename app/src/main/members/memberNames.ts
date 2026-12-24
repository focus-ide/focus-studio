// The names AIs get in a tab.
import type { AiPick, MemberInfo } from "../../tabTypes";
import { tabStates } from "../chat/chatState";
import { loadSettings, saveSettings } from "../core/settings";
import { tabs } from "../tabs/tabs";
import { nameParts, NAMES, pickName } from "./names";

/** How many of the names given last are not given again: the tabs closed lately keep theirs to themselves. */
const NAMES_KEPT = 100;
/** The names kept for the AIs that alarms are to add. */
const keptNames = () => [...tabStates.values()].flatMap((st) => (st.alarms ?? []).flatMap((a) => a.name ?? []));
/** A name nobody in the tab has or had, nor anyone in the other tabs; never one that an alarm keeps. */
export function freeName(taken: string[]): string {
  const last = loadSettings().lastNames ?? Object.keys(NAMES).slice(0, 20); // the old list: every earlier tab has names of it
  const name = pickName([...taken, ...keptNames()], [...last, ...[...tabs.values()].flatMap((t) => t.members.map((m) => m.name))]);
  saveSettings({ lastNames: [...last, name].slice(-NAMES_KEPT) });
  return name;
}
/** The AIs a new tab starts with, one for each given: named, those of one kind in different tints. */
export function firstMembers(ais: AiPick[]): MemberInfo[] {
  const list: MemberInfo[] = [];
  for (const { kind, sub } of ais)
    list.push({ id: `m${list.length + 1}`, kind, name: freeName(list.map((x) => x.name)), tint: list.filter((x) => x.kind === kind).length, ...(sub ? { sub } : {}) });
  return list;
}
export function nameMembers(list: MemberInfo[]) {
  for (const m of list) {
    const [base, num] = nameParts(m.name ?? ""), en = base && Object.keys(NAMES).find((k) => NAMES[k].split("|")[0] === base);
    if (en) m.name = en + num; // a tab of an earlier version: its names were in Russian
    if (!m.name) m.name = freeName(list.map((x) => x.name));
  }
}
