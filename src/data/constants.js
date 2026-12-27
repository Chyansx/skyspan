// 物理与天文常量（SI）
export const AU = 1.495978707e11;          // 天文单位 m
export const LIGHT_YEAR = 9.4607304725808e15;
export const G = 6.67430e-11;
export const M_SUN = 1.98847e30;
export const DAY = 86400;                   // s
export const J2000 = 2451545.0;             // JD
export const DEG = Math.PI / 180;
export const RAD = 180 / Math.PI;
export const EARTH_RADIUS = 6.371e6;
export const OBLIQUITY = 23.4392911 * DEG;  // J2000 黄赤交角

// 地表纹理网格位于参考球面上方 20 m，以免与底球深度冲突。
export const SURFACE_SHELL = 20;
export const HALF_FOV = 24 * DEG;
