import variant from '@jitl/quickjs-wasmfile-release-sync';
// By its path, since the build only recognizes names that end in .wasm.
import wasmModule from '../node_modules/@jitl/quickjs-wasmfile-release-sync/dist/emscripten-module.wasm';
import { newQuickJSWASMModuleFromVariant, newVariant } from 'quickjs-emscripten-core';
import type { Engine } from '../src/shared/js.ts';

let loading: Promise<Engine> | null = null;

/** The same engine as in the browser. Workers may only run WebAssembly that was deployed with them. */
export const loadEngine = (): Promise<Engine> => loading ??= newQuickJSWASMModuleFromVariant(newVariant(variant, { wasmModule })).catch((e: unknown) => { loading = null; throw e; });
export const dropEngine = (): void => { loading = null; };
