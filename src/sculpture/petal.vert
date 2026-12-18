#version 300 es
precision highp float;
uniform vec3 mesh;
uniform vec3 angles;
uniform float phase;
uniform vec2 contact;
out vec3 normal;
out vec3 world;
out vec3 uvw;

const float PI = 3.14159265;
mat2 rotate(float a) {
  return mat2(cos(a), sin(a), -sin(a), cos(a));
}

// Sweep an elliptical cross-section along a curved center line.
// u runs from root to tip, v goes around the petal.

vec3 petal(float u, float v, float id) {
  float t = .5 - .5*cos(u);
  float a = 2.*PI*id/mesh.z;
  float rise = sin(a*3.0 + phase*.55);
  float ripple = sin(a*2.0 - phase*.25);
  float width = (.078 + .158*t) * sin(u);
  float depth = (.04 + .032*t) * sin(u);
  vec2 yz = rotate(.92-.49*t) * vec2(cos(v)*width, sin(v)*depth);
  vec3 p = vec3(.186 + t*.735, yz.x, yz.y + .085*sin(t*PI) + .068*rise*t*t);
  p.xy = rotate(a + .95*t - .07*t*t + .025*ripple*t) * p.xy;
  p.xy = rotate(angles.z) * p.xy;
  p.yz = rotate(angles.x) * p.yz;
  p.xz = rotate(angles.y) * p.xz;
  p.xy *= 1.-.019*contact.x;
  return p;
}
void main(){
  float id=float(gl_InstanceID);
  int stride=int(mesh.y)+1;
  float u = clamp(float(gl_VertexID/stride)/mesh.x,.0001,.9999)*PI;
  float v = float(gl_VertexID%stride)/mesh.y*PI*2.;
  world = petal(u,v,id);
  vec3 tangent = petal(u+.002,v,id)-petal(u-.002,v,id);
  vec3 across = petal(u,v+.01,id)-petal(u,v-.01,id);
  normal = normalize(cross(across,tangent));
  uvw = vec3(.5-.5*cos(u),cos(v),sin(v));
  gl_Position = vec4(world.xy, -world.z*.5, 1. - world.z*.12);
}
