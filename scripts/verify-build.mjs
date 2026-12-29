// 在两种发布产物都生成后运行。结构检查不代替浏览器实际断网测试。
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { notices } from './notices.mjs';
import { RELIEF, decodeHeightGrid } from '../src/data/elevation.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const read = path => readFileSync(root + path);
const digest = (bytes, encoding = 'hex') => createHash('sha256').update(bytes).digest(encoding);
const excluded = new Set(['.git', 'node_modules', 'dist', 'portable', 'tests/e2e/out']);

function files(prefix, skip = new Set(), sub = '') {
  const paths = [];
  for (const entry of readdirSync(root + prefix + sub, { withFileTypes: true })) {
    const name = sub + entry.name;
    if (skip.has(name)) continue;
    if (entry.isDirectory()) paths.push(...files(prefix, skip, name + '/'));
    else if (entry.isFile()) paths.push(name);
  }
  return paths.sort();
}

// 按扩展名检查独立文件。唯一的应用图标与六份数值格网分别核对，避免新增纹理或模型随包分发。
const media = /\.(?:svgz?|avif|jpe?g|jfif|png|gif|bmp|ico|tiff?|webp|heic|psd|exr|hdr|dds|ktx2?|basis|obj|stl|ply|gltf|glb|fbx|dae|3ds|usdz?|blend|ttf|otf|woff2?|eot|mp[34]|m4[av]|ogg|flac|wav|aac|webm|mov|bin|img|jp2|cub)$/i;
const sourceFiles = files('', excluded);
const site = files('dist/');
const allowed = ['data/elevation.bin', 'icons/icon.svg', ...Object.values(RELIEF).map(s => s.file)].sort();
assert.deepEqual(sourceFiles.filter(f => media.test(f)), allowed.map(f => 'public/' + f), '源码中的素材或数据文件有变化');
assert.deepEqual(site.filter(f => media.test(f)), allowed, '站点中的素材或数据文件有变化');
for (const file of allowed) assert.ok(read('public/' + file).equals(read('dist/' + file)), file + ' 内容变化');

const sw = read('dist/sw.js').toString();
const version = sw.match(/const VERSION = '([a-f0-9]{16})'/)?.[1];
const list = sw.match(/const FILES = (\[.*\]);/)?.[1];
assert.ok(version && list, '未生成离线清单');
const entries = JSON.parse(list);
// .nojekyll 是 Pages 部署标记，浏览器不请求它。sw.js 由浏览器的更新机制管理。
const expected = site.filter(f => !['sw.js', '.nojekyll'].includes(f));
assert.deepEqual(entries.map(([url]) => url), expected.map(f => './' + f), '站点与预缓存清单不一致');
const manifest = new Map(entries);
let bytes = 0, gzipBytes = 0;
const artifacts = site.map(file => {
  const data = read('dist/' + file);
  const integrity = manifest.get('./' + file);
  if (manifest.has('./' + file)) assert.equal(integrity, 'sha256-' + digest(data, 'base64'), file + ' 摘要错误');
  const gzip = gzipSync(data, { level: 9 }).length;
  bytes += data.length;
  gzipBytes += gzip;
  return { file, bytes: data.length, gzipBytes: gzip, sha256: digest(data) };
});

const portable = read('portable/SkySpan.html');
const html = portable.toString();
for (const [, url] of html.matchAll(/<(?:script|link)\b[^>]*\b(?:src|href)\s*=\s*["']?([^"'\s>]+)/gi)) {
  assert.ok(url.startsWith('data:'), '单文件引用独立资源 ' + url.slice(0, 120));
}
const grid = read('public/data/elevation.bin');
const embedded = html.match(/id="elevation-data">([A-Za-z0-9+/=]+)<\/script>/)?.[1];
assert.ok(embedded && Buffer.from(embedded, 'base64').equals(grid), '内嵌格网与源文件不同');
const relief = {};
for (const [id,spec] of Object.entries(RELIEF)) {
  const raw = read('public/'+spec.file);
  const data = html.match(new RegExp('id="'+id+'-data">([A-Za-z0-9+/=]+)</script>'))?.[1];
  assert.ok(data && Buffer.from(data,'base64').equals(raw), id + ' 高程数据未正确内嵌');
  const heights = await decodeHeightGrid(raw,id);
  const globalSamples = spec.w*spec.h;
  relief[id] = {
    bytes:raw.length, samples:heights.length, globalSamples, regionalSamples:heights.length-globalSamples,
    regions:spec.detail.sites.length, sha256:digest(raw)
  };
}
assert.ok(html.includes('data:image/svg+xml;base64,' + read('public/icons/icon.svg').toString('base64')), '缺少应用图标');
const notice = notices();
assert.equal(read('dist/NOTICE.txt').toString(), notice, '站点许可说明未更新');
assert.ok(html.includes(notice.replace(/<\/script/gi, '<\\/script')), '单文件许可说明未更新');

console.log(JSON.stringify({
  source: { mediaAndData: sourceFiles.filter(f => media.test(f)), elevationBytes: grid.length, sha256: digest(grid), relief },
  site: { version, precacheCount: entries.length, bytes, gzipBytes, artifacts },
  portable: { bytes: portable.length, sha256: digest(portable), embeddedGrid: true }
}, null, 2));
