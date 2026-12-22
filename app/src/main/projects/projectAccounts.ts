// Which account a project works with, and the page of a new pull request.
import { ipcMain, shell } from "electron";
import * as fs from "fs";
import * as path from "path";
import { projectKey } from "../core/folders";
import { log } from "../core/log";
import { tr } from "../core/strings";
import * as G from "../git/git";
import { tabs } from "../tabs/tabs";
import * as A from "./accounts";
import { type Account, accountsFor, type Host, loadAccounts, saveAccount, viewOf } from "./accounts";
import { loadProjects, saveProjects } from "./projects";

export function deleteAccount(id: string) {
  A.writeAccounts(loadAccounts().filter((a) => a.id !== id));
  const projects = loadProjects();
  for (const p of projects.filter((x) => x.account === id)) if (fs.existsSync(p.path)) void A.clearAccess(p.path);
  if (projects.some((p) => p.account === id)) saveProjects(projects.map((p) => (p.account === id ? { ...p, account: undefined } : p)));
}

/**
 * Accounts the open projects need but the list lacks: drafted from each repository (hosting, owner, login, author) and
 * added without a token and without binding - nothing in the repositories changes.
 */
export async function pullMissingAccounts(dirs: string[]) {
  const seen = new Set<string>();
  const low = (s?: string) => (s ?? "").toLowerCase();
  for (const dir of dirs) {
    const key = projectKey(dir);
    if (seen.has(key) || !fs.existsSync(dir)) continue;
    seen.add(key);
    try {
      if ((await A.detectAccount(dir)).account) continue;
      const d = await A.draftFor(dir);
      if (!d) continue;
      const known = loadAccounts().some((a) => a.host === d.host && (
        (!!d.login && low(a.login) === low(d.login)) || (!!d.sshHost && low(a.sshHost) === low(d.sshHost)) || A.ownersOf(a).includes(low(d.owner))));
      if (known) continue;
      const err = saveAccount(d);
      log(err ? `account from ${dir}: ${err}` : `account added from ${dir}: ${d.label}`);
    } catch (e) { log(`account from ${dir}: ${e}`); }
  }
}

/** Pick the account for a project: remembered one, else the only fitting one; several or none -> ask (undefined). */
export function pickAccount(repo: string, remote: { host: Host; owner: string }): Account | undefined {
  const project = loadProjects().find((p) => projectKey(p.path) === projectKey(repo));
  const all = loadAccounts();
  const remembered = project?.account ? all.find((a) => a.id === project.account) : undefined;
  if (remembered) return remembered;
  const fit = accountsFor(remote);
  return fit.length === 1 ? fit[0] : undefined;
}

/** Bind a project to an account (null = none): remembered in the list and applied to the repository's git config. */
export async function setProjectAccount(repo: string, accountId: string | null): Promise<string | undefined> {
  const list = loadProjects();
  const p = list.find((x) => projectKey(x.path) === projectKey(repo));
  if (p) saveProjects(list.map((x) => (x === p ? { ...x, account: accountId || undefined } : x)));
  else saveProjects([...list, { id: `p${Date.now().toString(36)}`, name: path.basename(repo), path: path.resolve(repo), account: accountId || undefined }]);
  try {
    const acc = accountId ? loadAccounts().find((a) => a.id === accountId) : undefined;
    if (acc) await A.applyAccount(repo, acc);
    else await A.clearAccess(repo);
    return undefined;
  } catch (e) { return String(e instanceof Error ? e.message : e).replace(/^git [^:]*: /, ""); }
}

/** The hosting's page for a new pull request of the tab's branch into its parent, prefilled, opened in the browser:
 *  the user looks it over and creates it himself (Focus does not create pull requests on its own). GitHub, Bitbucket
 *  and GitLab get their "new pull request" page; another host - the repository's page. */
async function prPage(id: string, title?: string, description?: string): Promise<string> {
  const t = tabs.get(id);
  if (!t) throw new Error(tr("main.noTab"));
  const branch = t.branch ?? (await G.currentBranch(t.project));
  if (!branch) throw new Error(tr("main.notOnBranch"));
  const url = (await G.git(t.project, ["config", "--get", "remote.origin.url"])).out;
  const r = await A.parseRemoteUrl(url);
  if (!r) throw new Error(tr("main.unknownHost", { url: url.trim() || "-" }));
  if ((await G.git(t.project, ["rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{u}"])).code !== 0)
    throw new Error(tr("main.notPushed"));
  const base = (t.parent ?? await G.parentRef(t.repo ?? t.project)).replace(/^origin\//, "");
  if (base === branch) throw new Error(tr("main.prOnMain", { branch })); // a tab of the main branch itself
  const web = `https://${r.realHost.replace(/:\d+$/, "")}/${r.owner}/${r.repo}`;
  const q = encodeURIComponent;
  const host = r.kind ?? (/gitlab/.test(r.realHost) ? "gitlab" : undefined);
  const link = host === "github"
    ? `${web}/compare/${encodeURI(base)}...${encodeURI(branch)}?expand=1` + (title ? `&title=${q(title)}` : "") + (description ? `&body=${q(description)}` : "")
    : host === "bitbucket" ? `${web}/pull-requests/new?source=${q(branch)}&t=1&dest=${q(base)}`
    : host === "gitlab" ? `${web}/-/merge_requests/new?merge_request%5Bsource_branch%5D=${q(branch)}&merge_request%5Btarget_branch%5D=${q(base)}`
    : web;
  await shell.openExternal(link);
  log(`PR page opened: ${link}`);
  return link;
}

export function registerAccountsIpc() {
  ipcMain.handle("accounts-list", () => loadAccounts().map(viewOf));
  ipcMain.handle("account-save", (_e, a: Partial<Account> & { host: Host }) => saveAccount(a));
  ipcMain.handle("account-delete", (_e, id: string) => deleteAccount(id));
  ipcMain.handle("project-set-account", (_e, projectId: string, accountId: string | null) => {
    const p = loadProjects().find((x) => x.id === projectId);
    return p ? setProjectAccount(p.path, accountId) : undefined;
  });
  // A new account filled from the project's repository ("+ New account", nothing fits on "add from disk").
  ipcMain.handle("account-draft", async (_e, projectId: string) => {
    const p = loadProjects().find((x) => x.id === projectId);
    return (p ? await A.draftFor(p.path) : undefined) ?? { error: tr("acc.draftUnknown") };
  });
  ipcMain.handle("account-check", async (_e, a: A.AccountInput) => {
    try {
      const old = a.id ? loadAccounts().find((x) => x.id === a.id) : undefined;
      return await A.whoami(A.merged(a, old));
    } catch (e) { return { error: String(e instanceof Error ? e.message : e) }; }
  });
  ipcMain.handle("pr-page", async (_e, id: string, title?: string, description?: string) => {
    try { return { link: await prPage(id, title, description) }; } catch (e) { return { error: e instanceof Error ? e.message : String(e) }; }
  });
}
