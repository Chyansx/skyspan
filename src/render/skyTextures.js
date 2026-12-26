import * as THREE from 'three';
import { createSkyWorker } from '../core/workers.js';
import { workerTask } from '../core/workerTask.js';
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
