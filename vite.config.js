import { defineConfig } from 'vite';
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { notices } from './scripts/notices.mjs';

// 站点使用相对路径，可以放在根目录或任一子目录。按产物实际内容生成版本与完整性清单。
export function writeServiceWorker(directory) {
  const swPath = path.join(directory, 'sw.js');
  const template = fs.readFileSync(swPath, 'utf8');
  const files = fs.readdirSync(directory, { recursive: true })
    .map(name => name.replaceAll('\\', '/'))
    .filter(name => name !== 'sw.js' && /\.(?:html|webmanifest|svg|css|js|bin|png|ico|txt)$/.test(name))
    .sort();
  const entries = files.map(name => {
    const data = fs.readFileSync(path.join(directory, name));
    const digest = createHash('sha256').update(data).digest('base64');
    return ['./' + name, 'sha256-' + digest];
  });
  if (!files.includes('index.html') || !files.includes('data/elevation.bin')) throw new Error('站点产物不完整');
  const manifest = JSON.stringify(entries);
  const version = createHash('sha256').update(template).update(manifest).digest('hex').slice(0, 16);
  const sw = template.replace('__BUILD_HASH__', version).replace("['__PRECACHE_LIST__']", manifest);
  fs.writeFileSync(swPath, sw);
  console.log(`[SkySpan] 离线版本 ${version}，共 ${files.length} 项`);
}

export default defineConfig({
  base: './',
  plugins: [{
    name: 'skyspan-offline',
    apply: 'build',
    writeBundle({ dir }) {
      fs.writeFileSync(path.join(dir, 'NOTICE.txt'), notices());
      writeServiceWorker(dir);
    }
  }],
  build: {
    target: 'es2022',
    outDir: 'dist',
    chunkSizeWarningLimit: 4000,
    rollupOptions: {
      output: { manualChunks: { three: ['three'] } }
    }
  },
  server: { port: 5173, host: true }
});
