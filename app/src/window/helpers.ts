// Small helpers of the window's files: an element, one folder under two spellings, an error's words.

/** A new element with its classes and text. */
export const h = (tag: string, cls?: string, text?: string) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};

/** The same folder, whatever its letters' case and the slash at its end. */
export const samePath = (a: string, b: string) => a.replace(/[\\/]+$/, "").toLowerCase() === b.replace(/[\\/]+$/, "").toLowerCase();

/** An error in words. */
export const words = (e: unknown) => String(e instanceof Error ? e.message : e);
