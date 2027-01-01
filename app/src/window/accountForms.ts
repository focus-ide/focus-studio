// Accounts for git and pull requests: their page in the settings, the form of one, and the questions which account a
// project works under.
import { confirmRevert } from "./confirmDialogs.js";
import { h } from "./helpers.js";
import { t } from "./i18n.js";
import type { SettingsApi } from "./settings.js";

export type Host = "github" | "bitbucket";
export type Access = "https" | "ssh";
export interface AccountView {
  id: string; host: Host; label: string; login: string; apiEmail: string; authorName: string; authorEmail: string;
  access: Access; sshHost: string; sshKey: string; owner: string; hasToken: boolean;
}
export type AccountInput = Partial<Omit<AccountView, "hasToken">> & { host: Host; token?: string };

const hostName = (x: Host) => (x === "github" ? "GitHub" : "Bitbucket");

/** The accounts for pull requests: a row each, the one being edited or added as a form. */
export async function accountsPage(api: SettingsApi, body: HTMLElement, editId?: string | "new") {
  body.replaceChildren();
  body.append(h("h2", "", t("acc.title")), h("p", "dlg-note", t("acc.note")), h("p", "dlg-note set-fine", t("acc.fine")));
  const list = await api.accountsList();
  const box = h("div", "acc-list");
  const back = () => void accountsPage(api, body);
  for (const a of list) box.appendChild(editId === a.id ? accountForm(api, a, back) : accountRow(api, body, a));
  if (editId === "new") box.appendChild(accountForm(api, undefined, back));
  if (!list.length && editId !== "new") box.appendChild(h("p", "dlg-note", t("acc.none")));
  body.appendChild(box);
  if (editId === undefined) {
    const add = h("button", "dlg-primary", t("common.add"));
    add.addEventListener("click", () => void accountsPage(api, body, "new"));
    body.appendChild(add);
  }
}

function accountRow(api: SettingsApi, body: HTMLElement, a: AccountView) {
  const r = h("div", "acc-row");
  const badge = h("span", `acc-host acc-${a.host}`, hostName(a.host));
  const main = h("div", "acc-main");
  main.append(h("b", "", a.label || a.login || hostName(a.host)),
    h("small", "", accountSummary(a)));
  const edit = h("button", "dlg-secondary small", t("common.edit"));
  edit.addEventListener("click", () => void accountsPage(api, body, a.id));
  const del = h("button", "dlg-secondary small", t("common.delete"));
  del.addEventListener("click", async () => {
    if (await confirmRevert(t("acc.confirmDelete", { name: a.label || a.login }), [{ path: `${hostName(a.host)} · ${a.login}`, status: "" }])) {
      await api.accountDelete(a.id);
      void accountsPage(api, body);
    }
  });
  r.append(badge, main, edit, del);
  return r;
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
