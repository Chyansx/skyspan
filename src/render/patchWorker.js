// 地表窗口使用主线程已校验的格网副本，不依赖独立网络请求或二次解码。
import { setElevGrid, primeRelief } from '../core/terrain.js';
import { createPatchJob, stepPatchJob } from './patchCore.js';

self.onmessage = ({data}) => {
  try {
    if (data.grid) {
      setElevGrid(data.grid);
      primeRelief(Infinity);
      return;
    }
    const job = createPatchJob(data);
    stepPatchJob(job, Infinity);
    const canvas = new OffscreenCanvas(job.pw, job.ph);
    const image = new ImageData(job.img.data, job.pw, job.ph);
    canvas.getContext('2d').putImageData(image, 0, 0);
    const bitmap = canvas.transferToImageBitmap();
    self.postMessage({ok: true, id: data.id, ms: performance.now() - job.t0, bitmap}, [bitmap]);
  } catch (err) {
    self.postMessage({ok: false, id: data.id, error: String(err)});
  }
};
