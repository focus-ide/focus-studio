// Settings window: tabs on the left; General, Working with AI and Shortcuts here, the experts in expertsPage.ts, the AIs' subscriptions in subsPage.ts, their
// limits in limitsPage.ts, voice input in voicePage.ts, the projects in projectsPage.ts, the git accounts in accountForms.ts.

import { accountsPage, type AccountInput, type AccountView } from "./accountForms.js";
import type { FilesApi } from "./filesPanel.js";
import type { GrabKey, MemberKind } from "../tabTypes.js";
import { lang, t } from "./i18n.js";
import { h } from "./helpers.js";
import { expertsPage } from "./expertsPage.js";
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
  /** True: the page is about to be loaded again in the other language. */
  langSet(v: string): Promise<boolean>;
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
  updateGet(): Promise<{ version: string; auto: boolean; status: UpdateStatus }>;
  updateSetAuto(on: boolean): Promise<void>;
  updateCheck(): Promise<void>;
  updateInstall(): Promise<"ok" | "changed" | "failed">;
  /** The AIs at work now, which an update would cut off. */
  updateBusy(): Promise<{ kind: MemberKind; name: string; tab: string }[]>;
}

export interface ReleaseNote { version: string; en?: string[]; ru?: string[] }
export interface UpdateStatus { state: string; version?: string; percent?: number; error?: string; notes?: ReleaseNote[]; quiet?: boolean }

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
export function openSettings(api: SettingsApi & ProjectsApi & SubsApi & VoiceApi & Pick<FilesApi, "openExternal">, page: "general" | "ai" | "experts" | "subs" | "limits" | "voice" | "keys" | "projects" | "accounts" = "general") {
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
    ai: [t("set.ai"), () => void aiPage(api, body)],
    experts: [t("exp.title"), () => void expertsPage(api as unknown as Parameters<typeof expertsPage>[0], body)],
    subs: [t("subs.title"), () => void subsPage(api, body)],
    limits: [t("lim.title"), () => void limitsPage(api, body)],
    voice: [t("voice.title"), () => voicePage(api, body)],
    keys: [t("keys.title"), () => void keysPage(api, body)],
    projects: [t("proj.title"), () => void projectsPage(api, body)],
    accounts: [t("acc.title"), () => void accountsPage(api, body)],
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

const MOUSE = '<svg width="13" height="17" viewBox="0 0 13 17" fill="none" stroke="currentColor" stroke-width="1.2"><path d="M6.5 1A5.5 5.5 0 0 0 1 6.5V7h5.5z" fill="currentColor" stroke="none"/><rect x="1" y="1" width="11" height="15" rx="5.5"/><path d="M1 7h11M6.5 1v6"/></svg>';

/** Shortcuts: what is held or pressed, by where it acts. The mouse button of "Frame to chat" is always the left one. */
async function keysPage(api: SettingsApi, body: HTMLElement) {
  const row = h("div", "key-row"), sel = h("select", "dlg-select") as HTMLSelectElement;
  const plus = h("span", "", "+"), plate = h("span", "key-plate"), note = h("p", "dlg-note", t("keys.grabNote"));
  for (const [v, name] of [["alt", "Alt"], ["ctrl", "Ctrl"], ["off", t("keys.off")]]) sel.add(new Option(name, v));
  sel.value = await api.grabKeyGet();
  sel.setAttribute("aria-label", t("result.frameToChat"));
  plate.innerHTML = MOUSE;
  plate.append(t("keys.leftButton"));
  const show = () => { for (const x of [plus, plate, note]) x.hidden = sel.value === "off"; };
  sel.addEventListener("change", () => { show(); void api.grabKeySet(sel.value as GrabKey); });
  show();
  row.append(h("span", "key-name", t("result.frameToChat")), sel, plus, plate);
  body.replaceChildren(h("h2", "", t("keys.title")), h("h3", "", t("keys.result")), row, note);
}

/** General: Focus itself - its version and updates, language, tabs without a project, crash reports. */
async function generalPage(api: SettingsApi, body: HTMLElement) {
  body.replaceChildren(h("h2", "", t("set.general")));
  const news = await updates(api, body);
  await language(api, body);
  // versions: each tab's own folder a local git repository with a version per finished stage (off by default)
  body.append(h("h3", "", t("set.noProject")));
  await checkbox(body, "set.versions", api.versionsOnGet, api.versionsOnSet);
  // Focus's own crashes sent to its developers without asking (on by default)
  body.append(h("h3", "", t("set.diagnostics")));
  await checkbox(body, "set.crashReports", api.crashReportsGet, api.crashReportsSet, "set.crashReportsWhat");
  body.append(news);
}

/** Working with AI: what the AIs may do without asking, what Claude Code gets from Focus. */
async function aiPage(api: SettingsApi, body: HTMLElement) {
  body.replaceChildren(h("h2", "", t("set.ai")), h("h3", "", t("set.permissions")));
  // trust: the CLIs do not ask about the tabs' own folders (on by default)
  await checkbox(body, "set.trustTabs", api.trustTabsGet, api.trustTabsSet);
  // who answers when ChatGPT needs more than its folders: the person or Codex's automatic reviewer (off by default)
  const gpt = await api.gptAsksGet(), asks = await checkbox(body, "set.gptAsks", async () => gpt.on, api.gptAsksSet);
  if (gpt.own) { asks.box.disabled = true; asks.note.textContent = t("set.gptAsksOwn"); }
  // the Focus guide as a Claude Code skill in the user's ~/.claude/skills/focus (on by default)
  body.append(h("h3", "", "Claude Code"));
  await checkbox(body, "set.claudeGuide", api.guideGet, api.guideSet);
}

const AGAIN = "settingsAgain";
/** The page was loaded again for the other language: the settings come back where the person was. */
export function settingsAgain(api: Parameters<typeof openSettings>[0]) {
  if (!sessionStorage.getItem(AGAIN)) return;
  sessionStorage.removeItem(AGAIN);
  openSettings(api);
}

/** The interface's language, changed at once: the page is loaded again, the tabs and their AIs go on. */
async function language(api: SettingsApi, body: HTMLElement) {
  const { chosen } = await api.langGet();
  const wrap = h("label", "dlg-field"), sel = h("select") as HTMLSelectElement;
  for (const [v, k] of [["system", "set.langSystem"], ["ru", "set.langRu"], ["en", "set.langEn"]]) sel.add(new Option(t(k), v));
  sel.value = chosen;
  wrap.append(h("span", "", t("set.lang")), sel);
  sel.addEventListener("change", async () => {
    sessionStorage.setItem(AGAIN, "1");
    if (!await api.langSet(sel.value)) sessionStorage.removeItem(AGAIN); // the same language under another name
  });
  body.append(wrap);
}

/** A setting that is on or off: a checkbox with its name (the key), one line about it (the key + "Note") and the rest
 *  (+ "More"), closed under the word of `more`. */
async function checkbox(body: HTMLElement, key: string, get: () => Promise<boolean>, set: (on: boolean) => Promise<unknown>, more = "set.more") {
  const field = h("div", "set-check"), row = h("label", "upd-auto"), box = h("input") as HTMLInputElement;
  box.type = "checkbox";
  box.checked = await get();
  box.addEventListener("change", () => void set(box.checked));
  row.append(box, h("span", "", t(key)));
  const note = h("p", "dlg-note", t(`${key}Note`)), rest = h("details", "set-more");
  rest.append(h("summary", "", t(more)), h("p", "", t(`${key}More`)));
  field.append(row, note, rest);
  body.appendChild(field);
  return { box, note };
}

/** The first line of General: the version, how it stands with updates, the button to check or to install; under it
 *  "Update automatically". Returns "What's new", which goes to the end of the page. */
async function updates(api: SettingsApi, body: HTMLElement): Promise<HTMLElement> {
  const u = await api.updateGet();
  const auto = h("label", "upd-auto"), box = h("input") as HTMLInputElement;
  box.type = "checkbox";
  box.checked = u.auto;
  box.addEventListener("change", () => void api.updateSetAuto(box.checked));
  auto.append(box, h("span", "", t("upd.auto")));
  const note = h("p", "dlg-note upd-note", t("upd.autoNote"));
  const line = h("div", "upd-line"), state = h("span", "upd-state");
  const check = h("button", "dlg-secondary", t("upd.check"));
  const install = h("button", "dlg-primary", t("upd.install"));
  line.append(h("b", "", `Focus ${u.version}`), state, check, install);
  // what's new: every release between the installed version and the offered one, newest first
  const news = h("div", "upd-news"), notesBox = h("div", "upd-notes");
  news.append(h("h3", "", t("upd.news")), notesBox);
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
    auto.hidden = note.hidden = s.state === "unsupported";
    install.hidden = s.state !== "available" && s.state !== "ready";
    install.textContent = t(s.state === "ready" ? "upd.now" : "upd.install");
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
  body.append(line, auto, note);
  show(u.status);
  hear("focus-update", (e) => show(e.detail));
  return news;
}
