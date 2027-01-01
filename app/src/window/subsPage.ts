// Settings -> AI subscriptions: those of Claude and of ChatGPT, a row each (the computer's own login first), the name and the
// icon of one as a form, the sign-in to one more (the AI's program opens the page in the browser, the person signs in there).
import type { MemberKind, SubInfo, SubLogin, SubStatus } from "../tabTypes.js";
import { confirmYesNo, showError } from "./confirmDialogs.js";
import type { FilesApi } from "./filesPanel.js";
import { h } from "./helpers.js";
import { t } from "./i18n.js";
import { familyName, llmIcon } from "./llmIcons.js";
import { SUB_ICONS, subIcon } from "./subs.js";

export interface SubsApi {
  subsGet(): Promise<SubInfo[]>;
  onSubs(cb: (list: SubInfo[]) => void): void;
  subStatus(kind: SubInfo["kind"], id: string): Promise<SubStatus>;
  subSave(sub: SubInfo): Promise<void>;
  /** The sign-in: a known one's again, or (an empty id) one more. "" or why it cannot start; onSubLogin tells how it goes on. */
  subLogin(sub: SubInfo): Promise<string>;
  /** The one under way. */
  subLoginNow(): Promise<{ sub: SubInfo; url?: string } | undefined>;
  subLoginCode(code: string): void;
  subLoginStop(): Promise<void>;
  onSubLogin(cb: (x: SubLogin) => void): void;
  /** "" or what did not work. */
  subDelete(id: string): Promise<string>;
}
type PageApi = SubsApi & Pick<FilesApi, "openExternal">;
type Kind = SubInfo["kind"];
const KINDS: Kind[] = ["claude", "codex"];
const ADD: Record<Kind, string> = { claude: "subs.addClaude", codex: "subs.addCodex" };
const CHEVRON = '<svg width="10" height="6" viewBox="0 0 10 6"><path d="M1 1l4 4 4-4" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const NO_ICON = '<svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.4"><circle cx="9" cy="9" r="6.6"/><path d="M4.5 13.5l9-9"/></svg>';

/** Who hears of the sign-in now: the form on the screen. */
let hearLogin: ((x: SubLogin) => void) | undefined, listening = false;

/** What is open on the page: a subscription's form, or that of a new one of a kind; waits: its sign-in goes on. */
interface Open { sub: SubInfo; fresh?: true; waits?: { url?: string } }

export async function subsPage(api: PageApi, body: HTMLElement, open?: Open) {
  if (!listening) { listening = true; api.onSubLogin((x) => hearLogin?.(x)); }
  hearLogin = undefined;
  const list = await api.subsGet();
  if (!open) { // the page was left while a sign-in went on
    const now = await api.subLoginNow();
    if (now) open = { sub: now.sub, waits: { url: now.url }, ...(list.some((x) => x.id === now.sub.id) ? {} : { fresh: true as const }) };
  }
  if (!body.isConnected) return;
  body.replaceChildren(h("h2", "", t("subs.title")), h("p", "dlg-note", t("subs.note")));
  const again = (o?: Open) => void subsPage(api, body, o);
  for (const kind of KINDS) {
    const own = list.filter((x) => x.kind === kind), box = h("div", "acc-list");
    body.append(head(kind), box);
    for (const x of own) box.append(open?.sub.kind === kind && open.sub.id === x.id && !open.fresh ? form(api, open, own, again) : row(api, x, again));
    if (open?.fresh && open.sub.kind === kind) { box.append(form(api, open, own, again)); continue; }
    const add = h("button", "dlg-secondary small sub-add", t(ADD[kind]));
    add.addEventListener("click", () => {
      const name = t("subs.second");
      again({ fresh: true, sub: { id: "", kind, name: own.some((x) => x.name === name) ? "" : name, icon: ["gold-work", "blue-work"].find((i) => !own.some((x) => x.icon === i)) } });
    });
    body.append(add);
  }
  for (const kind of ["gemini", "grok"] as const) body.append(head(kind), h("p", "dlg-note", t(`subs.${kind}`)));
  body.querySelector(".acc-form")?.scrollIntoView({ block: "nearest" });
}

function head(kind: MemberKind): HTMLElement {
  const el = h("div", "sub-head");
  el.append(llmIcon(kind), familyName(kind));
  return el;
}

function row(api: PageApi, x: SubInfo, again: (o?: Open) => void): HTMLElement {
  const r = h("div", "acc-row"), main = h("div", "acc-main"), about = h("small", "", "…");
  main.append(h("b", "", x.name), about);
  if (x.icon) r.append(subIcon(x.icon));
  const button = (text: string, click: () => void) => {
    const b = h("button", "dlg-secondary small", text);
    b.addEventListener("click", click);
    return b;
  };
  const edit = button(t("common.edit"), () => again({ sub: x }));
  r.append(main, edit);
  if (x.id) r.append(button(t("common.delete"), async () => {
    if (!(await confirmYesNo(t("subs.confirmDelete", { name: x.name }), t("subs.confirmDeleteText")))) return;
    r.remove(); // its AIs are leaving and its folder goes to the bin meanwhile: seconds
    const why = await api.subDelete(x.id);
    again();
    if (why) void showError(why);
  }));
  void api.subStatus(x.kind, x.id).catch((): SubStatus => ({ in: false })).then((s) => {
    about.textContent = [...(s.in ? [s.plan, s.email] : [t("subs.out")]), x.id ? "" : t("subs.ownLogin")].filter(Boolean).join(" · ");
    if (x.id && !s.in) edit.before(button(t("subs.login"), async () => { // its login is gone: signed in again
      const why = await api.subLogin(x);
      if (why) void showError(why); else again({ sub: x, waits: {} });
    }));
  });
  return r;
}

/** The icon and the name of one; for a new one the way to its sign-in; while that goes on, what is waited for. */
function form(api: PageApi, o: Open, own: SubInfo[], again: (o?: Open) => void): HTMLElement {
  const f = h("div", "acc-form sub-form"), err = h("p", "dlg-err"), bar = h("div", "confirm-bar"), { sub } = o;
  const button = (cls: string, text: string, click: () => void) => {
    const b = h("button", cls, text) as HTMLButtonElement;
    b.addEventListener("click", click);
    return b;
  };
  if (o.waits) {
    const link = button("dlg-secondary small sub-add", t("subs.pageAgain"), () => { if (o.waits?.url) void api.openExternal(o.waits.url); });
    const showUrl = () => { link.hidden = !o.waits?.url; };
    showUrl();
    const code = h("input") as HTMLInputElement, field = h("label", "dlg-field"), send = button("dlg-secondary", t("subs.codeSend"), () => { if (code.value.trim()) { api.subLoginCode(code.value); code.value = ""; } });
    code.addEventListener("keydown", (e) => { if (e.key === "Enter") send.click(); });
    const line = h("div", "sub-code");
    line.append(code, send);
    field.append(h("span", "", t("subs.code")), line);
    f.append(h("p", "", t("subs.waits", { name: familyName(sub.kind) })), link, ...(sub.kind === "claude" ? [field] : []), err, bar);
    bar.append(button("dlg-secondary", t("common.cancel"), () => void api.subLoginStop().then(() => again())));
    hearLogin = (x) => {
      if (!f.isConnected) return;
      if (x.url) { o.waits = { url: x.url }; showUrl(); }
      if (x.done) again();
      if (x.error) { again({ sub, ...(o.fresh ? { fresh: true as const } : {}) }); void showError(x.error); }
    };
    return f;
  }
  let icon = sub.icon;
  const two = h("div", "sub-two"), pick = h("button", "sub-pick") as HTMLButtonElement, iconField = h("div", "dlg-field"), nameField = h("label", "dlg-field"), name = h("input") as HTMLInputElement;
  const drawPick = () => {
    pick.replaceChildren(icon ? subIcon(icon) : h("span", "", t("subs.noIcon")));
    pick.insertAdjacentHTML("beforeend", CHEVRON);
  };
  drawPick();
  pick.addEventListener("click", () => iconTable(two, pick, icon, (v) => { icon = v; drawPick(); }));
  iconField.append(h("span", "", t("subs.icon")), pick);
  name.value = sub.name;
  name.maxLength = 40;
  nameField.append(h("span", "", t("subs.name")), name);
  two.append(iconField, nameField);
  f.append(two, h("p", "dlg-note", t("subs.iconNote")));
  if (o.fresh) f.append(h("p", "dlg-note", t(sub.kind === "claude" ? "subs.howClaude" : "subs.howCodex")), h("p", "dlg-note", t(sub.kind === "claude" ? "subs.apartClaude" : "subs.apartCodex")));
  const value = (): SubInfo => ({ id: sub.id, kind: sub.kind, name: name.value.trim() || (sub.id ? sub.name : o.fresh ? t("subs.second") : ""), icon });
  const ok = button("dlg-primary", t(o.fresh ? "subs.login" : "subs.done"), async () => {
    const x = value();
    if (own.some((y) => y.name === (x.name || t("subs.own")) && (o.fresh || y.id !== x.id))) { err.textContent = t("subs.sameName"); return; }
    if (!o.fresh) { await api.subSave(x); again(); return; }
    ok.disabled = true;
    const why = await api.subLogin(x);
    if (why) { ok.disabled = false; err.textContent = why; } else again({ sub: x, fresh: true, waits: {} });
  });
  name.addEventListener("keydown", (e) => { if (e.key === "Enter") ok.click(); });
  bar.append(ok, button("dlg-secondary", t("common.cancel"), () => again()));
  f.append(err, bar);
  setTimeout(() => name.focus(), 50);
  return f;
}

/** The icons under the button, ten in a row, "no icon" above them; closes on a choice, Esc or a press outside. */
function iconTable(at: HTMLElement, by: HTMLElement, icon: string | undefined, choose: (v: string | undefined) => void) {
  const was = at.querySelector(".sub-icons");
  if (was) { was.remove(); return; }
  const box = h("div", "sub-icons"), none = h("button", `sub-none${icon ? "" : " on"}`), grid = h("div", "sub-grid");
  const close = () => { box.remove(); by.classList.remove("open"); document.removeEventListener("pointerdown", off, true); document.removeEventListener("keydown", off, true); };
  const off = (e: Event) => {
    if (e instanceof KeyboardEvent) { if (e.key !== "Escape") return; e.stopPropagation(); close(); by.focus(); return; }
    if (!box.contains(e.target as Node) && !by.contains(e.target as Node)) close();
  };
  const take = (v?: string) => { close(); choose(v); by.focus(); };
  none.innerHTML = NO_ICON;
  none.append(t("subs.noIcon"));
  none.addEventListener("click", () => take());
  SUB_ICONS.forEach((v, i) => {
    const b = h("button", v === icon ? "on" : "");
    b.setAttribute("aria-label", t("subs.iconN", { n: i + 1 }));
    b.append(subIcon(v));
    b.addEventListener("click", () => take(v));
    grid.append(b);
  });
  box.append(none, grid);
  at.append(box);
  by.classList.add("open");
  box.scrollIntoView({ block: "nearest" });
  document.addEventListener("pointerdown", off, true);
  document.addEventListener("keydown", off, true);
}
