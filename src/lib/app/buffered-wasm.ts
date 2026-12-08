/**
 * Force non-streaming WebAssembly compilation. A plain static file server (and the e2e
 * serve-out) may send PGlite's `.wasm` with a non-`application/wasm` content type, which makes
 * `WebAssembly.{compile,instantiate}Streaming` reject. Reading the ArrayBuffer first ignores
 * the content type and compiles the same bytes. Harmless everywhere; installed before PGlite
 * loads its wasm. (Production hosts already set the right type; this just removes the dependency.)
 */
export function forceBufferedWasm(): void {
  const WA = globalThis.WebAssembly as unknown as {
    __gtmBuffered?: boolean;
    instantiate: (b: BufferSource, i?: object) => Promise<WebAssembly.WebAssemblyInstantiatedSource>;
    compile: (b: BufferSource) => Promise<WebAssembly.Module>;
    instantiateStreaming?: (src: Response | Promise<Response>, i?: object) => Promise<WebAssembly.WebAssemblyInstantiatedSource>;
    compileStreaming?: (src: Response | Promise<Response>) => Promise<WebAssembly.Module>;
  };
  if (!WA || WA.__gtmBuffered) return;
  WA.__gtmBuffered = true;
  WA.instantiateStreaming = async (src, imports) => {
    const resp = await src;
    return WA.instantiate(await resp.arrayBuffer(), imports);
  };
  WA.compileStreaming = async (src) => {
    const resp = await src;
    return WA.compile(await resp.arrayBuffer());
  };
}
