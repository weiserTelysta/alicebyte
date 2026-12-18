#version 300 es
precision highp float;
uniform vec3 mesh;
uniform vec3 angles;
uniform float phase;
uniform vec2 contact;
out vec3 normal;
out vec3 world;
out vec3 uvw;
uniform vec2 pulse; // origin in flower space, elapsed seconds
out float glint;

const float PI = 3.14159265;
mat2 rotate(float a) {
  return mat2(cos(a), sin(a), -sin(a), cos(a));
}

// u sweeps the petal from root to tip, v goes around its cross section.
// Differentiate the sweep directly so lighting needs one surface evaluation.
vec2 perpendicular(vec2 v) {
  return vec2(-v.y, v.x);
}
vec3 tilt(vec3 p) {
  p.yz = rotate(angles.x) * p.yz;
  p.xz = rotate(angles.y) * p.xz;
  return p;
}

void main(){
  int stride = int(mesh.y)+1;
  float u = clamp(float(gl_VertexID/stride)/mesh.x,.0001,.9999)*PI;
  float v = float(gl_VertexID%stride)/mesh.y*PI*2.;
  float a = 2.*PI*float(gl_InstanceID)/mesh.z;
  float t = .5 - .5*cos(u);
  float dt = .5*sin(u);
  float rise = .068*sin(a*3. + phase*.55);
  float ripple = .025*sin(a*2. - phase*.25);

  // A touch lifts successive tips. The soft front travels to both neighbours.
  float distanceToTouch = 2.*abs(sin(.5*(a+.63-pulse.x)));
  float wave = (distanceToTouch - pulse.y*4.2)/.45;
  glint = exp(-wave*wave) * (1.-smoothstep(.05,.62,pulse.y));
  rise += .059*glint;

  vec2 circle = vec2(cos(v),sin(v));
  vec2 slope = vec2(.158,.032);
  vec2 radius = vec2(.078,.04) + slope*t;
  mat2 twist = rotate(.92-.49*t);
  vec2 yz = twist*(circle*radius*sin(u));
  vec2 dyz = twist*(circle*(radius*cos(u)+slope*dt*sin(u))) - .49*dt*perpendicular(yz);
  vec3 p = vec3(.186+t*.735, yz.x, yz.y+.085*sin(t*PI)+rise*t*t);
  vec3 tangent = vec3(.735*dt, dyz.x, dyz.y+dt*(.085*PI*cos(t*PI)+2.*rise*t));
  vec3 across = vec3(0.,twist*(perpendicular(circle)*radius*sin(u)));

  mat2 sweep = rotate(angles.z+a+(.95+ripple-.07*t)*t);
  tangent.xy = sweep*(tangent.xy+dt*(.95+ripple-.14*t)*perpendicular(p.xy));
  across.xy = sweep*across.xy;
  p.xy = sweep*p.xy;
  world = tilt(p);
  world.xy *= 1.-.019*contact.x;
  normal = normalize(tilt(cross(across,tangent)));
  uvw = vec3(t,circle);
  gl_Position = vec4(world.xy,-world.z*.5,1.-world.z*.12);
}
