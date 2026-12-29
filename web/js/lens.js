// Render in linear light, then focus, grade and convert to display color once.
// All targets follow the drawing buffer, including HiDPI and mobile resizes.
import * as THREE from 'three';
import { shared } from './materials.js';

const vertexShader = `
varying vec2 coord;
void main() {
  coord = uv;
  gl_Position = vec4(position.xy,0.,1.);
}`;

const glow = `
uniform sampler2D picture;
uniform vec2 pixel;
varying vec2 coord;
void main(){
  vec3 sum = vec3(0.);
  for (int i=0;i<4;i++) {
    vec2 d = vec2(float(i%2),float(i/2))*2.-1.;
    vec3 s = texture2D(picture,coord+pixel*d).rgb;
    float peak = max(s.r,max(s.g,s.b));
    sum += s*smoothstep(.82,1.65,peak);
  }
  gl_FragColor = vec4(sum*.25,1.);
}`;

const finish = `
uniform sampler2D picture, depthMap, halo;
uniform vec2 pixel, planes;
uniform float focus, optics, ortho, scale, uNight;
varying vec2 coord;

float viewDepth(vec2 uv) {
  float z = texture2D(depthMap,uv).r;
  float nearZ = planes.x, farZ = planes.y;
  return mix(nearZ*farZ/(farZ-z*(farZ-nearZ)),mix(nearZ,farZ,z),ortho);
}

// Opposite samples cancel planar slopes. Ignore large depth jumps across silhouettes.
float contact(float z){
  vec2 reach = pixel*clamp(.48*scale/mix(z,1.,ortho),1.5,16.);
  float ao = 0.;
  for(int i=0;i<5;i++){
    float a = float(i)*1.885;
    vec2 delta = vec2(cos(a),sin(a))*reach*(.38+.155*float(i));
    vec2 gap = z-vec2(viewDepth(coord+delta),viewDepth(coord-delta));
    vec2 weight = 1.-smoothstep(vec2(.5),vec2(1.8),abs(gap));
    ao += max(0.,dot(weight,clamp(gap*2.6,-1.,1.))-.08);
  }
  return 1.-min(.29,ao*.071);
}

void main(){
  float z = viewDepth(coord);
  float distanceFromFocus = abs(z-focus)/max(focus,1.);
  float blur = optics*smoothstep(.08,.5,distanceFromFocus);
  vec3 c = texture2D(picture,coord).rgb;
  if(blur>.025){
    // A soft disc of confusion. Far samples cannot wash over an in-focus foreground.
    float radius = min(8.,.006/pixel.y)*blur;
    vec3 sum = c;
    for(int i=1;i<=12;i++){
      float j=float(i), a=j*2.39996;
      vec2 offset=vec2(cos(a),sin(a))*sqrt(j/12.)*radius;
      sum += texture2D(picture,coord+offset*pixel).rgb;
    }
    c=mix(c,sum/13.,smoothstep(.025,.19,blur));
  }else{
    // Subpixel coverage on narrow leaf and roof edges.
    vec2 h = pixel*.45;
    vec3 box = texture2D(picture,coord+h).rgb + texture2D(picture,coord-h).rgb
             + texture2D(picture,coord+vec2(h.x,-h.y)).rgb + texture2D(picture,coord-vec2(h.x,-h.y)).rgb;
    c=mix(c,box*.25,.34);
  }
  if(z<planes.y*.98) c*=mix(contact(z),1.,blur*.9);
  vec3 light = texture2D(halo,coord).rgb*2.;
  for(int i=0;i<12;i++){
    float a = float(i)*2.39996;
    light += texture2D(halo,coord+vec2(cos(a),sin(a))*pixel*(3.+float(i)*1.18)).rgb;
  }
  c += light*(.009+.036*uNight);
  // Cool lifted shadows, sunlit cream highlights and restrained edge falloff.
  float luma = dot(c,vec3(.2126,.7152,.0722));
  c=mix(vec3(luma),c,.92+.06*uNight);
  c+=vec3(.012,.012,.023)*(1.-smoothstep(.0,.48,luma))*(1.-.77*uNight);
  c*=mix(vec3(1.033,1.01,.975),vec3(.985,1.,1.035),uNight);
  c*=1.-.105*smoothstep(.14,.54,dot(coord-.5,coord-.5));
  gl_FragColor = vec4(c,1.);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export class Lens {
  constructor(renderer) {
    const type = renderer.extensions.has('EXT_color_buffer_float') ? THREE.HalfFloatType : THREE.UnsignedByteType;
    this.image = new THREE.WebGLRenderTarget(1,1,{type,depthTexture:new THREE.DepthTexture(1,1)});
    this.glow = new THREE.WebGLRenderTarget(1,1,{type,depthBuffer:false});
    const uniforms = this.u = {
      picture:{value:this.image.texture}, depthMap:{value:this.image.depthTexture},
      halo:{value:this.glow.texture}, pixel:{value:new THREE.Vector2()}, planes:{value:new THREE.Vector2()},
      optics:{value:0}, focus:{value:0}, scale:{value:0}, ortho:{value:0}, uNight:shared.uNight
    };
    const pass = fragmentShader=>new THREE.ShaderMaterial({
      uniforms,vertexShader,fragmentShader,depthTest:false,depthWrite:false,blending:THREE.NoBlending
    });
    this.extract=pass(glow);
    this.finish=pass(finish);
    this.screen = new THREE.Scene();
    this.camera = new THREE.OrthographicCamera(-1,1,1,-1,0,1);
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2,2),this.finish);
    this.quad.frustumCulled=false;
    this.screen.add(this.quad);
  }
  render(renderer,scene,camera,focus,miniature) {
    const {width:w,height:h} = renderer.domElement;
    const u=this.u;
    this.image.setSize(w,h);
    this.glow.setSize(Math.ceil(w/4),Math.ceil(h/4));
    u.pixel.value.set(1/w,1/h);
    u.planes.value.set(camera.near,camera.far);
    u.scale.value=h*camera.projectionMatrix.elements[5]*.5;
    u.ortho.value=camera.isOrthographicCamera ? 1 : 0;
    u.focus.value=focus;
    u.optics.value=miniature ? 1-THREE.MathUtils.smoothstep(focus,95,175) : 0;
    renderer.setRenderTarget(this.image);
    renderer.render(scene,camera);
    renderer.setRenderTarget(this.glow);
    this.quad.material=this.extract;
    renderer.render(this.screen,this.camera);
    renderer.setRenderTarget(null);
    this.quad.material=this.finish;
    renderer.render(this.screen,this.camera);
  }
}
