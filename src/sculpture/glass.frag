#version 300 es
precision highp float;
in vec3 normal;
in vec3 world;
in vec3 uvw;
uniform vec3 weights;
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
  c += vec3(.81,.73,.60)*stripe(x,-.54,.13);
  c *= 1. - .56*stripe(y,.0,.17);
  c += vec3(.9)*stripe(y,.24,.045);
  c += vec3(.7)*stripe(x,-.11,.019);
  c += vec3(.75,.48,.25)*stripe(y,-.73,.16);
  return c;
}
void main() {
  vec3 n = normalize(normal);
  vec3 eye = normalize(vec3(-world.xy*.12,1.));
  if(dot(n,eye)<0.) n = -n;
  vec3 r = reflect(-eye,n);
  float facing = max(dot(n,eye),0.);
  float t = uvw.x;
  float v = uvw.y;
  float f = pow(1.-facing,2.);
  float band = v*.66 + .54*t - .48*world.x + .42*world.y;
  float glow = smoothstep(-.36,.82,band);
  vec3 base = mix(vec3(.13,.24,.87),vec3(.82,.91,1.),glow);
  base = mix(base,vec3(.33,.68,1.),.82*stripe(band,.20,.27));
  base = mix(base,vec3(.67,.56,.99),.65*stripe(band,.7,.24));
  base = mix(base,vec3(1.,.81,.72),.72*stripe(band,.99,.14));
  base *= .42+.58*smoothstep(-.18,.65,t);
  vec3 c = mix(base,studio(r),.14+.36*f);
  float edge = abs(v);
  c = mix(c,vec3(.96,.95,1.),.58*stripe(edge,.912,.067));
  c = mix(c,vec3(.15,.24,.68),.72*smoothstep(.972,1.,edge));
  c += vec3(.45)*stripe(facing,.30,.039);
  c += vec3(.4)*stripe(t,.985,.008);
  c += vec3(.55)*stripe(edge,.979,.008);
  c += vec3(.07,.05,.02)*smoothstep(.7,1.,t);
  float lines = (v*.8+.05*sin(5.*t))*93.;
  c += vec3(.059)*(cos(lines)+.26*sin(lines*2.))*(1.-smoothstep(.8,2.5,fwidth(lines)));
  vec3 rose = vec3(c.b, .74*c.g+.26*c.r, c.r*.54+c.b*.46);
  vec3 matcha = vec3(.57*c.g+.36*c.b+.07*c.r, .62*c.b+.38*c.g, .5*c.r+.47*c.g+.03*c.b);
  c = weights.x*c + weights.y*rose + weights.z*matcha;
  color = vec4(c,1.);
}
