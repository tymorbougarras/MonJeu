#version 300 es
precision highp float;

uniform sampler2D uSceneTex;
uniform sampler2D uLightTex;
uniform float uAmbient;

// SovNation's day/night cycle. uSunMode 0: one light level for the whole
// map (uAmbient). 1: the real sun: each point of the map is lit by where the
// sun stands over the Earth (subsolar longitude uSun.x, declination uSun.y,
// radians); the map is read as an equirectangular Earth.
uniform int uSunMode;
uniform vec2 uSun;
uniform mat3 uCamera; // world → clip
uniform vec2 uMapSize;
uniform float uNightAmbient;
uniform int uSmooth; // 1 on the globe: a soft terminator, no bands

in vec2 vUV;
out vec4 fragColor;

const float PI = 3.14159265;

// Night keeps the map readable: instead of going black, colours turn to a
// moonlit version of themselves — darker, but more saturated, with lifted
// shadows — so every country still shows its colours.
vec3 moonlit(vec3 c) {
  float l = dot(c, vec3(0.299, 0.587, 0.114));
  vec3 vivid = mix(vec3(l), c, 1.3);
  // Blue is held back so the sea goes to a dark slate, not navy; warm
  // colours (land, countries) keep more of themselves.
  vec3 moon = vivid * vec3(0.52, 0.5, 0.55) + vec3(0.025, 0.025, 0.04);
  return clamp(moon, 0.0, 1.0);
}

void main() {
  vec3 scene = texture(uSceneTex, vUV).rgb;
  vec3 light = texture(uLightTex, vUV).rgb;

  // 1 = full day, 0 = full night.
  float level = clamp((uAmbient - uNightAmbient) / (1.0 - uNightAmbient), 0.0, 1.0);
  float dusk = 0.0;
  vec2 ndc = vUV * 2.0 - 1.0;
  vec2 world = (ndc - vec2(uCamera[2][0], uCamera[2][1])) /
               vec2(uCamera[0][0], uCamera[1][1]);
  bool onMap = all(greaterThanEqual(world, vec2(0.0))) &&
               all(lessThan(world, uMapSize));
  if (uSunMode == 1) {
    if (!onMap) {
      fragColor = vec4(scene, 1.0);
      return;
    }
    vec2 w = world / uMapSize;
    float lon = w.x * 2.0 * PI - PI;
    float lat = (0.5 - w.y) * PI;
    float cosZ = sin(lat) * sin(uSun.y) + cos(lat) * cos(uSun.y) * cos(lon - uSun.x);
    // Summer light: the day reaches past the geometric horizon (long
    // twilights), so more of the Earth is lit than dark.
    float day = clamp((cosZ + 0.32) / 0.24, 0.0, 1.0);
    if (uSmooth == 1) {
      // On the ball: a soft, continuous twilight.
      level = smoothstep(0.0, 1.0, day);
      dusk = (1.0 - abs(day - 0.5) * 2.0) * 0.6;
    } else {
      // Pixel-art terminator: five clean bands, no dithering noise.
      level = floor(day * 5.0 + 0.5) / 5.0;
      // A warm band where the sun sets or rises.
      dusk = 1.0 - abs(day - 0.5) * 2.0;
      dusk = step(0.2, dusk) * dusk;
    }
  }

  vec3 lit = mix(moonlit(scene), scene, level);
  // Sunset glow: champagne and rose on the dusk bands.
  lit *= mix(vec3(1.0), vec3(1.12, 0.94, 0.86), dusk * 0.7);
  // City lights glow only in the dark.
  // Where many meet they level off, so a crowded coast isn't washed out.
  lit += light / (1.0 + 0.35 * light) * (1.0 - level) * 0.62;
  fragColor = vec4(min(lit, vec3(1.0)), 1.0);
}
