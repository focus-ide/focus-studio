// Settings -> Projects: the repositories Focus knows. Each has its skin, its account and its review instructions; a project
// is added here from the disk, as a new repository or as a clone. An AI opens one when it is named in the chat.
import { t } from "./i18n.js";
import { skinPicker, tabSkinsChanged, DEFAULT_SKIN } from "./skins.js";
import { chooseAccount, newAccountDialog, type AccountDraft, type AccountFormApi, type AccountView } from "./accountForms.js";
import { showClone, showCreate, type RepoApi } from "./repoDialogs.js";
import { h, named } from "./helpers.js";

export interface Project { id: string; name: string; path: string; account?: string; skin?: string; reviewInstructions?: string }

export interface ProjectsApi extends RepoApi, AccountFormApi {
  /** A new account filled from the project's repository. */
  accountDraft(projectId: string): Promise<AccountDraft | { error: string }>;
  projectsList(): Promise<Project[]>;
  projectsAdd(): Promise<{ list: Project[]; error?: string; project?: string; account?: string; choices?: AccountView[] }>;
  projectsRemove(id: string): Promise<Project[]>;
  projectSetAccount(projectId: string, accountId: string | null): Promise<string | undefined>;
  /** Returns the skin of every open tab (tabs of that project change at once). */
  projectSetSkin(projectId: string, skin: string | null): Promise<Record<string, string>>;
  /** What else is assessed in a review of this project (kept in Focus's data, not in the project). */
  projectSetReview(projectId: string, text: string): Promise<void>;
  /** The folder where the copies of branches are made. */
  workDirGet(): Promise<string>;
  workDirPick(): Promise<string>;
}

/** The page being shown. again: it is drawn anew, with an error when there is one. */
interface Page { api: ProjectsApi; box: HTMLElement; again(error?: string): void }

export async function projectsPage(api: ProjectsApi, body: HTMLElement) {
  const box = h("div", "proj-page");
  body.replaceChildren(box);
  const page: Page = { api, box, again: (error) => void draw(page, error) };
  await draw(page);
}

async function draw(page: Page, error?: string) {
  const { api, box } = page;
  const [all, accounts, where] = await Promise.all([api.projectsList(), api.accountsList(), api.workDirGet()]);
  const list = h("div", "dlg-list");
  for (const p of all) addProject(page, list, p, accounts);
  if (!all.length) list.append(h("p", "dlg-note", t("proj.none")));
  const body = box.parentElement, at = body?.scrollTop ?? 0;
  box.replaceChildren(h("h2", "", t("proj.title")), workDir(api, where), h("p", "dlg-note", t("proj.note")), ...(error ? [h("p", "dlg-err", error)] : []), list, addButtons(page));
  if (body) body.scrollTop = error ? 0 : at;
}

/** The folder for copies of branches (a change applies to new copies only). */
function workDir(api: ProjectsApi, now: string): HTMLElement {
  const field = h("div", "dlg-field"), row = h("div", "work-dir"), where = h("code", "", now), pick = h("button", "dlg-secondary small", t("set.workDirPick"));
  pick.addEventListener("click", async () => { where.textContent = await api.workDirPick(); });
  row.append(where, pick);
  field.append(h("span", "", t("set.workDir")), row, h("p", "dlg-note", t("set.workDirNote")));
  return field;
}

/** "+ New account" for a project: the form filled from its repository; saved -> bound to the project. */
async function newAccount(api: ProjectsApi, projectId: string): Promise<string | undefined> {
  const d = await api.accountDraft(projectId);
  if ("error" in d && typeof d.error === "string") return d.error;
  const id = await newAccountDialog(api, d as AccountDraft);
  return id ? api.projectSetAccount(projectId, id) : undefined;
}

/** The project's review instructions: added to its review tabs' prompt; they name the verdict card's impact rows. */
function reviewNotes(api: ProjectsApi, p: Project): HTMLElement {
  const box = h("details", "dlg-review") as HTMLDetailsElement;
  const sum = h("summary", "", t("proj.reviewLabel"));
  const ta = h("textarea") as HTMLTextAreaElement;
  ta.rows = 3;
  ta.placeholder = t("proj.reviewPh");
  ta.value = p.reviewInstructions ?? "";
  box.classList.toggle("set", !!ta.value.trim());
  let timer = 0, saved = ta.value;
  const save = () => {
    clearTimeout(timer);
    if (ta.value === saved) return;
    saved = ta.value;
    box.classList.toggle("set", !!saved.trim());
    void api.projectSetReview(p.id, saved);
  };
  ta.addEventListener("input", () => { clearTimeout(timer); timer = window.setTimeout(save, 600); });
  ta.addEventListener("change", save);
  box.append(sum, ta);
  return box;
}

/** A project in the list: its row (name, skin, remove), its account and its review instructions. */
function addProject(page: Page, list: HTMLElement, p: Project, accounts: AccountView[]) {
  const { api, again } = page;
  const row = h("div", "dlg-row");
  const name = h("div", "proj-name");
  name.append(h("b", "", p.name), h("small", "", p.path));
  const x = h("button", "dlg-x", "×");
  named(x, t("proj.removeTip"));
  x.addEventListener("click", async () => { await api.projectsRemove(p.id); again(); });
  // Skin of the project: every tab of it wears this look (helps telling projects apart).
  const skin = skinPicker(p.skin, (id) => void api.projectSetSkin(p.id, id === DEFAULT_SKIN ? null : id).then(tabSkinsChanged));
  row.append(name, skin, x);
  list.appendChild(row);
  // The project's account: git access, author, pull requests (none = git as it is).
  const pick = h("label", "dlg-acc");
  pick.appendChild(h("span", "", t("proj.accLabel")));
  if (accounts.length) {
    const sel = h("select") as HTMLSelectElement;
    const opt = (v: string, t: string) => { const o = h("option", "", t) as HTMLOptionElement; o.value = v; sel.appendChild(o); };
    opt("", t("proj.accAuto"));
    for (const a of accounts) opt(a.id, `${a.label || a.login} · ${a.host === "github" ? "GitHub" : "Bitbucket"}${a.owner ? " · " + a.owner : ""}`);
    sel.value = p.account ?? "";
    sel.addEventListener("change", async () => {
      const e = await api.projectSetAccount(p.id, sel.value || null);
      if (e) again(e);
    });
    pick.appendChild(sel);
  }
  const plus = h("button", "dlg-secondary small", t("proj.newAccount"));
  plus.addEventListener("click", async (e) => { e.preventDefault(); again(await newAccount(api, p.id)); });
  pick.appendChild(plus);
  list.appendChild(pick);
  list.appendChild(reviewNotes(api, p));
}

/** Three ways to add a project: a folder on disk, a new repository, a clone of the account's repository. */
function addButtons(page: Page): HTMLElement {
  const { api, box, again } = page;
  const bar = h("div", "dlg-actions");
  const add = h("button", "dlg-primary", t("proj.addDisk"));
  add.addEventListener("click", async () => {
    const r = await api.projectsAdd();
    let error = r.error;
    // Several fit -> ask; none fits (e.g. a new computer without accounts) -> offer one made from the repository.
    if (!error && r.project && !r.account) {
      const id = await chooseAccount(r.choices ?? [], "", t("proj.whichAccount"), true);
      if (id === "new") error = await newAccount(api, r.project);
      else if (id) error = await api.projectSetAccount(r.project, id);
    }
    again(error);
  });
  const create = h("button", "dlg-secondary", t("proj.createNew"));
  create.addEventListener("click", () => void showCreate(box, api, () => again()));
  const clone = h("button", "dlg-secondary", t("proj.clone"));
  clone.addEventListener("click", () => void showClone(box, api, () => again()));
  bar.append(add, create, clone);
  return bar;
}
