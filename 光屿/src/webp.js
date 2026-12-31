// Offline libwebp fallback for macOS WebKit. Load vendor/webp-codec.js first.
globalThis.encodeWebP = (() => {
  let compiled;
  function codec() {
    if (!compiled) {
      const source = atob(guangyuWebPBinary);
      const bytes = new Uint8Array(source.length);
      for (let i = 0; i < bytes.length; i++) bytes[i] = source.charCodeAt(i);
      compiled = WebAssembly.compile(bytes);
    }
    return compiled;
  }

  return async function encodeWebP(canvas, quality = 0.93) {
    const { width, height } = canvas;
    if (!width || !height || width > 16383 || height > 16383 || width * height > 24000000)
      throw new Error('图像尺寸超出 WebP 编码范围');
    const q = Math.max(0, Math.min(100, Math.round(100 * quality)));
    if (!Number.isFinite(q)) throw new Error('无效的 WebP 质量');
    const { data } = canvas.getContext('2d').getImageData(0, 0, width, height);
    // Only the compiled code is reused. Each export has isolated, reclaimable memory.
    let memory;
    function resize(requested) {
      const size = memory.buffer.byteLength;
      const need = requested >>> 0;
      if (need <= size) return 1;
      for (const target of [Math.max(need, size * 1.25), need]) {
        try {
          memory.grow(Math.ceil((target - size) / 65536));
          return 1;
        } catch { /* Retry without headroom on low-memory systems. */ }
      }
      return 0;
    }
    const abort = () => { throw new Error('WebP 编码器出错，请尝试减小导出尺寸'); };
    // Minified Emscripten ABI specific to the bundled codec. Synchronous RGBA
    // encoding has no timer/event-loop dependencies and needs no host I/O.
    const instance = await WebAssembly.instantiate(await codec(), {
      a: { a: () => 0, b: resize, c: abort, d: () => {}, e: abort }
    });
    const { f, g: init, h: encode, k: malloc } = instance.exports;
    memory = f;
    init();
    const sizeAt = malloc(4);
    const pixels = malloc(data.length);
    if (!pixels || !sizeAt) abort();
    new Uint8Array(memory.buffer, pixels, data.length).set(data);
    const ptr = encode(pixels, width, height, q, 0, sizeAt);
    const count = new DataView(memory.buffer).getUint32(sizeAt, true);
    if (!ptr || count < 12 || ptr + count > memory.buffer.byteLength) abort();
    return new Blob([new Uint8Array(memory.buffer, ptr, count)], { type: 'image/webp' });
  };
})();
