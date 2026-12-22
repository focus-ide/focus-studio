// Projects window pages: create a new repository under an account, clone one of the account's repositories.
import { t } from "./i18n.js";
import type { AccountView } from "./settings.js";

export interface RepoInfo { owner: string; name: string; fullName: string; private: boolean; https: string; ssh: string; description?: string; defaultBranch?: string }
type Err = { error: string };

export interface RepoApi {
  accountsList(): Promise<AccountView[]>;
  accountOwners(id: string): Promise<{ owners: { name: string; personal: boolean }[] } | Err>;
  accountRepos(id: string): Promise<{ repos: RepoInfo[] } | Err>;
  defaultParent(): Promise<string>;
  pickDir(start: string): Promise<string | undefined>;
  projectCreate(o: { account: string; owner: string; name: string; private: boolean; dir: string; gitignore: string }): Promise<{ path: string; branch: string } | Err>;
  projectClone(o: { account: string; repo: RepoInfo; dir: string }): Promise<{ path: string; branch: string } | Err>;
}

const h = (tag: string, cls?: string, text?: string) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};
const isErr = (r: unknown): r is Err => !!r && typeof (r as Err).error === "string";

function field(parent: HTMLElement, label: string, el: HTMLElement) {
  const w = h("label", "dlg-field");
  w.append(h("span", "", label), el);
  parent.appendChild(w);
  return el;
}

function select(opts: [string, string][], v?: string) {
  const sel = h("select", "dlg-select") as HTMLSelectElement;
  for (const [val, text] of opts) { const o = h("option", "", text) as HTMLOptionElement; o.value = val; sel.appendChild(o); }
  if (v !== undefined) sel.value = v;
  return sel;
}

const accText = (a: AccountView) => `${a.label || a.login} · ${a.host === "github" ? "GitHub" : "Bitbucket"}${a.owner ? " · " + a.owner : ""}`;

/** Header with "back", the title; returns false (and says so) when no account has a token. */
async function head(box: HTMLElement, title: string, back: () => void): Promise<AccountView[] | undefined> {
  box.innerHTML = "";
  const hd = h("div", "dlg-head");
  const b = h("button", "dlg-link", t("proj.back"));
  b.addEventListener("click", back);
  hd.append(b, h("h2", "", title));
  box.appendChild(hd);
  const accounts = (await api0!.accountsList()).filter((a) => a.hasToken);
  if (!accounts.length) { box.appendChild(h("p", "dlg-note", t("repo.noAccounts"))); return undefined; }
  return accounts;
}
let api0: RepoApi | undefined;

/** Folder row: text field + "choose" (picks the parent folder; the name stays). */
function folderRow(box: HTMLElement, parent: string) {
  const sep = parent.includes("\\") ? "\\" : "/";
  const row = h("div", "dlg-new");
  const dir = h("input") as HTMLInputElement;
  const pick = h("button", "dlg-secondary small", t("set.workDirPick"));
  row.append(dir, pick);
  field(box, t("repo.folder"), row);
  let base = parent, name = "", edited = false;
  const set = (n: string) => { name = n; if (!edited) dir.value = n ? base.replace(/[\\/]+$/, "") + sep + n : ""; };
  dir.addEventListener("input", () => (edited = true));
  pick.addEventListener("click", async () => {
    const p = await api0!.pickDir(base);
    if (p) { base = p; edited = false; set(name); }
  });
  return { setName: set, value: () => dir.value.trim() };
}

export async function showCreate(box: HTMLElement, api: RepoApi, back: () => void, finish: (repo: string, branch: string) => void) {
  api0 = api;
  const accounts = await head(box, t("repo.createTitle"), back);
  if (!accounts) return;
  const name = h("input") as HTMLInputElement;
  name.placeholder = t("repo.namePh");
  field(box, t("repo.name"), name);
  const acc = field(box, t("repo.account"), select(accounts.map((a) => [a.id, accText(a)]))) as HTMLSelectElement;
  const owner = field(box, t("repo.owner"), select([])) as HTMLSelectElement;
  const vis = field(box, t("repo.visibility"), select([["private", t("repo.private")], ["public", t("repo.public")]], "private")) as HTMLSelectElement;
  const gi = field(box, t("repo.gitignore"), select([["none", t("repo.giNone")], ["unity", "Unity"], ["godot", "Godot"], ["dotnet", ".NET"], ["node", "Node"]], "none")) as HTMLSelectElement;
  const folder = folderRow(box, await api.defaultParent());
  const err = h("p", "dlg-err");
  const go = h("button", "dlg-primary", t("repo.create"));
  box.append(err, go);
  const loadOwners = async () => {
    owner.replaceChildren(h("option", "", t("repo.loading")));
    owner.disabled = true;
    const r = await api.accountOwners(acc.value);
    owner.replaceChildren();
    if (isErr(r)) { err.textContent = r.error; return; }
    err.textContent = "";
    for (const o of r.owners) {
      const op = h("option", "", o.personal ? t("repo.personal", { name: o.name }) : o.name) as HTMLOptionElement;
      op.value = o.name;
      owner.appendChild(op);
    }
    owner.disabled = false;
  };
  acc.addEventListener("change", () => void loadOwners());
  name.addEventListener("input", () => folder.setName(name.value.trim()));
  go.addEventListener("click", async () => {
    if (!name.value.trim() || !owner.value || !folder.value()) { err.textContent = t("repo.fillAll"); return; }
    go.textContent = t("repo.creating");
    go.style.pointerEvents = "none";
    const r = await api.projectCreate({ account: acc.value, owner: owner.value, name: name.value.trim(), private: vis.value === "private", dir: folder.value(), gitignore: gi.value });
    go.textContent = t("repo.create");
    go.style.pointerEvents = "";
    if (isErr(r)) err.textContent = r.error; else finish(r.path, r.branch);
  });
  void loadOwners();
  name.focus();
}

export async function showClone(box: HTMLElement, api: RepoApi, back: () => void, finish: (repo: string, branch: string) => void) {
  api0 = api;
  const accounts = await head(box, t("repo.cloneTitle"), back);
  if (!accounts) return;
  const acc = field(box, t("repo.account"), select(accounts.map((a) => [a.id, accText(a)]))) as HTMLSelectElement;
  const filter = h("input", "dlg-filter") as HTMLInputElement;
  filter.placeholder = t("repo.find");
  box.appendChild(filter);
  const list = h("div", "dlg-list dlg-repos");
  box.appendChild(list);
  const folder = folderRow(box, await api.defaultParent());
  const err = h("p", "dlg-err");
  const go = h("button", "dlg-primary", t("repo.clone"));
  box.append(err, go);
  let repos: RepoInfo[] = [], chosen: RepoInfo | undefined;
  const draw = () => {
    list.replaceChildren();
    const q = filter.value.trim().toLowerCase();
    const shown = repos.filter((r) => !q || r.fullName.toLowerCase().includes(q) || (r.description ?? "").toLowerCase().includes(q)).slice(0, 300);
    for (const r of shown) {
      const it = h("button", "dlg-item" + (r === chosen ? " on" : ""));
      it.append(h("b", "", r.fullName), h("small", "", [r.private ? t("repo.private") : t("repo.public"), r.description].filter(Boolean).join(" · ")));
      it.addEventListener("click", () => { chosen = r; folder.setName(r.name); draw(); });
      list.appendChild(it);
    }
    if (!shown.length) list.appendChild(h("p", "dlg-note", repos.length ? t("repo.nothingFound") : t("repo.noRepos")));
  };
  const load = async () => {
    repos = []; chosen = undefined;
    list.replaceChildren(h("p", "dlg-note", t("repo.loading")));
    const r = await api.accountRepos(acc.value);
    if (isErr(r)) { list.replaceChildren(); err.textContent = r.error; return; }
    err.textContent = "";
    repos = r.repos;
    draw();
  };
  acc.addEventListener("change", () => void load());
  filter.addEventListener("input", draw);
  go.addEventListener("click", async () => {
    if (!chosen || !folder.value()) { err.textContent = t("repo.pickRepo"); return; }
    go.textContent = t("repo.cloning");
    go.style.pointerEvents = "none";
    const r = await api.projectClone({ account: acc.value, repo: chosen, dir: folder.value() });
    go.textContent = t("repo.clone");
    go.style.pointerEvents = "";
    if (isErr(r)) err.textContent = r.error; else finish(r.path, r.branch);
  });
  void load();
  filter.focus();
}
