import { app } from "electron";

/** Where a file dialog opens: Downloads, or the person's own folder where there is none (asking for it is an error then). */
export function downloads(): string {
  try { return app.getPath("downloads"); } catch { return app.getPath("home"); }
}
