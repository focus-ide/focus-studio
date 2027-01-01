// The voice models as Focus downloads them: node tools/pack-speech-models.mjs <out> <model>=<folder with its files> ...
// Packs each file of app/src/main/voice/voiceCatalog.ts with zstd into <out>/<model>.<file>.zst and compares the sizes and
// the checksum with the catalog: a program already installed takes these very bytes and no others.
import { createHash } from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";
import { pipeline } from "node:stream/promises";
import * as zlib from "node:zlib";
import { MODELS } from "../app/src/main/voice/voiceCatalog.ts";

const [out, ...from] = process.argv.slice(2);
if (!out || !from.length) throw new Error("node tools/pack-speech-models.mjs <out> <model>=<folder> ...");
const { ZSTD_c_compressionLevel: LEVEL, ZSTD_c_checksumFlag: SUM } = zlib.constants;
fs.mkdirSync(out, { recursive: true });
for (const [id, dir] of from.map((x) => x.split("="))) {
  const model = MODELS.find((m) => m.id === id);
  if (!model) throw new Error(`${id} is not in the catalog`);
  for (const f of model.files) {
    const to = path.join(out, `${id}.${f.name}.zst`), hash = createHash("sha256"), source = fs.createReadStream(path.join(dir, f.name), { highWaterMark: 1 << 20 });
    let size = 0;
    source.on("data", (b) => { hash.update(b); size += b.length; });
    await pipeline(source, zlib.createZstdCompress({ params: { [LEVEL]: 19, [SUM]: 1 } }), fs.createWriteStream(to));
    const load = fs.statSync(to).size, sha256 = hash.digest("hex");
    if (size !== f.size || sha256 !== f.sha256) throw new Error(`${id}/${f.name} is another file: ${size} bytes, ${sha256}`);
    if (load !== f.load) throw new Error(`${id}/${f.name} packed into ${load} bytes, the catalog says ${f.load}: another version of Node.js?`);
    console.log(`${id}/${f.name}: ${size} -> ${load}`);
  }
}
