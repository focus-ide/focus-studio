// Reports of a problem in Focus (report_focus_problem): cleaned of every private name, shown to the person, sent only on
// their yes. The cleaning serves crash reports too.
import { app, ipcMain, nativeImage, net } from "electron";
import * as crypto from "crypto";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { log } from "../core/log";
import * as G from "../git/git";
import { claudeVersion } from "../members/claudeStatusLine";
import { titleOf } from "../tabs/tabTitle";
import { tabs } from "../tabs/tabs";

/** Where reports go: next to the updates (the build's update address, never in the repository); FOCUS_REPORT_URL overrides. */
export function reportUrl(): string | undefined {
  if (process.env.FOCUS_REPORT_URL) return process.env.FOCUS_REPORT_URL;
  try {
    const yml = fs.readFileSync(path.join(process.resourcesPath, "app-update.yml"), "utf8");
    const url = /^url:\s*(\S+)/m.exec(yml)?.[1];
    return url ? new URL("../report", url.endsWith("/") ? url : url + "/").toString() : undefined;
  } catch { return undefined; }
}

/** A random number of this installation (the server limits reports per installation); nothing about the person. */
export function installId(): string {
  const f = path.join(app.getPath("userData"), "install-id");
  try { const v = fs.readFileSync(f, "utf8").trim(); if (/^[a-z0-9-]{8,64}$/.test(v)) return v; } catch { /* new */ }
  const v = crypto.randomUUID();
  try { fs.writeFileSync(f, v); } catch { /* a new one next time */ }
  return v;
}

/** Words that name the user's projects, branches, machine or person: from every open tab, longest first. */
async function privateWords(extra: string[]): Promise<{ word: string; as: string }[]> {
  const out = new Map<string, string>();
  // git's own words name nothing private: "the dev branch" stays readable
  const generic = new Set(["https", "http", "ssh", "git", "www", "com", "org", "net", "head", "origin", "upstream", "master",
    "main", "dev", "develop", "development", "release", "test", "tests", "feature", "fix", "hotfix", "trunk", "default"]);
  const add = (w: string | undefined, as: string) => {
    const v = w?.trim();
    if (v && v.length >= 3 && !generic.has(v.toLowerCase()) && !out.has(v)) out.set(v, as);
  };
  const addPath = (p: string | undefined) => { if (p) { add(p, "<path>"); add(p.replace(/\\/g, "/"), "<path>"); } };
  for (const p of [os.homedir(), app.getPath("userData"), app.getPath("temp")]) addPath(p);
  add(os.userInfo().username, "<user>");
  add(os.hostname(), "<host>");
  for (const w of extra) add(w, "<tab>");
  const repos = new Set<string>();
  for (const t of tabs.values()) {
    addPath(t.home); addPath(t.project); addPath(t.repo);
    if (t.repo) add(path.basename(t.project), "<project>");
    add(t.branch, "<branch>"); add(t.parent?.replace(/^origin\//, ""), "<branch>"); add(t.reviewBranch, "<branch>"); add(titleOf(t), "<tab>");
    repos.add(t.repo ?? t.project);
  }
  for (const repo of repos) {
    add(path.basename(repo), "<project>");
    try {
      for (const r of (await G.git(repo, ["for-each-ref", "--format=%(refname:short)", "refs/heads", "refs/remotes"])).out.split(/\r?\n/)) {
        add(r, "<branch>"); add(r.replace(/^origin\//, ""), "<branch>");
      }
      const url = (await G.git(repo, ["remote", "get-url", "origin"])).out.trim();
      add(url, "<url>");
      for (const part of url.split(/[/:@]/)) add(part.replace(/\.git$/, ""), "<project>");
      add((await G.git(repo, ["config", "user.name"])).out, "<user>");
      add((await G.git(repo, ["config", "user.email"])).out, "<email>");
    } catch { /* not a git folder */ }
  }
  return [...out].map(([word, as]) => ({ word, as })).sort((a, b) => b.word.length - a.word.length);
}

export const escRx = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** The rest of a path after a known folder: its subfolders and file go with it. */
const PATH_REST = /(?:[\\/][^\s"'`|,;)\]]*)?/.source;

/** The report as it will go: every known private word, then anything that looks like a path, link, address, task,
 *  commit or file name is replaced. Returns the text and how many places were cut. */
export async function cleanReport(text: string, extra: string[]): Promise<{ text: string; cut: number }> {
  let s = text, cut = 0;
  const swap = (rx: RegExp, to: string) => { s = s.replace(rx, () => { cut++; return to; }); };
  // whole links and addresses first: a known name inside one must not split it and leave the rest
  swap(/\b(?:https?|ssh|git|file):\/\/[^\s"'`<>)\]]+/gi, "<url>");
  swap(/\b[\w.-]+@[\w-]+(?:\.[\w-]+)+:[^\s"'`<>]+/g, "<url>"); // git@host:owner/repo
  swap(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, "<email>");
  // known names (a known folder before the generic paths: its name may have spaces)
  for (const { word, as } of await privateWords(extra))
    swap(new RegExp(`(?<![\\p{L}\\p{N}_])${escRx(word)}${as === "<path>" ? PATH_REST : ""}(?![\\p{L}\\p{N}_])`, "giu"), as);
  // any other path, whole (a name already cut inside it, "/home/<user>/x", goes along)
  swap(/(?:\b[A-Za-z]:[\\/]|\\\\)[^\s"'`|,;)\]]*/g, "<path>");
  swap(/(?:~|\/(?:home|Users|srv|var|opt|mnt|tmp|private|Volumes))\/[^\s"'`|,;)\]]*/g, "<path>");
  // relative paths: three parts and more, or folders and a file ("and/or" stays)
  swap(/(?<![\w.<>-])(?:(?:[\w.-]+[\\/]){2,}[\w.-]+|(?:[\w.-]+[\\/])+[\w-]+\.[A-Za-z]\w{0,7})\b/g, "<path>");
  swap(/\b[A-Z][A-Z0-9]{1,9}-\d{1,6}\b/g, "<task>");
  swap(/\b(?=[0-9a-f]*[a-f])(?=[0-9a-f]*\d)[0-9a-f]{7,40}\b/g, "<commit>");
  swap(/\b[\w.-]+\.(?:cs|ts|tsx|js|jsx|mjs|py|go|rs|java|kt|cpp|cc|c|h|hpp|m|mm|swift|gd|lua|shader|hlsl|prefab|unity|asset|mat|anim|controller|uxml|uss|csproj|sln|json|ya?ml|xml|ini|cfg|md|txt|png|jpe?g|psd|fbx|wav|mp3|ogg)\b/gi, "<file>");
  return { text: s, cut };
}

/** A screenshot for a report: an image file only, as JPEG within 1.4 MB (re-encoding also drops its metadata). */
function reportImage(p: string): { jpeg: Buffer; thumb: string } | undefined {
  try {
    if (!/\.(png|jpe?g|webp|gif|bmp)$/i.test(p) || fs.statSync(p).size > 30 * 1024 * 1024) return undefined;
    let img = nativeImage.createFromPath(p);
    if (img.isEmpty()) return undefined;
    for (const side of [1600, 1200, 900]) {
      const { width, height } = img.getSize();
      if (Math.max(width, height) > side) img = width >= height ? img.resize({ width: side }) : img.resize({ height: side });
      for (const q of [80, 60]) {
        const jpeg = img.toJPEG(q);
        if (jpeg.length <= 1_400_000) return { jpeg, thumb: img.resize({ width: Math.min(240, img.getSize().width) }).toDataURL() };
      }
    }
  } catch { /* not readable */ }
  return undefined;
}

interface PreparedReport { kind: string; text: string; images: Buffer[]; at: number }
const preparedReports = new Map<string, PreparedReport>();

async function prepareReport(text: string, kind: string, images: string[], extra: string[]) {
  if (!reportUrl()) return { error: "This Focus build has no report address (a development build): nothing was sent." };
  if (!text.trim()) return { error: "The report is empty: nothing was sent." };
  const c = await cleanReport(text.slice(0, 18_000), extra);
  const shots = images.slice(0, 3).map(reportImage).filter((x): x is NonNullable<typeof x> => !!x);
  const token = crypto.randomUUID();
  // a report waits in its tab until the person gets to it, maybe hours later: kept for a day
  for (const [k, r] of preparedReports) if (Date.now() - r.at > 86_400_000) preparedReports.delete(k);
  preparedReports.set(token, { kind: kind === "user" ? "user" : "auto", text: c.text, images: shots.map((s) => s.jpeg), at: Date.now() });
  return { token, text: c.text, cut: c.cut, thumbs: shots.map((s) => s.thumb), skipped: images.length - shots.length };
}

const zeroBits = (h: Buffer) => {
  let n = 0;
  for (const b of h) { if (b === 0) { n += 8; continue; } return n + Math.clz32(b) - 24; }
  return n;
};

/** The server's price of a report: a number that gives sha256 with 20 leading zero bits (about a second here). */
async function reportPow(hex: string, ts: number): Promise<string> {
  for (let n = 0; ;) {
    for (const end = n + 20_000; n < end; n++)
      if (zeroBits(crypto.createHash("sha256").update(`${hex}:${ts}:${n}`).digest()) >= 20) return String(n);
    await new Promise((r) => setImmediate(r)); // the window stays responsive meanwhile
  }
}

async function sendReport(token: string, withImages: boolean): Promise<string> {
  const r = preparedReports.get(token), url = reportUrl();
  if (!r || !url) return "The report is gone (Focus restarted?): nothing was sent.";
  const images = withImages ? r.images.map((b) => ({ type: "image/jpeg", data: b.toString("base64") })) : [];
  const body = Buffer.from(JSON.stringify({
    v: 1, install: installId(), kind: r.kind, focus: app.getVersion(), claude: claudeVersion.slice(0, 64),
    os: `${process.platform} ${os.release()}`.slice(0, 64), text: r.text, ...(images.length ? { images } : {}),
  }));
  try {
    const res = await postReport(url, body);
    if (res.ok) {
      preparedReports.delete(token); // one that did not go stays: the person can send it again
      log(`problem report sent: ${res.id}`);
      return `Sent to the Focus developers (report ${res.id}), ${images.length ? `with ${images.length} screenshot(s)` : "without screenshots"}.`;
    }
    const why = res.status === 429 ? "too many reports from this computer today" : res.status === 507 ? "the report box on the server is full"
      : res.status === 413 ? "too big" : `the server refused it (${res.status})`;
    log(`problem report not sent: ${why}`);
    return `Not sent: ${why}.`;
  } catch (e) {
    log(`problem report not sent: ${e instanceof Error ? e.message : e}`);
    return `Not sent: the server did not answer (${e instanceof Error ? e.message : e}).`;
  }
}

/** One report to the server with its price paid; throws when the server does not answer. */
export async function postReport(url: string, body: Buffer<ArrayBuffer>): Promise<{ ok: boolean; status: number; id: string }> {
  const ts = Date.now(), pow = await reportPow(crypto.createHash("sha256").update(body).digest("hex"), ts);
  // Chromium's network, not Node's: it knows the system's proxy and certificates, and a redirect does not lose the body
  const res = await net.fetch(url, {
    method: "POST", body, credentials: "omit", cache: "no-store", signal: AbortSignal.timeout(30_000),
    headers: { "Content-Type": "application/json", "X-Focus-Ts": String(ts), "X-Focus-Pow": pow },
  });
  const id = res.ok ? String(((await res.json()) as { id?: string }).id ?? "") : "";
  return { ok: res.ok, status: res.status, id };
}

export function registerReportIpc() {
  // report_focus_problem: cleaned and kept here until the person's answer in its tab (yes / yes without screenshots / no)
  ipcMain.handle("report-prepare", (_e, text: string, kind: string, images: string[], extra: string[]) =>
    prepareReport(String(text ?? ""), String(kind ?? ""), Array.isArray(images) ? images.map(String) : [], Array.isArray(extra) ? extra.map(String) : []));
  ipcMain.handle("report-send", (_e, token: string, withImages: boolean) => sendReport(String(token), withImages === true));
  ipcMain.on("report-drop", (_e, token: string) => preparedReports.delete(String(token)));
}
