import * as THREE from 'three';
import { shared } from './materials.js';
import { noise } from './mesh.js';
import { chimneyTop } from './architecture.js';

const material=new THREE.ShaderMaterial({
  uniforms:{...shared,uPixels:{value:800}}, transparent:true, depthWrite:false,
  vertexShader:`
    uniform float uTime,uPixels,uBend,uNight,uSeason;
    uniform vec2 uFocus;
    attribute vec2 seed;
    varying float smoke,opacity,phase;
    void main() {
      vec3 p=position;
      smoke=seed.x;
      phase=uTime+seed.y*62.83;
      float size=.28;
      if(smoke>.5) {
        float f=fract(seed.y+uTime*.19);
        p+=vec3(f*f*1.17+.14*sin(phase)*f,f*2.1,.21*f*cos(phase));
        opacity=smoothstep(0.,.19,f)*(1.-f)*.56;
        size=.25+f*.95;
      } else {
        p+=vec3(.85*sin(phase),.24*cos(3.1*phase),.78*cos(phase*.66));
        opacity=(.86+.14*sin(phase*4.))*(uSeason==3.?0.:1.);
        size+=.21*uNight;
      }
      vec2 d=p.xz-uFocus;
      p.y-=uBend*dot(d,d);
      gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);
      gl_PointSize=clamp(size*uPixels/max(.1,gl_Position.w),1.,92.);
    }`,
  fragmentShader:`
    varying float smoke,opacity,phase;
    uniform float uNight;
    void main() {
      vec2 p=gl_PointCoord-.5;
      float r=length(p);
      vec3 color;
      float a=opacity;
      if(smoke>.5) {
        a*=1.-smoothstep(.09,.49,r);
        color=vec3(.92,.92,.86)*(1.-.76*uNight);
      } else {
        vec2 q=vec2(abs(p.x)*(.98+.82*sin(phase*9.)*.5),p.y);
        float wing=length((q-vec2(.19,-.09))*vec2(1.15,.83));
        float glow=exp(-22.*r*r);
        a*=mix(1.-smoothstep(.19,.24,wing),glow,uNight);
        color=mix(vec3(1.,.66,.11),vec3(3.,2.63,.43),uNight);
      }
      gl_FragColor=vec4(color,a);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`
});

export function ambience(items) {
  const p=[],s=[];
  for(const i of items) {
    const r=noise(i.x,i.y);
    if(i.kind==='home'||i.kind==='house') {
      const top=chimneyTop(i);
      for(let j=0;j<6;j++) {
        p.push(...top.toArray());
        s.push(1,r+j/6);
      }
    } else if((i.kind==='flower'||i.kind==='bush') && r<.22) {
      p.push(i.x+1,i.base+.93,i.y+1);
      s.push(0,r);
    }
  }
  if(!p.length) return null;
  const g=new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.Float32BufferAttribute(p,3));
  g.setAttribute('seed',new THREE.Float32BufferAttribute(s,2));
  const o=new THREE.Points(g,material);
  o.frustumCulled=false;
  o.renderOrder=7;
  o.onBeforeRender=(renderer,scene,camera)=>{
    material.uniforms.uPixels.value=renderer.domElement.height*camera.projectionMatrix.elements[5]*.5;
  };
  return o;
}
