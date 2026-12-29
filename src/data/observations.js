// 经实际场景取景的模拟画面，时间用 UTC 表示，参数格式与用户分享的视角一致。
// 这些时刻仅用于让地貌朝向镜头并获得适合观察的光照，不对应探测器拍摄的时刻。
const GROUPS = [
  ['行星环与风暴', [
    ['木星大红斑', 'Great Red Spot', 't=2026-12-27T05:20Z&focus=jupiter&yaw=1.2555&pitch=-0.3783'],
    ['土星环的影子', 'Ring shadow', 't=2026-12-25T20:33Z&focus=saturn'],
    ['土星北极六边形', 'Saturn polar hexagon', 't=2017-09-12T21:31Z&focus=saturn&yaw=2.12366&pitch=1.45&dist=106000000'],
    ['木星大红斑近景', 'Great Red Spot close-up', 't=2026-12-22T06:08Z&focus=jupiter&yaw=1.45371&pitch=-0.44344&dist=127000000'],
    ['天王星的窄环', 'Uranian rings', 't=2026-12-26T20:00Z&focus=uranus'],
    ['海王星暗斑', 'Dark spot', 't=2026-08-02T02:45Z&focus=neptune&yaw=-1.1881&pitch=-0.3484'],
    ['海王星的冰云', 'Neptune ice clouds', 't=2026-11-04T19:00Z&focus=neptune&yaw=-0.95943&pitch=-0.5889&dist=44500000'],
    ['金星云顶', 'Cloud tops of Venus', 't=2026-12-24T03:00Z&focus=venus&dist=11900000']
  ]],
  ['太阳和月球', [
    ['太阳黑子群', 'Sunspot group', 't=2026-12-24T03:00Z&focus=sun&yaw=0.47325&pitch=-0.04585&dist=1043550000'],
    ['上弦月', 'First quarter', 't=2024-04-15T19:13Z&focus=moon&from=earth'],
    ['哥白尼环形山', 'Copernicus', 't=2026-12-02T09:00Z&focus=moon&yaw=0.97313&pitch=-0.06354&dist=2171750'],
    ['第谷坑的中央峰', 'Tycho', 't=2026-11-30T17:00Z&focus=moon&yaw=1.13362&pitch=-1.00178&dist=2171750']
  ]],
  ['地球', [
    ['地球晨昏线', 'Terminator', 't=2026-12-24T03:00Z&focus=earth'],
    ['长江口夜景', 'Yangtze estuary', 't=2026-12-24T16:00Z&view=surface&lon=121.27&lat=31.17&zoom=56&on=elevation,cities,places&off=graticule'],
    ['喜马拉雅山脊', 'Himalayan ridges', 't=2026-03-01T06:00Z&view=surface&lon=86.46&lat=28.47&zoom=60&tilt=0.32&on=elevation,places&off=graticule']
  ]],
  ['水星与火星', [
    ['水星卡洛里盆地', 'Caloris Planitia', 't=2026-12-22T16:00Z&focus=mercury&yaw=-1.9265&pitch=0.8661&dist=5170000'],
    ['北斋坑的射纹', 'Hokusai rays', 't=2026-08-04T02:00Z&focus=mercury&yaw=-0.52275&pitch=0.70947&dist=4001108'],
    ['火星北极冠', 'North polar cap', 't=2026-10-05T19:54Z&focus=mars&yaw=0.5117&pitch=0.6581'],
    ['火星水手谷', 'Valles Marineris', 't=2026-12-23T08:38Z&focus=mars&yaw=1.87223&pitch=-0.5864&dist=5558780'],
    ['奥林帕斯山', 'Olympus Mons', 't=2026-12-20T12:18Z&focus=mars&yaw=1.83765&pitch=0.01155&dist=4440000'],
    ['火卫一斯蒂克尼坑', 'Stickney', 't=2026-12-23T19:37Z&focus=phobos&yaw=1.84368&pitch=-0.30587']
  ]],
  ['木星的卫星', [
    ['木卫一佩莱火山', 'Pele on Io', 't=2026-12-20T21:57Z&focus=io&yaw=1.65987&pitch=-0.17455'],
    ['木卫二冰壳双脊', 'Europa double ridges', 't=2026-12-24T03:00Z&focus=europa&dist=2559712'],
    ['木卫三的沟纹带', 'Grooved terrain on Ganymede', 't=2026-12-10T06:02Z&focus=ganymede&yaw=1.62437&pitch=0.30896&dist=4319924'],
    ['木卫四多环盆地', 'Callisto multi-ring basin', 't=2026-11-23T22:22Z&focus=callisto&yaw=1.67855&pitch=0.31499']
  ]],
  ['土星和天王星的卫星', [
    ['赫歇尔撞击坑', 'Herschel', 't=2026-12-26T02:38Z&focus=mimas&yaw=-2.4011&pitch=-0.0260'],
    ['土卫二南极裂谷', 'Enceladus tiger stripes', 't=2003-01-26T12:02Z&focus=enceladus&yaw=0.02929&pitch=-1.45&dist=432000'],
    ['土卫四的冰崖', 'Ice cliffs', 't=2026-11-22T02:54Z&focus=dione&yaw=-2.0790&pitch=-0.4255'],
    ['土卫八的明暗两面', 'Iapetus', 't=2026-11-19T06:06Z&focus=iapetus&yaw=-1.7454&pitch=0.4005'],
    ['天卫五的冕区', 'Miranda coronae', 't=2000-07-11T06:47Z&focus=miranda&yaw=3.09934&pitch=-0.35729']
  ]],
  ['矮行星和小行星', [
    ['冥王星汤博区', 'Tombaugh Regio', 't=2026-12-18T14:01Z&focus=pluto&yaw=-1.54219&pitch=0.84025'],
    ['斯普特尼克平原的氮冰', 'Sputnik Planitia', 't=2026-12-18T18:18Z&focus=pluto&yaw=-1.22064&pitch=0.9007&dist=1485375'],
    ['谷神星的奥卡托亮斑', 'Occator', 't=2026-12-18T00:54Z&focus=ceres&yaw=-1.7242&pitch=0.2468'],
    ['奥卡托坑底的盐斑', 'Cerealia and Vinalia Faculae', 't=2026-12-09T11:00Z&focus=ceres&yaw=0.10582&pitch=0.35383&dist=636000'],
    ['谷神星阿胡纳山', 'Ahuna Mons', 't=2026-09-09T15:00Z&focus=ceres&yaw=0.00123&pitch=-0.18188&dist=591250'],
    ['灶神星南极盆地', 'Rheasilvia', 't=2026-08-16T19:00Z&focus=vesta&yaw=1.87979&pitch=-0.78709'],
    ['灶神星的相邻撞击坑', 'Marcia and Calpurnia', 't=2026-12-09T07:00Z&focus=vesta&yaw=-2.321&pitch=-0.146&dist=590000']
  ]],
  ['彗星', [
    ['67P 双叶彗核', '67P nucleus', 't=2026-12-26T20:00Z&focus=67p'],
    ['67P 彗核颈部', '67P neck', 't=2026-12-26T20:00Z&focus=67p&yaw=2.01&pitch=0.075&dist=5140']
  ]]
];

export const OBSERVATIONS = GROUPS.flatMap(([section, views]) => views.map(([name, en, query]) => {
  const params = new URLSearchParams(query);
  const focus = params.get('focus') || 'earth';
  const time = params.get('t').slice(0,16).replace('T',' ') + ' UTC';
  return { section, name, en, focus, time, params };
}));
