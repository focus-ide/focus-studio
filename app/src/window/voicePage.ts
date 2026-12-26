// Settings → Voice input: the models that turn speech into text, and whose they are.
import { h } from "./helpers.js";
import { t } from "./i18n.js";
import { modelList, type VoiceApi } from "./voiceModels.js";

/** Whose work it is (their licences ask to be named): the model's page and its licence. */
const FROM: [string, string][] = [
  ["GigaAM v4: Giga, MIT", "https://github.com/salute-developers/GigaAM"],
  ["Parakeet TDT 0.6B v3: NVIDIA, CC BY 4.0", "https://huggingface.co/nvidia/parakeet-tdt-0.6b-v3"],
  ["sherpa-onnx: k2-fsa, Apache 2.0", "https://github.com/k2-fsa/sherpa-onnx"],
];

export function voicePage(api: VoiceApi & { openExternal(url: string): Promise<void> }, body: HTMLElement) {
  const list = modelList(api), from = h("p", "dlg-note vm-from");
  for (const [name, url] of FROM) {
    const a = h("button", "dlg-link", name);
    a.addEventListener("click", () => void api.openExternal(url));
    from.append(a);
  }
  body.replaceChildren(h("h2", "", t("voice.title")), h("p", "dlg-note", t("voice.note")), list.root, from);
  // the page is taken off when another one is opened or the settings are closed: nobody says so
  const gone = new MutationObserver(() => { if (!body.isConnected) { gone.disconnect(); list.stop(); } });
  gone.observe(document.body, { childList: true, subtree: true });
}
