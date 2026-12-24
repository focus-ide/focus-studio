// Where updates are looked for when it is not the built-in place alone: the usual releases (latest.yml) and the folder of the
// trial builds (dev.yml: electron-builder names the file after the version, 0.1.93-dev.1). Both are asked at every check, the
// newer version is offered and comes from its own place. Loaded with electron-updater, not at the start (updater.ts).
import type { ResolvedUpdateFileInfo, UpdateInfo } from "electron-updater";
import { GenericProvider } from "electron-updater/out/providers/GenericProvider";
import { Provider, type ProviderRuntimeOptions } from "electron-updater/out/providers/Provider";
import * as path from "path";
import { isTrial, newer } from "./versionOrder";

/** usual, trial: the folders' addresses, with "/" at the end; trial "" = none. current: the version that runs. */
export interface PlacesOptions { usual: string; trial: string; current: string; log(m: string): void }

/** A place silent this long is left out of the check: less than "Download and install" waits for one. */
const ANSWER_MS = 10_000;
function inTime<T>(p: Promise<T>): Promise<T> {
  let timer: NodeJS.Timeout;
  const late = new Promise<never>((_ok, no) => { timer = setTimeout(() => no(new Error("The update server does not answer")), ANSWER_MS); });
  return Promise.race([p, late]).finally(() => clearTimeout(timer));
}

/** electron-updater makes it by itself (setFeedURL, provider "custom"). */
export class UpdatePlaces extends Provider<UpdateInfo> {
  private readonly places: GenericProvider[];
  private readonly cameFrom = new WeakMap<UpdateInfo, GenericProvider>();

  constructor(private readonly o: PlacesOptions, updater: ConstructorParameters<typeof GenericProvider>[1], runtime: ProviderRuntimeOptions) {
    const run = { ...runtime, isUseMultipleRangeRequest: false }; // as in package.json, build.publish
    super(run);
    const place = (url: string, channel: string) => new GenericProvider({ provider: "generic", url, channel }, updater, run);
    this.places = [place(o.usual, "latest"), ...(o.trial ? [place(o.trial, "dev")] : [])];
  }

  setRequestHeaders(value: Parameters<Provider<UpdateInfo>["setRequestHeaders"]>[0]) {
    for (const p of this.places) p.setRequestHeaders(value);
  }

  async getLatestVersion(): Promise<UpdateInfo> {
    let best: UpdateInfo | undefined, failed: unknown;
    const answers = await Promise.allSettled(this.places.map((p) => inTime(p.getLatestVersion())));
    answers.forEach((a, i) => {
      if (a.status === "rejected") {
        failed ??= a.reason;
        this.o.log(`update: no answer about ${i ? "trial builds" : "releases"}: ${String(a.reason?.message ?? a.reason).split("\n")[0]}`);
        return;
      }
      this.cameFrom.set(a.value, this.places[i]);
      if (!best || newer(a.value.version, best.version)) best = a.value;
    });
    // nothing new in one place while the other is silent does not mean that the newest version is installed
    if (!best || (failed !== undefined && !newer(best.version, this.o.current))) throw failed;
    return best;
  }

  resolveFiles(info: UpdateInfo): ResolvedUpdateFileInfo[] {
    return (this.cameFrom.get(info) ?? this.places[0]).resolveFiles(info);
  }

  /** The block maps of the installed version and of the new one: the installed one's lies where that version came from. */
  getBlockMapFiles(file: URL, installed: string, now: string): URL[] {
    const [was, fresh] = super.getBlockMapFiles(file, installed, now) as URL[];
    const home = isTrial(installed) ? this.o.trial : this.o.usual;
    return [home ? new URL(path.posix.basename(was.pathname), home) : was, fresh];
  }
}
