// 天空场或近景的撞击地形按需生成。只转移数组，WebGL 对象在主线程创建。
import { buildImpactField } from './impacts.js';
import { buildSkyFields } from './weather.js';

self.onmessage = async ({data}) => {
  try {
    if (data?.kind === 'impact') {
      const field = await buildImpactField(data.body);
      self.postMessage({ok:true,field},[field.data.buffer]);
      return;
    }
    const { clouds, galaxy } = await buildSkyFields();
    self.postMessage({ ok:true, clouds, galaxy }, [clouds.data.buffer, galaxy.data.buffer]);
  } catch (error) {
    self.postMessage({ ok:false, error:String(error) });
  }
};
