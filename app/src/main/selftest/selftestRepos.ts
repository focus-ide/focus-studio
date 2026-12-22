// --selftest-repos <dir>: accounts, new projects and clones against local stand-ins for the hostings.
import { app, BrowserWindow } from "electron";
import * as fs from "fs";
import * as path from "path";
import { argValue } from "../core/env";
import { projectKey } from "../core/folders";
import { log } from "../core/log";
import { sleep } from "../core/processes";
import * as G from "../git/git";
import * as A from "../projects/accounts";
import { loadAccounts, saveAccount } from "../projects/accounts";
import { addProject, cloneProject, createProject } from "../projects/newProject";
import { deleteAccount, setProjectAccount } from "../projects/projectAccounts";
import { loadProjects } from "../projects/projects";
import { snap } from "./selftestTools";

/**
 * --selftest-repos <dir>: accounts against a local API stub and local git servers (FOCUS_GITHUB_API, FOCUS_BITBUCKET_API,
 * FOCUS_GIT_HOSTS). <dir> holds disk-a / disk-b (repositories with an origin) and gets new/, bb/ and clone/.
 */
async function reposSelftest(dir: string) {
  const say = (m: string) => log(`selftest repos: ${m}`);
  const step = async (name: string, fn: () => Promise<string>) => {
    try { say(`${name}: ${await fn()}`); } catch (e) { say(`${name} FAILED: ${e instanceof Error ? e.message : e}`); }
  };
  const ok = (r: unknown) => { if (r && typeof r === "object" && "error" in r) throw new Error(String((r as any).error)); return r; };
  const cfg = async (repo: string, key: string) => (await G.git(repo, ["config", "--get", key])).out.trim();
  for (const a of loadAccounts()) deleteAccount(a.id);
  saveAccount({ host: "github", label: "A", login: "alice", authorName: "Alice", authorEmail: "alice@example.invalid", owner: "alice,acme", token: "tok-alice" });
  saveAccount({ host: "github", label: "B", login: "bob", authorName: "Bob", authorEmail: "bob@example.invalid", owner: "bob", token: "tok-bob" });
  saveAccount({ host: "bitbucket", label: "C", login: "carol", apiEmail: "carol@example.invalid", authorName: "Carol", authorEmail: "carol@example.invalid", token: "tok-carol" });
  const acc = (label: string) => loadAccounts().find((a) => a.label === label)!;
  const add = async (repo: string) => {
    const found = await A.detectAccount(repo);
    addProject(repo);
    if (found.account) { const e = await setProjectAccount(repo, found.account.id); if (e) throw new Error(e); }
    return found;
  };
  const describe = async (repo: string) =>
    `account=${loadAccounts().find((a) => a.id === (loadProjects().find((p) => projectKey(p.path) === projectKey(repo))?.account))?.label ?? "-"}` +
    ` origin=${await cfg(repo, "remote.origin.url")} author=${await cfg(repo, "user.name")}`;
  const commitPush = async (repo: string, file: string) => {
    fs.writeFileSync(path.join(repo, file), `${Date.now()}\n`);
    await G.gitOk(repo, ["add", "-A"]);
    await G.gitOk(repo, ["commit", "-q", "-m", `change ${file}`]);
    await G.gitOk(repo, ["push", "-q", "origin", "HEAD"], A.noPrompt);
    return (await G.git(repo, ["log", "-1", "--format=%an <%ae>"])).out.trim();
  };
  const diskA = path.join(dir, "disk-a"), diskB = path.join(dir, "disk-b");
  await step("add disk-a", async () => { const f = await add(diskA); return `detected=${f.account?.label ?? "ask:" + f.choices.map((a) => a.label)} ${await describe(diskA)}`; });
  await step("add disk-b", async () => { const f = await add(diskB); return `detected=${f.account?.label ?? "ask:" + f.choices.map((a) => a.label)} ${await describe(diskB)}`; });
  await step("fetch+push disk-a", async () => { await G.gitOk(diskA, ["fetch", "-q"], A.noPrompt); return `author ${await commitPush(diskA, "a.txt")}`; });
  await step("fetch+push disk-b", async () => { await G.gitOk(diskB, ["fetch", "-q"], A.noPrompt); return `author ${await commitPush(diskB, "b.txt")}`; });
  await step("owners A", async () => (ok(await A.owners(acc("A"))) as any[]).map((o) => o.name + (o.personal ? "*" : "")).join(","));
  await step("owners C", async () => (ok(await A.owners(acc("C"))) as any[]).map((o) => o.name + (o.personal ? "*" : "")).join(","));
  await step("create github acme/newproj as A", async () => {
    const r = await createProject({ account: acc("A").id, owner: "acme", name: "newproj", private: true, dir: path.join(dir, "new"), gitignore: "node" });
    return `${r.branch} ${await describe(r.path)} gitignore=${fs.existsSync(path.join(r.path, ".gitignore"))} last=${await commitPush(r.path, "n.txt")}`;
  });
  await step("create bitbucket carolws/bbproj as C", async () => {
    const r = await createProject({ account: acc("C").id, owner: "carolws", name: "bbproj", private: false, dir: path.join(dir, "bb"), gitignore: "none" });
    return `${r.branch} ${await describe(r.path)}`;
  });
  await step("repos B", async () => (await A.listRepos(acc("B"))).map((r) => r.fullName).join(","));
  await step("clone bob/beta as B", async () => {
    const repo = (await A.listRepos(acc("B"))).find((r) => r.fullName === "bob/beta")!;
    const r = await cloneProject({ account: acc("B").id, repo, dir: path.join(dir, "clone") });
    const again = await A.detectAccount(r.path);
    return `${r.branch} ${await describe(r.path)} redetected=${again.account?.label} last=${await commitPush(r.path, "c.txt")}`;
  });
  await step("switch disk-b to A (bob's repo, must be refused)", async () => {
    const e = await setProjectAccount(diskB, acc("A").id);
    if (e) throw new Error(e);
    const r = await G.git(diskB, ["fetch", "-q"], A.noPrompt);
    await setProjectAccount(diskB, acc("B").id);
    return `fetch code=${r.code} ${r.err.trim().split(/\r?\n/).pop()}`;
  });
  say("done");
}

export async function runReposSelftest(win: BrowserWindow) {
  const reposDir = argValue("--selftest-repos");
  if (reposDir) {
    await reposSelftest(path.resolve(reposDir));
    const shot = argValue("--selftest-shot");
    if (shot) {
      await win.webContents.executeJavaScript(`document.querySelector(".dlg-back") || window.__focusProjects()`);
      await sleep(1500);
      await snap(win.webContents, shot);
    }
    app.quit();
  }
}
