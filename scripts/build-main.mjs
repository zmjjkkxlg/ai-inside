// 用 esbuild 打包主进程与 preload（依赖全部打进 bundle，打包后的 .app 不需要 node_modules）
import { build, context } from 'esbuild';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const watch = process.argv.includes('--watch');

const common = {
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'cjs',
  sourcemap: true,
  external: ['electron'],
  logLevel: 'info',
};

const entries = [
  { entryPoints: [path.join(root, 'src/main/main.ts')], outfile: path.join(root, 'dist-electron/main.cjs') },
  { entryPoints: [path.join(root, 'src/main/preload.ts')], outfile: path.join(root, 'dist-electron/preload.cjs') },
];

if (watch) {
  for (const e of entries) {
    const ctx = await context({ ...common, ...e });
    await ctx.watch();
  }
} else {
  await Promise.all(entries.map((e) => build({ ...common, ...e })));
}
