// Settings window: tabs on the left, General here, the projects in projectsPage.ts, the AIs' subscriptions in
// subsPage.ts, the limits in limitsPage.ts, voice input in voicePage.ts, the accounts in accountForms.ts.

import { accountsPage, type AccountInput, type AccountView } from "./accountForms.js";
import type { FilesApi } from "./filesPanel.js";
import type { GrabKey } from "../tabTypes.js";
import { lang, t } from "./i18n.js";
import { h } from "./helpers.js";
import { limitsPage, type LimitsApi } from "./limitsPage.js";
import { projectsPage, type ProjectsApi } from "./projectsPage.js";
import { subsPage, type SubsApi } from "./subsPage.js";
import type { VoiceApi } from "./voiceModels.js";
import { voicePage } from "./voicePage.js";

export interface SettingsApi extends LimitsApi {
  accountsList(): Promise<AccountView[]>;
  accountSave(a: AccountInput): Promise<string | undefined>;
  accountCheck(a: AccountInput): Promise<{ user?: string; name?: string; scopes?: string; error?: string }>;
  accountDelete(id: string): Promise<void>;
  langGet(): Promise<{ chosen: string; active: string }>;
  langSet(v: string): Promise<void>;
  relaunch(): Promise<void>;
  guideGet(): Promise<boolean>;
  guideSet(on: boolean): Promise<void>;
  trustTabsGet(): Promise<boolean>;
  trustTabsSet(on: boolean): Promise<void>;
  /** ChatGPT asks the person for permission; own: the person's own Codex config decides that. */
  gptAsksGet(): Promise<{ on: boolean; own: boolean }>;
  gptAsksSet(on: boolean): Promise<void>;
  grabKeyGet(): Promise<GrabKey>;
  grabKeySet(k: GrabKey): Promise<void>;
  versionsOnGet(): Promise<boolean>;
  versionsOnSet(on: boolean): Promise<void>;
  crashReportsGet(): Promise<boolean>;
  crashReportsSet(on: boolean): Promise<void>;
  workDirGet(): Promise<string>;
  workDirPick(): Promise<string>;
  updateGet(): Promise<{ version: string; auto: boolean; status: UpdateStatus }>;
  updateSetAuto(on: boolean): Promise<void>;
  updateCheck(): Promise<void>;
  updateInstall(): Promise<"ok" | "changed" | "failed">;
}

export interface ReleaseNote { version: string; en?: string[]; ru?: string[] }
export interface UpdateStatus { state: string; version?: string; percent?: number; error?: string; notes?: ReleaseNote[] }

/** Status line for Settings -> General (the tab-bar strip shows only available / downloading / ready). */
export function updateText(s: UpdateStatus): string {
  const v = { version: s.version ?? "", percent: s.percent ?? 0, error: s.error ?? "" };
  switch (s.state) {
    case "checking": return t("upd.checking");
    case "none": return t("upd.none");
    case "available": return t("upd.available", v);
    case "downloading": return t("upd.downloading", v);
    case "ready": return t("upd.ready", v);
    case "error": return t("upd.error", v);
    case "unsupported": return t("upd.unsupported");
    default: return "";
  }
}

/** page: the one shown first, General when not said. */
export function openSettings(api: SettingsApi & ProjectsApi & SubsApi & VoiceApi & Pick<FilesApi, "openExternal">, page: "general" | "projects" | "subs" | "limits" | "voice" | "accounts" | "keys" = "general") {
  const back = h("div", "dlg-back focus-confirm settings-back");
  const win = h("div", "settings");
  const nav = h("nav", "settings-nav");
  let body = h("div", "settings-body");
  const close = h("button", "settings-close", "×");
  close.setAttribute("aria-label", t("common.close"));
  win.append(nav, body, close);
  back.appendChild(win);
  document.body.appendChild(back);
  requestAnimationFrame(() => back.classList.add("in"));
  const done = () => {
    document.removeEventListener("keydown", key);
    back.classList.remove("in");
    setTimeout(() => back.remove(), 160);
  };
  const key = (e: KeyboardEvent) => { if (e.key === "Escape" && !document.querySelector(".focus-confirm:not(.settings-back)")) done(); };
  document.addEventListener("keydown", key);
  close.addEventListener("click", done);
  back.addEventListener("mousedown", (e) => { if (e.target === back) done(); });

  const pages: Record<typeof page, [string, () => void]> = {
    general: [t("set.general"), () => void generalPage(api, body)],
    projects: [t("proj.title"), () => void projectsPage(api, body)],
    subs: [t("subs.title"), () => void subsPage(api, body)],
    limits: [t("lim.title"), () => void limitsPage(api, body)],
    voice: [t("voice.title"), () => voicePage(api, body)],
    accounts: [t("acc.title"), () => void accountsPage(api, body)],
    keys: [t("keys.title"), () => void keysPage(api, body)],
  };
  for (const [id, [title, show]] of Object.entries(pages)) {
    const b = h("button", "settings-tab", title);
    b.addEventListener("click", () => {
      for (const x of Array.from(nav.children)) x.classList.toggle("on", x === b);
      const fresh = h("div", "settings-body"); // the page before may still be filling its own
      body.replaceWith(fresh);
      body = fresh;
      show();
    });
    nav.appendChild(b);
    if (id === page) b.click();
  }
}

/** Hotkeys. */
async function keysPage(api: SettingsApi, body: HTMLElement) {
  const field = h("label", "dlg-field"), sel = h("select") as HTMLSelectElement;
  for (const [v, name] of [["alt", "Alt"], ["ctrl", "Ctrl"], ["off", t("keys.off")]]) sel.add(new Option(name, v));
  sel.value = await api.grabKeyGet();
  sel.addEventListener("change", () => void api.grabKeySet(sel.value as GrabKey));
  field.append(h("span", "", t("result.frameToChat")), sel);
  body.replaceChildren(h("h2", "", t("keys.title")), field, h("p", "dlg-note", t("keys.grabNote")));
}

/** General: interface language (applied after a restart; the button restarts Focus with the tabs as they are). */
async function generalPage(api: SettingsApi, body: HTMLElement) {
  body.replaceChildren();
  body.appendChild(h("h2", "", t("set.general")));
  const { chosen } = await api.langGet();
  const wrap = h("label", "dlg-field");
  const sel = h("select") as HTMLSelectElement;
  for (const [v, k] of [["system", "set.langSystem"], ["ru", "set.langRu"], ["en", "set.langEn"]]) {
    const o = h("option", "", t(k)) as HTMLOptionElement;
    o.value = v;
    sel.appendChild(o);
  }
  sel.value = chosen;
  wrap.append(h("span", "", t("set.lang")), sel);
  const note = h("p", "dlg-note");
  const restart = h("button", "dlg-primary", t("set.restart"));
  restart.hidden = true;
  restart.addEventListener("click", () => void api.relaunch());
  sel.addEventListener("change", async () => {
    await api.langSet(sel.value);
    note.textContent = t("set.langNote");
    restart.hidden = false;
  });
  body.append(wrap, note, restart);
  await workDir(api, body);
  // the Focus guide as a Claude Code skill in the user's ~/.claude/skills/focus (on by default)
  await checkbox(body, "set.claudeGuide", api.guideGet, api.guideSet);
  // trust: the CLIs do not ask about the tabs' own folders
  await checkbox(body, "set.trustTabs", api.trustTabsGet, api.trustTabsSet);
  // who answers when ChatGPT needs more than its folders: the person or Codex's automatic reviewer (off by default)
  const gpt = await api.gptAsksGet(), asks = await checkbox(body, "set.gptAsks", async () => gpt.on, api.gptAsksSet);
  if (gpt.own) { asks.box.disabled = true; asks.note.textContent = t("set.gptAsksOwn"); }
  // versions: each tab's own folder a local git repository with a version per finished stage (off by default)
  await checkbox(body, "set.versions", api.versionsOnGet, api.versionsOnSet);
  // Focus's own crashes sent to its developers without asking (on by default)
  await checkbox(body, "set.crashReports", api.crashReportsGet, api.crashReportsSet);
  await updates(api, body);
}

/** A setting that is on or off: a checkbox with its name (the key) and a note under it (the key + "Note"). */
async function checkbox(body: HTMLElement, key: string, get: () => Promise<boolean>, set: (on: boolean) => Promise<unknown>) {
  const field = h("div", "dlg-field");
  const row = h("label", "upd-auto");
  const box = h("input") as HTMLInputElement;
  box.type = "checkbox";
  box.checked = await get();
  box.addEventListener("change", () => void set(box.checked));
  row.append(box, h("span", "", t(key)));
  const note = h("p", "dlg-note", t(`${key}Note`));
  field.append(row, note);
  body.appendChild(field);
  return { box, note };
}

/** General -> folder for thin copies of branches (a change applies to new copies only). */
async function workDir(api: SettingsApi, body: HTMLElement) {
  const field = h("div", "dlg-field");
  const row = h("div", "work-dir");
  const where = h("code", "", await api.workDirGet());
  const pick = h("button", "dlg-secondary small", t("set.workDirPick"));
  pick.addEventListener("click", async () => { where.textContent = await api.workDirPick(); });
  row.append(where, pick);
  field.append(h("span", "", t("set.workDir")), row, h("p", "dlg-note", t("set.workDirNote")));
  body.appendChild(field);
}

/** General -> Updates: automatic checks on/off, "check now", the current version. */
async function updates(api: SettingsApi, body: HTMLElement) {
  const u = await api.updateGet();
  body.appendChild(h("h2", "upd-head", t("upd.title")));
  const auto = h("label", "upd-auto");
  const box = h("input") as HTMLInputElement;
  box.type = "checkbox";
  box.checked = u.auto;
  box.addEventListener("change", () => void api.updateSetAuto(box.checked));
  auto.append(box, h("span", "", t("upd.auto")));
  const ver = h("p", "dlg-note", t("upd.version", { version: u.version }));
  const bar = h("div", "upd-bar");
  const check = h("button", "dlg-secondary", t("upd.check"));
  const install = h("button", "dlg-primary", t("upd.install"));
  const state = h("p", "dlg-note upd-state");
  // what's new: every release between the installed version and the offered one, newest first
  const news = h("div", "upd-news"), notesBox = h("div", "upd-notes");
  news.append(h("p", "dlg-note", t("upd.news")), notesBox);
  const show = (s: UpdateStatus) => {
    state.textContent = updateText(s);
    const list = s.notes ?? [];
    news.hidden = !list.length;
    notesBox.replaceChildren(...list.map((n) => {
      const sec = h("section");
      const items = (lang() === "ru" ? n.ru : n.en) ?? n.en ?? n.ru ?? [];
      const ul = h("ul");
      ul.append(...items.map((x) => h("li", "", x)));
      sec.append(h("h3", "", n.version), ul);
      return sec;
    }));
    install.hidden = s.state !== "available";
    check.hidden = s.state === "available" || s.state === "downloading" || s.state === "ready" || s.state === "unsupported";
  };
  check.addEventListener("click", () => void api.updateCheck());
  install.addEventListener("click", () => window.dispatchEvent(new CustomEvent("focus-update-install")));
  // the window's news about updates, until this page of the settings is gone
  const gone = new AbortController();
  const hear = (type: string, fn: (e: CustomEvent) => void) => window.addEventListener(type,
    (e) => { if (state.isConnected) fn(e as CustomEvent); else gone.abort(); }, { signal: gone.signal });
  hear("focus-update-installing", () => {
    (install as HTMLButtonElement).disabled = true;
    check.hidden = true;
    state.textContent = t("upd.checking");
    state.classList.add("installing");
  });
  const back = () => { (install as HTMLButtonElement).disabled = false; state.classList.remove("installing"); };
  hear("focus-update-install-back", back); // another version now: shown, the next click is awaited
  hear("focus-update-install-failed", () => { back(); state.textContent = t("upd.installFailed"); });
  bar.append(check, install);
  body.append(auto, ver, bar, state, news);
  show(u.status);
  hear("focus-update", (e) => show(e.detail));
}
