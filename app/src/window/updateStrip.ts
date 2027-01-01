// Update strip in the tab bar, its button pulses. With "Update automatically" it appears when the new version is already
// downloaded: "Focus X is ready" + "Update". Without: "Version X is available" + "Download and install" (nothing is
// downloaded before the click; the click checks again: another version now -> only the text changes, the next click is
// awaited). If AIs work at the click, it says who and asks first. The tabs are saved the same way as on a normal close and
// come back after the update.
import { api } from "./boot.js";
import { confirmYesNo } from "./confirmDialogs.js";
import { h } from "./helpers.js";
import { t } from "./i18n.js";
import { llmIcon } from "./llmIcons.js";
import type { UpdateStatus } from "./settings.js";
import { saveNow } from "./windowState.js";

export function wireUpdateStrip() {
  const strip = document.getElementById("update")!;
  const txt = strip.querySelector<HTMLElement>(".txt")!;
  const go = strip.querySelector<HTMLButtonElement>(".go")!;
  let last: UpdateStatus = { state: "idle" };
  const show = (s: UpdateStatus) => {
    last = s;
    window.dispatchEvent(new CustomEvent("focus-update", { detail: s })); // Settings -> General follows too
    const v = { version: s.version ?? "", percent: s.percent ?? 0 };
    if (installing) { // after the click: the check, the download, then the restart
      txt.textContent = s.state === "downloading" ? t("upd.downloading", v) : s.state === "ready" ? t("upd.restarting") : t("upd.checking");
      return;
    }
    strip.hidden = s.state !== "available" && s.state !== "ready" && (s.state !== "downloading" || !!s.quiet);
    txt.textContent = s.state === "ready" ? t("upd.ready", v) : s.state === "available" ? t("upd.available", v) : s.state === "downloading" ? t("upd.downloading", v) : "";
    go.hidden = s.state === "downloading";
    go.textContent = t(s.state === "ready" ? "upd.now" : "upd.install");
  };
  /** AIs at work are named, and the person decides; nobody works - no question. */
  const mayStop = async () => {
    const busy = await api.updateBusy();
    if (!busy.length) return true;
    const list = h("div", "upd-busy");
    list.append(...busy.map((m) => { const row = h("div"); row.append(llmIcon(m.kind), h("b", "", m.name), h("small", "", m.tab)); return row; }));
    return confirmYesNo(t("upd.busyTitle"), t("upd.busyText"), list);
  };
  // The button goes off at once: the check, the download and, before the installer starts, closing the terminals and
  // servers take a while, and the synchronous save would freeze the window before it repaints.
  let installing = false, asking = false;
  const install = async () => {
    if (installing || asking) return;
    asking = true;
    const may = await mayStop().finally(() => { asking = false; });
    if (!may) return;
    installing = true;
    go.disabled = true;
    strip.classList.add("installing");
    txt.textContent = t("upd.checking");
    window.dispatchEvent(new CustomEvent("focus-update-installing"));
    // Two frames and a pause: the dimmed button reaches the screen before anything synchronous runs.
    requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(async () => {
      saveNow();
      const r = await api.updateInstall();
      if (r === "ok") return;
      installing = false;
      go.disabled = false;
      strip.classList.remove("installing");
      show(last); // "changed": the new version (or none) is shown, the next click is awaited
      if (r === "changed") window.dispatchEvent(new CustomEvent("focus-update-install-back"));
      else { txt.textContent = t("upd.installFailed"); window.dispatchEvent(new CustomEvent("focus-update-install-failed")); }
    }, 150)));
  };
  go.addEventListener("click", () => void install());
  window.addEventListener("focus-update-install", () => void install());
  api.onUpdateStatus(show);
}
