import { app } from "electron";

/** A folder of the system that a computer may not have (asking for it is an error then). */
export const systemFolder = (name: "desktop" | "documents" | "downloads"): string | undefined => { try { return app.getPath(name); } catch { return undefined; } };
/** Where a file dialog opens: Downloads, or the person's own folder where there is none. */
export const downloads = (): string => systemFolder("downloads") ?? app.getPath("home");
