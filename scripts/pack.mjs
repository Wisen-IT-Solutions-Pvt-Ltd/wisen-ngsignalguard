// Packs the built library into release/wisen-ngsignalguard-<version>.tgz (never publishes).
import { execSync } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';

if (!existsSync('dist/wisen-ngsignalguard/package.json')) {
  console.error('Run `npm run build` first.');
  process.exit(1);
}
mkdirSync('release', { recursive: true });
execSync('npm pack ./dist/wisen-ngsignalguard --pack-destination release', { stdio: 'inherit' });
