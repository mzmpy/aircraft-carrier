'use strict';
// DSH sandbox fallback: native esbuild needs piped child_process.spawn, which is
// denied on this Windows host. This adapter exposes the same JS API using the
// in-process esbuild-wasm build (worker:false) plus a Node filesystem plugin.
const fs = require('node:fs');
const path = require('node:path');
const { builtinModules } = require('node:module');

if (typeof globalThis.self === 'undefined') globalThis.self = globalThis;
if (typeof globalThis.location === 'undefined') globalThis.location = { href: 'file:///' };

const browser = require('esbuild-wasm/lib/browser.js');
const wasmPath = require.resolve('esbuild-wasm/esbuild.wasm');
let readyPromise = null;

function ready() {
  if (!readyPromise) {
    const wasmModule = new WebAssembly.Module(fs.readFileSync(wasmPath));
    readyPromise = browser.initialize({ wasmModule, worker: false });
  }
  return readyPromise;
}

const LOADERS = {
  '.ts': 'ts', '.mts': 'ts', '.cts': 'ts',
  '.tsx': 'tsx', '.js': 'js', '.mjs': 'js', '.cjs': 'js', '.jsx': 'jsx',
  '.json': 'json', '.css': 'css', '.txt': 'text', '.wasm': 'binary',
};

// esbuild-wasm's JS/WASM filesystem is POSIX-flavoured. On Windows we expose real
// drive paths in the virtual form /C:/... to the service and translate at the
// plugin boundary; on POSIX this is an identity transform.
function toWasmPath(p) {
  const abs = path.resolve(p).split(path.sep).join('/');
  return abs.startsWith('/') ? abs : '/' + abs;
}
function fromWasmPath(p) {
  if (process.platform === 'win32' && /^\/[A-Za-z]:\//.test(p)) return p.slice(1).split('/').join(path.sep);
  return p;
}

function isFile(p) {
  try { return fs.statSync(p).isFile(); } catch { return false; }
}
function isDir(p) {
  try { return fs.statSync(p).isDirectory(); } catch { return false; }
}

function resolvePath(base) {
  if (isFile(base)) return base;
  const names = ['.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs', '.json', '.css'];
  for (const ext of names) if (isFile(base + ext)) return base + ext;
  if (/\.(mjs|cjs|js)$/.test(base)) {
    const stem = base.replace(/\.(mjs|cjs|js)$/, '');
    for (const ext of ['.ts', '.tsx', '.mts', '.cts']) if (isFile(stem + ext)) return stem + ext;
  }
  if (isDir(base)) {
    for (const name of names) {
      const index = path.join(base, 'index' + name);
      if (isFile(index)) return index;
    }
  }
  return null;
}

function nodeFsPlugin() {
  return {
    name: 'j36-wasm-node-fs',
    setup(build) {
      build.onResolve({ filter: /.*/ }, (args) => {
        if (process.env.J36_ESBUILD_DEBUG) process.stderr.write('[j36-esbuild] ' + JSON.stringify({ path: args.path, importer: args.importer, resolveDir: args.resolveDir, namespace: args.namespace, kind: args.kind }) + '\n');
        if (args.pluginData && args.pluginData.__j36fs) return null;
        const bare = !args.path.startsWith('.') && !args.path.startsWith('/');
        if (bare) {
          const bareId = args.path.startsWith('node:') ? args.path.slice(5) : args.path;
          if (args.path.startsWith('node:') || builtinModules.includes(bareId)) return { path: args.path, external: true };
          try {
            const realResolveDir = fromWasmPath(args.resolveDir || toWasmPath(process.cwd()));
            const from = path.join(realResolveDir, '__j36_resolve__.js');
            return { path: require.resolve(args.path, { paths: [path.dirname(from)] }), namespace: 'j36-fs' };
          } catch {
            return null;
          }
        }
        let base;
        if (args.path.startsWith('/')) base = fromWasmPath(args.path);
        else base = path.resolve(fromWasmPath(args.resolveDir || toWasmPath(process.cwd())), args.path);
        const resolved = resolvePath(base);
        if (!resolved) return { errors: [{ text: 'Could not resolve "' + args.path + '" from "' + args.importer + '"' }] };
        return { path: resolved, namespace: 'j36-fs' };
      });
      build.onLoad({ filter: /.*/, namespace: 'j36-fs' }, (args) => {
        const realFile = fromWasmPath(args.path);
        const ext = path.extname(realFile).toLowerCase();
        return {
          contents: fs.readFileSync(realFile),
          loader: LOADERS[ext] || 'text',
          resolveDir: toWasmPath(path.dirname(realFile)),
        };
      });
    },
  };
}

/** Vite's esbuild plugins speak native paths; the WASM service speaks POSIX-ish ones. */
function nativePluginArgs(args) {
  return {
    ...args,
    path: fromWasmPath(args.path),
    importer: args.importer ? fromWasmPath(args.importer) : args.importer,
    resolveDir: args.resolveDir ? fromWasmPath(args.resolveDir) : args.resolveDir,
  };
}

function normalizePluginResolveResult(result, args) {
  if (!result) return result;
  if (Array.isArray(result)) return result.map((item) => normalizePluginResolveResult(item, args));
  const out = { ...result };
  if (!out.external && typeof out.path === 'string') {
    if (!out.namespace || out.namespace === 'file') {
      let p = fromWasmPath(out.path);
      if (!path.isAbsolute(p) && args.resolveDir) p = path.resolve(args.resolveDir, p);
      out.path = p;
      out.namespace = 'j36-fs';
    } else if (out.namespace === 'j36-fs') {
      out.path = fromWasmPath(out.path);
    }
  }
  return out;
}

function normalizePluginLoadResult(result, nativePath, fsNamespace) {
  if (!result) return result;
  if (Array.isArray(result)) return result.map((item) => normalizePluginLoadResult(item, nativePath, fsNamespace));
  const out = { ...result };
  if (out.contents !== undefined) {
    if (!out.loader) out.loader = LOADERS[path.extname(nativePath).toLowerCase()] || 'text';
    if (out.resolveDir) out.resolveDir = toWasmPath(fromWasmPath(out.resolveDir));
    else if (fsNamespace) out.resolveDir = toWasmPath(path.dirname(nativePath));
  }
  return out;
}

function wrapUserPlugin(plugin) {
  return {
    name: plugin.name,
    setup(rawBuild) {
      const wrapped = Object.create(rawBuild);
      wrapped.onResolve = (options, callback) => rawBuild.onResolve(options, async (args) => {
        const nativeArgs = nativePluginArgs(args);
        return normalizePluginResolveResult(await callback(nativeArgs), nativeArgs);
      });
      wrapped.onLoad = (options, callback) => {
        if (!options.namespace || options.namespace === 'file') {
          return rawBuild.onLoad({ ...options, namespace: 'j36-fs' }, async (args) => {
            const nativePath = fromWasmPath(args.path);
            return normalizePluginLoadResult(await callback({ ...args, path: nativePath }), nativePath, true);
          });
        }
        return rawBuild.onLoad(options, async (args) => normalizePluginLoadResult(await callback(args), args.path, false));
      };
      wrapped.onStart = (callback) => rawBuild.onStart(callback);
      wrapped.onEnd = (callback) => rawBuild.onEnd(callback);
      wrapped.onDispose = (callback) => rawBuild.onDispose(callback);
      return plugin.setup.call(plugin, wrapped);
    },
  };
}

function normalizeEntryPoints(entryPoints, absWorkingDir) {
  const fix = (p) => {
    // Entries may be bare package ids (Vite's optimized-dep flat ids); leave those for plugins.
    if (!path.isAbsolute(p) && !p.startsWith('.')) return p;
    return toWasmPath(path.isAbsolute(p) ? p : path.resolve(absWorkingDir, p));
  };
  if (!entryPoints && entryPoints !== '') return entryPoints;
  if (typeof entryPoints === 'string') return [fix(entryPoints)];
  if (Array.isArray(entryPoints)) return entryPoints.map(fix);
  const mapped = {};
  for (const [name, p] of Object.entries(entryPoints)) mapped[name] = fix(p);
  return mapped;
}

function withFs(options) {
  const absReal = (options && options.absWorkingDir) || process.cwd();
  const normalized = {
    ...options,
    // The browser WASM build cannot write files itself; we do it after the build.
    write: false,
    absWorkingDir: toWasmPath(absReal),
    plugins: [...((options && options.plugins) || []).map(wrapUserPlugin), nodeFsPlugin()],
  };
  if (options && options.entryPoints) normalized.entryPoints = normalizeEntryPoints(options.entryPoints, absReal);
  if (options && options.outdir) normalized.outdir = toWasmPath(path.resolve(absReal, options.outdir));
  if (options && options.outfile) normalized.outfile = toWasmPath(path.resolve(absReal, options.outfile));
  if (options && options.stdin && options.stdin.resolveDir) {
    normalized.stdin = { ...options.stdin, resolveDir: toWasmPath(options.stdin.resolveDir) };
  }
  if (options && Array.isArray(options.nodePaths)) normalized.nodePaths = options.nodePaths.map(toWasmPath);
  return normalized;
}

function finalizeBuildResult(result, options) {
  if (!result || !result.outputFiles) return result;
  const writeOutputs = !options || options.write !== false;
  for (const file of result.outputFiles) {
    if (typeof file.path === 'string' && /^\/[A-Za-z]:\//.test(file.path)) file.path = fromWasmPath(file.path);
    if (writeOutputs) {
      fs.mkdirSync(path.dirname(file.path), { recursive: true });
      fs.writeFileSync(file.path, file.contents);
    }
  }
  return result;
}

async function build(options) {
  await ready();
  const result = await browser.build(withFs(options));
  return finalizeBuildResult(result, options);
}

async function context(options) {
  await ready();
  const inner = await browser.context(withFs(options));
  const wrapped = {};
  for (const key of Object.keys(inner)) {
    wrapped[key] = typeof inner[key] === 'function' ? inner[key].bind(inner) : inner[key];
  }
  wrapped.rebuild = async () => finalizeBuildResult(await inner.rebuild(), options);
  return wrapped;
}

async function transform(input, options) {
  await ready();
  return browser.transform(input, options);
}

async function formatMessages(messages, options) {
  await ready();
  return browser.formatMessages(messages, options);
}

async function analyzeMetafile(metafile, options) {
  await ready();
  return browser.analyzeMetafile(metafile, options);
}

async function stop() {
  await ready();
  return browser.stop();
}

const api = {
  version: '0.21.5',
  initialize: () => ready(),
  transform,
  build,
  context,
  formatMessages,
  analyzeMetafile,
  stop,
  transformSync() { throw new Error('esbuild-wasm fallback: transformSync is not available; use transform()'); },
  buildSync() { throw new Error('esbuild-wasm fallback: buildSync is not available; use build()'); },
  formatMessagesSync() { throw new Error('esbuild-wasm fallback: formatMessagesSync is not available'); },
  analyzeMetafileSync() { throw new Error('esbuild-wasm fallback: analyzeMetafileSync is not available'); },
};
module.exports = api;
