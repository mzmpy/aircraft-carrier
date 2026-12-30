const WRAPPER_URL = new URL('./esbuild-wasm-esm.mjs', import.meta.url).href;
export async function resolve(specifier, context, nextResolve) {
  if (specifier === 'esbuild') return { url: WRAPPER_URL, shortCircuit: true };
  return nextResolve(specifier, context);
}
