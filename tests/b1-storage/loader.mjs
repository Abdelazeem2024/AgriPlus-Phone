// Node loader: bare packages (Capacitor/clsx/…) -> local stubs; extensionless
// relative imports -> .ts. Lets the real storage.ts/capacitorDb.ts run under
// Node's type stripping with no node_modules. Usage:
//   node --import ./tests/b1-storage/register.mjs tests/b1-storage/run.mjs [case]
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const stubUrl = new URL('./stubs.mjs', import.meta.url).href;

export async function resolve(specifier, context, nextResolve) {
  if (!specifier.startsWith('.') && !specifier.startsWith('/') && !specifier.startsWith('node:')
    && !specifier.startsWith('file:')) {
    return { url: stubUrl, shortCircuit: true };
  }
  if (specifier.startsWith('.') && context.parentURL) {
    const parentDir = path.dirname(fileURLToPath(context.parentURL));
    const base = path.resolve(parentDir, specifier);
    for (const cand of [base, base + '.ts', base + '.tsx', base + '.mjs', base + '.js',
      path.join(base, 'index.ts'), path.join(base, 'index.tsx')]) {
      if (existsSync(cand) && /\.(ts|tsx|mjs|js)$/.test(cand)) {
        return { url: pathToFileURL(cand).href, shortCircuit: true };
      }
    }
  }
  return nextResolve(specifier, context);
}
