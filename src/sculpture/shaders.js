// Shader sources are kept in JavaScript so both Next/Turbopack and Playwright can import them.
export const vertexSource = `#version 300 es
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
}`

export const fragmentSource = `#version 300 es
precision highp float;
in vec3 normal;
in vec3 world;
in vec3 uvw;
in float glint;
uniform vec4 weights;
uniform vec2 lamp;
uniform vec2 contact;
out vec4 color;

float stripe(float x, float center, float width) {
  float d = (x - center) / width;
  return exp(-d*d);
}
vec3 studio(vec3 r) {
  float x = r.x*.38 + r.y*.83 + r.z*.4;
  float y = r.z*.7 - r.y*.3 + r.x*.65;
  vec3 c = mix(vec3(.09,.18,.54),vec3(.79,.9,1.),smoothstep(-.87,.46,x));
  c += vec3(.37,.32,.32)*stripe(x,.55,.32);
  c += vec3(.53,.49,.43)*stripe(x,-.54,.19);
  c *= 1. - .56*stripe(y,.0,.17);
  c += vec3(.45,.48,.52)*stripe(y,.24,.089);
  c += vec3(.29)*stripe(x,-.11,.06);
  c += vec3(.75,.48,.25)*stripe(y,-.73,.16);
  return c;
}
void main() {
  vec3 n = normalize(normal);
  vec3 eye = normalize(vec3(-world.xy*.12,1.));
  if(dot(n,eye)<0.) n = -n;
  vec3 r = reflect(-eye,n);
  r.xy += lamp * .13;
  float facing = max(dot(n,eye),0.);
  float t = uvw.x;
  float v = uvw.y;
  float f = pow(1.-facing,2.);
  float band = v*.66 + .54*t - .48*world.x + .42*world.y;
  float glow = smoothstep(-.36,.82,band);
  vec3 base = mix(vec3(.18,.29,.73),vec3(.82,.91,1.),glow);
  base = mix(base,vec3(.33,.68,1.),.82*stripe(band,.20,.27));
  base = mix(base,vec3(.67,.56,.99),.65*stripe(band,.7,.24));
  base = mix(base,vec3(1.,.81,.72),.72*stripe(band,.99,.14));
  base *= .42+.58*smoothstep(-.18,.65,t);
  vec3 c = mix(base,studio(r),.15+.29*f);
  float edge = abs(v);
  c = mix(c,vec3(.96,.95,1.),.31*stripe(edge,.893,.11));
  c = mix(c,vec3(.15,.24,.68),.37*smoothstep(.95,1.,edge));
  c += vec3(.14)*stripe(facing,.30,.089);
  c += vec3(.16)*stripe(t,.982,.022);
  c += vec3(.23)*stripe(edge,.976,.016);
  c += vec3(.07,.05,.02)*smoothstep(.7,1.,t);
  float lines = (v*.8+.05*sin(5.*t))*93.;
  c += vec3(.038)*(cos(lines)+.26*sin(lines*2.))*(1.-smoothstep(.8,2.5,fwidth(lines)));
  vec3 rose = vec3(c.b, .74*c.g+.26*c.r, c.r*.72+c.b*.28);
  vec3 matcha = vec3(.57*c.g+.36*c.b+.07*c.r, .62*c.b+.38*c.g, .5*c.r+.47*c.g+.03*c.b);
  vec3 midnight = vec3(.62*c.r+.38*c.g, .68*c.g+.32*c.r, c.b);
  midnight += vec3(.13,.018,.024)*stripe(band,.13,.36);
  c = weights.x*c + weights.y*rose + weights.z*matcha + weights.w*midnight;
  // A pearly grazing tint, with broad backlighting near the thin tips.
  vec3 film = cos(vec3(0.,2.1,4.2)+8.*facing+3.2*t+1.9*r.y);
  c += film*(.022+.034*f);
  float scatter = smoothstep(.3,1.,t)*(.5+.5*dot(n,normalize(vec3(-.6,.65,.5))));
  c = mix(c,vec3(.96,.94,1.),.055+.14*scatter);
  vec2 offset=world.xy-lamp;
  float pool=exp(-dot(offset,offset)*12.);
  c+=vec3(.092,.086,.073)*pool*contact.y*(1.+.32*contact.x);
  // Reflected silk, ember, pollen or flax only catches the curved rims.
  vec3 rim = weights.x*vec3(1.,.76,.49) + weights.y*vec3(1.,.64,.26)
           + weights.z*vec3(1.,.66,.47) + weights.w*vec3(.75,.84,1.);
  float sheen = stripe(band,.87,.13)*(.5+.5*f);
  c += rim * (.085*sheen+.17*glint*smoothstep(.18,.85,t));
  // Soft shoulder prevents specular strips clipping to white.
  vec3 peaks = max(c-.78,vec3(0.));
  c = min(c,vec3(.78))+.225*(1.-exp(-peaks*4.44));
  color = vec4(c,1.);
}`
