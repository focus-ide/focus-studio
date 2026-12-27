// What the hidden window of a tool can ask of Focus (main/tools/envPage.ts); plugins/tools/_lib/page.js makes the tool's own words of it.
import { contextBridge, ipcRenderer } from "electron";

const ask = (what: string) => (...a: unknown[]) => ipcRenderer.invoke(what, ...a);
contextBridge.exposeInMainWorld("toolIo", { job: ask("job"), read: ask("read"), exists: ask("exists"), list: ask("list"), write: ask("write"), glb: ask("glb"), open: ask("open"), on: ask("on"), done: (r: unknown) => ipcRenderer.send("done", r) });
