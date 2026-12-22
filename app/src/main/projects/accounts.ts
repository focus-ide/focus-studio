// Accounts: each project works under one account for everything - push/pull/fetch, pull requests, creating and
// cloning repositories. Git gets the account through the repository's own config only (no global settings):
//   HTTPS - Focus's credential helper (credential.<url>.helper in .git/config) asks the running Focus for the token
//           over a local pipe; without Focus git stops with a readable message instead of taking another account;
//   SSH   - origin goes through the account's ~/.ssh/config host alias, or core.sshCommand with its key file;
//   author - user.name / user.email in .git/config.
import { app, safeStorage } from "electron";
import { execFile } from "child_process";
import * as crypto from "crypto";
import * as fs from "fs";
import * as net from "net";
import * as os from "os";
import * as path from "path";
import * as G from "../git/git";
import { keepCopy, readJson, writeSafe } from "../core/safeFile";

export type Host = "github" | "bitbucket";
export type Access = "https" | "ssh";

export interface Account {
  id: string; host: Host; label: string;
  login: string;       // user name on the hosting (also the git HTTPS user name)
  apiEmail: string;    // Bitbucket API tokens authenticate with the account email ("" = login)
  authorName: string; authorEmail: string;
  access: Access;
  sshHost: string;     // SSH: host alias from ~/.ssh/config
  sshKey: string;      // SSH: key file (when there is no alias)
  owner: string;       // owners / workspaces it is for, comma-separated ("" = any)
  token?: string;      // API token, also the HTTPS git password; only encrypted on disk
}
export type AccountView = Omit<Account, "token"> & { hasToken: boolean };

export interface RepoInfo { owner: string; name: string; fullName: string; private: boolean; https: string; ssh: string; description?: string; defaultBranch?: string }

const deps = { tr: (k: string, _v?: Record<string, string | number>) => k, log: (_m: string) => { /* set by init */ } };
export function init(d: typeof deps) { Object.assign(deps, d); }

export const hostName = (h: Host) => (h === "github" ? "GitHub" : "Bitbucket");

// ---------- storage ----------

const accountsFile = () => path.join(app.getPath("userData"), "accounts.json");

/** Records of older versions get the new fields; a Bitbucket "login" that is an email becomes the API email. */
function normalize(a: any, dec: (v?: string) => string | undefined): Account {
  const host: Host = a.host === "github" ? "github" : "bitbucket";
  let login = String(a.login ?? ""), apiEmail = String(a.apiEmail ?? "");
  if (a.access === undefined && host === "bitbucket" && login.includes("@")) { apiEmail = login; login = ""; }
  return {
    id: a.id, host, label: a.label ?? "", login, apiEmail, authorName: a.authorName ?? "", authorEmail: a.authorEmail ?? "",
    access: a.access === "ssh" ? "ssh" : "https", sshHost: a.sshHost ?? "", sshKey: a.sshKey ?? "", owner: a.owner ?? "",
    token: dec(a.token),
  };
}

/** Tokens are stored only encrypted by the OS (Electron safeStorage: DPAPI / Keychain / libsecret). */
export function loadAccounts(): Account[] {
  const r = readJson<any>(accountsFile()), raw = r.value;
  unread = !raw && !r.missing;
  sealed.clear();
  if (!raw) return [];
  try {
    // a token this computer cannot open (another Windows user, a restored backup) leaves its account without one
    const dec = (v?: string) => { if (!v) return undefined; try { return safeStorage.decryptString(Buffer.from(v, "base64")); } catch { deps.log("accounts: a token cannot be decrypted"); return undefined; } };
    for (const a of Array.isArray(raw.accounts) ? raw.accounts : []) if (a?.token && a.id && dec(a.token) === undefined) sealed.set(String(a.id), a.token);
    if (Array.isArray(raw.accounts)) return raw.accounts.map((a: any) => normalize(a, dec));
    // Oldest single-account format.
    const out: Account[] = [];
    if (raw.bitbucketToken) out.push(normalize({ id: "a-bb", host: "bitbucket", label: "Bitbucket", login: raw.bitbucketEmail ?? "", token: raw.bitbucketToken }, dec));
    if (raw.githubToken) out.push(normalize({ id: "a-gh", host: "github", label: "GitHub", token: raw.githubToken }, dec));
    return out;
  } catch (e) { deps.log(`accounts: ${e}`); unread = true; return []; }
}
let unread = false; // the file is there and was not read: nothing is written over it
const sealed = new Map<string, string>(); // account id -> its token as stored, when it could not be opened: kept as it is

export function writeAccounts(list: Account[]): string | undefined {
  if (!safeStorage.isEncryptionAvailable()) return deps.tr("main.noEncryption");
  const enc = (v?: string) => (v ? safeStorage.encryptString(v).toString("base64") : undefined);
  fs.mkdirSync(path.dirname(accountsFile()), { recursive: true });
  if (unread) return deps.tr("acc.unread");
  if (fs.existsSync(accountsFile())) keepCopy(accountsFile());
  writeSafe(accountsFile(), JSON.stringify({ version: 2, accounts: list.map((a) => ({ ...a, token: enc(a.token) ?? sealed.get(a.id) })) }, null, 2));
  return undefined;
}

export const viewOf = (a: Account): AccountView => { const { token, ...rest } = a; return { ...rest, hasToken: !!token }; };

export type AccountInput = Partial<Account> & { host: Host };

/** Account from the settings form; an empty token keeps the stored one. */
export function merged(a: AccountInput, old?: Account): Account {
  const s = (k: keyof Account) => String((a as any)[k] ?? (old as any)?.[k] ?? "").trim();
  return {
    id: old?.id ?? a.id ?? `a${Date.now().toString(36)}`, host: a.host, label: s("label"), login: s("login"), apiEmail: s("apiEmail"),
    authorName: s("authorName"), authorEmail: s("authorEmail"), access: (a.access ?? old?.access) === "ssh" ? "ssh" : "https",
    sshHost: s("sshHost"), sshKey: s("sshKey"), owner: s("owner"), token: a.token?.trim() || old?.token,
  };
}

export function saveAccount(a: AccountInput): string | undefined {
  const list = loadAccounts();
  const old = a.id ? list.find((x) => x.id === a.id) : undefined;
  const next = merged(a, old);
  return writeAccounts(old ? list.map((x) => (x.id === next.id ? next : x)) : [...list, next]);
}

export const ownersOf = (a: Account) => a.owner.split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);

// ---------- remotes ----------

export interface Remote {
  scheme: string;      // https | http | ssh | file
  host: string;        // as written in the URL (with port; an ssh alias stays the alias)
  realHost: string;    // ssh aliases resolved through ~/.ssh/config
  user?: string; owner: string; repo: string;
  kind?: Host; alias?: string;
}

/** Real host of an ssh alias from ~/.ssh/config (`ssh -G alias` only reads the config, no connection). */
function sshHostname(alias: string): Promise<string | undefined> {
  return new Promise((resolve) => {
    execFile("ssh", ["-G", alias], { timeout: 5000, windowsHide: true }, (err, out) => {
      if (err) return resolve(undefined);
      resolve(/^hostname\s+(\S+)/m.exec(String(out))?.[1]?.toLowerCase());
    });
  });
}

/** Hosting of a host name; FOCUS_GIT_HOSTS ("host[:port]=github,...") adds hosts for self-tests. */
export function kindOf(h: string): Host | undefined {
  h = h.toLowerCase();
  if (/(^|\.)github\.com$/.test(h)) return "github";
  if (/(^|\.)bitbucket\.org$/.test(h)) return "bitbucket";
  for (const pair of (process.env.FOCUS_GIT_HOSTS ?? "").split(",")) {
    const [k, v] = pair.split("=").map((s) => s?.trim().toLowerCase());
    if (k && k === h && (v === "github" || v === "bitbucket")) return v;
  }
  return undefined;
}

/** Remote URL parts: https (with login), ssh://, scp-like and ssh aliases. */
export async function parseRemoteUrl(url: string): Promise<Remote | undefined> {
  const u = url.trim();
  let scheme: string, user: string | undefined, host: string, p: string;
  let m = /^([a-z+]+):\/\/(?:([^@/]+)@)?([^/]+)\/(.+)$/i.exec(u);
  if (m) { scheme = m[1].toLowerCase().replace(/^git\+/, ""); user = m[2]; host = m[3]; p = m[4]; }
  else if ((m = /^(?:([^@\s]+)@)?([^:\s/\\]{2,}):(?!\/\/)(.+)$/.exec(u))) { scheme = "ssh"; user = m[1]; host = m[2]; p = m[3]; }
  else return undefined;
  const parts = p.replace(/\.git\/?$/i, "").replace(/\/+$/, "").split("/").filter(Boolean);
  if (parts.length < 2) return undefined;
  const r: Remote = { scheme, host: host.toLowerCase(), realHost: host.toLowerCase(), user: user?.split(":")[0], owner: parts[parts.length - 2], repo: parts[parts.length - 1] };
  r.kind = kindOf(r.host);
  if (!r.kind && scheme === "ssh") {
    const bare = r.host.replace(/:\d+$/, "");
    const real = await sshHostname(bare);
    if (real && real !== bare && kindOf(real)) { r.alias = bare; r.realHost = real; r.kind = kindOf(real); }
  }
  return r;
}

/** Hosting, owner and repository of a remote (pull requests). */
export async function parseRemote(url: string): Promise<{ host: Host; owner: string; repo: string } | undefined> {
  const r = await parseRemoteUrl(url);
  return r?.kind ? { host: r.kind, owner: r.owner, repo: r.repo } : undefined;
}

const originUrl = async (repo: string) => (await G.git(repo, ["config", "--get", "remote.origin.url"])).out.trim();

/** Accounts that fit a remote: same hosting and (no owner filter or the same owner); one made for the owner wins. */
export function accountsFor(remote: { host: Host; owner: string }): Account[] {
  const same = loadAccounts().filter((a) => a.host === remote.host);
  const exact = same.filter((a) => ownersOf(a).includes(remote.owner.toLowerCase()));
  return exact.length ? exact : same.filter((a) => !a.owner);
}

/**
 * Which account a repository on disk belongs to: Focus's own mark, else by origin - ssh alias, user name in the URL or
 * credential.username (strong), owner (medium), an account for any owner (weak). One clear winner = the account;
 * otherwise the candidates to ask about.
 */
export async function detectAccount(repo: string): Promise<{ account?: Account; choices: Account[] }> {
  const all = loadAccounts();
  const mark = (await G.git(repo, ["config", "--local", "--get", "focus.account"])).out.trim();
  const marked = all.find((a) => a.id === mark);
  if (marked) return { account: marked, choices: [marked] };
  const url = await originUrl(repo);
  const r = url ? await parseRemoteUrl(url) : undefined;
  if (!r?.kind) return { choices: [] };
  const credUser = (await G.git(repo, ["config", "--get-urlmatch", "credential.username", `${r.scheme === "ssh" ? "https" : r.scheme}://${r.realHost}/`])).out.trim().toLowerCase();
  const urlUser = r.user && r.user !== "git" ? r.user.toLowerCase() : "";
  const scored = all.filter((a) => a.host === r.kind).map((a) => {
    const login = a.login.toLowerCase(), owners = ownersOf(a);
    let s = 0;
    if (r.alias && a.access === "ssh" && a.sshHost.toLowerCase() === r.alias) s += 100;
    if (login && (login === urlUser || login === credUser)) s += 50;
    if (owners.includes(r.owner.toLowerCase())) s += 20;
    else if (!owners.length) s += 1;
    else if (s < 50) s = 0; // made for other owners and nothing else points at it
    return { a, s };
  }).filter((x) => x.s > 0).sort((x, y) => y.s - x.s);
  const best = scored[0]?.s ?? 0;
  const top = scored.filter((x) => x.s === best);
  if (top.length === 1) return { account: top[0].a, choices: [top[0].a] };
  return { choices: scored.length ? scored.map((x) => x.a) : all.filter((a) => a.host === r.kind) };
}

/** Login hidden in an ssh alias: "github.com-name", "github-name", "gh_name", "bitbucket.org-name"... */
function aliasLogin(alias: string, realHost: string, kind: Host): string {
  const heads = [realHost.replace(/:\d+$/, ""), kind, kind === "github" ? "gh" : "bb"];
  for (const head of heads) {
    const m = new RegExp(`^${head.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}[-_.](.+)$`, "i").exec(alias);
    if (m) return m[1];
  }
  return "";
}

/**
 * A new account for a repository on disk, filled from what the repository knows: hosting, owner, login (URL user,
 * credential.username or the ssh alias), access (the ssh alias / https), author (git config of this repository,
 * includeIf included). undefined = origin is not on a known hosting.
 */
export async function draftFor(repo: string): Promise<AccountInput | undefined> {
  const url = await originUrl(repo);
  const r = url ? await parseRemoteUrl(url) : undefined;
  if (!r?.kind) return undefined;
  const get = async (...args: string[]) => (await G.git(repo, ["config", ...args])).out.trim();
  const credUser = await get("--get-urlmatch", "credential.username", `${r.scheme === "ssh" ? "https" : r.scheme}://${r.realHost}/`);
  const urlUser = r.user && r.user !== "git" ? r.user : "";
  const fromAlias = r.alias ? aliasLogin(r.alias, r.realHost, r.kind) : "";
  const login = urlUser || credUser || fromAlias;
  const ssh = r.scheme === "ssh";
  return {
    id: `a${Date.now().toString(36)}`, host: r.kind, label: fromAlias || login || r.owner, login, apiEmail: "",
    authorName: await get("--get", "user.name"), authorEmail: await get("--get", "user.email"),
    access: ssh ? "ssh" : "https", sshHost: ssh ? r.alias ?? "" : "", sshKey: "", owner: r.owner,
  };
}

// ---------- git access through the repository config ----------

const fwd = (p: string) => p.split(path.sep).join("/");
const helperJs = () => path.join(app.getPath("userData"), "git-credential-focus.js");
const helperSh = () => path.join(app.getPath("userData"), "git-credential-focus.sh");
const keyFile = () => path.join(app.getPath("userData"), "git-credential.key");
function pipePath(): string {
  const hash = crypto.createHash("sha1").update(app.getPath("userData").toLowerCase()).digest("hex").slice(0, 12);
  return process.platform === "win32" ? `\\\\.\\pipe\\focus-git-${hash}` : path.join(os.tmpdir(), `focus-git-${hash}.sock`);
}

/** The value git runs for this account (git appends get/store/erase). */
export const helperCommand = (acc: Account) => `!sh "${fwd(helperSh())}" ${acc.id}`;
const gitUser = (acc: Account) => acc.login || (acc.host === "github" ? "x-access-token" : "x-bitbucket-api-token-auth");
const sshCommand = (key: string) => `ssh -i "${fwd(key)}" -o IdentitiesOnly=yes`;

/** One-off config for git commands run before the repository has its own (clone). */
export function accessArgs(acc: Account): string[] {
  if (acc.access === "ssh") return acc.sshKey && !acc.sshHost ? ["-c", `core.sshCommand=${sshCommand(acc.sshKey)}`] : [];
  return ["-c", "credential.helper=", "-c", `credential.helper=${helperCommand(acc)}`, "-c", `credential.username=${gitUser(acc)}`];
}
export const noPrompt = { GIT_TERMINAL_PROMPT: "0", GCM_INTERACTIVE: "never" };

const cfg = (repo: string, ...args: string[]) => G.git(repo, ["config", "--local", ...args]);

/** Remove what Focus put into the repository config (credential helper, ssh command, mark). */
export async function clearAccess(repo: string, keepMark = false) {
  const credUrl = (await cfg(repo, "--get", "focus.credentialurl")).out.trim();
  if (credUrl) {
    await cfg(repo, "--unset-all", `credential.${credUrl}.helper`);
    await cfg(repo, "--unset-all", `credential.${credUrl}.username`);
    await cfg(repo, "--unset", "focus.credentialurl");
  }
  if ((await cfg(repo, "--get", "focus.sshcommand")).out.trim()) {
    await cfg(repo, "--unset", "core.sshCommand");
    await cfg(repo, "--unset", "focus.sshcommand");
  }
  // the author Focus wrote, while it is still that one
  for (const [k, mark] of [["user.name", "focus.author"], ["user.email", "focus.authoremail"]]) {
    const own = (await cfg(repo, "--get", mark)).out.trim();
    if (!own) continue;
    if ((await cfg(repo, "--get", k)).out.trim() === own) await cfg(repo, "--unset", k);
    await cfg(repo, "--unset", mark);
  }
  if (!keepMark) await cfg(repo, "--unset", "focus.account");
}

/**
 * Bind a repository to an account: author, origin in the account's access form and git credentials - all in
 * .git/config. HTTPS without a token keeps an ssh origin as it is (it would only fail).
 */
export async function applyAccount(repo: string, acc: Account): Promise<void> {
  await clearAccess(repo, true);
  await G.gitOk(repo, ["config", "--local", "focus.account", acc.id]);
  for (const [k, mark, v] of [["user.name", "focus.author", acc.authorName], ["user.email", "focus.authoremail", acc.authorEmail]]) {
    if (!v) continue;
    await G.gitOk(repo, ["config", "--local", k, v]);
    await G.gitOk(repo, ["config", "--local", mark, v]);
  }
  const url = await originUrl(repo);
  const r = url ? await parseRemoteUrl(url) : undefined;
  if (!r || r.scheme === "file") return;
  const slug = `${r.owner}/${r.repo}.git`;
  let next = url;
  if (acc.access === "https" && (acc.token || r.scheme !== "ssh")) {
    const scheme = r.scheme === "http" ? "http" : "https";
    const host = r.scheme === "ssh" ? r.realHost : r.host;
    next = `${scheme}://${host}/${slug}`;
    const credUrl = `${scheme}://${host}`;
    await G.gitOk(repo, ["config", "--local", "--add", `credential.${credUrl}.helper`, ""]); // drops helpers from other configs
    await G.gitOk(repo, ["config", "--local", "--add", `credential.${credUrl}.helper`, helperCommand(acc)]);
    await G.gitOk(repo, ["config", "--local", `credential.${credUrl}.username`, gitUser(acc)]);
    await G.gitOk(repo, ["config", "--local", "focus.credentialurl", credUrl]);
  } else if (acc.access === "ssh" && acc.sshHost) {
    next = `git@${acc.sshHost}:${slug}`;
  } else if (acc.access === "ssh") {
    next = `git@${r.realHost.replace(/:\d+$/, "")}:${slug}`;
    if (acc.sshKey) {
      await G.gitOk(repo, ["config", "--local", "core.sshCommand", sshCommand(acc.sshKey)]);
      await G.gitOk(repo, ["config", "--local", "focus.sshcommand", "1"]);
    }
  }
  if (next !== url) await G.gitOk(repo, ["remote", "set-url", "origin", next]);
}

/** Remote URL a new or cloned repository gets for this account. */
export function remoteUrlFor(acc: Account, r: RepoInfo): string {
  const slug = `${r.owner}/${r.name}.git`;
  if (acc.access === "ssh" && acc.sshHost) return `git@${acc.sshHost}:${/:(.+)$/.exec(r.ssh)?.[1] ?? slug}`;
  if (acc.access === "ssh") return r.ssh;
  return r.https.replace(/^(https?:\/\/)[^@/]+@/i, "$1");
}

// ---------- the local channel the helper asks ----------

let credServer: net.Server | undefined;

/** Write the helper (launcher + script, for the current program path) and serve tokens to it while Focus runs. */
export function startCredentialServer() {
  const dir = app.getPath("userData");
  fs.mkdirSync(dir, { recursive: true });
  if (!fs.existsSync(keyFile())) fs.writeFileSync(keyFile(), crypto.randomBytes(32).toString("hex"), { mode: 0o600 });
  const key = fs.readFileSync(keyFile(), "utf8").trim();
  const pipe = pipePath();
  const notRunning = deps.tr("cred.notRunning");
  fs.writeFileSync(helperJs(), `// Focus git credential helper: asks the running Focus for the token of the repository's account.
const net = require("net");
const fs = require("fs");
const [account, action] = process.argv.slice(2);
if (action !== "get") process.exit(0);
let input = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (d) => (input += d));
process.stdin.on("end", () => {
  const req = {};
  for (const l of input.split(/\\r?\\n/)) { const i = l.indexOf("="); if (i > 0) req[l.slice(0, i)] = l.slice(i + 1); }
  const fail = (msg) => { process.stderr.write("Focus: " + msg + "\\n"); process.stdout.write("quit=1\\n"); process.exit(0); };
  let key = "";
  try { key = fs.readFileSync(${JSON.stringify(keyFile())}, "utf8").trim(); } catch {}
  const s = net.connect(${JSON.stringify(pipe)});
  let out = "";
  s.setTimeout(20000, () => { s.destroy(); fail(${JSON.stringify(notRunning)}); });
  s.on("connect", () => s.write(JSON.stringify({ key, account, protocol: req.protocol, host: req.host }) + "\\n"));
  s.on("data", (d) => (out += d));
  s.on("end", () => {
    let r;
    try { r = JSON.parse(out); } catch { return fail(${JSON.stringify(notRunning)}); }
    if (r.error) return fail(r.error);
    process.stdout.write("username=" + r.username + "\\npassword=" + r.password + "\\n");
    process.exit(0);
  });
  s.on("error", () => fail(${JSON.stringify(notRunning)}));
});
`);
  fs.writeFileSync(helperSh(), `#!/bin/sh\n# Focus git credential helper launcher (rewritten at every Focus start).\nELECTRON_RUN_AS_NODE=1 exec "${fwd(process.execPath)}" "${fwd(helperJs())}" "$@"\n`);

  if (process.platform !== "win32") try { fs.rmSync(pipe, { force: true }); } catch { /* none */ }
  credServer = net.createServer((sock) => {
    let buf = "";
    sock.setEncoding("utf8");
    sock.on("data", (d) => {
      buf += d;
      if (!buf.includes("\n")) return;
      let res: object;
      try { res = answer(JSON.parse(buf.slice(0, buf.indexOf("\n"))), key); } catch { res = { error: "bad request" }; }
      sock.end(JSON.stringify(res));
    });
    sock.on("error", () => { /* helper gone */ });
  });
  credServer.on("error", (e) => deps.log(`git credential channel: ${e}`)); // another Focus with the same data serves it
  credServer.listen(pipe);
}

export function stopCredentialServer() { credServer?.close(); credServer = undefined; }

function answer(req: { key?: string; account?: string; protocol?: string; host?: string }, key: string): object {
  const a = Buffer.from(String(req.key ?? "")), b = Buffer.from(key);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return { error: "bad key" };
  const acc = loadAccounts().find((x) => x.id === req.account);
  if (!acc) return { error: deps.tr("cred.noAccount") };
  if (!acc.token) return { error: deps.tr("main.noToken", { name: acc.label || acc.login }) };
  const host = String(req.host ?? "").toLowerCase();
  if (kindOf(host) !== acc.host) return { error: deps.tr("cred.wrongHost", { name: acc.label || acc.login, host }) };
  deps.log(`git credentials: account "${acc.label || acc.id}" (${gitUser(acc)}) for ${req.protocol}://${host}`);
  return { username: gitUser(acc), password: acc.token };
}

// ---------- hosting API (who am I, owners, repositories, create) ----------

const apiBase = (h: Host) => (h === "github" ? process.env.FOCUS_GITHUB_API ?? "https://api.github.com" : process.env.FOCUS_BITBUCKET_API ?? "https://api.bitbucket.org");

export function authHeaders(acc: Account): Record<string, string> {
  if (!acc.token) throw new Error(deps.tr("main.noToken", { name: acc.label || acc.login }));
  if (acc.host === "github") return { Authorization: `Bearer ${acc.token}`, Accept: "application/vnd.github+json", "User-Agent": "Focus" };
  const user = acc.apiEmail || acc.login;
  if (!user) throw new Error(deps.tr("main.noEmail", { name: acc.label }));
  return { Authorization: "Basic " + Buffer.from(`${user}:${acc.token}`).toString("base64"), Accept: "application/json" };
}

async function call(acc: Account, url: string, method = "GET", body?: object): Promise<{ json: any; headers: Headers }> {
  const full = /^https?:\/\//.test(url) ? url : apiBase(acc.host) + url;
  const res = await fetch(full, {
    method, headers: { ...authHeaders(acc), ...(body ? { "Content-Type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json: any = {};
  try { json = JSON.parse(text); } catch { /* not json */ }
  if (!res.ok) throw new Error(`${hostName(acc.host)}: ${res.status} ${json?.message ?? json?.error?.message ?? text.slice(0, 300)}`);
  return { json, headers: res.headers };
}

export async function whoami(acc: Account): Promise<{ user: string; name?: string; scopes?: string }> {
  if (acc.host === "github") {
    const { json, headers } = await call(acc, "/user");
    return { user: json.login, name: json.name ?? undefined, scopes: headers.get("x-oauth-scopes") ?? undefined };
  }
  const { json, headers } = await call(acc, "/2.0/user");
  return { user: json.username ?? json.nickname, name: json.display_name ?? undefined, scopes: headers.get("x-oauth-scopes") ?? headers.get("x-accepted-oauth-scopes") ?? undefined };
}

/** Where the account can create repositories: its own name first, then organizations / workspaces. */
export async function owners(acc: Account): Promise<{ name: string; personal: boolean }[]> {
  const me = (await whoami(acc)).user;
  const out = [{ name: me, personal: true }];
  if (acc.host === "github") {
    const { json } = await call(acc, "/user/orgs?per_page=100");
    for (const o of json ?? []) out.push({ name: o.login, personal: false });
  } else {
    out.length = 0;
    let url: string | undefined = "/2.0/user/permissions/workspaces?pagelen=100";
    for (let i = 0; url && i < 10; i++) {
      const { json }: { json: any } = await call(acc, url);
      for (const v of json.values ?? []) if (v.workspace?.slug) out.push({ name: v.workspace.slug, personal: v.workspace.slug === me });
      url = json.next;
    }
    out.sort((a, b) => Number(b.personal) - Number(a.personal));
    if (!out.length) out.push({ name: me, personal: true });
  }
  return out;
}

const ghRepo = (r: any): RepoInfo => ({
  owner: r.owner?.login ?? String(r.full_name).split("/")[0], name: r.name, fullName: r.full_name, private: !!r.private,
  https: r.clone_url, ssh: r.ssh_url, description: r.description ?? undefined, defaultBranch: r.default_branch,
});
const bbRepo = (r: any): RepoInfo => {
  const clone = (n: string) => (r.links?.clone ?? []).find((c: any) => c.name === n)?.href ?? "";
  const [owner, slug] = String(r.full_name).split("/");
  return { owner, name: slug ?? r.slug, fullName: r.full_name, private: !!r.is_private, https: clone("https"), ssh: clone("ssh"), description: r.description || undefined, defaultBranch: r.mainbranch?.name };
};

/** Repositories the account can reach: its own and its organizations' / workspaces'. */
export async function listRepos(acc: Account): Promise<RepoInfo[]> {
  const out: RepoInfo[] = [];
  if (acc.host === "github") {
    let url: string | undefined = "/user/repos?per_page=100&sort=updated&affiliation=owner,collaborator,organization_member";
    for (let i = 0; url && i < 10; i++) {
      const { json, headers }: { json: any; headers: Headers } = await call(acc, url);
      out.push(...(json as any[]).map(ghRepo));
      url = /<([^>]+)>;\s*rel="next"/.exec(headers.get("link") ?? "")?.[1];
    }
  } else {
    let url: string | undefined = "/2.0/repositories?role=member&pagelen=100&sort=-updated_on";
    for (let i = 0; url && i < 10; i++) {
      const { json }: { json: any } = await call(acc, url);
      out.push(...(json.values ?? []).map(bbRepo));
      url = json.next;
    }
  }
  return out;
}

export async function createRemoteRepo(acc: Account, owner: string, name: string, isPrivate: boolean): Promise<RepoInfo> {
  if (acc.host === "github") {
    const me = (await whoami(acc)).user;
    const url = owner.toLowerCase() === me.toLowerCase() ? "/user/repos" : `/orgs/${encodeURIComponent(owner)}/repos`;
    return ghRepo((await call(acc, url, "POST", { name, private: isPrivate, auto_init: false })).json);
  }
  const slug = name.toLowerCase().replace(/[^a-z0-9._-]+/g, "-");
  return bbRepo((await call(acc, `/2.0/repositories/${encodeURIComponent(owner)}/${encodeURIComponent(slug)}`, "POST", { scm: "git", is_private: isPrivate })).json);
}

// ---------- new repositories ----------

export const GITIGNORES: Record<string, string> = {
  none: "",
  unity: "/[Ll]ibrary/\n/[Tt]emp/\n/[Oo]bj/\n/[Bb]uild/\n/[Bb]uilds/\n/[Ll]ogs/\n/[Uu]ser[Ss]ettings/\n/[Mm]emoryCaptures/\n.vs/\n.idea/\n*.csproj\n*.sln\n*.user\n*.pidb\n*.booproj\n*.svd\n*.pdb\n*.mdb\n*.opendb\n*.VC.db\n*.apk\n*.aab\n*.unitypackage\ncrashlytics-buildid.txt\n",
  godot: ".godot/\n.import/\nexport.cfg\nexport_presets.cfg\n*.translation\n.mono/\ndata_*/\nmono_crash.*.json\n.vs/\n",
  dotnet: "bin/\nobj/\n.vs/\n.idea/\n*.user\n*.suo\n*.userprefs\nTestResults/\n*.nupkg\npackages/\n",
  node: "node_modules/\ndist/\nbuild/\nout/\ncoverage/\n.env\n.env.*\nnpm-debug.log*\nyarn-error.log*\n.DS_Store\n",
};

/** git init with a first commit on `branch`; origin and access come from the account. */
export async function initLocal(dir: string, name: string, gitignore: string, branch: string) {
  fs.mkdirSync(dir, { recursive: true });
  await G.gitOk(dir, ["init", "-q"]);
  await G.gitOk(dir, ["symbolic-ref", "HEAD", `refs/heads/${branch}`]);
  if (!fs.existsSync(path.join(dir, "README.md"))) fs.writeFileSync(path.join(dir, "README.md"), `# ${name}\n`);
  const gi = GITIGNORES[gitignore] ?? "";
  if (gi && !fs.existsSync(path.join(dir, ".gitignore"))) fs.writeFileSync(path.join(dir, ".gitignore"), gi);
}
