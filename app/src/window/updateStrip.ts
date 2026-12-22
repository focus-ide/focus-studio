// Update strip in the tab bar: "Version X is available" + "Download and install" (nothing is downloaded before the
// click) -> the click checks again: another version now -> only the text changes, the next click is awaited; the same ->
// download progress -> the tabs are saved the same way as on a normal close and come back after the update.
import { api } from "./boot.js";
import { t } from "./i18n.js";
import type { UpdateStatus } from "./settings.js";
import { saveNow } from "./windowState.js";

export function wireUpdateStrip() {
  const strip = document.getElementById("update")!;
  const txt = strip.querySelector<HTMLElement>(".txt")!;
  const go = strip.querySelector<HTMLButtonElement>(".go")!;
  let last: UpdateStatus = { state: "idle" };
  const show = (s: UpdateStatus) => {
    last = s;
    window.dispatchEvent(new CustomEvent("focus-update", { detail: s })); // Settings -> Updates follows too
    const v = { version: s.version ?? "", percent: s.percent ?? 0 };
    if (installing) { // after the click: the check, the download, then the restart
      txt.textContent = s.state === "downloading" ? t("upd.downloading", v) : s.state === "ready" ? t("upd.restarting") : t("upd.checking");
      return;
    }
    strip.hidden = s.state !== "available" && s.state !== "downloading" && s.state !== "ready";
    txt.textContent = s.state === "ready" ? t("upd.ready", v) : s.state === "available" ? t("upd.available", v) : s.state === "downloading" ? t("upd.downloading", v) : "";
    go.hidden = s.state !== "available";
  };
  // The button goes off at once: the check, the download and, before the installer starts, closing the terminals and
  // servers take a while, and the synchronous save would freeze the window before it repaints.
  let installing = false;
  const install = () => {
    if (installing) return;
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
  go.addEventListener("click", install);
  window.addEventListener("focus-update-install", install);
  api.onUpdateStatus(show);
}
