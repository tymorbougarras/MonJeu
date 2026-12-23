#define PI 3.14159265

// Signed distance to regular polygon edge.
// R = circumradius (center-to-vertex), n = sides, rot = rotation in radians.
// Returns negative inside, positive outside.
float sdPolygon(vec2 p, float R, float n, float rot) {
  float an = PI / n;
  float a = atan(p.y, p.x) - rot;
  a = mod(a + an, 2.0 * an) - an;
  return length(p) * cos(a) - R * cos(an);
}

float sdBox(vec2 p, vec2 b) {
  vec2 d = abs(p) - b;
  return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0);
}

// A silhouette of its own for each kind of building, told apart when it is
// ten pixels wide and no icon shows. y grows downward.
// Atlas indices: 0=City, 1=Port, 2=Station, 3=DefensePost, 4=SAM, 5=Silo,
// 6=Airport, 7=Farm, 8=Coastal battery, 9..17=resource sites.
float shapeSDF(int kind, vec2 p, float R) {
  if (kind == 0) return length(p) - R;                 // City: a full disc
  if (kind == 1) {                                     // Port: a hull
    vec2 q = vec2(p.x, p.y + R * 0.12);
    float hull = q.y < 0.0 ? sdBox(q + vec2(0.0, R * 0.32), vec2(R * 0.98, R * 0.32))
                           : length(q) - R * 0.98;
    return hull;
  }
  if (kind == 2) {                                     // Station: an arch, its gate open
    vec2 q = vec2(abs(p.x), p.y + R * 0.08);
    float vault = max(q.y < 0.0 ? length(q) - R * 0.92 : q.x - R * 0.92, p.y - R * 0.84);
    float gate = q.y < R * 0.1 ? length(q - vec2(0.0, R * 0.1)) - R * 0.34 : q.x - R * 0.34;
    return max(vault, -gate);
  }
  if (kind == 3) {                                     // Defense post: a shield
    vec2 q = vec2(abs(p.x), p.y + R * 0.1);
    return q.y < 0.0 ? sdBox(q + vec2(0.0, R * 0.38), vec2(R * 0.84, R * 0.4))
                     : length(q + vec2(R * 0.3, 0.0)) - R * 1.14;
  }
  if (kind == 4)                                       // SAM: a square, corners cut
    return max(sdBox(p, vec2(R * 0.88)), (abs(p.x) + abs(p.y)) * 0.7071 - R * 1.02);
  if (kind == 5)                                       // Silo: a warning triangle
    return max(sdPolygon(p - vec2(0.0, R * 0.2), R * 1.3, 3.0, -PI * 0.5), length(p) - R * 1.03);
  if (kind == 6)                                       // Airport: a wide pill
    return sdBox(p, vec2(R * 0.5, 0.0)) - R * 0.68;
  if (kind == 7) {                                     // Farm: a barn
    float walls = sdBox(p - vec2(0.0, R * 0.3), vec2(R * 0.82, R * 0.56));
    float roof = max(dot(vec2(abs(p.x), -p.y), vec2(0.5736, 0.8192)) - R * 0.78, p.y);
    return min(walls, roof);
  }
  if (kind == 8)                                       // Coastal battery: a dome
    return max(length(p - vec2(0.0, R * 0.36)) - R * 1.0, p.y - R * 0.6);
  return sdPolygon(p, R, 4.0, 0.0);                    // Resource site: a diamond
}

// The icon of each trade has its own light: the colour of what it makes.
vec3 tradeTint(int kind) {
  if (kind == 0) return vec3(1.0, 0.97, 0.88);
  if (kind == 1) return vec3(0.72, 0.87, 1.0);
  if (kind == 2) return vec3(1.0, 0.79, 0.6);
  if (kind == 3) return vec3(0.9, 0.93, 0.72);
  if (kind == 4) return vec3(0.8, 0.93, 0.62);
  if (kind == 5) return vec3(1.0, 0.68, 0.62);
  if (kind == 6) return vec3(0.8, 0.95, 1.0);
  if (kind == 7) return vec3(1.0, 0.88, 0.5);
  if (kind == 8) return vec3(0.9, 0.93, 0.72);
  return vec3(1.0, 0.92, 0.72);
}
