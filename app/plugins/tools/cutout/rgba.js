// A 2D canvas premultiplies translucent colours, rounding even untouched
// pixels. For repair use straight RGBA for both decoding and encoding.
export async function pixels(bytes) {
  const img = await createImageBitmap(new Blob([bytes]),{ premultiplyAlpha:"none", colorSpaceConversion:"none" });
  const canvas = new OffscreenCanvas(1,1);
  const gl = canvas.getContext("webgl2",{ premultipliedAlpha:false });
  try {
    if (!gl) throw new Error("WebGL2 needed for lossless edge colour access");
    const { width,height } = img;
    gl.bindTexture(gl.TEXTURE_2D,gl.createTexture());
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,img);
    gl.bindFramebuffer(gl.FRAMEBUFFER,gl.createFramebuffer());
    gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,
      gl.getParameter(gl.TEXTURE_BINDING_2D),0);
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error("Cannot read straight RGBA");
    const data = new Uint8Array(width*height*4);
    gl.readPixels(0,0,width,height,gl.RGBA,gl.UNSIGNED_BYTE,data);
    if (gl.getError() !== gl.NO_ERROR || gl.isContextLost()) throw new Error("Cannot read straight RGBA");
    return new ImageData(new Uint8ClampedArray(data.buffer),width,height);
  } finally {
    img.close();
    gl?.getExtension("WEBGL_lose_context")?.loseContext();
  }
}

function chunk(tag, data) {
  const out = new Uint8Array(data.length+12), view = new DataView(out.buffer);
  view.setUint32(0,data.length);
  out.set(new TextEncoder().encode(tag),4);
  out.set(data,8);
  let crc = -1;
  for (let i = 4; i < out.length-4; i++) {
    crc ^= out[i];
    for (let k = 0; k < 8; k++) crc = (crc>>>1) ^ ((crc&1) ? 0xedb88320 : 0);
  }
  view.setUint32(out.length-4,~crc);
  return out;
}

export async function encode(rgba,w,h) {
  const header = new Uint8Array(13), view = new DataView(header.buffer);
  view.setUint32(0,w); view.setUint32(4,h);
  header.set([8,6],8);
  const row = w*4, scan = new Uint8Array((1+row)*h);
  for (let y = 0; y < h; y++) scan.set(rgba.subarray(y*row,(y+1)*row), y*(row+1)+1);
  const stream = new Blob([scan]).stream().pipeThrough(new CompressionStream("deflate"));
  const body = new Uint8Array(await new Response(stream).arrayBuffer());
  const png = new Blob([new Uint8Array([137,80,78,71,13,10,26,10]),
    chunk("IHDR",header),chunk("IDAT",body),chunk("IEND",new Uint8Array(0))]);
  return new Uint8Array(await png.arrayBuffer());
}
