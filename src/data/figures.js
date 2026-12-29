// 着色器的天体标识由此表生成，多个同类天体可共用一份程序。
export const BODY_UIDS = {
  sun: 0, mercury: 1, venus: 2, earth: 3, mars: 4,
  jupiter: 5, saturn: 6, uranus: 7, neptune: 8, moon: 9,
  europa: 10, enceladus: 11, ganymede: 12, triton: 13, charon: 14, iapetus: 15, mimas: 16, callisto: 17,
  tethys: 18, umbriel: 19, ceres: 20, dione: 21, miranda: 22, ariel: 23, titania: 24, vesta: 25,
  rhea: 26, oberon: 27, proteus: 28, haumea: 29, makemake: 30, eris: 31, amalthea: 32,
  phobos: 33, deimos: 34, pallas: 35, hygiea: 36, halley: 37, encke: 38, '67p': 39
};

// 美术用的相对半轴和表面起伏。用于示意外形，不作为测量值，也不改动轨道和资料中的平均半径。
// 顺序为长轴、极轴、横轴、起伏幅度。未列出的天体沿用球面。
export const FIGURES = {
  '67p':    [1.40, 0.91, 0.84, 0.12],
  halley:   [1.48, 0.77, 0.86, 0.135],
  encke:    [1.23, 0.86, 0.95, 0.145],
  haumea:   [1.41, 0.68, 1.04, 0.008],
  vesta:    [1.11, 0.90, 1.06, 0.070],
  pallas:   [1.10, 0.91, 1.02, 0.066],
  hygiea:   [1.06, 0.95, 1.01, 0.036],
  phobos:   [1.21, 0.83, 1.00, 0.092],
  deimos:   [1.27, 0.84, 0.95, 0.070],
  amalthea: [1.44, 0.77, 0.92, 0.105],
  proteus:  [1.06, 0.95, 1.01, 0.072]
};

// 巨行星的赤道半径和极半径（km，约 1 bar 等压面）。资料与轨道计算仍使用平均半径。
export const GIANT_AXES = {
  jupiter: [71492, 66854],
  saturn: [60268, 54364],
  uranus: [25559, 24973],
  neptune: [24764, 24341]
};

// 显著地貌的示意中心（本体坐标）和坑口相对半径。着色器在周围的小坑之上重建
// 主坑的坑底、内壁、峰和溅射物，坑口的破损程度由同一片地形噪声控制。
export const BASINS = {
  mimas:   [-0.36, -0.03,  0.93, 0.33],  // 赫歇尔
  tethys:  [-0.52,  0.54,  0.66, 0.42],  // 奥德修斯
  umbriel: [-0.83, -0.14, -0.54, 0.11],  // 乌文达
  phobos:  [ 0.66,  0.02,  0.75, 0.39],  // 斯蒂克尼
  amalthea:[-0.41,  0.38,  0.83, 0.44],  // 潘
  proteus: [-0.82, -0.10,  0.56, 0.54]   // 法罗斯
};

export function figureExtent(body) {
  const axes = FIGURES[body.id];
  return axes ? axes[0] * (1 + axes[3]) : 1;
}
