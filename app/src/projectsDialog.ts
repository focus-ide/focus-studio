import { t } from "./i18n.js";
import { skinPicker, tabSkinsChanged, DEFAULT_SKIN } from "./skins.js";
import { chooseAccount, newAccountDialog, type AccountDraft, type AccountFormApi, type AccountView } from "./settings.js";
import { showClone, showCreate, type RepoApi } from "./repoDialogs.js";
import { duoProjectRow, importDuo, type DuoProject, type DuoProjectsApi } from "./duoProjects.js";

// Projects window and branch chooser: a new tab = project + branch (existing or new from origin/<default>). Duo projects
// are listed after the user's projects: a click opens the Duo, its menu has the rest.

export interface Project { id: string; name: string; path: string; account?: string; skin?: string; reviewInstructions?: string }
export interface BranchList { local: string[]; remote: string[]; current?: string; default?: string; parent?: string; error?: string }

export interface ProjectsApi extends RepoApi, AccountFormApi, DuoProjectsApi {
  /** A new account filled from the project's repository. */
  accountDraft(projectId: string): Promise<AccountDraft | { error: string }>;
  projectsList(): Promise<Project[]>;
  projectsAdd(): Promise<{ list: Project[]; error?: string; project?: string; account?: string; choices?: AccountView[] }>;
  projectsRemove(id: string): Promise<Project[]>;
  branches(repo: string): Promise<BranchList>;
  projectSetAccount(projectId: string, accountId: string | null): Promise<string | undefined>;
  /** Returns the skin of every open tab (tabs of that project change at once). */
  projectSetSkin(projectId: string, skin: string | null): Promise<Record<string, string>>;
  /** What else Claude assesses in a review of this project (kept in Focus's data, not in the project). */
  projectSetReview(projectId: string, text: string): Promise<void>;
}

/** find: a branch search tab of the project (Claude finds the branch by the user's description). */
/** review: a branch review tab of the project (Claude reviews the branch the user names, notes on the map). */
/** duo: a Duo project's folder to open as a Duo (title: its name); folder: a plain Claude tab in that folder (a Duo's). */
export type Pick = { repo: string; branch: string; newBranch: boolean; find?: boolean; review?: boolean; duo?: string; title?: string; folder?: string };

const h = (tag: string, cls?: string, text?: string) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};

/** Modal: resolves with the chosen project+branch, or undefined when closed. onlyDuo: just the Duo projects ("+" -> Duo ->
 *  "All Duo projects"), with a link to all of them. */
export function chooseBranch(api: ProjectsApi, startRepo?: string, firstRun = false, onlyDuo = false): Promise<Pick | undefined> {
  return new Promise((resolve) => {
    const back = h("div", "dlg-back");
    const box = h("div", "dlg");
    back.appendChild(box);
    document.body.appendChild(back);
    const done = (v?: Pick) => { back.remove(); resolve(v); };
    back.addEventListener("mousedown", (e) => { if (e.target === back && !firstRun) done(); });
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape" && !firstRun) { document.removeEventListener("keydown", onKey); done(); } };
    document.addEventListener("keydown", onKey);

    /** "+ New account" for a project: the form filled from its repository; saved -> bound to the project. */
    async function newAccount(projectId: string): Promise<string | undefined> {
      const d = await api.accountDraft(projectId);
      if ("error" in d && typeof d.error === "string") return d.error;
      const id = await newAccountDialog(api, d as AccountDraft);
      return id ? api.projectSetAccount(projectId, id) : undefined;
    }

    /** The project's review instructions: added to its review tabs' prompt; they name the verdict card's impact rows. */
    function reviewNotes(p: Project): HTMLElement {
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

    /** The Duo projects: a click opens the Duo (or its tab), right click or "⋯" - the rest of its actions. */
    async function duoSection(only: boolean): Promise<HTMLElement> {
      const sec = h("div", "dlg-duo");
      const list = h("div", "dlg-list");
      const host = {
        open: (d: DuoProject) => done({ repo: "", branch: "", newBranch: false, duo: d.dir, title: d.title }),
        openClaude: (d: DuoProject) => done({ repo: "", branch: "", newBranch: false, folder: d.dir }),
        changed: () => void showProjects(undefined, only),
      };
      const all = await api.duoProjects().catch(() => [] as DuoProject[]);
      for (const d of all) list.appendChild(duoProjectRow(api, d, host));
      if (!all.length) list.appendChild(h("p", "dlg-note", t("proj.duoNone")));
      if (!only) sec.appendChild(h("h3", "dlg-sub", t("proj.duoHead")));
      // a Duo exported on another computer (Export… in a Duo's menu): unpacked as a new one, then it opens
      const bar = h("div", "dlg-actions");
      const imp = h("button", "dlg-secondary", t("duo.import"));
      imp.title = t("duo.importTip");
      imp.addEventListener("click", () => void importDuo(api, host));
      bar.appendChild(imp);
      sec.append(list, bar);
      return sec;
    }

    async function showProjects(note?: string, only = false) {
      box.innerHTML = "";
      if (only) {
        // just the Duo projects, with the way to all projects
        const head = h("div", "dlg-head");
        const all = h("button", "dlg-link", t("proj.allProjects"));
        all.addEventListener("click", () => void showProjects());
        head.append(all, h("h2", "", t("proj.duoHead")));
        box.appendChild(head);
        if (note) box.appendChild(h("p", "dlg-err", note));
        box.appendChild(await duoSection(true));
        return;
      }
      box.appendChild(h("h2", "", t("proj.title")));
      if (firstRun) box.appendChild(h("p", "dlg-note", t("proj.firstRun")));
      if (note) box.appendChild(h("p", "dlg-err", note));
      const list = h("div", "dlg-list");
      const accounts = await api.accountsList();
      for (const p of await api.projectsList()) {
        const row = h("div", "dlg-row");
        const name = h("button", "dlg-item");
        name.append(h("b", "", p.name), h("small", "", p.path));
        name.addEventListener("click", () => void showBranches(p));
        const x = h("button", "dlg-x", "×");
        x.title = t("proj.removeTip");
        x.addEventListener("click", async () => { await api.projectsRemove(p.id); void showProjects(); });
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
            if (e) void showProjects(e);
          });
          pick.appendChild(sel);
        }
        const plus = h("button", "dlg-secondary small", t("proj.newAccount"));
        plus.addEventListener("click", async (e) => { e.preventDefault(); void showProjects(await newAccount(p.id)); });
        pick.appendChild(plus);
        list.appendChild(pick);
        list.appendChild(reviewNotes(p));
      }
      if (!list.children.length) list.appendChild(h("p", "dlg-note", t("proj.none")));
      // Three ways to get a project: a folder on disk, a new repository, a clone of the account's repository.
      const bar = h("div", "dlg-actions");
      const add = h("button", "dlg-primary", t("proj.addDisk"));
      add.addEventListener("click", async () => {
        const r = await api.projectsAdd();
        let note = r.error;
        // Several fit -> ask; none fits (e.g. a new computer without accounts) -> offer one made from the repository.
        if (!note && r.project && !r.account) {
          const id = await chooseAccount(r.choices ?? [], "", t("proj.whichAccount"), true);
          if (id === "new") note = await newAccount(r.project);
          else if (id) note = await api.projectSetAccount(r.project, id);
        }
        void showProjects(note);
      });
      const finish = (repo: string, branch: string) => done({ repo, branch, newBranch: false });
      const create = h("button", "dlg-secondary", t("proj.createNew"));
      create.addEventListener("click", () => void showCreate(box, api, () => void showProjects(), finish));
      const clone = h("button", "dlg-secondary", t("proj.clone"));
      clone.addEventListener("click", () => void showClone(box, api, () => void showProjects(), finish));
      bar.append(add, create, clone);
      box.append(list, bar, await duoSection(false));
    }

    async function showBranches(p: Project) {
      box.innerHTML = "";
      const head = h("div", "dlg-head");
      const backBtn = h("button", "dlg-link", t("proj.back"));
      backBtn.addEventListener("click", () => void showProjects());
      head.append(backBtn, h("h2", "", p.name));
      box.appendChild(head);
      // The page and its buttons are there at once; the branch list (git may take a while) fills in when it comes.

      // New branch from fresh origin/<default>.
      const nb = h("div", "dlg-new");
      const input = h("input") as HTMLInputElement;
      input.placeholder = t("proj.newFrom", { parent: "origin/…" });
      const create = h("button", "dlg-primary", t("proj.create"));
      const go = () => { const n = input.value.trim(); if (n) done({ repo: p.path, branch: n, newBranch: true }); };
      create.addEventListener("click", go);
      input.addEventListener("keydown", (e) => { if (e.key === "Enter") go(); });
      nb.append(input, create);
      box.appendChild(nb);

      const filter = h("input", "dlg-filter") as HTMLInputElement;
      filter.placeholder = t("proj.find");
      // A branch remembered only by what was done there: Claude finds it in a branch search tab.
      const ask = h("button", "dlg-secondary", t("proj.findWithClaude"));
      ask.title = t("proj.findWithClaudeTip");
      ask.addEventListener("click", () => done({ repo: p.path, branch: "", newBranch: false, find: true }));
      // Review of a branch (a PR): Claude reads it without switching anything and puts its doubts on the map.
      const rev = h("button", "dlg-secondary", t("proj.reviewWithClaude"));
      rev.title = t("proj.reviewWithClaudeTip");
      rev.addEventListener("click", () => done({ repo: p.path, branch: "", newBranch: false, review: true }));
      const findRow = h("div", "dlg-new");
      findRow.append(filter, ask, rev);
      box.appendChild(findRow);
      const list = h("div", "dlg-list");
      list.appendChild(h("p", "dlg-note", t("proj.branchesLoading")));
      box.appendChild(list);
      input.focus();

      const b = await api.branches(p.path);
      if (!list.isConnected) return; // the dialog moved on while the branches were read
      input.placeholder = t("proj.newFrom", { parent: b.parent ?? "origin/" + (b.default ?? "master") });
      if (b.error) list.before(h("p", "dlg-err", b.error));
      const all = [...b.local.map((n) => ({ n, remote: false })), ...b.remote.map((n) => ({ n, remote: true }))];
      const draw = () => {
        list.innerHTML = "";
        const q = filter.value.trim().toLowerCase();
        for (const x of all.filter((x) => !q || x.n.toLowerCase().includes(q)).slice(0, 300)) {
          const it = h("button", "dlg-item");
          it.append(h("b", "", x.n), h("small", "", x.n === b.current ? t("proj.inMain") : x.remote ? "origin" : ""));
          it.addEventListener("click", () => done({ repo: p.path, branch: x.n, newBranch: false }));
          list.appendChild(it);
        }
      };
      filter.addEventListener("input", draw);
      draw();
    }

    void (async () => {
      const list = await api.projectsList();
      const p = startRepo ? list.find((x) => x.path.toLowerCase() === startRepo.toLowerCase()) : undefined;
      if (onlyDuo) void showProjects(undefined, true);
      else if (p) void showBranches(p);
      else void showProjects();
    })();
  });
}
