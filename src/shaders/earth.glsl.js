// 地球共用的云量采样。地面投影与云壳使用同一场，开关云层也会移除投影。
const WEATHER = /* glsl */`
uniform sampler2D uWeather;
uniform float uTime;
float cloudsAt(vec2 uv) {
  float drift = uTime * 0.00017;
  vec2 wind = vec2(drift * (0.85 + 0.15 * cos(uv.y * 18.0)), 0.0);
  float water = texture2D(uWeather, uv + wind).r;
  vec2 high = uv * vec2(3., 2.7) - wind * 0.54;
  high.y = 1. - abs(mod(high.y + 0.15, 2.) - 1.);
  float cirrus = texture2D(uWeather, high).r;
  return min(1., water * (0.81 + 0.45 * cirrus) + 0.21 * cirrus);
}
`;

const SURFACE = /* glsl */`
#include <common>
#include <logdepthbuf_pars_fragment>
uniform vec3 uSunDir;
uniform float uFade;
varying vec2 vUv;
varying vec3 vNormalW;
varying vec3 vToEye;
`;

// 地面到视线的夹角越小，穿过的空气越厚。掠射时逐步让散射光替代地表色。
// 内、外两侧在切线处趋向同一色温。
const LIMB = /* glsl */`
vec3 skyEdge(float d) {
  float sun = smoothstep(-0.23,0.52,d);
  float dusk = exp(-pow(abs(d + 0.018) * 9., 2.));
  return vec3(0.018,0.036,0.070) + sun * vec3(0.54,0.76,0.91)
       + dusk * vec3(0.16,0.045,0.006);
}

vec3 throughAir(vec3 surface, float mu, float d) {
  float rim = 1. - clamp(mu, 0., 1.);
  float haze = rim*rim;
  float day = smoothstep(-0.19,0.43,d);
  vec3 air = vec3(0.019,0.040,0.085) + day * vec3(0.20,0.44,0.72);
  vec3 color = mix(surface, air, haze * (0.42 + 0.48 * day));
  return mix(color, skyEdge(d), pow(rim, 15.));
}

// 保持暗部不变。云顶、雪面与海上高光接近白色时逐渐压缩，保留纹理。
vec3 highlights(vec3 color) {
  vec3 excess = max(color - 0.80, 0.);
  return min(color, vec3(0.80)) + 0.20 * excess / (excess + 0.20);
}
`;

// 整球和大范围地表共用启动时绘制的聚居地灯光，随同一条晨昏线淡入。
const CITY_LIGHTS = /* glsl */`
uniform sampler2D uLights;
vec3 nightLights(vec2 uv, float lamp, float d) {
  float night = 1. - smoothstep(-0.24,0.03,d);
  // 复用更粗一级的纹理估计密集光源周围的散射，保留单个城市的亮芯。
  float glow = texture2D(uLights, uv, 2.).r;
  vec3 core = mix(vec3(1.,0.54,0.23), vec3(1.,0.88,0.66), sqrt(lamp))
            * (1. - exp(-lamp * 3.6));
  return (core + vec3(0.32,0.155,0.056) * glow * (1. - lamp)) * night;
}
`;

export const EARTH_FRAG = /* glsl */`
${SURFACE}
${LIMB}
${WEATHER}
${CITY_LIGHTS}
uniform sampler2D uMap;
uniform bool uClouds;
uniform bool uUrban;
uniform bool uDayNight;
uniform float uCloudRadius;
varying vec3 vEast;
varying vec3 vPosL;

// 以地球半径为单位，从地表向太阳发射射线，与云壳相交。转成经纬度时
// 只求相对经差，让跨日界线的采样保持连续。极点附近经圈随纬度收缩。
float cloudShadow(vec3 n, float d) {
  if (!uClouds || !uDayNight || d <= 0.) return 0.;
  vec3 east = normalize(vEast);
  vec3 north = cross(n,east);
  vec3 p = normalize(vPosL);
  float c = length(p.xz);
  float t = sqrt(d*d + uCloudRadius*uCloudRadius - 1.) - d;
  float up = 1. + t*d;
  float meridian = t*dot(north,uSunDir);
  float dx = atan(t*dot(east,uSunDir), up*c - meridian*p.y);
  float y = (up*p.y + meridian*c) / uCloudRadius;
  vec2 uv = vec2(vUv.x + dx / (2.*PI), 0.5 + asin(clamp(y,-1.,1.)) / PI);
  return cloudsAt(uv) * smoothstep(0.,0.09,d);
}
void main() {
  #include <logdepthbuf_fragment>
  vec3 n = normalize(vNormalW);
  vec3 v = normalize(vToEye);
  float mu = clamp(dot(n, v), 0., 1.);
  float d = uDayNight ? dot(n,uSunDir) : 0.85;
  float day = smoothstep(-0.13, 0.25, d);
  vec3 tex = texture2D(uMap, vUv).rgb;
  vec2 mask = texture2D(uLights, vUv).rg;
  float sea = mask.g;
  float shadow = cloudShadow(n, d);
  float diffuse = pow(max(0., d), 0.56);
  vec3 ground = tex * (0.058 + 0.14 * day + 0.91 * diffuse);
  ground *= 1. - 0.54 * shadow;
  ground *= mix(vec3(1.), vec3(0.80, 0.95, 1.06), sea);
  // 海面反射来自日光的镜像方向。昼夜关闭时只看底色。
  if (uDayNight && d > 0.) {
    float glint = clamp(dot(n, normalize(v + uSunDir)), 0., 1.);
    float rough = 0.26*pow(glint, 320.) + 0.12*pow(glint, 58.);
    ground += vec3(1.,0.98,0.93) * sea * (1. - shadow) * smoothstep(0.,0.18,d) * rough;
  }
  float dusk = exp(-pow(abs(d + 0.01) * 9., 2.));
  vec3 scatter = mix(vec3(0.009,0.019,0.046), vec3(0.031,0.078,0.145), day)
               + vec3(0.105,0.042,0.014) * dusk;
  vec3 cities = uUrban ? nightLights(vUv, mask.r, d) : vec3(0.);
  vec3 col = highlights(ground + cities + scatter);
  gl_FragColor = vec4(throughAir(col, mu, d), uFade);
}
`;

// 地表网格的局部 Y 轴沿窗口中心的法线。由相对球心的位置恢复每个顶点的法线，
// 避免用世界坐标相减时损失精度，也不用重复上传法线数组。
export const DETAIL_VERT = /* glsl */`
#include <common>
#include <logdepthbuf_pars_vertex>
uniform float uRadius;
varying vec2 vUv;
varying vec3 vNormalW;
varying vec3 vToEye;
void main() {
  vUv = uv;
  vNormalW = mat3(modelMatrix) * (position / uRadius + vec3(0.,1.,0.));
  vec4 mv = modelViewMatrix * vec4(position,1.);
  vToEye = -mv.xyz * mat3(viewMatrix);
  gl_Position = projectionMatrix * mv;
  #include <logdepthbuf_vertex>
}
`;

export const DETAIL_FRAG = /* glsl */`
${SURFACE}
${LIMB}
${CITY_LIGHTS}
uniform sampler2D uMap;
uniform vec4 uLightUV;
uniform float uLightWeight;
uniform bool uDayNight;
void main() {
  #include <logdepthbuf_fragment>
  vec3 n = normalize(vNormalW);
  float mu = clamp(dot(n,normalize(vToEye)),0.,1.);
  float d = uDayNight ? dot(n,uSunDir) : 0.85;
  float day = smoothstep(-0.13,0.25,d);
  // 大范围灯光过渡到窗口内单独绘制的街区。俯视保持原色，掠射时透过更厚的空气。
  float mist = smoothstep(0.15,1.,1. - mu);
  vec3 color = texture2D(uMap,vUv).rgb;
  if (uLightWeight > 0.) {
    vec2 uv = vUv * uLightUV.xy + uLightUV.zw;
    color += uLightWeight * nightLights(uv, texture2D(uLights,uv).r, d);
  }
  color *= 1. - mist * 0.22;
  color += mist * vec3(0.025,0.06,0.13) * (0.06 + 0.84 * day);
  gl_FragColor = vec4(throughAir(color, mu, d), uFade);
}
`;

export const CLOUD_FRAG = /* glsl */`
${SURFACE}
${WEATHER}
${LIMB}
uniform bool uDayNight;
varying vec3 vEast;
varying vec3 vPosL;
void main(){
  #include <logdepthbuf_fragment>
  vec3 n = normalize(vNormalW);
  float mu = clamp(dot(n, normalize(vToEye)),0.,1.);
  float d = uDayNight ? dot(n, uSunDir) : 0.85;
  float density = cloudsAt(vUv);
  // 用朝阳方向的邻近云量估计云脊受光，薄云透出海陆，厚云保留灰蓝阴面。
  vec3 east = normalize(vEast);
  vec2 stepUV = vec2(dot(east,uSunDir) / max(0.2,length(vPosL.xz)),
                     2. * dot(cross(n,east),uSunDir)) * 0.00094;
  float ridge = uDayNight ? density - cloudsAt(vUv + stepUV) : 0.;
  float sun = sqrt(max(0.,d));
  vec3 light = vec3(0.038,0.071,0.132) + vec3(0.91,0.91,0.89) * sun
             + vec3(0.30,0.14,0.061) * exp(-pow(abs(d-0.037) * 9., 2.));
  vec3 color = light * (0.83 + density * 0.31 + 0.41 * ridge);
  float alpha = smoothstep(0.018, 0.98, density) * (0.22 + 0.75 * smoothstep(-0.18,0.21,d));
  gl_FragColor = vec4(throughAir(highlights(color), mu, d), alpha * uFade);
}
`;

// 背面球壳：视线到球心的垂距决定散射强度，主体本身负责深度遮挡。
export const ATMOSPHERE_FRAG = /* glsl */`
${SURFACE}
${LIMB}
uniform bool uDayNight;
uniform float uShell;
void main() {
  #include <logdepthbuf_fragment>
  vec3 v = normalize(vToEye);
  vec3 n = normalize(vNormalW);
  float cs = dot(n, v);
  float altitude = max(0., uShell * sqrt(max(0., 1. - cs*cs)) - 1.);
  float d = uDayNight ? dot(normalize(n-v*cs),uSunDir) : 0.8;
  vec3 radiance = skyEdge(d);
  vec3 bands = vec3(0.10,0.34,0.64) * exp(-altitude*78.)
             + vec3(0.88,0.61,0.29) * exp(-altitude*226.)
             + vec3(0.02,0.05,0.07) * exp(-altitude*29.);
  gl_FragColor = vec4(radiance * bands, uFade);
}
`;
