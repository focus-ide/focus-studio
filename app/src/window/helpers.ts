// Small helpers of the window's files: an element, one folder under two spellings, an error's words.

/** A new element with its classes and text. */
export const h = (tag: string, cls?: string, text?: string) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};

/** What a button with only a sign on it does: its hint, and its name for a screen reader (which would read the sign). */
export function named<T extends HTMLElement>(el: T, text: string): T {
  el.title = text;
  el.setAttribute("aria-label", text);
  return el;
}

/** The same folder, whatever its letters' case and the slash at its end. */
export const samePath = (a: string, b: string) => a.replace(/[\\/]+$/, "").toLowerCase() === b.replace(/[\\/]+$/, "").toLowerCase();

/** The first words of a text, without the signs of Markdown. */
export const brief = (text: string) => text.replace(/^\s*(#+|>|[-*]|\d+[.)])\s+/gm, "").replace(/[*`|]+/g, "").replace(/\s+/g, " ").trim().slice(0, 160);

/** An error in words. */
export const words = (e: unknown) => String(e instanceof Error ? e.message : e);

/** Text to the clipboard; false: it did not work. */
export async function copyText(text: string): Promise<boolean> {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* no focus or no permission: the old way */ }
  const ta = document.createElement("textarea");
  ta.value = text;
  ta.style.cssText = "position:fixed;left:-9999px;top:0";
  document.body.appendChild(ta);
  ta.select();
  let ok = false;
  try { ok = document.execCommand("copy"); } catch { /* ignore */ }
  ta.remove();
  return ok;
}

/** A border held by the mouse until it is let go. */
export function drag(e: MouseEvent, move: (e: MouseEvent) => void, done: () => void) {
  if (e.button !== 0) return;
  e.preventDefault();
  document.body.classList.add("resizing");
  const up = () => {
    window.removeEventListener("mousemove", move); window.removeEventListener("mouseup", up);
    document.body.classList.remove("resizing");
    done();
  };
  window.addEventListener("mousemove", move);
  window.addEventListener("mouseup", up);
}
