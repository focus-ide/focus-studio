// Focus Duo: the Result pane's "Versions" menu. Each Duo folder is a local git repository; the agents save a version
// (duo_version) before each "done". Here the user sees them (time, who, what, files changed), looks at an old one in
// the pane (read-only) or returns the folder to it (a new version: nothing is lost), and opens the folder as a normal
// Focus tab with its change map and git panel.
import { t } from "./i18n.js";

export interface VersionRow { hash: string; short: string; at: number; who: string; text: string; files: number }
export interface VersionView { short: string; at: number; page: string; url?: string }
export interface VersionsApi {
  /** Whether git is installed (without it there are no versions). */
  duoHasGit(): Promise<boolean | null>;
  duoVersions(id: string): Promise<VersionRow[]>;
  duoVersionView(id: string, hash: string): Promise<VersionView | { error: string }>;
  duoVersionBack(id: string): Promise<void>;
  /** same: the folder already was that version (nothing done; text says so). */
  duoVersionRestore(id: string, hash: string): Promise<{ text: string; same?: boolean } | { error: string }>;
  /** duo_version of an agent (the answer for the agent); rect: the user's Result pane on the screen, for the cover. */
  duoVersion(id: string, agent: string, message: string, rect?: { x: number; y: number; width: number; height: number }): Promise<string>;
}

const h = (tag: string, cls?: string, text?: string) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};

/** "12 Dec 14:05": a version's time. */
export const versionTime = (ms: number) => {
  const d = new Date(ms);
  return `${d.toLocaleDateString(undefined, { day: "numeric", month: "short" })} ${d.toTimeString().slice(0, 5)}`;
};

/** The message without its author's prefix ("Claude: ..."): the author has its own place in the row. */
const textOf = (r: VersionRow) => (r.text.startsWith(`${r.who}: `) ? r.text.slice(r.who.length + 2) : r.text);

export interface MenuActions {
  git: boolean;
  /** The version the pane shows now (marked). */
  viewing?: string;
  show(r: VersionRow): void;
  restore(r: VersionRow): void;
  changes(): void;
  closed(): void;
}

/** The menu under its button; returns its close. Esc or a click outside closes it. */
export function openVersionsMenu(anchor: HTMLElement, rows: VersionRow[], a: MenuActions): () => void {
  const el = h("div", "mdl-menu duo-vmenu");
  const head = h("div", "duo-vhead");
  head.append(h("span", "hd", t("duo.versions")));
  const changes = h("button", "duo-vchanges", t("duo.verChanges")) as HTMLButtonElement;
  changes.title = t("duo.verChangesTip");
  head.append(changes);
  el.append(head);
  const list = h("div", "duo-vlist");
  if (!a.git) list.append(h("div", "duo-vnone", t("duo.verNoGit")));
  else if (!rows.length) list.append(h("div", "duo-vnone", t("duo.verNone")));
  rows.forEach((r, i) => {
    const row = h("div", "duo-vrow" + (r.hash === a.viewing ? " on" : ""));
    const meta = h("div", "duo-vmeta");
    meta.append(h("span", "duo-vtime", versionTime(r.at)), h("span", "duo-vwho", r.who),
      h("span", "duo-vfiles", t("duo.verFiles", { n: r.files })));
    if (i === 0) meta.append(h("span", "duo-vlast", t("duo.verLast")));
    meta.title = r.short;
    const text = h("div", "duo-vtext", textOf(r) || r.short);
    text.title = r.text;
    const acts = h("div", "duo-vacts");
    const show = h("button", "", t("duo.verShow")) as HTMLButtonElement;
    show.title = t("duo.verShowTip");
    const back = h("button", "", t("duo.verRestore")) as HTMLButtonElement;
    back.title = t("duo.verRestoreTip");
    show.addEventListener("click", () => { close(); a.show(r); });
    back.addEventListener("click", () => { close(); a.restore(r); });
    acts.append(show, back);
    row.append(meta, text, acts);
    list.append(row);
  });
  el.append(list);
  changes.addEventListener("click", () => { close(); a.changes(); });
  document.body.appendChild(el);
  const b = anchor.getBoundingClientRect();
  el.style.left = `${Math.max(6, Math.min(b.right - el.offsetWidth, window.innerWidth - el.offsetWidth - 6))}px`;
  el.style.top = `${Math.max(6, Math.min(b.bottom + 4, window.innerHeight - el.offsetHeight - 6))}px`;
  const off = (e: Event) => {
    if (e instanceof KeyboardEvent ? e.key === "Escape" : !el.contains(e.target as Node) && !anchor.contains(e.target as Node)) close();
  };
  let open = true;
  function close() {
    if (!open) return;
    open = false;
    document.removeEventListener("pointerdown", off, true);
    document.removeEventListener("keydown", off, true);
    el.remove();
    a.closed();
  }
  document.addEventListener("pointerdown", off, true);
  document.addEventListener("keydown", off, true);
  return close;
}
