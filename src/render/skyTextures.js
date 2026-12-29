import * as THREE from 'three';
import { createSkyWorker } from '../core/workers.js';
import { workerTask } from '../core/workerTask.js';
import { buildImpactField } from './impacts.js';
import { buildSkyFields } from './weather.js';

// 云与银河独立于地表计算。禁用 Worker 或本地文件限制线程时按行分批生成。
export async function buildSkyTextures() {
  const { clouds, galaxy } = await workerTask(createSkyWorker, null)
    .catch(() => buildSkyFields(() => new Promise(requestAnimationFrame)));

  const weather = new THREE.DataTexture(clouds.data, clouds.width, clouds.height, THREE.RedFormat);
  weather.wrapS = THREE.RepeatWrapping;
  weather.minFilter = THREE.LinearMipmapLinearFilter;
  weather.magFilter = THREE.LinearFilter;
  weather.generateMipmaps = true;
  weather.needsUpdate = true;

  const dust = new THREE.DataTexture(galaxy.data, galaxy.width, galaxy.height);
  dust.wrapS = THREE.RepeatWrapping;
  dust.colorSpace = THREE.SRGBColorSpace;
  dust.magFilter = dust.minFilter = THREE.LinearFilter;
  dust.needsUpdate = true;
  return { weather, dust };
}

export async function buildImpactTexture(body) {
  const { field } = await workerTask(createSkyWorker,{kind:'impact',body})
    .catch(async () => ({ field: await buildImpactField(body, () => new Promise(requestAnimationFrame)) }));
  const { data, width, height } = field;
  const channels = data.length/(width*height);
  const texture = new THREE.DataTexture(data,width,height,channels === 2 ? THREE.RGFormat : THREE.RGBAFormat);
  texture.wrapS = THREE.RepeatWrapping;
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}
