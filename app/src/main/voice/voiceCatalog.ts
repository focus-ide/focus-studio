// The voice models Focus offers: their files as they lie on the download server (each packed with zstd, <model>/<file>.zst) and
// how the engine opens them. Another version of a model gets an id of its own: a downloaded folder is never mixed.
// Both are open: GigaAM v4 by Giga (MIT), Parakeet TDT 0.6B v3 by NVIDIA (CC BY 4.0), as sherpa-onnx packs them (int8).

export interface VoiceFile { name: string; /** Bytes packed and unpacked. */ load: number; size: number; /** Of the unpacked file. */ sha256: string }
/** The files the engine opens, and how many bands of the sound's spectrum the model looks at. */
export interface VoiceParts { encoder: string; decoder: string; joiner: string; tokens: string; dim: number }
export interface VoiceSource { id: string; name: string; parts: VoiceParts; files: VoiceFile[] }

export const MODELS: VoiceSource[] = [
  {
    id: "giga-am-v4", name: "GigaAM v4",
    parts: { encoder: "encoder.int8.onnx", decoder: "decoder.onnx", joiner: "joiner.onnx", tokens: "tokens.txt", dim: 64 },
    files: [
      { name: "encoder.int8.onnx", load: 152688951, size: 240077125, sha256: "fb46dc31e87e4984dae9a2505dceb2cb9bf7b45dc12992dd09425dc0a773ce9d" },
      { name: "decoder.onnx", load: 4260695, size: 4600143, sha256: "af4b2b18119edd8886f7f1707e425fdf6d33b04fecee10694946c097b75073d2" },
      { name: "joiner.onnx", load: 2518417, size: 2712927, sha256: "5dd00da87105cefba92ee239a04d6e1fdb8b22c3e8240223aa435da732828aee" },
      { name: "tokens.txt", load: 4935, size: 9982, sha256: "4af4f59269ff664ea6a55838b12fa0cb5e07bd5e019202b4d38b3fbc9275e923" },
      { name: "LICENSE", load: 655, size: 1061, sha256: "d02ed0afc408cb4ed5eb34b233096ad8c3db8b6751cd9385276a6725dbf92925" },
    ],
  },
  {
    id: "parakeet-v3", name: "Parakeet v3",
    parts: { encoder: "encoder.int8.onnx", decoder: "decoder.int8.onnx", joiner: "joiner.int8.onnx", tokens: "tokens.txt", dim: 80 },
    files: [
      { name: "encoder.int8.onnx", load: 30776642, size: 42455691, sha256: "d3b34b1c10a55f1346d8d7d9ab20e162ecda65dc128c3eb46cc80580d5e126ec" },
      { name: "encoder.int8.weights", load: 418676953, size: 610897920, sha256: "20ae5418d9d0a91e0ebe711d1c308dc01b63995aa7e46da42ab2b4e53106e98f" },
      { name: "decoder.int8.onnx", load: 8938131, size: 11845274, sha256: "0222a86147299d4dee90edf95b6d13827edb42ad8b7c9cf0b2582f030937c0b5" },
      { name: "joiner.int8.onnx", load: 3866795, size: 6355277, sha256: "cbd02f3696e9944970111fb439d9c3fd365a80374565f13f2b9c7007d253fc98" },
      { name: "tokens.txt", load: 40947, size: 93939, sha256: "d58544679ea4bc6ac563d1f545eb7d474bd6cfa467f0a6e2c1dc1c7d37e3c35d" },
    ],
  },
];
