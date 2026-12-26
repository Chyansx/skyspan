// 地球共用的云量采样。地面投影与云壳使用同一场，开关云层也会移除投影。
const WEATHER = /* glsl */`
uniform sampler2D uWeather;
uniform float uTime;
float cloudsAt(vec2 uv) {
  float drift = uTime * 0.00017;
  vec2 wind = vec2(drift * (0.85 + 0.15 * cos(uv.y * 18.0)), 0.0);
  float water = texture2D(uWeather, uv + wind).r;
  float cirrus = texture2D(uWeather, uv * vec2(3., 1.6) - wind * 0.54).r;
  return min(1., water * (0.83 + 0.32 * cirrus) + 0.19 * cirrus);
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

export const EARTH_FRAG = /* glsl */`
${SURFACE}
${WEATHER}
uniform sampler2D uMap;
uniform sampler2D uLights;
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
  ground *= mix(vec3(1.), vec3(0.89, 0.94, 1.05), sea);
  float glint = max(0., dot(n, normalize(v + l)));
  ground += vec3(0.88,0.93,1.) * sea * (1. - shadow) * smoothstep(0.,0.21,d)
          * (0.26*pow(glint, 215.) + 0.17*pow(glint, 34.));
  // 薄暮及夜间城市，光斑随太阳落下逐渐显现。
  float sunSet = 1. - smoothstep(-0.24,0.03,d);
  float lamp = texture2D(uLights, vUv).r;
  vec3 cities = mix(vec3(1.,0.45,0.14), vec3(1.,0.83,0.50), lamp)
              * (1. - exp(-lamp * 2.4)) * sunSet;
  float dusk = exp(-pow(abs(d + 0.01) * 8., 2.));
  vec3 atmo = vec3(0.011,0.026,0.066) * (1. - day)
            + vec3(0.026,0.073,0.15) * day
            + vec3(0.12,0.05,0.020) * dusk;
  float rim = pow(1. - mu, 2.7);
  vec3 airLight = vec3(0.26,0.59,1.0) * rim * (0.09 + 0.64 * smoothstep(-0.24,0.51,d));
  airLight += vec3(0.47,0.8,1.) * pow(1. - mu, 9.) * day;
  vec3 col = ground + cities + atmo * (0.78 + rim) + airLight;
  gl_FragColor = vec4(col, uFade);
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
  vec3 glow = vec3(0.046,0.23,0.61) * exp(-altitude*35.)
            + vec3(0.32,0.68,1.) * exp(-altitude*145.);
  glow += vec3(0.11,0.16,0.55) * exp(-altitude*18.) * 0.15;
  gl_FragColor = vec4(glow * (0.095 + 0.76 * day), uFade);
}
`;
