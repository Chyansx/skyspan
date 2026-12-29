// 使用同一份入口生成无需本地服务器的 HTML。内嵌样式、数值格网、许可和计算线程。
import { build, normalizePath } from 'vite';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { notices } from './notices.mjs';
import { RELIEF } from '../src/data/elevation.js';

const path = name => fileURLToPath(new URL('../' + name, import.meta.url));
const factory = normalizePath(path('src/core/workers.js'));
let embeddedWorkers = false;
const { output } = await build({
  root: path(''),
  mode: 'portable',
  configFile: false,
  publicDir: false,
  plugins: [{
    name: 'skyspan-inline-workers',
    enforce: 'pre',
    load(id) {
      if (id !== factory) return;
      embeddedWorkers = true;
      return `
        export { default as createElevationWorker } from './elevationWorker.js?worker&inline';
        export { default as createSkyWorker } from '../render/skyWorker.js?worker&inline';
        export { default as createPatchWorker } from '../render/patchWorker.js?worker&inline';
      `;
    }
  }],
  build: {
    target: 'es2022',
    write: false,
    cssCodeSplit: false,
    modulePreload: false,
    rollupOptions: {
      input: path('src/main.js'),
      output: { inlineDynamicImports: true }
    }
  }
});
const js = output.find(file => file.type === 'chunk' && file.isEntry);
const css = output.find(file => file.type === 'asset' && file.fileName.endsWith('.css'));
if (!embeddedWorkers || output.length !== 2 || !js || !css || js.imports.length || js.dynamicImports.length) {
  throw new Error('单文件构建中仍存在独立资源：' + output.map(f => f.fileName));
}

const base64 = name => readFileSync(path(name)).toString('base64');
const html = readFileSync(path('index.html'), 'utf8')
  .replace(/\s*<link rel="manifest"[^>]*>/, '')
  .replace('./icons/icon.svg', 'data:image/svg+xml;base64,' + base64('public/icons/icon.svg'))
  .replace('</head>', () => '<style>' + css.source + '</style>\n</head>')
  .replace('<script type="module" src="/src/main.js"></script>', () => [
    '<script type="application/octet-stream" id="elevation-data">' + base64('public/data/elevation.bin') + '</script>',
    ...Object.entries(RELIEF).map(([id,spec]) =>
      '<script type="application/octet-stream" id="'+id+'-data">' + base64('public/'+spec.file) + '</script>'),
    '<script type="text/plain" id="notices">' + notices().replace(/<\/script/gi, '<\\/script') + '</script>',
    '<script type="module">' + js.code.replace(/<\/script/gi, '<\\/script') + '</script>'
  ].join('\n'));
if (!html.includes('id="elevation-data"') || /<(?:script|link)\b[^>]*(?:src|href)="(?!data:)/i.test(html)) {
  throw new Error('单文件模板缺失数据或依赖外部资源');
}
mkdirSync(path('portable'), { recursive: true });
writeFileSync(path('portable/SkySpan.html'), html);
console.log(`[SkySpan] portable/SkySpan.html · ${(Buffer.byteLength(html)/1024/1024).toFixed(2)} MiB`);
