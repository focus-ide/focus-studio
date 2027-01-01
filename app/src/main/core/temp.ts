// The folder for temporary files. A program started by a Windows session that has lost the user's variables gets the system's own one, where
// not everybody may work (the sandbox of ChatGPT's program does not start with it): then the user's is taken, for Focus and all it starts.
import * as fs from "fs";
import * as path from "path";
import { log } from "./log";

export function ownTemp() {
  const { TEMP = "", SystemRoot, LOCALAPPDATA } = process.env;
  if (process.platform !== "win32" || !SystemRoot || !LOCALAPPDATA || (TEMP && !path.resolve(TEMP).toLowerCase().startsWith(`${path.resolve(SystemRoot).toLowerCase()}\\`))) return;
  const own = path.join(LOCALAPPDATA, "Temp");
  if (!fs.existsSync(own)) return;
  process.env.TEMP = process.env.TMP = own;
  log(`TEMP was ${TEMP || "not set"}, taken instead: ${own}`);
}
