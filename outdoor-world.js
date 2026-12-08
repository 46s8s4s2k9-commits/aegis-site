/* A real, camera-shared setting around the enclosure. Distant weather remains photographic. */
window.createAegisOutdoorWorld = function ({THREE, renderer, scene}) {
  const root = new THREE.Group();
  root.name = 'Deployment foundation and near ground';
  root.visible = false;
  scene.add(root);
  const ownedGeometry = new Set(), ownedMaterials = new Set(), ownedTextures = new Set();
  const keepGeo = value => (ownedGeometry.add(value), value);
  const keepMat = value => (ownedMaterials.add(value), value);
  const keepTex = value => (ownedTextures.add(value), value);
  const fade = {value:0};
  let dead = false, lastCoast = -1, lastCapture = -Infinity;
  let seed = 782409;
  const rand = () => ((seed = (Math.imul(seed,1664525) + 1013904223) >>> 0) / 4294967296);
  const lerp = THREE.MathUtils.lerp;

  // Irregular mineral aggregate is shared by the pad and the surrounding compacted apron.
  // Its scale is measured in world units, so macro moves reveal detail instead of enlarging a photograph.
  function mineralMap() {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 512;
    const context = canvas.getContext('2d');
    context.fillStyle = '#b6b6b6'; context.fillRect(0,0,512,512);
    for (let i=0;i<18000;i++) {
      const x=rand()*512, y=rand()*512, radius=.25+Math.pow(rand(),3)*2.8;
      const shade=Math.round(134+rand()*90);
      context.fillStyle=`rgba(${shade},${shade},${shade},${.08+rand()*.24})`;
      context.beginPath(); context.ellipse(x,y,radius,radius*(.4+rand()*.6),rand()*Math.PI,0,Math.PI*2); context.fill();
    }
    // Faint broad variation keeps the surface from looking like a perfectly uniform CG slab.
    for (let i=0;i<65;i++) {
      const x=rand()*512,y=rand()*512,r=20+rand()*95;
      const gradient=context.createRadialGradient(x,y,0,x,y,r);
      gradient.addColorStop(0,i%2?'rgba(70,70,70,.028)':'rgba(230,230,230,.035)');
      gradient.addColorStop(1,'rgba(130,130,130,0)');
      context.fillStyle=gradient; context.fillRect(x-r,y-r,r*2,r*2);
    }
    const texture=keepTex(new THREE.CanvasTexture(canvas));
    texture.wrapS=texture.wrapT=THREE.RepeatWrapping;
    texture.repeat.set(4,2);
    texture.anisotropy=Math.min(8,renderer.capabilities.getMaxAnisotropy());
    return texture;
  }
  const aggregate=mineralMap();
  const concreteColor=keepTex(aggregate.clone());
  concreteColor.colorSpace=THREE.SRGBColorSpace;
  concreteColor.repeat.set(7,3);
  concreteColor.needsUpdate=true;
  const worldFadeMaterial = material => {
    const before=material.onBeforeCompile;
    material.transparent=true;
    material.onBeforeCompile=shader=>{
      if (before) before(shader);
      shader.uniforms.deploymentPresence=fade;
      shader.fragmentShader='uniform float deploymentPresence;\n'+shader.fragmentShader.replace(
        '#include <alphamap_fragment>', '#include <alphamap_fragment>\ndiffuseColor.a *= deploymentPresence;');
    };
    material.customProgramCacheKey=()=> 'aegis-world-fade-v1';
    return keepMat(material);
  };
  const padMaterial=worldFadeMaterial(new THREE.MeshStandardMaterial({
    color:0x999993,map:concreteColor,roughness:.96,metalness:0,bumpMap:aggregate,bumpScale:.018,roughnessMap:aggregate,
    polygonOffset:true,polygonOffsetFactor:1,polygonOffsetUnits:1
  }));
  const pad=new THREE.Mesh(keepGeo(new THREE.BoxGeometry(6.5,.06,2.9)),padMaterial);
  pad.position.y=-.05; // Top is -0.02 m, directly below the existing feet at y=0.
  pad.castShadow=true; pad.receiveShadow=true; root.add(pad);

  const seamMaterial=worldFadeMaterial(new THREE.MeshStandardMaterial({color:0x655f54,roughness:1,transparent:true,opacity:.35,depthWrite:false}));
  for (const x of [-1.135,1.135]) {
    const seam=new THREE.Mesh(keepGeo(new THREE.BoxGeometry(.006,.001,2.865)),seamMaterial);
    seam.position.set(x,-.019,0); root.add(seam);
  }
  // Small external anchor tabs give the base a physical attachment without modifying the product.
  const anchorMaterial=worldFadeMaterial(new THREE.MeshStandardMaterial({color:0x717570,roughness:.8,metalness:.4}));
  const plateGeo=keepGeo(new THREE.BoxGeometry(.11,.007,.18));
  const boltGeo=keepGeo(new THREE.CylinderGeometry(.016,.016,.018,6));
  for(const x of [-3.12,3.12]) for(const z of [-1.27,1.27]) {
    const plate=new THREE.Mesh(plateGeo,anchorMaterial);plate.position.set(x,-.012,z);plate.receiveShadow=true;root.add(plate);
    const bolt=new THREE.Mesh(boltGeo,anchorMaterial);bolt.position.set(x,.001,z);bolt.castShadow=true;root.add(bolt);
  }

  // The calibrated photographic floor already follows the physical ground plane.
  // Keep it intact: an independently shaded CG patch creates a conspicuous pale halo.
  // Gravel is also supplied by that continuous location plate rather than duplicated as floating meshes.

  // A small offscreen pass reflects the *actual* enclosure. Surface breakup and a low
  // contribution keep this looking like wet rough concrete, rather than a mirror floor.
  const mirrorCamera=new THREE.PerspectiveCamera();
  const reflectionMatrix=new THREE.Matrix4(),biasMatrix=new THREE.Matrix4().set(.5,0,0,.5,0,.5,0,.5,0,0,.5,.5,0,0,0,1);
  const direction=new THREE.Vector3(),targetPoint=new THREE.Vector3();
  const viewport=new THREE.Vector4(),scissor=new THREE.Vector4();
  const reflectionTarget=new THREE.WebGLRenderTarget(640,400,{depthBuffer:true,stencilBuffer:false});
  reflectionTarget.texture.minFilter=THREE.LinearFilter;reflectionTarget.texture.magFilter=THREE.LinearFilter;
  const reflectionUniforms={image:{value:reflectionTarget.texture},projection:{value:reflectionMatrix},strength:{value:0},texel:{value:new THREE.Vector2(1/640,1/400)}};
  const reflectionMaterial=keepMat(new THREE.ShaderMaterial({
    uniforms:reflectionUniforms,transparent:true,depthWrite:false,toneMapped:false,
    vertexShader:`uniform mat4 projection;varying vec4 reflected;varying vec3 ground;
      void main(){vec4 p=modelMatrix*vec4(position,1.);ground=p.xyz;reflected=projection*p;gl_Position=projectionMatrix*viewMatrix*p;}`,
    fragmentShader:`uniform sampler2D image;uniform vec2 texel;uniform float strength;varying vec4 reflected;varying vec3 ground;
      float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
      float noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(hash(i),hash(i+vec2(1.,0.)),f.x),mix(hash(i+vec2(0.,1.)),hash(i+vec2(1.,1.)),f.x),f.y);}
      void main(){
        vec2 uv=reflected.xy/reflected.w;
        if(reflected.w<=0.||min(uv.x,uv.y)<0.||max(uv.x,uv.y)>1.)discard;
        // Fade capture boundaries into the wet floor instead of exposing a rectangular patch.
        vec2 border=min(uv,1.-uv);
        float captureFade=smoothstep(0.,.085,min(border.x,border.y));
        float wetPattern=noise(ground.xz*1.1)*.65+noise(ground.xz*3.7)*.35;
        vec2 ripple=vec2(noise(ground.xz*8.),noise(ground.zx*9.+5.))-.5;
        uv+=ripple*texel*4.;
        vec4 sampleColor=texture2D(image,uv)*.28;
        sampleColor+=texture2D(image,uv+texel*vec2(1.5,1.5))*.18;
        sampleColor+=texture2D(image,uv+texel*vec2(-1.5,1.5))*.18;
        sampleColor+=texture2D(image,uv+texel*vec2(2.5,-1.5))*.18;
        sampleColor+=texture2D(image,uv+texel*vec2(-2.5,-1.5))*.18;
        float puddle=.12+.88*smoothstep(.28,.67,wetPattern);
        float reach=1.-smoothstep(1.2,6.,length(max(abs(ground.xz)-vec2(3.35,1.55),vec2(0.))));
        gl_FragColor=vec4(sampleColor.rgb,sampleColor.a*strength*puddle*reach*captureFade);
        #include <colorspace_fragment>
      }`
  }));
  const reflection=new THREE.Mesh(keepGeo(new THREE.PlaneGeometry(25,22)),reflectionMaterial);
  reflection.rotation.x=-Math.PI/2;reflection.position.y=-.083;reflection.renderOrder=-1;root.add(reflection);
  const dryPad=new THREE.Color(0x999993),wetPad=new THREE.Color(0x8b9295);

  function capture(camera) {
    // Keep all renderer state intact; the caller owns the main camera and final draw.
    const oldTarget=renderer.getRenderTarget(),oldAutoClear=renderer.autoClear;
    const oldScissorTest=renderer.getScissorTest(),oldShadowUpdate=renderer.shadowMap.needsUpdate;
    renderer.getViewport(viewport);renderer.getScissor(scissor);
    const plane=-.084;
    mirrorCamera.position.copy(camera.position);mirrorCamera.position.y=2*plane-camera.position.y;
    camera.getWorldDirection(direction);targetPoint.copy(camera.position).add(direction);targetPoint.y=2*plane-targetPoint.y;
    mirrorCamera.up.copy(camera.up);mirrorCamera.up.y*=-1;
    mirrorCamera.lookAt(targetPoint);
    mirrorCamera.near=camera.near;mirrorCamera.far=camera.far;
    mirrorCamera.projectionMatrix.copy(camera.projectionMatrix);
    mirrorCamera.projectionMatrixInverse.copy(camera.projectionMatrixInverse);
    mirrorCamera.updateMatrixWorld();
    reflectionMatrix.copy(biasMatrix).multiply(mirrorCamera.projectionMatrix).multiply(mirrorCamera.matrixWorldInverse);
    const hidden=[];
    for(const child of scene.children){
      if(child===root||(child.isMesh&&child.position.y<=0&&child.geometry?.type==='PlaneGeometry')) {
        hidden.push([child,child.visible]);child.visible=false;
      }
    }
    try {
      renderer.shadowMap.needsUpdate=false;renderer.autoClear=true;
      renderer.setRenderTarget(reflectionTarget);renderer.setViewport(0,0,640,400);renderer.setScissorTest(false);
      renderer.render(scene,mirrorCamera);
    } finally {
      for(const [child,wasVisible] of hidden)child.visible=wasVisible;
      renderer.setRenderTarget(oldTarget);renderer.setViewport(viewport);renderer.setScissor(scissor);renderer.setScissorTest(oldScissorTest);
      renderer.autoClear=oldAutoClear;renderer.shadowMap.needsUpdate=oldShadowUpdate;
    }
  }
  function update({weight=0,coast=0,time=0,camera,detail=0}) {
    if(dead)return;
    const presence=Math.min(1,Math.max(0,weight)),wet=Math.min(1,Math.max(0,coast));
    root.visible=presence>.001;fade.value=presence;
    if(!root.visible){lastCapture=-Infinity;return;}
    if(wet!==lastCoast) {
      padMaterial.color.lerpColors(dryPad,wetPad,wet);padMaterial.roughness=lerp(.96,.84,wet);
      lastCoast=wet;
    }
    const close=typeof detail==='number'?detail:(detail?.weight||0);
    reflectionUniforms.strength.value=wet*presence*.42*(1-.5*close);
    reflection.visible=wet>.01;
    const now=performance.now();
    if(camera&&reflection.visible&&now-lastCapture>160){capture(camera);lastCapture=now;}
  }
  function dispose() {
    if(dead)return;dead=true;scene.remove(root);
    reflectionTarget.dispose();
    for(const geometry of ownedGeometry)geometry.dispose();
    for(const material of ownedMaterials)material.dispose();
    for(const texture of ownedTextures)texture.dispose();
  }
  return {update,dispose};
};
