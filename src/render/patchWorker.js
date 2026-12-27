// 地表窗口使用主线程已校验的格网副本，不依赖独立网络请求或二次解码。
import { setElevGrid } from '../core/terrain.js';
import { createPatchJob, stepPatchJob } from './patchCore.js';

let activeId;
self.onmessage = async ({ data }) => {
  try {
    if (data.grid) {
      setElevGrid(data.grid);
      return;
    }
    if (data.cancel != null) {
      if (data.cancel === activeId) activeId = null;
      return;
    }
    activeId = data.id;
    const job = createPatchJob(data);
    // 长任务分段让出消息队列，支持平移、缩放时取消已过期的计算。
    while (!stepPatchJob(job, 24)) {
      if (self.scheduler?.yield) await self.scheduler.yield();
      else await new Promise(resolve => setTimeout(resolve, 0));
      if (activeId !== data.id) return;
    }
    const canvas = new OffscreenCanvas(job.pw, job.ph);
    const image = new ImageData(job.img.data, job.pw, job.ph);
    canvas.getContext('2d').putImageData(image, 0, 0);
    const bitmap = canvas.transferToImageBitmap();
    self.postMessage({ok: true, id: data.id, ms: performance.now() - job.t0, bitmap}, [bitmap]);
  } catch (err) {
    self.postMessage({ok: false, id: data.id, error: String(err)});
  }
};
