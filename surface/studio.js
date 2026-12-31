import * as T from 'three';
import {classify} from './classify.js';

// Perceptual roughness, metallic fraction, bump strength, grain width in metres,
// local roughness variation and specular light. The original colour and maps stay intact.
const finishes={
  paint:  [.35,.12,.033,.00048,.038,.89],
  cast:   [.55,.14,.094,.00110,.068,.78],
  steel:  [.31,.81,.027,.00029,.052,.99],
  zinc:   [.42,.71,.052,.00135,.083,.95],
  chrome: [.18,.92,.010,.00021,.014,1.01],
  bronze: [.32,.79,.034,.00032,.057,.96],
  rope:   [.66,.02,.084,.00062,.075,.73],
  rubber: [.69,.01,.055,.00044,.055,.70],
  plastic:[.41,.02,.024,.00033,.033,.83]
};
const clamp=T.MathUtils.clamp;
// Neutral sweep, soft key, narrow rim and a dark flag for curved polished parts.
function panorama(pmrem){
  const width=512,height=256,data=new Uint16Array(width*height*4);
  const boxes=[
   [-.94,.42,.65,.68,.53,4.6,.13],
   [.74,.04,.48,.20,.83,3.9,.08],
   [.52,.54,-.80,.84,.27,5.6,.10],
   [-.35,.94,-.25,1.14,.45,2.6,.16],
   [-.69,.08,-.74,.11,.52,3.4,.06]
  ].map(([x,y,z,a,b,L,blur])=>{
    const n=new T.Vector3(x,y,z).normalize(),u=new T.Vector3(-z,0,x).normalize(),v=new T.Vector3().crossVectors(u,n);
    return {n,u,v,a,b,L,blur};
  });
  const ray=new T.Vector3(),half=T.DataUtils.toHalfFloat;
  for(let j=0;j<height;j++){
    const lat=((j+.5)/height-.5)*Math.PI,y=Math.sin(lat),r=Math.cos(lat);
    for(let i=0;i<width;i++){
      const phi=((i+.5)/width-.5)*Math.PI*2;
      ray.set(Math.cos(phi)*r,y,Math.sin(phi)*r);
      let l=y<0 ? .084+.18*(-y):.14+.29*y;
      for(const {n,u,v,a,b,L,blur} of boxes){
        const z=ray.dot(n);if(z<=.28)continue;
        const e=Math.max(Math.abs(ray.dot(u))/z-a,Math.abs(ray.dot(v))/z-b);
        const q=clamp(.5-e/blur,0,1);
        l+=L*q*q*(3-2*q);
      }
      l*=.408;
      const p=(j*width+i)*4;
      data[p]=half(l*(1-.024*y));data[p+1]=half(l);data[p+2]=half(l*(1+.04*y));data[p+3]=half(1);
    }
  }
  const tex=new T.DataTexture(data,width,height,T.RGBAFormat,T.HalfFloatType);
  tex.mapping=T.EquirectangularReflectionMapping;tex.needsUpdate=true;
  const env=pmrem.fromEquirectangular(tex);tex.dispose();return env;
}
function grainMap(){
  const n=256,pixels=new Uint8Array(n*n*4);
  let seed=317;const rnd=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296};
  for(let i=0;i<pixels.length;i+=4){
    const a=rnd()*Math.PI*2,r=Math.sqrt(rnd());
    pixels[i]=128+Math.sin(a)*r*125;pixels[i+1]=128+Math.cos(a)*r*125;
    pixels[i+2]=rnd()*255;pixels[i+3]=255;
  }
  const t=new T.DataTexture(pixels,n,n);
  t.wrapS=t.wrapT=T.RepeatWrapping;t.generateMipmaps=true;
  t.magFilter=T.LinearFilter;t.minFilter=T.LinearMipmapLinearFilter;t.needsUpdate=true;
  return t;
}
function finish(base,type,grain){
  const [r,m,h,w,s,env]=finishes[type],a=base.clone();
  const metallic=m>.5;
  a.roughness=base.roughnessMap?base.roughness:clamp(base.roughness*.38+r*.62,r-.11,r+.12);
  a.metalness=base.metalnessMap?base.metalness:clamp(base.metalness*.31+m*.69,0,metallic ? .95:.26);
  a.envMapIntensity=env;
  const parms=new T.Vector3(base.normalMap||base.bumpMap?0:h,1/(w*256),s);
  a.customProgramCacheKey=()=> 'oratech-brdf-r1';
  a.onBeforeCompile=shader=>{
    shader.uniforms.oraGrain={value:grain};shader.uniforms.oraFinish={value:parms};
    shader.vertexShader='varying vec3 oraPos; varying vec3 oraNormal;\n'+shader.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\noraPos=position;oraNormal=normal;');
    shader.fragmentShader='varying vec3 oraPos; varying vec3 oraNormal; uniform vec3 oraFinish; uniform sampler2D oraGrain;\n'+shader.fragmentShader.replace('#include <normal_fragment_maps>',
      '#include <normal_fragment_maps>\n'+
      'vec3 po=oraPos*oraFinish.y;vec3 weights=abs(oraNormal);weights*=weights;weights*=weights;weights/=max(.00001,dot(weights,vec3(1.)));'+
      'vec3 micro=texture2D(oraGrain,po.yz).xyz*weights.x+texture2D(oraGrain,po.zx).xyz*weights.y+texture2D(oraGrain,po.xy).xyz*weights.z;'+
      'micro=micro*2.-1.;vec3 jitter=mat3(viewMatrix)*vec3(micro.xy,micro.z*.7);'+
      'normal=normalize(normal+oraFinish.x*jitter);roughnessFactor=clamp(roughnessFactor+oraFinish.z*micro.z,.05,1.);');
  };
  return a;
}
export function createStudio({renderer,pmrem,scene,key,fill,rim,ground}){
  const baseline={env:scene.environment,exposure:renderer.toneMappingExposure,key:key.intensity,
    fill:fill.intensity,rim:rim.intensity,opacity:ground.material.opacity,bias:key.shadow.bias};
  const hemi=scene.children.find(x=>x.isHemisphereLight),sky=hemi?.intensity;
  const roots=new WeakMap();let enabled=false,studioSky,grain;
  function prepare(root){
    if(roots.has(root))return roots.get(root);
    const cache=new Map(),rows=[],stats={};
    grain??=grainMap();
    root.traverse(obj=>{
      if(!obj.isMesh||!obj.material)return;
      const src=obj.material;
      function build(base){
        if(!base?.isMeshStandardMaterial||!obj.geometry.attributes.normal)return base;
        const type=classify(obj,base);
        stats[type]=(stats[type]||0)+1;
        if(!Object.hasOwn(finishes,type)||base.transparent||base.alphaTest>0||base.opacity<.999||base.emissiveMap||base.userData?.unlit)return base;
        const k=base.uuid+'/'+type;
        if(!cache.has(k))cache.set(k,finish(base,type,grain));
        return cache.get(k);
      }
      const dst=Array.isArray(src)?src.map(build):build(src);
      rows.push({obj,src,dst});
    });
    const entry={rows,cache,stats};roots.set(root,entry);return entry;
  }
  function apply(root){
    const group=prepare(root);
    for(const {obj,src,dst} of group.rows){
      const next=enabled?dst:src,old=[].concat(obj.material);
      [].concat(next).forEach((m,i)=>m.wireframe=old[i].wireframe);
      obj.material=next;
    }
    return group.stats;
  }
  function release(root){
    const g=roots.get(root);if(!g)return;
    for(const {obj,src}of g.rows)obj.material=src;
    for(const mat of g.cache.values())mat.dispose();
    roots.delete(root);
  }
  function set(value,models=[]){
    enabled=!!value;
    if(enabled)studioSky??=panorama(pmrem);
    scene.environment=enabled?studioSky.texture:baseline.env;
    renderer.toneMappingExposure=enabled ? .99:baseline.exposure;
    if(hemi)hemi.intensity=enabled ? .47:sky;
    key.intensity=enabled?1.55:baseline.key;fill.intensity=enabled ? .46:baseline.fill;
    rim.intensity=enabled ? .82:baseline.rim;
    ground.material.opacity=enabled ? .16:baseline.opacity;
    key.shadow.bias=enabled?-.00028:baseline.bias;
    for(const root of models)if(root)apply(root);
    return enabled;
  }
  return {set,apply,release,get active(){return enabled}};
}

