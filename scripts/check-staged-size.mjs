import { execFileSync } from 'node:child_process';

const LIMIT_BYTES = 20000;

const SKIP = [
  /(^|\/)(pnpm-lock\.yaml|package-lock\.json|yarn\.lock)$/,
  /(^|\/)(dist|dist-electron|release|node_modules)\//,
  /\.(png|jpe?g|gif|webp|ico|icns|woff2?|ttf|otf|eot|pdf|zip|dmg|mp4|webm|map)$/i,
];

function gitSize(spec) {
  try {
    return Number(execFileSync('git', ['cat-file', '-s', spec], { stdio: ['ignore', 'pipe', 'ignore'] }).toString('utf8').trim());
  } catch {
    return null;
  }
}

const files = execFileSync('git', ['diff', '--cached', '--name-only', '--diff-filter=ACMR', '-z'])
  .toString('utf8')
  .split('\0')
  .filter(Boolean);

const oversized = [];
for (const file of files) {
  if (SKIP.some((re) => re.test(file))) continue;
  const size = gitSize(`:${file}`);
  if (size === null || size <= LIMIT_BYTES) continue;
  // 存量超标文件（HEAD 里已经超过上限）不在本次拦截，由维护者另行拆分
  const prev = gitSize(`HEAD:${file}`);
  if (prev !== null && prev > LIMIT_BYTES) continue;
  oversized.push({ file, size });
}

if (oversized.length) {
  console.error('\n提交被拒绝：以下文件超过 20 KB（约 5,000 token）：\n');
  for (const { file, size } of oversized) {
    console.error(`  ${file}  ${(size / 1024).toFixed(1)} KB (${size} 字节，约 ${Math.round(size / 4)} token)`);
  }
  console.error('\n请按功能把它们拆成几个文件后再提交。\n');
  process.exit(1);
}
