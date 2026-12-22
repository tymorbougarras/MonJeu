#version 300 es
precision highp float;

uniform sampler2D uCrane;  // colours times their alpha
uniform float uShow;       // 0..1
uniform float uNow;

in vec2 vAt;
flat in float vFirst;
flat in float vRise;
flat in float vDay;
flat in float vSeed;
out vec4 fragColor;

void main() {
  // Growing: its feet are there first.
  if (vAt.y < float(TALL) - vRise) discard;
  // Whole pixels with an edge one screen pixel wide, whatever the zoom.
  vec2 at = vAt - 0.5;
  vec2 to = floor(at) + clamp((fract(at) - 0.5) / fwidth(vAt) + 0.5, 0.0, 1.0) + 0.5;
  to = clamp(to, vec2(0.5), vec2(WIDE, TALL) - 0.5);
  vec4 c = texture(uCrane, (to + vec2(vFirst, 0.0)) / vec2(WIDE * FRAMES, TALL));
  if (c.a < 0.02) discard;
  ivec2 texel = ivec2(clamp(vAt, vec2(0.0), vec2(WIDE, TALL) - 0.5));
  float kind = texelFetch(uCrane, texel + ivec2(vFirst, 0), 0).a * 255.0;
  bool lamp = kind > 253.5 && kind < 254.5;
  if (lamp && vDay < 0.5) {
    c.rgb = fract(uNow * 0.4 + vSeed) < 0.5 ? vec3(1.0, 0.36, 0.28) : vec3(0.42, 0.12, 0.14);
  } else {
    // The same night as on the houses (standing.frag.glsl).
    float l = dot(c.rgb, vec3(0.299, 0.587, 0.114));
    vec3 moon = mix(vec3(l), c.rgb, 1.3) * vec3(0.52, 0.5, 0.55) + vec3(0.025, 0.025, 0.04) * c.a;
    c.rgb = mix(clamp(moon, 0.0, 1.0), c.rgb, vDay);
  }
  fragColor = vec4(c.rgb / max(c.a, 0.01), c.a * uShow);
}
