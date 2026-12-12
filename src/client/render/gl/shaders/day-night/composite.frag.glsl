#version 300 es
precision highp float;

uniform sampler2D uSceneTex;
uniform sampler2D uLightTex;
uniform float uAmbient;

// SovNation's day/night cycle. uSunMode 0: one ambient for the whole map
// (uAmbient). 1: the real sun: each point of the map is lit by where the
// sun stands over the Earth (subsolar longitude uSun.x, declination uSun.y,
// radians); the map is read as an equirectangular Earth.
uniform int uSunMode;
uniform vec2 uSun;
uniform mat3 uCamera; // world → clip
uniform vec2 uMapSize;
uniform float uNightAmbient;

in vec2 vUV;
out vec4 fragColor;

const float PI = 3.14159265;
// 4×4 Bayer matrix for a dithered pixel terminator.
const float BAYER[16] = float[16](0.0, 8.0, 2.0, 10.0, 12.0, 4.0, 14.0, 6.0,
                                  3.0, 11.0, 1.0, 9.0, 15.0, 7.0, 13.0, 5.0);

void main() {
  vec3 scene = texture(uSceneTex, vUV).rgb;
  vec3 light = texture(uLightTex, vUV).rgb;

  float ambient = uAmbient;
  vec3 tint = vec3(1.0);
  vec2 ndc = vUV * 2.0 - 1.0;
  vec2 world = (ndc - vec2(uCamera[2][0], uCamera[2][1])) /
               vec2(uCamera[0][0], uCamera[1][1]);
  bool onMap = all(greaterThanEqual(world, vec2(0.0))) &&
               all(lessThan(world, uMapSize));
  if (uSunMode == 1 && onMap) {
    vec2 w = world / uMapSize;
    float lon = w.x * 2.0 * PI - PI;
    float lat = (0.5 - w.y) * PI;
    float cosZ = sin(lat) * sin(uSun.y) + cos(lat) * cos(uSun.y) * cos(lon - uSun.x);
    // Day above the horizon, night below, a dithered twilight band.
    float day = clamp((cosZ + 0.1) / 0.2, 0.0, 1.0);
    // Pixel-art terminator: a 4-level ramp, ordered-dithered in 3px
    // screen pixels so it reads as pixel art at every zoom.
    ivec2 b = ivec2(mod(floor(gl_FragCoord.xy / 3.0), 4.0));
    float threshold = (BAYER[b.y * 4 + b.x] + 0.5) / 16.0;
    float level = floor(day * 4.0) / 4.0;
    if (fract(day * 4.0) > threshold) level += 0.25;
    level = clamp(level, 0.0, 1.0);
    ambient = mix(uNightAmbient, 1.0, level);
    // Night is a deep mauve blue; twilight warms to bordeaux and gold.
    vec3 nightTint = vec3(0.62, 0.55, 1.0);
    vec3 duskTint = vec3(1.18, 0.82, 0.78);
    float dusk = 1.0 - abs(level - 0.5) * 2.0;
    tint = mix(nightTint, vec3(1.0), level);
    tint = mix(tint, duskTint, dusk * 0.6);
  }

  // Lights scale inversely with ambient: invisible by day, full at night.
  vec3 illumination = min(vec3(ambient) * tint + light * (1.0 - ambient), vec3(1.2));
  fragColor = vec4(scene * illumination, 1.0);
}
