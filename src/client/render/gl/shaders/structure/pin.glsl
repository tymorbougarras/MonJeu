// A pin: a solid head in the colour of its family, a white icon on it, a dark
// edge and a point that touches the building it speaks of. The same on the
// map and, larger, in the study view. Lengths are in CSS pixels, from the
// middle of the head, y down.

//#figures

bool pinDefends(int kind) {
  return kind == 3 || kind == 4 || kind == 8;
}

// Economy, defence, missiles, resources: the menus of the build bar.
vec3 pinFamily(int kind) {
  if (pinDefends(kind)) return vec3(0.13, 0.36, 0.78);
  if (kind == 5) return vec3(0.80, 0.13, 0.15);
  if (kind >= 9) return vec3(0.05, 0.52, 0.42);
  return vec3(0.83, 0.43, 0.03);
}

float pinWedge(vec2 p, float wide, float far) {
  vec2 n = normalize(vec2(far, wide));
  return max(dot(vec2(abs(p.x), p.y - far), n), -p.y);
}

// Each family has its own shape too. `r`: how far the head reaches.
float pinHead(int kind, vec2 p, float r) {
  if (pinDefends(kind)) {
    // A shield: square shoulders, a round chin.
    vec2 q = abs(p + vec2(0.0, r * 0.5)) - vec2(r * 0.94, r * 0.45) + r * 0.2;
    float top = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r * 0.2;
    return p.y < -r * 0.1 ? top : length(vec2(abs(p.x) + r * 0.2, p.y + r * 0.1)) - r * 1.14;
  }
  vec2 q = abs(p);
  // Missiles: eight sides, a stop sign. Resources: six, a crystal.
  if (kind == 5) return max(max(q.x, q.y), (q.x + q.y) * 0.7071) - r * 0.96;
  if (kind >= 9) return max(q.y * 0.866 + q.x * 0.5, q.x) - r * 0.95;
  return length(p) - r;
}

// With its point, `far` from the middle; `way`: 1 down, -1 up.
float pinShape(int kind, vec2 p, float r, float far, float way) {
  float from = r * 0.6;
  return min(pinHead(kind, p, r), pinWedge(vec2(p.x, p.y * way - from), from, far - from));
}

struct Pin {
  int kind;
  float r;       // of the head, its dark edge left out
  float far;     // from its middle to its point
  float way;     // 1: the point is down, -1: up
  float stage;
  int ring;      // StructureRings.ts
  float lit;     // how much of the ring is
  float time;    // seconds
  float taken;   // 0, or how far its capture is, 0 to 1
  vec3 country;
  float mine;
  float icon;    // the icon's, there
};

float pinInk(float d) {
  return clamp(0.5 - d * uDpr, 0.0, 1.0);
}

// Premultiplied.
vec4 drawPin(Pin pin, vec2 p) {
  const vec3 INK = vec3(0.07, 0.055, 0.11);
  const vec3 LIGHT = vec3(1.0, 0.985, 0.95);
  float d = pinShape(pin.kind, p, pin.r, pin.far, pin.way);
  float face = pinHead(pin.kind, p, pin.r);
  float edge = pinInk(d - 1.2);
  float shade = 0.42 * (1.0 - smoothstep(-0.5, 2.6, pinShape(pin.kind, p - vec2(1.1, 1.6), pin.r + 1.0, pin.far, pin.way)));

  vec3 family = pinFamily(pin.kind);
  bool off = pin.ring == OUTAGE || pin.ring == POWER_CUT;
  if (off) family = vec3(0.23, 0.23, 0.28);
  if (pin.ring == CLOSED) family = mix(vec3(dot(family, vec3(0.3, 0.59, 0.11))), family, 0.35);
  // It fills from the ground up as its building does.
  if (pin.ring == BUILDING && pin.r - p.y > pin.lit * 2.0 * pin.r) family = vec3(0.36, 0.35, 0.41);
  // Lit from the upper left.
  vec3 c = family * (1.06 - 0.16 * clamp((p.x * 0.5 + p.y) / pin.r, -1.0, 1.0));
  vec3 glyph = off ? vec3(0.64, 0.66, 0.74) : LIGHT;

  // Its rim: light on mine, in its country's colour on another's.
  float rim = pin.mine > 0.5 ? 0.9 : 1.6;
  vec3 rimColour = pin.mine > 0.5 ? mix(family, LIGHT, 0.82) : pin.country;
  bool counts = pin.taken > 0.0 || (pin.ring >= OUTAGE && pin.ring < POWER_CUT);
  if (counts) {
    // What it counts runs round it, clockwise from the top.
    float share = pin.taken > 0.0 ? pin.taken : pin.lit;
    vec3 lively = pin.taken > 0.0 ? vec3(0.98, 0.78, 0.3)
                : pin.ring == OUTAGE ? vec3(0.55, 0.88, 1.0)
                : pin.ring == RELOADING ? vec3(1.0, 0.66, 0.3) : vec3(1.0, 0.36, 0.33);
    float a = atan(p.x, -p.y) / 6.2831853;
    rimColour = (a < 0.0 ? a + 1.0 : a) < share ? lively : vec3(0.17, 0.15, 0.22);
    rim = 2.0;
  }
  vec3 dark = vec3(0.03, 0.02, 0.06);
  if (pin.ring == BURNING) {
    // On fire: its rim and all round it glow, never the same twice.
    float a = atan(p.y, p.x);
    float lick = 0.5 + 0.3 * sin(a * 5.0 + pin.time * 5.0) + 0.2 * sin(a * 9.0 - pin.time * 8.3);
    rimColour = mix(vec3(1.0, 0.36, 0.06), vec3(1.0, 0.84, 0.3), lick);
    rim = 1.9;
    shade = 0.85 * (1.0 - smoothstep(0.6, 2.2 + 3.2 * lick, d));
    dark = mix(vec3(0.95, 0.2, 0.03), vec3(1.0, 0.62, 0.12), lick);
  }
  c = mix(c, rimColour, 1.0 - pinInk(face + rim));
  c = mix(c, glyph, pin.icon * pinInk(face + 0.4));

  // How much it has grown: nothing, then two small squares, then three.
  if (pin.stage > 1.5) {
    float half_ = pin.r * 0.12;
    float apart = half_ * 3.2;
    float x = p.x / apart + (pin.stage - 1.0) * 0.5;
    x = (x - clamp(floor(x + 0.5), 0.0, pin.stage - 1.0)) * apart;
    float box = max(abs(x), abs(p.y - pin.r * 0.58)) - half_;
    c = mix(c, glyph, pinInk(box));
  }
  if (pin.ring == CLOSED) {
    float across = abs(p.x + p.y) * 0.7071;
    float inside = pinInk(face + rim);
    c = mix(c, LIGHT, pinInk(across - pin.r * 0.3) * inside);
    c = mix(c, vec3(0.55, 0.11, 0.2), pinInk(across - pin.r * 0.17) * inside);
  }
  c = mix(INK, c, pinInk(d));
  float a = edge + shade * (1.0 - edge);
  return vec4(c * edge + dark * shade * (1.0 - edge), a);
}

// Whether the dot of a number there is lit; x and y in dots.
float pinFigure(vec2 dots, int number) {
  int digits = number < 10 ? 1 : number < 100 ? 2 : 3;
  ivec2 at = ivec2(floor(dots));
  int place = at.x / 6;
  int x = at.x - place * 6;
  if (at.x < 0 || place >= digits || x > 4 || at.y < 0 || at.y > 6) return 0.0;
  int figure = place == digits - 1 ? number : place == digits - 2 ? number / 10 : number / 100;
  return float((ROWS[(figure % 10) * 7 + at.y] >> (4 - x)) & 1);
}

// A small dark plate, `half_` from its middle to its sides.
float pinPlate(vec2 at, vec2 half_, float one) {
  vec2 q = abs(at) - half_ + 2.5 * one;
  return pinInk(length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - 2.5 * one);
}

// Whole pixels, a little larger on a large pin.
float pinDot(float r) {
  return max(1.0, floor(uDpr * (r > 12.0 ? 1.4 : 1.0) + 0.5)) / uDpr;
}

const vec3 PIN_PLATE = vec3(0.07, 0.055, 0.11);

vec4 pinNumber(vec2 at, int number, float one) {
  float digits = number < 10 ? 1.0 : number < 100 ? 2.0 : 3.0;
  vec2 middle = vec2(digits * 3.0 + 2.0, 5.5) * one;
  at.x -= middle.x * 0.5;
  float lit = pinFigure((at + middle) / one - 2.0, number);
  return vec4(mix(PIN_PLATE, vec3(1.0, 0.985, 0.95), lit), 1.0) * pinPlate(at, middle, one);
}

vec4 pinSign(vec2 at, int which, int ring, float one) {
  ivec2 dot_ = ivec2(floor(at / one + 3.5));
  float lit = 0.0;
  if (min(dot_.x, dot_.y) >= 0 && max(dot_.x, dot_.y) < 7) {
    lit = float((SIGNS[which * 7 + dot_.y] >> (6 - dot_.x)) & 1);
  }
  vec3 color = ring == BUILDING ? vec3(1.0, 0.8, 0.26)
             : ring == BURNING ? mix(vec3(1.0, 0.82, 0.25), vec3(1.0, 0.36, 0.1), clamp(0.5 + at.y / one / 6.0, 0.0, 1.0))
             : ring == OUTAGE ? vec3(0.55, 0.88, 1.0) : vec3(0.72, 0.74, 0.82);
  return vec4(mix(PIN_PLATE, color, lit), 1.0) * pinPlate(at, vec2(5.0) * one, one);
}

// Over the pin `c`, on the left shoulder of a head of `r`: what happens to it,
// works, an outage or a fire. On the right one, or lower down when both would
// hide the icon: how many buildings it stands for.
vec4 pinMarks(vec4 c, vec2 p, float r, int ring, int number) {
  // Whole pixels, a little larger on a large pin.
  float one = max(1.0, floor(uDpr * (r > 12.0 ? 1.4 : 1.0) + 0.5)) / uDpr;
  int which = ring == BUILDING ? 0 : ring == OUTAGE || ring == POWER_CUT ? 1 : ring == BURNING ? 2 : -1;
  if (number > 1) {
    vec4 plate = pinNumber(p - r * vec2(0.8, which < 0 ? -0.85 : 0.75), number, one);
    c = plate + c * (1.0 - plate.a);
  }
  if (which < 0) return c;
  vec4 plate = pinSign(p + r * 0.85, which, ring, one);
  return plate + c * (1.0 - plate.a);
}
