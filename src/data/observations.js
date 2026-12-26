// 经实际场景取景的模拟画面，时间用 UTC 表示，参数格式与用户分享的视角一致。
// 这些时刻仅用于让地貌朝向镜头并获得适合观察的光照，不对应探测器拍摄的时刻。
export const OBSERVATIONS = [
  ['木星大红斑', 'Great Red Spot', 't=2026-12-27T05:20Z&focus=jupiter&yaw=1.2555&pitch=-0.3783'],
  ['土星环的影子', 'Ring shadow', 't=2026-12-25T20:33Z&focus=saturn'],
  ['上弦月', 'First quarter', 't=2024-04-15T19:13Z&focus=moon&from=earth'],
  ['地球晨昏线', 'Terminator', 't=2026-12-24T03:00Z&focus=earth'],
  ['长江口夜景', 'Yangtze estuary', 't=2026-12-24T16:00Z&view=surface&lon=121.27&lat=31.17&zoom=56&on=elevation,cities,places&off=graticule'],
  ['喜马拉雅山脊', 'Himalayan ridges', 't=2026-03-01T06:00Z&view=surface&lon=86.46&lat=28.47&zoom=60&tilt=0.32&on=elevation,places&off=graticule'],
  ['火星北极冠', 'North polar cap', 't=2026-10-05T19:54Z&focus=mars&yaw=0.5117&pitch=0.6581'],
  ['谷神星的奥卡托亮斑', 'Occator', 't=2026-12-18T00:54Z&focus=ceres&yaw=-1.7242&pitch=0.2468'],
  ['赫歇尔撞击坑', 'Herschel', 't=2026-12-26T02:38Z&focus=mimas&yaw=-2.4011&pitch=-0.0260'],
  ['土卫四的冰崖', 'Ice cliffs', 't=2026-11-22T02:54Z&focus=dione&yaw=-2.0790&pitch=-0.4255'],
  ['土卫八的明暗两面', 'Iapetus', 't=2026-11-19T06:06Z&focus=iapetus&yaw=-1.7454&pitch=0.4005'],
  ['天王星的窄环', 'Uranian rings', 't=2026-12-26T20:00Z&focus=uranus'],
  ['海王星暗斑', 'Dark spot', 't=2026-08-02T02:45Z&focus=neptune&yaw=-1.1881&pitch=-0.3484'],
  ['67P 双叶彗核', '67P nucleus', 't=2026-12-26T20:00Z&focus=67p']
].map(([name, en, query]) => {
  const params = new URLSearchParams(query);
  const focus = params.get('focus') || 'earth';
  const time = params.get('t').slice(0,16).replace('T',' ') + ' UTC';
  return { name, en, focus, time, params };
});
