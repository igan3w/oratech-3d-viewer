import * as T from 'three';
import { GLTFLoader } from '../three_lib/GLTFLoader.js';
import { OrbitControls } from '../three_lib/OrbitControls.js';
import { RoomEnvironment } from '../three_lib/RoomEnvironment.js';
import { createMotion } from './motion.js';
const $=id=>document.getElementById(id);
const box=$('box');
const renderer=new T.WebGLRenderer({antialias:true,alpha:true,preserveDrawingBuffer:true});
renderer.setPixelRatio(Math.min(2,window.devicePixelRatio||1));
box.append(renderer.domElement);
const gl=renderer.getContext();
const scene=new T.Scene();
const pm=new T.PMREMGenerator(renderer),room=new RoomEnvironment();
scene.environment=pm.fromScene(room,.04).texture;room.dispose?.();pm.dispose();
scene.environmentIntensity=.84;
scene.add(new T.HemisphereLight(0xffffff,0xefe1d4,1.05));
const key=new T.DirectionalLight(0xffffff,1.95),fill=new T.DirectionalLight(0xf5fcff,1.27);
key.position.set(4,6,3);fill.position.set(-4,2,-3);scene.add(key,fill);
const camera=new T.PerspectiveCamera(29,1,.002,90);
const orbit=new OrbitControls(camera,renderer.domElement);
orbit.enableDamping=true;orbit.dampingFactor=.13;orbit.screenSpacePanning=true;
const loader=new GLTFLoader();
let db=[],root,motion,model,seq=0,playing=false,phase=0,cam='home',last=null,span=1,center;
let dirty=true,lastF=0;
const buttons=[...document.querySelectorAll('[data-view]')];
const vec=(...a)=>new T.Vector3(...a);
function place(name){
  cam=name;
  if(!motion)return;
  for(const b of buttons)b.setAttribute('aria-pressed',String(b.dataset.view===cam));
  const isWinch=model.id==='GTD-1200';
  const axis=cam==='side'?(isWinch?[1,.03,.02]:[.001,.016,1]):cam==='front'?(isWinch?[.002,.015,1]:[1,.014,.002]):motion.direction;
  const target=cam==='close'?vec(...motion.focus):center;
  const width=cam==='close'?motion.span:span;
  const dist=.52*width/(Math.tan(T.MathUtils.degToRad(camera.fov/2))*Math.min(1,camera.aspect));
  camera.position.copy(target).addScaledVector(vec(...axis).normalize(),dist);
  camera.near=Math.max(.0001,span/1000);camera.far=span*80;
  camera.updateProjectionMatrix();orbit.target.copy(target);
  orbit.minDistance=span*.045;orbit.maxDistance=span*8;orbit.update();dirty=true;
}
function resize(){
  const w=box.clientWidth,h=box.clientHeight;
  renderer.setSize(w,h,false);camera.aspect=w/Math.max(h,1);camera.updateProjectionMatrix();
  if(center)place(cam);dirty=true;
}
new ResizeObserver(resize).observe(box);resize();
orbit.addEventListener('change',()=>{dirty=true;});
buttons.forEach(b=>b.onclick=()=>place(b.dataset.view));
function play(value){
  playing=Boolean(value&&motion);$('toggle').textContent=playing?'일시정지':'재생';
}
function progress(x){
  if(!motion)return;
  const q=motion.setProgress(x);$('seek').value=Math.round(x*1000);$('pct').textContent=Math.round(100*x)+'%';
  const mm=q.wireMm??Math.abs(q.forkTravelMm);
  $('metric').textContent=(q.wireMm!=null?'와이어 ':'포크 ')+Math.round(mm)+' mm';
  dirty=true;return q;
}
function seek(x){
  play(false);phase=Math.acos(1-2*x)/(2*Math.PI);
  const q=progress(x);renderer.render(scene,camera);return q;
}
$('toggle').onclick=()=>play(!playing);
$('reset').onclick=()=>seek(0);
$('seek').oninput=()=>seek(Number($('seek').value)/1000);
window.addEventListener('keydown',e=>{
  if(e.code==='Space'&&!['INPUT','BUTTON','SELECT'].includes(e.target.tagName)){e.preventDefault();play(!playing);}
});
function clear(){
  if(!root)return;
  motion?.dispose();motion=null;scene.remove(root);
  const textures=new Set(),geometries=new Set(),materials=new Set();
  root.traverse(o=>{if(o.isMesh){geometries.add(o.geometry);for(const m of [].concat(o.material))materials.add(m);}});
  for(const m of materials){for(const t of Object.values(m))if(t?.isTexture)textures.add(t);m.dispose();}
  for(const tex of textures){tex.source?.data?.close?.();tex.dispose();}
  geometries.forEach(g=>g.dispose());root=null;center=null;
}
const setBusy=b=>{for(const e of document.querySelectorAll('button,#speed,#seek,#model'))e.disabled=b;};
async function load(id){
  const request=++seq;play(false);setBusy(true);clear();
  try {
    model=db.find(o=>o.id===id)||db[0];$('model').value=model.id;
    $('title').textContent=model.name;$('sub').textContent='';$('metric').textContent='';$('status').textContent='불러오는 중';
    const chunks=await Promise.all(model.files.map(async path=>{
      const response=await fetch(path);
      if(!response.ok)throw new Error('등록 모델을 읽지 못했습니다. '+response.status);
      return response.arrayBuffer();
    }));
    const blob=new Blob(chunks);
    const magic=new Uint8Array(chunks[0],0,2);
    const compressed=magic[0]===31&&magic[1]===139;
    if(compressed&&typeof DecompressionStream==='undefined')throw new Error('이 브라우저에서 압축 모델을 열 수 없습니다.');
    const bytes=compressed?await new Response(blob.stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer():await blob.arrayBuffer();
    const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
    if(digest!==model.sha)throw new Error('등록된 버전과 파일이 다릅니다.');
    const gltf=await loader.parseAsync(bytes,'');
    if(request!==seq)return;
    root=gltf.scene;
    const m=createMotion(T,root,model.id);
    if(!m.available)throw new Error(m.reason);
    motion=m;scene.add(root);$('act').textContent=motion.action;
    $('sub').textContent=motion.caption+' · '+model.version+' 기준';
    const bounds=new T.Box3().setFromObject(root,true);
    m.setProgress(1);bounds.expandByObject(root,true);m.reset();
    center=bounds.getCenter(vec());span=bounds.getSize(vec()).length()*1.045;
    $('status').textContent='';
    place('home');seek(0);setBusy(false);
    history.replaceState(null,'','#'+model.id);return true;
  }catch(e){
    $('status').textContent=e.message;$('model').disabled=false;
    console.error(e);return false;
  }
}
$('model').onchange=()=>load($('model').value);
function loop(now){
  requestAnimationFrame(loop);
  const dt=last==null?0:Math.min((now-last)/1000,.1);last=now;
  if(playing&&motion&&!document.hidden){
    phase=(phase+dt*Number($('speed').value)/motion.period)%1;
    progress(.5-.5*Math.cos(phase*2*Math.PI));
  }
  orbit.update();
  if(dirty&&root){renderer.render(scene,camera);dirty=false;lastF=now;}
}
requestAnimationFrame(loop);
const gpu=gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info')?.UNMASKED_RENDERER_WEBGL||gl.RENDERER);
window.inspection={load,seek,place,renderer,scene,camera,gpu,play,get model(){return model;},get root(){return root;},get motion(){return motion;}};
db=await (await fetch('./registry.json')).json();
for(const row of db)$('model').add(new Option(row.id,row.id));
window.inspection.ready=await load(location.hash.slice(1));

