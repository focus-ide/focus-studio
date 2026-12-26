// The map frame: the AIs' change map, diagrams and canvas, one view at a time with a switcher. Views stay mounted per tab
// (their state and scroll survive switching).
import type { FileBytes, FocusApi, ViewInfo } from "../bridge.js";
import type { Hunk } from "./filesPanel.js";
import { t, format } from "./i18n.js";
import { themeOf } from "./skins.js";
import { cachePut } from "./cache.js";

// Open format: only id is required here, everything else belongs to the view.
export interface AnyNode { id: string; label?: string; file?: string; line?: number; [k: string]: unknown }
export interface AnyGraph { nodes?: AnyNode[]; edges?: unknown[]; [k: string]: unknown }

interface Studio {
  select(nodeId: string): void;
  open(file: string, line?: number): void;
  ask(text: string): void;
  readFile(file: string, rev?: string): Promise<string>;
  /** File bytes for asset previews (no rev = the working copy); an LFS object not downloaded yet comes as { lfs } until fetch. */
  readBytes(file: string, rev?: string, fetch?: boolean): Promise<FileBytes>;
  /** Skin variables of this tab (colors resolved): for views that cannot inherit CSS (iframes). */
  theme(): Record<string, string>;
  /** UI string by key (app/i18n), with {name} substitutions and plural forms by vars.n. */
  t(key: string, vars?: Record<string, string | number>): string;
  /** The chosen variation of this view (view.json "variants"), undefined for a view without them. */
  variant?(): string | undefined;
  /** C# code questions for the tab's server ("at": what a click points at, "callers": call sites, paged). */
  codeQuery?(what: string, args: Record<string, string | number>): Promise<unknown>;
  /** Saves a PNG of the view for the AIs (.duo/tmp, 30 minutes); gives its path. */
  savePicture?(png: Uint8Array): Promise<string>;
}
interface ViewInstance {
  update(graph: AnyGraph): void; destroy(): void; select?(id: string): void;
  theme?(vars: Record<string, string>): void; // optional: the tab's skin changed
  /** Optional: open the file's block; false = not on the view (the caller may open a diff instead). */
  reveal?(file: string, section: "unstaged" | "staged" | "branch"): boolean | void;
  /** Optional: the diff window of a file between baseRev and rev (the text is read with studio.readFile(file, rev)). */
  openDiff?(o: { file: string; section: "pushed" | "committed"; rev: string; baseRev: string; hunks: Hunk[] }): void;
  closeDiff?(): void;
  state?(): unknown;
  /** Optional: switch to another variation in place (keep camera and selection); without it the view is mounted anew. */
  variant?(id: string): void;
}

const el = (tag: string, cls?: string, text?: string) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
};
const empty = (): AnyGraph => ({ nodes: [], edges: [] });
const dataKey = (v: ViewInfo) => v.data[0] ?? "graph";

/** The chosen variation of a view (one for all tabs, remembered); the first one when none is chosen or it is gone. */
function variantOf(v: ViewInfo): string | undefined {
  if (!v.variants?.length) return undefined;
  const saved = localStorage.getItem(`focus.views.variant.${v.id}`);
  return v.variants.some((x) => x.id === saved) ? saved! : v.variants[0].id;
}

export class MapFrame {
  readonly root = el("section", "right");
  readonly host = el("div", "view");
  private readonly statusEl = el("span", "status");
  private readonly switcher = el("nav", "views");
  private readonly head = el("header", "panel-head");
  private readonly selectionEl = el("footer", "selection", t("sel.none"));
  private readonly views = new Map<string, { info: ViewInfo; host: HTMLElement; mount: HTMLElement; btn: HTMLElement; inst?: ViewInstance; seen?: AnyGraph }>();
  /** The last graph of each kind ("changes", "graph"). */
  readonly data: Record<string, AnyGraph> = {};
  private menu?: HTMLElement;
  private menuOff?: (e: Event) => void;
  private activeView?: string;
  private seenData = false;
  private mounting: Promise<void> = Promise.resolve();
  /** A view was asked for already; the person sees the frame. */
  private asked = false;
  private on = false;
  private readonly studio: Studio;
  /** A node was picked on the map (the AIs' get_selection). */
  onSelect?: (node: AnyNode) => void;
  /** An AI drew a diagram: its frame opens. */
  onDiagram?: () => void;
  /** A view is on the screen. */
  onReady?: () => void;
  /** The first data or view is there: the loading ring goes. */
  loaded: () => void = () => {};

  /** ask: a view puts words into the chat's input. */
  constructor(private readonly id: string, private readonly page: HTMLElement, private readonly api: FocusApi,
    private readonly list: ViewInfo[], ask: (text: string) => void) {
    this.head.append(this.switcher, this.statusEl);
    this.root.append(this.head, this.host, this.selectionEl);
    this.studio = {
      select: (nodeId) => this.sendSelection(nodeId),
      open: (file, line) => this.status(t("view.open", { where: `${file}${line ? ":" + line : ""}` })),
      ask,
      readFile: (file, rev) => api.readFile(id, file, rev),
      readBytes: (file, rev, fetch) => api.readBytes(id, file, rev, fetch),
      codeQuery: (what, args) => api.codeQuery(id, what, args),
      t: (key: string, vars?: Record<string, string | number>) => t(key, vars), // UI strings for views (app/i18n)
      theme: () => themeOf(page),
      savePicture: (png) => api.boardShot(id, png, "canvas"),
    };
    for (const v of list) {
      const b = el("button", "", v.name);
      b.dataset.id = v.id;
      b.title = v.name;
      b.onclick = () => { if (v.id !== this.activeView) void this.showView(v.id); };
      this.switcher.appendChild(b);
      // host = the absolute frame the switcher shows/hides; mount = what the view gets. A view styling its root
      // (position: relative...) cannot pull its frame into the flow and push the other views out of the panel.
      const host = el("div", "view-host");
      const mount = el("div", "view-mount");
      host.appendChild(mount);
      this.host.appendChild(host);
      this.views.set(v.id, { info: v, host, mount, btn: b });
      // Right click on a view with variations: a menu to switch them (a view using the right button itself
      // calls preventDefault in its own handler, then this menu stays away).
      if ((v.variants?.length ?? 0) > 1) host.addEventListener("contextmenu", (e) => {
        if (e.defaultPrevented) return;
        e.preventDefault();
        this.openVariantMenu(v.id, e.clientX, e.clientY);
      });
    }
    this.layoutSwitcher();
    if (!list.length) this.host.textContent = t("view.none");
  }

  status(s: string) { this.statusEl.textContent = s; this.layoutSwitcher(); }

  /** The person sees the frame or not (closed, another tab in front): a view is mounted the first time it is seen, and
   *  what came meanwhile is drawn. */
  setShown(on: boolean) {
    if (on === this.on) return;
    this.on = on;
    if (!on) { this.closeMenu(); return; }
    const id = this.activeView ?? (this.asked ? undefined : this.list[0]?.id);
    if (id) void this.showView(id); else if (!this.list.length) this.loaded();
  }
  /** The tab's skin changed. */
  setTheme() {
    const th = themeOf(this.page);
    for (const v of this.views.values()) try { v.inst?.theme?.(th); } catch (e) { console.error(e); }
  }
  private gone = false;
  dispose() {
    this.gone = true;
    this.closeMenu();
    for (const v of this.views.values()) try { v.inst?.destroy(); } catch (e) { console.error(e); }
  }

  /** A file of the git panel shown here: its block on the view, else the diff window of its range. */
  async reveal(file: string, section: "unstaged" | "staged" | "branch", range?: { rev: string; baseRev: string; pushed: boolean }) {
    let v = this.activeView ? this.views.get(this.activeView) : undefined;
    // A view without reveal and openDiff (both optional) cannot show a file: the main view does it instead.
    const main = this.list[0] ? this.views.get(this.list[0].id) : undefined;
    if (main && v !== main && !v?.inst?.reveal && !v?.inst?.openDiff) { await this.showView(main.info.id); v = main; }
    let shown: boolean | void = undefined;
    try { shown = v?.inst?.reveal?.(file, section); } catch (e) { console.error(e); }
    // "Changes" (a commit or a line's range): a file that is not on the view opens in the same diff window as local changes.
    if (!range || (v?.inst?.reveal && shown !== false) || !v?.inst?.openDiff) return;
    const d = await this.api.rangeDiff(this.id, range.rev, range.baseRev, file);
    if ("error" in d) { console.error(d.error); return; }
    try { v.inst.openDiff({ file, section: range.pushed ? "pushed" : "committed", ...d }); } catch (e) { console.error(e); }
  }

  // Test hook: select a node (or the first change card).
  selectForTest(id: string) {
    const g = this.activeData() ?? this.data.changes;
    const node = g?.nodes?.find((n) => String(n.id) === id) ?? g?.nodes?.find((n) => n.kind === "change") ?? g?.nodes?.[0];
    if (!node) return;
    this.views.get(this.activeView ?? "")?.inst?.select?.(String(node.id));
    this.sendSelection(String(node.id));
  }

  activeData() {
    const v = this.activeView ? this.views.get(this.activeView) : undefined;
    return v ? this.data[dataKey(v.info)] : undefined;
  }

  private sendSelection(nodeId: string) {
    const node = (this.activeData() ?? this.data.changes)?.nodes?.find((n) => String(n.id) === String(nodeId)) ?? { id: nodeId };
    this.selectionEl.textContent = t("sel.selected", { what: (node.label || node.id) + (node.file ? ` (${node.file}${node.line ? ":" + node.line : ""})` : "") });
    this.onSelect?.(node);
  }

  /** The change map alone needs no header. An AI's drawing is a view beside it: while there is one, the header has a
   *  button for each. */
  private layoutSwitcher() {
    const drawn = (v: ViewInfo) => dataKey(v) !== "graph" || !!this.data.graph || this.activeView === v.id;
    let shown = 0;
    for (const v of this.views.values()) { v.btn.hidden = !drawn(v.info); if (!v.btn.hidden) shown++; }
    this.switcher.hidden = shown < 2;
    this.head.hidden = shown < 2 && !this.statusEl.textContent;
  }

  /** The variations of a view at the mouse; the current one is checked. */
  private openVariantMenu(viewId: string, x: number, y: number) {
    const v = this.views.get(viewId);
    if (!v?.info.variants) return;
    this.closeMenu();
    const menu = el("div", "views-menu variants");
    menu.appendChild(el("div", "head", v.info.name));
    const cur = variantOf(v.info);
    for (const o of v.info.variants) {
      const b = el("button", o.id === cur ? "on" : "", o.name);
      b.onclick = () => { this.closeMenu(); void this.setVariant(viewId, o.id); };
      menu.appendChild(b);
    }
    this.popMenu(menu, x, y);
  }

  /** Shows a menu at (x, y) inside the tab (wears its skin); closes on Esc or a press outside it. */
  private popMenu(menu: HTMLElement, x: number, y: number) {
    this.page.appendChild(menu);
    const r = menu.getBoundingClientRect();
    menu.style.left = `${Math.max(4, Math.min(x, innerWidth - r.width - 4))}px`;
    menu.style.top = `${Math.max(4, Math.min(y, innerHeight - r.height - 4))}px`;
    this.menu = menu;
    this.menuOff = (e: Event) => {
      const t = e.target as Node;
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !menu.contains(t)) this.closeMenu();
    };
    document.addEventListener("mousedown", this.menuOff, true);
    document.addEventListener("keydown", this.menuOff, true);
  }

  /** Remember the variation (for all tabs) and show it: in place if the view can, else the view is mounted anew. */
  private async setVariant(viewId: string, id: string) {
    const v = this.views.get(viewId);
    if (!v || variantOf(v.info) === id) return;
    try { localStorage.setItem(`focus.views.variant.${viewId}`, id); } catch { /* full */ }
    if (!v.inst) return;
    if (typeof v.inst.variant === "function") { try { v.inst.variant(id); } catch (e) { console.error(e); } return; }
    try { v.inst.destroy(); } catch (e) { console.error(e); }
    v.inst = undefined;
    await this.showView(viewId);
  }

  private closeMenu() {
    if (!this.menu) return;
    this.menu.remove();
    this.menu = undefined;
    if (this.menuOff) {
      document.removeEventListener("mousedown", this.menuOff, true);
      document.removeEventListener("keydown", this.menuOff, true);
    }
  }

  /** Views stay mounted per tab (state and scroll survive switching); inactive ones are hidden. */
  showView(id: string): Promise<void> {
    this.asked = true;
    this.mounting = this.mounting.then(async () => {
      const v = this.views.get(id);
      if (!v) return;
      this.activeView = id;
      this.closeMenu();
      // Every view of this data shows the same graph: seeing it in one clears the "fresh" flag of all of them.
      const key = dataKey(v.info);
      for (const [vid, x] of this.views) {
        x.host.classList.toggle("on", vid === id);
        x.btn.classList.toggle("on", vid === id);
        if (dataKey(x.info) === key) x.btn.classList.remove("fresh");
      }
      this.layoutSwitcher();
      if (!v.inst) {
        try {
          const mod = await import(v.info.url);
          if (this.gone) return; // the tab was closed meanwhile
          v.seen = this.data[key];
          v.mount.textContent = ""; // a retry after a failed render
          // A view with strings.json of its own looks its keys up there first, then in app/i18n.
          const own = v.info.strings, info = v.info;
          const studio: Studio = { ...this.studio, variant: () => variantOf(info) };
          if (own) studio.t = (k: string, vars?: Record<string, string | number>) => own[k] === undefined ? t(k, vars) : format(own[k], vars);
          v.inst = mod.render(v.mount, this.data[key] ?? empty(), studio) as ViewInstance;
          try { v.inst.theme?.(themeOf(this.page)); } catch (e) { console.error(e); }
        } catch (e) {
          v.inst = undefined;
          v.mount.textContent = t("view.failed", { name: v.info.name, err: String(e) });
          console.error(e);
        }
      } else {
        const g = this.data[key];
        if (g && g !== v.seen) { v.seen = g; try { v.inst.update(g); } catch (e) { console.error(e); } }
      }
      if (this.data[dataKey(v.info)] || !v.inst) this.loaded(); // shown from the cache, or failed: nothing to wait for
      this.onReady?.();
    });
    return this.mounting;
  }

  onData(key: string, graph: AnyGraph, replay: boolean) {
    if (key === "changes") cachePut(`map.${this.id}`, graph);
    if (!this.seenData) { this.seenData = true; this.api.mark?.(`first ${key} data ${this.id}`); }
    this.data[key] = graph;
    if (this.on) this.loaded(); // else the ring stays until a view is mounted
    let shown = false;
    const active = this.activeView ? this.views.get(this.activeView) : undefined;
    const seenHere = !!active && dataKey(active.info) === key; // the user sees this data in the active view
    for (const [vid, v] of this.views) {
      if (dataKey(v.info) !== key) continue;
      if (vid === this.activeView && v.inst) {
        shown = true;
        if (!this.on) continue; // nobody sees it: drawn when it is shown
        v.seen = graph;
        try { v.inst.update(graph); } catch (e) { console.error(e); }
      } else if (!seenHere) {
        // Inactive views get the data when shown; flag their button (not when another view of it is on screen).
        v.btn.classList.add("fresh");
      }
    }
    this.layoutSwitcher();
    // an explicit diagram from an AI brings the frame and its view up; change-map updates only flag their view
    if (key === "graph" && !replay) {
      const target = this.list.find((v) => dataKey(v) === key);
      if (target && !shown) void this.showView(target.id);
      this.onDiagram?.();
    }
  }
}
