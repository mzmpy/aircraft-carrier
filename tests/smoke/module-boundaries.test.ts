import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, normalize, posix, relative, resolve } from 'node:path';
import * as ts from 'typescript';
import { describe, expect, it } from 'vitest';

const ROOT = process.cwd();
const SRC = resolve(ROOT, 'src');

type Layer = 'shared' | 'sim' | 'model' | 'environment' | 'app' | 'ui' | 'main';
interface ImportRef { specifier: string; typeOnly: boolean; line: number }

function toPosix(rel: string): string {
  return rel.split('\\').join('/');
}

function layerOf(fileRel: string): Layer | null {
  const rel = toPosix(fileRel);
  if (rel === 'src/main.tsx') return 'main';
  for (const layer of ['shared', 'sim', 'model', 'environment', 'app', 'ui'] as const) {
    if (rel.startsWith('src/' + layer + '/')) return layer;
  }
  return null;
}

function walk(dir: string): string[] {
  if (!existsSync(dir)) return [];
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name === '.git') continue;
    const full = join(dir, name);
    if (statSync(full).isDirectory()) out.push(...walk(full));
    else if (/\.(ts|tsx)$/.test(name) && !name.endsWith('.d.ts')) out.push(full);
  }
  return out;
}

function isTypeOnlyImport(node: ts.ImportDeclaration): boolean {
  const clause = node.importClause;
  if (!clause) return false;
  if (clause.isTypeOnly) return true;
  if (clause.name) return false;
  const bindings = clause.namedBindings;
  if (bindings && ts.isNamedImports(bindings)) {
    return bindings.elements.length > 0 && bindings.elements.every((e) => e.isTypeOnly);
  }
  return false;
}

function isTypeOnlyExport(node: ts.ExportDeclaration): boolean {
  if (node.isTypeOnly) return true;
  const clause = node.exportClause;
  if (clause && ts.isNamedExports(clause)) {
    return clause.elements.length > 0 && clause.elements.every((e) => e.isTypeOnly);
  }
  return false;
}

function collectImports(sourceText: string, fileName: string): ImportRef[] {
  const sf = ts.createSourceFile(fileName, sourceText, ts.ScriptTarget.Latest, true);
  const refs: ImportRef[] = [];
  const add = (node: ts.Node, literal: ts.StringLiteralLike, typeOnly: boolean): void => {
    const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
    refs.push({ specifier: literal.text, typeOnly, line });
  };
  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node) && ts.isStringLiteralLike(node.moduleSpecifier)) {
      add(node, node.moduleSpecifier, isTypeOnlyImport(node));
    } else if (ts.isExportDeclaration(node) && node.moduleSpecifier && ts.isStringLiteralLike(node.moduleSpecifier)) {
      add(node, node.moduleSpecifier, isTypeOnlyExport(node));
    } else if (ts.isImportEqualsDeclaration(node) && ts.isExternalModuleReference(node.moduleReference) && ts.isStringLiteralLike(node.moduleReference.expression)) {
      add(node, node.moduleReference.expression, node.isTypeOnly);
    } else if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
      const arg = node.arguments[0];
      if (arg && ts.isStringLiteralLike(arg)) add(node, arg, false);
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return refs;
}

function resolveRelativeTarget(fromRel: string, specifier: string): string {
  const clean = specifier.split('?')[0].split('#')[0];
  const base = posix.normalize(posix.join(posix.dirname(fromRel), clean));
  const candidates = [
    base, base + '.ts', base + '.tsx', base + '.d.ts', base + '.css', base + '.json',
    base + '/index.ts', base + '/index.tsx',
  ];
  for (const candidate of candidates) {
    try {
      if (statSync(resolve(ROOT, candidate)).isFile()) return candidate;
    } catch {
      // Candidate does not exist; keep checking the remaining extensions.
    }
  }
  // Extensionless directory imports resolve to index.ts even before that lane exists.
  return posix.extname(base) ? base : base + '/index.ts';
}

function isReactExternal(specifier: string): boolean {
  return specifier === 'react' || specifier.startsWith('react/') || specifier === 'react-dom' || specifier.startsWith('react-dom/');
}

function isThreeExternal(specifier: string): boolean {
  return specifier === 'three' || specifier.startsWith('three/');
}

/** Return null when allowed, or a concise reason when the import crosses a lane boundary. */
export function evaluateImport(fromRel: string, ref: ImportRef): string | null {
  const layer = layerOf(fromRel);
  if (!layer) return 'unclassified source file outside the frozen src directory contract';
  const spec = ref.specifier;
  const cleanSpec = spec.split('?')[0].split('#')[0];
  const relativeImport = spec.startsWith('./') || spec.startsWith('../');
  if (!relativeImport) {
    if (layer === 'shared') {
      if (spec === 'three' && ref.typeOnly) return null;
      return 'src/shared may only import types from three (import type), never runtime packages or other layers';
    }
    if (layer === 'sim') return 'src/sim must stay renderer-free and may not import external packages';
    if (layer === 'model' || layer === 'environment') {
      return isThreeExternal(spec) ? null : (layer + ' may import only three and its own/shared relative modules');
    }
    if (layer === 'ui') {
      if (isReactExternal(spec)) return null;
      if (cleanSpec.endsWith('.css')) return null;
      return 'src/ui may import React, shared/app-store-controller types, own modules and CSS only';
    }
    if (layer === 'app') {
      if (isReactExternal(spec) || isThreeExternal(spec)) return null;
      if (cleanSpec.endsWith('.css')) return null;
      return 'src/app may import React, three, own/shared/ui modules, CSS and public lane barrels only';
    }
    if (layer === 'main') {
      if (isReactExternal(spec)) return null;
      if (cleanSpec.endsWith('.css')) return null;
      return 'src/main.tsx may import React, CSS and app/ui/shared entry modules only';
    }
    return 'unclassified layer';
  }
  const target = resolveRelativeTarget(fromRel, ref.specifier);
  const base = posix.basename(fromRel);
  const importsCss = target.endsWith('.css');
  if (layer === 'shared') {
    return target.startsWith('src/shared/') ? null : 'src/shared may reference only src/shared modules';
  }
  if (layer === 'sim') {
    return (target.startsWith('src/sim/') || target.startsWith('src/shared/')) ? null : 'src/sim may reference only its own modules and src/shared';
  }
  if (layer === 'model') {
    return (target.startsWith('src/model/') || target.startsWith('src/shared/')) ? null : 'src/model may reference only its own modules and src/shared';
  }
  if (layer === 'environment') {
    return (target.startsWith('src/environment/') || target.startsWith('src/shared/')) ? null : 'src/environment may reference only its own modules and src/shared';
  }
  if (layer === 'ui') {
    if (importsCss) return null;
    if (target.startsWith('src/ui/') || target.startsWith('src/shared/')) return null;
    if (target === 'src/app/store.ts' || target === 'src/app/controller.ts') return null;
    return 'src/ui may not reach into sim/model/environment or other app modules (' + target + ')';
  }
  if (layer === 'app') {
    if (importsCss) return null;
    if (target.startsWith('src/app/') || target.startsWith('src/shared/') || target.startsWith('src/ui/')) return null;
    const integrationFile = base === 'orchestrator.ts' || base === 'bootstrap.ts';
    if (integrationFile && (target === 'src/sim/index.ts' || target === 'src/model/index.ts' || target === 'src/environment/index.ts')) return null;
    if (target.startsWith('src/sim/') || target.startsWith('src/model/') || target.startsWith('src/environment/')) {
      return 'src/app may use lane barrels only, only from orchestrator.ts/bootstrap.ts (' + target + ')';
    }
    return 'src/app import is outside its whitelist (' + target + ')';
  }
  if (layer === 'main') {
    if (importsCss) return null;
    if (target.startsWith('src/app/') || target.startsWith('src/ui/') || target.startsWith('src/shared/') || target.startsWith('src/styles/')) return null;
    return 'src/main.tsx may only compose app/ui/shared entry modules (' + target + ')';
  }
  return 'unclassified layer';
}

function formatViolation(fileRel: string, ref: ImportRef, reason: string): string {
  return fileRel + ':' + ref.line + " imports '" + ref.specifier + "' -> " + reason;
}

describe('shared module boundaries (architecture section 1.2)', () => {
  it('scans every src TypeScript file and rejects forbidden lane imports', () => {
    const files = walk(SRC);
    expect(files.some((f) => toPosix(relative(ROOT, f)) === 'src/shared/contracts.ts')).toBe(true);
    const violations: string[] = [];
    for (const file of files) {
      const rel = toPosix(relative(ROOT, file));
      if (layerOf(rel) === null) { violations.push(rel + ': source file outside the frozen lane directory contract'); continue; }
      const refs = collectImports(readFileSync(file, 'utf8'), file);
      for (const ref of refs) {
        const reason = evaluateImport(rel, ref);
        if (reason) violations.push(formatViolation(rel, ref, reason));
      }
    }
    expect(violations, violations.join('\n')).toEqual([]);
  });

  it('distinguishes type-only three imports from runtime three imports', () => {
    const typeRef = collectImports("import type * as THREE from 'three';", 'x.ts');
    expect(typeRef).toEqual([{ specifier: 'three', typeOnly: true, line: 1 }]);
    expect(evaluateImport('src/shared/x.ts', typeRef[0])).toBeNull();
    const runtimeRef = collectImports("import { Vector3 } from 'three';", 'x.ts');
    expect(runtimeRef[0].typeOnly).toBe(false);
    expect(evaluateImport('src/shared/x.ts', runtimeRef[0])).toContain('only import types from three');
  });

  it('guards UI from sim/model/environment and app from deep sim paths', () => {
    const ui = collectImports("import { createSimEngine } from '../sim';", 'x.ts');
    expect(evaluateImport('src/ui/AppShell.tsx', { ...ui[0], specifier: '../sim' })).not.toBeNull();
    const deep = collectImports("import { SimEngine } from '../sim/SimEngine';", 'x.ts')[0];
    expect(evaluateImport('src/app/orchestrator.ts', deep)).not.toBeNull();
    const barrel = { ...deep, specifier: '../sim' };
    expect(evaluateImport('src/app/orchestrator.ts', barrel)).toBeNull();
    expect(evaluateImport('src/app/store.ts', barrel)).not.toBeNull();
    const uiStore = { ...ui[0], specifier: '../app/store.ts' };
    expect(evaluateImport('src/ui/AppShell.tsx', uiStore)).toBeNull();
  });
});
