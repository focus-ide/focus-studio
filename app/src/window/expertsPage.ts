// Settings -> Experts: those that come with Focus and the person's own, a row each, opened by a click; one of the person's own as a form; under them the access for AIs outside of Focus (outsideExperts.ts).
import type { FocusApi } from "../bridge.js";
import type { ExpertDraft, ExpertInfo, ExpertMember } from "../expertTypes.js";
import type { MemberKind } from "../tabTypes.js";
import { confirmYesNo, showError } from "./confirmDialogs.js";
import { h, named, words } from "./helpers.js";
import { t } from "./i18n.js";
import { llmIcon } from "./llmIcons.js";
import { askModels, menuRows, modelMenu, popup, STRONGEST } from "./members.js";
import { outsidePart } from "./outsideExperts.js";
import { claudeModelName, modelIn, niceSlug, type CodexModel } from "./models.js";
import { aiItems, startChoices } from "./pickAi.js";

type PageApi = FocusApi;
type Skill = { id: string; name: string; about?: string };
const BOOK = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M12 6c-2-1.5-5-2-9-2v14c4 0 7 .5 9 2 2-1.5 5-2 9-2V4c-4 0-7 .5-9 2zM12 6v14"/></svg>';
/** "xhigh" -> "X-High". */
const effortName = (e: string) => (e === "xhigh" ? "X-High" : e.charAt(0).toUpperCase() + e.slice(1));

/** Who hears of a change of the experts now: the list on the screen. */
let hear: ((list: ExpertInfo[]) => void) | undefined, listening = false;

export async function expertsPage(api: PageApi, body: HTMLElement, open = new Set<string>()) {
  if (!listening) { listening = true; api.onExperts((l) => hear?.(l)); }
  let part: HTMLElement | undefined;
  const draw = (list: ExpertInfo[]) => {
    if (!body.isConnected) return;
    const own = list.filter((x) => !x.builtin), add = h("button", "dlg-secondary small sub-add", t("exp.new"));
    const rows = (l: ExpertInfo[]) => { const box = h("div", "acc-list"); box.append(...l.map((x) => row(api, x, open, edit))); return box; };
    add.addEventListener("click", () => edit());
    const at = body.scrollTop;
    part ??= outsidePart(api, onOff);
    body.replaceChildren(h("h2", "", t("exp.title")), h("p", "dlg-note", t("exp.note")), h("h3", "", t("exp.builtin")), rows(list.filter((x) => x.builtin)),
      h("h3", "", t("exp.custom")), own.length ? rows(own) : h("p", "dlg-note", t("exp.none")), add, part);
    body.scrollTop = at;
  };
  const edit = (x?: ExpertInfo) => {
    hear = undefined; // what is being written stays
    body.replaceChildren(h("h2", "", t("exp.title")), form(api, x, () => void expertsPage(api, body, open)));
    body.scrollTop = 0;
  };
  const list = await api.expertsGet();
  if (!body.isConnected) return;
  hear = draw;
  draw(list);
}

function chip(x: Skill, remove?: () => void): HTMLElement {
  const el = h("span", "xp-chip");
  el.innerHTML = BOOK;
  el.append(x.name);
  if (x.about) el.title = x.about;
  if (remove) el.append(cross(x.name, remove));
  return el;
}
function cross(name: string, remove: () => void): HTMLElement {
  const b = named(h("button", "xp-x", "×"), t("exp.remove", { name }));
  b.addEventListener("click", remove);
  return b;
}

/** A switch; name: what it is of, for a screen reader. */
function onOff(is: boolean, name: string, set: (on: boolean) => Promise<unknown>): HTMLElement {
  const sw = h("button", `xp-sw${is ? " on" : ""}`);
  sw.setAttribute("role", "switch");
  sw.setAttribute("aria-checked", String(is));
  sw.setAttribute("aria-label", name);
  sw.addEventListener("click", () => {
    const on = !sw.classList.contains("on");
    sw.classList.toggle("on", on);
    sw.setAttribute("aria-checked", String(on));
    void set(on).catch((e) => showError(words(e)));
  });
  return sw;
}

/** An expert in the list: its AIs' marks, the name, what it is for, the switch; under them, when it is open, what it is made of. */
function row(api: PageApi, x: ExpertInfo, open: Set<string>, edit: (x: ExpertInfo) => void): HTMLElement {
  const el = h("div", `xp${x.on ? "" : " off"}`), top = h("div", "xp-top"), head = h("button", "xp-open"), ais = h("span", "xp-ais"), txt = h("span", "xp-txt");
  for (const s of x.seats) { const i = h("i", s.missing ? "missing" : ""); i.append(llmIcon(s.kind)); ais.append(i); }
  txt.append(h("b", "", x.name), h("small", "", x.about));
  if (x.on && x.why) txt.append(h("small", "xp-why", t("exp.unavailable", { why: x.why })));
  head.append(ais, txt);
  top.append(head);
  if (!x.builtin) {
    const act = (text: string, go: () => void) => { const b = h("button", "xp-act", text); b.addEventListener("click", go); return b; };
    top.append(act(t("common.edit"), () => edit(x)), act(t("common.delete"), async () => {
      if (!(await confirmYesNo(t("exp.confirmDelete", { name: x.name }), t("exp.confirmDeleteText")))) return;
      const why = await api.expertDelete(x.id).catch(words);
      if (why) void showError(why); else el.remove(); // the list comes anew by itself
    }));
  }
  top.append(onOff(x.on, t("exp.switch", { name: x.name }), (on) => { el.classList.toggle("off", !on); return api.expertSwitch(x.id, on); }));
  el.append(top);
  const more = inside(x), show = () => { const on = open.has(x.id); more.hidden = !on; head.setAttribute("aria-expanded", String(on)); };
  head.addEventListener("click", () => { if (!open.delete(x.id)) open.add(x.id); show(); });
  show();
  el.append(more);
  return el;
}

function inside(x: ExpertInfo): HTMLElement {
  const more = h("div", "xp-more"), team = h("div", "xp-team");
  for (const s of x.seats) {
    const m = h("div", `xp-m${s.missing ? " missing" : ""}`);
    m.append(llmIcon(s.kind), h("span", "", s.name), ...(s.effort ? [h("small", "", effortName(s.effort))] : []), ...(s.missing ? [h("small", "xp-why", s.missing)] : []));
    team.append(m);
  }
  more.append(h("span", "", t("exp.members")), team);
  if (x.skills.length) { const l = h("div", "xp-chips"); l.append(...x.skills.map((s) => chip(s))); more.append(h("span", "", t("exp.skills")), l); }
  if (x.words.trim()) more.append(h("span", "", t("exp.words")), h("div", "xp-words", x.words.trim()));
  return more;
}

/** The person's own expert, or a new one. */
function form(api: PageApi, x: ExpertInfo | undefined, back: () => void): HTMLElement {
  const el = h("div", "xp xp-form"), grid = h("div", "xp-more"), err = h("p", "dlg-err"), bar = h("div", "confirm-bar");
  const field = (tag: "input" | "textarea", value: string, max: number) => { const f = h(tag, "xp-in") as HTMLInputElement | HTMLTextAreaElement; f.value = value; f.maxLength = max; return f; };
  const line = (key: string, ...els: HTMLElement[]) => { const label = h("span", "", t(key)), box = h("div"); els[0].setAttribute("aria-label", t(key)); box.append(...els); grid.append(label, box); };
  const name = field("input", x?.name ?? "", 60), about = field("input", x?.about ?? "", 300), text = field("textarea", x?.words ?? "", 20000);
  const members: ExpertMember[] = x?.members.map((m) => ({ ...m })) ?? [], skills = [...x?.microskills ?? []];

  const models: Partial<Record<MemberKind, CodexModel[]>> = {}, asked = new Set<MemberKind>();
  const load = async (kind: MemberKind) => {
    const was = JSON.stringify(models[kind] ?? []);
    asked.add(kind);
    models[kind] = await askModels(api, { kind });
    asked.delete(kind);
    if (team.isConnected) drawTeam();
    return JSON.stringify(models[kind]) !== was;
  };
  const modelName = ({ kind, model }: ExpertMember) => !model ? t("exp.ownModel") : model === STRONGEST ? t("exp.strongest")
    : modelIn(models[kind] ?? [], model)?.name ?? (kind === "claude" ? claudeModelName(model) : undefined) ?? niceSlug(model);
  const under = (at: HTMLElement, build: (close: () => void) => HTMLElement, cls?: string) => { const r = at.getBoundingClientRect(); popup(r.left, r.bottom + 4, build, cls); };

  const team = h("div", "xp-team"), addAi = h("button", "xp-chip add", t("exp.addAi"));
  const drawTeam = () => {
    team.replaceChildren(...members.map((m) => {
      const r = h("div", "xp-m"), pick = h("button", "xp-pick"), label = modelName(m);
      pick.append(llmIcon(m.kind), h("span", "", label), ...(m.effort ? [h("small", "", effortName(m.effort))] : []));
      pick.title = t("exp.pickModel");
      pick.addEventListener("click", () => under(pick, (close) => modelMenu({
        kind: m.kind, best: true, list: () => models[m.kind] ?? [], asks: () => asked.has(m.kind), load: () => load(m.kind),
        now: () => (m.model ? { model: m.model, effort: m.effort ?? "" } : undefined), apply: (model, effort) => { m.model = model; m.effort = effort; drawTeam(); }, close,
      })));
      r.append(pick, cross(label, () => { members.splice(members.indexOf(m), 1); drawTeam(); }));
      return r;
    }), addAi);
  };
  addAi.addEventListener("click", () => void startChoices(api).then((c) => {
    const seen = new Set<MemberKind>(); // under which subscription it works is decided when it is asked
    const items = aiItems(api, c, ({ kind }) => ({ ais: [{ kind }], run: () => { members.push({ kind, model: STRONGEST, effort: "high" }); drawTeam(); void load(kind); } }));
    under(addAi, (close) => menuRows(items.filter((i) => { const k = i.ais![0].kind; return !seen.has(k) && !!seen.add(k); }), close));
  }));
  drawTeam();
  for (const kind of new Set(members.map((m) => m.kind))) void load(kind);

  let known: Skill[] = x?.skills ?? [];
  const chips = h("div", "xp-chips"), addSkill = h("button", "xp-chip add", t("exp.addSkill")) as HTMLButtonElement;
  const drawSkills = () => {
    addSkill.disabled = !known.some((s) => !skills.includes(s.id));
    chips.replaceChildren(...skills.map((id) => chip(known.find((s) => s.id === id) ?? { id, name: id }, () => { skills.splice(skills.indexOf(id), 1); drawSkills(); })), addSkill);
  };
  addSkill.addEventListener("click", () => under(addSkill, (close) => menuRows(known.filter((s) => !skills.includes(s.id)).map((s) => ({ text: s.name, tip: s.about, run: () => { skills.push(s.id); drawSkills(); } })), close)));
  drawSkills();
  void api.microskillsGet().then((l) => { known = l; drawSkills(); }).catch(() => undefined);

  line("exp.name", name);
  line("exp.about", about, h("small", "set-fine", t("exp.aboutNote")));
  line("exp.members", team);
  line("exp.skills", chips);
  line("exp.words", text);
  const ok = h("button", "dlg-primary", t("common.save")) as HTMLButtonElement, no = h("button", "dlg-secondary", t("common.cancel"));
  ok.addEventListener("click", async () => {
    const draft: ExpertDraft = { ...(x ? { id: x.id } : {}), name: name.value.trim(), about: about.value.trim(), words: text.value.trim(), members, microskills: skills };
    ok.disabled = true;
    const why = await api.expertSave(draft).catch(words);
    ok.disabled = false;
    if (why) err.textContent = why; else back();
  });
  no.addEventListener("click", back);
  bar.append(ok, no);
  const foot = h("div", "xp-foot");
  foot.append(err, bar);
  el.append(grid, foot);
  setTimeout(() => name.focus(), 50);
  return el;
}
