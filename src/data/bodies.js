// 太阳系天体数据
// 轨道根数来源：JPL Approximate Positions of the Major Planets（Standish, 1800–2050），
// 精度约数角秒（行星）；矮行星/小天体用 JPL SBDB 或公开轨道根数近似（含长期变率 dL 等）。
// 轨道根数用于绘制轨道与小天体定位。行星位置优先使用星历（见 core/ephemeris.js）。
//
// 字段约定：
//   a(AU) e i(deg) L(deg) peri(deg, 近日点黄经 ϖ) node(deg, 升交点黄经 Ω) + 每儒略世纪变率 d*
//   radius(m) mass(kg) rotation(天, 负值=逆行自转) tilt(deg, 转轴倾角)
//   period(天) temp(°C, 平均表面温度) gravity(m/s²) moons(已知卫星数) desc(简介)
import { AU, M_SUN, EARTH_RADIUS } from './constants.js';

export const PLANETS = [
  {
    id:'mercury', name:'水星', en:'Mercury', type:'planet', naifId:199,
    color:0xa79c93, radius:2439.7e3, mass:3.3011e23, albedo:0.142,
    rotation:58.646, tilt:0.034, period:87.969, temp:167, gravity:3.70, moons:0,
    a:0.38709927, da:0.00000037, e:0.20563593, de:0.00001906,
    i:7.00497902, di:-0.00594749, L:252.25032350, dL:149472.67411175,
    peri:77.45779628, dperi:0.16047689, node:48.33076593, dnode:-0.12534081,
    desc:'水星离太阳最近。这里几乎没有大气留住热量，从白昼到黑夜，地面温度能相差 600 °C 以上。'
  },
  {
    id:'venus', name:'金星', en:'Venus', type:'planet', naifId:299,
    color:0xe4c58a, radius:6051.8e3, mass:4.8675e24, albedo:0.689,
    rotation:-243.025, tilt:177.36, period:224.701, temp:464, gravity:8.87, moons:0,
    a:0.72333566, da:0.00000390, e:0.00677672, de:-0.00004107,
    i:3.39467605, di:-0.00078890, L:181.97909950, dL:58517.81538729,
    peri:131.60246718, dperi:0.00268329, node:76.67984255, dnode:-0.27769418,
    desc:'金星的云层厚得看不见地面。云下是浓密的二氧化碳大气，地表温度约 464 °C。它逆向自转，转一圈比绕太阳一圈还慢。'
  },
  {
    id:'earth', name:'地球', en:'Earth', type:'planet', naifId:399,
    color:0x3d7fd9, radius:EARTH_RADIUS, mass:5.9722e24, albedo:0.306,
    rotation:0.99726968, tilt:23.4392911, period:365.256, temp:15, gravity:9.81, moons:1,
    a:1.00000261, da:0.00000562, e:0.01671123, de:-0.00004392,
    i:-0.00001531, di:-0.01294668, L:100.46457166, dL:35999.37244981,
    peri:102.93768193, dperi:0.32327364, node:0.0, dnode:0.0,
    desc:'海洋覆盖了地球约 71% 的表面。昼夜的交界处叫晨昏线。从六月到十二月，北极一带会逐渐从日照的一侧转入黑夜。'
  },
  {
    id:'mars', name:'火星', en:'Mars', type:'planet', naifId:499,
    color:0xc55a35, radius:3389.5e3, mass:6.4171e23, albedo:0.170,
    rotation:1.02595675, tilt:25.19, period:686.980, temp:-65, gravity:3.72, moons:2,
    a:1.52371034, da:0.00001847, e:0.09339410, de:0.00007882,
    i:1.84969142, di:-0.00813131, L:-4.55343205, dL:19140.30268499,
    peri:-23.94362959, dperi:0.44441088, node:49.55953891, dnode:-0.29257343,
    desc:'火星地表的铁氧化物让沙尘呈现红色。赤道附近的水手号峡谷横贯大片高原，再往西就是高约 22 公里的奥林帕斯山。'
  },
  {
    id:'jupiter', name:'木星', en:'Jupiter', type:'planet', naifId:599,
    color:0xd0a97e, radius:69911e3, mass:1.8982e27, albedo:0.538,
    rotation:0.41354, tilt:3.13, period:4332.59, temp:-110, gravity:24.79, moons:95,
    a:5.20288700, da:-0.00011607, e:0.04838624, de:-0.00013253,
    i:1.30439695, di:-0.00183714, L:34.39644051, dL:3034.74612775,
    peri:14.72847983, dperi:0.21252668, node:100.47390909, dnode:0.20469106,
    desc:'木星相邻的云带常常朝相反的方向流动。南半球那片椭圆形的红色云团就是大红斑，一场持续了上百年的反气旋风暴。'
  },
  {
    id:'saturn', name:'土星', en:'Saturn', type:'planet', naifId:699,
    color:0xdcc79c, radius:58232e3, mass:5.6834e26, albedo:0.499,
    rotation:0.44401, tilt:26.73, period:10759.22, temp:-140, gravity:10.44, moons:146, ring:true,
    a:9.53667594, da:-0.00125060, e:0.05386179, de:-0.00050991,
    i:2.48599187, di:0.00193609, L:49.95424423, dL:1222.49362201,
    peri:92.59887831, dperi:-0.41897216, node:113.66242448, dnode:-0.28867794,
    desc:'土星环主要由冰粒组成。环面上那道较宽的暗带叫卡西尼缝。沿着环的边缘看过去，宽达数万公里的主环会缩成一条细线。'
  },
  {
    id:'uranus', name:'天王星', en:'Uranus', type:'planet', naifId:799,
    color:0x9fe3e8, radius:25362e3, mass:8.6810e25, albedo:0.488,
    rotation:-0.71833, tilt:97.77, period:30688.5, temp:-195, gravity:8.87, moons:28, ring:true,
    a:19.18916464, da:-0.00196176, e:0.04725744, de:-0.00004397,
    i:0.77263783, di:-0.00242939, L:313.23810451, dL:428.48202785,
    peri:170.95427630, dperi:0.40805281, node:74.01692503, dnode:0.04240589,
    desc:'天王星的自转轴和轨道法线相差约 98°。每逢至日，一极几乎正对着太阳，另一极则陷入漫长的黑夜。'
  },
  {
    id:'neptune', name:'海王星', en:'Neptune', type:'planet', naifId:899,
    color:0x4f74e0, radius:24622e3, mass:1.02413e26, albedo:0.442,
    rotation:0.67125, tilt:28.32, period:60182, temp:-200, gravity:11.15, moons:16,
    a:30.06992276, da:0.00026291, e:0.00859048, de:0.00005105,
    i:1.77004347, di:0.00035372, L:-55.12002969, dL:218.45945325,
    peri:44.96476227, dperi:-0.32241464, node:131.78422574, dnode:-0.00508664,
    desc:'天王星的轨道偏离了计算结果。天文学家由此推算出另一颗行星的位置，1846 年在预测的位置附近找到了海王星。'
  }
];

// 矮行星（JPL 近似根数；dL 由公转周期换算为度/儒略世纪）
export const DWARF_PLANETS = [
  {
    id:'pluto', name:'冥王星', en:'Pluto', type:'dwarf', naifId:999,
    color:0xc7b299, radius:1188.3e3, mass:1.303e22, albedo:0.52,
    rotation:-6.3872, tilt:122.53, period:90560, temp:-229, gravity:0.62, moons:5,
    a:39.4821, da:0, e:0.24883, de:0, i:17.16, di:0, L:239.08, dL:145.17,
    peri:224.07, dperi:0, node:110.30, dnode:0,
    desc:'冥王星表面的心形亮区有一半是氮冰平原。平原边缘耸立着坚硬的水冰山脉，在那里的低温下，水冰能像岩石一样支撑山体。'
  },
  {
    id:'ceres', name:'谷神星', en:'Ceres', type:'dwarf',
    color:0xa9a29b, radius:473e3, mass:9.38e20, albedo:0.09,
    rotation:0.3781, tilt:4.0, period:1681.6, temp:-105, gravity:0.28, moons:0,
    a:2.7675, da:0, e:0.07582, de:0, i:10.593, di:0, L:95.99, dL:7816.5,
    peri:73.60, dperi:0, node:80.39, dnode:0,
    desc:'谷神星是火星和木星之间最大的天体。奥卡托撞击坑里的白色亮斑是盐类沉积，可能来自曾经涌上地表的卤水。'
  },
  {
    id:'eris', name:'阋神星', en:'Eris', type:'dwarf',
    color:0xc9c2b6, radius:1163e3, mass:1.66e22, albedo:0.96,
    rotation:15.79, tilt:78, period:203830, temp:-243, gravity:0.82, moons:1,
    a:67.864, da:0, e:0.43607, de:0, i:44.04, di:0, L:20.0, dL:64.52,
    peri:151.60, dperi:0, node:35.95, dnode:0,
    desc:'阋神星的直径略小于冥王星，质量却更大。它沿一条狭长的轨道运行，最远时离太阳约 97 个天文单位。'
  },
  {
    id:'makemake', name:'鸟神星', en:'Makemake', type:'dwarf',
    color:0xc2a68f, radius:715e3, mass:3.1e21, albedo:0.81,
    rotation:0.95, tilt:0, period:112900, temp:-239, gravity:0.5, moons:1,
    a:45.43, da:0, e:0.161, de:0, i:28.98, di:0, L:195.0, dL:116.5,
    peri:295.60, dperi:0, node:79.60, dnode:0,
    desc:'鸟神星位于海王星轨道之外。天文学家在它反射的阳光中辨认出了甲烷冰的吸收谱线。'
  },
  {
    id:'haumea', name:'妊神星', en:'Haumea', type:'dwarf',
    color:0xd2cbc0, radius:780e3, mass:4.0e21, albedo:0.51,
    rotation:0.163, tilt:0, period:103700, temp:-241, gravity:0.4, moons:2,
    a:43.13, da:0, e:0.196, de:0, i:28.21, di:0, L:210.0, dL:126.8,
    peri:239.00, dperi:0, node:122.20, dnode:0,
    desc:'妊神星约 3.9 小时就自转一圈。快速自转使它沿赤道方向拉长，转动时朝向我们的面积不断变化，亮度也随之起伏。'
  }
];

// 命名主带小行星
export const MINOR_BODIES = [
  {
    id:'vesta', name:'灶神星', en:'Vesta', type:'minor',
    color:0xb5a99c, radius:262.7e3, mass:2.59e20, albedo:0.42,
    rotation:0.2226, tilt:29, period:1325.9, temp:-60, gravity:0.22, moons:0,
    a:2.3615, da:0, e:0.0887, de:0, i:7.14, di:0, L:108.0, dL:9938,
    peri:254.0, dperi:0, node:103.8, dnode:0,
    desc:'灶神星的南极有一个直径约 500 公里的撞击盆地。撞击抛出的碎片散落到太空，其中一些最终以陨石的形式落到地球。'
  },
  {
    id:'pallas', name:'智神星', en:'Pallas', type:'minor',
    color:0x9e9a94, radius:256e3, mass:2.04e20, albedo:0.16,
    rotation:0.3256, tilt:84, period:1686.6, temp:-70, gravity:0.21, moons:0,
    a:2.772, da:0, e:0.231, de:0, i:34.84, di:0, L:60.0, dL:7814,
    peri:310.0, dperi:0, node:173.1, dnode:0,
    desc:'智神星的轨道相对黄道倾斜约 35°。它与其他小行星相撞时的速度往往很高，表面留下了密集的撞击坑。'
  },
  {
    id:'hygiea', name:'健神星', en:'Hygiea', type:'minor',
    color:0x8f8d88, radius:216.5e3, mass:8.7e19, albedo:0.07,
    rotation:0.571, tilt:0, period:2036.7, temp:-100, gravity:0.17, moons:0,
    a:3.1415, da:0, e:0.117, de:0, i:3.83, di:0, L:320.0, dL:6492,
    peri:342.9, dperi:0, node:283.2, dnode:0,
    desc:'健神星反射的阳光很少，表面显得暗淡。望远镜拍到的轮廓接近球形，这在小行星带里并不多见。'
  }
];

// 周期彗星（高偏心率轨道）
export const COMETS = [
  {
    id:'halley', name:'哈雷彗星', en:'1P/Halley', type:'comet',
    color:0x9fe8ff, radius:5.5e3, mass:2.2e14, albedo:0.04,
    rotation:2.2, tilt:0, period:27510, temp:-70, gravity:0.0001, moons:0,
    a:17.834, da:0, e:0.96714, de:0, i:162.26, di:0, L:236.15, dL:477.9,
    peri:169.75, dperi:0, node:58.42, dnode:0,
    desc:'哈雷彗星沿逆行轨道绕太阳运行。它上一次经过近日点是在 1986 年，预计下一次是在 2061 年。'
  },
  {
    id:'encke', name:'恩克彗星', en:'2P/Encke', type:'comet',
    color:0xa8e0d8, radius:2.4e3, mass:1e13, albedo:0.05,
    rotation:0.5, tilt:0, period:1204, temp:-40, gravity:0.0001, moons:0,
    a:2.2155, da:0, e:0.8483, de:0, i:11.78, di:0, L:237.8, dL:10935,
    peri:161.12, dperi:0, node:334.57, dnode:0,
    desc:'恩克彗星约 3.3 年就绕太阳一圈。地球穿过与它有关的碎屑流时，我们能看到金牛座流星雨。'
  },
  {
    id:'67p', name:'楚留莫夫-格拉希门克彗星', en:'67P/C-G', type:'comet',
    color:0xa4d8c8, radius:2.0e3, mass:1e13, albedo:0.06,
    rotation:0.53, tilt:0, period:2356, temp:-70, gravity:0.0001, moons:0,
    a:3.463, da:0, e:0.641, de:0, i:7.04, di:0, L:30.0, dL:5580,
    peri:62.93, dperi:0, node:50.15, dnode:0,
    desc:'彗核由大小不同的两部分组成，中间连着一道狭窄的颈部。2014 年，菲莱着陆器从罗塞塔探测器分离，在这颗彗星上着陆。'
  }
];

// 卫星：parent, a(m 半长轴), radius(m), period(天, 负=逆行), i(deg, 相对母星赤道/黄道), phase(rad)
export const MOONS = [
  { id:'moon', name:'月球', en:'Moon', parent:'earth', a:384400e3, radius:1737.4e3, period:27.3217, i:5.145, phase:0.6, color:0xbdbab4, mass:7.342e22, temp:-20, gravity:1.62,
    desc:'月球上颜色较深的平原叫月海，那里曾有熔岩流过。月球自转一周和绕地球公转一周的时间相同，所以从地球上总能看到大致相同的一面。' },
  { id:'phobos', name:'火卫一', en:'Phobos', parent:'mars', a:9376e3, radius:11.1e3, period:0.31891, i:1.09, phase:1.1, color:0x8f8478, mass:1.07e16, temp:-40, gravity:0.0057,
    desc:'火卫一绕火星一周比火星自转一周还快。从火星表面看，它从西边升起，向东边落下。' },
  { id:'deimos', name:'火卫二', en:'Deimos', parent:'mars', a:23463e3, radius:6.2e3, period:1.26244, i:1.79, phase:4.2, color:0x9a9084, mass:1.48e15, temp:-40, gravity:0.003,
    desc:'火卫二比火卫一更小，离火星也更远。细碎的尘土填平了部分撞击坑，让表面看起来较为平缓。' },
  { id:'amalthea', name:'木卫五', en:'Amalthea', parent:'jupiter', a:181400e3, radius:83.5e3, period:0.49818, i:0.38, phase:2.3, color:0xb06a55, mass:2.08e18, temp:-150, gravity:0.02,
    desc:'木卫五的长轴明显长于短轴。它靠近木星，表面被撞击扬起的尘埃会进入木星的环系。' },
  { id:'io', name:'木卫一', en:'Io', parent:'jupiter', a:421800e3, radius:1821.6e3, period:1.76914, i:0.05, phase:0.3, color:0xe8cd6b, mass:8.932e22, temp:-143, gravity:1.80,
    desc:'木星的引力使木卫一反复形变，产生的热量维持着频繁的火山活动。熔岩和硫的化合物给地表留下了深浅不同的斑块。' },
  { id:'europa', name:'木卫二', en:'Europa', parent:'jupiter', a:671100e3, radius:1560.8e3, period:3.55118, i:0.47, phase:1.9, color:0xd8c7a8, mass:4.80e22, temp:-171, gravity:1.31,
    desc:'木卫二的冰壳上交错着红褐色条纹。磁场测量表明，冰壳下很可能有一片含盐的液态海洋。' },
  { id:'ganymede', name:'木卫三', en:'Ganymede', parent:'jupiter', a:1070400e3, radius:2634.1e3, period:7.15455, i:0.20, phase:3.5, color:0x9c8e7d, mass:1.482e23, temp:-163, gravity:1.43,
    desc:'木卫三的直径超过水星。伽利略号飞近它时，探测到了这颗卫星自身产生的磁场。' },
  { id:'callisto', name:'木卫四', en:'Callisto', parent:'jupiter', a:1882700e3, radius:2410.3e3, period:16.6890, i:0.19, phase:5.1, color:0x7c7268, mass:1.076e23, temp:-139, gravity:1.24,
    desc:'木卫四表面到处是撞击坑。许多古老的坑至今仍然可见，说明这里很少发生大范围的地表更新。' },
  { id:'mimas', name:'土卫一', en:'Mimas', parent:'saturn', a:185540e3, radius:198.2e3, period:0.94242, i:1.57, phase:0.9, color:0xd6d4cf, mass:3.75e19, temp:-200, gravity:0.064,
    desc:'赫歇尔撞击坑在土卫一的冰面上格外醒目。坑底中央耸立着一座高峰，是撞击后地层回弹留下的痕迹。' },
  { id:'enceladus', name:'土卫二', en:'Enceladus', parent:'saturn', a:237950e3, radius:252.1e3, period:1.37022, i:1.94, phase:2.8, color:0xe8eef0, mass:1.08e20, temp:-198, gravity:0.113,
    desc:'土卫二南极有几道平行的裂缝。冰粒和水蒸气从这里喷入太空，其中一部分补充了土星的 E 环。' },
  { id:'tethys', name:'土卫三', en:'Tethys', parent:'saturn', a:294670e3, radius:531.1e3, period:1.88780, i:1.09, phase:4.4, color:0xd8d6d0, mass:6.17e20, temp:-187, gravity:0.145,
    desc:'土卫三的密度接近水冰。巨大的奥德修斯撞击坑和绵延的伊萨卡峡谷都留在它的冰面上。' },
  { id:'dione', name:'土卫四', en:'Dione', parent:'saturn', a:377420e3, radius:561.4e3, period:2.73692, i:0.02, phase:5.6, color:0xc9c7c2, mass:1.096e21, temp:-186, gravity:0.232,
    desc:'早期照片上，土卫四有一缕缕白色条纹。卡西尼号靠近后才看清，那是冰壳断裂后露出的明亮崖壁。' },
  { id:'rhea', name:'土卫五', en:'Rhea', parent:'saturn', a:527040e3, radius:763.8e3, period:4.51821, i:0.35, phase:1.4, color:0xb5ab9c, mass:2.307e21, temp:-174, gravity:0.264,
    desc:'土卫五是土星第二大的卫星。表面古老的撞击坑彼此重叠，有些坑的边缘已被后来的撞击削去。' },
  { id:'titan', name:'土卫六', en:'Titan', parent:'saturn', a:1221870e3, radius:2574.7e3, period:15.9454, i:0.33, phase:3.1, color:0xd8a840, mass:1.345e23, temp:-179, gravity:1.352,
    desc:'土卫六的橙色雾霾遮住了地面。雷达穿透雾霾，在两极附近找到了湖泊和海洋，里面盛着液态甲烷和乙烷。' },
  { id:'iapetus', name:'土卫八', en:'Iapetus', parent:'saturn', a:3560840e3, radius:735.6e3, period:79.3215, i:15.47, phase:5.9, color:0x9c8e7d, mass:1.806e21, temp:-143, gravity:0.223,
    desc:'土卫八沿轨道前进的一面颜色深，另一面却很亮。赤道附近还有一道山脊，局部高度可达 20 公里。' },
  { id:'miranda', name:'天卫五', en:'Miranda', parent:'uranus', a:129900e3, radius:235.8e3, period:1.41348, i:4.23, phase:0.4, color:0xb8bcc0, mass:6.6e19, temp:-187, gravity:0.079,
    desc:'天卫五表面既有古老的撞击坑，也有边缘分明的槽沟和峭壁。一些相邻地块的纹路方向截然不同。' },
  { id:'ariel', name:'天卫一', en:'Ariel', parent:'uranus', a:190900e3, radius:578.9e3, period:2.52038, i:0.26, phase:1.7, color:0xcfd3d6, mass:1.35e21, temp:-208, gravity:0.269,
    desc:'天卫一的冰面被许多峡谷切开。部分谷底平整、撞击坑少，可能曾有物质从内部涌上来。' },
  { id:'umbriel', name:'天卫二', en:'Umbriel', parent:'uranus', a:266000e3, radius:584.7e3, period:4.14418, i:0.20, phase:3.2, color:0x8e9296, mass:1.17e21, temp:-198, gravity:0.23,
    desc:'天卫二是天王星几颗大卫星中最暗的一颗。赤道附近有一道醒目的白环，位于乌文达撞击坑内。' },
  { id:'titania', name:'天卫三', en:'Titania', parent:'uranus', a:435910e3, radius:788.4e3, period:8.70587, i:0.34, phase:4.6, color:0xb8bcc0, mass:3.4e21, temp:-203, gravity:0.379,
    desc:'天卫三是天王星最大的卫星。长约 1500 公里的墨西拿峡谷横切冰壳，留下了地表曾经伸展的痕迹。' },
  { id:'oberon', name:'天卫四', en:'Oberon', parent:'uranus', a:583520e3, radius:761.4e3, period:13.4632, i:0.06, phase:2.1, color:0xa8acb0, mass:3.08e21, temp:-203, gravity:0.346,
    desc:'在天王星的几颗大卫星中，天卫四离母星最远。许多撞击坑周围有明亮的射纹，坑底却很暗。' },
  { id:'proteus', name:'海卫八', en:'Proteus', parent:'neptune', a:117647e3, radius:210e3, period:1.12231, i:0.04, phase:1.0, color:0x8f9396, mass:4.4e19, temp:-220, gravity:0.023,
    desc:'海卫八的低反照率让它很难从海王星的强光旁被辨认出来。它的轮廓有明显的棱角。' },
  { id:'triton', name:'海卫一', en:'Triton', parent:'neptune', a:354759e3, radius:1353.4e3, period:5.87685, i:156.9, phase:2.6, color:0xc9bcd0, mass:2.14e22, temp:-235, gravity:0.779,
    desc:'海卫一沿着与海王星自转相反的方向公转，可能是被俘获的天体。旅行者二号曾在它的南半球拍到暗色喷流。' },
  { id:'charon', name:'冥卫一', en:'Charon', parent:'pluto', a:19591e3, radius:606e3, period:6.3872, i:0.08, phase:0.8, color:0x9e9a95, mass:1.586e21, temp:-220, gravity:0.288,
    desc:'冥王星和冥卫一互相潮汐锁定。站在冥王星朝向冥卫一的那一面，几乎总能在天空的同一位置看见它。' }
];

// 太阳
export const SUN = {
  id:'sun', name:'太阳', en:'Sun', type:'star', naifId:10,
  radius:695700e3, mass:M_SUN, color:0xffd366, rotation:25.05, albedo:1,
  temp:5505, gravity:274, moons:0, period:0,
  desc:'我们看到的太阳圆面叫光球。黑子的温度比周围低，因而显得暗。日全食时，月球遮住光球，外围的日冕便显露出来。'
};

// 小行星带参数（程序化）
export const ASTEROID_BELT = {
  count: 9000,
  inner: 2.06 * AU,
  outer: 3.27 * AU,
  inclination: 0.20,   // rad 散布
  seed: 20000101
};

// 柯伊伯带
export const KUIPER_BELT = {
  count: 4200,
  inner: 30 * AU,
  outer: 50 * AU,
  inclination: 0.14,
  seed: 19980708
};

export const ALL_BODIES = [SUN, ...PLANETS, ...DWARF_PLANETS, ...MINOR_BODIES, ...COMETS];
export const ORBIT_BODIES = [...PLANETS, ...DWARF_PLANETS, ...MINOR_BODIES, ...COMETS];
export const BODY_BY_ID = Object.fromEntries([...ALL_BODIES, ...MOONS].map(b => [b.id, b]));
