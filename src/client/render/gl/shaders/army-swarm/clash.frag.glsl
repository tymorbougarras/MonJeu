#version 300 es
precision mediump float;
flat in vec4 vWhat;
out vec4 fragColor;
void main() {
  float near = 1.0 - smoothstep(0.2, 0.56, length(gl_PointCoord - 0.5));
  float heat = vWhat.z * near;
  if (heat <= 0.004) discard;
  fragColor = vec4(vWhat.xy * 0.5 + 0.5, heat, vWhat.w * 0.5 + 0.5);
}
