import type { Engine } from '../shared/js.ts';

let loading: Promise<Engine> | null = null;

/** The JavaScript engine for the computer shop. It is a fair size, so it is fetched only once someone sits down there. */
export function loadEngine(): Promise<Engine> {
  return loading ??= (async () => {
    const [{ newQuickJSWASMModuleFromVariant, newVariant }, { default: variant }, { default: wasmLocation }] = await Promise.all([
      import('quickjs-emscripten-core'), import('@jitl/quickjs-wasmfile-release-sync'), import('@jitl/quickjs-wasmfile-release-sync/wasm?url'),
    ]);
    return newQuickJSWASMModuleFromVariant(newVariant(variant, { wasmLocation }));
  })().catch((e: unknown) => { loading = null; throw e; });
}
/** After a crash inside the engine, the next run gets a new one. */
export const dropEngine = (): void => { loading = null; };
