// What may go from a run's folders is found out in a process of its own: it reads big files, Focus's own process is for the window and the AIs.
import { utilityProcess } from "electron";
import * as path from "path";
import { lookOver, type TidyAnswer, type TidyOrder } from "./tidyWorker";

const LONGEST_MS = 15 * 60_000;

export function planAside(o: TidyOrder): Promise<TidyAnswer> {
  if (!utilityProcess) return lookOver(o); // (outside of Electron)
  return new Promise((done) => {
    const p = utilityProcess.fork(path.join(__dirname, "tidyWorker.js"), [], { serviceName: "Focus tidying", stdio: "ignore" });
    const end = (a: TidyAnswer) => { clearTimeout(late); done(a); p.kill(); };
    const late = setTimeout(() => end({ error: "it took too long" }), LONGEST_MS);
    p.on("message", end);
    p.on("exit", (code) => end({ error: `its process ended by itself (${code})` }));
    p.postMessage(o);
  });
}
