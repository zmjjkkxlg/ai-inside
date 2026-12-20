// 开发模式：起 Vite 开发服务器 + 构建主进程 + 启动 Electron
import { createServer } from 'vite';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);

const server = await createServer({ configFile: path.join(root, 'vite.config.ts') });
await server.listen();
const url = server.resolvedUrls?.local?.[0] ?? 'http://127.0.0.1:5173/';

await new Promise((resolve, reject) => {
  const p = spawn(process.execPath, [path.join(root, 'scripts/build-main.mjs')], { stdio: 'inherit' });
  p.on('exit', (c) => (c === 0 ? resolve() : reject(new Error('build-main failed'))));
});

const electronBin = require('electron');
const child = spawn(electronBin, [root], { stdio: 'inherit', env: { ...process.env, VITE_DEV_SERVER_URL: url } });
child.on('exit', async () => {
  await server.close();
  process.exit(0);
});
