// Loaded for npm scripts through the project .npmrc (node-options).
import { register, createRequire, syncBuiltinESMExports } from 'node:module';
import Module from 'node:module';
import childProcess from 'node:child_process';

register(new URL('./esbuild-wasm-loader.mjs', import.meta.url));

// Vite 5 probes Windows mapped drives with `net use` (child_process.exec).
// Piped child processes are denied in this sandbox; answer that probe without spawning.
const originalExec = childProcess.exec;
childProcess.exec = function j36SandboxSafeExec(command, ...rest) {
  if (typeof command === 'string' && command.trim() === 'net use') {
    const callback = rest[rest.length - 1];
    if (typeof callback === 'function') queueMicrotask(() => callback(new Error('net use probe skipped by j36 sandbox fallback')));
    return { on() {}, once() {}, kill() {} };
  }
  return originalExec.call(this, command, ...rest);
};
syncBuiltinESMExports();

const require = createRequire(import.meta.url);
const originalLoad = Module._load;
Module._load = function j36WasmAwareLoad(request, parent, isMain) {
  if (request === 'esbuild') return require('./esbuild-wasm-api.cjs');
  return originalLoad.call(this, request, parent, isMain);
};
