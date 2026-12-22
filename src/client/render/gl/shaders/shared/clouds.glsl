// The world's clouds: one sky for the globe and the flat map.
//
//   float cloudCover(float lon, float lat, float t)
//
// How thick the clouds are, 0..1, over a longitude and a latitude (radians;
// the map's own: lon = (x / width - 0.5) * 2 PI, lat = (0.5 - y / height) * PI)
// at `t` seconds of play. Clouds show from about 0.3. Needs noise3.glsl.

vec3 cloudPoint(float lon, float lat) {
  return vec3(cos(lat) * sin(lon), sin(lat), cos(lat) * cos(lon));
}

// Two arms that wind round a clear eye.
float cyclone(vec3 p, vec3 c, float r, float t) {
  float d = acos(clamp(dot(p, c), -1.0, 1.0));
  if (d > r * 1.3) return 0.0;
  vec3 e = normalize(cross(vec3(0.0, 1.0, 0.0), c));
  vec3 n = cross(c, e);
  // They turn one way north of the equator, the other way south of it.
  float way = c.y > 0.0 ? 1.0 : -1.0;
  float a = atan(dot(p, n), dot(p, e)) * way;
  float x = d / r;
  float arm = 0.5 + 0.5 * sin(2.0 * a + log(x + 0.08) * 5.2 - t * 0.5);
  float eye = smoothstep(0.05, 0.13, x);
  return eye * (arm * 0.75 + 0.35 * smoothstep(0.55, 0.1, x)) *
         smoothstep(1.25, 0.35, x);
}

// Where cyclone i is now: it crosses its ocean westward, dies, comes back.
vec4 cycloneAt(int i, float t) {
  vec3 from = i == 0 ? vec3(-0.62, 0.26, 0.17)
            : i == 1 ? vec3(1.35, -0.24, 0.13)
                     : vec3(2.35, 0.27, 0.15);
  float age = fract(t / 260.0 + float(i) * 0.37);
  float lon = from.x - age * 0.75;
  float lat = from.y + sign(from.y) * age * age * 0.42;
  float grown = smoothstep(0.0, 0.18, age) * smoothstep(1.0, 0.78, age);
  return vec4(cloudPoint(lon, lat), from.z * grown);
}

float rough(vec3 p) {
  return noise3(p) * 0.55 + noise3(p * 2.03 + 7.1) * 0.29 + noise3(p * 4.1 + 14.0) * 0.16;
}

float cloudCover(float lon, float lat, float t) {
  vec3 p = cloudPoint(lon, lat);
  float drift = t * 0.003;
  vec3 q = cloudPoint(lon - drift, lat);
  vec3 w = q * 2.3 + vec3(0.0, t * 0.0016, 0.0);
  vec3 warp = vec3(rough(w + 3.1), rough(w + 11.7), rough(w + 23.4)) - 0.5;
  float n = fbm3(vec3(q.x * 2.6, q.y * 5.2, q.z * 2.6) + warp * 2.6);
  // The belts of the real sky: cloudy at the equator and at the 50s, clear
  // over the deserts.
  float belt = 0.09 * cos(lat * 6.0) + 0.05 * smoothstep(0.7, 1.1, abs(lat));
  // Ragged edges, and a grain in the thick of them.
  n += 0.07 * (noise3(q * vec3(24.0, 34.0, 24.0) + warp * 6.0) - 0.5);
  float c = smoothstep(0.52, 0.78, n + belt);
  for (int i = 0; i < 3; i++) {
    vec4 eye = cycloneAt(i, t);
    if (eye.w > 0.01) c = max(c, cyclone(p, eye.xyz, eye.w, t));
  }
  return c;
}
