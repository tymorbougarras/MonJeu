#version 300 es
precision highp float;

// A straight piece of road, of a bridge or a cable: one quad along it, its
// ends cut so that it meets the next piece without a gap.

layout(location = 0) in vec2 aPos;
layout(location = 1) in vec4 aEnds; // from, to: atlas pixels
// How its ends are cut (radians), how far the road has come at the first
// (pixels), when it was laid (s) or, below zero, when it goes
layout(location = 2) in vec4 aWay;
layout(location = 3) in vec2 aLooks; // see unpack

uniform mat3 uCamera;
uniform float uNow;
uniform float uZoom;
uniform int uPart;         // 0 the roads, 1 the bridges, 2 the cars, 3 the cables
uniform vec2 uMapSize;
uniform int uSunMode;      // as in composite.frag.glsl
uniform vec2 uSun;
uniform float uNightAmbient;
uniform float uAmbient;

out vec2 vAt;              // atlas pixels
flat out vec4 vEnds;
flat out float vAlong;
flat out int vKind;        // Plan.ts: SpanKind
flat out int vGrade;       // Plan.ts: Grade
flat out float vWide;
flat out ivec2 vPaint;     // material, style
flat out float vLeft;
flat out float vBusy;
flat out float vSeed;
flat out int vQueue;       // its row of uQueues, 0 none
flat out float vOpen;      // 0 not there, 1 all of it
flat out float vDay;       // 1 day, 0 night

const float PI = 3.14159265;

void main() {
  int looks = int(aLooks.x + 0.5);
  vKind = looks & 3;
  vGrade = (looks >> 2) & 3;
  vWide = float((looks >> 4) & 7);
  vLeft = float((looks >> 7) & 1);
  vPaint = ivec2((looks >> 8) & 63, (looks >> 14) & 63);
  int more = int(aLooks.y + 0.5);
  float least = float(more & 31) * 0.25;
  vBusy = float((more >> 5) & 15);
  vSeed = float((more >> 9) & 255);
  vQueue = more >> 17;

  bool goes = aWay.w < 0.0 && aWay.w > float(LONG_AGO);
  vOpen = goes ? 1.0 - (uNow + aWay.w) / float(SINKS) : (uNow - aWay.w) / 0.4;
  vOpen = clamp(vOpen, 0.0, 1.0);
  bool mine = uPart == 0 ? vKind == 0
            : uPart == 1 ? vKind == 1
            : uPart == 2 ? vKind < 2 && vBusy > 0.0
            : vKind == 2;
  if (uPart == 2) least = 3.2;
  vOpen *= smoothstep(least * 0.85, least * 1.15, uZoom);
  if (!mine || vOpen <= 0.0) {
    gl_Position = vec4(2.0, 2.0, 0.0, 1.0);
    return;
  }

  vEnds = aEnds;
  vAlong = aWay.z;
  vec2 u = normalize(aEnds.zw - aEnds.xy + vec2(0.0001, 0.0));
  float cut = aPos.x < 0.5 ? aWay.x : aWay.y;
  vec2 way = vec2(cos(cut), sin(cut));
  way /= max(0.5, dot(way, vec2(-u.y, u.x)));
  // Room for what a bridge shows under its deck, and for its shadow.
  float room = vKind == 1 ? 11.0 : vKind == 2 ? vWide + 2.0 : 1.5;
  float half_ = (vKind == 2 ? 0.0 : vWide * 0.5) + room;
  vec2 end = aPos.x < 0.5 ? aEnds.xy : aEnds.zw;
  if (vKind == 2) way = vec2(0.0, 1.0);
  vAt = end + way * half_ * (aPos.y * 2.0 - 1.0);

  float level = clamp((uAmbient - uNightAmbient) / (1.0 - uNightAmbient), 0.0, 1.0);
  if (uSunMode == 1) {
    vec2 w = vAt / float(PX) / uMapSize;
    float lon = w.x * 2.0 * PI - PI;
    float lat = (0.5 - w.y) * PI;
    float cosZ = sin(lat) * sin(uSun.y) + cos(lat) * cos(uSun.y) * cos(lon - uSun.x);
    level = floor(clamp((cosZ + 0.32) / 0.24, 0.0, 1.0) * 5.0 + 0.5) / 5.0;
  }
  vDay = level;

  vec3 clip = uCamera * vec3(vAt / float(PX), 1.0);
  gl_Position = vec4(clip.xy, 0.0, 1.0);
}
