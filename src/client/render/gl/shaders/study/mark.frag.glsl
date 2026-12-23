#version 300 es
precision highp float;

uniform sampler2D uPalette;
uniform sampler2D uAtlas;            // the icons, one column a kind
uniform float uDpr;
uniform float uLocalPlayerID;
uniform float uTime;

in vec2 vAt;
flat in vec4 vWhat;
flat in vec4 vWhose;

out vec4 fragColor;

//#pin

// The number of a line, after a plus when it is that of all the others.
float lineFigure(vec2 at, int number, bool more) {
  if (!more) return pinFigure(at, number);
  if (at.x >= 6.0) return pinFigure(at - vec2(6.0, 0.0), number);
  vec2 off = abs(floor(at) - vec2(2.0, 3.0));
  return min(off.x, off.y) < 0.5 && max(off.x, off.y) < 2.5 ? 1.0 : 0.0;
}

void main() {
  float size = vWhat.x;
  int kind = int(vWhat.y + 0.5);
  float stage = vWhat.z;
  int number = int(vWhat.w + 0.5);
  bool line = vWhose.w > 0.5;
  float r = 0.5 * size - 1.2;
  float grown = stage > 1.5 && !line ? 1.0 : 0.0;
  vec2 cell = 0.5 + (vAt + vec2(0.0, grown * r * 0.2)) / (r * (2.0 - 0.3 * grown));
  vec2 inside = step(vec2(0.0), cell) * step(cell, vec2(1.0));
  float icon = texture(uAtlas, vec2((float(kind) + clamp(cell.x, 0.0, 1.0)) / float(ATLAS_COLS), cell.y)).a;
  int owner = int(vWhose.x + 0.5);
  Pin pin = Pin(kind, r, line ? r : r + PIN_POINT * size, 1.0, line ? 1.0 : stage,
                int(vWhose.y), fract(vWhose.y), uTime, 0.0,
                texelFetch(uPalette, ivec2(owner, 0), 0).rgb,
                line || owner == int(uLocalPlayerID) ? 1.0 : 0.0,
                smoothstep(0.2, 0.75, icon) * inside.x * inside.y);
  bool more = vWhose.w > 1.5;
  vec4 c = more ? vec4(0.0) : drawPin(pin, vAt);

  if (line) {
    // Beside its head: light figures with a dark edge, whole pixels.
    float one = max(1.0, floor(1.45 * uDpr + 0.5)) / uDpr;
    vec2 at = (vAt - vec2(0.5 * size + 2.5, -3.5 * one)) / one;
    float lit = lineFigure(at, number, more);
    float edge = 0.0;
    for (int i = 0; i < 9; i++) edge = max(edge, lineFigure(at + vec2(i % 3 - 1, i / 3 - 1), number, more));
    vec4 text = vec4(mix(vec3(0.07, 0.055, 0.11), vec3(1.0, 0.985, 0.95), lit), 1.0) * edge;
    c = text + c * (1.0 - text.a);
  } else {
    c = pinMarks(c, vAt, r, pin.ring, number);
  }
  if (c.a <= 0.004) discard;
  fragColor = vec4(c.rgb / c.a, c.a * vWhose.z);
}
