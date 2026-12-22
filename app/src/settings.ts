// Settings window: tabs on the left (for now one: accounts for pull requests).

import { confirmRevert } from "./filesPanel.js";
import { lang, t } from "./i18n.js";

export type Host = "github" | "bitbucket";
export type Access = "https" | "ssh";
export interface AccountView {
  id: string; host: Host; label: string; login: string; apiEmail: string; authorName: string; authorEmail: string;
  access: Access; sshHost: string; sshKey: string; owner: string; hasToken: boolean;
}
export type AccountInput = Partial<Omit<AccountView, "hasToken">> & { host: Host; token?: string };

export interface SettingsApi {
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
  autoPauseGet(): Promise<boolean>;
  autoPauseSet(on: boolean): Promise<void>;
  duoVersionsGet(): Promise<boolean>;
  duoVersionsSet(on: boolean): Promise<void>;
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

const h = (tag: string, cls?: string, text?: string) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};

const hostName = (x: Host) => (x === "github" ? "GitHub" : "Bitbucket");

export function openSettings(api: SettingsApi) {
  const back = h("div", "dlg-back focus-confirm settings-back");
  const win = h("div", "settings");
  const nav = h("nav", "settings-nav");
  const body = h("div", "settings-body");
  const close = h("button", "settings-close", "×");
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

  const pages: [string, () => void][] = [[t("set.general"), () => void general()], [t("acc.title"), () => void accounts()]];
  for (const [title, show] of pages) {
    const b = h("button", "settings-tab", title);
    b.addEventListener("click", () => {
      for (const x of Array.from(nav.children)) x.classList.toggle("on", x === b);
      show();
    });
    nav.appendChild(b);
  }
  (nav.firstChild as HTMLElement).click();

  /** General: interface language (applied after a restart; the button restarts Focus with the tabs as they are). */
  async function general() {
    body.replaceChildren();
    body.appendChild(h("h2", "", t("set.general")));
    const { chosen, active } = await api.langGet();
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
    void active;
    body.append(wrap, note, restart);
    await workDir();
    await guide();
    await autoPause();
    await trustTabs();
    await duoVersions();
    await crashReports();
    await updates();
  }

  /** General -> Focus's own crashes sent to its developers without asking (on by default). */
  async function crashReports() {
    const field = h("div", "dlg-field");
    const row = h("label", "upd-auto");
    const box = h("input") as HTMLInputElement;
    box.type = "checkbox";
    box.checked = await api.crashReportsGet();
    box.addEventListener("change", () => void api.crashReportsSet(box.checked));
    row.append(box, h("span", "", t("set.crashReports")));
    field.append(row, h("p", "dlg-note", t("set.crashReportsNote")));
    body.appendChild(field);
  }

  /** General -> the Focus guide as a Claude Code skill in the user's ~/.claude/skills/focus (on by default). */
  async function guide() {
    const field = h("div", "dlg-field");
    const row = h("label", "upd-auto");
    const box = h("input") as HTMLInputElement;
    box.type = "checkbox";
    box.checked = await api.guideGet();
    box.addEventListener("change", () => void api.guideSet(box.checked));
    row.append(box, h("span", "", t("set.claudeGuide")));
    field.append(row, h("p", "dlg-note", t("set.claudeGuideNote")));
    body.appendChild(field);
  }

  /** General -> the autopause: an AI is held before its account's limit runs out, and goes on when it renews. */
  async function autoPause() {
    const field = h("div", "dlg-field");
    const row = h("label", "upd-auto");
    const box = h("input") as HTMLInputElement;
    box.type = "checkbox";
    box.checked = await api.autoPauseGet();
    box.addEventListener("change", () => void api.autoPauseSet(box.checked));
    row.append(box, h("span", "", t("set.autoPause")));
    field.append(row, h("p", "dlg-note", t("set.autoPauseNote")));
    body.appendChild(field);
  }

  /** General -> trust: the CLIs do not ask about the tabs' own folders. */
  async function trustTabs() {
    const field = h("div", "dlg-field");
    const row = h("label", "upd-auto");
    const box = h("input") as HTMLInputElement;
    box.type = "checkbox";
    box.checked = await api.trustTabsGet();
    box.addEventListener("change", () => void api.trustTabsSet(box.checked));
    row.append(box, h("span", "", t("set.trustTabs")));
    field.append(row, h("p", "dlg-note", t("set.trustTabsNote")));
    body.appendChild(field);
  }

  /** General -> versions: each tab's own folder a local git repository with a version per finished stage (off by default). */
  async function duoVersions() {
    const field = h("div", "dlg-field");
    const row = h("label", "upd-auto");
    const box = h("input") as HTMLInputElement;
    box.type = "checkbox";
    box.checked = await api.duoVersionsGet();
    box.addEventListener("change", () => void api.duoVersionsSet(box.checked));
    row.append(box, h("span", "", t("set.duoVersions")));
    field.append(row, h("p", "dlg-note", t("set.duoVersionsNote")));
    body.appendChild(field);
  }

  /** General -> folder for thin copies of branches (a change applies to new copies only). */
  async function workDir() {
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
  async function updates() {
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

  async function accounts(editId?: string | "new") {
    body.replaceChildren();
    body.appendChild(h("h2", "", t("acc.title")));
    body.appendChild(h("p", "dlg-note",
      t("acc.note")));
    const list = await api.accountsList();
    const box = h("div", "acc-list");
    const back = () => void accounts();
    for (const a of list) box.appendChild(editId === a.id ? accountForm(api, a, back) : row(a));
    if (editId === "new") box.appendChild(accountForm(api, undefined, back));
    if (!list.length && editId !== "new") box.appendChild(h("p", "dlg-note", t("acc.none")));
    body.appendChild(box);
    if (editId === undefined) {
      const add = h("button", "dlg-primary", t("common.add"));
      add.addEventListener("click", () => void accounts("new"));
      body.appendChild(add);
    }
  }

  function row(a: AccountView) {
    const r = h("div", "acc-row");
    const badge = h("span", `acc-host acc-${a.host}`, hostName(a.host));
    const main = h("div", "acc-main");
    main.append(h("b", "", a.label || a.login || hostName(a.host)),
      h("small", "", accountSummary(a)));
    const edit = h("button", "dlg-secondary small", t("common.edit"));
    edit.addEventListener("click", () => void accounts(a.id));
    const del = h("button", "dlg-secondary small", t("common.delete"));
    del.addEventListener("click", async () => {
      if (await confirmRevert(t("acc.confirmDelete", { name: a.label || a.login }), [{ path: `${hostName(a.host)} · ${a.login}`, status: "" }])) {
        await api.accountDelete(a.id);
        void accounts();
      }
    });
    r.append(badge, main, edit, del);
    return r;
  }
}

/** A new account's form values (filled from a repository) or a stored account to edit. */
export type AccountDraft = Partial<Omit<AccountView, "host">> & { host: Host };
export type AccountFormApi = Pick<SettingsApi, "accountSave" | "accountCheck">;

/** Account form; done(id) after a save, done() on cancel. */
export function accountForm(api: AccountFormApi, a: AccountDraft | undefined, done: (savedId?: string) => void) {
  const f = h("div", "acc-form");
  const field = (label: string, el: HTMLElement, note?: string) => {
    const w = h("label", "dlg-field");
    w.append(h("span", "", label), el);
    if (note) w.appendChild(h("small", "dlg-note", note));
    f.appendChild(w);
    return w;
  };
  const select = (opts: [string, string][], v: string) => {
    const sel = h("select") as HTMLSelectElement;
    for (const [val, text] of opts) { const o = h("option", "", text) as HTMLOptionElement; o.value = val; sel.appendChild(o); }
    sel.value = v;
    return sel;
  };
  const input = (v: string, ph: string, secret = false) => {
    const i = h("input") as HTMLInputElement;
    i.value = v;
    i.placeholder = ph;
    if (secret) i.type = "password";
    return i;
  };
  const host = select([["bitbucket", "Bitbucket"], ["github", "GitHub"]], a?.host ?? "bitbucket");
  field(t("acc.host"), host);
  const label = input(a?.label ?? "", t("acc.labelPh"));
  field(t("acc.label"), label);
  const login = input(a?.login ?? "", t("acc.loginPh"));
  field(t("acc.login"), login);
  const apiEmail = input(a?.apiEmail ?? "", t("acc.apiEmailPh"));
  const apiEmailRow = field(t("acc.apiEmail"), apiEmail);
  const authorName = input(a?.authorName ?? "", t("acc.authorNamePh"));
  field(t("acc.authorName"), authorName);
  const authorEmail = input(a?.authorEmail ?? "", t("acc.authorEmailPh"));
  field(t("acc.authorEmail"), authorEmail);
  const access = select([["https", t("acc.accessHttps")], ["ssh", t("acc.accessSsh")]], a?.access ?? "https");
  field(t("acc.access"), access, t("acc.accessNote"));
  const sshHost = input(a?.sshHost ?? "", t("acc.sshHostPh"));
  const sshHostRow = field(t("acc.sshHost"), sshHost);
  const sshKey = input(a?.sshKey ?? "", t("acc.sshKeyPh"));
  const sshKeyRow = field(t("acc.sshKey"), sshKey);
  const owner = input(a?.owner ?? "", t("acc.ownerPh"));
  field(t("acc.owner"), owner);
  const token = input("", a?.hasToken ? t("acc.tokenKeep") : t("acc.tokenPh"), true);
  const tokenRow = field(t("acc.token"), token, t("acc.tokenNote"));
  const sync = () => {
    apiEmailRow.hidden = host.value !== "bitbucket";
    sshHostRow.hidden = sshKeyRow.hidden = access.value !== "ssh";
    // SSH: git does not need the token, only pull requests and the hosting lists do.
    tokenRow.querySelector("span")!.textContent = t(access.value === "ssh" ? "acc.tokenSsh" : "acc.token");
    tokenRow.querySelector("small")!.textContent = t(access.value === "ssh" ? "acc.tokenNoteSsh" : "acc.tokenNote");
  };
  host.addEventListener("change", sync);
  access.addEventListener("change", sync);
  sync();
  const values = (): AccountInput => ({
    id: a?.id, host: host.value as Host, label: label.value, login: login.value, apiEmail: apiEmail.value,
    authorName: authorName.value, authorEmail: authorEmail.value, access: access.value as Access,
    sshHost: sshHost.value, sshKey: sshKey.value, owner: owner.value, token: token.value || undefined,
  });
  const err = h("p", "dlg-err");
  const result = h("p", "dlg-note");
  const bar = h("div", "confirm-bar");
  const save = h("button", "dlg-primary", t("common.save"));
  const check = h("button", "dlg-secondary", t("acc.check"));
  const cancel = h("button", "dlg-secondary", t("common.cancel"));
  save.addEventListener("click", async () => {
    const e = await api.accountSave(values());
    if (e) err.textContent = e; else done(values().id);
  });
  check.addEventListener("click", async () => {
    err.textContent = "";
    result.textContent = t("acc.checking");
    const r = await api.accountCheck(values());
    if (r.error) { result.textContent = ""; err.textContent = r.error; return; }
    result.textContent = t("acc.checkOk", { user: r.user ?? "?", name: r.name ?? "" }) + (r.scopes !== undefined ? " · " + t("acc.scopes", { scopes: r.scopes || "-" }) : "");
  });
  cancel.addEventListener("click", () => done());
  bar.append(save, check, cancel);
  f.append(result, err, bar);
  setTimeout(() => (a && !("hasToken" in a) ? token : label).focus(), 50); // a filled draft: only the token is left
  return f;
}

/** One line about an account: login, git access, owners, token. */
export function accountSummary(a: AccountView): string {
  const access = a.access === "ssh" ? `SSH${a.sshHost ? " " + a.sshHost : ""}` : "HTTPS";
  return [a.login, access, a.owner ? t("acc.forOwner", { owner: a.owner }) : t("acc.forAll"), a.hasToken ? t("acc.hasToken") : t("acc.noToken")]
    .filter(Boolean).join(" · ");
}

/**
 * Ask which account to use for this project (Focus style); undefined = cancel. offerNew adds "Create an account for
 * this project" (resolves "new"); with no choices the window says that no account fits.
 */
export function chooseAccount(choices: AccountView[], host: string, title?: string, offerNew = false): Promise<string | undefined> {
  return new Promise((resolve) => {
    const back = h("div", "dlg-back focus-confirm");
    const box = h("div", "dlg");
    box.append(h("h2", "", choices.length ? title ?? t("acc.choose", { host }) : t("acc.noneFits")),
      h("p", "dlg-note", choices.length ? t("acc.chooseNote") : t("acc.noneFitsNote")));
    const done = (v?: string) => {
      document.removeEventListener("keydown", key, true);
      back.classList.remove("in");
      setTimeout(() => back.remove(), 160);
      resolve(v);
    };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); done(); } };
    for (const a of choices) {
      const b = h("button", "dlg-item");
      b.append(h("b", "", a.label || a.login), h("small", "", accountSummary(a)));
      b.addEventListener("click", () => done(a.id));
      box.appendChild(b);
    }
    if (offerNew) {
      const add = h("button", choices.length ? "dlg-secondary" : "dlg-primary", t("acc.createForProject"));
      add.addEventListener("click", () => done("new"));
      box.appendChild(add);
    }
    const cancel = h("button", "dlg-secondary", choices.length || !offerNew ? t("common.cancel") : t("acc.later"));
    cancel.addEventListener("click", () => done());
    box.appendChild(cancel);
    back.appendChild(box);
    document.body.appendChild(back);
    requestAnimationFrame(() => back.classList.add("in"));
    document.addEventListener("keydown", key, true);
  });
}

/** "Create an account for this project": the form filled from the repository; resolves the saved account's id. */
export function newAccountDialog(api: AccountFormApi, draft: AccountDraft): Promise<string | undefined> {
  return new Promise((resolve) => {
    const back = h("div", "dlg-back focus-confirm acc-new");
    const box = h("div", "dlg");
    box.append(h("h2", "", t("acc.newForProject")), h("p", "dlg-note", t("acc.newForProjectNote")));
    const done = (id?: string) => {
      document.removeEventListener("keydown", key, true);
      back.classList.remove("in");
      setTimeout(() => back.remove(), 160);
      resolve(id);
    };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); done(); } };
    box.appendChild(accountForm(api, draft, done));
    back.appendChild(box);
    document.body.appendChild(back);
    requestAnimationFrame(() => back.classList.add("in"));
    document.addEventListener("keydown", key, true);
  });
}
