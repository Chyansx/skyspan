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

// 轨道地球与地表网格使用相同的掠射光，和外侧大气壳在地平线接合。
const LIMB = /* glsl */`
vec3 limbLight(float mu, float d, float day) {
  float rim = pow(1. - mu, 3.25);
  vec3 air = vec3(0.29,0.56,0.92) * rim * (0.045 + 0.56 * smoothstep(-0.24,0.51,d));
  return air + vec3(0.55,0.77,0.92) * pow(1. - mu, 12.) * day;
}
`;

// 整球和大范围地表共用启动时绘制的聚居地灯光，随同一条晨昏线淡入。
const CITY_LIGHTS = /* glsl */`
uniform sampler2D uLights;
vec3 nightLights(vec2 uv, float d) {
  float lamp = texture2D(uLights, uv).r;
  float night = 1. - smoothstep(-0.24,0.03,d);
  return mix(vec3(1.,0.45,0.14), vec3(1.,0.83,0.50), lamp)
       * (1. - exp(-lamp * 2.4)) * night;
}
`;

export const EARTH_FRAG = /* glsl */`
${LIMB}
${SURFACE}
${WEATHER}
${CITY_LIGHTS}
uniform sampler2D uMap;
uniform bool uClouds;
uniform bool uDayNight;
void main() {
  #include <logdepthbuf_fragment>
  vec3 n = normalize(vNormalW);
  vec3 v = normalize(vToEye);
  vec3 l = uSunDir;
  float mu = clamp(dot(n, v), 0., 1.);
  float d = uDayNight ? dot(n,l) : 0.85;
  float day = smoothstep(-0.13, 0.25, d);
  vec3 tex = texture2D(uMap, vUv).rgb;
  float sea = smoothstep(0.06, 0.135, tex.b-tex.g);
  float shadow = uClouds ? cloudsAt(vUv + vec2(0.00085, -0.00064)) : 0.;
  float diffuse = pow(max(d, 0.), 0.53);
  vec3 ground = tex * (0.018 + 0.15 * day + 0.95 * diffuse);
  ground *= 1. - 0.45 * shadow;
  ground *= mix(vec3(1.), vec3(0.93, 0.97, 1.02), sea);
  float glint = max(0., dot(n, normalize(v + l)));
  ground += vec3(0.88,0.93,1.) * sea * (1. - shadow) * smoothstep(0.,0.21,d)
          * (0.22*pow(glint, 250.) + 0.14*pow(glint, 42.));
  // 薄暮及夜间城市，光斑随太阳落下逐渐显现。
  vec3 cities = nightLights(vUv, d);
  float dusk = exp(-pow(abs(d + 0.01) * 8., 2.));
  vec3 atmo = vec3(0.011,0.026,0.066) * (1. - day)
            + vec3(0.038,0.081,0.147) * day
            + vec3(0.12,0.05,0.020) * dusk;
  float rim = pow(1. - mu, 3.25);
  vec3 col = ground + cities + atmo * (0.78 + 0.95*rim) + limbLight(mu, d, day);
  gl_FragColor = vec4(col, uFade);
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
    color += uLightWeight * nightLights(uv, d);
  }
  color *= 1. - mist * 0.48;
  color += mist * vec3(0.055,0.12,0.24) * (0.06 + 0.84 * day);
  gl_FragColor = vec4(color + limbLight(mu, d, day), uFade);
}
`;

export const CLOUD_FRAG = /* glsl */`
${SURFACE}
${WEATHER}
uniform bool uDayNight;
void main(){
  #include <logdepthbuf_fragment>
  vec3 n = normalize(vNormalW);
  float mu = max(0., dot(n, normalize(vToEye)));
  float d = uDayNight ? dot(n, uSunDir) : 0.85;
  float density = cloudsAt(vUv);
  float brightness = max(d,0.);
  vec3 light = vec3(0.038,0.073,0.135) + vec3(0.85,0.86,0.88) * sqrt(brightness)
             + vec3(0.23,0.12,0.055) * exp(-pow(abs(d-0.055) * 7., 2.));
  vec3 color = light * (0.78 + density * 0.38) + vec3(0.13,0.2,0.35) * (1. - mu) * brightness;
  float alpha = smoothstep(0.01, 0.95, density) * (0.18 + 0.77 * smoothstep(-0.18,0.21,d));
  gl_FragColor = vec4(color, alpha * uFade);
}
`;

// 背面球壳：视线到球心的垂距决定散射强度，主体本身负责深度遮挡。
export const ATMOSPHERE_FRAG = /* glsl */`
${SURFACE}
uniform bool uDayNight;
uniform float uShell;
void main() {
  #include <logdepthbuf_fragment>
  vec3 v = normalize(vToEye);
  vec3 n = normalize(vNormalW);
  float cs = dot(n, v);
  float altitude = max(0., uShell * sqrt(max(0., 1. - cs*cs)) - 1.);
  float d = uDayNight ? dot(normalize(n-v*cs),uSunDir) : 0.8;
  float day = smoothstep(-0.28,0.52,d);
  vec3 glow = vec3(0.082,0.29,0.63) * exp(-altitude*58.)
            + vec3(0.54,0.79,1.) * exp(-altitude*202.);
  glow += vec3(0.08,0.2,0.45) * exp(-altitude*23.) * 0.145;
  gl_FragColor = vec4(glow * (0.095 + 0.76 * day), uFade);
}
`;
