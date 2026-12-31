// Three r160. Bake a contact-only footprint from the ground upward once per pose.
// Call update after setting matrixWorld and before the first scene render.
// groundY is the viewer's support plane in world coordinates, not box.min.y.
import * as T from 'three';

export function createContact(renderer, scene, ground) {
  const size = 256;
  const opts = { minFilter:T.LinearFilter, magFilter:T.LinearFilter, generateMipmaps:false };
  const result = new T.WebGLRenderTarget(size, size, opts);
  const scratch = new T.WebGLRenderTarget(size, size, {...opts, depthBuffer:false});
  const nearScene = new T.Scene(), passScene = new T.Scene();
  const camera = new T.OrthographicCamera(-1,1,1,-1,0,1);
  const passCamera = new T.OrthographicCamera(-1,1,1,-1,0,1);
  const depth = new T.ShaderMaterial({
    side:T.DoubleSide, blending:T.NoBlending, toneMapped:false,
    vertexShader:'void main(){gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader:'void main(){float h=max(0.,gl_FragCoord.z-.04);float w=exp(-3.5*h)*(1.-smoothstep(.6,.95,h));gl_FragColor=vec4(w,w,w,1.);}'
  });
  const uniforms = { src:{value:null}, stepUV:{value:new T.Vector2()} };
  const blur = new T.ShaderMaterial({
    uniforms, blending:T.NoBlending, toneMapped:false, depthWrite:false, depthTest:false,
    vertexShader:'varying vec2 tc;void main(){tc=uv;gl_Position=vec4(position.xy,0.,1.);}',
    fragmentShader:[
      'varying vec2 tc;uniform sampler2D src;uniform vec2 stepUV;',
      'void main(){',
      ' vec4 c=.19648255*texture2D(src,tc);',
      ' c+=.29690696*(texture2D(src,tc+stepUV*1.4117647)+texture2D(src,tc-stepUV*1.4117647));',
      ' c+=.09447040*(texture2D(src,tc+stepUV*3.2941176)+texture2D(src,tc-stepUV*3.2941176));',
      ' c+=.01038136*(texture2D(src,tc+stepUV*5.1764706)+texture2D(src,tc-stepUV*5.1764706));',
      ' gl_FragColor=c;',
      '}'
    ].join('\n')
  });
  const quad = new T.Mesh(new T.PlaneGeometry(2,2),blur);
  quad.frustumCulled=false;
  passScene.add(quad);

  const plane = new T.Mesh(new T.PlaneGeometry(1,1),new T.MeshBasicMaterial({
    color:0x000000,alphaMap:result.texture,transparent:true,opacity:.215,
    depthWrite:false,depthTest:true,toneMapped:false,fog:false
  }));
  plane.name='Contact shadow';
  plane.rotation.x=-Math.PI/2;
  plane.renderOrder=(ground?.renderOrder||0)+1;
  plane.raycast=()=>{};
  plane.visible=false;
  // Camera +Z points up in the depth image, -Z points up on this floor plane.
  const uv=plane.geometry.attributes.uv;
  for(let i=0;i<uv.count;i++)uv.setY(i,1-uv.getY(i));
  scene.add(plane);

  let enabled=true, ready=false, closed=false;
  function set(visible) {
    enabled=Boolean(visible);
    plane.visible=!closed && ready && enabled && ground?.visible!==false;
  }
  function update(root, groundY, maxD) {
    if(closed)return false;
    ready=false;
    set(enabled);
    if(!root || !Number.isFinite(groundY) || !(maxD>0) || !Number.isFinite(maxD) ||
       renderer.xr?.isPresenting || renderer.getContext().isContextLost())return false;
    const range=.072*maxD, gap=.04*range;
    const extent = new T.Box3(), bounds = new T.Box3();
    let hanging=false;
    // Proxy meshes share read-only geometry. No user callbacks, overrides or source mutation.
    root.traverseVisible(obj=>{
      if(hanging || !obj.isMesh || obj===ground || obj===plane || obj.isSkinnedMesh ||
         obj.isInstancedMesh || obj.morphTargetInfluences || !obj.geometry?.attributes.position)return;
      const mat=obj.material;
      if(!mat || mat.visible===false || (mat.transparent && mat.opacity<.5))return;
      const g=obj.geometry;
      if(g.boundingBox)bounds.copy(g.boundingBox);
      else bounds.setFromBufferAttribute(g.attributes.position);
      if(bounds.isEmpty())return;
      bounds.applyMatrix4(obj.matrixWorld);
      // Avoid painting across a suspended hook or pendant below the support plane.
      if(bounds.min.y < groundY - .045*maxD){hanging=true;return;}
      if(bounds.max.y<groundY-gap || bounds.min.y>=groundY+range-gap)return;
      extent.union(bounds);
      const proxy=new T.Mesh(g,depth);
      proxy.matrixAutoUpdate=false;
      proxy.matrix.copy(obj.matrixWorld);
      proxy.frustumCulled=false;
      nearScene.add(proxy);
    });
    if(hanging || extent.isEmpty()){nearScene.clear();return false;}
    const center=extent.getCenter(new T.Vector3());
    const span=extent.getSize(new T.Vector3());
    const width=Math.max(span.x,span.z,.35*maxD)*1.14,half=width*.5;
    Object.assign(camera,{left:-half,right:half,top:half,bottom:-half,near:0,far:range});
    camera.up.set(0,0,1);
    camera.position.set(center.x,groundY-gap,center.z);
    camera.lookAt(center.x,groundY+range,center.z);
    camera.updateProjectionMatrix();
    plane.position.set(center.x,groundY,center.z);
    plane.scale.set(width,width,1);

    const oldTarget=renderer.getRenderTarget(),face=renderer.getActiveCubeFace(),level=renderer.getActiveMipmapLevel();
    const saved=renderer.getClearColor(new T.Color()),alpha=renderer.getClearAlpha();
    const auto=renderer.autoClear,clip=renderer.clippingPlanes,shadows=renderer.shadowMap.enabled;
    try {
      renderer.shadowMap.enabled=false;
      renderer.clippingPlanes=[];
      renderer.autoClear=false;
      renderer.setClearColor(0,0);
      renderer.setRenderTarget(result);
      renderer.clear(true,true,false);
      renderer.render(nearScene,camera);
      uniforms.src.value=result.texture;
      uniforms.stepUV.value.set(1.45/size,0);
      renderer.setRenderTarget(scratch);
      renderer.render(passScene,passCamera);
      uniforms.src.value=scratch.texture;
      uniforms.stepUV.value.set(0,1.45/size);
      renderer.setRenderTarget(result);
      renderer.render(passScene,passCamera);
      ready=true;
    } finally {
      nearScene.clear();
      renderer.setRenderTarget(oldTarget,face,level);
      renderer.setClearColor(saved,alpha);
      renderer.shadowMap.enabled=shadows;
      renderer.autoClear=auto;
      renderer.clippingPlanes=clip;
      set(enabled);
    }
    return ready;
  }
  function dispose() {
    if(closed)return;
    closed=true;
    plane.removeFromParent();
    nearScene.clear();
    passScene.clear();
    for(const obj of [plane.geometry,plane.material,quad.geometry,blur,depth,result,scratch])obj.dispose();
  }
  return {update,set,dispose};
}
