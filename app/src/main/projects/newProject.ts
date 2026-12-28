// Adding a project: from a folder on disk, a new repository on a hosting, a clone.
import { app, ipcMain } from "electron";
import * as fs from "fs";
import * as path from "path";
import { systemFolder } from "../core/downloads";
import { projectKey } from "../core/folders";
import { log } from "../core/log";
import { tr } from "../core/strings";
import * as G from "../git/git";
import { pickFolder } from "../window/mainWindow";
import { recent } from "../window/windowState";
import * as A from "./accounts";
import { type Account, loadAccounts, viewOf } from "./accounts";
import { setProjectAccount } from "./projectAccounts";
import { loadProjects, type Project, saveProjects } from "./projects";

/** Parent folder for new and cloned projects: next to the last added project. */
export function defaultParent(): string {
  const last = loadProjects().at(-1)?.path ?? recent[0];
  return last ? path.dirname(path.resolve(last)) : systemFolder("documents") ?? app.getPath("home");
}

export function addProject(dir: string, accountId?: string): Project {
  const list = loadProjects().filter((p) => projectKey(p.path) !== projectKey(dir));
  const p: Project = { id: `p${Date.now().toString(36)}`, name: path.basename(dir), path: path.resolve(dir), account: accountId };
  saveProjects([...list, p]);
  return p;
}

function accountById(id: string): Account {
  const acc = loadAccounts().find((a) => a.id === id);
  if (!acc) throw new Error(tr("cred.noAccount"));
  return acc;
}

/** New project: repository on the hosting through the API, local git init + first commit, push under the account. */
export async function createProject(o: { account: string; owner: string; name: string; private: boolean; dir: string; gitignore: string }) {
  const acc = accountById(o.account);
  const name = o.name.trim();
  if (!/^[A-Za-z0-9._-]+$/.test(name)) throw new Error(tr("repo.badName"));
  const dir = path.resolve(o.dir);
  if (fs.existsSync(dir) && fs.readdirSync(dir).length) throw new Error(tr("repo.dirBusy", { dir }));
  const remote = await A.createRemoteRepo(acc, o.owner, name, o.private);
  log(`repository created on ${A.hostName(acc.host)}: ${remote.fullName}`);
  const branch = "main";
  await A.initLocal(dir, name, o.gitignore, branch);
  await G.gitOk(dir, ["remote", "add", "origin", A.remoteUrlFor(acc, remote)]);
  await A.applyAccount(dir, acc);
  await G.gitOk(dir, ["add", "-A"]);
  await G.gitOk(dir, ["commit", "-q", "-m", "Initial commit"]);
  await G.gitOk(dir, ["push", "-u", "origin", branch], A.noPrompt);
  addProject(dir, acc.id);
  return { path: dir, branch };
}

/** Clone one of the account's repositories under it; the project is bound to the account. */
export async function cloneProject(o: { account: string; repo: A.RepoInfo; dir: string }) {
  const acc = accountById(o.account);
  const dir = path.resolve(o.dir);
  if (fs.existsSync(dir) && fs.readdirSync(dir).length) throw new Error(tr("repo.dirBusy", { dir }));
  fs.mkdirSync(path.dirname(dir), { recursive: true });
  await G.gitOk(path.dirname(dir), [...A.accessArgs(acc), "clone", A.remoteUrlFor(acc, o.repo), dir], A.noPrompt);
  await A.applyAccount(dir, acc);
  addProject(dir, acc.id);
  return { path: dir, branch: (await G.currentBranch(dir)) ?? o.repo.defaultBranch ?? "main" };
}

const wrap = <T>(fn: () => Promise<T>) => fn().catch((e) => ({ error: String(e instanceof Error ? e.message : e).replace(/^git [^:]*: /, "") }));

export function registerNewProjectIpc() {
  ipcMain.handle("account-owners", (_e, id: string) => wrap(async () => ({ owners: await A.owners(accountById(id)) })));
  ipcMain.handle("account-repos", (_e, id: string) => wrap(async () => ({ repos: await A.listRepos(accountById(id)) })));
  ipcMain.handle("default-parent", () => defaultParent());
  ipcMain.handle("project-create", (_e, o: Parameters<typeof createProject>[0]) => wrap(() => createProject(o)));
  ipcMain.handle("project-clone", (_e, o: Parameters<typeof cloneProject>[0]) => wrap(() => cloneProject(o)));
  // Add from disk: the account is found by origin (and Focus's mark); unclear -> the window asks.
  ipcMain.handle("projects-add", async () => {
    const dir = await pickFolder(defaultParent());
    if (!dir) return { list: loadProjects() };
    if (!(await G.isRepo(dir))) return { list: loadProjects(), error: tr("main.notRepo") };
    const found = await A.detectAccount(dir);
    const p = addProject(dir);
    const error = found.account ? await setProjectAccount(dir, found.account.id) : undefined;
    return { list: loadProjects(), error, project: p.id, account: found.account?.id, choices: found.account ? undefined : found.choices.map(viewOf) };
  });
}
