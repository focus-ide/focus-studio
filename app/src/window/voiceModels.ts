// The list of voice models, the same above the microphone and in Settings → Voice: download one, choose one, delete one.
import type { VoiceAnswer, VoiceModel } from "../voiceTypes.js";
import { h, named } from "./helpers.js";
import { lang, t } from "./i18n.js";

export interface VoiceApi {
  voiceModels(): Promise<VoiceModel[]>;
  onVoiceModels(cb: (l: VoiceModel[]) => void): void;
  voiceLoad(id: string): Promise<void>;
  voiceCancel(id: string): Promise<void>;
  voiceChoose(id: string): Promise<void>;
  voiceDelete(id: string): Promise<void>;
  /** A recording begins: "" or why not ("none": no model; "mic": the system does not give the microphone). */
  voiceStart(rec: number): Promise<"" | "none" | "mic">;
  voiceSound(rec: number, samples: Float32Array): void;
  voiceEnd(rec: number): Promise<VoiceAnswer>;
  /** It is not wanted any more. */
  voiceDrop(rec: number): void;
}

const BIN = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><path d="M2.5 4h11M6 4V2.5h4V4M4 4l.6 9.5h6.8L12 4M6.6 6.8v4M9.4 6.8v4"/></svg>';

let models: VoiceModel[] | undefined;
const watchers = new Set<() => void>();
let asked = false;
/** Told of every change of the models, and at once if they are known; back: stop telling. */
export function watchModels(api: VoiceApi, changed: () => void): () => void {
  watchers.add(changed);
  const got = (l: VoiceModel[]) => { models = l; for (const w of [...watchers]) w(); };
  if (!asked) {
    asked = true;
    api.onVoiceModels(got);
    void api.voiceModels().then(got);
  } else if (models) changed();
  return () => { watchers.delete(changed); };
}
export const voiceModels = () => models ?? [];

/** Megabytes of a million bytes, as downloads are counted. */
const mb = (n: number) => Math.round(n / 1e6);
/** The one offered first: the model of Russian and English where Focus speaks Russian, the one of many languages elsewhere. */
const fits = (m: VoiceModel) => (m.id.startsWith("giga") ? lang() === "ru" : lang() !== "ru");

/** The rows; they follow what happens while they are on the page. */
export function modelList(api: VoiceApi): { root: HTMLElement; stop(): void } {
  const root = h("div", "vm-list");
  const rows = new Map<string, ReturnType<typeof modelRow>>();
  const draw = () => {
    for (const m of voiceModels()) {
      let r = rows.get(m.id);
      if (!r) { rows.set(m.id, r = modelRow(api, m.id)); root.append(r.root); }
      r.draw(m, !voiceModels().some((x) => x.state !== "none") && fits(m));
    }
  };
  return { root, stop: watchModels(api, draw) };
}

function modelRow(api: VoiceApi, id: string) {
  const root = h("div", "vm-row"), dot = h("span", "vm-dot"), about = h("div", "vm-about"), name = h("b"), what = h("small");
  const side = h("div", "vm-side"), size = h("span", "vm-size"), get = h("button", "dlg-secondary"), x = named(h("button", "vm-x", "×"), t("common.cancel"));
  const bin = named(h("button", "vm-bin"), t("voice.delete")), fill = h("i", "vm-fill");
  bin.innerHTML = BIN;
  about.append(name, what);
  side.append(size, get, x, bin);
  root.append(dot, about, side, fill);
  root.setAttribute("role", "radio");
  root.addEventListener("click", () => { if (root.classList.contains("have")) void api.voiceChoose(id); });
  root.addEventListener("keydown", (e) => {
    if (e.target === root && (e.key === "Enter" || e.key === " ") && root.classList.contains("have")) { e.preventDefault(); void api.voiceChoose(id); }
  });
  get.addEventListener("click", (e) => { e.stopPropagation(); void api.voiceLoad(id); });
  x.addEventListener("click", (e) => { e.stopPropagation(); void api.voiceCancel(id); });
  bin.addEventListener("click", (e) => { e.stopPropagation(); void api.voiceDelete(id); });
  return {
    root,
    draw(m: VoiceModel, first: boolean) {
      const have = m.state === "ready", loading = m.state === "loading";
      root.classList.toggle("have", have);
      root.classList.toggle("on", m.chosen);
      root.setAttribute("aria-checked", String(m.chosen));
      root.setAttribute("aria-label", m.name);
      if (have) root.tabIndex = 0; else root.removeAttribute("tabindex");
      name.textContent = m.name;
      what.textContent = m.fault ? t(`voice.fault.${m.fault}`) : t(`voice.about.${m.id}`);
      what.classList.toggle("bad", !!m.fault);
      get.hidden = m.state !== "none";
      get.className = first ? "dlg-primary" : "dlg-secondary";
      get.textContent = t("voice.load", { mb: mb(m.load) });
      x.hidden = !loading;
      bin.hidden = !have;
      size.hidden = m.state === "none";
      size.textContent = have ? t("voice.mb", { mb: mb(m.disk) }) : m.got >= m.load ? t("voice.checking") : t("voice.loading", { got: mb(m.got), mb: mb(m.load) });
      fill.hidden = !loading;
      fill.style.width = `${(m.got / m.load) * 100}%`;
    },
  };
}
