import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, relative, sep } from 'node:path';

/**
 * @huggingface/transformers imports bare specifiers like `onnxruntime-web/webgpu` that its
 * own browser build expects a bundler to resolve. Our Playwright test harness page is a
 * plain `<script type="module">` with no bundler, so it needs an explicit import map — but
 * pnpm nests those packages several levels deep (inside
 * `.pnpm/@huggingface+transformers@.../node_modules/`), and the exact path shifts whenever
 * the dependency versions change. Rather than hardcoding a version-specific path, resolve it
 * for real via Node's own module resolution, so a `pnpm update` can't silently break the
 * browser test suite.
 */
function resolvePackageDir(specifier, fromDir) {
  const req = createRequire(join(fromDir, 'package.json'));
  // Resolve the package's main entry (not `${specifier}/package.json`, which fails for
  // packages whose `exports` map doesn't explicitly expose package.json) then walk up to
  // the directory whose package.json actually declares this package's name.
  let dir = dirname(req.resolve(specifier));
  for (;;) {
    const pkgJsonPath = join(dir, 'package.json');
    if (existsSync(pkgJsonPath)) {
      const pkg = JSON.parse(readFileSync(pkgJsonPath, 'utf8'));
      if (pkg.name === specifier) return dir;
    }
    const parent = dirname(dir);
    if (parent === dir) throw new Error(`Could not locate package root for "${specifier}"`);
    dir = parent;
  }
}

function readExportTarget(pkgDir, subpath) {
  const pkg = JSON.parse(readFileSync(join(pkgDir, 'package.json'), 'utf8'));
  // A package with only a main entry point (no subpaths) may write its conditions directly
  // as the `exports` value, skipping the `"."` wrapper — handle both shapes.
  const hasSubpathKeys = Object.keys(pkg.exports ?? {}).some((key) => key.startsWith('.'));
  let node = subpath === '.' && !hasSubpathKeys ? pkg.exports : pkg.exports?.[subpath];
  while (node && typeof node === 'object') {
    node = node.import ?? node.default ?? Object.values(node)[0];
  }
  return node;
}

function toUrlPath(root, absoluteDir, relativeTarget) {
  return `/${relative(root, join(absoluteDir, relativeTarget)).split(sep).join('/')}`;
}

export function buildImportMap(root) {
  const transformersDir = resolvePackageDir('@huggingface/transformers', root);
  const onnxWebDir = resolvePackageDir('onnxruntime-web', transformersDir);
  const onnxCommonDir = resolvePackageDir('onnxruntime-common', transformersDir);

  return {
    imports: {
      '@huggingface/transformers': toUrlPath(
        root,
        transformersDir,
        readExportTarget(transformersDir, '.'),
      ),
      'onnxruntime-web/webgpu': toUrlPath(
        root,
        onnxWebDir,
        readExportTarget(onnxWebDir, './webgpu'),
      ),
      'onnxruntime-web': toUrlPath(root, onnxWebDir, readExportTarget(onnxWebDir, '.')),
      'onnxruntime-common': toUrlPath(root, onnxCommonDir, readExportTarget(onnxCommonDir, '.')),
    },
  };
}
