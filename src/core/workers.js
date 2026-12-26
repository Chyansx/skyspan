// 站点版单独加载 Worker；单文件构建将工厂替换成 Vite 内联的 Blob Worker。
export function createElevationWorker() {
  return new Worker(new URL('./elevationWorker.js', import.meta.url), { type: 'module' });
}
export function createSkyWorker() {
  return new Worker(new URL('../render/skyWorker.js', import.meta.url), { type: 'module' });
}
export function createPatchWorker() {
  return new Worker(new URL('../render/patchWorker.js', import.meta.url), { type: 'module' });
}
