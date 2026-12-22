#version 300 es
precision highp float;

// The map on the ball: its relief lit by the game's own sun, sunlight on the
// sea, the shadows of the clouds, the lights of the cities at night. At curl
// 0 it is the very picture day-night/composite.frag.glsl makes of the flat map.

#include_noise

const float PI = 3.14159265;
const float EDGE = 0.0098;   // the map's dark margins, as in sheet.glsl

uniform sampler2D uSkin;     // the map in plain daylight, row 0 at the south
uniform sampler2D uRelief;
uniform sampler2D uLights;   // as uSkin
uniform sampler2D uClouds;
uniform float uCurl;
uniform int uSunMode;        // 0 always day, 1 the sun, 2 always night
uniform float uNight;        // 0 when the flat map has no night: it comes with the ball
uniform vec3 uSun;           // on the ball
uniform vec3 uSunView;       // as the viewer sees it
uniform float uTime;
uniform float uCloudy;       // 0..1
uniform float uSeam;
uniform float uSolid;
uniform int uStyle;          // 0 atlas, 1 dossier, 2 crise
uniform float uPixel;        // canvas px per drawn pixel
uniform int uFine;           // 0 on a slow PC: no long shadows, no aurora

in vec2 vMap;
in vec2 vSheet;
in vec3 vFacing;
out vec4 fragColor;

vec3 moonlit(vec3 c) {
  float l = dot(c, vec3(0.299, 0.587, 0.114));
  vec3 vivid = mix(vec3(l), c, 1.3);
  return clamp(vivid * vec3(0.52, 0.5, 0.55) + vec3(0.025, 0.025, 0.04), 0.0, 1.0);
}

vec3 accent() {
  return uStyle == 1 ? vec3(1.0, 0.84, 0.50)
       : uStyle == 2 ? vec3(1.0, 0.68, 0.24)
                     : vec3(0.74, 0.90, 1.0);
}

// The back of the sheet, seen while it curls: glass, paper, or a grid.
vec3 underside() {
  vec3 ground = uStyle == 1 ? vec3(0.80, 0.68, 0.46)
              : uStyle == 2 ? vec3(0.10, 0.09, 0.08)
                            : vec3(0.15, 0.23, 0.37);
  vec3 ink = uStyle == 1 ? vec3(0.45, 0.30, 0.16)
           : uStyle == 2 ? vec3(1.0, 0.66, 0.2)
                         : vec3(0.5, 0.7, 1.0);
  vec2 g = abs(fract(vSheet * vec2(24.0, 12.0)) - 0.5);
  vec2 w = fwidth(vSheet * vec2(24.0, 12.0));
  float line = max(smoothstep(0.5 - w.x * 1.4, 0.5 - w.x * 0.4, g.x),
                   smoothstep(0.5 - w.y * 1.4, 0.5 - w.y * 0.4, g.y));
  return mix(ground, ink, line * 0.35) * (0.5 + 0.5 * abs(vFacing.z));
}

// The map's last rows are hardly a circle on the ball: whatever floats there
// would be drawn out into spokes. The sea is averaged round the pole instead,
// as wide as it is high, and its rows sway so that the ice keeps a ragged edge.
vec3 polarSea(vec3 here, vec2 at, float brink, float lod, float cl, vec3 E, float polar) {
  float sway = (fbm3(E * 13.0) - 0.48) * 0.05 * polar;
  float v = clamp(at.y + sway, 0.004, 0.996);
  float reach = min(0.45, 0.014 / max(cl, 0.02));
  vec4 sum = vec4(here, 1.0) * 0.001;
  for (int i = -6; i <= 6; i++) {
    float u = clamp(fract(at.x + float(i) / 6.0 * reach), brink, 1.0 - brink);
    float water = 1.0 - smoothstep(0.2, 0.6, textureLod(uRelief, vec2(u, v), 0.0).a);
    sum += vec4(textureLod(uSkin, vec2(u, 1.0 - v), lod).rgb, 1.0) * water;
  }
  return sum.rgb / sum.a;
}

void main() {
  if (!gl_FrontFacing) {
    fragColor = vec4(underside(), uSolid);
    return;
  }
  float round_ = smoothstep(0.0, 0.7, uCurl);
  float cap = 0.03 * smoothstep(0.15, 0.6, uCurl);
  // Where the edges are welded, the smaller copies of the map would let its
  // dark margins in: stay two of their pixels away.
  vec2 texel = vMap * vec2(textureSize(uSkin, 0));
  float wide = sqrt(max(dot(dFdx(texel), dFdx(texel)), dot(dFdy(texel), dFdy(texel))));
  float v = clamp(vMap.y, cap, 1.0 - cap);
  // The frame of the map widens toward the poles.
  float frame = max(EDGE, 0.002 + 0.00054 / max(0.01, min(v, 1.0 - v)));
  float brink = mix(uCurl * EDGE, frame, round_) + round_ * 2.0 * max(1.0, wide) / float(textureSize(uSkin, 0).x);
  brink = min(brink, 0.4);
  vec2 at = vec2(clamp(vMap.x, brink, 1.0 - brink), v);
  vec3 base = texture(uSkin, vec2(at.x, 1.0 - at.y)).rgb;
  vec4 ground = texture(uRelief, at);
  float land = ground.a;

  // The sheet goes all the way round, the map without its margins with it.
  float lon = (vSheet.x - 0.5) * 2.0 * PI;
  float lat = (0.5 - vMap.y) * PI;
  float cl = cos(lat), sl = sin(lat), co = cos(lon), so = sin(lon);
  vec3 E = vec3(cl * so, sl, cl * co);
  float polar = smoothstep(1.28, 1.46, abs(lat)) * round_;
  if (polar > 0.0 && land < 0.5) {
    base = mix(base, polarSea(base, at, brink, log2(max(1.0, wide)), cl, E, polar), polar);
  }
  vec3 T = vec3(co, 0.0, -so);
  vec3 B = vec3(-sl * so, cl, -sl * co);
  float across = max(0.45, cl);

  // How much of the day is left there. The flat map's five bands melt into
  // one soft twilight as the sheet curls.
  float height = dot(E, uSun);
  float banded = floor(clamp((height + 0.32) / 0.24, 0.0, 1.0) * 5.0 + 0.5) / 5.0;
  float glow = 1.0 - abs(clamp((height + 0.32) / 0.24, 0.0, 1.0) - 0.5) * 2.0;
  glow = step(0.2, glow) * glow;
  float day = mix(banded, smoothstep(-0.20, 0.16, height), round_);
  float dusk = mix(glow, exp(-pow(height / 0.11, 2.0)), round_);
  if (uSunMode != 1) {
    day = uSunMode == 0 ? 1.0 : 0.0;
    dusk = 0.0;
  }

  float asked = max(uNight, round_);
  day = mix(1.0, day, asked);
  dusk *= asked;

  // The relief, in that light. `slope` goes up toward the east and the north.
  vec2 slope = (ground.rg - 0.5) * vec2(1.0 / across, 1.0);
  vec3 n = normalize(E - (T * slope.x + B * slope.y) * 5.5);
  vec3 to = normalize(uSun + E * 0.35);
  float level = clamp(dot(E, to), 0.0, 1.0);
  float lean = clamp(dot(n, to), 0.0, 1.0) - level;
  float relief = 1.0 + lean * 1.7;
  if (uFine == 1 && round_ > 0.0) {
    // Ranges cast long shadows where the sun is low.
    vec2 way = vec2(dot(uSun, T) / across * 0.5, -dot(uSun, B));
    way = normalize(way + 1e-5) / vec2(2060.0, 1030.0) * 1.8;
    float shade = 0.0;
    for (int i = 1; i <= 4; i++) {
      float f = float(i) * 1.3;
      shade = max(shade, textureLod(uRelief, at + way * f, 0.0).b - ground.b -
                             f * 0.012 * max(0.4, height + 0.3));
    }
    relief *= 1.0 - clamp(shade * 3.0, 0.0, 0.32);
  }
  // Never black: a slope in the shade still belongs to its country.
  relief = mix(1.0, max(relief, 0.58), round_);

  vec3 sunlit = base * relief * mix(1.0, 0.62 + 0.52 * level, round_);
  // Snow and bare rock on the heights.
  sunlit += vec3(0.10, 0.11, 0.12) * smoothstep(0.35, 0.8, ground.b) * land * round_;
  vec3 night = moonlit(base) * mix(1.0, 0.74 * (1.0 + lean * 0.8), round_);
  vec3 col = mix(night, sunlit, day);
  col *= mix(vec3(1.0), mix(vec3(1.12, 0.94, 0.86), vec3(1.22, 0.92, 0.74), round_),
             dusk * 0.7);

  // A path of sunlight on the sea, broken into pixels that come and go.
  float sea = (1.0 - smoothstep(0.2, 0.7, land)) * round_ * day;
  if (sea > 0.0) {
    float shine = clamp(dot(normalize(vFacing), normalize(uSunView + vec3(0, 0, 1))), 0.0, 1.0);
    float path = pow(shine, 70.0) * 0.8 + pow(shine, 14.0) * 0.35;
    float spark = hash31(vec3(floor(vMap * 824.0), floor(uTime * 3.0)));
    float lit = pow(shine, 220.0) * 0.45 + pow(shine, 8.0) * 0.10 +
                path * step(1.0 - path * 0.30, spark) * 0.65;
    col += vec3(1.0, 0.93, 0.78) * sea * lit * (uStyle == 1 ? 0.34 : 0.75);
  }

  if (uCloudy > 0.0) {
    vec2 off = vec2(dot(uSun, T) / across / (2.0 * PI), -dot(uSun, B) / PI) * 0.05;
    float c = texture(uClouds, vSheet + off).r;
    col *= 1.0 - 0.34 * step(0.45, c) * day * uCloudy;
  }

  // The cities. On the ball their glow gets a bright heart, one drawn pixel
  // here and there, so a coast reads as a string of lights.
  vec3 lamps = texture(uLights, vec2(at.x, 1.0 - at.y)).rgb;
  float lamp = max(lamps.r, max(lamps.g, lamps.b));
  float grain = hash31(vec3(floor(vMap * vec2(1030.0, 515.0)), 7.0));
  vec3 warm = mix(lamps, vec3(1.0, 0.80, 0.46) * lamp, round_ * 0.7);
  float heart = smoothstep(0.24, 0.70, lamp) * step(0.76, grain);
  // From space the ships' lamps are lost at sea.
  float ashore = mix(1.0, smoothstep(0.05, 0.4, land), round_);
  col += (warm * mix(0.55, 0.40, round_) + vec3(1.0, 0.82, 0.48) * heart * round_ * 0.62) *
         ashore * (1.0 - day) * (uStyle == 1 ? mix(1.0, 0.4, round_) : 1.0);

  float rim = 1.0 - clamp(vFacing.z, 0.0, 1.0);
  if (uFine == 1 && uStyle != 1 && round_ > 0.0 && abs(lat) > 1.05) {
    float ring = smoothstep(0.0, 0.05, abs(lat) - 1.12) * smoothstep(0.22, 0.12, abs(lat) - 1.12);
    float veil = pow(fbm3(vec3(so * 4.0, co * 4.0 + lat * 6.0, uTime * 0.25)), 1.5) * 2.4;
    col += mix(vec3(0.15, 0.95, 0.55), vec3(0.5, 0.35, 1.0), smoothstep(1.15, 1.3, abs(lat))) *
           ring * veil * (1.0 - day) * 0.6 * round_;
  }

  if (uStyle == 0) {
    vec3 air = mix(vec3(0.10, 0.16, 0.36), vec3(0.55, 0.80, 1.0), day);
    col = mix(col, air, pow(rim, 3.2) * 0.8 * round_);
  } else if (uStyle == 1) {
    // Engraved: ink lines that thicken with the dark.
    float grey = dot(col, vec3(0.33, 0.5, 0.17));
    col = mix(col, vec3(grey) * vec3(1.12, 0.98, 0.76), 0.18 * round_);
    vec3 plain = base * vec3(1.02, 0.95, 0.80) * relief * mix(0.80, 1.0, day);
    col = mix(col, plain, 0.50 * round_);
    float dark = clamp((1.0 - day) * 0.74 + rim * rim * 0.65 - 0.14, 0.0, 1.0) * round_;
    // Too thin a line would break up into dashes: none at all, then.
    dark *= step(0.16, dark);
    vec2 f = gl_FragCoord.xy / uPixel;
    float a = abs(fract((f.x + f.y) / 3.6) - 0.5) * 2.0;
    float b = abs(fract((f.x - f.y) / 3.6) - 0.5) * 2.0;
    float ink = step(0.01, dark) * max(step(1.0 - dark * 0.62, a), step(1.35 - dark * 0.75, b));
    col = mix(col, vec3(0.17, 0.10, 0.06), ink * 0.58);
  } else {
    float grey = dot(col, vec3(0.33, 0.5, 0.17));
    col = mix(col, vec3(grey) * vec3(1.02, 0.98, 0.92), 0.28 * round_);
    vec2 g = vec2(vSheet.x * 24.0, vSheet.y * 12.0);
    vec2 w = fwidth(g);
    vec2 line = smoothstep(w * 1.1, w * 0.2, abs(fract(g + 0.5) - 0.5));
    col += accent() * max(line.x * step(abs(lat), 1.45), line.y) * 0.19 * round_;
    float sweep = fract(lon / (2.0 * PI) + uTime * 0.03);
    col += accent() * pow(sweep, 18.0) * 0.26 * round_;
    col += accent() * pow(rim, 3.5) * 0.55 * round_;
  }

  // The weld: a line of light where the two edges of the map meet.
  if (uSeam > 0.0) {
    float d = min(vSheet.x, 1.0 - vSheet.x);
    col += accent() * uSeam * (exp(-d * 260.0) + 0.35 * exp(-d * 40.0));
  }
  fragColor = vec4(col, uSolid);
}
