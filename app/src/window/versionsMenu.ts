// The result frame's "Versions" menu. The tab's own folder is a local git repository; the AIs save a version
// (duo_version) before each "done". Here the user sees them (time, who, what, files changed), looks at an old one in
// the pane (read-only) or returns the folder to it (a new version: nothing is lost).
import { lang, t } from "./i18n.js";
import { h } from "./helpers.js";

export interface VersionRow { hash: string; short: string; at: number; who: string; text: string; files: number }
export interface VersionView { short: string; at: number; page: string; url?: string }
export interface VersionsApi {
  /** Whether git is installed (without it there are no versions). */
  versionsHasGit(): Promise<boolean | null>;
  versionsList(id: string): Promise<VersionRow[]>;
  versionView(id: string, hash: string): Promise<VersionView | { error: string }>;
  versionBack(id: string): Promise<void>;
  /** same: the folder already was that version (nothing done; text says so). */
  versionRestore(id: string, hash: string): Promise<{ text: string; same?: boolean } | { error: string }>;
  /** duo_version of an agent (the answer for the agent); rect: the user's Result pane on the screen, for the cover. */
  versionSave(id: string, agent: string, message: string, rect?: { x: number; y: number; width: number; height: number }): Promise<string>;
}

/** "12 Dec 14:05": a version's time. */
export const versionTime = (ms: number) => {
  const d = new Date(ms);
  return `${d.toLocaleDateString(lang(), { day: "numeric", month: "short" })} ${d.toTimeString().slice(0, 5)}`;
};

/** The message without its author's prefix ("Claude John: ..."): the author has its own place in the row. */
const textOf = (r: VersionRow) => (r.text.startsWith(`${r.who}: `) ? r.text.slice(r.who.length + 2) : r.text);

export interface MenuActions {
  git: boolean;
  /** The version the pane shows now (marked). */
  viewing?: string;
  show(r: VersionRow): void;
  restore(r: VersionRow): void;
  closed(): void;
}

/** The menu under its button; returns its close. Esc or a click outside closes it. */
export function openVersionsMenu(anchor: HTMLElement, rows: VersionRow[], a: MenuActions): () => void {
  const el = h("div", "mdl-menu versions-menu");
  const head = h("div", "versions-head");
  head.append(h("span", "hd", t("versions.title")));
  el.append(head);
  const list = h("div", "versions-list");
  if (!a.git) list.append(h("div", "versions-none", t("versions.noGit")));
  else if (!rows.length) list.append(h("div", "versions-none", t("versions.none")));
  rows.forEach((r, i) => {
    const row = h("div", "version-row" + (r.hash === a.viewing ? " on" : ""));
    const meta = h("div", "version-meta");
    meta.append(h("span", "version-time", versionTime(r.at)), h("span", "version-who", r.who),
      h("span", "version-files", t("versions.files", { n: r.files })));
    if (i === 0) meta.append(h("span", "version-last", t("versions.last")));
    meta.title = r.short;
    const text = h("div", "version-text", textOf(r) || r.short);
    text.title = r.text;
    const acts = h("div", "version-acts");
    const show = h("button", "", t("versions.show")) as HTMLButtonElement;
    show.title = t("versions.showTip");
    const back = h("button", "", t("versions.restore")) as HTMLButtonElement;
    back.title = t("versions.restoreTip");
    show.addEventListener("click", () => { close(); a.show(r); });
    back.addEventListener("click", () => { close(); a.restore(r); });
    acts.append(show, back);
    row.append(meta, text, acts);
    list.append(row);
  });
  el.append(list);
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
