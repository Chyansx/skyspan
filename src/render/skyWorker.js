// 两份数值场直接转移给渲染线程，所有 WebGL 对象仍在主线程创建。
import { buildSkyFields } from './weather.js';

self.onmessage = async () => {
  try {
    const { clouds, galaxy } = await buildSkyFields();
    self.postMessage({ ok:true, clouds, galaxy }, [clouds.data.buffer, galaxy.data.buffer]);
  } catch (error) {
    self.postMessage({ ok:false, error:String(error) });
  }
};
