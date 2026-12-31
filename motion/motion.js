// Oratech | camera-independent inspection motion for registered GLTFLoader scenes.
// World dimensions in metres, angles in radians. No modification of source assets.
const TAU = 2 * Math.PI;
const range = (a,b) => Array.from({length:b-a+1},(_,i)=>a+i);
const clamp = (n,lo=0,hi=1) => Math.min(hi,Math.max(lo,n));
const smooth = x => x*x*(3-2*x);
const ann = (deg) => deg * Math.PI / 180;
const curves = new WeakMap();
function bounds(T,o) {
  if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
  return o.geometry.boundingBox.clone().applyMatrix4(o.matrix);
}
// Motion only applies to the measured revision. Fail closed on other mesh layouts.
function validate(parts,spec) {
  return parts.length===spec.n && spec.names.every(([index,name]) =>
    parts[index] && (parts[index].userData.name===name || parts[index].name===name ||
      parts[index].name===name.replaceAll(' ','_'))) &&
    parts.every(o => !o.isSkinnedMesh && o.geometry?.attributes?.position);
}
function toolkit(T,root,parts) {
  const originals=parts.map(o=>({q:o.quaternion.clone(),p:o.position.clone(),s:o.scale.clone(),g:o.geometry}));
  const touched=new Set(), tools=[];
  const V=(x=0,y=0,z=0)=>new T.Vector3(x,y,z);
  const X=V(1),Y=V(0,1),Z=V(0,0,1);
  function restore(i) {
    const o=parts[i],base=originals[i];
    o.position.copy(base.p);o.quaternion.copy(base.q);o.scale.copy(base.s);
  }
  function rigid(indices,calc) {
    for(const i of indices)touched.add(i);
    tools.push(p=>{
      const {delta,axis,angle,pivot}=calc(p);
      const rotation=axis ? new T.Quaternion().setFromAxisAngle(axis,angle) : null;
      for(const i of indices){
        const o=parts[i];restore(i);
        if(rotation) {o.position.sub(pivot).applyQuaternion(rotation).add(pivot);o.quaternion.premultiply(rotation);}
        if(delta) o.position.add(delta);
        o.updateMatrix();
      }
    });
  }
  function morph(i,init,update) {
    const o=parts[i],source=o.geometry,copy=source.clone();
    const pos=copy.attributes.position,xyz=source.attributes.position;
    const normal=copy.attributes.normal,baseNormal=source.attributes.normal;
    const setup=init(xyz,baseNormal);
    touched.add(i);copies.push(copy);
    if(T.DynamicDrawUsage)pos.setUsage(T.DynamicDrawUsage);
    tools.push(p=>{
      if(!p){o.geometry=source;return;}
      o.geometry=copy;
      update(p,xyz,pos,setup,normal,baseNormal);
      pos.needsUpdate=true;
      if(normal)normal.needsUpdate=true;
      copy.computeBoundingBox();copy.computeBoundingSphere();
    });
    return copy;
  }
  function slide(idx,axis,t) {rigid(idx,p=>({delta:axis.clone().multiplyScalar(t(p))}));}
  function rod(i,top) {
    const box=bounds(T,parts[i]),a=box.min.y,b=box.max.y;
    morph(i,()=>null,(p,x,o)=>{
      const amount=top(p);
      for(let j=0;j<x.count;j++)o.setY(j,x.getY(j)+amount*clamp((x.getY(j)-a-.012)/(b-a-.024)));
    });
  }
  function sample(p) {
    for(const f of tools)f(p);
    root.updateMatrixWorld(true);
  }
  function clean(){
    sample(0);
    for (const c of copies)c.dispose();
  }
  const copies=[];

  return {T,parts,originals,V,X,Y,Z,rigid,slide,rod,morph,sample,clean,touched};
}
// Fixed head with counter-moving chain end, or a two-to-one ram and travelling head.
function mast(t,s) {
  const {parts,V,X,Y,Z,slide,rod,morph,rigid}=t;
  const h=p=>p*s.travel;
  const head=p=>s.fixed?0:h(p)*.5;
  const tail=p=>s.fixed?-h(p):0;
  const {cx,cy,r}=s;
  slide(s.carriage,Y,h);
  if(s.fixed){
    slide(s.counter,Y,tail);
    // The machined seat is part of the cylinder mesh. Carry its recess with
    // the clamp while leaving the end faces and the fittings fixed.
    morph(70,()=>null,(p,x,o)=>{
      for(let j=0;j<x.count;j++){
        const y=x.getY(j),weight=clamp((y-.62)/.969)*clamp((1.660-y)/.041);
        o.setY(j,y+tail(p)*weight);
      }
    });
  }
  else {slide(s.head,Y,head);rod(s.rod,head);}
  rigid(s.wheels,p=>({pivot:V(cx,cy,0),axis:Z,angle:(h(p)-head(p))/r,delta:V(0,head(p),0)}));
  // Provide 0.1 mm running clearance at the bore and outer lands of the
  // polygonal sheaves. Neither the axle nor the chain moves sideways.
  for (const i of s.wheels) {
    morph(i,()=>null,(p,x,o)=>{
      const e=.0001*clamp(p/.004);
      for(let j=0;j<x.count;j++){
        const ax=x.getX(j)-cx,ay=x.getY(j)-cy,r=Math.hypot(ax,ay);
        const scale=r<.015?1+e/r:1-e/r;
        o.setX(j,cx+ax*scale);o.setY(j,cy+ay*scale);
      }
    });
  }
  // Straight spans telescope into the moving tangent points. Bend radius stays fixed.
  for (const i of s.chains) {
    morph(i,x=>{
      let loLeft=Infinity,loRight=Infinity;
      for(let j=0;j<x.count;j++) {
        if(x.getX(j)<cx)loLeft=Math.min(loLeft,x.getY(j));
        else loRight=Math.min(loRight,x.getY(j));
      }
      return Float32Array.from({length:x.count},(_,j)=>{
        const left=x.getX(j)<cx,end=left?loLeft:loRight;
        return (left?-1:1)*clamp((cy-.003-x.getY(j))/(cy-.003-end));
      });
    },(p,x,o,w)=>{
      const a=head(p),b=tail(p),c=h(p);
      for(let j=0;j<x.count;j++)o.setY(j,x.getY(j)+a+w[j]*(w[j]<0?a-b:c-a));
    });
  }
  return p=>({forkTravelMm:1000*h(p),headTravelMm:1000*head(p),tailTravelMm:1000*tail(p),chainResidualMm:1000*(h(p)+tail(p)-2*head(p))});
}
function pallet(t) {
  const {V,X,Y,Z,rigid,slide,rod,morph}=t;
  const down=p=>.046*p;
  const arm=Math.hypot(.0892,.123),link=Math.hypot(.152,.058);
  const dx=p=>Math.sqrt(link*link-(.058-down(p))**2)-.152;
  const roll=p=>dx(p)+Math.sqrt(arm*arm-(.123-down(p))**2)-.0892;
  const lift=p=>V(dx(p),-down(p),0);
  rigid([0,1,3,6,7,8,20,21,33,...range(34,43),46,...range(67,70)],p=>({delta:lift(p)}));
  slide([5],Y,p=>-down(p));rod(49,p=>-down(p));
  rigid([47],p=>({axis:Z,pivot:V(-.227,.114,0),angle:Math.asin((.058-down(p))/link)-Math.asin(.058/link)}));
  rigid([9,11,22,24],p=>({axis:Z,pivot:V(.8678,.163,0),angle:Math.asin(.123/arm)-Math.asin((.123-down(p))/arm),delta:lift(p)}));
  slide([10,12,13,23,25,26],X,roll);
  for(const [indices,x] of [[[14,15,16,27,28,29],.915],[[17,18,19,30,31,32],.999]]) {
    rigid(indices,p=>({pivot:V(x,.040,0),axis:Z,angle:-roll(p)/.040,delta:V(roll(p))}));
  }
  // Rear hose stays anchored at the lower fitting. Its upper strap follows the tray.
  const weight=y=>smooth(clamp((y-.359)/.241));
  morph(71,()=>null,(p,x,o)=>{
    for(let j=0;j<x.count;j++){
      const w=weight(x.getY(j));
      o.setXYZ(j,x.getX(j)+dx(p)*w,x.getY(j)-down(p)*w,x.getZ(j));
    }
  });
  rigid([73],p=>({delta:lift(p)}));
  return p=>({forkTravelMm:-down(p)*1000,rollerMm:roll(p)*1000,rollerRadians:-roll(p)/.040,
    armResidualMm:1000*(Math.hypot(.123-down(p),.0892+roll(p)-dx(p))-arm)});
}
// Rebuild the free wire cross sections along the displaced centreline, preserving
// diameter and eye tangent. Count the incremental arc length to drive the drum.
function winch(t) {
  const {T,V,X,Z,morph,rigid}=t;
  const drum=V(.232,.1245,0),radius=.0599,pitch=.00502;
  const a=V(.240,.17434,.03496),b=V(.238,.182,.056);
  const up=V(Math.sin(ann(7)),Math.cos(ann(7)),0);
  const raw=V(-.008,.126,.0915-.095);
  raw.y*=.91;raw.applyAxisAngle(Z,-ann(7));raw.add(V(.214,.0259,.115));
  const end=raw.addScaledVector(up,.03492),c=end.clone().addScaledVector(up,.009);
  const initial=new T.CubicBezierCurve3(a,b,c,end),base=initial.getLength();
  const feed=p=>V(0,-.006*p,.165*p);
  let current=-1,live,angle,length;
  function solve(p) {
    if(p===current)return;
    current=p;const d=feed(p);angle=0;
    for(let i=0;i<3;i++){
      const shift=V(angle*pitch/TAU,.00032*p);
      live=new T.CubicBezierCurve3(a.clone().add(shift),b.clone().add(shift).addScaledVector(d,.115),c.clone().add(d).addScaledVector(up,.00019*p),end.clone().add(d).addScaledVector(up,.00019*p));
      length=live.getLength()-base;angle=length/Math.hypot(radius,pitch/TAU);
    }
  }
  rigid([22,23,24],p=>{solve(p);return {pivot:drum,axis:X,angle};});
  rigid(range(32,37),p=>({delta:feed(p)}));
  morph(31,(x,n)=>{
    const sections=Array.from({length:42},(_,j)=>({u:j/41,c:initial.getPoint(j/41),t:initial.getTangent(j/41)}));
    const row=[];
    for(let j=0;j<x.count;j++){
      const pt=V().fromBufferAttribute(x,j);
      let k=0;
      for(let a=1;a<sections.length;a++)if(pt.distanceToSquared(sections[a].c)<pt.distanceToSquared(sections[k].c))k=a;
      row.push({k,d:pt.sub(sections[k].c),n:n?V().fromBufferAttribute(n,j):null});
    }
    return {row,sections};
  },(p,x,o,data,n)=>{
    solve(p);
    const frames=data.sections.map(({u,t})=>({pt:live.getPoint(u),rot:new T.Quaternion().setFromUnitVectors(t,live.getTangent(u))}));
    const v=V();
    data.row.forEach(({k,d,n:n0},j)=>{
      const f=frames[k];v.copy(d).applyQuaternion(f.rot).add(f.pt);o.setXYZ(j,v.x,v.y,v.z);
      if(n0){v.copy(n0).applyQuaternion(f.rot);n.setXYZ(j,v.x,v.y,v.z);}
    });
  });
  return p=>{solve(p);return {wireMm:length*1000,drumRadians:angle,hookMm:feed(p).z*1000,
    reelResidualMm:1000*(length-Math.hypot(radius,pitch/TAU)*angle)};};
}
// The nested mast stage carries its carriage with the chain locked.
function telescopic(t) {
  const h=p=>.20*p;
  t.slide([15,17,...range(19,31),...range(35,44),46],t.Y,h);
  t.rod(34,h);
  for(const i of [16,18]) {
    t.morph(i,()=>null,(p,x,o)=>{
      const face=.00054*clamp(h(p)/.0004);
      for(let j=0;j<x.count;j++) {
        const d=x.getX(j)+.093;
        if(Math.abs(d)<.039)o.setX(j,x.getX(j)+Math.sign(d)*face);
      }
    });
  }
  return p=>({forkTravelMm:1000*h(p),headTravelMm:1000*h(p),tailTravelMm:1000*h(p),chainResidualMm:0});
}
const rigs={
 'GTD-1200':{n:60,names:[[22,'Drum'],[24,'Helical rope winding and strand lay'],[31,'Wire rope to hook eye']],fn:winch,caption:'드럼과 훅 인출',action:'와이어 인출',direction:[1.1,.7,1.7],focus:[.224,.13,.115],span:.47},
 'EPT-15W':{n:78,names:[[6,'Fork'],[20,'Push_rod'],[50,'Drive_tyre']],fn:pallet,caption:'포크와 하부 롤러',action:'포크 하강',direction:[1.05,.68,1.66],focus:[.81,.12,.16],span:1.04},
 'SPN-1016':{n:135,names:[[60,'Fork'],[75,'Lift_chain'],[83,'Chain_beam']],fn:mast,caption:'포크와 체인 연동',action:'포크 상승',direction:[1.38,.51,1.9],focus:[.04,.84,.11],span:1.58,
   fixed:true,travel:.62,cx:-.165,cy:1.859976,r:.0325,carriage:[...range(50,68),76,80,83],counter:[77,81,82],wheels:[74,78],chains:[75,79]},
 'SEF-1':{n:121,names:[[56,'Fork'],[71,'Lift_chain'],[79,'Chain_beam']],fn:mast,caption:'유압봉과 체인 연동',action:'포크 상승',direction:[1.37,.48,1.84],focus:[-.09,1.18,.10],span:1.62,
   travel:.58,cx:-.165,cy:1.481973,r:.033,carriage:[...range(46,64),72,76,79],head:[68,69],rod:67,wheels:[70,74],chains:[71,75]},
 'SWB-130':{n:111,names:[[28,'Fork'],[38,'Lift_chain'],[46,'Chain_beam']],fn:telescopic,caption:'내측 마스트와 포크 연동',action:'포크 상승',direction:[1.34,.42,1.81],focus:[.01,2.045,.06],span:1.18}
};
export const motionIds=Object.freeze(Object.keys(rigs));
export function createMotion(THREE,root,modelId) {
  const spec=rigs[modelId],parts=[];
  root.traverse(n=>{if(n.isMesh)parts.push(n);});
  if(!spec||!validate(parts,spec))return {available:false,reason:'검증한 GLB 구성과 다릅니다.',setProgress(){},setTime(){},reset(){},dispose(){}};
  curves.get(root)?.dispose();
  root.updateMatrixWorld(true);
  const t=toolkit(THREE,root,parts),measure=spec.fn(t,spec);
  let progress=0,closed=false;
  function setProgress(x){
    if(closed||!Number.isFinite(x))return;
    progress=clamp(x);t.sample(progress);
    return measure(progress);
  }
  const motion={
    available:true,modelId,caption:spec.caption,action:spec.action,focus:spec.focus,direction:spec.direction,span:spec.span,
    parts:[...t.touched],period:8,
    get progress(){return progress;},setProgress,
    setTime(seconds){return setProgress(.5-.5*Math.cos(TAU*seconds/this.period));},
    reset(){return setProgress(0);},
    dispose(){if(!closed){closed=true;t.clean();curves.delete(root);}}
  };
  curves.set(root,motion);return motion;
}

