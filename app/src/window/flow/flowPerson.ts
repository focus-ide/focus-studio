// The user's square of a scheme while it waits for them: what came, the files to choose from, a field for words, files to add, one
// button per parcel it gives. It is put together from the parcels alone, no scheme draws it.
import type { FlowAnswer, FlowCall, FlowFile, FlowGiven, FlowRun, FlowScheme, FlowSquare } from "../../flowTypes.js";
import { h, named, words } from "../helpers.js";
import { t } from "../i18n.js";
import { filesBox, fileTile, fileTiles, type FlowPartsApi, seeRow, sign } from "./flowParts.js";

export interface FlowPersonApi extends FlowPartsApi {
  /** "" when it was taken, else why not. */
  flowGive(id: string, call: number, a: FlowAnswer): Promise<string>;
  pathForFile(f: File): string;
  saveImage(bytes: Uint8Array, ext: string): Promise<string>;
}

export class PersonSquare {
  readonly root = h("div", "flow-you");
  private readonly picked = new Set<number>();
  private readonly added: string[] = [];
  private readonly field?: HTMLTextAreaElement;
  private readonly note = h("div", "flow-why");
  private busy = false;
  /** Its height changed: the scheme is laid out anew. */
  onSize?: () => void;

  constructor(private readonly id: string, private readonly page: HTMLElement, private readonly api: FlowPersonApi,
    private readonly s: FlowScheme, r: FlowRun, q: FlowSquare, private readonly call: FlowCall) {
    const ways = new Map<string, { button?: string; back: boolean }>();
    for (const a of s.arrows) if (a.from === q.id) {
      const has = ways.get(a.parcel);
      if (!has) ways.set(a.parcel, { button: a.button, back: !!a.back }); else { has.button ??= a.button; has.back &&= !!a.back || !!a.context; }
    }
    const outs = [...ways].map(([name, w]) => ({ name, content: s.parcels.find((p) => p.name === name)!.content, ...w }));
    const given = (no: number) => r.givens.find((g) => g.no === no) ?? r.above?.find((g) => g.no === no);
    const seen = [...new Set([...call.shows, ...call.came.map((c) => c.given)])].map(given).filter((g): g is FlowGiven => !!g && (!!g.text || !!g.files.length));

    const over = call.came.find((c) => c.over);
    if (over) this.root.append(h("div", "flow-over", t("flow.overYou", { no: over.over! })));
    const pick = outs.find((o) => o.content.pick), from = pick && (seen.find((g) => g.parcel === pick.content.of) ?? r.givens.filter((g) => g.parcel === pick.content.of).at(-1));
    for (const g of [...(from && !seen.includes(from) ? [from] : []), ...seen]) {
      const box = h("div", "flow-came");
      if (seen.length > 1 || g.text) box.append(h("div", "flow-by", [g.parcel, ...(g.round > 1 ? [t("flow.round", { no: g.round })] : []), ...(call.old?.includes(g.no) ? [t("flow.earlier")] : [])].join(" · ")));
      if (g.text) box.append(h("div", "flow-text", g.text));
      if (g.files.length) box.append(g === from ? this.choice(g, pick!.content.pick![1], !!s.parcels.find((p) => p.name === g.parcel)?.content.series) : fileTiles(id, page, api, g.files, g.fresh), ...[seeRow(id, page, api, g, r.givens)].filter((x) => !!x));
      this.root.append(box);
    }

    const text = outs.filter((o) => o.content.text), files = outs.filter((o) => o.content.files);
    if (text.length) {
      const one = text[0], f = this.field = document.createElement("textarea");
      f.rows = 2;
      f.placeholder = text.length === 1 && outs.length > 1 && one.button ? t("flow.textFor", { parcel: one.name, button: one.button }) : one.name;
      f.addEventListener("input", () => { this.say(""); f.style.height = "auto"; f.style.height = `${Math.min(220, f.scrollHeight + 2)}px`; this.onSize?.(); });
      this.root.append(f);
    }
    if (files.length) this.root.append(this.attach(files[0].name));
    const row = h("div", "flow-gives");
    for (const o of outs) {
      const b = h("button", `flow-give ${o.back ? "back" : ""}`.trim(), o.button ?? o.name) as HTMLButtonElement;
      b.addEventListener("click", () => void this.give(o.name, o.content));
      row.append(b);
    }
    this.note.hidden = true;
    this.root.append(this.note, row);
  }

  /** The files one or several of which are chosen: a click on a picture's mark takes it (with one to choose, instead of the other). */
  private choice({ files, fresh }: FlowGiven, most: number, series: boolean): HTMLElement {
    const box = filesBox(files, "choice"), cells = files.map((f, i) => {
      const cell = h("div", "flow-pick"), mark = named(h("button", "flow-mark"), t("flow.choose", { no: i + 1 }));
      mark.innerHTML = sign("pick");
      mark.addEventListener("click", () => {
        this.say("");
        const on = this.picked.has(i + 1);
        if (!on && this.picked.size >= most) { if (most > 1) { this.say(t("flow.pickMost", { no: most })); return; } this.picked.clear(); }
        if (on) this.picked.delete(i + 1); else this.picked.add(i + 1);
        draw();
      });
      // over a picture its number, or its name in a series; a tile with a name of its own says only that it is new
      const pic = f.kind === "image" || f.kind === "video", now = fresh?.includes(i + 1), over = pic ? (series ? f.name.replace(/\.[^.]*$/, "") : String(i + 1)) : now ? t("flow.new") : series ? "" : String(i + 1);
      cell.append(fileTile(this.id, this.page, this.api, f), ...(over ? [h("i", `${now ? "new" : ""}${pic ? "" : " edge"}`.trim(), over)] : []), mark);
      return cell;
    });
    const draw = () => cells.forEach((c, i) => { const on = this.picked.has(i + 1); c.classList.toggle("on", on); c.querySelector(".flow-mark")!.setAttribute("aria-pressed", String(on)); });
    if (files.length === 1) this.picked.add(1);
    draw();
    box.append(...cells);
    return box;
  }

  private attach(parcel: string): HTMLElement {
    const box = h("div", "flow-attach"), list = h("div", "flow-files"), pick = document.createElement("input"), b = h("button", "flow-add", `+ ${parcel}`);
    pick.type = "file";
    pick.multiple = true;
    pick.hidden = true;
    const add = async (files: File[]) => {
      for (const f of files) {
        const file = this.api.pathForFile(f) || await this.api.saveImage(new Uint8Array(await f.arrayBuffer()), /\/(\w+)/.exec(f.type)?.[1] ?? "png");
        if (this.added.includes(file)) continue;
        this.added.push(file);
        const cell = h("div", "flow-pick"), x = named(h("button", "flow-x", "×"), t("flow.fileOff"));
        x.addEventListener("click", () => { this.added.splice(this.added.indexOf(file), 1); cell.remove(); this.onSize?.(); });
        cell.append(fileTile(this.id, this.page, this.api, { name: f.name, path: file, kind: f.type.startsWith("image/") ? "image" : "any" }), x);
        list.append(cell);
      }
      this.say("");
      this.onSize?.();
    };
    b.addEventListener("click", () => pick.click());
    pick.addEventListener("change", () => { void add(Array.from(pick.files ?? [])); pick.value = ""; });
    this.root.addEventListener("dragover", (e) => { e.preventDefault(); e.stopPropagation(); });
    this.root.addEventListener("drop", (e) => { e.preventDefault(); e.stopPropagation(); void add(Array.from(e.dataTransfer?.files ?? [])); });
    box.append(list, b, pick);
    return box;
  }

  private say(text: string) {
    if (this.note.textContent === text) return;
    this.note.textContent = text;
    this.note.hidden = !text;
    this.onSize?.();
  }

  private async give(parcel: string, c: FlowScheme["parcels"][number]["content"]) {
    if (this.busy) return;
    const text = this.field?.value.trim() ?? "";
    if (c.pick && this.picked.size < c.pick[0]) { this.say(t(c.pick[0] === 1 ? "flow.pickOne" : "flow.pickSome", { no: c.pick[0] })); return; }
    if (c.text && !text) { this.say(t("flow.textFirst", { parcel })); this.field?.focus(); return; }
    if (c.files && this.added.length < c.files[0]) { this.say(t("flow.filesFirst", { parcel, no: c.files[0] })); return; }
    this.busy = true;
    this.root.classList.add("busy");
    const why = await this.api.flowGive(this.id, this.call.id, {
      parcel, ...(c.text ? { text } : {}), ...(c.files ? { files: [...this.added] } : {}), ...(c.pick ? { picked: [...this.picked].sort((a, b) => a - b) } : {}),
    }).catch(words);
    this.busy = false;
    this.root.classList.remove("busy");
    if (why) this.say(why);
  }
}
