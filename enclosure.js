/* AEGIS exterior renderer. Classic offline bundle.
 * Product geometry, studio lighting and the scroll-driven camera are at the top of this file.
 * The following Three.js r180 library and RoundedBoxGeometry are MIT licensed; see vendor/THREE-LICENSE.txt.
 */
(() => {
'use strict';
// AEGIS exterior. Geometry dimensions use the project's 6.10 × 2.90 × 2.45 enclosure.
// This factory takes care of the model and camera. The surrounding page owns interaction.
async function createAegisEnclosure(canvas, capture = null, preparing = null) {
  if (!canvas || !canvas.getContext || typeof window.createAegisInterior !== 'function') return null;
  const compact = matchMedia('(pointer: coarse)').matches || window.innerWidth < 760;
  // Off-screen preparation yields between geometry, lighting and shader work.
  // If scrolling resumes, drop speculative objects before doing another pass.
  const yieldTask = async () => {
    await new Promise(resolve => {
      if (preparing && window.requestIdleCallback) requestIdleCallback(resolve, {timeout:200});
      else setTimeout(resolve, 0);
    });
    if (preparing && !(await preparing())) throw Error('Inspection preparation interrupted');
  };
  let renderer;
  try {
    const attributes = {alpha:true, antialias:true, depth:true, stencil:false, premultipliedAlpha:true, preserveDrawingBuffer:Boolean(capture), powerPreference:'high-performance'};
    const context = canvas.getContext('webgl2',attributes);
    if (!context) return null;
    renderer = new THREE.WebGLRenderer({canvas, context, ...attributes});
  } catch {
    return null;
  }
  const configurations=new Map(), outdoorTargets=[];
  const geometries = new Map();
  const materials = new Set();
  const textures = new Set();
  const shadowViewport = new THREE.Vector2(1,1);
  const groundSoftness={value:.07};
  let outdoorWorld;
  let environment,interior,inspection,keyLight,skyLight,fillLight,rimLight,contactMaterial,receiver,disposed=false;
  const scene = new THREE.Scene();
  const present = capture?.createPass(THREE, renderer, scene) ?? (view => renderer.render(scene,view));
  const camera = new THREE.PerspectiveCamera(18,1,.50,70);
  const model = new THREE.Group();
  scene.add(model);
  const batches = new Map();
  const local = new THREE.Object3D();
  const v = (x,y,z) => new THREE.Vector3(x,y,z);
  const clamp = (x,min,max) => Math.max(min,Math.min(max,x));
  const radians = Math.PI/180;
  let assembly = model;
  function removableFace(name) {
    const group = new THREE.Group();
    group.name=name;
    // Composite the departing panels over the transparent inspection glass and flow overlays.
    group.renderOrder=12;
    group.userData.surfaces=new Map();
    model.add(group);
    return group;
  }
  const frontFace=removableFace('Complete front facade');
  const roofFace=removableFace('Roof deck, perimeter trim and upper fittings');
  const rightFace=removableFace('Right end wall and service hatches');
  function easeBetween(start,end,value) {
    const a=clamp((value-start)/(end-start),0,1);
    return a*a*(3-2*a);
  }

  function mat(color, metalness, roughness, extra = {}) {
    const material = new THREE.MeshStandardMaterial({color, metalness, roughness, ...extra});
    materials.add(material);
    return material;
  }
  // Shared, mipmapped micro-finish: changes the reflected light across metal without painting noisy dots.
  function finishMap(brushed){
    const size=128,data=new Uint8Array(size*size*4);
    let seed=brushed?1759:371;
    const sample=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
    for(let y=0;y<size;y++){
      const band=sample();
      for(let x=0;x<size;x++){
        const value=brushed ? .77*band+.23*sample() : sample();
        const shade=Math.round(153+value*100),i=(y*size+x)*4;
        data[i]=data[i+1]=data[i+2]=shade;data[i+3]=255;
      }
    }
    const map=new THREE.DataTexture(data,size,size);
    map.wrapS=map.wrapT=THREE.RepeatWrapping;map.repeat.set(4,5);
    map.magFilter=THREE.LinearFilter;map.minFilter=THREE.LinearMipmapLinearFilter;
    map.generateMipmaps=true;map.needsUpdate=true;textures.add(map);
    return map;
  }
  const coatGrain=finishMap(false),brushedGrain=finishMap(true);
  const coated=(color,roughness,extra={})=>mat(color,.19,roughness,{roughnessMap:coatGrain,...extra});
  if (preparing) { try { await yieldTask(); } catch { dispose(); return null; } }
  const metal=(color,metalness,roughness)=>mat(color,metalness,roughness,{roughnessMap:brushedGrain});
  const ivory=coated(0xe6e8e7,.47);
  const shell=coated(0xd6dadb,.54);
  const panel=coated(0xe2e5e5,.48);
  const solidFrame=metal(0xbac1c3,.59,.41);
  const casting=metal(0xb5bdbf,.64,.49);
  const aluminium=metal(0xbec6c7,.85,.33);
  const satin=metal(0x899297,.78,.35);
  const gasket=mat(0x262d30,.025,.84);
  const polymer=mat(0x30383d,.10,.43);
  const recess=mat(0x161c20,.07,.77);
  const light=new THREE.MeshBasicMaterial({color:0x67ddda,toneMapped:false});
  materials.add(light);
  const frontSkin=coated(0xe7e9e8,.39,{vertexColors:true});
  const endCoat=coated(0xd9ddde,.51);
  const endSkin=coated(0xe0e3e3,.41,{vertexColors:true});
  const insideSkin=coated(0xcad1d2,.54,{vertexColors:true});
  const deckMetal=metal(0xbac2c4,.55,.55);

  function geometry(key, create) {
    if (!geometries.has(key)) geometries.set(key,create());
    return geometries.get(key);
  }
  function part(geo,material,x,y,z,rx=0,ry=0,rz=0) {
    const movableProperties=assembly.userData.surfaces;
    if(movableProperties){
      let surface=movableProperties.get(material);
      if(!surface){
        surface=material.clone();
        surface.userData.originalTransparent=material.transparent;
        movableProperties.set(material,surface);
        materials.add(surface);
      }
      material=surface;
    }
    const key = assembly.uuid + geo.uuid + material.uuid;
    let group = batches.get(key);
    if (!group) {
      group = {geo,material,parent:assembly,matrices:[]};
      batches.set(key,group);
    }
    local.position.set(x,y,z);
    local.rotation.set(rx,ry,rz,'YXZ');
    local.updateMatrix();
    group.matrices.push(local.matrix.clone());
  }
  function box(w,h,d,material,x,y,z,bevel=.005,rx=0,ry=0,rz=0) {
    const geo = geometry(['box',w,h,d,bevel].join('/'), () => bevel > 0
      ? new RoundedBoxGeometry(w,h,d,bevel>=.014 && Math.max(w,h,d)>.16 ? 2 : 1,Math.min(bevel,w*.45,h*.45,d*.45)) : new THREE.BoxGeometry(w,h,d));
    part(geo,material,x,y,z,rx,ry,rz);
  }
  function cylinder(radius,length,material,x,y,z,axis='z',sides=12) {
    const geo = geometry(['rod',radius,length,sides].join('/'), () => new THREE.CylinderGeometry(radius,radius,length,sides));
    part(geo,material,x,y,z,axis==='z'?Math.PI/2:0,0,axis==='x'?Math.PI/2:0);
  }
  function hexBolt(x,y,z,axis='z',sign=1) {
    cylinder(.0124,.008,satin,x,y,z,axis,8);
    if (axis === 'z') box(.011,.0026,.002,polymer,x,y,z+.0042*sign,0,0,0,.54);
    else box(.002,.0026,.011,polymer,x+.0042*sign,y,z,0,.54,0,0);
  }
  function finishBatches() {
    for (const {geo,material,parent,matrices} of batches.values()) {
      let mesh;
      if (matrices.length === 1) {
        mesh = new THREE.Mesh(geo,material);
        mesh.matrix.copy(matrices[0]);
        mesh.matrixAutoUpdate = false;
      } else {
        mesh = new THREE.InstancedMesh(geo,material,matrices.length);
        matrices.forEach((matrix,i) => mesh.setMatrixAt(i,matrix));
        mesh.computeBoundingSphere();
      }
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      parent.add(mesh);
    }
    batches.clear();
  }

  // Roll-formed shallow grooves soften to flat land at both ends of each sheet.
  function formedSheet(w,h,ribs) {
    return geometry(['sheet',w,h,ribs].join('/'), () => {
      const vertices=[],normals=[],colors=[],uv=[],indices=[];
      const levels=[[-.5,0],[-.487,0],[-.473,.5],[-.457,1],[.457,1],[.473,.5],[.487,0],[.5,0]];
      const pitch=w/ribs;
      const depth=Math.min(.0046,pitch*.071);
      // A dipped land between radiused shoulders; explicit tool-profile normals retain the fine folds at shallow angles.
      const profile=[[0,0,0],[.27,0,0],[.33,.06,.18],[.37,.39,.62],[.42,.91,.31],
        [.455,1,0],[.49,.89,-.34],[.54,.33,-.61],[.58,.04,-.15],[.65,0,0]];
      const xs=[];
      for(let i=0;i<ribs;i++){
        for(const [offset,d,n] of profile)xs.push([((i+offset)/ribs-.5)*w,d,n]);
      }
      xs.push([w/2,0,0]);
      for(const [y,press] of levels){
        for(const [x,d,n] of xs){
          const u=x/w+.5;
          const bow=.0013*Math.sin((u+.12)*Math.PI*2)*Math.cos(y*Math.PI);
          // Leave a flat printing area on the upper fascia for the supplied artwork.
          const form = ribs===86 ? press*easeBetween(-2.36,-2.27,x) : press;
          vertices.push(x,y*h,bow-d*depth*form);
          const nx=n*1.22*form,ny=.006*Math.sin(y*Math.PI);
          const length=Math.hypot(nx,ny,1);
          normals.push(nx/length,ny/length,1/length);
          const foldedEdge=.024*Math.exp(-Math.min(u,1-u)*37);
          const grade=.972+.042*y-.076*d*form-foldedEdge-.022*(Math.abs(y)>.48?1:0);
          colors.push(grade,grade,grade);uv.push(u,y+.5);
        }
      }
      for(let row=0;row<levels.length-1;row++)for(let col=0;col<xs.length-1;col++){
        const a=row*xs.length+col,b=a+1,c=a+xs.length,d=c+1;
        indices.push(a,b,c,b,d,c);
      }
      const geo=new THREE.BufferGeometry();
      geo.setAttribute('position',new THREE.Float32BufferAttribute(vertices,3));
      geo.setAttribute('normal',new THREE.Float32BufferAttribute(normals,3));
      geo.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
      geo.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));geo.setIndex(indices);
      return geo;
    });
  }

  // Continuous folded perimeter, including the soft stamped radii at all four corners.
  function reveal(w,h,band,radius,height){
    return geometry(['reveal',w,h,band,radius,height].join('/'),()=>{
      const positions=[],uv=[],indices=[];
      const rings=[[0,0],[.22,.92],[.52,1],[1,.04]],steps=6,count=(steps+1)*4;
      for(const [inset,elevation] of rings){
        const d=inset*band,r=Math.max(.002,radius-d*.42);
        for(let corner=0;corner<4;corner++){
          const sx=corner===0 || corner===3?1:-1,sy=corner<2?1:-1;
          for(let j=0;j<=steps;j++){
            const angle=(corner+j/steps)*Math.PI/2;
            const x=sx*(w/2-d-r)+r*Math.cos(angle),y=sy*(h/2-d-r)+r*Math.sin(angle);
            positions.push(x,y,height*elevation);uv.push(x/w+.5,y/h+.5);
          }
        }
      }
      for(let row=0;row<rings.length-1;row++)for(let col=0;col<count;col++){
        const a=row*count+col,b=row*count+(col+1)%count,c=a+count,d=b+count;
        indices.push(a,b,c,b,d,c);
      }
      const geo=new THREE.BufferGeometry();
      geo.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
      geo.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));geo.setIndex(indices);geo.computeVertexNormals();
      return geo;
    });
  }
  function apertureLip(w,h){
    return geometry(['aperture lip',w,h].join('/'),()=>{
      const v=[],uv=[],idx=[],segments=40;
      const rings=[[1.14,.013],[1.045,.019],[.973,.015],[.88,-.002]];
      for(const [scale,z]of rings)for(let i=0;i<segments;i++){
        const a=i*2*Math.PI/segments,c=Math.cos(a),s=Math.sin(a);
        v.push(w*scale*c,h*scale*s,z);uv.push(.5+.5*c,.5+.5*s);
      }
      for(let j=0;j<rings.length-1;j++)for(let i=0;i<segments;i++){
        const a=j*segments+i,b=j*segments+(i+1)%segments;
        idx.push(a,b,a+segments,b,b+segments,a+segments);
      }
      const g=new THREE.BufferGeometry();
      g.setAttribute('position',new THREE.Float32BufferAttribute(v,3));
      g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));g.setIndex(idx);g.computeVertexNormals();return g;
    });
  }
  function windowPlate(w,h,rx,ry) {
    return geometry(['casting',w,h,rx,ry].join('/'), () => {
      const curve = new THREE.Shape();
      const x=w/2, y=h/2, r=.015;
      curve.moveTo(-x+r,-y); curve.lineTo(x-r,-y); curve.quadraticCurveTo(x,-y,x,-y+r);
      curve.lineTo(x,y-r); curve.quadraticCurveTo(x,y,x-r,y);
      curve.lineTo(-x+r,y); curve.quadraticCurveTo(-x,y,-x,y-r);
      curve.lineTo(-x,-y+r); curve.quadraticCurveTo(-x,-y,-x+r,-y);
      const aperture = new THREE.Path();
      aperture.absellipse(0,0,rx,ry,0,Math.PI*2,true,0); curve.holes.push(aperture);
      return new THREE.ExtrudeGeometry(curve,{depth:.014,bevelEnabled:true,bevelSize:.003,bevelThickness:.003,bevelSegments:3,curveSegments:15});
    });
  }

  // The Technology assembly stands on the original sectioned floor elevation.
  if (preparing) { try { await yieldTask(); } catch { dispose(); return null; } }
  box(5.94,.162,2.33,shell,0,.270,0,.012);
  box(5.91,2.56,.055,shell,0,1.45,-1.139,.009);
  box(.054,2.55,2.32,shell,-2.944,1.45,0,.009);
  assembly=rightFace;
  box(.054,2.55,2.32,shell,2.944,1.45,0,.009);
  assembly=frontFace;
  for(const x of [-2.866,2.866]) box(.048,2.16,.065,shell,x,1.293,1.153,.004);
  for (const side of [-1,1]) {
    const z=side*1.17;
    assembly=roofFace;
    box(5.92,.17,.095,solidFrame,0,2.79,z,.012);
    box(5.94,.065,.13,ivory,0,2.85,z,.01);
    assembly=model;
    // Openings interrupt the structural rail; a set-back dark interior and lower lip bound each pocket.
    for (const [x,w] of [[-2.29,1.33],[0,2.80],[2.29,1.33]]) box(w,.132,.14,solidFrame,x,.103,z,.009);
    box(5.91,.038,.147,solidFrame,0,.028,z,.005);
    for (const x of [-1.51,1.51]) {
      box(.215,.126,.055,recess,x,.105,z-side*.064,.004);
      box(.213,.008,.065,satin,x,.044,z-side*.023,.001);
    }
    box(5.93,.07,.15,solidFrame,0,.207,z,.006);
  }
  for (const z of [-.91,.91]) box(5.93,.099,.155,satin,0,.060,z,.009);
  // Four screwed step plates line the exposed front service edge above the forklift sill.
  for(let i=0;i<4;i++){
    const x=(i-1.5)*1.416;
    box(1.397,.008,.186,deckMetal,x,.353,1.048,.003);
    for(const z of [1.011,1.071])box(1.238,.006,.018,deckMetal,x,.360,z,.002);
    for(const dx of [-.65,.65])cylinder(.015,.005,aluminium,x+dx,.359,1.102,'y',12);
  }
  // Inside faces of the two retained walls have formed stiffeners and a finished top return.
  for(const x of [-1.47,1.47]){
    part(formedSheet(2.925,2.43,12),insideSkin,x,1.479,-1.106);
    for(const dx of [-1.40,1.40])for(const y of [.40,2.565])hexBolt(x+dx,y,-1.100);
  }
  part(formedSheet(2.257,2.43,10),insideSkin,-2.910,1.476,0,0,Math.PI/2);
  box(5.90,.034,.091,solidFrame,0,2.722,-1.137,.005);
  box(.091,.034,2.315,solidFrame,-2.939,2.722,0,.005);
  box(5.91,.042,.029,aluminium,0,.343,-1.082,.005);
  assembly=roofFace;
  box(5.99,.105,2.36,ivory,0,2.80,0,.018);
  for (let j=0;j<26;j++) box(.023,.012,2.19,solidFrame,-2.72+j*.2176,2.860,0,.005);
  assembly=model;
  for (const sx of [-1,1]) {
    assembly=model;
    box(.127,.128,2.32,solidFrame,sx*2.981,.103,0,.007);
    assembly=roofFace;
    box(.145,.15,2.35,ivory,sx*2.975,2.793,0,.01);
    for(const sz of [-1,1]) {
      assembly=sz>0?frontFace:model;
      box(.177,2.61,.168,ivory,sx*2.969,1.455,sz*1.140,.011);
      for (const y of [.094,2.815]) {
        assembly=y>2?roofFace:model;
        const x=sx*2.966, z=sz*1.16;
        box(.15,.152,.17,recess,x,y,z,.020);
        part(windowPlate(.176,.175,.036,.057),casting,x,y,z+sz*.075,0,sz>0?0:Math.PI);
        part(windowPlate(.19,.175,.036,.056),casting,x+sx*.070,y,z,0,sx*Math.PI/2);
        part(windowPlate(.176,.19,.035,.047),casting,x,y+.078,z,-Math.PI/2,0);
        part(apertureLip(.036,.057),satin,x,y,z+sz*.075,0,sz>0?0:Math.PI);
        part(apertureLip(.036,.056),satin,x+sx*.070,y,z,0,sx*Math.PI/2);
        part(apertureLip(.035,.047),satin,x,y+.078,z,-Math.PI/2,0);
      }
    }
  }

  assembly=frontFace;
  box(5.75,.364,.039,ivory,0,2.534,1.178,.004);
  part(formedSheet(5.73,.359,86),ivory,0,2.534,1.200);
  box(5.77,.024,.036,solidFrame,0,2.353,1.191,.004);

  // Each stamped door has one recessed pull, three hinge assemblies and a narrow compression seal.
  for(let i=0;i<4;i++) {
    const middle=(i-1.5)*1.433;
    if(i>0) box(.048,2.16,.065,shell,middle-.7165,1.293,1.153,.004);
    box(1.390,2.112,.037,gasket,middle,1.291,1.186,.012);
    box(1.374,2.094,.041,panel,middle,1.291,1.202,.014);
    part(formedSheet(1.358,2.073,21),frontSkin,middle,1.291,1.229);
    part(reveal(1.372,2.089,.009,.012,.0034),panel,middle,1.291,1.228);
    const handle=middle+.539;
    box(.132,.246,.022,polymer,handle,1.31,1.232,.012);
    box(.102,.206,.014,recess,handle,1.31,1.245,.010);
    part(reveal(.134,.246,.010,.014,.005),satin,handle,1.31,1.242);
    box(.065,.119,.014,polymer,handle,1.296,1.254,.010);
    box(.050,.009,.003,satin,handle,1.338,1.261,.0015);
    cylinder(.017,.007,aluminium,handle,1.278,1.262);
    box(.003,.014,.003,recess,handle,1.278,1.266,.001);
    for (const y of [.48,1.32,2.14]) {
      const x=middle-.685;
      box(.085,.117,.011,satin,x,y,1.231,.005);
      box(.041,.112,.011,aluminium,x+.014,y,1.240,.005);
      cylinder(.0095,.124,aluminium,x-.019,y,1.248,'y');
      for (const dy of [-.032,.032]) {
        cylinder(.014,.037,solidFrame,x-.020,y+dy,1.248,'y');
        cylinder(.005,.006,polymer,x+.022,y+dy,1.249);
      }
    }
  }

  assembly=model;
  // Long rear wall and left end retain their continuous weatherproof skin.
  part(formedSheet(5.76,2.465,82),shell,0,1.478,-1.184,0,Math.PI);
  part(formedSheet(2.14,2.465,32),shell,-2.983,1.478,0,0,-Math.PI/2);
  for (const z of [-1.20,1.20]) {
    for (const y of [.205,2.794]) {
      assembly=y>2?roofFace:model;
      for (let j=0;j<9;j++) hexBolt(-2.66+j*.665,y,z+Math.sign(z)*.018,'z',Math.sign(z));
    }
  }
  assembly=frontFace;
  for (const x of [-2.846,2.846]) for(const y of [.34,1.33,2.55]) hexBolt(x,y,1.213);

  // The entire right skin, including the access covers and handles, moves rigidly.
  assembly=rightFace;
  box(.033,2.465,2.115,gasket,2.976,1.479,0,.012);
  box(.037,2.447,2.097,endCoat,2.994,1.479,0,.014);
  const endFinish=geometry('end finish',()=>{
    const geo=new THREE.PlaneGeometry(2.079,2.427,18,20);
    const points=geo.getAttribute('position'), colors=[];
    for(let i=0;i<points.count;i++){
      const x=points.getX(i),y=points.getY(i);
      const edge=Math.min(1-Math.abs(x)/1.0395,1-Math.abs(y)/1.2135);
      const relief=.004*Math.cos(x*2.9+y*.6)*Math.sin(y*1.9+.4);
      points.setZ(i,relief*Math.min(1,Math.max(0,edge)*12));
      const grade=.954+.043*y+.018*Math.cos(x*2.8+y)-.038*Math.exp(-20*Math.max(0,edge));
      colors.push(grade,grade,grade);
    }
    geo.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));geo.computeVertexNormals();return geo;
  });
  part(endFinish,endSkin,3.019,1.479,0,0,Math.PI/2);
  part(reveal(2.093,2.441,.010,.016,.004),endCoat,3.019,1.479,0,0,Math.PI/2);
  box(.014,.219,.133,polymer,3.016,1.28,-.67,.008);
  box(.013,.156,.080,recess,3.026,1.28,-.67,.006);
  cylinder(.017,.008,aluminium,3.037,1.25,-.67,'x');
  box(.015,.467,.834,gasket,3.019,.521,.217,.009);
  box(.017,.451,.819,endCoat,3.030,.521,.217,.012);
  part(reveal(.823,.456,.010,.020,.003),aluminium,3.039,.521,.217,0,Math.PI/2);
  cylinder(.038,.008,satin,3.042,.517,-.071,'x');
  cylinder(.016,.009,polymer,3.047,.517,-.071,'x');
  for (const y of [.377,.674]) cylinder(.009,.06,aluminium,3.039,y,.623,'y');
  for (const z of [-.99,.99]) for (const y of [.304,.87,1.56,2.63]) hexBolt(3.018,y,z,'x');
  for (const y of [.31,2.64]) for (const z of [-.35,.36]) hexBolt(3.015,y,z,'x');
  assembly=frontFace;
  box(.041,.302,.013,solidFrame,2.969,2.475,1.228,.008);
  box(.032,.291,.016,light,2.969,2.475,1.239,.01);

  function addWordmark() {
    // Use the same supplied trademark on the enclosure and website.
    // The SVG only has a viewBox. Give its texture a real pixel buffer for WebGL.
    const label = document.createElement('canvas');
    label.width = 560;
    label.height = 435;
    const map = new THREE.CanvasTexture(label);
    const artwork = new Image();
    artwork.onload = () => {
      label.getContext('2d').drawImage(artwork, 0, 0, label.width, label.height);
      map.needsUpdate = true;
    };
    artwork.src = 'assets/brand-lockup.svg';
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    textures.add(map);
    const print = mat(0xffffff, .08, .55, {map, transparent:true, depthWrite:false});
    part(geometry('mark', () => new THREE.PlaneGeometry(.35, .272)), print, -2.58, 2.54, 1.245);
  }
  if (preparing) { try { await yieldTask(); } catch { dispose(); return null; } }
  assembly=frontFace;
  addWordmark();
  assembly=model;
  finishBatches();
  try { await yieldTask(); } catch { dispose(); return null; }

  // Broad studio reflectors give the powder coat and stainless fittings a neutral highlight.
  function studioEnvironment() {
    // Linear HDR radiance keeps the white stage while leaving visible strip reflections on bright metal.
    const w=256,h=128,data=new Uint16Array(w*h*4),half=THREE.DataUtils.toHalfFloat;
    const wrap=a=>Math.atan2(Math.sin(a),Math.cos(a));
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){
      const phi=(x+.5)/w*2*Math.PI,elevation=((y+.5)/h-.5)*Math.PI;
      const ceiling=.075+.39*Math.max(0,Math.sin(elevation));
      const left=Math.exp(-Math.pow(wrap(phi+1.08)/.33,4)-Math.pow((elevation-.47)/.68,4));
      const right=Math.exp(-Math.pow(wrap(phi-1.54)/.145,4)-Math.pow((elevation-.29)/.85,4));
      const top=Math.exp(-Math.pow(wrap(phi-.16)/1.20,4)-Math.pow((elevation-1.06)/.19,4));
      const floor=.12*Math.max(0,-Math.sin(elevation));
      const value=ceiling+floor+3.2*left+1.85*right+3.4*top;
      const i=(y*w+x)*4;
      data[i]=half(value*1.007);data[i+1]=half(value);data[i+2]=half(value*1.003);data[i+3]=half(1);
    }
    const tex=new THREE.DataTexture(data,w,h,THREE.RGBAFormat,THREE.HalfFloatType);
    tex.mapping=THREE.EquirectangularReflectionMapping;
    tex.needsUpdate=true;
    const pmrem=new THREE.PMREMGenerator(renderer);
    environment=pmrem.fromEquirectangular(tex);
    scene.environment=environment.texture;
    scene.environmentIntensity=.80;
    pmrem.dispose(); tex.dispose();
  }
  function groundShadow() {
    const image=document.createElement('canvas'); image.width=512; image.height=256;
    const ctx=image.getContext('2d'); const pixels=ctx.createImageData(512,256);
    for(let yy=0;yy<256;yy++) for(let xx=0;xx<512;xx++) {
      const x=(xx/511-.5)*9.4, z=(yy/255-.5)*5.7;
      const dx=Math.max(0,Math.abs(x)-2.91), dz=Math.max(0,Math.abs(z)-1.12);
      const d=Math.hypot(dx,dz);
      const sx=Math.max(0,Math.abs(x-.52)-2.85), sz=Math.max(0,Math.abs(z+.36)-1.05);
      const cast=Math.exp(-(sx*sx+sz*sz)/.22);
      pixels.data[(yy*512+xx)*4+3]=Math.round(131*Math.exp(-d*d/.060)+34*cast);
    }
    ctx.putImageData(pixels,0,0);
    const map=new THREE.CanvasTexture(image); textures.add(map);
    const shadow=new THREE.MeshBasicMaterial({map,transparent:true,depthWrite:false,toneMapped:false});
    // Soften only the floor shadow when the crop passes through its outer penumbra.
    shadow.onBeforeCompile = shader => {
      shader.uniforms.shadowViewport = {value:shadowViewport};
      shader.fragmentShader = 'uniform vec2 shadowViewport;\n' + shader.fragmentShader.replace(
        '#include <alphamap_fragment>',
        `#include <alphamap_fragment>
         vec2 frameUV = gl_FragCoord.xy / shadowViewport;
         vec2 edge = min(frameUV, 1.0 - frameUV);
         vec2 fade = smoothstep(vec2(0.006), vec2(0.068, 0.048), edge);
         diffuseColor.a *= fade.x * fade.y;`
      );
    };
    contactMaterial=shadow;materials.add(shadow);
    const floor=new THREE.Mesh(geometry('contact',()=>new THREE.PlaneGeometry(9.4,5.7)),shadow);
    floor.rotation.x=-Math.PI/2; floor.position.y=-.009; scene.add(floor);
    // This ground receives the current hardware silhouette. Unshadowed fragments stay transparent.
    const cast=new THREE.ShadowMaterial({opacity:0,transparent:true,depthWrite:false,toneMapped:false});
    cast.onBeforeCompile=shader=>{
      shader.uniforms.groundSoftness=groundSoftness;
      shader.vertexShader='varying vec2 floorXZ;\n'+shader.vertexShader.replace('#include <project_vertex>',
        '#include <project_vertex>\nfloorXZ=(modelMatrix*vec4(transformed,1.)).xz;');
      shader.fragmentShader='varying vec2 floorXZ;uniform float groundSoftness;\n'+shader.fragmentShader
        .replace('#include <shadowmask_pars_fragment>',`#include <shadowmask_pars_fragment>
          float groundLight(){
            #if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0
              vec4 sc=vDirectionalShadowCoord[0];
              vec3 uv=sc.xyz/sc.w;
              uv.z+=directionalLightShadows[0].shadowBias;
              if(min(uv.x,uv.y)<0. || max(uv.x,uv.y)>1. || uv.z>1.)return 1.;
              float fromBody=length(max(abs(floorXZ)-vec2(2.96,1.15),vec2(0.)));
              // A small contact penumbra broadens across the projecting cast shadow.
              vec2 spread=mix(.014,groundSoftness,smoothstep(.05,1.9,fromBody))/vec2(9.8,8.);
              float sum=0.;
              for(int i=0;i<24;i++){
                float j=float(i)+.5,angle=j*2.39996323;
                vec2 offset=vec2(cos(angle),sin(angle))*sqrt(j/24.)*spread;
                sum+=texture2DCompare(directionalShadowMap[0],uv.xy+offset,uv.z);
              }
              return sum/24.;
            #else
              return 1.;
            #endif
          }`).replace('1.0 - getShadowMask()', '1.0 - groundLight()');
    };
    materials.add(cast);
    receiver=new THREE.Mesh(geometry('deployment ground',()=>new THREE.PlaneGeometry(25,22)),cast);
    receiver.rotation.x=-Math.PI/2;receiver.position.y=-.012;receiver.receiveShadow=true;
    receiver.renderOrder=-2;receiver.visible=false;scene.add(receiver);
  }
  function dispose(){
    if(disposed) return;
    disposed=true;
    inspection?.reset();
    outdoorWorld?.dispose();
    configurations?.forEach(variant=>variant.dispose());
    interior?.dispose();
    for(const geo of geometries.values()) geo.dispose();
    for(const material of materials) material.dispose();
    for(const texture of textures) texture.dispose();
    model.traverse(node=>{if(node.isInstancedMesh)node.dispose();});
    scene.traverse(node=>{if(node.shadow)node.shadow.dispose();});
    for(const target of outdoorTargets)target.dispose();
    present.dispose?.(); environment?.dispose(); renderer.dispose();
  }
  try {
    renderer.setClearColor(0x000000,0);
    renderer.outputColorSpace=THREE.SRGBColorSpace;
    renderer.toneMapping=THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure=1.09;
    renderer.shadowMap.enabled=true;
    renderer.shadowMap.type=THREE.PCFShadowMap;
    interior=window.createAegisInterior(THREE,RoundedBoxGeometry);
    interior.root.visible=false;
    model.add(interior.root);
    await yieldTask();
    studioEnvironment(); groundShadow();
    await yieldTask();
    skyLight=new THREE.HemisphereLight(0xf5f7f8,0xa6aaac,.69);scene.add(skyLight);
    const sun=new THREE.DirectionalLight(0xfffcf8,2.92);
    sun.position.set(-6.0,6.9,5.15);
    sun.target.position.set(0,1.2,0);
    const shadowSize = capture ? 4096 : compact ? 1024 : 2048;
    keyLight=sun;
    sun.castShadow=true; sun.shadow.mapSize.set(shadowSize,shadowSize); sun.shadow.radius=2.2;
    Object.assign(sun.shadow.camera,{left:-4.9,right:4.9,top:4.0,bottom:-4.0,near:.1,far:17});
    sun.shadow.bias=-.00014; sun.shadow.normalBias=.005;
    scene.add(sun,sun.target);
    const fill=new THREE.PointLight(0xf4f7f9,19,20,2);
    fillLight=fill;fill.position.set(4.8,4.1,3.8); scene.add(fill);
    const rim=new THREE.DirectionalLight(0xffffff,.92);
    rimLight=rim;rim.position.set(-3,5,-4); scene.add(rim);
    renderer.shadowMap.autoUpdate=false; renderer.shadowMap.needsUpdate=true;
    outdoorWorld=window.createAegisOutdoorWorld?.({THREE,renderer,scene});
  } catch {
    dispose(); return null;
  }

  const center=v(0,1.45,0), corners=[];
  for(const x of [-3.08,3.08]) for(const y of [-.04,2.94]) for(const z of [-1.275,1.275]) {
    corners.push(v(x,y,z));
  }
  const forward=new THREE.Vector3(),right=new THREE.Vector3(),up=new THREE.Vector3();
  const relativeCorner=new THREE.Vector3();
  const dollyFraction=.022;
  let width=0,height=0,pixelRatio=0,pathDistance=0,explodedDistance=0;
  function bounds(xPair,yPair,zPair) {
    const points=[];
    for(const x of xPair)for(const y of yPair)for(const z of zPair)points.push(v(x,y,z));
    return points;
  }
  const frontBounds=bounds([-3.07,3.07],[.15,2.77],[1.035,1.28]);
  const roofBounds=bounds([-3.08,3.08],[2.69,2.94],[-1.28,1.28]);
  const endBounds=bounds([2.906,3.08],[.21,2.76],[-1.18,1.18]);

  function thermalFocus(progress) {
    return {
      liquid:easeBetween(.720,.778,progress)*(1-easeBetween(.855,.895,progress)),
      sensors:easeBetween(.860,.900,progress)*(1-easeBetween(.952,.990,progress))
    };
  }

  function aimAlongPath(progress,orbit) {
    const exterior=easeBetween(0,.23,progress);
    const interiorView=easeBetween(.36,.68,progress);
    const parting=easeBetween(.36,.50,progress)*(1-easeBetween(.50,.67,progress));
    // Finish at the Technology overview camera direction [0.17, 0.42, 1].
    const orbitWeight=easeBetween(.92,1,progress);
    const focus=thermalFocus(progress);
    const yaw=.655*(1-exterior)+.168*interiorView+.22*parting-.19*focus.liquid-.07*focus.sensors+(Number(orbit?.yaw)||0)*orbitWeight;
    const elevation=clamp(.078*(1-exterior)+.393*interiorView-.09*focus.liquid-.14*focus.sensors+(Number(orbit?.pitch)||0)*orbitWeight,-.03,1.14);
    center.set(.07*focus.liquid+.60*focus.sensors,1.45-.21*interiorView+.10*focus.liquid+.16*focus.sensors,.22*focus.liquid+.27*focus.sensors);
    forward.set(Math.sin(yaw)*Math.cos(elevation),Math.sin(elevation),Math.cos(yaw)*Math.cos(elevation));
    right.set(Math.cos(yaw),0,-Math.sin(yaw));
    up.crossVectors(forward,right);
  }

  function surfaceOpacity(group,alpha) {
    if(group.userData.alpha===alpha)return;
    group.userData.alpha=alpha;
    group.visible=alpha>.008;
    for(const surface of group.userData.surfaces.values()){
      surface.opacity=alpha;
      const transparent=surface.userData.originalTransparent || alpha<.999;
      if(surface.transparent!==transparent){
        surface.transparent=transparent;
        surface.depthWrite=!transparent;
        surface.needsUpdate=true;
      }
    }
  }

  let lastOpening=-1;
  function unfold(progress,time) {
    const opening=clamp((progress-.36)/.25,0,1);
    if(opening!==lastOpening){
      const frontTravel=easeBetween(.366,.588,progress);
      const roofTravel=easeBetween(.360,.560,progress);
      const rightTravel=easeBetween(.372,.582,progress);
      frontFace.position.set(-.68*frontTravel,-.15*frontTravel,1.12*frontTravel);
      roofFace.position.set(0,.91*roofTravel,-.075*roofTravel);
      rightFace.position.set(.99*rightTravel,.04*rightTravel,0);
      surfaceOpacity(frontFace,1-easeBetween(.476,.606,progress));
      surfaceOpacity(roofFace,1-easeBetween(.493,.602,progress));
      surfaceOpacity(rightFace,1-easeBetween(.502,.610,progress));
      lastOpening=opening;
      renderer.shadowMap.needsUpdate=true;
    }
    const show=progress>.356;
    if(interior.root.visible!==show)renderer.shadowMap.needsUpdate=true;
    interior.root.visible=show;
    if(show){
      const focus=thermalFocus(progress),overview=easeBetween(.960,.995,progress);
      interior.update({air:easeBetween(.58,.69,progress)*(1-.92*easeBetween(.72,.78,progress))+.20*overview,
        liquid:capture?.hero ? 1 : focus.liquid,sensors:focus.sensors,focus,progress,time});
      // The reading-stage label travels with the probe on the enlarged middle rack.
      interior.anchors.sensors.set(-1.48,.50,.890).lerp(v(.735,1.57,.274),focus.sensors);
    }
  }

  const anchorPoint=new THREE.Vector3(),anchorDirection=new THREE.Vector3(),hit=new THREE.Vector3();
  const ray=new THREE.Ray();
  const retainedWalls=[
    new THREE.Box3(v(-2.98,.23,-1.19),v(2.99,2.74,-1.105)),
    new THREE.Box3(v(-3.018,.23,-1.16),v(-2.916,2.74,1.165))
  ];
  function projectAnchors() {
    const normalized={};
    for(const [name,point] of Object.entries(interior.anchors)){
      anchorPoint.copy(point).applyMatrix4(interior.root.matrixWorld);
      const distance=camera.position.distanceTo(anchorPoint);
      ray.set(camera.position,anchorDirection.copy(anchorPoint).sub(camera.position).normalize());
      const obscured=retainedWalls.some(wall=>ray.intersectBox(wall,hit) && hit.distanceTo(camera.position)<distance-.025);
      anchorPoint.project(camera);
      normalized[name]={x:(anchorPoint.x+1)*.5,y:(1-anchorPoint.y)*.5,visible:!obscured && Math.abs(anchorPoint.x)<1 && Math.abs(anchorPoint.y)<1};
    }
    return normalized;
  }

  function createComponentInspection(){
    const parts=new Map(),walls=[];
    const raycaster=new THREE.Raycaster(),ndc=new THREE.Vector2();
    const projected=new THREE.Vector3(),location=new THREE.Vector3(),lo=new THREE.Vector3(),hi=new THREE.Vector3();
    const screenDir=new THREE.Vector3(),box=new THREE.Box3(),inverse=new THREE.Matrix4(),relative=new THREE.Matrix4();
    const shifted=new THREE.Vector3();
    const hitList=[];
    let active=null,enabled=false,settling=false,immediate=false,previousTime=0;
    const minimumProgress=.72;

    function entries(){
      if(parts.size || !enabled)return;
      model.updateWorldMatrix(true,true);
      const ownedMeshes=new Set();
      for(const {id,root,anchor,meshes} of interior.getComponents()){
        const localBounds=new THREE.Box3().makeEmpty();
        inverse.copy(root.matrixWorld).invert();
        for(const mesh of meshes){
          if(!mesh.geometry.boundingBox)mesh.geometry.computeBoundingBox();
          relative.multiplyMatrices(inverse,mesh.matrixWorld);
          localBounds.union(box.copy(mesh.geometry.boundingBox).applyMatrix4(relative));
          ownedMeshes.add(mesh);
        }
        if(localBounds.isEmpty())continue;
        parts.set(id,{id,root,anchor,meshes,localBounds,rest:root.position.clone(),offset:new THREE.Vector3(),weight:0,accents:[],material:null});
      }
      model.traverseVisible(object=>{
        if(!object.isMesh || ownedMeshes.has(object) || object.userData.aegisPickThrough || object.material?.isShaderMaterial)return;
        if(object.material?.transparent && object.material.opacity<.10)return;
        if(!object.geometry.boundingBox)object.geometry.computeBoundingBox();
        walls.push(object);
      });
    }

    function createAccent(part){
      if(part.material)return;
      const material=new THREE.ShaderMaterial({
        uniforms:{lift:{value:0}},
        vertexShader:`
          varying vec3 normalView;
          varying vec3 positionView;
          void main(){
            vec4 p=modelViewMatrix*vec4(position,1.0);
            normalView=normalMatrix*normal;
            positionView=p.xyz;
            gl_Position=projectionMatrix*p;
          }`,
        fragmentShader:`
          uniform float lift;
          varying vec3 normalView;
          varying vec3 positionView;
          void main(){
            float grazing=1.0-abs(dot(normalize(normalView),normalize(-positionView)));
            vec3 accent=mix(vec3(.54,.81,.84),vec3(.32,.85,.89),grazing);
            gl_FragColor=vec4(accent,lift*(.06+.35*pow(grazing,1.7)));
            #include <colorspace_fragment>
          }`,
        transparent:true,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-1
      });
      part.material=material;
      for(const body of part.meshes){
        if(!body.geometry.hasAttribute('normal') || body.isInstancedMesh)continue;
        const accent=new THREE.Mesh(body.geometry,material);
        accent.userData.aegisPickThrough=true;
        accent.raycast=()=>{};
        accent.renderOrder=8;
        body.add(accent);
        part.accents.push(accent);
      }
    }

    function positionPart(part){
      // Bring the selected assembly toward the viewer and slightly above its mount.
      // Nested plates and probes stay attached when their parent assembly moves.
      const amount=part.weight*(immediate ? .44 : 1);
      const probe=part.id.startsWith('sensor-');
      const spread=clamp(part.anchor.x/2.8,-1,1)*(probe ? .043 : .077);
      part.offset.copy(forward).multiplyScalar(probe ? .18 : .264);
      part.offset.addScaledVector(up,probe ? .061 : .10).addScaledVector(right,spread);
      part.offset.z+=.038;
      part.offset.multiplyScalar(amount);
      shifted.copy(part.rest).add(part.offset);
      if(part.root.position.distanceToSquared(shifted)>1e-12){
        part.root.position.copy(shifted);
        renderer.shadowMap.needsUpdate=true;
      }
      if(part.material){
        part.material.uniforms.lift.value=part.weight;
        for(const accent of part.accents)accent.visible=part.weight>.001;
      }
    }

    function reset(){
      for(const part of parts.values()){
        if(!disposed && part.root.position.distanceToSquared(part.rest)>1e-12)renderer.shadowMap.needsUpdate=true;
        part.root.position.copy(part.rest);part.weight=0;part.offset.set(0,0,0);
        if(part.material){
          for(const accent of part.accents)accent.removeFromParent();
          part.material.dispose();
        }
      }
      parts.clear();walls.length=0;active=null;settling=false;previousTime=0;
    }

    function update(progress){
      const available=progress>=minimumProgress;
      if(!available && enabled)reset();
      enabled=available;
      if(!enabled)return;
      if(!parts.size || (!active && !settling))return;
      const now=performance.now()/1000;
      const dt=Math.max(0,Math.min(previousTime ? now-previousTime : 1/60,.065));
      previousTime=now;
      settling=false;
      for(const part of parts.values()){
        const target=part.id===active?1:0;
        if(!part.weight && !target)continue;
        const next=immediate?target:part.weight+(target-part.weight)*(1-Math.exp(-dt*(target?17:21)));
        part.weight=Math.abs(target-next)<.003?target:next;
        positionPart(part);
        if(part.weight!==target)settling=true;
      }
    }

    function select(id,options={}){
      if(enabled)entries();
      const next=id && enabled && parts.has(id)?id:null;
      if(active===next && !options.immediate)return active;
      immediate=Boolean(options.immediate);
      active=next;
      if(active)createAccent(parts.get(active));
      settling=true;
      previousTime=0;
      if(immediate){
        for(const part of parts.values()){
          part.weight=part.id===active?1:0;
          positionPart(part);
        }
        settling=false;
        model.updateWorldMatrix(true,true);
      }
      return active;
    }

    function closestSurface(){
      hitList.length=0;
      raycaster.intersectObjects(walls,false,hitList);
      for(const part of parts.values()){
        if(!raycaster.ray.intersectsBox(box.copy(part.localBounds).applyMatrix4(part.root.matrixWorld)))continue;
        raycaster.intersectObjects(part.meshes,false,hitList);
      }
      // raycaster sorts the shared result array after each batch. The nearest visible surface wins.
      for(const intersection of hitList){
        const mesh=intersection.object,material=Array.isArray(mesh.material)?mesh.material[intersection.face?.materialIndex || 0]:mesh.material;
        if(!mesh.visible || !material?.visible || (material.transparent && material.opacity<.025))continue;
        return {id:mesh.userData.aegisComponent || null,distance:intersection.distance};
      }
      return null;
    }

    function pick(x,y){
      if(!enabled || disposed || !(x>=0 && x<=1 && y>=0 && y<=1))return null;
      entries();
      ndc.set(x*2-1,1-y*2);raycaster.setFromCamera(ndc,camera);
      const moved=[];
      for(const part of parts.values())if(part.weight>.001)moved.push(part);
      if(!moved.length)return closestSurface()?.id ?? null;
      const shown=closestSurface();
      if(shown?.id===active && active)return active;
      // A lifted part can leave its original footprint. Intersect its actual resting geometry as well
      // so a stationary pointer does not alternate between that part and whatever is behind it.
      let restHit;
      try{
        for(const part of moved)part.root.position.copy(part.rest);
        for(const part of moved)part.root.updateWorldMatrix(true,true);
        restHit=closestSurface();
      }finally{
        for(const part of moved)part.root.position.copy(part.rest).add(part.offset);
        for(const part of moved)part.root.updateWorldMatrix(true,true);
      }
      if(active && restHit?.id===active && (!shown || shown.distance>=restHit.distance-.035))return active;
      return shown?.id ?? null;
    }

    function project(id){
      if(!enabled || disposed)return null;
      entries();
      const part=parts.get(id);if(!part)return null;
      location.copy(part.anchor).applyMatrix4(part.root.matrixWorld);
      const distance=camera.position.distanceTo(location);
      const src=camera.position;
      ray.set(src,screenDir.copy(location).sub(src).normalize());
      const behindWall=retainedWalls.some(wall=>ray.intersectBox(wall,hit) && hit.distanceTo(src)<distance-.025);
      projected.copy(location).project(camera);
      const x=(projected.x+1)*.5,y=(1-projected.y)*.5;
      lo.copy(part.localBounds.min);hi.copy(part.localBounds.max);
      let left=1,top=1,right=0,bottom=0;
      for(let i=0;i<8;i++){
        projected.set(i&1?hi.x:lo.x,i&2?hi.y:lo.y,i&4?hi.z:lo.z).applyMatrix4(part.root.matrixWorld).project(camera);
        const px=(1+projected.x)*.5,py=(1-projected.y)*.5;
        left=Math.min(left,px);top=Math.min(top,py);right=Math.max(right,px);bottom=Math.max(bottom,py);
      }
      return {x,y,visible:!behindWall && x>0 && x<1 && y>0 && y<1,bounds:{left,top,right,bottom}};
    }

    return {update,pick,select,project,reset,animating:()=>settling,
      list:()=>interior.getComponents().map(part=>part.id)};
  }

  function fitView(points=corners,dx=0,dy=0,dz=0) {
    const halfHeight=Math.tan(camera.fov*radians*.5),halfWidth=halfHeight*camera.aspect;
    let distance=0;
    for(const corner of points){
      relativeCorner.set(corner.x+dx,corner.y+dy,corner.z+dz).sub(center);
      const x=Math.abs(relativeCorner.dot(right))/(halfWidth*.91);
      const y=Math.abs(relativeCorner.dot(up))/(halfHeight*.87);
      distance=Math.max(distance,relativeCorner.dot(forward)+Math.max(x,y));
    }
    return distance;
  }
  function fitPath() {
    // Calculate a single distance for the authored move; manually orbiting only backs away if necessary.
    let distance=0;
    explodedDistance=0;
    for(let i=0;i<=72;i++){
      const progress=i/72;
      // Reserve the authored opening distance; reading shots are fitted separately at draw time.
      aimAlongPath(Math.min(progress,.70));
      const dolly=1-dollyFraction*easeBetween(0,.23,progress);
      distance=Math.max(distance,fitView()/dolly);
      if(progress>.36 && progress<.613){
        const front=easeBetween(.366,.588,progress),roof=easeBetween(.360,.560,progress),end=easeBetween(.372,.582,progress);
        explodedDistance=Math.max(explodedDistance,
          fitView(frontBounds,-.68*front,-.15*front,1.12*front),
          fitView(roofBounds,0,.91*roof,-.075*roof),
          fitView(endBounds,.99*end,.04*end,0));
      }
    }
    return distance;
  }

  const readingCopy=document.getElementById('detailCopy'),readingStage=canvas.closest('.stage');
  const readingSamples=Array.from({length:32},()=>new THREE.Vector3());
  function frameReadingView(authoredDistance,weight=1,withPanels=false){
    if(capture?.hero || weight<=0)return authoredDistance;
    // The WebGL viewport is transformed by its parent. Fit the visible intersection in
    // page pixels, then convert it back to the camera's normalized projection space.
    const rect=canvas.getBoundingClientRect(),stageRect=readingStage?.getBoundingClientRect();
    const screenLeft=Math.max(0,stageRect?.left??0),screenTop=Math.max(0,stageRect?.top??0);
    const screenRight=Math.min(innerWidth,stageRect?.right??innerWidth),screenBottom=Math.min(innerHeight,stageRect?.bottom??innerHeight);
    const sidePad=clamp(rect.width*.045,18,48),floorPad=clamp(rect.height*.085,25,72);
    let copyBottom=screenTop;
    if(readingCopy){
      const title=readingCopy.querySelector('h2'),description=readingCopy.querySelector('p');
      const titleStyle=getComputedStyle(title),descriptionStyle=getComputedStyle(description);
      const small=innerWidth<=900;
      // Reserve a stable text block so changing captions cannot make the camera jump.
      const copyHeight=Math.max(readingCopy.offsetHeight,Math.ceil(
        parseFloat(titleStyle.lineHeight)*(small?2:1)+parseFloat(titleStyle.marginBottom)+
        parseFloat(descriptionStyle.lineHeight)*(small?3:2))+1);
      copyBottom=(stageRect?.top??0)+readingCopy.offsetTop+copyHeight+22;
    }
    const left=(Math.max(rect.left,screenLeft)+sidePad-rect.left)/rect.width;
    const rightEdge=(Math.min(rect.right,screenRight)-sidePad-rect.left)/rect.width;
    const top=(Math.max(rect.top+18,screenTop+18,copyBottom)-rect.top)/rect.height;
    const bottom=(Math.min(rect.bottom,screenBottom)-floorPad-rect.top)/rect.height;
    if(!(rightEdge>left&&bottom>top))return authoredDistance;
    const l=2*left-1,r=2*rightEdge-1,b=1-2*bottom,t=1-2*top;
    const halfHeight=Math.tan(camera.fov*radians*.5),halfWidth=halfHeight*camera.aspect;
    let count=0;
    function include(points,offset){
      for(const point of points){
        relativeCorner.copy(point);if(offset)relativeCorner.add(offset);relativeCorner.sub(center);
        readingSamples[count++].set(relativeCorner.dot(right),relativeCorner.dot(up),relativeCorner.dot(forward));
      }
    }
    include(corners);
    if(withPanels){
      if(roofFace.visible)include(roofBounds,roofFace.position);
      if(rightFace.visible)include(endBounds,rightFace.position);
      if(frontFace.visible)include(frontBounds,frontFace.position);
    }
    // Solve the perspective inequalities for every pair of bounding-box corners.
    // At this distance a lateral camera shift exists that keeps the entire body in frame.
    let distance=authoredDistance;
    for(let i=0;i<count;i++){
      const a=readingSamples[i];distance=Math.max(distance,a.z+camera.near);
      for(let j=0;j<count;j++){
        const c=readingSamples[j];
        distance=Math.max(distance,
          (a.x-c.x+halfWidth*(r*a.z-l*c.z))/(halfWidth*(r-l)),
          (a.y-c.y+halfHeight*(t*a.z-b*c.z))/(halfHeight*(t-b)));
      }
    }
    let minX=-Infinity,maxX=Infinity,minY=-Infinity,maxY=Infinity;
    for(let i=0;i<count;i++){
      const p=readingSamples[i],depth=distance-p.z;
      minX=Math.max(minX,p.x-r*halfWidth*depth);maxX=Math.min(maxX,p.x-l*halfWidth*depth);
      minY=Math.max(minY,p.y-t*halfHeight*depth);maxY=Math.min(maxY,p.y-b*halfHeight*depth);
    }
    // Prefer the requested focus target, constrained only when it would crop the product.
    center.addScaledVector(right,clamp(0,minX,maxX)*weight).addScaledVector(up,clamp(0,minY,maxY)*weight);
    return THREE.MathUtils.lerp(authoredDistance,distance,weight);
  }

  // A deployment is filmed by a single, calibrated camera. The feet, horizon and lens
  // stay fixed while the sheet metal moves and the concealed equipment changes variant.
  const deploymentCamera=camera.clone(),deploymentTarget=new THREE.Vector3();
  const contactPoints=[v(-2.97,0,1.16),v(2.97,0,1.16),v(-2.97,0,-1.16),v(2.97,0,-1.16)];
  const stageTarget=v(0,1.43,0),projectedPoint=new THREE.Vector3();
  let extended=false,faceKey='',shadowPose='',deployment=null,weatherWeight=-1,coastalWeight=-1;
  const shadeColor=new THREE.Color();
  const lighting=[
    [0xf5f7f8,0xa6aaac,0xfffcf8,0xf4f7f9,0xffffff],
    [0xf3ddc6,0xb28b60,0xffd7a7,0xf3e7d7,0xffdbab],
    [0xb1c3d1,0x697680,0xd9e8f3,0xb9ccdf,0xb1cada]
  ].map(profile=>profile.map(color=>new THREE.Color(color)));
  const studioSun=v(-6.0,6.9,5.15),outdoorSun=v(-7.2,5.8,3.4);
  // Prefilter the outdoor reflections once per site. During a weather transition only the
  // small radiance atlas is blended, keeping the material shaders and the camera unchanged.
  let weatherMaps=null;
  const finishSeeds=[coatGrain,brushedGrain].map(map=>({map,original:map.image.data.slice()}));
  const finishes=[...materials].filter(m=>m.roughnessMap===coatGrain||m.roughnessMap===brushedGrain)
    .map(material=>({material,original:material.roughness,painted:material.roughnessMap===coatGrain}));
  function weatherReflection(generator,coastal){
    const w=256,h=128,pixels=new Uint16Array(w*h*4),half=THREE.DataUtils.toHalfFloat;
    const skyTop=coastal ? [.22,.31,.40] : [.86,.69,.53];
    const skyRim=coastal ? [.63,.74,.82] : [1.25,.88,.55];
    const terrain=coastal ? [.22,.25,.28] : [.57,.405,.275];
    const sun=outdoorSun.clone().sub(keyLight.target.position).normalize();
    for(let y=0;y<h;y++){
      const elevation=((y+.5)/h-.5)*Math.PI,z=Math.sin(elevation),level=Math.cos(elevation);
      for(let x=0;x<w;x++){
        const phi=((x+.5)/w-.5)*Math.PI*2;
        const sx=level*Math.cos(phi),sz=level*Math.sin(phi);
        const facing=sun.x*sx+sun.y*z+sun.z*sz;
        const sky=easeBetween(-.085,.095,z),zenith=Math.max(0,z)**.60;
        const weather=coastal ? .94+.10*Math.sin(phi*2.0+elevation*6.2)*Math.cos(elevation*2.8) : 1;
        const glow=Math.exp((facing-1)*(coastal?4.4:23))*(coastal ? .55 : 1.30)+
          (coastal?0:Math.exp((facing-1)*370)*3.6);
        const i=4*(x+y*w);
        for(let channel=0;channel<3;channel++){
          const skyValue=(skyRim[channel]+(skyTop[channel]-skyRim[channel])*zenith)*weather;
          const ground=terrain[channel]*(.71+.29*level);
          const sunTint=coastal?1:1-.15*channel;
          pixels[i+channel]=half(ground+(skyValue-ground)*sky+glow*sunTint);
        }
        pixels[i+3]=half(1);
      }
    }
    const texture=new THREE.DataTexture(pixels,w,h,THREE.RGBAFormat,THREE.HalfFloatType);
    texture.mapping=THREE.EquirectangularReflectionMapping;texture.needsUpdate=true;
    const result=generator.fromEquirectangular(texture);texture.dispose();return result;
  }
  function createWeatherMaps(){
    const generator=new THREE.PMREMGenerator(renderer);
    const dry=weatherReflection(generator,false),wet=weatherReflection(generator,true);generator.dispose();
    const blend=dry.clone();blend.texture.mapping=THREE.CubeUVReflectionMapping;
    const uniforms={a:{value:dry.texture},b:{value:wet.texture},t:{value:0}};
    const material=new THREE.ShaderMaterial({uniforms,depthTest:false,depthWrite:false,toneMapped:false,blending:THREE.NoBlending,
      vertexShader:'varying vec2 radianceUV;void main(){radianceUV=uv;gl_Position=vec4(position.xy,0.,1.);}',
      fragmentShader:'uniform sampler2D a;uniform sampler2D b;uniform float t;varying vec2 radianceUV;void main(){gl_FragColor=mix(texture2D(a,radianceUV),texture2D(b,radianceUV),t);}'
    });
    materials.add(material);
    const generatorScene=new THREE.Scene(),generatorCamera=new THREE.Camera();
    generatorScene.name='Outdoor reflection interpolation';outdoorTargets.push(dry,wet,blend);
    const quad=new THREE.Mesh(geometry('radiance blend',()=>new THREE.PlaneGeometry(2,2)),material);
    quad.frustumCulled=false;generatorScene.add(quad);
    return {dry,wet,blend,uniforms,scene:generatorScene,camera:generatorCamera};
  }
  function setOutdoorReflection(weight,coast){
    if(weight===0){scene.environment=environment.texture;return;}
    if(!weatherMaps)weatherMaps=createWeatherMaps();
    const maps=weatherMaps;
    if(weight===1&&(coast===0||coast===1)){
      scene.environment=(coast===1?maps.wet:maps.dry).texture;return;
    }
    maps.uniforms.a.value=weight<1?environment.texture:maps.dry.texture;
    maps.uniforms.b.value=weight<1?maps.dry.texture:maps.wet.texture;
    maps.uniforms.t.value=weight<1?weight:coast;
    const previousTarget=renderer.getRenderTarget(),shadowEnabled=renderer.shadowMap.enabled;
    renderer.shadowMap.enabled=false;renderer.setRenderTarget(maps.blend);
    renderer.render(maps.scene,maps.camera);
    renderer.setRenderTarget(previousTarget);renderer.shadowMap.enabled=shadowEnabled;
    scene.environment=maps.blend.texture;
  }
  function setOutdoorFinish(weight,coast){
    // Outdoors the micro-finish remains restrained on broad painted faces. A wet coating
    // takes a slightly narrower reflection on the coast while actual metal folds stay sharp.
    if(weight!==weatherWeight){
      for(const {map,original} of finishSeeds){
        const pixels=map.image.data;
        if(weight===0)pixels.set(original);
        else for(let i=0;i<pixels.length;i+=4){
          const shade=Math.round(THREE.MathUtils.lerp(original[i],233+(original[i]-203)*.28,weight));
          pixels[i]=pixels[i+1]=pixels[i+2]=shade;
        }
        map.needsUpdate=true;
      }
    }
    for(const {material,original,painted} of finishes){
      const finish=painted?THREE.MathUtils.lerp(.94,.73,coast):THREE.MathUtils.lerp(.98,.86,coast);
      material.roughness=original*THREE.MathUtils.lerp(1,finish,weight);
    }
  }

  // Environment marks belong to the metal surface and remain attached during panel travel.
  const weatherFinish={value:new THREE.Vector2(0,0)};
  for(const {material,painted} of finishes){
    if(!painted)continue;
    material.onBeforeCompile=shader=>{
      shader.uniforms.weatherFinish=weatherFinish;
      shader.vertexShader='varying vec3 finishPosition;\n'+shader.vertexShader.replace('#include <project_vertex>',`#include <project_vertex>
        vec4 weatherPoint=vec4(transformed,1.);
        #ifdef USE_INSTANCING
        weatherPoint=instanceMatrix*weatherPoint;
        #endif
        finishPosition=(modelMatrix*weatherPoint).xyz;`);
      shader.fragmentShader='varying vec3 finishPosition;uniform vec2 weatherFinish;\n'+shader.fragmentShader.replace('#include <color_fragment>',`#include <color_fragment>
        float grain=fract(sin(dot(finishPosition.xz*43.,vec2(12.9898,78.233)))*43758.5453);
        float dust=(1.-smoothstep(.05,.52,finishPosition.y))*(.15+.13*grain)*weatherFinish.x*(1.-weatherFinish.y);
        diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.34,.255,.155),dust);
        float wetFoot=(1.-smoothstep(.02,.36,finishPosition.y))*.18*weatherFinish.x*weatherFinish.y;
        float streak=pow(.5+.5*sin(finishPosition.x*83.+sin(finishPosition.x*23.)*5.+finishPosition.y*.28),12.);
        wetFoot+=streak*.035*weatherFinish.x*weatherFinish.y;
        diffuseColor.rgb*=1.-wetFoot;
      `);
    };
    material.customProgramCacheKey=()=> 'aegis-environment-finish-1';
  }

  const depthControls=new Map();
  let usePanelDepth=false;
  function panelShadowCoverage(active){
    if(active===usePanelDepth)return;
    usePanelDepth=active;
    for(const group of [roofFace,rightFace,frontFace]){
      if(active&&!depthControls.has(group)){
        const coverage={value:1};
        const depth=new THREE.MeshDepthMaterial({depthPacking:THREE.RGBADepthPacking});
        // Fade the shadow with the painted panel. PCF filters the screen-door samples on the ground.
        depth.onBeforeCompile=shader=>{
          shader.uniforms.panelCoverage=coverage;
          shader.fragmentShader='uniform float panelCoverage;\n'+shader.fragmentShader.replace(
            '#include <clipping_planes_fragment>',
            '#include <clipping_planes_fragment>\nfloat hatch=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));if(hatch>panelCoverage)discard;'
          );
        };
        materials.add(depth);depthControls.set(group,{coverage,depth});
      }
      const entry=depthControls.get(group);
      group.traverse(node=>{if(node.isMesh)node.customDepthMaterial=active?entry.depth:undefined;});
    }
  }
  function outdoorLighting(weight,coast){
    weatherFinish.value.set(weight,coast);
    if(weight===0)outdoorWorld?.update({weight:0});
    if(weight===weatherWeight&&coast===coastalWeight)return;
    setOutdoorReflection(weight,coast);setOutdoorFinish(weight,coast);
    function tint(color,index){
      if(weight===0){color.copy(lighting[0][index]);return;}
      shadeColor.lerpColors(lighting[1][index],lighting[2][index],coast);
      color.lerpColors(lighting[0][index],shadeColor,weight);
    }
    const mix=(base,dry,wet)=>THREE.MathUtils.lerp(base,THREE.MathUtils.lerp(dry,wet,coast),weight);
    tint(skyLight.color,0);tint(skyLight.groundColor,1);tint(keyLight.color,2);tint(fillLight.color,3);tint(rimLight.color,4);
    skyLight.intensity=mix(.69,.48,.65);keyLight.intensity=mix(2.92,3.65,1.55);
    fillLight.intensity=mix(19,4,5);rimLight.intensity=mix(.92,.36,.28);
    scene.environmentIntensity=mix(.80,.56,.70);renderer.toneMappingExposure=mix(1.09,1.00,.96);
    keyLight.shadow.radius=mix(2.2,3.6,5.6);
    if(weight!==weatherWeight){
      keyLight.position.lerpVectors(studioSun,outdoorSun,weight);
      renderer.shadowMap.needsUpdate=true;
    }
    contactMaterial.opacity=mix(1,.84,.90);
    receiver.visible=weight>0;
    receiver.material.opacity=weight*THREE.MathUtils.lerp(.52,.28,coast);
    groundSoftness.value=THREE.MathUtils.lerp(.075,.45,coast);
    receiver.material.color.setRGB(.052+.006*coast,.047+.018*coast,.041+.036*coast);
    panelShadowCoverage(weight>0);
    weatherWeight=weight;coastalWeight=coast;
  }
  function applyViewBasis(yaw,elevation){
    forward.set(Math.sin(yaw)*Math.cos(elevation),Math.sin(elevation),Math.cos(yaw)*Math.cos(elevation));
    right.set(Math.cos(yaw),0,-Math.sin(yaw));up.crossVectors(forward,right);
  }
  function movement(t,openStart,openEnd,closeStart,closeEnd){
    return easeBetween(openStart,openEnd,t)*(1-easeBetween(closeStart,closeEnd,t));
  }
  function setExtendedFaces(t){
    const roof=1-easeBetween(1.030,1.114,t)+movement(t,1.580,1.743,3.080,3.165)+movement(t,3.600,3.763,5.100,5.185);
    const side=1-easeBetween(1.115,1.205,t)+movement(t,1.594,1.770,3.165,3.250)+movement(t,3.614,3.790,5.185,5.270);
    const front=1-easeBetween(1.205,1.301,t)+movement(t,1.608,1.799,3.250,3.340)+movement(t,3.628,3.819,5.270,5.360);
    const narrow=t>1.30&&window.matchMedia('(orientation: portrait)').matches;
    const key=roof+','+side+','+front+','+narrow;
    if(faceKey!==key){
      const arrival=easeBetween(1.301,1.48,t);
      const travel=1-.33*arrival,lateral=1-(narrow ? .68 : .33)*arrival;
      roofFace.position.set(0,.91*roof*travel,-.075*roof*travel);
      rightFace.position.set(.99*side*lateral,.04*side*travel,0);
      frontFace.position.set(-.68*front*lateral,-.15*front*travel,1.12*front*lateral);
      surfaceOpacity(roofFace,1-easeBetween(.43,.98,roof));
      surfaceOpacity(rightFace,1-easeBetween(.43,.98,side));
      surfaceOpacity(frontFace,1-easeBetween(.43,.98,front));
      faceKey=key;renderer.shadowMap.needsUpdate=true;
    }
    for(const [group,entry] of depthControls)entry.coverage.value=group.userData.alpha;
    return (roof+side+front)/3;
  }
  function getConfiguration(name){
    let variant=configurations.get(name);
    if(!variant&&typeof window.createAegisComparison==='function'){
      variant=window.createAegisComparison(THREE,RoundedBoxGeometry,name);
      variant.root.visible=false;model.add(variant.root);configurations.set(name,variant);
    }
    return variant;
  }
  function getPhase(t){
    if(t<1.48)return 'arrival';
    if(t>=3.36&&t<3.54)return 'relocating';
    const local=t>=3.44?t-2.02:t;
    if(local<1.58||local>=3.34)return 'closed';
    if(local<1.80)return 'opening';
    if(local<3.08)return 'open';
    return 'closing';
  }
  // Both variants use the same two pieces of physical space and the same track.
  // Only the hardware and its selected anchor indices differ between visits.
  const closeCamera=camera.clone();
  const detailOffset=new THREE.Vector3(),detailPoint=new THREE.Vector3();
  const viewProjection=new THREE.Matrix4(),baseGround=new THREE.Matrix3(),currentGround=new THREE.Matrix3();
  const identityTransform=Object.freeze([1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1]);
  function detailAt(t){
    const local=t>=3.44?t-2.02:t;
    const sensor=movement(local,1.80,2.04,2.13,2.36);
    const fan=movement(local,2.40,2.65,2.76,3.00);
    return {kind:sensor>0?'sensor':fan>0?'fan':null,weight:Math.max(sensor,fan),indices:[]};
  }
  function closeDistance(frame,coverageX,coverageY,halfWidth,halfHeight){
    const lo=frame.bounds.min,hi=frame.bounds.max;
    let distance=0;
    for(let i=0;i<8;i++){
      detailOffset.set(i&1?hi.x:lo.x,i&2?hi.y:lo.y,i&4?hi.z:lo.z).sub(frame.target);
      const size=Math.max(Math.abs(detailOffset.dot(right))/(halfWidth*coverageX),Math.abs(detailOffset.dot(up))/(halfHeight*coverageY));
      distance=Math.max(distance,detailOffset.dot(forward)+size);
    }
    return distance;
  }
  function detailView(wide,variant,detail,tall,cx,cy,halfWidth,halfHeight){
    const frame=detail.kind&&variant?.detailViews?.[detail.kind];
    if(!frame){
      detail.kind=null;detail.weight=0;
      return wide;
    }
    detail.indices=frame.indices;
    const weight=detail.weight,fan=detail.kind==='fan';
    const widthFraction=tall ? .84 : .56;
    const heightFraction=tall ? (fan ? .43 : .425) : (fan ? .68 : .72);
    const endpoint=closeDistance(frame,widthFraction,heightFraction,halfWidth,halfHeight);
    const initial=detailOffset.copy(wide.position).sub(frame.target).dot(forward);
    const distance=initial*Math.pow(endpoint/initial,weight);
    detailPoint.copy(frame.target).project(wide);
    const x=THREE.MathUtils.lerp((1+detailPoint.x)*.5,cx,weight);
    const y=THREE.MathUtils.lerp((1-detailPoint.y)*.5,tall ? .69 : .59,weight);
    // Preserve direction and focal length. Translating the eye tracks the subject across
    // the screen while the foreground racks, rear wall and distant landscape separate.
    closeCamera.aspect=wide.aspect;
    closeCamera.projectionMatrix.copy(wide.projectionMatrix);
    closeCamera.projectionMatrixInverse.copy(wide.projectionMatrixInverse);
    closeCamera.quaternion.copy(wide.quaternion);
    closeCamera.position.copy(frame.target).addScaledVector(forward,distance)
      .addScaledVector(right,-(x-cx)*2*halfWidth*distance)
      .addScaledVector(up,-(cy-y)*2*halfHeight*distance);
    closeCamera.updateMatrixWorld();
    return closeCamera;
  }
  function planeToViewport(view,result){
    // The plane coordinates are world X/Z at Y=0. Express their homogeneous projection
    // in top-left-origin CSS pixels so the photographic floor and the skids stay together.
    const m=viewProjection.multiplyMatrices(view.projectionMatrix,view.matrixWorldInverse).elements;
    return result.set((m[0]+m[3])*width*.5,(m[8]+m[11])*width*.5,(m[12]+m[15])*width*.5,
      (m[3]-m[1])*height*.5,(m[11]-m[9])*height*.5,(m[15]-m[13])*height*.5,m[3],m[11],m[15]);
  }
  function cameraOptics(wide,view,detail,horizon,tall){
    if(wide===view)return {groundMatrix3d:identityTransform,far:{scale:1,tx:0,ty:0},horizon,blur:0};
    planeToViewport(wide,baseGround).invert();
    planeToViewport(view,currentGround).multiply(baseGround);
    const h=currentGround.elements;
    const matrix=[h[0],h[1],0,h[2],h[3],h[4],0,h[5],0,0,h[8],0,h[6],h[7],0,h[8]].map(x=>x/h[8]);
    // Distant headlands and dunes translate much less than the concrete apron.
    const farDepth=190;
    const travel=detailOffset.copy(wide.position).sub(view.position).dot(forward);
    const scale=farDepth/(farDepth-travel);
    detailPoint.copy(wide.position).addScaledVector(forward,-farDepth).project(view);
    const principal=(1-wide.projectionMatrix.elements[8])*.5;
    return {groundMatrix3d:matrix,far:{scale,tx:(1+detailPoint.x)*.5-scale*principal,ty:(1-scale)*horizon},
      horizon,blur:detail.weight*(tall ? 1.35 : 2)};
  }

  function projectBounds(view,withPanels){
    const bounds={left:1,right:0,top:1,bottom:0};
    function include(points,offset){
      for(const point of points){
        projectedPoint.copy(point);if(offset)projectedPoint.add(offset);projectedPoint.project(view);
        const x=(1+projectedPoint.x)*.5,y=(1-projectedPoint.y)*.5;
        bounds.left=Math.min(bounds.left,x);bounds.right=Math.max(bounds.right,x);
        bounds.top=Math.min(bounds.top,y);bounds.bottom=Math.max(bounds.bottom,y);
      }
    }
    include(corners);
    if(withPanels){
      if(roofFace.visible)include(roofBounds,roofFace.position);
      if(rightFace.visible)include(endBounds,rightFace.position);
      if(frontFace.visible)include(frontBounds,frontFace.position);
    }
    return bounds;
  }
  function projectDeployment(view,t,variant,name,opening,coast,horizon,detail,optics){
    const exposed=(t>=1.775&&t<3.08)||(t>=3.795&&t<5.10);
    function project(point,available=exposed){
      projectedPoint.copy(point).project(view);
      const x=(1+projectedPoint.x)*.5,y=(1-projectedPoint.y)*.5;
      return {x,y,visible:available&&x>0&&x<1&&y>0&&y<1&&Math.abs(projectedPoint.z)<1};
    }
    const fans=(variant?.anchors.fans||[]).map(point=>project(point));
    const sensors=(variant?.anchors.sensors||[]).map(point=>project(point));
    const liquid=project(interior.anchors.liquid);
    const contacts=contactPoints.map(point=>project(point,true));
    return {variant:name,phase:getPhase(t),opening,coastMix:coast,horizon,detail,optics,
      bounds:projectBounds(view,false),expandedBounds:projectBounds(view,true),contacts,
      groundLine:Math.max(...contacts.map(point=>point.y)),anchors:{fans,sensors,liquid},fans,sensors,
      counts:{fans:fans.length,sensors:sensors.length}};
  }
  function drawExtended(t,time,orbit){
    inspection.update(0);
    const arrival=easeBetween(1.30,1.48,t),coast=easeBetween(3.36,3.54,t);
    outdoorLighting(arrival,coast);
    const opening=setExtendedFaces(t),deployed=t>1.30;
    const showEquipment=deployed ? opening>.0001 : t<1.30;
    if(interior.root.visible!==showEquipment)renderer.shadowMap.needsUpdate=true;
    interior.root.visible=showEquipment;
    if(showEquipment){
      const quiet=1-easeBetween(1.025,1.257,t);
      interior.update({air:quiet*.28,liquid:0,sensors:0,progress:quiet,time});
    }
    const closing=easeBetween(1.025,1.285,t),orbital=1-easeBetween(1.025,1.095,t);
    const initialYaw=THREE.MathUtils.lerp(.168+(Number(orbit?.yaw)||0)*orbital,.48,closing);
    const initialPitch=THREE.MathUtils.lerp(clamp(.393+(Number(orbit?.pitch)||0)*orbital,-.03,1.14),.175,closing);
    center.set(0,1.24+.19*closing,0);applyViewBasis(initialYaw,initialPitch);
    const course=pathDistance*(1-dollyFraction);
    const orbitFit=orbital>0&&(orbit?.yaw||orbit?.pitch)?Math.max(course,fitView()):course;
    const lifting=easeBetween(1.025,1.063,t)*(1-easeBetween(1.077,1.300,t));
    const initialDistance=frameReadingView(orbitFit+Math.max(0,explodedDistance-orbitFit)*.88*lifting,arrival<1?1:0,true);
    if(!deployed){
      camera.position.copy(forward).multiplyScalar(initialDistance).add(center);camera.lookAt(center);
      present(camera);deployment=null;return;
    }
    const tall=window.matchMedia('(orientation: portrait)').matches;
    const aspect=camera.aspect,halfHeight=Math.tan(camera.fov*radians*.5),halfWidth=halfHeight*aspect;
    const cx=tall ? .50 : .655,cy=tall ? .66 : .605,horizon=.36;
    const finalYaw=.385,finalPitch=Math.atan((cy-horizon)*2*halfHeight);
    const coverageX=tall ? .895 : .58,coverageY=tall ? .46 : .515;
    applyViewBasis(finalYaw,finalPitch);
    let outdoorDistance=0;
    for(const point of corners){
      relativeCorner.copy(point).sub(stageTarget);
      const size=Math.max(Math.abs(relativeCorner.dot(right))/(halfWidth*coverageX),Math.abs(relativeCorner.dot(up))/(halfHeight*coverageY));
      outdoorDistance=Math.max(outdoorDistance,relativeCorner.dot(forward)+size);
    }
    applyViewBasis(THREE.MathUtils.lerp(initialYaw,finalYaw,arrival),THREE.MathUtils.lerp(initialPitch,finalPitch,arrival));
    const view=deploymentCamera;view.aspect=aspect;view.updateProjectionMatrix();
    view.projectionMatrix.elements[8]=(1-2*cx)*arrival;
    view.projectionMatrix.elements[9]=(2*cy-1)*arrival;
    view.projectionMatrixInverse.copy(view.projectionMatrix).invert();
    deploymentTarget.copy(center).lerp(stageTarget,arrival);
    view.position.copy(forward).multiplyScalar(THREE.MathUtils.lerp(initialDistance,outdoorDistance,arrival)).add(deploymentTarget);
    view.lookAt(deploymentTarget);view.updateMatrixWorld();
    const name=t<3.44?'pro':'pro-max',variant=getConfiguration(name),hidden=[];
    const detail=detailAt(t),activeView=detailView(view,variant,detail,tall,cx,cy,halfWidth,halfHeight);
    if(showEquipment&&variant){
      for(const node of variant.hiddenRoots(interior)){hidden.push([node,node.visible]);node.visible=false;}
      variant.root.visible=true;variant.update({time,detail:opening});
    }
    const cacheKey=faceKey+':'+(showEquipment?name:'closed');
    if(shadowPose!==cacheKey)renderer.shadowMap.needsUpdate=true;
    shadowPose=cacheKey;
    outdoorWorld?.update({weight:arrival,coast,time,camera:activeView,wideCamera:view,detail});
    present(activeView);
    const actualHorizon=.5+.5*view.projectionMatrix.elements[9]-.5*Math.tan(THREE.MathUtils.lerp(initialPitch,finalPitch,arrival))/halfHeight;
    const optics=cameraOptics(view,activeView,detail,actualHorizon,tall);
    deployment=projectDeployment(activeView,t,variant,name,opening,coast,actualHorizon,detail,optics);
    if(variant)variant.root.visible=false;
    for(const [node,visible] of hidden)node.visible=visible;
  }

  // Allow extra pixels for inspection and back off on GPUs that miss the 30 fps target.
  let resolutionScale = 1, slowFrames = 0, fastFrames = 0, previousDraw = 0;
  function draw(progress=0,time=0,orbit=null) {
    if(disposed || renderer.getContext().isContextLost()) return false;
    const w=Math.max(1,canvas.clientWidth || canvas.width),h=Math.max(1,canvas.clientHeight || canvas.height);
    const now = performance.now();
    const interval = now - previousDraw;
    previousDraw = now;
    // Ignore idle gaps and isolated stalls when deciding whether to resize the buffer.
    const continuous = progress > .58 && interval < 250 && !document.hidden;
    slowFrames = continuous && interval > 48 ? slowFrames + 1 : 0;
    fastFrames = continuous && interval < 38 ? fastFrames + 1 : 0;
    if (slowFrames >= 8) {
      resolutionScale = Math.max(.80, resolutionScale - .10);
      slowFrames = 0;
    } else if (fastFrames >= 150) {
      resolutionScale = Math.min(1, resolutionScale + .10);
      fastFrames = 0;
    }
    // Include the CSS zoom in the sampling rate. Limit the antialiased buffer on
    // larger screens and keep a small amount of supersampling at 1x density.
    const pixelBudget = compact ? 3350000 : 7500000;
    const sampling = Math.max(2, (window.devicePixelRatio || 1) * 1.4);
    const ratio = capture ? capture.scale * (progress <= 1.30 && !capture.hero ? 1.15 : 1) : Math.min(sampling, compact ? 3.9 : 3.5,
      Math.sqrt(pixelBudget / (w*h))) * resolutionScale;
    if(w!==width || h!==height || ratio!==pixelRatio) {
      renderer.setPixelRatio(ratio); renderer.setSize(w,h,false);
      renderer.getDrawingBufferSize(shadowViewport);
      camera.aspect=w/h; camera.updateProjectionMatrix();
      if (!width || Math.abs(camera.aspect - width/height) > .001) pathDistance=fitPath();
      width=w; height=h; pixelRatio=ratio;
    }
    const sequence=clamp(Number(progress)||0,0,5.40);
    if(sequence>1.025){
      if(!extended){extended=true;faceKey='';shadowPose='';}
      drawExtended(sequence,Number(time)||0,orbit);
      return true;
    }
    if(extended){
      extended=false;lastOpening=-1;deployment=null;outdoorLighting(0,0);
      renderer.shadowMap.needsUpdate=true;
    }
    const t=Math.min(1,sequence);
    unfold(t,Number(time)||0);
    aimAlongPath(t,orbit);
    const dolly=1-dollyFraction*easeBetween(0,.23,t);
    const orbiting=t>.92 && (orbit?.yaw || orbit?.pitch);
    const pullback=easeBetween(.355,.469,t)*(1-easeBetween(.594,.718,t));
    const focus=thermalFocus(t),tall=width<height;
    const focusDolly=1-(tall?.12:.16)*focus.liquid-(tall?.32:.19)*focus.sensors;
    const path=pathDistance*dolly*focusDolly;
    const framed=path+Math.max(0,explodedDistance-path)*pullback;
    const distance=frameReadingView(orbiting?Math.max(framed,fitView()):framed,easeBetween(.53,.61,t));
    camera.position.copy(forward).multiplyScalar(distance).add(center);
    camera.lookAt(center);
    inspection.update(t);
    present(camera);
    return true;
  }
  try {
    if (preparing) await yieldTask();
    inspection=createComponentInspection();
    // The parallel shader compiler can prepare the exterior while the poster stays visible.
    if (renderer.extensions.has('KHR_parallel_shader_compile')) await renderer.compileAsync(scene, camera);
    await yieldTask();
    draw(preparing ? 1 : 0);
    return {draw,dispose,projectAnchors,projectDeployment:()=>deployment,projectComparison:()=>null,pickComponent:inspection.pick,setHoveredComponent:inspection.select,
      projectComponent:inspection.project,listComponents:inspection.list,isHoverAnimating:inspection.animating};
  } catch {
    dispose();return null;
  }
}

const THREE=(()=>{const Da=(()=>{/**
 * @license
 * Copyright 2010-2025 Three.js Authors
 * SPDX-License-Identifier: MIT
 */const o="180",f={LEFT:0,MIDDLE:1,RIGHT:2,ROTATE:0,DOLLY:1,PAN:2},h={ROTATE:0,PAN:1,DOLLY_PAN:2,DOLLY_ROTATE:3},x=0,T=1,S=2,N=3,C=0,J=1,W=2,j=3,k=0,V=1,q=2,lt=0,tt=1,w=2,v=3,Q=4,Y=5,z=100,rt=101,K=102,et=103,mt=104,L=200,I=201,X=202,ct=203,gt=204,St=205,xt=206,_t=207,wt=208,dt=209,Kt=210,ae=211,_e=212,Ne=213,en=214,Qe=0,ke=1,ft=2,vt=3,Wt=4,ue=5,jt=6,Ce=7,un=0,O=1,Xe=2,pe=0,ce=1,Yt=2,qe=3,Zt=4,xe=5,pn=6,nn=7,R="attached",M="detached",Z=300,ht=301,yt=302,ot=303,$t=304,It=306,Xt=1e3,Ot=1001,bt=1002,Pt=1003,oe=1004,Jt=1004,Ut=1005,me=1005,B=1006,Ct=1007,Lt=1007,Bt=1008,Tt=1008,pt=1009,qt=1010,de=1011,Ve=1012,Le=1013,Yn=1014,En=1015,Xr=1016,Ii=1017,ir=1018,eo=1020,qr=35902,ys=35899,Yr=1021,Ms=1022,Bi=1023,sr=1026,no=1027,Zr=1028,$r=1029,io=1030,so=1031,Dc=1032,b=1033,H=33776,nt=33777,it=33778,G=33779,Et=35840,Nt=35841,Vt=35842,zt=35843,re=36196,le=37492,te=37496,Te=37808,Oe=37809,$e=37810,He=37811,ze=37812,ne=37813,Ye=37814,Ie=37815,Pn=37816,zi=37817,Ln=37818,ts=37819,Ze=37820,kn=37821,Vn=36492,An=36494,Cn=36495,rr=36283,Pi=36284,$d=36285,Jd=36286,Kd=2200,Qd=2201,jd=2202,Jr=2300,ro=2301,ao=2302,Ss=2400,bs=2401,Kr=2402,oo=2500,Uc=2501,Cx=0,Rx=1,Ix=2,tf=3200,Px=3201,Lx=3202,Dx=3203,Ts=0,Ux=1,Nc="",ei="srgb",Fc="srgb-linear",Oc="linear",lo="srgb",Nx=0,Es=7680,Fx=7681,Ox=7682,Bx=7683,zx=34055,kx=34056,Vx=5386,Hx=512,Gx=513,Wx=514,Xx=515,qx=516,Yx=517,Zx=518,Bc=519,$x=512,Jx=513,Kx=514,Qx=515,jx=516,tv=517,ev=518,nv=519,Qr=35044,iv=35048,sv=35040,rv=35045,av=35049,ov=35041,lv=35046,cv=35050,hv=35042,uv="100",dv="300 es",_i=2e3,ar=2001,fv={COMPUTE:"compute",RENDER:"render"},pv={PERSPECTIVE:"perspective",LINEAR:"linear",FLAT:"flat"},mv={NORMAL:"normal",CENTROID:"centroid",SAMPLE:"sample",FIRST:"first",EITHER:"either"};class ki{addEventListener(t,e){this._listeners===void 0&&(this._listeners={});const n=this._listeners;n[t]===void 0&&(n[t]=[]),n[t].indexOf(e)===-1&&n[t].push(e)}hasEventListener(t,e){const n=this._listeners;return n===void 0?!1:n[t]!==void 0&&n[t].indexOf(e)!==-1}removeEventListener(t,e){const n=this._listeners;if(n===void 0)return;const i=n[t];if(i!==void 0){const s=i.indexOf(e);s!==-1&&i.splice(s,1)}}dispatchEvent(t){const e=this._listeners;if(e===void 0)return;const n=e[t.type];if(n!==void 0){t.target=this;const i=n.slice(0);for(let s=0,r=i.length;s<r;s++)i[s].call(this,t);t.target=null}}}const Dn=["00","01","02","03","04","05","06","07","08","09","0a","0b","0c","0d","0e","0f","10","11","12","13","14","15","16","17","18","19","1a","1b","1c","1d","1e","1f","20","21","22","23","24","25","26","27","28","29","2a","2b","2c","2d","2e","2f","30","31","32","33","34","35","36","37","38","39","3a","3b","3c","3d","3e","3f","40","41","42","43","44","45","46","47","48","49","4a","4b","4c","4d","4e","4f","50","51","52","53","54","55","56","57","58","59","5a","5b","5c","5d","5e","5f","60","61","62","63","64","65","66","67","68","69","6a","6b","6c","6d","6e","6f","70","71","72","73","74","75","76","77","78","79","7a","7b","7c","7d","7e","7f","80","81","82","83","84","85","86","87","88","89","8a","8b","8c","8d","8e","8f","90","91","92","93","94","95","96","97","98","99","9a","9b","9c","9d","9e","9f","a0","a1","a2","a3","a4","a5","a6","a7","a8","a9","aa","ab","ac","ad","ae","af","b0","b1","b2","b3","b4","b5","b6","b7","b8","b9","ba","bb","bc","bd","be","bf","c0","c1","c2","c3","c4","c5","c6","c7","c8","c9","ca","cb","cc","cd","ce","cf","d0","d1","d2","d3","d4","d5","d6","d7","d8","d9","da","db","dc","dd","de","df","e0","e1","e2","e3","e4","e5","e6","e7","e8","e9","ea","eb","ec","ed","ee","ef","f0","f1","f2","f3","f4","f5","f6","f7","f8","f9","fa","fb","fc","fd","fe","ff"];let ef=1234567;const As=Math.PI/180,or=180/Math.PI;function ni(){const u=Math.random()*4294967295|0,t=Math.random()*4294967295|0,e=Math.random()*4294967295|0,n=Math.random()*4294967295|0;return(Dn[u&255]+Dn[u>>8&255]+Dn[u>>16&255]+Dn[u>>24&255]+"-"+Dn[t&255]+Dn[t>>8&255]+"-"+Dn[t>>16&15|64]+Dn[t>>24&255]+"-"+Dn[e&63|128]+Dn[e>>8&255]+"-"+Dn[e>>16&255]+Dn[e>>24&255]+Dn[n&255]+Dn[n>>8&255]+Dn[n>>16&255]+Dn[n>>24&255]).toLowerCase()}function he(u,t,e){return Math.max(t,Math.min(e,u))}function zc(u,t){return(u%t+t)%t}function gv(u,t,e,n,i){return n+(u-t)*(i-n)/(e-t)}function _v(u,t,e){return u!==t?(e-u)/(t-u):0}function jr(u,t,e){return(1-e)*u+e*t}function xv(u,t,e,n){return jr(u,t,1-Math.exp(-e*n))}function vv(u,t=1){return t-Math.abs(zc(u,t*2)-t)}function yv(u,t,e){return u<=t?0:u>=e?1:(u=(u-t)/(e-t),u*u*(3-2*u))}function Mv(u,t,e){return u<=t?0:u>=e?1:(u=(u-t)/(e-t),u*u*u*(u*(u*6-15)+10))}function Sv(u,t){return u+Math.floor(Math.random()*(t-u+1))}function bv(u,t){return u+Math.random()*(t-u)}function Tv(u){return u*(.5-Math.random())}function Ev(u){u!==void 0&&(ef=u);let t=ef+=1831565813;return t=Math.imul(t^t>>>15,t|1),t^=t+Math.imul(t^t>>>7,t|61),((t^t>>>14)>>>0)/4294967296}function Av(u){return u*As}function wv(u){return u*or}function Cv(u){return(u&u-1)===0&&u!==0}function Rv(u){return Math.pow(2,Math.ceil(Math.log(u)/Math.LN2))}function Iv(u){return Math.pow(2,Math.floor(Math.log(u)/Math.LN2))}function Pv(u,t,e,n,i){const s=Math.cos,r=Math.sin,a=s(e/2),l=r(e/2),c=s((t+n)/2),d=r((t+n)/2),p=s((t-n)/2),m=r((t-n)/2),g=s((n-t)/2),_=r((n-t)/2);switch(i){case"XYX":u.set(a*d,l*p,l*m,a*c);break;case"YZY":u.set(l*m,a*d,l*p,a*c);break;case"ZXZ":u.set(l*p,l*m,a*d,a*c);break;case"XZX":u.set(a*d,l*_,l*g,a*c);break;case"YXY":u.set(l*g,a*d,l*_,a*c);break;case"ZYZ":u.set(l*_,l*g,a*d,a*c);break;default:console.warn("THREE.MathUtils: .setQuaternionFromProperEuler() encountered an unknown order: "+i)}}function Hn(u,t){switch(t.constructor){case Float32Array:return u;case Uint32Array:return u/4294967295;case Uint16Array:return u/65535;case Uint8Array:return u/255;case Int32Array:return Math.max(u/2147483647,-1);case Int16Array:return Math.max(u/32767,-1);case Int8Array:return Math.max(u/127,-1);default:throw new Error("Invalid component type.")}}function ve(u,t){switch(t.constructor){case Float32Array:return u;case Uint32Array:return Math.round(u*4294967295);case Uint16Array:return Math.round(u*65535);case Uint8Array:return Math.round(u*255);case Int32Array:return Math.round(u*2147483647);case Int16Array:return Math.round(u*32767);case Int8Array:return Math.round(u*127);default:throw new Error("Invalid component type.")}}const Lv={DEG2RAD:As,RAD2DEG:or,generateUUID:ni,clamp:he,euclideanModulo:zc,mapLinear:gv,inverseLerp:_v,lerp:jr,damp:xv,pingpong:vv,smoothstep:yv,smootherstep:Mv,randInt:Sv,randFloat:bv,randFloatSpread:Tv,seededRandom:Ev,degToRad:Av,radToDeg:wv,isPowerOfTwo:Cv,ceilPowerOfTwo:Rv,floorPowerOfTwo:Iv,setQuaternionFromProperEuler:Pv,normalize:ve,denormalize:Hn};class At{constructor(t=0,e=0){At.prototype.isVector2=!0,this.x=t,this.y=e}get width(){return this.x}set width(t){this.x=t}get height(){return this.y}set height(t){this.y=t}set(t,e){return this.x=t,this.y=e,this}setScalar(t){return this.x=t,this.y=t,this}setX(t){return this.x=t,this}setY(t){return this.y=t,this}setComponent(t,e){switch(t){case 0:this.x=e;break;case 1:this.y=e;break;default:throw new Error("index is out of range: "+t)}return this}getComponent(t){switch(t){case 0:return this.x;case 1:return this.y;default:throw new Error("index is out of range: "+t)}}clone(){return new this.constructor(this.x,this.y)}copy(t){return this.x=t.x,this.y=t.y,this}add(t){return this.x+=t.x,this.y+=t.y,this}addScalar(t){return this.x+=t,this.y+=t,this}addVectors(t,e){return this.x=t.x+e.x,this.y=t.y+e.y,this}addScaledVector(t,e){return this.x+=t.x*e,this.y+=t.y*e,this}sub(t){return this.x-=t.x,this.y-=t.y,this}subScalar(t){return this.x-=t,this.y-=t,this}subVectors(t,e){return this.x=t.x-e.x,this.y=t.y-e.y,this}multiply(t){return this.x*=t.x,this.y*=t.y,this}multiplyScalar(t){return this.x*=t,this.y*=t,this}divide(t){return this.x/=t.x,this.y/=t.y,this}divideScalar(t){return this.multiplyScalar(1/t)}applyMatrix3(t){const e=this.x,n=this.y,i=t.elements;return this.x=i[0]*e+i[3]*n+i[6],this.y=i[1]*e+i[4]*n+i[7],this}min(t){return this.x=Math.min(this.x,t.x),this.y=Math.min(this.y,t.y),this}max(t){return this.x=Math.max(this.x,t.x),this.y=Math.max(this.y,t.y),this}clamp(t,e){return this.x=he(this.x,t.x,e.x),this.y=he(this.y,t.y,e.y),this}clampScalar(t,e){return this.x=he(this.x,t,e),this.y=he(this.y,t,e),this}clampLength(t,e){const n=this.length();return this.divideScalar(n||1).multiplyScalar(he(n,t,e))}floor(){return this.x=Math.floor(this.x),this.y=Math.floor(this.y),this}ceil(){return this.x=Math.ceil(this.x),this.y=Math.ceil(this.y),this}round(){return this.x=Math.round(this.x),this.y=Math.round(this.y),this}roundToZero(){return this.x=Math.trunc(this.x),this.y=Math.trunc(this.y),this}negate(){return this.x=-this.x,this.y=-this.y,this}dot(t){return this.x*t.x+this.y*t.y}cross(t){return this.x*t.y-this.y*t.x}lengthSq(){return this.x*this.x+this.y*this.y}length(){return Math.sqrt(this.x*this.x+this.y*this.y)}manhattanLength(){return Math.abs(this.x)+Math.abs(this.y)}normalize(){return this.divideScalar(this.length()||1)}angle(){return Math.atan2(-this.y,-this.x)+Math.PI}angleTo(t){const e=Math.sqrt(this.lengthSq()*t.lengthSq());if(e===0)return Math.PI/2;const n=this.dot(t)/e;return Math.acos(he(n,-1,1))}distanceTo(t){return Math.sqrt(this.distanceToSquared(t))}distanceToSquared(t){const e=this.x-t.x,n=this.y-t.y;return e*e+n*n}manhattanDistanceTo(t){return Math.abs(this.x-t.x)+Math.abs(this.y-t.y)}setLength(t){return this.normalize().multiplyScalar(t)}lerp(t,e){return this.x+=(t.x-this.x)*e,this.y+=(t.y-this.y)*e,this}lerpVectors(t,e,n){return this.x=t.x+(e.x-t.x)*n,this.y=t.y+(e.y-t.y)*n,this}equals(t){return t.x===this.x&&t.y===this.y}fromArray(t,e=0){return this.x=t[e],this.y=t[e+1],this}toArray(t=[],e=0){return t[e]=this.x,t[e+1]=this.y,t}fromBufferAttribute(t,e){return this.x=t.getX(e),this.y=t.getY(e),this}rotateAround(t,e){const n=Math.cos(e),i=Math.sin(e),s=this.x-t.x,r=this.y-t.y;return this.x=s*n-r*i+t.x,this.y=s*i+r*n+t.y,this}random(){return this.x=Math.random(),this.y=Math.random(),this}*[Symbol.iterator](){yield this.x,yield this.y}}class Zn{constructor(t=0,e=0,n=0,i=1){this.isQuaternion=!0,this._x=t,this._y=e,this._z=n,this._w=i}static slerpFlat(t,e,n,i,s,r,a){let l=n[i+0],c=n[i+1],d=n[i+2],p=n[i+3];const m=s[r+0],g=s[r+1],_=s[r+2],y=s[r+3];if(a===0){t[e+0]=l,t[e+1]=c,t[e+2]=d,t[e+3]=p;return}if(a===1){t[e+0]=m,t[e+1]=g,t[e+2]=_,t[e+3]=y;return}if(p!==y||l!==m||c!==g||d!==_){let E=1-a;const A=l*m+c*g+d*_+p*y,U=A>=0?1:-1,P=1-A*A;if(P>Number.EPSILON){const $=Math.sqrt(P),st=Math.atan2($,A*U);E=Math.sin(E*st)/$,a=Math.sin(a*st)/$}const F=a*U;if(l=l*E+m*F,c=c*E+g*F,d=d*E+_*F,p=p*E+y*F,E===1-a){const $=1/Math.sqrt(l*l+c*c+d*d+p*p);l*=$,c*=$,d*=$,p*=$}}t[e]=l,t[e+1]=c,t[e+2]=d,t[e+3]=p}static multiplyQuaternionsFlat(t,e,n,i,s,r){const a=n[i],l=n[i+1],c=n[i+2],d=n[i+3],p=s[r],m=s[r+1],g=s[r+2],_=s[r+3];return t[e]=a*_+d*p+l*g-c*m,t[e+1]=l*_+d*m+c*p-a*g,t[e+2]=c*_+d*g+a*m-l*p,t[e+3]=d*_-a*p-l*m-c*g,t}get x(){return this._x}set x(t){this._x=t,this._onChangeCallback()}get y(){return this._y}set y(t){this._y=t,this._onChangeCallback()}get z(){return this._z}set z(t){this._z=t,this._onChangeCallback()}get w(){return this._w}set w(t){this._w=t,this._onChangeCallback()}set(t,e,n,i){return this._x=t,this._y=e,this._z=n,this._w=i,this._onChangeCallback(),this}clone(){return new this.constructor(this._x,this._y,this._z,this._w)}copy(t){return this._x=t.x,this._y=t.y,this._z=t.z,this._w=t.w,this._onChangeCallback(),this}setFromEuler(t,e=!0){const n=t._x,i=t._y,s=t._z,r=t._order,a=Math.cos,l=Math.sin,c=a(n/2),d=a(i/2),p=a(s/2),m=l(n/2),g=l(i/2),_=l(s/2);switch(r){case"XYZ":this._x=m*d*p+c*g*_,this._y=c*g*p-m*d*_,this._z=c*d*_+m*g*p,this._w=c*d*p-m*g*_;break;case"YXZ":this._x=m*d*p+c*g*_,this._y=c*g*p-m*d*_,this._z=c*d*_-m*g*p,this._w=c*d*p+m*g*_;break;case"ZXY":this._x=m*d*p-c*g*_,this._y=c*g*p+m*d*_,this._z=c*d*_+m*g*p,this._w=c*d*p-m*g*_;break;case"ZYX":this._x=m*d*p-c*g*_,this._y=c*g*p+m*d*_,this._z=c*d*_-m*g*p,this._w=c*d*p+m*g*_;break;case"YZX":this._x=m*d*p+c*g*_,this._y=c*g*p+m*d*_,this._z=c*d*_-m*g*p,this._w=c*d*p-m*g*_;break;case"XZY":this._x=m*d*p-c*g*_,this._y=c*g*p-m*d*_,this._z=c*d*_+m*g*p,this._w=c*d*p+m*g*_;break;default:console.warn("THREE.Quaternion: .setFromEuler() encountered an unknown order: "+r)}return e===!0&&this._onChangeCallback(),this}setFromAxisAngle(t,e){const n=e/2,i=Math.sin(n);return this._x=t.x*i,this._y=t.y*i,this._z=t.z*i,this._w=Math.cos(n),this._onChangeCallback(),this}setFromRotationMatrix(t){const e=t.elements,n=e[0],i=e[4],s=e[8],r=e[1],a=e[5],l=e[9],c=e[2],d=e[6],p=e[10],m=n+a+p;if(m>0){const g=.5/Math.sqrt(m+1);this._w=.25/g,this._x=(d-l)*g,this._y=(s-c)*g,this._z=(r-i)*g}else if(n>a&&n>p){const g=2*Math.sqrt(1+n-a-p);this._w=(d-l)/g,this._x=.25*g,this._y=(i+r)/g,this._z=(s+c)/g}else if(a>p){const g=2*Math.sqrt(1+a-n-p);this._w=(s-c)/g,this._x=(i+r)/g,this._y=.25*g,this._z=(l+d)/g}else{const g=2*Math.sqrt(1+p-n-a);this._w=(r-i)/g,this._x=(s+c)/g,this._y=(l+d)/g,this._z=.25*g}return this._onChangeCallback(),this}setFromUnitVectors(t,e){let n=t.dot(e)+1;return n<1e-8?(n=0,Math.abs(t.x)>Math.abs(t.z)?(this._x=-t.y,this._y=t.x,this._z=0,this._w=n):(this._x=0,this._y=-t.z,this._z=t.y,this._w=n)):(this._x=t.y*e.z-t.z*e.y,this._y=t.z*e.x-t.x*e.z,this._z=t.x*e.y-t.y*e.x,this._w=n),this.normalize()}angleTo(t){return 2*Math.acos(Math.abs(he(this.dot(t),-1,1)))}rotateTowards(t,e){const n=this.angleTo(t);if(n===0)return this;const i=Math.min(1,e/n);return this.slerp(t,i),this}identity(){return this.set(0,0,0,1)}invert(){return this.conjugate()}conjugate(){return this._x*=-1,this._y*=-1,this._z*=-1,this._onChangeCallback(),this}dot(t){return this._x*t._x+this._y*t._y+this._z*t._z+this._w*t._w}lengthSq(){return this._x*this._x+this._y*this._y+this._z*this._z+this._w*this._w}length(){return Math.sqrt(this._x*this._x+this._y*this._y+this._z*this._z+this._w*this._w)}normalize(){let t=this.length();return t===0?(this._x=0,this._y=0,this._z=0,this._w=1):(t=1/t,this._x=this._x*t,this._y=this._y*t,this._z=this._z*t,this._w=this._w*t),this._onChangeCallback(),this}multiply(t){return this.multiplyQuaternions(this,t)}premultiply(t){return this.multiplyQuaternions(t,this)}multiplyQuaternions(t,e){const n=t._x,i=t._y,s=t._z,r=t._w,a=e._x,l=e._y,c=e._z,d=e._w;return this._x=n*d+r*a+i*c-s*l,this._y=i*d+r*l+s*a-n*c,this._z=s*d+r*c+n*l-i*a,this._w=r*d-n*a-i*l-s*c,this._onChangeCallback(),this}slerp(t,e){if(e===0)return this;if(e===1)return this.copy(t);const n=this._x,i=this._y,s=this._z,r=this._w;let a=r*t._w+n*t._x+i*t._y+s*t._z;if(a<0?(this._w=-t._w,this._x=-t._x,this._y=-t._y,this._z=-t._z,a=-a):this.copy(t),a>=1)return this._w=r,this._x=n,this._y=i,this._z=s,this;const l=1-a*a;if(l<=Number.EPSILON){const g=1-e;return this._w=g*r+e*this._w,this._x=g*n+e*this._x,this._y=g*i+e*this._y,this._z=g*s+e*this._z,this.normalize(),this}const c=Math.sqrt(l),d=Math.atan2(c,a),p=Math.sin((1-e)*d)/c,m=Math.sin(e*d)/c;return this._w=r*p+this._w*m,this._x=n*p+this._x*m,this._y=i*p+this._y*m,this._z=s*p+this._z*m,this._onChangeCallback(),this}slerpQuaternions(t,e,n){return this.copy(t).slerp(e,n)}random(){const t=2*Math.PI*Math.random(),e=2*Math.PI*Math.random(),n=Math.random(),i=Math.sqrt(1-n),s=Math.sqrt(n);return this.set(i*Math.sin(t),i*Math.cos(t),s*Math.sin(e),s*Math.cos(e))}equals(t){return t._x===this._x&&t._y===this._y&&t._z===this._z&&t._w===this._w}fromArray(t,e=0){return this._x=t[e],this._y=t[e+1],this._z=t[e+2],this._w=t[e+3],this._onChangeCallback(),this}toArray(t=[],e=0){return t[e]=this._x,t[e+1]=this._y,t[e+2]=this._z,t[e+3]=this._w,t}fromBufferAttribute(t,e){return this._x=t.getX(e),this._y=t.getY(e),this._z=t.getZ(e),this._w=t.getW(e),this._onChangeCallback(),this}toJSON(){return this.toArray()}_onChange(t){return this._onChangeCallback=t,this}_onChangeCallback(){}*[Symbol.iterator](){yield this._x,yield this._y,yield this._z,yield this._w}}class D{constructor(t=0,e=0,n=0){D.prototype.isVector3=!0,this.x=t,this.y=e,this.z=n}set(t,e,n){return n===void 0&&(n=this.z),this.x=t,this.y=e,this.z=n,this}setScalar(t){return this.x=t,this.y=t,this.z=t,this}setX(t){return this.x=t,this}setY(t){return this.y=t,this}setZ(t){return this.z=t,this}setComponent(t,e){switch(t){case 0:this.x=e;break;case 1:this.y=e;break;case 2:this.z=e;break;default:throw new Error("index is out of range: "+t)}return this}getComponent(t){switch(t){case 0:return this.x;case 1:return this.y;case 2:return this.z;default:throw new Error("index is out of range: "+t)}}clone(){return new this.constructor(this.x,this.y,this.z)}copy(t){return this.x=t.x,this.y=t.y,this.z=t.z,this}add(t){return this.x+=t.x,this.y+=t.y,this.z+=t.z,this}addScalar(t){return this.x+=t,this.y+=t,this.z+=t,this}addVectors(t,e){return this.x=t.x+e.x,this.y=t.y+e.y,this.z=t.z+e.z,this}addScaledVector(t,e){return this.x+=t.x*e,this.y+=t.y*e,this.z+=t.z*e,this}sub(t){return this.x-=t.x,this.y-=t.y,this.z-=t.z,this}subScalar(t){return this.x-=t,this.y-=t,this.z-=t,this}subVectors(t,e){return this.x=t.x-e.x,this.y=t.y-e.y,this.z=t.z-e.z,this}multiply(t){return this.x*=t.x,this.y*=t.y,this.z*=t.z,this}multiplyScalar(t){return this.x*=t,this.y*=t,this.z*=t,this}multiplyVectors(t,e){return this.x=t.x*e.x,this.y=t.y*e.y,this.z=t.z*e.z,this}applyEuler(t){return this.applyQuaternion(nf.setFromEuler(t))}applyAxisAngle(t,e){return this.applyQuaternion(nf.setFromAxisAngle(t,e))}applyMatrix3(t){const e=this.x,n=this.y,i=this.z,s=t.elements;return this.x=s[0]*e+s[3]*n+s[6]*i,this.y=s[1]*e+s[4]*n+s[7]*i,this.z=s[2]*e+s[5]*n+s[8]*i,this}applyNormalMatrix(t){return this.applyMatrix3(t).normalize()}applyMatrix4(t){const e=this.x,n=this.y,i=this.z,s=t.elements,r=1/(s[3]*e+s[7]*n+s[11]*i+s[15]);return this.x=(s[0]*e+s[4]*n+s[8]*i+s[12])*r,this.y=(s[1]*e+s[5]*n+s[9]*i+s[13])*r,this.z=(s[2]*e+s[6]*n+s[10]*i+s[14])*r,this}applyQuaternion(t){const e=this.x,n=this.y,i=this.z,s=t.x,r=t.y,a=t.z,l=t.w,c=2*(r*i-a*n),d=2*(a*e-s*i),p=2*(s*n-r*e);return this.x=e+l*c+r*p-a*d,this.y=n+l*d+a*c-s*p,this.z=i+l*p+s*d-r*c,this}project(t){return this.applyMatrix4(t.matrixWorldInverse).applyMatrix4(t.projectionMatrix)}unproject(t){return this.applyMatrix4(t.projectionMatrixInverse).applyMatrix4(t.matrixWorld)}transformDirection(t){const e=this.x,n=this.y,i=this.z,s=t.elements;return this.x=s[0]*e+s[4]*n+s[8]*i,this.y=s[1]*e+s[5]*n+s[9]*i,this.z=s[2]*e+s[6]*n+s[10]*i,this.normalize()}divide(t){return this.x/=t.x,this.y/=t.y,this.z/=t.z,this}divideScalar(t){return this.multiplyScalar(1/t)}min(t){return this.x=Math.min(this.x,t.x),this.y=Math.min(this.y,t.y),this.z=Math.min(this.z,t.z),this}max(t){return this.x=Math.max(this.x,t.x),this.y=Math.max(this.y,t.y),this.z=Math.max(this.z,t.z),this}clamp(t,e){return this.x=he(this.x,t.x,e.x),this.y=he(this.y,t.y,e.y),this.z=he(this.z,t.z,e.z),this}clampScalar(t,e){return this.x=he(this.x,t,e),this.y=he(this.y,t,e),this.z=he(this.z,t,e),this}clampLength(t,e){const n=this.length();return this.divideScalar(n||1).multiplyScalar(he(n,t,e))}floor(){return this.x=Math.floor(this.x),this.y=Math.floor(this.y),this.z=Math.floor(this.z),this}ceil(){return this.x=Math.ceil(this.x),this.y=Math.ceil(this.y),this.z=Math.ceil(this.z),this}round(){return this.x=Math.round(this.x),this.y=Math.round(this.y),this.z=Math.round(this.z),this}roundToZero(){return this.x=Math.trunc(this.x),this.y=Math.trunc(this.y),this.z=Math.trunc(this.z),this}negate(){return this.x=-this.x,this.y=-this.y,this.z=-this.z,this}dot(t){return this.x*t.x+this.y*t.y+this.z*t.z}lengthSq(){return this.x*this.x+this.y*this.y+this.z*this.z}length(){return Math.sqrt(this.x*this.x+this.y*this.y+this.z*this.z)}manhattanLength(){return Math.abs(this.x)+Math.abs(this.y)+Math.abs(this.z)}normalize(){return this.divideScalar(this.length()||1)}setLength(t){return this.normalize().multiplyScalar(t)}lerp(t,e){return this.x+=(t.x-this.x)*e,this.y+=(t.y-this.y)*e,this.z+=(t.z-this.z)*e,this}lerpVectors(t,e,n){return this.x=t.x+(e.x-t.x)*n,this.y=t.y+(e.y-t.y)*n,this.z=t.z+(e.z-t.z)*n,this}cross(t){return this.crossVectors(this,t)}crossVectors(t,e){const n=t.x,i=t.y,s=t.z,r=e.x,a=e.y,l=e.z;return this.x=i*l-s*a,this.y=s*r-n*l,this.z=n*a-i*r,this}projectOnVector(t){const e=t.lengthSq();if(e===0)return this.set(0,0,0);const n=t.dot(this)/e;return this.copy(t).multiplyScalar(n)}projectOnPlane(t){return kc.copy(this).projectOnVector(t),this.sub(kc)}reflect(t){return this.sub(kc.copy(t).multiplyScalar(2*this.dot(t)))}angleTo(t){const e=Math.sqrt(this.lengthSq()*t.lengthSq());if(e===0)return Math.PI/2;const n=this.dot(t)/e;return Math.acos(he(n,-1,1))}distanceTo(t){return Math.sqrt(this.distanceToSquared(t))}distanceToSquared(t){const e=this.x-t.x,n=this.y-t.y,i=this.z-t.z;return e*e+n*n+i*i}manhattanDistanceTo(t){return Math.abs(this.x-t.x)+Math.abs(this.y-t.y)+Math.abs(this.z-t.z)}setFromSpherical(t){return this.setFromSphericalCoords(t.radius,t.phi,t.theta)}setFromSphericalCoords(t,e,n){const i=Math.sin(e)*t;return this.x=i*Math.sin(n),this.y=Math.cos(e)*t,this.z=i*Math.cos(n),this}setFromCylindrical(t){return this.setFromCylindricalCoords(t.radius,t.theta,t.y)}setFromCylindricalCoords(t,e,n){return this.x=t*Math.sin(e),this.y=n,this.z=t*Math.cos(e),this}setFromMatrixPosition(t){const e=t.elements;return this.x=e[12],this.y=e[13],this.z=e[14],this}setFromMatrixScale(t){const e=this.setFromMatrixColumn(t,0).length(),n=this.setFromMatrixColumn(t,1).length(),i=this.setFromMatrixColumn(t,2).length();return this.x=e,this.y=n,this.z=i,this}setFromMatrixColumn(t,e){return this.fromArray(t.elements,e*4)}setFromMatrix3Column(t,e){return this.fromArray(t.elements,e*3)}setFromEuler(t){return this.x=t._x,this.y=t._y,this.z=t._z,this}setFromColor(t){return this.x=t.r,this.y=t.g,this.z=t.b,this}equals(t){return t.x===this.x&&t.y===this.y&&t.z===this.z}fromArray(t,e=0){return this.x=t[e],this.y=t[e+1],this.z=t[e+2],this}toArray(t=[],e=0){return t[e]=this.x,t[e+1]=this.y,t[e+2]=this.z,t}fromBufferAttribute(t,e){return this.x=t.getX(e),this.y=t.getY(e),this.z=t.getZ(e),this}random(){return this.x=Math.random(),this.y=Math.random(),this.z=Math.random(),this}randomDirection(){const t=Math.random()*Math.PI*2,e=Math.random()*2-1,n=Math.sqrt(1-e*e);return this.x=n*Math.cos(t),this.y=e,this.z=n*Math.sin(t),this}*[Symbol.iterator](){yield this.x,yield this.y,yield this.z}}const kc=new D,nf=new Zn;class xi{constructor(t,e,n,i,s,r,a,l,c){xi.prototype.isMatrix3=!0,this.elements=[1,0,0,0,1,0,0,0,1],t!==void 0&&this.set(t,e,n,i,s,r,a,l,c)}set(t,e,n,i,s,r,a,l,c){const d=this.elements;return d[0]=t,d[1]=i,d[2]=a,d[3]=e,d[4]=s,d[5]=l,d[6]=n,d[7]=r,d[8]=c,this}identity(){return this.set(1,0,0,0,1,0,0,0,1),this}copy(t){const e=this.elements,n=t.elements;return e[0]=n[0],e[1]=n[1],e[2]=n[2],e[3]=n[3],e[4]=n[4],e[5]=n[5],e[6]=n[6],e[7]=n[7],e[8]=n[8],this}extractBasis(t,e,n){return t.setFromMatrix3Column(this,0),e.setFromMatrix3Column(this,1),n.setFromMatrix3Column(this,2),this}setFromMatrix4(t){const e=t.elements;return this.set(e[0],e[4],e[8],e[1],e[5],e[9],e[2],e[6],e[10]),this}multiply(t){return this.multiplyMatrices(this,t)}premultiply(t){return this.multiplyMatrices(t,this)}multiplyMatrices(t,e){const n=t.elements,i=e.elements,s=this.elements,r=n[0],a=n[3],l=n[6],c=n[1],d=n[4],p=n[7],m=n[2],g=n[5],_=n[8],y=i[0],E=i[3],A=i[6],U=i[1],P=i[4],F=i[7],$=i[2],st=i[5],ut=i[8];return s[0]=r*y+a*U+l*$,s[3]=r*E+a*P+l*st,s[6]=r*A+a*F+l*ut,s[1]=c*y+d*U+p*$,s[4]=c*E+d*P+p*st,s[7]=c*A+d*F+p*ut,s[2]=m*y+g*U+_*$,s[5]=m*E+g*P+_*st,s[8]=m*A+g*F+_*ut,this}multiplyScalar(t){const e=this.elements;return e[0]*=t,e[3]*=t,e[6]*=t,e[1]*=t,e[4]*=t,e[7]*=t,e[2]*=t,e[5]*=t,e[8]*=t,this}determinant(){const t=this.elements,e=t[0],n=t[1],i=t[2],s=t[3],r=t[4],a=t[5],l=t[6],c=t[7],d=t[8];return e*r*d-e*a*c-n*s*d+n*a*l+i*s*c-i*r*l}invert(){const t=this.elements,e=t[0],n=t[1],i=t[2],s=t[3],r=t[4],a=t[5],l=t[6],c=t[7],d=t[8],p=d*r-a*c,m=a*l-d*s,g=c*s-r*l,_=e*p+n*m+i*g;if(_===0)return this.set(0,0,0,0,0,0,0,0,0);const y=1/_;return t[0]=p*y,t[1]=(i*c-d*n)*y,t[2]=(a*n-i*r)*y,t[3]=m*y,t[4]=(d*e-i*l)*y,t[5]=(i*s-a*e)*y,t[6]=g*y,t[7]=(n*l-c*e)*y,t[8]=(r*e-n*s)*y,this}transpose(){let t;const e=this.elements;return t=e[1],e[1]=e[3],e[3]=t,t=e[2],e[2]=e[6],e[6]=t,t=e[5],e[5]=e[7],e[7]=t,this}getNormalMatrix(t){return this.setFromMatrix4(t).invert().transpose()}transposeIntoArray(t){const e=this.elements;return t[0]=e[0],t[1]=e[3],t[2]=e[6],t[3]=e[1],t[4]=e[4],t[5]=e[7],t[6]=e[2],t[7]=e[5],t[8]=e[8],this}setUvTransform(t,e,n,i,s,r,a){const l=Math.cos(s),c=Math.sin(s);return this.set(n*l,n*c,-n*(l*r+c*a)+r+t,-i*c,i*l,-i*(-c*r+l*a)+a+e,0,0,1),this}scale(t,e){return this.premultiply(Vc.makeScale(t,e)),this}rotate(t){return this.premultiply(Vc.makeRotation(-t)),this}translate(t,e){return this.premultiply(Vc.makeTranslation(t,e)),this}makeTranslation(t,e){return t.isVector2?this.set(1,0,t.x,0,1,t.y,0,0,1):this.set(1,0,t,0,1,e,0,0,1),this}makeRotation(t){const e=Math.cos(t),n=Math.sin(t);return this.set(e,-n,0,n,e,0,0,0,1),this}makeScale(t,e){return this.set(t,0,0,0,e,0,0,0,1),this}equals(t){const e=this.elements,n=t.elements;for(let i=0;i<9;i++)if(e[i]!==n[i])return!1;return!0}fromArray(t,e=0){for(let n=0;n<9;n++)this.elements[n]=t[n+e];return this}toArray(t=[],e=0){const n=this.elements;return t[e]=n[0],t[e+1]=n[1],t[e+2]=n[2],t[e+3]=n[3],t[e+4]=n[4],t[e+5]=n[5],t[e+6]=n[6],t[e+7]=n[7],t[e+8]=n[8],t}clone(){return new this.constructor().fromArray(this.elements)}}const Vc=new xi;function sf(u){for(let t=u.length-1;t>=0;--t)if(u[t]>=65535)return!0;return!1}const Dv={Int8Array,Uint8Array,Uint8ClampedArray,Int16Array,Uint16Array,Int32Array,Uint32Array,Float32Array,Float64Array};function lr(u,t){return new Dv[u](t)}function ta(u){return document.createElementNS("http://www.w3.org/1999/xhtml",u)}function Uv(){const u=ta("canvas");return u.style.display="block",u}const rf={};function Hc(u){u in rf||(rf[u]=!0,console.warn(u))}function Nv(u,t,e){return new Promise(function(n,i){function s(){switch(u.clientWaitSync(t,u.SYNC_FLUSH_COMMANDS_BIT,0)){case u.WAIT_FAILED:i();break;case u.TIMEOUT_EXPIRED:setTimeout(s,e);break;default:n()}}setTimeout(s,e)})}const af=new xi().set(.4123908,.3575843,.1804808,.212639,.7151687,.0721923,.0193308,.1191948,.9505322),of=new xi().set(3.2409699,-1.5373832,-.4986108,-.9692436,1.8759675,.0415551,.0556301,-.203977,1.0569715);function Fv(){const u={enabled:!0,workingColorSpace:Fc,spaces:{},convert:function(i,s,r){return this.enabled===!1||s===r||!s||!r||(this.spaces[s].transfer===lo&&(i.r=Vi(i.r),i.g=Vi(i.g),i.b=Vi(i.b)),this.spaces[s].primaries!==this.spaces[r].primaries&&(i.applyMatrix3(this.spaces[s].toXYZ),i.applyMatrix3(this.spaces[r].fromXYZ)),this.spaces[r].transfer===lo&&(i.r=cr(i.r),i.g=cr(i.g),i.b=cr(i.b))),i},workingToColorSpace:function(i,s){return this.convert(i,this.workingColorSpace,s)},colorSpaceToWorking:function(i,s){return this.convert(i,s,this.workingColorSpace)},getPrimaries:function(i){return this.spaces[i].primaries},getTransfer:function(i){return i===Nc?Oc:this.spaces[i].transfer},getToneMappingMode:function(i){return this.spaces[i].outputColorSpaceConfig.toneMappingMode||"standard"},getLuminanceCoefficients:function(i,s=this.workingColorSpace){return i.fromArray(this.spaces[s].luminanceCoefficients)},define:function(i){Object.assign(this.spaces,i)},_getMatrix:function(i,s,r){return i.copy(this.spaces[s].toXYZ).multiply(this.spaces[r].fromXYZ)},_getDrawingBufferColorSpace:function(i){return this.spaces[i].outputColorSpaceConfig.drawingBufferColorSpace},_getUnpackColorSpace:function(i=this.workingColorSpace){return this.spaces[i].workingColorSpaceConfig.unpackColorSpace},fromWorkingColorSpace:function(i,s){return Hc("THREE.ColorManagement: .fromWorkingColorSpace() has been renamed to .workingToColorSpace()."),u.workingToColorSpace(i,s)},toWorkingColorSpace:function(i,s){return Hc("THREE.ColorManagement: .toWorkingColorSpace() has been renamed to .colorSpaceToWorking()."),u.colorSpaceToWorking(i,s)}},t=[.64,.33,.3,.6,.15,.06],e=[.2126,.7152,.0722],n=[.3127,.329];return u.define({[Fc]:{primaries:t,whitePoint:n,transfer:Oc,toXYZ:af,fromXYZ:of,luminanceCoefficients:e,workingColorSpaceConfig:{unpackColorSpace:ei},outputColorSpaceConfig:{drawingBufferColorSpace:ei}},[ei]:{primaries:t,whitePoint:n,transfer:lo,toXYZ:af,fromXYZ:of,luminanceCoefficients:e,outputColorSpaceConfig:{drawingBufferColorSpace:ei}}}),u}const $n=Fv();function Vi(u){return u<.04045?u*.0773993808:Math.pow(u*.9478672986+.0521327014,2.4)}function cr(u){return u<.0031308?u*12.92:1.055*Math.pow(u,.41666)-.055}let hr;class lf{static getDataURL(t,e="image/png"){if(/^data:/i.test(t.src)||typeof HTMLCanvasElement=="undefined")return t.src;let n;if(t instanceof HTMLCanvasElement)n=t;else{hr===void 0&&(hr=ta("canvas")),hr.width=t.width,hr.height=t.height;const i=hr.getContext("2d");t instanceof ImageData?i.putImageData(t,0,0):i.drawImage(t,0,0,t.width,t.height),n=hr}return n.toDataURL(e)}static sRGBToLinear(t){if(typeof HTMLImageElement!="undefined"&&t instanceof HTMLImageElement||typeof HTMLCanvasElement!="undefined"&&t instanceof HTMLCanvasElement||typeof ImageBitmap!="undefined"&&t instanceof ImageBitmap){const e=ta("canvas");e.width=t.width,e.height=t.height;const n=e.getContext("2d");n.drawImage(t,0,0,t.width,t.height);const i=n.getImageData(0,0,t.width,t.height),s=i.data;for(let r=0;r<s.length;r++)s[r]=Vi(s[r]/255)*255;return n.putImageData(i,0,0),e}else if(t.data){const e=t.data.slice(0);for(let n=0;n<e.length;n++)e instanceof Uint8Array||e instanceof Uint8ClampedArray?e[n]=Math.floor(Vi(e[n]/255)*255):e[n]=Vi(e[n]);return{data:e,width:t.width,height:t.height}}else return console.warn("THREE.ImageUtils.sRGBToLinear(): Unsupported image type. No color space conversion applied."),t}}let Ov=0;class es{constructor(t=null){this.isSource=!0,Object.defineProperty(this,"id",{value:Ov++}),this.uuid=ni(),this.data=t,this.dataReady=!0,this.version=0}getSize(t){const e=this.data;return typeof HTMLVideoElement!="undefined"&&e instanceof HTMLVideoElement?t.set(e.videoWidth,e.videoHeight,0):e instanceof VideoFrame?t.set(e.displayHeight,e.displayWidth,0):e!==null?t.set(e.width,e.height,e.depth||0):t.set(0,0,0),t}set needsUpdate(t){t===!0&&this.version++}toJSON(t){const e=t===void 0||typeof t=="string";if(!e&&t.images[this.uuid]!==void 0)return t.images[this.uuid];const n={uuid:this.uuid,url:""},i=this.data;if(i!==null){let s;if(Array.isArray(i)){s=[];for(let r=0,a=i.length;r<a;r++)i[r].isDataTexture?s.push(Gc(i[r].image)):s.push(Gc(i[r]))}else s=Gc(i);n.url=s}return e||(t.images[this.uuid]=n),n}}function Gc(u){return typeof HTMLImageElement!="undefined"&&u instanceof HTMLImageElement||typeof HTMLCanvasElement!="undefined"&&u instanceof HTMLCanvasElement||typeof ImageBitmap!="undefined"&&u instanceof ImageBitmap?lf.getDataURL(u):u.data?{data:Array.from(u.data),width:u.width,height:u.height,type:u.data.constructor.name}:(console.warn("THREE.Texture: Unable to serialize Texture."),{})}let Bv=0;const Wc=new D;class dn extends ki{constructor(t=dn.DEFAULT_IMAGE,e=dn.DEFAULT_MAPPING,n=Ot,i=Ot,s=B,r=Bt,a=Bi,l=pt,c=dn.DEFAULT_ANISOTROPY,d=Nc){super(),this.isTexture=!0,Object.defineProperty(this,"id",{value:Bv++}),this.uuid=ni(),this.name="",this.source=new es(t),this.mipmaps=[],this.mapping=e,this.channel=0,this.wrapS=n,this.wrapT=i,this.magFilter=s,this.minFilter=r,this.anisotropy=c,this.format=a,this.internalFormat=null,this.type=l,this.offset=new At(0,0),this.repeat=new At(1,1),this.center=new At(0,0),this.rotation=0,this.matrixAutoUpdate=!0,this.matrix=new xi,this.generateMipmaps=!0,this.premultiplyAlpha=!1,this.flipY=!0,this.unpackAlignment=4,this.colorSpace=d,this.userData={},this.updateRanges=[],this.version=0,this.onUpdate=null,this.renderTarget=null,this.isRenderTargetTexture=!1,this.isArrayTexture=!!(t&&t.depth&&t.depth>1),this.pmremVersion=0}get width(){return this.source.getSize(Wc).x}get height(){return this.source.getSize(Wc).y}get depth(){return this.source.getSize(Wc).z}get image(){return this.source.data}set image(t=null){this.source.data=t}updateMatrix(){this.matrix.setUvTransform(this.offset.x,this.offset.y,this.repeat.x,this.repeat.y,this.rotation,this.center.x,this.center.y)}addUpdateRange(t,e){this.updateRanges.push({start:t,count:e})}clearUpdateRanges(){this.updateRanges.length=0}clone(){return new this.constructor().copy(this)}copy(t){return this.name=t.name,this.source=t.source,this.mipmaps=t.mipmaps.slice(0),this.mapping=t.mapping,this.channel=t.channel,this.wrapS=t.wrapS,this.wrapT=t.wrapT,this.magFilter=t.magFilter,this.minFilter=t.minFilter,this.anisotropy=t.anisotropy,this.format=t.format,this.internalFormat=t.internalFormat,this.type=t.type,this.offset.copy(t.offset),this.repeat.copy(t.repeat),this.center.copy(t.center),this.rotation=t.rotation,this.matrixAutoUpdate=t.matrixAutoUpdate,this.matrix.copy(t.matrix),this.generateMipmaps=t.generateMipmaps,this.premultiplyAlpha=t.premultiplyAlpha,this.flipY=t.flipY,this.unpackAlignment=t.unpackAlignment,this.colorSpace=t.colorSpace,this.renderTarget=t.renderTarget,this.isRenderTargetTexture=t.isRenderTargetTexture,this.isArrayTexture=t.isArrayTexture,this.userData=JSON.parse(JSON.stringify(t.userData)),this.needsUpdate=!0,this}setValues(t){for(const e in t){const n=t[e];if(n===void 0){console.warn(`THREE.Texture.setValues(): parameter '${e}' has value of undefined.`);continue}const i=this[e];if(i===void 0){console.warn(`THREE.Texture.setValues(): property '${e}' does not exist.`);continue}i&&n&&i.isVector2&&n.isVector2||i&&n&&i.isVector3&&n.isVector3||i&&n&&i.isMatrix3&&n.isMatrix3?i.copy(n):this[e]=n}}toJSON(t){const e=t===void 0||typeof t=="string";if(!e&&t.textures[this.uuid]!==void 0)return t.textures[this.uuid];const n={metadata:{version:4.7,type:"Texture",generator:"Texture.toJSON"},uuid:this.uuid,name:this.name,image:this.source.toJSON(t).uuid,mapping:this.mapping,channel:this.channel,repeat:[this.repeat.x,this.repeat.y],offset:[this.offset.x,this.offset.y],center:[this.center.x,this.center.y],rotation:this.rotation,wrap:[this.wrapS,this.wrapT],format:this.format,internalFormat:this.internalFormat,type:this.type,colorSpace:this.colorSpace,minFilter:this.minFilter,magFilter:this.magFilter,anisotropy:this.anisotropy,flipY:this.flipY,generateMipmaps:this.generateMipmaps,premultiplyAlpha:this.premultiplyAlpha,unpackAlignment:this.unpackAlignment};return Object.keys(this.userData).length>0&&(n.userData=this.userData),e||(t.textures[this.uuid]=n),n}dispose(){this.dispatchEvent({type:"dispose"})}transformUv(t){if(this.mapping!==Z)return t;if(t.applyMatrix3(this.matrix),t.x<0||t.x>1)switch(this.wrapS){case Xt:t.x=t.x-Math.floor(t.x);break;case Ot:t.x=t.x<0?0:1;break;case bt:Math.abs(Math.floor(t.x)%2)===1?t.x=Math.ceil(t.x)-t.x:t.x=t.x-Math.floor(t.x);break}if(t.y<0||t.y>1)switch(this.wrapT){case Xt:t.y=t.y-Math.floor(t.y);break;case Ot:t.y=t.y<0?0:1;break;case bt:Math.abs(Math.floor(t.y)%2)===1?t.y=Math.ceil(t.y)-t.y:t.y=t.y-Math.floor(t.y);break}return this.flipY&&(t.y=1-t.y),t}set needsUpdate(t){t===!0&&(this.version++,this.source.needsUpdate=!0)}set needsPMREMUpdate(t){t===!0&&this.pmremVersion++}}dn.DEFAULT_IMAGE=null,dn.DEFAULT_MAPPING=Z,dn.DEFAULT_ANISOTROPY=1;class Mn{constructor(t=0,e=0,n=0,i=1){Mn.prototype.isVector4=!0,this.x=t,this.y=e,this.z=n,this.w=i}get width(){return this.z}set width(t){this.z=t}get height(){return this.w}set height(t){this.w=t}set(t,e,n,i){return this.x=t,this.y=e,this.z=n,this.w=i,this}setScalar(t){return this.x=t,this.y=t,this.z=t,this.w=t,this}setX(t){return this.x=t,this}setY(t){return this.y=t,this}setZ(t){return this.z=t,this}setW(t){return this.w=t,this}setComponent(t,e){switch(t){case 0:this.x=e;break;case 1:this.y=e;break;case 2:this.z=e;break;case 3:this.w=e;break;default:throw new Error("index is out of range: "+t)}return this}getComponent(t){switch(t){case 0:return this.x;case 1:return this.y;case 2:return this.z;case 3:return this.w;default:throw new Error("index is out of range: "+t)}}clone(){return new this.constructor(this.x,this.y,this.z,this.w)}copy(t){return this.x=t.x,this.y=t.y,this.z=t.z,this.w=t.w!==void 0?t.w:1,this}add(t){return this.x+=t.x,this.y+=t.y,this.z+=t.z,this.w+=t.w,this}addScalar(t){return this.x+=t,this.y+=t,this.z+=t,this.w+=t,this}addVectors(t,e){return this.x=t.x+e.x,this.y=t.y+e.y,this.z=t.z+e.z,this.w=t.w+e.w,this}addScaledVector(t,e){return this.x+=t.x*e,this.y+=t.y*e,this.z+=t.z*e,this.w+=t.w*e,this}sub(t){return this.x-=t.x,this.y-=t.y,this.z-=t.z,this.w-=t.w,this}subScalar(t){return this.x-=t,this.y-=t,this.z-=t,this.w-=t,this}subVectors(t,e){return this.x=t.x-e.x,this.y=t.y-e.y,this.z=t.z-e.z,this.w=t.w-e.w,this}multiply(t){return this.x*=t.x,this.y*=t.y,this.z*=t.z,this.w*=t.w,this}multiplyScalar(t){return this.x*=t,this.y*=t,this.z*=t,this.w*=t,this}applyMatrix4(t){const e=this.x,n=this.y,i=this.z,s=this.w,r=t.elements;return this.x=r[0]*e+r[4]*n+r[8]*i+r[12]*s,this.y=r[1]*e+r[5]*n+r[9]*i+r[13]*s,this.z=r[2]*e+r[6]*n+r[10]*i+r[14]*s,this.w=r[3]*e+r[7]*n+r[11]*i+r[15]*s,this}divide(t){return this.x/=t.x,this.y/=t.y,this.z/=t.z,this.w/=t.w,this}divideScalar(t){return this.multiplyScalar(1/t)}setAxisAngleFromQuaternion(t){this.w=2*Math.acos(t.w);const e=Math.sqrt(1-t.w*t.w);return e<1e-4?(this.x=1,this.y=0,this.z=0):(this.x=t.x/e,this.y=t.y/e,this.z=t.z/e),this}setAxisAngleFromRotationMatrix(t){let e,n,i,s;const l=t.elements,c=l[0],d=l[4],p=l[8],m=l[1],g=l[5],_=l[9],y=l[2],E=l[6],A=l[10];if(Math.abs(d-m)<.01&&Math.abs(p-y)<.01&&Math.abs(_-E)<.01){if(Math.abs(d+m)<.1&&Math.abs(p+y)<.1&&Math.abs(_+E)<.1&&Math.abs(c+g+A-3)<.1)return this.set(1,0,0,0),this;e=Math.PI;const P=(c+1)/2,F=(g+1)/2,$=(A+1)/2,st=(d+m)/4,ut=(p+y)/4,at=(_+E)/4;return P>F&&P>$?P<.01?(n=0,i=.707106781,s=.707106781):(n=Math.sqrt(P),i=st/n,s=ut/n):F>$?F<.01?(n=.707106781,i=0,s=.707106781):(i=Math.sqrt(F),n=st/i,s=at/i):$<.01?(n=.707106781,i=.707106781,s=0):(s=Math.sqrt($),n=ut/s,i=at/s),this.set(n,i,s,e),this}let U=Math.sqrt((E-_)*(E-_)+(p-y)*(p-y)+(m-d)*(m-d));return Math.abs(U)<.001&&(U=1),this.x=(E-_)/U,this.y=(p-y)/U,this.z=(m-d)/U,this.w=Math.acos((c+g+A-1)/2),this}setFromMatrixPosition(t){const e=t.elements;return this.x=e[12],this.y=e[13],this.z=e[14],this.w=e[15],this}min(t){return this.x=Math.min(this.x,t.x),this.y=Math.min(this.y,t.y),this.z=Math.min(this.z,t.z),this.w=Math.min(this.w,t.w),this}max(t){return this.x=Math.max(this.x,t.x),this.y=Math.max(this.y,t.y),this.z=Math.max(this.z,t.z),this.w=Math.max(this.w,t.w),this}clamp(t,e){return this.x=he(this.x,t.x,e.x),this.y=he(this.y,t.y,e.y),this.z=he(this.z,t.z,e.z),this.w=he(this.w,t.w,e.w),this}clampScalar(t,e){return this.x=he(this.x,t,e),this.y=he(this.y,t,e),this.z=he(this.z,t,e),this.w=he(this.w,t,e),this}clampLength(t,e){const n=this.length();return this.divideScalar(n||1).multiplyScalar(he(n,t,e))}floor(){return this.x=Math.floor(this.x),this.y=Math.floor(this.y),this.z=Math.floor(this.z),this.w=Math.floor(this.w),this}ceil(){return this.x=Math.ceil(this.x),this.y=Math.ceil(this.y),this.z=Math.ceil(this.z),this.w=Math.ceil(this.w),this}round(){return this.x=Math.round(this.x),this.y=Math.round(this.y),this.z=Math.round(this.z),this.w=Math.round(this.w),this}roundToZero(){return this.x=Math.trunc(this.x),this.y=Math.trunc(this.y),this.z=Math.trunc(this.z),this.w=Math.trunc(this.w),this}negate(){return this.x=-this.x,this.y=-this.y,this.z=-this.z,this.w=-this.w,this}dot(t){return this.x*t.x+this.y*t.y+this.z*t.z+this.w*t.w}lengthSq(){return this.x*this.x+this.y*this.y+this.z*this.z+this.w*this.w}length(){return Math.sqrt(this.x*this.x+this.y*this.y+this.z*this.z+this.w*this.w)}manhattanLength(){return Math.abs(this.x)+Math.abs(this.y)+Math.abs(this.z)+Math.abs(this.w)}normalize(){return this.divideScalar(this.length()||1)}setLength(t){return this.normalize().multiplyScalar(t)}lerp(t,e){return this.x+=(t.x-this.x)*e,this.y+=(t.y-this.y)*e,this.z+=(t.z-this.z)*e,this.w+=(t.w-this.w)*e,this}lerpVectors(t,e,n){return this.x=t.x+(e.x-t.x)*n,this.y=t.y+(e.y-t.y)*n,this.z=t.z+(e.z-t.z)*n,this.w=t.w+(e.w-t.w)*n,this}equals(t){return t.x===this.x&&t.y===this.y&&t.z===this.z&&t.w===this.w}fromArray(t,e=0){return this.x=t[e],this.y=t[e+1],this.z=t[e+2],this.w=t[e+3],this}toArray(t=[],e=0){return t[e]=this.x,t[e+1]=this.y,t[e+2]=this.z,t[e+3]=this.w,t}fromBufferAttribute(t,e){return this.x=t.getX(e),this.y=t.getY(e),this.z=t.getZ(e),this.w=t.getW(e),this}random(){return this.x=Math.random(),this.y=Math.random(),this.z=Math.random(),this.w=Math.random(),this}*[Symbol.iterator](){yield this.x,yield this.y,yield this.z,yield this.w}}class Xc extends ki{constructor(t=1,e=1,n={}){super(),n=Object.assign({generateMipmaps:!1,internalFormat:null,minFilter:B,depthBuffer:!0,stencilBuffer:!1,resolveDepthBuffer:!0,resolveStencilBuffer:!0,depthTexture:null,samples:0,count:1,depth:1,multiview:!1},n),this.isRenderTarget=!0,this.width=t,this.height=e,this.depth=n.depth,this.scissor=new Mn(0,0,t,e),this.scissorTest=!1,this.viewport=new Mn(0,0,t,e);const i={width:t,height:e,depth:n.depth},s=new dn(i);this.textures=[];const r=n.count;for(let a=0;a<r;a++)this.textures[a]=s.clone(),this.textures[a].isRenderTargetTexture=!0,this.textures[a].renderTarget=this;this._setTextureOptions(n),this.depthBuffer=n.depthBuffer,this.stencilBuffer=n.stencilBuffer,this.resolveDepthBuffer=n.resolveDepthBuffer,this.resolveStencilBuffer=n.resolveStencilBuffer,this._depthTexture=null,this.depthTexture=n.depthTexture,this.samples=n.samples,this.multiview=n.multiview}_setTextureOptions(t={}){const e={minFilter:B,generateMipmaps:!1,flipY:!1,internalFormat:null};t.mapping!==void 0&&(e.mapping=t.mapping),t.wrapS!==void 0&&(e.wrapS=t.wrapS),t.wrapT!==void 0&&(e.wrapT=t.wrapT),t.wrapR!==void 0&&(e.wrapR=t.wrapR),t.magFilter!==void 0&&(e.magFilter=t.magFilter),t.minFilter!==void 0&&(e.minFilter=t.minFilter),t.format!==void 0&&(e.format=t.format),t.type!==void 0&&(e.type=t.type),t.anisotropy!==void 0&&(e.anisotropy=t.anisotropy),t.colorSpace!==void 0&&(e.colorSpace=t.colorSpace),t.flipY!==void 0&&(e.flipY=t.flipY),t.generateMipmaps!==void 0&&(e.generateMipmaps=t.generateMipmaps),t.internalFormat!==void 0&&(e.internalFormat=t.internalFormat);for(let n=0;n<this.textures.length;n++)this.textures[n].setValues(e)}get texture(){return this.textures[0]}set texture(t){this.textures[0]=t}set depthTexture(t){this._depthTexture!==null&&(this._depthTexture.renderTarget=null),t!==null&&(t.renderTarget=this),this._depthTexture=t}get depthTexture(){return this._depthTexture}setSize(t,e,n=1){if(this.width!==t||this.height!==e||this.depth!==n){this.width=t,this.height=e,this.depth=n;for(let i=0,s=this.textures.length;i<s;i++)this.textures[i].image.width=t,this.textures[i].image.height=e,this.textures[i].image.depth=n,this.textures[i].isArrayTexture=this.textures[i].image.depth>1;this.dispose()}this.viewport.set(0,0,t,e),this.scissor.set(0,0,t,e)}clone(){return new this.constructor().copy(this)}copy(t){this.width=t.width,this.height=t.height,this.depth=t.depth,this.scissor.copy(t.scissor),this.scissorTest=t.scissorTest,this.viewport.copy(t.viewport),this.textures.length=0;for(let e=0,n=t.textures.length;e<n;e++){this.textures[e]=t.textures[e].clone(),this.textures[e].isRenderTargetTexture=!0,this.textures[e].renderTarget=this;const i=Object.assign({},t.textures[e].image);this.textures[e].source=new es(i)}return this.depthBuffer=t.depthBuffer,this.stencilBuffer=t.stencilBuffer,this.resolveDepthBuffer=t.resolveDepthBuffer,this.resolveStencilBuffer=t.resolveStencilBuffer,t.depthTexture!==null&&(this.depthTexture=t.depthTexture.clone()),this.samples=t.samples,this}dispose(){this.dispatchEvent({type:"dispose"})}}class co extends Xc{constructor(t=1,e=1,n={}){super(t,e,n),this.isWebGLRenderTarget=!0}}class cf extends dn{constructor(t=null,e=1,n=1,i=1){super(null),this.isDataArrayTexture=!0,this.image={data:t,width:e,height:n,depth:i},this.magFilter=Pt,this.minFilter=Pt,this.wrapR=Ot,this.generateMipmaps=!1,this.flipY=!1,this.unpackAlignment=1,this.layerUpdates=new Set}addLayerUpdate(t){this.layerUpdates.add(t)}clearLayerUpdates(){this.layerUpdates.clear()}}class zv extends co{constructor(t=1,e=1,n=1,i={}){super(t,e,i),this.isWebGLArrayRenderTarget=!0,this.depth=n,this.texture=new cf(null,t,e,n),this._setTextureOptions(i),this.texture.isRenderTargetTexture=!0}}class qc extends dn{constructor(t=null,e=1,n=1,i=1){super(null),this.isData3DTexture=!0,this.image={data:t,width:e,height:n,depth:i},this.magFilter=Pt,this.minFilter=Pt,this.wrapR=Ot,this.generateMipmaps=!1,this.flipY=!1,this.unpackAlignment=1}}class kv extends co{constructor(t=1,e=1,n=1,i={}){super(t,e,i),this.isWebGL3DRenderTarget=!0,this.depth=n,this.texture=new qc(null,t,e,n),this._setTextureOptions(i),this.texture.isRenderTargetTexture=!0}}class Un{constructor(t=new D(1/0,1/0,1/0),e=new D(-1/0,-1/0,-1/0)){this.isBox3=!0,this.min=t,this.max=e}set(t,e){return this.min.copy(t),this.max.copy(e),this}setFromArray(t){this.makeEmpty();for(let e=0,n=t.length;e<n;e+=3)this.expandByPoint(vi.fromArray(t,e));return this}setFromBufferAttribute(t){this.makeEmpty();for(let e=0,n=t.count;e<n;e++)this.expandByPoint(vi.fromBufferAttribute(t,e));return this}setFromPoints(t){this.makeEmpty();for(let e=0,n=t.length;e<n;e++)this.expandByPoint(t[e]);return this}setFromCenterAndSize(t,e){const n=vi.copy(e).multiplyScalar(.5);return this.min.copy(t).sub(n),this.max.copy(t).add(n),this}setFromObject(t,e=!1){return this.makeEmpty(),this.expandByObject(t,e)}clone(){return new this.constructor().copy(this)}copy(t){return this.min.copy(t.min),this.max.copy(t.max),this}makeEmpty(){return this.min.x=this.min.y=this.min.z=1/0,this.max.x=this.max.y=this.max.z=-1/0,this}isEmpty(){return this.max.x<this.min.x||this.max.y<this.min.y||this.max.z<this.min.z}getCenter(t){return this.isEmpty()?t.set(0,0,0):t.addVectors(this.min,this.max).multiplyScalar(.5)}getSize(t){return this.isEmpty()?t.set(0,0,0):t.subVectors(this.max,this.min)}expandByPoint(t){return this.min.min(t),this.max.max(t),this}expandByVector(t){return this.min.sub(t),this.max.add(t),this}expandByScalar(t){return this.min.addScalar(-t),this.max.addScalar(t),this}expandByObject(t,e=!1){t.updateWorldMatrix(!1,!1);const n=t.geometry;if(n!==void 0){const s=n.getAttribute("position");if(e===!0&&s!==void 0&&t.isInstancedMesh!==!0)for(let r=0,a=s.count;r<a;r++)t.isMesh===!0?t.getVertexPosition(r,vi):vi.fromBufferAttribute(s,r),vi.applyMatrix4(t.matrixWorld),this.expandByPoint(vi);else t.boundingBox!==void 0?(t.boundingBox===null&&t.computeBoundingBox(),ho.copy(t.boundingBox)):(n.boundingBox===null&&n.computeBoundingBox(),ho.copy(n.boundingBox)),ho.applyMatrix4(t.matrixWorld),this.union(ho)}const i=t.children;for(let s=0,r=i.length;s<r;s++)this.expandByObject(i[s],e);return this}containsPoint(t){return t.x>=this.min.x&&t.x<=this.max.x&&t.y>=this.min.y&&t.y<=this.max.y&&t.z>=this.min.z&&t.z<=this.max.z}containsBox(t){return this.min.x<=t.min.x&&t.max.x<=this.max.x&&this.min.y<=t.min.y&&t.max.y<=this.max.y&&this.min.z<=t.min.z&&t.max.z<=this.max.z}getParameter(t,e){return e.set((t.x-this.min.x)/(this.max.x-this.min.x),(t.y-this.min.y)/(this.max.y-this.min.y),(t.z-this.min.z)/(this.max.z-this.min.z))}intersectsBox(t){return t.max.x>=this.min.x&&t.min.x<=this.max.x&&t.max.y>=this.min.y&&t.min.y<=this.max.y&&t.max.z>=this.min.z&&t.min.z<=this.max.z}intersectsSphere(t){return this.clampPoint(t.center,vi),vi.distanceToSquared(t.center)<=t.radius*t.radius}intersectsPlane(t){let e,n;return t.normal.x>0?(e=t.normal.x*this.min.x,n=t.normal.x*this.max.x):(e=t.normal.x*this.max.x,n=t.normal.x*this.min.x),t.normal.y>0?(e+=t.normal.y*this.min.y,n+=t.normal.y*this.max.y):(e+=t.normal.y*this.max.y,n+=t.normal.y*this.min.y),t.normal.z>0?(e+=t.normal.z*this.min.z,n+=t.normal.z*this.max.z):(e+=t.normal.z*this.max.z,n+=t.normal.z*this.min.z),e<=-t.constant&&n>=-t.constant}intersectsTriangle(t){if(this.isEmpty())return!1;this.getCenter(ea),uo.subVectors(this.max,ea),ur.subVectors(t.a,ea),dr.subVectors(t.b,ea),fr.subVectors(t.c,ea),ns.subVectors(dr,ur),is.subVectors(fr,dr),ws.subVectors(ur,fr);let e=[0,-ns.z,ns.y,0,-is.z,is.y,0,-ws.z,ws.y,ns.z,0,-ns.x,is.z,0,-is.x,ws.z,0,-ws.x,-ns.y,ns.x,0,-is.y,is.x,0,-ws.y,ws.x,0];return!Yc(e,ur,dr,fr,uo)||(e=[1,0,0,0,1,0,0,0,1],!Yc(e,ur,dr,fr,uo))?!1:(fo.crossVectors(ns,is),e=[fo.x,fo.y,fo.z],Yc(e,ur,dr,fr,uo))}clampPoint(t,e){return e.copy(t).clamp(this.min,this.max)}distanceToPoint(t){return this.clampPoint(t,vi).distanceTo(t)}getBoundingSphere(t){return this.isEmpty()?t.makeEmpty():(this.getCenter(t.center),t.radius=this.getSize(vi).length()*.5),t}intersect(t){return this.min.max(t.min),this.max.min(t.max),this.isEmpty()&&this.makeEmpty(),this}union(t){return this.min.min(t.min),this.max.max(t.max),this}applyMatrix4(t){return this.isEmpty()?this:(Hi[0].set(this.min.x,this.min.y,this.min.z).applyMatrix4(t),Hi[1].set(this.min.x,this.min.y,this.max.z).applyMatrix4(t),Hi[2].set(this.min.x,this.max.y,this.min.z).applyMatrix4(t),Hi[3].set(this.min.x,this.max.y,this.max.z).applyMatrix4(t),Hi[4].set(this.max.x,this.min.y,this.min.z).applyMatrix4(t),Hi[5].set(this.max.x,this.min.y,this.max.z).applyMatrix4(t),Hi[6].set(this.max.x,this.max.y,this.min.z).applyMatrix4(t),Hi[7].set(this.max.x,this.max.y,this.max.z).applyMatrix4(t),this.setFromPoints(Hi),this)}translate(t){return this.min.add(t),this.max.add(t),this}equals(t){return t.min.equals(this.min)&&t.max.equals(this.max)}toJSON(){return{min:this.min.toArray(),max:this.max.toArray()}}fromJSON(t){return this.min.fromArray(t.min),this.max.fromArray(t.max),this}}const Hi=[new D,new D,new D,new D,new D,new D,new D,new D],vi=new D,ho=new Un,ur=new D,dr=new D,fr=new D,ns=new D,is=new D,ws=new D,ea=new D,uo=new D,fo=new D,Cs=new D;function Yc(u,t,e,n,i){for(let s=0,r=u.length-3;s<=r;s+=3){Cs.fromArray(u,s);const a=i.x*Math.abs(Cs.x)+i.y*Math.abs(Cs.y)+i.z*Math.abs(Cs.z),l=t.dot(Cs),c=e.dot(Cs),d=n.dot(Cs);if(Math.max(-Math.max(l,c,d),Math.min(l,c,d))>a)return!1}return!0}const Vv=new Un,na=new D,Zc=new D;class Rn{constructor(t=new D,e=-1){this.isSphere=!0,this.center=t,this.radius=e}set(t,e){return this.center.copy(t),this.radius=e,this}setFromPoints(t,e){const n=this.center;e!==void 0?n.copy(e):Vv.setFromPoints(t).getCenter(n);let i=0;for(let s=0,r=t.length;s<r;s++)i=Math.max(i,n.distanceToSquared(t[s]));return this.radius=Math.sqrt(i),this}copy(t){return this.center.copy(t.center),this.radius=t.radius,this}isEmpty(){return this.radius<0}makeEmpty(){return this.center.set(0,0,0),this.radius=-1,this}containsPoint(t){return t.distanceToSquared(this.center)<=this.radius*this.radius}distanceToPoint(t){return t.distanceTo(this.center)-this.radius}intersectsSphere(t){const e=this.radius+t.radius;return t.center.distanceToSquared(this.center)<=e*e}intersectsBox(t){return t.intersectsSphere(this)}intersectsPlane(t){return Math.abs(t.distanceToPoint(this.center))<=this.radius}clampPoint(t,e){const n=this.center.distanceToSquared(t);return e.copy(t),n>this.radius*this.radius&&(e.sub(this.center).normalize(),e.multiplyScalar(this.radius).add(this.center)),e}getBoundingBox(t){return this.isEmpty()?(t.makeEmpty(),t):(t.set(this.center,this.center),t.expandByScalar(this.radius),t)}applyMatrix4(t){return this.center.applyMatrix4(t),this.radius=this.radius*t.getMaxScaleOnAxis(),this}translate(t){return this.center.add(t),this}expandByPoint(t){if(this.isEmpty())return this.center.copy(t),this.radius=0,this;na.subVectors(t,this.center);const e=na.lengthSq();if(e>this.radius*this.radius){const n=Math.sqrt(e),i=(n-this.radius)*.5;this.center.addScaledVector(na,i/n),this.radius+=i}return this}union(t){return t.isEmpty()?this:this.isEmpty()?(this.copy(t),this):(this.center.equals(t.center)===!0?this.radius=Math.max(this.radius,t.radius):(Zc.subVectors(t.center,this.center).setLength(t.radius),this.expandByPoint(na.copy(t.center).add(Zc)),this.expandByPoint(na.copy(t.center).sub(Zc))),this)}equals(t){return t.center.equals(this.center)&&t.radius===this.radius}clone(){return new this.constructor().copy(this)}toJSON(){return{radius:this.radius,center:this.center.toArray()}}fromJSON(t){return this.radius=t.radius,this.center.fromArray(t.center),this}}const Gi=new D,$c=new D,po=new D,ss=new D,Jc=new D,mo=new D,Kc=new D;class pr{constructor(t=new D,e=new D(0,0,-1)){this.origin=t,this.direction=e}set(t,e){return this.origin.copy(t),this.direction.copy(e),this}copy(t){return this.origin.copy(t.origin),this.direction.copy(t.direction),this}at(t,e){return e.copy(this.origin).addScaledVector(this.direction,t)}lookAt(t){return this.direction.copy(t).sub(this.origin).normalize(),this}recast(t){return this.origin.copy(this.at(t,Gi)),this}closestPointToPoint(t,e){e.subVectors(t,this.origin);const n=e.dot(this.direction);return n<0?e.copy(this.origin):e.copy(this.origin).addScaledVector(this.direction,n)}distanceToPoint(t){return Math.sqrt(this.distanceSqToPoint(t))}distanceSqToPoint(t){const e=Gi.subVectors(t,this.origin).dot(this.direction);return e<0?this.origin.distanceToSquared(t):(Gi.copy(this.origin).addScaledVector(this.direction,e),Gi.distanceToSquared(t))}distanceSqToSegment(t,e,n,i){$c.copy(t).add(e).multiplyScalar(.5),po.copy(e).sub(t).normalize(),ss.copy(this.origin).sub($c);const s=t.distanceTo(e)*.5,r=-this.direction.dot(po),a=ss.dot(this.direction),l=-ss.dot(po),c=ss.lengthSq(),d=Math.abs(1-r*r);let p,m,g,_;if(d>0)if(p=r*l-a,m=r*a-l,_=s*d,p>=0)if(m>=-_)if(m<=_){const y=1/d;p*=y,m*=y,g=p*(p+r*m+2*a)+m*(r*p+m+2*l)+c}else m=s,p=Math.max(0,-(r*m+a)),g=-p*p+m*(m+2*l)+c;else m=-s,p=Math.max(0,-(r*m+a)),g=-p*p+m*(m+2*l)+c;else m<=-_?(p=Math.max(0,-(-r*s+a)),m=p>0?-s:Math.min(Math.max(-s,-l),s),g=-p*p+m*(m+2*l)+c):m<=_?(p=0,m=Math.min(Math.max(-s,-l),s),g=m*(m+2*l)+c):(p=Math.max(0,-(r*s+a)),m=p>0?s:Math.min(Math.max(-s,-l),s),g=-p*p+m*(m+2*l)+c);else m=r>0?-s:s,p=Math.max(0,-(r*m+a)),g=-p*p+m*(m+2*l)+c;return n&&n.copy(this.origin).addScaledVector(this.direction,p),i&&i.copy($c).addScaledVector(po,m),g}intersectSphere(t,e){Gi.subVectors(t.center,this.origin);const n=Gi.dot(this.direction),i=Gi.dot(Gi)-n*n,s=t.radius*t.radius;if(i>s)return null;const r=Math.sqrt(s-i),a=n-r,l=n+r;return l<0?null:a<0?this.at(l,e):this.at(a,e)}intersectsSphere(t){return t.radius<0?!1:this.distanceSqToPoint(t.center)<=t.radius*t.radius}distanceToPlane(t){const e=t.normal.dot(this.direction);if(e===0)return t.distanceToPoint(this.origin)===0?0:null;const n=-(this.origin.dot(t.normal)+t.constant)/e;return n>=0?n:null}intersectPlane(t,e){const n=this.distanceToPlane(t);return n===null?null:this.at(n,e)}intersectsPlane(t){const e=t.distanceToPoint(this.origin);return e===0||t.normal.dot(this.direction)*e<0}intersectBox(t,e){let n,i,s,r,a,l;const c=1/this.direction.x,d=1/this.direction.y,p=1/this.direction.z,m=this.origin;return c>=0?(n=(t.min.x-m.x)*c,i=(t.max.x-m.x)*c):(n=(t.max.x-m.x)*c,i=(t.min.x-m.x)*c),d>=0?(s=(t.min.y-m.y)*d,r=(t.max.y-m.y)*d):(s=(t.max.y-m.y)*d,r=(t.min.y-m.y)*d),n>r||s>i||((s>n||isNaN(n))&&(n=s),(r<i||isNaN(i))&&(i=r),p>=0?(a=(t.min.z-m.z)*p,l=(t.max.z-m.z)*p):(a=(t.max.z-m.z)*p,l=(t.min.z-m.z)*p),n>l||a>i)||((a>n||n!==n)&&(n=a),(l<i||i!==i)&&(i=l),i<0)?null:this.at(n>=0?n:i,e)}intersectsBox(t){return this.intersectBox(t,Gi)!==null}intersectTriangle(t,e,n,i,s){Jc.subVectors(e,t),mo.subVectors(n,t),Kc.crossVectors(Jc,mo);let r=this.direction.dot(Kc),a;if(r>0){if(i)return null;a=1}else if(r<0)a=-1,r=-r;else return null;ss.subVectors(this.origin,t);const l=a*this.direction.dot(mo.crossVectors(ss,mo));if(l<0)return null;const c=a*this.direction.dot(Jc.cross(ss));if(c<0||l+c>r)return null;const d=-a*ss.dot(Kc);return d<0?null:this.at(d/r,s)}applyMatrix4(t){return this.origin.applyMatrix4(t),this.direction.transformDirection(t),this}equals(t){return t.origin.equals(this.origin)&&t.direction.equals(this.direction)}clone(){return new this.constructor().copy(this)}}class ge{constructor(t,e,n,i,s,r,a,l,c,d,p,m,g,_,y,E){ge.prototype.isMatrix4=!0,this.elements=[1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1],t!==void 0&&this.set(t,e,n,i,s,r,a,l,c,d,p,m,g,_,y,E)}set(t,e,n,i,s,r,a,l,c,d,p,m,g,_,y,E){const A=this.elements;return A[0]=t,A[4]=e,A[8]=n,A[12]=i,A[1]=s,A[5]=r,A[9]=a,A[13]=l,A[2]=c,A[6]=d,A[10]=p,A[14]=m,A[3]=g,A[7]=_,A[11]=y,A[15]=E,this}identity(){return this.set(1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1),this}clone(){return new ge().fromArray(this.elements)}copy(t){const e=this.elements,n=t.elements;return e[0]=n[0],e[1]=n[1],e[2]=n[2],e[3]=n[3],e[4]=n[4],e[5]=n[5],e[6]=n[6],e[7]=n[7],e[8]=n[8],e[9]=n[9],e[10]=n[10],e[11]=n[11],e[12]=n[12],e[13]=n[13],e[14]=n[14],e[15]=n[15],this}copyPosition(t){const e=this.elements,n=t.elements;return e[12]=n[12],e[13]=n[13],e[14]=n[14],this}setFromMatrix3(t){const e=t.elements;return this.set(e[0],e[3],e[6],0,e[1],e[4],e[7],0,e[2],e[5],e[8],0,0,0,0,1),this}extractBasis(t,e,n){return t.setFromMatrixColumn(this,0),e.setFromMatrixColumn(this,1),n.setFromMatrixColumn(this,2),this}makeBasis(t,e,n){return this.set(t.x,e.x,n.x,0,t.y,e.y,n.y,0,t.z,e.z,n.z,0,0,0,0,1),this}extractRotation(t){const e=this.elements,n=t.elements,i=1/mr.setFromMatrixColumn(t,0).length(),s=1/mr.setFromMatrixColumn(t,1).length(),r=1/mr.setFromMatrixColumn(t,2).length();return e[0]=n[0]*i,e[1]=n[1]*i,e[2]=n[2]*i,e[3]=0,e[4]=n[4]*s,e[5]=n[5]*s,e[6]=n[6]*s,e[7]=0,e[8]=n[8]*r,e[9]=n[9]*r,e[10]=n[10]*r,e[11]=0,e[12]=0,e[13]=0,e[14]=0,e[15]=1,this}makeRotationFromEuler(t){const e=this.elements,n=t.x,i=t.y,s=t.z,r=Math.cos(n),a=Math.sin(n),l=Math.cos(i),c=Math.sin(i),d=Math.cos(s),p=Math.sin(s);if(t.order==="XYZ"){const m=r*d,g=r*p,_=a*d,y=a*p;e[0]=l*d,e[4]=-l*p,e[8]=c,e[1]=g+_*c,e[5]=m-y*c,e[9]=-a*l,e[2]=y-m*c,e[6]=_+g*c,e[10]=r*l}else if(t.order==="YXZ"){const m=l*d,g=l*p,_=c*d,y=c*p;e[0]=m+y*a,e[4]=_*a-g,e[8]=r*c,e[1]=r*p,e[5]=r*d,e[9]=-a,e[2]=g*a-_,e[6]=y+m*a,e[10]=r*l}else if(t.order==="ZXY"){const m=l*d,g=l*p,_=c*d,y=c*p;e[0]=m-y*a,e[4]=-r*p,e[8]=_+g*a,e[1]=g+_*a,e[5]=r*d,e[9]=y-m*a,e[2]=-r*c,e[6]=a,e[10]=r*l}else if(t.order==="ZYX"){const m=r*d,g=r*p,_=a*d,y=a*p;e[0]=l*d,e[4]=_*c-g,e[8]=m*c+y,e[1]=l*p,e[5]=y*c+m,e[9]=g*c-_,e[2]=-c,e[6]=a*l,e[10]=r*l}else if(t.order==="YZX"){const m=r*l,g=r*c,_=a*l,y=a*c;e[0]=l*d,e[4]=y-m*p,e[8]=_*p+g,e[1]=p,e[5]=r*d,e[9]=-a*d,e[2]=-c*d,e[6]=g*p+_,e[10]=m-y*p}else if(t.order==="XZY"){const m=r*l,g=r*c,_=a*l,y=a*c;e[0]=l*d,e[4]=-p,e[8]=c*d,e[1]=m*p+y,e[5]=r*d,e[9]=g*p-_,e[2]=_*p-g,e[6]=a*d,e[10]=y*p+m}return e[3]=0,e[7]=0,e[11]=0,e[12]=0,e[13]=0,e[14]=0,e[15]=1,this}makeRotationFromQuaternion(t){return this.compose(Hv,t,Gv)}lookAt(t,e,n){const i=this.elements;return ii.subVectors(t,e),ii.lengthSq()===0&&(ii.z=1),ii.normalize(),rs.crossVectors(n,ii),rs.lengthSq()===0&&(Math.abs(n.z)===1?ii.x+=1e-4:ii.z+=1e-4,ii.normalize(),rs.crossVectors(n,ii)),rs.normalize(),go.crossVectors(ii,rs),i[0]=rs.x,i[4]=go.x,i[8]=ii.x,i[1]=rs.y,i[5]=go.y,i[9]=ii.y,i[2]=rs.z,i[6]=go.z,i[10]=ii.z,this}multiply(t){return this.multiplyMatrices(this,t)}premultiply(t){return this.multiplyMatrices(t,this)}multiplyMatrices(t,e){const n=t.elements,i=e.elements,s=this.elements,r=n[0],a=n[4],l=n[8],c=n[12],d=n[1],p=n[5],m=n[9],g=n[13],_=n[2],y=n[6],E=n[10],A=n[14],U=n[3],P=n[7],F=n[11],$=n[15],st=i[0],ut=i[4],at=i[8],Mt=i[12],Rt=i[1],Qt=i[5],ye=i[9],we=i[13],We=i[2],Ge=i[6],Sn=i[10],In=i[14],Ei=i[3],on=i[7],gn=i[11],ln=i[15];return s[0]=r*st+a*Rt+l*We+c*Ei,s[4]=r*ut+a*Qt+l*Ge+c*on,s[8]=r*at+a*ye+l*Sn+c*gn,s[12]=r*Mt+a*we+l*In+c*ln,s[1]=d*st+p*Rt+m*We+g*Ei,s[5]=d*ut+p*Qt+m*Ge+g*on,s[9]=d*at+p*ye+m*Sn+g*gn,s[13]=d*Mt+p*we+m*In+g*ln,s[2]=_*st+y*Rt+E*We+A*Ei,s[6]=_*ut+y*Qt+E*Ge+A*on,s[10]=_*at+y*ye+E*Sn+A*gn,s[14]=_*Mt+y*we+E*In+A*ln,s[3]=U*st+P*Rt+F*We+$*Ei,s[7]=U*ut+P*Qt+F*Ge+$*on,s[11]=U*at+P*ye+F*Sn+$*gn,s[15]=U*Mt+P*we+F*In+$*ln,this}multiplyScalar(t){const e=this.elements;return e[0]*=t,e[4]*=t,e[8]*=t,e[12]*=t,e[1]*=t,e[5]*=t,e[9]*=t,e[13]*=t,e[2]*=t,e[6]*=t,e[10]*=t,e[14]*=t,e[3]*=t,e[7]*=t,e[11]*=t,e[15]*=t,this}determinant(){const t=this.elements,e=t[0],n=t[4],i=t[8],s=t[12],r=t[1],a=t[5],l=t[9],c=t[13],d=t[2],p=t[6],m=t[10],g=t[14],_=t[3],y=t[7],E=t[11],A=t[15];return _*(+s*l*p-i*c*p-s*a*m+n*c*m+i*a*g-n*l*g)+y*(+e*l*g-e*c*m+s*r*m-i*r*g+i*c*d-s*l*d)+E*(+e*c*p-e*a*g-s*r*p+n*r*g+s*a*d-n*c*d)+A*(-i*a*d-e*l*p+e*a*m+i*r*p-n*r*m+n*l*d)}transpose(){const t=this.elements;let e;return e=t[1],t[1]=t[4],t[4]=e,e=t[2],t[2]=t[8],t[8]=e,e=t[6],t[6]=t[9],t[9]=e,e=t[3],t[3]=t[12],t[12]=e,e=t[7],t[7]=t[13],t[13]=e,e=t[11],t[11]=t[14],t[14]=e,this}setPosition(t,e,n){const i=this.elements;return t.isVector3?(i[12]=t.x,i[13]=t.y,i[14]=t.z):(i[12]=t,i[13]=e,i[14]=n),this}invert(){const t=this.elements,e=t[0],n=t[1],i=t[2],s=t[3],r=t[4],a=t[5],l=t[6],c=t[7],d=t[8],p=t[9],m=t[10],g=t[11],_=t[12],y=t[13],E=t[14],A=t[15],U=p*E*c-y*m*c+y*l*g-a*E*g-p*l*A+a*m*A,P=_*m*c-d*E*c-_*l*g+r*E*g+d*l*A-r*m*A,F=d*y*c-_*p*c+_*a*g-r*y*g-d*a*A+r*p*A,$=_*p*l-d*y*l-_*a*m+r*y*m+d*a*E-r*p*E,st=e*U+n*P+i*F+s*$;if(st===0)return this.set(0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0);const ut=1/st;return t[0]=U*ut,t[1]=(y*m*s-p*E*s-y*i*g+n*E*g+p*i*A-n*m*A)*ut,t[2]=(a*E*s-y*l*s+y*i*c-n*E*c-a*i*A+n*l*A)*ut,t[3]=(p*l*s-a*m*s-p*i*c+n*m*c+a*i*g-n*l*g)*ut,t[4]=P*ut,t[5]=(d*E*s-_*m*s+_*i*g-e*E*g-d*i*A+e*m*A)*ut,t[6]=(_*l*s-r*E*s-_*i*c+e*E*c+r*i*A-e*l*A)*ut,t[7]=(r*m*s-d*l*s+d*i*c-e*m*c-r*i*g+e*l*g)*ut,t[8]=F*ut,t[9]=(_*p*s-d*y*s-_*n*g+e*y*g+d*n*A-e*p*A)*ut,t[10]=(r*y*s-_*a*s+_*n*c-e*y*c-r*n*A+e*a*A)*ut,t[11]=(d*a*s-r*p*s-d*n*c+e*p*c+r*n*g-e*a*g)*ut,t[12]=$*ut,t[13]=(d*y*i-_*p*i+_*n*m-e*y*m-d*n*E+e*p*E)*ut,t[14]=(_*a*i-r*y*i-_*n*l+e*y*l+r*n*E-e*a*E)*ut,t[15]=(r*p*i-d*a*i+d*n*l-e*p*l-r*n*m+e*a*m)*ut,this}scale(t){const e=this.elements,n=t.x,i=t.y,s=t.z;return e[0]*=n,e[4]*=i,e[8]*=s,e[1]*=n,e[5]*=i,e[9]*=s,e[2]*=n,e[6]*=i,e[10]*=s,e[3]*=n,e[7]*=i,e[11]*=s,this}getMaxScaleOnAxis(){const t=this.elements,e=t[0]*t[0]+t[1]*t[1]+t[2]*t[2],n=t[4]*t[4]+t[5]*t[5]+t[6]*t[6],i=t[8]*t[8]+t[9]*t[9]+t[10]*t[10];return Math.sqrt(Math.max(e,n,i))}makeTranslation(t,e,n){return t.isVector3?this.set(1,0,0,t.x,0,1,0,t.y,0,0,1,t.z,0,0,0,1):this.set(1,0,0,t,0,1,0,e,0,0,1,n,0,0,0,1),this}makeRotationX(t){const e=Math.cos(t),n=Math.sin(t);return this.set(1,0,0,0,0,e,-n,0,0,n,e,0,0,0,0,1),this}makeRotationY(t){const e=Math.cos(t),n=Math.sin(t);return this.set(e,0,n,0,0,1,0,0,-n,0,e,0,0,0,0,1),this}makeRotationZ(t){const e=Math.cos(t),n=Math.sin(t);return this.set(e,-n,0,0,n,e,0,0,0,0,1,0,0,0,0,1),this}makeRotationAxis(t,e){const n=Math.cos(e),i=Math.sin(e),s=1-n,r=t.x,a=t.y,l=t.z,c=s*r,d=s*a;return this.set(c*r+n,c*a-i*l,c*l+i*a,0,c*a+i*l,d*a+n,d*l-i*r,0,c*l-i*a,d*l+i*r,s*l*l+n,0,0,0,0,1),this}makeScale(t,e,n){return this.set(t,0,0,0,0,e,0,0,0,0,n,0,0,0,0,1),this}makeShear(t,e,n,i,s,r){return this.set(1,n,s,0,t,1,r,0,e,i,1,0,0,0,0,1),this}compose(t,e,n){const i=this.elements,s=e._x,r=e._y,a=e._z,l=e._w,c=s+s,d=r+r,p=a+a,m=s*c,g=s*d,_=s*p,y=r*d,E=r*p,A=a*p,U=l*c,P=l*d,F=l*p,$=n.x,st=n.y,ut=n.z;return i[0]=(1-(y+A))*$,i[1]=(g+F)*$,i[2]=(_-P)*$,i[3]=0,i[4]=(g-F)*st,i[5]=(1-(m+A))*st,i[6]=(E+U)*st,i[7]=0,i[8]=(_+P)*ut,i[9]=(E-U)*ut,i[10]=(1-(m+y))*ut,i[11]=0,i[12]=t.x,i[13]=t.y,i[14]=t.z,i[15]=1,this}decompose(t,e,n){const i=this.elements;let s=mr.set(i[0],i[1],i[2]).length();const r=mr.set(i[4],i[5],i[6]).length(),a=mr.set(i[8],i[9],i[10]).length();this.determinant()<0&&(s=-s),t.x=i[12],t.y=i[13],t.z=i[14],yi.copy(this);const c=1/s,d=1/r,p=1/a;return yi.elements[0]*=c,yi.elements[1]*=c,yi.elements[2]*=c,yi.elements[4]*=d,yi.elements[5]*=d,yi.elements[6]*=d,yi.elements[8]*=p,yi.elements[9]*=p,yi.elements[10]*=p,e.setFromRotationMatrix(yi),n.x=s,n.y=r,n.z=a,this}makePerspective(t,e,n,i,s,r,a=_i,l=!1){const c=this.elements,d=2*s/(e-t),p=2*s/(n-i),m=(e+t)/(e-t),g=(n+i)/(n-i);let _,y;if(l)_=s/(r-s),y=r*s/(r-s);else if(a===_i)_=-(r+s)/(r-s),y=-2*r*s/(r-s);else if(a===ar)_=-r/(r-s),y=-r*s/(r-s);else throw new Error("THREE.Matrix4.makePerspective(): Invalid coordinate system: "+a);return c[0]=d,c[4]=0,c[8]=m,c[12]=0,c[1]=0,c[5]=p,c[9]=g,c[13]=0,c[2]=0,c[6]=0,c[10]=_,c[14]=y,c[3]=0,c[7]=0,c[11]=-1,c[15]=0,this}makeOrthographic(t,e,n,i,s,r,a=_i,l=!1){const c=this.elements,d=2/(e-t),p=2/(n-i),m=-(e+t)/(e-t),g=-(n+i)/(n-i);let _,y;if(l)_=1/(r-s),y=r/(r-s);else if(a===_i)_=-2/(r-s),y=-(r+s)/(r-s);else if(a===ar)_=-1/(r-s),y=-s/(r-s);else throw new Error("THREE.Matrix4.makeOrthographic(): Invalid coordinate system: "+a);return c[0]=d,c[4]=0,c[8]=0,c[12]=m,c[1]=0,c[5]=p,c[9]=0,c[13]=g,c[2]=0,c[6]=0,c[10]=_,c[14]=y,c[3]=0,c[7]=0,c[11]=0,c[15]=1,this}equals(t){const e=this.elements,n=t.elements;for(let i=0;i<16;i++)if(e[i]!==n[i])return!1;return!0}fromArray(t,e=0){for(let n=0;n<16;n++)this.elements[n]=t[n+e];return this}toArray(t=[],e=0){const n=this.elements;return t[e]=n[0],t[e+1]=n[1],t[e+2]=n[2],t[e+3]=n[3],t[e+4]=n[4],t[e+5]=n[5],t[e+6]=n[6],t[e+7]=n[7],t[e+8]=n[8],t[e+9]=n[9],t[e+10]=n[10],t[e+11]=n[11],t[e+12]=n[12],t[e+13]=n[13],t[e+14]=n[14],t[e+15]=n[15],t}}const mr=new D,yi=new ge,Hv=new D(0,0,0),Gv=new D(1,1,1),rs=new D,go=new D,ii=new D,hf=new ge,uf=new Zn;class Mi{constructor(t=0,e=0,n=0,i=Mi.DEFAULT_ORDER){this.isEuler=!0,this._x=t,this._y=e,this._z=n,this._order=i}get x(){return this._x}set x(t){this._x=t,this._onChangeCallback()}get y(){return this._y}set y(t){this._y=t,this._onChangeCallback()}get z(){return this._z}set z(t){this._z=t,this._onChangeCallback()}get order(){return this._order}set order(t){this._order=t,this._onChangeCallback()}set(t,e,n,i=this._order){return this._x=t,this._y=e,this._z=n,this._order=i,this._onChangeCallback(),this}clone(){return new this.constructor(this._x,this._y,this._z,this._order)}copy(t){return this._x=t._x,this._y=t._y,this._z=t._z,this._order=t._order,this._onChangeCallback(),this}setFromRotationMatrix(t,e=this._order,n=!0){const i=t.elements,s=i[0],r=i[4],a=i[8],l=i[1],c=i[5],d=i[9],p=i[2],m=i[6],g=i[10];switch(e){case"XYZ":this._y=Math.asin(he(a,-1,1)),Math.abs(a)<.9999999?(this._x=Math.atan2(-d,g),this._z=Math.atan2(-r,s)):(this._x=Math.atan2(m,c),this._z=0);break;case"YXZ":this._x=Math.asin(-he(d,-1,1)),Math.abs(d)<.9999999?(this._y=Math.atan2(a,g),this._z=Math.atan2(l,c)):(this._y=Math.atan2(-p,s),this._z=0);break;case"ZXY":this._x=Math.asin(he(m,-1,1)),Math.abs(m)<.9999999?(this._y=Math.atan2(-p,g),this._z=Math.atan2(-r,c)):(this._y=0,this._z=Math.atan2(l,s));break;case"ZYX":this._y=Math.asin(-he(p,-1,1)),Math.abs(p)<.9999999?(this._x=Math.atan2(m,g),this._z=Math.atan2(l,s)):(this._x=0,this._z=Math.atan2(-r,c));break;case"YZX":this._z=Math.asin(he(l,-1,1)),Math.abs(l)<.9999999?(this._x=Math.atan2(-d,c),this._y=Math.atan2(-p,s)):(this._x=0,this._y=Math.atan2(a,g));break;case"XZY":this._z=Math.asin(-he(r,-1,1)),Math.abs(r)<.9999999?(this._x=Math.atan2(m,c),this._y=Math.atan2(a,s)):(this._x=Math.atan2(-d,g),this._y=0);break;default:console.warn("THREE.Euler: .setFromRotationMatrix() encountered an unknown order: "+e)}return this._order=e,n===!0&&this._onChangeCallback(),this}setFromQuaternion(t,e,n){return hf.makeRotationFromQuaternion(t),this.setFromRotationMatrix(hf,e,n)}setFromVector3(t,e=this._order){return this.set(t.x,t.y,t.z,e)}reorder(t){return uf.setFromEuler(this),this.setFromQuaternion(uf,t)}equals(t){return t._x===this._x&&t._y===this._y&&t._z===this._z&&t._order===this._order}fromArray(t){return this._x=t[0],this._y=t[1],this._z=t[2],t[3]!==void 0&&(this._order=t[3]),this._onChangeCallback(),this}toArray(t=[],e=0){return t[e]=this._x,t[e+1]=this._y,t[e+2]=this._z,t[e+3]=this._order,t}_onChange(t){return this._onChangeCallback=t,this}_onChangeCallback(){}*[Symbol.iterator](){yield this._x,yield this._y,yield this._z,yield this._order}}Mi.DEFAULT_ORDER="XYZ";class Qc{constructor(){this.mask=1}set(t){this.mask=(1<<t|0)>>>0}enable(t){this.mask|=1<<t|0}enableAll(){this.mask=-1}toggle(t){this.mask^=1<<t|0}disable(t){this.mask&=~(1<<t|0)}disableAll(){this.mask=0}test(t){return(this.mask&t.mask)!==0}isEnabled(t){return(this.mask&(1<<t|0))!==0}}let Wv=0;const df=new D,gr=new Zn,Wi=new ge,_o=new D,ia=new D,Xv=new D,qv=new Zn,ff=new D(1,0,0),pf=new D(0,1,0),mf=new D(0,0,1),gf={type:"added"},Yv={type:"removed"},_r={type:"childadded",child:null},jc={type:"childremoved",child:null};class De extends ki{constructor(){super(),this.isObject3D=!0,Object.defineProperty(this,"id",{value:Wv++}),this.uuid=ni(),this.name="",this.type="Object3D",this.parent=null,this.children=[],this.up=De.DEFAULT_UP.clone();const t=new D,e=new Mi,n=new Zn,i=new D(1,1,1);function s(){n.setFromEuler(e,!1)}function r(){e.setFromQuaternion(n,void 0,!1)}e._onChange(s),n._onChange(r),Object.defineProperties(this,{position:{configurable:!0,enumerable:!0,value:t},rotation:{configurable:!0,enumerable:!0,value:e},quaternion:{configurable:!0,enumerable:!0,value:n},scale:{configurable:!0,enumerable:!0,value:i},modelViewMatrix:{value:new ge},normalMatrix:{value:new xi}}),this.matrix=new ge,this.matrixWorld=new ge,this.matrixAutoUpdate=De.DEFAULT_MATRIX_AUTO_UPDATE,this.matrixWorldAutoUpdate=De.DEFAULT_MATRIX_WORLD_AUTO_UPDATE,this.matrixWorldNeedsUpdate=!1,this.layers=new Qc,this.visible=!0,this.castShadow=!1,this.receiveShadow=!1,this.frustumCulled=!0,this.renderOrder=0,this.animations=[],this.customDepthMaterial=void 0,this.customDistanceMaterial=void 0,this.userData={}}onBeforeShadow(){}onAfterShadow(){}onBeforeRender(){}onAfterRender(){}applyMatrix4(t){this.matrixAutoUpdate&&this.updateMatrix(),this.matrix.premultiply(t),this.matrix.decompose(this.position,this.quaternion,this.scale)}applyQuaternion(t){return this.quaternion.premultiply(t),this}setRotationFromAxisAngle(t,e){this.quaternion.setFromAxisAngle(t,e)}setRotationFromEuler(t){this.quaternion.setFromEuler(t,!0)}setRotationFromMatrix(t){this.quaternion.setFromRotationMatrix(t)}setRotationFromQuaternion(t){this.quaternion.copy(t)}rotateOnAxis(t,e){return gr.setFromAxisAngle(t,e),this.quaternion.multiply(gr),this}rotateOnWorldAxis(t,e){return gr.setFromAxisAngle(t,e),this.quaternion.premultiply(gr),this}rotateX(t){return this.rotateOnAxis(ff,t)}rotateY(t){return this.rotateOnAxis(pf,t)}rotateZ(t){return this.rotateOnAxis(mf,t)}translateOnAxis(t,e){return df.copy(t).applyQuaternion(this.quaternion),this.position.add(df.multiplyScalar(e)),this}translateX(t){return this.translateOnAxis(ff,t)}translateY(t){return this.translateOnAxis(pf,t)}translateZ(t){return this.translateOnAxis(mf,t)}localToWorld(t){return this.updateWorldMatrix(!0,!1),t.applyMatrix4(this.matrixWorld)}worldToLocal(t){return this.updateWorldMatrix(!0,!1),t.applyMatrix4(Wi.copy(this.matrixWorld).invert())}lookAt(t,e,n){t.isVector3?_o.copy(t):_o.set(t,e,n);const i=this.parent;this.updateWorldMatrix(!0,!1),ia.setFromMatrixPosition(this.matrixWorld),this.isCamera||this.isLight?Wi.lookAt(ia,_o,this.up):Wi.lookAt(_o,ia,this.up),this.quaternion.setFromRotationMatrix(Wi),i&&(Wi.extractRotation(i.matrixWorld),gr.setFromRotationMatrix(Wi),this.quaternion.premultiply(gr.invert()))}add(t){if(arguments.length>1){for(let e=0;e<arguments.length;e++)this.add(arguments[e]);return this}return t===this?(console.error("THREE.Object3D.add: object can't be added as a child of itself.",t),this):(t&&t.isObject3D?(t.removeFromParent(),t.parent=this,this.children.push(t),t.dispatchEvent(gf),_r.child=t,this.dispatchEvent(_r),_r.child=null):console.error("THREE.Object3D.add: object not an instance of THREE.Object3D.",t),this)}remove(t){if(arguments.length>1){for(let n=0;n<arguments.length;n++)this.remove(arguments[n]);return this}const e=this.children.indexOf(t);return e!==-1&&(t.parent=null,this.children.splice(e,1),t.dispatchEvent(Yv),jc.child=t,this.dispatchEvent(jc),jc.child=null),this}removeFromParent(){const t=this.parent;return t!==null&&t.remove(this),this}clear(){return this.remove(...this.children)}attach(t){return this.updateWorldMatrix(!0,!1),Wi.copy(this.matrixWorld).invert(),t.parent!==null&&(t.parent.updateWorldMatrix(!0,!1),Wi.multiply(t.parent.matrixWorld)),t.applyMatrix4(Wi),t.removeFromParent(),t.parent=this,this.children.push(t),t.updateWorldMatrix(!1,!0),t.dispatchEvent(gf),_r.child=t,this.dispatchEvent(_r),_r.child=null,this}getObjectById(t){return this.getObjectByProperty("id",t)}getObjectByName(t){return this.getObjectByProperty("name",t)}getObjectByProperty(t,e){if(this[t]===e)return this;for(let n=0,i=this.children.length;n<i;n++){const r=this.children[n].getObjectByProperty(t,e);if(r!==void 0)return r}}getObjectsByProperty(t,e,n=[]){this[t]===e&&n.push(this);const i=this.children;for(let s=0,r=i.length;s<r;s++)i[s].getObjectsByProperty(t,e,n);return n}getWorldPosition(t){return this.updateWorldMatrix(!0,!1),t.setFromMatrixPosition(this.matrixWorld)}getWorldQuaternion(t){return this.updateWorldMatrix(!0,!1),this.matrixWorld.decompose(ia,t,Xv),t}getWorldScale(t){return this.updateWorldMatrix(!0,!1),this.matrixWorld.decompose(ia,qv,t),t}getWorldDirection(t){this.updateWorldMatrix(!0,!1);const e=this.matrixWorld.elements;return t.set(e[8],e[9],e[10]).normalize()}raycast(){}traverse(t){t(this);const e=this.children;for(let n=0,i=e.length;n<i;n++)e[n].traverse(t)}traverseVisible(t){if(this.visible===!1)return;t(this);const e=this.children;for(let n=0,i=e.length;n<i;n++)e[n].traverseVisible(t)}traverseAncestors(t){const e=this.parent;e!==null&&(t(e),e.traverseAncestors(t))}updateMatrix(){this.matrix.compose(this.position,this.quaternion,this.scale),this.matrixWorldNeedsUpdate=!0}updateMatrixWorld(t){this.matrixAutoUpdate&&this.updateMatrix(),(this.matrixWorldNeedsUpdate||t)&&(this.matrixWorldAutoUpdate===!0&&(this.parent===null?this.matrixWorld.copy(this.matrix):this.matrixWorld.multiplyMatrices(this.parent.matrixWorld,this.matrix)),this.matrixWorldNeedsUpdate=!1,t=!0);const e=this.children;for(let n=0,i=e.length;n<i;n++)e[n].updateMatrixWorld(t)}updateWorldMatrix(t,e){const n=this.parent;if(t===!0&&n!==null&&n.updateWorldMatrix(!0,!1),this.matrixAutoUpdate&&this.updateMatrix(),this.matrixWorldAutoUpdate===!0&&(this.parent===null?this.matrixWorld.copy(this.matrix):this.matrixWorld.multiplyMatrices(this.parent.matrixWorld,this.matrix)),e===!0){const i=this.children;for(let s=0,r=i.length;s<r;s++)i[s].updateWorldMatrix(!1,!0)}}toJSON(t){const e=t===void 0||typeof t=="string",n={};e&&(t={geometries:{},materials:{},textures:{},images:{},shapes:{},skeletons:{},animations:{},nodes:{}},n.metadata={version:4.7,type:"Object",generator:"Object3D.toJSON"});const i={};i.uuid=this.uuid,i.type=this.type,this.name!==""&&(i.name=this.name),this.castShadow===!0&&(i.castShadow=!0),this.receiveShadow===!0&&(i.receiveShadow=!0),this.visible===!1&&(i.visible=!1),this.frustumCulled===!1&&(i.frustumCulled=!1),this.renderOrder!==0&&(i.renderOrder=this.renderOrder),Object.keys(this.userData).length>0&&(i.userData=this.userData),i.layers=this.layers.mask,i.matrix=this.matrix.toArray(),i.up=this.up.toArray(),this.matrixAutoUpdate===!1&&(i.matrixAutoUpdate=!1),this.isInstancedMesh&&(i.type="InstancedMesh",i.count=this.count,i.instanceMatrix=this.instanceMatrix.toJSON(),this.instanceColor!==null&&(i.instanceColor=this.instanceColor.toJSON())),this.isBatchedMesh&&(i.type="BatchedMesh",i.perObjectFrustumCulled=this.perObjectFrustumCulled,i.sortObjects=this.sortObjects,i.drawRanges=this._drawRanges,i.reservedRanges=this._reservedRanges,i.geometryInfo=this._geometryInfo.map(a=>({...a,boundingBox:a.boundingBox?a.boundingBox.toJSON():void 0,boundingSphere:a.boundingSphere?a.boundingSphere.toJSON():void 0})),i.instanceInfo=this._instanceInfo.map(a=>({...a})),i.availableInstanceIds=this._availableInstanceIds.slice(),i.availableGeometryIds=this._availableGeometryIds.slice(),i.nextIndexStart=this._nextIndexStart,i.nextVertexStart=this._nextVertexStart,i.geometryCount=this._geometryCount,i.maxInstanceCount=this._maxInstanceCount,i.maxVertexCount=this._maxVertexCount,i.maxIndexCount=this._maxIndexCount,i.geometryInitialized=this._geometryInitialized,i.matricesTexture=this._matricesTexture.toJSON(t),i.indirectTexture=this._indirectTexture.toJSON(t),this._colorsTexture!==null&&(i.colorsTexture=this._colorsTexture.toJSON(t)),this.boundingSphere!==null&&(i.boundingSphere=this.boundingSphere.toJSON()),this.boundingBox!==null&&(i.boundingBox=this.boundingBox.toJSON()));function s(a,l){return a[l.uuid]===void 0&&(a[l.uuid]=l.toJSON(t)),l.uuid}if(this.isScene)this.background&&(this.background.isColor?i.background=this.background.toJSON():this.background.isTexture&&(i.background=this.background.toJSON(t).uuid)),this.environment&&this.environment.isTexture&&this.environment.isRenderTargetTexture!==!0&&(i.environment=this.environment.toJSON(t).uuid);else if(this.isMesh||this.isLine||this.isPoints){i.geometry=s(t.geometries,this.geometry);const a=this.geometry.parameters;if(a!==void 0&&a.shapes!==void 0){const l=a.shapes;if(Array.isArray(l))for(let c=0,d=l.length;c<d;c++){const p=l[c];s(t.shapes,p)}else s(t.shapes,l)}}if(this.isSkinnedMesh&&(i.bindMode=this.bindMode,i.bindMatrix=this.bindMatrix.toArray(),this.skeleton!==void 0&&(s(t.skeletons,this.skeleton),i.skeleton=this.skeleton.uuid)),this.material!==void 0)if(Array.isArray(this.material)){const a=[];for(let l=0,c=this.material.length;l<c;l++)a.push(s(t.materials,this.material[l]));i.material=a}else i.material=s(t.materials,this.material);if(this.children.length>0){i.children=[];for(let a=0;a<this.children.length;a++)i.children.push(this.children[a].toJSON(t).object)}if(this.animations.length>0){i.animations=[];for(let a=0;a<this.animations.length;a++){const l=this.animations[a];i.animations.push(s(t.animations,l))}}if(e){const a=r(t.geometries),l=r(t.materials),c=r(t.textures),d=r(t.images),p=r(t.shapes),m=r(t.skeletons),g=r(t.animations),_=r(t.nodes);a.length>0&&(n.geometries=a),l.length>0&&(n.materials=l),c.length>0&&(n.textures=c),d.length>0&&(n.images=d),p.length>0&&(n.shapes=p),m.length>0&&(n.skeletons=m),g.length>0&&(n.animations=g),_.length>0&&(n.nodes=_)}return n.object=i,n;function r(a){const l=[];for(const c in a){const d=a[c];delete d.metadata,l.push(d)}return l}}clone(t){return new this.constructor().copy(this,t)}copy(t,e=!0){if(this.name=t.name,this.up.copy(t.up),this.position.copy(t.position),this.rotation.order=t.rotation.order,this.quaternion.copy(t.quaternion),this.scale.copy(t.scale),this.matrix.copy(t.matrix),this.matrixWorld.copy(t.matrixWorld),this.matrixAutoUpdate=t.matrixAutoUpdate,this.matrixWorldAutoUpdate=t.matrixWorldAutoUpdate,this.matrixWorldNeedsUpdate=t.matrixWorldNeedsUpdate,this.layers.mask=t.layers.mask,this.visible=t.visible,this.castShadow=t.castShadow,this.receiveShadow=t.receiveShadow,this.frustumCulled=t.frustumCulled,this.renderOrder=t.renderOrder,this.animations=t.animations.slice(),this.userData=JSON.parse(JSON.stringify(t.userData)),e===!0)for(let n=0;n<t.children.length;n++){const i=t.children[n];this.add(i.clone())}return this}}De.DEFAULT_UP=new D(0,1,0),De.DEFAULT_MATRIX_AUTO_UPDATE=!0,De.DEFAULT_MATRIX_WORLD_AUTO_UPDATE=!0;const Si=new D,Xi=new D,th=new D,qi=new D,xr=new D,vr=new D,_f=new D,eh=new D,nh=new D,ih=new D,sh=new Mn,rh=new Mn,ah=new Mn;class Jn{constructor(t=new D,e=new D,n=new D){this.a=t,this.b=e,this.c=n}static getNormal(t,e,n,i){i.subVectors(n,e),Si.subVectors(t,e),i.cross(Si);const s=i.lengthSq();return s>0?i.multiplyScalar(1/Math.sqrt(s)):i.set(0,0,0)}static getBarycoord(t,e,n,i,s){Si.subVectors(i,e),Xi.subVectors(n,e),th.subVectors(t,e);const r=Si.dot(Si),a=Si.dot(Xi),l=Si.dot(th),c=Xi.dot(Xi),d=Xi.dot(th),p=r*c-a*a;if(p===0)return s.set(0,0,0),null;const m=1/p,g=(c*l-a*d)*m,_=(r*d-a*l)*m;return s.set(1-g-_,_,g)}static containsPoint(t,e,n,i){return this.getBarycoord(t,e,n,i,qi)===null?!1:qi.x>=0&&qi.y>=0&&qi.x+qi.y<=1}static getInterpolation(t,e,n,i,s,r,a,l){return this.getBarycoord(t,e,n,i,qi)===null?(l.x=0,l.y=0,"z"in l&&(l.z=0),"w"in l&&(l.w=0),null):(l.setScalar(0),l.addScaledVector(s,qi.x),l.addScaledVector(r,qi.y),l.addScaledVector(a,qi.z),l)}static getInterpolatedAttribute(t,e,n,i,s,r){return sh.setScalar(0),rh.setScalar(0),ah.setScalar(0),sh.fromBufferAttribute(t,e),rh.fromBufferAttribute(t,n),ah.fromBufferAttribute(t,i),r.setScalar(0),r.addScaledVector(sh,s.x),r.addScaledVector(rh,s.y),r.addScaledVector(ah,s.z),r}static isFrontFacing(t,e,n,i){return Si.subVectors(n,e),Xi.subVectors(t,e),Si.cross(Xi).dot(i)<0}set(t,e,n){return this.a.copy(t),this.b.copy(e),this.c.copy(n),this}setFromPointsAndIndices(t,e,n,i){return this.a.copy(t[e]),this.b.copy(t[n]),this.c.copy(t[i]),this}setFromAttributeAndIndices(t,e,n,i){return this.a.fromBufferAttribute(t,e),this.b.fromBufferAttribute(t,n),this.c.fromBufferAttribute(t,i),this}clone(){return new this.constructor().copy(this)}copy(t){return this.a.copy(t.a),this.b.copy(t.b),this.c.copy(t.c),this}getArea(){return Si.subVectors(this.c,this.b),Xi.subVectors(this.a,this.b),Si.cross(Xi).length()*.5}getMidpoint(t){return t.addVectors(this.a,this.b).add(this.c).multiplyScalar(.3333333333333333)}getNormal(t){return Jn.getNormal(this.a,this.b,this.c,t)}getPlane(t){return t.setFromCoplanarPoints(this.a,this.b,this.c)}getBarycoord(t,e){return Jn.getBarycoord(t,this.a,this.b,this.c,e)}getInterpolation(t,e,n,i,s){return Jn.getInterpolation(t,this.a,this.b,this.c,e,n,i,s)}containsPoint(t){return Jn.containsPoint(t,this.a,this.b,this.c)}isFrontFacing(t){return Jn.isFrontFacing(this.a,this.b,this.c,t)}intersectsBox(t){return t.intersectsTriangle(this)}closestPointToPoint(t,e){const n=this.a,i=this.b,s=this.c;let r,a;xr.subVectors(i,n),vr.subVectors(s,n),eh.subVectors(t,n);const l=xr.dot(eh),c=vr.dot(eh);if(l<=0&&c<=0)return e.copy(n);nh.subVectors(t,i);const d=xr.dot(nh),p=vr.dot(nh);if(d>=0&&p<=d)return e.copy(i);const m=l*p-d*c;if(m<=0&&l>=0&&d<=0)return r=l/(l-d),e.copy(n).addScaledVector(xr,r);ih.subVectors(t,s);const g=xr.dot(ih),_=vr.dot(ih);if(_>=0&&g<=_)return e.copy(s);const y=g*c-l*_;if(y<=0&&c>=0&&_<=0)return a=c/(c-_),e.copy(n).addScaledVector(vr,a);const E=d*_-g*p;if(E<=0&&p-d>=0&&g-_>=0)return _f.subVectors(s,i),a=(p-d)/(p-d+(g-_)),e.copy(i).addScaledVector(_f,a);const A=1/(E+y+m);return r=y*A,a=m*A,e.copy(n).addScaledVector(xr,r).addScaledVector(vr,a)}equals(t){return t.a.equals(this.a)&&t.b.equals(this.b)&&t.c.equals(this.c)}}const xf={aliceblue:15792383,antiquewhite:16444375,aqua:65535,aquamarine:8388564,azure:15794175,beige:16119260,bisque:16770244,black:0,blanchedalmond:16772045,blue:255,blueviolet:9055202,brown:10824234,burlywood:14596231,cadetblue:6266528,chartreuse:8388352,chocolate:13789470,coral:16744272,cornflowerblue:6591981,cornsilk:16775388,crimson:14423100,cyan:65535,darkblue:139,darkcyan:35723,darkgoldenrod:12092939,darkgray:11119017,darkgreen:25600,darkgrey:11119017,darkkhaki:12433259,darkmagenta:9109643,darkolivegreen:5597999,darkorange:16747520,darkorchid:10040012,darkred:9109504,darksalmon:15308410,darkseagreen:9419919,darkslateblue:4734347,darkslategray:3100495,darkslategrey:3100495,darkturquoise:52945,darkviolet:9699539,deeppink:16716947,deepskyblue:49151,dimgray:6908265,dimgrey:6908265,dodgerblue:2003199,firebrick:11674146,floralwhite:16775920,forestgreen:2263842,fuchsia:16711935,gainsboro:14474460,ghostwhite:16316671,gold:16766720,goldenrod:14329120,gray:8421504,green:32768,greenyellow:11403055,grey:8421504,honeydew:15794160,hotpink:16738740,indianred:13458524,indigo:4915330,ivory:16777200,khaki:15787660,lavender:15132410,lavenderblush:16773365,lawngreen:8190976,lemonchiffon:16775885,lightblue:11393254,lightcoral:15761536,lightcyan:14745599,lightgoldenrodyellow:16448210,lightgray:13882323,lightgreen:9498256,lightgrey:13882323,lightpink:16758465,lightsalmon:16752762,lightseagreen:2142890,lightskyblue:8900346,lightslategray:7833753,lightslategrey:7833753,lightsteelblue:11584734,lightyellow:16777184,lime:65280,limegreen:3329330,linen:16445670,magenta:16711935,maroon:8388608,mediumaquamarine:6737322,mediumblue:205,mediumorchid:12211667,mediumpurple:9662683,mediumseagreen:3978097,mediumslateblue:8087790,mediumspringgreen:64154,mediumturquoise:4772300,mediumvioletred:13047173,midnightblue:1644912,mintcream:16121850,mistyrose:16770273,moccasin:16770229,navajowhite:16768685,navy:128,oldlace:16643558,olive:8421376,olivedrab:7048739,orange:16753920,orangered:16729344,orchid:14315734,palegoldenrod:15657130,palegreen:10025880,paleturquoise:11529966,palevioletred:14381203,papayawhip:16773077,peachpuff:16767673,peru:13468991,pink:16761035,plum:14524637,powderblue:11591910,purple:8388736,rebeccapurple:6697881,red:16711680,rosybrown:12357519,royalblue:4286945,saddlebrown:9127187,salmon:16416882,sandybrown:16032864,seagreen:3050327,seashell:16774638,sienna:10506797,silver:12632256,skyblue:8900331,slateblue:6970061,slategray:7372944,slategrey:7372944,snow:16775930,springgreen:65407,steelblue:4620980,tan:13808780,teal:32896,thistle:14204888,tomato:16737095,turquoise:4251856,violet:15631086,wheat:16113331,white:16777215,whitesmoke:16119285,yellow:16776960,yellowgreen:10145074},as={h:0,s:0,l:0},xo={h:0,s:0,l:0};function oh(u,t,e){return e<0&&(e+=1),e>1&&(e-=1),e<.16666666666666666?u+(t-u)*6*e:e<.5?t:e<.6666666666666666?u+(t-u)*6*(.6666666666666666-e):u}class fe{constructor(t,e,n){return this.isColor=!0,this.r=1,this.g=1,this.b=1,this.set(t,e,n)}set(t,e,n){if(e===void 0&&n===void 0){const i=t;i&&i.isColor?this.copy(i):typeof i=="number"?this.setHex(i):typeof i=="string"&&this.setStyle(i)}else this.setRGB(t,e,n);return this}setScalar(t){return this.r=t,this.g=t,this.b=t,this}setHex(t,e=ei){return t=Math.floor(t),this.r=(t>>16&255)/255,this.g=(t>>8&255)/255,this.b=(t&255)/255,$n.colorSpaceToWorking(this,e),this}setRGB(t,e,n,i=$n.workingColorSpace){return this.r=t,this.g=e,this.b=n,$n.colorSpaceToWorking(this,i),this}setHSL(t,e,n,i=$n.workingColorSpace){if(t=zc(t,1),e=he(e,0,1),n=he(n,0,1),e===0)this.r=this.g=this.b=n;else{const s=n<=.5?n*(1+e):n+e-n*e,r=2*n-s;this.r=oh(r,s,t+.3333333333333333),this.g=oh(r,s,t),this.b=oh(r,s,t-.3333333333333333)}return $n.colorSpaceToWorking(this,i),this}setStyle(t,e=ei){function n(s){s!==void 0&&parseFloat(s)<1&&console.warn("THREE.Color: Alpha component of "+t+" will be ignored.")}let i;if(i=/^(\w+)\(([^\)]*)\)/.exec(t)){let s;const r=i[1],a=i[2];switch(r){case"rgb":case"rgba":if(s=/^\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*(\d*\.?\d+)\s*)?$/.exec(a))return n(s[4]),this.setRGB(Math.min(255,parseInt(s[1],10))/255,Math.min(255,parseInt(s[2],10))/255,Math.min(255,parseInt(s[3],10))/255,e);if(s=/^\s*(\d+)\%\s*,\s*(\d+)\%\s*,\s*(\d+)\%\s*(?:,\s*(\d*\.?\d+)\s*)?$/.exec(a))return n(s[4]),this.setRGB(Math.min(100,parseInt(s[1],10))/100,Math.min(100,parseInt(s[2],10))/100,Math.min(100,parseInt(s[3],10))/100,e);break;case"hsl":case"hsla":if(s=/^\s*(\d*\.?\d+)\s*,\s*(\d*\.?\d+)\%\s*,\s*(\d*\.?\d+)\%\s*(?:,\s*(\d*\.?\d+)\s*)?$/.exec(a))return n(s[4]),this.setHSL(parseFloat(s[1])/360,parseFloat(s[2])/100,parseFloat(s[3])/100,e);break;default:console.warn("THREE.Color: Unknown color model "+t)}}else if(i=/^\#([A-Fa-f\d]+)$/.exec(t)){const s=i[1],r=s.length;if(r===3)return this.setRGB(parseInt(s.charAt(0),16)/15,parseInt(s.charAt(1),16)/15,parseInt(s.charAt(2),16)/15,e);if(r===6)return this.setHex(parseInt(s,16),e);console.warn("THREE.Color: Invalid hex color "+t)}else if(t&&t.length>0)return this.setColorName(t,e);return this}setColorName(t,e=ei){const n=xf[t.toLowerCase()];return n!==void 0?this.setHex(n,e):console.warn("THREE.Color: Unknown color "+t),this}clone(){return new this.constructor(this.r,this.g,this.b)}copy(t){return this.r=t.r,this.g=t.g,this.b=t.b,this}copySRGBToLinear(t){return this.r=Vi(t.r),this.g=Vi(t.g),this.b=Vi(t.b),this}copyLinearToSRGB(t){return this.r=cr(t.r),this.g=cr(t.g),this.b=cr(t.b),this}convertSRGBToLinear(){return this.copySRGBToLinear(this),this}convertLinearToSRGB(){return this.copyLinearToSRGB(this),this}getHex(t=ei){return $n.workingToColorSpace(Nn.copy(this),t),Math.round(he(Nn.r*255,0,255))*65536+Math.round(he(Nn.g*255,0,255))*256+Math.round(he(Nn.b*255,0,255))}getHexString(t=ei){return("000000"+this.getHex(t).toString(16)).slice(-6)}getHSL(t,e=$n.workingColorSpace){$n.workingToColorSpace(Nn.copy(this),e);const n=Nn.r,i=Nn.g,s=Nn.b,r=Math.max(n,i,s),a=Math.min(n,i,s);let l,c;const d=(a+r)/2;if(a===r)l=0,c=0;else{const p=r-a;switch(c=d<=.5?p/(r+a):p/(2-r-a),r){case n:l=(i-s)/p+(i<s?6:0);break;case i:l=(s-n)/p+2;break;case s:l=(n-i)/p+4;break}l/=6}return t.h=l,t.s=c,t.l=d,t}getRGB(t,e=$n.workingColorSpace){return $n.workingToColorSpace(Nn.copy(this),e),t.r=Nn.r,t.g=Nn.g,t.b=Nn.b,t}getStyle(t=ei){$n.workingToColorSpace(Nn.copy(this),t);const e=Nn.r,n=Nn.g,i=Nn.b;return t!==ei?`color(${t} ${e.toFixed(3)} ${n.toFixed(3)} ${i.toFixed(3)})`:`rgb(${Math.round(e*255)},${Math.round(n*255)},${Math.round(i*255)})`}offsetHSL(t,e,n){return this.getHSL(as),this.setHSL(as.h+t,as.s+e,as.l+n)}add(t){return this.r+=t.r,this.g+=t.g,this.b+=t.b,this}addColors(t,e){return this.r=t.r+e.r,this.g=t.g+e.g,this.b=t.b+e.b,this}addScalar(t){return this.r+=t,this.g+=t,this.b+=t,this}sub(t){return this.r=Math.max(0,this.r-t.r),this.g=Math.max(0,this.g-t.g),this.b=Math.max(0,this.b-t.b),this}multiply(t){return this.r*=t.r,this.g*=t.g,this.b*=t.b,this}multiplyScalar(t){return this.r*=t,this.g*=t,this.b*=t,this}lerp(t,e){return this.r+=(t.r-this.r)*e,this.g+=(t.g-this.g)*e,this.b+=(t.b-this.b)*e,this}lerpColors(t,e,n){return this.r=t.r+(e.r-t.r)*n,this.g=t.g+(e.g-t.g)*n,this.b=t.b+(e.b-t.b)*n,this}lerpHSL(t,e){this.getHSL(as),t.getHSL(xo);const n=jr(as.h,xo.h,e),i=jr(as.s,xo.s,e),s=jr(as.l,xo.l,e);return this.setHSL(n,i,s),this}setFromVector3(t){return this.r=t.x,this.g=t.y,this.b=t.z,this}applyMatrix3(t){const e=this.r,n=this.g,i=this.b,s=t.elements;return this.r=s[0]*e+s[3]*n+s[6]*i,this.g=s[1]*e+s[4]*n+s[7]*i,this.b=s[2]*e+s[5]*n+s[8]*i,this}equals(t){return t.r===this.r&&t.g===this.g&&t.b===this.b}fromArray(t,e=0){return this.r=t[e],this.g=t[e+1],this.b=t[e+2],this}toArray(t=[],e=0){return t[e]=this.r,t[e+1]=this.g,t[e+2]=this.b,t}fromBufferAttribute(t,e){return this.r=t.getX(e),this.g=t.getY(e),this.b=t.getZ(e),this}toJSON(){return this.getHex()}*[Symbol.iterator](){yield this.r,yield this.g,yield this.b}}const Nn=new fe;fe.NAMES=xf;let Zv=0;class Fn extends ki{constructor(){super(),this.isMaterial=!0,Object.defineProperty(this,"id",{value:Zv++}),this.uuid=ni(),this.name="",this.type="Material",this.blending=tt,this.side=k,this.vertexColors=!1,this.opacity=1,this.transparent=!1,this.alphaHash=!1,this.blendSrc=gt,this.blendDst=St,this.blendEquation=z,this.blendSrcAlpha=null,this.blendDstAlpha=null,this.blendEquationAlpha=null,this.blendColor=new fe(0,0,0),this.blendAlpha=0,this.depthFunc=vt,this.depthTest=!0,this.depthWrite=!0,this.stencilWriteMask=255,this.stencilFunc=Bc,this.stencilRef=0,this.stencilFuncMask=255,this.stencilFail=Es,this.stencilZFail=Es,this.stencilZPass=Es,this.stencilWrite=!1,this.clippingPlanes=null,this.clipIntersection=!1,this.clipShadows=!1,this.shadowSide=null,this.colorWrite=!0,this.precision=null,this.polygonOffset=!1,this.polygonOffsetFactor=0,this.polygonOffsetUnits=0,this.dithering=!1,this.alphaToCoverage=!1,this.premultipliedAlpha=!1,this.forceSinglePass=!1,this.allowOverride=!0,this.visible=!0,this.toneMapped=!0,this.userData={},this.version=0,this._alphaTest=0}get alphaTest(){return this._alphaTest}set alphaTest(t){this._alphaTest>0!=t>0&&this.version++,this._alphaTest=t}onBeforeRender(){}onBeforeCompile(){}customProgramCacheKey(){return this.onBeforeCompile.toString()}setValues(t){if(t!==void 0)for(const e in t){const n=t[e];if(n===void 0){console.warn(`THREE.Material: parameter '${e}' has value of undefined.`);continue}const i=this[e];if(i===void 0){console.warn(`THREE.Material: '${e}' is not a property of THREE.${this.type}.`);continue}i&&i.isColor?i.set(n):i&&i.isVector3&&n&&n.isVector3?i.copy(n):this[e]=n}}toJSON(t){const e=t===void 0||typeof t=="string";e&&(t={textures:{},images:{}});const n={metadata:{version:4.7,type:"Material",generator:"Material.toJSON"}};n.uuid=this.uuid,n.type=this.type,this.name!==""&&(n.name=this.name),this.color&&this.color.isColor&&(n.color=this.color.getHex()),this.roughness!==void 0&&(n.roughness=this.roughness),this.metalness!==void 0&&(n.metalness=this.metalness),this.sheen!==void 0&&(n.sheen=this.sheen),this.sheenColor&&this.sheenColor.isColor&&(n.sheenColor=this.sheenColor.getHex()),this.sheenRoughness!==void 0&&(n.sheenRoughness=this.sheenRoughness),this.emissive&&this.emissive.isColor&&(n.emissive=this.emissive.getHex()),this.emissiveIntensity!==void 0&&this.emissiveIntensity!==1&&(n.emissiveIntensity=this.emissiveIntensity),this.specular&&this.specular.isColor&&(n.specular=this.specular.getHex()),this.specularIntensity!==void 0&&(n.specularIntensity=this.specularIntensity),this.specularColor&&this.specularColor.isColor&&(n.specularColor=this.specularColor.getHex()),this.shininess!==void 0&&(n.shininess=this.shininess),this.clearcoat!==void 0&&(n.clearcoat=this.clearcoat),this.clearcoatRoughness!==void 0&&(n.clearcoatRoughness=this.clearcoatRoughness),this.clearcoatMap&&this.clearcoatMap.isTexture&&(n.clearcoatMap=this.clearcoatMap.toJSON(t).uuid),this.clearcoatRoughnessMap&&this.clearcoatRoughnessMap.isTexture&&(n.clearcoatRoughnessMap=this.clearcoatRoughnessMap.toJSON(t).uuid),this.clearcoatNormalMap&&this.clearcoatNormalMap.isTexture&&(n.clearcoatNormalMap=this.clearcoatNormalMap.toJSON(t).uuid,n.clearcoatNormalScale=this.clearcoatNormalScale.toArray()),this.sheenColorMap&&this.sheenColorMap.isTexture&&(n.sheenColorMap=this.sheenColorMap.toJSON(t).uuid),this.sheenRoughnessMap&&this.sheenRoughnessMap.isTexture&&(n.sheenRoughnessMap=this.sheenRoughnessMap.toJSON(t).uuid),this.dispersion!==void 0&&(n.dispersion=this.dispersion),this.iridescence!==void 0&&(n.iridescence=this.iridescence),this.iridescenceIOR!==void 0&&(n.iridescenceIOR=this.iridescenceIOR),this.iridescenceThicknessRange!==void 0&&(n.iridescenceThicknessRange=this.iridescenceThicknessRange),this.iridescenceMap&&this.iridescenceMap.isTexture&&(n.iridescenceMap=this.iridescenceMap.toJSON(t).uuid),this.iridescenceThicknessMap&&this.iridescenceThicknessMap.isTexture&&(n.iridescenceThicknessMap=this.iridescenceThicknessMap.toJSON(t).uuid),this.anisotropy!==void 0&&(n.anisotropy=this.anisotropy),this.anisotropyRotation!==void 0&&(n.anisotropyRotation=this.anisotropyRotation),this.anisotropyMap&&this.anisotropyMap.isTexture&&(n.anisotropyMap=this.anisotropyMap.toJSON(t).uuid),this.map&&this.map.isTexture&&(n.map=this.map.toJSON(t).uuid),this.matcap&&this.matcap.isTexture&&(n.matcap=this.matcap.toJSON(t).uuid),this.alphaMap&&this.alphaMap.isTexture&&(n.alphaMap=this.alphaMap.toJSON(t).uuid),this.lightMap&&this.lightMap.isTexture&&(n.lightMap=this.lightMap.toJSON(t).uuid,n.lightMapIntensity=this.lightMapIntensity),this.aoMap&&this.aoMap.isTexture&&(n.aoMap=this.aoMap.toJSON(t).uuid,n.aoMapIntensity=this.aoMapIntensity),this.bumpMap&&this.bumpMap.isTexture&&(n.bumpMap=this.bumpMap.toJSON(t).uuid,n.bumpScale=this.bumpScale),this.normalMap&&this.normalMap.isTexture&&(n.normalMap=this.normalMap.toJSON(t).uuid,n.normalMapType=this.normalMapType,n.normalScale=this.normalScale.toArray()),this.displacementMap&&this.displacementMap.isTexture&&(n.displacementMap=this.displacementMap.toJSON(t).uuid,n.displacementScale=this.displacementScale,n.displacementBias=this.displacementBias),this.roughnessMap&&this.roughnessMap.isTexture&&(n.roughnessMap=this.roughnessMap.toJSON(t).uuid),this.metalnessMap&&this.metalnessMap.isTexture&&(n.metalnessMap=this.metalnessMap.toJSON(t).uuid),this.emissiveMap&&this.emissiveMap.isTexture&&(n.emissiveMap=this.emissiveMap.toJSON(t).uuid),this.specularMap&&this.specularMap.isTexture&&(n.specularMap=this.specularMap.toJSON(t).uuid),this.specularIntensityMap&&this.specularIntensityMap.isTexture&&(n.specularIntensityMap=this.specularIntensityMap.toJSON(t).uuid),this.specularColorMap&&this.specularColorMap.isTexture&&(n.specularColorMap=this.specularColorMap.toJSON(t).uuid),this.envMap&&this.envMap.isTexture&&(n.envMap=this.envMap.toJSON(t).uuid,this.combine!==void 0&&(n.combine=this.combine)),this.envMapRotation!==void 0&&(n.envMapRotation=this.envMapRotation.toArray()),this.envMapIntensity!==void 0&&(n.envMapIntensity=this.envMapIntensity),this.reflectivity!==void 0&&(n.reflectivity=this.reflectivity),this.refractionRatio!==void 0&&(n.refractionRatio=this.refractionRatio),this.gradientMap&&this.gradientMap.isTexture&&(n.gradientMap=this.gradientMap.toJSON(t).uuid),this.transmission!==void 0&&(n.transmission=this.transmission),this.transmissionMap&&this.transmissionMap.isTexture&&(n.transmissionMap=this.transmissionMap.toJSON(t).uuid),this.thickness!==void 0&&(n.thickness=this.thickness),this.thicknessMap&&this.thicknessMap.isTexture&&(n.thicknessMap=this.thicknessMap.toJSON(t).uuid),this.attenuationDistance!==void 0&&this.attenuationDistance!==1/0&&(n.attenuationDistance=this.attenuationDistance),this.attenuationColor!==void 0&&(n.attenuationColor=this.attenuationColor.getHex()),this.size!==void 0&&(n.size=this.size),this.shadowSide!==null&&(n.shadowSide=this.shadowSide),this.sizeAttenuation!==void 0&&(n.sizeAttenuation=this.sizeAttenuation),this.blending!==tt&&(n.blending=this.blending),this.side!==k&&(n.side=this.side),this.vertexColors===!0&&(n.vertexColors=!0),this.opacity<1&&(n.opacity=this.opacity),this.transparent===!0&&(n.transparent=!0),this.blendSrc!==gt&&(n.blendSrc=this.blendSrc),this.blendDst!==St&&(n.blendDst=this.blendDst),this.blendEquation!==z&&(n.blendEquation=this.blendEquation),this.blendSrcAlpha!==null&&(n.blendSrcAlpha=this.blendSrcAlpha),this.blendDstAlpha!==null&&(n.blendDstAlpha=this.blendDstAlpha),this.blendEquationAlpha!==null&&(n.blendEquationAlpha=this.blendEquationAlpha),this.blendColor&&this.blendColor.isColor&&(n.blendColor=this.blendColor.getHex()),this.blendAlpha!==0&&(n.blendAlpha=this.blendAlpha),this.depthFunc!==vt&&(n.depthFunc=this.depthFunc),this.depthTest===!1&&(n.depthTest=this.depthTest),this.depthWrite===!1&&(n.depthWrite=this.depthWrite),this.colorWrite===!1&&(n.colorWrite=this.colorWrite),this.stencilWriteMask!==255&&(n.stencilWriteMask=this.stencilWriteMask),this.stencilFunc!==Bc&&(n.stencilFunc=this.stencilFunc),this.stencilRef!==0&&(n.stencilRef=this.stencilRef),this.stencilFuncMask!==255&&(n.stencilFuncMask=this.stencilFuncMask),this.stencilFail!==Es&&(n.stencilFail=this.stencilFail),this.stencilZFail!==Es&&(n.stencilZFail=this.stencilZFail),this.stencilZPass!==Es&&(n.stencilZPass=this.stencilZPass),this.stencilWrite===!0&&(n.stencilWrite=this.stencilWrite),this.rotation!==void 0&&this.rotation!==0&&(n.rotation=this.rotation),this.polygonOffset===!0&&(n.polygonOffset=!0),this.polygonOffsetFactor!==0&&(n.polygonOffsetFactor=this.polygonOffsetFactor),this.polygonOffsetUnits!==0&&(n.polygonOffsetUnits=this.polygonOffsetUnits),this.linewidth!==void 0&&this.linewidth!==1&&(n.linewidth=this.linewidth),this.dashSize!==void 0&&(n.dashSize=this.dashSize),this.gapSize!==void 0&&(n.gapSize=this.gapSize),this.scale!==void 0&&(n.scale=this.scale),this.dithering===!0&&(n.dithering=!0),this.alphaTest>0&&(n.alphaTest=this.alphaTest),this.alphaHash===!0&&(n.alphaHash=!0),this.alphaToCoverage===!0&&(n.alphaToCoverage=!0),this.premultipliedAlpha===!0&&(n.premultipliedAlpha=!0),this.forceSinglePass===!0&&(n.forceSinglePass=!0),this.wireframe===!0&&(n.wireframe=!0),this.wireframeLinewidth>1&&(n.wireframeLinewidth=this.wireframeLinewidth),this.wireframeLinecap!=="round"&&(n.wireframeLinecap=this.wireframeLinecap),this.wireframeLinejoin!=="round"&&(n.wireframeLinejoin=this.wireframeLinejoin),this.flatShading===!0&&(n.flatShading=!0),this.visible===!1&&(n.visible=!1),this.toneMapped===!1&&(n.toneMapped=!1),this.fog===!1&&(n.fog=!1),Object.keys(this.userData).length>0&&(n.userData=this.userData);function i(s){const r=[];for(const a in s){const l=s[a];delete l.metadata,r.push(l)}return r}if(e){const s=i(t.textures),r=i(t.images);s.length>0&&(n.textures=s),r.length>0&&(n.images=r)}return n}clone(){return new this.constructor().copy(this)}copy(t){this.name=t.name,this.blending=t.blending,this.side=t.side,this.vertexColors=t.vertexColors,this.opacity=t.opacity,this.transparent=t.transparent,this.blendSrc=t.blendSrc,this.blendDst=t.blendDst,this.blendEquation=t.blendEquation,this.blendSrcAlpha=t.blendSrcAlpha,this.blendDstAlpha=t.blendDstAlpha,this.blendEquationAlpha=t.blendEquationAlpha,this.blendColor.copy(t.blendColor),this.blendAlpha=t.blendAlpha,this.depthFunc=t.depthFunc,this.depthTest=t.depthTest,this.depthWrite=t.depthWrite,this.stencilWriteMask=t.stencilWriteMask,this.stencilFunc=t.stencilFunc,this.stencilRef=t.stencilRef,this.stencilFuncMask=t.stencilFuncMask,this.stencilFail=t.stencilFail,this.stencilZFail=t.stencilZFail,this.stencilZPass=t.stencilZPass,this.stencilWrite=t.stencilWrite;const e=t.clippingPlanes;let n=null;if(e!==null){const i=e.length;n=new Array(i);for(let s=0;s!==i;++s)n[s]=e[s].clone()}return this.clippingPlanes=n,this.clipIntersection=t.clipIntersection,this.clipShadows=t.clipShadows,this.shadowSide=t.shadowSide,this.colorWrite=t.colorWrite,this.precision=t.precision,this.polygonOffset=t.polygonOffset,this.polygonOffsetFactor=t.polygonOffsetFactor,this.polygonOffsetUnits=t.polygonOffsetUnits,this.dithering=t.dithering,this.alphaTest=t.alphaTest,this.alphaHash=t.alphaHash,this.alphaToCoverage=t.alphaToCoverage,this.premultipliedAlpha=t.premultipliedAlpha,this.forceSinglePass=t.forceSinglePass,this.visible=t.visible,this.toneMapped=t.toneMapped,this.userData=JSON.parse(JSON.stringify(t.userData)),this}dispose(){this.dispatchEvent({type:"dispose"})}set needsUpdate(t){t===!0&&this.version++}}class Rs extends Fn{constructor(t){super(),this.isMeshBasicMaterial=!0,this.type="MeshBasicMaterial",this.color=new fe(16777215),this.map=null,this.lightMap=null,this.lightMapIntensity=1,this.aoMap=null,this.aoMapIntensity=1,this.specularMap=null,this.alphaMap=null,this.envMap=null,this.envMapRotation=new Mi,this.combine=un,this.reflectivity=1,this.refractionRatio=.98,this.wireframe=!1,this.wireframeLinewidth=1,this.wireframeLinecap="round",this.wireframeLinejoin="round",this.fog=!0,this.setValues(t)}copy(t){return super.copy(t),this.color.copy(t.color),this.map=t.map,this.lightMap=t.lightMap,this.lightMapIntensity=t.lightMapIntensity,this.aoMap=t.aoMap,this.aoMapIntensity=t.aoMapIntensity,this.specularMap=t.specularMap,this.alphaMap=t.alphaMap,this.envMap=t.envMap,this.envMapRotation.copy(t.envMapRotation),this.combine=t.combine,this.reflectivity=t.reflectivity,this.refractionRatio=t.refractionRatio,this.wireframe=t.wireframe,this.wireframeLinewidth=t.wireframeLinewidth,this.wireframeLinecap=t.wireframeLinecap,this.wireframeLinejoin=t.wireframeLinejoin,this.fog=t.fog,this}}const Yi=$v();function $v(){const u=new ArrayBuffer(4),t=new Float32Array(u),e=new Uint32Array(u),n=new Uint32Array(512),i=new Uint32Array(512);for(let l=0;l<256;++l){const c=l-127;c<-27?(n[l]=0,n[l|256]=32768,i[l]=24,i[l|256]=24):c<-14?(n[l]=1024>>-c-14,n[l|256]=1024>>-c-14|32768,i[l]=-c-1,i[l|256]=-c-1):c<=15?(n[l]=c+15<<10,n[l|256]=c+15<<10|32768,i[l]=13,i[l|256]=13):c<128?(n[l]=31744,n[l|256]=64512,i[l]=24,i[l|256]=24):(n[l]=31744,n[l|256]=64512,i[l]=13,i[l|256]=13)}const s=new Uint32Array(2048),r=new Uint32Array(64),a=new Uint32Array(64);for(let l=1;l<1024;++l){let c=l<<13,d=0;for(;(c&8388608)===0;)c<<=1,d-=8388608;c&=-8388609,d+=947912704,s[l]=c|d}for(let l=1024;l<2048;++l)s[l]=939524096+(l-1024<<13);for(let l=1;l<31;++l)r[l]=l<<23;r[31]=1199570944,r[32]=2147483648;for(let l=33;l<63;++l)r[l]=2147483648+(l-32<<23);r[63]=3347054592;for(let l=1;l<64;++l)l!==32&&(a[l]=1024);return{floatView:t,uint32View:e,baseTable:n,shiftTable:i,mantissaTable:s,exponentTable:r,offsetTable:a}}function Kn(u){Math.abs(u)>65504&&console.warn("THREE.DataUtils.toHalfFloat(): Value out of range."),u=he(u,-65504,65504),Yi.floatView[0]=u;const t=Yi.uint32View[0],e=t>>23&511;return Yi.baseTable[e]+((t&8388607)>>Yi.shiftTable[e])}function sa(u){const t=u>>10;return Yi.uint32View[0]=Yi.mantissaTable[Yi.offsetTable[t]+(u&1023)]+Yi.exponentTable[t],Yi.floatView[0]}class Jv{static toHalfFloat(t){return Kn(t)}static fromHalfFloat(t){return sa(t)}}const mn=new D,vo=new At;let Kv=0;class je{constructor(t,e,n=!1){if(Array.isArray(t))throw new TypeError("THREE.BufferAttribute: array should be a Typed Array.");this.isBufferAttribute=!0,Object.defineProperty(this,"id",{value:Kv++}),this.name="",this.array=t,this.itemSize=e,this.count=t!==void 0?t.length/e:0,this.normalized=n,this.usage=Qr,this.updateRanges=[],this.gpuType=En,this.version=0}onUploadCallback(){}set needsUpdate(t){t===!0&&this.version++}setUsage(t){return this.usage=t,this}addUpdateRange(t,e){this.updateRanges.push({start:t,count:e})}clearUpdateRanges(){this.updateRanges.length=0}copy(t){return this.name=t.name,this.array=new t.array.constructor(t.array),this.itemSize=t.itemSize,this.count=t.count,this.normalized=t.normalized,this.usage=t.usage,this.gpuType=t.gpuType,this}copyAt(t,e,n){t*=this.itemSize,n*=e.itemSize;for(let i=0,s=this.itemSize;i<s;i++)this.array[t+i]=e.array[n+i];return this}copyArray(t){return this.array.set(t),this}applyMatrix3(t){if(this.itemSize===2)for(let e=0,n=this.count;e<n;e++)vo.fromBufferAttribute(this,e),vo.applyMatrix3(t),this.setXY(e,vo.x,vo.y);else if(this.itemSize===3)for(let e=0,n=this.count;e<n;e++)mn.fromBufferAttribute(this,e),mn.applyMatrix3(t),this.setXYZ(e,mn.x,mn.y,mn.z);return this}applyMatrix4(t){for(let e=0,n=this.count;e<n;e++)mn.fromBufferAttribute(this,e),mn.applyMatrix4(t),this.setXYZ(e,mn.x,mn.y,mn.z);return this}applyNormalMatrix(t){for(let e=0,n=this.count;e<n;e++)mn.fromBufferAttribute(this,e),mn.applyNormalMatrix(t),this.setXYZ(e,mn.x,mn.y,mn.z);return this}transformDirection(t){for(let e=0,n=this.count;e<n;e++)mn.fromBufferAttribute(this,e),mn.transformDirection(t),this.setXYZ(e,mn.x,mn.y,mn.z);return this}set(t,e=0){return this.array.set(t,e),this}getComponent(t,e){let n=this.array[t*this.itemSize+e];return this.normalized&&(n=Hn(n,this.array)),n}setComponent(t,e,n){return this.normalized&&(n=ve(n,this.array)),this.array[t*this.itemSize+e]=n,this}getX(t){let e=this.array[t*this.itemSize];return this.normalized&&(e=Hn(e,this.array)),e}setX(t,e){return this.normalized&&(e=ve(e,this.array)),this.array[t*this.itemSize]=e,this}getY(t){let e=this.array[t*this.itemSize+1];return this.normalized&&(e=Hn(e,this.array)),e}setY(t,e){return this.normalized&&(e=ve(e,this.array)),this.array[t*this.itemSize+1]=e,this}getZ(t){let e=this.array[t*this.itemSize+2];return this.normalized&&(e=Hn(e,this.array)),e}setZ(t,e){return this.normalized&&(e=ve(e,this.array)),this.array[t*this.itemSize+2]=e,this}getW(t){let e=this.array[t*this.itemSize+3];return this.normalized&&(e=Hn(e,this.array)),e}setW(t,e){return this.normalized&&(e=ve(e,this.array)),this.array[t*this.itemSize+3]=e,this}setXY(t,e,n){return t*=this.itemSize,this.normalized&&(e=ve(e,this.array),n=ve(n,this.array)),this.array[t+0]=e,this.array[t+1]=n,this}setXYZ(t,e,n,i){return t*=this.itemSize,this.normalized&&(e=ve(e,this.array),n=ve(n,this.array),i=ve(i,this.array)),this.array[t+0]=e,this.array[t+1]=n,this.array[t+2]=i,this}setXYZW(t,e,n,i,s){return t*=this.itemSize,this.normalized&&(e=ve(e,this.array),n=ve(n,this.array),i=ve(i,this.array),s=ve(s,this.array)),this.array[t+0]=e,this.array[t+1]=n,this.array[t+2]=i,this.array[t+3]=s,this}onUpload(t){return this.onUploadCallback=t,this}clone(){return new this.constructor(this.array,this.itemSize).copy(this)}toJSON(){const t={itemSize:this.itemSize,type:this.array.constructor.name,array:Array.from(this.array),normalized:this.normalized};return this.name!==""&&(t.name=this.name),this.usage!==Qr&&(t.usage=this.usage),t}}class Qv extends je{constructor(t,e,n){super(new Int8Array(t),e,n)}}class jv extends je{constructor(t,e,n){super(new Uint8Array(t),e,n)}}class ty extends je{constructor(t,e,n){super(new Uint8ClampedArray(t),e,n)}}class ey extends je{constructor(t,e,n){super(new Int16Array(t),e,n)}}class vf extends je{constructor(t,e,n){super(new Uint16Array(t),e,n)}}class ny extends je{constructor(t,e,n){super(new Int32Array(t),e,n)}}class yf extends je{constructor(t,e,n){super(new Uint32Array(t),e,n)}}class iy extends je{constructor(t,e,n){super(new Uint16Array(t),e,n),this.isFloat16BufferAttribute=!0}getX(t){let e=sa(this.array[t*this.itemSize]);return this.normalized&&(e=Hn(e,this.array)),e}setX(t,e){return this.normalized&&(e=ve(e,this.array)),this.array[t*this.itemSize]=Kn(e),this}getY(t){let e=sa(this.array[t*this.itemSize+1]);return this.normalized&&(e=Hn(e,this.array)),e}setY(t,e){return this.normalized&&(e=ve(e,this.array)),this.array[t*this.itemSize+1]=Kn(e),this}getZ(t){let e=sa(this.array[t*this.itemSize+2]);return this.normalized&&(e=Hn(e,this.array)),e}setZ(t,e){return this.normalized&&(e=ve(e,this.array)),this.array[t*this.itemSize+2]=Kn(e),this}getW(t){let e=sa(this.array[t*this.itemSize+3]);return this.normalized&&(e=Hn(e,this.array)),e}setW(t,e){return this.normalized&&(e=ve(e,this.array)),this.array[t*this.itemSize+3]=Kn(e),this}setXY(t,e,n){return t*=this.itemSize,this.normalized&&(e=ve(e,this.array),n=ve(n,this.array)),this.array[t+0]=Kn(e),this.array[t+1]=Kn(n),this}setXYZ(t,e,n,i){return t*=this.itemSize,this.normalized&&(e=ve(e,this.array),n=ve(n,this.array),i=ve(i,this.array)),this.array[t+0]=Kn(e),this.array[t+1]=Kn(n),this.array[t+2]=Kn(i),this}setXYZW(t,e,n,i,s){return t*=this.itemSize,this.normalized&&(e=ve(e,this.array),n=ve(n,this.array),i=ve(i,this.array),s=ve(s,this.array)),this.array[t+0]=Kn(e),this.array[t+1]=Kn(n),this.array[t+2]=Kn(i),this.array[t+3]=Kn(s),this}}class Ht extends je{constructor(t,e,n){super(new Float32Array(t),e,n)}}let sy=0;const hi=new ge,lh=new De,yr=new D,si=new Un,ra=new Un,wn=new D;class Se extends ki{constructor(){super(),this.isBufferGeometry=!0,Object.defineProperty(this,"id",{value:sy++}),this.uuid=ni(),this.name="",this.type="BufferGeometry",this.index=null,this.indirect=null,this.attributes={},this.morphAttributes={},this.morphTargetsRelative=!1,this.groups=[],this.boundingBox=null,this.boundingSphere=null,this.drawRange={start:0,count:1/0},this.userData={}}getIndex(){return this.index}setIndex(t){return Array.isArray(t)?this.index=new(sf(t)?yf:vf)(t,1):this.index=t,this}setIndirect(t){return this.indirect=t,this}getIndirect(){return this.indirect}getAttribute(t){return this.attributes[t]}setAttribute(t,e){return this.attributes[t]=e,this}deleteAttribute(t){return delete this.attributes[t],this}hasAttribute(t){return this.attributes[t]!==void 0}addGroup(t,e,n=0){this.groups.push({start:t,count:e,materialIndex:n})}clearGroups(){this.groups=[]}setDrawRange(t,e){this.drawRange.start=t,this.drawRange.count=e}applyMatrix4(t){const e=this.attributes.position;e!==void 0&&(e.applyMatrix4(t),e.needsUpdate=!0);const n=this.attributes.normal;if(n!==void 0){const s=new xi().getNormalMatrix(t);n.applyNormalMatrix(s),n.needsUpdate=!0}const i=this.attributes.tangent;return i!==void 0&&(i.transformDirection(t),i.needsUpdate=!0),this.boundingBox!==null&&this.computeBoundingBox(),this.boundingSphere!==null&&this.computeBoundingSphere(),this}applyQuaternion(t){return hi.makeRotationFromQuaternion(t),this.applyMatrix4(hi),this}rotateX(t){return hi.makeRotationX(t),this.applyMatrix4(hi),this}rotateY(t){return hi.makeRotationY(t),this.applyMatrix4(hi),this}rotateZ(t){return hi.makeRotationZ(t),this.applyMatrix4(hi),this}translate(t,e,n){return hi.makeTranslation(t,e,n),this.applyMatrix4(hi),this}scale(t,e,n){return hi.makeScale(t,e,n),this.applyMatrix4(hi),this}lookAt(t){return lh.lookAt(t),lh.updateMatrix(),this.applyMatrix4(lh.matrix),this}center(){return this.computeBoundingBox(),this.boundingBox.getCenter(yr).negate(),this.translate(yr.x,yr.y,yr.z),this}setFromPoints(t){const e=this.getAttribute("position");if(e===void 0){const n=[];for(let i=0,s=t.length;i<s;i++){const r=t[i];n.push(r.x,r.y,r.z||0)}this.setAttribute("position",new Ht(n,3))}else{const n=Math.min(t.length,e.count);for(let i=0;i<n;i++){const s=t[i];e.setXYZ(i,s.x,s.y,s.z||0)}t.length>e.count&&console.warn("THREE.BufferGeometry: Buffer size too small for points data. Use .dispose() and create a new geometry."),e.needsUpdate=!0}return this}computeBoundingBox(){this.boundingBox===null&&(this.boundingBox=new Un);const t=this.attributes.position,e=this.morphAttributes.position;if(t&&t.isGLBufferAttribute){console.error("THREE.BufferGeometry.computeBoundingBox(): GLBufferAttribute requires a manual bounding box.",this),this.boundingBox.set(new D(-1/0,-1/0,-1/0),new D(1/0,1/0,1/0));return}if(t!==void 0){if(this.boundingBox.setFromBufferAttribute(t),e)for(let n=0,i=e.length;n<i;n++){const s=e[n];si.setFromBufferAttribute(s),this.morphTargetsRelative?(wn.addVectors(this.boundingBox.min,si.min),this.boundingBox.expandByPoint(wn),wn.addVectors(this.boundingBox.max,si.max),this.boundingBox.expandByPoint(wn)):(this.boundingBox.expandByPoint(si.min),this.boundingBox.expandByPoint(si.max))}}else this.boundingBox.makeEmpty();(isNaN(this.boundingBox.min.x)||isNaN(this.boundingBox.min.y)||isNaN(this.boundingBox.min.z))&&console.error('THREE.BufferGeometry.computeBoundingBox(): Computed min/max have NaN values. The "position" attribute is likely to have NaN values.',this)}computeBoundingSphere(){this.boundingSphere===null&&(this.boundingSphere=new Rn);const t=this.attributes.position,e=this.morphAttributes.position;if(t&&t.isGLBufferAttribute){console.error("THREE.BufferGeometry.computeBoundingSphere(): GLBufferAttribute requires a manual bounding sphere.",this),this.boundingSphere.set(new D,1/0);return}if(t){const n=this.boundingSphere.center;if(si.setFromBufferAttribute(t),e)for(let s=0,r=e.length;s<r;s++){const a=e[s];ra.setFromBufferAttribute(a),this.morphTargetsRelative?(wn.addVectors(si.min,ra.min),si.expandByPoint(wn),wn.addVectors(si.max,ra.max),si.expandByPoint(wn)):(si.expandByPoint(ra.min),si.expandByPoint(ra.max))}si.getCenter(n);let i=0;for(let s=0,r=t.count;s<r;s++)wn.fromBufferAttribute(t,s),i=Math.max(i,n.distanceToSquared(wn));if(e)for(let s=0,r=e.length;s<r;s++){const a=e[s],l=this.morphTargetsRelative;for(let c=0,d=a.count;c<d;c++)wn.fromBufferAttribute(a,c),l&&(yr.fromBufferAttribute(t,c),wn.add(yr)),i=Math.max(i,n.distanceToSquared(wn))}this.boundingSphere.radius=Math.sqrt(i),isNaN(this.boundingSphere.radius)&&console.error('THREE.BufferGeometry.computeBoundingSphere(): Computed radius is NaN. The "position" attribute is likely to have NaN values.',this)}}computeTangents(){const t=this.index,e=this.attributes;if(t===null||e.position===void 0||e.normal===void 0||e.uv===void 0){console.error("THREE.BufferGeometry: .computeTangents() failed. Missing required attributes (index, position, normal or uv)");return}const n=e.position,i=e.normal,s=e.uv;this.hasAttribute("tangent")===!1&&this.setAttribute("tangent",new je(new Float32Array(4*n.count),4));const r=this.getAttribute("tangent"),a=[],l=[];for(let at=0;at<n.count;at++)a[at]=new D,l[at]=new D;const c=new D,d=new D,p=new D,m=new At,g=new At,_=new At,y=new D,E=new D;function A(at,Mt,Rt){c.fromBufferAttribute(n,at),d.fromBufferAttribute(n,Mt),p.fromBufferAttribute(n,Rt),m.fromBufferAttribute(s,at),g.fromBufferAttribute(s,Mt),_.fromBufferAttribute(s,Rt),d.sub(c),p.sub(c),g.sub(m),_.sub(m);const Qt=1/(g.x*_.y-_.x*g.y);isFinite(Qt)&&(y.copy(d).multiplyScalar(_.y).addScaledVector(p,-g.y).multiplyScalar(Qt),E.copy(p).multiplyScalar(g.x).addScaledVector(d,-_.x).multiplyScalar(Qt),a[at].add(y),a[Mt].add(y),a[Rt].add(y),l[at].add(E),l[Mt].add(E),l[Rt].add(E))}let U=this.groups;U.length===0&&(U=[{start:0,count:t.count}]);for(let at=0,Mt=U.length;at<Mt;++at){const Rt=U[at],Qt=Rt.start,ye=Rt.count;for(let we=Qt,We=Qt+ye;we<We;we+=3)A(t.getX(we+0),t.getX(we+1),t.getX(we+2))}const P=new D,F=new D,$=new D,st=new D;function ut(at){$.fromBufferAttribute(i,at),st.copy($);const Mt=a[at];P.copy(Mt),P.sub($.multiplyScalar($.dot(Mt))).normalize(),F.crossVectors(st,Mt);const Qt=F.dot(l[at])<0?-1:1;r.setXYZW(at,P.x,P.y,P.z,Qt)}for(let at=0,Mt=U.length;at<Mt;++at){const Rt=U[at],Qt=Rt.start,ye=Rt.count;for(let we=Qt,We=Qt+ye;we<We;we+=3)ut(t.getX(we+0)),ut(t.getX(we+1)),ut(t.getX(we+2))}}computeVertexNormals(){const t=this.index,e=this.getAttribute("position");if(e!==void 0){let n=this.getAttribute("normal");if(n===void 0)n=new je(new Float32Array(e.count*3),3),this.setAttribute("normal",n);else for(let m=0,g=n.count;m<g;m++)n.setXYZ(m,0,0,0);const i=new D,s=new D,r=new D,a=new D,l=new D,c=new D,d=new D,p=new D;if(t)for(let m=0,g=t.count;m<g;m+=3){const _=t.getX(m+0),y=t.getX(m+1),E=t.getX(m+2);i.fromBufferAttribute(e,_),s.fromBufferAttribute(e,y),r.fromBufferAttribute(e,E),d.subVectors(r,s),p.subVectors(i,s),d.cross(p),a.fromBufferAttribute(n,_),l.fromBufferAttribute(n,y),c.fromBufferAttribute(n,E),a.add(d),l.add(d),c.add(d),n.setXYZ(_,a.x,a.y,a.z),n.setXYZ(y,l.x,l.y,l.z),n.setXYZ(E,c.x,c.y,c.z)}else for(let m=0,g=e.count;m<g;m+=3)i.fromBufferAttribute(e,m+0),s.fromBufferAttribute(e,m+1),r.fromBufferAttribute(e,m+2),d.subVectors(r,s),p.subVectors(i,s),d.cross(p),n.setXYZ(m+0,d.x,d.y,d.z),n.setXYZ(m+1,d.x,d.y,d.z),n.setXYZ(m+2,d.x,d.y,d.z);this.normalizeNormals(),n.needsUpdate=!0}}normalizeNormals(){const t=this.attributes.normal;for(let e=0,n=t.count;e<n;e++)wn.fromBufferAttribute(t,e),wn.normalize(),t.setXYZ(e,wn.x,wn.y,wn.z)}toNonIndexed(){function t(a,l){const c=a.array,d=a.itemSize,p=a.normalized,m=new c.constructor(l.length*d);let g=0,_=0;for(let y=0,E=l.length;y<E;y++){a.isInterleavedBufferAttribute?g=l[y]*a.data.stride+a.offset:g=l[y]*d;for(let A=0;A<d;A++)m[_++]=c[g++]}return new je(m,d,p)}if(this.index===null)return console.warn("THREE.BufferGeometry.toNonIndexed(): BufferGeometry is already non-indexed."),this;const e=new Se,n=this.index.array,i=this.attributes;for(const a in i){const l=i[a],c=t(l,n);e.setAttribute(a,c)}const s=this.morphAttributes;for(const a in s){const l=[],c=s[a];for(let d=0,p=c.length;d<p;d++){const m=c[d],g=t(m,n);l.push(g)}e.morphAttributes[a]=l}e.morphTargetsRelative=this.morphTargetsRelative;const r=this.groups;for(let a=0,l=r.length;a<l;a++){const c=r[a];e.addGroup(c.start,c.count,c.materialIndex)}return e}toJSON(){const t={metadata:{version:4.7,type:"BufferGeometry",generator:"BufferGeometry.toJSON"}};if(t.uuid=this.uuid,t.type=this.type,this.name!==""&&(t.name=this.name),Object.keys(this.userData).length>0&&(t.userData=this.userData),this.parameters!==void 0){const l=this.parameters;for(const c in l)l[c]!==void 0&&(t[c]=l[c]);return t}t.data={attributes:{}};const e=this.index;e!==null&&(t.data.index={type:e.array.constructor.name,array:Array.prototype.slice.call(e.array)});const n=this.attributes;for(const l in n){const c=n[l];t.data.attributes[l]=c.toJSON(t.data)}const i={};let s=!1;for(const l in this.morphAttributes){const c=this.morphAttributes[l],d=[];for(let p=0,m=c.length;p<m;p++){const g=c[p];d.push(g.toJSON(t.data))}d.length>0&&(i[l]=d,s=!0)}s&&(t.data.morphAttributes=i,t.data.morphTargetsRelative=this.morphTargetsRelative);const r=this.groups;r.length>0&&(t.data.groups=JSON.parse(JSON.stringify(r)));const a=this.boundingSphere;return a!==null&&(t.data.boundingSphere=a.toJSON()),t}clone(){return new this.constructor().copy(this)}copy(t){this.index=null,this.attributes={},this.morphAttributes={},this.groups=[],this.boundingBox=null,this.boundingSphere=null;const e={};this.name=t.name;const n=t.index;n!==null&&this.setIndex(n.clone());const i=t.attributes;for(const c in i){const d=i[c];this.setAttribute(c,d.clone(e))}const s=t.morphAttributes;for(const c in s){const d=[],p=s[c];for(let m=0,g=p.length;m<g;m++)d.push(p[m].clone(e));this.morphAttributes[c]=d}this.morphTargetsRelative=t.morphTargetsRelative;const r=t.groups;for(let c=0,d=r.length;c<d;c++){const p=r[c];this.addGroup(p.start,p.count,p.materialIndex)}const a=t.boundingBox;a!==null&&(this.boundingBox=a.clone());const l=t.boundingSphere;return l!==null&&(this.boundingSphere=l.clone()),this.drawRange.start=t.drawRange.start,this.drawRange.count=t.drawRange.count,this.userData=t.userData,this}dispose(){this.dispatchEvent({type:"dispose"})}}const Mf=new ge,Is=new pr,yo=new Rn,Sf=new D,Mo=new D,So=new D,bo=new D,ch=new D,To=new D,bf=new D,Eo=new D;class ui extends De{constructor(t=new Se,e=new Rs){super(),this.isMesh=!0,this.type="Mesh",this.geometry=t,this.material=e,this.morphTargetDictionary=void 0,this.morphTargetInfluences=void 0,this.count=1,this.updateMorphTargets()}copy(t,e){return super.copy(t,e),t.morphTargetInfluences!==void 0&&(this.morphTargetInfluences=t.morphTargetInfluences.slice()),t.morphTargetDictionary!==void 0&&(this.morphTargetDictionary=Object.assign({},t.morphTargetDictionary)),this.material=Array.isArray(t.material)?t.material.slice():t.material,this.geometry=t.geometry,this}updateMorphTargets(){const e=this.geometry.morphAttributes,n=Object.keys(e);if(n.length>0){const i=e[n[0]];if(i!==void 0){this.morphTargetInfluences=[],this.morphTargetDictionary={};for(let s=0,r=i.length;s<r;s++){const a=i[s].name||String(s);this.morphTargetInfluences.push(0),this.morphTargetDictionary[a]=s}}}}getVertexPosition(t,e){const n=this.geometry,i=n.attributes.position,s=n.morphAttributes.position,r=n.morphTargetsRelative;e.fromBufferAttribute(i,t);const a=this.morphTargetInfluences;if(s&&a){To.set(0,0,0);for(let l=0,c=s.length;l<c;l++){const d=a[l],p=s[l];d!==0&&(ch.fromBufferAttribute(p,t),r?To.addScaledVector(ch,d):To.addScaledVector(ch.sub(e),d))}e.add(To)}return e}raycast(t,e){const n=this.geometry,i=this.material,s=this.matrixWorld;i!==void 0&&(n.boundingSphere===null&&n.computeBoundingSphere(),yo.copy(n.boundingSphere),yo.applyMatrix4(s),Is.copy(t.ray).recast(t.near),!(yo.containsPoint(Is.origin)===!1&&(Is.intersectSphere(yo,Sf)===null||Is.origin.distanceToSquared(Sf)>(t.far-t.near)**2))&&(Mf.copy(s).invert(),Is.copy(t.ray).applyMatrix4(Mf),!(n.boundingBox!==null&&Is.intersectsBox(n.boundingBox)===!1)&&this._computeIntersections(t,e,Is)))}_computeIntersections(t,e,n){let i;const s=this.geometry,r=this.material,a=s.index,l=s.attributes.position,c=s.attributes.uv,d=s.attributes.uv1,p=s.attributes.normal,m=s.groups,g=s.drawRange;if(a!==null)if(Array.isArray(r))for(let _=0,y=m.length;_<y;_++){const E=m[_],A=r[E.materialIndex],U=Math.max(E.start,g.start),P=Math.min(a.count,Math.min(E.start+E.count,g.start+g.count));for(let F=U,$=P;F<$;F+=3){const st=a.getX(F),ut=a.getX(F+1),at=a.getX(F+2);i=Ao(this,A,t,n,c,d,p,st,ut,at),i&&(i.faceIndex=Math.floor(F/3),i.face.materialIndex=E.materialIndex,e.push(i))}}else{const _=Math.max(0,g.start),y=Math.min(a.count,g.start+g.count);for(let E=_,A=y;E<A;E+=3){const U=a.getX(E),P=a.getX(E+1),F=a.getX(E+2);i=Ao(this,r,t,n,c,d,p,U,P,F),i&&(i.faceIndex=Math.floor(E/3),e.push(i))}}else if(l!==void 0)if(Array.isArray(r))for(let _=0,y=m.length;_<y;_++){const E=m[_],A=r[E.materialIndex],U=Math.max(E.start,g.start),P=Math.min(l.count,Math.min(E.start+E.count,g.start+g.count));for(let F=U,$=P;F<$;F+=3){const st=F,ut=F+1,at=F+2;i=Ao(this,A,t,n,c,d,p,st,ut,at),i&&(i.faceIndex=Math.floor(F/3),i.face.materialIndex=E.materialIndex,e.push(i))}}else{const _=Math.max(0,g.start),y=Math.min(l.count,g.start+g.count);for(let E=_,A=y;E<A;E+=3){const U=E,P=E+1,F=E+2;i=Ao(this,r,t,n,c,d,p,U,P,F),i&&(i.faceIndex=Math.floor(E/3),e.push(i))}}}}function ry(u,t,e,n,i,s,r,a){let l;if(t.side===V?l=n.intersectTriangle(r,s,i,!0,a):l=n.intersectTriangle(i,s,r,t.side===k,a),l===null)return null;Eo.copy(a),Eo.applyMatrix4(u.matrixWorld);const c=e.ray.origin.distanceTo(Eo);return c<e.near||c>e.far?null:{distance:c,point:Eo.clone(),object:u}}function Ao(u,t,e,n,i,s,r,a,l,c){u.getVertexPosition(a,Mo),u.getVertexPosition(l,So),u.getVertexPosition(c,bo);const d=ry(u,t,e,n,Mo,So,bo,bf);if(d){const p=new D;Jn.getBarycoord(bf,Mo,So,bo,p),i&&(d.uv=Jn.getInterpolatedAttribute(i,a,l,c,p,new At)),s&&(d.uv1=Jn.getInterpolatedAttribute(s,a,l,c,p,new At)),r&&(d.normal=Jn.getInterpolatedAttribute(r,a,l,c,p,new D),d.normal.dot(n.direction)>0&&d.normal.multiplyScalar(-1));const m={a,b:l,c,normal:new D,materialIndex:0};Jn.getNormal(Mo,So,bo,m.normal),d.face=m,d.barycoord=p}return d}class aa extends Se{constructor(t=1,e=1,n=1,i=1,s=1,r=1){super(),this.type="BoxGeometry",this.parameters={width:t,height:e,depth:n,widthSegments:i,heightSegments:s,depthSegments:r};const a=this;i=Math.floor(i),s=Math.floor(s),r=Math.floor(r);const l=[],c=[],d=[],p=[];let m=0,g=0;_("z","y","x",-1,-1,n,e,t,r,s,0),_("z","y","x",1,-1,n,e,-t,r,s,1),_("x","z","y",1,1,t,n,e,i,r,2),_("x","z","y",1,-1,t,n,-e,i,r,3),_("x","y","z",1,-1,t,e,n,i,s,4),_("x","y","z",-1,-1,t,e,-n,i,s,5),this.setIndex(l),this.setAttribute("position",new Ht(c,3)),this.setAttribute("normal",new Ht(d,3)),this.setAttribute("uv",new Ht(p,2));function _(y,E,A,U,P,F,$,st,ut,at,Mt){const Rt=F/ut,Qt=$/at,ye=F/2,we=$/2,We=st/2,Ge=ut+1,Sn=at+1;let In=0,Ei=0;const on=new D;for(let gn=0;gn<Sn;gn++){const ln=gn*Qt-we;for(let Ai=0;Ai<Ge;Ai++){const fi=Ai*Rt-ye;on[y]=fi*U,on[E]=ln*P,on[A]=We,c.push(on.x,on.y,on.z),on[y]=0,on[E]=0,on[A]=st>0?1:-1,d.push(on.x,on.y,on.z),p.push(Ai/ut),p.push(1-gn/at),In+=1}}for(let gn=0;gn<at;gn++)for(let ln=0;ln<ut;ln++){const Ai=m+ln+Ge*gn,fi=m+ln+Ge*(gn+1),Ur=m+(ln+1)+Ge*(gn+1),La=m+(ln+1)+Ge*gn;l.push(Ai,fi,La),l.push(fi,Ur,La),Ei+=6}a.addGroup(g,Ei,Mt),g+=Ei,m+=In}}copy(t){return super.copy(t),this.parameters=Object.assign({},t.parameters),this}static fromJSON(t){return new aa(t.width,t.height,t.depth,t.widthSegments,t.heightSegments,t.depthSegments)}}function oa(u){const t={};for(const e in u){t[e]={};for(const n in u[e]){const i=u[e][n];i&&(i.isColor||i.isMatrix3||i.isMatrix4||i.isVector2||i.isVector3||i.isVector4||i.isTexture||i.isQuaternion)?i.isRenderTargetTexture?(console.warn("UniformsUtils: Textures of render targets cannot be cloned via cloneUniforms() or mergeUniforms()."),t[e][n]=null):t[e][n]=i.clone():Array.isArray(i)?t[e][n]=i.slice():t[e][n]=i}}return t}function Tf(u){const t={};for(let e=0;e<u.length;e++){const n=oa(u[e]);for(const i in n)t[i]=n[i]}return t}function ay(u){const t=[];for(let e=0;e<u.length;e++)t.push(u[e].clone());return t}function oy(u){const t=u.getRenderTarget();return t===null?u.outputColorSpace:t.isXRRenderTarget===!0?t.texture.colorSpace:$n.workingColorSpace}const ly={clone:oa,merge:Tf};var cy=`void main() {
	gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
}`,hy=`void main() {
	gl_FragColor = vec4( 1.0, 0.0, 0.0, 1.0 );
}`;class wo extends Fn{constructor(t){super(),this.isShaderMaterial=!0,this.type="ShaderMaterial",this.defines={},this.uniforms={},this.uniformsGroups=[],this.vertexShader=cy,this.fragmentShader=hy,this.linewidth=1,this.wireframe=!1,this.wireframeLinewidth=1,this.fog=!1,this.lights=!1,this.clipping=!1,this.forceSinglePass=!0,this.extensions={clipCullDistance:!1,multiDraw:!1},this.defaultAttributeValues={color:[1,1,1],uv:[0,0],uv1:[0,0]},this.index0AttributeName=void 0,this.uniformsNeedUpdate=!1,this.glslVersion=null,t!==void 0&&this.setValues(t)}copy(t){return super.copy(t),this.fragmentShader=t.fragmentShader,this.vertexShader=t.vertexShader,this.uniforms=oa(t.uniforms),this.uniformsGroups=ay(t.uniformsGroups),this.defines=Object.assign({},t.defines),this.wireframe=t.wireframe,this.wireframeLinewidth=t.wireframeLinewidth,this.fog=t.fog,this.lights=t.lights,this.clipping=t.clipping,this.extensions=Object.assign({},t.extensions),this.glslVersion=t.glslVersion,this}toJSON(t){const e=super.toJSON(t);e.glslVersion=this.glslVersion,e.uniforms={};for(const i in this.uniforms){const r=this.uniforms[i].value;r&&r.isTexture?e.uniforms[i]={type:"t",value:r.toJSON(t).uuid}:r&&r.isColor?e.uniforms[i]={type:"c",value:r.getHex()}:r&&r.isVector2?e.uniforms[i]={type:"v2",value:r.toArray()}:r&&r.isVector3?e.uniforms[i]={type:"v3",value:r.toArray()}:r&&r.isVector4?e.uniforms[i]={type:"v4",value:r.toArray()}:r&&r.isMatrix3?e.uniforms[i]={type:"m3",value:r.toArray()}:r&&r.isMatrix4?e.uniforms[i]={type:"m4",value:r.toArray()}:e.uniforms[i]={value:r}}Object.keys(this.defines).length>0&&(e.defines=this.defines),e.vertexShader=this.vertexShader,e.fragmentShader=this.fragmentShader,e.lights=this.lights,e.clipping=this.clipping;const n={};for(const i in this.extensions)this.extensions[i]===!0&&(n[i]=!0);return Object.keys(n).length>0&&(e.extensions=n),e}}class Co extends De{constructor(){super(),this.isCamera=!0,this.type="Camera",this.matrixWorldInverse=new ge,this.projectionMatrix=new ge,this.projectionMatrixInverse=new ge,this.coordinateSystem=_i,this._reversedDepth=!1}get reversedDepth(){return this._reversedDepth}copy(t,e){return super.copy(t,e),this.matrixWorldInverse.copy(t.matrixWorldInverse),this.projectionMatrix.copy(t.projectionMatrix),this.projectionMatrixInverse.copy(t.projectionMatrixInverse),this.coordinateSystem=t.coordinateSystem,this}getWorldDirection(t){return super.getWorldDirection(t).negate()}updateMatrixWorld(t){super.updateMatrixWorld(t),this.matrixWorldInverse.copy(this.matrixWorld).invert()}updateWorldMatrix(t,e){super.updateWorldMatrix(t,e),this.matrixWorldInverse.copy(this.matrixWorld).invert()}clone(){return new this.constructor().copy(this)}}const os=new D,Ef=new At,Af=new At;class ri extends Co{constructor(t=50,e=1,n=.1,i=2e3){super(),this.isPerspectiveCamera=!0,this.type="PerspectiveCamera",this.fov=t,this.zoom=1,this.near=n,this.far=i,this.focus=10,this.aspect=e,this.view=null,this.filmGauge=35,this.filmOffset=0,this.updateProjectionMatrix()}copy(t,e){return super.copy(t,e),this.fov=t.fov,this.zoom=t.zoom,this.near=t.near,this.far=t.far,this.focus=t.focus,this.aspect=t.aspect,this.view=t.view===null?null:Object.assign({},t.view),this.filmGauge=t.filmGauge,this.filmOffset=t.filmOffset,this}setFocalLength(t){const e=.5*this.getFilmHeight()/t;this.fov=or*2*Math.atan(e),this.updateProjectionMatrix()}getFocalLength(){const t=Math.tan(As*.5*this.fov);return .5*this.getFilmHeight()/t}getEffectiveFOV(){return or*2*Math.atan(Math.tan(As*.5*this.fov)/this.zoom)}getFilmWidth(){return this.filmGauge*Math.min(this.aspect,1)}getFilmHeight(){return this.filmGauge/Math.max(this.aspect,1)}getViewBounds(t,e,n){os.set(-1,-1,.5).applyMatrix4(this.projectionMatrixInverse),e.set(os.x,os.y).multiplyScalar(-t/os.z),os.set(1,1,.5).applyMatrix4(this.projectionMatrixInverse),n.set(os.x,os.y).multiplyScalar(-t/os.z)}getViewSize(t,e){return this.getViewBounds(t,Ef,Af),e.subVectors(Af,Ef)}setViewOffset(t,e,n,i,s,r){this.aspect=t/e,this.view===null&&(this.view={enabled:!0,fullWidth:1,fullHeight:1,offsetX:0,offsetY:0,width:1,height:1}),this.view.enabled=!0,this.view.fullWidth=t,this.view.fullHeight=e,this.view.offsetX=n,this.view.offsetY=i,this.view.width=s,this.view.height=r,this.updateProjectionMatrix()}clearViewOffset(){this.view!==null&&(this.view.enabled=!1),this.updateProjectionMatrix()}updateProjectionMatrix(){const t=this.near;let e=t*Math.tan(As*.5*this.fov)/this.zoom,n=2*e,i=this.aspect*n,s=-.5*i;const r=this.view;if(this.view!==null&&this.view.enabled){const l=r.fullWidth,c=r.fullHeight;s+=r.offsetX*i/l,e-=r.offsetY*n/c,i*=r.width/l,n*=r.height/c}const a=this.filmOffset;a!==0&&(s+=t*a/this.getFilmWidth()),this.projectionMatrix.makePerspective(s,s+i,e,e-n,t,this.far,this.coordinateSystem,this.reversedDepth),this.projectionMatrixInverse.copy(this.projectionMatrix).invert()}toJSON(t){const e=super.toJSON(t);return e.object.fov=this.fov,e.object.zoom=this.zoom,e.object.near=this.near,e.object.far=this.far,e.object.focus=this.focus,e.object.aspect=this.aspect,this.view!==null&&(e.object.view=Object.assign({},this.view)),e.object.filmGauge=this.filmGauge,e.object.filmOffset=this.filmOffset,e}}const Mr=-90,Sr=1;class wf extends De{constructor(t,e,n){super(),this.type="CubeCamera",this.renderTarget=n,this.coordinateSystem=null,this.activeMipmapLevel=0;const i=new ri(Mr,Sr,t,e);i.layers=this.layers,this.add(i);const s=new ri(Mr,Sr,t,e);s.layers=this.layers,this.add(s);const r=new ri(Mr,Sr,t,e);r.layers=this.layers,this.add(r);const a=new ri(Mr,Sr,t,e);a.layers=this.layers,this.add(a);const l=new ri(Mr,Sr,t,e);l.layers=this.layers,this.add(l);const c=new ri(Mr,Sr,t,e);c.layers=this.layers,this.add(c)}updateCoordinateSystem(){const t=this.coordinateSystem,e=this.children.concat(),[n,i,s,r,a,l]=e;for(const c of e)this.remove(c);if(t===_i)n.up.set(0,1,0),n.lookAt(1,0,0),i.up.set(0,1,0),i.lookAt(-1,0,0),s.up.set(0,0,-1),s.lookAt(0,1,0),r.up.set(0,0,1),r.lookAt(0,-1,0),a.up.set(0,1,0),a.lookAt(0,0,1),l.up.set(0,1,0),l.lookAt(0,0,-1);else if(t===ar)n.up.set(0,-1,0),n.lookAt(-1,0,0),i.up.set(0,-1,0),i.lookAt(1,0,0),s.up.set(0,0,1),s.lookAt(0,1,0),r.up.set(0,0,-1),r.lookAt(0,-1,0),a.up.set(0,-1,0),a.lookAt(0,0,1),l.up.set(0,-1,0),l.lookAt(0,0,-1);else throw new Error("THREE.CubeCamera.updateCoordinateSystem(): Invalid coordinate system: "+t);for(const c of e)this.add(c),c.updateMatrixWorld()}update(t,e){this.parent===null&&this.updateMatrixWorld();const{renderTarget:n,activeMipmapLevel:i}=this;this.coordinateSystem!==t.coordinateSystem&&(this.coordinateSystem=t.coordinateSystem,this.updateCoordinateSystem());const[s,r,a,l,c,d]=this.children,p=t.getRenderTarget(),m=t.getActiveCubeFace(),g=t.getActiveMipmapLevel(),_=t.xr.enabled;t.xr.enabled=!1;const y=n.texture.generateMipmaps;n.texture.generateMipmaps=!1,t.setRenderTarget(n,0,i),t.render(e,s),t.setRenderTarget(n,1,i),t.render(e,r),t.setRenderTarget(n,2,i),t.render(e,a),t.setRenderTarget(n,3,i),t.render(e,l),t.setRenderTarget(n,4,i),t.render(e,c),n.texture.generateMipmaps=y,t.setRenderTarget(n,5,i),t.render(e,d),t.setRenderTarget(p,m,g),t.xr.enabled=_,n.texture.needsPMREMUpdate=!0}}class Ro extends dn{constructor(t=[],e=ht,n,i,s,r,a,l,c,d){super(t,e,n,i,s,r,a,l,c,d),this.isCubeTexture=!0,this.flipY=!1}get images(){return this.image}set images(t){this.image=t}}class uy extends co{constructor(t=1,e={}){super(t,t,e),this.isWebGLCubeRenderTarget=!0;const n={width:t,height:t,depth:1},i=[n,n,n,n,n,n];this.texture=new Ro(i),this._setTextureOptions(e),this.texture.isRenderTargetTexture=!0}fromEquirectangularTexture(t,e){this.texture.type=e.type,this.texture.colorSpace=e.colorSpace,this.texture.generateMipmaps=e.generateMipmaps,this.texture.minFilter=e.minFilter,this.texture.magFilter=e.magFilter;const n={uniforms:{tEquirect:{value:null}},vertexShader:`

				varying vec3 vWorldDirection;

				vec3 transformDirection( in vec3 dir, in mat4 matrix ) {

					return normalize( ( matrix * vec4( dir, 0.0 ) ).xyz );

				}

				void main() {

					vWorldDirection = transformDirection( position, modelMatrix );

					#include <begin_vertex>
					#include <project_vertex>

				}
			`,fragmentShader:`

				uniform sampler2D tEquirect;

				varying vec3 vWorldDirection;

				#include <common>

				void main() {

					vec3 direction = normalize( vWorldDirection );

					vec2 sampleUV = equirectUv( direction );

					gl_FragColor = texture2D( tEquirect, sampleUV );

				}
			`},i=new aa(5,5,5),s=new wo({name:"CubemapFromEquirect",uniforms:oa(n.uniforms),vertexShader:n.vertexShader,fragmentShader:n.fragmentShader,side:V,blending:lt});s.uniforms.tEquirect.value=e;const r=new ui(i,s),a=e.minFilter;return e.minFilter===Bt&&(e.minFilter=B),new wf(1,10,this).update(t,r),e.minFilter=a,r.geometry.dispose(),r.material.dispose(),this}clear(t,e=!0,n=!0,i=!0){const s=t.getRenderTarget();for(let r=0;r<6;r++)t.setRenderTarget(this,r),t.clear(e,n,i);t.setRenderTarget(s)}}class br extends De{constructor(){super(),this.isGroup=!0,this.type="Group"}}const dy={type:"move"};class fy{constructor(){this._targetRay=null,this._grip=null,this._hand=null}getHandSpace(){return this._hand===null&&(this._hand=new br,this._hand.matrixAutoUpdate=!1,this._hand.visible=!1,this._hand.joints={},this._hand.inputState={pinching:!1}),this._hand}getTargetRaySpace(){return this._targetRay===null&&(this._targetRay=new br,this._targetRay.matrixAutoUpdate=!1,this._targetRay.visible=!1,this._targetRay.hasLinearVelocity=!1,this._targetRay.linearVelocity=new D,this._targetRay.hasAngularVelocity=!1,this._targetRay.angularVelocity=new D),this._targetRay}getGripSpace(){return this._grip===null&&(this._grip=new br,this._grip.matrixAutoUpdate=!1,this._grip.visible=!1,this._grip.hasLinearVelocity=!1,this._grip.linearVelocity=new D,this._grip.hasAngularVelocity=!1,this._grip.angularVelocity=new D),this._grip}dispatchEvent(t){return this._targetRay!==null&&this._targetRay.dispatchEvent(t),this._grip!==null&&this._grip.dispatchEvent(t),this._hand!==null&&this._hand.dispatchEvent(t),this}connect(t){if(t&&t.hand){const e=this._hand;if(e)for(const n of t.hand.values())this._getHandJoint(e,n)}return this.dispatchEvent({type:"connected",data:t}),this}disconnect(t){return this.dispatchEvent({type:"disconnected",data:t}),this._targetRay!==null&&(this._targetRay.visible=!1),this._grip!==null&&(this._grip.visible=!1),this._hand!==null&&(this._hand.visible=!1),this}update(t,e,n){let i=null,s=null,r=null;const a=this._targetRay,l=this._grip,c=this._hand;if(t&&e.session.visibilityState!=="visible-blurred"){if(c&&t.hand){r=!0;for(const y of t.hand.values()){const E=e.getJointPose(y,n),A=this._getHandJoint(c,y);E!==null&&(A.matrix.fromArray(E.transform.matrix),A.matrix.decompose(A.position,A.rotation,A.scale),A.matrixWorldNeedsUpdate=!0,A.jointRadius=E.radius),A.visible=E!==null}const d=c.joints["index-finger-tip"],p=c.joints["thumb-tip"],m=d.position.distanceTo(p.position),g=.02,_=.005;c.inputState.pinching&&m>g+_?(c.inputState.pinching=!1,this.dispatchEvent({type:"pinchend",handedness:t.handedness,target:this})):!c.inputState.pinching&&m<=g-_&&(c.inputState.pinching=!0,this.dispatchEvent({type:"pinchstart",handedness:t.handedness,target:this}))}else l!==null&&t.gripSpace&&(s=e.getPose(t.gripSpace,n),s!==null&&(l.matrix.fromArray(s.transform.matrix),l.matrix.decompose(l.position,l.rotation,l.scale),l.matrixWorldNeedsUpdate=!0,s.linearVelocity?(l.hasLinearVelocity=!0,l.linearVelocity.copy(s.linearVelocity)):l.hasLinearVelocity=!1,s.angularVelocity?(l.hasAngularVelocity=!0,l.angularVelocity.copy(s.angularVelocity)):l.hasAngularVelocity=!1));a!==null&&(i=e.getPose(t.targetRaySpace,n),i===null&&s!==null&&(i=s),i!==null&&(a.matrix.fromArray(i.transform.matrix),a.matrix.decompose(a.position,a.rotation,a.scale),a.matrixWorldNeedsUpdate=!0,i.linearVelocity?(a.hasLinearVelocity=!0,a.linearVelocity.copy(i.linearVelocity)):a.hasLinearVelocity=!1,i.angularVelocity?(a.hasAngularVelocity=!0,a.angularVelocity.copy(i.angularVelocity)):a.hasAngularVelocity=!1,this.dispatchEvent(dy)))}return a!==null&&(a.visible=i!==null),l!==null&&(l.visible=s!==null),c!==null&&(c.visible=r!==null),this}_getHandJoint(t,e){if(t.joints[e.jointName]===void 0){const n=new br;n.matrixAutoUpdate=!1,n.visible=!1,t.joints[e.jointName]=n,t.add(n)}return t.joints[e.jointName]}}class Io{constructor(t,e=25e-5){this.isFogExp2=!0,this.name="",this.color=new fe(t),this.density=e}clone(){return new Io(this.color,this.density)}toJSON(){return{type:"FogExp2",name:this.name,color:this.color.getHex(),density:this.density}}}class Po{constructor(t,e=1,n=1e3){this.isFog=!0,this.name="",this.color=new fe(t),this.near=e,this.far=n}clone(){return new Po(this.color,this.near,this.far)}toJSON(){return{type:"Fog",name:this.name,color:this.color.getHex(),near:this.near,far:this.far}}}class Cf extends De{constructor(){super(),this.isScene=!0,this.type="Scene",this.background=null,this.environment=null,this.fog=null,this.backgroundBlurriness=0,this.backgroundIntensity=1,this.backgroundRotation=new Mi,this.environmentIntensity=1,this.environmentRotation=new Mi,this.overrideMaterial=null,typeof __THREE_DEVTOOLS__!="undefined"&&__THREE_DEVTOOLS__.dispatchEvent(new CustomEvent("observe",{detail:this}))}copy(t,e){return super.copy(t,e),t.background!==null&&(this.background=t.background.clone()),t.environment!==null&&(this.environment=t.environment.clone()),t.fog!==null&&(this.fog=t.fog.clone()),this.backgroundBlurriness=t.backgroundBlurriness,this.backgroundIntensity=t.backgroundIntensity,this.backgroundRotation.copy(t.backgroundRotation),this.environmentIntensity=t.environmentIntensity,this.environmentRotation.copy(t.environmentRotation),t.overrideMaterial!==null&&(this.overrideMaterial=t.overrideMaterial.clone()),this.matrixAutoUpdate=t.matrixAutoUpdate,this}toJSON(t){const e=super.toJSON(t);return this.fog!==null&&(e.object.fog=this.fog.toJSON()),this.backgroundBlurriness>0&&(e.object.backgroundBlurriness=this.backgroundBlurriness),this.backgroundIntensity!==1&&(e.object.backgroundIntensity=this.backgroundIntensity),e.object.backgroundRotation=this.backgroundRotation.toArray(),this.environmentIntensity!==1&&(e.object.environmentIntensity=this.environmentIntensity),e.object.environmentRotation=this.environmentRotation.toArray(),e}}class Lo{constructor(t,e){this.isInterleavedBuffer=!0,this.array=t,this.stride=e,this.count=t!==void 0?t.length/e:0,this.usage=Qr,this.updateRanges=[],this.version=0,this.uuid=ni()}onUploadCallback(){}set needsUpdate(t){t===!0&&this.version++}setUsage(t){return this.usage=t,this}addUpdateRange(t,e){this.updateRanges.push({start:t,count:e})}clearUpdateRanges(){this.updateRanges.length=0}copy(t){return this.array=new t.array.constructor(t.array),this.count=t.count,this.stride=t.stride,this.usage=t.usage,this}copyAt(t,e,n){t*=this.stride,n*=e.stride;for(let i=0,s=this.stride;i<s;i++)this.array[t+i]=e.array[n+i];return this}set(t,e=0){return this.array.set(t,e),this}clone(t){t.arrayBuffers===void 0&&(t.arrayBuffers={}),this.array.buffer._uuid===void 0&&(this.array.buffer._uuid=ni()),t.arrayBuffers[this.array.buffer._uuid]===void 0&&(t.arrayBuffers[this.array.buffer._uuid]=this.array.slice(0).buffer);const e=new this.array.constructor(t.arrayBuffers[this.array.buffer._uuid]),n=new this.constructor(e,this.stride);return n.setUsage(this.usage),n}onUpload(t){return this.onUploadCallback=t,this}toJSON(t){return t.arrayBuffers===void 0&&(t.arrayBuffers={}),this.array.buffer._uuid===void 0&&(this.array.buffer._uuid=ni()),t.arrayBuffers[this.array.buffer._uuid]===void 0&&(t.arrayBuffers[this.array.buffer._uuid]=Array.from(new Uint32Array(this.array.buffer))),{uuid:this.uuid,buffer:this.array.buffer._uuid,type:this.array.constructor.name,stride:this.stride}}}const Gn=new D;class Ps{constructor(t,e,n,i=!1){this.isInterleavedBufferAttribute=!0,this.name="",this.data=t,this.itemSize=e,this.offset=n,this.normalized=i}get count(){return this.data.count}get array(){return this.data.array}set needsUpdate(t){this.data.needsUpdate=t}applyMatrix4(t){for(let e=0,n=this.data.count;e<n;e++)Gn.fromBufferAttribute(this,e),Gn.applyMatrix4(t),this.setXYZ(e,Gn.x,Gn.y,Gn.z);return this}applyNormalMatrix(t){for(let e=0,n=this.count;e<n;e++)Gn.fromBufferAttribute(this,e),Gn.applyNormalMatrix(t),this.setXYZ(e,Gn.x,Gn.y,Gn.z);return this}transformDirection(t){for(let e=0,n=this.count;e<n;e++)Gn.fromBufferAttribute(this,e),Gn.transformDirection(t),this.setXYZ(e,Gn.x,Gn.y,Gn.z);return this}getComponent(t,e){let n=this.array[t*this.data.stride+this.offset+e];return this.normalized&&(n=Hn(n,this.array)),n}setComponent(t,e,n){return this.normalized&&(n=ve(n,this.array)),this.data.array[t*this.data.stride+this.offset+e]=n,this}setX(t,e){return this.normalized&&(e=ve(e,this.array)),this.data.array[t*this.data.stride+this.offset]=e,this}setY(t,e){return this.normalized&&(e=ve(e,this.array)),this.data.array[t*this.data.stride+this.offset+1]=e,this}setZ(t,e){return this.normalized&&(e=ve(e,this.array)),this.data.array[t*this.data.stride+this.offset+2]=e,this}setW(t,e){return this.normalized&&(e=ve(e,this.array)),this.data.array[t*this.data.stride+this.offset+3]=e,this}getX(t){let e=this.data.array[t*this.data.stride+this.offset];return this.normalized&&(e=Hn(e,this.array)),e}getY(t){let e=this.data.array[t*this.data.stride+this.offset+1];return this.normalized&&(e=Hn(e,this.array)),e}getZ(t){let e=this.data.array[t*this.data.stride+this.offset+2];return this.normalized&&(e=Hn(e,this.array)),e}getW(t){let e=this.data.array[t*this.data.stride+this.offset+3];return this.normalized&&(e=Hn(e,this.array)),e}setXY(t,e,n){return t=t*this.data.stride+this.offset,this.normalized&&(e=ve(e,this.array),n=ve(n,this.array)),this.data.array[t+0]=e,this.data.array[t+1]=n,this}setXYZ(t,e,n,i){return t=t*this.data.stride+this.offset,this.normalized&&(e=ve(e,this.array),n=ve(n,this.array),i=ve(i,this.array)),this.data.array[t+0]=e,this.data.array[t+1]=n,this.data.array[t+2]=i,this}setXYZW(t,e,n,i,s){return t=t*this.data.stride+this.offset,this.normalized&&(e=ve(e,this.array),n=ve(n,this.array),i=ve(i,this.array),s=ve(s,this.array)),this.data.array[t+0]=e,this.data.array[t+1]=n,this.data.array[t+2]=i,this.data.array[t+3]=s,this}clone(t){if(t===void 0){console.log("THREE.InterleavedBufferAttribute.clone(): Cloning an interleaved buffer attribute will de-interleave buffer data.");const e=[];for(let n=0;n<this.count;n++){const i=n*this.data.stride+this.offset;for(let s=0;s<this.itemSize;s++)e.push(this.data.array[i+s])}return new je(new this.array.constructor(e),this.itemSize,this.normalized)}else return t.interleavedBuffers===void 0&&(t.interleavedBuffers={}),t.interleavedBuffers[this.data.uuid]===void 0&&(t.interleavedBuffers[this.data.uuid]=this.data.clone(t)),new Ps(t.interleavedBuffers[this.data.uuid],this.itemSize,this.offset,this.normalized)}toJSON(t){if(t===void 0){console.log("THREE.InterleavedBufferAttribute.toJSON(): Serializing an interleaved buffer attribute will de-interleave buffer data.");const e=[];for(let n=0;n<this.count;n++){const i=n*this.data.stride+this.offset;for(let s=0;s<this.itemSize;s++)e.push(this.data.array[i+s])}return{itemSize:this.itemSize,type:this.array.constructor.name,array:e,normalized:this.normalized}}else return t.interleavedBuffers===void 0&&(t.interleavedBuffers={}),t.interleavedBuffers[this.data.uuid]===void 0&&(t.interleavedBuffers[this.data.uuid]=this.data.toJSON(t)),{isInterleavedBufferAttribute:!0,itemSize:this.itemSize,data:this.data.uuid,offset:this.offset,normalized:this.normalized}}}class hh extends Fn{constructor(t){super(),this.isSpriteMaterial=!0,this.type="SpriteMaterial",this.color=new fe(16777215),this.map=null,this.alphaMap=null,this.rotation=0,this.sizeAttenuation=!0,this.transparent=!0,this.fog=!0,this.setValues(t)}copy(t){return super.copy(t),this.color.copy(t.color),this.map=t.map,this.alphaMap=t.alphaMap,this.rotation=t.rotation,this.sizeAttenuation=t.sizeAttenuation,this.fog=t.fog,this}}let Tr;const la=new D,Er=new D,Ar=new D,wr=new At,ca=new At,Rf=new ge,Do=new D,ha=new D,Uo=new D,If=new At,uh=new At,Pf=new At;class Lf extends De{constructor(t=new hh){if(super(),this.isSprite=!0,this.type="Sprite",Tr===void 0){Tr=new Se;const e=new Float32Array([-.5,-.5,0,0,0,.5,-.5,0,1,0,.5,.5,0,1,1,-.5,.5,0,0,1]),n=new Lo(e,5);Tr.setIndex([0,1,2,0,2,3]),Tr.setAttribute("position",new Ps(n,3,0,!1)),Tr.setAttribute("uv",new Ps(n,2,3,!1))}this.geometry=Tr,this.material=t,this.center=new At(.5,.5),this.count=1}raycast(t,e){t.camera===null&&console.error('THREE.Sprite: "Raycaster.camera" needs to be set in order to raycast against sprites.'),Er.setFromMatrixScale(this.matrixWorld),Rf.copy(t.camera.matrixWorld),this.modelViewMatrix.multiplyMatrices(t.camera.matrixWorldInverse,this.matrixWorld),Ar.setFromMatrixPosition(this.modelViewMatrix),t.camera.isPerspectiveCamera&&this.material.sizeAttenuation===!1&&Er.multiplyScalar(-Ar.z);const n=this.material.rotation;let i,s;n!==0&&(s=Math.cos(n),i=Math.sin(n));const r=this.center;No(Do.set(-.5,-.5,0),Ar,r,Er,i,s),No(ha.set(.5,-.5,0),Ar,r,Er,i,s),No(Uo.set(.5,.5,0),Ar,r,Er,i,s),If.set(0,0),uh.set(1,0),Pf.set(1,1);let a=t.ray.intersectTriangle(Do,ha,Uo,!1,la);if(a===null&&(No(ha.set(-.5,.5,0),Ar,r,Er,i,s),uh.set(0,1),a=t.ray.intersectTriangle(Do,Uo,ha,!1,la),a===null))return;const l=t.ray.origin.distanceTo(la);l<t.near||l>t.far||e.push({distance:l,point:la.clone(),uv:Jn.getInterpolation(la,Do,ha,Uo,If,uh,Pf,new At),face:null,object:this})}copy(t,e){return super.copy(t,e),t.center!==void 0&&this.center.copy(t.center),this.material=t.material,this}}function No(u,t,e,n,i,s){wr.subVectors(u,e).addScalar(.5).multiply(n),i!==void 0?(ca.x=s*wr.x-i*wr.y,ca.y=i*wr.x+s*wr.y):ca.copy(wr),u.copy(t),u.x+=ca.x,u.y+=ca.y,u.applyMatrix4(Rf)}const Fo=new D,Df=new D;class Uf extends De{constructor(){super(),this.isLOD=!0,this._currentLevel=0,this.type="LOD",Object.defineProperties(this,{levels:{enumerable:!0,value:[]}}),this.autoUpdate=!0}copy(t){super.copy(t,!1);const e=t.levels;for(let n=0,i=e.length;n<i;n++){const s=e[n];this.addLevel(s.object.clone(),s.distance,s.hysteresis)}return this.autoUpdate=t.autoUpdate,this}addLevel(t,e=0,n=0){e=Math.abs(e);const i=this.levels;let s;for(s=0;s<i.length&&!(e<i[s].distance);s++);return i.splice(s,0,{distance:e,hysteresis:n,object:t}),this.add(t),this}removeLevel(t){const e=this.levels;for(let n=0;n<e.length;n++)if(e[n].distance===t){const i=e.splice(n,1);return this.remove(i[0].object),!0}return!1}getCurrentLevel(){return this._currentLevel}getObjectForDistance(t){const e=this.levels;if(e.length>0){let n,i;for(n=1,i=e.length;n<i;n++){let s=e[n].distance;if(e[n].object.visible&&(s-=s*e[n].hysteresis),t<s)break}return e[n-1].object}return null}raycast(t,e){if(this.levels.length>0){Fo.setFromMatrixPosition(this.matrixWorld);const i=t.ray.origin.distanceTo(Fo);this.getObjectForDistance(i).raycast(t,e)}}update(t){const e=this.levels;if(e.length>1){Fo.setFromMatrixPosition(t.matrixWorld),Df.setFromMatrixPosition(this.matrixWorld);const n=Fo.distanceTo(Df)/t.zoom;e[0].object.visible=!0;let i,s;for(i=1,s=e.length;i<s;i++){let r=e[i].distance;if(e[i].object.visible&&(r-=r*e[i].hysteresis),n>=r)e[i-1].object.visible=!1,e[i].object.visible=!0;else break}for(this._currentLevel=i-1;i<s;i++)e[i].object.visible=!1}}toJSON(t){const e=super.toJSON(t);this.autoUpdate===!1&&(e.object.autoUpdate=!1),e.object.levels=[];const n=this.levels;for(let i=0,s=n.length;i<s;i++){const r=n[i];e.object.levels.push({object:r.object.uuid,distance:r.distance,hysteresis:r.hysteresis})}return e}}const Nf=new D,Ff=new Mn,Of=new Mn,py=new D,Bf=new ge,Oo=new D,dh=new Rn,zf=new ge,fh=new pr;class kf extends ui{constructor(t,e){super(t,e),this.isSkinnedMesh=!0,this.type="SkinnedMesh",this.bindMode=R,this.bindMatrix=new ge,this.bindMatrixInverse=new ge,this.boundingBox=null,this.boundingSphere=null}computeBoundingBox(){const t=this.geometry;this.boundingBox===null&&(this.boundingBox=new Un),this.boundingBox.makeEmpty();const e=t.getAttribute("position");for(let n=0;n<e.count;n++)this.getVertexPosition(n,Oo),this.boundingBox.expandByPoint(Oo)}computeBoundingSphere(){const t=this.geometry;this.boundingSphere===null&&(this.boundingSphere=new Rn),this.boundingSphere.makeEmpty();const e=t.getAttribute("position");for(let n=0;n<e.count;n++)this.getVertexPosition(n,Oo),this.boundingSphere.expandByPoint(Oo)}copy(t,e){return super.copy(t,e),this.bindMode=t.bindMode,this.bindMatrix.copy(t.bindMatrix),this.bindMatrixInverse.copy(t.bindMatrixInverse),this.skeleton=t.skeleton,t.boundingBox!==null&&(this.boundingBox=t.boundingBox.clone()),t.boundingSphere!==null&&(this.boundingSphere=t.boundingSphere.clone()),this}raycast(t,e){const n=this.material,i=this.matrixWorld;n!==void 0&&(this.boundingSphere===null&&this.computeBoundingSphere(),dh.copy(this.boundingSphere),dh.applyMatrix4(i),t.ray.intersectsSphere(dh)!==!1&&(zf.copy(i).invert(),fh.copy(t.ray).applyMatrix4(zf),!(this.boundingBox!==null&&fh.intersectsBox(this.boundingBox)===!1)&&this._computeIntersections(t,e,fh)))}getVertexPosition(t,e){return super.getVertexPosition(t,e),this.applyBoneTransform(t,e),e}bind(t,e){this.skeleton=t,e===void 0&&(this.updateMatrixWorld(!0),this.skeleton.calculateInverses(),e=this.matrixWorld),this.bindMatrix.copy(e),this.bindMatrixInverse.copy(e).invert()}pose(){this.skeleton.pose()}normalizeSkinWeights(){const t=new Mn,e=this.geometry.attributes.skinWeight;for(let n=0,i=e.count;n<i;n++){t.fromBufferAttribute(e,n);const s=1/t.manhattanLength();s!==1/0?t.multiplyScalar(s):t.set(1,0,0,0),e.setXYZW(n,t.x,t.y,t.z,t.w)}}updateMatrixWorld(t){super.updateMatrixWorld(t),this.bindMode===R?this.bindMatrixInverse.copy(this.matrixWorld).invert():this.bindMode===M?this.bindMatrixInverse.copy(this.bindMatrix).invert():console.warn("THREE.SkinnedMesh: Unrecognized bindMode: "+this.bindMode)}applyBoneTransform(t,e){const n=this.skeleton,i=this.geometry;Ff.fromBufferAttribute(i.attributes.skinIndex,t),Of.fromBufferAttribute(i.attributes.skinWeight,t),Nf.copy(e).applyMatrix4(this.bindMatrix),e.set(0,0,0);for(let s=0;s<4;s++){const r=Of.getComponent(s);if(r!==0){const a=Ff.getComponent(s);Bf.multiplyMatrices(n.bones[a].matrixWorld,n.boneInverses[a]),e.addScaledVector(py.copy(Nf).applyMatrix4(Bf),r)}}return e.applyMatrix4(this.bindMatrixInverse)}}class ph extends De{constructor(){super(),this.isBone=!0,this.type="Bone"}}class Li extends dn{constructor(t=null,e=1,n=1,i,s,r,a,l,c=Pt,d=Pt,p,m){super(null,r,a,l,c,d,i,s,p,m),this.isDataTexture=!0,this.image={data:t,width:e,height:n},this.generateMipmaps=!1,this.flipY=!1,this.unpackAlignment=1}}const Vf=new ge,my=new ge;class Bo{constructor(t=[],e=[]){this.uuid=ni(),this.bones=t.slice(0),this.boneInverses=e,this.boneMatrices=null,this.boneTexture=null,this.init()}init(){const t=this.bones,e=this.boneInverses;if(this.boneMatrices=new Float32Array(t.length*16),e.length===0)this.calculateInverses();else if(t.length!==e.length){console.warn("THREE.Skeleton: Number of inverse bone matrices does not match amount of bones."),this.boneInverses=[];for(let n=0,i=this.bones.length;n<i;n++)this.boneInverses.push(new ge)}}calculateInverses(){this.boneInverses.length=0;for(let t=0,e=this.bones.length;t<e;t++){const n=new ge;this.bones[t]&&n.copy(this.bones[t].matrixWorld).invert(),this.boneInverses.push(n)}}pose(){for(let t=0,e=this.bones.length;t<e;t++){const n=this.bones[t];n&&n.matrixWorld.copy(this.boneInverses[t]).invert()}for(let t=0,e=this.bones.length;t<e;t++){const n=this.bones[t];n&&(n.parent&&n.parent.isBone?(n.matrix.copy(n.parent.matrixWorld).invert(),n.matrix.multiply(n.matrixWorld)):n.matrix.copy(n.matrixWorld),n.matrix.decompose(n.position,n.quaternion,n.scale))}}update(){const t=this.bones,e=this.boneInverses,n=this.boneMatrices,i=this.boneTexture;for(let s=0,r=t.length;s<r;s++){const a=t[s]?t[s].matrixWorld:my;Vf.multiplyMatrices(a,e[s]),Vf.toArray(n,s*16)}i!==null&&(i.needsUpdate=!0)}clone(){return new Bo(this.bones,this.boneInverses)}computeBoneTexture(){let t=Math.sqrt(this.bones.length*4);t=Math.ceil(t/4)*4,t=Math.max(t,4);const e=new Float32Array(t*t*4);e.set(this.boneMatrices);const n=new Li(e,t,t,Bi,En);return n.needsUpdate=!0,this.boneMatrices=e,this.boneTexture=n,this}getBoneByName(t){for(let e=0,n=this.bones.length;e<n;e++){const i=this.bones[e];if(i.name===t)return i}}dispose(){this.boneTexture!==null&&(this.boneTexture.dispose(),this.boneTexture=null)}fromJSON(t,e){this.uuid=t.uuid;for(let n=0,i=t.bones.length;n<i;n++){const s=t.bones[n];let r=e[s];r===void 0&&(console.warn("THREE.Skeleton: No bone found with UUID:",s),r=new ph),this.bones.push(r),this.boneInverses.push(new ge().fromArray(t.boneInverses[n]))}return this.init(),this}toJSON(){const t={metadata:{version:4.7,type:"Skeleton",generator:"Skeleton.toJSON"},bones:[],boneInverses:[]};t.uuid=this.uuid;const e=this.bones,n=this.boneInverses;for(let i=0,s=e.length;i<s;i++){const r=e[i];t.bones.push(r.uuid);const a=n[i];t.boneInverses.push(a.toArray())}return t}}class Cr extends je{constructor(t,e,n,i=1){super(t,e,n),this.isInstancedBufferAttribute=!0,this.meshPerAttribute=i}copy(t){return super.copy(t),this.meshPerAttribute=t.meshPerAttribute,this}toJSON(){const t=super.toJSON();return t.meshPerAttribute=this.meshPerAttribute,t.isInstancedBufferAttribute=!0,t}}const Rr=new ge,Hf=new ge,zo=[],Gf=new Un,gy=new ge,ua=new ui,da=new Rn;class Wf extends ui{constructor(t,e,n){super(t,e),this.isInstancedMesh=!0,this.instanceMatrix=new Cr(new Float32Array(n*16),16),this.instanceColor=null,this.morphTexture=null,this.count=n,this.boundingBox=null,this.boundingSphere=null;for(let i=0;i<n;i++)this.setMatrixAt(i,gy)}computeBoundingBox(){const t=this.geometry,e=this.count;this.boundingBox===null&&(this.boundingBox=new Un),t.boundingBox===null&&t.computeBoundingBox(),this.boundingBox.makeEmpty();for(let n=0;n<e;n++)this.getMatrixAt(n,Rr),Gf.copy(t.boundingBox).applyMatrix4(Rr),this.boundingBox.union(Gf)}computeBoundingSphere(){const t=this.geometry,e=this.count;this.boundingSphere===null&&(this.boundingSphere=new Rn),t.boundingSphere===null&&t.computeBoundingSphere(),this.boundingSphere.makeEmpty();for(let n=0;n<e;n++)this.getMatrixAt(n,Rr),da.copy(t.boundingSphere).applyMatrix4(Rr),this.boundingSphere.union(da)}copy(t,e){return super.copy(t,e),this.instanceMatrix.copy(t.instanceMatrix),t.morphTexture!==null&&(this.morphTexture=t.morphTexture.clone()),t.instanceColor!==null&&(this.instanceColor=t.instanceColor.clone()),this.count=t.count,t.boundingBox!==null&&(this.boundingBox=t.boundingBox.clone()),t.boundingSphere!==null&&(this.boundingSphere=t.boundingSphere.clone()),this}getColorAt(t,e){e.fromArray(this.instanceColor.array,t*3)}getMatrixAt(t,e){e.fromArray(this.instanceMatrix.array,t*16)}getMorphAt(t,e){const n=e.morphTargetInfluences,i=this.morphTexture.source.data.data,s=n.length+1,r=t*s+1;for(let a=0;a<n.length;a++)n[a]=i[r+a]}raycast(t,e){const n=this.matrixWorld,i=this.count;if(ua.geometry=this.geometry,ua.material=this.material,ua.material!==void 0&&(this.boundingSphere===null&&this.computeBoundingSphere(),da.copy(this.boundingSphere),da.applyMatrix4(n),t.ray.intersectsSphere(da)!==!1))for(let s=0;s<i;s++){this.getMatrixAt(s,Rr),Hf.multiplyMatrices(n,Rr),ua.matrixWorld=Hf,ua.raycast(t,zo);for(let r=0,a=zo.length;r<a;r++){const l=zo[r];l.instanceId=s,l.object=this,e.push(l)}zo.length=0}}setColorAt(t,e){this.instanceColor===null&&(this.instanceColor=new Cr(new Float32Array(this.instanceMatrix.count*3).fill(1),3)),e.toArray(this.instanceColor.array,t*3)}setMatrixAt(t,e){e.toArray(this.instanceMatrix.array,t*16)}setMorphAt(t,e){const n=e.morphTargetInfluences,i=n.length+1;this.morphTexture===null&&(this.morphTexture=new Li(new Float32Array(i*this.count),i,this.count,Zr,En));const s=this.morphTexture.source.data.data;let r=0;for(let c=0;c<n.length;c++)r+=n[c];const a=this.geometry.morphTargetsRelative?1:1-r,l=i*t;s[l]=a,s.set(n,l+1)}updateMorphTargets(){}dispose(){this.dispatchEvent({type:"dispose"}),this.morphTexture!==null&&(this.morphTexture.dispose(),this.morphTexture=null)}}const mh=new D,_y=new D,xy=new xi;class Ls{constructor(t=new D(1,0,0),e=0){this.isPlane=!0,this.normal=t,this.constant=e}set(t,e){return this.normal.copy(t),this.constant=e,this}setComponents(t,e,n,i){return this.normal.set(t,e,n),this.constant=i,this}setFromNormalAndCoplanarPoint(t,e){return this.normal.copy(t),this.constant=-e.dot(this.normal),this}setFromCoplanarPoints(t,e,n){const i=mh.subVectors(n,e).cross(_y.subVectors(t,e)).normalize();return this.setFromNormalAndCoplanarPoint(i,t),this}copy(t){return this.normal.copy(t.normal),this.constant=t.constant,this}normalize(){const t=1/this.normal.length();return this.normal.multiplyScalar(t),this.constant*=t,this}negate(){return this.constant*=-1,this.normal.negate(),this}distanceToPoint(t){return this.normal.dot(t)+this.constant}distanceToSphere(t){return this.distanceToPoint(t.center)-t.radius}projectPoint(t,e){return e.copy(t).addScaledVector(this.normal,-this.distanceToPoint(t))}intersectLine(t,e){const n=t.delta(mh),i=this.normal.dot(n);if(i===0)return this.distanceToPoint(t.start)===0?e.copy(t.start):null;const s=-(t.start.dot(this.normal)+this.constant)/i;return s<0||s>1?null:e.copy(t.start).addScaledVector(n,s)}intersectsLine(t){const e=this.distanceToPoint(t.start),n=this.distanceToPoint(t.end);return e<0&&n>0||n<0&&e>0}intersectsBox(t){return t.intersectsPlane(this)}intersectsSphere(t){return t.intersectsPlane(this)}coplanarPoint(t){return t.copy(this.normal).multiplyScalar(-this.constant)}applyMatrix4(t,e){const n=e||xy.getNormalMatrix(t),i=this.coplanarPoint(mh).applyMatrix4(t),s=this.normal.applyMatrix3(n).normalize();return this.constant=-i.dot(s),this}translate(t){return this.constant-=t.dot(this.normal),this}equals(t){return t.normal.equals(this.normal)&&t.constant===this.constant}clone(){return new this.constructor().copy(this)}}const Ds=new Rn,vy=new At(.5,.5),ko=new D;class Vo{constructor(t=new Ls,e=new Ls,n=new Ls,i=new Ls,s=new Ls,r=new Ls){this.planes=[t,e,n,i,s,r]}set(t,e,n,i,s,r){const a=this.planes;return a[0].copy(t),a[1].copy(e),a[2].copy(n),a[3].copy(i),a[4].copy(s),a[5].copy(r),this}copy(t){const e=this.planes;for(let n=0;n<6;n++)e[n].copy(t.planes[n]);return this}setFromProjectionMatrix(t,e=_i,n=!1){const i=this.planes,s=t.elements,r=s[0],a=s[1],l=s[2],c=s[3],d=s[4],p=s[5],m=s[6],g=s[7],_=s[8],y=s[9],E=s[10],A=s[11],U=s[12],P=s[13],F=s[14],$=s[15];if(i[0].setComponents(c-r,g-d,A-_,$-U).normalize(),i[1].setComponents(c+r,g+d,A+_,$+U).normalize(),i[2].setComponents(c+a,g+p,A+y,$+P).normalize(),i[3].setComponents(c-a,g-p,A-y,$-P).normalize(),n)i[4].setComponents(l,m,E,F).normalize(),i[5].setComponents(c-l,g-m,A-E,$-F).normalize();else if(i[4].setComponents(c-l,g-m,A-E,$-F).normalize(),e===_i)i[5].setComponents(c+l,g+m,A+E,$+F).normalize();else if(e===ar)i[5].setComponents(l,m,E,F).normalize();else throw new Error("THREE.Frustum.setFromProjectionMatrix(): Invalid coordinate system: "+e);return this}intersectsObject(t){if(t.boundingSphere!==void 0)t.boundingSphere===null&&t.computeBoundingSphere(),Ds.copy(t.boundingSphere).applyMatrix4(t.matrixWorld);else{const e=t.geometry;e.boundingSphere===null&&e.computeBoundingSphere(),Ds.copy(e.boundingSphere).applyMatrix4(t.matrixWorld)}return this.intersectsSphere(Ds)}intersectsSprite(t){Ds.center.set(0,0,0);const e=vy.distanceTo(t.center);return Ds.radius=.7071067811865476+e,Ds.applyMatrix4(t.matrixWorld),this.intersectsSphere(Ds)}intersectsSphere(t){const e=this.planes,n=t.center,i=-t.radius;for(let s=0;s<6;s++)if(e[s].distanceToPoint(n)<i)return!1;return!0}intersectsBox(t){const e=this.planes;for(let n=0;n<6;n++){const i=e[n];if(ko.x=i.normal.x>0?t.max.x:t.min.x,ko.y=i.normal.y>0?t.max.y:t.min.y,ko.z=i.normal.z>0?t.max.z:t.min.z,i.distanceToPoint(ko)<0)return!1}return!0}containsPoint(t){const e=this.planes;for(let n=0;n<6;n++)if(e[n].distanceToPoint(t)<0)return!1;return!0}clone(){return new this.constructor().copy(this)}}const Di=new ge,Ui=new Vo;class Ho{constructor(){this.coordinateSystem=_i}intersectsObject(t,e){if(!e.isArrayCamera||e.cameras.length===0)return!1;for(let n=0;n<e.cameras.length;n++){const i=e.cameras[n];if(Di.multiplyMatrices(i.projectionMatrix,i.matrixWorldInverse),Ui.setFromProjectionMatrix(Di,i.coordinateSystem,i.reversedDepth),Ui.intersectsObject(t))return!0}return!1}intersectsSprite(t,e){if(!e||!e.cameras||e.cameras.length===0)return!1;for(let n=0;n<e.cameras.length;n++){const i=e.cameras[n];if(Di.multiplyMatrices(i.projectionMatrix,i.matrixWorldInverse),Ui.setFromProjectionMatrix(Di,i.coordinateSystem,i.reversedDepth),Ui.intersectsSprite(t))return!0}return!1}intersectsSphere(t,e){if(!e||!e.cameras||e.cameras.length===0)return!1;for(let n=0;n<e.cameras.length;n++){const i=e.cameras[n];if(Di.multiplyMatrices(i.projectionMatrix,i.matrixWorldInverse),Ui.setFromProjectionMatrix(Di,i.coordinateSystem,i.reversedDepth),Ui.intersectsSphere(t))return!0}return!1}intersectsBox(t,e){if(!e||!e.cameras||e.cameras.length===0)return!1;for(let n=0;n<e.cameras.length;n++){const i=e.cameras[n];if(Di.multiplyMatrices(i.projectionMatrix,i.matrixWorldInverse),Ui.setFromProjectionMatrix(Di,i.coordinateSystem,i.reversedDepth),Ui.intersectsBox(t))return!0}return!1}containsPoint(t,e){if(!e||!e.cameras||e.cameras.length===0)return!1;for(let n=0;n<e.cameras.length;n++){const i=e.cameras[n];if(Di.multiplyMatrices(i.projectionMatrix,i.matrixWorldInverse),Ui.setFromProjectionMatrix(Di,i.coordinateSystem,i.reversedDepth),Ui.containsPoint(t))return!0}return!1}clone(){return new Ho}}function gh(u,t){return u-t}function yy(u,t){return u.z-t.z}function My(u,t){return t.z-u.z}class Sy{constructor(){this.index=0,this.pool=[],this.list=[]}push(t,e,n,i){const s=this.pool,r=this.list;this.index>=s.length&&s.push({start:-1,count:-1,z:-1,index:-1});const a=s[this.index];r.push(a),this.index++,a.start=t,a.count=e,a.z=n,a.index=i}reset(){this.list.length=0,this.index=0}}const Qn=new ge,by=new fe(1,1,1),Xf=new Vo,Ty=new Ho,Go=new Un,Us=new Rn,fa=new D,qf=new D,Ey=new D,_h=new Sy,On=new ui,Wo=[];function Ay(u,t,e=0){const n=t.itemSize;if(u.isInterleavedBufferAttribute||u.array.constructor!==t.array.constructor){const i=u.count;for(let s=0;s<i;s++)for(let r=0;r<n;r++)t.setComponent(s+e,r,u.getComponent(s,r))}else t.array.set(u.array,e*n);t.needsUpdate=!0}function Ns(u,t){if(u.constructor!==t.constructor){const e=Math.min(u.length,t.length);for(let n=0;n<e;n++)t[n]=u[n]}else{const e=Math.min(u.length,t.length);t.set(new u.constructor(u.buffer,0,e))}}class Yf extends ui{constructor(t,e,n=e*2,i){super(new Se,i),this.isBatchedMesh=!0,this.perObjectFrustumCulled=!0,this.sortObjects=!0,this.boundingBox=null,this.boundingSphere=null,this.customSort=null,this._instanceInfo=[],this._geometryInfo=[],this._availableInstanceIds=[],this._availableGeometryIds=[],this._nextIndexStart=0,this._nextVertexStart=0,this._geometryCount=0,this._visibilityChanged=!0,this._geometryInitialized=!1,this._maxInstanceCount=t,this._maxVertexCount=e,this._maxIndexCount=n,this._multiDrawCounts=new Int32Array(t),this._multiDrawStarts=new Int32Array(t),this._multiDrawCount=0,this._multiDrawInstances=null,this._matricesTexture=null,this._indirectTexture=null,this._colorsTexture=null,this._initMatricesTexture(),this._initIndirectTexture()}get maxInstanceCount(){return this._maxInstanceCount}get instanceCount(){return this._instanceInfo.length-this._availableInstanceIds.length}get unusedVertexCount(){return this._maxVertexCount-this._nextVertexStart}get unusedIndexCount(){return this._maxIndexCount-this._nextIndexStart}_initMatricesTexture(){let t=Math.sqrt(this._maxInstanceCount*4);t=Math.ceil(t/4)*4,t=Math.max(t,4);const e=new Float32Array(t*t*4),n=new Li(e,t,t,Bi,En);this._matricesTexture=n}_initIndirectTexture(){let t=Math.sqrt(this._maxInstanceCount);t=Math.ceil(t);const e=new Uint32Array(t*t),n=new Li(e,t,t,$r,Yn);this._indirectTexture=n}_initColorsTexture(){let t=Math.sqrt(this._maxInstanceCount);t=Math.ceil(t);const e=new Float32Array(t*t*4).fill(1),n=new Li(e,t,t,Bi,En);n.colorSpace=$n.workingColorSpace,this._colorsTexture=n}_initializeGeometry(t){const e=this.geometry,n=this._maxVertexCount,i=this._maxIndexCount;if(this._geometryInitialized===!1){for(const s in t.attributes){const r=t.getAttribute(s),{array:a,itemSize:l,normalized:c}=r,d=new a.constructor(n*l),p=new je(d,l,c);e.setAttribute(s,p)}if(t.getIndex()!==null){const s=n>65535?new Uint32Array(i):new Uint16Array(i);e.setIndex(new je(s,1))}this._geometryInitialized=!0}}_validateGeometry(t){const e=this.geometry;if(!!t.getIndex()!=!!e.getIndex())throw new Error('THREE.BatchedMesh: All geometries must consistently have "index".');for(const n in e.attributes){if(!t.hasAttribute(n))throw new Error(`THREE.BatchedMesh: Added geometry missing "${n}". All geometries must have consistent attributes.`);const i=t.getAttribute(n),s=e.getAttribute(n);if(i.itemSize!==s.itemSize||i.normalized!==s.normalized)throw new Error("THREE.BatchedMesh: All attributes must have a consistent itemSize and normalized value.")}}validateInstanceId(t){const e=this._instanceInfo;if(t<0||t>=e.length||e[t].active===!1)throw new Error(`THREE.BatchedMesh: Invalid instanceId ${t}. Instance is either out of range or has been deleted.`)}validateGeometryId(t){const e=this._geometryInfo;if(t<0||t>=e.length||e[t].active===!1)throw new Error(`THREE.BatchedMesh: Invalid geometryId ${t}. Geometry is either out of range or has been deleted.`)}setCustomSort(t){return this.customSort=t,this}computeBoundingBox(){this.boundingBox===null&&(this.boundingBox=new Un);const t=this.boundingBox,e=this._instanceInfo;t.makeEmpty();for(let n=0,i=e.length;n<i;n++){if(e[n].active===!1)continue;const s=e[n].geometryIndex;this.getMatrixAt(n,Qn),this.getBoundingBoxAt(s,Go).applyMatrix4(Qn),t.union(Go)}}computeBoundingSphere(){this.boundingSphere===null&&(this.boundingSphere=new Rn);const t=this.boundingSphere,e=this._instanceInfo;t.makeEmpty();for(let n=0,i=e.length;n<i;n++){if(e[n].active===!1)continue;const s=e[n].geometryIndex;this.getMatrixAt(n,Qn),this.getBoundingSphereAt(s,Us).applyMatrix4(Qn),t.union(Us)}}addInstance(t){if(this._instanceInfo.length>=this.maxInstanceCount&&this._availableInstanceIds.length===0)throw new Error("THREE.BatchedMesh: Maximum item count reached.");const n={visible:!0,active:!0,geometryIndex:t};let i=null;this._availableInstanceIds.length>0?(this._availableInstanceIds.sort(gh),i=this._availableInstanceIds.shift(),this._instanceInfo[i]=n):(i=this._instanceInfo.length,this._instanceInfo.push(n));const s=this._matricesTexture;Qn.identity().toArray(s.image.data,i*16),s.needsUpdate=!0;const r=this._colorsTexture;return r&&(by.toArray(r.image.data,i*4),r.needsUpdate=!0),this._visibilityChanged=!0,i}addGeometry(t,e=-1,n=-1){this._initializeGeometry(t),this._validateGeometry(t);const i={vertexStart:-1,vertexCount:-1,reservedVertexCount:-1,indexStart:-1,indexCount:-1,reservedIndexCount:-1,start:-1,count:-1,boundingBox:null,boundingSphere:null,active:!0},s=this._geometryInfo;i.vertexStart=this._nextVertexStart,i.reservedVertexCount=e===-1?t.getAttribute("position").count:e;const r=t.getIndex();if(r!==null&&(i.indexStart=this._nextIndexStart,i.reservedIndexCount=n===-1?r.count:n),i.indexStart!==-1&&i.indexStart+i.reservedIndexCount>this._maxIndexCount||i.vertexStart+i.reservedVertexCount>this._maxVertexCount)throw new Error("THREE.BatchedMesh: Reserved space request exceeds the maximum buffer size.");let l;return this._availableGeometryIds.length>0?(this._availableGeometryIds.sort(gh),l=this._availableGeometryIds.shift(),s[l]=i):(l=this._geometryCount,this._geometryCount++,s.push(i)),this.setGeometryAt(l,t),this._nextIndexStart=i.indexStart+i.reservedIndexCount,this._nextVertexStart=i.vertexStart+i.reservedVertexCount,l}setGeometryAt(t,e){if(t>=this._geometryCount)throw new Error("THREE.BatchedMesh: Maximum geometry count reached.");this._validateGeometry(e);const n=this.geometry,i=n.getIndex()!==null,s=n.getIndex(),r=e.getIndex(),a=this._geometryInfo[t];if(i&&r.count>a.reservedIndexCount||e.attributes.position.count>a.reservedVertexCount)throw new Error("THREE.BatchedMesh: Reserved space not large enough for provided geometry.");const l=a.vertexStart,c=a.reservedVertexCount;a.vertexCount=e.getAttribute("position").count;for(const d in n.attributes){const p=e.getAttribute(d),m=n.getAttribute(d);Ay(p,m,l);const g=p.itemSize;for(let _=p.count,y=c;_<y;_++){const E=l+_;for(let A=0;A<g;A++)m.setComponent(E,A,0)}m.needsUpdate=!0,m.addUpdateRange(l*g,c*g)}if(i){const d=a.indexStart,p=a.reservedIndexCount;a.indexCount=e.getIndex().count;for(let m=0;m<r.count;m++)s.setX(d+m,l+r.getX(m));for(let m=r.count,g=p;m<g;m++)s.setX(d+m,l);s.needsUpdate=!0,s.addUpdateRange(d,a.reservedIndexCount)}return a.start=i?a.indexStart:a.vertexStart,a.count=i?a.indexCount:a.vertexCount,a.boundingBox=null,e.boundingBox!==null&&(a.boundingBox=e.boundingBox.clone()),a.boundingSphere=null,e.boundingSphere!==null&&(a.boundingSphere=e.boundingSphere.clone()),this._visibilityChanged=!0,t}deleteGeometry(t){const e=this._geometryInfo;if(t>=e.length||e[t].active===!1)return this;const n=this._instanceInfo;for(let i=0,s=n.length;i<s;i++)n[i].active&&n[i].geometryIndex===t&&this.deleteInstance(i);return e[t].active=!1,this._availableGeometryIds.push(t),this._visibilityChanged=!0,this}deleteInstance(t){return this.validateInstanceId(t),this._instanceInfo[t].active=!1,this._availableInstanceIds.push(t),this._visibilityChanged=!0,this}optimize(){let t=0,e=0;const n=this._geometryInfo,i=n.map((r,a)=>a).sort((r,a)=>n[r].vertexStart-n[a].vertexStart),s=this.geometry;for(let r=0,a=n.length;r<a;r++){const l=i[r],c=n[l];if(c.active!==!1){if(s.index!==null){if(c.indexStart!==e){const{indexStart:d,vertexStart:p,reservedIndexCount:m}=c,g=s.index,_=g.array,y=t-p;for(let E=d;E<d+m;E++)_[E]=_[E]+y;g.array.copyWithin(e,d,d+m),g.addUpdateRange(e,m),c.indexStart=e}e+=c.reservedIndexCount}if(c.vertexStart!==t){const{vertexStart:d,reservedVertexCount:p}=c,m=s.attributes;for(const g in m){const _=m[g],{array:y,itemSize:E}=_;y.copyWithin(t*E,d*E,(d+p)*E),_.addUpdateRange(t*E,p*E)}c.vertexStart=t}t+=c.reservedVertexCount,c.start=s.index?c.indexStart:c.vertexStart,this._nextIndexStart=s.index?c.indexStart+c.reservedIndexCount:0,this._nextVertexStart=c.vertexStart+c.reservedVertexCount}}return this}getBoundingBoxAt(t,e){if(t>=this._geometryCount)return null;const n=this.geometry,i=this._geometryInfo[t];if(i.boundingBox===null){const s=new Un,r=n.index,a=n.attributes.position;for(let l=i.start,c=i.start+i.count;l<c;l++){let d=l;r&&(d=r.getX(d)),s.expandByPoint(fa.fromBufferAttribute(a,d))}i.boundingBox=s}return e.copy(i.boundingBox),e}getBoundingSphereAt(t,e){if(t>=this._geometryCount)return null;const n=this.geometry,i=this._geometryInfo[t];if(i.boundingSphere===null){const s=new Rn;this.getBoundingBoxAt(t,Go),Go.getCenter(s.center);const r=n.index,a=n.attributes.position;let l=0;for(let c=i.start,d=i.start+i.count;c<d;c++){let p=c;r&&(p=r.getX(p)),fa.fromBufferAttribute(a,p),l=Math.max(l,s.center.distanceToSquared(fa))}s.radius=Math.sqrt(l),i.boundingSphere=s}return e.copy(i.boundingSphere),e}setMatrixAt(t,e){this.validateInstanceId(t);const n=this._matricesTexture,i=this._matricesTexture.image.data;return e.toArray(i,t*16),n.needsUpdate=!0,this}getMatrixAt(t,e){return this.validateInstanceId(t),e.fromArray(this._matricesTexture.image.data,t*16)}setColorAt(t,e){return this.validateInstanceId(t),this._colorsTexture===null&&this._initColorsTexture(),e.toArray(this._colorsTexture.image.data,t*4),this._colorsTexture.needsUpdate=!0,this}getColorAt(t,e){return this.validateInstanceId(t),e.fromArray(this._colorsTexture.image.data,t*4)}setVisibleAt(t,e){return this.validateInstanceId(t),this._instanceInfo[t].visible===e?this:(this._instanceInfo[t].visible=e,this._visibilityChanged=!0,this)}getVisibleAt(t){return this.validateInstanceId(t),this._instanceInfo[t].visible}setGeometryIdAt(t,e){return this.validateInstanceId(t),this.validateGeometryId(e),this._instanceInfo[t].geometryIndex=e,this}getGeometryIdAt(t){return this.validateInstanceId(t),this._instanceInfo[t].geometryIndex}getGeometryRangeAt(t,e={}){this.validateGeometryId(t);const n=this._geometryInfo[t];return e.vertexStart=n.vertexStart,e.vertexCount=n.vertexCount,e.reservedVertexCount=n.reservedVertexCount,e.indexStart=n.indexStart,e.indexCount=n.indexCount,e.reservedIndexCount=n.reservedIndexCount,e.start=n.start,e.count=n.count,e}setInstanceCount(t){const e=this._availableInstanceIds,n=this._instanceInfo;for(e.sort(gh);e[e.length-1]===n.length-1;)n.pop(),e.pop();if(t<n.length)throw new Error(`BatchedMesh: Instance ids outside the range ${t} are being used. Cannot shrink instance count.`);const i=new Int32Array(t),s=new Int32Array(t);Ns(this._multiDrawCounts,i),Ns(this._multiDrawStarts,s),this._multiDrawCounts=i,this._multiDrawStarts=s,this._maxInstanceCount=t;const r=this._indirectTexture,a=this._matricesTexture,l=this._colorsTexture;r.dispose(),this._initIndirectTexture(),Ns(r.image.data,this._indirectTexture.image.data),a.dispose(),this._initMatricesTexture(),Ns(a.image.data,this._matricesTexture.image.data),l&&(l.dispose(),this._initColorsTexture(),Ns(l.image.data,this._colorsTexture.image.data))}setGeometrySize(t,e){const n=[...this._geometryInfo].filter(a=>a.active);if(Math.max(...n.map(a=>a.vertexStart+a.reservedVertexCount))>t)throw new Error(`BatchedMesh: Geometry vertex values are being used outside the range ${e}. Cannot shrink further.`);if(this.geometry.index&&Math.max(...n.map(l=>l.indexStart+l.reservedIndexCount))>e)throw new Error(`BatchedMesh: Geometry index values are being used outside the range ${e}. Cannot shrink further.`);const s=this.geometry;s.dispose(),this._maxVertexCount=t,this._maxIndexCount=e,this._geometryInitialized&&(this._geometryInitialized=!1,this.geometry=new Se,this._initializeGeometry(s));const r=this.geometry;s.index&&Ns(s.index.array,r.index.array);for(const a in s.attributes)Ns(s.attributes[a].array,r.attributes[a].array)}raycast(t,e){const n=this._instanceInfo,i=this._geometryInfo,s=this.matrixWorld,r=this.geometry;On.material=this.material,On.geometry.index=r.index,On.geometry.attributes=r.attributes,On.geometry.boundingBox===null&&(On.geometry.boundingBox=new Un),On.geometry.boundingSphere===null&&(On.geometry.boundingSphere=new Rn);for(let a=0,l=n.length;a<l;a++){if(!n[a].visible||!n[a].active)continue;const c=n[a].geometryIndex,d=i[c];On.geometry.setDrawRange(d.start,d.count),this.getMatrixAt(a,On.matrixWorld).premultiply(s),this.getBoundingBoxAt(c,On.geometry.boundingBox),this.getBoundingSphereAt(c,On.geometry.boundingSphere),On.raycast(t,Wo);for(let p=0,m=Wo.length;p<m;p++){const g=Wo[p];g.object=this,g.batchId=a,e.push(g)}Wo.length=0}On.material=null,On.geometry.index=null,On.geometry.attributes={},On.geometry.setDrawRange(0,1/0)}copy(t){return super.copy(t),this.geometry=t.geometry.clone(),this.perObjectFrustumCulled=t.perObjectFrustumCulled,this.sortObjects=t.sortObjects,this.boundingBox=t.boundingBox!==null?t.boundingBox.clone():null,this.boundingSphere=t.boundingSphere!==null?t.boundingSphere.clone():null,this._geometryInfo=t._geometryInfo.map(e=>({...e,boundingBox:e.boundingBox!==null?e.boundingBox.clone():null,boundingSphere:e.boundingSphere!==null?e.boundingSphere.clone():null})),this._instanceInfo=t._instanceInfo.map(e=>({...e})),this._availableInstanceIds=t._availableInstanceIds.slice(),this._availableGeometryIds=t._availableGeometryIds.slice(),this._nextIndexStart=t._nextIndexStart,this._nextVertexStart=t._nextVertexStart,this._geometryCount=t._geometryCount,this._maxInstanceCount=t._maxInstanceCount,this._maxVertexCount=t._maxVertexCount,this._maxIndexCount=t._maxIndexCount,this._geometryInitialized=t._geometryInitialized,this._multiDrawCounts=t._multiDrawCounts.slice(),this._multiDrawStarts=t._multiDrawStarts.slice(),this._indirectTexture=t._indirectTexture.clone(),this._indirectTexture.image.data=this._indirectTexture.image.data.slice(),this._matricesTexture=t._matricesTexture.clone(),this._matricesTexture.image.data=this._matricesTexture.image.data.slice(),this._colorsTexture!==null&&(this._colorsTexture=t._colorsTexture.clone(),this._colorsTexture.image.data=this._colorsTexture.image.data.slice()),this}dispose(){this.geometry.dispose(),this._matricesTexture.dispose(),this._matricesTexture=null,this._indirectTexture.dispose(),this._indirectTexture=null,this._colorsTexture!==null&&(this._colorsTexture.dispose(),this._colorsTexture=null)}onBeforeRender(t,e,n,i,s){if(!this._visibilityChanged&&!this.perObjectFrustumCulled&&!this.sortObjects)return;const r=i.getIndex(),a=r===null?1:r.array.BYTES_PER_ELEMENT,l=this._instanceInfo,c=this._multiDrawStarts,d=this._multiDrawCounts,p=this._geometryInfo,m=this.perObjectFrustumCulled,g=this._indirectTexture,_=g.image.data,y=n.isArrayCamera?Ty:Xf;m&&!n.isArrayCamera&&(Qn.multiplyMatrices(n.projectionMatrix,n.matrixWorldInverse).multiply(this.matrixWorld),Xf.setFromProjectionMatrix(Qn,n.coordinateSystem,n.reversedDepth));let E=0;if(this.sortObjects){Qn.copy(this.matrixWorld).invert(),fa.setFromMatrixPosition(n.matrixWorld).applyMatrix4(Qn),qf.set(0,0,-1).transformDirection(n.matrixWorld).transformDirection(Qn);for(let P=0,F=l.length;P<F;P++)if(l[P].visible&&l[P].active){const $=l[P].geometryIndex;this.getMatrixAt(P,Qn),this.getBoundingSphereAt($,Us).applyMatrix4(Qn);let st=!1;if(m&&(st=!y.intersectsSphere(Us,n)),!st){const ut=p[$],at=Ey.subVectors(Us.center,fa).dot(qf);_h.push(ut.start,ut.count,at,P)}}const A=_h.list,U=this.customSort;U===null?A.sort(s.transparent?My:yy):U.call(this,A,n);for(let P=0,F=A.length;P<F;P++){const $=A[P];c[E]=$.start*a,d[E]=$.count,_[E]=$.index,E++}_h.reset()}else for(let A=0,U=l.length;A<U;A++)if(l[A].visible&&l[A].active){const P=l[A].geometryIndex;let F=!1;if(m&&(this.getMatrixAt(A,Qn),this.getBoundingSphereAt(P,Us).applyMatrix4(Qn),F=!y.intersectsSphere(Us,n)),!F){const $=p[P];c[E]=$.start*a,d[E]=$.count,_[E]=A,E++}}g.needsUpdate=!0,this._multiDrawCount=E,this._visibilityChanged=!1}onBeforeShadow(t,e,n,i,s,r){this.onBeforeRender(t,null,i,s,r)}}class Wn extends Fn{constructor(t){super(),this.isLineBasicMaterial=!0,this.type="LineBasicMaterial",this.color=new fe(16777215),this.map=null,this.linewidth=1,this.linecap="round",this.linejoin="round",this.fog=!0,this.setValues(t)}copy(t){return super.copy(t),this.color.copy(t.color),this.map=t.map,this.linewidth=t.linewidth,this.linecap=t.linecap,this.linejoin=t.linejoin,this.fog=t.fog,this}}const Xo=new D,qo=new D,Zf=new ge,pa=new pr,Yo=new Rn,xh=new D,$f=new D;class ls extends De{constructor(t=new Se,e=new Wn){super(),this.isLine=!0,this.type="Line",this.geometry=t,this.material=e,this.morphTargetDictionary=void 0,this.morphTargetInfluences=void 0,this.updateMorphTargets()}copy(t,e){return super.copy(t,e),this.material=Array.isArray(t.material)?t.material.slice():t.material,this.geometry=t.geometry,this}computeLineDistances(){const t=this.geometry;if(t.index===null){const e=t.attributes.position,n=[0];for(let i=1,s=e.count;i<s;i++)Xo.fromBufferAttribute(e,i-1),qo.fromBufferAttribute(e,i),n[i]=n[i-1],n[i]+=Xo.distanceTo(qo);t.setAttribute("lineDistance",new Ht(n,1))}else console.warn("THREE.Line.computeLineDistances(): Computation only possible with non-indexed BufferGeometry.");return this}raycast(t,e){const n=this.geometry,i=this.matrixWorld,s=t.params.Line.threshold,r=n.drawRange;if(n.boundingSphere===null&&n.computeBoundingSphere(),Yo.copy(n.boundingSphere),Yo.applyMatrix4(i),Yo.radius+=s,t.ray.intersectsSphere(Yo)===!1)return;Zf.copy(i).invert(),pa.copy(t.ray).applyMatrix4(Zf);const a=s/((this.scale.x+this.scale.y+this.scale.z)/3),l=a*a,c=this.isLineSegments?2:1,d=n.index,m=n.attributes.position;if(d!==null){const g=Math.max(0,r.start),_=Math.min(d.count,r.start+r.count);for(let y=g,E=_-1;y<E;y+=c){const A=d.getX(y),U=d.getX(y+1),P=Zo(this,t,pa,l,A,U,y);P&&e.push(P)}if(this.isLineLoop){const y=d.getX(_-1),E=d.getX(g),A=Zo(this,t,pa,l,y,E,_-1);A&&e.push(A)}}else{const g=Math.max(0,r.start),_=Math.min(m.count,r.start+r.count);for(let y=g,E=_-1;y<E;y+=c){const A=Zo(this,t,pa,l,y,y+1,y);A&&e.push(A)}if(this.isLineLoop){const y=Zo(this,t,pa,l,_-1,g,_-1);y&&e.push(y)}}}updateMorphTargets(){const e=this.geometry.morphAttributes,n=Object.keys(e);if(n.length>0){const i=e[n[0]];if(i!==void 0){this.morphTargetInfluences=[],this.morphTargetDictionary={};for(let s=0,r=i.length;s<r;s++){const a=i[s].name||String(s);this.morphTargetInfluences.push(0),this.morphTargetDictionary[a]=s}}}}}function Zo(u,t,e,n,i,s,r){const a=u.geometry.attributes.position;if(Xo.fromBufferAttribute(a,i),qo.fromBufferAttribute(a,s),e.distanceSqToSegment(Xo,qo,xh,$f)>n)return;xh.applyMatrix4(u.matrixWorld);const c=t.ray.origin.distanceTo(xh);if(!(c<t.near||c>t.far))return{distance:c,point:$f.clone().applyMatrix4(u.matrixWorld),index:r,face:null,faceIndex:null,barycoord:null,object:u}}const Jf=new D,Kf=new D;class Ni extends ls{constructor(t,e){super(t,e),this.isLineSegments=!0,this.type="LineSegments"}computeLineDistances(){const t=this.geometry;if(t.index===null){const e=t.attributes.position,n=[];for(let i=0,s=e.count;i<s;i+=2)Jf.fromBufferAttribute(e,i),Kf.fromBufferAttribute(e,i+1),n[i]=i===0?0:n[i-1],n[i+1]=n[i]+Jf.distanceTo(Kf);t.setAttribute("lineDistance",new Ht(n,1))}else console.warn("THREE.LineSegments.computeLineDistances(): Computation only possible with non-indexed BufferGeometry.");return this}}class Qf extends ls{constructor(t,e){super(t,e),this.isLineLoop=!0,this.type="LineLoop"}}class vh extends Fn{constructor(t){super(),this.isPointsMaterial=!0,this.type="PointsMaterial",this.color=new fe(16777215),this.map=null,this.alphaMap=null,this.size=1,this.sizeAttenuation=!0,this.fog=!0,this.setValues(t)}copy(t){return super.copy(t),this.color.copy(t.color),this.map=t.map,this.alphaMap=t.alphaMap,this.size=t.size,this.sizeAttenuation=t.sizeAttenuation,this.fog=t.fog,this}}const jf=new ge,yh=new pr,$o=new Rn,Jo=new D;class tp extends De{constructor(t=new Se,e=new vh){super(),this.isPoints=!0,this.type="Points",this.geometry=t,this.material=e,this.morphTargetDictionary=void 0,this.morphTargetInfluences=void 0,this.updateMorphTargets()}copy(t,e){return super.copy(t,e),this.material=Array.isArray(t.material)?t.material.slice():t.material,this.geometry=t.geometry,this}raycast(t,e){const n=this.geometry,i=this.matrixWorld,s=t.params.Points.threshold,r=n.drawRange;if(n.boundingSphere===null&&n.computeBoundingSphere(),$o.copy(n.boundingSphere),$o.applyMatrix4(i),$o.radius+=s,t.ray.intersectsSphere($o)===!1)return;jf.copy(i).invert(),yh.copy(t.ray).applyMatrix4(jf);const a=s/((this.scale.x+this.scale.y+this.scale.z)/3),l=a*a,c=n.index,p=n.attributes.position;if(c!==null){const m=Math.max(0,r.start),g=Math.min(c.count,r.start+r.count);for(let _=m,y=g;_<y;_++){const E=c.getX(_);Jo.fromBufferAttribute(p,E),ep(Jo,E,l,i,t,e,this)}}else{const m=Math.max(0,r.start),g=Math.min(p.count,r.start+r.count);for(let _=m,y=g;_<y;_++)Jo.fromBufferAttribute(p,_),ep(Jo,_,l,i,t,e,this)}}updateMorphTargets(){const e=this.geometry.morphAttributes,n=Object.keys(e);if(n.length>0){const i=e[n[0]];if(i!==void 0){this.morphTargetInfluences=[],this.morphTargetDictionary={};for(let s=0,r=i.length;s<r;s++){const a=i[s].name||String(s);this.morphTargetInfluences.push(0),this.morphTargetDictionary[a]=s}}}}}function ep(u,t,e,n,i,s,r){const a=yh.distanceSqToPoint(u);if(a<e){const l=new D;yh.closestPointToPoint(u,l),l.applyMatrix4(n);const c=i.ray.origin.distanceTo(l);if(c<i.near||c>i.far)return;s.push({distance:c,distanceToRay:Math.sqrt(a),point:l,index:t,face:null,faceIndex:null,barycoord:null,object:r})}}class np extends dn{constructor(t,e,n,i,s=B,r=B,a,l,c){super(t,e,n,i,s,r,a,l,c),this.isVideoTexture=!0,this.generateMipmaps=!1,this._requestVideoFrameCallbackId=0;const d=this;function p(){d.needsUpdate=!0,d._requestVideoFrameCallbackId=t.requestVideoFrameCallback(p)}"requestVideoFrameCallback"in t&&(this._requestVideoFrameCallbackId=t.requestVideoFrameCallback(p))}clone(){return new this.constructor(this.image).copy(this)}update(){const t=this.image;"requestVideoFrameCallback"in t===!1&&t.readyState>=t.HAVE_CURRENT_DATA&&(this.needsUpdate=!0)}dispose(){this._requestVideoFrameCallbackId!==0&&this.source.data.cancelVideoFrameCallback(this._requestVideoFrameCallbackId),super.dispose()}}class wy extends np{constructor(t,e,n,i,s,r,a,l){super({},t,e,n,i,s,r,a,l),this.isVideoFrameTexture=!0}update(){}clone(){return new this.constructor().copy(this)}setFrame(t){this.image=t,this.needsUpdate=!0}}class Cy extends dn{constructor(t,e){super({width:t,height:e}),this.isFramebufferTexture=!0,this.magFilter=Pt,this.minFilter=Pt,this.generateMipmaps=!1,this.needsUpdate=!0}}class Ko extends dn{constructor(t,e,n,i,s,r,a,l,c,d,p,m){super(null,r,a,l,c,d,i,s,p,m),this.isCompressedTexture=!0,this.image={width:e,height:n},this.mipmaps=t,this.flipY=!1,this.generateMipmaps=!1}}class Ry extends Ko{constructor(t,e,n,i,s,r){super(t,e,n,s,r),this.isCompressedArrayTexture=!0,this.image.depth=i,this.wrapR=Ot,this.layerUpdates=new Set}addLayerUpdate(t){this.layerUpdates.add(t)}clearLayerUpdates(){this.layerUpdates.clear()}}class Iy extends Ko{constructor(t,e,n){super(void 0,t[0].width,t[0].height,e,n,ht),this.isCompressedCubeTexture=!0,this.isCubeTexture=!0,this.image=t}}class Py extends dn{constructor(t,e,n,i,s,r,a,l,c){super(t,e,n,i,s,r,a,l,c),this.isCanvasTexture=!0,this.needsUpdate=!0}}class Ly extends dn{constructor(t,e,n=Yn,i,s,r,a=Pt,l=Pt,c,d=sr,p=1){if(d!==sr&&d!==no)throw new Error("DepthTexture format must be either THREE.DepthFormat or THREE.DepthStencilFormat");const m={width:t,height:e,depth:p};super(m,i,s,r,a,l,d,n,c),this.isDepthTexture=!0,this.flipY=!1,this.generateMipmaps=!1,this.compareFunction=null}copy(t){return super.copy(t),this.source=new es(Object.assign({},t.image)),this.compareFunction=t.compareFunction,this}toJSON(t){const e=super.toJSON(t);return this.compareFunction!==null&&(e.compareFunction=this.compareFunction),e}}class Dy extends dn{constructor(t=null){super(),this.sourceTexture=t,this.isExternalTexture=!0}copy(t){return super.copy(t),this.sourceTexture=t.sourceTexture,this}}class Qo extends Se{constructor(t=1,e=1,n=4,i=8,s=1){super(),this.type="CapsuleGeometry",this.parameters={radius:t,height:e,capSegments:n,radialSegments:i,heightSegments:s},e=Math.max(0,e),n=Math.max(1,Math.floor(n)),i=Math.max(3,Math.floor(i)),s=Math.max(1,Math.floor(s));const r=[],a=[],l=[],c=[],d=e/2,p=Math.PI/2*t,m=e,g=2*p+m,_=n*2+s,y=i+1,E=new D,A=new D;for(let U=0;U<=_;U++){let P=0,F=0,$=0,st=0;if(U<=n){const Mt=U/n,Rt=Mt*Math.PI/2;F=-d-t*Math.cos(Rt),$=t*Math.sin(Rt),st=-t*Math.cos(Rt),P=Mt*p}else if(U<=n+s){const Mt=(U-n)/s;F=-d+Mt*e,$=t,st=0,P=p+Mt*m}else{const Mt=(U-n-s)/n,Rt=Mt*Math.PI/2;F=d+t*Math.sin(Rt),$=t*Math.cos(Rt),st=t*Math.sin(Rt),P=p+m+Mt*p}const ut=Math.max(0,Math.min(1,P/g));let at=0;U===0?at=.5/i:U===_&&(at=-.5/i);for(let Mt=0;Mt<=i;Mt++){const Rt=Mt/i,Qt=Rt*Math.PI*2,ye=Math.sin(Qt),we=Math.cos(Qt);A.x=-$*we,A.y=F,A.z=$*ye,a.push(A.x,A.y,A.z),E.set(-$*we,st,$*ye),E.normalize(),l.push(E.x,E.y,E.z),c.push(Rt+at,ut)}if(U>0){const Mt=(U-1)*y;for(let Rt=0;Rt<i;Rt++){const Qt=Mt+Rt,ye=Mt+Rt+1,we=U*y+Rt,We=U*y+Rt+1;r.push(Qt,ye,we),r.push(ye,We,we)}}}this.setIndex(r),this.setAttribute("position",new Ht(a,3)),this.setAttribute("normal",new Ht(l,3)),this.setAttribute("uv",new Ht(c,2))}copy(t){return super.copy(t),this.parameters=Object.assign({},t.parameters),this}static fromJSON(t){return new Qo(t.radius,t.height,t.capSegments,t.radialSegments,t.heightSegments)}}class jo extends Se{constructor(t=1,e=32,n=0,i=Math.PI*2){super(),this.type="CircleGeometry",this.parameters={radius:t,segments:e,thetaStart:n,thetaLength:i},e=Math.max(3,e);const s=[],r=[],a=[],l=[],c=new D,d=new At;r.push(0,0,0),a.push(0,0,1),l.push(.5,.5);for(let p=0,m=3;p<=e;p++,m+=3){const g=n+p/e*i;c.x=t*Math.cos(g),c.y=t*Math.sin(g),r.push(c.x,c.y,c.z),a.push(0,0,1),d.x=(r[m]/t+1)/2,d.y=(r[m+1]/t+1)/2,l.push(d.x,d.y)}for(let p=1;p<=e;p++)s.push(p,p+1,0);this.setIndex(s),this.setAttribute("position",new Ht(r,3)),this.setAttribute("normal",new Ht(a,3)),this.setAttribute("uv",new Ht(l,2))}copy(t){return super.copy(t),this.parameters=Object.assign({},t.parameters),this}static fromJSON(t){return new jo(t.radius,t.segments,t.thetaStart,t.thetaLength)}}class ma extends Se{constructor(t=1,e=1,n=1,i=32,s=1,r=!1,a=0,l=Math.PI*2){super(),this.type="CylinderGeometry",this.parameters={radiusTop:t,radiusBottom:e,height:n,radialSegments:i,heightSegments:s,openEnded:r,thetaStart:a,thetaLength:l};const c=this;i=Math.floor(i),s=Math.floor(s);const d=[],p=[],m=[],g=[];let _=0;const y=[],E=n/2;let A=0;U(),r===!1&&(t>0&&P(!0),e>0&&P(!1)),this.setIndex(d),this.setAttribute("position",new Ht(p,3)),this.setAttribute("normal",new Ht(m,3)),this.setAttribute("uv",new Ht(g,2));function U(){const F=new D,$=new D;let st=0;const ut=(e-t)/n;for(let at=0;at<=s;at++){const Mt=[],Rt=at/s,Qt=Rt*(e-t)+t;for(let ye=0;ye<=i;ye++){const we=ye/i,We=we*l+a,Ge=Math.sin(We),Sn=Math.cos(We);$.x=Qt*Ge,$.y=-Rt*n+E,$.z=Qt*Sn,p.push($.x,$.y,$.z),F.set(Ge,ut,Sn).normalize(),m.push(F.x,F.y,F.z),g.push(we,1-Rt),Mt.push(_++)}y.push(Mt)}for(let at=0;at<i;at++)for(let Mt=0;Mt<s;Mt++){const Rt=y[Mt][at],Qt=y[Mt+1][at],ye=y[Mt+1][at+1],we=y[Mt][at+1];(t>0||Mt!==0)&&(d.push(Rt,Qt,we),st+=3),(e>0||Mt!==s-1)&&(d.push(Qt,ye,we),st+=3)}c.addGroup(A,st,0),A+=st}function P(F){const $=_,st=new At,ut=new D;let at=0;const Mt=F===!0?t:e,Rt=F===!0?1:-1;for(let ye=1;ye<=i;ye++)p.push(0,E*Rt,0),m.push(0,Rt,0),g.push(.5,.5),_++;const Qt=_;for(let ye=0;ye<=i;ye++){const We=ye/i*l+a,Ge=Math.cos(We),Sn=Math.sin(We);ut.x=Mt*Sn,ut.y=E*Rt,ut.z=Mt*Ge,p.push(ut.x,ut.y,ut.z),m.push(0,Rt,0),st.x=Ge*.5+.5,st.y=Sn*.5*Rt+.5,g.push(st.x,st.y),_++}for(let ye=0;ye<i;ye++){const we=$+ye,We=Qt+ye;F===!0?d.push(We,We+1,we):d.push(We+1,We,we),at+=3}c.addGroup(A,at,F===!0?1:2),A+=at}}copy(t){return super.copy(t),this.parameters=Object.assign({},t.parameters),this}static fromJSON(t){return new ma(t.radiusTop,t.radiusBottom,t.height,t.radialSegments,t.heightSegments,t.openEnded,t.thetaStart,t.thetaLength)}}class ga extends ma{constructor(t=1,e=1,n=32,i=1,s=!1,r=0,a=Math.PI*2){super(0,t,e,n,i,s,r,a),this.type="ConeGeometry",this.parameters={radius:t,height:e,radialSegments:n,heightSegments:i,openEnded:s,thetaStart:r,thetaLength:a}}static fromJSON(t){return new ga(t.radius,t.height,t.radialSegments,t.heightSegments,t.openEnded,t.thetaStart,t.thetaLength)}}class cs extends Se{constructor(t=[],e=[],n=1,i=0){super(),this.type="PolyhedronGeometry",this.parameters={vertices:t,indices:e,radius:n,detail:i};const s=[],r=[];a(i),c(n),d(),this.setAttribute("position",new Ht(s,3)),this.setAttribute("normal",new Ht(s.slice(),3)),this.setAttribute("uv",new Ht(r,2)),i===0?this.computeVertexNormals():this.normalizeNormals();function a(U){const P=new D,F=new D,$=new D;for(let st=0;st<e.length;st+=3)g(e[st+0],P),g(e[st+1],F),g(e[st+2],$),l(P,F,$,U)}function l(U,P,F,$){const st=$+1,ut=[];for(let at=0;at<=st;at++){ut[at]=[];const Mt=U.clone().lerp(F,at/st),Rt=P.clone().lerp(F,at/st),Qt=st-at;for(let ye=0;ye<=Qt;ye++)ye===0&&at===st?ut[at][ye]=Mt:ut[at][ye]=Mt.clone().lerp(Rt,ye/Qt)}for(let at=0;at<st;at++)for(let Mt=0;Mt<2*(st-at)-1;Mt++){const Rt=Math.floor(Mt/2);Mt%2===0?(m(ut[at][Rt+1]),m(ut[at+1][Rt]),m(ut[at][Rt])):(m(ut[at][Rt+1]),m(ut[at+1][Rt+1]),m(ut[at+1][Rt]))}}function c(U){const P=new D;for(let F=0;F<s.length;F+=3)P.x=s[F+0],P.y=s[F+1],P.z=s[F+2],P.normalize().multiplyScalar(U),s[F+0]=P.x,s[F+1]=P.y,s[F+2]=P.z}function d(){const U=new D;for(let P=0;P<s.length;P+=3){U.x=s[P+0],U.y=s[P+1],U.z=s[P+2];const F=E(U)/2/Math.PI+.5,$=A(U)/Math.PI+.5;r.push(F,1-$)}_(),p()}function p(){for(let U=0;U<r.length;U+=6){const P=r[U+0],F=r[U+2],$=r[U+4],st=Math.max(P,F,$),ut=Math.min(P,F,$);st>.9&&ut<.1&&(P<.2&&(r[U+0]+=1),F<.2&&(r[U+2]+=1),$<.2&&(r[U+4]+=1))}}function m(U){s.push(U.x,U.y,U.z)}function g(U,P){const F=U*3;P.x=t[F+0],P.y=t[F+1],P.z=t[F+2]}function _(){const U=new D,P=new D,F=new D,$=new D,st=new At,ut=new At,at=new At;for(let Mt=0,Rt=0;Mt<s.length;Mt+=9,Rt+=6){U.set(s[Mt+0],s[Mt+1],s[Mt+2]),P.set(s[Mt+3],s[Mt+4],s[Mt+5]),F.set(s[Mt+6],s[Mt+7],s[Mt+8]),st.set(r[Rt+0],r[Rt+1]),ut.set(r[Rt+2],r[Rt+3]),at.set(r[Rt+4],r[Rt+5]),$.copy(U).add(P).add(F).divideScalar(3);const Qt=E($);y(st,Rt+0,U,Qt),y(ut,Rt+2,P,Qt),y(at,Rt+4,F,Qt)}}function y(U,P,F,$){$<0&&U.x===1&&(r[P]=U.x-1),F.x===0&&F.z===0&&(r[P]=$/2/Math.PI+.5)}function E(U){return Math.atan2(U.z,-U.x)}function A(U){return Math.atan2(-U.y,Math.sqrt(U.x*U.x+U.z*U.z))}}copy(t){return super.copy(t),this.parameters=Object.assign({},t.parameters),this}static fromJSON(t){return new cs(t.vertices,t.indices,t.radius,t.details)}}class tl extends cs{constructor(t=1,e=0){const n=(1+Math.sqrt(5))/2,i=1/n,s=[-1,-1,-1,-1,-1,1,-1,1,-1,-1,1,1,1,-1,-1,1,-1,1,1,1,-1,1,1,1,0,-i,-n,0,-i,n,0,i,-n,0,i,n,-i,-n,0,-i,n,0,i,-n,0,i,n,0,-n,0,-i,n,0,-i,-n,0,i,n,0,i],r=[3,11,7,3,7,15,3,15,13,7,19,17,7,17,6,7,6,15,17,4,8,17,8,10,17,10,6,8,0,16,8,16,2,8,2,10,0,12,1,0,1,18,0,18,16,6,10,2,6,2,13,6,13,15,2,16,18,2,18,3,2,3,13,18,1,9,18,9,11,18,11,3,4,14,12,4,12,0,4,0,8,11,9,5,11,5,19,11,19,7,19,5,14,19,14,4,19,4,17,1,12,14,1,14,5,1,5,9];super(s,r,t,e),this.type="DodecahedronGeometry",this.parameters={radius:t,detail:e}}static fromJSON(t){return new tl(t.radius,t.detail)}}const el=new D,nl=new D,Mh=new D,il=new Jn;class ip extends Se{constructor(t=null,e=1){if(super(),this.type="EdgesGeometry",this.parameters={geometry:t,thresholdAngle:e},t!==null){const i=Math.pow(10,4),s=Math.cos(As*e),r=t.getIndex(),a=t.getAttribute("position"),l=r?r.count:a.count,c=[0,0,0],d=["a","b","c"],p=new Array(3),m={},g=[];for(let _=0;_<l;_+=3){r?(c[0]=r.getX(_),c[1]=r.getX(_+1),c[2]=r.getX(_+2)):(c[0]=_,c[1]=_+1,c[2]=_+2);const{a:y,b:E,c:A}=il;if(y.fromBufferAttribute(a,c[0]),E.fromBufferAttribute(a,c[1]),A.fromBufferAttribute(a,c[2]),il.getNormal(Mh),p[0]=`${Math.round(y.x*i)},${Math.round(y.y*i)},${Math.round(y.z*i)}`,p[1]=`${Math.round(E.x*i)},${Math.round(E.y*i)},${Math.round(E.z*i)}`,p[2]=`${Math.round(A.x*i)},${Math.round(A.y*i)},${Math.round(A.z*i)}`,!(p[0]===p[1]||p[1]===p[2]||p[2]===p[0]))for(let U=0;U<3;U++){const P=(U+1)%3,F=p[U],$=p[P],st=il[d[U]],ut=il[d[P]],at=`${F}_${$}`,Mt=`${$}_${F}`;Mt in m&&m[Mt]?(Mh.dot(m[Mt].normal)<=s&&(g.push(st.x,st.y,st.z),g.push(ut.x,ut.y,ut.z)),m[Mt]=null):at in m||(m[at]={index0:c[U],index1:c[P],normal:Mh.clone()})}}for(const _ in m)if(m[_]){const{index0:y,index1:E}=m[_];el.fromBufferAttribute(a,y),nl.fromBufferAttribute(a,E),g.push(el.x,el.y,el.z),g.push(nl.x,nl.y,nl.z)}this.setAttribute("position",new Ht(g,3))}}copy(t){return super.copy(t),this.parameters=Object.assign({},t.parameters),this}}class bi{constructor(){this.type="Curve",this.arcLengthDivisions=200,this.needsUpdate=!1,this.cacheArcLengths=null}getPoint(){console.warn("THREE.Curve: .getPoint() not implemented.")}getPointAt(t,e){const n=this.getUtoTmapping(t);return this.getPoint(n,e)}getPoints(t=5){const e=[];for(let n=0;n<=t;n++)e.push(this.getPoint(n/t));return e}getSpacedPoints(t=5){const e=[];for(let n=0;n<=t;n++)e.push(this.getPointAt(n/t));return e}getLength(){const t=this.getLengths();return t[t.length-1]}getLengths(t=this.arcLengthDivisions){if(this.cacheArcLengths&&this.cacheArcLengths.length===t+1&&!this.needsUpdate)return this.cacheArcLengths;this.needsUpdate=!1;const e=[];let n,i=this.getPoint(0),s=0;e.push(0);for(let r=1;r<=t;r++)n=this.getPoint(r/t),s+=n.distanceTo(i),e.push(s),i=n;return this.cacheArcLengths=e,e}updateArcLengths(){this.needsUpdate=!0,this.getLengths()}getUtoTmapping(t,e=null){const n=this.getLengths();let i=0;const s=n.length;let r;e?r=e:r=t*n[s-1];let a=0,l=s-1,c;for(;a<=l;)if(i=Math.floor(a+(l-a)/2),c=n[i]-r,c<0)a=i+1;else if(c>0)l=i-1;else{l=i;break}if(i=l,n[i]===r)return i/(s-1);const d=n[i],m=n[i+1]-d,g=(r-d)/m;return(i+g)/(s-1)}getTangent(t,e){let i=t-1e-4,s=t+1e-4;i<0&&(i=0),s>1&&(s=1);const r=this.getPoint(i),a=this.getPoint(s),l=e||(r.isVector2?new At:new D);return l.copy(a).sub(r).normalize(),l}getTangentAt(t,e){const n=this.getUtoTmapping(t);return this.getTangent(n,e)}computeFrenetFrames(t,e=!1){const n=new D,i=[],s=[],r=[],a=new D,l=new ge;for(let g=0;g<=t;g++){const _=g/t;i[g]=this.getTangentAt(_,new D)}s[0]=new D,r[0]=new D;let c=Number.MAX_VALUE;const d=Math.abs(i[0].x),p=Math.abs(i[0].y),m=Math.abs(i[0].z);d<=c&&(c=d,n.set(1,0,0)),p<=c&&(c=p,n.set(0,1,0)),m<=c&&n.set(0,0,1),a.crossVectors(i[0],n).normalize(),s[0].crossVectors(i[0],a),r[0].crossVectors(i[0],s[0]);for(let g=1;g<=t;g++){if(s[g]=s[g-1].clone(),r[g]=r[g-1].clone(),a.crossVectors(i[g-1],i[g]),a.length()>Number.EPSILON){a.normalize();const _=Math.acos(he(i[g-1].dot(i[g]),-1,1));s[g].applyMatrix4(l.makeRotationAxis(a,_))}r[g].crossVectors(i[g],s[g])}if(e===!0){let g=Math.acos(he(s[0].dot(s[t]),-1,1));g/=t,i[0].dot(a.crossVectors(s[0],s[t]))>0&&(g=-g);for(let _=1;_<=t;_++)s[_].applyMatrix4(l.makeRotationAxis(i[_],g*_)),r[_].crossVectors(i[_],s[_])}return{tangents:i,normals:s,binormals:r}}clone(){return new this.constructor().copy(this)}copy(t){return this.arcLengthDivisions=t.arcLengthDivisions,this}toJSON(){const t={metadata:{version:4.7,type:"Curve",generator:"Curve.toJSON"}};return t.arcLengthDivisions=this.arcLengthDivisions,t.type=this.type,t}fromJSON(t){return this.arcLengthDivisions=t.arcLengthDivisions,this}}class sl extends bi{constructor(t=0,e=0,n=1,i=1,s=0,r=Math.PI*2,a=!1,l=0){super(),this.isEllipseCurve=!0,this.type="EllipseCurve",this.aX=t,this.aY=e,this.xRadius=n,this.yRadius=i,this.aStartAngle=s,this.aEndAngle=r,this.aClockwise=a,this.aRotation=l}getPoint(t,e=new At){const n=e,i=Math.PI*2;let s=this.aEndAngle-this.aStartAngle;const r=Math.abs(s)<Number.EPSILON;for(;s<0;)s+=i;for(;s>i;)s-=i;s<Number.EPSILON&&(r?s=0:s=i),this.aClockwise===!0&&!r&&(s===i?s=-i:s=s-i);const a=this.aStartAngle+t*s;let l=this.aX+this.xRadius*Math.cos(a),c=this.aY+this.yRadius*Math.sin(a);if(this.aRotation!==0){const d=Math.cos(this.aRotation),p=Math.sin(this.aRotation),m=l-this.aX,g=c-this.aY;l=m*d-g*p+this.aX,c=m*p+g*d+this.aY}return n.set(l,c)}copy(t){return super.copy(t),this.aX=t.aX,this.aY=t.aY,this.xRadius=t.xRadius,this.yRadius=t.yRadius,this.aStartAngle=t.aStartAngle,this.aEndAngle=t.aEndAngle,this.aClockwise=t.aClockwise,this.aRotation=t.aRotation,this}toJSON(){const t=super.toJSON();return t.aX=this.aX,t.aY=this.aY,t.xRadius=this.xRadius,t.yRadius=this.yRadius,t.aStartAngle=this.aStartAngle,t.aEndAngle=this.aEndAngle,t.aClockwise=this.aClockwise,t.aRotation=this.aRotation,t}fromJSON(t){return super.fromJSON(t),this.aX=t.aX,this.aY=t.aY,this.xRadius=t.xRadius,this.yRadius=t.yRadius,this.aStartAngle=t.aStartAngle,this.aEndAngle=t.aEndAngle,this.aClockwise=t.aClockwise,this.aRotation=t.aRotation,this}}class sp extends sl{constructor(t,e,n,i,s,r){super(t,e,n,n,i,s,r),this.isArcCurve=!0,this.type="ArcCurve"}}function Sh(){let u=0,t=0,e=0,n=0;function i(s,r,a,l){u=s,t=a,e=-3*s+3*r-2*a-l,n=2*s-2*r+a+l}return{initCatmullRom:function(s,r,a,l,c){i(r,a,c*(a-s),c*(l-r))},initNonuniformCatmullRom:function(s,r,a,l,c,d,p){let m=(r-s)/c-(a-s)/(c+d)+(a-r)/d,g=(a-r)/d-(l-r)/(d+p)+(l-a)/p;m*=d,g*=d,i(r,a,m,g)},calc:function(s){const r=s*s,a=r*s;return u+t*s+e*r+n*a}}}const rl=new D,bh=new Sh,Th=new Sh,Eh=new Sh;class rp extends bi{constructor(t=[],e=!1,n="centripetal",i=.5){super(),this.isCatmullRomCurve3=!0,this.type="CatmullRomCurve3",this.points=t,this.closed=e,this.curveType=n,this.tension=i}getPoint(t,e=new D){const n=e,i=this.points,s=i.length,r=(s-(this.closed?0:1))*t;let a=Math.floor(r),l=r-a;this.closed?a+=a>0?0:(Math.floor(Math.abs(a)/s)+1)*s:l===0&&a===s-1&&(a=s-2,l=1);let c,d;this.closed||a>0?c=i[(a-1)%s]:(rl.subVectors(i[0],i[1]).add(i[0]),c=rl);const p=i[a%s],m=i[(a+1)%s];if(this.closed||a+2<s?d=i[(a+2)%s]:(rl.subVectors(i[s-1],i[s-2]).add(i[s-1]),d=rl),this.curveType==="centripetal"||this.curveType==="chordal"){const g=this.curveType==="chordal"?.5:.25;let _=Math.pow(c.distanceToSquared(p),g),y=Math.pow(p.distanceToSquared(m),g),E=Math.pow(m.distanceToSquared(d),g);y<1e-4&&(y=1),_<1e-4&&(_=y),E<1e-4&&(E=y),bh.initNonuniformCatmullRom(c.x,p.x,m.x,d.x,_,y,E),Th.initNonuniformCatmullRom(c.y,p.y,m.y,d.y,_,y,E),Eh.initNonuniformCatmullRom(c.z,p.z,m.z,d.z,_,y,E)}else this.curveType==="catmullrom"&&(bh.initCatmullRom(c.x,p.x,m.x,d.x,this.tension),Th.initCatmullRom(c.y,p.y,m.y,d.y,this.tension),Eh.initCatmullRom(c.z,p.z,m.z,d.z,this.tension));return n.set(bh.calc(l),Th.calc(l),Eh.calc(l)),n}copy(t){super.copy(t),this.points=[];for(let e=0,n=t.points.length;e<n;e++){const i=t.points[e];this.points.push(i.clone())}return this.closed=t.closed,this.curveType=t.curveType,this.tension=t.tension,this}toJSON(){const t=super.toJSON();t.points=[];for(let e=0,n=this.points.length;e<n;e++){const i=this.points[e];t.points.push(i.toArray())}return t.closed=this.closed,t.curveType=this.curveType,t.tension=this.tension,t}fromJSON(t){super.fromJSON(t),this.points=[];for(let e=0,n=t.points.length;e<n;e++){const i=t.points[e];this.points.push(new D().fromArray(i))}return this.closed=t.closed,this.curveType=t.curveType,this.tension=t.tension,this}}function ap(u,t,e,n,i){const s=(n-t)*.5,r=(i-e)*.5,a=u*u,l=u*a;return(2*e-2*n+s+r)*l+(-3*e+3*n-2*s-r)*a+s*u+e}function Uy(u,t){const e=1-u;return e*e*t}function Ny(u,t){return 2*(1-u)*u*t}function Fy(u,t){return u*u*t}function _a(u,t,e,n){return Uy(u,t)+Ny(u,e)+Fy(u,n)}function Oy(u,t){const e=1-u;return e*e*e*t}function By(u,t){const e=1-u;return 3*e*e*u*t}function zy(u,t){return 3*(1-u)*u*u*t}function ky(u,t){return u*u*u*t}function xa(u,t,e,n,i){return Oy(u,t)+By(u,e)+zy(u,n)+ky(u,i)}class Ah extends bi{constructor(t=new At,e=new At,n=new At,i=new At){super(),this.isCubicBezierCurve=!0,this.type="CubicBezierCurve",this.v0=t,this.v1=e,this.v2=n,this.v3=i}getPoint(t,e=new At){const n=e,i=this.v0,s=this.v1,r=this.v2,a=this.v3;return n.set(xa(t,i.x,s.x,r.x,a.x),xa(t,i.y,s.y,r.y,a.y)),n}copy(t){return super.copy(t),this.v0.copy(t.v0),this.v1.copy(t.v1),this.v2.copy(t.v2),this.v3.copy(t.v3),this}toJSON(){const t=super.toJSON();return t.v0=this.v0.toArray(),t.v1=this.v1.toArray(),t.v2=this.v2.toArray(),t.v3=this.v3.toArray(),t}fromJSON(t){return super.fromJSON(t),this.v0.fromArray(t.v0),this.v1.fromArray(t.v1),this.v2.fromArray(t.v2),this.v3.fromArray(t.v3),this}}class op extends bi{constructor(t=new D,e=new D,n=new D,i=new D){super(),this.isCubicBezierCurve3=!0,this.type="CubicBezierCurve3",this.v0=t,this.v1=e,this.v2=n,this.v3=i}getPoint(t,e=new D){const n=e,i=this.v0,s=this.v1,r=this.v2,a=this.v3;return n.set(xa(t,i.x,s.x,r.x,a.x),xa(t,i.y,s.y,r.y,a.y),xa(t,i.z,s.z,r.z,a.z)),n}copy(t){return super.copy(t),this.v0.copy(t.v0),this.v1.copy(t.v1),this.v2.copy(t.v2),this.v3.copy(t.v3),this}toJSON(){const t=super.toJSON();return t.v0=this.v0.toArray(),t.v1=this.v1.toArray(),t.v2=this.v2.toArray(),t.v3=this.v3.toArray(),t}fromJSON(t){return super.fromJSON(t),this.v0.fromArray(t.v0),this.v1.fromArray(t.v1),this.v2.fromArray(t.v2),this.v3.fromArray(t.v3),this}}class wh extends bi{constructor(t=new At,e=new At){super(),this.isLineCurve=!0,this.type="LineCurve",this.v1=t,this.v2=e}getPoint(t,e=new At){const n=e;return t===1?n.copy(this.v2):(n.copy(this.v2).sub(this.v1),n.multiplyScalar(t).add(this.v1)),n}getPointAt(t,e){return this.getPoint(t,e)}getTangent(t,e=new At){return e.subVectors(this.v2,this.v1).normalize()}getTangentAt(t,e){return this.getTangent(t,e)}copy(t){return super.copy(t),this.v1.copy(t.v1),this.v2.copy(t.v2),this}toJSON(){const t=super.toJSON();return t.v1=this.v1.toArray(),t.v2=this.v2.toArray(),t}fromJSON(t){return super.fromJSON(t),this.v1.fromArray(t.v1),this.v2.fromArray(t.v2),this}}class lp extends bi{constructor(t=new D,e=new D){super(),this.isLineCurve3=!0,this.type="LineCurve3",this.v1=t,this.v2=e}getPoint(t,e=new D){const n=e;return t===1?n.copy(this.v2):(n.copy(this.v2).sub(this.v1),n.multiplyScalar(t).add(this.v1)),n}getPointAt(t,e){return this.getPoint(t,e)}getTangent(t,e=new D){return e.subVectors(this.v2,this.v1).normalize()}getTangentAt(t,e){return this.getTangent(t,e)}copy(t){return super.copy(t),this.v1.copy(t.v1),this.v2.copy(t.v2),this}toJSON(){const t=super.toJSON();return t.v1=this.v1.toArray(),t.v2=this.v2.toArray(),t}fromJSON(t){return super.fromJSON(t),this.v1.fromArray(t.v1),this.v2.fromArray(t.v2),this}}class Ch extends bi{constructor(t=new At,e=new At,n=new At){super(),this.isQuadraticBezierCurve=!0,this.type="QuadraticBezierCurve",this.v0=t,this.v1=e,this.v2=n}getPoint(t,e=new At){const n=e,i=this.v0,s=this.v1,r=this.v2;return n.set(_a(t,i.x,s.x,r.x),_a(t,i.y,s.y,r.y)),n}copy(t){return super.copy(t),this.v0.copy(t.v0),this.v1.copy(t.v1),this.v2.copy(t.v2),this}toJSON(){const t=super.toJSON();return t.v0=this.v0.toArray(),t.v1=this.v1.toArray(),t.v2=this.v2.toArray(),t}fromJSON(t){return super.fromJSON(t),this.v0.fromArray(t.v0),this.v1.fromArray(t.v1),this.v2.fromArray(t.v2),this}}class Rh extends bi{constructor(t=new D,e=new D,n=new D){super(),this.isQuadraticBezierCurve3=!0,this.type="QuadraticBezierCurve3",this.v0=t,this.v1=e,this.v2=n}getPoint(t,e=new D){const n=e,i=this.v0,s=this.v1,r=this.v2;return n.set(_a(t,i.x,s.x,r.x),_a(t,i.y,s.y,r.y),_a(t,i.z,s.z,r.z)),n}copy(t){return super.copy(t),this.v0.copy(t.v0),this.v1.copy(t.v1),this.v2.copy(t.v2),this}toJSON(){const t=super.toJSON();return t.v0=this.v0.toArray(),t.v1=this.v1.toArray(),t.v2=this.v2.toArray(),t}fromJSON(t){return super.fromJSON(t),this.v0.fromArray(t.v0),this.v1.fromArray(t.v1),this.v2.fromArray(t.v2),this}}class Ih extends bi{constructor(t=[]){super(),this.isSplineCurve=!0,this.type="SplineCurve",this.points=t}getPoint(t,e=new At){const n=e,i=this.points,s=(i.length-1)*t,r=Math.floor(s),a=s-r,l=i[r===0?r:r-1],c=i[r],d=i[r>i.length-2?i.length-1:r+1],p=i[r>i.length-3?i.length-1:r+2];return n.set(ap(a,l.x,c.x,d.x,p.x),ap(a,l.y,c.y,d.y,p.y)),n}copy(t){super.copy(t),this.points=[];for(let e=0,n=t.points.length;e<n;e++){const i=t.points[e];this.points.push(i.clone())}return this}toJSON(){const t=super.toJSON();t.points=[];for(let e=0,n=this.points.length;e<n;e++){const i=this.points[e];t.points.push(i.toArray())}return t}fromJSON(t){super.fromJSON(t),this.points=[];for(let e=0,n=t.points.length;e<n;e++){const i=t.points[e];this.points.push(new At().fromArray(i))}return this}}var al=Object.freeze({__proto__:null,ArcCurve:sp,CatmullRomCurve3:rp,CubicBezierCurve:Ah,CubicBezierCurve3:op,EllipseCurve:sl,LineCurve:wh,LineCurve3:lp,QuadraticBezierCurve:Ch,QuadraticBezierCurve3:Rh,SplineCurve:Ih});class cp extends bi{constructor(){super(),this.type="CurvePath",this.curves=[],this.autoClose=!1}add(t){this.curves.push(t)}closePath(){const t=this.curves[0].getPoint(0),e=this.curves[this.curves.length-1].getPoint(1);if(!t.equals(e)){const n=t.isVector2===!0?"LineCurve":"LineCurve3";this.curves.push(new al[n](e,t))}return this}getPoint(t,e){const n=t*this.getLength(),i=this.getCurveLengths();let s=0;for(;s<i.length;){if(i[s]>=n){const r=i[s]-n,a=this.curves[s],l=a.getLength(),c=l===0?0:1-r/l;return a.getPointAt(c,e)}s++}return null}getLength(){const t=this.getCurveLengths();return t[t.length-1]}updateArcLengths(){this.needsUpdate=!0,this.cacheLengths=null,this.getCurveLengths()}getCurveLengths(){if(this.cacheLengths&&this.cacheLengths.length===this.curves.length)return this.cacheLengths;const t=[];let e=0;for(let n=0,i=this.curves.length;n<i;n++)e+=this.curves[n].getLength(),t.push(e);return this.cacheLengths=t,t}getSpacedPoints(t=40){const e=[];for(let n=0;n<=t;n++)e.push(this.getPoint(n/t));return this.autoClose&&e.push(e[0]),e}getPoints(t=12){const e=[];let n;for(let i=0,s=this.curves;i<s.length;i++){const r=s[i],a=r.isEllipseCurve?t*2:r.isLineCurve||r.isLineCurve3?1:r.isSplineCurve?t*r.points.length:t,l=r.getPoints(a);for(let c=0;c<l.length;c++){const d=l[c];n&&n.equals(d)||(e.push(d),n=d)}}return this.autoClose&&e.length>1&&!e[e.length-1].equals(e[0])&&e.push(e[0]),e}copy(t){super.copy(t),this.curves=[];for(let e=0,n=t.curves.length;e<n;e++){const i=t.curves[e];this.curves.push(i.clone())}return this.autoClose=t.autoClose,this}toJSON(){const t=super.toJSON();t.autoClose=this.autoClose,t.curves=[];for(let e=0,n=this.curves.length;e<n;e++){const i=this.curves[e];t.curves.push(i.toJSON())}return t}fromJSON(t){super.fromJSON(t),this.autoClose=t.autoClose,this.curves=[];for(let e=0,n=t.curves.length;e<n;e++){const i=t.curves[e];this.curves.push(new al[i.type]().fromJSON(i))}return this}}class ol extends cp{constructor(t){super(),this.type="Path",this.currentPoint=new At,t&&this.setFromPoints(t)}setFromPoints(t){this.moveTo(t[0].x,t[0].y);for(let e=1,n=t.length;e<n;e++)this.lineTo(t[e].x,t[e].y);return this}moveTo(t,e){return this.currentPoint.set(t,e),this}lineTo(t,e){const n=new wh(this.currentPoint.clone(),new At(t,e));return this.curves.push(n),this.currentPoint.set(t,e),this}quadraticCurveTo(t,e,n,i){const s=new Ch(this.currentPoint.clone(),new At(t,e),new At(n,i));return this.curves.push(s),this.currentPoint.set(n,i),this}bezierCurveTo(t,e,n,i,s,r){const a=new Ah(this.currentPoint.clone(),new At(t,e),new At(n,i),new At(s,r));return this.curves.push(a),this.currentPoint.set(s,r),this}splineThru(t){const e=[this.currentPoint.clone()].concat(t),n=new Ih(e);return this.curves.push(n),this.currentPoint.copy(t[t.length-1]),this}arc(t,e,n,i,s,r){const a=this.currentPoint.x,l=this.currentPoint.y;return this.absarc(t+a,e+l,n,i,s,r),this}absarc(t,e,n,i,s,r){return this.absellipse(t,e,n,n,i,s,r),this}ellipse(t,e,n,i,s,r,a,l){const c=this.currentPoint.x,d=this.currentPoint.y;return this.absellipse(t+c,e+d,n,i,s,r,a,l),this}absellipse(t,e,n,i,s,r,a,l){const c=new sl(t,e,n,i,s,r,a,l);if(this.curves.length>0){const p=c.getPoint(0);p.equals(this.currentPoint)||this.lineTo(p.x,p.y)}this.curves.push(c);const d=c.getPoint(1);return this.currentPoint.copy(d),this}copy(t){return super.copy(t),this.currentPoint.copy(t.currentPoint),this}toJSON(){const t=super.toJSON();return t.currentPoint=this.currentPoint.toArray(),t}fromJSON(t){return super.fromJSON(t),this.currentPoint.fromArray(t.currentPoint),this}}class Fs extends ol{constructor(t){super(t),this.uuid=ni(),this.type="Shape",this.holes=[]}getPointsHoles(t){const e=[];for(let n=0,i=this.holes.length;n<i;n++)e[n]=this.holes[n].getPoints(t);return e}extractPoints(t){return{shape:this.getPoints(t),holes:this.getPointsHoles(t)}}copy(t){super.copy(t),this.holes=[];for(let e=0,n=t.holes.length;e<n;e++){const i=t.holes[e];this.holes.push(i.clone())}return this}toJSON(){const t=super.toJSON();t.uuid=this.uuid,t.holes=[];for(let e=0,n=this.holes.length;e<n;e++){const i=this.holes[e];t.holes.push(i.toJSON())}return t}fromJSON(t){super.fromJSON(t),this.uuid=t.uuid,this.holes=[];for(let e=0,n=t.holes.length;e<n;e++){const i=t.holes[e];this.holes.push(new ol().fromJSON(i))}return this}}function Vy(u,t,e=2){const n=t&&t.length,i=n?t[0]*e:u.length;let s=hp(u,0,i,e,!0);const r=[];if(!s||s.next===s.prev)return r;let a,l,c;if(n&&(s=qy(u,t,s,e)),u.length>80*e){a=1/0,l=1/0;let d=-1/0,p=-1/0;for(let m=e;m<i;m+=e){const g=u[m],_=u[m+1];g<a&&(a=g),_<l&&(l=_),g>d&&(d=g),_>p&&(p=_)}c=Math.max(d-a,p-l),c=c!==0?32767/c:0}return va(s,r,e,a,l,c,0),r}function hp(u,t,e,n,i){let s;if(i===iM(u,t,e,n)>0)for(let r=t;r<e;r+=n)s=pp(r/n|0,u[r],u[r+1],s);else for(let r=e-n;r>=t;r-=n)s=pp(r/n|0,u[r],u[r+1],s);return s&&Ir(s,s.next)&&(Sa(s),s=s.next),s}function Os(u,t){if(!u)return u;t||(t=u);let e=u,n;do if(n=!1,!e.steiner&&(Ir(e,e.next)||sn(e.prev,e,e.next)===0)){if(Sa(e),e=t=e.prev,e===e.next)break;n=!0}else e=e.next;while(n||e!==t);return t}function va(u,t,e,n,i,s,r){if(!u)return;!r&&s&&Ky(u,n,i,s);let a=u;for(;u.prev!==u.next;){const l=u.prev,c=u.next;if(s?Gy(u,n,i,s):Hy(u)){t.push(l.i,u.i,c.i),Sa(u),u=c.next,a=c.next;continue}if(u=c,u===a){r?r===1?(u=Wy(Os(u),t),va(u,t,e,n,i,s,2)):r===2&&Xy(u,t,e,n,i,s):va(Os(u),t,e,n,i,s,1);break}}}function Hy(u){const t=u.prev,e=u,n=u.next;if(sn(t,e,n)>=0)return!1;const i=t.x,s=e.x,r=n.x,a=t.y,l=e.y,c=n.y,d=Math.min(i,s,r),p=Math.min(a,l,c),m=Math.max(i,s,r),g=Math.max(a,l,c);let _=n.next;for(;_!==t;){if(_.x>=d&&_.x<=m&&_.y>=p&&_.y<=g&&ya(i,a,s,l,r,c,_.x,_.y)&&sn(_.prev,_,_.next)>=0)return!1;_=_.next}return!0}function Gy(u,t,e,n){const i=u.prev,s=u,r=u.next;if(sn(i,s,r)>=0)return!1;const a=i.x,l=s.x,c=r.x,d=i.y,p=s.y,m=r.y,g=Math.min(a,l,c),_=Math.min(d,p,m),y=Math.max(a,l,c),E=Math.max(d,p,m),A=Ph(g,_,t,e,n),U=Ph(y,E,t,e,n);let P=u.prevZ,F=u.nextZ;for(;P&&P.z>=A&&F&&F.z<=U;){if(P.x>=g&&P.x<=y&&P.y>=_&&P.y<=E&&P!==i&&P!==r&&ya(a,d,l,p,c,m,P.x,P.y)&&sn(P.prev,P,P.next)>=0||(P=P.prevZ,F.x>=g&&F.x<=y&&F.y>=_&&F.y<=E&&F!==i&&F!==r&&ya(a,d,l,p,c,m,F.x,F.y)&&sn(F.prev,F,F.next)>=0))return!1;F=F.nextZ}for(;P&&P.z>=A;){if(P.x>=g&&P.x<=y&&P.y>=_&&P.y<=E&&P!==i&&P!==r&&ya(a,d,l,p,c,m,P.x,P.y)&&sn(P.prev,P,P.next)>=0)return!1;P=P.prevZ}for(;F&&F.z<=U;){if(F.x>=g&&F.x<=y&&F.y>=_&&F.y<=E&&F!==i&&F!==r&&ya(a,d,l,p,c,m,F.x,F.y)&&sn(F.prev,F,F.next)>=0)return!1;F=F.nextZ}return!0}function Wy(u,t){let e=u;do{const n=e.prev,i=e.next.next;!Ir(n,i)&&dp(n,e,e.next,i)&&Ma(n,i)&&Ma(i,n)&&(t.push(n.i,e.i,i.i),Sa(e),Sa(e.next),e=u=i),e=e.next}while(e!==u);return Os(e)}function Xy(u,t,e,n,i,s){let r=u;do{let a=r.next.next;for(;a!==r.prev;){if(r.i!==a.i&&tM(r,a)){let l=fp(r,a);r=Os(r,r.next),l=Os(l,l.next),va(r,t,e,n,i,s,0),va(l,t,e,n,i,s,0);return}a=a.next}r=r.next}while(r!==u)}function qy(u,t,e,n){const i=[];for(let s=0,r=t.length;s<r;s++){const a=t[s]*n,l=s<r-1?t[s+1]*n:u.length,c=hp(u,a,l,n,!1);c===c.next&&(c.steiner=!0),i.push(jy(c))}i.sort(Yy);for(let s=0;s<i.length;s++)e=Zy(i[s],e);return e}function Yy(u,t){let e=u.x-t.x;if(e===0&&(e=u.y-t.y,e===0)){const n=(u.next.y-u.y)/(u.next.x-u.x),i=(t.next.y-t.y)/(t.next.x-t.x);e=n-i}return e}function Zy(u,t){const e=$y(u,t);if(!e)return t;const n=fp(e,u);return Os(n,n.next),Os(e,e.next)}function $y(u,t){let e=t;const n=u.x,i=u.y;let s=-1/0,r;if(Ir(u,e))return e;do{if(Ir(u,e.next))return e.next;if(i<=e.y&&i>=e.next.y&&e.next.y!==e.y){const p=e.x+(i-e.y)*(e.next.x-e.x)/(e.next.y-e.y);if(p<=n&&p>s&&(s=p,r=e.x<e.next.x?e:e.next,p===n))return r}e=e.next}while(e!==t);if(!r)return null;const a=r,l=r.x,c=r.y;let d=1/0;e=r;do{if(n>=e.x&&e.x>=l&&n!==e.x&&up(i<c?n:s,i,l,c,i<c?s:n,i,e.x,e.y)){const p=Math.abs(i-e.y)/(n-e.x);Ma(e,u)&&(p<d||p===d&&(e.x>r.x||e.x===r.x&&Jy(r,e)))&&(r=e,d=p)}e=e.next}while(e!==a);return r}function Jy(u,t){return sn(u.prev,u,t.prev)<0&&sn(t.next,u,u.next)<0}function Ky(u,t,e,n){let i=u;do i.z===0&&(i.z=Ph(i.x,i.y,t,e,n)),i.prevZ=i.prev,i.nextZ=i.next,i=i.next;while(i!==u);i.prevZ.nextZ=null,i.prevZ=null,Qy(i)}function Qy(u){let t,e=1;do{let n=u,i;u=null;let s=null;for(t=0;n;){t++;let r=n,a=0;for(let c=0;c<e&&(a++,r=r.nextZ,!!r);c++);let l=e;for(;a>0||l>0&&r;)a!==0&&(l===0||!r||n.z<=r.z)?(i=n,n=n.nextZ,a--):(i=r,r=r.nextZ,l--),s?s.nextZ=i:u=i,i.prevZ=s,s=i;n=r}s.nextZ=null,e*=2}while(t>1);return u}function Ph(u,t,e,n,i){return u=(u-e)*i|0,t=(t-n)*i|0,u=(u|u<<8)&16711935,u=(u|u<<4)&252645135,u=(u|u<<2)&858993459,u=(u|u<<1)&1431655765,t=(t|t<<8)&16711935,t=(t|t<<4)&252645135,t=(t|t<<2)&858993459,t=(t|t<<1)&1431655765,u|t<<1}function jy(u){let t=u,e=u;do(t.x<e.x||t.x===e.x&&t.y<e.y)&&(e=t),t=t.next;while(t!==u);return e}function up(u,t,e,n,i,s,r,a){return(i-r)*(t-a)>=(u-r)*(s-a)&&(u-r)*(n-a)>=(e-r)*(t-a)&&(e-r)*(s-a)>=(i-r)*(n-a)}function ya(u,t,e,n,i,s,r,a){return!(u===r&&t===a)&&up(u,t,e,n,i,s,r,a)}function tM(u,t){return u.next.i!==t.i&&u.prev.i!==t.i&&!eM(u,t)&&(Ma(u,t)&&Ma(t,u)&&nM(u,t)&&(sn(u.prev,u,t.prev)||sn(u,t.prev,t))||Ir(u,t)&&sn(u.prev,u,u.next)>0&&sn(t.prev,t,t.next)>0)}function sn(u,t,e){return(t.y-u.y)*(e.x-t.x)-(t.x-u.x)*(e.y-t.y)}function Ir(u,t){return u.x===t.x&&u.y===t.y}function dp(u,t,e,n){const i=cl(sn(u,t,e)),s=cl(sn(u,t,n)),r=cl(sn(e,n,u)),a=cl(sn(e,n,t));return!!(i!==s&&r!==a||i===0&&ll(u,e,t)||s===0&&ll(u,n,t)||r===0&&ll(e,u,n)||a===0&&ll(e,t,n))}function ll(u,t,e){return t.x<=Math.max(u.x,e.x)&&t.x>=Math.min(u.x,e.x)&&t.y<=Math.max(u.y,e.y)&&t.y>=Math.min(u.y,e.y)}function cl(u){return u>0?1:u<0?-1:0}function eM(u,t){let e=u;do{if(e.i!==u.i&&e.next.i!==u.i&&e.i!==t.i&&e.next.i!==t.i&&dp(e,e.next,u,t))return!0;e=e.next}while(e!==u);return!1}function Ma(u,t){return sn(u.prev,u,u.next)<0?sn(u,t,u.next)>=0&&sn(u,u.prev,t)>=0:sn(u,t,u.prev)<0||sn(u,u.next,t)<0}function nM(u,t){let e=u,n=!1;const i=(u.x+t.x)/2,s=(u.y+t.y)/2;do e.y>s!=e.next.y>s&&e.next.y!==e.y&&i<(e.next.x-e.x)*(s-e.y)/(e.next.y-e.y)+e.x&&(n=!n),e=e.next;while(e!==u);return n}function fp(u,t){const e=Lh(u.i,u.x,u.y),n=Lh(t.i,t.x,t.y),i=u.next,s=t.prev;return u.next=t,t.prev=u,e.next=i,i.prev=e,n.next=e,e.prev=n,s.next=n,n.prev=s,n}function pp(u,t,e,n){const i=Lh(u,t,e);return n?(i.next=n.next,i.prev=n,n.next.prev=i,n.next=i):(i.prev=i,i.next=i),i}function Sa(u){u.next.prev=u.prev,u.prev.next=u.next,u.prevZ&&(u.prevZ.nextZ=u.nextZ),u.nextZ&&(u.nextZ.prevZ=u.prevZ)}function Lh(u,t,e){return{i:u,x:t,y:e,prev:null,next:null,z:0,prevZ:null,nextZ:null,steiner:!1}}function iM(u,t,e,n){let i=0;for(let s=t,r=e-n;s<e;s+=n)i+=(u[r]-u[s])*(u[s+1]+u[r+1]),r=s;return i}class sM{static triangulate(t,e,n=2){return Vy(t,e,n)}}class Ti{static area(t){const e=t.length;let n=0;for(let i=e-1,s=0;s<e;i=s++)n+=t[i].x*t[s].y-t[s].x*t[i].y;return n*.5}static isClockWise(t){return Ti.area(t)<0}static triangulateShape(t,e){const n=[],i=[],s=[];mp(t),gp(n,t);let r=t.length;e.forEach(mp);for(let l=0;l<e.length;l++)i.push(r),r+=e[l].length,gp(n,e[l]);const a=sM.triangulate(n,i);for(let l=0;l<a.length;l+=3)s.push(a.slice(l,l+3));return s}}function mp(u){const t=u.length;t>2&&u[t-1].equals(u[0])&&u.pop()}function gp(u,t){for(let e=0;e<t.length;e++)u.push(t[e].x),u.push(t[e].y)}class hl extends Se{constructor(t=new Fs([new At(.5,.5),new At(-.5,.5),new At(-.5,-.5),new At(.5,-.5)]),e={}){super(),this.type="ExtrudeGeometry",this.parameters={shapes:t,options:e},t=Array.isArray(t)?t:[t];const n=this,i=[],s=[];for(let a=0,l=t.length;a<l;a++){const c=t[a];r(c)}this.setAttribute("position",new Ht(i,3)),this.setAttribute("uv",new Ht(s,2)),this.computeVertexNormals();function r(a){const l=[],c=e.curveSegments!==void 0?e.curveSegments:12,d=e.steps!==void 0?e.steps:1,p=e.depth!==void 0?e.depth:1;let m=e.bevelEnabled!==void 0?e.bevelEnabled:!0,g=e.bevelThickness!==void 0?e.bevelThickness:.2,_=e.bevelSize!==void 0?e.bevelSize:g-.1,y=e.bevelOffset!==void 0?e.bevelOffset:0,E=e.bevelSegments!==void 0?e.bevelSegments:3;const A=e.extrudePath,U=e.UVGenerator!==void 0?e.UVGenerator:rM;let P,F=!1,$,st,ut,at;A&&(P=A.getSpacedPoints(d),F=!0,m=!1,$=A.computeFrenetFrames(d,!1),st=new D,ut=new D,at=new D),m||(E=0,g=0,_=0,y=0);const Mt=a.extractPoints(c);let Rt=Mt.shape;const Qt=Mt.holes;if(!Ti.isClockWise(Rt)){Rt=Rt.reverse();for(let Ft=0,kt=Qt.length;Ft<kt;Ft++){const Gt=Qt[Ft];Ti.isClockWise(Gt)&&(Qt[Ft]=Gt.reverse())}}function we(Ft){const Gt=10000000000000001e-36;let ie=Ft[0];for(let ee=1;ee<=Ft.length;ee++){const Fe=ee%Ft.length,Ee=Ft[Fe],tn=Ee.x-ie.x,rn=Ee.y-ie.y,bn=tn*tn+rn*rn,ai=Math.max(Math.abs(Ee.x),Math.abs(Ee.y),Math.abs(ie.x),Math.abs(ie.y)),Ys=Gt*ai*ai;if(bn<=Ys){Ft.splice(Fe,1),ee--;continue}ie=Ee}}we(Rt),Qt.forEach(we);const We=Qt.length,Ge=Rt;for(let Ft=0;Ft<We;Ft++){const kt=Qt[Ft];Rt=Rt.concat(kt)}function Sn(Ft,kt,Gt){return kt||console.error("THREE.ExtrudeGeometry: vec does not exist"),Ft.clone().addScaledVector(kt,Gt)}const In=Rt.length;function Ei(Ft,kt,Gt){let ie,ee,Fe;const Ee=Ft.x-kt.x,tn=Ft.y-kt.y,rn=Gt.x-Ft.x,bn=Gt.y-Ft.y,ai=Ee*Ee+tn*tn,Ys=Ee*bn-tn*rn;if(Math.abs(Ys)>Number.EPSILON){const oi=Math.sqrt(ai),xm=Math.sqrt(rn*rn+bn*bn),vm=kt.x-tn/oi,ym=kt.y+Ee/oi,RS=Gt.x-bn/xm,IS=Gt.y+rn/xm,Mm=((RS-vm)*bn-(IS-ym)*rn)/(Ee*bn-tn*rn);ie=vm+Ee*Mm-Ft.x,ee=ym+tn*Mm-Ft.y;const Sm=ie*ie+ee*ee;if(Sm<=2)return new At(ie,ee);Fe=Math.sqrt(Sm/2)}else{let oi=!1;Ee>Number.EPSILON?rn>Number.EPSILON&&(oi=!0):Ee<-Number.EPSILON?rn<-Number.EPSILON&&(oi=!0):Math.sign(tn)===Math.sign(bn)&&(oi=!0),oi?(ie=-tn,ee=Ee,Fe=Math.sqrt(ai)):(ie=Ee,ee=tn,Fe=Math.sqrt(ai/2))}return new At(ie/Fe,ee/Fe)}const on=[];for(let Ft=0,kt=Ge.length,Gt=kt-1,ie=Ft+1;Ft<kt;Ft++,Gt++,ie++)Gt===kt&&(Gt=0),ie===kt&&(ie=0),on[Ft]=Ei(Ge[Ft],Ge[Gt],Ge[ie]);const gn=[];let ln,Ai=on.concat();for(let Ft=0,kt=We;Ft<kt;Ft++){const Gt=Qt[Ft];ln=[];for(let ie=0,ee=Gt.length,Fe=ee-1,Ee=ie+1;ie<ee;ie++,Fe++,Ee++)Fe===ee&&(Fe=0),Ee===ee&&(Ee=0),ln[ie]=Ei(Gt[ie],Gt[Fe],Gt[Ee]);gn.push(ln),Ai=Ai.concat(ln)}let fi;if(E===0)fi=Ti.triangulateShape(Ge,Qt);else{const Ft=[],kt=[];for(let Gt=0;Gt<E;Gt++){const ie=Gt/E,ee=g*Math.cos(ie*Math.PI/2),Fe=_*Math.sin(ie*Math.PI/2)+y;for(let Ee=0,tn=Ge.length;Ee<tn;Ee++){const rn=Sn(Ge[Ee],on[Ee],Fe);Ji(rn.x,rn.y,-ee),ie===0&&Ft.push(rn)}for(let Ee=0,tn=We;Ee<tn;Ee++){const rn=Qt[Ee];ln=gn[Ee];const bn=[];for(let ai=0,Ys=rn.length;ai<Ys;ai++){const oi=Sn(rn[ai],ln[ai],Fe);Ji(oi.x,oi.y,-ee),ie===0&&bn.push(oi)}ie===0&&kt.push(bn)}}fi=Ti.triangulateShape(Ft,kt)}const Ur=fi.length,La=_+y;for(let Ft=0;Ft<In;Ft++){const kt=m?Sn(Rt[Ft],Ai[Ft],La):Rt[Ft];F?(ut.copy($.normals[0]).multiplyScalar(kt.x),st.copy($.binormals[0]).multiplyScalar(kt.y),at.copy(P[0]).add(ut).add(st),Ji(at.x,at.y,at.z)):Ji(kt.x,kt.y,0)}for(let Ft=1;Ft<=d;Ft++)for(let kt=0;kt<In;kt++){const Gt=m?Sn(Rt[kt],Ai[kt],La):Rt[kt];F?(ut.copy($.normals[Ft]).multiplyScalar(Gt.x),st.copy($.binormals[Ft]).multiplyScalar(Gt.y),at.copy(P[Ft]).add(ut).add(st),Ji(at.x,at.y,at.z)):Ji(Gt.x,Gt.y,p/d*Ft)}for(let Ft=E-1;Ft>=0;Ft--){const kt=Ft/E,Gt=g*Math.cos(kt*Math.PI/2),ie=_*Math.sin(kt*Math.PI/2)+y;for(let ee=0,Fe=Ge.length;ee<Fe;ee++){const Ee=Sn(Ge[ee],on[ee],ie);Ji(Ee.x,Ee.y,p+Gt)}for(let ee=0,Fe=Qt.length;ee<Fe;ee++){const Ee=Qt[ee];ln=gn[ee];for(let tn=0,rn=Ee.length;tn<rn;tn++){const bn=Sn(Ee[tn],ln[tn],ie);F?Ji(bn.x,bn.y+P[d-1].y,P[d-1].x+Gt):Ji(bn.x,bn.y,p+Gt)}}}AS(),wS();function AS(){const Ft=i.length/3;if(m){let kt=0,Gt=In*kt;for(let ie=0;ie<Ur;ie++){const ee=fi[ie];Cl(ee[2]+Gt,ee[1]+Gt,ee[0]+Gt)}kt=d+E*2,Gt=In*kt;for(let ie=0;ie<Ur;ie++){const ee=fi[ie];Cl(ee[0]+Gt,ee[1]+Gt,ee[2]+Gt)}}else{for(let kt=0;kt<Ur;kt++){const Gt=fi[kt];Cl(Gt[2],Gt[1],Gt[0])}for(let kt=0;kt<Ur;kt++){const Gt=fi[kt];Cl(Gt[0]+In*d,Gt[1]+In*d,Gt[2]+In*d)}}n.addGroup(Ft,i.length/3-Ft,0)}function wS(){const Ft=i.length/3;let kt=0;_m(Ge,kt),kt+=Ge.length;for(let Gt=0,ie=Qt.length;Gt<ie;Gt++){const ee=Qt[Gt];_m(ee,kt),kt+=ee.length}n.addGroup(Ft,i.length/3-Ft,1)}function _m(Ft,kt){let Gt=Ft.length;for(;--Gt>=0;){const ie=Gt;let ee=Gt-1;ee<0&&(ee=Ft.length-1);for(let Fe=0,Ee=d+E*2;Fe<Ee;Fe++){const tn=In*Fe,rn=In*(Fe+1),bn=kt+ie+tn,ai=kt+ee+tn,Ys=kt+ee+rn,oi=kt+ie+rn;CS(bn,ai,Ys,oi)}}}function Ji(Ft,kt,Gt){l.push(Ft),l.push(kt),l.push(Gt)}function Cl(Ft,kt,Gt){Ki(Ft),Ki(kt),Ki(Gt);const ie=i.length/3,ee=U.generateTopUV(n,i,ie-3,ie-2,ie-1);Qi(ee[0]),Qi(ee[1]),Qi(ee[2])}function CS(Ft,kt,Gt,ie){Ki(Ft),Ki(kt),Ki(ie),Ki(kt),Ki(Gt),Ki(ie);const ee=i.length/3,Fe=U.generateSideWallUV(n,i,ee-6,ee-3,ee-2,ee-1);Qi(Fe[0]),Qi(Fe[1]),Qi(Fe[3]),Qi(Fe[1]),Qi(Fe[2]),Qi(Fe[3])}function Ki(Ft){i.push(l[Ft*3+0]),i.push(l[Ft*3+1]),i.push(l[Ft*3+2])}function Qi(Ft){s.push(Ft.x),s.push(Ft.y)}}}copy(t){return super.copy(t),this.parameters=Object.assign({},t.parameters),this}toJSON(){const t=super.toJSON(),e=this.parameters.shapes,n=this.parameters.options;return aM(e,n,t)}static fromJSON(t,e){const n=[];for(let s=0,r=t.shapes.length;s<r;s++){const a=e[t.shapes[s]];n.push(a)}const i=t.options.extrudePath;return i!==void 0&&(t.options.extrudePath=new al[i.type]().fromJSON(i)),new hl(n,t.options)}}const rM={generateTopUV:function(u,t,e,n,i){const s=t[e*3],r=t[e*3+1],a=t[n*3],l=t[n*3+1],c=t[i*3],d=t[i*3+1];return[new At(s,r),new At(a,l),new At(c,d)]},generateSideWallUV:function(u,t,e,n,i,s){const r=t[e*3],a=t[e*3+1],l=t[e*3+2],c=t[n*3],d=t[n*3+1],p=t[n*3+2],m=t[i*3],g=t[i*3+1],_=t[i*3+2],y=t[s*3],E=t[s*3+1],A=t[s*3+2];return Math.abs(a-d)<Math.abs(r-c)?[new At(r,1-l),new At(c,1-p),new At(m,1-_),new At(y,1-A)]:[new At(a,1-l),new At(d,1-p),new At(g,1-_),new At(E,1-A)]}};function aM(u,t,e){if(e.shapes=[],Array.isArray(u))for(let n=0,i=u.length;n<i;n++){const s=u[n];e.shapes.push(s.uuid)}else e.shapes.push(u.uuid);return e.options=Object.assign({},t),t.extrudePath!==void 0&&(e.options.extrudePath=t.extrudePath.toJSON()),e}class ul extends cs{constructor(t=1,e=0){const n=(1+Math.sqrt(5))/2,i=[-1,n,0,1,n,0,-1,-n,0,1,-n,0,0,-1,n,0,1,n,0,-1,-n,0,1,-n,n,0,-1,n,0,1,-n,0,-1,-n,0,1],s=[0,11,5,0,5,1,0,1,7,0,7,10,0,10,11,1,5,9,5,11,4,11,10,2,10,7,6,7,1,8,3,9,4,3,4,2,3,2,6,3,6,8,3,8,9,4,9,5,2,4,11,6,2,10,8,6,7,9,8,1];super(i,s,t,e),this.type="IcosahedronGeometry",this.parameters={radius:t,detail:e}}static fromJSON(t){return new ul(t.radius,t.detail)}}class dl extends Se{constructor(t=[new At(0,-.5),new At(.5,0),new At(0,.5)],e=12,n=0,i=Math.PI*2){super(),this.type="LatheGeometry",this.parameters={points:t,segments:e,phiStart:n,phiLength:i},e=Math.floor(e),i=he(i,0,Math.PI*2);const s=[],r=[],a=[],l=[],c=[],d=1/e,p=new D,m=new At,g=new D,_=new D,y=new D;let E=0,A=0;for(let U=0;U<=t.length-1;U++)switch(U){case 0:E=t[U+1].x-t[U].x,A=t[U+1].y-t[U].y,g.x=A*1,g.y=-E,g.z=A*0,y.copy(g),g.normalize(),l.push(g.x,g.y,g.z);break;case t.length-1:l.push(y.x,y.y,y.z);break;default:E=t[U+1].x-t[U].x,A=t[U+1].y-t[U].y,g.x=A*1,g.y=-E,g.z=A*0,_.copy(g),g.x+=y.x,g.y+=y.y,g.z+=y.z,g.normalize(),l.push(g.x,g.y,g.z),y.copy(_)}for(let U=0;U<=e;U++){const P=n+U*d*i,F=Math.sin(P),$=Math.cos(P);for(let st=0;st<=t.length-1;st++){p.x=t[st].x*F,p.y=t[st].y,p.z=t[st].x*$,r.push(p.x,p.y,p.z),m.x=U/e,m.y=st/(t.length-1),a.push(m.x,m.y);const ut=l[3*st+0]*F,at=l[3*st+1],Mt=l[3*st+0]*$;c.push(ut,at,Mt)}}for(let U=0;U<e;U++)for(let P=0;P<t.length-1;P++){const F=P+U*t.length,$=F,st=F+t.length,ut=F+t.length+1,at=F+1;s.push($,st,at),s.push(ut,at,st)}this.setIndex(s),this.setAttribute("position",new Ht(r,3)),this.setAttribute("uv",new Ht(a,2)),this.setAttribute("normal",new Ht(c,3))}copy(t){return super.copy(t),this.parameters=Object.assign({},t.parameters),this}static fromJSON(t){return new dl(t.points,t.segments,t.phiStart,t.phiLength)}}class ba extends cs{constructor(t=1,e=0){const n=[1,0,0,-1,0,0,0,1,0,0,-1,0,0,0,1,0,0,-1],i=[0,2,4,0,4,3,0,3,5,0,5,2,1,2,5,1,5,3,1,3,4,1,4,2];super(n,i,t,e),this.type="OctahedronGeometry",this.parameters={radius:t,detail:e}}static fromJSON(t){return new ba(t.radius,t.detail)}}class fl extends Se{constructor(t=1,e=1,n=1,i=1){super(),this.type="PlaneGeometry",this.parameters={width:t,height:e,widthSegments:n,heightSegments:i};const s=t/2,r=e/2,a=Math.floor(n),l=Math.floor(i),c=a+1,d=l+1,p=t/a,m=e/l,g=[],_=[],y=[],E=[];for(let A=0;A<d;A++){const U=A*m-r;for(let P=0;P<c;P++){const F=P*p-s;_.push(F,-U,0),y.push(0,0,1),E.push(P/a),E.push(1-A/l)}}for(let A=0;A<l;A++)for(let U=0;U<a;U++){const P=U+c*A,F=U+c*(A+1),$=U+1+c*(A+1),st=U+1+c*A;g.push(P,F,st),g.push(F,$,st)}this.setIndex(g),this.setAttribute("position",new Ht(_,3)),this.setAttribute("normal",new Ht(y,3)),this.setAttribute("uv",new Ht(E,2))}copy(t){return super.copy(t),this.parameters=Object.assign({},t.parameters),this}static fromJSON(t){return new fl(t.width,t.height,t.widthSegments,t.heightSegments)}}class pl extends Se{constructor(t=.5,e=1,n=32,i=1,s=0,r=Math.PI*2){super(),this.type="RingGeometry",this.parameters={innerRadius:t,outerRadius:e,thetaSegments:n,phiSegments:i,thetaStart:s,thetaLength:r},n=Math.max(3,n),i=Math.max(1,i);const a=[],l=[],c=[],d=[];let p=t;const m=(e-t)/i,g=new D,_=new At;for(let y=0;y<=i;y++){for(let E=0;E<=n;E++){const A=s+E/n*r;g.x=p*Math.cos(A),g.y=p*Math.sin(A),l.push(g.x,g.y,g.z),c.push(0,0,1),_.x=(g.x/e+1)/2,_.y=(g.y/e+1)/2,d.push(_.x,_.y)}p+=m}for(let y=0;y<i;y++){const E=y*(n+1);for(let A=0;A<n;A++){const U=A+E,P=U,F=U+n+1,$=U+n+2,st=U+1;a.push(P,F,st),a.push(F,$,st)}}this.setIndex(a),this.setAttribute("position",new Ht(l,3)),this.setAttribute("normal",new Ht(c,3)),this.setAttribute("uv",new Ht(d,2))}copy(t){return super.copy(t),this.parameters=Object.assign({},t.parameters),this}static fromJSON(t){return new pl(t.innerRadius,t.outerRadius,t.thetaSegments,t.phiSegments,t.thetaStart,t.thetaLength)}}class ml extends Se{constructor(t=new Fs([new At(0,.5),new At(-.5,-.5),new At(.5,-.5)]),e=12){super(),this.type="ShapeGeometry",this.parameters={shapes:t,curveSegments:e};const n=[],i=[],s=[],r=[];let a=0,l=0;if(Array.isArray(t)===!1)c(t);else for(let d=0;d<t.length;d++)c(t[d]),this.addGroup(a,l,d),a+=l,l=0;this.setIndex(n),this.setAttribute("position",new Ht(i,3)),this.setAttribute("normal",new Ht(s,3)),this.setAttribute("uv",new Ht(r,2));function c(d){const p=i.length/3,m=d.extractPoints(e);let g=m.shape;const _=m.holes;Ti.isClockWise(g)===!1&&(g=g.reverse());for(let E=0,A=_.length;E<A;E++){const U=_[E];Ti.isClockWise(U)===!0&&(_[E]=U.reverse())}const y=Ti.triangulateShape(g,_);for(let E=0,A=_.length;E<A;E++){const U=_[E];g=g.concat(U)}for(let E=0,A=g.length;E<A;E++){const U=g[E];i.push(U.x,U.y,0),s.push(0,0,1),r.push(U.x,U.y)}for(let E=0,A=y.length;E<A;E++){const U=y[E],P=U[0]+p,F=U[1]+p,$=U[2]+p;n.push(P,F,$),l+=3}}}copy(t){return super.copy(t),this.parameters=Object.assign({},t.parameters),this}toJSON(){const t=super.toJSON(),e=this.parameters.shapes;return oM(e,t)}static fromJSON(t,e){const n=[];for(let i=0,s=t.shapes.length;i<s;i++){const r=e[t.shapes[i]];n.push(r)}return new ml(n,t.curveSegments)}}function oM(u,t){if(t.shapes=[],Array.isArray(u))for(let e=0,n=u.length;e<n;e++){const i=u[e];t.shapes.push(i.uuid)}else t.shapes.push(u.uuid);return t}class Ta extends Se{constructor(t=1,e=32,n=16,i=0,s=Math.PI*2,r=0,a=Math.PI){super(),this.type="SphereGeometry",this.parameters={radius:t,widthSegments:e,heightSegments:n,phiStart:i,phiLength:s,thetaStart:r,thetaLength:a},e=Math.max(3,Math.floor(e)),n=Math.max(2,Math.floor(n));const l=Math.min(r+a,Math.PI);let c=0;const d=[],p=new D,m=new D,g=[],_=[],y=[],E=[];for(let A=0;A<=n;A++){const U=[],P=A/n;let F=0;A===0&&r===0?F=.5/e:A===n&&l===Math.PI&&(F=-.5/e);for(let $=0;$<=e;$++){const st=$/e;p.x=-t*Math.cos(i+st*s)*Math.sin(r+P*a),p.y=t*Math.cos(r+P*a),p.z=t*Math.sin(i+st*s)*Math.sin(r+P*a),_.push(p.x,p.y,p.z),m.copy(p).normalize(),y.push(m.x,m.y,m.z),E.push(st+F,1-P),U.push(c++)}d.push(U)}for(let A=0;A<n;A++)for(let U=0;U<e;U++){const P=d[A][U+1],F=d[A][U],$=d[A+1][U],st=d[A+1][U+1];(A!==0||r>0)&&g.push(P,F,st),(A!==n-1||l<Math.PI)&&g.push(F,$,st)}this.setIndex(g),this.setAttribute("position",new Ht(_,3)),this.setAttribute("normal",new Ht(y,3)),this.setAttribute("uv",new Ht(E,2))}copy(t){return super.copy(t),this.parameters=Object.assign({},t.parameters),this}static fromJSON(t){return new Ta(t.radius,t.widthSegments,t.heightSegments,t.phiStart,t.phiLength,t.thetaStart,t.thetaLength)}}class gl extends cs{constructor(t=1,e=0){const n=[1,1,1,-1,-1,1,-1,1,-1,1,-1,-1],i=[2,1,0,0,3,2,1,3,0,2,3,1];super(n,i,t,e),this.type="TetrahedronGeometry",this.parameters={radius:t,detail:e}}static fromJSON(t){return new gl(t.radius,t.detail)}}class _l extends Se{constructor(t=1,e=.4,n=12,i=48,s=Math.PI*2){super(),this.type="TorusGeometry",this.parameters={radius:t,tube:e,radialSegments:n,tubularSegments:i,arc:s},n=Math.floor(n),i=Math.floor(i);const r=[],a=[],l=[],c=[],d=new D,p=new D,m=new D;for(let g=0;g<=n;g++)for(let _=0;_<=i;_++){const y=_/i*s,E=g/n*Math.PI*2;p.x=(t+e*Math.cos(E))*Math.cos(y),p.y=(t+e*Math.cos(E))*Math.sin(y),p.z=e*Math.sin(E),a.push(p.x,p.y,p.z),d.x=t*Math.cos(y),d.y=t*Math.sin(y),m.subVectors(p,d).normalize(),l.push(m.x,m.y,m.z),c.push(_/i),c.push(g/n)}for(let g=1;g<=n;g++)for(let _=1;_<=i;_++){const y=(i+1)*g+_-1,E=(i+1)*(g-1)+_-1,A=(i+1)*(g-1)+_,U=(i+1)*g+_;r.push(y,E,U),r.push(E,A,U)}this.setIndex(r),this.setAttribute("position",new Ht(a,3)),this.setAttribute("normal",new Ht(l,3)),this.setAttribute("uv",new Ht(c,2))}copy(t){return super.copy(t),this.parameters=Object.assign({},t.parameters),this}static fromJSON(t){return new _l(t.radius,t.tube,t.radialSegments,t.tubularSegments,t.arc)}}class xl extends Se{constructor(t=1,e=.4,n=64,i=8,s=2,r=3){super(),this.type="TorusKnotGeometry",this.parameters={radius:t,tube:e,tubularSegments:n,radialSegments:i,p:s,q:r},n=Math.floor(n),i=Math.floor(i);const a=[],l=[],c=[],d=[],p=new D,m=new D,g=new D,_=new D,y=new D,E=new D,A=new D;for(let P=0;P<=n;++P){const F=P/n*s*Math.PI*2;U(F,s,r,t,g),U(F+.01,s,r,t,_),E.subVectors(_,g),A.addVectors(_,g),y.crossVectors(E,A),A.crossVectors(y,E),y.normalize(),A.normalize();for(let $=0;$<=i;++$){const st=$/i*Math.PI*2,ut=-e*Math.cos(st),at=e*Math.sin(st);p.x=g.x+(ut*A.x+at*y.x),p.y=g.y+(ut*A.y+at*y.y),p.z=g.z+(ut*A.z+at*y.z),l.push(p.x,p.y,p.z),m.subVectors(p,g).normalize(),c.push(m.x,m.y,m.z),d.push(P/n),d.push($/i)}}for(let P=1;P<=n;P++)for(let F=1;F<=i;F++){const $=(i+1)*(P-1)+(F-1),st=(i+1)*P+(F-1),ut=(i+1)*P+F,at=(i+1)*(P-1)+F;a.push($,st,at),a.push(st,ut,at)}this.setIndex(a),this.setAttribute("position",new Ht(l,3)),this.setAttribute("normal",new Ht(c,3)),this.setAttribute("uv",new Ht(d,2));function U(P,F,$,st,ut){const at=Math.cos(P),Mt=Math.sin(P),Rt=$/F*P,Qt=Math.cos(Rt);ut.x=st*(2+Qt)*.5*at,ut.y=st*(2+Qt)*Mt*.5,ut.z=st*Math.sin(Rt)*.5}}copy(t){return super.copy(t),this.parameters=Object.assign({},t.parameters),this}static fromJSON(t){return new xl(t.radius,t.tube,t.tubularSegments,t.radialSegments,t.p,t.q)}}class vl extends Se{constructor(t=new Rh(new D(-1,-1,0),new D(-1,1,0),new D(1,1,0)),e=64,n=1,i=8,s=!1){super(),this.type="TubeGeometry",this.parameters={path:t,tubularSegments:e,radius:n,radialSegments:i,closed:s};const r=t.computeFrenetFrames(e,s);this.tangents=r.tangents,this.normals=r.normals,this.binormals=r.binormals;const a=new D,l=new D,c=new At;let d=new D;const p=[],m=[],g=[],_=[];y(),this.setIndex(_),this.setAttribute("position",new Ht(p,3)),this.setAttribute("normal",new Ht(m,3)),this.setAttribute("uv",new Ht(g,2));function y(){for(let P=0;P<e;P++)E(P);E(s===!1?e:0),U(),A()}function E(P){d=t.getPointAt(P/e,d);const F=r.normals[P],$=r.binormals[P];for(let st=0;st<=i;st++){const ut=st/i*Math.PI*2,at=Math.sin(ut),Mt=-Math.cos(ut);l.x=Mt*F.x+at*$.x,l.y=Mt*F.y+at*$.y,l.z=Mt*F.z+at*$.z,l.normalize(),m.push(l.x,l.y,l.z),a.x=d.x+n*l.x,a.y=d.y+n*l.y,a.z=d.z+n*l.z,p.push(a.x,a.y,a.z)}}function A(){for(let P=1;P<=e;P++)for(let F=1;F<=i;F++){const $=(i+1)*(P-1)+(F-1),st=(i+1)*P+(F-1),ut=(i+1)*P+F,at=(i+1)*(P-1)+F;_.push($,st,at),_.push(st,ut,at)}}function U(){for(let P=0;P<=e;P++)for(let F=0;F<=i;F++)c.x=P/e,c.y=F/i,g.push(c.x,c.y)}}copy(t){return super.copy(t),this.parameters=Object.assign({},t.parameters),this}toJSON(){const t=super.toJSON();return t.path=this.parameters.path.toJSON(),t}static fromJSON(t){return new vl(new al[t.path.type]().fromJSON(t.path),t.tubularSegments,t.radius,t.radialSegments,t.closed)}}class _p extends Se{constructor(t=null){if(super(),this.type="WireframeGeometry",this.parameters={geometry:t},t!==null){const e=[],n=new Set,i=new D,s=new D;if(t.index!==null){const r=t.attributes.position,a=t.index;let l=t.groups;l.length===0&&(l=[{start:0,count:a.count,materialIndex:0}]);for(let c=0,d=l.length;c<d;++c){const p=l[c],m=p.start,g=p.count;for(let _=m,y=m+g;_<y;_+=3)for(let E=0;E<3;E++){const A=a.getX(_+E),U=a.getX(_+(E+1)%3);i.fromBufferAttribute(r,A),s.fromBufferAttribute(r,U),xp(i,s,n)===!0&&(e.push(i.x,i.y,i.z),e.push(s.x,s.y,s.z))}}}else{const r=t.attributes.position;for(let a=0,l=r.count/3;a<l;a++)for(let c=0;c<3;c++){const d=3*a+c,p=3*a+(c+1)%3;i.fromBufferAttribute(r,d),s.fromBufferAttribute(r,p),xp(i,s,n)===!0&&(e.push(i.x,i.y,i.z),e.push(s.x,s.y,s.z))}}this.setAttribute("position",new Ht(e,3))}}copy(t){return super.copy(t),this.parameters=Object.assign({},t.parameters),this}}function xp(u,t,e){const n=`${u.x},${u.y},${u.z}-${t.x},${t.y},${t.z}`,i=`${t.x},${t.y},${t.z}-${u.x},${u.y},${u.z}`;return e.has(n)===!0||e.has(i)===!0?!1:(e.add(n),e.add(i),!0)}var vp=Object.freeze({__proto__:null,BoxGeometry:aa,CapsuleGeometry:Qo,CircleGeometry:jo,ConeGeometry:ga,CylinderGeometry:ma,DodecahedronGeometry:tl,EdgesGeometry:ip,ExtrudeGeometry:hl,IcosahedronGeometry:ul,LatheGeometry:dl,OctahedronGeometry:ba,PlaneGeometry:fl,PolyhedronGeometry:cs,RingGeometry:pl,ShapeGeometry:ml,SphereGeometry:Ta,TetrahedronGeometry:gl,TorusGeometry:_l,TorusKnotGeometry:xl,TubeGeometry:vl,WireframeGeometry:_p});class yp extends Fn{constructor(t){super(),this.isShadowMaterial=!0,this.type="ShadowMaterial",this.color=new fe(0),this.transparent=!0,this.fog=!0,this.setValues(t)}copy(t){return super.copy(t),this.color.copy(t.color),this.fog=t.fog,this}}class Mp extends wo{constructor(t){super(t),this.isRawShaderMaterial=!0,this.type="RawShaderMaterial"}}class Dh extends Fn{constructor(t){super(),this.isMeshStandardMaterial=!0,this.type="MeshStandardMaterial",this.defines={STANDARD:""},this.color=new fe(16777215),this.roughness=1,this.metalness=0,this.map=null,this.lightMap=null,this.lightMapIntensity=1,this.aoMap=null,this.aoMapIntensity=1,this.emissive=new fe(0),this.emissiveIntensity=1,this.emissiveMap=null,this.bumpMap=null,this.bumpScale=1,this.normalMap=null,this.normalMapType=Ts,this.normalScale=new At(1,1),this.displacementMap=null,this.displacementScale=1,this.displacementBias=0,this.roughnessMap=null,this.metalnessMap=null,this.alphaMap=null,this.envMap=null,this.envMapRotation=new Mi,this.envMapIntensity=1,this.wireframe=!1,this.wireframeLinewidth=1,this.wireframeLinecap="round",this.wireframeLinejoin="round",this.flatShading=!1,this.fog=!0,this.setValues(t)}copy(t){return super.copy(t),this.defines={STANDARD:""},this.color.copy(t.color),this.roughness=t.roughness,this.metalness=t.metalness,this.map=t.map,this.lightMap=t.lightMap,this.lightMapIntensity=t.lightMapIntensity,this.aoMap=t.aoMap,this.aoMapIntensity=t.aoMapIntensity,this.emissive.copy(t.emissive),this.emissiveMap=t.emissiveMap,this.emissiveIntensity=t.emissiveIntensity,this.bumpMap=t.bumpMap,this.bumpScale=t.bumpScale,this.normalMap=t.normalMap,this.normalMapType=t.normalMapType,this.normalScale.copy(t.normalScale),this.displacementMap=t.displacementMap,this.displacementScale=t.displacementScale,this.displacementBias=t.displacementBias,this.roughnessMap=t.roughnessMap,this.metalnessMap=t.metalnessMap,this.alphaMap=t.alphaMap,this.envMap=t.envMap,this.envMapRotation.copy(t.envMapRotation),this.envMapIntensity=t.envMapIntensity,this.wireframe=t.wireframe,this.wireframeLinewidth=t.wireframeLinewidth,this.wireframeLinecap=t.wireframeLinecap,this.wireframeLinejoin=t.wireframeLinejoin,this.flatShading=t.flatShading,this.fog=t.fog,this}}class Sp extends Dh{constructor(t){super(),this.isMeshPhysicalMaterial=!0,this.defines={STANDARD:"",PHYSICAL:""},this.type="MeshPhysicalMaterial",this.anisotropyRotation=0,this.anisotropyMap=null,this.clearcoatMap=null,this.clearcoatRoughness=0,this.clearcoatRoughnessMap=null,this.clearcoatNormalScale=new At(1,1),this.clearcoatNormalMap=null,this.ior=1.5,Object.defineProperty(this,"reflectivity",{get:function(){return he(2.5*(this.ior-1)/(this.ior+1),0,1)},set:function(e){this.ior=(1+.4*e)/(1-.4*e)}}),this.iridescenceMap=null,this.iridescenceIOR=1.3,this.iridescenceThicknessRange=[100,400],this.iridescenceThicknessMap=null,this.sheenColor=new fe(0),this.sheenColorMap=null,this.sheenRoughness=1,this.sheenRoughnessMap=null,this.transmissionMap=null,this.thickness=0,this.thicknessMap=null,this.attenuationDistance=1/0,this.attenuationColor=new fe(1,1,1),this.specularIntensity=1,this.specularIntensityMap=null,this.specularColor=new fe(1,1,1),this.specularColorMap=null,this._anisotropy=0,this._clearcoat=0,this._dispersion=0,this._iridescence=0,this._sheen=0,this._transmission=0,this.setValues(t)}get anisotropy(){return this._anisotropy}set anisotropy(t){this._anisotropy>0!=t>0&&this.version++,this._anisotropy=t}get clearcoat(){return this._clearcoat}set clearcoat(t){this._clearcoat>0!=t>0&&this.version++,this._clearcoat=t}get iridescence(){return this._iridescence}set iridescence(t){this._iridescence>0!=t>0&&this.version++,this._iridescence=t}get dispersion(){return this._dispersion}set dispersion(t){this._dispersion>0!=t>0&&this.version++,this._dispersion=t}get sheen(){return this._sheen}set sheen(t){this._sheen>0!=t>0&&this.version++,this._sheen=t}get transmission(){return this._transmission}set transmission(t){this._transmission>0!=t>0&&this.version++,this._transmission=t}copy(t){return super.copy(t),this.defines={STANDARD:"",PHYSICAL:""},this.anisotropy=t.anisotropy,this.anisotropyRotation=t.anisotropyRotation,this.anisotropyMap=t.anisotropyMap,this.clearcoat=t.clearcoat,this.clearcoatMap=t.clearcoatMap,this.clearcoatRoughness=t.clearcoatRoughness,this.clearcoatRoughnessMap=t.clearcoatRoughnessMap,this.clearcoatNormalMap=t.clearcoatNormalMap,this.clearcoatNormalScale.copy(t.clearcoatNormalScale),this.dispersion=t.dispersion,this.ior=t.ior,this.iridescence=t.iridescence,this.iridescenceMap=t.iridescenceMap,this.iridescenceIOR=t.iridescenceIOR,this.iridescenceThicknessRange=[...t.iridescenceThicknessRange],this.iridescenceThicknessMap=t.iridescenceThicknessMap,this.sheen=t.sheen,this.sheenColor.copy(t.sheenColor),this.sheenColorMap=t.sheenColorMap,this.sheenRoughness=t.sheenRoughness,this.sheenRoughnessMap=t.sheenRoughnessMap,this.transmission=t.transmission,this.transmissionMap=t.transmissionMap,this.thickness=t.thickness,this.thicknessMap=t.thicknessMap,this.attenuationDistance=t.attenuationDistance,this.attenuationColor.copy(t.attenuationColor),this.specularIntensity=t.specularIntensity,this.specularIntensityMap=t.specularIntensityMap,this.specularColor.copy(t.specularColor),this.specularColorMap=t.specularColorMap,this}}class bp extends Fn{constructor(t){super(),this.isMeshPhongMaterial=!0,this.type="MeshPhongMaterial",this.color=new fe(16777215),this.specular=new fe(1118481),this.shininess=30,this.map=null,this.lightMap=null,this.lightMapIntensity=1,this.aoMap=null,this.aoMapIntensity=1,this.emissive=new fe(0),this.emissiveIntensity=1,this.emissiveMap=null,this.bumpMap=null,this.bumpScale=1,this.normalMap=null,this.normalMapType=Ts,this.normalScale=new At(1,1),this.displacementMap=null,this.displacementScale=1,this.displacementBias=0,this.specularMap=null,this.alphaMap=null,this.envMap=null,this.envMapRotation=new Mi,this.combine=un,this.reflectivity=1,this.refractionRatio=.98,this.wireframe=!1,this.wireframeLinewidth=1,this.wireframeLinecap="round",this.wireframeLinejoin="round",this.flatShading=!1,this.fog=!0,this.setValues(t)}copy(t){return super.copy(t),this.color.copy(t.color),this.specular.copy(t.specular),this.shininess=t.shininess,this.map=t.map,this.lightMap=t.lightMap,this.lightMapIntensity=t.lightMapIntensity,this.aoMap=t.aoMap,this.aoMapIntensity=t.aoMapIntensity,this.emissive.copy(t.emissive),this.emissiveMap=t.emissiveMap,this.emissiveIntensity=t.emissiveIntensity,this.bumpMap=t.bumpMap,this.bumpScale=t.bumpScale,this.normalMap=t.normalMap,this.normalMapType=t.normalMapType,this.normalScale.copy(t.normalScale),this.displacementMap=t.displacementMap,this.displacementScale=t.displacementScale,this.displacementBias=t.displacementBias,this.specularMap=t.specularMap,this.alphaMap=t.alphaMap,this.envMap=t.envMap,this.envMapRotation.copy(t.envMapRotation),this.combine=t.combine,this.reflectivity=t.reflectivity,this.refractionRatio=t.refractionRatio,this.wireframe=t.wireframe,this.wireframeLinewidth=t.wireframeLinewidth,this.wireframeLinecap=t.wireframeLinecap,this.wireframeLinejoin=t.wireframeLinejoin,this.flatShading=t.flatShading,this.fog=t.fog,this}}class Tp extends Fn{constructor(t){super(),this.isMeshToonMaterial=!0,this.defines={TOON:""},this.type="MeshToonMaterial",this.color=new fe(16777215),this.map=null,this.gradientMap=null,this.lightMap=null,this.lightMapIntensity=1,this.aoMap=null,this.aoMapIntensity=1,this.emissive=new fe(0),this.emissiveIntensity=1,this.emissiveMap=null,this.bumpMap=null,this.bumpScale=1,this.normalMap=null,this.normalMapType=Ts,this.normalScale=new At(1,1),this.displacementMap=null,this.displacementScale=1,this.displacementBias=0,this.alphaMap=null,this.wireframe=!1,this.wireframeLinewidth=1,this.wireframeLinecap="round",this.wireframeLinejoin="round",this.fog=!0,this.setValues(t)}copy(t){return super.copy(t),this.color.copy(t.color),this.map=t.map,this.gradientMap=t.gradientMap,this.lightMap=t.lightMap,this.lightMapIntensity=t.lightMapIntensity,this.aoMap=t.aoMap,this.aoMapIntensity=t.aoMapIntensity,this.emissive.copy(t.emissive),this.emissiveMap=t.emissiveMap,this.emissiveIntensity=t.emissiveIntensity,this.bumpMap=t.bumpMap,this.bumpScale=t.bumpScale,this.normalMap=t.normalMap,this.normalMapType=t.normalMapType,this.normalScale.copy(t.normalScale),this.displacementMap=t.displacementMap,this.displacementScale=t.displacementScale,this.displacementBias=t.displacementBias,this.alphaMap=t.alphaMap,this.wireframe=t.wireframe,this.wireframeLinewidth=t.wireframeLinewidth,this.wireframeLinecap=t.wireframeLinecap,this.wireframeLinejoin=t.wireframeLinejoin,this.fog=t.fog,this}}class Ep extends Fn{constructor(t){super(),this.isMeshNormalMaterial=!0,this.type="MeshNormalMaterial",this.bumpMap=null,this.bumpScale=1,this.normalMap=null,this.normalMapType=Ts,this.normalScale=new At(1,1),this.displacementMap=null,this.displacementScale=1,this.displacementBias=0,this.wireframe=!1,this.wireframeLinewidth=1,this.flatShading=!1,this.setValues(t)}copy(t){return super.copy(t),this.bumpMap=t.bumpMap,this.bumpScale=t.bumpScale,this.normalMap=t.normalMap,this.normalMapType=t.normalMapType,this.normalScale.copy(t.normalScale),this.displacementMap=t.displacementMap,this.displacementScale=t.displacementScale,this.displacementBias=t.displacementBias,this.wireframe=t.wireframe,this.wireframeLinewidth=t.wireframeLinewidth,this.flatShading=t.flatShading,this}}class Ap extends Fn{constructor(t){super(),this.isMeshLambertMaterial=!0,this.type="MeshLambertMaterial",this.color=new fe(16777215),this.map=null,this.lightMap=null,this.lightMapIntensity=1,this.aoMap=null,this.aoMapIntensity=1,this.emissive=new fe(0),this.emissiveIntensity=1,this.emissiveMap=null,this.bumpMap=null,this.bumpScale=1,this.normalMap=null,this.normalMapType=Ts,this.normalScale=new At(1,1),this.displacementMap=null,this.displacementScale=1,this.displacementBias=0,this.specularMap=null,this.alphaMap=null,this.envMap=null,this.envMapRotation=new Mi,this.combine=un,this.reflectivity=1,this.refractionRatio=.98,this.wireframe=!1,this.wireframeLinewidth=1,this.wireframeLinecap="round",this.wireframeLinejoin="round",this.flatShading=!1,this.fog=!0,this.setValues(t)}copy(t){return super.copy(t),this.color.copy(t.color),this.map=t.map,this.lightMap=t.lightMap,this.lightMapIntensity=t.lightMapIntensity,this.aoMap=t.aoMap,this.aoMapIntensity=t.aoMapIntensity,this.emissive.copy(t.emissive),this.emissiveMap=t.emissiveMap,this.emissiveIntensity=t.emissiveIntensity,this.bumpMap=t.bumpMap,this.bumpScale=t.bumpScale,this.normalMap=t.normalMap,this.normalMapType=t.normalMapType,this.normalScale.copy(t.normalScale),this.displacementMap=t.displacementMap,this.displacementScale=t.displacementScale,this.displacementBias=t.displacementBias,this.specularMap=t.specularMap,this.alphaMap=t.alphaMap,this.envMap=t.envMap,this.envMapRotation.copy(t.envMapRotation),this.combine=t.combine,this.reflectivity=t.reflectivity,this.refractionRatio=t.refractionRatio,this.wireframe=t.wireframe,this.wireframeLinewidth=t.wireframeLinewidth,this.wireframeLinecap=t.wireframeLinecap,this.wireframeLinejoin=t.wireframeLinejoin,this.flatShading=t.flatShading,this.fog=t.fog,this}}class wp extends Fn{constructor(t){super(),this.isMeshDepthMaterial=!0,this.type="MeshDepthMaterial",this.depthPacking=tf,this.map=null,this.alphaMap=null,this.displacementMap=null,this.displacementScale=1,this.displacementBias=0,this.wireframe=!1,this.wireframeLinewidth=1,this.setValues(t)}copy(t){return super.copy(t),this.depthPacking=t.depthPacking,this.map=t.map,this.alphaMap=t.alphaMap,this.displacementMap=t.displacementMap,this.displacementScale=t.displacementScale,this.displacementBias=t.displacementBias,this.wireframe=t.wireframe,this.wireframeLinewidth=t.wireframeLinewidth,this}}class Cp extends Fn{constructor(t){super(),this.isMeshDistanceMaterial=!0,this.type="MeshDistanceMaterial",this.map=null,this.alphaMap=null,this.displacementMap=null,this.displacementScale=1,this.displacementBias=0,this.setValues(t)}copy(t){return super.copy(t),this.map=t.map,this.alphaMap=t.alphaMap,this.displacementMap=t.displacementMap,this.displacementScale=t.displacementScale,this.displacementBias=t.displacementBias,this}}class Rp extends Fn{constructor(t){super(),this.isMeshMatcapMaterial=!0,this.defines={MATCAP:""},this.type="MeshMatcapMaterial",this.color=new fe(16777215),this.matcap=null,this.map=null,this.bumpMap=null,this.bumpScale=1,this.normalMap=null,this.normalMapType=Ts,this.normalScale=new At(1,1),this.displacementMap=null,this.displacementScale=1,this.displacementBias=0,this.alphaMap=null,this.flatShading=!1,this.fog=!0,this.setValues(t)}copy(t){return super.copy(t),this.defines={MATCAP:""},this.color.copy(t.color),this.matcap=t.matcap,this.map=t.map,this.bumpMap=t.bumpMap,this.bumpScale=t.bumpScale,this.normalMap=t.normalMap,this.normalMapType=t.normalMapType,this.normalScale.copy(t.normalScale),this.displacementMap=t.displacementMap,this.displacementScale=t.displacementScale,this.displacementBias=t.displacementBias,this.alphaMap=t.alphaMap,this.flatShading=t.flatShading,this.fog=t.fog,this}}class Ip extends Wn{constructor(t){super(),this.isLineDashedMaterial=!0,this.type="LineDashedMaterial",this.scale=1,this.dashSize=3,this.gapSize=1,this.setValues(t)}copy(t){return super.copy(t),this.scale=t.scale,this.dashSize=t.dashSize,this.gapSize=t.gapSize,this}}function Bs(u,t){return!u||u.constructor===t?u:typeof t.BYTES_PER_ELEMENT=="number"?new t(u):Array.prototype.slice.call(u)}function Pp(u){return ArrayBuffer.isView(u)&&!(u instanceof DataView)}function Lp(u){function t(i,s){return u[i]-u[s]}const e=u.length,n=new Array(e);for(let i=0;i!==e;++i)n[i]=i;return n.sort(t),n}function Uh(u,t,e){const n=u.length,i=new u.constructor(n);for(let s=0,r=0;r!==n;++s){const a=e[s]*t;for(let l=0;l!==t;++l)i[r++]=u[a+l]}return i}function Nh(u,t,e,n){let i=1,s=u[0];for(;s!==void 0&&s[n]===void 0;)s=u[i++];if(s===void 0)return;let r=s[n];if(r!==void 0)if(Array.isArray(r))do r=s[n],r!==void 0&&(t.push(s.time),e.push(...r)),s=u[i++];while(s!==void 0);else if(r.toArray!==void 0)do r=s[n],r!==void 0&&(t.push(s.time),r.toArray(e,e.length)),s=u[i++];while(s!==void 0);else do r=s[n],r!==void 0&&(t.push(s.time),e.push(r)),s=u[i++];while(s!==void 0)}function lM(u,t,e,n,i=30){const s=u.clone();s.name=t;const r=[];for(let l=0;l<s.tracks.length;++l){const c=s.tracks[l],d=c.getValueSize(),p=[],m=[];for(let g=0;g<c.times.length;++g){const _=c.times[g]*i;if(!(_<e||_>=n)){p.push(c.times[g]);for(let y=0;y<d;++y)m.push(c.values[g*d+y])}}p.length!==0&&(c.times=Bs(p,c.times.constructor),c.values=Bs(m,c.values.constructor),r.push(c))}s.tracks=r;let a=1/0;for(let l=0;l<s.tracks.length;++l)a>s.tracks[l].times[0]&&(a=s.tracks[l].times[0]);for(let l=0;l<s.tracks.length;++l)s.tracks[l].shift(-1*a);return s.resetDuration(),s}function cM(u,t=0,e=u,n=30){n<=0&&(n=30);const i=e.tracks.length,s=t/n;for(let r=0;r<i;++r){const a=e.tracks[r],l=a.ValueTypeName;if(l==="bool"||l==="string")continue;const c=u.tracks.find(function(A){return A.name===a.name&&A.ValueTypeName===l});if(c===void 0)continue;let d=0;const p=a.getValueSize();a.createInterpolant.isInterpolantFactoryMethodGLTFCubicSpline&&(d=p/3);let m=0;const g=c.getValueSize();c.createInterpolant.isInterpolantFactoryMethodGLTFCubicSpline&&(m=g/3);const _=a.times.length-1;let y;if(s<=a.times[0]){const A=d,U=p-d;y=a.values.slice(A,U)}else if(s>=a.times[_]){const A=_*p+d,U=A+p-d;y=a.values.slice(A,U)}else{const A=a.createInterpolant(),U=d,P=p-d;A.evaluate(s),y=A.resultBuffer.slice(U,P)}l==="quaternion"&&new Zn().fromArray(y).normalize().conjugate().toArray(y);const E=c.times.length;for(let A=0;A<E;++A){const U=A*g+m;if(l==="quaternion")Zn.multiplyQuaternionsFlat(c.values,U,y,0,c.values,U);else{const P=g-m*2;for(let F=0;F<P;++F)c.values[U+F]-=y[F]}}}return u.blendMode=Uc,u}class hM{static convertArray(t,e){return Bs(t,e)}static isTypedArray(t){return Pp(t)}static getKeyframeOrder(t){return Lp(t)}static sortedArray(t,e,n){return Uh(t,e,n)}static flattenJSON(t,e,n,i){Nh(t,e,n,i)}static subclip(t,e,n,i,s=30){return lM(t,e,n,i,s)}static makeClipAdditive(t,e=0,n=t,i=30){return cM(t,e,n,i)}}class Ea{constructor(t,e,n,i){this.parameterPositions=t,this._cachedIndex=0,this.resultBuffer=i!==void 0?i:new e.constructor(n),this.sampleValues=e,this.valueSize=n,this.settings=null,this.DefaultSettings_={}}evaluate(t){const e=this.parameterPositions;let n=this._cachedIndex,i=e[n],s=e[n-1];t:{e:{let r;n:{i:if(!(t<i)){for(let a=n+2;;){if(i===void 0){if(t<s)break i;return n=e.length,this._cachedIndex=n,this.copySampleValue_(n-1)}if(n===a)break;if(s=i,i=e[++n],t<i)break e}r=e.length;break n}if(!(t>=s)){const a=e[1];t<a&&(n=2,s=a);for(let l=n-2;;){if(s===void 0)return this._cachedIndex=0,this.copySampleValue_(0);if(n===l)break;if(i=s,s=e[--n-1],t>=s)break e}r=n,n=0;break n}break t}for(;n<r;){const a=n+r>>>1;t<e[a]?r=a:n=a+1}if(i=e[n],s=e[n-1],s===void 0)return this._cachedIndex=0,this.copySampleValue_(0);if(i===void 0)return n=e.length,this._cachedIndex=n,this.copySampleValue_(n-1)}this._cachedIndex=n,this.intervalChanged_(n,s,i)}return this.interpolate_(n,s,t,i)}getSettings_(){return this.settings||this.DefaultSettings_}copySampleValue_(t){const e=this.resultBuffer,n=this.sampleValues,i=this.valueSize,s=t*i;for(let r=0;r!==i;++r)e[r]=n[s+r];return e}interpolate_(){throw new Error("call to abstract method")}intervalChanged_(){}}class Dp extends Ea{constructor(t,e,n,i){super(t,e,n,i),this._weightPrev=-0,this._offsetPrev=-0,this._weightNext=-0,this._offsetNext=-0,this.DefaultSettings_={endingStart:Ss,endingEnd:Ss}}intervalChanged_(t,e,n){const i=this.parameterPositions;let s=t-2,r=t+1,a=i[s],l=i[r];if(a===void 0)switch(this.getSettings_().endingStart){case bs:s=t,a=2*e-n;break;case Kr:s=i.length-2,a=e+i[s]-i[s+1];break;default:s=t,a=n}if(l===void 0)switch(this.getSettings_().endingEnd){case bs:r=t,l=2*n-e;break;case Kr:r=1,l=n+i[1]-i[0];break;default:r=t-1,l=e}const c=(n-e)*.5,d=this.valueSize;this._weightPrev=c/(e-a),this._weightNext=c/(l-n),this._offsetPrev=s*d,this._offsetNext=r*d}interpolate_(t,e,n,i){const s=this.resultBuffer,r=this.sampleValues,a=this.valueSize,l=t*a,c=l-a,d=this._offsetPrev,p=this._offsetNext,m=this._weightPrev,g=this._weightNext,_=(n-e)/(i-e),y=_*_,E=y*_,A=-m*E+2*m*y-m*_,U=(1+m)*E+(-1.5-2*m)*y+(-.5+m)*_+1,P=(-1-g)*E+(1.5+g)*y+.5*_,F=g*E-g*y;for(let $=0;$!==a;++$)s[$]=A*r[d+$]+U*r[c+$]+P*r[l+$]+F*r[p+$];return s}}class Fh extends Ea{constructor(t,e,n,i){super(t,e,n,i)}interpolate_(t,e,n,i){const s=this.resultBuffer,r=this.sampleValues,a=this.valueSize,l=t*a,c=l-a,d=(n-e)/(i-e),p=1-d;for(let m=0;m!==a;++m)s[m]=r[c+m]*p+r[l+m]*d;return s}}class Up extends Ea{constructor(t,e,n,i){super(t,e,n,i)}interpolate_(t){return this.copySampleValue_(t-1)}}class di{constructor(t,e,n,i){if(t===void 0)throw new Error("THREE.KeyframeTrack: track name is undefined");if(e===void 0||e.length===0)throw new Error("THREE.KeyframeTrack: no keyframes in track named "+t);this.name=t,this.times=Bs(e,this.TimeBufferType),this.values=Bs(n,this.ValueBufferType),this.setInterpolation(i||this.DefaultInterpolation)}static toJSON(t){const e=t.constructor;let n;if(e.toJSON!==this.toJSON)n=e.toJSON(t);else{n={name:t.name,times:Bs(t.times,Array),values:Bs(t.values,Array)};const i=t.getInterpolation();i!==t.DefaultInterpolation&&(n.interpolation=i)}return n.type=t.ValueTypeName,n}InterpolantFactoryMethodDiscrete(t){return new Up(this.times,this.values,this.getValueSize(),t)}InterpolantFactoryMethodLinear(t){return new Fh(this.times,this.values,this.getValueSize(),t)}InterpolantFactoryMethodSmooth(t){return new Dp(this.times,this.values,this.getValueSize(),t)}setInterpolation(t){let e;switch(t){case Jr:e=this.InterpolantFactoryMethodDiscrete;break;case ro:e=this.InterpolantFactoryMethodLinear;break;case ao:e=this.InterpolantFactoryMethodSmooth;break}if(e===void 0){const n="unsupported interpolation for "+this.ValueTypeName+" keyframe track named "+this.name;if(this.createInterpolant===void 0)if(t!==this.DefaultInterpolation)this.setInterpolation(this.DefaultInterpolation);else throw new Error(n);return console.warn("THREE.KeyframeTrack:",n),this}return this.createInterpolant=e,this}getInterpolation(){switch(this.createInterpolant){case this.InterpolantFactoryMethodDiscrete:return Jr;case this.InterpolantFactoryMethodLinear:return ro;case this.InterpolantFactoryMethodSmooth:return ao}}getValueSize(){return this.values.length/this.times.length}shift(t){if(t!==0){const e=this.times;for(let n=0,i=e.length;n!==i;++n)e[n]+=t}return this}scale(t){if(t!==1){const e=this.times;for(let n=0,i=e.length;n!==i;++n)e[n]*=t}return this}trim(t,e){const n=this.times,i=n.length;let s=0,r=i-1;for(;s!==i&&n[s]<t;)++s;for(;r!==-1&&n[r]>e;)--r;if(++r,s!==0||r!==i){s>=r&&(r=Math.max(r,1),s=r-1);const a=this.getValueSize();this.times=n.slice(s,r),this.values=this.values.slice(s*a,r*a)}return this}validate(){let t=!0;const e=this.getValueSize();e-Math.floor(e)!==0&&(console.error("THREE.KeyframeTrack: Invalid value size in track.",this),t=!1);const n=this.times,i=this.values,s=n.length;s===0&&(console.error("THREE.KeyframeTrack: Track is empty.",this),t=!1);let r=null;for(let a=0;a!==s;a++){const l=n[a];if(typeof l=="number"&&isNaN(l)){console.error("THREE.KeyframeTrack: Time is not a valid number.",this,a,l),t=!1;break}if(r!==null&&r>l){console.error("THREE.KeyframeTrack: Out of order keys.",this,a,l,r),t=!1;break}r=l}if(i!==void 0&&Pp(i))for(let a=0,l=i.length;a!==l;++a){const c=i[a];if(isNaN(c)){console.error("THREE.KeyframeTrack: Value is not a valid number.",this,a,c),t=!1;break}}return t}optimize(){const t=this.times.slice(),e=this.values.slice(),n=this.getValueSize(),i=this.getInterpolation()===ao,s=t.length-1;let r=1;for(let a=1;a<s;++a){let l=!1;const c=t[a],d=t[a+1];if(c!==d&&(a!==1||c!==t[0]))if(i)l=!0;else{const p=a*n,m=p-n,g=p+n;for(let _=0;_!==n;++_){const y=e[p+_];if(y!==e[m+_]||y!==e[g+_]){l=!0;break}}}if(l){if(a!==r){t[r]=t[a];const p=a*n,m=r*n;for(let g=0;g!==n;++g)e[m+g]=e[p+g]}++r}}if(s>0){t[r]=t[s];for(let a=s*n,l=r*n,c=0;c!==n;++c)e[l+c]=e[a+c];++r}return r!==t.length?(this.times=t.slice(0,r),this.values=e.slice(0,r*n)):(this.times=t,this.values=e),this}clone(){const t=this.times.slice(),e=this.values.slice(),n=this.constructor,i=new n(this.name,t,e);return i.createInterpolant=this.createInterpolant,i}}di.prototype.ValueTypeName="",di.prototype.TimeBufferType=Float32Array,di.prototype.ValueBufferType=Float32Array,di.prototype.DefaultInterpolation=ro;class zs extends di{constructor(t,e,n){super(t,e,n)}}zs.prototype.ValueTypeName="bool",zs.prototype.ValueBufferType=Array,zs.prototype.DefaultInterpolation=Jr,zs.prototype.InterpolantFactoryMethodLinear=void 0,zs.prototype.InterpolantFactoryMethodSmooth=void 0;class Oh extends di{constructor(t,e,n,i){super(t,e,n,i)}}Oh.prototype.ValueTypeName="color";class Aa extends di{constructor(t,e,n,i){super(t,e,n,i)}}Aa.prototype.ValueTypeName="number";class Np extends Ea{constructor(t,e,n,i){super(t,e,n,i)}interpolate_(t,e,n,i){const s=this.resultBuffer,r=this.sampleValues,a=this.valueSize,l=(n-e)/(i-e);let c=t*a;for(let d=c+a;c!==d;c+=4)Zn.slerpFlat(s,0,r,c-a,r,c,l);return s}}class wa extends di{constructor(t,e,n,i){super(t,e,n,i)}InterpolantFactoryMethodLinear(t){return new Np(this.times,this.values,this.getValueSize(),t)}}wa.prototype.ValueTypeName="quaternion",wa.prototype.InterpolantFactoryMethodSmooth=void 0;class ks extends di{constructor(t,e,n){super(t,e,n)}}ks.prototype.ValueTypeName="string",ks.prototype.ValueBufferType=Array,ks.prototype.DefaultInterpolation=Jr,ks.prototype.InterpolantFactoryMethodLinear=void 0,ks.prototype.InterpolantFactoryMethodSmooth=void 0;class Ca extends di{constructor(t,e,n,i){super(t,e,n,i)}}Ca.prototype.ValueTypeName="vector";class Ra{constructor(t="",e=-1,n=[],i=oo){this.name=t,this.tracks=n,this.duration=e,this.blendMode=i,this.uuid=ni(),this.userData={},this.duration<0&&this.resetDuration()}static parse(t){const e=[],n=t.tracks,i=1/(t.fps||1);for(let r=0,a=n.length;r!==a;++r)e.push(dM(n[r]).scale(i));const s=new this(t.name,t.duration,e,t.blendMode);return s.uuid=t.uuid,s.userData=JSON.parse(t.userData||"{}"),s}static toJSON(t){const e=[],n=t.tracks,i={name:t.name,duration:t.duration,tracks:e,uuid:t.uuid,blendMode:t.blendMode,userData:JSON.stringify(t.userData)};for(let s=0,r=n.length;s!==r;++s)e.push(di.toJSON(n[s]));return i}static CreateFromMorphTargetSequence(t,e,n,i){const s=e.length,r=[];for(let a=0;a<s;a++){let l=[],c=[];l.push((a+s-1)%s,a,(a+1)%s),c.push(0,1,0);const d=Lp(l);l=Uh(l,1,d),c=Uh(c,1,d),!i&&l[0]===0&&(l.push(s),c.push(c[0])),r.push(new Aa(".morphTargetInfluences["+e[a].name+"]",l,c).scale(1/n))}return new this(t,-1,r)}static findByName(t,e){let n=t;if(!Array.isArray(t)){const i=t;n=i.geometry&&i.geometry.animations||i.animations}for(let i=0;i<n.length;i++)if(n[i].name===e)return n[i];return null}static CreateClipsFromMorphTargetSequences(t,e,n){const i={},s=/^([\w-]*?)([\d]+)$/;for(let a=0,l=t.length;a<l;a++){const c=t[a],d=c.name.match(s);if(d&&d.length>1){const p=d[1];let m=i[p];m||(i[p]=m=[]),m.push(c)}}const r=[];for(const a in i)r.push(this.CreateFromMorphTargetSequence(a,i[a],e,n));return r}static parseAnimation(t,e){if(console.warn("THREE.AnimationClip: parseAnimation() is deprecated and will be removed with r185"),!t)return console.error("THREE.AnimationClip: No animation in JSONLoader data."),null;const n=function(p,m,g,_,y){if(g.length!==0){const E=[],A=[];Nh(g,E,A,_),E.length!==0&&y.push(new p(m,E,A))}},i=[],s=t.name||"default",r=t.fps||30,a=t.blendMode;let l=t.length||-1;const c=t.hierarchy||[];for(let p=0;p<c.length;p++){const m=c[p].keys;if(!(!m||m.length===0))if(m[0].morphTargets){const g={};let _;for(_=0;_<m.length;_++)if(m[_].morphTargets)for(let y=0;y<m[_].morphTargets.length;y++)g[m[_].morphTargets[y]]=-1;for(const y in g){const E=[],A=[];for(let U=0;U!==m[_].morphTargets.length;++U){const P=m[_];E.push(P.time),A.push(P.morphTarget===y?1:0)}i.push(new Aa(".morphTargetInfluence["+y+"]",E,A))}l=g.length*r}else{const g=".bones["+e[p].name+"]";n(Ca,g+".position",m,"pos",i),n(wa,g+".quaternion",m,"rot",i),n(Ca,g+".scale",m,"scl",i)}}return i.length===0?null:new this(s,l,i,a)}resetDuration(){const t=this.tracks;let e=0;for(let n=0,i=t.length;n!==i;++n){const s=this.tracks[n];e=Math.max(e,s.times[s.times.length-1])}return this.duration=e,this}trim(){for(let t=0;t<this.tracks.length;t++)this.tracks[t].trim(0,this.duration);return this}validate(){let t=!0;for(let e=0;e<this.tracks.length;e++)t=t&&this.tracks[e].validate();return t}optimize(){for(let t=0;t<this.tracks.length;t++)this.tracks[t].optimize();return this}clone(){const t=[];for(let n=0;n<this.tracks.length;n++)t.push(this.tracks[n].clone());const e=new this.constructor(this.name,this.duration,t,this.blendMode);return e.userData=JSON.parse(JSON.stringify(this.userData)),e}toJSON(){return this.constructor.toJSON(this)}}function uM(u){switch(u.toLowerCase()){case"scalar":case"double":case"float":case"number":case"integer":return Aa;case"vector":case"vector2":case"vector3":case"vector4":return Ca;case"color":return Oh;case"quaternion":return wa;case"bool":case"boolean":return zs;case"string":return ks}throw new Error("THREE.KeyframeTrack: Unsupported typeName: "+u)}function dM(u){if(u.type===void 0)throw new Error("THREE.KeyframeTrack: track type undefined, can not parse");const t=uM(u.type);if(u.times===void 0){const e=[],n=[];Nh(u.keys,e,n,"value"),u.times=e,u.values=n}return t.parse!==void 0?t.parse(u):new t(u.name,u.times,u.values,u.interpolation)}const Fi={enabled:!1,files:{},add:function(u,t){this.enabled!==!1&&(this.files[u]=t)},get:function(u){if(this.enabled!==!1)return this.files[u]},remove:function(u){delete this.files[u]},clear:function(){this.files={}}};class Bh{constructor(t,e,n){const i=this;let s=!1,r=0,a=0,l;const c=[];this.onStart=void 0,this.onLoad=t,this.onProgress=e,this.onError=n,this.abortController=new AbortController,this.itemStart=function(d){a++,s===!1&&i.onStart!==void 0&&i.onStart(d,r,a),s=!0},this.itemEnd=function(d){r++,i.onProgress!==void 0&&i.onProgress(d,r,a),r===a&&(s=!1,i.onLoad!==void 0&&i.onLoad())},this.itemError=function(d){i.onError!==void 0&&i.onError(d)},this.resolveURL=function(d){return l?l(d):d},this.setURLModifier=function(d){return l=d,this},this.addHandler=function(d,p){return c.push(d,p),this},this.removeHandler=function(d){const p=c.indexOf(d);return p!==-1&&c.splice(p,2),this},this.getHandler=function(d){for(let p=0,m=c.length;p<m;p+=2){const g=c[p],_=c[p+1];if(g.global&&(g.lastIndex=0),g.test(d))return _}return null},this.abort=function(){return this.abortController.abort(),this.abortController=new AbortController,this}}}const Fp=new Bh;class jn{constructor(t){this.manager=t!==void 0?t:Fp,this.crossOrigin="anonymous",this.withCredentials=!1,this.path="",this.resourcePath="",this.requestHeader={}}load(){}loadAsync(t,e){const n=this;return new Promise(function(i,s){n.load(t,i,e,s)})}parse(){}setCrossOrigin(t){return this.crossOrigin=t,this}setWithCredentials(t){return this.withCredentials=t,this}setPath(t){return this.path=t,this}setResourcePath(t){return this.resourcePath=t,this}setRequestHeader(t){return this.requestHeader=t,this}abort(){return this}}jn.DEFAULT_MATERIAL_NAME="__DEFAULT";const Zi={};class fM extends Error{constructor(t,e){super(t),this.response=e}}class $i extends jn{constructor(t){super(t),this.mimeType="",this.responseType="",this._abortController=new AbortController}load(t,e,n,i){t===void 0&&(t=""),this.path!==void 0&&(t=this.path+t),t=this.manager.resolveURL(t);const s=Fi.get(`file:${t}`);if(s!==void 0)return this.manager.itemStart(t),setTimeout(()=>{e&&e(s),this.manager.itemEnd(t)},0),s;if(Zi[t]!==void 0){Zi[t].push({onLoad:e,onProgress:n,onError:i});return}Zi[t]=[],Zi[t].push({onLoad:e,onProgress:n,onError:i});const r=new Request(t,{headers:new Headers(this.requestHeader),credentials:this.withCredentials?"include":"same-origin",signal:typeof AbortSignal.any=="function"?AbortSignal.any([this._abortController.signal,this.manager.abortController.signal]):this._abortController.signal}),a=this.mimeType,l=this.responseType;fetch(r).then(c=>{if(c.status===200||c.status===0){if(c.status===0&&console.warn("THREE.FileLoader: HTTP Status 0 received."),typeof ReadableStream=="undefined"||c.body===void 0||c.body.getReader===void 0)return c;const d=Zi[t],p=c.body.getReader(),m=c.headers.get("X-File-Size")||c.headers.get("Content-Length"),g=m?parseInt(m):0,_=g!==0;let y=0;const E=new ReadableStream({start(A){U();function U(){p.read().then(({done:P,value:F})=>{if(P)A.close();else{y+=F.byteLength;const $=new ProgressEvent("progress",{lengthComputable:_,loaded:y,total:g});for(let st=0,ut=d.length;st<ut;st++){const at=d[st];at.onProgress&&at.onProgress($)}A.enqueue(F),U()}},P=>{A.error(P)})}}});return new Response(E)}else throw new fM(`fetch for "${c.url}" responded with ${c.status}: ${c.statusText}`,c)}).then(c=>{switch(l){case"arraybuffer":return c.arrayBuffer();case"blob":return c.blob();case"document":return c.text().then(d=>new DOMParser().parseFromString(d,a));case"json":return c.json();default:if(a==="")return c.text();{const p=/charset="?([^;"\s]*)"?/i.exec(a),m=p&&p[1]?p[1].toLowerCase():void 0,g=new TextDecoder(m);return c.arrayBuffer().then(_=>g.decode(_))}}}).then(c=>{Fi.add(`file:${t}`,c);const d=Zi[t];delete Zi[t];for(let p=0,m=d.length;p<m;p++){const g=d[p];g.onLoad&&g.onLoad(c)}}).catch(c=>{const d=Zi[t];if(d===void 0)throw this.manager.itemError(t),c;delete Zi[t];for(let p=0,m=d.length;p<m;p++){const g=d[p];g.onError&&g.onError(c)}this.manager.itemError(t)}).finally(()=>{this.manager.itemEnd(t)}),this.manager.itemStart(t)}setResponseType(t){return this.responseType=t,this}setMimeType(t){return this.mimeType=t,this}abort(){return this._abortController.abort(),this._abortController=new AbortController,this}}class pM extends jn{constructor(t){super(t)}load(t,e,n,i){const s=this,r=new $i(this.manager);r.setPath(this.path),r.setRequestHeader(this.requestHeader),r.setWithCredentials(this.withCredentials),r.load(t,function(a){try{e(s.parse(JSON.parse(a)))}catch(l){i?i(l):console.error(l),s.manager.itemError(t)}},n,i)}parse(t){const e=[];for(let n=0;n<t.length;n++){const i=Ra.parse(t[n]);e.push(i)}return e}}class mM extends jn{constructor(t){super(t)}load(t,e,n,i){const s=this,r=[],a=new Ko,l=new $i(this.manager);l.setPath(this.path),l.setResponseType("arraybuffer"),l.setRequestHeader(this.requestHeader),l.setWithCredentials(s.withCredentials);let c=0;function d(p){l.load(t[p],function(m){const g=s.parse(m,!0);r[p]={width:g.width,height:g.height,format:g.format,mipmaps:g.mipmaps},c+=1,c===6&&(g.mipmapCount===1&&(a.minFilter=B),a.image=r,a.format=g.format,a.needsUpdate=!0,e&&e(a))},n,i)}if(Array.isArray(t))for(let p=0,m=t.length;p<m;++p)d(p);else l.load(t,function(p){const m=s.parse(p,!0);if(m.isCubemap){const g=m.mipmaps.length/m.mipmapCount;for(let _=0;_<g;_++){r[_]={mipmaps:[]};for(let y=0;y<m.mipmapCount;y++)r[_].mipmaps.push(m.mipmaps[_*m.mipmapCount+y]),r[_].format=m.format,r[_].width=m.width,r[_].height=m.height}a.image=r}else a.image.width=m.width,a.image.height=m.height,a.mipmaps=m.mipmaps;m.mipmapCount===1&&(a.minFilter=B),a.format=m.format,a.needsUpdate=!0,e&&e(a)},n,i);return a}}const Pr=new WeakMap;class Ia extends jn{constructor(t){super(t)}load(t,e,n,i){this.path!==void 0&&(t=this.path+t),t=this.manager.resolveURL(t);const s=this,r=Fi.get(`image:${t}`);if(r!==void 0){if(r.complete===!0)s.manager.itemStart(t),setTimeout(function(){e&&e(r),s.manager.itemEnd(t)},0);else{let p=Pr.get(r);p===void 0&&(p=[],Pr.set(r,p)),p.push({onLoad:e,onError:i})}return r}const a=ta("img");function l(){d(),e&&e(this);const p=Pr.get(this)||[];for(let m=0;m<p.length;m++){const g=p[m];g.onLoad&&g.onLoad(this)}Pr.delete(this),s.manager.itemEnd(t)}function c(p){d(),i&&i(p),Fi.remove(`image:${t}`);const m=Pr.get(this)||[];for(let g=0;g<m.length;g++){const _=m[g];_.onError&&_.onError(p)}Pr.delete(this),s.manager.itemError(t),s.manager.itemEnd(t)}function d(){a.removeEventListener("load",l,!1),a.removeEventListener("error",c,!1)}return a.addEventListener("load",l,!1),a.addEventListener("error",c,!1),t.slice(0,5)!=="data:"&&this.crossOrigin!==void 0&&(a.crossOrigin=this.crossOrigin),Fi.add(`image:${t}`,a),s.manager.itemStart(t),a.src=t,a}}class gM extends jn{constructor(t){super(t)}load(t,e,n,i){const s=new Ro;s.colorSpace=ei;const r=new Ia(this.manager);r.setCrossOrigin(this.crossOrigin),r.setPath(this.path);let a=0;function l(c){r.load(t[c],function(d){s.images[c]=d,a++,a===6&&(s.needsUpdate=!0,e&&e(s))},void 0,i)}for(let c=0;c<t.length;++c)l(c);return s}}class _M extends jn{constructor(t){super(t)}load(t,e,n,i){const s=this,r=new Li,a=new $i(this.manager);return a.setResponseType("arraybuffer"),a.setRequestHeader(this.requestHeader),a.setPath(this.path),a.setWithCredentials(s.withCredentials),a.load(t,function(l){let c;try{c=s.parse(l)}catch(d){if(i!==void 0)i(d);else{console.error(d);return}}c.image!==void 0?r.image=c.image:c.data!==void 0&&(r.image.width=c.width,r.image.height=c.height,r.image.data=c.data),r.wrapS=c.wrapS!==void 0?c.wrapS:Ot,r.wrapT=c.wrapT!==void 0?c.wrapT:Ot,r.magFilter=c.magFilter!==void 0?c.magFilter:B,r.minFilter=c.minFilter!==void 0?c.minFilter:B,r.anisotropy=c.anisotropy!==void 0?c.anisotropy:1,c.colorSpace!==void 0&&(r.colorSpace=c.colorSpace),c.flipY!==void 0&&(r.flipY=c.flipY),c.format!==void 0&&(r.format=c.format),c.type!==void 0&&(r.type=c.type),c.mipmaps!==void 0&&(r.mipmaps=c.mipmaps,r.minFilter=Bt),c.mipmapCount===1&&(r.minFilter=B),c.generateMipmaps!==void 0&&(r.generateMipmaps=c.generateMipmaps),r.needsUpdate=!0,e&&e(r,c)},n,i),r}}class xM extends jn{constructor(t){super(t)}load(t,e,n,i){const s=new dn,r=new Ia(this.manager);return r.setCrossOrigin(this.crossOrigin),r.setPath(this.path),r.load(t,function(a){s.image=a,s.needsUpdate=!0,e!==void 0&&e(s)},n,i),s}}class hs extends De{constructor(t,e=1){super(),this.isLight=!0,this.type="Light",this.color=new fe(t),this.intensity=e}dispose(){}copy(t,e){return super.copy(t,e),this.color.copy(t.color),this.intensity=t.intensity,this}toJSON(t){const e=super.toJSON(t);return e.object.color=this.color.getHex(),e.object.intensity=this.intensity,this.groundColor!==void 0&&(e.object.groundColor=this.groundColor.getHex()),this.distance!==void 0&&(e.object.distance=this.distance),this.angle!==void 0&&(e.object.angle=this.angle),this.decay!==void 0&&(e.object.decay=this.decay),this.penumbra!==void 0&&(e.object.penumbra=this.penumbra),this.shadow!==void 0&&(e.object.shadow=this.shadow.toJSON()),this.target!==void 0&&(e.object.target=this.target.uuid),e}}class Op extends hs{constructor(t,e,n){super(t,n),this.isHemisphereLight=!0,this.type="HemisphereLight",this.position.copy(De.DEFAULT_UP),this.updateMatrix(),this.groundColor=new fe(e)}copy(t,e){return super.copy(t,e),this.groundColor.copy(t.groundColor),this}}const zh=new ge,Bp=new D,zp=new D;class kh{constructor(t){this.camera=t,this.intensity=1,this.bias=0,this.normalBias=0,this.radius=1,this.blurSamples=8,this.mapSize=new At(512,512),this.mapType=pt,this.map=null,this.mapPass=null,this.matrix=new ge,this.autoUpdate=!0,this.needsUpdate=!1,this._frustum=new Vo,this._frameExtents=new At(1,1),this._viewportCount=1,this._viewports=[new Mn(0,0,1,1)]}getViewportCount(){return this._viewportCount}getFrustum(){return this._frustum}updateMatrices(t){const e=this.camera,n=this.matrix;Bp.setFromMatrixPosition(t.matrixWorld),e.position.copy(Bp),zp.setFromMatrixPosition(t.target.matrixWorld),e.lookAt(zp),e.updateMatrixWorld(),zh.multiplyMatrices(e.projectionMatrix,e.matrixWorldInverse),this._frustum.setFromProjectionMatrix(zh,e.coordinateSystem,e.reversedDepth),e.reversedDepth?n.set(.5,0,0,.5,0,.5,0,.5,0,0,1,0,0,0,0,1):n.set(.5,0,0,.5,0,.5,0,.5,0,0,.5,.5,0,0,0,1),n.multiply(zh)}getViewport(t){return this._viewports[t]}getFrameExtents(){return this._frameExtents}dispose(){this.map&&this.map.dispose(),this.mapPass&&this.mapPass.dispose()}copy(t){return this.camera=t.camera.clone(),this.intensity=t.intensity,this.bias=t.bias,this.radius=t.radius,this.autoUpdate=t.autoUpdate,this.needsUpdate=t.needsUpdate,this.normalBias=t.normalBias,this.blurSamples=t.blurSamples,this.mapSize.copy(t.mapSize),this}clone(){return new this.constructor().copy(this)}toJSON(){const t={};return this.intensity!==1&&(t.intensity=this.intensity),this.bias!==0&&(t.bias=this.bias),this.normalBias!==0&&(t.normalBias=this.normalBias),this.radius!==1&&(t.radius=this.radius),(this.mapSize.x!==512||this.mapSize.y!==512)&&(t.mapSize=this.mapSize.toArray()),t.camera=this.camera.toJSON(!1).object,delete t.camera.matrix,t}}class vM extends kh{constructor(){super(new ri(50,1,.5,500)),this.isSpotLightShadow=!0,this.focus=1,this.aspect=1}updateMatrices(t){const e=this.camera,n=or*2*t.angle*this.focus,i=this.mapSize.width/this.mapSize.height*this.aspect,s=t.distance||e.far;(n!==e.fov||i!==e.aspect||s!==e.far)&&(e.fov=n,e.aspect=i,e.far=s,e.updateProjectionMatrix()),super.updateMatrices(t)}copy(t){return super.copy(t),this.focus=t.focus,this}}class kp extends hs{constructor(t,e,n=0,i=Math.PI/3,s=0,r=2){super(t,e),this.isSpotLight=!0,this.type="SpotLight",this.position.copy(De.DEFAULT_UP),this.updateMatrix(),this.target=new De,this.distance=n,this.angle=i,this.penumbra=s,this.decay=r,this.map=null,this.shadow=new vM}get power(){return this.intensity*Math.PI}set power(t){this.intensity=t/Math.PI}dispose(){this.shadow.dispose()}copy(t,e){return super.copy(t,e),this.distance=t.distance,this.angle=t.angle,this.penumbra=t.penumbra,this.decay=t.decay,this.target=t.target.clone(),this.shadow=t.shadow.clone(),this}}const Vp=new ge,Pa=new D,Vh=new D;class yM extends kh{constructor(){super(new ri(90,1,.5,500)),this.isPointLightShadow=!0,this._frameExtents=new At(4,2),this._viewportCount=6,this._viewports=[new Mn(2,1,1,1),new Mn(0,1,1,1),new Mn(3,1,1,1),new Mn(1,1,1,1),new Mn(3,0,1,1),new Mn(1,0,1,1)],this._cubeDirections=[new D(1,0,0),new D(-1,0,0),new D(0,0,1),new D(0,0,-1),new D(0,1,0),new D(0,-1,0)],this._cubeUps=[new D(0,1,0),new D(0,1,0),new D(0,1,0),new D(0,1,0),new D(0,0,1),new D(0,0,-1)]}updateMatrices(t,e=0){const n=this.camera,i=this.matrix,s=t.distance||n.far;s!==n.far&&(n.far=s,n.updateProjectionMatrix()),Pa.setFromMatrixPosition(t.matrixWorld),n.position.copy(Pa),Vh.copy(n.position),Vh.add(this._cubeDirections[e]),n.up.copy(this._cubeUps[e]),n.lookAt(Vh),n.updateMatrixWorld(),i.makeTranslation(-Pa.x,-Pa.y,-Pa.z),Vp.multiplyMatrices(n.projectionMatrix,n.matrixWorldInverse),this._frustum.setFromProjectionMatrix(Vp,n.coordinateSystem,n.reversedDepth)}}class Hp extends hs{constructor(t,e,n=0,i=2){super(t,e),this.isPointLight=!0,this.type="PointLight",this.distance=n,this.decay=i,this.shadow=new yM}get power(){return this.intensity*4*Math.PI}set power(t){this.intensity=t/(4*Math.PI)}dispose(){this.shadow.dispose()}copy(t,e){return super.copy(t,e),this.distance=t.distance,this.decay=t.decay,this.shadow=t.shadow.clone(),this}}class Hh extends Co{constructor(t=-1,e=1,n=1,i=-1,s=.1,r=2e3){super(),this.isOrthographicCamera=!0,this.type="OrthographicCamera",this.zoom=1,this.view=null,this.left=t,this.right=e,this.top=n,this.bottom=i,this.near=s,this.far=r,this.updateProjectionMatrix()}copy(t,e){return super.copy(t,e),this.left=t.left,this.right=t.right,this.top=t.top,this.bottom=t.bottom,this.near=t.near,this.far=t.far,this.zoom=t.zoom,this.view=t.view===null?null:Object.assign({},t.view),this}setViewOffset(t,e,n,i,s,r){this.view===null&&(this.view={enabled:!0,fullWidth:1,fullHeight:1,offsetX:0,offsetY:0,width:1,height:1}),this.view.enabled=!0,this.view.fullWidth=t,this.view.fullHeight=e,this.view.offsetX=n,this.view.offsetY=i,this.view.width=s,this.view.height=r,this.updateProjectionMatrix()}clearViewOffset(){this.view!==null&&(this.view.enabled=!1),this.updateProjectionMatrix()}updateProjectionMatrix(){const t=(this.right-this.left)/(2*this.zoom),e=(this.top-this.bottom)/(2*this.zoom),n=(this.right+this.left)/2,i=(this.top+this.bottom)/2;let s=n-t,r=n+t,a=i+e,l=i-e;if(this.view!==null&&this.view.enabled){const c=(this.right-this.left)/this.view.fullWidth/this.zoom,d=(this.top-this.bottom)/this.view.fullHeight/this.zoom;s+=c*this.view.offsetX,r=s+c*this.view.width,a-=d*this.view.offsetY,l=a-d*this.view.height}this.projectionMatrix.makeOrthographic(s,r,a,l,this.near,this.far,this.coordinateSystem,this.reversedDepth),this.projectionMatrixInverse.copy(this.projectionMatrix).invert()}toJSON(t){const e=super.toJSON(t);return e.object.zoom=this.zoom,e.object.left=this.left,e.object.right=this.right,e.object.top=this.top,e.object.bottom=this.bottom,e.object.near=this.near,e.object.far=this.far,this.view!==null&&(e.object.view=Object.assign({},this.view)),e}}class MM extends kh{constructor(){super(new Hh(-5,5,5,-5,.5,500)),this.isDirectionalLightShadow=!0}}class Gp extends hs{constructor(t,e){super(t,e),this.isDirectionalLight=!0,this.type="DirectionalLight",this.position.copy(De.DEFAULT_UP),this.updateMatrix(),this.target=new De,this.shadow=new MM}dispose(){this.shadow.dispose()}copy(t){return super.copy(t),this.target=t.target.clone(),this.shadow=t.shadow.clone(),this}}class Wp extends hs{constructor(t,e){super(t,e),this.isAmbientLight=!0,this.type="AmbientLight"}}class Xp extends hs{constructor(t,e,n=10,i=10){super(t,e),this.isRectAreaLight=!0,this.type="RectAreaLight",this.width=n,this.height=i}get power(){return this.intensity*this.width*this.height*Math.PI}set power(t){this.intensity=t/(this.width*this.height*Math.PI)}copy(t){return super.copy(t),this.width=t.width,this.height=t.height,this}toJSON(t){const e=super.toJSON(t);return e.object.width=this.width,e.object.height=this.height,e}}class qp{constructor(){this.isSphericalHarmonics3=!0,this.coefficients=[];for(let t=0;t<9;t++)this.coefficients.push(new D)}set(t){for(let e=0;e<9;e++)this.coefficients[e].copy(t[e]);return this}zero(){for(let t=0;t<9;t++)this.coefficients[t].set(0,0,0);return this}getAt(t,e){const n=t.x,i=t.y,s=t.z,r=this.coefficients;return e.copy(r[0]).multiplyScalar(.282095),e.addScaledVector(r[1],.488603*i),e.addScaledVector(r[2],.488603*s),e.addScaledVector(r[3],.488603*n),e.addScaledVector(r[4],1.092548*(n*i)),e.addScaledVector(r[5],1.092548*(i*s)),e.addScaledVector(r[6],.315392*(3*s*s-1)),e.addScaledVector(r[7],1.092548*(n*s)),e.addScaledVector(r[8],.546274*(n*n-i*i)),e}getIrradianceAt(t,e){const n=t.x,i=t.y,s=t.z,r=this.coefficients;return e.copy(r[0]).multiplyScalar(.886227),e.addScaledVector(r[1],1.023328*i),e.addScaledVector(r[2],1.023328*s),e.addScaledVector(r[3],1.023328*n),e.addScaledVector(r[4],.858086*n*i),e.addScaledVector(r[5],.858086*i*s),e.addScaledVector(r[6],.743125*s*s-.247708),e.addScaledVector(r[7],.858086*n*s),e.addScaledVector(r[8],.429043*(n*n-i*i)),e}add(t){for(let e=0;e<9;e++)this.coefficients[e].add(t.coefficients[e]);return this}addScaledSH(t,e){for(let n=0;n<9;n++)this.coefficients[n].addScaledVector(t.coefficients[n],e);return this}scale(t){for(let e=0;e<9;e++)this.coefficients[e].multiplyScalar(t);return this}lerp(t,e){for(let n=0;n<9;n++)this.coefficients[n].lerp(t.coefficients[n],e);return this}equals(t){for(let e=0;e<9;e++)if(!this.coefficients[e].equals(t.coefficients[e]))return!1;return!0}copy(t){return this.set(t.coefficients)}clone(){return new this.constructor().copy(this)}fromArray(t,e=0){const n=this.coefficients;for(let i=0;i<9;i++)n[i].fromArray(t,e+i*3);return this}toArray(t=[],e=0){const n=this.coefficients;for(let i=0;i<9;i++)n[i].toArray(t,e+i*3);return t}static getBasisAt(t,e){const n=t.x,i=t.y,s=t.z;e[0]=.282095,e[1]=.488603*i,e[2]=.488603*s,e[3]=.488603*n,e[4]=1.092548*n*i,e[5]=1.092548*i*s,e[6]=.315392*(3*s*s-1),e[7]=1.092548*n*s,e[8]=.546274*(n*n-i*i)}}class Yp extends hs{constructor(t=new qp,e=1){super(void 0,e),this.isLightProbe=!0,this.sh=t}copy(t){return super.copy(t),this.sh.copy(t.sh),this}fromJSON(t){return this.intensity=t.intensity,this.sh.fromArray(t.sh),this}toJSON(t){const e=super.toJSON(t);return e.object.sh=this.sh.toArray(),e}}class yl extends jn{constructor(t){super(t),this.textures={}}load(t,e,n,i){const s=this,r=new $i(s.manager);r.setPath(s.path),r.setRequestHeader(s.requestHeader),r.setWithCredentials(s.withCredentials),r.load(t,function(a){try{e(s.parse(JSON.parse(a)))}catch(l){i?i(l):console.error(l),s.manager.itemError(t)}},n,i)}parse(t){const e=this.textures;function n(s){return e[s]===void 0&&console.warn("THREE.MaterialLoader: Undefined texture",s),e[s]}const i=this.createMaterialFromType(t.type);if(t.uuid!==void 0&&(i.uuid=t.uuid),t.name!==void 0&&(i.name=t.name),t.color!==void 0&&i.color!==void 0&&i.color.setHex(t.color),t.roughness!==void 0&&(i.roughness=t.roughness),t.metalness!==void 0&&(i.metalness=t.metalness),t.sheen!==void 0&&(i.sheen=t.sheen),t.sheenColor!==void 0&&(i.sheenColor=new fe().setHex(t.sheenColor)),t.sheenRoughness!==void 0&&(i.sheenRoughness=t.sheenRoughness),t.emissive!==void 0&&i.emissive!==void 0&&i.emissive.setHex(t.emissive),t.specular!==void 0&&i.specular!==void 0&&i.specular.setHex(t.specular),t.specularIntensity!==void 0&&(i.specularIntensity=t.specularIntensity),t.specularColor!==void 0&&i.specularColor!==void 0&&i.specularColor.setHex(t.specularColor),t.shininess!==void 0&&(i.shininess=t.shininess),t.clearcoat!==void 0&&(i.clearcoat=t.clearcoat),t.clearcoatRoughness!==void 0&&(i.clearcoatRoughness=t.clearcoatRoughness),t.dispersion!==void 0&&(i.dispersion=t.dispersion),t.iridescence!==void 0&&(i.iridescence=t.iridescence),t.iridescenceIOR!==void 0&&(i.iridescenceIOR=t.iridescenceIOR),t.iridescenceThicknessRange!==void 0&&(i.iridescenceThicknessRange=t.iridescenceThicknessRange),t.transmission!==void 0&&(i.transmission=t.transmission),t.thickness!==void 0&&(i.thickness=t.thickness),t.attenuationDistance!==void 0&&(i.attenuationDistance=t.attenuationDistance),t.attenuationColor!==void 0&&i.attenuationColor!==void 0&&i.attenuationColor.setHex(t.attenuationColor),t.anisotropy!==void 0&&(i.anisotropy=t.anisotropy),t.anisotropyRotation!==void 0&&(i.anisotropyRotation=t.anisotropyRotation),t.fog!==void 0&&(i.fog=t.fog),t.flatShading!==void 0&&(i.flatShading=t.flatShading),t.blending!==void 0&&(i.blending=t.blending),t.combine!==void 0&&(i.combine=t.combine),t.side!==void 0&&(i.side=t.side),t.shadowSide!==void 0&&(i.shadowSide=t.shadowSide),t.opacity!==void 0&&(i.opacity=t.opacity),t.transparent!==void 0&&(i.transparent=t.transparent),t.alphaTest!==void 0&&(i.alphaTest=t.alphaTest),t.alphaHash!==void 0&&(i.alphaHash=t.alphaHash),t.depthFunc!==void 0&&(i.depthFunc=t.depthFunc),t.depthTest!==void 0&&(i.depthTest=t.depthTest),t.depthWrite!==void 0&&(i.depthWrite=t.depthWrite),t.colorWrite!==void 0&&(i.colorWrite=t.colorWrite),t.blendSrc!==void 0&&(i.blendSrc=t.blendSrc),t.blendDst!==void 0&&(i.blendDst=t.blendDst),t.blendEquation!==void 0&&(i.blendEquation=t.blendEquation),t.blendSrcAlpha!==void 0&&(i.blendSrcAlpha=t.blendSrcAlpha),t.blendDstAlpha!==void 0&&(i.blendDstAlpha=t.blendDstAlpha),t.blendEquationAlpha!==void 0&&(i.blendEquationAlpha=t.blendEquationAlpha),t.blendColor!==void 0&&i.blendColor!==void 0&&i.blendColor.setHex(t.blendColor),t.blendAlpha!==void 0&&(i.blendAlpha=t.blendAlpha),t.stencilWriteMask!==void 0&&(i.stencilWriteMask=t.stencilWriteMask),t.stencilFunc!==void 0&&(i.stencilFunc=t.stencilFunc),t.stencilRef!==void 0&&(i.stencilRef=t.stencilRef),t.stencilFuncMask!==void 0&&(i.stencilFuncMask=t.stencilFuncMask),t.stencilFail!==void 0&&(i.stencilFail=t.stencilFail),t.stencilZFail!==void 0&&(i.stencilZFail=t.stencilZFail),t.stencilZPass!==void 0&&(i.stencilZPass=t.stencilZPass),t.stencilWrite!==void 0&&(i.stencilWrite=t.stencilWrite),t.wireframe!==void 0&&(i.wireframe=t.wireframe),t.wireframeLinewidth!==void 0&&(i.wireframeLinewidth=t.wireframeLinewidth),t.wireframeLinecap!==void 0&&(i.wireframeLinecap=t.wireframeLinecap),t.wireframeLinejoin!==void 0&&(i.wireframeLinejoin=t.wireframeLinejoin),t.rotation!==void 0&&(i.rotation=t.rotation),t.linewidth!==void 0&&(i.linewidth=t.linewidth),t.dashSize!==void 0&&(i.dashSize=t.dashSize),t.gapSize!==void 0&&(i.gapSize=t.gapSize),t.scale!==void 0&&(i.scale=t.scale),t.polygonOffset!==void 0&&(i.polygonOffset=t.polygonOffset),t.polygonOffsetFactor!==void 0&&(i.polygonOffsetFactor=t.polygonOffsetFactor),t.polygonOffsetUnits!==void 0&&(i.polygonOffsetUnits=t.polygonOffsetUnits),t.dithering!==void 0&&(i.dithering=t.dithering),t.alphaToCoverage!==void 0&&(i.alphaToCoverage=t.alphaToCoverage),t.premultipliedAlpha!==void 0&&(i.premultipliedAlpha=t.premultipliedAlpha),t.forceSinglePass!==void 0&&(i.forceSinglePass=t.forceSinglePass),t.visible!==void 0&&(i.visible=t.visible),t.toneMapped!==void 0&&(i.toneMapped=t.toneMapped),t.userData!==void 0&&(i.userData=t.userData),t.vertexColors!==void 0&&(typeof t.vertexColors=="number"?i.vertexColors=t.vertexColors>0:i.vertexColors=t.vertexColors),t.uniforms!==void 0)for(const s in t.uniforms){const r=t.uniforms[s];switch(i.uniforms[s]={},r.type){case"t":i.uniforms[s].value=n(r.value);break;case"c":i.uniforms[s].value=new fe().setHex(r.value);break;case"v2":i.uniforms[s].value=new At().fromArray(r.value);break;case"v3":i.uniforms[s].value=new D().fromArray(r.value);break;case"v4":i.uniforms[s].value=new Mn().fromArray(r.value);break;case"m3":i.uniforms[s].value=new xi().fromArray(r.value);break;case"m4":i.uniforms[s].value=new ge().fromArray(r.value);break;default:i.uniforms[s].value=r.value}}if(t.defines!==void 0&&(i.defines=t.defines),t.vertexShader!==void 0&&(i.vertexShader=t.vertexShader),t.fragmentShader!==void 0&&(i.fragmentShader=t.fragmentShader),t.glslVersion!==void 0&&(i.glslVersion=t.glslVersion),t.extensions!==void 0)for(const s in t.extensions)i.extensions[s]=t.extensions[s];if(t.lights!==void 0&&(i.lights=t.lights),t.clipping!==void 0&&(i.clipping=t.clipping),t.size!==void 0&&(i.size=t.size),t.sizeAttenuation!==void 0&&(i.sizeAttenuation=t.sizeAttenuation),t.map!==void 0&&(i.map=n(t.map)),t.matcap!==void 0&&(i.matcap=n(t.matcap)),t.alphaMap!==void 0&&(i.alphaMap=n(t.alphaMap)),t.bumpMap!==void 0&&(i.bumpMap=n(t.bumpMap)),t.bumpScale!==void 0&&(i.bumpScale=t.bumpScale),t.normalMap!==void 0&&(i.normalMap=n(t.normalMap)),t.normalMapType!==void 0&&(i.normalMapType=t.normalMapType),t.normalScale!==void 0){let s=t.normalScale;Array.isArray(s)===!1&&(s=[s,s]),i.normalScale=new At().fromArray(s)}return t.displacementMap!==void 0&&(i.displacementMap=n(t.displacementMap)),t.displacementScale!==void 0&&(i.displacementScale=t.displacementScale),t.displacementBias!==void 0&&(i.displacementBias=t.displacementBias),t.roughnessMap!==void 0&&(i.roughnessMap=n(t.roughnessMap)),t.metalnessMap!==void 0&&(i.metalnessMap=n(t.metalnessMap)),t.emissiveMap!==void 0&&(i.emissiveMap=n(t.emissiveMap)),t.emissiveIntensity!==void 0&&(i.emissiveIntensity=t.emissiveIntensity),t.specularMap!==void 0&&(i.specularMap=n(t.specularMap)),t.specularIntensityMap!==void 0&&(i.specularIntensityMap=n(t.specularIntensityMap)),t.specularColorMap!==void 0&&(i.specularColorMap=n(t.specularColorMap)),t.envMap!==void 0&&(i.envMap=n(t.envMap)),t.envMapRotation!==void 0&&i.envMapRotation.fromArray(t.envMapRotation),t.envMapIntensity!==void 0&&(i.envMapIntensity=t.envMapIntensity),t.reflectivity!==void 0&&(i.reflectivity=t.reflectivity),t.refractionRatio!==void 0&&(i.refractionRatio=t.refractionRatio),t.lightMap!==void 0&&(i.lightMap=n(t.lightMap)),t.lightMapIntensity!==void 0&&(i.lightMapIntensity=t.lightMapIntensity),t.aoMap!==void 0&&(i.aoMap=n(t.aoMap)),t.aoMapIntensity!==void 0&&(i.aoMapIntensity=t.aoMapIntensity),t.gradientMap!==void 0&&(i.gradientMap=n(t.gradientMap)),t.clearcoatMap!==void 0&&(i.clearcoatMap=n(t.clearcoatMap)),t.clearcoatRoughnessMap!==void 0&&(i.clearcoatRoughnessMap=n(t.clearcoatRoughnessMap)),t.clearcoatNormalMap!==void 0&&(i.clearcoatNormalMap=n(t.clearcoatNormalMap)),t.clearcoatNormalScale!==void 0&&(i.clearcoatNormalScale=new At().fromArray(t.clearcoatNormalScale)),t.iridescenceMap!==void 0&&(i.iridescenceMap=n(t.iridescenceMap)),t.iridescenceThicknessMap!==void 0&&(i.iridescenceThicknessMap=n(t.iridescenceThicknessMap)),t.transmissionMap!==void 0&&(i.transmissionMap=n(t.transmissionMap)),t.thicknessMap!==void 0&&(i.thicknessMap=n(t.thicknessMap)),t.anisotropyMap!==void 0&&(i.anisotropyMap=n(t.anisotropyMap)),t.sheenColorMap!==void 0&&(i.sheenColorMap=n(t.sheenColorMap)),t.sheenRoughnessMap!==void 0&&(i.sheenRoughnessMap=n(t.sheenRoughnessMap)),i}setTextures(t){return this.textures=t,this}createMaterialFromType(t){return yl.createMaterialFromType(t)}static createMaterialFromType(t){const e={ShadowMaterial:yp,SpriteMaterial:hh,RawShaderMaterial:Mp,ShaderMaterial:wo,PointsMaterial:vh,MeshPhysicalMaterial:Sp,MeshStandardMaterial:Dh,MeshPhongMaterial:bp,MeshToonMaterial:Tp,MeshNormalMaterial:Ep,MeshLambertMaterial:Ap,MeshDepthMaterial:wp,MeshDistanceMaterial:Cp,MeshBasicMaterial:Rs,MeshMatcapMaterial:Rp,LineDashedMaterial:Ip,LineBasicMaterial:Wn,Material:Fn};return new e[t]}}class Gh{static extractUrlBase(t){const e=t.lastIndexOf("/");return e===-1?"./":t.slice(0,e+1)}static resolveURL(t,e){return typeof t!="string"||t===""?"":(/^https?:\/\//i.test(e)&&/^\//.test(t)&&(e=e.replace(/(^https?:\/\/[^\/]+).*/i,"$1")),/^(https?:)?\/\//i.test(t)||/^data:.*,.*$/i.test(t)||/^blob:.*$/i.test(t)?t:e+t)}}class Zp extends Se{constructor(){super(),this.isInstancedBufferGeometry=!0,this.type="InstancedBufferGeometry",this.instanceCount=1/0}copy(t){return super.copy(t),this.instanceCount=t.instanceCount,this}toJSON(){const t=super.toJSON();return t.instanceCount=this.instanceCount,t.isInstancedBufferGeometry=!0,t}}class $p extends jn{constructor(t){super(t)}load(t,e,n,i){const s=this,r=new $i(s.manager);r.setPath(s.path),r.setRequestHeader(s.requestHeader),r.setWithCredentials(s.withCredentials),r.load(t,function(a){try{e(s.parse(JSON.parse(a)))}catch(l){i?i(l):console.error(l),s.manager.itemError(t)}},n,i)}parse(t){const e={},n={};function i(g,_){if(e[_]!==void 0)return e[_];const E=g.interleavedBuffers[_],A=s(g,E.buffer),U=lr(E.type,A),P=new Lo(U,E.stride);return P.uuid=E.uuid,e[_]=P,P}function s(g,_){if(n[_]!==void 0)return n[_];const E=g.arrayBuffers[_],A=new Uint32Array(E).buffer;return n[_]=A,A}const r=t.isInstancedBufferGeometry?new Zp:new Se,a=t.data.index;if(a!==void 0){const g=lr(a.type,a.array);r.setIndex(new je(g,1))}const l=t.data.attributes;for(const g in l){const _=l[g];let y;if(_.isInterleavedBufferAttribute){const E=i(t.data,_.data);y=new Ps(E,_.itemSize,_.offset,_.normalized)}else{const E=lr(_.type,_.array),A=_.isInstancedBufferAttribute?Cr:je;y=new A(E,_.itemSize,_.normalized)}_.name!==void 0&&(y.name=_.name),_.usage!==void 0&&y.setUsage(_.usage),r.setAttribute(g,y)}const c=t.data.morphAttributes;if(c)for(const g in c){const _=c[g],y=[];for(let E=0,A=_.length;E<A;E++){const U=_[E];let P;if(U.isInterleavedBufferAttribute){const F=i(t.data,U.data);P=new Ps(F,U.itemSize,U.offset,U.normalized)}else{const F=lr(U.type,U.array);P=new je(F,U.itemSize,U.normalized)}U.name!==void 0&&(P.name=U.name),y.push(P)}r.morphAttributes[g]=y}t.data.morphTargetsRelative&&(r.morphTargetsRelative=!0);const p=t.data.groups||t.data.drawcalls||t.data.offsets;if(p!==void 0)for(let g=0,_=p.length;g!==_;++g){const y=p[g];r.addGroup(y.start,y.count,y.materialIndex)}const m=t.data.boundingSphere;return m!==void 0&&(r.boundingSphere=new Rn().fromJSON(m)),t.name&&(r.name=t.name),t.userData&&(r.userData=t.userData),r}}class SM extends jn{constructor(t){super(t)}load(t,e,n,i){const s=this,r=this.path===""?Gh.extractUrlBase(t):this.path;this.resourcePath=this.resourcePath||r;const a=new $i(this.manager);a.setPath(this.path),a.setRequestHeader(this.requestHeader),a.setWithCredentials(this.withCredentials),a.load(t,function(l){let c=null;try{c=JSON.parse(l)}catch(p){i!==void 0&&i(p),console.error("THREE:ObjectLoader: Can't parse "+t+".",p.message);return}const d=c.metadata;if(d===void 0||d.type===void 0||d.type.toLowerCase()==="geometry"){i!==void 0&&i(new Error("THREE.ObjectLoader: Can't load "+t)),console.error("THREE.ObjectLoader: Can't load "+t);return}s.parse(c,e)},n,i)}async loadAsync(t,e){const n=this,i=this.path===""?Gh.extractUrlBase(t):this.path;this.resourcePath=this.resourcePath||i;const s=new $i(this.manager);s.setPath(this.path),s.setRequestHeader(this.requestHeader),s.setWithCredentials(this.withCredentials);const r=await s.loadAsync(t,e),a=JSON.parse(r),l=a.metadata;if(l===void 0||l.type===void 0||l.type.toLowerCase()==="geometry")throw new Error("THREE.ObjectLoader: Can't load "+t);return await n.parseAsync(a)}parse(t,e){const n=this.parseAnimations(t.animations),i=this.parseShapes(t.shapes),s=this.parseGeometries(t.geometries,i),r=this.parseImages(t.images,function(){e!==void 0&&e(c)}),a=this.parseTextures(t.textures,r),l=this.parseMaterials(t.materials,a),c=this.parseObject(t.object,s,l,a,n),d=this.parseSkeletons(t.skeletons,c);if(this.bindSkeletons(c,d),this.bindLightTargets(c),e!==void 0){let p=!1;for(const m in r)if(r[m].data instanceof HTMLImageElement){p=!0;break}p===!1&&e(c)}return c}async parseAsync(t){const e=this.parseAnimations(t.animations),n=this.parseShapes(t.shapes),i=this.parseGeometries(t.geometries,n),s=await this.parseImagesAsync(t.images),r=this.parseTextures(t.textures,s),a=this.parseMaterials(t.materials,r),l=this.parseObject(t.object,i,a,r,e),c=this.parseSkeletons(t.skeletons,l);return this.bindSkeletons(l,c),this.bindLightTargets(l),l}parseShapes(t){const e={};if(t!==void 0)for(let n=0,i=t.length;n<i;n++){const s=new Fs().fromJSON(t[n]);e[s.uuid]=s}return e}parseSkeletons(t,e){const n={},i={};if(e.traverse(function(s){s.isBone&&(i[s.uuid]=s)}),t!==void 0)for(let s=0,r=t.length;s<r;s++){const a=new Bo().fromJSON(t[s],i);n[a.uuid]=a}return n}parseGeometries(t,e){const n={};if(t!==void 0){const i=new $p;for(let s=0,r=t.length;s<r;s++){let a;const l=t[s];switch(l.type){case"BufferGeometry":case"InstancedBufferGeometry":a=i.parse(l);break;default:l.type in vp?a=vp[l.type].fromJSON(l,e):console.warn(`THREE.ObjectLoader: Unsupported geometry type "${l.type}"`)}a.uuid=l.uuid,l.name!==void 0&&(a.name=l.name),l.userData!==void 0&&(a.userData=l.userData),n[l.uuid]=a}}return n}parseMaterials(t,e){const n={},i={};if(t!==void 0){const s=new yl;s.setTextures(e);for(let r=0,a=t.length;r<a;r++){const l=t[r];n[l.uuid]===void 0&&(n[l.uuid]=s.parse(l)),i[l.uuid]=n[l.uuid]}}return i}parseAnimations(t){const e={};if(t!==void 0)for(let n=0;n<t.length;n++){const i=t[n],s=Ra.parse(i);e[s.uuid]=s}return e}parseImages(t,e){const n=this,i={};let s;function r(l){return n.manager.itemStart(l),s.load(l,function(){n.manager.itemEnd(l)},void 0,function(){n.manager.itemError(l),n.manager.itemEnd(l)})}function a(l){if(typeof l=="string"){const c=l,d=/^(\/\/)|([a-z]+:(\/\/)?)/i.test(c)?c:n.resourcePath+c;return r(d)}else return l.data?{data:lr(l.type,l.data),width:l.width,height:l.height}:null}if(t!==void 0&&t.length>0){const l=new Bh(e);s=new Ia(l),s.setCrossOrigin(this.crossOrigin);for(let c=0,d=t.length;c<d;c++){const p=t[c],m=p.url;if(Array.isArray(m)){const g=[];for(let _=0,y=m.length;_<y;_++){const E=m[_],A=a(E);A!==null&&(A instanceof HTMLImageElement?g.push(A):g.push(new Li(A.data,A.width,A.height)))}i[p.uuid]=new es(g)}else{const g=a(p.url);i[p.uuid]=new es(g)}}}return i}async parseImagesAsync(t){const e=this,n={};let i;async function s(r){if(typeof r=="string"){const a=r,l=/^(\/\/)|([a-z]+:(\/\/)?)/i.test(a)?a:e.resourcePath+a;return await i.loadAsync(l)}else return r.data?{data:lr(r.type,r.data),width:r.width,height:r.height}:null}if(t!==void 0&&t.length>0){i=new Ia(this.manager),i.setCrossOrigin(this.crossOrigin);for(let r=0,a=t.length;r<a;r++){const l=t[r],c=l.url;if(Array.isArray(c)){const d=[];for(let p=0,m=c.length;p<m;p++){const g=c[p],_=await s(g);_!==null&&(_ instanceof HTMLImageElement?d.push(_):d.push(new Li(_.data,_.width,_.height)))}n[l.uuid]=new es(d)}else{const d=await s(l.url);n[l.uuid]=new es(d)}}}return n}parseTextures(t,e){function n(s,r){return typeof s=="number"?s:(console.warn("THREE.ObjectLoader.parseTexture: Constant should be in numeric form.",s),r[s])}const i={};if(t!==void 0)for(let s=0,r=t.length;s<r;s++){const a=t[s];a.image===void 0&&console.warn('THREE.ObjectLoader: No "image" specified for',a.uuid),e[a.image]===void 0&&console.warn("THREE.ObjectLoader: Undefined image",a.image);const l=e[a.image],c=l.data;let d;Array.isArray(c)?(d=new Ro,c.length===6&&(d.needsUpdate=!0)):(c&&c.data?d=new Li:d=new dn,c&&(d.needsUpdate=!0)),d.source=l,d.uuid=a.uuid,a.name!==void 0&&(d.name=a.name),a.mapping!==void 0&&(d.mapping=n(a.mapping,bM)),a.channel!==void 0&&(d.channel=a.channel),a.offset!==void 0&&d.offset.fromArray(a.offset),a.repeat!==void 0&&d.repeat.fromArray(a.repeat),a.center!==void 0&&d.center.fromArray(a.center),a.rotation!==void 0&&(d.rotation=a.rotation),a.wrap!==void 0&&(d.wrapS=n(a.wrap[0],Jp),d.wrapT=n(a.wrap[1],Jp)),a.format!==void 0&&(d.format=a.format),a.internalFormat!==void 0&&(d.internalFormat=a.internalFormat),a.type!==void 0&&(d.type=a.type),a.colorSpace!==void 0&&(d.colorSpace=a.colorSpace),a.minFilter!==void 0&&(d.minFilter=n(a.minFilter,Kp)),a.magFilter!==void 0&&(d.magFilter=n(a.magFilter,Kp)),a.anisotropy!==void 0&&(d.anisotropy=a.anisotropy),a.flipY!==void 0&&(d.flipY=a.flipY),a.generateMipmaps!==void 0&&(d.generateMipmaps=a.generateMipmaps),a.premultiplyAlpha!==void 0&&(d.premultiplyAlpha=a.premultiplyAlpha),a.unpackAlignment!==void 0&&(d.unpackAlignment=a.unpackAlignment),a.compareFunction!==void 0&&(d.compareFunction=a.compareFunction),a.userData!==void 0&&(d.userData=a.userData),i[a.uuid]=d}return i}parseObject(t,e,n,i,s){let r;function a(m){return e[m]===void 0&&console.warn("THREE.ObjectLoader: Undefined geometry",m),e[m]}function l(m){if(m!==void 0){if(Array.isArray(m)){const g=[];for(let _=0,y=m.length;_<y;_++){const E=m[_];n[E]===void 0&&console.warn("THREE.ObjectLoader: Undefined material",E),g.push(n[E])}return g}return n[m]===void 0&&console.warn("THREE.ObjectLoader: Undefined material",m),n[m]}}function c(m){return i[m]===void 0&&console.warn("THREE.ObjectLoader: Undefined texture",m),i[m]}let d,p;switch(t.type){case"Scene":r=new Cf,t.background!==void 0&&(Number.isInteger(t.background)?r.background=new fe(t.background):r.background=c(t.background)),t.environment!==void 0&&(r.environment=c(t.environment)),t.fog!==void 0&&(t.fog.type==="Fog"?r.fog=new Po(t.fog.color,t.fog.near,t.fog.far):t.fog.type==="FogExp2"&&(r.fog=new Io(t.fog.color,t.fog.density)),t.fog.name!==""&&(r.fog.name=t.fog.name)),t.backgroundBlurriness!==void 0&&(r.backgroundBlurriness=t.backgroundBlurriness),t.backgroundIntensity!==void 0&&(r.backgroundIntensity=t.backgroundIntensity),t.backgroundRotation!==void 0&&r.backgroundRotation.fromArray(t.backgroundRotation),t.environmentIntensity!==void 0&&(r.environmentIntensity=t.environmentIntensity),t.environmentRotation!==void 0&&r.environmentRotation.fromArray(t.environmentRotation);break;case"PerspectiveCamera":r=new ri(t.fov,t.aspect,t.near,t.far),t.focus!==void 0&&(r.focus=t.focus),t.zoom!==void 0&&(r.zoom=t.zoom),t.filmGauge!==void 0&&(r.filmGauge=t.filmGauge),t.filmOffset!==void 0&&(r.filmOffset=t.filmOffset),t.view!==void 0&&(r.view=Object.assign({},t.view));break;case"OrthographicCamera":r=new Hh(t.left,t.right,t.top,t.bottom,t.near,t.far),t.zoom!==void 0&&(r.zoom=t.zoom),t.view!==void 0&&(r.view=Object.assign({},t.view));break;case"AmbientLight":r=new Wp(t.color,t.intensity);break;case"DirectionalLight":r=new Gp(t.color,t.intensity),r.target=t.target||"";break;case"PointLight":r=new Hp(t.color,t.intensity,t.distance,t.decay);break;case"RectAreaLight":r=new Xp(t.color,t.intensity,t.width,t.height);break;case"SpotLight":r=new kp(t.color,t.intensity,t.distance,t.angle,t.penumbra,t.decay),r.target=t.target||"";break;case"HemisphereLight":r=new Op(t.color,t.groundColor,t.intensity);break;case"LightProbe":r=new Yp().fromJSON(t);break;case"SkinnedMesh":d=a(t.geometry),p=l(t.material),r=new kf(d,p),t.bindMode!==void 0&&(r.bindMode=t.bindMode),t.bindMatrix!==void 0&&r.bindMatrix.fromArray(t.bindMatrix),t.skeleton!==void 0&&(r.skeleton=t.skeleton);break;case"Mesh":d=a(t.geometry),p=l(t.material),r=new ui(d,p);break;case"InstancedMesh":d=a(t.geometry),p=l(t.material);const m=t.count,g=t.instanceMatrix,_=t.instanceColor;r=new Wf(d,p,m),r.instanceMatrix=new Cr(new Float32Array(g.array),16),_!==void 0&&(r.instanceColor=new Cr(new Float32Array(_.array),_.itemSize));break;case"BatchedMesh":d=a(t.geometry),p=l(t.material),r=new Yf(t.maxInstanceCount,t.maxVertexCount,t.maxIndexCount,p),r.geometry=d,r.perObjectFrustumCulled=t.perObjectFrustumCulled,r.sortObjects=t.sortObjects,r._drawRanges=t.drawRanges,r._reservedRanges=t.reservedRanges,r._geometryInfo=t.geometryInfo.map(y=>{let E=null,A=null;return y.boundingBox!==void 0&&(E=new Un().fromJSON(y.boundingBox)),y.boundingSphere!==void 0&&(A=new Rn().fromJSON(y.boundingSphere)),{...y,boundingBox:E,boundingSphere:A}}),r._instanceInfo=t.instanceInfo,r._availableInstanceIds=t._availableInstanceIds,r._availableGeometryIds=t._availableGeometryIds,r._nextIndexStart=t.nextIndexStart,r._nextVertexStart=t.nextVertexStart,r._geometryCount=t.geometryCount,r._maxInstanceCount=t.maxInstanceCount,r._maxVertexCount=t.maxVertexCount,r._maxIndexCount=t.maxIndexCount,r._geometryInitialized=t.geometryInitialized,r._matricesTexture=c(t.matricesTexture.uuid),r._indirectTexture=c(t.indirectTexture.uuid),t.colorsTexture!==void 0&&(r._colorsTexture=c(t.colorsTexture.uuid)),t.boundingSphere!==void 0&&(r.boundingSphere=new Rn().fromJSON(t.boundingSphere)),t.boundingBox!==void 0&&(r.boundingBox=new Un().fromJSON(t.boundingBox));break;case"LOD":r=new Uf;break;case"Line":r=new ls(a(t.geometry),l(t.material));break;case"LineLoop":r=new Qf(a(t.geometry),l(t.material));break;case"LineSegments":r=new Ni(a(t.geometry),l(t.material));break;case"PointCloud":case"Points":r=new tp(a(t.geometry),l(t.material));break;case"Sprite":r=new Lf(l(t.material));break;case"Group":r=new br;break;case"Bone":r=new ph;break;default:r=new De}if(r.uuid=t.uuid,t.name!==void 0&&(r.name=t.name),t.matrix!==void 0?(r.matrix.fromArray(t.matrix),t.matrixAutoUpdate!==void 0&&(r.matrixAutoUpdate=t.matrixAutoUpdate),r.matrixAutoUpdate&&r.matrix.decompose(r.position,r.quaternion,r.scale)):(t.position!==void 0&&r.position.fromArray(t.position),t.rotation!==void 0&&r.rotation.fromArray(t.rotation),t.quaternion!==void 0&&r.quaternion.fromArray(t.quaternion),t.scale!==void 0&&r.scale.fromArray(t.scale)),t.up!==void 0&&r.up.fromArray(t.up),t.castShadow!==void 0&&(r.castShadow=t.castShadow),t.receiveShadow!==void 0&&(r.receiveShadow=t.receiveShadow),t.shadow&&(t.shadow.intensity!==void 0&&(r.shadow.intensity=t.shadow.intensity),t.shadow.bias!==void 0&&(r.shadow.bias=t.shadow.bias),t.shadow.normalBias!==void 0&&(r.shadow.normalBias=t.shadow.normalBias),t.shadow.radius!==void 0&&(r.shadow.radius=t.shadow.radius),t.shadow.mapSize!==void 0&&r.shadow.mapSize.fromArray(t.shadow.mapSize),t.shadow.camera!==void 0&&(r.shadow.camera=this.parseObject(t.shadow.camera))),t.visible!==void 0&&(r.visible=t.visible),t.frustumCulled!==void 0&&(r.frustumCulled=t.frustumCulled),t.renderOrder!==void 0&&(r.renderOrder=t.renderOrder),t.userData!==void 0&&(r.userData=t.userData),t.layers!==void 0&&(r.layers.mask=t.layers),t.children!==void 0){const m=t.children;for(let g=0;g<m.length;g++)r.add(this.parseObject(m[g],e,n,i,s))}if(t.animations!==void 0){const m=t.animations;for(let g=0;g<m.length;g++){const _=m[g];r.animations.push(s[_])}}if(t.type==="LOD"){t.autoUpdate!==void 0&&(r.autoUpdate=t.autoUpdate);const m=t.levels;for(let g=0;g<m.length;g++){const _=m[g],y=r.getObjectByProperty("uuid",_.object);y!==void 0&&r.addLevel(y,_.distance,_.hysteresis)}}return r}bindSkeletons(t,e){Object.keys(e).length!==0&&t.traverse(function(n){if(n.isSkinnedMesh===!0&&n.skeleton!==void 0){const i=e[n.skeleton];i===void 0?console.warn("THREE.ObjectLoader: No skeleton found with UUID:",n.skeleton):n.bind(i,n.bindMatrix)}})}bindLightTargets(t){t.traverse(function(e){if(e.isDirectionalLight||e.isSpotLight){const n=e.target,i=t.getObjectByProperty("uuid",n);i!==void 0?e.target=i:e.target=new De}})}}const bM={UVMapping:Z,CubeReflectionMapping:ht,CubeRefractionMapping:yt,EquirectangularReflectionMapping:ot,EquirectangularRefractionMapping:$t,CubeUVReflectionMapping:It},Jp={RepeatWrapping:Xt,ClampToEdgeWrapping:Ot,MirroredRepeatWrapping:bt},Kp={NearestFilter:Pt,NearestMipmapNearestFilter:oe,NearestMipmapLinearFilter:Ut,LinearFilter:B,LinearMipmapNearestFilter:Ct,LinearMipmapLinearFilter:Bt},Wh=new WeakMap;class TM extends jn{constructor(t){super(t),this.isImageBitmapLoader=!0,typeof createImageBitmap=="undefined"&&console.warn("THREE.ImageBitmapLoader: createImageBitmap() not supported."),typeof fetch=="undefined"&&console.warn("THREE.ImageBitmapLoader: fetch() not supported."),this.options={premultiplyAlpha:"none"},this._abortController=new AbortController}setOptions(t){return this.options=t,this}load(t,e,n,i){t===void 0&&(t=""),this.path!==void 0&&(t=this.path+t),t=this.manager.resolveURL(t);const s=this,r=Fi.get(`image-bitmap:${t}`);if(r!==void 0){if(s.manager.itemStart(t),r.then){r.then(c=>{if(Wh.has(r)===!0)i&&i(Wh.get(r)),s.manager.itemError(t),s.manager.itemEnd(t);else return e&&e(c),s.manager.itemEnd(t),c});return}return setTimeout(function(){e&&e(r),s.manager.itemEnd(t)},0),r}const a={};a.credentials=this.crossOrigin==="anonymous"?"same-origin":"include",a.headers=this.requestHeader,a.signal=typeof AbortSignal.any=="function"?AbortSignal.any([this._abortController.signal,this.manager.abortController.signal]):this._abortController.signal;const l=fetch(t,a).then(function(c){return c.blob()}).then(function(c){return createImageBitmap(c,Object.assign(s.options,{colorSpaceConversion:"none"}))}).then(function(c){return Fi.add(`image-bitmap:${t}`,c),e&&e(c),s.manager.itemEnd(t),c}).catch(function(c){i&&i(c),Wh.set(l,c),Fi.remove(`image-bitmap:${t}`),s.manager.itemError(t),s.manager.itemEnd(t)});Fi.add(`image-bitmap:${t}`,l),s.manager.itemStart(t)}abort(){return this._abortController.abort(),this._abortController=new AbortController,this}}let Ml;class Xh{static getContext(){return Ml===void 0&&(Ml=new(window.AudioContext||window.webkitAudioContext)),Ml}static setContext(t){Ml=t}}class EM extends jn{constructor(t){super(t)}load(t,e,n,i){const s=this,r=new $i(this.manager);r.setResponseType("arraybuffer"),r.setPath(this.path),r.setRequestHeader(this.requestHeader),r.setWithCredentials(this.withCredentials),r.load(t,function(l){try{const c=l.slice(0);Xh.getContext().decodeAudioData(c,function(p){e(p)}).catch(a)}catch(c){a(c)}},n,i);function a(l){i?i(l):console.error(l),s.manager.itemError(t)}}}const Qp=new ge,jp=new ge,Vs=new ge;class AM{constructor(){this.type="StereoCamera",this.aspect=1,this.eyeSep=.064,this.cameraL=new ri,this.cameraL.layers.enable(1),this.cameraL.matrixAutoUpdate=!1,this.cameraR=new ri,this.cameraR.layers.enable(2),this.cameraR.matrixAutoUpdate=!1,this._cache={focus:null,fov:null,aspect:null,near:null,far:null,zoom:null,eyeSep:null}}update(t){const e=this._cache;if(e.focus!==t.focus||e.fov!==t.fov||e.aspect!==t.aspect*this.aspect||e.near!==t.near||e.far!==t.far||e.zoom!==t.zoom||e.eyeSep!==this.eyeSep){e.focus=t.focus,e.fov=t.fov,e.aspect=t.aspect*this.aspect,e.near=t.near,e.far=t.far,e.zoom=t.zoom,e.eyeSep=this.eyeSep,Vs.copy(t.projectionMatrix);const i=e.eyeSep/2,s=i*e.near/e.focus,r=e.near*Math.tan(As*e.fov*.5)/e.zoom;let a,l;jp.elements[12]=-i,Qp.elements[12]=i,a=-r*e.aspect+s,l=r*e.aspect+s,Vs.elements[0]=2*e.near/(l-a),Vs.elements[8]=(l+a)/(l-a),this.cameraL.projectionMatrix.copy(Vs),a=-r*e.aspect-s,l=r*e.aspect-s,Vs.elements[0]=2*e.near/(l-a),Vs.elements[8]=(l+a)/(l-a),this.cameraR.projectionMatrix.copy(Vs)}this.cameraL.matrixWorld.copy(t.matrixWorld).multiply(jp),this.cameraR.matrixWorld.copy(t.matrixWorld).multiply(Qp)}}class wM extends ri{constructor(t=[]){super(),this.isArrayCamera=!0,this.isMultiViewCamera=!1,this.cameras=t}}class tm{constructor(t=!0){this.autoStart=t,this.startTime=0,this.oldTime=0,this.elapsedTime=0,this.running=!1}start(){this.startTime=performance.now(),this.oldTime=this.startTime,this.elapsedTime=0,this.running=!0}stop(){this.getElapsedTime(),this.running=!1,this.autoStart=!1}getElapsedTime(){return this.getDelta(),this.elapsedTime}getDelta(){let t=0;if(this.autoStart&&!this.running)return this.start(),0;if(this.running){const e=performance.now();t=(e-this.oldTime)/1e3,this.oldTime=e,this.elapsedTime+=t}return t}}const Hs=new D,qh=new Zn,CM=new D,Gs=new D,Ws=new D;class RM extends De{constructor(){super(),this.type="AudioListener",this.context=Xh.getContext(),this.gain=this.context.createGain(),this.gain.connect(this.context.destination),this.filter=null,this.timeDelta=0,this._clock=new tm}getInput(){return this.gain}removeFilter(){return this.filter!==null&&(this.gain.disconnect(this.filter),this.filter.disconnect(this.context.destination),this.gain.connect(this.context.destination),this.filter=null),this}getFilter(){return this.filter}setFilter(t){return this.filter!==null?(this.gain.disconnect(this.filter),this.filter.disconnect(this.context.destination)):this.gain.disconnect(this.context.destination),this.filter=t,this.gain.connect(this.filter),this.filter.connect(this.context.destination),this}getMasterVolume(){return this.gain.gain.value}setMasterVolume(t){return this.gain.gain.setTargetAtTime(t,this.context.currentTime,.01),this}updateMatrixWorld(t){super.updateMatrixWorld(t);const e=this.context.listener;if(this.timeDelta=this._clock.getDelta(),this.matrixWorld.decompose(Hs,qh,CM),Gs.set(0,0,-1).applyQuaternion(qh),Ws.set(0,1,0).applyQuaternion(qh),e.positionX){const n=this.context.currentTime+this.timeDelta;e.positionX.linearRampToValueAtTime(Hs.x,n),e.positionY.linearRampToValueAtTime(Hs.y,n),e.positionZ.linearRampToValueAtTime(Hs.z,n),e.forwardX.linearRampToValueAtTime(Gs.x,n),e.forwardY.linearRampToValueAtTime(Gs.y,n),e.forwardZ.linearRampToValueAtTime(Gs.z,n),e.upX.linearRampToValueAtTime(Ws.x,n),e.upY.linearRampToValueAtTime(Ws.y,n),e.upZ.linearRampToValueAtTime(Ws.z,n)}else e.setPosition(Hs.x,Hs.y,Hs.z),e.setOrientation(Gs.x,Gs.y,Gs.z,Ws.x,Ws.y,Ws.z)}}class em extends De{constructor(t){super(),this.type="Audio",this.listener=t,this.context=t.context,this.gain=this.context.createGain(),this.gain.connect(t.getInput()),this.autoplay=!1,this.buffer=null,this.detune=0,this.loop=!1,this.loopStart=0,this.loopEnd=0,this.offset=0,this.duration=void 0,this.playbackRate=1,this.isPlaying=!1,this.hasPlaybackControl=!0,this.source=null,this.sourceType="empty",this._startedAt=0,this._progress=0,this._connected=!1,this.filters=[]}getOutput(){return this.gain}setNodeSource(t){return this.hasPlaybackControl=!1,this.sourceType="audioNode",this.source=t,this.connect(),this}setMediaElementSource(t){return this.hasPlaybackControl=!1,this.sourceType="mediaNode",this.source=this.context.createMediaElementSource(t),this.connect(),this}setMediaStreamSource(t){return this.hasPlaybackControl=!1,this.sourceType="mediaStreamNode",this.source=this.context.createMediaStreamSource(t),this.connect(),this}setBuffer(t){return this.buffer=t,this.sourceType="buffer",this.autoplay&&this.play(),this}play(t=0){if(this.isPlaying===!0){console.warn("THREE.Audio: Audio is already playing.");return}if(this.hasPlaybackControl===!1){console.warn("THREE.Audio: this Audio has no playback control.");return}this._startedAt=this.context.currentTime+t;const e=this.context.createBufferSource();return e.buffer=this.buffer,e.loop=this.loop,e.loopStart=this.loopStart,e.loopEnd=this.loopEnd,e.onended=this.onEnded.bind(this),e.start(this._startedAt,this._progress+this.offset,this.duration),this.isPlaying=!0,this.source=e,this.setDetune(this.detune),this.setPlaybackRate(this.playbackRate),this.connect()}pause(){if(this.hasPlaybackControl===!1){console.warn("THREE.Audio: this Audio has no playback control.");return}return this.isPlaying===!0&&(this._progress+=Math.max(this.context.currentTime-this._startedAt,0)*this.playbackRate,this.loop===!0&&(this._progress=this._progress%(this.duration||this.buffer.duration)),this.source.stop(),this.source.onended=null,this.isPlaying=!1),this}stop(t=0){if(this.hasPlaybackControl===!1){console.warn("THREE.Audio: this Audio has no playback control.");return}return this._progress=0,this.source!==null&&(this.source.stop(this.context.currentTime+t),this.source.onended=null),this.isPlaying=!1,this}connect(){if(this.filters.length>0){this.source.connect(this.filters[0]);for(let t=1,e=this.filters.length;t<e;t++)this.filters[t-1].connect(this.filters[t]);this.filters[this.filters.length-1].connect(this.getOutput())}else this.source.connect(this.getOutput());return this._connected=!0,this}disconnect(){if(this._connected!==!1){if(this.filters.length>0){this.source.disconnect(this.filters[0]);for(let t=1,e=this.filters.length;t<e;t++)this.filters[t-1].disconnect(this.filters[t]);this.filters[this.filters.length-1].disconnect(this.getOutput())}else this.source.disconnect(this.getOutput());return this._connected=!1,this}}getFilters(){return this.filters}setFilters(t){return t||(t=[]),this._connected===!0?(this.disconnect(),this.filters=t.slice(),this.connect()):this.filters=t.slice(),this}setDetune(t){return this.detune=t,this.isPlaying===!0&&this.source.detune!==void 0&&this.source.detune.setTargetAtTime(this.detune,this.context.currentTime,.01),this}getDetune(){return this.detune}getFilter(){return this.getFilters()[0]}setFilter(t){return this.setFilters(t?[t]:[])}setPlaybackRate(t){if(this.hasPlaybackControl===!1){console.warn("THREE.Audio: this Audio has no playback control.");return}return this.playbackRate=t,this.isPlaying===!0&&this.source.playbackRate.setTargetAtTime(this.playbackRate,this.context.currentTime,.01),this}getPlaybackRate(){return this.playbackRate}onEnded(){this.isPlaying=!1,this._progress=0}getLoop(){return this.hasPlaybackControl===!1?(console.warn("THREE.Audio: this Audio has no playback control."),!1):this.loop}setLoop(t){if(this.hasPlaybackControl===!1){console.warn("THREE.Audio: this Audio has no playback control.");return}return this.loop=t,this.isPlaying===!0&&(this.source.loop=this.loop),this}setLoopStart(t){return this.loopStart=t,this}setLoopEnd(t){return this.loopEnd=t,this}getVolume(){return this.gain.gain.value}setVolume(t){return this.gain.gain.setTargetAtTime(t,this.context.currentTime,.01),this}copy(t,e){return super.copy(t,e),t.sourceType!=="buffer"?(console.warn("THREE.Audio: Audio source type cannot be copied."),this):(this.autoplay=t.autoplay,this.buffer=t.buffer,this.detune=t.detune,this.loop=t.loop,this.loopStart=t.loopStart,this.loopEnd=t.loopEnd,this.offset=t.offset,this.duration=t.duration,this.playbackRate=t.playbackRate,this.hasPlaybackControl=t.hasPlaybackControl,this.sourceType=t.sourceType,this.filters=t.filters.slice(),this)}clone(t){return new this.constructor(this.listener).copy(this,t)}}const Xs=new D,nm=new Zn,IM=new D,qs=new D;class PM extends em{constructor(t){super(t),this.panner=this.context.createPanner(),this.panner.panningModel="HRTF",this.panner.connect(this.gain)}connect(){return super.connect(),this.panner.connect(this.gain),this}disconnect(){return super.disconnect(),this.panner.disconnect(this.gain),this}getOutput(){return this.panner}getRefDistance(){return this.panner.refDistance}setRefDistance(t){return this.panner.refDistance=t,this}getRolloffFactor(){return this.panner.rolloffFactor}setRolloffFactor(t){return this.panner.rolloffFactor=t,this}getDistanceModel(){return this.panner.distanceModel}setDistanceModel(t){return this.panner.distanceModel=t,this}getMaxDistance(){return this.panner.maxDistance}setMaxDistance(t){return this.panner.maxDistance=t,this}setDirectionalCone(t,e,n){return this.panner.coneInnerAngle=t,this.panner.coneOuterAngle=e,this.panner.coneOuterGain=n,this}updateMatrixWorld(t){if(super.updateMatrixWorld(t),this.hasPlaybackControl===!0&&this.isPlaying===!1)return;this.matrixWorld.decompose(Xs,nm,IM),qs.set(0,0,1).applyQuaternion(nm);const e=this.panner;if(e.positionX){const n=this.context.currentTime+this.listener.timeDelta;e.positionX.linearRampToValueAtTime(Xs.x,n),e.positionY.linearRampToValueAtTime(Xs.y,n),e.positionZ.linearRampToValueAtTime(Xs.z,n),e.orientationX.linearRampToValueAtTime(qs.x,n),e.orientationY.linearRampToValueAtTime(qs.y,n),e.orientationZ.linearRampToValueAtTime(qs.z,n)}else e.setPosition(Xs.x,Xs.y,Xs.z),e.setOrientation(qs.x,qs.y,qs.z)}}class LM{constructor(t,e=2048){this.analyser=t.context.createAnalyser(),this.analyser.fftSize=e,this.data=new Uint8Array(this.analyser.frequencyBinCount),t.getOutput().connect(this.analyser)}getFrequencyData(){return this.analyser.getByteFrequencyData(this.data),this.data}getAverageFrequency(){let t=0;const e=this.getFrequencyData();for(let n=0;n<e.length;n++)t+=e[n];return t/e.length}}class im{constructor(t,e,n){this.binding=t,this.valueSize=n;let i,s,r;switch(e){case"quaternion":i=this._slerp,s=this._slerpAdditive,r=this._setAdditiveIdentityQuaternion,this.buffer=new Float64Array(n*6),this._workIndex=5;break;case"string":case"bool":i=this._select,s=this._select,r=this._setAdditiveIdentityOther,this.buffer=new Array(n*5);break;default:i=this._lerp,s=this._lerpAdditive,r=this._setAdditiveIdentityNumeric,this.buffer=new Float64Array(n*5)}this._mixBufferRegion=i,this._mixBufferRegionAdditive=s,this._setIdentity=r,this._origIndex=3,this._addIndex=4,this.cumulativeWeight=0,this.cumulativeWeightAdditive=0,this.useCount=0,this.referenceCount=0}accumulate(t,e){const n=this.buffer,i=this.valueSize,s=t*i+i;let r=this.cumulativeWeight;if(r===0){for(let a=0;a!==i;++a)n[s+a]=n[a];r=e}else{r+=e;const a=e/r;this._mixBufferRegion(n,s,0,a,i)}this.cumulativeWeight=r}accumulateAdditive(t){const e=this.buffer,n=this.valueSize,i=n*this._addIndex;this.cumulativeWeightAdditive===0&&this._setIdentity(),this._mixBufferRegionAdditive(e,i,0,t,n),this.cumulativeWeightAdditive+=t}apply(t){const e=this.valueSize,n=this.buffer,i=t*e+e,s=this.cumulativeWeight,r=this.cumulativeWeightAdditive,a=this.binding;if(this.cumulativeWeight=0,this.cumulativeWeightAdditive=0,s<1){const l=e*this._origIndex;this._mixBufferRegion(n,i,l,1-s,e)}r>0&&this._mixBufferRegionAdditive(n,i,this._addIndex*e,1,e);for(let l=e,c=e+e;l!==c;++l)if(n[l]!==n[l+e]){a.setValue(n,i);break}}saveOriginalState(){const t=this.binding,e=this.buffer,n=this.valueSize,i=n*this._origIndex;t.getValue(e,i);for(let s=n,r=i;s!==r;++s)e[s]=e[i+s%n];this._setIdentity(),this.cumulativeWeight=0,this.cumulativeWeightAdditive=0}restoreOriginalState(){const t=this.valueSize*3;this.binding.setValue(this.buffer,t)}_setAdditiveIdentityNumeric(){const t=this._addIndex*this.valueSize,e=t+this.valueSize;for(let n=t;n<e;n++)this.buffer[n]=0}_setAdditiveIdentityQuaternion(){this._setAdditiveIdentityNumeric(),this.buffer[this._addIndex*this.valueSize+3]=1}_setAdditiveIdentityOther(){const t=this._origIndex*this.valueSize,e=this._addIndex*this.valueSize;for(let n=0;n<this.valueSize;n++)this.buffer[e+n]=this.buffer[t+n]}_select(t,e,n,i,s){if(i>=.5)for(let r=0;r!==s;++r)t[e+r]=t[n+r]}_slerp(t,e,n,i){Zn.slerpFlat(t,e,t,e,t,n,i)}_slerpAdditive(t,e,n,i,s){const r=this._workIndex*s;Zn.multiplyQuaternionsFlat(t,r,t,e,t,n),Zn.slerpFlat(t,e,t,e,t,r,i)}_lerp(t,e,n,i,s){const r=1-i;for(let a=0;a!==s;++a){const l=e+a;t[l]=t[l]*r+t[n+a]*i}}_lerpAdditive(t,e,n,i,s){for(let r=0;r!==s;++r){const a=e+r;t[a]=t[a]+t[n+r]*i}}}const Yh="\\[\\]\\.:\\/",DM=new RegExp("["+Yh+"]","g"),Zh="[^"+Yh+"]",UM="[^"+Yh.replace("\\.","")+"]",NM=/((?:WC+[\/:])*)/.source.replace("WC",Zh),FM=/(WCOD+)?/.source.replace("WCOD",UM),OM=/(?:\.(WC+)(?:\[(.+)\])?)?/.source.replace("WC",Zh),BM=/\.(WC+)(?:\[(.+)\])?/.source.replace("WC",Zh),zM=new RegExp("^"+NM+FM+OM+BM+"$"),kM=["material","materials","bones","map"];class VM{constructor(t,e,n){const i=n||Ue.parseTrackName(e);this._targetGroup=t,this._bindings=t.subscribe_(e,i)}getValue(t,e){this.bind();const n=this._targetGroup.nCachedObjects_,i=this._bindings[n];i!==void 0&&i.getValue(t,e)}setValue(t,e){const n=this._bindings;for(let i=this._targetGroup.nCachedObjects_,s=n.length;i!==s;++i)n[i].setValue(t,e)}bind(){const t=this._bindings;for(let e=this._targetGroup.nCachedObjects_,n=t.length;e!==n;++e)t[e].bind()}unbind(){const t=this._bindings;for(let e=this._targetGroup.nCachedObjects_,n=t.length;e!==n;++e)t[e].unbind()}}class Ue{constructor(t,e,n){this.path=e,this.parsedPath=n||Ue.parseTrackName(e),this.node=Ue.findNode(t,this.parsedPath.nodeName),this.rootNode=t,this.getValue=this._getValue_unbound,this.setValue=this._setValue_unbound}static create(t,e,n){return t&&t.isAnimationObjectGroup?new Ue.Composite(t,e,n):new Ue(t,e,n)}static sanitizeNodeName(t){return t.replace(/\s/g,"_").replace(DM,"")}static parseTrackName(t){const e=zM.exec(t);if(e===null)throw new Error("PropertyBinding: Cannot parse trackName: "+t);const n={nodeName:e[2],objectName:e[3],objectIndex:e[4],propertyName:e[5],propertyIndex:e[6]},i=n.nodeName&&n.nodeName.lastIndexOf(".");if(i!==void 0&&i!==-1){const s=n.nodeName.substring(i+1);kM.indexOf(s)!==-1&&(n.nodeName=n.nodeName.substring(0,i),n.objectName=s)}if(n.propertyName===null||n.propertyName.length===0)throw new Error("PropertyBinding: can not parse propertyName from trackName: "+t);return n}static findNode(t,e){if(e===void 0||e===""||e==="."||e===-1||e===t.name||e===t.uuid)return t;if(t.skeleton){const n=t.skeleton.getBoneByName(e);if(n!==void 0)return n}if(t.children){const n=function(s){for(let r=0;r<s.length;r++){const a=s[r];if(a.name===e||a.uuid===e)return a;const l=n(a.children);if(l)return l}return null},i=n(t.children);if(i)return i}return null}_getValue_unavailable(){}_setValue_unavailable(){}_getValue_direct(t,e){t[e]=this.targetObject[this.propertyName]}_getValue_array(t,e){const n=this.resolvedProperty;for(let i=0,s=n.length;i!==s;++i)t[e++]=n[i]}_getValue_arrayElement(t,e){t[e]=this.resolvedProperty[this.propertyIndex]}_getValue_toArray(t,e){this.resolvedProperty.toArray(t,e)}_setValue_direct(t,e){this.targetObject[this.propertyName]=t[e]}_setValue_direct_setNeedsUpdate(t,e){this.targetObject[this.propertyName]=t[e],this.targetObject.needsUpdate=!0}_setValue_direct_setMatrixWorldNeedsUpdate(t,e){this.targetObject[this.propertyName]=t[e],this.targetObject.matrixWorldNeedsUpdate=!0}_setValue_array(t,e){const n=this.resolvedProperty;for(let i=0,s=n.length;i!==s;++i)n[i]=t[e++]}_setValue_array_setNeedsUpdate(t,e){const n=this.resolvedProperty;for(let i=0,s=n.length;i!==s;++i)n[i]=t[e++];this.targetObject.needsUpdate=!0}_setValue_array_setMatrixWorldNeedsUpdate(t,e){const n=this.resolvedProperty;for(let i=0,s=n.length;i!==s;++i)n[i]=t[e++];this.targetObject.matrixWorldNeedsUpdate=!0}_setValue_arrayElement(t,e){this.resolvedProperty[this.propertyIndex]=t[e]}_setValue_arrayElement_setNeedsUpdate(t,e){this.resolvedProperty[this.propertyIndex]=t[e],this.targetObject.needsUpdate=!0}_setValue_arrayElement_setMatrixWorldNeedsUpdate(t,e){this.resolvedProperty[this.propertyIndex]=t[e],this.targetObject.matrixWorldNeedsUpdate=!0}_setValue_fromArray(t,e){this.resolvedProperty.fromArray(t,e)}_setValue_fromArray_setNeedsUpdate(t,e){this.resolvedProperty.fromArray(t,e),this.targetObject.needsUpdate=!0}_setValue_fromArray_setMatrixWorldNeedsUpdate(t,e){this.resolvedProperty.fromArray(t,e),this.targetObject.matrixWorldNeedsUpdate=!0}_getValue_unbound(t,e){this.bind(),this.getValue(t,e)}_setValue_unbound(t,e){this.bind(),this.setValue(t,e)}bind(){let t=this.node;const e=this.parsedPath,n=e.objectName,i=e.propertyName;let s=e.propertyIndex;if(t||(t=Ue.findNode(this.rootNode,e.nodeName),this.node=t),this.getValue=this._getValue_unavailable,this.setValue=this._setValue_unavailable,!t){console.warn("THREE.PropertyBinding: No target node found for track: "+this.path+".");return}if(n){let c=e.objectIndex;switch(n){case"materials":if(!t.material){console.error("THREE.PropertyBinding: Can not bind to material as node does not have a material.",this);return}if(!t.material.materials){console.error("THREE.PropertyBinding: Can not bind to material.materials as node.material does not have a materials array.",this);return}t=t.material.materials;break;case"bones":if(!t.skeleton){console.error("THREE.PropertyBinding: Can not bind to bones as node does not have a skeleton.",this);return}t=t.skeleton.bones;for(let d=0;d<t.length;d++)if(t[d].name===c){c=d;break}break;case"map":if("map"in t){t=t.map;break}if(!t.material){console.error("THREE.PropertyBinding: Can not bind to material as node does not have a material.",this);return}if(!t.material.map){console.error("THREE.PropertyBinding: Can not bind to material.map as node.material does not have a map.",this);return}t=t.material.map;break;default:if(t[n]===void 0){console.error("THREE.PropertyBinding: Can not bind to objectName of node undefined.",this);return}t=t[n]}if(c!==void 0){if(t[c]===void 0){console.error("THREE.PropertyBinding: Trying to bind to objectIndex of objectName, but is undefined.",this,t);return}t=t[c]}}const r=t[i];if(r===void 0){const c=e.nodeName;console.error("THREE.PropertyBinding: Trying to update property for track: "+c+"."+i+" but it wasn't found.",t);return}let a=this.Versioning.None;this.targetObject=t,t.isMaterial===!0?a=this.Versioning.NeedsUpdate:t.isObject3D===!0&&(a=this.Versioning.MatrixWorldNeedsUpdate);let l=this.BindingType.Direct;if(s!==void 0){if(i==="morphTargetInfluences"){if(!t.geometry){console.error("THREE.PropertyBinding: Can not bind to morphTargetInfluences because node does not have a geometry.",this);return}if(!t.geometry.morphAttributes){console.error("THREE.PropertyBinding: Can not bind to morphTargetInfluences because node does not have a geometry.morphAttributes.",this);return}t.morphTargetDictionary[s]!==void 0&&(s=t.morphTargetDictionary[s])}l=this.BindingType.ArrayElement,this.resolvedProperty=r,this.propertyIndex=s}else r.fromArray!==void 0&&r.toArray!==void 0?(l=this.BindingType.HasFromToArray,this.resolvedProperty=r):Array.isArray(r)?(l=this.BindingType.EntireArray,this.resolvedProperty=r):this.propertyName=i;this.getValue=this.GetterByBindingType[l],this.setValue=this.SetterByBindingTypeAndVersioning[l][a]}unbind(){this.node=null,this.getValue=this._getValue_unbound,this.setValue=this._setValue_unbound}}Ue.Composite=VM,Ue.prototype.BindingType={Direct:0,EntireArray:1,ArrayElement:2,HasFromToArray:3},Ue.prototype.Versioning={None:0,NeedsUpdate:1,MatrixWorldNeedsUpdate:2},Ue.prototype.GetterByBindingType=[Ue.prototype._getValue_direct,Ue.prototype._getValue_array,Ue.prototype._getValue_arrayElement,Ue.prototype._getValue_toArray],Ue.prototype.SetterByBindingTypeAndVersioning=[[Ue.prototype._setValue_direct,Ue.prototype._setValue_direct_setNeedsUpdate,Ue.prototype._setValue_direct_setMatrixWorldNeedsUpdate],[Ue.prototype._setValue_array,Ue.prototype._setValue_array_setNeedsUpdate,Ue.prototype._setValue_array_setMatrixWorldNeedsUpdate],[Ue.prototype._setValue_arrayElement,Ue.prototype._setValue_arrayElement_setNeedsUpdate,Ue.prototype._setValue_arrayElement_setMatrixWorldNeedsUpdate],[Ue.prototype._setValue_fromArray,Ue.prototype._setValue_fromArray_setNeedsUpdate,Ue.prototype._setValue_fromArray_setMatrixWorldNeedsUpdate]];class HM{constructor(){this.isAnimationObjectGroup=!0,this.uuid=ni(),this._objects=Array.prototype.slice.call(arguments),this.nCachedObjects_=0;const t={};this._indicesByUUID=t;for(let n=0,i=arguments.length;n!==i;++n)t[arguments[n].uuid]=n;this._paths=[],this._parsedPaths=[],this._bindings=[],this._bindingsIndicesByPath={};const e=this;this.stats={objects:{get total(){return e._objects.length},get inUse(){return this.total-e.nCachedObjects_}},get bindingsPerObject(){return e._bindings.length}}}add(){const t=this._objects,e=this._indicesByUUID,n=this._paths,i=this._parsedPaths,s=this._bindings,r=s.length;let a,l=t.length,c=this.nCachedObjects_;for(let d=0,p=arguments.length;d!==p;++d){const m=arguments[d],g=m.uuid;let _=e[g];if(_===void 0){_=l++,e[g]=_,t.push(m);for(let y=0,E=r;y!==E;++y)s[y].push(new Ue(m,n[y],i[y]))}else if(_<c){a=t[_];const y=--c,E=t[y];e[E.uuid]=_,t[_]=E,e[g]=y,t[y]=m;for(let A=0,U=r;A!==U;++A){const P=s[A],F=P[y];let $=P[_];P[_]=F,$===void 0&&($=new Ue(m,n[A],i[A])),P[y]=$}}else t[_]!==a&&console.error("THREE.AnimationObjectGroup: Different objects with the same UUID detected. Clean the caches or recreate your infrastructure when reloading scenes.")}this.nCachedObjects_=c}remove(){const t=this._objects,e=this._indicesByUUID,n=this._bindings,i=n.length;let s=this.nCachedObjects_;for(let r=0,a=arguments.length;r!==a;++r){const l=arguments[r],c=l.uuid,d=e[c];if(d!==void 0&&d>=s){const p=s++,m=t[p];e[m.uuid]=d,t[d]=m,e[c]=p,t[p]=l;for(let g=0,_=i;g!==_;++g){const y=n[g],E=y[p],A=y[d];y[d]=E,y[p]=A}}}this.nCachedObjects_=s}uncache(){const t=this._objects,e=this._indicesByUUID,n=this._bindings,i=n.length;let s=this.nCachedObjects_,r=t.length;for(let a=0,l=arguments.length;a!==l;++a){const c=arguments[a],d=c.uuid,p=e[d];if(p!==void 0)if(delete e[d],p<s){const m=--s,g=t[m],_=--r,y=t[_];e[g.uuid]=p,t[p]=g,e[y.uuid]=m,t[m]=y,t.pop();for(let E=0,A=i;E!==A;++E){const U=n[E],P=U[m],F=U[_];U[p]=P,U[m]=F,U.pop()}}else{const m=--r,g=t[m];m>0&&(e[g.uuid]=p),t[p]=g,t.pop();for(let _=0,y=i;_!==y;++_){const E=n[_];E[p]=E[m],E.pop()}}}this.nCachedObjects_=s}subscribe_(t,e){const n=this._bindingsIndicesByPath;let i=n[t];const s=this._bindings;if(i!==void 0)return s[i];const r=this._paths,a=this._parsedPaths,l=this._objects,c=l.length,d=this.nCachedObjects_,p=new Array(c);i=s.length,n[t]=i,r.push(t),a.push(e),s.push(p);for(let m=d,g=l.length;m!==g;++m){const _=l[m];p[m]=new Ue(_,t,e)}return p}unsubscribe_(t){const e=this._bindingsIndicesByPath,n=e[t];if(n!==void 0){const i=this._paths,s=this._parsedPaths,r=this._bindings,a=r.length-1,l=r[a],c=t[a];e[c]=n,r[n]=l,r.pop(),s[n]=s[a],s.pop(),i[n]=i[a],i.pop()}}}class sm{constructor(t,e,n=null,i=e.blendMode){this._mixer=t,this._clip=e,this._localRoot=n,this.blendMode=i;const s=e.tracks,r=s.length,a=new Array(r),l={endingStart:Ss,endingEnd:Ss};for(let c=0;c!==r;++c){const d=s[c].createInterpolant(null);a[c]=d,d.settings=l}this._interpolantSettings=l,this._interpolants=a,this._propertyBindings=new Array(r),this._cacheIndex=null,this._byClipCacheIndex=null,this._timeScaleInterpolant=null,this._weightInterpolant=null,this.loop=Qd,this._loopCount=-1,this._startTime=null,this.time=0,this.timeScale=1,this._effectiveTimeScale=1,this.weight=1,this._effectiveWeight=1,this.repetitions=1/0,this.paused=!1,this.enabled=!0,this.clampWhenFinished=!1,this.zeroSlopeAtStart=!0,this.zeroSlopeAtEnd=!0}play(){return this._mixer._activateAction(this),this}stop(){return this._mixer._deactivateAction(this),this.reset()}reset(){return this.paused=!1,this.enabled=!0,this.time=0,this._loopCount=-1,this._startTime=null,this.stopFading().stopWarping()}isRunning(){return this.enabled&&!this.paused&&this.timeScale!==0&&this._startTime===null&&this._mixer._isActiveAction(this)}isScheduled(){return this._mixer._isActiveAction(this)}startAt(t){return this._startTime=t,this}setLoop(t,e){return this.loop=t,this.repetitions=e,this}setEffectiveWeight(t){return this.weight=t,this._effectiveWeight=this.enabled?t:0,this.stopFading()}getEffectiveWeight(){return this._effectiveWeight}fadeIn(t){return this._scheduleFading(t,0,1)}fadeOut(t){return this._scheduleFading(t,1,0)}crossFadeFrom(t,e,n=!1){if(t.fadeOut(e),this.fadeIn(e),n===!0){const i=this._clip.duration,s=t._clip.duration,r=s/i,a=i/s;t.warp(1,r,e),this.warp(a,1,e)}return this}crossFadeTo(t,e,n=!1){return t.crossFadeFrom(this,e,n)}stopFading(){const t=this._weightInterpolant;return t!==null&&(this._weightInterpolant=null,this._mixer._takeBackControlInterpolant(t)),this}setEffectiveTimeScale(t){return this.timeScale=t,this._effectiveTimeScale=this.paused?0:t,this.stopWarping()}getEffectiveTimeScale(){return this._effectiveTimeScale}setDuration(t){return this.timeScale=this._clip.duration/t,this.stopWarping()}syncWith(t){return this.time=t.time,this.timeScale=t.timeScale,this.stopWarping()}halt(t){return this.warp(this._effectiveTimeScale,0,t)}warp(t,e,n){const i=this._mixer,s=i.time,r=this.timeScale;let a=this._timeScaleInterpolant;a===null&&(a=i._lendControlInterpolant(),this._timeScaleInterpolant=a);const l=a.parameterPositions,c=a.sampleValues;return l[0]=s,l[1]=s+n,c[0]=t/r,c[1]=e/r,this}stopWarping(){const t=this._timeScaleInterpolant;return t!==null&&(this._timeScaleInterpolant=null,this._mixer._takeBackControlInterpolant(t)),this}getMixer(){return this._mixer}getClip(){return this._clip}getRoot(){return this._localRoot||this._mixer._root}_update(t,e,n,i){if(!this.enabled){this._updateWeight(t);return}const s=this._startTime;if(s!==null){const l=(t-s)*n;l<0||n===0?e=0:(this._startTime=null,e=n*l)}e*=this._updateTimeScale(t);const r=this._updateTime(e),a=this._updateWeight(t);if(a>0){const l=this._interpolants,c=this._propertyBindings;switch(this.blendMode){case Uc:for(let d=0,p=l.length;d!==p;++d)l[d].evaluate(r),c[d].accumulateAdditive(a);break;case oo:default:for(let d=0,p=l.length;d!==p;++d)l[d].evaluate(r),c[d].accumulate(i,a)}}}_updateWeight(t){let e=0;if(this.enabled){e=this.weight;const n=this._weightInterpolant;if(n!==null){const i=n.evaluate(t)[0];e*=i,t>n.parameterPositions[1]&&(this.stopFading(),i===0&&(this.enabled=!1))}}return this._effectiveWeight=e,e}_updateTimeScale(t){let e=0;if(!this.paused){e=this.timeScale;const n=this._timeScaleInterpolant;if(n!==null){const i=n.evaluate(t)[0];e*=i,t>n.parameterPositions[1]&&(this.stopWarping(),e===0?this.paused=!0:this.timeScale=e)}}return this._effectiveTimeScale=e,e}_updateTime(t){const e=this._clip.duration,n=this.loop;let i=this.time+t,s=this._loopCount;const r=n===jd;if(t===0)return s===-1?i:r&&(s&1)===1?e-i:i;if(n===Kd){s===-1&&(this._loopCount=0,this._setEndings(!0,!0,!1));t:{if(i>=e)i=e;else if(i<0)i=0;else{this.time=i;break t}this.clampWhenFinished?this.paused=!0:this.enabled=!1,this.time=i,this._mixer.dispatchEvent({type:"finished",action:this,direction:t<0?-1:1})}}else{if(s===-1&&(t>=0?(s=0,this._setEndings(!0,this.repetitions===0,r)):this._setEndings(this.repetitions===0,!0,r)),i>=e||i<0){const a=Math.floor(i/e);i-=e*a,s+=Math.abs(a);const l=this.repetitions-s;if(l<=0)this.clampWhenFinished?this.paused=!0:this.enabled=!1,i=t>0?e:0,this.time=i,this._mixer.dispatchEvent({type:"finished",action:this,direction:t>0?1:-1});else{if(l===1){const c=t<0;this._setEndings(c,!c,r)}else this._setEndings(!1,!1,r);this._loopCount=s,this.time=i,this._mixer.dispatchEvent({type:"loop",action:this,loopDelta:a})}}else this.time=i;if(r&&(s&1)===1)return e-i}return i}_setEndings(t,e,n){const i=this._interpolantSettings;n?(i.endingStart=bs,i.endingEnd=bs):(t?i.endingStart=this.zeroSlopeAtStart?bs:Ss:i.endingStart=Kr,e?i.endingEnd=this.zeroSlopeAtEnd?bs:Ss:i.endingEnd=Kr)}_scheduleFading(t,e,n){const i=this._mixer,s=i.time;let r=this._weightInterpolant;r===null&&(r=i._lendControlInterpolant(),this._weightInterpolant=r);const a=r.parameterPositions,l=r.sampleValues;return a[0]=s,l[0]=e,a[1]=s+t,l[1]=n,this}}const GM=new Float32Array(1);class WM extends ki{constructor(t){super(),this._root=t,this._initMemoryManager(),this._accuIndex=0,this.time=0,this.timeScale=1}_bindAction(t,e){const n=t._localRoot||this._root,i=t._clip.tracks,s=i.length,r=t._propertyBindings,a=t._interpolants,l=n.uuid,c=this._bindingsByRootAndName;let d=c[l];d===void 0&&(d={},c[l]=d);for(let p=0;p!==s;++p){const m=i[p],g=m.name;let _=d[g];if(_!==void 0)++_.referenceCount,r[p]=_;else{if(_=r[p],_!==void 0){_._cacheIndex===null&&(++_.referenceCount,this._addInactiveBinding(_,l,g));continue}const y=e&&e._propertyBindings[p].binding.parsedPath;_=new im(Ue.create(n,g,y),m.ValueTypeName,m.getValueSize()),++_.referenceCount,this._addInactiveBinding(_,l,g),r[p]=_}a[p].resultBuffer=_.buffer}}_activateAction(t){if(!this._isActiveAction(t)){if(t._cacheIndex===null){const n=(t._localRoot||this._root).uuid,i=t._clip.uuid,s=this._actionsByClip[i];this._bindAction(t,s&&s.knownActions[0]),this._addInactiveAction(t,i,n)}const e=t._propertyBindings;for(let n=0,i=e.length;n!==i;++n){const s=e[n];s.useCount++===0&&(this._lendBinding(s),s.saveOriginalState())}this._lendAction(t)}}_deactivateAction(t){if(this._isActiveAction(t)){const e=t._propertyBindings;for(let n=0,i=e.length;n!==i;++n){const s=e[n];--s.useCount===0&&(s.restoreOriginalState(),this._takeBackBinding(s))}this._takeBackAction(t)}}_initMemoryManager(){this._actions=[],this._nActiveActions=0,this._actionsByClip={},this._bindings=[],this._nActiveBindings=0,this._bindingsByRootAndName={},this._controlInterpolants=[],this._nActiveControlInterpolants=0;const t=this;this.stats={actions:{get total(){return t._actions.length},get inUse(){return t._nActiveActions}},bindings:{get total(){return t._bindings.length},get inUse(){return t._nActiveBindings}},controlInterpolants:{get total(){return t._controlInterpolants.length},get inUse(){return t._nActiveControlInterpolants}}}}_isActiveAction(t){const e=t._cacheIndex;return e!==null&&e<this._nActiveActions}_addInactiveAction(t,e,n){const i=this._actions,s=this._actionsByClip;let r=s[e];if(r===void 0)r={knownActions:[t],actionByRoot:{}},t._byClipCacheIndex=0,s[e]=r;else{const a=r.knownActions;t._byClipCacheIndex=a.length,a.push(t)}t._cacheIndex=i.length,i.push(t),r.actionByRoot[n]=t}_removeInactiveAction(t){const e=this._actions,n=e[e.length-1],i=t._cacheIndex;n._cacheIndex=i,e[i]=n,e.pop(),t._cacheIndex=null;const s=t._clip.uuid,r=this._actionsByClip,a=r[s],l=a.knownActions,c=l[l.length-1],d=t._byClipCacheIndex;c._byClipCacheIndex=d,l[d]=c,l.pop(),t._byClipCacheIndex=null;const p=a.actionByRoot,m=(t._localRoot||this._root).uuid;delete p[m],l.length===0&&delete r[s],this._removeInactiveBindingsForAction(t)}_removeInactiveBindingsForAction(t){const e=t._propertyBindings;for(let n=0,i=e.length;n!==i;++n){const s=e[n];--s.referenceCount===0&&this._removeInactiveBinding(s)}}_lendAction(t){const e=this._actions,n=t._cacheIndex,i=this._nActiveActions++,s=e[i];t._cacheIndex=i,e[i]=t,s._cacheIndex=n,e[n]=s}_takeBackAction(t){const e=this._actions,n=t._cacheIndex,i=--this._nActiveActions,s=e[i];t._cacheIndex=i,e[i]=t,s._cacheIndex=n,e[n]=s}_addInactiveBinding(t,e,n){const i=this._bindingsByRootAndName,s=this._bindings;let r=i[e];r===void 0&&(r={},i[e]=r),r[n]=t,t._cacheIndex=s.length,s.push(t)}_removeInactiveBinding(t){const e=this._bindings,n=t.binding,i=n.rootNode.uuid,s=n.path,r=this._bindingsByRootAndName,a=r[i],l=e[e.length-1],c=t._cacheIndex;l._cacheIndex=c,e[c]=l,e.pop(),delete a[s],Object.keys(a).length===0&&delete r[i]}_lendBinding(t){const e=this._bindings,n=t._cacheIndex,i=this._nActiveBindings++,s=e[i];t._cacheIndex=i,e[i]=t,s._cacheIndex=n,e[n]=s}_takeBackBinding(t){const e=this._bindings,n=t._cacheIndex,i=--this._nActiveBindings,s=e[i];t._cacheIndex=i,e[i]=t,s._cacheIndex=n,e[n]=s}_lendControlInterpolant(){const t=this._controlInterpolants,e=this._nActiveControlInterpolants++;let n=t[e];return n===void 0&&(n=new Fh(new Float32Array(2),new Float32Array(2),1,GM),n.__cacheIndex=e,t[e]=n),n}_takeBackControlInterpolant(t){const e=this._controlInterpolants,n=t.__cacheIndex,i=--this._nActiveControlInterpolants,s=e[i];t.__cacheIndex=i,e[i]=t,s.__cacheIndex=n,e[n]=s}clipAction(t,e,n){const i=e||this._root,s=i.uuid;let r=typeof t=="string"?Ra.findByName(i,t):t;const a=r!==null?r.uuid:t,l=this._actionsByClip[a];let c=null;if(n===void 0&&(r!==null?n=r.blendMode:n=oo),l!==void 0){const p=l.actionByRoot[s];if(p!==void 0&&p.blendMode===n)return p;c=l.knownActions[0],r===null&&(r=c._clip)}if(r===null)return null;const d=new sm(this,r,e,n);return this._bindAction(d,c),this._addInactiveAction(d,a,s),d}existingAction(t,e){const n=e||this._root,i=n.uuid,s=typeof t=="string"?Ra.findByName(n,t):t,r=s?s.uuid:t,a=this._actionsByClip[r];return a!==void 0&&a.actionByRoot[i]||null}stopAllAction(){const t=this._actions,e=this._nActiveActions;for(let n=e-1;n>=0;--n)t[n].stop();return this}update(t){t*=this.timeScale;const e=this._actions,n=this._nActiveActions,i=this.time+=t,s=Math.sign(t),r=this._accuIndex^=1;for(let c=0;c!==n;++c)e[c]._update(i,t,s,r);const a=this._bindings,l=this._nActiveBindings;for(let c=0;c!==l;++c)a[c].apply(r);return this}setTime(t){this.time=0;for(let e=0;e<this._actions.length;e++)this._actions[e].time=0;return this.update(t)}getRoot(){return this._root}uncacheClip(t){const e=this._actions,n=t.uuid,i=this._actionsByClip,s=i[n];if(s!==void 0){const r=s.knownActions;for(let a=0,l=r.length;a!==l;++a){const c=r[a];this._deactivateAction(c);const d=c._cacheIndex,p=e[e.length-1];c._cacheIndex=null,c._byClipCacheIndex=null,p._cacheIndex=d,e[d]=p,e.pop(),this._removeInactiveBindingsForAction(c)}delete i[n]}}uncacheRoot(t){const e=t.uuid,n=this._actionsByClip;for(const r in n){const a=n[r].actionByRoot,l=a[e];l!==void 0&&(this._deactivateAction(l),this._removeInactiveAction(l))}const i=this._bindingsByRootAndName,s=i[e];if(s!==void 0)for(const r in s){const a=s[r];a.restoreOriginalState(),this._removeInactiveBinding(a)}}uncacheAction(t,e){const n=this.existingAction(t,e);n!==null&&(this._deactivateAction(n),this._removeInactiveAction(n))}}class XM extends Xc{constructor(t=1,e=1,n=1,i={}){super(t,e,i),this.isRenderTarget3D=!0,this.depth=n,this.texture=new qc(null,t,e,n),this._setTextureOptions(i),this.texture.isRenderTargetTexture=!0}}class $h{constructor(t){this.value=t}clone(){return new $h(this.value.clone===void 0?this.value:this.value.clone())}}let qM=0;class YM extends ki{constructor(){super(),this.isUniformsGroup=!0,Object.defineProperty(this,"id",{value:qM++}),this.name="",this.usage=Qr,this.uniforms=[]}add(t){return this.uniforms.push(t),this}remove(t){const e=this.uniforms.indexOf(t);return e!==-1&&this.uniforms.splice(e,1),this}setName(t){return this.name=t,this}setUsage(t){return this.usage=t,this}dispose(){this.dispatchEvent({type:"dispose"})}copy(t){this.name=t.name,this.usage=t.usage;const e=t.uniforms;this.uniforms.length=0;for(let n=0,i=e.length;n<i;n++){const s=Array.isArray(e[n])?e[n]:[e[n]];for(let r=0;r<s.length;r++)this.uniforms.push(s[r].clone())}return this}clone(){return new this.constructor().copy(this)}}class ZM extends Lo{constructor(t,e,n=1){super(t,e),this.isInstancedInterleavedBuffer=!0,this.meshPerAttribute=n}copy(t){return super.copy(t),this.meshPerAttribute=t.meshPerAttribute,this}clone(t){const e=super.clone(t);return e.meshPerAttribute=this.meshPerAttribute,e}toJSON(t){const e=super.toJSON(t);return e.isInstancedInterleavedBuffer=!0,e.meshPerAttribute=this.meshPerAttribute,e}}class $M{constructor(t,e,n,i,s,r=!1){this.isGLBufferAttribute=!0,this.name="",this.buffer=t,this.type=e,this.itemSize=n,this.elementSize=i,this.count=s,this.normalized=r,this.version=0}set needsUpdate(t){t===!0&&this.version++}setBuffer(t){return this.buffer=t,this}setType(t,e){return this.type=t,this.elementSize=e,this}setItemSize(t){return this.itemSize=t,this}setCount(t){return this.count=t,this}}const rm=new ge;class JM{constructor(t,e,n=0,i=1/0){this.ray=new pr(t,e),this.near=n,this.far=i,this.camera=null,this.layers=new Qc,this.params={Mesh:{},Line:{threshold:1},LOD:{},Points:{threshold:1},Sprite:{}}}set(t,e){this.ray.set(t,e)}setFromCamera(t,e){e.isPerspectiveCamera?(this.ray.origin.setFromMatrixPosition(e.matrixWorld),this.ray.direction.set(t.x,t.y,.5).unproject(e).sub(this.ray.origin).normalize(),this.camera=e):e.isOrthographicCamera?(this.ray.origin.set(t.x,t.y,(e.near+e.far)/(e.near-e.far)).unproject(e),this.ray.direction.set(0,0,-1).transformDirection(e.matrixWorld),this.camera=e):console.error("THREE.Raycaster: Unsupported camera type: "+e.type)}setFromXRController(t){return rm.identity().extractRotation(t.matrixWorld),this.ray.origin.setFromMatrixPosition(t.matrixWorld),this.ray.direction.set(0,0,-1).applyMatrix4(rm),this}intersectObject(t,e=!0,n=[]){return Jh(t,this,n,e),n.sort(am),n}intersectObjects(t,e=!0,n=[]){for(let i=0,s=t.length;i<s;i++)Jh(t[i],this,n,e);return n.sort(am),n}}function am(u,t){return u.distance-t.distance}function Jh(u,t,e,n){let i=!0;if(u.layers.test(t.layers)&&u.raycast(t,e)===!1&&(i=!1),i===!0&&n===!0){const s=u.children;for(let r=0,a=s.length;r<a;r++)Jh(s[r],t,e,!0)}}class KM{constructor(){this._previousTime=0,this._currentTime=0,this._startTime=performance.now(),this._delta=0,this._elapsed=0,this._timescale=1,this._document=null,this._pageVisibilityHandler=null}connect(t){this._document=t,t.hidden!==void 0&&(this._pageVisibilityHandler=QM.bind(this),t.addEventListener("visibilitychange",this._pageVisibilityHandler,!1))}disconnect(){this._pageVisibilityHandler!==null&&(this._document.removeEventListener("visibilitychange",this._pageVisibilityHandler),this._pageVisibilityHandler=null),this._document=null}getDelta(){return this._delta/1e3}getElapsed(){return this._elapsed/1e3}getTimescale(){return this._timescale}setTimescale(t){return this._timescale=t,this}reset(){return this._currentTime=performance.now()-this._startTime,this}dispose(){this.disconnect()}update(t){return this._pageVisibilityHandler!==null&&this._document.hidden===!0?this._delta=0:(this._previousTime=this._currentTime,this._currentTime=(t!==void 0?t:performance.now())-this._startTime,this._delta=(this._currentTime-this._previousTime)*this._timescale,this._elapsed+=this._delta),this}}function QM(){this._document.hidden===!1&&this.reset()}class jM{constructor(t=1,e=0,n=0){this.radius=t,this.phi=e,this.theta=n}set(t,e,n){return this.radius=t,this.phi=e,this.theta=n,this}copy(t){return this.radius=t.radius,this.phi=t.phi,this.theta=t.theta,this}makeSafe(){return this.phi=he(this.phi,1e-6,Math.PI-1e-6),this}setFromVector3(t){return this.setFromCartesianCoords(t.x,t.y,t.z)}setFromCartesianCoords(t,e,n){return this.radius=Math.sqrt(t*t+e*e+n*n),this.radius===0?(this.theta=0,this.phi=0):(this.theta=Math.atan2(t,n),this.phi=Math.acos(he(e/this.radius,-1,1))),this}clone(){return new this.constructor().copy(this)}}class tS{constructor(t=1,e=0,n=0){this.radius=t,this.theta=e,this.y=n}set(t,e,n){return this.radius=t,this.theta=e,this.y=n,this}copy(t){return this.radius=t.radius,this.theta=t.theta,this.y=t.y,this}setFromVector3(t){return this.setFromCartesianCoords(t.x,t.y,t.z)}setFromCartesianCoords(t,e,n){return this.radius=Math.sqrt(t*t+n*n),this.theta=Math.atan2(t,n),this.y=e,this}clone(){return new this.constructor().copy(this)}}class Kh{constructor(t,e,n,i){Kh.prototype.isMatrix2=!0,this.elements=[1,0,0,1],t!==void 0&&this.set(t,e,n,i)}identity(){return this.set(1,0,0,1),this}fromArray(t,e=0){for(let n=0;n<4;n++)this.elements[n]=t[n+e];return this}set(t,e,n,i){const s=this.elements;return s[0]=t,s[2]=e,s[1]=n,s[3]=i,this}}const om=new At;class eS{constructor(t=new At(1/0,1/0),e=new At(-1/0,-1/0)){this.isBox2=!0,this.min=t,this.max=e}set(t,e){return this.min.copy(t),this.max.copy(e),this}setFromPoints(t){this.makeEmpty();for(let e=0,n=t.length;e<n;e++)this.expandByPoint(t[e]);return this}setFromCenterAndSize(t,e){const n=om.copy(e).multiplyScalar(.5);return this.min.copy(t).sub(n),this.max.copy(t).add(n),this}clone(){return new this.constructor().copy(this)}copy(t){return this.min.copy(t.min),this.max.copy(t.max),this}makeEmpty(){return this.min.x=this.min.y=1/0,this.max.x=this.max.y=-1/0,this}isEmpty(){return this.max.x<this.min.x||this.max.y<this.min.y}getCenter(t){return this.isEmpty()?t.set(0,0):t.addVectors(this.min,this.max).multiplyScalar(.5)}getSize(t){return this.isEmpty()?t.set(0,0):t.subVectors(this.max,this.min)}expandByPoint(t){return this.min.min(t),this.max.max(t),this}expandByVector(t){return this.min.sub(t),this.max.add(t),this}expandByScalar(t){return this.min.addScalar(-t),this.max.addScalar(t),this}containsPoint(t){return t.x>=this.min.x&&t.x<=this.max.x&&t.y>=this.min.y&&t.y<=this.max.y}containsBox(t){return this.min.x<=t.min.x&&t.max.x<=this.max.x&&this.min.y<=t.min.y&&t.max.y<=this.max.y}getParameter(t,e){return e.set((t.x-this.min.x)/(this.max.x-this.min.x),(t.y-this.min.y)/(this.max.y-this.min.y))}intersectsBox(t){return t.max.x>=this.min.x&&t.min.x<=this.max.x&&t.max.y>=this.min.y&&t.min.y<=this.max.y}clampPoint(t,e){return e.copy(t).clamp(this.min,this.max)}distanceToPoint(t){return this.clampPoint(t,om).distanceTo(t)}intersect(t){return this.min.max(t.min),this.max.min(t.max),this.isEmpty()&&this.makeEmpty(),this}union(t){return this.min.min(t.min),this.max.max(t.max),this}translate(t){return this.min.add(t),this.max.add(t),this}equals(t){return t.min.equals(this.min)&&t.max.equals(this.max)}}const lm=new D,Sl=new D,Lr=new D,Dr=new D,Qh=new D,nS=new D,iS=new D;class sS{constructor(t=new D,e=new D){this.start=t,this.end=e}set(t,e){return this.start.copy(t),this.end.copy(e),this}copy(t){return this.start.copy(t.start),this.end.copy(t.end),this}getCenter(t){return t.addVectors(this.start,this.end).multiplyScalar(.5)}delta(t){return t.subVectors(this.end,this.start)}distanceSq(){return this.start.distanceToSquared(this.end)}distance(){return this.start.distanceTo(this.end)}at(t,e){return this.delta(e).multiplyScalar(t).add(this.start)}closestPointToPointParameter(t,e){lm.subVectors(t,this.start),Sl.subVectors(this.end,this.start);const n=Sl.dot(Sl);let s=Sl.dot(lm)/n;return e&&(s=he(s,0,1)),s}closestPointToPoint(t,e,n){const i=this.closestPointToPointParameter(t,e);return this.delta(n).multiplyScalar(i).add(this.start)}distanceSqToLine3(t,e=nS,n=iS){const i=10000000000000001e-32;let s,r;const a=this.start,l=t.start,c=this.end,d=t.end;Lr.subVectors(c,a),Dr.subVectors(d,l),Qh.subVectors(a,l);const p=Lr.dot(Lr),m=Dr.dot(Dr),g=Dr.dot(Qh);if(p<=i&&m<=i)return e.copy(a),n.copy(l),e.sub(n),e.dot(e);if(p<=i)s=0,r=g/m,r=he(r,0,1);else{const _=Lr.dot(Qh);if(m<=i)r=0,s=he(-_/p,0,1);else{const y=Lr.dot(Dr),E=p*m-y*y;E!==0?s=he((y*g-_*m)/E,0,1):s=0,r=(y*s+g)/m,r<0?(r=0,s=he(-_/p,0,1)):r>1&&(r=1,s=he((y-_)/p,0,1))}}return e.copy(a).add(Lr.multiplyScalar(s)),n.copy(l).add(Dr.multiplyScalar(r)),e.sub(n),e.dot(e)}applyMatrix4(t){return this.start.applyMatrix4(t),this.end.applyMatrix4(t),this}equals(t){return t.start.equals(this.start)&&t.end.equals(this.end)}clone(){return new this.constructor().copy(this)}}const cm=new D;class rS extends De{constructor(t,e){super(),this.light=t,this.matrixAutoUpdate=!1,this.color=e,this.type="SpotLightHelper";const n=new Se,i=[0,0,0,0,0,1,0,0,0,1,0,1,0,0,0,-1,0,1,0,0,0,0,1,1,0,0,0,0,-1,1];for(let r=0,a=1,l=32;r<l;r++,a++){const c=r/l*Math.PI*2,d=a/l*Math.PI*2;i.push(Math.cos(c),Math.sin(c),1,Math.cos(d),Math.sin(d),1)}n.setAttribute("position",new Ht(i,3));const s=new Wn({fog:!1,toneMapped:!1});this.cone=new Ni(n,s),this.add(this.cone),this.update()}dispose(){this.cone.geometry.dispose(),this.cone.material.dispose()}update(){this.light.updateWorldMatrix(!0,!1),this.light.target.updateWorldMatrix(!0,!1),this.parent?(this.parent.updateWorldMatrix(!0),this.matrix.copy(this.parent.matrixWorld).invert().multiply(this.light.matrixWorld)):this.matrix.copy(this.light.matrixWorld),this.matrixWorld.copy(this.light.matrixWorld);const t=this.light.distance?this.light.distance:1e3,e=t*Math.tan(this.light.angle);this.cone.scale.set(e,e,t),cm.setFromMatrixPosition(this.light.target.matrixWorld),this.cone.lookAt(cm),this.color!==void 0?this.cone.material.color.set(this.color):this.cone.material.color.copy(this.light.color)}}const us=new D,bl=new ge,jh=new ge;class aS extends Ni{constructor(t){const e=hm(t),n=new Se,i=[],s=[];for(let c=0;c<e.length;c++){const d=e[c];d.parent&&d.parent.isBone&&(i.push(0,0,0),i.push(0,0,0),s.push(0,0,0),s.push(0,0,0))}n.setAttribute("position",new Ht(i,3)),n.setAttribute("color",new Ht(s,3));const r=new Wn({vertexColors:!0,depthTest:!1,depthWrite:!1,toneMapped:!1,transparent:!0});super(n,r),this.isSkeletonHelper=!0,this.type="SkeletonHelper",this.root=t,this.bones=e,this.matrix=t.matrixWorld,this.matrixAutoUpdate=!1;const a=new fe(255),l=new fe(65280);this.setColors(a,l)}updateMatrixWorld(t){const e=this.bones,n=this.geometry,i=n.getAttribute("position");jh.copy(this.root.matrixWorld).invert();for(let s=0,r=0;s<e.length;s++){const a=e[s];a.parent&&a.parent.isBone&&(bl.multiplyMatrices(jh,a.matrixWorld),us.setFromMatrixPosition(bl),i.setXYZ(r,us.x,us.y,us.z),bl.multiplyMatrices(jh,a.parent.matrixWorld),us.setFromMatrixPosition(bl),i.setXYZ(r+1,us.x,us.y,us.z),r+=2)}n.getAttribute("position").needsUpdate=!0,super.updateMatrixWorld(t)}setColors(t,e){const i=this.geometry.getAttribute("color");for(let s=0;s<i.count;s+=2)i.setXYZ(s,t.r,t.g,t.b),i.setXYZ(s+1,e.r,e.g,e.b);return i.needsUpdate=!0,this}dispose(){this.geometry.dispose(),this.material.dispose()}}function hm(u){const t=[];u.isBone===!0&&t.push(u);for(let e=0;e<u.children.length;e++)t.push(...hm(u.children[e]));return t}class oS extends ui{constructor(t,e,n){const i=new Ta(e,4,2),s=new Rs({wireframe:!0,fog:!1,toneMapped:!1});super(i,s),this.light=t,this.color=n,this.type="PointLightHelper",this.matrix=this.light.matrixWorld,this.matrixAutoUpdate=!1,this.update()}dispose(){this.geometry.dispose(),this.material.dispose()}update(){this.light.updateWorldMatrix(!0,!1),this.color!==void 0?this.material.color.set(this.color):this.material.color.copy(this.light.color)}}const lS=new D,um=new fe,dm=new fe;class cS extends De{constructor(t,e,n){super(),this.light=t,this.matrix=t.matrixWorld,this.matrixAutoUpdate=!1,this.color=n,this.type="HemisphereLightHelper";const i=new ba(e);i.rotateY(Math.PI*.5),this.material=new Rs({wireframe:!0,fog:!1,toneMapped:!1}),this.color===void 0&&(this.material.vertexColors=!0);const s=i.getAttribute("position"),r=new Float32Array(s.count*3);i.setAttribute("color",new je(r,3)),this.add(new ui(i,this.material)),this.update()}dispose(){this.children[0].geometry.dispose(),this.children[0].material.dispose()}update(){const t=this.children[0];if(this.color!==void 0)this.material.color.set(this.color);else{const e=t.geometry.getAttribute("color");um.copy(this.light.color),dm.copy(this.light.groundColor);for(let n=0,i=e.count;n<i;n++){const s=n<i/2?um:dm;e.setXYZ(n,s.r,s.g,s.b)}e.needsUpdate=!0}this.light.updateWorldMatrix(!0,!1),t.lookAt(lS.setFromMatrixPosition(this.light.matrixWorld).negate())}}class hS extends Ni{constructor(t=10,e=10,n=4473924,i=8947848){n=new fe(n),i=new fe(i);const s=e/2,r=t/e,a=t/2,l=[],c=[];for(let m=0,g=0,_=-a;m<=e;m++,_+=r){l.push(-a,0,_,a,0,_),l.push(_,0,-a,_,0,a);const y=m===s?n:i;y.toArray(c,g),g+=3,y.toArray(c,g),g+=3,y.toArray(c,g),g+=3,y.toArray(c,g),g+=3}const d=new Se;d.setAttribute("position",new Ht(l,3)),d.setAttribute("color",new Ht(c,3));const p=new Wn({vertexColors:!0,toneMapped:!1});super(d,p),this.type="GridHelper"}dispose(){this.geometry.dispose(),this.material.dispose()}}class uS extends Ni{constructor(t=10,e=16,n=8,i=64,s=4473924,r=8947848){s=new fe(s),r=new fe(r);const a=[],l=[];if(e>1)for(let p=0;p<e;p++){const m=p/e*(Math.PI*2),g=Math.sin(m)*t,_=Math.cos(m)*t;a.push(0,0,0),a.push(g,0,_);const y=p&1?s:r;l.push(y.r,y.g,y.b),l.push(y.r,y.g,y.b)}for(let p=0;p<n;p++){const m=p&1?s:r,g=t-t/n*p;for(let _=0;_<i;_++){let y=_/i*(Math.PI*2),E=Math.sin(y)*g,A=Math.cos(y)*g;a.push(E,0,A),l.push(m.r,m.g,m.b),y=(_+1)/i*(Math.PI*2),E=Math.sin(y)*g,A=Math.cos(y)*g,a.push(E,0,A),l.push(m.r,m.g,m.b)}}const c=new Se;c.setAttribute("position",new Ht(a,3)),c.setAttribute("color",new Ht(l,3));const d=new Wn({vertexColors:!0,toneMapped:!1});super(c,d),this.type="PolarGridHelper"}dispose(){this.geometry.dispose(),this.material.dispose()}}const fm=new D,Tl=new D,pm=new D;class dS extends De{constructor(t,e,n){super(),this.light=t,this.matrix=t.matrixWorld,this.matrixAutoUpdate=!1,this.color=n,this.type="DirectionalLightHelper",e===void 0&&(e=1);let i=new Se;i.setAttribute("position",new Ht([-e,e,0,e,e,0,e,-e,0,-e,-e,0,-e,e,0],3));const s=new Wn({fog:!1,toneMapped:!1});this.lightPlane=new ls(i,s),this.add(this.lightPlane),i=new Se,i.setAttribute("position",new Ht([0,0,0,0,0,1],3)),this.targetLine=new ls(i,s),this.add(this.targetLine),this.update()}dispose(){this.lightPlane.geometry.dispose(),this.lightPlane.material.dispose(),this.targetLine.geometry.dispose(),this.targetLine.material.dispose()}update(){this.light.updateWorldMatrix(!0,!1),this.light.target.updateWorldMatrix(!0,!1),fm.setFromMatrixPosition(this.light.matrixWorld),Tl.setFromMatrixPosition(this.light.target.matrixWorld),pm.subVectors(Tl,fm),this.lightPlane.lookAt(Tl),this.color!==void 0?(this.lightPlane.material.color.set(this.color),this.targetLine.material.color.set(this.color)):(this.lightPlane.material.color.copy(this.light.color),this.targetLine.material.color.copy(this.light.color)),this.targetLine.lookAt(Tl),this.targetLine.scale.z=pm.length()}}const El=new D,an=new Co;class fS extends Ni{constructor(t){const e=new Se,n=new Wn({color:16777215,vertexColors:!0,toneMapped:!1}),i=[],s=[],r={};a("n1","n2"),a("n2","n4"),a("n4","n3"),a("n3","n1"),a("f1","f2"),a("f2","f4"),a("f4","f3"),a("f3","f1"),a("n1","f1"),a("n2","f2"),a("n3","f3"),a("n4","f4"),a("p","n1"),a("p","n2"),a("p","n3"),a("p","n4"),a("u1","u2"),a("u2","u3"),a("u3","u1"),a("c","t"),a("p","c"),a("cn1","cn2"),a("cn3","cn4"),a("cf1","cf2"),a("cf3","cf4");function a(_,y){l(_),l(y)}function l(_){i.push(0,0,0),s.push(0,0,0),r[_]===void 0&&(r[_]=[]),r[_].push(i.length/3-1)}e.setAttribute("position",new Ht(i,3)),e.setAttribute("color",new Ht(s,3)),super(e,n),this.type="CameraHelper",this.camera=t,this.camera.updateProjectionMatrix&&this.camera.updateProjectionMatrix(),this.matrix=t.matrixWorld,this.matrixAutoUpdate=!1,this.pointMap=r,this.update();const c=new fe(16755200),d=new fe(16711680),p=new fe(43775),m=new fe(16777215),g=new fe(3355443);this.setColors(c,d,p,m,g)}setColors(t,e,n,i,s){const a=this.geometry.getAttribute("color");return a.setXYZ(0,t.r,t.g,t.b),a.setXYZ(1,t.r,t.g,t.b),a.setXYZ(2,t.r,t.g,t.b),a.setXYZ(3,t.r,t.g,t.b),a.setXYZ(4,t.r,t.g,t.b),a.setXYZ(5,t.r,t.g,t.b),a.setXYZ(6,t.r,t.g,t.b),a.setXYZ(7,t.r,t.g,t.b),a.setXYZ(8,t.r,t.g,t.b),a.setXYZ(9,t.r,t.g,t.b),a.setXYZ(10,t.r,t.g,t.b),a.setXYZ(11,t.r,t.g,t.b),a.setXYZ(12,t.r,t.g,t.b),a.setXYZ(13,t.r,t.g,t.b),a.setXYZ(14,t.r,t.g,t.b),a.setXYZ(15,t.r,t.g,t.b),a.setXYZ(16,t.r,t.g,t.b),a.setXYZ(17,t.r,t.g,t.b),a.setXYZ(18,t.r,t.g,t.b),a.setXYZ(19,t.r,t.g,t.b),a.setXYZ(20,t.r,t.g,t.b),a.setXYZ(21,t.r,t.g,t.b),a.setXYZ(22,t.r,t.g,t.b),a.setXYZ(23,t.r,t.g,t.b),a.setXYZ(24,e.r,e.g,e.b),a.setXYZ(25,e.r,e.g,e.b),a.setXYZ(26,e.r,e.g,e.b),a.setXYZ(27,e.r,e.g,e.b),a.setXYZ(28,e.r,e.g,e.b),a.setXYZ(29,e.r,e.g,e.b),a.setXYZ(30,e.r,e.g,e.b),a.setXYZ(31,e.r,e.g,e.b),a.setXYZ(32,n.r,n.g,n.b),a.setXYZ(33,n.r,n.g,n.b),a.setXYZ(34,n.r,n.g,n.b),a.setXYZ(35,n.r,n.g,n.b),a.setXYZ(36,n.r,n.g,n.b),a.setXYZ(37,n.r,n.g,n.b),a.setXYZ(38,i.r,i.g,i.b),a.setXYZ(39,i.r,i.g,i.b),a.setXYZ(40,s.r,s.g,s.b),a.setXYZ(41,s.r,s.g,s.b),a.setXYZ(42,s.r,s.g,s.b),a.setXYZ(43,s.r,s.g,s.b),a.setXYZ(44,s.r,s.g,s.b),a.setXYZ(45,s.r,s.g,s.b),a.setXYZ(46,s.r,s.g,s.b),a.setXYZ(47,s.r,s.g,s.b),a.setXYZ(48,s.r,s.g,s.b),a.setXYZ(49,s.r,s.g,s.b),a.needsUpdate=!0,this}update(){const t=this.geometry,e=this.pointMap,n=1,i=1;let s,r;if(an.projectionMatrixInverse.copy(this.camera.projectionMatrixInverse),this.camera.reversedDepth===!0)s=1,r=0;else if(this.camera.coordinateSystem===_i)s=-1,r=1;else if(this.camera.coordinateSystem===ar)s=0,r=1;else throw new Error("THREE.CameraHelper.update(): Invalid coordinate system: "+this.camera.coordinateSystem);fn("c",e,t,an,0,0,s),fn("t",e,t,an,0,0,r),fn("n1",e,t,an,-n,-i,s),fn("n2",e,t,an,n,-i,s),fn("n3",e,t,an,-n,i,s),fn("n4",e,t,an,n,i,s),fn("f1",e,t,an,-n,-i,r),fn("f2",e,t,an,n,-i,r),fn("f3",e,t,an,-n,i,r),fn("f4",e,t,an,n,i,r),fn("u1",e,t,an,n*.7,i*1.1,s),fn("u2",e,t,an,-n*.7,i*1.1,s),fn("u3",e,t,an,0,i*2,s),fn("cf1",e,t,an,-n,0,r),fn("cf2",e,t,an,n,0,r),fn("cf3",e,t,an,0,-i,r),fn("cf4",e,t,an,0,i,r),fn("cn1",e,t,an,-n,0,s),fn("cn2",e,t,an,n,0,s),fn("cn3",e,t,an,0,-i,s),fn("cn4",e,t,an,0,i,s),t.getAttribute("position").needsUpdate=!0}dispose(){this.geometry.dispose(),this.material.dispose()}}function fn(u,t,e,n,i,s,r){El.set(i,s,r).unproject(n);const a=t[u];if(a!==void 0){const l=e.getAttribute("position");for(let c=0,d=a.length;c<d;c++)l.setXYZ(a[c],El.x,El.y,El.z)}}const Al=new Un;class pS extends Ni{constructor(t,e=16776960){const n=new Uint16Array([0,1,1,2,2,3,3,0,4,5,5,6,6,7,7,4,0,4,1,5,2,6,3,7]),i=new Float32Array(8*3),s=new Se;s.setIndex(new je(n,1)),s.setAttribute("position",new je(i,3)),super(s,new Wn({color:e,toneMapped:!1})),this.object=t,this.type="BoxHelper",this.matrixAutoUpdate=!1,this.update()}update(){if(this.object!==void 0&&Al.setFromObject(this.object),Al.isEmpty())return;const t=Al.min,e=Al.max,n=this.geometry.attributes.position,i=n.array;i[0]=e.x,i[1]=e.y,i[2]=e.z,i[3]=t.x,i[4]=e.y,i[5]=e.z,i[6]=t.x,i[7]=t.y,i[8]=e.z,i[9]=e.x,i[10]=t.y,i[11]=e.z,i[12]=e.x,i[13]=e.y,i[14]=t.z,i[15]=t.x,i[16]=e.y,i[17]=t.z,i[18]=t.x,i[19]=t.y,i[20]=t.z,i[21]=e.x,i[22]=t.y,i[23]=t.z,n.needsUpdate=!0,this.geometry.computeBoundingSphere()}setFromObject(t){return this.object=t,this.update(),this}copy(t,e){return super.copy(t,e),this.object=t.object,this}dispose(){this.geometry.dispose(),this.material.dispose()}}class mS extends Ni{constructor(t,e=16776960){const n=new Uint16Array([0,1,1,2,2,3,3,0,4,5,5,6,6,7,7,4,0,4,1,5,2,6,3,7]),i=[1,1,1,-1,1,1,-1,-1,1,1,-1,1,1,1,-1,-1,1,-1,-1,-1,-1,1,-1,-1],s=new Se;s.setIndex(new je(n,1)),s.setAttribute("position",new Ht(i,3)),super(s,new Wn({color:e,toneMapped:!1})),this.box=t,this.type="Box3Helper",this.geometry.computeBoundingSphere()}updateMatrixWorld(t){const e=this.box;e.isEmpty()||(e.getCenter(this.position),e.getSize(this.scale),this.scale.multiplyScalar(.5),super.updateMatrixWorld(t))}dispose(){this.geometry.dispose(),this.material.dispose()}}class gS extends ls{constructor(t,e=1,n=16776960){const i=n,s=[1,-1,0,-1,1,0,-1,-1,0,1,1,0,-1,1,0,-1,-1,0,1,-1,0,1,1,0],r=new Se;r.setAttribute("position",new Ht(s,3)),r.computeBoundingSphere(),super(r,new Wn({color:i,toneMapped:!1})),this.type="PlaneHelper",this.plane=t,this.size=e;const a=[1,1,0,-1,1,0,-1,-1,0,1,1,0,-1,-1,0,1,-1,0],l=new Se;l.setAttribute("position",new Ht(a,3)),l.computeBoundingSphere(),this.add(new ui(l,new Rs({color:i,opacity:.2,transparent:!0,depthWrite:!1,toneMapped:!1})))}updateMatrixWorld(t){this.position.set(0,0,0),this.scale.set(.5*this.size,.5*this.size,1),this.lookAt(this.plane.normal),this.translateZ(-this.plane.constant),super.updateMatrixWorld(t)}dispose(){this.geometry.dispose(),this.material.dispose(),this.children[0].geometry.dispose(),this.children[0].material.dispose()}}const mm=new D;let wl,tu;class _S extends De{constructor(t=new D(0,0,1),e=new D(0,0,0),n=1,i=16776960,s=n*.2,r=s*.2){super(),this.type="ArrowHelper",wl===void 0&&(wl=new Se,wl.setAttribute("position",new Ht([0,0,0,0,1,0],3)),tu=new ga(.5,1,5,1),tu.translate(0,-.5,0)),this.position.copy(e),this.line=new ls(wl,new Wn({color:i,toneMapped:!1})),this.line.matrixAutoUpdate=!1,this.add(this.line),this.cone=new ui(tu,new Rs({color:i,toneMapped:!1})),this.cone.matrixAutoUpdate=!1,this.add(this.cone),this.setDirection(t),this.setLength(n,s,r)}setDirection(t){if(t.y>.99999)this.quaternion.set(0,0,0,1);else if(t.y<-.99999)this.quaternion.set(1,0,0,0);else{mm.set(t.z,0,-t.x).normalize();const e=Math.acos(t.y);this.quaternion.setFromAxisAngle(mm,e)}}setLength(t,e=t*.2,n=e*.2){this.line.scale.set(1,Math.max(1e-4,t-e),1),this.line.updateMatrix(),this.cone.scale.set(n,e,n),this.cone.position.y=t,this.cone.updateMatrix()}setColor(t){this.line.material.color.set(t),this.cone.material.color.set(t)}copy(t){return super.copy(t,!1),this.line.copy(t.line),this.cone.copy(t.cone),this}dispose(){this.line.geometry.dispose(),this.line.material.dispose(),this.cone.geometry.dispose(),this.cone.material.dispose()}}class xS extends Ni{constructor(t=1){const e=[0,0,0,t,0,0,0,0,0,0,t,0,0,0,0,0,0,t],n=[1,0,0,1,.6,0,0,1,0,.6,1,0,0,0,1,0,.6,1],i=new Se;i.setAttribute("position",new Ht(e,3)),i.setAttribute("color",new Ht(n,3));const s=new Wn({vertexColors:!0,toneMapped:!1});super(i,s),this.type="AxesHelper"}setColors(t,e,n){const i=new fe,s=this.geometry.attributes.color.array;return i.set(t),i.toArray(s,0),i.toArray(s,3),i.set(e),i.toArray(s,6),i.toArray(s,9),i.set(n),i.toArray(s,12),i.toArray(s,15),this.geometry.attributes.color.needsUpdate=!0,this}dispose(){this.geometry.dispose(),this.material.dispose()}}class vS{constructor(){this.type="ShapePath",this.color=new fe,this.subPaths=[],this.currentPath=null}moveTo(t,e){return this.currentPath=new ol,this.subPaths.push(this.currentPath),this.currentPath.moveTo(t,e),this}lineTo(t,e){return this.currentPath.lineTo(t,e),this}quadraticCurveTo(t,e,n,i){return this.currentPath.quadraticCurveTo(t,e,n,i),this}bezierCurveTo(t,e,n,i,s,r){return this.currentPath.bezierCurveTo(t,e,n,i,s,r),this}splineThru(t){return this.currentPath.splineThru(t),this}toShapes(t){function e(A){const U=[];for(let P=0,F=A.length;P<F;P++){const $=A[P],st=new Fs;st.curves=$.curves,U.push(st)}return U}function n(A,U){const P=U.length;let F=!1;for(let $=P-1,st=0;st<P;$=st++){let ut=U[$],at=U[st],Mt=at.x-ut.x,Rt=at.y-ut.y;if(Math.abs(Rt)>Number.EPSILON){if(Rt<0&&(ut=U[st],Mt=-Mt,at=U[$],Rt=-Rt),A.y<ut.y||A.y>at.y)continue;if(A.y===ut.y){if(A.x===ut.x)return!0}else{const Qt=Rt*(A.x-ut.x)-Mt*(A.y-ut.y);if(Qt===0)return!0;if(Qt<0)continue;F=!F}}else{if(A.y!==ut.y)continue;if(at.x<=A.x&&A.x<=ut.x||ut.x<=A.x&&A.x<=at.x)return!0}}return F}const i=Ti.isClockWise,s=this.subPaths;if(s.length===0)return[];let r,a,l;const c=[];if(s.length===1)return a=s[0],l=new Fs,l.curves=a.curves,c.push(l),c;let d=!i(s[0].getPoints());d=t?!d:d;const p=[],m=[];let g=[],_=0,y;m[_]=void 0,g[_]=[];for(let A=0,U=s.length;A<U;A++)a=s[A],y=a.getPoints(),r=i(y),r=t?!r:r,r?(!d&&m[_]&&_++,m[_]={s:new Fs,p:y},m[_].s.curves=a.curves,d&&_++,g[_]=[]):g[_].push({h:a,p:y[0]});if(!m[0])return e(s);if(m.length>1){let A=!1,U=0;for(let P=0,F=m.length;P<F;P++)p[P]=[];for(let P=0,F=m.length;P<F;P++){const $=g[P];for(let st=0;st<$.length;st++){const ut=$[st];let at=!0;for(let Mt=0;Mt<m.length;Mt++)n(ut.p,m[Mt].p)&&(P!==Mt&&U++,at?(at=!1,p[Mt].push(ut)):A=!0);at&&p[P].push(ut)}}U>0&&A===!1&&(g=p)}let E;for(let A=0,U=m.length;A<U;A++){l=m[A].s,c.push(l),E=g[A];for(let P=0,F=E.length;P<F;P++)l.holes.push(E[P].h)}return c}}class yS extends ki{constructor(t,e=null){super(),this.object=t,this.domElement=e,this.enabled=!0,this.state=-1,this.keys={},this.mouseButtons={LEFT:null,MIDDLE:null,RIGHT:null},this.touches={ONE:null,TWO:null}}connect(t){if(t===void 0){console.warn("THREE.Controls: connect() now requires an element.");return}this.domElement!==null&&this.disconnect(),this.domElement=t}disconnect(){}dispose(){}update(){}}function MS(u,t){const e=u.image&&u.image.width?u.image.width/u.image.height:1;return e>t?(u.repeat.x=1,u.repeat.y=e/t,u.offset.x=0,u.offset.y=(1-u.repeat.y)/2):(u.repeat.x=t/e,u.repeat.y=1,u.offset.x=(1-u.repeat.x)/2,u.offset.y=0),u}function SS(u,t){const e=u.image&&u.image.width?u.image.width/u.image.height:1;return e>t?(u.repeat.x=t/e,u.repeat.y=1,u.offset.x=(1-u.repeat.x)/2,u.offset.y=0):(u.repeat.x=1,u.repeat.y=e/t,u.offset.x=0,u.offset.y=(1-u.repeat.y)/2),u}function bS(u){return u.repeat.x=1,u.repeat.y=1,u.offset.x=0,u.offset.y=0,u}function gm(u,t,e,n){const i=TS(n);switch(e){case Yr:return u*t;case Zr:return u*t/i.components*i.byteLength;case $r:return u*t/i.components*i.byteLength;case io:return u*t*2/i.components*i.byteLength;case so:return u*t*2/i.components*i.byteLength;case Ms:return u*t*3/i.components*i.byteLength;case Bi:return u*t*4/i.components*i.byteLength;case b:return u*t*4/i.components*i.byteLength;case H:case nt:return Math.floor((u+3)/4)*Math.floor((t+3)/4)*8;case it:case G:return Math.floor((u+3)/4)*Math.floor((t+3)/4)*16;case Nt:case zt:return Math.max(u,16)*Math.max(t,8)/4;case Et:case Vt:return Math.max(u,8)*Math.max(t,8)/2;case re:case le:return Math.floor((u+3)/4)*Math.floor((t+3)/4)*8;case te:return Math.floor((u+3)/4)*Math.floor((t+3)/4)*16;case Te:return Math.floor((u+3)/4)*Math.floor((t+3)/4)*16;case Oe:return Math.floor((u+4)/5)*Math.floor((t+3)/4)*16;case $e:return Math.floor((u+4)/5)*Math.floor((t+4)/5)*16;case He:return Math.floor((u+5)/6)*Math.floor((t+4)/5)*16;case ze:return Math.floor((u+5)/6)*Math.floor((t+5)/6)*16;case ne:return Math.floor((u+7)/8)*Math.floor((t+4)/5)*16;case Ye:return Math.floor((u+7)/8)*Math.floor((t+5)/6)*16;case Ie:return Math.floor((u+7)/8)*Math.floor((t+7)/8)*16;case Pn:return Math.floor((u+9)/10)*Math.floor((t+4)/5)*16;case zi:return Math.floor((u+9)/10)*Math.floor((t+5)/6)*16;case Ln:return Math.floor((u+9)/10)*Math.floor((t+7)/8)*16;case ts:return Math.floor((u+9)/10)*Math.floor((t+9)/10)*16;case Ze:return Math.floor((u+11)/12)*Math.floor((t+9)/10)*16;case kn:return Math.floor((u+11)/12)*Math.floor((t+11)/12)*16;case Vn:case An:case Cn:return Math.ceil(u/4)*Math.ceil(t/4)*16;case rr:case Pi:return Math.ceil(u/4)*Math.ceil(t/4)*8;case $d:case Jd:return Math.ceil(u/4)*Math.ceil(t/4)*16}throw new Error(`Unable to determine texture byte length for ${e} format.`)}function TS(u){switch(u){case pt:case qt:return{byteLength:1,components:1};case Ve:case de:case Xr:return{byteLength:2,components:1};case Ii:case ir:return{byteLength:2,components:4};case Yn:case Le:case En:return{byteLength:4,components:1};case qr:case ys:return{byteLength:4,components:3}}throw new Error(`Unknown texture type ${u}.`)}class ES{static contain(t,e){return MS(t,e)}static cover(t,e){return SS(t,e)}static fill(t){return bS(t)}static getByteLength(t,e,n,i){return gm(t,e,n,i)}}return typeof __THREE_DEVTOOLS__!="undefined"&&__THREE_DEVTOOLS__.dispatchEvent(new CustomEvent("register",{detail:{revision:o}})),typeof window!="undefined"&&(window.__THREE__?console.warn("WARNING: Multiple instances of Three.js being imported."):window.__THREE__=o),{ACESFilmicToneMapping:Zt,AddEquation:z,AddOperation:Xe,AdditiveAnimationBlendMode:Uc,AdditiveBlending:w,AgXToneMapping:pn,AlphaFormat:Yr,AlwaysCompare:nv,AlwaysDepth:ke,AlwaysStencilFunc:Bc,AmbientLight:Wp,AnimationAction:sm,AnimationClip:Ra,AnimationLoader:pM,AnimationMixer:WM,AnimationObjectGroup:HM,AnimationUtils:hM,ArcCurve:sp,ArrayCamera:wM,ArrowHelper:_S,AttachedBindMode:R,Audio:em,AudioAnalyser:LM,AudioContext:Xh,AudioListener:RM,AudioLoader:EM,AxesHelper:xS,BackSide:V,BasicDepthPacking:tf,BasicShadowMap:C,BatchedMesh:Yf,Bone:ph,BooleanKeyframeTrack:zs,Box2:eS,Box3:Un,Box3Helper:mS,BoxGeometry:aa,BoxHelper:pS,BufferAttribute:je,BufferGeometry:Se,BufferGeometryLoader:$p,ByteType:qt,Cache:Fi,Camera:Co,CameraHelper:fS,CanvasTexture:Py,CapsuleGeometry:Qo,CatmullRomCurve3:rp,CineonToneMapping:qe,CircleGeometry:jo,ClampToEdgeWrapping:Ot,Clock:tm,Color:fe,ColorKeyframeTrack:Oh,ColorManagement:$n,CompressedArrayTexture:Ry,CompressedCubeTexture:Iy,CompressedTexture:Ko,CompressedTextureLoader:mM,ConeGeometry:ga,ConstantAlphaFactor:Ne,ConstantColorFactor:ae,Controls:yS,CubeCamera:wf,CubeReflectionMapping:ht,CubeRefractionMapping:yt,CubeTexture:Ro,CubeTextureLoader:gM,CubeUVReflectionMapping:It,CubicBezierCurve:Ah,CubicBezierCurve3:op,CubicInterpolant:Dp,CullFaceBack:T,CullFaceFront:S,CullFaceFrontBack:N,CullFaceNone:x,Curve:bi,CurvePath:cp,CustomBlending:Y,CustomToneMapping:xe,CylinderGeometry:ma,Cylindrical:tS,Data3DTexture:qc,DataArrayTexture:cf,DataTexture:Li,DataTextureLoader:_M,DataUtils:Jv,DecrementStencilOp:Bx,DecrementWrapStencilOp:kx,DefaultLoadingManager:Fp,DepthFormat:sr,DepthStencilFormat:no,DepthTexture:Ly,DetachedBindMode:M,DirectionalLight:Gp,DirectionalLightHelper:dS,DiscreteInterpolant:Up,DodecahedronGeometry:tl,DoubleSide:q,DstAlphaFactor:xt,DstColorFactor:wt,DynamicCopyUsage:cv,DynamicDrawUsage:iv,DynamicReadUsage:av,EdgesGeometry:ip,EllipseCurve:sl,EqualCompare:Kx,EqualDepth:Wt,EqualStencilFunc:Wx,EquirectangularReflectionMapping:ot,EquirectangularRefractionMapping:$t,Euler:Mi,EventDispatcher:ki,ExternalTexture:Dy,ExtrudeGeometry:hl,FileLoader:$i,Float16BufferAttribute:iy,Float32BufferAttribute:Ht,FloatType:En,Fog:Po,FogExp2:Io,FramebufferTexture:Cy,FrontSide:k,Frustum:Vo,FrustumArray:Ho,GLBufferAttribute:$M,GLSL1:uv,GLSL3:dv,GreaterCompare:jx,GreaterDepth:jt,GreaterEqualCompare:ev,GreaterEqualDepth:ue,GreaterEqualStencilFunc:Zx,GreaterStencilFunc:qx,GridHelper:hS,Group:br,HalfFloatType:Xr,HemisphereLight:Op,HemisphereLightHelper:cS,IcosahedronGeometry:ul,ImageBitmapLoader:TM,ImageLoader:Ia,ImageUtils:lf,IncrementStencilOp:Ox,IncrementWrapStencilOp:zx,InstancedBufferAttribute:Cr,InstancedBufferGeometry:Zp,InstancedInterleavedBuffer:ZM,InstancedMesh:Wf,Int16BufferAttribute:ey,Int32BufferAttribute:ny,Int8BufferAttribute:Qv,IntType:Le,InterleavedBuffer:Lo,InterleavedBufferAttribute:Ps,Interpolant:Ea,InterpolateDiscrete:Jr,InterpolateLinear:ro,InterpolateSmooth:ao,InterpolationSamplingMode:mv,InterpolationSamplingType:pv,InvertStencilOp:Vx,KeepStencilOp:Es,KeyframeTrack:di,LOD:Uf,LatheGeometry:dl,Layers:Qc,LessCompare:Jx,LessDepth:ft,LessEqualCompare:Qx,LessEqualDepth:vt,LessEqualStencilFunc:Xx,LessStencilFunc:Gx,Light:hs,LightProbe:Yp,Line:ls,Line3:sS,LineBasicMaterial:Wn,LineCurve:wh,LineCurve3:lp,LineDashedMaterial:Ip,LineLoop:Qf,LineSegments:Ni,LinearFilter:B,LinearInterpolant:Fh,LinearMipMapLinearFilter:Tt,LinearMipMapNearestFilter:Lt,LinearMipmapLinearFilter:Bt,LinearMipmapNearestFilter:Ct,LinearSRGBColorSpace:Fc,LinearToneMapping:ce,LinearTransfer:Oc,Loader:jn,LoaderUtils:Gh,LoadingManager:Bh,LoopOnce:Kd,LoopPingPong:jd,LoopRepeat:Qd,MOUSE:f,Material:Fn,MaterialLoader:yl,MathUtils:Lv,Matrix2:Kh,Matrix3:xi,Matrix4:ge,MaxEquation:mt,Mesh:ui,MeshBasicMaterial:Rs,MeshDepthMaterial:wp,MeshDistanceMaterial:Cp,MeshLambertMaterial:Ap,MeshMatcapMaterial:Rp,MeshNormalMaterial:Ep,MeshPhongMaterial:bp,MeshPhysicalMaterial:Sp,MeshStandardMaterial:Dh,MeshToonMaterial:Tp,MinEquation:et,MirroredRepeatWrapping:bt,MixOperation:O,MultiplyBlending:Q,MultiplyOperation:un,NearestFilter:Pt,NearestMipMapLinearFilter:me,NearestMipMapNearestFilter:Jt,NearestMipmapLinearFilter:Ut,NearestMipmapNearestFilter:oe,NeutralToneMapping:nn,NeverCompare:$x,NeverDepth:Qe,NeverStencilFunc:Hx,NoBlending:lt,NoColorSpace:Nc,NoToneMapping:pe,NormalAnimationBlendMode:oo,NormalBlending:tt,NotEqualCompare:tv,NotEqualDepth:Ce,NotEqualStencilFunc:Yx,NumberKeyframeTrack:Aa,Object3D:De,ObjectLoader:SM,ObjectSpaceNormalMap:Ux,OctahedronGeometry:ba,OneFactor:I,OneMinusConstantAlphaFactor:en,OneMinusConstantColorFactor:_e,OneMinusDstAlphaFactor:_t,OneMinusDstColorFactor:dt,OneMinusSrcAlphaFactor:St,OneMinusSrcColorFactor:ct,OrthographicCamera:Hh,PCFShadowMap:J,PCFSoftShadowMap:W,Path:ol,PerspectiveCamera:ri,Plane:Ls,PlaneGeometry:fl,PlaneHelper:gS,PointLight:Hp,PointLightHelper:oS,Points:tp,PointsMaterial:vh,PolarGridHelper:uS,PolyhedronGeometry:cs,PositionalAudio:PM,PropertyBinding:Ue,PropertyMixer:im,QuadraticBezierCurve:Ch,QuadraticBezierCurve3:Rh,Quaternion:Zn,QuaternionKeyframeTrack:wa,QuaternionLinearInterpolant:Np,RAD2DEG:or,RED_GREEN_RGTC2_Format:$d,RED_RGTC1_Format:rr,REVISION:o,RGBADepthPacking:Px,RGBAFormat:Bi,RGBAIntegerFormat:b,RGBA_ASTC_10x10_Format:ts,RGBA_ASTC_10x5_Format:Pn,RGBA_ASTC_10x6_Format:zi,RGBA_ASTC_10x8_Format:Ln,RGBA_ASTC_12x10_Format:Ze,RGBA_ASTC_12x12_Format:kn,RGBA_ASTC_4x4_Format:Te,RGBA_ASTC_5x4_Format:Oe,RGBA_ASTC_5x5_Format:$e,RGBA_ASTC_6x5_Format:He,RGBA_ASTC_6x6_Format:ze,RGBA_ASTC_8x5_Format:ne,RGBA_ASTC_8x6_Format:Ye,RGBA_ASTC_8x8_Format:Ie,RGBA_BPTC_Format:Vn,RGBA_ETC2_EAC_Format:te,RGBA_PVRTC_2BPPV1_Format:zt,RGBA_PVRTC_4BPPV1_Format:Vt,RGBA_S3TC_DXT1_Format:nt,RGBA_S3TC_DXT3_Format:it,RGBA_S3TC_DXT5_Format:G,RGBDepthPacking:Lx,RGBFormat:Ms,RGBIntegerFormat:Dc,RGB_BPTC_SIGNED_Format:An,RGB_BPTC_UNSIGNED_Format:Cn,RGB_ETC1_Format:re,RGB_ETC2_Format:le,RGB_PVRTC_2BPPV1_Format:Nt,RGB_PVRTC_4BPPV1_Format:Et,RGB_S3TC_DXT1_Format:H,RGDepthPacking:Dx,RGFormat:io,RGIntegerFormat:so,RawShaderMaterial:Mp,Ray:pr,Raycaster:JM,RectAreaLight:Xp,RedFormat:Zr,RedIntegerFormat:$r,ReinhardToneMapping:Yt,RenderTarget:Xc,RenderTarget3D:XM,RepeatWrapping:Xt,ReplaceStencilOp:Fx,ReverseSubtractEquation:K,RingGeometry:pl,SIGNED_RED_GREEN_RGTC2_Format:Jd,SIGNED_RED_RGTC1_Format:Pi,SRGBColorSpace:ei,SRGBTransfer:lo,Scene:Cf,ShaderMaterial:wo,ShadowMaterial:yp,Shape:Fs,ShapeGeometry:ml,ShapePath:vS,ShapeUtils:Ti,ShortType:de,Skeleton:Bo,SkeletonHelper:aS,SkinnedMesh:kf,Source:es,Sphere:Rn,SphereGeometry:Ta,Spherical:jM,SphericalHarmonics3:qp,SplineCurve:Ih,SpotLight:kp,SpotLightHelper:rS,Sprite:Lf,SpriteMaterial:hh,SrcAlphaFactor:gt,SrcAlphaSaturateFactor:Kt,SrcColorFactor:X,StaticCopyUsage:lv,StaticDrawUsage:Qr,StaticReadUsage:rv,StereoCamera:AM,StreamCopyUsage:hv,StreamDrawUsage:sv,StreamReadUsage:ov,StringKeyframeTrack:ks,SubtractEquation:rt,SubtractiveBlending:v,TOUCH:h,TangentSpaceNormalMap:Ts,TetrahedronGeometry:gl,Texture:dn,TextureLoader:xM,TextureUtils:ES,Timer:KM,TimestampQuery:fv,TorusGeometry:_l,TorusKnotGeometry:xl,Triangle:Jn,TriangleFanDrawMode:Ix,TriangleStripDrawMode:Rx,TrianglesDrawMode:Cx,TubeGeometry:vl,UVMapping:Z,Uint16BufferAttribute:vf,Uint32BufferAttribute:yf,Uint8BufferAttribute:jv,Uint8ClampedBufferAttribute:ty,Uniform:$h,UniformsGroup:YM,UniformsUtils:ly,UnsignedByteType:pt,UnsignedInt101111Type:ys,UnsignedInt248Type:eo,UnsignedInt5999Type:qr,UnsignedIntType:Yn,UnsignedShort4444Type:Ii,UnsignedShort5551Type:ir,UnsignedShortType:Ve,VSMShadowMap:j,Vector2:At,Vector3:D,Vector4:Mn,VectorKeyframeTrack:Ca,VideoFrameTexture:wy,VideoTexture:np,WebGL3DRenderTarget:kv,WebGLArrayRenderTarget:zv,WebGLCoordinateSystem:_i,WebGLCubeRenderTarget:uy,WebGLRenderTarget:co,WebGPUCoordinateSystem:ar,WebXRController:fy,WireframeGeometry:_p,WrapAroundEnding:Kr,ZeroCurvatureEnding:Ss,ZeroFactor:L,ZeroSlopeEnding:bs,ZeroStencilOp:Nx,arrayNeedsUint32:sf,cloneUniforms:oa,createCanvasElement:Uv,createElementNS:ta,getByteLength:gm,getUnlitUniformColorSpace:oy,mergeUniforms:Tf,probeAsync:Nv,warnOnce:Hc}})();/**
 * @license
 * Copyright 2010-2025 Three.js Authors
 * SPDX-License-Identifier: MIT
 */const{Matrix3:be,Vector2:cn,Color:Ae,mergeUniforms:Tn,Vector3:Be,CubeUVReflectionMapping:hn,Mesh:_n,BoxGeometry:ti,ShaderMaterial:Xn,BackSide:Re,cloneUniforms:li,Euler:pi,Matrix4:qn,ColorManagement:se,SRGBTransfer:Pe,PlaneGeometry:mi,FrontSide:wi,getUnlitUniformColorSpace:Bn,IntType:Nr,HalfFloatType:Je,UnsignedByteType:ci,FloatType:xn,RGBAFormat:Ke,Plane:Rl,EquirectangularReflectionMapping:Ua,EquirectangularRefractionMapping:Na,WebGLCubeRenderTarget:eu,CubeReflectionMapping:Zs,CubeRefractionMapping:ds,OrthographicCamera:nu,PerspectiveCamera:Fr,NoToneMapping:Oi,MeshBasicMaterial:iu,NoBlending:ji,WebGLRenderTarget:fs,BufferGeometry:Il,BufferAttribute:Or,LinearSRGBColorSpace:Br,LinearFilter:ps,warnOnce:Pl,Uint32BufferAttribute:su,Uint16BufferAttribute:ru,arrayNeedsUint32:bm,Vector4:zn,DataArrayTexture:Ll,CubeTexture:au,Data3DTexture:ou,LessEqualCompare:Dl,DepthTexture:Ul,Texture:lu,GLSL3:Nl,PCFShadowMap:Fl,PCFSoftShadowMap:cu,VSMShadowMap:Ci,CustomToneMapping:hu,NeutralToneMapping:uu,AgXToneMapping:du,ACESFilmicToneMapping:fu,CineonToneMapping:pu,ReinhardToneMapping:mu,LinearToneMapping:gu,LinearTransfer:Ol,AddOperation:_u,MixOperation:xu,MultiplyOperation:vu,UniformsUtils:yu,DoubleSide:Ri,NormalBlending:zr,TangentSpaceNormalMap:Mu,ObjectSpaceNormalMap:Su,Layers:bu,Frustum:Bl,MeshDepthMaterial:Tu,RGBADepthPacking:Eu,MeshDistanceMaterial:Au,NearestFilter:$s,LessEqualDepth:kr,ReverseSubtractEquation:wu,SubtractEquation:Cu,AddEquation:Js,OneMinusConstantAlphaFactor:Ru,ConstantAlphaFactor:Iu,OneMinusConstantColorFactor:Pu,ConstantColorFactor:Lu,OneMinusDstAlphaFactor:Du,OneMinusDstColorFactor:Uu,OneMinusSrcAlphaFactor:Nu,OneMinusSrcColorFactor:Fu,DstAlphaFactor:Ou,DstColorFactor:Bu,SrcAlphaSaturateFactor:zu,SrcAlphaFactor:ku,SrcColorFactor:Vu,OneFactor:Hu,ZeroFactor:Gu,NotEqualDepth:Fa,GreaterDepth:Oa,GreaterEqualDepth:Ba,EqualDepth:za,LessDepth:ka,AlwaysDepth:Va,NeverDepth:Ha,CullFaceNone:Wu,CullFaceBack:zl,CullFaceFront:Xu,CustomBlending:qu,MultiplyBlending:kl,SubtractiveBlending:Vl,AdditiveBlending:Hl,MinEquation:Yu,MaxEquation:Zu,MirroredRepeatWrapping:$u,ClampToEdgeWrapping:Ju,RepeatWrapping:Ku,LinearMipmapLinearFilter:Ks,LinearMipmapNearestFilter:Ga,NearestMipmapLinearFilter:Vr,NearestMipmapNearestFilter:Qu,NotEqualCompare:ju,GreaterCompare:td,GreaterEqualCompare:ed,EqualCompare:nd,LessCompare:id,AlwaysCompare:sd,NeverCompare:rd,NoColorSpace:ms,DepthStencilFormat:Hr,getByteLength:ad,DepthFormat:Wa,UnsignedIntType:Qs,UnsignedInt248Type:js,UnsignedShortType:Gr,createElementNS:Tm,UnsignedShort4444Type:Gl,UnsignedShort5551Type:Wl,UnsignedInt5999Type:od,UnsignedInt101111Type:ld,ByteType:cd,ShortType:hd,AlphaFormat:ud,RGBFormat:dd,RedFormat:fd,RedIntegerFormat:Xl,RGFormat:pd,RGIntegerFormat:ql,RGBAIntegerFormat:Yl,RGB_S3TC_DXT1_Format:Xa,RGBA_S3TC_DXT1_Format:qa,RGBA_S3TC_DXT3_Format:Ya,RGBA_S3TC_DXT5_Format:Za,RGB_PVRTC_4BPPV1_Format:Zl,RGB_PVRTC_2BPPV1_Format:$l,RGBA_PVRTC_4BPPV1_Format:Jl,RGBA_PVRTC_2BPPV1_Format:Kl,RGB_ETC1_Format:Ql,RGB_ETC2_Format:jl,RGBA_ETC2_EAC_Format:tc,RGBA_ASTC_4x4_Format:ec,RGBA_ASTC_5x4_Format:nc,RGBA_ASTC_5x5_Format:ic,RGBA_ASTC_6x5_Format:sc,RGBA_ASTC_6x6_Format:rc,RGBA_ASTC_8x5_Format:ac,RGBA_ASTC_8x6_Format:oc,RGBA_ASTC_8x8_Format:lc,RGBA_ASTC_10x5_Format:cc,RGBA_ASTC_10x6_Format:hc,RGBA_ASTC_10x8_Format:uc,RGBA_ASTC_10x10_Format:dc,RGBA_ASTC_12x10_Format:fc,RGBA_ASTC_12x12_Format:pc,RGBA_BPTC_Format:mc,RGB_BPTC_SIGNED_Format:gc,RGB_BPTC_UNSIGNED_Format:_c,RED_RGTC1_Format:xc,SIGNED_RED_RGTC1_Format:vc,RED_GREEN_RGTC2_Format:yc,SIGNED_RED_GREEN_RGTC2_Format:Mc,ExternalTexture:Sc,EventDispatcher:md,ArrayCamera:gd,WebXRController:$a,RAD2DEG:Em,createCanvasElement:_d,SRGBColorSpace:xd,REVISION:vd,WebGLCoordinateSystem:bc,probeAsync:Am}=Da;function yd(){let o=null,f=!1,h=null,x=null;function T(S,N){h(S,N),x=o.requestAnimationFrame(T)}return{start:function(){f!==!0&&h!==null&&(x=o.requestAnimationFrame(T),f=!0)},stop:function(){o.cancelAnimationFrame(x),f=!1},setAnimationLoop:function(S){h=S},setContext:function(S){o=S}}}function wm(o){const f=new WeakMap;function h(C,J){const W=C.array,j=C.usage,k=W.byteLength,V=o.createBuffer();o.bindBuffer(J,V),o.bufferData(J,W,j),C.onUploadCallback();let q;if(W instanceof Float32Array)q=o.FLOAT;else if(typeof Float16Array!="undefined"&&W instanceof Float16Array)q=o.HALF_FLOAT;else if(W instanceof Uint16Array)C.isFloat16BufferAttribute?q=o.HALF_FLOAT:q=o.UNSIGNED_SHORT;else if(W instanceof Int16Array)q=o.SHORT;else if(W instanceof Uint32Array)q=o.UNSIGNED_INT;else if(W instanceof Int32Array)q=o.INT;else if(W instanceof Int8Array)q=o.BYTE;else if(W instanceof Uint8Array)q=o.UNSIGNED_BYTE;else if(W instanceof Uint8ClampedArray)q=o.UNSIGNED_BYTE;else throw new Error("THREE.WebGLAttributes: Unsupported buffer data format: "+W);return{buffer:V,type:q,bytesPerElement:W.BYTES_PER_ELEMENT,version:C.version,size:k}}function x(C,J,W){const j=J.array,k=J.updateRanges;if(o.bindBuffer(W,C),k.length===0)o.bufferSubData(W,0,j);else{k.sort((q,lt)=>q.start-lt.start);let V=0;for(let q=1;q<k.length;q++){const lt=k[V],tt=k[q];tt.start<=lt.start+lt.count+1?lt.count=Math.max(lt.count,tt.start+tt.count-lt.start):(++V,k[V]=tt)}k.length=V+1;for(let q=0,lt=k.length;q<lt;q++){const tt=k[q];o.bufferSubData(W,tt.start*j.BYTES_PER_ELEMENT,j,tt.start,tt.count)}J.clearUpdateRanges()}J.onUploadCallback()}function T(C){return C.isInterleavedBufferAttribute&&(C=C.data),f.get(C)}function S(C){C.isInterleavedBufferAttribute&&(C=C.data);const J=f.get(C);J&&(o.deleteBuffer(J.buffer),f.delete(C))}function N(C,J){if(C.isInterleavedBufferAttribute&&(C=C.data),C.isGLBufferAttribute){const j=f.get(C);(!j||j.version<C.version)&&f.set(C,{buffer:C.buffer,type:C.type,bytesPerElement:C.elementSize,version:C.version});return}const W=f.get(C);if(W===void 0)f.set(C,h(C,J));else if(W.version<C.version){if(W.size!==C.array.byteLength)throw new Error("THREE.WebGLAttributes: The size of the buffer attribute's array buffer does not match the original size. Resizing buffer attributes is not supported.");x(W.buffer,C,J),W.version=C.version}}return{get:T,remove:S,update:N}}var Cm=`#ifdef USE_ALPHAHASH
	if ( diffuseColor.a < getAlphaHashThreshold( vPosition ) ) discard;
#endif`,Rm=`#ifdef USE_ALPHAHASH
	const float ALPHA_HASH_SCALE = 0.05;
	float hash2D( vec2 value ) {
		return fract( 1.0e4 * sin( 17.0 * value.x + 0.1 * value.y ) * ( 0.1 + abs( sin( 13.0 * value.y + value.x ) ) ) );
	}
	float hash3D( vec3 value ) {
		return hash2D( vec2( hash2D( value.xy ), value.z ) );
	}
	float getAlphaHashThreshold( vec3 position ) {
		float maxDeriv = max(
			length( dFdx( position.xyz ) ),
			length( dFdy( position.xyz ) )
		);
		float pixScale = 1.0 / ( ALPHA_HASH_SCALE * maxDeriv );
		vec2 pixScales = vec2(
			exp2( floor( log2( pixScale ) ) ),
			exp2( ceil( log2( pixScale ) ) )
		);
		vec2 alpha = vec2(
			hash3D( floor( pixScales.x * position.xyz ) ),
			hash3D( floor( pixScales.y * position.xyz ) )
		);
		float lerpFactor = fract( log2( pixScale ) );
		float x = ( 1.0 - lerpFactor ) * alpha.x + lerpFactor * alpha.y;
		float a = min( lerpFactor, 1.0 - lerpFactor );
		vec3 cases = vec3(
			x * x / ( 2.0 * a * ( 1.0 - a ) ),
			( x - 0.5 * a ) / ( 1.0 - a ),
			1.0 - ( ( 1.0 - x ) * ( 1.0 - x ) / ( 2.0 * a * ( 1.0 - a ) ) )
		);
		float threshold = ( x < ( 1.0 - a ) )
			? ( ( x < a ) ? cases.x : cases.y )
			: cases.z;
		return clamp( threshold , 1.0e-6, 1.0 );
	}
#endif`,Im=`#ifdef USE_ALPHAMAP
	diffuseColor.a *= texture2D( alphaMap, vAlphaMapUv ).g;
#endif`,Pm=`#ifdef USE_ALPHAMAP
	uniform sampler2D alphaMap;
#endif`,Lm=`#ifdef USE_ALPHATEST
	#ifdef ALPHA_TO_COVERAGE
	diffuseColor.a = smoothstep( alphaTest, alphaTest + fwidth( diffuseColor.a ), diffuseColor.a );
	if ( diffuseColor.a == 0.0 ) discard;
	#else
	if ( diffuseColor.a < alphaTest ) discard;
	#endif
#endif`,Dm=`#ifdef USE_ALPHATEST
	uniform float alphaTest;
#endif`,Um=`#ifdef USE_AOMAP
	float ambientOcclusion = ( texture2D( aoMap, vAoMapUv ).r - 1.0 ) * aoMapIntensity + 1.0;
	reflectedLight.indirectDiffuse *= ambientOcclusion;
	#if defined( USE_CLEARCOAT )
		clearcoatSpecularIndirect *= ambientOcclusion;
	#endif
	#if defined( USE_SHEEN )
		sheenSpecularIndirect *= ambientOcclusion;
	#endif
	#if defined( USE_ENVMAP ) && defined( STANDARD )
		float dotNV = saturate( dot( geometryNormal, geometryViewDir ) );
		reflectedLight.indirectSpecular *= computeSpecularOcclusion( dotNV, ambientOcclusion, material.roughness );
	#endif
#endif`,Nm=`#ifdef USE_AOMAP
	uniform sampler2D aoMap;
	uniform float aoMapIntensity;
#endif`,Fm=`#ifdef USE_BATCHING
	#if ! defined( GL_ANGLE_multi_draw )
	#define gl_DrawID _gl_DrawID
	uniform int _gl_DrawID;
	#endif
	uniform highp sampler2D batchingTexture;
	uniform highp usampler2D batchingIdTexture;
	mat4 getBatchingMatrix( const in float i ) {
		int size = textureSize( batchingTexture, 0 ).x;
		int j = int( i ) * 4;
		int x = j % size;
		int y = j / size;
		vec4 v1 = texelFetch( batchingTexture, ivec2( x, y ), 0 );
		vec4 v2 = texelFetch( batchingTexture, ivec2( x + 1, y ), 0 );
		vec4 v3 = texelFetch( batchingTexture, ivec2( x + 2, y ), 0 );
		vec4 v4 = texelFetch( batchingTexture, ivec2( x + 3, y ), 0 );
		return mat4( v1, v2, v3, v4 );
	}
	float getIndirectIndex( const in int i ) {
		int size = textureSize( batchingIdTexture, 0 ).x;
		int x = i % size;
		int y = i / size;
		return float( texelFetch( batchingIdTexture, ivec2( x, y ), 0 ).r );
	}
#endif
#ifdef USE_BATCHING_COLOR
	uniform sampler2D batchingColorTexture;
	vec3 getBatchingColor( const in float i ) {
		int size = textureSize( batchingColorTexture, 0 ).x;
		int j = int( i );
		int x = j % size;
		int y = j / size;
		return texelFetch( batchingColorTexture, ivec2( x, y ), 0 ).rgb;
	}
#endif`,Om=`#ifdef USE_BATCHING
	mat4 batchingMatrix = getBatchingMatrix( getIndirectIndex( gl_DrawID ) );
#endif`,Bm=`vec3 transformed = vec3( position );
#ifdef USE_ALPHAHASH
	vPosition = vec3( position );
#endif`,zm=`vec3 objectNormal = vec3( normal );
#ifdef USE_TANGENT
	vec3 objectTangent = vec3( tangent.xyz );
#endif`,km=`float G_BlinnPhong_Implicit( ) {
	return 0.25;
}
float D_BlinnPhong( const in float shininess, const in float dotNH ) {
	return RECIPROCAL_PI * ( shininess * 0.5 + 1.0 ) * pow( dotNH, shininess );
}
vec3 BRDF_BlinnPhong( const in vec3 lightDir, const in vec3 viewDir, const in vec3 normal, const in vec3 specularColor, const in float shininess ) {
	vec3 halfDir = normalize( lightDir + viewDir );
	float dotNH = saturate( dot( normal, halfDir ) );
	float dotVH = saturate( dot( viewDir, halfDir ) );
	vec3 F = F_Schlick( specularColor, 1.0, dotVH );
	float G = G_BlinnPhong_Implicit( );
	float D = D_BlinnPhong( shininess, dotNH );
	return F * ( G * D );
} // validated`,Vm=`#ifdef USE_IRIDESCENCE
	const mat3 XYZ_TO_REC709 = mat3(
		 3.2404542, -0.9692660,  0.0556434,
		-1.5371385,  1.8760108, -0.2040259,
		-0.4985314,  0.0415560,  1.0572252
	);
	vec3 Fresnel0ToIor( vec3 fresnel0 ) {
		vec3 sqrtF0 = sqrt( fresnel0 );
		return ( vec3( 1.0 ) + sqrtF0 ) / ( vec3( 1.0 ) - sqrtF0 );
	}
	vec3 IorToFresnel0( vec3 transmittedIor, float incidentIor ) {
		return pow2( ( transmittedIor - vec3( incidentIor ) ) / ( transmittedIor + vec3( incidentIor ) ) );
	}
	float IorToFresnel0( float transmittedIor, float incidentIor ) {
		return pow2( ( transmittedIor - incidentIor ) / ( transmittedIor + incidentIor ));
	}
	vec3 evalSensitivity( float OPD, vec3 shift ) {
		float phase = 2.0 * PI * OPD * 1.0e-9;
		vec3 val = vec3( 5.4856e-13, 4.4201e-13, 5.2481e-13 );
		vec3 pos = vec3( 1.6810e+06, 1.7953e+06, 2.2084e+06 );
		vec3 var = vec3( 4.3278e+09, 9.3046e+09, 6.6121e+09 );
		vec3 xyz = val * sqrt( 2.0 * PI * var ) * cos( pos * phase + shift ) * exp( - pow2( phase ) * var );
		xyz.x += 9.7470e-14 * sqrt( 2.0 * PI * 4.5282e+09 ) * cos( 2.2399e+06 * phase + shift[ 0 ] ) * exp( - 4.5282e+09 * pow2( phase ) );
		xyz /= 1.0685e-7;
		vec3 rgb = XYZ_TO_REC709 * xyz;
		return rgb;
	}
	vec3 evalIridescence( float outsideIOR, float eta2, float cosTheta1, float thinFilmThickness, vec3 baseF0 ) {
		vec3 I;
		float iridescenceIOR = mix( outsideIOR, eta2, smoothstep( 0.0, 0.03, thinFilmThickness ) );
		float sinTheta2Sq = pow2( outsideIOR / iridescenceIOR ) * ( 1.0 - pow2( cosTheta1 ) );
		float cosTheta2Sq = 1.0 - sinTheta2Sq;
		if ( cosTheta2Sq < 0.0 ) {
			return vec3( 1.0 );
		}
		float cosTheta2 = sqrt( cosTheta2Sq );
		float R0 = IorToFresnel0( iridescenceIOR, outsideIOR );
		float R12 = F_Schlick( R0, 1.0, cosTheta1 );
		float T121 = 1.0 - R12;
		float phi12 = 0.0;
		if ( iridescenceIOR < outsideIOR ) phi12 = PI;
		float phi21 = PI - phi12;
		vec3 baseIOR = Fresnel0ToIor( clamp( baseF0, 0.0, 0.9999 ) );		vec3 R1 = IorToFresnel0( baseIOR, iridescenceIOR );
		vec3 R23 = F_Schlick( R1, 1.0, cosTheta2 );
		vec3 phi23 = vec3( 0.0 );
		if ( baseIOR[ 0 ] < iridescenceIOR ) phi23[ 0 ] = PI;
		if ( baseIOR[ 1 ] < iridescenceIOR ) phi23[ 1 ] = PI;
		if ( baseIOR[ 2 ] < iridescenceIOR ) phi23[ 2 ] = PI;
		float OPD = 2.0 * iridescenceIOR * thinFilmThickness * cosTheta2;
		vec3 phi = vec3( phi21 ) + phi23;
		vec3 R123 = clamp( R12 * R23, 1e-5, 0.9999 );
		vec3 r123 = sqrt( R123 );
		vec3 Rs = pow2( T121 ) * R23 / ( vec3( 1.0 ) - R123 );
		vec3 C0 = R12 + Rs;
		I = C0;
		vec3 Cm = Rs - T121;
		for ( int m = 1; m <= 2; ++ m ) {
			Cm *= r123;
			vec3 Sm = 2.0 * evalSensitivity( float( m ) * OPD, float( m ) * phi );
			I += Cm * Sm;
		}
		return max( I, vec3( 0.0 ) );
	}
#endif`,Hm=`#ifdef USE_BUMPMAP
	uniform sampler2D bumpMap;
	uniform float bumpScale;
	vec2 dHdxy_fwd() {
		vec2 dSTdx = dFdx( vBumpMapUv );
		vec2 dSTdy = dFdy( vBumpMapUv );
		float Hll = bumpScale * texture2D( bumpMap, vBumpMapUv ).x;
		float dBx = bumpScale * texture2D( bumpMap, vBumpMapUv + dSTdx ).x - Hll;
		float dBy = bumpScale * texture2D( bumpMap, vBumpMapUv + dSTdy ).x - Hll;
		return vec2( dBx, dBy );
	}
	vec3 perturbNormalArb( vec3 surf_pos, vec3 surf_norm, vec2 dHdxy, float faceDirection ) {
		vec3 vSigmaX = normalize( dFdx( surf_pos.xyz ) );
		vec3 vSigmaY = normalize( dFdy( surf_pos.xyz ) );
		vec3 vN = surf_norm;
		vec3 R1 = cross( vSigmaY, vN );
		vec3 R2 = cross( vN, vSigmaX );
		float fDet = dot( vSigmaX, R1 ) * faceDirection;
		vec3 vGrad = sign( fDet ) * ( dHdxy.x * R1 + dHdxy.y * R2 );
		return normalize( abs( fDet ) * surf_norm - vGrad );
	}
#endif`,Gm=`#if NUM_CLIPPING_PLANES > 0
	vec4 plane;
	#ifdef ALPHA_TO_COVERAGE
		float distanceToPlane, distanceGradient;
		float clipOpacity = 1.0;
		#pragma unroll_loop_start
		for ( int i = 0; i < UNION_CLIPPING_PLANES; i ++ ) {
			plane = clippingPlanes[ i ];
			distanceToPlane = - dot( vClipPosition, plane.xyz ) + plane.w;
			distanceGradient = fwidth( distanceToPlane ) / 2.0;
			clipOpacity *= smoothstep( - distanceGradient, distanceGradient, distanceToPlane );
			if ( clipOpacity == 0.0 ) discard;
		}
		#pragma unroll_loop_end
		#if UNION_CLIPPING_PLANES < NUM_CLIPPING_PLANES
			float unionClipOpacity = 1.0;
			#pragma unroll_loop_start
			for ( int i = UNION_CLIPPING_PLANES; i < NUM_CLIPPING_PLANES; i ++ ) {
				plane = clippingPlanes[ i ];
				distanceToPlane = - dot( vClipPosition, plane.xyz ) + plane.w;
				distanceGradient = fwidth( distanceToPlane ) / 2.0;
				unionClipOpacity *= 1.0 - smoothstep( - distanceGradient, distanceGradient, distanceToPlane );
			}
			#pragma unroll_loop_end
			clipOpacity *= 1.0 - unionClipOpacity;
		#endif
		diffuseColor.a *= clipOpacity;
		if ( diffuseColor.a == 0.0 ) discard;
	#else
		#pragma unroll_loop_start
		for ( int i = 0; i < UNION_CLIPPING_PLANES; i ++ ) {
			plane = clippingPlanes[ i ];
			if ( dot( vClipPosition, plane.xyz ) > plane.w ) discard;
		}
		#pragma unroll_loop_end
		#if UNION_CLIPPING_PLANES < NUM_CLIPPING_PLANES
			bool clipped = true;
			#pragma unroll_loop_start
			for ( int i = UNION_CLIPPING_PLANES; i < NUM_CLIPPING_PLANES; i ++ ) {
				plane = clippingPlanes[ i ];
				clipped = ( dot( vClipPosition, plane.xyz ) > plane.w ) && clipped;
			}
			#pragma unroll_loop_end
			if ( clipped ) discard;
		#endif
	#endif
#endif`,Wm=`#if NUM_CLIPPING_PLANES > 0
	varying vec3 vClipPosition;
	uniform vec4 clippingPlanes[ NUM_CLIPPING_PLANES ];
#endif`,Xm=`#if NUM_CLIPPING_PLANES > 0
	varying vec3 vClipPosition;
#endif`,qm=`#if NUM_CLIPPING_PLANES > 0
	vClipPosition = - mvPosition.xyz;
#endif`,Ym=`#if defined( USE_COLOR_ALPHA )
	diffuseColor *= vColor;
#elif defined( USE_COLOR )
	diffuseColor.rgb *= vColor;
#endif`,Zm=`#if defined( USE_COLOR_ALPHA )
	varying vec4 vColor;
#elif defined( USE_COLOR )
	varying vec3 vColor;
#endif`,$m=`#if defined( USE_COLOR_ALPHA )
	varying vec4 vColor;
#elif defined( USE_COLOR ) || defined( USE_INSTANCING_COLOR ) || defined( USE_BATCHING_COLOR )
	varying vec3 vColor;
#endif`,Jm=`#if defined( USE_COLOR_ALPHA )
	vColor = vec4( 1.0 );
#elif defined( USE_COLOR ) || defined( USE_INSTANCING_COLOR ) || defined( USE_BATCHING_COLOR )
	vColor = vec3( 1.0 );
#endif
#ifdef USE_COLOR
	vColor *= color;
#endif
#ifdef USE_INSTANCING_COLOR
	vColor.xyz *= instanceColor.xyz;
#endif
#ifdef USE_BATCHING_COLOR
	vec3 batchingColor = getBatchingColor( getIndirectIndex( gl_DrawID ) );
	vColor.xyz *= batchingColor.xyz;
#endif`,Km=`#define PI 3.141592653589793
#define PI2 6.283185307179586
#define PI_HALF 1.5707963267948966
#define RECIPROCAL_PI 0.3183098861837907
#define RECIPROCAL_PI2 0.15915494309189535
#define EPSILON 1e-6
#ifndef saturate
#define saturate( a ) clamp( a, 0.0, 1.0 )
#endif
#define whiteComplement( a ) ( 1.0 - saturate( a ) )
float pow2( const in float x ) { return x*x; }
vec3 pow2( const in vec3 x ) { return x*x; }
float pow3( const in float x ) { return x*x*x; }
float pow4( const in float x ) { float x2 = x*x; return x2*x2; }
float max3( const in vec3 v ) { return max( max( v.x, v.y ), v.z ); }
float average( const in vec3 v ) { return dot( v, vec3( 0.3333333 ) ); }
highp float rand( const in vec2 uv ) {
	const highp float a = 12.9898, b = 78.233, c = 43758.5453;
	highp float dt = dot( uv.xy, vec2( a,b ) ), sn = mod( dt, PI );
	return fract( sin( sn ) * c );
}
#ifdef HIGH_PRECISION
	float precisionSafeLength( vec3 v ) { return length( v ); }
#else
	float precisionSafeLength( vec3 v ) {
		float maxComponent = max3( abs( v ) );
		return length( v / maxComponent ) * maxComponent;
	}
#endif
struct IncidentLight {
	vec3 color;
	vec3 direction;
	bool visible;
};
struct ReflectedLight {
	vec3 directDiffuse;
	vec3 directSpecular;
	vec3 indirectDiffuse;
	vec3 indirectSpecular;
};
#ifdef USE_ALPHAHASH
	varying vec3 vPosition;
#endif
vec3 transformDirection( in vec3 dir, in mat4 matrix ) {
	return normalize( ( matrix * vec4( dir, 0.0 ) ).xyz );
}
vec3 inverseTransformDirection( in vec3 dir, in mat4 matrix ) {
	return normalize( ( vec4( dir, 0.0 ) * matrix ).xyz );
}
mat3 transposeMat3( const in mat3 m ) {
	mat3 tmp;
	tmp[ 0 ] = vec3( m[ 0 ].x, m[ 1 ].x, m[ 2 ].x );
	tmp[ 1 ] = vec3( m[ 0 ].y, m[ 1 ].y, m[ 2 ].y );
	tmp[ 2 ] = vec3( m[ 0 ].z, m[ 1 ].z, m[ 2 ].z );
	return tmp;
}
bool isPerspectiveMatrix( mat4 m ) {
	return m[ 2 ][ 3 ] == - 1.0;
}
vec2 equirectUv( in vec3 dir ) {
	float u = atan( dir.z, dir.x ) * RECIPROCAL_PI2 + 0.5;
	float v = asin( clamp( dir.y, - 1.0, 1.0 ) ) * RECIPROCAL_PI + 0.5;
	return vec2( u, v );
}
vec3 BRDF_Lambert( const in vec3 diffuseColor ) {
	return RECIPROCAL_PI * diffuseColor;
}
vec3 F_Schlick( const in vec3 f0, const in float f90, const in float dotVH ) {
	float fresnel = exp2( ( - 5.55473 * dotVH - 6.98316 ) * dotVH );
	return f0 * ( 1.0 - fresnel ) + ( f90 * fresnel );
}
float F_Schlick( const in float f0, const in float f90, const in float dotVH ) {
	float fresnel = exp2( ( - 5.55473 * dotVH - 6.98316 ) * dotVH );
	return f0 * ( 1.0 - fresnel ) + ( f90 * fresnel );
} // validated`,Qm=`#ifdef ENVMAP_TYPE_CUBE_UV
	#define cubeUV_minMipLevel 4.0
	#define cubeUV_minTileSize 16.0
	float getFace( vec3 direction ) {
		vec3 absDirection = abs( direction );
		float face = - 1.0;
		if ( absDirection.x > absDirection.z ) {
			if ( absDirection.x > absDirection.y )
				face = direction.x > 0.0 ? 0.0 : 3.0;
			else
				face = direction.y > 0.0 ? 1.0 : 4.0;
		} else {
			if ( absDirection.z > absDirection.y )
				face = direction.z > 0.0 ? 2.0 : 5.0;
			else
				face = direction.y > 0.0 ? 1.0 : 4.0;
		}
		return face;
	}
	vec2 getUV( vec3 direction, float face ) {
		vec2 uv;
		if ( face == 0.0 ) {
			uv = vec2( direction.z, direction.y ) / abs( direction.x );
		} else if ( face == 1.0 ) {
			uv = vec2( - direction.x, - direction.z ) / abs( direction.y );
		} else if ( face == 2.0 ) {
			uv = vec2( - direction.x, direction.y ) / abs( direction.z );
		} else if ( face == 3.0 ) {
			uv = vec2( - direction.z, direction.y ) / abs( direction.x );
		} else if ( face == 4.0 ) {
			uv = vec2( - direction.x, direction.z ) / abs( direction.y );
		} else {
			uv = vec2( direction.x, direction.y ) / abs( direction.z );
		}
		return 0.5 * ( uv + 1.0 );
	}
	vec3 bilinearCubeUV( sampler2D envMap, vec3 direction, float mipInt ) {
		float face = getFace( direction );
		float filterInt = max( cubeUV_minMipLevel - mipInt, 0.0 );
		mipInt = max( mipInt, cubeUV_minMipLevel );
		float faceSize = exp2( mipInt );
		highp vec2 uv = getUV( direction, face ) * ( faceSize - 2.0 ) + 1.0;
		if ( face > 2.0 ) {
			uv.y += faceSize;
			face -= 3.0;
		}
		uv.x += face * faceSize;
		uv.x += filterInt * 3.0 * cubeUV_minTileSize;
		uv.y += 4.0 * ( exp2( CUBEUV_MAX_MIP ) - faceSize );
		uv.x *= CUBEUV_TEXEL_WIDTH;
		uv.y *= CUBEUV_TEXEL_HEIGHT;
		#ifdef texture2DGradEXT
			return texture2DGradEXT( envMap, uv, vec2( 0.0 ), vec2( 0.0 ) ).rgb;
		#else
			return texture2D( envMap, uv ).rgb;
		#endif
	}
	#define cubeUV_r0 1.0
	#define cubeUV_m0 - 2.0
	#define cubeUV_r1 0.8
	#define cubeUV_m1 - 1.0
	#define cubeUV_r4 0.4
	#define cubeUV_m4 2.0
	#define cubeUV_r5 0.305
	#define cubeUV_m5 3.0
	#define cubeUV_r6 0.21
	#define cubeUV_m6 4.0
	float roughnessToMip( float roughness ) {
		float mip = 0.0;
		if ( roughness >= cubeUV_r1 ) {
			mip = ( cubeUV_r0 - roughness ) * ( cubeUV_m1 - cubeUV_m0 ) / ( cubeUV_r0 - cubeUV_r1 ) + cubeUV_m0;
		} else if ( roughness >= cubeUV_r4 ) {
			mip = ( cubeUV_r1 - roughness ) * ( cubeUV_m4 - cubeUV_m1 ) / ( cubeUV_r1 - cubeUV_r4 ) + cubeUV_m1;
		} else if ( roughness >= cubeUV_r5 ) {
			mip = ( cubeUV_r4 - roughness ) * ( cubeUV_m5 - cubeUV_m4 ) / ( cubeUV_r4 - cubeUV_r5 ) + cubeUV_m4;
		} else if ( roughness >= cubeUV_r6 ) {
			mip = ( cubeUV_r5 - roughness ) * ( cubeUV_m6 - cubeUV_m5 ) / ( cubeUV_r5 - cubeUV_r6 ) + cubeUV_m5;
		} else {
			mip = - 2.0 * log2( 1.16 * roughness );		}
		return mip;
	}
	vec4 textureCubeUV( sampler2D envMap, vec3 sampleDir, float roughness ) {
		float mip = clamp( roughnessToMip( roughness ), cubeUV_m0, CUBEUV_MAX_MIP );
		float mipF = fract( mip );
		float mipInt = floor( mip );
		vec3 color0 = bilinearCubeUV( envMap, sampleDir, mipInt );
		if ( mipF == 0.0 ) {
			return vec4( color0, 1.0 );
		} else {
			vec3 color1 = bilinearCubeUV( envMap, sampleDir, mipInt + 1.0 );
			return vec4( mix( color0, color1, mipF ), 1.0 );
		}
	}
#endif`,jm=`vec3 transformedNormal = objectNormal;
#ifdef USE_TANGENT
	vec3 transformedTangent = objectTangent;
#endif
#ifdef USE_BATCHING
	mat3 bm = mat3( batchingMatrix );
	transformedNormal /= vec3( dot( bm[ 0 ], bm[ 0 ] ), dot( bm[ 1 ], bm[ 1 ] ), dot( bm[ 2 ], bm[ 2 ] ) );
	transformedNormal = bm * transformedNormal;
	#ifdef USE_TANGENT
		transformedTangent = bm * transformedTangent;
	#endif
#endif
#ifdef USE_INSTANCING
	mat3 im = mat3( instanceMatrix );
	transformedNormal /= vec3( dot( im[ 0 ], im[ 0 ] ), dot( im[ 1 ], im[ 1 ] ), dot( im[ 2 ], im[ 2 ] ) );
	transformedNormal = im * transformedNormal;
	#ifdef USE_TANGENT
		transformedTangent = im * transformedTangent;
	#endif
#endif
transformedNormal = normalMatrix * transformedNormal;
#ifdef FLIP_SIDED
	transformedNormal = - transformedNormal;
#endif
#ifdef USE_TANGENT
	transformedTangent = ( modelViewMatrix * vec4( transformedTangent, 0.0 ) ).xyz;
	#ifdef FLIP_SIDED
		transformedTangent = - transformedTangent;
	#endif
#endif`,tg=`#ifdef USE_DISPLACEMENTMAP
	uniform sampler2D displacementMap;
	uniform float displacementScale;
	uniform float displacementBias;
#endif`,eg=`#ifdef USE_DISPLACEMENTMAP
	transformed += normalize( objectNormal ) * ( texture2D( displacementMap, vDisplacementMapUv ).x * displacementScale + displacementBias );
#endif`,ng=`#ifdef USE_EMISSIVEMAP
	vec4 emissiveColor = texture2D( emissiveMap, vEmissiveMapUv );
	#ifdef DECODE_VIDEO_TEXTURE_EMISSIVE
		emissiveColor = sRGBTransferEOTF( emissiveColor );
	#endif
	totalEmissiveRadiance *= emissiveColor.rgb;
#endif`,ig=`#ifdef USE_EMISSIVEMAP
	uniform sampler2D emissiveMap;
#endif`,sg="gl_FragColor = linearToOutputTexel( gl_FragColor );",rg=`vec4 LinearTransferOETF( in vec4 value ) {
	return value;
}
vec4 sRGBTransferEOTF( in vec4 value ) {
	return vec4( mix( pow( value.rgb * 0.9478672986 + vec3( 0.0521327014 ), vec3( 2.4 ) ), value.rgb * 0.0773993808, vec3( lessThanEqual( value.rgb, vec3( 0.04045 ) ) ) ), value.a );
}
vec4 sRGBTransferOETF( in vec4 value ) {
	return vec4( mix( pow( value.rgb, vec3( 0.41666 ) ) * 1.055 - vec3( 0.055 ), value.rgb * 12.92, vec3( lessThanEqual( value.rgb, vec3( 0.0031308 ) ) ) ), value.a );
}`,ag=`#ifdef USE_ENVMAP
	#ifdef ENV_WORLDPOS
		vec3 cameraToFrag;
		if ( isOrthographic ) {
			cameraToFrag = normalize( vec3( - viewMatrix[ 0 ][ 2 ], - viewMatrix[ 1 ][ 2 ], - viewMatrix[ 2 ][ 2 ] ) );
		} else {
			cameraToFrag = normalize( vWorldPosition - cameraPosition );
		}
		vec3 worldNormal = inverseTransformDirection( normal, viewMatrix );
		#ifdef ENVMAP_MODE_REFLECTION
			vec3 reflectVec = reflect( cameraToFrag, worldNormal );
		#else
			vec3 reflectVec = refract( cameraToFrag, worldNormal, refractionRatio );
		#endif
	#else
		vec3 reflectVec = vReflect;
	#endif
	#ifdef ENVMAP_TYPE_CUBE
		vec4 envColor = textureCube( envMap, envMapRotation * vec3( flipEnvMap * reflectVec.x, reflectVec.yz ) );
	#else
		vec4 envColor = vec4( 0.0 );
	#endif
	#ifdef ENVMAP_BLENDING_MULTIPLY
		outgoingLight = mix( outgoingLight, outgoingLight * envColor.xyz, specularStrength * reflectivity );
	#elif defined( ENVMAP_BLENDING_MIX )
		outgoingLight = mix( outgoingLight, envColor.xyz, specularStrength * reflectivity );
	#elif defined( ENVMAP_BLENDING_ADD )
		outgoingLight += envColor.xyz * specularStrength * reflectivity;
	#endif
#endif`,og=`#ifdef USE_ENVMAP
	uniform float envMapIntensity;
	uniform float flipEnvMap;
	uniform mat3 envMapRotation;
	#ifdef ENVMAP_TYPE_CUBE
		uniform samplerCube envMap;
	#else
		uniform sampler2D envMap;
	#endif

#endif`,lg=`#ifdef USE_ENVMAP
	uniform float reflectivity;
	#if defined( USE_BUMPMAP ) || defined( USE_NORMALMAP ) || defined( PHONG ) || defined( LAMBERT )
		#define ENV_WORLDPOS
	#endif
	#ifdef ENV_WORLDPOS
		varying vec3 vWorldPosition;
		uniform float refractionRatio;
	#else
		varying vec3 vReflect;
	#endif
#endif`,cg=`#ifdef USE_ENVMAP
	#if defined( USE_BUMPMAP ) || defined( USE_NORMALMAP ) || defined( PHONG ) || defined( LAMBERT )
		#define ENV_WORLDPOS
	#endif
	#ifdef ENV_WORLDPOS

		varying vec3 vWorldPosition;
	#else
		varying vec3 vReflect;
		uniform float refractionRatio;
	#endif
#endif`,hg=`#ifdef USE_ENVMAP
	#ifdef ENV_WORLDPOS
		vWorldPosition = worldPosition.xyz;
	#else
		vec3 cameraToVertex;
		if ( isOrthographic ) {
			cameraToVertex = normalize( vec3( - viewMatrix[ 0 ][ 2 ], - viewMatrix[ 1 ][ 2 ], - viewMatrix[ 2 ][ 2 ] ) );
		} else {
			cameraToVertex = normalize( worldPosition.xyz - cameraPosition );
		}
		vec3 worldNormal = inverseTransformDirection( transformedNormal, viewMatrix );
		#ifdef ENVMAP_MODE_REFLECTION
			vReflect = reflect( cameraToVertex, worldNormal );
		#else
			vReflect = refract( cameraToVertex, worldNormal, refractionRatio );
		#endif
	#endif
#endif`,ug=`#ifdef USE_FOG
	vFogDepth = - mvPosition.z;
#endif`,dg=`#ifdef USE_FOG
	varying float vFogDepth;
#endif`,fg=`#ifdef USE_FOG
	#ifdef FOG_EXP2
		float fogFactor = 1.0 - exp( - fogDensity * fogDensity * vFogDepth * vFogDepth );
	#else
		float fogFactor = smoothstep( fogNear, fogFar, vFogDepth );
	#endif
	gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, fogFactor );
#endif`,pg=`#ifdef USE_FOG
	uniform vec3 fogColor;
	varying float vFogDepth;
	#ifdef FOG_EXP2
		uniform float fogDensity;
	#else
		uniform float fogNear;
		uniform float fogFar;
	#endif
#endif`,mg=`#ifdef USE_GRADIENTMAP
	uniform sampler2D gradientMap;
#endif
vec3 getGradientIrradiance( vec3 normal, vec3 lightDirection ) {
	float dotNL = dot( normal, lightDirection );
	vec2 coord = vec2( dotNL * 0.5 + 0.5, 0.0 );
	#ifdef USE_GRADIENTMAP
		return vec3( texture2D( gradientMap, coord ).r );
	#else
		vec2 fw = fwidth( coord ) * 0.5;
		return mix( vec3( 0.7 ), vec3( 1.0 ), smoothstep( 0.7 - fw.x, 0.7 + fw.x, coord.x ) );
	#endif
}`,gg=`#ifdef USE_LIGHTMAP
	uniform sampler2D lightMap;
	uniform float lightMapIntensity;
#endif`,_g=`LambertMaterial material;
material.diffuseColor = diffuseColor.rgb;
material.specularStrength = specularStrength;`,xg=`varying vec3 vViewPosition;
struct LambertMaterial {
	vec3 diffuseColor;
	float specularStrength;
};
void RE_Direct_Lambert( const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in LambertMaterial material, inout ReflectedLight reflectedLight ) {
	float dotNL = saturate( dot( geometryNormal, directLight.direction ) );
	vec3 irradiance = dotNL * directLight.color;
	reflectedLight.directDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );
}
void RE_IndirectDiffuse_Lambert( const in vec3 irradiance, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in LambertMaterial material, inout ReflectedLight reflectedLight ) {
	reflectedLight.indirectDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );
}
#define RE_Direct				RE_Direct_Lambert
#define RE_IndirectDiffuse		RE_IndirectDiffuse_Lambert`,vg=`uniform bool receiveShadow;
uniform vec3 ambientLightColor;
#if defined( USE_LIGHT_PROBES )
	uniform vec3 lightProbe[ 9 ];
#endif
vec3 shGetIrradianceAt( in vec3 normal, in vec3 shCoefficients[ 9 ] ) {
	float x = normal.x, y = normal.y, z = normal.z;
	vec3 result = shCoefficients[ 0 ] * 0.886227;
	result += shCoefficients[ 1 ] * 2.0 * 0.511664 * y;
	result += shCoefficients[ 2 ] * 2.0 * 0.511664 * z;
	result += shCoefficients[ 3 ] * 2.0 * 0.511664 * x;
	result += shCoefficients[ 4 ] * 2.0 * 0.429043 * x * y;
	result += shCoefficients[ 5 ] * 2.0 * 0.429043 * y * z;
	result += shCoefficients[ 6 ] * ( 0.743125 * z * z - 0.247708 );
	result += shCoefficients[ 7 ] * 2.0 * 0.429043 * x * z;
	result += shCoefficients[ 8 ] * 0.429043 * ( x * x - y * y );
	return result;
}
vec3 getLightProbeIrradiance( const in vec3 lightProbe[ 9 ], const in vec3 normal ) {
	vec3 worldNormal = inverseTransformDirection( normal, viewMatrix );
	vec3 irradiance = shGetIrradianceAt( worldNormal, lightProbe );
	return irradiance;
}
vec3 getAmbientLightIrradiance( const in vec3 ambientLightColor ) {
	vec3 irradiance = ambientLightColor;
	return irradiance;
}
float getDistanceAttenuation( const in float lightDistance, const in float cutoffDistance, const in float decayExponent ) {
	float distanceFalloff = 1.0 / max( pow( lightDistance, decayExponent ), 0.01 );
	if ( cutoffDistance > 0.0 ) {
		distanceFalloff *= pow2( saturate( 1.0 - pow4( lightDistance / cutoffDistance ) ) );
	}
	return distanceFalloff;
}
float getSpotAttenuation( const in float coneCosine, const in float penumbraCosine, const in float angleCosine ) {
	return smoothstep( coneCosine, penumbraCosine, angleCosine );
}
#if NUM_DIR_LIGHTS > 0
	struct DirectionalLight {
		vec3 direction;
		vec3 color;
	};
	uniform DirectionalLight directionalLights[ NUM_DIR_LIGHTS ];
	void getDirectionalLightInfo( const in DirectionalLight directionalLight, out IncidentLight light ) {
		light.color = directionalLight.color;
		light.direction = directionalLight.direction;
		light.visible = true;
	}
#endif
#if NUM_POINT_LIGHTS > 0
	struct PointLight {
		vec3 position;
		vec3 color;
		float distance;
		float decay;
	};
	uniform PointLight pointLights[ NUM_POINT_LIGHTS ];
	void getPointLightInfo( const in PointLight pointLight, const in vec3 geometryPosition, out IncidentLight light ) {
		vec3 lVector = pointLight.position - geometryPosition;
		light.direction = normalize( lVector );
		float lightDistance = length( lVector );
		light.color = pointLight.color;
		light.color *= getDistanceAttenuation( lightDistance, pointLight.distance, pointLight.decay );
		light.visible = ( light.color != vec3( 0.0 ) );
	}
#endif
#if NUM_SPOT_LIGHTS > 0
	struct SpotLight {
		vec3 position;
		vec3 direction;
		vec3 color;
		float distance;
		float decay;
		float coneCos;
		float penumbraCos;
	};
	uniform SpotLight spotLights[ NUM_SPOT_LIGHTS ];
	void getSpotLightInfo( const in SpotLight spotLight, const in vec3 geometryPosition, out IncidentLight light ) {
		vec3 lVector = spotLight.position - geometryPosition;
		light.direction = normalize( lVector );
		float angleCos = dot( light.direction, spotLight.direction );
		float spotAttenuation = getSpotAttenuation( spotLight.coneCos, spotLight.penumbraCos, angleCos );
		if ( spotAttenuation > 0.0 ) {
			float lightDistance = length( lVector );
			light.color = spotLight.color * spotAttenuation;
			light.color *= getDistanceAttenuation( lightDistance, spotLight.distance, spotLight.decay );
			light.visible = ( light.color != vec3( 0.0 ) );
		} else {
			light.color = vec3( 0.0 );
			light.visible = false;
		}
	}
#endif
#if NUM_RECT_AREA_LIGHTS > 0
	struct RectAreaLight {
		vec3 color;
		vec3 position;
		vec3 halfWidth;
		vec3 halfHeight;
	};
	uniform sampler2D ltc_1;	uniform sampler2D ltc_2;
	uniform RectAreaLight rectAreaLights[ NUM_RECT_AREA_LIGHTS ];
#endif
#if NUM_HEMI_LIGHTS > 0
	struct HemisphereLight {
		vec3 direction;
		vec3 skyColor;
		vec3 groundColor;
	};
	uniform HemisphereLight hemisphereLights[ NUM_HEMI_LIGHTS ];
	vec3 getHemisphereLightIrradiance( const in HemisphereLight hemiLight, const in vec3 normal ) {
		float dotNL = dot( normal, hemiLight.direction );
		float hemiDiffuseWeight = 0.5 * dotNL + 0.5;
		vec3 irradiance = mix( hemiLight.groundColor, hemiLight.skyColor, hemiDiffuseWeight );
		return irradiance;
	}
#endif`,yg=`#ifdef USE_ENVMAP
	vec3 getIBLIrradiance( const in vec3 normal ) {
		#ifdef ENVMAP_TYPE_CUBE_UV
			vec3 worldNormal = inverseTransformDirection( normal, viewMatrix );
			vec4 envMapColor = textureCubeUV( envMap, envMapRotation * worldNormal, 1.0 );
			return PI * envMapColor.rgb * envMapIntensity;
		#else
			return vec3( 0.0 );
		#endif
	}
	vec3 getIBLRadiance( const in vec3 viewDir, const in vec3 normal, const in float roughness ) {
		#ifdef ENVMAP_TYPE_CUBE_UV
			vec3 reflectVec = reflect( - viewDir, normal );
			reflectVec = normalize( mix( reflectVec, normal, roughness * roughness) );
			reflectVec = inverseTransformDirection( reflectVec, viewMatrix );
			vec4 envMapColor = textureCubeUV( envMap, envMapRotation * reflectVec, roughness );
			return envMapColor.rgb * envMapIntensity;
		#else
			return vec3( 0.0 );
		#endif
	}
	#ifdef USE_ANISOTROPY
		vec3 getIBLAnisotropyRadiance( const in vec3 viewDir, const in vec3 normal, const in float roughness, const in vec3 bitangent, const in float anisotropy ) {
			#ifdef ENVMAP_TYPE_CUBE_UV
				vec3 bentNormal = cross( bitangent, viewDir );
				bentNormal = normalize( cross( bentNormal, bitangent ) );
				bentNormal = normalize( mix( bentNormal, normal, pow2( pow2( 1.0 - anisotropy * ( 1.0 - roughness ) ) ) ) );
				return getIBLRadiance( viewDir, bentNormal, roughness );
			#else
				return vec3( 0.0 );
			#endif
		}
	#endif
#endif`,Mg=`ToonMaterial material;
material.diffuseColor = diffuseColor.rgb;`,Sg=`varying vec3 vViewPosition;
struct ToonMaterial {
	vec3 diffuseColor;
};
void RE_Direct_Toon( const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in ToonMaterial material, inout ReflectedLight reflectedLight ) {
	vec3 irradiance = getGradientIrradiance( geometryNormal, directLight.direction ) * directLight.color;
	reflectedLight.directDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );
}
void RE_IndirectDiffuse_Toon( const in vec3 irradiance, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in ToonMaterial material, inout ReflectedLight reflectedLight ) {
	reflectedLight.indirectDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );
}
#define RE_Direct				RE_Direct_Toon
#define RE_IndirectDiffuse		RE_IndirectDiffuse_Toon`,bg=`BlinnPhongMaterial material;
material.diffuseColor = diffuseColor.rgb;
material.specularColor = specular;
material.specularShininess = shininess;
material.specularStrength = specularStrength;`,Tg=`varying vec3 vViewPosition;
struct BlinnPhongMaterial {
	vec3 diffuseColor;
	vec3 specularColor;
	float specularShininess;
	float specularStrength;
};
void RE_Direct_BlinnPhong( const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in BlinnPhongMaterial material, inout ReflectedLight reflectedLight ) {
	float dotNL = saturate( dot( geometryNormal, directLight.direction ) );
	vec3 irradiance = dotNL * directLight.color;
	reflectedLight.directDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );
	reflectedLight.directSpecular += irradiance * BRDF_BlinnPhong( directLight.direction, geometryViewDir, geometryNormal, material.specularColor, material.specularShininess ) * material.specularStrength;
}
void RE_IndirectDiffuse_BlinnPhong( const in vec3 irradiance, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in BlinnPhongMaterial material, inout ReflectedLight reflectedLight ) {
	reflectedLight.indirectDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );
}
#define RE_Direct				RE_Direct_BlinnPhong
#define RE_IndirectDiffuse		RE_IndirectDiffuse_BlinnPhong`,Eg=`PhysicalMaterial material;
material.diffuseColor = diffuseColor.rgb * ( 1.0 - metalnessFactor );
vec3 dxy = max( abs( dFdx( nonPerturbedNormal ) ), abs( dFdy( nonPerturbedNormal ) ) );
float geometryRoughness = max( max( dxy.x, dxy.y ), dxy.z );
material.roughness = max( roughnessFactor, 0.0525 );material.roughness += geometryRoughness;
material.roughness = min( material.roughness, 1.0 );
#ifdef IOR
	material.ior = ior;
	#ifdef USE_SPECULAR
		float specularIntensityFactor = specularIntensity;
		vec3 specularColorFactor = specularColor;
		#ifdef USE_SPECULAR_COLORMAP
			specularColorFactor *= texture2D( specularColorMap, vSpecularColorMapUv ).rgb;
		#endif
		#ifdef USE_SPECULAR_INTENSITYMAP
			specularIntensityFactor *= texture2D( specularIntensityMap, vSpecularIntensityMapUv ).a;
		#endif
		material.specularF90 = mix( specularIntensityFactor, 1.0, metalnessFactor );
	#else
		float specularIntensityFactor = 1.0;
		vec3 specularColorFactor = vec3( 1.0 );
		material.specularF90 = 1.0;
	#endif
	material.specularColor = mix( min( pow2( ( material.ior - 1.0 ) / ( material.ior + 1.0 ) ) * specularColorFactor, vec3( 1.0 ) ) * specularIntensityFactor, diffuseColor.rgb, metalnessFactor );
#else
	material.specularColor = mix( vec3( 0.04 ), diffuseColor.rgb, metalnessFactor );
	material.specularF90 = 1.0;
#endif
#ifdef USE_CLEARCOAT
	material.clearcoat = clearcoat;
	material.clearcoatRoughness = clearcoatRoughness;
	material.clearcoatF0 = vec3( 0.04 );
	material.clearcoatF90 = 1.0;
	#ifdef USE_CLEARCOATMAP
		material.clearcoat *= texture2D( clearcoatMap, vClearcoatMapUv ).x;
	#endif
	#ifdef USE_CLEARCOAT_ROUGHNESSMAP
		material.clearcoatRoughness *= texture2D( clearcoatRoughnessMap, vClearcoatRoughnessMapUv ).y;
	#endif
	material.clearcoat = saturate( material.clearcoat );	material.clearcoatRoughness = max( material.clearcoatRoughness, 0.0525 );
	material.clearcoatRoughness += geometryRoughness;
	material.clearcoatRoughness = min( material.clearcoatRoughness, 1.0 );
#endif
#ifdef USE_DISPERSION
	material.dispersion = dispersion;
#endif
#ifdef USE_IRIDESCENCE
	material.iridescence = iridescence;
	material.iridescenceIOR = iridescenceIOR;
	#ifdef USE_IRIDESCENCEMAP
		material.iridescence *= texture2D( iridescenceMap, vIridescenceMapUv ).r;
	#endif
	#ifdef USE_IRIDESCENCE_THICKNESSMAP
		material.iridescenceThickness = (iridescenceThicknessMaximum - iridescenceThicknessMinimum) * texture2D( iridescenceThicknessMap, vIridescenceThicknessMapUv ).g + iridescenceThicknessMinimum;
	#else
		material.iridescenceThickness = iridescenceThicknessMaximum;
	#endif
#endif
#ifdef USE_SHEEN
	material.sheenColor = sheenColor;
	#ifdef USE_SHEEN_COLORMAP
		material.sheenColor *= texture2D( sheenColorMap, vSheenColorMapUv ).rgb;
	#endif
	material.sheenRoughness = clamp( sheenRoughness, 0.07, 1.0 );
	#ifdef USE_SHEEN_ROUGHNESSMAP
		material.sheenRoughness *= texture2D( sheenRoughnessMap, vSheenRoughnessMapUv ).a;
	#endif
#endif
#ifdef USE_ANISOTROPY
	#ifdef USE_ANISOTROPYMAP
		mat2 anisotropyMat = mat2( anisotropyVector.x, anisotropyVector.y, - anisotropyVector.y, anisotropyVector.x );
		vec3 anisotropyPolar = texture2D( anisotropyMap, vAnisotropyMapUv ).rgb;
		vec2 anisotropyV = anisotropyMat * normalize( 2.0 * anisotropyPolar.rg - vec2( 1.0 ) ) * anisotropyPolar.b;
	#else
		vec2 anisotropyV = anisotropyVector;
	#endif
	material.anisotropy = length( anisotropyV );
	if( material.anisotropy == 0.0 ) {
		anisotropyV = vec2( 1.0, 0.0 );
	} else {
		anisotropyV /= material.anisotropy;
		material.anisotropy = saturate( material.anisotropy );
	}
	material.alphaT = mix( pow2( material.roughness ), 1.0, pow2( material.anisotropy ) );
	material.anisotropyT = tbn[ 0 ] * anisotropyV.x + tbn[ 1 ] * anisotropyV.y;
	material.anisotropyB = tbn[ 1 ] * anisotropyV.x - tbn[ 0 ] * anisotropyV.y;
#endif`,Ag=`struct PhysicalMaterial {
	vec3 diffuseColor;
	float roughness;
	vec3 specularColor;
	float specularF90;
	float dispersion;
	#ifdef USE_CLEARCOAT
		float clearcoat;
		float clearcoatRoughness;
		vec3 clearcoatF0;
		float clearcoatF90;
	#endif
	#ifdef USE_IRIDESCENCE
		float iridescence;
		float iridescenceIOR;
		float iridescenceThickness;
		vec3 iridescenceFresnel;
		vec3 iridescenceF0;
	#endif
	#ifdef USE_SHEEN
		vec3 sheenColor;
		float sheenRoughness;
	#endif
	#ifdef IOR
		float ior;
	#endif
	#ifdef USE_TRANSMISSION
		float transmission;
		float transmissionAlpha;
		float thickness;
		float attenuationDistance;
		vec3 attenuationColor;
	#endif
	#ifdef USE_ANISOTROPY
		float anisotropy;
		float alphaT;
		vec3 anisotropyT;
		vec3 anisotropyB;
	#endif
};
vec3 clearcoatSpecularDirect = vec3( 0.0 );
vec3 clearcoatSpecularIndirect = vec3( 0.0 );
vec3 sheenSpecularDirect = vec3( 0.0 );
vec3 sheenSpecularIndirect = vec3(0.0 );
vec3 Schlick_to_F0( const in vec3 f, const in float f90, const in float dotVH ) {
    float x = clamp( 1.0 - dotVH, 0.0, 1.0 );
    float x2 = x * x;
    float x5 = clamp( x * x2 * x2, 0.0, 0.9999 );
    return ( f - vec3( f90 ) * x5 ) / ( 1.0 - x5 );
}
float V_GGX_SmithCorrelated( const in float alpha, const in float dotNL, const in float dotNV ) {
	float a2 = pow2( alpha );
	float gv = dotNL * sqrt( a2 + ( 1.0 - a2 ) * pow2( dotNV ) );
	float gl = dotNV * sqrt( a2 + ( 1.0 - a2 ) * pow2( dotNL ) );
	return 0.5 / max( gv + gl, EPSILON );
}
float D_GGX( const in float alpha, const in float dotNH ) {
	float a2 = pow2( alpha );
	float denom = pow2( dotNH ) * ( a2 - 1.0 ) + 1.0;
	return RECIPROCAL_PI * a2 / pow2( denom );
}
#ifdef USE_ANISOTROPY
	float V_GGX_SmithCorrelated_Anisotropic( const in float alphaT, const in float alphaB, const in float dotTV, const in float dotBV, const in float dotTL, const in float dotBL, const in float dotNV, const in float dotNL ) {
		float gv = dotNL * length( vec3( alphaT * dotTV, alphaB * dotBV, dotNV ) );
		float gl = dotNV * length( vec3( alphaT * dotTL, alphaB * dotBL, dotNL ) );
		float v = 0.5 / ( gv + gl );
		return saturate(v);
	}
	float D_GGX_Anisotropic( const in float alphaT, const in float alphaB, const in float dotNH, const in float dotTH, const in float dotBH ) {
		float a2 = alphaT * alphaB;
		highp vec3 v = vec3( alphaB * dotTH, alphaT * dotBH, a2 * dotNH );
		highp float v2 = dot( v, v );
		float w2 = a2 / v2;
		return RECIPROCAL_PI * a2 * pow2 ( w2 );
	}
#endif
#ifdef USE_CLEARCOAT
	vec3 BRDF_GGX_Clearcoat( const in vec3 lightDir, const in vec3 viewDir, const in vec3 normal, const in PhysicalMaterial material) {
		vec3 f0 = material.clearcoatF0;
		float f90 = material.clearcoatF90;
		float roughness = material.clearcoatRoughness;
		float alpha = pow2( roughness );
		vec3 halfDir = normalize( lightDir + viewDir );
		float dotNL = saturate( dot( normal, lightDir ) );
		float dotNV = saturate( dot( normal, viewDir ) );
		float dotNH = saturate( dot( normal, halfDir ) );
		float dotVH = saturate( dot( viewDir, halfDir ) );
		vec3 F = F_Schlick( f0, f90, dotVH );
		float V = V_GGX_SmithCorrelated( alpha, dotNL, dotNV );
		float D = D_GGX( alpha, dotNH );
		return F * ( V * D );
	}
#endif
vec3 BRDF_GGX( const in vec3 lightDir, const in vec3 viewDir, const in vec3 normal, const in PhysicalMaterial material ) {
	vec3 f0 = material.specularColor;
	float f90 = material.specularF90;
	float roughness = material.roughness;
	float alpha = pow2( roughness );
	vec3 halfDir = normalize( lightDir + viewDir );
	float dotNL = saturate( dot( normal, lightDir ) );
	float dotNV = saturate( dot( normal, viewDir ) );
	float dotNH = saturate( dot( normal, halfDir ) );
	float dotVH = saturate( dot( viewDir, halfDir ) );
	vec3 F = F_Schlick( f0, f90, dotVH );
	#ifdef USE_IRIDESCENCE
		F = mix( F, material.iridescenceFresnel, material.iridescence );
	#endif
	#ifdef USE_ANISOTROPY
		float dotTL = dot( material.anisotropyT, lightDir );
		float dotTV = dot( material.anisotropyT, viewDir );
		float dotTH = dot( material.anisotropyT, halfDir );
		float dotBL = dot( material.anisotropyB, lightDir );
		float dotBV = dot( material.anisotropyB, viewDir );
		float dotBH = dot( material.anisotropyB, halfDir );
		float V = V_GGX_SmithCorrelated_Anisotropic( material.alphaT, alpha, dotTV, dotBV, dotTL, dotBL, dotNV, dotNL );
		float D = D_GGX_Anisotropic( material.alphaT, alpha, dotNH, dotTH, dotBH );
	#else
		float V = V_GGX_SmithCorrelated( alpha, dotNL, dotNV );
		float D = D_GGX( alpha, dotNH );
	#endif
	return F * ( V * D );
}
vec2 LTC_Uv( const in vec3 N, const in vec3 V, const in float roughness ) {
	const float LUT_SIZE = 64.0;
	const float LUT_SCALE = ( LUT_SIZE - 1.0 ) / LUT_SIZE;
	const float LUT_BIAS = 0.5 / LUT_SIZE;
	float dotNV = saturate( dot( N, V ) );
	vec2 uv = vec2( roughness, sqrt( 1.0 - dotNV ) );
	uv = uv * LUT_SCALE + LUT_BIAS;
	return uv;
}
float LTC_ClippedSphereFormFactor( const in vec3 f ) {
	float l = length( f );
	return max( ( l * l + f.z ) / ( l + 1.0 ), 0.0 );
}
vec3 LTC_EdgeVectorFormFactor( const in vec3 v1, const in vec3 v2 ) {
	float x = dot( v1, v2 );
	float y = abs( x );
	float a = 0.8543985 + ( 0.4965155 + 0.0145206 * y ) * y;
	float b = 3.4175940 + ( 4.1616724 + y ) * y;
	float v = a / b;
	float theta_sintheta = ( x > 0.0 ) ? v : 0.5 * inversesqrt( max( 1.0 - x * x, 1e-7 ) ) - v;
	return cross( v1, v2 ) * theta_sintheta;
}
vec3 LTC_Evaluate( const in vec3 N, const in vec3 V, const in vec3 P, const in mat3 mInv, const in vec3 rectCoords[ 4 ] ) {
	vec3 v1 = rectCoords[ 1 ] - rectCoords[ 0 ];
	vec3 v2 = rectCoords[ 3 ] - rectCoords[ 0 ];
	vec3 lightNormal = cross( v1, v2 );
	if( dot( lightNormal, P - rectCoords[ 0 ] ) < 0.0 ) return vec3( 0.0 );
	vec3 T1, T2;
	T1 = normalize( V - N * dot( V, N ) );
	T2 = - cross( N, T1 );
	mat3 mat = mInv * transposeMat3( mat3( T1, T2, N ) );
	vec3 coords[ 4 ];
	coords[ 0 ] = mat * ( rectCoords[ 0 ] - P );
	coords[ 1 ] = mat * ( rectCoords[ 1 ] - P );
	coords[ 2 ] = mat * ( rectCoords[ 2 ] - P );
	coords[ 3 ] = mat * ( rectCoords[ 3 ] - P );
	coords[ 0 ] = normalize( coords[ 0 ] );
	coords[ 1 ] = normalize( coords[ 1 ] );
	coords[ 2 ] = normalize( coords[ 2 ] );
	coords[ 3 ] = normalize( coords[ 3 ] );
	vec3 vectorFormFactor = vec3( 0.0 );
	vectorFormFactor += LTC_EdgeVectorFormFactor( coords[ 0 ], coords[ 1 ] );
	vectorFormFactor += LTC_EdgeVectorFormFactor( coords[ 1 ], coords[ 2 ] );
	vectorFormFactor += LTC_EdgeVectorFormFactor( coords[ 2 ], coords[ 3 ] );
	vectorFormFactor += LTC_EdgeVectorFormFactor( coords[ 3 ], coords[ 0 ] );
	float result = LTC_ClippedSphereFormFactor( vectorFormFactor );
	return vec3( result );
}
#if defined( USE_SHEEN )
float D_Charlie( float roughness, float dotNH ) {
	float alpha = pow2( roughness );
	float invAlpha = 1.0 / alpha;
	float cos2h = dotNH * dotNH;
	float sin2h = max( 1.0 - cos2h, 0.0078125 );
	return ( 2.0 + invAlpha ) * pow( sin2h, invAlpha * 0.5 ) / ( 2.0 * PI );
}
float V_Neubelt( float dotNV, float dotNL ) {
	return saturate( 1.0 / ( 4.0 * ( dotNL + dotNV - dotNL * dotNV ) ) );
}
vec3 BRDF_Sheen( const in vec3 lightDir, const in vec3 viewDir, const in vec3 normal, vec3 sheenColor, const in float sheenRoughness ) {
	vec3 halfDir = normalize( lightDir + viewDir );
	float dotNL = saturate( dot( normal, lightDir ) );
	float dotNV = saturate( dot( normal, viewDir ) );
	float dotNH = saturate( dot( normal, halfDir ) );
	float D = D_Charlie( sheenRoughness, dotNH );
	float V = V_Neubelt( dotNV, dotNL );
	return sheenColor * ( D * V );
}
#endif
float IBLSheenBRDF( const in vec3 normal, const in vec3 viewDir, const in float roughness ) {
	float dotNV = saturate( dot( normal, viewDir ) );
	float r2 = roughness * roughness;
	float a = roughness < 0.25 ? -339.2 * r2 + 161.4 * roughness - 25.9 : -8.48 * r2 + 14.3 * roughness - 9.95;
	float b = roughness < 0.25 ? 44.0 * r2 - 23.7 * roughness + 3.26 : 1.97 * r2 - 3.27 * roughness + 0.72;
	float DG = exp( a * dotNV + b ) + ( roughness < 0.25 ? 0.0 : 0.1 * ( roughness - 0.25 ) );
	return saturate( DG * RECIPROCAL_PI );
}
vec2 DFGApprox( const in vec3 normal, const in vec3 viewDir, const in float roughness ) {
	float dotNV = saturate( dot( normal, viewDir ) );
	const vec4 c0 = vec4( - 1, - 0.0275, - 0.572, 0.022 );
	const vec4 c1 = vec4( 1, 0.0425, 1.04, - 0.04 );
	vec4 r = roughness * c0 + c1;
	float a004 = min( r.x * r.x, exp2( - 9.28 * dotNV ) ) * r.x + r.y;
	vec2 fab = vec2( - 1.04, 1.04 ) * a004 + r.zw;
	return fab;
}
vec3 EnvironmentBRDF( const in vec3 normal, const in vec3 viewDir, const in vec3 specularColor, const in float specularF90, const in float roughness ) {
	vec2 fab = DFGApprox( normal, viewDir, roughness );
	return specularColor * fab.x + specularF90 * fab.y;
}
#ifdef USE_IRIDESCENCE
void computeMultiscatteringIridescence( const in vec3 normal, const in vec3 viewDir, const in vec3 specularColor, const in float specularF90, const in float iridescence, const in vec3 iridescenceF0, const in float roughness, inout vec3 singleScatter, inout vec3 multiScatter ) {
#else
void computeMultiscattering( const in vec3 normal, const in vec3 viewDir, const in vec3 specularColor, const in float specularF90, const in float roughness, inout vec3 singleScatter, inout vec3 multiScatter ) {
#endif
	vec2 fab = DFGApprox( normal, viewDir, roughness );
	#ifdef USE_IRIDESCENCE
		vec3 Fr = mix( specularColor, iridescenceF0, iridescence );
	#else
		vec3 Fr = specularColor;
	#endif
	vec3 FssEss = Fr * fab.x + specularF90 * fab.y;
	float Ess = fab.x + fab.y;
	float Ems = 1.0 - Ess;
	vec3 Favg = Fr + ( 1.0 - Fr ) * 0.047619;	vec3 Fms = FssEss * Favg / ( 1.0 - Ems * Favg );
	singleScatter += FssEss;
	multiScatter += Fms * Ems;
}
#if NUM_RECT_AREA_LIGHTS > 0
	void RE_Direct_RectArea_Physical( const in RectAreaLight rectAreaLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in PhysicalMaterial material, inout ReflectedLight reflectedLight ) {
		vec3 normal = geometryNormal;
		vec3 viewDir = geometryViewDir;
		vec3 position = geometryPosition;
		vec3 lightPos = rectAreaLight.position;
		vec3 halfWidth = rectAreaLight.halfWidth;
		vec3 halfHeight = rectAreaLight.halfHeight;
		vec3 lightColor = rectAreaLight.color;
		float roughness = material.roughness;
		vec3 rectCoords[ 4 ];
		rectCoords[ 0 ] = lightPos + halfWidth - halfHeight;		rectCoords[ 1 ] = lightPos - halfWidth - halfHeight;
		rectCoords[ 2 ] = lightPos - halfWidth + halfHeight;
		rectCoords[ 3 ] = lightPos + halfWidth + halfHeight;
		vec2 uv = LTC_Uv( normal, viewDir, roughness );
		vec4 t1 = texture2D( ltc_1, uv );
		vec4 t2 = texture2D( ltc_2, uv );
		mat3 mInv = mat3(
			vec3( t1.x, 0, t1.y ),
			vec3(    0, 1,    0 ),
			vec3( t1.z, 0, t1.w )
		);
		vec3 fresnel = ( material.specularColor * t2.x + ( vec3( 1.0 ) - material.specularColor ) * t2.y );
		reflectedLight.directSpecular += lightColor * fresnel * LTC_Evaluate( normal, viewDir, position, mInv, rectCoords );
		reflectedLight.directDiffuse += lightColor * material.diffuseColor * LTC_Evaluate( normal, viewDir, position, mat3( 1.0 ), rectCoords );
	}
#endif
void RE_Direct_Physical( const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in PhysicalMaterial material, inout ReflectedLight reflectedLight ) {
	float dotNL = saturate( dot( geometryNormal, directLight.direction ) );
	vec3 irradiance = dotNL * directLight.color;
	#ifdef USE_CLEARCOAT
		float dotNLcc = saturate( dot( geometryClearcoatNormal, directLight.direction ) );
		vec3 ccIrradiance = dotNLcc * directLight.color;
		clearcoatSpecularDirect += ccIrradiance * BRDF_GGX_Clearcoat( directLight.direction, geometryViewDir, geometryClearcoatNormal, material );
	#endif
	#ifdef USE_SHEEN
		sheenSpecularDirect += irradiance * BRDF_Sheen( directLight.direction, geometryViewDir, geometryNormal, material.sheenColor, material.sheenRoughness );
	#endif
	reflectedLight.directSpecular += irradiance * BRDF_GGX( directLight.direction, geometryViewDir, geometryNormal, material );
	reflectedLight.directDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );
}
void RE_IndirectDiffuse_Physical( const in vec3 irradiance, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in PhysicalMaterial material, inout ReflectedLight reflectedLight ) {
	reflectedLight.indirectDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );
}
void RE_IndirectSpecular_Physical( const in vec3 radiance, const in vec3 irradiance, const in vec3 clearcoatRadiance, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in PhysicalMaterial material, inout ReflectedLight reflectedLight) {
	#ifdef USE_CLEARCOAT
		clearcoatSpecularIndirect += clearcoatRadiance * EnvironmentBRDF( geometryClearcoatNormal, geometryViewDir, material.clearcoatF0, material.clearcoatF90, material.clearcoatRoughness );
	#endif
	#ifdef USE_SHEEN
		sheenSpecularIndirect += irradiance * material.sheenColor * IBLSheenBRDF( geometryNormal, geometryViewDir, material.sheenRoughness );
	#endif
	vec3 singleScattering = vec3( 0.0 );
	vec3 multiScattering = vec3( 0.0 );
	vec3 cosineWeightedIrradiance = irradiance * RECIPROCAL_PI;
	#ifdef USE_IRIDESCENCE
		computeMultiscatteringIridescence( geometryNormal, geometryViewDir, material.specularColor, material.specularF90, material.iridescence, material.iridescenceFresnel, material.roughness, singleScattering, multiScattering );
	#else
		computeMultiscattering( geometryNormal, geometryViewDir, material.specularColor, material.specularF90, material.roughness, singleScattering, multiScattering );
	#endif
	vec3 totalScattering = singleScattering + multiScattering;
	vec3 diffuse = material.diffuseColor * ( 1.0 - max( max( totalScattering.r, totalScattering.g ), totalScattering.b ) );
	reflectedLight.indirectSpecular += radiance * singleScattering;
	reflectedLight.indirectSpecular += multiScattering * cosineWeightedIrradiance;
	reflectedLight.indirectDiffuse += diffuse * cosineWeightedIrradiance;
}
#define RE_Direct				RE_Direct_Physical
#define RE_Direct_RectArea		RE_Direct_RectArea_Physical
#define RE_IndirectDiffuse		RE_IndirectDiffuse_Physical
#define RE_IndirectSpecular		RE_IndirectSpecular_Physical
float computeSpecularOcclusion( const in float dotNV, const in float ambientOcclusion, const in float roughness ) {
	return saturate( pow( dotNV + ambientOcclusion, exp2( - 16.0 * roughness - 1.0 ) ) - 1.0 + ambientOcclusion );
}`,wg=`
vec3 geometryPosition = - vViewPosition;
vec3 geometryNormal = normal;
vec3 geometryViewDir = ( isOrthographic ) ? vec3( 0, 0, 1 ) : normalize( vViewPosition );
vec3 geometryClearcoatNormal = vec3( 0.0 );
#ifdef USE_CLEARCOAT
	geometryClearcoatNormal = clearcoatNormal;
#endif
#ifdef USE_IRIDESCENCE
	float dotNVi = saturate( dot( normal, geometryViewDir ) );
	if ( material.iridescenceThickness == 0.0 ) {
		material.iridescence = 0.0;
	} else {
		material.iridescence = saturate( material.iridescence );
	}
	if ( material.iridescence > 0.0 ) {
		material.iridescenceFresnel = evalIridescence( 1.0, material.iridescenceIOR, dotNVi, material.iridescenceThickness, material.specularColor );
		material.iridescenceF0 = Schlick_to_F0( material.iridescenceFresnel, 1.0, dotNVi );
	}
#endif
IncidentLight directLight;
#if ( NUM_POINT_LIGHTS > 0 ) && defined( RE_Direct )
	PointLight pointLight;
	#if defined( USE_SHADOWMAP ) && NUM_POINT_LIGHT_SHADOWS > 0
	PointLightShadow pointLightShadow;
	#endif
	#pragma unroll_loop_start
	for ( int i = 0; i < NUM_POINT_LIGHTS; i ++ ) {
		pointLight = pointLights[ i ];
		getPointLightInfo( pointLight, geometryPosition, directLight );
		#if defined( USE_SHADOWMAP ) && ( UNROLLED_LOOP_INDEX < NUM_POINT_LIGHT_SHADOWS )
		pointLightShadow = pointLightShadows[ i ];
		directLight.color *= ( directLight.visible && receiveShadow ) ? getPointShadow( pointShadowMap[ i ], pointLightShadow.shadowMapSize, pointLightShadow.shadowIntensity, pointLightShadow.shadowBias, pointLightShadow.shadowRadius, vPointShadowCoord[ i ], pointLightShadow.shadowCameraNear, pointLightShadow.shadowCameraFar ) : 1.0;
		#endif
		RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
	}
	#pragma unroll_loop_end
#endif
#if ( NUM_SPOT_LIGHTS > 0 ) && defined( RE_Direct )
	SpotLight spotLight;
	vec4 spotColor;
	vec3 spotLightCoord;
	bool inSpotLightMap;
	#if defined( USE_SHADOWMAP ) && NUM_SPOT_LIGHT_SHADOWS > 0
	SpotLightShadow spotLightShadow;
	#endif
	#pragma unroll_loop_start
	for ( int i = 0; i < NUM_SPOT_LIGHTS; i ++ ) {
		spotLight = spotLights[ i ];
		getSpotLightInfo( spotLight, geometryPosition, directLight );
		#if ( UNROLLED_LOOP_INDEX < NUM_SPOT_LIGHT_SHADOWS_WITH_MAPS )
		#define SPOT_LIGHT_MAP_INDEX UNROLLED_LOOP_INDEX
		#elif ( UNROLLED_LOOP_INDEX < NUM_SPOT_LIGHT_SHADOWS )
		#define SPOT_LIGHT_MAP_INDEX NUM_SPOT_LIGHT_MAPS
		#else
		#define SPOT_LIGHT_MAP_INDEX ( UNROLLED_LOOP_INDEX - NUM_SPOT_LIGHT_SHADOWS + NUM_SPOT_LIGHT_SHADOWS_WITH_MAPS )
		#endif
		#if ( SPOT_LIGHT_MAP_INDEX < NUM_SPOT_LIGHT_MAPS )
			spotLightCoord = vSpotLightCoord[ i ].xyz / vSpotLightCoord[ i ].w;
			inSpotLightMap = all( lessThan( abs( spotLightCoord * 2. - 1. ), vec3( 1.0 ) ) );
			spotColor = texture2D( spotLightMap[ SPOT_LIGHT_MAP_INDEX ], spotLightCoord.xy );
			directLight.color = inSpotLightMap ? directLight.color * spotColor.rgb : directLight.color;
		#endif
		#undef SPOT_LIGHT_MAP_INDEX
		#if defined( USE_SHADOWMAP ) && ( UNROLLED_LOOP_INDEX < NUM_SPOT_LIGHT_SHADOWS )
		spotLightShadow = spotLightShadows[ i ];
		directLight.color *= ( directLight.visible && receiveShadow ) ? getShadow( spotShadowMap[ i ], spotLightShadow.shadowMapSize, spotLightShadow.shadowIntensity, spotLightShadow.shadowBias, spotLightShadow.shadowRadius, vSpotLightCoord[ i ] ) : 1.0;
		#endif
		RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
	}
	#pragma unroll_loop_end
#endif
#if ( NUM_DIR_LIGHTS > 0 ) && defined( RE_Direct )
	DirectionalLight directionalLight;
	#if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0
	DirectionalLightShadow directionalLightShadow;
	#endif
	#pragma unroll_loop_start
	for ( int i = 0; i < NUM_DIR_LIGHTS; i ++ ) {
		directionalLight = directionalLights[ i ];
		getDirectionalLightInfo( directionalLight, directLight );
		#if defined( USE_SHADOWMAP ) && ( UNROLLED_LOOP_INDEX < NUM_DIR_LIGHT_SHADOWS )
		directionalLightShadow = directionalLightShadows[ i ];
		directLight.color *= ( directLight.visible && receiveShadow ) ? getShadow( directionalShadowMap[ i ], directionalLightShadow.shadowMapSize, directionalLightShadow.shadowIntensity, directionalLightShadow.shadowBias, directionalLightShadow.shadowRadius, vDirectionalShadowCoord[ i ] ) : 1.0;
		#endif
		RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
	}
	#pragma unroll_loop_end
#endif
#if ( NUM_RECT_AREA_LIGHTS > 0 ) && defined( RE_Direct_RectArea )
	RectAreaLight rectAreaLight;
	#pragma unroll_loop_start
	for ( int i = 0; i < NUM_RECT_AREA_LIGHTS; i ++ ) {
		rectAreaLight = rectAreaLights[ i ];
		RE_Direct_RectArea( rectAreaLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
	}
	#pragma unroll_loop_end
#endif
#if defined( RE_IndirectDiffuse )
	vec3 iblIrradiance = vec3( 0.0 );
	vec3 irradiance = getAmbientLightIrradiance( ambientLightColor );
	#if defined( USE_LIGHT_PROBES )
		irradiance += getLightProbeIrradiance( lightProbe, geometryNormal );
	#endif
	#if ( NUM_HEMI_LIGHTS > 0 )
		#pragma unroll_loop_start
		for ( int i = 0; i < NUM_HEMI_LIGHTS; i ++ ) {
			irradiance += getHemisphereLightIrradiance( hemisphereLights[ i ], geometryNormal );
		}
		#pragma unroll_loop_end
	#endif
#endif
#if defined( RE_IndirectSpecular )
	vec3 radiance = vec3( 0.0 );
	vec3 clearcoatRadiance = vec3( 0.0 );
#endif`,Cg=`#if defined( RE_IndirectDiffuse )
	#ifdef USE_LIGHTMAP
		vec4 lightMapTexel = texture2D( lightMap, vLightMapUv );
		vec3 lightMapIrradiance = lightMapTexel.rgb * lightMapIntensity;
		irradiance += lightMapIrradiance;
	#endif
	#if defined( USE_ENVMAP ) && defined( STANDARD ) && defined( ENVMAP_TYPE_CUBE_UV )
		iblIrradiance += getIBLIrradiance( geometryNormal );
	#endif
#endif
#if defined( USE_ENVMAP ) && defined( RE_IndirectSpecular )
	#ifdef USE_ANISOTROPY
		radiance += getIBLAnisotropyRadiance( geometryViewDir, geometryNormal, material.roughness, material.anisotropyB, material.anisotropy );
	#else
		radiance += getIBLRadiance( geometryViewDir, geometryNormal, material.roughness );
	#endif
	#ifdef USE_CLEARCOAT
		clearcoatRadiance += getIBLRadiance( geometryViewDir, geometryClearcoatNormal, material.clearcoatRoughness );
	#endif
#endif`,Rg=`#if defined( RE_IndirectDiffuse )
	RE_IndirectDiffuse( irradiance, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
#endif
#if defined( RE_IndirectSpecular )
	RE_IndirectSpecular( radiance, iblIrradiance, clearcoatRadiance, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
#endif`,Ig=`#if defined( USE_LOGARITHMIC_DEPTH_BUFFER )
	gl_FragDepth = vIsPerspective == 0.0 ? gl_FragCoord.z : log2( vFragDepth ) * logDepthBufFC * 0.5;
#endif`,Pg=`#if defined( USE_LOGARITHMIC_DEPTH_BUFFER )
	uniform float logDepthBufFC;
	varying float vFragDepth;
	varying float vIsPerspective;
#endif`,Lg=`#ifdef USE_LOGARITHMIC_DEPTH_BUFFER
	varying float vFragDepth;
	varying float vIsPerspective;
#endif`,Dg=`#ifdef USE_LOGARITHMIC_DEPTH_BUFFER
	vFragDepth = 1.0 + gl_Position.w;
	vIsPerspective = float( isPerspectiveMatrix( projectionMatrix ) );
#endif`,Ug=`#ifdef USE_MAP
	vec4 sampledDiffuseColor = texture2D( map, vMapUv );
	#ifdef DECODE_VIDEO_TEXTURE
		sampledDiffuseColor = sRGBTransferEOTF( sampledDiffuseColor );
	#endif
	diffuseColor *= sampledDiffuseColor;
#endif`,Ng=`#ifdef USE_MAP
	uniform sampler2D map;
#endif`,Fg=`#if defined( USE_MAP ) || defined( USE_ALPHAMAP )
	#if defined( USE_POINTS_UV )
		vec2 uv = vUv;
	#else
		vec2 uv = ( uvTransform * vec3( gl_PointCoord.x, 1.0 - gl_PointCoord.y, 1 ) ).xy;
	#endif
#endif
#ifdef USE_MAP
	diffuseColor *= texture2D( map, uv );
#endif
#ifdef USE_ALPHAMAP
	diffuseColor.a *= texture2D( alphaMap, uv ).g;
#endif`,Og=`#if defined( USE_POINTS_UV )
	varying vec2 vUv;
#else
	#if defined( USE_MAP ) || defined( USE_ALPHAMAP )
		uniform mat3 uvTransform;
	#endif
#endif
#ifdef USE_MAP
	uniform sampler2D map;
#endif
#ifdef USE_ALPHAMAP
	uniform sampler2D alphaMap;
#endif`,Bg=`float metalnessFactor = metalness;
#ifdef USE_METALNESSMAP
	vec4 texelMetalness = texture2D( metalnessMap, vMetalnessMapUv );
	metalnessFactor *= texelMetalness.b;
#endif`,zg=`#ifdef USE_METALNESSMAP
	uniform sampler2D metalnessMap;
#endif`,kg=`#ifdef USE_INSTANCING_MORPH
	float morphTargetInfluences[ MORPHTARGETS_COUNT ];
	float morphTargetBaseInfluence = texelFetch( morphTexture, ivec2( 0, gl_InstanceID ), 0 ).r;
	for ( int i = 0; i < MORPHTARGETS_COUNT; i ++ ) {
		morphTargetInfluences[i] =  texelFetch( morphTexture, ivec2( i + 1, gl_InstanceID ), 0 ).r;
	}
#endif`,Vg=`#if defined( USE_MORPHCOLORS )
	vColor *= morphTargetBaseInfluence;
	for ( int i = 0; i < MORPHTARGETS_COUNT; i ++ ) {
		#if defined( USE_COLOR_ALPHA )
			if ( morphTargetInfluences[ i ] != 0.0 ) vColor += getMorph( gl_VertexID, i, 2 ) * morphTargetInfluences[ i ];
		#elif defined( USE_COLOR )
			if ( morphTargetInfluences[ i ] != 0.0 ) vColor += getMorph( gl_VertexID, i, 2 ).rgb * morphTargetInfluences[ i ];
		#endif
	}
#endif`,Hg=`#ifdef USE_MORPHNORMALS
	objectNormal *= morphTargetBaseInfluence;
	for ( int i = 0; i < MORPHTARGETS_COUNT; i ++ ) {
		if ( morphTargetInfluences[ i ] != 0.0 ) objectNormal += getMorph( gl_VertexID, i, 1 ).xyz * morphTargetInfluences[ i ];
	}
#endif`,Gg=`#ifdef USE_MORPHTARGETS
	#ifndef USE_INSTANCING_MORPH
		uniform float morphTargetBaseInfluence;
		uniform float morphTargetInfluences[ MORPHTARGETS_COUNT ];
	#endif
	uniform sampler2DArray morphTargetsTexture;
	uniform ivec2 morphTargetsTextureSize;
	vec4 getMorph( const in int vertexIndex, const in int morphTargetIndex, const in int offset ) {
		int texelIndex = vertexIndex * MORPHTARGETS_TEXTURE_STRIDE + offset;
		int y = texelIndex / morphTargetsTextureSize.x;
		int x = texelIndex - y * morphTargetsTextureSize.x;
		ivec3 morphUV = ivec3( x, y, morphTargetIndex );
		return texelFetch( morphTargetsTexture, morphUV, 0 );
	}
#endif`,Wg=`#ifdef USE_MORPHTARGETS
	transformed *= morphTargetBaseInfluence;
	for ( int i = 0; i < MORPHTARGETS_COUNT; i ++ ) {
		if ( morphTargetInfluences[ i ] != 0.0 ) transformed += getMorph( gl_VertexID, i, 0 ).xyz * morphTargetInfluences[ i ];
	}
#endif`,Xg=`float faceDirection = gl_FrontFacing ? 1.0 : - 1.0;
#ifdef FLAT_SHADED
	vec3 fdx = dFdx( vViewPosition );
	vec3 fdy = dFdy( vViewPosition );
	vec3 normal = normalize( cross( fdx, fdy ) );
#else
	vec3 normal = normalize( vNormal );
	#ifdef DOUBLE_SIDED
		normal *= faceDirection;
	#endif
#endif
#if defined( USE_NORMALMAP_TANGENTSPACE ) || defined( USE_CLEARCOAT_NORMALMAP ) || defined( USE_ANISOTROPY )
	#ifdef USE_TANGENT
		mat3 tbn = mat3( normalize( vTangent ), normalize( vBitangent ), normal );
	#else
		mat3 tbn = getTangentFrame( - vViewPosition, normal,
		#if defined( USE_NORMALMAP )
			vNormalMapUv
		#elif defined( USE_CLEARCOAT_NORMALMAP )
			vClearcoatNormalMapUv
		#else
			vUv
		#endif
		);
	#endif
	#if defined( DOUBLE_SIDED ) && ! defined( FLAT_SHADED )
		tbn[0] *= faceDirection;
		tbn[1] *= faceDirection;
	#endif
#endif
#ifdef USE_CLEARCOAT_NORMALMAP
	#ifdef USE_TANGENT
		mat3 tbn2 = mat3( normalize( vTangent ), normalize( vBitangent ), normal );
	#else
		mat3 tbn2 = getTangentFrame( - vViewPosition, normal, vClearcoatNormalMapUv );
	#endif
	#if defined( DOUBLE_SIDED ) && ! defined( FLAT_SHADED )
		tbn2[0] *= faceDirection;
		tbn2[1] *= faceDirection;
	#endif
#endif
vec3 nonPerturbedNormal = normal;`,qg=`#ifdef USE_NORMALMAP_OBJECTSPACE
	normal = texture2D( normalMap, vNormalMapUv ).xyz * 2.0 - 1.0;
	#ifdef FLIP_SIDED
		normal = - normal;
	#endif
	#ifdef DOUBLE_SIDED
		normal = normal * faceDirection;
	#endif
	normal = normalize( normalMatrix * normal );
#elif defined( USE_NORMALMAP_TANGENTSPACE )
	vec3 mapN = texture2D( normalMap, vNormalMapUv ).xyz * 2.0 - 1.0;
	mapN.xy *= normalScale;
	normal = normalize( tbn * mapN );
#elif defined( USE_BUMPMAP )
	normal = perturbNormalArb( - vViewPosition, normal, dHdxy_fwd(), faceDirection );
#endif`,Yg=`#ifndef FLAT_SHADED
	varying vec3 vNormal;
	#ifdef USE_TANGENT
		varying vec3 vTangent;
		varying vec3 vBitangent;
	#endif
#endif`,Zg=`#ifndef FLAT_SHADED
	varying vec3 vNormal;
	#ifdef USE_TANGENT
		varying vec3 vTangent;
		varying vec3 vBitangent;
	#endif
#endif`,$g=`#ifndef FLAT_SHADED
	vNormal = normalize( transformedNormal );
	#ifdef USE_TANGENT
		vTangent = normalize( transformedTangent );
		vBitangent = normalize( cross( vNormal, vTangent ) * tangent.w );
	#endif
#endif`,Jg=`#ifdef USE_NORMALMAP
	uniform sampler2D normalMap;
	uniform vec2 normalScale;
#endif
#ifdef USE_NORMALMAP_OBJECTSPACE
	uniform mat3 normalMatrix;
#endif
#if ! defined ( USE_TANGENT ) && ( defined ( USE_NORMALMAP_TANGENTSPACE ) || defined ( USE_CLEARCOAT_NORMALMAP ) || defined( USE_ANISOTROPY ) )
	mat3 getTangentFrame( vec3 eye_pos, vec3 surf_norm, vec2 uv ) {
		vec3 q0 = dFdx( eye_pos.xyz );
		vec3 q1 = dFdy( eye_pos.xyz );
		vec2 st0 = dFdx( uv.st );
		vec2 st1 = dFdy( uv.st );
		vec3 N = surf_norm;
		vec3 q1perp = cross( q1, N );
		vec3 q0perp = cross( N, q0 );
		vec3 T = q1perp * st0.x + q0perp * st1.x;
		vec3 B = q1perp * st0.y + q0perp * st1.y;
		float det = max( dot( T, T ), dot( B, B ) );
		float scale = ( det == 0.0 ) ? 0.0 : inversesqrt( det );
		return mat3( T * scale, B * scale, N );
	}
#endif`,Kg=`#ifdef USE_CLEARCOAT
	vec3 clearcoatNormal = nonPerturbedNormal;
#endif`,Qg=`#ifdef USE_CLEARCOAT_NORMALMAP
	vec3 clearcoatMapN = texture2D( clearcoatNormalMap, vClearcoatNormalMapUv ).xyz * 2.0 - 1.0;
	clearcoatMapN.xy *= clearcoatNormalScale;
	clearcoatNormal = normalize( tbn2 * clearcoatMapN );
#endif`,jg=`#ifdef USE_CLEARCOATMAP
	uniform sampler2D clearcoatMap;
#endif
#ifdef USE_CLEARCOAT_NORMALMAP
	uniform sampler2D clearcoatNormalMap;
	uniform vec2 clearcoatNormalScale;
#endif
#ifdef USE_CLEARCOAT_ROUGHNESSMAP
	uniform sampler2D clearcoatRoughnessMap;
#endif`,t_=`#ifdef USE_IRIDESCENCEMAP
	uniform sampler2D iridescenceMap;
#endif
#ifdef USE_IRIDESCENCE_THICKNESSMAP
	uniform sampler2D iridescenceThicknessMap;
#endif`,e_=`#ifdef OPAQUE
diffuseColor.a = 1.0;
#endif
#ifdef USE_TRANSMISSION
diffuseColor.a *= material.transmissionAlpha;
#endif
gl_FragColor = vec4( outgoingLight, diffuseColor.a );`,n_=`vec3 packNormalToRGB( const in vec3 normal ) {
	return normalize( normal ) * 0.5 + 0.5;
}
vec3 unpackRGBToNormal( const in vec3 rgb ) {
	return 2.0 * rgb.xyz - 1.0;
}
const float PackUpscale = 256. / 255.;const float UnpackDownscale = 255. / 256.;const float ShiftRight8 = 1. / 256.;
const float Inv255 = 1. / 255.;
const vec4 PackFactors = vec4( 1.0, 256.0, 256.0 * 256.0, 256.0 * 256.0 * 256.0 );
const vec2 UnpackFactors2 = vec2( UnpackDownscale, 1.0 / PackFactors.g );
const vec3 UnpackFactors3 = vec3( UnpackDownscale / PackFactors.rg, 1.0 / PackFactors.b );
const vec4 UnpackFactors4 = vec4( UnpackDownscale / PackFactors.rgb, 1.0 / PackFactors.a );
vec4 packDepthToRGBA( const in float v ) {
	if( v <= 0.0 )
		return vec4( 0., 0., 0., 0. );
	if( v >= 1.0 )
		return vec4( 1., 1., 1., 1. );
	float vuf;
	float af = modf( v * PackFactors.a, vuf );
	float bf = modf( vuf * ShiftRight8, vuf );
	float gf = modf( vuf * ShiftRight8, vuf );
	return vec4( vuf * Inv255, gf * PackUpscale, bf * PackUpscale, af );
}
vec3 packDepthToRGB( const in float v ) {
	if( v <= 0.0 )
		return vec3( 0., 0., 0. );
	if( v >= 1.0 )
		return vec3( 1., 1., 1. );
	float vuf;
	float bf = modf( v * PackFactors.b, vuf );
	float gf = modf( vuf * ShiftRight8, vuf );
	return vec3( vuf * Inv255, gf * PackUpscale, bf );
}
vec2 packDepthToRG( const in float v ) {
	if( v <= 0.0 )
		return vec2( 0., 0. );
	if( v >= 1.0 )
		return vec2( 1., 1. );
	float vuf;
	float gf = modf( v * 256., vuf );
	return vec2( vuf * Inv255, gf );
}
float unpackRGBAToDepth( const in vec4 v ) {
	return dot( v, UnpackFactors4 );
}
float unpackRGBToDepth( const in vec3 v ) {
	return dot( v, UnpackFactors3 );
}
float unpackRGToDepth( const in vec2 v ) {
	return v.r * UnpackFactors2.r + v.g * UnpackFactors2.g;
}
vec4 pack2HalfToRGBA( const in vec2 v ) {
	vec4 r = vec4( v.x, fract( v.x * 255.0 ), v.y, fract( v.y * 255.0 ) );
	return vec4( r.x - r.y / 255.0, r.y, r.z - r.w / 255.0, r.w );
}
vec2 unpackRGBATo2Half( const in vec4 v ) {
	return vec2( v.x + ( v.y / 255.0 ), v.z + ( v.w / 255.0 ) );
}
float viewZToOrthographicDepth( const in float viewZ, const in float near, const in float far ) {
	return ( viewZ + near ) / ( near - far );
}
float orthographicDepthToViewZ( const in float depth, const in float near, const in float far ) {
	return depth * ( near - far ) - near;
}
float viewZToPerspectiveDepth( const in float viewZ, const in float near, const in float far ) {
	return ( ( near + viewZ ) * far ) / ( ( far - near ) * viewZ );
}
float perspectiveDepthToViewZ( const in float depth, const in float near, const in float far ) {
	return ( near * far ) / ( ( far - near ) * depth - far );
}`,i_=`#ifdef PREMULTIPLIED_ALPHA
	gl_FragColor.rgb *= gl_FragColor.a;
#endif`,s_=`vec4 mvPosition = vec4( transformed, 1.0 );
#ifdef USE_BATCHING
	mvPosition = batchingMatrix * mvPosition;
#endif
#ifdef USE_INSTANCING
	mvPosition = instanceMatrix * mvPosition;
#endif
mvPosition = modelViewMatrix * mvPosition;
gl_Position = projectionMatrix * mvPosition;`,r_=`#ifdef DITHERING
	gl_FragColor.rgb = dithering( gl_FragColor.rgb );
#endif`,a_=`#ifdef DITHERING
	vec3 dithering( vec3 color ) {
		float grid_position = rand( gl_FragCoord.xy );
		vec3 dither_shift_RGB = vec3( 0.25 / 255.0, -0.25 / 255.0, 0.25 / 255.0 );
		dither_shift_RGB = mix( 2.0 * dither_shift_RGB, -2.0 * dither_shift_RGB, grid_position );
		return color + dither_shift_RGB;
	}
#endif`,o_=`float roughnessFactor = roughness;
#ifdef USE_ROUGHNESSMAP
	vec4 texelRoughness = texture2D( roughnessMap, vRoughnessMapUv );
	roughnessFactor *= texelRoughness.g;
#endif`,l_=`#ifdef USE_ROUGHNESSMAP
	uniform sampler2D roughnessMap;
#endif`,c_=`#if NUM_SPOT_LIGHT_COORDS > 0
	varying vec4 vSpotLightCoord[ NUM_SPOT_LIGHT_COORDS ];
#endif
#if NUM_SPOT_LIGHT_MAPS > 0
	uniform sampler2D spotLightMap[ NUM_SPOT_LIGHT_MAPS ];
#endif
#ifdef USE_SHADOWMAP
	#if NUM_DIR_LIGHT_SHADOWS > 0
		uniform sampler2D directionalShadowMap[ NUM_DIR_LIGHT_SHADOWS ];
		varying vec4 vDirectionalShadowCoord[ NUM_DIR_LIGHT_SHADOWS ];
		struct DirectionalLightShadow {
			float shadowIntensity;
			float shadowBias;
			float shadowNormalBias;
			float shadowRadius;
			vec2 shadowMapSize;
		};
		uniform DirectionalLightShadow directionalLightShadows[ NUM_DIR_LIGHT_SHADOWS ];
	#endif
	#if NUM_SPOT_LIGHT_SHADOWS > 0
		uniform sampler2D spotShadowMap[ NUM_SPOT_LIGHT_SHADOWS ];
		struct SpotLightShadow {
			float shadowIntensity;
			float shadowBias;
			float shadowNormalBias;
			float shadowRadius;
			vec2 shadowMapSize;
		};
		uniform SpotLightShadow spotLightShadows[ NUM_SPOT_LIGHT_SHADOWS ];
	#endif
	#if NUM_POINT_LIGHT_SHADOWS > 0
		uniform sampler2D pointShadowMap[ NUM_POINT_LIGHT_SHADOWS ];
		varying vec4 vPointShadowCoord[ NUM_POINT_LIGHT_SHADOWS ];
		struct PointLightShadow {
			float shadowIntensity;
			float shadowBias;
			float shadowNormalBias;
			float shadowRadius;
			vec2 shadowMapSize;
			float shadowCameraNear;
			float shadowCameraFar;
		};
		uniform PointLightShadow pointLightShadows[ NUM_POINT_LIGHT_SHADOWS ];
	#endif
	float texture2DCompare( sampler2D depths, vec2 uv, float compare ) {
		float depth = unpackRGBAToDepth( texture2D( depths, uv ) );
		#ifdef USE_REVERSED_DEPTH_BUFFER
			return step( depth, compare );
		#else
			return step( compare, depth );
		#endif
	}
	vec2 texture2DDistribution( sampler2D shadow, vec2 uv ) {
		return unpackRGBATo2Half( texture2D( shadow, uv ) );
	}
	float VSMShadow( sampler2D shadow, vec2 uv, float compare ) {
		float occlusion = 1.0;
		vec2 distribution = texture2DDistribution( shadow, uv );
		#ifdef USE_REVERSED_DEPTH_BUFFER
			float hard_shadow = step( distribution.x, compare );
		#else
			float hard_shadow = step( compare, distribution.x );
		#endif
		if ( hard_shadow != 1.0 ) {
			float distance = compare - distribution.x;
			float variance = max( 0.00000, distribution.y * distribution.y );
			float softness_probability = variance / (variance + distance * distance );			softness_probability = clamp( ( softness_probability - 0.3 ) / ( 0.95 - 0.3 ), 0.0, 1.0 );			occlusion = clamp( max( hard_shadow, softness_probability ), 0.0, 1.0 );
		}
		return occlusion;
	}
	float getShadow( sampler2D shadowMap, vec2 shadowMapSize, float shadowIntensity, float shadowBias, float shadowRadius, vec4 shadowCoord ) {
		float shadow = 1.0;
		shadowCoord.xyz /= shadowCoord.w;
		shadowCoord.z += shadowBias;
		bool inFrustum = shadowCoord.x >= 0.0 && shadowCoord.x <= 1.0 && shadowCoord.y >= 0.0 && shadowCoord.y <= 1.0;
		bool frustumTest = inFrustum && shadowCoord.z <= 1.0;
		if ( frustumTest ) {
		#if defined( SHADOWMAP_TYPE_PCF )
			vec2 texelSize = vec2( 1.0 ) / shadowMapSize;
			float dx0 = - texelSize.x * shadowRadius;
			float dy0 = - texelSize.y * shadowRadius;
			float dx1 = + texelSize.x * shadowRadius;
			float dy1 = + texelSize.y * shadowRadius;
			float dx2 = dx0 / 2.0;
			float dy2 = dy0 / 2.0;
			float dx3 = dx1 / 2.0;
			float dy3 = dy1 / 2.0;
			shadow = (
				texture2DCompare( shadowMap, shadowCoord.xy + vec2( dx0, dy0 ), shadowCoord.z ) +
				texture2DCompare( shadowMap, shadowCoord.xy + vec2( 0.0, dy0 ), shadowCoord.z ) +
				texture2DCompare( shadowMap, shadowCoord.xy + vec2( dx1, dy0 ), shadowCoord.z ) +
				texture2DCompare( shadowMap, shadowCoord.xy + vec2( dx2, dy2 ), shadowCoord.z ) +
				texture2DCompare( shadowMap, shadowCoord.xy + vec2( 0.0, dy2 ), shadowCoord.z ) +
				texture2DCompare( shadowMap, shadowCoord.xy + vec2( dx3, dy2 ), shadowCoord.z ) +
				texture2DCompare( shadowMap, shadowCoord.xy + vec2( dx0, 0.0 ), shadowCoord.z ) +
				texture2DCompare( shadowMap, shadowCoord.xy + vec2( dx2, 0.0 ), shadowCoord.z ) +
				texture2DCompare( shadowMap, shadowCoord.xy, shadowCoord.z ) +
				texture2DCompare( shadowMap, shadowCoord.xy + vec2( dx3, 0.0 ), shadowCoord.z ) +
				texture2DCompare( shadowMap, shadowCoord.xy + vec2( dx1, 0.0 ), shadowCoord.z ) +
				texture2DCompare( shadowMap, shadowCoord.xy + vec2( dx2, dy3 ), shadowCoord.z ) +
				texture2DCompare( shadowMap, shadowCoord.xy + vec2( 0.0, dy3 ), shadowCoord.z ) +
				texture2DCompare( shadowMap, shadowCoord.xy + vec2( dx3, dy3 ), shadowCoord.z ) +
				texture2DCompare( shadowMap, shadowCoord.xy + vec2( dx0, dy1 ), shadowCoord.z ) +
				texture2DCompare( shadowMap, shadowCoord.xy + vec2( 0.0, dy1 ), shadowCoord.z ) +
				texture2DCompare( shadowMap, shadowCoord.xy + vec2( dx1, dy1 ), shadowCoord.z )
			) * ( 1.0 / 17.0 );
		#elif defined( SHADOWMAP_TYPE_PCF_SOFT )
			vec2 texelSize = vec2( 1.0 ) / shadowMapSize;
			float dx = texelSize.x;
			float dy = texelSize.y;
			vec2 uv = shadowCoord.xy;
			vec2 f = fract( uv * shadowMapSize + 0.5 );
			uv -= f * texelSize;
			shadow = (
				texture2DCompare( shadowMap, uv, shadowCoord.z ) +
				texture2DCompare( shadowMap, uv + vec2( dx, 0.0 ), shadowCoord.z ) +
				texture2DCompare( shadowMap, uv + vec2( 0.0, dy ), shadowCoord.z ) +
				texture2DCompare( shadowMap, uv + texelSize, shadowCoord.z ) +
				mix( texture2DCompare( shadowMap, uv + vec2( -dx, 0.0 ), shadowCoord.z ),
					 texture2DCompare( shadowMap, uv + vec2( 2.0 * dx, 0.0 ), shadowCoord.z ),
					 f.x ) +
				mix( texture2DCompare( shadowMap, uv + vec2( -dx, dy ), shadowCoord.z ),
					 texture2DCompare( shadowMap, uv + vec2( 2.0 * dx, dy ), shadowCoord.z ),
					 f.x ) +
				mix( texture2DCompare( shadowMap, uv + vec2( 0.0, -dy ), shadowCoord.z ),
					 texture2DCompare( shadowMap, uv + vec2( 0.0, 2.0 * dy ), shadowCoord.z ),
					 f.y ) +
				mix( texture2DCompare( shadowMap, uv + vec2( dx, -dy ), shadowCoord.z ),
					 texture2DCompare( shadowMap, uv + vec2( dx, 2.0 * dy ), shadowCoord.z ),
					 f.y ) +
				mix( mix( texture2DCompare( shadowMap, uv + vec2( -dx, -dy ), shadowCoord.z ),
						  texture2DCompare( shadowMap, uv + vec2( 2.0 * dx, -dy ), shadowCoord.z ),
						  f.x ),
					 mix( texture2DCompare( shadowMap, uv + vec2( -dx, 2.0 * dy ), shadowCoord.z ),
						  texture2DCompare( shadowMap, uv + vec2( 2.0 * dx, 2.0 * dy ), shadowCoord.z ),
						  f.x ),
					 f.y )
			) * ( 1.0 / 9.0 );
		#elif defined( SHADOWMAP_TYPE_VSM )
			shadow = VSMShadow( shadowMap, shadowCoord.xy, shadowCoord.z );
		#else
			shadow = texture2DCompare( shadowMap, shadowCoord.xy, shadowCoord.z );
		#endif
		}
		return mix( 1.0, shadow, shadowIntensity );
	}
	vec2 cubeToUV( vec3 v, float texelSizeY ) {
		vec3 absV = abs( v );
		float scaleToCube = 1.0 / max( absV.x, max( absV.y, absV.z ) );
		absV *= scaleToCube;
		v *= scaleToCube * ( 1.0 - 2.0 * texelSizeY );
		vec2 planar = v.xy;
		float almostATexel = 1.5 * texelSizeY;
		float almostOne = 1.0 - almostATexel;
		if ( absV.z >= almostOne ) {
			if ( v.z > 0.0 )
				planar.x = 4.0 - v.x;
		} else if ( absV.x >= almostOne ) {
			float signX = sign( v.x );
			planar.x = v.z * signX + 2.0 * signX;
		} else if ( absV.y >= almostOne ) {
			float signY = sign( v.y );
			planar.x = v.x + 2.0 * signY + 2.0;
			planar.y = v.z * signY - 2.0;
		}
		return vec2( 0.125, 0.25 ) * planar + vec2( 0.375, 0.75 );
	}
	float getPointShadow( sampler2D shadowMap, vec2 shadowMapSize, float shadowIntensity, float shadowBias, float shadowRadius, vec4 shadowCoord, float shadowCameraNear, float shadowCameraFar ) {
		float shadow = 1.0;
		vec3 lightToPosition = shadowCoord.xyz;

		float lightToPositionLength = length( lightToPosition );
		if ( lightToPositionLength - shadowCameraFar <= 0.0 && lightToPositionLength - shadowCameraNear >= 0.0 ) {
			float dp = ( lightToPositionLength - shadowCameraNear ) / ( shadowCameraFar - shadowCameraNear );			dp += shadowBias;
			vec3 bd3D = normalize( lightToPosition );
			vec2 texelSize = vec2( 1.0 ) / ( shadowMapSize * vec2( 4.0, 2.0 ) );
			#if defined( SHADOWMAP_TYPE_PCF ) || defined( SHADOWMAP_TYPE_PCF_SOFT ) || defined( SHADOWMAP_TYPE_VSM )
				vec2 offset = vec2( - 1, 1 ) * shadowRadius * texelSize.y;
				shadow = (
					texture2DCompare( shadowMap, cubeToUV( bd3D + offset.xyy, texelSize.y ), dp ) +
					texture2DCompare( shadowMap, cubeToUV( bd3D + offset.yyy, texelSize.y ), dp ) +
					texture2DCompare( shadowMap, cubeToUV( bd3D + offset.xyx, texelSize.y ), dp ) +
					texture2DCompare( shadowMap, cubeToUV( bd3D + offset.yyx, texelSize.y ), dp ) +
					texture2DCompare( shadowMap, cubeToUV( bd3D, texelSize.y ), dp ) +
					texture2DCompare( shadowMap, cubeToUV( bd3D + offset.xxy, texelSize.y ), dp ) +
					texture2DCompare( shadowMap, cubeToUV( bd3D + offset.yxy, texelSize.y ), dp ) +
					texture2DCompare( shadowMap, cubeToUV( bd3D + offset.xxx, texelSize.y ), dp ) +
					texture2DCompare( shadowMap, cubeToUV( bd3D + offset.yxx, texelSize.y ), dp )
				) * ( 1.0 / 9.0 );
			#else
				shadow = texture2DCompare( shadowMap, cubeToUV( bd3D, texelSize.y ), dp );
			#endif
		}
		return mix( 1.0, shadow, shadowIntensity );
	}
#endif`,h_=`#if NUM_SPOT_LIGHT_COORDS > 0
	uniform mat4 spotLightMatrix[ NUM_SPOT_LIGHT_COORDS ];
	varying vec4 vSpotLightCoord[ NUM_SPOT_LIGHT_COORDS ];
#endif
#ifdef USE_SHADOWMAP
	#if NUM_DIR_LIGHT_SHADOWS > 0
		uniform mat4 directionalShadowMatrix[ NUM_DIR_LIGHT_SHADOWS ];
		varying vec4 vDirectionalShadowCoord[ NUM_DIR_LIGHT_SHADOWS ];
		struct DirectionalLightShadow {
			float shadowIntensity;
			float shadowBias;
			float shadowNormalBias;
			float shadowRadius;
			vec2 shadowMapSize;
		};
		uniform DirectionalLightShadow directionalLightShadows[ NUM_DIR_LIGHT_SHADOWS ];
	#endif
	#if NUM_SPOT_LIGHT_SHADOWS > 0
		struct SpotLightShadow {
			float shadowIntensity;
			float shadowBias;
			float shadowNormalBias;
			float shadowRadius;
			vec2 shadowMapSize;
		};
		uniform SpotLightShadow spotLightShadows[ NUM_SPOT_LIGHT_SHADOWS ];
	#endif
	#if NUM_POINT_LIGHT_SHADOWS > 0
		uniform mat4 pointShadowMatrix[ NUM_POINT_LIGHT_SHADOWS ];
		varying vec4 vPointShadowCoord[ NUM_POINT_LIGHT_SHADOWS ];
		struct PointLightShadow {
			float shadowIntensity;
			float shadowBias;
			float shadowNormalBias;
			float shadowRadius;
			vec2 shadowMapSize;
			float shadowCameraNear;
			float shadowCameraFar;
		};
		uniform PointLightShadow pointLightShadows[ NUM_POINT_LIGHT_SHADOWS ];
	#endif
#endif`,u_=`#if ( defined( USE_SHADOWMAP ) && ( NUM_DIR_LIGHT_SHADOWS > 0 || NUM_POINT_LIGHT_SHADOWS > 0 ) ) || ( NUM_SPOT_LIGHT_COORDS > 0 )
	vec3 shadowWorldNormal = inverseTransformDirection( transformedNormal, viewMatrix );
	vec4 shadowWorldPosition;
#endif
#if defined( USE_SHADOWMAP )
	#if NUM_DIR_LIGHT_SHADOWS > 0
		#pragma unroll_loop_start
		for ( int i = 0; i < NUM_DIR_LIGHT_SHADOWS; i ++ ) {
			shadowWorldPosition = worldPosition + vec4( shadowWorldNormal * directionalLightShadows[ i ].shadowNormalBias, 0 );
			vDirectionalShadowCoord[ i ] = directionalShadowMatrix[ i ] * shadowWorldPosition;
		}
		#pragma unroll_loop_end
	#endif
	#if NUM_POINT_LIGHT_SHADOWS > 0
		#pragma unroll_loop_start
		for ( int i = 0; i < NUM_POINT_LIGHT_SHADOWS; i ++ ) {
			shadowWorldPosition = worldPosition + vec4( shadowWorldNormal * pointLightShadows[ i ].shadowNormalBias, 0 );
			vPointShadowCoord[ i ] = pointShadowMatrix[ i ] * shadowWorldPosition;
		}
		#pragma unroll_loop_end
	#endif
#endif
#if NUM_SPOT_LIGHT_COORDS > 0
	#pragma unroll_loop_start
	for ( int i = 0; i < NUM_SPOT_LIGHT_COORDS; i ++ ) {
		shadowWorldPosition = worldPosition;
		#if ( defined( USE_SHADOWMAP ) && UNROLLED_LOOP_INDEX < NUM_SPOT_LIGHT_SHADOWS )
			shadowWorldPosition.xyz += shadowWorldNormal * spotLightShadows[ i ].shadowNormalBias;
		#endif
		vSpotLightCoord[ i ] = spotLightMatrix[ i ] * shadowWorldPosition;
	}
	#pragma unroll_loop_end
#endif`,d_=`float getShadowMask() {
	float shadow = 1.0;
	#ifdef USE_SHADOWMAP
	#if NUM_DIR_LIGHT_SHADOWS > 0
	DirectionalLightShadow directionalLight;
	#pragma unroll_loop_start
	for ( int i = 0; i < NUM_DIR_LIGHT_SHADOWS; i ++ ) {
		directionalLight = directionalLightShadows[ i ];
		shadow *= receiveShadow ? getShadow( directionalShadowMap[ i ], directionalLight.shadowMapSize, directionalLight.shadowIntensity, directionalLight.shadowBias, directionalLight.shadowRadius, vDirectionalShadowCoord[ i ] ) : 1.0;
	}
	#pragma unroll_loop_end
	#endif
	#if NUM_SPOT_LIGHT_SHADOWS > 0
	SpotLightShadow spotLight;
	#pragma unroll_loop_start
	for ( int i = 0; i < NUM_SPOT_LIGHT_SHADOWS; i ++ ) {
		spotLight = spotLightShadows[ i ];
		shadow *= receiveShadow ? getShadow( spotShadowMap[ i ], spotLight.shadowMapSize, spotLight.shadowIntensity, spotLight.shadowBias, spotLight.shadowRadius, vSpotLightCoord[ i ] ) : 1.0;
	}
	#pragma unroll_loop_end
	#endif
	#if NUM_POINT_LIGHT_SHADOWS > 0
	PointLightShadow pointLight;
	#pragma unroll_loop_start
	for ( int i = 0; i < NUM_POINT_LIGHT_SHADOWS; i ++ ) {
		pointLight = pointLightShadows[ i ];
		shadow *= receiveShadow ? getPointShadow( pointShadowMap[ i ], pointLight.shadowMapSize, pointLight.shadowIntensity, pointLight.shadowBias, pointLight.shadowRadius, vPointShadowCoord[ i ], pointLight.shadowCameraNear, pointLight.shadowCameraFar ) : 1.0;
	}
	#pragma unroll_loop_end
	#endif
	#endif
	return shadow;
}`,f_=`#ifdef USE_SKINNING
	mat4 boneMatX = getBoneMatrix( skinIndex.x );
	mat4 boneMatY = getBoneMatrix( skinIndex.y );
	mat4 boneMatZ = getBoneMatrix( skinIndex.z );
	mat4 boneMatW = getBoneMatrix( skinIndex.w );
#endif`,p_=`#ifdef USE_SKINNING
	uniform mat4 bindMatrix;
	uniform mat4 bindMatrixInverse;
	uniform highp sampler2D boneTexture;
	mat4 getBoneMatrix( const in float i ) {
		int size = textureSize( boneTexture, 0 ).x;
		int j = int( i ) * 4;
		int x = j % size;
		int y = j / size;
		vec4 v1 = texelFetch( boneTexture, ivec2( x, y ), 0 );
		vec4 v2 = texelFetch( boneTexture, ivec2( x + 1, y ), 0 );
		vec4 v3 = texelFetch( boneTexture, ivec2( x + 2, y ), 0 );
		vec4 v4 = texelFetch( boneTexture, ivec2( x + 3, y ), 0 );
		return mat4( v1, v2, v3, v4 );
	}
#endif`,m_=`#ifdef USE_SKINNING
	vec4 skinVertex = bindMatrix * vec4( transformed, 1.0 );
	vec4 skinned = vec4( 0.0 );
	skinned += boneMatX * skinVertex * skinWeight.x;
	skinned += boneMatY * skinVertex * skinWeight.y;
	skinned += boneMatZ * skinVertex * skinWeight.z;
	skinned += boneMatW * skinVertex * skinWeight.w;
	transformed = ( bindMatrixInverse * skinned ).xyz;
#endif`,g_=`#ifdef USE_SKINNING
	mat4 skinMatrix = mat4( 0.0 );
	skinMatrix += skinWeight.x * boneMatX;
	skinMatrix += skinWeight.y * boneMatY;
	skinMatrix += skinWeight.z * boneMatZ;
	skinMatrix += skinWeight.w * boneMatW;
	skinMatrix = bindMatrixInverse * skinMatrix * bindMatrix;
	objectNormal = vec4( skinMatrix * vec4( objectNormal, 0.0 ) ).xyz;
	#ifdef USE_TANGENT
		objectTangent = vec4( skinMatrix * vec4( objectTangent, 0.0 ) ).xyz;
	#endif
#endif`,__=`float specularStrength;
#ifdef USE_SPECULARMAP
	vec4 texelSpecular = texture2D( specularMap, vSpecularMapUv );
	specularStrength = texelSpecular.r;
#else
	specularStrength = 1.0;
#endif`,x_=`#ifdef USE_SPECULARMAP
	uniform sampler2D specularMap;
#endif`,v_=`#if defined( TONE_MAPPING )
	gl_FragColor.rgb = toneMapping( gl_FragColor.rgb );
#endif`,y_=`#ifndef saturate
#define saturate( a ) clamp( a, 0.0, 1.0 )
#endif
uniform float toneMappingExposure;
vec3 LinearToneMapping( vec3 color ) {
	return saturate( toneMappingExposure * color );
}
vec3 ReinhardToneMapping( vec3 color ) {
	color *= toneMappingExposure;
	return saturate( color / ( vec3( 1.0 ) + color ) );
}
vec3 CineonToneMapping( vec3 color ) {
	color *= toneMappingExposure;
	color = max( vec3( 0.0 ), color - 0.004 );
	return pow( ( color * ( 6.2 * color + 0.5 ) ) / ( color * ( 6.2 * color + 1.7 ) + 0.06 ), vec3( 2.2 ) );
}
vec3 RRTAndODTFit( vec3 v ) {
	vec3 a = v * ( v + 0.0245786 ) - 0.000090537;
	vec3 b = v * ( 0.983729 * v + 0.4329510 ) + 0.238081;
	return a / b;
}
vec3 ACESFilmicToneMapping( vec3 color ) {
	const mat3 ACESInputMat = mat3(
		vec3( 0.59719, 0.07600, 0.02840 ),		vec3( 0.35458, 0.90834, 0.13383 ),
		vec3( 0.04823, 0.01566, 0.83777 )
	);
	const mat3 ACESOutputMat = mat3(
		vec3(  1.60475, -0.10208, -0.00327 ),		vec3( -0.53108,  1.10813, -0.07276 ),
		vec3( -0.07367, -0.00605,  1.07602 )
	);
	color *= toneMappingExposure / 0.6;
	color = ACESInputMat * color;
	color = RRTAndODTFit( color );
	color = ACESOutputMat * color;
	return saturate( color );
}
const mat3 LINEAR_REC2020_TO_LINEAR_SRGB = mat3(
	vec3( 1.6605, - 0.1246, - 0.0182 ),
	vec3( - 0.5876, 1.1329, - 0.1006 ),
	vec3( - 0.0728, - 0.0083, 1.1187 )
);
const mat3 LINEAR_SRGB_TO_LINEAR_REC2020 = mat3(
	vec3( 0.6274, 0.0691, 0.0164 ),
	vec3( 0.3293, 0.9195, 0.0880 ),
	vec3( 0.0433, 0.0113, 0.8956 )
);
vec3 agxDefaultContrastApprox( vec3 x ) {
	vec3 x2 = x * x;
	vec3 x4 = x2 * x2;
	return + 15.5 * x4 * x2
		- 40.14 * x4 * x
		+ 31.96 * x4
		- 6.868 * x2 * x
		+ 0.4298 * x2
		+ 0.1191 * x
		- 0.00232;
}
vec3 AgXToneMapping( vec3 color ) {
	const mat3 AgXInsetMatrix = mat3(
		vec3( 0.856627153315983, 0.137318972929847, 0.11189821299995 ),
		vec3( 0.0951212405381588, 0.761241990602591, 0.0767994186031903 ),
		vec3( 0.0482516061458583, 0.101439036467562, 0.811302368396859 )
	);
	const mat3 AgXOutsetMatrix = mat3(
		vec3( 1.1271005818144368, - 0.1413297634984383, - 0.14132976349843826 ),
		vec3( - 0.11060664309660323, 1.157823702216272, - 0.11060664309660294 ),
		vec3( - 0.016493938717834573, - 0.016493938717834257, 1.2519364065950405 )
	);
	const float AgxMinEv = - 12.47393;	const float AgxMaxEv = 4.026069;
	color *= toneMappingExposure;
	color = LINEAR_SRGB_TO_LINEAR_REC2020 * color;
	color = AgXInsetMatrix * color;
	color = max( color, 1e-10 );	color = log2( color );
	color = ( color - AgxMinEv ) / ( AgxMaxEv - AgxMinEv );
	color = clamp( color, 0.0, 1.0 );
	color = agxDefaultContrastApprox( color );
	color = AgXOutsetMatrix * color;
	color = pow( max( vec3( 0.0 ), color ), vec3( 2.2 ) );
	color = LINEAR_REC2020_TO_LINEAR_SRGB * color;
	color = clamp( color, 0.0, 1.0 );
	return color;
}
vec3 NeutralToneMapping( vec3 color ) {
	const float StartCompression = 0.8 - 0.04;
	const float Desaturation = 0.15;
	color *= toneMappingExposure;
	float x = min( color.r, min( color.g, color.b ) );
	float offset = x < 0.08 ? x - 6.25 * x * x : 0.04;
	color -= offset;
	float peak = max( color.r, max( color.g, color.b ) );
	if ( peak < StartCompression ) return color;
	float d = 1. - StartCompression;
	float newPeak = 1. - d * d / ( peak + d - StartCompression );
	color *= newPeak / peak;
	float g = 1. - 1. / ( Desaturation * ( peak - newPeak ) + 1. );
	return mix( color, vec3( newPeak ), g );
}
vec3 CustomToneMapping( vec3 color ) { return color; }`,M_=`#ifdef USE_TRANSMISSION
	material.transmission = transmission;
	material.transmissionAlpha = 1.0;
	material.thickness = thickness;
	material.attenuationDistance = attenuationDistance;
	material.attenuationColor = attenuationColor;
	#ifdef USE_TRANSMISSIONMAP
		material.transmission *= texture2D( transmissionMap, vTransmissionMapUv ).r;
	#endif
	#ifdef USE_THICKNESSMAP
		material.thickness *= texture2D( thicknessMap, vThicknessMapUv ).g;
	#endif
	vec3 pos = vWorldPosition;
	vec3 v = normalize( cameraPosition - pos );
	vec3 n = inverseTransformDirection( normal, viewMatrix );
	vec4 transmitted = getIBLVolumeRefraction(
		n, v, material.roughness, material.diffuseColor, material.specularColor, material.specularF90,
		pos, modelMatrix, viewMatrix, projectionMatrix, material.dispersion, material.ior, material.thickness,
		material.attenuationColor, material.attenuationDistance );
	material.transmissionAlpha = mix( material.transmissionAlpha, transmitted.a, material.transmission );
	totalDiffuse = mix( totalDiffuse, transmitted.rgb, material.transmission );
#endif`,S_=`#ifdef USE_TRANSMISSION
	uniform float transmission;
	uniform float thickness;
	uniform float attenuationDistance;
	uniform vec3 attenuationColor;
	#ifdef USE_TRANSMISSIONMAP
		uniform sampler2D transmissionMap;
	#endif
	#ifdef USE_THICKNESSMAP
		uniform sampler2D thicknessMap;
	#endif
	uniform vec2 transmissionSamplerSize;
	uniform sampler2D transmissionSamplerMap;
	uniform mat4 modelMatrix;
	uniform mat4 projectionMatrix;
	varying vec3 vWorldPosition;
	float w0( float a ) {
		return ( 1.0 / 6.0 ) * ( a * ( a * ( - a + 3.0 ) - 3.0 ) + 1.0 );
	}
	float w1( float a ) {
		return ( 1.0 / 6.0 ) * ( a *  a * ( 3.0 * a - 6.0 ) + 4.0 );
	}
	float w2( float a ){
		return ( 1.0 / 6.0 ) * ( a * ( a * ( - 3.0 * a + 3.0 ) + 3.0 ) + 1.0 );
	}
	float w3( float a ) {
		return ( 1.0 / 6.0 ) * ( a * a * a );
	}
	float g0( float a ) {
		return w0( a ) + w1( a );
	}
	float g1( float a ) {
		return w2( a ) + w3( a );
	}
	float h0( float a ) {
		return - 1.0 + w1( a ) / ( w0( a ) + w1( a ) );
	}
	float h1( float a ) {
		return 1.0 + w3( a ) / ( w2( a ) + w3( a ) );
	}
	vec4 bicubic( sampler2D tex, vec2 uv, vec4 texelSize, float lod ) {
		uv = uv * texelSize.zw + 0.5;
		vec2 iuv = floor( uv );
		vec2 fuv = fract( uv );
		float g0x = g0( fuv.x );
		float g1x = g1( fuv.x );
		float h0x = h0( fuv.x );
		float h1x = h1( fuv.x );
		float h0y = h0( fuv.y );
		float h1y = h1( fuv.y );
		vec2 p0 = ( vec2( iuv.x + h0x, iuv.y + h0y ) - 0.5 ) * texelSize.xy;
		vec2 p1 = ( vec2( iuv.x + h1x, iuv.y + h0y ) - 0.5 ) * texelSize.xy;
		vec2 p2 = ( vec2( iuv.x + h0x, iuv.y + h1y ) - 0.5 ) * texelSize.xy;
		vec2 p3 = ( vec2( iuv.x + h1x, iuv.y + h1y ) - 0.5 ) * texelSize.xy;
		return g0( fuv.y ) * ( g0x * textureLod( tex, p0, lod ) + g1x * textureLod( tex, p1, lod ) ) +
			g1( fuv.y ) * ( g0x * textureLod( tex, p2, lod ) + g1x * textureLod( tex, p3, lod ) );
	}
	vec4 textureBicubic( sampler2D sampler, vec2 uv, float lod ) {
		vec2 fLodSize = vec2( textureSize( sampler, int( lod ) ) );
		vec2 cLodSize = vec2( textureSize( sampler, int( lod + 1.0 ) ) );
		vec2 fLodSizeInv = 1.0 / fLodSize;
		vec2 cLodSizeInv = 1.0 / cLodSize;
		vec4 fSample = bicubic( sampler, uv, vec4( fLodSizeInv, fLodSize ), floor( lod ) );
		vec4 cSample = bicubic( sampler, uv, vec4( cLodSizeInv, cLodSize ), ceil( lod ) );
		return mix( fSample, cSample, fract( lod ) );
	}
	vec3 getVolumeTransmissionRay( const in vec3 n, const in vec3 v, const in float thickness, const in float ior, const in mat4 modelMatrix ) {
		vec3 refractionVector = refract( - v, normalize( n ), 1.0 / ior );
		vec3 modelScale;
		modelScale.x = length( vec3( modelMatrix[ 0 ].xyz ) );
		modelScale.y = length( vec3( modelMatrix[ 1 ].xyz ) );
		modelScale.z = length( vec3( modelMatrix[ 2 ].xyz ) );
		return normalize( refractionVector ) * thickness * modelScale;
	}
	float applyIorToRoughness( const in float roughness, const in float ior ) {
		return roughness * clamp( ior * 2.0 - 2.0, 0.0, 1.0 );
	}
	vec4 getTransmissionSample( const in vec2 fragCoord, const in float roughness, const in float ior ) {
		float lod = log2( transmissionSamplerSize.x ) * applyIorToRoughness( roughness, ior );
		return textureBicubic( transmissionSamplerMap, fragCoord.xy, lod );
	}
	vec3 volumeAttenuation( const in float transmissionDistance, const in vec3 attenuationColor, const in float attenuationDistance ) {
		if ( isinf( attenuationDistance ) ) {
			return vec3( 1.0 );
		} else {
			vec3 attenuationCoefficient = -log( attenuationColor ) / attenuationDistance;
			vec3 transmittance = exp( - attenuationCoefficient * transmissionDistance );			return transmittance;
		}
	}
	vec4 getIBLVolumeRefraction( const in vec3 n, const in vec3 v, const in float roughness, const in vec3 diffuseColor,
		const in vec3 specularColor, const in float specularF90, const in vec3 position, const in mat4 modelMatrix,
		const in mat4 viewMatrix, const in mat4 projMatrix, const in float dispersion, const in float ior, const in float thickness,
		const in vec3 attenuationColor, const in float attenuationDistance ) {
		vec4 transmittedLight;
		vec3 transmittance;
		#ifdef USE_DISPERSION
			float halfSpread = ( ior - 1.0 ) * 0.025 * dispersion;
			vec3 iors = vec3( ior - halfSpread, ior, ior + halfSpread );
			for ( int i = 0; i < 3; i ++ ) {
				vec3 transmissionRay = getVolumeTransmissionRay( n, v, thickness, iors[ i ], modelMatrix );
				vec3 refractedRayExit = position + transmissionRay;
				vec4 ndcPos = projMatrix * viewMatrix * vec4( refractedRayExit, 1.0 );
				vec2 refractionCoords = ndcPos.xy / ndcPos.w;
				refractionCoords += 1.0;
				refractionCoords /= 2.0;
				vec4 transmissionSample = getTransmissionSample( refractionCoords, roughness, iors[ i ] );
				transmittedLight[ i ] = transmissionSample[ i ];
				transmittedLight.a += transmissionSample.a;
				transmittance[ i ] = diffuseColor[ i ] * volumeAttenuation( length( transmissionRay ), attenuationColor, attenuationDistance )[ i ];
			}
			transmittedLight.a /= 3.0;
		#else
			vec3 transmissionRay = getVolumeTransmissionRay( n, v, thickness, ior, modelMatrix );
			vec3 refractedRayExit = position + transmissionRay;
			vec4 ndcPos = projMatrix * viewMatrix * vec4( refractedRayExit, 1.0 );
			vec2 refractionCoords = ndcPos.xy / ndcPos.w;
			refractionCoords += 1.0;
			refractionCoords /= 2.0;
			transmittedLight = getTransmissionSample( refractionCoords, roughness, ior );
			transmittance = diffuseColor * volumeAttenuation( length( transmissionRay ), attenuationColor, attenuationDistance );
		#endif
		vec3 attenuatedColor = transmittance * transmittedLight.rgb;
		vec3 F = EnvironmentBRDF( n, v, specularColor, specularF90, roughness );
		float transmittanceFactor = ( transmittance.r + transmittance.g + transmittance.b ) / 3.0;
		return vec4( ( 1.0 - F ) * attenuatedColor, 1.0 - ( 1.0 - transmittedLight.a ) * transmittanceFactor );
	}
#endif`,b_=`#if defined( USE_UV ) || defined( USE_ANISOTROPY )
	varying vec2 vUv;
#endif
#ifdef USE_MAP
	varying vec2 vMapUv;
#endif
#ifdef USE_ALPHAMAP
	varying vec2 vAlphaMapUv;
#endif
#ifdef USE_LIGHTMAP
	varying vec2 vLightMapUv;
#endif
#ifdef USE_AOMAP
	varying vec2 vAoMapUv;
#endif
#ifdef USE_BUMPMAP
	varying vec2 vBumpMapUv;
#endif
#ifdef USE_NORMALMAP
	varying vec2 vNormalMapUv;
#endif
#ifdef USE_EMISSIVEMAP
	varying vec2 vEmissiveMapUv;
#endif
#ifdef USE_METALNESSMAP
	varying vec2 vMetalnessMapUv;
#endif
#ifdef USE_ROUGHNESSMAP
	varying vec2 vRoughnessMapUv;
#endif
#ifdef USE_ANISOTROPYMAP
	varying vec2 vAnisotropyMapUv;
#endif
#ifdef USE_CLEARCOATMAP
	varying vec2 vClearcoatMapUv;
#endif
#ifdef USE_CLEARCOAT_NORMALMAP
	varying vec2 vClearcoatNormalMapUv;
#endif
#ifdef USE_CLEARCOAT_ROUGHNESSMAP
	varying vec2 vClearcoatRoughnessMapUv;
#endif
#ifdef USE_IRIDESCENCEMAP
	varying vec2 vIridescenceMapUv;
#endif
#ifdef USE_IRIDESCENCE_THICKNESSMAP
	varying vec2 vIridescenceThicknessMapUv;
#endif
#ifdef USE_SHEEN_COLORMAP
	varying vec2 vSheenColorMapUv;
#endif
#ifdef USE_SHEEN_ROUGHNESSMAP
	varying vec2 vSheenRoughnessMapUv;
#endif
#ifdef USE_SPECULARMAP
	varying vec2 vSpecularMapUv;
#endif
#ifdef USE_SPECULAR_COLORMAP
	varying vec2 vSpecularColorMapUv;
#endif
#ifdef USE_SPECULAR_INTENSITYMAP
	varying vec2 vSpecularIntensityMapUv;
#endif
#ifdef USE_TRANSMISSIONMAP
	uniform mat3 transmissionMapTransform;
	varying vec2 vTransmissionMapUv;
#endif
#ifdef USE_THICKNESSMAP
	uniform mat3 thicknessMapTransform;
	varying vec2 vThicknessMapUv;
#endif`,T_=`#if defined( USE_UV ) || defined( USE_ANISOTROPY )
	varying vec2 vUv;
#endif
#ifdef USE_MAP
	uniform mat3 mapTransform;
	varying vec2 vMapUv;
#endif
#ifdef USE_ALPHAMAP
	uniform mat3 alphaMapTransform;
	varying vec2 vAlphaMapUv;
#endif
#ifdef USE_LIGHTMAP
	uniform mat3 lightMapTransform;
	varying vec2 vLightMapUv;
#endif
#ifdef USE_AOMAP
	uniform mat3 aoMapTransform;
	varying vec2 vAoMapUv;
#endif
#ifdef USE_BUMPMAP
	uniform mat3 bumpMapTransform;
	varying vec2 vBumpMapUv;
#endif
#ifdef USE_NORMALMAP
	uniform mat3 normalMapTransform;
	varying vec2 vNormalMapUv;
#endif
#ifdef USE_DISPLACEMENTMAP
	uniform mat3 displacementMapTransform;
	varying vec2 vDisplacementMapUv;
#endif
#ifdef USE_EMISSIVEMAP
	uniform mat3 emissiveMapTransform;
	varying vec2 vEmissiveMapUv;
#endif
#ifdef USE_METALNESSMAP
	uniform mat3 metalnessMapTransform;
	varying vec2 vMetalnessMapUv;
#endif
#ifdef USE_ROUGHNESSMAP
	uniform mat3 roughnessMapTransform;
	varying vec2 vRoughnessMapUv;
#endif
#ifdef USE_ANISOTROPYMAP
	uniform mat3 anisotropyMapTransform;
	varying vec2 vAnisotropyMapUv;
#endif
#ifdef USE_CLEARCOATMAP
	uniform mat3 clearcoatMapTransform;
	varying vec2 vClearcoatMapUv;
#endif
#ifdef USE_CLEARCOAT_NORMALMAP
	uniform mat3 clearcoatNormalMapTransform;
	varying vec2 vClearcoatNormalMapUv;
#endif
#ifdef USE_CLEARCOAT_ROUGHNESSMAP
	uniform mat3 clearcoatRoughnessMapTransform;
	varying vec2 vClearcoatRoughnessMapUv;
#endif
#ifdef USE_SHEEN_COLORMAP
	uniform mat3 sheenColorMapTransform;
	varying vec2 vSheenColorMapUv;
#endif
#ifdef USE_SHEEN_ROUGHNESSMAP
	uniform mat3 sheenRoughnessMapTransform;
	varying vec2 vSheenRoughnessMapUv;
#endif
#ifdef USE_IRIDESCENCEMAP
	uniform mat3 iridescenceMapTransform;
	varying vec2 vIridescenceMapUv;
#endif
#ifdef USE_IRIDESCENCE_THICKNESSMAP
	uniform mat3 iridescenceThicknessMapTransform;
	varying vec2 vIridescenceThicknessMapUv;
#endif
#ifdef USE_SPECULARMAP
	uniform mat3 specularMapTransform;
	varying vec2 vSpecularMapUv;
#endif
#ifdef USE_SPECULAR_COLORMAP
	uniform mat3 specularColorMapTransform;
	varying vec2 vSpecularColorMapUv;
#endif
#ifdef USE_SPECULAR_INTENSITYMAP
	uniform mat3 specularIntensityMapTransform;
	varying vec2 vSpecularIntensityMapUv;
#endif
#ifdef USE_TRANSMISSIONMAP
	uniform mat3 transmissionMapTransform;
	varying vec2 vTransmissionMapUv;
#endif
#ifdef USE_THICKNESSMAP
	uniform mat3 thicknessMapTransform;
	varying vec2 vThicknessMapUv;
#endif`,E_=`#if defined( USE_UV ) || defined( USE_ANISOTROPY )
	vUv = vec3( uv, 1 ).xy;
#endif
#ifdef USE_MAP
	vMapUv = ( mapTransform * vec3( MAP_UV, 1 ) ).xy;
#endif
#ifdef USE_ALPHAMAP
	vAlphaMapUv = ( alphaMapTransform * vec3( ALPHAMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_LIGHTMAP
	vLightMapUv = ( lightMapTransform * vec3( LIGHTMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_AOMAP
	vAoMapUv = ( aoMapTransform * vec3( AOMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_BUMPMAP
	vBumpMapUv = ( bumpMapTransform * vec3( BUMPMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_NORMALMAP
	vNormalMapUv = ( normalMapTransform * vec3( NORMALMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_DISPLACEMENTMAP
	vDisplacementMapUv = ( displacementMapTransform * vec3( DISPLACEMENTMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_EMISSIVEMAP
	vEmissiveMapUv = ( emissiveMapTransform * vec3( EMISSIVEMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_METALNESSMAP
	vMetalnessMapUv = ( metalnessMapTransform * vec3( METALNESSMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_ROUGHNESSMAP
	vRoughnessMapUv = ( roughnessMapTransform * vec3( ROUGHNESSMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_ANISOTROPYMAP
	vAnisotropyMapUv = ( anisotropyMapTransform * vec3( ANISOTROPYMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_CLEARCOATMAP
	vClearcoatMapUv = ( clearcoatMapTransform * vec3( CLEARCOATMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_CLEARCOAT_NORMALMAP
	vClearcoatNormalMapUv = ( clearcoatNormalMapTransform * vec3( CLEARCOAT_NORMALMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_CLEARCOAT_ROUGHNESSMAP
	vClearcoatRoughnessMapUv = ( clearcoatRoughnessMapTransform * vec3( CLEARCOAT_ROUGHNESSMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_IRIDESCENCEMAP
	vIridescenceMapUv = ( iridescenceMapTransform * vec3( IRIDESCENCEMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_IRIDESCENCE_THICKNESSMAP
	vIridescenceThicknessMapUv = ( iridescenceThicknessMapTransform * vec3( IRIDESCENCE_THICKNESSMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_SHEEN_COLORMAP
	vSheenColorMapUv = ( sheenColorMapTransform * vec3( SHEEN_COLORMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_SHEEN_ROUGHNESSMAP
	vSheenRoughnessMapUv = ( sheenRoughnessMapTransform * vec3( SHEEN_ROUGHNESSMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_SPECULARMAP
	vSpecularMapUv = ( specularMapTransform * vec3( SPECULARMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_SPECULAR_COLORMAP
	vSpecularColorMapUv = ( specularColorMapTransform * vec3( SPECULAR_COLORMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_SPECULAR_INTENSITYMAP
	vSpecularIntensityMapUv = ( specularIntensityMapTransform * vec3( SPECULAR_INTENSITYMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_TRANSMISSIONMAP
	vTransmissionMapUv = ( transmissionMapTransform * vec3( TRANSMISSIONMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_THICKNESSMAP
	vThicknessMapUv = ( thicknessMapTransform * vec3( THICKNESSMAP_UV, 1 ) ).xy;
#endif`,A_=`#if defined( USE_ENVMAP ) || defined( DISTANCE ) || defined ( USE_SHADOWMAP ) || defined ( USE_TRANSMISSION ) || NUM_SPOT_LIGHT_COORDS > 0
	vec4 worldPosition = vec4( transformed, 1.0 );
	#ifdef USE_BATCHING
		worldPosition = batchingMatrix * worldPosition;
	#endif
	#ifdef USE_INSTANCING
		worldPosition = instanceMatrix * worldPosition;
	#endif
	worldPosition = modelMatrix * worldPosition;
#endif`;const Me={alphahash_fragment:Cm,alphahash_pars_fragment:Rm,alphamap_fragment:Im,alphamap_pars_fragment:Pm,alphatest_fragment:Lm,alphatest_pars_fragment:Dm,aomap_fragment:Um,aomap_pars_fragment:Nm,batching_pars_vertex:Fm,batching_vertex:Om,begin_vertex:Bm,beginnormal_vertex:zm,bsdfs:km,iridescence_fragment:Vm,bumpmap_pars_fragment:Hm,clipping_planes_fragment:Gm,clipping_planes_pars_fragment:Wm,clipping_planes_pars_vertex:Xm,clipping_planes_vertex:qm,color_fragment:Ym,color_pars_fragment:Zm,color_pars_vertex:$m,color_vertex:Jm,common:Km,cube_uv_reflection_fragment:Qm,defaultnormal_vertex:jm,displacementmap_pars_vertex:tg,displacementmap_vertex:eg,emissivemap_fragment:ng,emissivemap_pars_fragment:ig,colorspace_fragment:sg,colorspace_pars_fragment:rg,envmap_fragment:ag,envmap_common_pars_fragment:og,envmap_pars_fragment:lg,envmap_pars_vertex:cg,envmap_physical_pars_fragment:yg,envmap_vertex:hg,fog_vertex:ug,fog_pars_vertex:dg,fog_fragment:fg,fog_pars_fragment:pg,gradientmap_pars_fragment:mg,lightmap_pars_fragment:gg,lights_lambert_fragment:_g,lights_lambert_pars_fragment:xg,lights_pars_begin:vg,lights_toon_fragment:Mg,lights_toon_pars_fragment:Sg,lights_phong_fragment:bg,lights_phong_pars_fragment:Tg,lights_physical_fragment:Eg,lights_physical_pars_fragment:Ag,lights_fragment_begin:wg,lights_fragment_maps:Cg,lights_fragment_end:Rg,logdepthbuf_fragment:Ig,logdepthbuf_pars_fragment:Pg,logdepthbuf_pars_vertex:Lg,logdepthbuf_vertex:Dg,map_fragment:Ug,map_pars_fragment:Ng,map_particle_fragment:Fg,map_particle_pars_fragment:Og,metalnessmap_fragment:Bg,metalnessmap_pars_fragment:zg,morphinstance_vertex:kg,morphcolor_vertex:Vg,morphnormal_vertex:Hg,morphtarget_pars_vertex:Gg,morphtarget_vertex:Wg,normal_fragment_begin:Xg,normal_fragment_maps:qg,normal_pars_fragment:Yg,normal_pars_vertex:Zg,normal_vertex:$g,normalmap_pars_fragment:Jg,clearcoat_normal_fragment_begin:Kg,clearcoat_normal_fragment_maps:Qg,clearcoat_pars_fragment:jg,iridescence_pars_fragment:t_,opaque_fragment:e_,packing:n_,premultiplied_alpha_fragment:i_,project_vertex:s_,dithering_fragment:r_,dithering_pars_fragment:a_,roughnessmap_fragment:o_,roughnessmap_pars_fragment:l_,shadowmap_pars_fragment:c_,shadowmap_pars_vertex:h_,shadowmap_vertex:u_,shadowmask_pars_fragment:d_,skinbase_vertex:f_,skinning_pars_vertex:p_,skinning_vertex:m_,skinnormal_vertex:g_,specularmap_fragment:__,specularmap_pars_fragment:x_,tonemapping_fragment:v_,tonemapping_pars_fragment:y_,transmission_fragment:M_,transmission_pars_fragment:S_,uv_pars_fragment:b_,uv_pars_vertex:T_,uv_vertex:E_,worldpos_vertex:A_,background_vert:`varying vec2 vUv;
uniform mat3 uvTransform;
void main() {
	vUv = ( uvTransform * vec3( uv, 1 ) ).xy;
	gl_Position = vec4( position.xy, 1.0, 1.0 );
}`,background_frag:`uniform sampler2D t2D;
uniform float backgroundIntensity;
varying vec2 vUv;
void main() {
	vec4 texColor = texture2D( t2D, vUv );
	#ifdef DECODE_VIDEO_TEXTURE
		texColor = vec4( mix( pow( texColor.rgb * 0.9478672986 + vec3( 0.0521327014 ), vec3( 2.4 ) ), texColor.rgb * 0.0773993808, vec3( lessThanEqual( texColor.rgb, vec3( 0.04045 ) ) ) ), texColor.w );
	#endif
	texColor.rgb *= backgroundIntensity;
	gl_FragColor = texColor;
	#include <tonemapping_fragment>
	#include <colorspace_fragment>
}`,backgroundCube_vert:`varying vec3 vWorldDirection;
#include <common>
void main() {
	vWorldDirection = transformDirection( position, modelMatrix );
	#include <begin_vertex>
	#include <project_vertex>
	gl_Position.z = gl_Position.w;
}`,backgroundCube_frag:`#ifdef ENVMAP_TYPE_CUBE
	uniform samplerCube envMap;
#elif defined( ENVMAP_TYPE_CUBE_UV )
	uniform sampler2D envMap;
#endif
uniform float flipEnvMap;
uniform float backgroundBlurriness;
uniform float backgroundIntensity;
uniform mat3 backgroundRotation;
varying vec3 vWorldDirection;
#include <cube_uv_reflection_fragment>
void main() {
	#ifdef ENVMAP_TYPE_CUBE
		vec4 texColor = textureCube( envMap, backgroundRotation * vec3( flipEnvMap * vWorldDirection.x, vWorldDirection.yz ) );
	#elif defined( ENVMAP_TYPE_CUBE_UV )
		vec4 texColor = textureCubeUV( envMap, backgroundRotation * vWorldDirection, backgroundBlurriness );
	#else
		vec4 texColor = vec4( 0.0, 0.0, 0.0, 1.0 );
	#endif
	texColor.rgb *= backgroundIntensity;
	gl_FragColor = texColor;
	#include <tonemapping_fragment>
	#include <colorspace_fragment>
}`,cube_vert:`varying vec3 vWorldDirection;
#include <common>
void main() {
	vWorldDirection = transformDirection( position, modelMatrix );
	#include <begin_vertex>
	#include <project_vertex>
	gl_Position.z = gl_Position.w;
}`,cube_frag:`uniform samplerCube tCube;
uniform float tFlip;
uniform float opacity;
varying vec3 vWorldDirection;
void main() {
	vec4 texColor = textureCube( tCube, vec3( tFlip * vWorldDirection.x, vWorldDirection.yz ) );
	gl_FragColor = texColor;
	gl_FragColor.a *= opacity;
	#include <tonemapping_fragment>
	#include <colorspace_fragment>
}`,depth_vert:`#include <common>
#include <batching_pars_vertex>
#include <uv_pars_vertex>
#include <displacementmap_pars_vertex>
#include <morphtarget_pars_vertex>
#include <skinning_pars_vertex>
#include <logdepthbuf_pars_vertex>
#include <clipping_planes_pars_vertex>
varying vec2 vHighPrecisionZW;
void main() {
	#include <uv_vertex>
	#include <batching_vertex>
	#include <skinbase_vertex>
	#include <morphinstance_vertex>
	#ifdef USE_DISPLACEMENTMAP
		#include <beginnormal_vertex>
		#include <morphnormal_vertex>
		#include <skinnormal_vertex>
	#endif
	#include <begin_vertex>
	#include <morphtarget_vertex>
	#include <skinning_vertex>
	#include <displacementmap_vertex>
	#include <project_vertex>
	#include <logdepthbuf_vertex>
	#include <clipping_planes_vertex>
	vHighPrecisionZW = gl_Position.zw;
}`,depth_frag:`#if DEPTH_PACKING == 3200
	uniform float opacity;
#endif
#include <common>
#include <packing>
#include <uv_pars_fragment>
#include <map_pars_fragment>
#include <alphamap_pars_fragment>
#include <alphatest_pars_fragment>
#include <alphahash_pars_fragment>
#include <logdepthbuf_pars_fragment>
#include <clipping_planes_pars_fragment>
varying vec2 vHighPrecisionZW;
void main() {
	vec4 diffuseColor = vec4( 1.0 );
	#include <clipping_planes_fragment>
	#if DEPTH_PACKING == 3200
		diffuseColor.a = opacity;
	#endif
	#include <map_fragment>
	#include <alphamap_fragment>
	#include <alphatest_fragment>
	#include <alphahash_fragment>
	#include <logdepthbuf_fragment>
	#ifdef USE_REVERSED_DEPTH_BUFFER
		float fragCoordZ = vHighPrecisionZW[ 0 ] / vHighPrecisionZW[ 1 ];
	#else
		float fragCoordZ = 0.5 * vHighPrecisionZW[ 0 ] / vHighPrecisionZW[ 1 ] + 0.5;
	#endif
	#if DEPTH_PACKING == 3200
		gl_FragColor = vec4( vec3( 1.0 - fragCoordZ ), opacity );
	#elif DEPTH_PACKING == 3201
		gl_FragColor = packDepthToRGBA( fragCoordZ );
	#elif DEPTH_PACKING == 3202
		gl_FragColor = vec4( packDepthToRGB( fragCoordZ ), 1.0 );
	#elif DEPTH_PACKING == 3203
		gl_FragColor = vec4( packDepthToRG( fragCoordZ ), 0.0, 1.0 );
	#endif
}`,distanceRGBA_vert:`#define DISTANCE
varying vec3 vWorldPosition;
#include <common>
#include <batching_pars_vertex>
#include <uv_pars_vertex>
#include <displacementmap_pars_vertex>
#include <morphtarget_pars_vertex>
#include <skinning_pars_vertex>
#include <clipping_planes_pars_vertex>
void main() {
	#include <uv_vertex>
	#include <batching_vertex>
	#include <skinbase_vertex>
	#include <morphinstance_vertex>
	#ifdef USE_DISPLACEMENTMAP
		#include <beginnormal_vertex>
		#include <morphnormal_vertex>
		#include <skinnormal_vertex>
	#endif
	#include <begin_vertex>
	#include <morphtarget_vertex>
	#include <skinning_vertex>
	#include <displacementmap_vertex>
	#include <project_vertex>
	#include <worldpos_vertex>
	#include <clipping_planes_vertex>
	vWorldPosition = worldPosition.xyz;
}`,distanceRGBA_frag:`#define DISTANCE
uniform vec3 referencePosition;
uniform float nearDistance;
uniform float farDistance;
varying vec3 vWorldPosition;
#include <common>
#include <packing>
#include <uv_pars_fragment>
#include <map_pars_fragment>
#include <alphamap_pars_fragment>
#include <alphatest_pars_fragment>
#include <alphahash_pars_fragment>
#include <clipping_planes_pars_fragment>
void main () {
	vec4 diffuseColor = vec4( 1.0 );
	#include <clipping_planes_fragment>
	#include <map_fragment>
	#include <alphamap_fragment>
	#include <alphatest_fragment>
	#include <alphahash_fragment>
	float dist = length( vWorldPosition - referencePosition );
	dist = ( dist - nearDistance ) / ( farDistance - nearDistance );
	dist = saturate( dist );
	gl_FragColor = packDepthToRGBA( dist );
}`,equirect_vert:`varying vec3 vWorldDirection;
#include <common>
void main() {
	vWorldDirection = transformDirection( position, modelMatrix );
	#include <begin_vertex>
	#include <project_vertex>
}`,equirect_frag:`uniform sampler2D tEquirect;
varying vec3 vWorldDirection;
#include <common>
void main() {
	vec3 direction = normalize( vWorldDirection );
	vec2 sampleUV = equirectUv( direction );
	gl_FragColor = texture2D( tEquirect, sampleUV );
	#include <tonemapping_fragment>
	#include <colorspace_fragment>
}`,linedashed_vert:`uniform float scale;
attribute float lineDistance;
varying float vLineDistance;
#include <common>
#include <uv_pars_vertex>
#include <color_pars_vertex>
#include <fog_pars_vertex>
#include <morphtarget_pars_vertex>
#include <logdepthbuf_pars_vertex>
#include <clipping_planes_pars_vertex>
void main() {
	vLineDistance = scale * lineDistance;
	#include <uv_vertex>
	#include <color_vertex>
	#include <morphinstance_vertex>
	#include <morphcolor_vertex>
	#include <begin_vertex>
	#include <morphtarget_vertex>
	#include <project_vertex>
	#include <logdepthbuf_vertex>
	#include <clipping_planes_vertex>
	#include <fog_vertex>
}`,linedashed_frag:`uniform vec3 diffuse;
uniform float opacity;
uniform float dashSize;
uniform float totalSize;
varying float vLineDistance;
#include <common>
#include <color_pars_fragment>
#include <uv_pars_fragment>
#include <map_pars_fragment>
#include <fog_pars_fragment>
#include <logdepthbuf_pars_fragment>
#include <clipping_planes_pars_fragment>
void main() {
	vec4 diffuseColor = vec4( diffuse, opacity );
	#include <clipping_planes_fragment>
	if ( mod( vLineDistance, totalSize ) > dashSize ) {
		discard;
	}
	vec3 outgoingLight = vec3( 0.0 );
	#include <logdepthbuf_fragment>
	#include <map_fragment>
	#include <color_fragment>
	outgoingLight = diffuseColor.rgb;
	#include <opaque_fragment>
	#include <tonemapping_fragment>
	#include <colorspace_fragment>
	#include <fog_fragment>
	#include <premultiplied_alpha_fragment>
}`,meshbasic_vert:`#include <common>
#include <batching_pars_vertex>
#include <uv_pars_vertex>
#include <envmap_pars_vertex>
#include <color_pars_vertex>
#include <fog_pars_vertex>
#include <morphtarget_pars_vertex>
#include <skinning_pars_vertex>
#include <logdepthbuf_pars_vertex>
#include <clipping_planes_pars_vertex>
void main() {
	#include <uv_vertex>
	#include <color_vertex>
	#include <morphinstance_vertex>
	#include <morphcolor_vertex>
	#include <batching_vertex>
	#if defined ( USE_ENVMAP ) || defined ( USE_SKINNING )
		#include <beginnormal_vertex>
		#include <morphnormal_vertex>
		#include <skinbase_vertex>
		#include <skinnormal_vertex>
		#include <defaultnormal_vertex>
	#endif
	#include <begin_vertex>
	#include <morphtarget_vertex>
	#include <skinning_vertex>
	#include <project_vertex>
	#include <logdepthbuf_vertex>
	#include <clipping_planes_vertex>
	#include <worldpos_vertex>
	#include <envmap_vertex>
	#include <fog_vertex>
}`,meshbasic_frag:`uniform vec3 diffuse;
uniform float opacity;
#ifndef FLAT_SHADED
	varying vec3 vNormal;
#endif
#include <common>
#include <dithering_pars_fragment>
#include <color_pars_fragment>
#include <uv_pars_fragment>
#include <map_pars_fragment>
#include <alphamap_pars_fragment>
#include <alphatest_pars_fragment>
#include <alphahash_pars_fragment>
#include <aomap_pars_fragment>
#include <lightmap_pars_fragment>
#include <envmap_common_pars_fragment>
#include <envmap_pars_fragment>
#include <fog_pars_fragment>
#include <specularmap_pars_fragment>
#include <logdepthbuf_pars_fragment>
#include <clipping_planes_pars_fragment>
void main() {
	vec4 diffuseColor = vec4( diffuse, opacity );
	#include <clipping_planes_fragment>
	#include <logdepthbuf_fragment>
	#include <map_fragment>
	#include <color_fragment>
	#include <alphamap_fragment>
	#include <alphatest_fragment>
	#include <alphahash_fragment>
	#include <specularmap_fragment>
	ReflectedLight reflectedLight = ReflectedLight( vec3( 0.0 ), vec3( 0.0 ), vec3( 0.0 ), vec3( 0.0 ) );
	#ifdef USE_LIGHTMAP
		vec4 lightMapTexel = texture2D( lightMap, vLightMapUv );
		reflectedLight.indirectDiffuse += lightMapTexel.rgb * lightMapIntensity * RECIPROCAL_PI;
	#else
		reflectedLight.indirectDiffuse += vec3( 1.0 );
	#endif
	#include <aomap_fragment>
	reflectedLight.indirectDiffuse *= diffuseColor.rgb;
	vec3 outgoingLight = reflectedLight.indirectDiffuse;
	#include <envmap_fragment>
	#include <opaque_fragment>
	#include <tonemapping_fragment>
	#include <colorspace_fragment>
	#include <fog_fragment>
	#include <premultiplied_alpha_fragment>
	#include <dithering_fragment>
}`,meshlambert_vert:`#define LAMBERT
varying vec3 vViewPosition;
#include <common>
#include <batching_pars_vertex>
#include <uv_pars_vertex>
#include <displacementmap_pars_vertex>
#include <envmap_pars_vertex>
#include <color_pars_vertex>
#include <fog_pars_vertex>
#include <normal_pars_vertex>
#include <morphtarget_pars_vertex>
#include <skinning_pars_vertex>
#include <shadowmap_pars_vertex>
#include <logdepthbuf_pars_vertex>
#include <clipping_planes_pars_vertex>
void main() {
	#include <uv_vertex>
	#include <color_vertex>
	#include <morphinstance_vertex>
	#include <morphcolor_vertex>
	#include <batching_vertex>
	#include <beginnormal_vertex>
	#include <morphnormal_vertex>
	#include <skinbase_vertex>
	#include <skinnormal_vertex>
	#include <defaultnormal_vertex>
	#include <normal_vertex>
	#include <begin_vertex>
	#include <morphtarget_vertex>
	#include <skinning_vertex>
	#include <displacementmap_vertex>
	#include <project_vertex>
	#include <logdepthbuf_vertex>
	#include <clipping_planes_vertex>
	vViewPosition = - mvPosition.xyz;
	#include <worldpos_vertex>
	#include <envmap_vertex>
	#include <shadowmap_vertex>
	#include <fog_vertex>
}`,meshlambert_frag:`#define LAMBERT
uniform vec3 diffuse;
uniform vec3 emissive;
uniform float opacity;
#include <common>
#include <packing>
#include <dithering_pars_fragment>
#include <color_pars_fragment>
#include <uv_pars_fragment>
#include <map_pars_fragment>
#include <alphamap_pars_fragment>
#include <alphatest_pars_fragment>
#include <alphahash_pars_fragment>
#include <aomap_pars_fragment>
#include <lightmap_pars_fragment>
#include <emissivemap_pars_fragment>
#include <envmap_common_pars_fragment>
#include <envmap_pars_fragment>
#include <fog_pars_fragment>
#include <bsdfs>
#include <lights_pars_begin>
#include <normal_pars_fragment>
#include <lights_lambert_pars_fragment>
#include <shadowmap_pars_fragment>
#include <bumpmap_pars_fragment>
#include <normalmap_pars_fragment>
#include <specularmap_pars_fragment>
#include <logdepthbuf_pars_fragment>
#include <clipping_planes_pars_fragment>
void main() {
	vec4 diffuseColor = vec4( diffuse, opacity );
	#include <clipping_planes_fragment>
	ReflectedLight reflectedLight = ReflectedLight( vec3( 0.0 ), vec3( 0.0 ), vec3( 0.0 ), vec3( 0.0 ) );
	vec3 totalEmissiveRadiance = emissive;
	#include <logdepthbuf_fragment>
	#include <map_fragment>
	#include <color_fragment>
	#include <alphamap_fragment>
	#include <alphatest_fragment>
	#include <alphahash_fragment>
	#include <specularmap_fragment>
	#include <normal_fragment_begin>
	#include <normal_fragment_maps>
	#include <emissivemap_fragment>
	#include <lights_lambert_fragment>
	#include <lights_fragment_begin>
	#include <lights_fragment_maps>
	#include <lights_fragment_end>
	#include <aomap_fragment>
	vec3 outgoingLight = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse + totalEmissiveRadiance;
	#include <envmap_fragment>
	#include <opaque_fragment>
	#include <tonemapping_fragment>
	#include <colorspace_fragment>
	#include <fog_fragment>
	#include <premultiplied_alpha_fragment>
	#include <dithering_fragment>
}`,meshmatcap_vert:`#define MATCAP
varying vec3 vViewPosition;
#include <common>
#include <batching_pars_vertex>
#include <uv_pars_vertex>
#include <color_pars_vertex>
#include <displacementmap_pars_vertex>
#include <fog_pars_vertex>
#include <normal_pars_vertex>
#include <morphtarget_pars_vertex>
#include <skinning_pars_vertex>
#include <logdepthbuf_pars_vertex>
#include <clipping_planes_pars_vertex>
void main() {
	#include <uv_vertex>
	#include <color_vertex>
	#include <morphinstance_vertex>
	#include <morphcolor_vertex>
	#include <batching_vertex>
	#include <beginnormal_vertex>
	#include <morphnormal_vertex>
	#include <skinbase_vertex>
	#include <skinnormal_vertex>
	#include <defaultnormal_vertex>
	#include <normal_vertex>
	#include <begin_vertex>
	#include <morphtarget_vertex>
	#include <skinning_vertex>
	#include <displacementmap_vertex>
	#include <project_vertex>
	#include <logdepthbuf_vertex>
	#include <clipping_planes_vertex>
	#include <fog_vertex>
	vViewPosition = - mvPosition.xyz;
}`,meshmatcap_frag:`#define MATCAP
uniform vec3 diffuse;
uniform float opacity;
uniform sampler2D matcap;
varying vec3 vViewPosition;
#include <common>
#include <dithering_pars_fragment>
#include <color_pars_fragment>
#include <uv_pars_fragment>
#include <map_pars_fragment>
#include <alphamap_pars_fragment>
#include <alphatest_pars_fragment>
#include <alphahash_pars_fragment>
#include <fog_pars_fragment>
#include <normal_pars_fragment>
#include <bumpmap_pars_fragment>
#include <normalmap_pars_fragment>
#include <logdepthbuf_pars_fragment>
#include <clipping_planes_pars_fragment>
void main() {
	vec4 diffuseColor = vec4( diffuse, opacity );
	#include <clipping_planes_fragment>
	#include <logdepthbuf_fragment>
	#include <map_fragment>
	#include <color_fragment>
	#include <alphamap_fragment>
	#include <alphatest_fragment>
	#include <alphahash_fragment>
	#include <normal_fragment_begin>
	#include <normal_fragment_maps>
	vec3 viewDir = normalize( vViewPosition );
	vec3 x = normalize( vec3( viewDir.z, 0.0, - viewDir.x ) );
	vec3 y = cross( viewDir, x );
	vec2 uv = vec2( dot( x, normal ), dot( y, normal ) ) * 0.495 + 0.5;
	#ifdef USE_MATCAP
		vec4 matcapColor = texture2D( matcap, uv );
	#else
		vec4 matcapColor = vec4( vec3( mix( 0.2, 0.8, uv.y ) ), 1.0 );
	#endif
	vec3 outgoingLight = diffuseColor.rgb * matcapColor.rgb;
	#include <opaque_fragment>
	#include <tonemapping_fragment>
	#include <colorspace_fragment>
	#include <fog_fragment>
	#include <premultiplied_alpha_fragment>
	#include <dithering_fragment>
}`,meshnormal_vert:`#define NORMAL
#if defined( FLAT_SHADED ) || defined( USE_BUMPMAP ) || defined( USE_NORMALMAP_TANGENTSPACE )
	varying vec3 vViewPosition;
#endif
#include <common>
#include <batching_pars_vertex>
#include <uv_pars_vertex>
#include <displacementmap_pars_vertex>
#include <normal_pars_vertex>
#include <morphtarget_pars_vertex>
#include <skinning_pars_vertex>
#include <logdepthbuf_pars_vertex>
#include <clipping_planes_pars_vertex>
void main() {
	#include <uv_vertex>
	#include <batching_vertex>
	#include <beginnormal_vertex>
	#include <morphinstance_vertex>
	#include <morphnormal_vertex>
	#include <skinbase_vertex>
	#include <skinnormal_vertex>
	#include <defaultnormal_vertex>
	#include <normal_vertex>
	#include <begin_vertex>
	#include <morphtarget_vertex>
	#include <skinning_vertex>
	#include <displacementmap_vertex>
	#include <project_vertex>
	#include <logdepthbuf_vertex>
	#include <clipping_planes_vertex>
#if defined( FLAT_SHADED ) || defined( USE_BUMPMAP ) || defined( USE_NORMALMAP_TANGENTSPACE )
	vViewPosition = - mvPosition.xyz;
#endif
}`,meshnormal_frag:`#define NORMAL
uniform float opacity;
#if defined( FLAT_SHADED ) || defined( USE_BUMPMAP ) || defined( USE_NORMALMAP_TANGENTSPACE )
	varying vec3 vViewPosition;
#endif
#include <packing>
#include <uv_pars_fragment>
#include <normal_pars_fragment>
#include <bumpmap_pars_fragment>
#include <normalmap_pars_fragment>
#include <logdepthbuf_pars_fragment>
#include <clipping_planes_pars_fragment>
void main() {
	vec4 diffuseColor = vec4( 0.0, 0.0, 0.0, opacity );
	#include <clipping_planes_fragment>
	#include <logdepthbuf_fragment>
	#include <normal_fragment_begin>
	#include <normal_fragment_maps>
	gl_FragColor = vec4( packNormalToRGB( normal ), diffuseColor.a );
	#ifdef OPAQUE
		gl_FragColor.a = 1.0;
	#endif
}`,meshphong_vert:`#define PHONG
varying vec3 vViewPosition;
#include <common>
#include <batching_pars_vertex>
#include <uv_pars_vertex>
#include <displacementmap_pars_vertex>
#include <envmap_pars_vertex>
#include <color_pars_vertex>
#include <fog_pars_vertex>
#include <normal_pars_vertex>
#include <morphtarget_pars_vertex>
#include <skinning_pars_vertex>
#include <shadowmap_pars_vertex>
#include <logdepthbuf_pars_vertex>
#include <clipping_planes_pars_vertex>
void main() {
	#include <uv_vertex>
	#include <color_vertex>
	#include <morphcolor_vertex>
	#include <batching_vertex>
	#include <beginnormal_vertex>
	#include <morphinstance_vertex>
	#include <morphnormal_vertex>
	#include <skinbase_vertex>
	#include <skinnormal_vertex>
	#include <defaultnormal_vertex>
	#include <normal_vertex>
	#include <begin_vertex>
	#include <morphtarget_vertex>
	#include <skinning_vertex>
	#include <displacementmap_vertex>
	#include <project_vertex>
	#include <logdepthbuf_vertex>
	#include <clipping_planes_vertex>
	vViewPosition = - mvPosition.xyz;
	#include <worldpos_vertex>
	#include <envmap_vertex>
	#include <shadowmap_vertex>
	#include <fog_vertex>
}`,meshphong_frag:`#define PHONG
uniform vec3 diffuse;
uniform vec3 emissive;
uniform vec3 specular;
uniform float shininess;
uniform float opacity;
#include <common>
#include <packing>
#include <dithering_pars_fragment>
#include <color_pars_fragment>
#include <uv_pars_fragment>
#include <map_pars_fragment>
#include <alphamap_pars_fragment>
#include <alphatest_pars_fragment>
#include <alphahash_pars_fragment>
#include <aomap_pars_fragment>
#include <lightmap_pars_fragment>
#include <emissivemap_pars_fragment>
#include <envmap_common_pars_fragment>
#include <envmap_pars_fragment>
#include <fog_pars_fragment>
#include <bsdfs>
#include <lights_pars_begin>
#include <normal_pars_fragment>
#include <lights_phong_pars_fragment>
#include <shadowmap_pars_fragment>
#include <bumpmap_pars_fragment>
#include <normalmap_pars_fragment>
#include <specularmap_pars_fragment>
#include <logdepthbuf_pars_fragment>
#include <clipping_planes_pars_fragment>
void main() {
	vec4 diffuseColor = vec4( diffuse, opacity );
	#include <clipping_planes_fragment>
	ReflectedLight reflectedLight = ReflectedLight( vec3( 0.0 ), vec3( 0.0 ), vec3( 0.0 ), vec3( 0.0 ) );
	vec3 totalEmissiveRadiance = emissive;
	#include <logdepthbuf_fragment>
	#include <map_fragment>
	#include <color_fragment>
	#include <alphamap_fragment>
	#include <alphatest_fragment>
	#include <alphahash_fragment>
	#include <specularmap_fragment>
	#include <normal_fragment_begin>
	#include <normal_fragment_maps>
	#include <emissivemap_fragment>
	#include <lights_phong_fragment>
	#include <lights_fragment_begin>
	#include <lights_fragment_maps>
	#include <lights_fragment_end>
	#include <aomap_fragment>
	vec3 outgoingLight = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse + reflectedLight.directSpecular + reflectedLight.indirectSpecular + totalEmissiveRadiance;
	#include <envmap_fragment>
	#include <opaque_fragment>
	#include <tonemapping_fragment>
	#include <colorspace_fragment>
	#include <fog_fragment>
	#include <premultiplied_alpha_fragment>
	#include <dithering_fragment>
}`,meshphysical_vert:`#define STANDARD
varying vec3 vViewPosition;
#ifdef USE_TRANSMISSION
	varying vec3 vWorldPosition;
#endif
#include <common>
#include <batching_pars_vertex>
#include <uv_pars_vertex>
#include <displacementmap_pars_vertex>
#include <color_pars_vertex>
#include <fog_pars_vertex>
#include <normal_pars_vertex>
#include <morphtarget_pars_vertex>
#include <skinning_pars_vertex>
#include <shadowmap_pars_vertex>
#include <logdepthbuf_pars_vertex>
#include <clipping_planes_pars_vertex>
void main() {
	#include <uv_vertex>
	#include <color_vertex>
	#include <morphinstance_vertex>
	#include <morphcolor_vertex>
	#include <batching_vertex>
	#include <beginnormal_vertex>
	#include <morphnormal_vertex>
	#include <skinbase_vertex>
	#include <skinnormal_vertex>
	#include <defaultnormal_vertex>
	#include <normal_vertex>
	#include <begin_vertex>
	#include <morphtarget_vertex>
	#include <skinning_vertex>
	#include <displacementmap_vertex>
	#include <project_vertex>
	#include <logdepthbuf_vertex>
	#include <clipping_planes_vertex>
	vViewPosition = - mvPosition.xyz;
	#include <worldpos_vertex>
	#include <shadowmap_vertex>
	#include <fog_vertex>
#ifdef USE_TRANSMISSION
	vWorldPosition = worldPosition.xyz;
#endif
}`,meshphysical_frag:`#define STANDARD
#ifdef PHYSICAL
	#define IOR
	#define USE_SPECULAR
#endif
uniform vec3 diffuse;
uniform vec3 emissive;
uniform float roughness;
uniform float metalness;
uniform float opacity;
#ifdef IOR
	uniform float ior;
#endif
#ifdef USE_SPECULAR
	uniform float specularIntensity;
	uniform vec3 specularColor;
	#ifdef USE_SPECULAR_COLORMAP
		uniform sampler2D specularColorMap;
	#endif
	#ifdef USE_SPECULAR_INTENSITYMAP
		uniform sampler2D specularIntensityMap;
	#endif
#endif
#ifdef USE_CLEARCOAT
	uniform float clearcoat;
	uniform float clearcoatRoughness;
#endif
#ifdef USE_DISPERSION
	uniform float dispersion;
#endif
#ifdef USE_IRIDESCENCE
	uniform float iridescence;
	uniform float iridescenceIOR;
	uniform float iridescenceThicknessMinimum;
	uniform float iridescenceThicknessMaximum;
#endif
#ifdef USE_SHEEN
	uniform vec3 sheenColor;
	uniform float sheenRoughness;
	#ifdef USE_SHEEN_COLORMAP
		uniform sampler2D sheenColorMap;
	#endif
	#ifdef USE_SHEEN_ROUGHNESSMAP
		uniform sampler2D sheenRoughnessMap;
	#endif
#endif
#ifdef USE_ANISOTROPY
	uniform vec2 anisotropyVector;
	#ifdef USE_ANISOTROPYMAP
		uniform sampler2D anisotropyMap;
	#endif
#endif
varying vec3 vViewPosition;
#include <common>
#include <packing>
#include <dithering_pars_fragment>
#include <color_pars_fragment>
#include <uv_pars_fragment>
#include <map_pars_fragment>
#include <alphamap_pars_fragment>
#include <alphatest_pars_fragment>
#include <alphahash_pars_fragment>
#include <aomap_pars_fragment>
#include <lightmap_pars_fragment>
#include <emissivemap_pars_fragment>
#include <iridescence_fragment>
#include <cube_uv_reflection_fragment>
#include <envmap_common_pars_fragment>
#include <envmap_physical_pars_fragment>
#include <fog_pars_fragment>
#include <lights_pars_begin>
#include <normal_pars_fragment>
#include <lights_physical_pars_fragment>
#include <transmission_pars_fragment>
#include <shadowmap_pars_fragment>
#include <bumpmap_pars_fragment>
#include <normalmap_pars_fragment>
#include <clearcoat_pars_fragment>
#include <iridescence_pars_fragment>
#include <roughnessmap_pars_fragment>
#include <metalnessmap_pars_fragment>
#include <logdepthbuf_pars_fragment>
#include <clipping_planes_pars_fragment>
void main() {
	vec4 diffuseColor = vec4( diffuse, opacity );
	#include <clipping_planes_fragment>
	ReflectedLight reflectedLight = ReflectedLight( vec3( 0.0 ), vec3( 0.0 ), vec3( 0.0 ), vec3( 0.0 ) );
	vec3 totalEmissiveRadiance = emissive;
	#include <logdepthbuf_fragment>
	#include <map_fragment>
	#include <color_fragment>
	#include <alphamap_fragment>
	#include <alphatest_fragment>
	#include <alphahash_fragment>
	#include <roughnessmap_fragment>
	#include <metalnessmap_fragment>
	#include <normal_fragment_begin>
	#include <normal_fragment_maps>
	#include <clearcoat_normal_fragment_begin>
	#include <clearcoat_normal_fragment_maps>
	#include <emissivemap_fragment>
	#include <lights_physical_fragment>
	#include <lights_fragment_begin>
	#include <lights_fragment_maps>
	#include <lights_fragment_end>
	#include <aomap_fragment>
	vec3 totalDiffuse = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse;
	vec3 totalSpecular = reflectedLight.directSpecular + reflectedLight.indirectSpecular;
	#include <transmission_fragment>
	vec3 outgoingLight = totalDiffuse + totalSpecular + totalEmissiveRadiance;
	#ifdef USE_SHEEN
		float sheenEnergyComp = 1.0 - 0.157 * max3( material.sheenColor );
		outgoingLight = outgoingLight * sheenEnergyComp + sheenSpecularDirect + sheenSpecularIndirect;
	#endif
	#ifdef USE_CLEARCOAT
		float dotNVcc = saturate( dot( geometryClearcoatNormal, geometryViewDir ) );
		vec3 Fcc = F_Schlick( material.clearcoatF0, material.clearcoatF90, dotNVcc );
		outgoingLight = outgoingLight * ( 1.0 - material.clearcoat * Fcc ) + ( clearcoatSpecularDirect + clearcoatSpecularIndirect ) * material.clearcoat;
	#endif
	#include <opaque_fragment>
	#include <tonemapping_fragment>
	#include <colorspace_fragment>
	#include <fog_fragment>
	#include <premultiplied_alpha_fragment>
	#include <dithering_fragment>
}`,meshtoon_vert:`#define TOON
varying vec3 vViewPosition;
#include <common>
#include <batching_pars_vertex>
#include <uv_pars_vertex>
#include <displacementmap_pars_vertex>
#include <color_pars_vertex>
#include <fog_pars_vertex>
#include <normal_pars_vertex>
#include <morphtarget_pars_vertex>
#include <skinning_pars_vertex>
#include <shadowmap_pars_vertex>
#include <logdepthbuf_pars_vertex>
#include <clipping_planes_pars_vertex>
void main() {
	#include <uv_vertex>
	#include <color_vertex>
	#include <morphinstance_vertex>
	#include <morphcolor_vertex>
	#include <batching_vertex>
	#include <beginnormal_vertex>
	#include <morphnormal_vertex>
	#include <skinbase_vertex>
	#include <skinnormal_vertex>
	#include <defaultnormal_vertex>
	#include <normal_vertex>
	#include <begin_vertex>
	#include <morphtarget_vertex>
	#include <skinning_vertex>
	#include <displacementmap_vertex>
	#include <project_vertex>
	#include <logdepthbuf_vertex>
	#include <clipping_planes_vertex>
	vViewPosition = - mvPosition.xyz;
	#include <worldpos_vertex>
	#include <shadowmap_vertex>
	#include <fog_vertex>
}`,meshtoon_frag:`#define TOON
uniform vec3 diffuse;
uniform vec3 emissive;
uniform float opacity;
#include <common>
#include <packing>
#include <dithering_pars_fragment>
#include <color_pars_fragment>
#include <uv_pars_fragment>
#include <map_pars_fragment>
#include <alphamap_pars_fragment>
#include <alphatest_pars_fragment>
#include <alphahash_pars_fragment>
#include <aomap_pars_fragment>
#include <lightmap_pars_fragment>
#include <emissivemap_pars_fragment>
#include <gradientmap_pars_fragment>
#include <fog_pars_fragment>
#include <bsdfs>
#include <lights_pars_begin>
#include <normal_pars_fragment>
#include <lights_toon_pars_fragment>
#include <shadowmap_pars_fragment>
#include <bumpmap_pars_fragment>
#include <normalmap_pars_fragment>
#include <logdepthbuf_pars_fragment>
#include <clipping_planes_pars_fragment>
void main() {
	vec4 diffuseColor = vec4( diffuse, opacity );
	#include <clipping_planes_fragment>
	ReflectedLight reflectedLight = ReflectedLight( vec3( 0.0 ), vec3( 0.0 ), vec3( 0.0 ), vec3( 0.0 ) );
	vec3 totalEmissiveRadiance = emissive;
	#include <logdepthbuf_fragment>
	#include <map_fragment>
	#include <color_fragment>
	#include <alphamap_fragment>
	#include <alphatest_fragment>
	#include <alphahash_fragment>
	#include <normal_fragment_begin>
	#include <normal_fragment_maps>
	#include <emissivemap_fragment>
	#include <lights_toon_fragment>
	#include <lights_fragment_begin>
	#include <lights_fragment_maps>
	#include <lights_fragment_end>
	#include <aomap_fragment>
	vec3 outgoingLight = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse + totalEmissiveRadiance;
	#include <opaque_fragment>
	#include <tonemapping_fragment>
	#include <colorspace_fragment>
	#include <fog_fragment>
	#include <premultiplied_alpha_fragment>
	#include <dithering_fragment>
}`,points_vert:`uniform float size;
uniform float scale;
#include <common>
#include <color_pars_vertex>
#include <fog_pars_vertex>
#include <morphtarget_pars_vertex>
#include <logdepthbuf_pars_vertex>
#include <clipping_planes_pars_vertex>
#ifdef USE_POINTS_UV
	varying vec2 vUv;
	uniform mat3 uvTransform;
#endif
void main() {
	#ifdef USE_POINTS_UV
		vUv = ( uvTransform * vec3( uv, 1 ) ).xy;
	#endif
	#include <color_vertex>
	#include <morphinstance_vertex>
	#include <morphcolor_vertex>
	#include <begin_vertex>
	#include <morphtarget_vertex>
	#include <project_vertex>
	gl_PointSize = size;
	#ifdef USE_SIZEATTENUATION
		bool isPerspective = isPerspectiveMatrix( projectionMatrix );
		if ( isPerspective ) gl_PointSize *= ( scale / - mvPosition.z );
	#endif
	#include <logdepthbuf_vertex>
	#include <clipping_planes_vertex>
	#include <worldpos_vertex>
	#include <fog_vertex>
}`,points_frag:`uniform vec3 diffuse;
uniform float opacity;
#include <common>
#include <color_pars_fragment>
#include <map_particle_pars_fragment>
#include <alphatest_pars_fragment>
#include <alphahash_pars_fragment>
#include <fog_pars_fragment>
#include <logdepthbuf_pars_fragment>
#include <clipping_planes_pars_fragment>
void main() {
	vec4 diffuseColor = vec4( diffuse, opacity );
	#include <clipping_planes_fragment>
	vec3 outgoingLight = vec3( 0.0 );
	#include <logdepthbuf_fragment>
	#include <map_particle_fragment>
	#include <color_fragment>
	#include <alphatest_fragment>
	#include <alphahash_fragment>
	outgoingLight = diffuseColor.rgb;
	#include <opaque_fragment>
	#include <tonemapping_fragment>
	#include <colorspace_fragment>
	#include <fog_fragment>
	#include <premultiplied_alpha_fragment>
}`,shadow_vert:`#include <common>
#include <batching_pars_vertex>
#include <fog_pars_vertex>
#include <morphtarget_pars_vertex>
#include <skinning_pars_vertex>
#include <logdepthbuf_pars_vertex>
#include <shadowmap_pars_vertex>
void main() {
	#include <batching_vertex>
	#include <beginnormal_vertex>
	#include <morphinstance_vertex>
	#include <morphnormal_vertex>
	#include <skinbase_vertex>
	#include <skinnormal_vertex>
	#include <defaultnormal_vertex>
	#include <begin_vertex>
	#include <morphtarget_vertex>
	#include <skinning_vertex>
	#include <project_vertex>
	#include <logdepthbuf_vertex>
	#include <worldpos_vertex>
	#include <shadowmap_vertex>
	#include <fog_vertex>
}`,shadow_frag:`uniform vec3 color;
uniform float opacity;
#include <common>
#include <packing>
#include <fog_pars_fragment>
#include <bsdfs>
#include <lights_pars_begin>
#include <logdepthbuf_pars_fragment>
#include <shadowmap_pars_fragment>
#include <shadowmask_pars_fragment>
void main() {
	#include <logdepthbuf_fragment>
	gl_FragColor = vec4( color, opacity * ( 1.0 - getShadowMask() ) );
	#include <tonemapping_fragment>
	#include <colorspace_fragment>
	#include <fog_fragment>
}`,sprite_vert:`uniform float rotation;
uniform vec2 center;
#include <common>
#include <uv_pars_vertex>
#include <fog_pars_vertex>
#include <logdepthbuf_pars_vertex>
#include <clipping_planes_pars_vertex>
void main() {
	#include <uv_vertex>
	vec4 mvPosition = modelViewMatrix[ 3 ];
	vec2 scale = vec2( length( modelMatrix[ 0 ].xyz ), length( modelMatrix[ 1 ].xyz ) );
	#ifndef USE_SIZEATTENUATION
		bool isPerspective = isPerspectiveMatrix( projectionMatrix );
		if ( isPerspective ) scale *= - mvPosition.z;
	#endif
	vec2 alignedPosition = ( position.xy - ( center - vec2( 0.5 ) ) ) * scale;
	vec2 rotatedPosition;
	rotatedPosition.x = cos( rotation ) * alignedPosition.x - sin( rotation ) * alignedPosition.y;
	rotatedPosition.y = sin( rotation ) * alignedPosition.x + cos( rotation ) * alignedPosition.y;
	mvPosition.xy += rotatedPosition;
	gl_Position = projectionMatrix * mvPosition;
	#include <logdepthbuf_vertex>
	#include <clipping_planes_vertex>
	#include <fog_vertex>
}`,sprite_frag:`uniform vec3 diffuse;
uniform float opacity;
#include <common>
#include <uv_pars_fragment>
#include <map_pars_fragment>
#include <alphamap_pars_fragment>
#include <alphatest_pars_fragment>
#include <alphahash_pars_fragment>
#include <fog_pars_fragment>
#include <logdepthbuf_pars_fragment>
#include <clipping_planes_pars_fragment>
void main() {
	vec4 diffuseColor = vec4( diffuse, opacity );
	#include <clipping_planes_fragment>
	vec3 outgoingLight = vec3( 0.0 );
	#include <logdepthbuf_fragment>
	#include <map_fragment>
	#include <alphamap_fragment>
	#include <alphatest_fragment>
	#include <alphahash_fragment>
	outgoingLight = diffuseColor.rgb;
	#include <opaque_fragment>
	#include <tonemapping_fragment>
	#include <colorspace_fragment>
	#include <fog_fragment>
}`},Dt={common:{diffuse:{value:new Ae(16777215)},opacity:{value:1},map:{value:null},mapTransform:{value:new be},alphaMap:{value:null},alphaMapTransform:{value:new be},alphaTest:{value:0}},specularmap:{specularMap:{value:null},specularMapTransform:{value:new be}},envmap:{envMap:{value:null},envMapRotation:{value:new be},flipEnvMap:{value:-1},reflectivity:{value:1},ior:{value:1.5},refractionRatio:{value:.98}},aomap:{aoMap:{value:null},aoMapIntensity:{value:1},aoMapTransform:{value:new be}},lightmap:{lightMap:{value:null},lightMapIntensity:{value:1},lightMapTransform:{value:new be}},bumpmap:{bumpMap:{value:null},bumpMapTransform:{value:new be},bumpScale:{value:1}},normalmap:{normalMap:{value:null},normalMapTransform:{value:new be},normalScale:{value:new cn(1,1)}},displacementmap:{displacementMap:{value:null},displacementMapTransform:{value:new be},displacementScale:{value:1},displacementBias:{value:0}},emissivemap:{emissiveMap:{value:null},emissiveMapTransform:{value:new be}},metalnessmap:{metalnessMap:{value:null},metalnessMapTransform:{value:new be}},roughnessmap:{roughnessMap:{value:null},roughnessMapTransform:{value:new be}},gradientmap:{gradientMap:{value:null}},fog:{fogDensity:{value:25e-5},fogNear:{value:1},fogFar:{value:2e3},fogColor:{value:new Ae(16777215)}},lights:{ambientLightColor:{value:[]},lightProbe:{value:[]},directionalLights:{value:[],properties:{direction:{},color:{}}},directionalLightShadows:{value:[],properties:{shadowIntensity:1,shadowBias:{},shadowNormalBias:{},shadowRadius:{},shadowMapSize:{}}},directionalShadowMap:{value:[]},directionalShadowMatrix:{value:[]},spotLights:{value:[],properties:{color:{},position:{},direction:{},distance:{},coneCos:{},penumbraCos:{},decay:{}}},spotLightShadows:{value:[],properties:{shadowIntensity:1,shadowBias:{},shadowNormalBias:{},shadowRadius:{},shadowMapSize:{}}},spotLightMap:{value:[]},spotShadowMap:{value:[]},spotLightMatrix:{value:[]},pointLights:{value:[],properties:{color:{},position:{},decay:{},distance:{}}},pointLightShadows:{value:[],properties:{shadowIntensity:1,shadowBias:{},shadowNormalBias:{},shadowRadius:{},shadowMapSize:{},shadowCameraNear:{},shadowCameraFar:{}}},pointShadowMap:{value:[]},pointShadowMatrix:{value:[]},hemisphereLights:{value:[],properties:{direction:{},skyColor:{},groundColor:{}}},rectAreaLights:{value:[],properties:{color:{},position:{},width:{},height:{}}},ltc_1:{value:null},ltc_2:{value:null}},points:{diffuse:{value:new Ae(16777215)},opacity:{value:1},size:{value:1},scale:{value:1},map:{value:null},alphaMap:{value:null},alphaMapTransform:{value:new be},alphaTest:{value:0},uvTransform:{value:new be}},sprite:{diffuse:{value:new Ae(16777215)},opacity:{value:1},center:{value:new cn(.5,.5)},rotation:{value:0},map:{value:null},mapTransform:{value:new be},alphaMap:{value:null},alphaMapTransform:{value:new be},alphaTest:{value:0}}},gi={basic:{uniforms:Tn([Dt.common,Dt.specularmap,Dt.envmap,Dt.aomap,Dt.lightmap,Dt.fog]),vertexShader:Me.meshbasic_vert,fragmentShader:Me.meshbasic_frag},lambert:{uniforms:Tn([Dt.common,Dt.specularmap,Dt.envmap,Dt.aomap,Dt.lightmap,Dt.emissivemap,Dt.bumpmap,Dt.normalmap,Dt.displacementmap,Dt.fog,Dt.lights,{emissive:{value:new Ae(0)}}]),vertexShader:Me.meshlambert_vert,fragmentShader:Me.meshlambert_frag},phong:{uniforms:Tn([Dt.common,Dt.specularmap,Dt.envmap,Dt.aomap,Dt.lightmap,Dt.emissivemap,Dt.bumpmap,Dt.normalmap,Dt.displacementmap,Dt.fog,Dt.lights,{emissive:{value:new Ae(0)},specular:{value:new Ae(1118481)},shininess:{value:30}}]),vertexShader:Me.meshphong_vert,fragmentShader:Me.meshphong_frag},standard:{uniforms:Tn([Dt.common,Dt.envmap,Dt.aomap,Dt.lightmap,Dt.emissivemap,Dt.bumpmap,Dt.normalmap,Dt.displacementmap,Dt.roughnessmap,Dt.metalnessmap,Dt.fog,Dt.lights,{emissive:{value:new Ae(0)},roughness:{value:1},metalness:{value:0},envMapIntensity:{value:1}}]),vertexShader:Me.meshphysical_vert,fragmentShader:Me.meshphysical_frag},toon:{uniforms:Tn([Dt.common,Dt.aomap,Dt.lightmap,Dt.emissivemap,Dt.bumpmap,Dt.normalmap,Dt.displacementmap,Dt.gradientmap,Dt.fog,Dt.lights,{emissive:{value:new Ae(0)}}]),vertexShader:Me.meshtoon_vert,fragmentShader:Me.meshtoon_frag},matcap:{uniforms:Tn([Dt.common,Dt.bumpmap,Dt.normalmap,Dt.displacementmap,Dt.fog,{matcap:{value:null}}]),vertexShader:Me.meshmatcap_vert,fragmentShader:Me.meshmatcap_frag},points:{uniforms:Tn([Dt.points,Dt.fog]),vertexShader:Me.points_vert,fragmentShader:Me.points_frag},dashed:{uniforms:Tn([Dt.common,Dt.fog,{scale:{value:1},dashSize:{value:1},totalSize:{value:2}}]),vertexShader:Me.linedashed_vert,fragmentShader:Me.linedashed_frag},depth:{uniforms:Tn([Dt.common,Dt.displacementmap]),vertexShader:Me.depth_vert,fragmentShader:Me.depth_frag},normal:{uniforms:Tn([Dt.common,Dt.bumpmap,Dt.normalmap,Dt.displacementmap,{opacity:{value:1}}]),vertexShader:Me.meshnormal_vert,fragmentShader:Me.meshnormal_frag},sprite:{uniforms:Tn([Dt.sprite,Dt.fog]),vertexShader:Me.sprite_vert,fragmentShader:Me.sprite_frag},background:{uniforms:{uvTransform:{value:new be},t2D:{value:null},backgroundIntensity:{value:1}},vertexShader:Me.background_vert,fragmentShader:Me.background_frag},backgroundCube:{uniforms:{envMap:{value:null},flipEnvMap:{value:-1},backgroundBlurriness:{value:0},backgroundIntensity:{value:1},backgroundRotation:{value:new be}},vertexShader:Me.backgroundCube_vert,fragmentShader:Me.backgroundCube_frag},cube:{uniforms:{tCube:{value:null},tFlip:{value:-1},opacity:{value:1}},vertexShader:Me.cube_vert,fragmentShader:Me.cube_frag},equirect:{uniforms:{tEquirect:{value:null}},vertexShader:Me.equirect_vert,fragmentShader:Me.equirect_frag},distanceRGBA:{uniforms:Tn([Dt.common,Dt.displacementmap,{referencePosition:{value:new Be},nearDistance:{value:1},farDistance:{value:1e3}}]),vertexShader:Me.distanceRGBA_vert,fragmentShader:Me.distanceRGBA_frag},shadow:{uniforms:Tn([Dt.lights,Dt.fog,{color:{value:new Ae(0)},opacity:{value:1}}]),vertexShader:Me.shadow_vert,fragmentShader:Me.shadow_frag}};gi.physical={uniforms:Tn([gi.standard.uniforms,{clearcoat:{value:0},clearcoatMap:{value:null},clearcoatMapTransform:{value:new be},clearcoatNormalMap:{value:null},clearcoatNormalMapTransform:{value:new be},clearcoatNormalScale:{value:new cn(1,1)},clearcoatRoughness:{value:0},clearcoatRoughnessMap:{value:null},clearcoatRoughnessMapTransform:{value:new be},dispersion:{value:0},iridescence:{value:0},iridescenceMap:{value:null},iridescenceMapTransform:{value:new be},iridescenceIOR:{value:1.3},iridescenceThicknessMinimum:{value:100},iridescenceThicknessMaximum:{value:400},iridescenceThicknessMap:{value:null},iridescenceThicknessMapTransform:{value:new be},sheen:{value:0},sheenColor:{value:new Ae(0)},sheenColorMap:{value:null},sheenColorMapTransform:{value:new be},sheenRoughness:{value:1},sheenRoughnessMap:{value:null},sheenRoughnessMapTransform:{value:new be},transmission:{value:0},transmissionMap:{value:null},transmissionMapTransform:{value:new be},transmissionSamplerSize:{value:new cn},transmissionSamplerMap:{value:null},thickness:{value:0},thicknessMap:{value:null},thicknessMapTransform:{value:new be},attenuationDistance:{value:0},attenuationColor:{value:new Ae(0)},specularColor:{value:new Ae(1,1,1)},specularColorMap:{value:null},specularColorMapTransform:{value:new be},specularIntensity:{value:1},specularIntensityMap:{value:null},specularIntensityMapTransform:{value:new be},anisotropyVector:{value:new cn},anisotropyMap:{value:null},anisotropyMapTransform:{value:new be}}]),vertexShader:Me.meshphysical_vert,fragmentShader:Me.meshphysical_frag};const Ja={r:0,b:0,g:0},gs=new pi,w_=new qn;function C_(o,f,h,x,T,S,N){const C=new Ae(0);let J=S===!0?0:1,W,j,k=null,V=0,q=null;function lt(Y){let z=Y.isScene===!0?Y.background:null;return z&&z.isTexture&&(z=(Y.backgroundBlurriness>0?h:f).get(z)),z}function tt(Y){let z=!1;const rt=lt(Y);rt===null?v(C,J):rt&&rt.isColor&&(v(rt,1),z=!0);const K=o.xr.getEnvironmentBlendMode();K==="additive"?x.buffers.color.setClear(0,0,0,1,N):K==="alpha-blend"&&x.buffers.color.setClear(0,0,0,0,N),(o.autoClear||z)&&(x.buffers.depth.setTest(!0),x.buffers.depth.setMask(!0),x.buffers.color.setMask(!0),o.clear(o.autoClearColor,o.autoClearDepth,o.autoClearStencil))}function w(Y,z){const rt=lt(z);rt&&(rt.isCubeTexture||rt.mapping===hn)?(j===void 0&&(j=new _n(new ti(1,1,1),new Xn({name:"BackgroundCubeMaterial",uniforms:li(gi.backgroundCube.uniforms),vertexShader:gi.backgroundCube.vertexShader,fragmentShader:gi.backgroundCube.fragmentShader,side:Re,depthTest:!1,depthWrite:!1,fog:!1,allowOverride:!1})),j.geometry.deleteAttribute("normal"),j.geometry.deleteAttribute("uv"),j.onBeforeRender=function(K,et,mt){this.matrixWorld.copyPosition(mt.matrixWorld)},Object.defineProperty(j.material,"envMap",{get:function(){return this.uniforms.envMap.value}}),T.update(j)),gs.copy(z.backgroundRotation),gs.x*=-1,gs.y*=-1,gs.z*=-1,rt.isCubeTexture&&rt.isRenderTargetTexture===!1&&(gs.y*=-1,gs.z*=-1),j.material.uniforms.envMap.value=rt,j.material.uniforms.flipEnvMap.value=rt.isCubeTexture&&rt.isRenderTargetTexture===!1?-1:1,j.material.uniforms.backgroundBlurriness.value=z.backgroundBlurriness,j.material.uniforms.backgroundIntensity.value=z.backgroundIntensity,j.material.uniforms.backgroundRotation.value.setFromMatrix4(w_.makeRotationFromEuler(gs)),j.material.toneMapped=se.getTransfer(rt.colorSpace)!==Pe,(k!==rt||V!==rt.version||q!==o.toneMapping)&&(j.material.needsUpdate=!0,k=rt,V=rt.version,q=o.toneMapping),j.layers.enableAll(),Y.unshift(j,j.geometry,j.material,0,0,null)):rt&&rt.isTexture&&(W===void 0&&(W=new _n(new mi(2,2),new Xn({name:"BackgroundMaterial",uniforms:li(gi.background.uniforms),vertexShader:gi.background.vertexShader,fragmentShader:gi.background.fragmentShader,side:wi,depthTest:!1,depthWrite:!1,fog:!1,allowOverride:!1})),W.geometry.deleteAttribute("normal"),Object.defineProperty(W.material,"map",{get:function(){return this.uniforms.t2D.value}}),T.update(W)),W.material.uniforms.t2D.value=rt,W.material.uniforms.backgroundIntensity.value=z.backgroundIntensity,W.material.toneMapped=se.getTransfer(rt.colorSpace)!==Pe,rt.matrixAutoUpdate===!0&&rt.updateMatrix(),W.material.uniforms.uvTransform.value.copy(rt.matrix),(k!==rt||V!==rt.version||q!==o.toneMapping)&&(W.material.needsUpdate=!0,k=rt,V=rt.version,q=o.toneMapping),W.layers.enableAll(),Y.unshift(W,W.geometry,W.material,0,0,null))}function v(Y,z){Y.getRGB(Ja,Bn(o)),x.buffers.color.setClear(Ja.r,Ja.g,Ja.b,z,N)}function Q(){j!==void 0&&(j.geometry.dispose(),j.material.dispose(),j=void 0),W!==void 0&&(W.geometry.dispose(),W.material.dispose(),W=void 0)}return{getClearColor:function(){return C},setClearColor:function(Y,z=1){C.set(Y),J=z,v(C,J)},getClearAlpha:function(){return J},setClearAlpha:function(Y){J=Y,v(C,J)},render:tt,addToRenderList:w,dispose:Q}}function R_(o,f){const h=o.getParameter(o.MAX_VERTEX_ATTRIBS),x={},T=V(null);let S=T,N=!1;function C(I,X,ct,gt,St){let xt=!1;const _t=k(gt,ct,X);S!==_t&&(S=_t,W(S.object)),xt=q(I,gt,ct,St),xt&&lt(I,gt,ct,St),St!==null&&f.update(St,o.ELEMENT_ARRAY_BUFFER),(xt||N)&&(N=!1,z(I,X,ct,gt),St!==null&&o.bindBuffer(o.ELEMENT_ARRAY_BUFFER,f.get(St).buffer))}function J(){return o.createVertexArray()}function W(I){return o.bindVertexArray(I)}function j(I){return o.deleteVertexArray(I)}function k(I,X,ct){const gt=ct.wireframe===!0;let St=x[I.id];St===void 0&&(St={},x[I.id]=St);let xt=St[X.id];xt===void 0&&(xt={},St[X.id]=xt);let _t=xt[gt];return _t===void 0&&(_t=V(J()),xt[gt]=_t),_t}function V(I){const X=[],ct=[],gt=[];for(let St=0;St<h;St++)X[St]=0,ct[St]=0,gt[St]=0;return{geometry:null,program:null,wireframe:!1,newAttributes:X,enabledAttributes:ct,attributeDivisors:gt,object:I,attributes:{},index:null}}function q(I,X,ct,gt){const St=S.attributes,xt=X.attributes;let _t=0;const wt=ct.getAttributes();for(const dt in wt)if(wt[dt].location>=0){const ae=St[dt];let _e=xt[dt];if(_e===void 0&&(dt==="instanceMatrix"&&I.instanceMatrix&&(_e=I.instanceMatrix),dt==="instanceColor"&&I.instanceColor&&(_e=I.instanceColor)),ae===void 0||ae.attribute!==_e||_e&&ae.data!==_e.data)return!0;_t++}return S.attributesNum!==_t||S.index!==gt}function lt(I,X,ct,gt){const St={},xt=X.attributes;let _t=0;const wt=ct.getAttributes();for(const dt in wt)if(wt[dt].location>=0){let ae=xt[dt];ae===void 0&&(dt==="instanceMatrix"&&I.instanceMatrix&&(ae=I.instanceMatrix),dt==="instanceColor"&&I.instanceColor&&(ae=I.instanceColor));const _e={};_e.attribute=ae,ae&&ae.data&&(_e.data=ae.data),St[dt]=_e,_t++}S.attributes=St,S.attributesNum=_t,S.index=gt}function tt(){const I=S.newAttributes;for(let X=0,ct=I.length;X<ct;X++)I[X]=0}function w(I){v(I,0)}function v(I,X){const ct=S.newAttributes,gt=S.enabledAttributes,St=S.attributeDivisors;ct[I]=1,gt[I]===0&&(o.enableVertexAttribArray(I),gt[I]=1),St[I]!==X&&(o.vertexAttribDivisor(I,X),St[I]=X)}function Q(){const I=S.newAttributes,X=S.enabledAttributes;for(let ct=0,gt=X.length;ct<gt;ct++)X[ct]!==I[ct]&&(o.disableVertexAttribArray(ct),X[ct]=0)}function Y(I,X,ct,gt,St,xt,_t){_t===!0?o.vertexAttribIPointer(I,X,ct,St,xt):o.vertexAttribPointer(I,X,ct,gt,St,xt)}function z(I,X,ct,gt){tt();const St=gt.attributes,xt=ct.getAttributes(),_t=X.defaultAttributeValues;for(const wt in xt){const dt=xt[wt];if(dt.location>=0){let Kt=St[wt];if(Kt===void 0&&(wt==="instanceMatrix"&&I.instanceMatrix&&(Kt=I.instanceMatrix),wt==="instanceColor"&&I.instanceColor&&(Kt=I.instanceColor)),Kt!==void 0){const ae=Kt.normalized,_e=Kt.itemSize,Ne=f.get(Kt);if(Ne===void 0)continue;const en=Ne.buffer,Qe=Ne.type,ke=Ne.bytesPerElement,ft=Qe===o.INT||Qe===o.UNSIGNED_INT||Kt.gpuType===Nr;if(Kt.isInterleavedBufferAttribute){const vt=Kt.data,Wt=vt.stride,ue=Kt.offset;if(vt.isInstancedInterleavedBuffer){for(let jt=0;jt<dt.locationSize;jt++)v(dt.location+jt,vt.meshPerAttribute);I.isInstancedMesh!==!0&&gt._maxInstanceCount===void 0&&(gt._maxInstanceCount=vt.meshPerAttribute*vt.count)}else for(let jt=0;jt<dt.locationSize;jt++)w(dt.location+jt);o.bindBuffer(o.ARRAY_BUFFER,en);for(let jt=0;jt<dt.locationSize;jt++)Y(dt.location+jt,_e/dt.locationSize,Qe,ae,Wt*ke,(ue+_e/dt.locationSize*jt)*ke,ft)}else{if(Kt.isInstancedBufferAttribute){for(let vt=0;vt<dt.locationSize;vt++)v(dt.location+vt,Kt.meshPerAttribute);I.isInstancedMesh!==!0&&gt._maxInstanceCount===void 0&&(gt._maxInstanceCount=Kt.meshPerAttribute*Kt.count)}else for(let vt=0;vt<dt.locationSize;vt++)w(dt.location+vt);o.bindBuffer(o.ARRAY_BUFFER,en);for(let vt=0;vt<dt.locationSize;vt++)Y(dt.location+vt,_e/dt.locationSize,Qe,ae,_e*ke,_e/dt.locationSize*vt*ke,ft)}}else if(_t!==void 0){const ae=_t[wt];if(ae!==void 0)switch(ae.length){case 2:o.vertexAttrib2fv(dt.location,ae);break;case 3:o.vertexAttrib3fv(dt.location,ae);break;case 4:o.vertexAttrib4fv(dt.location,ae);break;default:o.vertexAttrib1fv(dt.location,ae)}}}}Q()}function rt(){mt();for(const I in x){const X=x[I];for(const ct in X){const gt=X[ct];for(const St in gt)j(gt[St].object),delete gt[St];delete X[ct]}delete x[I]}}function K(I){if(x[I.id]===void 0)return;const X=x[I.id];for(const ct in X){const gt=X[ct];for(const St in gt)j(gt[St].object),delete gt[St];delete X[ct]}delete x[I.id]}function et(I){for(const X in x){const ct=x[X];if(ct[I.id]===void 0)continue;const gt=ct[I.id];for(const St in gt)j(gt[St].object),delete gt[St];delete ct[I.id]}}function mt(){L(),N=!0,S!==T&&(S=T,W(S.object))}function L(){T.geometry=null,T.program=null,T.wireframe=!1}return{setup:C,reset:mt,resetDefaultState:L,dispose:rt,releaseStatesOfGeometry:K,releaseStatesOfProgram:et,initAttributes:tt,enableAttribute:w,disableUnusedAttributes:Q}}function I_(o,f,h){let x;function T(W){x=W}function S(W,j){o.drawArrays(x,W,j),h.update(j,x,1)}function N(W,j,k){k!==0&&(o.drawArraysInstanced(x,W,j,k),h.update(j,x,k))}function C(W,j,k){if(k===0)return;f.get("WEBGL_multi_draw").multiDrawArraysWEBGL(x,W,0,j,0,k);let q=0;for(let lt=0;lt<k;lt++)q+=j[lt];h.update(q,x,1)}function J(W,j,k,V){if(k===0)return;const q=f.get("WEBGL_multi_draw");if(q===null)for(let lt=0;lt<W.length;lt++)N(W[lt],j[lt],V[lt]);else{q.multiDrawArraysInstancedWEBGL(x,W,0,j,0,V,0,k);let lt=0;for(let tt=0;tt<k;tt++)lt+=j[tt]*V[tt];h.update(lt,x,1)}}this.setMode=T,this.render=S,this.renderInstances=N,this.renderMultiDraw=C,this.renderMultiDrawInstances=J}function P_(o,f,h,x){let T;function S(){if(T!==void 0)return T;if(f.has("EXT_texture_filter_anisotropic")===!0){const et=f.get("EXT_texture_filter_anisotropic");T=o.getParameter(et.MAX_TEXTURE_MAX_ANISOTROPY_EXT)}else T=0;return T}function N(et){return!(et!==Ke&&x.convert(et)!==o.getParameter(o.IMPLEMENTATION_COLOR_READ_FORMAT))}function C(et){const mt=et===Je&&(f.has("EXT_color_buffer_half_float")||f.has("EXT_color_buffer_float"));return!(et!==ci&&x.convert(et)!==o.getParameter(o.IMPLEMENTATION_COLOR_READ_TYPE)&&et!==xn&&!mt)}function J(et){if(et==="highp"){if(o.getShaderPrecisionFormat(o.VERTEX_SHADER,o.HIGH_FLOAT).precision>0&&o.getShaderPrecisionFormat(o.FRAGMENT_SHADER,o.HIGH_FLOAT).precision>0)return"highp";et="mediump"}return et==="mediump"&&o.getShaderPrecisionFormat(o.VERTEX_SHADER,o.MEDIUM_FLOAT).precision>0&&o.getShaderPrecisionFormat(o.FRAGMENT_SHADER,o.MEDIUM_FLOAT).precision>0?"mediump":"lowp"}let W=h.precision!==void 0?h.precision:"highp";const j=J(W);j!==W&&(console.warn("THREE.WebGLRenderer:",W,"not supported, using",j,"instead."),W=j);const k=h.logarithmicDepthBuffer===!0,V=h.reversedDepthBuffer===!0&&f.has("EXT_clip_control"),q=o.getParameter(o.MAX_TEXTURE_IMAGE_UNITS),lt=o.getParameter(o.MAX_VERTEX_TEXTURE_IMAGE_UNITS),tt=o.getParameter(o.MAX_TEXTURE_SIZE),w=o.getParameter(o.MAX_CUBE_MAP_TEXTURE_SIZE),v=o.getParameter(o.MAX_VERTEX_ATTRIBS),Q=o.getParameter(o.MAX_VERTEX_UNIFORM_VECTORS),Y=o.getParameter(o.MAX_VARYING_VECTORS),z=o.getParameter(o.MAX_FRAGMENT_UNIFORM_VECTORS),rt=lt>0,K=o.getParameter(o.MAX_SAMPLES);return{isWebGL2:!0,getMaxAnisotropy:S,getMaxPrecision:J,textureFormatReadable:N,textureTypeReadable:C,precision:W,logarithmicDepthBuffer:k,reversedDepthBuffer:V,maxTextures:q,maxVertexTextures:lt,maxTextureSize:tt,maxCubemapSize:w,maxAttributes:v,maxVertexUniforms:Q,maxVaryings:Y,maxFragmentUniforms:z,vertexTextures:rt,maxSamples:K}}function L_(o){const f=this;let h=null,x=0,T=!1,S=!1;const N=new Rl,C=new be,J={value:null,needsUpdate:!1};this.uniform=J,this.numPlanes=0,this.numIntersection=0,this.init=function(k,V){const q=k.length!==0||V||x!==0||T;return T=V,x=k.length,q},this.beginShadows=function(){S=!0,j(null)},this.endShadows=function(){S=!1},this.setGlobalState=function(k,V){h=j(k,V,0)},this.setState=function(k,V,q){const lt=k.clippingPlanes,tt=k.clipIntersection,w=k.clipShadows,v=o.get(k);if(!T||lt===null||lt.length===0||S&&!w)S?j(null):W();else{const Q=S?0:x,Y=Q*4;let z=v.clippingState||null;J.value=z,z=j(lt,V,Y,q);for(let rt=0;rt!==Y;++rt)z[rt]=h[rt];v.clippingState=z,this.numIntersection=tt?this.numPlanes:0,this.numPlanes+=Q}};function W(){J.value!==h&&(J.value=h,J.needsUpdate=x>0),f.numPlanes=x,f.numIntersection=0}function j(k,V,q,lt){const tt=k!==null?k.length:0;let w=null;if(tt!==0){if(w=J.value,lt!==!0||w===null){const v=q+tt*4,Q=V.matrixWorldInverse;C.getNormalMatrix(Q),(w===null||w.length<v)&&(w=new Float32Array(v));for(let Y=0,z=q;Y!==tt;++Y,z+=4)N.copy(k[Y]).applyMatrix4(Q,C),N.normal.toArray(w,z),w[z+3]=N.constant}J.value=w,J.needsUpdate=!0}return f.numPlanes=tt,f.numIntersection=0,w}}function D_(o){let f=new WeakMap;function h(N,C){return C===Ua?N.mapping=Zs:C===Na&&(N.mapping=ds),N}function x(N){if(N&&N.isTexture){const C=N.mapping;if(C===Ua||C===Na)if(f.has(N)){const J=f.get(N).texture;return h(J,N.mapping)}else{const J=N.image;if(J&&J.height>0){const W=new eu(J.height);return W.fromEquirectangularTexture(o,N),f.set(N,W),N.addEventListener("dispose",T),h(W.texture,N.mapping)}else return null}}return N}function T(N){const C=N.target;C.removeEventListener("dispose",T);const J=f.get(C);J!==void 0&&(f.delete(C),J.dispose())}function S(){f=new WeakMap}return{get:x,dispose:S}}const tr=4,Md=[.125,.215,.35,.446,.526,.582],_s=20,Tc=new nu,Sd=new Ae;let Ec=null,Ac=0,wc=0,Cc=!1;const xs=(1+Math.sqrt(5))/2,er=1/xs,bd=[new Be(-xs,er,0),new Be(xs,er,0),new Be(-er,0,xs),new Be(er,0,xs),new Be(0,xs,-er),new Be(0,xs,er),new Be(-1,1,-1),new Be(1,1,-1),new Be(-1,1,1),new Be(1,1,1)],U_=new Be;class Rc{constructor(f){this._renderer=f,this._pingPongRenderTarget=null,this._lodMax=0,this._cubeSize=0,this._lodPlanes=[],this._sizeLods=[],this._sigmas=[],this._blurMaterial=null,this._cubemapMaterial=null,this._equirectMaterial=null,this._compileMaterial(this._blurMaterial)}fromScene(f,h=0,x=.1,T=100,S={}){const{size:N=256,position:C=U_}=S;Ec=this._renderer.getRenderTarget(),Ac=this._renderer.getActiveCubeFace(),wc=this._renderer.getActiveMipmapLevel(),Cc=this._renderer.xr.enabled,this._renderer.xr.enabled=!1,this._setSize(N);const J=this._allocateTargets();return J.depthBuffer=!0,this._sceneToCubeUV(f,x,T,J,C),h>0&&this._blur(J,0,0,h),this._applyPMREM(J),this._cleanup(J),J}fromEquirectangular(f,h=null){return this._fromTexture(f,h)}fromCubemap(f,h=null){return this._fromTexture(f,h)}compileCubemapShader(){this._cubemapMaterial===null&&(this._cubemapMaterial=Ad(),this._compileMaterial(this._cubemapMaterial))}compileEquirectangularShader(){this._equirectMaterial===null&&(this._equirectMaterial=Ed(),this._compileMaterial(this._equirectMaterial))}dispose(){this._dispose(),this._cubemapMaterial!==null&&this._cubemapMaterial.dispose(),this._equirectMaterial!==null&&this._equirectMaterial.dispose()}_setSize(f){this._lodMax=Math.floor(Math.log2(f)),this._cubeSize=Math.pow(2,this._lodMax)}_dispose(){this._blurMaterial!==null&&this._blurMaterial.dispose(),this._pingPongRenderTarget!==null&&this._pingPongRenderTarget.dispose();for(let f=0;f<this._lodPlanes.length;f++)this._lodPlanes[f].dispose()}_cleanup(f){this._renderer.setRenderTarget(Ec,Ac,wc),this._renderer.xr.enabled=Cc,f.scissorTest=!1,Ka(f,0,0,f.width,f.height)}_fromTexture(f,h){f.mapping===Zs||f.mapping===ds?this._setSize(f.image.length===0?16:f.image[0].width||f.image[0].image.width):this._setSize(f.image.width/4),Ec=this._renderer.getRenderTarget(),Ac=this._renderer.getActiveCubeFace(),wc=this._renderer.getActiveMipmapLevel(),Cc=this._renderer.xr.enabled,this._renderer.xr.enabled=!1;const x=h||this._allocateTargets();return this._textureToCubeUV(f,x),this._applyPMREM(x),this._cleanup(x),x}_allocateTargets(){const f=3*Math.max(this._cubeSize,112),h=4*this._cubeSize,x={magFilter:ps,minFilter:ps,generateMipmaps:!1,type:Je,format:Ke,colorSpace:Br,depthBuffer:!1},T=Td(f,h,x);if(this._pingPongRenderTarget===null||this._pingPongRenderTarget.width!==f||this._pingPongRenderTarget.height!==h){this._pingPongRenderTarget!==null&&this._dispose(),this._pingPongRenderTarget=Td(f,h,x);const{_lodMax:S}=this;({sizeLods:this._sizeLods,lodPlanes:this._lodPlanes,sigmas:this._sigmas}=N_(S)),this._blurMaterial=F_(S,f,h)}return T}_compileMaterial(f){const h=new _n(this._lodPlanes[0],f);this._renderer.compile(h,Tc)}_sceneToCubeUV(f,h,x,T,S){const J=new Fr(90,1,h,x),W=[1,-1,1,1,1,1],j=[1,1,1,-1,-1,-1],k=this._renderer,V=k.autoClear,q=k.toneMapping;k.getClearColor(Sd),k.toneMapping=Oi,k.autoClear=!1,k.state.buffers.depth.getReversed()&&(k.setRenderTarget(T),k.clearDepth(),k.setRenderTarget(null));const tt=new iu({name:"PMREM.Background",side:Re,depthWrite:!1,depthTest:!1}),w=new _n(new ti,tt);let v=!1;const Q=f.background;Q?Q.isColor&&(tt.color.copy(Q),f.background=null,v=!0):(tt.color.copy(Sd),v=!0);for(let Y=0;Y<6;Y++){const z=Y%3;z===0?(J.up.set(0,W[Y],0),J.position.set(S.x,S.y,S.z),J.lookAt(S.x+j[Y],S.y,S.z)):z===1?(J.up.set(0,0,W[Y]),J.position.set(S.x,S.y,S.z),J.lookAt(S.x,S.y+j[Y],S.z)):(J.up.set(0,W[Y],0),J.position.set(S.x,S.y,S.z),J.lookAt(S.x,S.y,S.z+j[Y]));const rt=this._cubeSize;Ka(T,z*rt,Y>2?rt:0,rt,rt),k.setRenderTarget(T),v&&k.render(w,J),k.render(f,J)}w.geometry.dispose(),w.material.dispose(),k.toneMapping=q,k.autoClear=V,f.background=Q}_textureToCubeUV(f,h){const x=this._renderer,T=f.mapping===Zs||f.mapping===ds;T?(this._cubemapMaterial===null&&(this._cubemapMaterial=Ad()),this._cubemapMaterial.uniforms.flipEnvMap.value=f.isRenderTargetTexture===!1?-1:1):this._equirectMaterial===null&&(this._equirectMaterial=Ed());const S=T?this._cubemapMaterial:this._equirectMaterial,N=new _n(this._lodPlanes[0],S),C=S.uniforms;C.envMap.value=f;const J=this._cubeSize;Ka(h,0,0,3*J,2*J),x.setRenderTarget(h),x.render(N,Tc)}_applyPMREM(f){const h=this._renderer,x=h.autoClear;h.autoClear=!1;const T=this._lodPlanes.length;for(let S=1;S<T;S++){const N=Math.sqrt(this._sigmas[S]*this._sigmas[S]-this._sigmas[S-1]*this._sigmas[S-1]),C=bd[(T-S-1)%bd.length];this._blur(f,S-1,S,N,C)}h.autoClear=x}_blur(f,h,x,T,S){const N=this._pingPongRenderTarget;this._halfBlur(f,N,h,x,T,"latitudinal",S),this._halfBlur(N,f,x,x,T,"longitudinal",S)}_halfBlur(f,h,x,T,S,N,C){const J=this._renderer,W=this._blurMaterial;N!=="latitudinal"&&N!=="longitudinal"&&console.error("blur direction must be either latitudinal or longitudinal!");const j=3,k=new _n(this._lodPlanes[T],W),V=W.uniforms,q=this._sizeLods[x]-1,lt=isFinite(S)?Math.PI/(2*q):2*Math.PI/(2*_s-1),tt=S/lt,w=isFinite(S)?1+Math.floor(j*tt):_s;w>_s&&console.warn(`sigmaRadians, ${S}, is too large and will clip, as it requested ${w} samples when the maximum is set to ${_s}`);const v=[];let Q=0;for(let et=0;et<_s;++et){const mt=et/tt,L=Math.exp(-mt*mt/2);v.push(L),et===0?Q+=L:et<w&&(Q+=2*L)}for(let et=0;et<v.length;et++)v[et]=v[et]/Q;V.envMap.value=f.texture,V.samples.value=w,V.weights.value=v,V.latitudinal.value=N==="latitudinal",C&&(V.poleAxis.value=C);const{_lodMax:Y}=this;V.dTheta.value=lt,V.mipInt.value=Y-x;const z=this._sizeLods[T],rt=3*z*(T>Y-tr?T-Y+tr:0),K=4*(this._cubeSize-z);Ka(h,rt,K,3*z,2*z),J.setRenderTarget(h),J.render(k,Tc)}}function N_(o){const f=[],h=[],x=[];let T=o;const S=o-tr+1+Md.length;for(let N=0;N<S;N++){const C=Math.pow(2,T);h.push(C);let J=1/C;N>o-tr?J=Md[N-o+tr-1]:N===0&&(J=0),x.push(J);const W=1/(C-2),j=-W,k=1+W,V=[j,j,k,j,k,k,j,j,k,k,j,k],q=6,lt=6,tt=3,w=2,v=1,Q=new Float32Array(tt*lt*q),Y=new Float32Array(w*lt*q),z=new Float32Array(v*lt*q);for(let K=0;K<q;K++){const et=K%3*2/3-1,mt=K>2?0:-1,L=[et,mt,0,et+2/3,mt,0,et+2/3,mt+1,0,et,mt,0,et+2/3,mt+1,0,et,mt+1,0];Q.set(L,tt*lt*K),Y.set(V,w*lt*K);const I=[K,K,K,K,K,K];z.set(I,v*lt*K)}const rt=new Il;rt.setAttribute("position",new Or(Q,tt)),rt.setAttribute("uv",new Or(Y,w)),rt.setAttribute("faceIndex",new Or(z,v)),f.push(rt),T>tr&&T--}return{lodPlanes:f,sizeLods:h,sigmas:x}}function Td(o,f,h){const x=new fs(o,f,h);return x.texture.mapping=hn,x.texture.name="PMREM.cubeUv",x.scissorTest=!0,x}function Ka(o,f,h,x,T){o.viewport.set(f,h,x,T),o.scissor.set(f,h,x,T)}function F_(o,f,h){const x=new Float32Array(_s),T=new Be(0,1,0);return new Xn({name:"SphericalGaussianBlur",defines:{n:_s,CUBEUV_TEXEL_WIDTH:1/f,CUBEUV_TEXEL_HEIGHT:1/h,CUBEUV_MAX_MIP:`${o}.0`},uniforms:{envMap:{value:null},samples:{value:1},weights:{value:x},latitudinal:{value:!1},dTheta:{value:0},mipInt:{value:0},poleAxis:{value:T}},vertexShader:Ic(),fragmentShader:`

			precision mediump float;
			precision mediump int;

			varying vec3 vOutputDirection;

			uniform sampler2D envMap;
			uniform int samples;
			uniform float weights[ n ];
			uniform bool latitudinal;
			uniform float dTheta;
			uniform float mipInt;
			uniform vec3 poleAxis;

			#define ENVMAP_TYPE_CUBE_UV
			#include <cube_uv_reflection_fragment>

			vec3 getSample( float theta, vec3 axis ) {

				float cosTheta = cos( theta );
				// Rodrigues' axis-angle rotation
				vec3 sampleDirection = vOutputDirection * cosTheta
					+ cross( axis, vOutputDirection ) * sin( theta )
					+ axis * dot( axis, vOutputDirection ) * ( 1.0 - cosTheta );

				return bilinearCubeUV( envMap, sampleDirection, mipInt );

			}

			void main() {

				vec3 axis = latitudinal ? poleAxis : cross( poleAxis, vOutputDirection );

				if ( all( equal( axis, vec3( 0.0 ) ) ) ) {

					axis = vec3( vOutputDirection.z, 0.0, - vOutputDirection.x );

				}

				axis = normalize( axis );

				gl_FragColor = vec4( 0.0, 0.0, 0.0, 1.0 );
				gl_FragColor.rgb += weights[ 0 ] * getSample( 0.0, axis );

				for ( int i = 1; i < n; i++ ) {

					if ( i >= samples ) {

						break;

					}

					float theta = dTheta * float( i );
					gl_FragColor.rgb += weights[ i ] * getSample( -1.0 * theta, axis );
					gl_FragColor.rgb += weights[ i ] * getSample( theta, axis );

				}

			}
		`,blending:ji,depthTest:!1,depthWrite:!1})}function Ed(){return new Xn({name:"EquirectangularToCubeUV",uniforms:{envMap:{value:null}},vertexShader:Ic(),fragmentShader:`

			precision mediump float;
			precision mediump int;

			varying vec3 vOutputDirection;

			uniform sampler2D envMap;

			#include <common>

			void main() {

				vec3 outputDirection = normalize( vOutputDirection );
				vec2 uv = equirectUv( outputDirection );

				gl_FragColor = vec4( texture2D ( envMap, uv ).rgb, 1.0 );

			}
		`,blending:ji,depthTest:!1,depthWrite:!1})}function Ad(){return new Xn({name:"CubemapToCubeUV",uniforms:{envMap:{value:null},flipEnvMap:{value:-1}},vertexShader:Ic(),fragmentShader:`

			precision mediump float;
			precision mediump int;

			uniform float flipEnvMap;

			varying vec3 vOutputDirection;

			uniform samplerCube envMap;

			void main() {

				gl_FragColor = textureCube( envMap, vec3( flipEnvMap * vOutputDirection.x, vOutputDirection.yz ) );

			}
		`,blending:ji,depthTest:!1,depthWrite:!1})}function Ic(){return`

		precision mediump float;
		precision mediump int;

		attribute float faceIndex;

		varying vec3 vOutputDirection;

		// RH coordinate system; PMREM face-indexing convention
		vec3 getDirection( vec2 uv, float face ) {

			uv = 2.0 * uv - 1.0;

			vec3 direction = vec3( uv, 1.0 );

			if ( face == 0.0 ) {

				direction = direction.zyx; // ( 1, v, u ) pos x

			} else if ( face == 1.0 ) {

				direction = direction.xzy;
				direction.xz *= -1.0; // ( -u, 1, -v ) pos y

			} else if ( face == 2.0 ) {

				direction.x *= -1.0; // ( -u, v, 1 ) pos z

			} else if ( face == 3.0 ) {

				direction = direction.zyx;
				direction.xz *= -1.0; // ( -1, v, -u ) neg x

			} else if ( face == 4.0 ) {

				direction = direction.xzy;
				direction.xy *= -1.0; // ( -u, -1, v ) neg y

			} else if ( face == 5.0 ) {

				direction.z *= -1.0; // ( u, v, -1 ) neg z

			}

			return direction;

		}

		void main() {

			vOutputDirection = getDirection( uv, faceIndex );
			gl_Position = vec4( position, 1.0 );

		}
	`}function O_(o){let f=new WeakMap,h=null;function x(C){if(C&&C.isTexture){const J=C.mapping,W=J===Ua||J===Na,j=J===Zs||J===ds;if(W||j){let k=f.get(C);const V=k!==void 0?k.texture.pmremVersion:0;if(C.isRenderTargetTexture&&C.pmremVersion!==V)return h===null&&(h=new Rc(o)),k=W?h.fromEquirectangular(C,k):h.fromCubemap(C,k),k.texture.pmremVersion=C.pmremVersion,f.set(C,k),k.texture;if(k!==void 0)return k.texture;{const q=C.image;return W&&q&&q.height>0||j&&q&&T(q)?(h===null&&(h=new Rc(o)),k=W?h.fromEquirectangular(C):h.fromCubemap(C),k.texture.pmremVersion=C.pmremVersion,f.set(C,k),C.addEventListener("dispose",S),k.texture):null}}}return C}function T(C){let J=0;const W=6;for(let j=0;j<W;j++)C[j]!==void 0&&J++;return J===W}function S(C){const J=C.target;J.removeEventListener("dispose",S);const W=f.get(J);W!==void 0&&(f.delete(J),W.dispose())}function N(){f=new WeakMap,h!==null&&(h.dispose(),h=null)}return{get:x,dispose:N}}function B_(o){const f={};function h(x){if(f[x]!==void 0)return f[x];let T;switch(x){case"WEBGL_depth_texture":T=o.getExtension("WEBGL_depth_texture")||o.getExtension("MOZ_WEBGL_depth_texture")||o.getExtension("WEBKIT_WEBGL_depth_texture");break;case"EXT_texture_filter_anisotropic":T=o.getExtension("EXT_texture_filter_anisotropic")||o.getExtension("MOZ_EXT_texture_filter_anisotropic")||o.getExtension("WEBKIT_EXT_texture_filter_anisotropic");break;case"WEBGL_compressed_texture_s3tc":T=o.getExtension("WEBGL_compressed_texture_s3tc")||o.getExtension("MOZ_WEBGL_compressed_texture_s3tc")||o.getExtension("WEBKIT_WEBGL_compressed_texture_s3tc");break;case"WEBGL_compressed_texture_pvrtc":T=o.getExtension("WEBGL_compressed_texture_pvrtc")||o.getExtension("WEBKIT_WEBGL_compressed_texture_pvrtc");break;default:T=o.getExtension(x)}return f[x]=T,T}return{has:function(x){return h(x)!==null},init:function(){h("EXT_color_buffer_float"),h("WEBGL_clip_cull_distance"),h("OES_texture_float_linear"),h("EXT_color_buffer_half_float"),h("WEBGL_multisampled_render_to_texture"),h("WEBGL_render_shared_exponent")},get:function(x){const T=h(x);return T===null&&Pl("THREE.WebGLRenderer: "+x+" extension not supported."),T}}}function z_(o,f,h,x){const T={},S=new WeakMap;function N(k){const V=k.target;V.index!==null&&f.remove(V.index);for(const lt in V.attributes)f.remove(V.attributes[lt]);V.removeEventListener("dispose",N),delete T[V.id];const q=S.get(V);q&&(f.remove(q),S.delete(V)),x.releaseStatesOfGeometry(V),V.isInstancedBufferGeometry===!0&&delete V._maxInstanceCount,h.memory.geometries--}function C(k,V){return T[V.id]===!0||(V.addEventListener("dispose",N),T[V.id]=!0,h.memory.geometries++),V}function J(k){const V=k.attributes;for(const q in V)f.update(V[q],o.ARRAY_BUFFER)}function W(k){const V=[],q=k.index,lt=k.attributes.position;let tt=0;if(q!==null){const Q=q.array;tt=q.version;for(let Y=0,z=Q.length;Y<z;Y+=3){const rt=Q[Y+0],K=Q[Y+1],et=Q[Y+2];V.push(rt,K,K,et,et,rt)}}else if(lt!==void 0){const Q=lt.array;tt=lt.version;for(let Y=0,z=Q.length/3-1;Y<z;Y+=3){const rt=Y+0,K=Y+1,et=Y+2;V.push(rt,K,K,et,et,rt)}}else return;const w=new(bm(V)?su:ru)(V,1);w.version=tt;const v=S.get(k);v&&f.remove(v),S.set(k,w)}function j(k){const V=S.get(k);if(V){const q=k.index;q!==null&&V.version<q.version&&W(k)}else W(k);return S.get(k)}return{get:C,update:J,getWireframeAttribute:j}}function k_(o,f,h){let x;function T(V){x=V}let S,N;function C(V){S=V.type,N=V.bytesPerElement}function J(V,q){o.drawElements(x,q,S,V*N),h.update(q,x,1)}function W(V,q,lt){lt!==0&&(o.drawElementsInstanced(x,q,S,V*N,lt),h.update(q,x,lt))}function j(V,q,lt){if(lt===0)return;f.get("WEBGL_multi_draw").multiDrawElementsWEBGL(x,q,0,S,V,0,lt);let w=0;for(let v=0;v<lt;v++)w+=q[v];h.update(w,x,1)}function k(V,q,lt,tt){if(lt===0)return;const w=f.get("WEBGL_multi_draw");if(w===null)for(let v=0;v<V.length;v++)W(V[v]/N,q[v],tt[v]);else{w.multiDrawElementsInstancedWEBGL(x,q,0,S,V,0,tt,0,lt);let v=0;for(let Q=0;Q<lt;Q++)v+=q[Q]*tt[Q];h.update(v,x,1)}}this.setMode=T,this.setIndex=C,this.render=J,this.renderInstances=W,this.renderMultiDraw=j,this.renderMultiDrawInstances=k}function V_(o){const f={geometries:0,textures:0},h={frame:0,calls:0,triangles:0,points:0,lines:0};function x(S,N,C){switch(h.calls++,N){case o.TRIANGLES:h.triangles+=C*(S/3);break;case o.LINES:h.lines+=C*(S/2);break;case o.LINE_STRIP:h.lines+=C*(S-1);break;case o.LINE_LOOP:h.lines+=C*S;break;case o.POINTS:h.points+=C*S;break;default:console.error("THREE.WebGLInfo: Unknown draw mode:",N);break}}function T(){h.calls=0,h.triangles=0,h.points=0,h.lines=0}return{memory:f,render:h,programs:null,autoReset:!0,reset:T,update:x}}function H_(o,f,h){const x=new WeakMap,T=new zn;function S(N,C,J){const W=N.morphTargetInfluences,j=C.morphAttributes.position||C.morphAttributes.normal||C.morphAttributes.color,k=j!==void 0?j.length:0;let V=x.get(C);if(V===void 0||V.count!==k){let I=function(){mt.dispose(),x.delete(C),C.removeEventListener("dispose",I)};var q=I;V!==void 0&&V.texture.dispose();const lt=C.morphAttributes.position!==void 0,tt=C.morphAttributes.normal!==void 0,w=C.morphAttributes.color!==void 0,v=C.morphAttributes.position||[],Q=C.morphAttributes.normal||[],Y=C.morphAttributes.color||[];let z=0;lt===!0&&(z=1),tt===!0&&(z=2),w===!0&&(z=3);let rt=C.attributes.position.count*z,K=1;rt>f.maxTextureSize&&(K=Math.ceil(rt/f.maxTextureSize),rt=f.maxTextureSize);const et=new Float32Array(rt*K*4*k),mt=new Ll(et,rt,K,k);mt.type=xn,mt.needsUpdate=!0;const L=z*4;for(let X=0;X<k;X++){const ct=v[X],gt=Q[X],St=Y[X],xt=rt*K*4*X;for(let _t=0;_t<ct.count;_t++){const wt=_t*L;lt===!0&&(T.fromBufferAttribute(ct,_t),et[xt+wt+0]=T.x,et[xt+wt+1]=T.y,et[xt+wt+2]=T.z,et[xt+wt+3]=0),tt===!0&&(T.fromBufferAttribute(gt,_t),et[xt+wt+4]=T.x,et[xt+wt+5]=T.y,et[xt+wt+6]=T.z,et[xt+wt+7]=0),w===!0&&(T.fromBufferAttribute(St,_t),et[xt+wt+8]=T.x,et[xt+wt+9]=T.y,et[xt+wt+10]=T.z,et[xt+wt+11]=St.itemSize===4?T.w:1)}}V={count:k,texture:mt,size:new cn(rt,K)},x.set(C,V),C.addEventListener("dispose",I)}if(N.isInstancedMesh===!0&&N.morphTexture!==null)J.getUniforms().setValue(o,"morphTexture",N.morphTexture,h);else{let lt=0;for(let w=0;w<W.length;w++)lt+=W[w];const tt=C.morphTargetsRelative?1:1-lt;J.getUniforms().setValue(o,"morphTargetBaseInfluence",tt),J.getUniforms().setValue(o,"morphTargetInfluences",W)}J.getUniforms().setValue(o,"morphTargetsTexture",V.texture,h),J.getUniforms().setValue(o,"morphTargetsTextureSize",V.size)}return{update:S}}function G_(o,f,h,x){let T=new WeakMap;function S(J){const W=x.render.frame,j=J.geometry,k=f.get(J,j);if(T.get(k)!==W&&(f.update(k),T.set(k,W)),J.isInstancedMesh&&(J.hasEventListener("dispose",C)===!1&&J.addEventListener("dispose",C),T.get(J)!==W&&(h.update(J.instanceMatrix,o.ARRAY_BUFFER),J.instanceColor!==null&&h.update(J.instanceColor,o.ARRAY_BUFFER),T.set(J,W))),J.isSkinnedMesh){const V=J.skeleton;T.get(V)!==W&&(V.update(),T.set(V,W))}return k}function N(){T=new WeakMap}function C(J){const W=J.target;W.removeEventListener("dispose",C),h.remove(W.instanceMatrix),W.instanceColor!==null&&h.remove(W.instanceColor)}return{update:S,dispose:N}}const wd=new lu,Cd=new Ul(1,1),Rd=new Ll,Id=new ou,Pd=new au,Ld=[],Dd=[],Ud=new Float32Array(16),Nd=new Float32Array(9),Fd=new Float32Array(4);function nr(o,f,h){const x=o[0];if(x<=0||x>0)return o;const T=f*h;let S=Ld[T];if(S===void 0&&(S=new Float32Array(T),Ld[T]=S),f!==0){x.toArray(S,0);for(let N=1,C=0;N!==f;++N)C+=h,o[N].toArray(S,C)}return S}function vn(o,f){if(o.length!==f.length)return!1;for(let h=0,x=o.length;h<x;h++)if(o[h]!==f[h])return!1;return!0}function yn(o,f){for(let h=0,x=f.length;h<x;h++)o[h]=f[h]}function Qa(o,f){let h=Dd[f];h===void 0&&(h=new Int32Array(f),Dd[f]=h);for(let x=0;x!==f;++x)h[x]=o.allocateTextureUnit();return h}function W_(o,f){const h=this.cache;h[0]!==f&&(o.uniform1f(this.addr,f),h[0]=f)}function X_(o,f){const h=this.cache;if(f.x!==void 0)(h[0]!==f.x||h[1]!==f.y)&&(o.uniform2f(this.addr,f.x,f.y),h[0]=f.x,h[1]=f.y);else{if(vn(h,f))return;o.uniform2fv(this.addr,f),yn(h,f)}}function q_(o,f){const h=this.cache;if(f.x!==void 0)(h[0]!==f.x||h[1]!==f.y||h[2]!==f.z)&&(o.uniform3f(this.addr,f.x,f.y,f.z),h[0]=f.x,h[1]=f.y,h[2]=f.z);else if(f.r!==void 0)(h[0]!==f.r||h[1]!==f.g||h[2]!==f.b)&&(o.uniform3f(this.addr,f.r,f.g,f.b),h[0]=f.r,h[1]=f.g,h[2]=f.b);else{if(vn(h,f))return;o.uniform3fv(this.addr,f),yn(h,f)}}function Y_(o,f){const h=this.cache;if(f.x!==void 0)(h[0]!==f.x||h[1]!==f.y||h[2]!==f.z||h[3]!==f.w)&&(o.uniform4f(this.addr,f.x,f.y,f.z,f.w),h[0]=f.x,h[1]=f.y,h[2]=f.z,h[3]=f.w);else{if(vn(h,f))return;o.uniform4fv(this.addr,f),yn(h,f)}}function Z_(o,f){const h=this.cache,x=f.elements;if(x===void 0){if(vn(h,f))return;o.uniformMatrix2fv(this.addr,!1,f),yn(h,f)}else{if(vn(h,x))return;Fd.set(x),o.uniformMatrix2fv(this.addr,!1,Fd),yn(h,x)}}function $_(o,f){const h=this.cache,x=f.elements;if(x===void 0){if(vn(h,f))return;o.uniformMatrix3fv(this.addr,!1,f),yn(h,f)}else{if(vn(h,x))return;Nd.set(x),o.uniformMatrix3fv(this.addr,!1,Nd),yn(h,x)}}function J_(o,f){const h=this.cache,x=f.elements;if(x===void 0){if(vn(h,f))return;o.uniformMatrix4fv(this.addr,!1,f),yn(h,f)}else{if(vn(h,x))return;Ud.set(x),o.uniformMatrix4fv(this.addr,!1,Ud),yn(h,x)}}function K_(o,f){const h=this.cache;h[0]!==f&&(o.uniform1i(this.addr,f),h[0]=f)}function Q_(o,f){const h=this.cache;if(f.x!==void 0)(h[0]!==f.x||h[1]!==f.y)&&(o.uniform2i(this.addr,f.x,f.y),h[0]=f.x,h[1]=f.y);else{if(vn(h,f))return;o.uniform2iv(this.addr,f),yn(h,f)}}function j_(o,f){const h=this.cache;if(f.x!==void 0)(h[0]!==f.x||h[1]!==f.y||h[2]!==f.z)&&(o.uniform3i(this.addr,f.x,f.y,f.z),h[0]=f.x,h[1]=f.y,h[2]=f.z);else{if(vn(h,f))return;o.uniform3iv(this.addr,f),yn(h,f)}}function t0(o,f){const h=this.cache;if(f.x!==void 0)(h[0]!==f.x||h[1]!==f.y||h[2]!==f.z||h[3]!==f.w)&&(o.uniform4i(this.addr,f.x,f.y,f.z,f.w),h[0]=f.x,h[1]=f.y,h[2]=f.z,h[3]=f.w);else{if(vn(h,f))return;o.uniform4iv(this.addr,f),yn(h,f)}}function e0(o,f){const h=this.cache;h[0]!==f&&(o.uniform1ui(this.addr,f),h[0]=f)}function n0(o,f){const h=this.cache;if(f.x!==void 0)(h[0]!==f.x||h[1]!==f.y)&&(o.uniform2ui(this.addr,f.x,f.y),h[0]=f.x,h[1]=f.y);else{if(vn(h,f))return;o.uniform2uiv(this.addr,f),yn(h,f)}}function i0(o,f){const h=this.cache;if(f.x!==void 0)(h[0]!==f.x||h[1]!==f.y||h[2]!==f.z)&&(o.uniform3ui(this.addr,f.x,f.y,f.z),h[0]=f.x,h[1]=f.y,h[2]=f.z);else{if(vn(h,f))return;o.uniform3uiv(this.addr,f),yn(h,f)}}function s0(o,f){const h=this.cache;if(f.x!==void 0)(h[0]!==f.x||h[1]!==f.y||h[2]!==f.z||h[3]!==f.w)&&(o.uniform4ui(this.addr,f.x,f.y,f.z,f.w),h[0]=f.x,h[1]=f.y,h[2]=f.z,h[3]=f.w);else{if(vn(h,f))return;o.uniform4uiv(this.addr,f),yn(h,f)}}function r0(o,f,h){const x=this.cache,T=h.allocateTextureUnit();x[0]!==T&&(o.uniform1i(this.addr,T),x[0]=T);let S;this.type===o.SAMPLER_2D_SHADOW?(Cd.compareFunction=Dl,S=Cd):S=wd,h.setTexture2D(f||S,T)}function a0(o,f,h){const x=this.cache,T=h.allocateTextureUnit();x[0]!==T&&(o.uniform1i(this.addr,T),x[0]=T),h.setTexture3D(f||Id,T)}function o0(o,f,h){const x=this.cache,T=h.allocateTextureUnit();x[0]!==T&&(o.uniform1i(this.addr,T),x[0]=T),h.setTextureCube(f||Pd,T)}function l0(o,f,h){const x=this.cache,T=h.allocateTextureUnit();x[0]!==T&&(o.uniform1i(this.addr,T),x[0]=T),h.setTexture2DArray(f||Rd,T)}function c0(o){switch(o){case 5126:return W_;case 35664:return X_;case 35665:return q_;case 35666:return Y_;case 35674:return Z_;case 35675:return $_;case 35676:return J_;case 5124:case 35670:return K_;case 35667:case 35671:return Q_;case 35668:case 35672:return j_;case 35669:case 35673:return t0;case 5125:return e0;case 36294:return n0;case 36295:return i0;case 36296:return s0;case 35678:case 36198:case 36298:case 36306:case 35682:return r0;case 35679:case 36299:case 36307:return a0;case 35680:case 36300:case 36308:case 36293:return o0;case 36289:case 36303:case 36311:case 36292:return l0}}function h0(o,f){o.uniform1fv(this.addr,f)}function u0(o,f){const h=nr(f,this.size,2);o.uniform2fv(this.addr,h)}function d0(o,f){const h=nr(f,this.size,3);o.uniform3fv(this.addr,h)}function f0(o,f){const h=nr(f,this.size,4);o.uniform4fv(this.addr,h)}function p0(o,f){const h=nr(f,this.size,4);o.uniformMatrix2fv(this.addr,!1,h)}function m0(o,f){const h=nr(f,this.size,9);o.uniformMatrix3fv(this.addr,!1,h)}function g0(o,f){const h=nr(f,this.size,16);o.uniformMatrix4fv(this.addr,!1,h)}function _0(o,f){o.uniform1iv(this.addr,f)}function x0(o,f){o.uniform2iv(this.addr,f)}function v0(o,f){o.uniform3iv(this.addr,f)}function y0(o,f){o.uniform4iv(this.addr,f)}function M0(o,f){o.uniform1uiv(this.addr,f)}function S0(o,f){o.uniform2uiv(this.addr,f)}function b0(o,f){o.uniform3uiv(this.addr,f)}function T0(o,f){o.uniform4uiv(this.addr,f)}function E0(o,f,h){const x=this.cache,T=f.length,S=Qa(h,T);vn(x,S)||(o.uniform1iv(this.addr,S),yn(x,S));for(let N=0;N!==T;++N)h.setTexture2D(f[N]||wd,S[N])}function A0(o,f,h){const x=this.cache,T=f.length,S=Qa(h,T);vn(x,S)||(o.uniform1iv(this.addr,S),yn(x,S));for(let N=0;N!==T;++N)h.setTexture3D(f[N]||Id,S[N])}function w0(o,f,h){const x=this.cache,T=f.length,S=Qa(h,T);vn(x,S)||(o.uniform1iv(this.addr,S),yn(x,S));for(let N=0;N!==T;++N)h.setTextureCube(f[N]||Pd,S[N])}function C0(o,f,h){const x=this.cache,T=f.length,S=Qa(h,T);vn(x,S)||(o.uniform1iv(this.addr,S),yn(x,S));for(let N=0;N!==T;++N)h.setTexture2DArray(f[N]||Rd,S[N])}function R0(o){switch(o){case 5126:return h0;case 35664:return u0;case 35665:return d0;case 35666:return f0;case 35674:return p0;case 35675:return m0;case 35676:return g0;case 5124:case 35670:return _0;case 35667:case 35671:return x0;case 35668:case 35672:return v0;case 35669:case 35673:return y0;case 5125:return M0;case 36294:return S0;case 36295:return b0;case 36296:return T0;case 35678:case 36198:case 36298:case 36306:case 35682:return E0;case 35679:case 36299:case 36307:return A0;case 35680:case 36300:case 36308:case 36293:return w0;case 36289:case 36303:case 36311:case 36292:return C0}}class I0{constructor(f,h,x){this.id=f,this.addr=x,this.cache=[],this.type=h.type,this.setValue=c0(h.type)}}class P0{constructor(f,h,x){this.id=f,this.addr=x,this.cache=[],this.type=h.type,this.size=h.size,this.setValue=R0(h.type)}}class L0{constructor(f){this.id=f,this.seq=[],this.map={}}setValue(f,h,x){const T=this.seq;for(let S=0,N=T.length;S!==N;++S){const C=T[S];C.setValue(f,h[C.id],x)}}}const Pc=/(\w+)(\])?(\[|\.)?/g;function Od(o,f){o.seq.push(f),o.map[f.id]=f}function D0(o,f,h){const x=o.name,T=x.length;for(Pc.lastIndex=0;;){const S=Pc.exec(x),N=Pc.lastIndex;let C=S[1];const J=S[2]==="]",W=S[3];if(J&&(C=C|0),W===void 0||W==="["&&N+2===T){Od(h,W===void 0?new I0(C,o,f):new P0(C,o,f));break}else{let k=h.map[C];k===void 0&&(k=new L0(C),Od(h,k)),h=k}}}class ja{constructor(f,h){this.seq=[],this.map={};const x=f.getProgramParameter(h,f.ACTIVE_UNIFORMS);for(let T=0;T<x;++T){const S=f.getActiveUniform(h,T),N=f.getUniformLocation(h,S.name);D0(S,N,this)}}setValue(f,h,x,T){const S=this.map[h];S!==void 0&&S.setValue(f,x,T)}setOptional(f,h,x){const T=h[x];T!==void 0&&this.setValue(f,x,T)}static upload(f,h,x,T){for(let S=0,N=h.length;S!==N;++S){const C=h[S],J=x[C.id];J.needsUpdate!==!1&&C.setValue(f,J.value,T)}}static seqWithValue(f,h){const x=[];for(let T=0,S=f.length;T!==S;++T){const N=f[T];N.id in h&&x.push(N)}return x}}function Bd(o,f,h){const x=o.createShader(f);return o.shaderSource(x,h),o.compileShader(x),x}const U0=37297;let N0=0;function F0(o,f){const h=o.split(`
`),x=[],T=Math.max(f-6,0),S=Math.min(f+6,h.length);for(let N=T;N<S;N++){const C=N+1;x.push(`${C===f?">":" "} ${C}: ${h[N]}`)}return x.join(`
`)}const zd=new be;function O0(o){se._getMatrix(zd,se.workingColorSpace,o);const f=`mat3( ${zd.elements.map(h=>h.toFixed(4))} )`;switch(se.getTransfer(o)){case Ol:return[f,"LinearTransferOETF"];case Pe:return[f,"sRGBTransferOETF"];default:return console.warn("THREE.WebGLProgram: Unsupported color space: ",o),[f,"LinearTransferOETF"]}}function kd(o,f,h){const x=o.getShaderParameter(f,o.COMPILE_STATUS),S=(o.getShaderInfoLog(f)||"").trim();if(x&&S==="")return"";const N=/ERROR: 0:(\d+)/.exec(S);if(N){const C=parseInt(N[1]);return h.toUpperCase()+`

`+S+`

`+F0(o.getShaderSource(f),C)}else return S}function B0(o,f){const h=O0(f);return[`vec4 ${o}( vec4 value ) {`,`	return ${h[1]}( vec4( value.rgb * ${h[0]}, value.a ) );`,"}"].join(`
`)}function z0(o,f){let h;switch(f){case gu:h="Linear";break;case mu:h="Reinhard";break;case pu:h="Cineon";break;case fu:h="ACESFilmic";break;case du:h="AgX";break;case uu:h="Neutral";break;case hu:h="Custom";break;default:console.warn("THREE.WebGLProgram: Unsupported toneMapping:",f),h="Linear"}return"vec3 "+o+"( vec3 color ) { return "+h+"ToneMapping( color ); }"}const to=new Be;function k0(){se.getLuminanceCoefficients(to);const o=to.x.toFixed(4),f=to.y.toFixed(4),h=to.z.toFixed(4);return["float luminance( const in vec3 rgb ) {",`	const vec3 weights = vec3( ${o}, ${f}, ${h} );`,"	return dot( weights, rgb );","}"].join(`
`)}function V0(o){return[o.extensionClipCullDistance?"#extension GL_ANGLE_clip_cull_distance : require":"",o.extensionMultiDraw?"#extension GL_ANGLE_multi_draw : require":""].filter(Wr).join(`
`)}function H0(o){const f=[];for(const h in o){const x=o[h];x!==!1&&f.push("#define "+h+" "+x)}return f.join(`
`)}function G0(o,f){const h={},x=o.getProgramParameter(f,o.ACTIVE_ATTRIBUTES);for(let T=0;T<x;T++){const S=o.getActiveAttrib(f,T),N=S.name;let C=1;S.type===o.FLOAT_MAT2&&(C=2),S.type===o.FLOAT_MAT3&&(C=3),S.type===o.FLOAT_MAT4&&(C=4),h[N]={type:S.type,location:o.getAttribLocation(f,N),locationSize:C}}return h}function Wr(o){return o!==""}function Vd(o,f){const h=f.numSpotLightShadows+f.numSpotLightMaps-f.numSpotLightShadowsWithMaps;return o.replace(/NUM_DIR_LIGHTS/g,f.numDirLights).replace(/NUM_SPOT_LIGHTS/g,f.numSpotLights).replace(/NUM_SPOT_LIGHT_MAPS/g,f.numSpotLightMaps).replace(/NUM_SPOT_LIGHT_COORDS/g,h).replace(/NUM_RECT_AREA_LIGHTS/g,f.numRectAreaLights).replace(/NUM_POINT_LIGHTS/g,f.numPointLights).replace(/NUM_HEMI_LIGHTS/g,f.numHemiLights).replace(/NUM_DIR_LIGHT_SHADOWS/g,f.numDirLightShadows).replace(/NUM_SPOT_LIGHT_SHADOWS_WITH_MAPS/g,f.numSpotLightShadowsWithMaps).replace(/NUM_SPOT_LIGHT_SHADOWS/g,f.numSpotLightShadows).replace(/NUM_POINT_LIGHT_SHADOWS/g,f.numPointLightShadows)}function Hd(o,f){return o.replace(/NUM_CLIPPING_PLANES/g,f.numClippingPlanes).replace(/UNION_CLIPPING_PLANES/g,f.numClippingPlanes-f.numClipIntersection)}const W0=/^[ \t]*#include +<([\w\d./]+)>/gm;function Lc(o){return o.replace(W0,q0)}const X0=new Map;function q0(o,f){let h=Me[f];if(h===void 0){const x=X0.get(f);if(x!==void 0)h=Me[x],console.warn('THREE.WebGLRenderer: Shader chunk "%s" has been deprecated. Use "%s" instead.',f,x);else throw new Error("Can not resolve #include <"+f+">")}return Lc(h)}const Y0=/#pragma unroll_loop_start\s+for\s*\(\s*int\s+i\s*=\s*(\d+)\s*;\s*i\s*<\s*(\d+)\s*;\s*i\s*\+\+\s*\)\s*{([\s\S]+?)}\s+#pragma unroll_loop_end/g;function Gd(o){return o.replace(Y0,Z0)}function Z0(o,f,h,x){let T="";for(let S=parseInt(f);S<parseInt(h);S++)T+=x.replace(/\[\s*i\s*\]/g,"[ "+S+" ]").replace(/UNROLLED_LOOP_INDEX/g,S);return T}function Wd(o){let f=`precision ${o.precision} float;
	precision ${o.precision} int;
	precision ${o.precision} sampler2D;
	precision ${o.precision} samplerCube;
	precision ${o.precision} sampler3D;
	precision ${o.precision} sampler2DArray;
	precision ${o.precision} sampler2DShadow;
	precision ${o.precision} samplerCubeShadow;
	precision ${o.precision} sampler2DArrayShadow;
	precision ${o.precision} isampler2D;
	precision ${o.precision} isampler3D;
	precision ${o.precision} isamplerCube;
	precision ${o.precision} isampler2DArray;
	precision ${o.precision} usampler2D;
	precision ${o.precision} usampler3D;
	precision ${o.precision} usamplerCube;
	precision ${o.precision} usampler2DArray;
	`;return o.precision==="highp"?f+=`
#define HIGH_PRECISION`:o.precision==="mediump"?f+=`
#define MEDIUM_PRECISION`:o.precision==="lowp"&&(f+=`
#define LOW_PRECISION`),f}function $0(o){let f="SHADOWMAP_TYPE_BASIC";return o.shadowMapType===Fl?f="SHADOWMAP_TYPE_PCF":o.shadowMapType===cu?f="SHADOWMAP_TYPE_PCF_SOFT":o.shadowMapType===Ci&&(f="SHADOWMAP_TYPE_VSM"),f}function J0(o){let f="ENVMAP_TYPE_CUBE";if(o.envMap)switch(o.envMapMode){case Zs:case ds:f="ENVMAP_TYPE_CUBE";break;case hn:f="ENVMAP_TYPE_CUBE_UV";break}return f}function K0(o){let f="ENVMAP_MODE_REFLECTION";if(o.envMap)switch(o.envMapMode){case ds:f="ENVMAP_MODE_REFRACTION";break}return f}function Q0(o){let f="ENVMAP_BLENDING_NONE";if(o.envMap)switch(o.combine){case vu:f="ENVMAP_BLENDING_MULTIPLY";break;case xu:f="ENVMAP_BLENDING_MIX";break;case _u:f="ENVMAP_BLENDING_ADD";break}return f}function j0(o){const f=o.envMapCubeUVHeight;if(f===null)return null;const h=Math.log2(f)-2,x=1/f;return{texelWidth:1/(3*Math.max(Math.pow(2,h),7*16)),texelHeight:x,maxMip:h}}function tx(o,f,h,x){const T=o.getContext(),S=h.defines;let N=h.vertexShader,C=h.fragmentShader;const J=$0(h),W=J0(h),j=K0(h),k=Q0(h),V=j0(h),q=V0(h),lt=H0(S),tt=T.createProgram();let w,v,Q=h.glslVersion?"#version "+h.glslVersion+`
`:"";h.isRawShaderMaterial?(w=["#define SHADER_TYPE "+h.shaderType,"#define SHADER_NAME "+h.shaderName,lt].filter(Wr).join(`
`),w.length>0&&(w+=`
`),v=["#define SHADER_TYPE "+h.shaderType,"#define SHADER_NAME "+h.shaderName,lt].filter(Wr).join(`
`),v.length>0&&(v+=`
`)):(w=[Wd(h),"#define SHADER_TYPE "+h.shaderType,"#define SHADER_NAME "+h.shaderName,lt,h.extensionClipCullDistance?"#define USE_CLIP_DISTANCE":"",h.batching?"#define USE_BATCHING":"",h.batchingColor?"#define USE_BATCHING_COLOR":"",h.instancing?"#define USE_INSTANCING":"",h.instancingColor?"#define USE_INSTANCING_COLOR":"",h.instancingMorph?"#define USE_INSTANCING_MORPH":"",h.useFog&&h.fog?"#define USE_FOG":"",h.useFog&&h.fogExp2?"#define FOG_EXP2":"",h.map?"#define USE_MAP":"",h.envMap?"#define USE_ENVMAP":"",h.envMap?"#define "+j:"",h.lightMap?"#define USE_LIGHTMAP":"",h.aoMap?"#define USE_AOMAP":"",h.bumpMap?"#define USE_BUMPMAP":"",h.normalMap?"#define USE_NORMALMAP":"",h.normalMapObjectSpace?"#define USE_NORMALMAP_OBJECTSPACE":"",h.normalMapTangentSpace?"#define USE_NORMALMAP_TANGENTSPACE":"",h.displacementMap?"#define USE_DISPLACEMENTMAP":"",h.emissiveMap?"#define USE_EMISSIVEMAP":"",h.anisotropy?"#define USE_ANISOTROPY":"",h.anisotropyMap?"#define USE_ANISOTROPYMAP":"",h.clearcoatMap?"#define USE_CLEARCOATMAP":"",h.clearcoatRoughnessMap?"#define USE_CLEARCOAT_ROUGHNESSMAP":"",h.clearcoatNormalMap?"#define USE_CLEARCOAT_NORMALMAP":"",h.iridescenceMap?"#define USE_IRIDESCENCEMAP":"",h.iridescenceThicknessMap?"#define USE_IRIDESCENCE_THICKNESSMAP":"",h.specularMap?"#define USE_SPECULARMAP":"",h.specularColorMap?"#define USE_SPECULAR_COLORMAP":"",h.specularIntensityMap?"#define USE_SPECULAR_INTENSITYMAP":"",h.roughnessMap?"#define USE_ROUGHNESSMAP":"",h.metalnessMap?"#define USE_METALNESSMAP":"",h.alphaMap?"#define USE_ALPHAMAP":"",h.alphaHash?"#define USE_ALPHAHASH":"",h.transmission?"#define USE_TRANSMISSION":"",h.transmissionMap?"#define USE_TRANSMISSIONMAP":"",h.thicknessMap?"#define USE_THICKNESSMAP":"",h.sheenColorMap?"#define USE_SHEEN_COLORMAP":"",h.sheenRoughnessMap?"#define USE_SHEEN_ROUGHNESSMAP":"",h.mapUv?"#define MAP_UV "+h.mapUv:"",h.alphaMapUv?"#define ALPHAMAP_UV "+h.alphaMapUv:"",h.lightMapUv?"#define LIGHTMAP_UV "+h.lightMapUv:"",h.aoMapUv?"#define AOMAP_UV "+h.aoMapUv:"",h.emissiveMapUv?"#define EMISSIVEMAP_UV "+h.emissiveMapUv:"",h.bumpMapUv?"#define BUMPMAP_UV "+h.bumpMapUv:"",h.normalMapUv?"#define NORMALMAP_UV "+h.normalMapUv:"",h.displacementMapUv?"#define DISPLACEMENTMAP_UV "+h.displacementMapUv:"",h.metalnessMapUv?"#define METALNESSMAP_UV "+h.metalnessMapUv:"",h.roughnessMapUv?"#define ROUGHNESSMAP_UV "+h.roughnessMapUv:"",h.anisotropyMapUv?"#define ANISOTROPYMAP_UV "+h.anisotropyMapUv:"",h.clearcoatMapUv?"#define CLEARCOATMAP_UV "+h.clearcoatMapUv:"",h.clearcoatNormalMapUv?"#define CLEARCOAT_NORMALMAP_UV "+h.clearcoatNormalMapUv:"",h.clearcoatRoughnessMapUv?"#define CLEARCOAT_ROUGHNESSMAP_UV "+h.clearcoatRoughnessMapUv:"",h.iridescenceMapUv?"#define IRIDESCENCEMAP_UV "+h.iridescenceMapUv:"",h.iridescenceThicknessMapUv?"#define IRIDESCENCE_THICKNESSMAP_UV "+h.iridescenceThicknessMapUv:"",h.sheenColorMapUv?"#define SHEEN_COLORMAP_UV "+h.sheenColorMapUv:"",h.sheenRoughnessMapUv?"#define SHEEN_ROUGHNESSMAP_UV "+h.sheenRoughnessMapUv:"",h.specularMapUv?"#define SPECULARMAP_UV "+h.specularMapUv:"",h.specularColorMapUv?"#define SPECULAR_COLORMAP_UV "+h.specularColorMapUv:"",h.specularIntensityMapUv?"#define SPECULAR_INTENSITYMAP_UV "+h.specularIntensityMapUv:"",h.transmissionMapUv?"#define TRANSMISSIONMAP_UV "+h.transmissionMapUv:"",h.thicknessMapUv?"#define THICKNESSMAP_UV "+h.thicknessMapUv:"",h.vertexTangents&&h.flatShading===!1?"#define USE_TANGENT":"",h.vertexColors?"#define USE_COLOR":"",h.vertexAlphas?"#define USE_COLOR_ALPHA":"",h.vertexUv1s?"#define USE_UV1":"",h.vertexUv2s?"#define USE_UV2":"",h.vertexUv3s?"#define USE_UV3":"",h.pointsUvs?"#define USE_POINTS_UV":"",h.flatShading?"#define FLAT_SHADED":"",h.skinning?"#define USE_SKINNING":"",h.morphTargets?"#define USE_MORPHTARGETS":"",h.morphNormals&&h.flatShading===!1?"#define USE_MORPHNORMALS":"",h.morphColors?"#define USE_MORPHCOLORS":"",h.morphTargetsCount>0?"#define MORPHTARGETS_TEXTURE_STRIDE "+h.morphTextureStride:"",h.morphTargetsCount>0?"#define MORPHTARGETS_COUNT "+h.morphTargetsCount:"",h.doubleSided?"#define DOUBLE_SIDED":"",h.flipSided?"#define FLIP_SIDED":"",h.shadowMapEnabled?"#define USE_SHADOWMAP":"",h.shadowMapEnabled?"#define "+J:"",h.sizeAttenuation?"#define USE_SIZEATTENUATION":"",h.numLightProbes>0?"#define USE_LIGHT_PROBES":"",h.logarithmicDepthBuffer?"#define USE_LOGARITHMIC_DEPTH_BUFFER":"",h.reversedDepthBuffer?"#define USE_REVERSED_DEPTH_BUFFER":"","uniform mat4 modelMatrix;","uniform mat4 modelViewMatrix;","uniform mat4 projectionMatrix;","uniform mat4 viewMatrix;","uniform mat3 normalMatrix;","uniform vec3 cameraPosition;","uniform bool isOrthographic;","#ifdef USE_INSTANCING","	attribute mat4 instanceMatrix;","#endif","#ifdef USE_INSTANCING_COLOR","	attribute vec3 instanceColor;","#endif","#ifdef USE_INSTANCING_MORPH","	uniform sampler2D morphTexture;","#endif","attribute vec3 position;","attribute vec3 normal;","attribute vec2 uv;","#ifdef USE_UV1","	attribute vec2 uv1;","#endif","#ifdef USE_UV2","	attribute vec2 uv2;","#endif","#ifdef USE_UV3","	attribute vec2 uv3;","#endif","#ifdef USE_TANGENT","	attribute vec4 tangent;","#endif","#if defined( USE_COLOR_ALPHA )","	attribute vec4 color;","#elif defined( USE_COLOR )","	attribute vec3 color;","#endif","#ifdef USE_SKINNING","	attribute vec4 skinIndex;","	attribute vec4 skinWeight;","#endif",`
`].filter(Wr).join(`
`),v=[Wd(h),"#define SHADER_TYPE "+h.shaderType,"#define SHADER_NAME "+h.shaderName,lt,h.useFog&&h.fog?"#define USE_FOG":"",h.useFog&&h.fogExp2?"#define FOG_EXP2":"",h.alphaToCoverage?"#define ALPHA_TO_COVERAGE":"",h.map?"#define USE_MAP":"",h.matcap?"#define USE_MATCAP":"",h.envMap?"#define USE_ENVMAP":"",h.envMap?"#define "+W:"",h.envMap?"#define "+j:"",h.envMap?"#define "+k:"",V?"#define CUBEUV_TEXEL_WIDTH "+V.texelWidth:"",V?"#define CUBEUV_TEXEL_HEIGHT "+V.texelHeight:"",V?"#define CUBEUV_MAX_MIP "+V.maxMip+".0":"",h.lightMap?"#define USE_LIGHTMAP":"",h.aoMap?"#define USE_AOMAP":"",h.bumpMap?"#define USE_BUMPMAP":"",h.normalMap?"#define USE_NORMALMAP":"",h.normalMapObjectSpace?"#define USE_NORMALMAP_OBJECTSPACE":"",h.normalMapTangentSpace?"#define USE_NORMALMAP_TANGENTSPACE":"",h.emissiveMap?"#define USE_EMISSIVEMAP":"",h.anisotropy?"#define USE_ANISOTROPY":"",h.anisotropyMap?"#define USE_ANISOTROPYMAP":"",h.clearcoat?"#define USE_CLEARCOAT":"",h.clearcoatMap?"#define USE_CLEARCOATMAP":"",h.clearcoatRoughnessMap?"#define USE_CLEARCOAT_ROUGHNESSMAP":"",h.clearcoatNormalMap?"#define USE_CLEARCOAT_NORMALMAP":"",h.dispersion?"#define USE_DISPERSION":"",h.iridescence?"#define USE_IRIDESCENCE":"",h.iridescenceMap?"#define USE_IRIDESCENCEMAP":"",h.iridescenceThicknessMap?"#define USE_IRIDESCENCE_THICKNESSMAP":"",h.specularMap?"#define USE_SPECULARMAP":"",h.specularColorMap?"#define USE_SPECULAR_COLORMAP":"",h.specularIntensityMap?"#define USE_SPECULAR_INTENSITYMAP":"",h.roughnessMap?"#define USE_ROUGHNESSMAP":"",h.metalnessMap?"#define USE_METALNESSMAP":"",h.alphaMap?"#define USE_ALPHAMAP":"",h.alphaTest?"#define USE_ALPHATEST":"",h.alphaHash?"#define USE_ALPHAHASH":"",h.sheen?"#define USE_SHEEN":"",h.sheenColorMap?"#define USE_SHEEN_COLORMAP":"",h.sheenRoughnessMap?"#define USE_SHEEN_ROUGHNESSMAP":"",h.transmission?"#define USE_TRANSMISSION":"",h.transmissionMap?"#define USE_TRANSMISSIONMAP":"",h.thicknessMap?"#define USE_THICKNESSMAP":"",h.vertexTangents&&h.flatShading===!1?"#define USE_TANGENT":"",h.vertexColors||h.instancingColor||h.batchingColor?"#define USE_COLOR":"",h.vertexAlphas?"#define USE_COLOR_ALPHA":"",h.vertexUv1s?"#define USE_UV1":"",h.vertexUv2s?"#define USE_UV2":"",h.vertexUv3s?"#define USE_UV3":"",h.pointsUvs?"#define USE_POINTS_UV":"",h.gradientMap?"#define USE_GRADIENTMAP":"",h.flatShading?"#define FLAT_SHADED":"",h.doubleSided?"#define DOUBLE_SIDED":"",h.flipSided?"#define FLIP_SIDED":"",h.shadowMapEnabled?"#define USE_SHADOWMAP":"",h.shadowMapEnabled?"#define "+J:"",h.premultipliedAlpha?"#define PREMULTIPLIED_ALPHA":"",h.numLightProbes>0?"#define USE_LIGHT_PROBES":"",h.decodeVideoTexture?"#define DECODE_VIDEO_TEXTURE":"",h.decodeVideoTextureEmissive?"#define DECODE_VIDEO_TEXTURE_EMISSIVE":"",h.logarithmicDepthBuffer?"#define USE_LOGARITHMIC_DEPTH_BUFFER":"",h.reversedDepthBuffer?"#define USE_REVERSED_DEPTH_BUFFER":"","uniform mat4 viewMatrix;","uniform vec3 cameraPosition;","uniform bool isOrthographic;",h.toneMapping!==Oi?"#define TONE_MAPPING":"",h.toneMapping!==Oi?Me.tonemapping_pars_fragment:"",h.toneMapping!==Oi?z0("toneMapping",h.toneMapping):"",h.dithering?"#define DITHERING":"",h.opaque?"#define OPAQUE":"",Me.colorspace_pars_fragment,B0("linearToOutputTexel",h.outputColorSpace),k0(),h.useDepthPacking?"#define DEPTH_PACKING "+h.depthPacking:"",`
`].filter(Wr).join(`
`)),N=Lc(N),N=Vd(N,h),N=Hd(N,h),C=Lc(C),C=Vd(C,h),C=Hd(C,h),N=Gd(N),C=Gd(C),h.isRawShaderMaterial!==!0&&(Q=`#version 300 es
`,w=[q,"#define attribute in","#define varying out","#define texture2D texture"].join(`
`)+`
`+w,v=["#define varying in",h.glslVersion===Nl?"":"layout(location = 0) out highp vec4 pc_fragColor;",h.glslVersion===Nl?"":"#define gl_FragColor pc_fragColor","#define gl_FragDepthEXT gl_FragDepth","#define texture2D texture","#define textureCube texture","#define texture2DProj textureProj","#define texture2DLodEXT textureLod","#define texture2DProjLodEXT textureProjLod","#define textureCubeLodEXT textureLod","#define texture2DGradEXT textureGrad","#define texture2DProjGradEXT textureProjGrad","#define textureCubeGradEXT textureGrad"].join(`
`)+`
`+v);const Y=Q+w+N,z=Q+v+C,rt=Bd(T,T.VERTEX_SHADER,Y),K=Bd(T,T.FRAGMENT_SHADER,z);T.attachShader(tt,rt),T.attachShader(tt,K),h.index0AttributeName!==void 0?T.bindAttribLocation(tt,0,h.index0AttributeName):h.morphTargets===!0&&T.bindAttribLocation(tt,0,"position"),T.linkProgram(tt);function et(X){if(o.debug.checkShaderErrors){const ct=T.getProgramInfoLog(tt)||"",gt=T.getShaderInfoLog(rt)||"",St=T.getShaderInfoLog(K)||"",xt=ct.trim(),_t=gt.trim(),wt=St.trim();let dt=!0,Kt=!0;if(T.getProgramParameter(tt,T.LINK_STATUS)===!1)if(dt=!1,typeof o.debug.onShaderError=="function")o.debug.onShaderError(T,tt,rt,K);else{const ae=kd(T,rt,"vertex"),_e=kd(T,K,"fragment");console.error("THREE.WebGLProgram: Shader Error "+T.getError()+" - VALIDATE_STATUS "+T.getProgramParameter(tt,T.VALIDATE_STATUS)+`

Material Name: `+X.name+`
Material Type: `+X.type+`

Program Info Log: `+xt+`
`+ae+`
`+_e)}else xt!==""?console.warn("THREE.WebGLProgram: Program Info Log:",xt):(_t===""||wt==="")&&(Kt=!1);Kt&&(X.diagnostics={runnable:dt,programLog:xt,vertexShader:{log:_t,prefix:w},fragmentShader:{log:wt,prefix:v}})}T.deleteShader(rt),T.deleteShader(K),mt=new ja(T,tt),L=G0(T,tt)}let mt;this.getUniforms=function(){return mt===void 0&&et(this),mt};let L;this.getAttributes=function(){return L===void 0&&et(this),L};let I=h.rendererExtensionParallelShaderCompile===!1;return this.isReady=function(){return I===!1&&(I=T.getProgramParameter(tt,U0)),I},this.destroy=function(){x.releaseStatesOfProgram(this),T.deleteProgram(tt),this.program=void 0},this.type=h.shaderType,this.name=h.shaderName,this.id=N0++,this.cacheKey=f,this.usedTimes=1,this.program=tt,this.vertexShader=rt,this.fragmentShader=K,this}let ex=0;class nx{constructor(){this.shaderCache=new Map,this.materialCache=new Map}update(f){const h=f.vertexShader,x=f.fragmentShader,T=this._getShaderStage(h),S=this._getShaderStage(x),N=this._getShaderCacheForMaterial(f);return N.has(T)===!1&&(N.add(T),T.usedTimes++),N.has(S)===!1&&(N.add(S),S.usedTimes++),this}remove(f){const h=this.materialCache.get(f);for(const x of h)x.usedTimes--,x.usedTimes===0&&this.shaderCache.delete(x.code);return this.materialCache.delete(f),this}getVertexShaderID(f){return this._getShaderStage(f.vertexShader).id}getFragmentShaderID(f){return this._getShaderStage(f.fragmentShader).id}dispose(){this.shaderCache.clear(),this.materialCache.clear()}_getShaderCacheForMaterial(f){const h=this.materialCache;let x=h.get(f);return x===void 0&&(x=new Set,h.set(f,x)),x}_getShaderStage(f){const h=this.shaderCache;let x=h.get(f);return x===void 0&&(x=new ix(f),h.set(f,x)),x}}class ix{constructor(f){this.id=ex++,this.code=f,this.usedTimes=0}}function sx(o,f,h,x,T,S,N){const C=new bu,J=new nx,W=new Set,j=[],k=T.logarithmicDepthBuffer,V=T.vertexTextures;let q=T.precision;const lt={MeshDepthMaterial:"depth",MeshDistanceMaterial:"distanceRGBA",MeshNormalMaterial:"normal",MeshBasicMaterial:"basic",MeshLambertMaterial:"lambert",MeshPhongMaterial:"phong",MeshToonMaterial:"toon",MeshStandardMaterial:"physical",MeshPhysicalMaterial:"physical",MeshMatcapMaterial:"matcap",LineBasicMaterial:"basic",LineDashedMaterial:"dashed",PointsMaterial:"points",ShadowMaterial:"shadow",SpriteMaterial:"sprite"};function tt(L){return W.add(L),L===0?"uv":`uv${L}`}function w(L,I,X,ct,gt){const St=ct.fog,xt=gt.geometry,_t=L.isMeshStandardMaterial?ct.environment:null,wt=(L.isMeshStandardMaterial?h:f).get(L.envMap||_t),dt=wt&&wt.mapping===hn?wt.image.height:null,Kt=lt[L.type];L.precision!==null&&(q=T.getMaxPrecision(L.precision),q!==L.precision&&console.warn("THREE.WebGLProgram.getParameters:",L.precision,"not supported, using",q,"instead."));const ae=xt.morphAttributes.position||xt.morphAttributes.normal||xt.morphAttributes.color,_e=ae!==void 0?ae.length:0;let Ne=0;xt.morphAttributes.position!==void 0&&(Ne=1),xt.morphAttributes.normal!==void 0&&(Ne=2),xt.morphAttributes.color!==void 0&&(Ne=3);let en,Qe,ke,ft;if(Kt){const Le=gi[Kt];en=Le.vertexShader,Qe=Le.fragmentShader}else en=L.vertexShader,Qe=L.fragmentShader,J.update(L),ke=J.getVertexShaderID(L),ft=J.getFragmentShaderID(L);const vt=o.getRenderTarget(),Wt=o.state.buffers.depth.getReversed(),ue=gt.isInstancedMesh===!0,jt=gt.isBatchedMesh===!0,Ce=!!L.map,un=!!L.matcap,O=!!wt,Xe=!!L.aoMap,pe=!!L.lightMap,ce=!!L.bumpMap,Yt=!!L.normalMap,qe=!!L.displacementMap,Zt=!!L.emissiveMap,xe=!!L.metalnessMap,pn=!!L.roughnessMap,nn=L.anisotropy>0,R=L.clearcoat>0,M=L.dispersion>0,Z=L.iridescence>0,ht=L.sheen>0,yt=L.transmission>0,ot=nn&&!!L.anisotropyMap,$t=R&&!!L.clearcoatMap,It=R&&!!L.clearcoatNormalMap,Xt=R&&!!L.clearcoatRoughnessMap,Ot=Z&&!!L.iridescenceMap,bt=Z&&!!L.iridescenceThicknessMap,Pt=ht&&!!L.sheenColorMap,oe=ht&&!!L.sheenRoughnessMap,Jt=!!L.specularMap,Ut=!!L.specularColorMap,me=!!L.specularIntensityMap,B=yt&&!!L.transmissionMap,Ct=yt&&!!L.thicknessMap,Lt=!!L.gradientMap,Bt=!!L.alphaMap,Tt=L.alphaTest>0,pt=!!L.alphaHash,qt=!!L.extensions;let de=Oi;L.toneMapped&&(vt===null||vt.isXRRenderTarget===!0)&&(de=o.toneMapping);const Ve={shaderID:Kt,shaderType:L.type,shaderName:L.name,vertexShader:en,fragmentShader:Qe,defines:L.defines,customVertexShaderID:ke,customFragmentShaderID:ft,isRawShaderMaterial:L.isRawShaderMaterial===!0,glslVersion:L.glslVersion,precision:q,batching:jt,batchingColor:jt&&gt._colorsTexture!==null,instancing:ue,instancingColor:ue&&gt.instanceColor!==null,instancingMorph:ue&&gt.morphTexture!==null,supportsVertexTextures:V,outputColorSpace:vt===null?o.outputColorSpace:vt.isXRRenderTarget===!0?vt.texture.colorSpace:Br,alphaToCoverage:!!L.alphaToCoverage,map:Ce,matcap:un,envMap:O,envMapMode:O&&wt.mapping,envMapCubeUVHeight:dt,aoMap:Xe,lightMap:pe,bumpMap:ce,normalMap:Yt,displacementMap:V&&qe,emissiveMap:Zt,normalMapObjectSpace:Yt&&L.normalMapType===Su,normalMapTangentSpace:Yt&&L.normalMapType===Mu,metalnessMap:xe,roughnessMap:pn,anisotropy:nn,anisotropyMap:ot,clearcoat:R,clearcoatMap:$t,clearcoatNormalMap:It,clearcoatRoughnessMap:Xt,dispersion:M,iridescence:Z,iridescenceMap:Ot,iridescenceThicknessMap:bt,sheen:ht,sheenColorMap:Pt,sheenRoughnessMap:oe,specularMap:Jt,specularColorMap:Ut,specularIntensityMap:me,transmission:yt,transmissionMap:B,thicknessMap:Ct,gradientMap:Lt,opaque:L.transparent===!1&&L.blending===zr&&L.alphaToCoverage===!1,alphaMap:Bt,alphaTest:Tt,alphaHash:pt,combine:L.combine,mapUv:Ce&&tt(L.map.channel),aoMapUv:Xe&&tt(L.aoMap.channel),lightMapUv:pe&&tt(L.lightMap.channel),bumpMapUv:ce&&tt(L.bumpMap.channel),normalMapUv:Yt&&tt(L.normalMap.channel),displacementMapUv:qe&&tt(L.displacementMap.channel),emissiveMapUv:Zt&&tt(L.emissiveMap.channel),metalnessMapUv:xe&&tt(L.metalnessMap.channel),roughnessMapUv:pn&&tt(L.roughnessMap.channel),anisotropyMapUv:ot&&tt(L.anisotropyMap.channel),clearcoatMapUv:$t&&tt(L.clearcoatMap.channel),clearcoatNormalMapUv:It&&tt(L.clearcoatNormalMap.channel),clearcoatRoughnessMapUv:Xt&&tt(L.clearcoatRoughnessMap.channel),iridescenceMapUv:Ot&&tt(L.iridescenceMap.channel),iridescenceThicknessMapUv:bt&&tt(L.iridescenceThicknessMap.channel),sheenColorMapUv:Pt&&tt(L.sheenColorMap.channel),sheenRoughnessMapUv:oe&&tt(L.sheenRoughnessMap.channel),specularMapUv:Jt&&tt(L.specularMap.channel),specularColorMapUv:Ut&&tt(L.specularColorMap.channel),specularIntensityMapUv:me&&tt(L.specularIntensityMap.channel),transmissionMapUv:B&&tt(L.transmissionMap.channel),thicknessMapUv:Ct&&tt(L.thicknessMap.channel),alphaMapUv:Bt&&tt(L.alphaMap.channel),vertexTangents:!!xt.attributes.tangent&&(Yt||nn),vertexColors:L.vertexColors,vertexAlphas:L.vertexColors===!0&&!!xt.attributes.color&&xt.attributes.color.itemSize===4,pointsUvs:gt.isPoints===!0&&!!xt.attributes.uv&&(Ce||Bt),fog:!!St,useFog:L.fog===!0,fogExp2:!!St&&St.isFogExp2,flatShading:L.flatShading===!0&&L.wireframe===!1,sizeAttenuation:L.sizeAttenuation===!0,logarithmicDepthBuffer:k,reversedDepthBuffer:Wt,skinning:gt.isSkinnedMesh===!0,morphTargets:xt.morphAttributes.position!==void 0,morphNormals:xt.morphAttributes.normal!==void 0,morphColors:xt.morphAttributes.color!==void 0,morphTargetsCount:_e,morphTextureStride:Ne,numDirLights:I.directional.length,numPointLights:I.point.length,numSpotLights:I.spot.length,numSpotLightMaps:I.spotLightMap.length,numRectAreaLights:I.rectArea.length,numHemiLights:I.hemi.length,numDirLightShadows:I.directionalShadowMap.length,numPointLightShadows:I.pointShadowMap.length,numSpotLightShadows:I.spotShadowMap.length,numSpotLightShadowsWithMaps:I.numSpotLightShadowsWithMaps,numLightProbes:I.numLightProbes,numClippingPlanes:N.numPlanes,numClipIntersection:N.numIntersection,dithering:L.dithering,shadowMapEnabled:o.shadowMap.enabled&&X.length>0,shadowMapType:o.shadowMap.type,toneMapping:de,decodeVideoTexture:Ce&&L.map.isVideoTexture===!0&&se.getTransfer(L.map.colorSpace)===Pe,decodeVideoTextureEmissive:Zt&&L.emissiveMap.isVideoTexture===!0&&se.getTransfer(L.emissiveMap.colorSpace)===Pe,premultipliedAlpha:L.premultipliedAlpha,doubleSided:L.side===Ri,flipSided:L.side===Re,useDepthPacking:L.depthPacking>=0,depthPacking:L.depthPacking||0,index0AttributeName:L.index0AttributeName,extensionClipCullDistance:qt&&L.extensions.clipCullDistance===!0&&x.has("WEBGL_clip_cull_distance"),extensionMultiDraw:(qt&&L.extensions.multiDraw===!0||jt)&&x.has("WEBGL_multi_draw"),rendererExtensionParallelShaderCompile:x.has("KHR_parallel_shader_compile"),customProgramCacheKey:L.customProgramCacheKey()};return Ve.vertexUv1s=W.has(1),Ve.vertexUv2s=W.has(2),Ve.vertexUv3s=W.has(3),W.clear(),Ve}function v(L){const I=[];if(L.shaderID?I.push(L.shaderID):(I.push(L.customVertexShaderID),I.push(L.customFragmentShaderID)),L.defines!==void 0)for(const X in L.defines)I.push(X),I.push(L.defines[X]);return L.isRawShaderMaterial===!1&&(Q(I,L),Y(I,L),I.push(o.outputColorSpace)),I.push(L.customProgramCacheKey),I.join()}function Q(L,I){L.push(I.precision),L.push(I.outputColorSpace),L.push(I.envMapMode),L.push(I.envMapCubeUVHeight),L.push(I.mapUv),L.push(I.alphaMapUv),L.push(I.lightMapUv),L.push(I.aoMapUv),L.push(I.bumpMapUv),L.push(I.normalMapUv),L.push(I.displacementMapUv),L.push(I.emissiveMapUv),L.push(I.metalnessMapUv),L.push(I.roughnessMapUv),L.push(I.anisotropyMapUv),L.push(I.clearcoatMapUv),L.push(I.clearcoatNormalMapUv),L.push(I.clearcoatRoughnessMapUv),L.push(I.iridescenceMapUv),L.push(I.iridescenceThicknessMapUv),L.push(I.sheenColorMapUv),L.push(I.sheenRoughnessMapUv),L.push(I.specularMapUv),L.push(I.specularColorMapUv),L.push(I.specularIntensityMapUv),L.push(I.transmissionMapUv),L.push(I.thicknessMapUv),L.push(I.combine),L.push(I.fogExp2),L.push(I.sizeAttenuation),L.push(I.morphTargetsCount),L.push(I.morphAttributeCount),L.push(I.numDirLights),L.push(I.numPointLights),L.push(I.numSpotLights),L.push(I.numSpotLightMaps),L.push(I.numHemiLights),L.push(I.numRectAreaLights),L.push(I.numDirLightShadows),L.push(I.numPointLightShadows),L.push(I.numSpotLightShadows),L.push(I.numSpotLightShadowsWithMaps),L.push(I.numLightProbes),L.push(I.shadowMapType),L.push(I.toneMapping),L.push(I.numClippingPlanes),L.push(I.numClipIntersection),L.push(I.depthPacking)}function Y(L,I){C.disableAll(),I.supportsVertexTextures&&C.enable(0),I.instancing&&C.enable(1),I.instancingColor&&C.enable(2),I.instancingMorph&&C.enable(3),I.matcap&&C.enable(4),I.envMap&&C.enable(5),I.normalMapObjectSpace&&C.enable(6),I.normalMapTangentSpace&&C.enable(7),I.clearcoat&&C.enable(8),I.iridescence&&C.enable(9),I.alphaTest&&C.enable(10),I.vertexColors&&C.enable(11),I.vertexAlphas&&C.enable(12),I.vertexUv1s&&C.enable(13),I.vertexUv2s&&C.enable(14),I.vertexUv3s&&C.enable(15),I.vertexTangents&&C.enable(16),I.anisotropy&&C.enable(17),I.alphaHash&&C.enable(18),I.batching&&C.enable(19),I.dispersion&&C.enable(20),I.batchingColor&&C.enable(21),I.gradientMap&&C.enable(22),L.push(C.mask),C.disableAll(),I.fog&&C.enable(0),I.useFog&&C.enable(1),I.flatShading&&C.enable(2),I.logarithmicDepthBuffer&&C.enable(3),I.reversedDepthBuffer&&C.enable(4),I.skinning&&C.enable(5),I.morphTargets&&C.enable(6),I.morphNormals&&C.enable(7),I.morphColors&&C.enable(8),I.premultipliedAlpha&&C.enable(9),I.shadowMapEnabled&&C.enable(10),I.doubleSided&&C.enable(11),I.flipSided&&C.enable(12),I.useDepthPacking&&C.enable(13),I.dithering&&C.enable(14),I.transmission&&C.enable(15),I.sheen&&C.enable(16),I.opaque&&C.enable(17),I.pointsUvs&&C.enable(18),I.decodeVideoTexture&&C.enable(19),I.decodeVideoTextureEmissive&&C.enable(20),I.alphaToCoverage&&C.enable(21),L.push(C.mask)}function z(L){const I=lt[L.type];let X;if(I){const ct=gi[I];X=yu.clone(ct.uniforms)}else X=L.uniforms;return X}function rt(L,I){let X;for(let ct=0,gt=j.length;ct<gt;ct++){const St=j[ct];if(St.cacheKey===I){X=St,++X.usedTimes;break}}return X===void 0&&(X=new tx(o,I,L,S),j.push(X)),X}function K(L){if(--L.usedTimes===0){const I=j.indexOf(L);j[I]=j[j.length-1],j.pop(),L.destroy()}}function et(L){J.remove(L)}function mt(){J.dispose()}return{getParameters:w,getProgramCacheKey:v,getUniforms:z,acquireProgram:rt,releaseProgram:K,releaseShaderCache:et,programs:j,dispose:mt}}function rx(){let o=new WeakMap;function f(N){return o.has(N)}function h(N){let C=o.get(N);return C===void 0&&(C={},o.set(N,C)),C}function x(N){o.delete(N)}function T(N,C,J){o.get(N)[C]=J}function S(){o=new WeakMap}return{has:f,get:h,remove:x,update:T,dispose:S}}function ax(o,f){return o.groupOrder!==f.groupOrder?o.groupOrder-f.groupOrder:o.renderOrder!==f.renderOrder?o.renderOrder-f.renderOrder:o.material.id!==f.material.id?o.material.id-f.material.id:o.z!==f.z?o.z-f.z:o.id-f.id}function Xd(o,f){return o.groupOrder!==f.groupOrder?o.groupOrder-f.groupOrder:o.renderOrder!==f.renderOrder?o.renderOrder-f.renderOrder:o.z!==f.z?f.z-o.z:o.id-f.id}function qd(){const o=[];let f=0;const h=[],x=[],T=[];function S(){f=0,h.length=0,x.length=0,T.length=0}function N(k,V,q,lt,tt,w){let v=o[f];return v===void 0?(v={id:k.id,object:k,geometry:V,material:q,groupOrder:lt,renderOrder:k.renderOrder,z:tt,group:w},o[f]=v):(v.id=k.id,v.object=k,v.geometry=V,v.material=q,v.groupOrder=lt,v.renderOrder=k.renderOrder,v.z=tt,v.group=w),f++,v}function C(k,V,q,lt,tt,w){const v=N(k,V,q,lt,tt,w);q.transmission>0?x.push(v):q.transparent===!0?T.push(v):h.push(v)}function J(k,V,q,lt,tt,w){const v=N(k,V,q,lt,tt,w);q.transmission>0?x.unshift(v):q.transparent===!0?T.unshift(v):h.unshift(v)}function W(k,V){h.length>1&&h.sort(k||ax),x.length>1&&x.sort(V||Xd),T.length>1&&T.sort(V||Xd)}function j(){for(let k=f,V=o.length;k<V;k++){const q=o[k];if(q.id===null)break;q.id=null,q.object=null,q.geometry=null,q.material=null,q.group=null}}return{opaque:h,transmissive:x,transparent:T,init:S,push:C,unshift:J,finish:j,sort:W}}function ox(){let o=new WeakMap;function f(x,T){const S=o.get(x);let N;return S===void 0?(N=new qd,o.set(x,[N])):T>=S.length?(N=new qd,S.push(N)):N=S[T],N}function h(){o=new WeakMap}return{get:f,dispose:h}}function lx(){const o={};return{get:function(f){if(o[f.id]!==void 0)return o[f.id];let h;switch(f.type){case"DirectionalLight":h={direction:new Be,color:new Ae};break;case"SpotLight":h={position:new Be,direction:new Be,color:new Ae,distance:0,coneCos:0,penumbraCos:0,decay:0};break;case"PointLight":h={position:new Be,color:new Ae,distance:0,decay:0};break;case"HemisphereLight":h={direction:new Be,skyColor:new Ae,groundColor:new Ae};break;case"RectAreaLight":h={color:new Ae,position:new Be,halfWidth:new Be,halfHeight:new Be};break}return o[f.id]=h,h}}}function cx(){const o={};return{get:function(f){if(o[f.id]!==void 0)return o[f.id];let h;switch(f.type){case"DirectionalLight":h={shadowIntensity:1,shadowBias:0,shadowNormalBias:0,shadowRadius:1,shadowMapSize:new cn};break;case"SpotLight":h={shadowIntensity:1,shadowBias:0,shadowNormalBias:0,shadowRadius:1,shadowMapSize:new cn};break;case"PointLight":h={shadowIntensity:1,shadowBias:0,shadowNormalBias:0,shadowRadius:1,shadowMapSize:new cn,shadowCameraNear:1,shadowCameraFar:1e3};break}return o[f.id]=h,h}}}let hx=0;function ux(o,f){return(f.castShadow?2:0)-(o.castShadow?2:0)+(f.map?1:0)-(o.map?1:0)}function dx(o){const f=new lx,h=cx(),x={version:0,hash:{directionalLength:-1,pointLength:-1,spotLength:-1,rectAreaLength:-1,hemiLength:-1,numDirectionalShadows:-1,numPointShadows:-1,numSpotShadows:-1,numSpotMaps:-1,numLightProbes:-1},ambient:[0,0,0],probe:[],directional:[],directionalShadow:[],directionalShadowMap:[],directionalShadowMatrix:[],spot:[],spotLightMap:[],spotShadow:[],spotShadowMap:[],spotLightMatrix:[],rectArea:[],rectAreaLTC1:null,rectAreaLTC2:null,point:[],pointShadow:[],pointShadowMap:[],pointShadowMatrix:[],hemi:[],numSpotLightShadowsWithMaps:0,numLightProbes:0};for(let W=0;W<9;W++)x.probe.push(new Be);const T=new Be,S=new qn,N=new qn;function C(W){let j=0,k=0,V=0;for(let L=0;L<9;L++)x.probe[L].set(0,0,0);let q=0,lt=0,tt=0,w=0,v=0,Q=0,Y=0,z=0,rt=0,K=0,et=0;W.sort(ux);for(let L=0,I=W.length;L<I;L++){const X=W[L],ct=X.color,gt=X.intensity,St=X.distance,xt=X.shadow&&X.shadow.map?X.shadow.map.texture:null;if(X.isAmbientLight)j+=ct.r*gt,k+=ct.g*gt,V+=ct.b*gt;else if(X.isLightProbe){for(let _t=0;_t<9;_t++)x.probe[_t].addScaledVector(X.sh.coefficients[_t],gt);et++}else if(X.isDirectionalLight){const _t=f.get(X);if(_t.color.copy(X.color).multiplyScalar(X.intensity),X.castShadow){const wt=X.shadow,dt=h.get(X);dt.shadowIntensity=wt.intensity,dt.shadowBias=wt.bias,dt.shadowNormalBias=wt.normalBias,dt.shadowRadius=wt.radius,dt.shadowMapSize=wt.mapSize,x.directionalShadow[q]=dt,x.directionalShadowMap[q]=xt,x.directionalShadowMatrix[q]=X.shadow.matrix,Q++}x.directional[q]=_t,q++}else if(X.isSpotLight){const _t=f.get(X);_t.position.setFromMatrixPosition(X.matrixWorld),_t.color.copy(ct).multiplyScalar(gt),_t.distance=St,_t.coneCos=Math.cos(X.angle),_t.penumbraCos=Math.cos(X.angle*(1-X.penumbra)),_t.decay=X.decay,x.spot[tt]=_t;const wt=X.shadow;if(X.map&&(x.spotLightMap[rt]=X.map,rt++,wt.updateMatrices(X),X.castShadow&&K++),x.spotLightMatrix[tt]=wt.matrix,X.castShadow){const dt=h.get(X);dt.shadowIntensity=wt.intensity,dt.shadowBias=wt.bias,dt.shadowNormalBias=wt.normalBias,dt.shadowRadius=wt.radius,dt.shadowMapSize=wt.mapSize,x.spotShadow[tt]=dt,x.spotShadowMap[tt]=xt,z++}tt++}else if(X.isRectAreaLight){const _t=f.get(X);_t.color.copy(ct).multiplyScalar(gt),_t.halfWidth.set(X.width*.5,0,0),_t.halfHeight.set(0,X.height*.5,0),x.rectArea[w]=_t,w++}else if(X.isPointLight){const _t=f.get(X);if(_t.color.copy(X.color).multiplyScalar(X.intensity),_t.distance=X.distance,_t.decay=X.decay,X.castShadow){const wt=X.shadow,dt=h.get(X);dt.shadowIntensity=wt.intensity,dt.shadowBias=wt.bias,dt.shadowNormalBias=wt.normalBias,dt.shadowRadius=wt.radius,dt.shadowMapSize=wt.mapSize,dt.shadowCameraNear=wt.camera.near,dt.shadowCameraFar=wt.camera.far,x.pointShadow[lt]=dt,x.pointShadowMap[lt]=xt,x.pointShadowMatrix[lt]=X.shadow.matrix,Y++}x.point[lt]=_t,lt++}else if(X.isHemisphereLight){const _t=f.get(X);_t.skyColor.copy(X.color).multiplyScalar(gt),_t.groundColor.copy(X.groundColor).multiplyScalar(gt),x.hemi[v]=_t,v++}}w>0&&(o.has("OES_texture_float_linear")===!0?(x.rectAreaLTC1=Dt.LTC_FLOAT_1,x.rectAreaLTC2=Dt.LTC_FLOAT_2):(x.rectAreaLTC1=Dt.LTC_HALF_1,x.rectAreaLTC2=Dt.LTC_HALF_2)),x.ambient[0]=j,x.ambient[1]=k,x.ambient[2]=V;const mt=x.hash;(mt.directionalLength!==q||mt.pointLength!==lt||mt.spotLength!==tt||mt.rectAreaLength!==w||mt.hemiLength!==v||mt.numDirectionalShadows!==Q||mt.numPointShadows!==Y||mt.numSpotShadows!==z||mt.numSpotMaps!==rt||mt.numLightProbes!==et)&&(x.directional.length=q,x.spot.length=tt,x.rectArea.length=w,x.point.length=lt,x.hemi.length=v,x.directionalShadow.length=Q,x.directionalShadowMap.length=Q,x.pointShadow.length=Y,x.pointShadowMap.length=Y,x.spotShadow.length=z,x.spotShadowMap.length=z,x.directionalShadowMatrix.length=Q,x.pointShadowMatrix.length=Y,x.spotLightMatrix.length=z+rt-K,x.spotLightMap.length=rt,x.numSpotLightShadowsWithMaps=K,x.numLightProbes=et,mt.directionalLength=q,mt.pointLength=lt,mt.spotLength=tt,mt.rectAreaLength=w,mt.hemiLength=v,mt.numDirectionalShadows=Q,mt.numPointShadows=Y,mt.numSpotShadows=z,mt.numSpotMaps=rt,mt.numLightProbes=et,x.version=hx++)}function J(W,j){let k=0,V=0,q=0,lt=0,tt=0;const w=j.matrixWorldInverse;for(let v=0,Q=W.length;v<Q;v++){const Y=W[v];if(Y.isDirectionalLight){const z=x.directional[k];z.direction.setFromMatrixPosition(Y.matrixWorld),T.setFromMatrixPosition(Y.target.matrixWorld),z.direction.sub(T),z.direction.transformDirection(w),k++}else if(Y.isSpotLight){const z=x.spot[q];z.position.setFromMatrixPosition(Y.matrixWorld),z.position.applyMatrix4(w),z.direction.setFromMatrixPosition(Y.matrixWorld),T.setFromMatrixPosition(Y.target.matrixWorld),z.direction.sub(T),z.direction.transformDirection(w),q++}else if(Y.isRectAreaLight){const z=x.rectArea[lt];z.position.setFromMatrixPosition(Y.matrixWorld),z.position.applyMatrix4(w),N.identity(),S.copy(Y.matrixWorld),S.premultiply(w),N.extractRotation(S),z.halfWidth.set(Y.width*.5,0,0),z.halfHeight.set(0,Y.height*.5,0),z.halfWidth.applyMatrix4(N),z.halfHeight.applyMatrix4(N),lt++}else if(Y.isPointLight){const z=x.point[V];z.position.setFromMatrixPosition(Y.matrixWorld),z.position.applyMatrix4(w),V++}else if(Y.isHemisphereLight){const z=x.hemi[tt];z.direction.setFromMatrixPosition(Y.matrixWorld),z.direction.transformDirection(w),tt++}}}return{setup:C,setupView:J,state:x}}function Yd(o){const f=new dx(o),h=[],x=[];function T(j){W.camera=j,h.length=0,x.length=0}function S(j){h.push(j)}function N(j){x.push(j)}function C(){f.setup(h)}function J(j){f.setupView(h,j)}const W={lightsArray:h,shadowsArray:x,camera:null,lights:f,transmissionRenderTarget:{}};return{init:T,state:W,setupLights:C,setupLightsView:J,pushLight:S,pushShadow:N}}function fx(o){let f=new WeakMap;function h(T,S=0){const N=f.get(T);let C;return N===void 0?(C=new Yd(o),f.set(T,[C])):S>=N.length?(C=new Yd(o),N.push(C)):C=N[S],C}function x(){f=new WeakMap}return{get:h,dispose:x}}const px=`void main() {
	gl_Position = vec4( position, 1.0 );
}`,mx=`uniform sampler2D shadow_pass;
uniform vec2 resolution;
uniform float radius;
#include <packing>
void main() {
	const float samples = float( VSM_SAMPLES );
	float mean = 0.0;
	float squared_mean = 0.0;
	float uvStride = samples <= 1.0 ? 0.0 : 2.0 / ( samples - 1.0 );
	float uvStart = samples <= 1.0 ? 0.0 : - 1.0;
	for ( float i = 0.0; i < samples; i ++ ) {
		float uvOffset = uvStart + i * uvStride;
		#ifdef HORIZONTAL_PASS
			vec2 distribution = unpackRGBATo2Half( texture2D( shadow_pass, ( gl_FragCoord.xy + vec2( uvOffset, 0.0 ) * radius ) / resolution ) );
			mean += distribution.x;
			squared_mean += distribution.y * distribution.y + distribution.x * distribution.x;
		#else
			float depth = unpackRGBAToDepth( texture2D( shadow_pass, ( gl_FragCoord.xy + vec2( 0.0, uvOffset ) * radius ) / resolution ) );
			mean += depth;
			squared_mean += depth * depth;
		#endif
	}
	mean = mean / samples;
	squared_mean = squared_mean / samples;
	float std_dev = sqrt( squared_mean - mean * mean );
	gl_FragColor = pack2HalfToRGBA( vec2( mean, std_dev ) );
}`;function gx(o,f,h){let x=new Bl;const T=new cn,S=new cn,N=new zn,C=new Tu({depthPacking:Eu}),J=new Au,W={},j=h.maxTextureSize,k={[wi]:Re,[Re]:wi,[Ri]:Ri},V=new Xn({defines:{VSM_SAMPLES:8},uniforms:{shadow_pass:{value:null},resolution:{value:new cn},radius:{value:4}},vertexShader:px,fragmentShader:mx}),q=V.clone();q.defines.HORIZONTAL_PASS=1;const lt=new Il;lt.setAttribute("position",new Or(new Float32Array([-1,-1,.5,3,-1,.5,-1,3,.5]),3));const tt=new _n(lt,V),w=this;this.enabled=!1,this.autoUpdate=!0,this.needsUpdate=!1,this.type=Fl;let v=this.type;this.render=function(K,et,mt){if(w.enabled===!1||w.autoUpdate===!1&&w.needsUpdate===!1||K.length===0)return;const L=o.getRenderTarget(),I=o.getActiveCubeFace(),X=o.getActiveMipmapLevel(),ct=o.state;ct.setBlending(ji),ct.buffers.depth.getReversed()===!0?ct.buffers.color.setClear(0,0,0,0):ct.buffers.color.setClear(1,1,1,1),ct.buffers.depth.setTest(!0),ct.setScissorTest(!1);const gt=v!==Ci&&this.type===Ci,St=v===Ci&&this.type!==Ci;for(let xt=0,_t=K.length;xt<_t;xt++){const wt=K[xt],dt=wt.shadow;if(dt===void 0){console.warn("THREE.WebGLShadowMap:",wt,"has no shadow.");continue}if(dt.autoUpdate===!1&&dt.needsUpdate===!1)continue;T.copy(dt.mapSize);const Kt=dt.getFrameExtents();if(T.multiply(Kt),S.copy(dt.mapSize),(T.x>j||T.y>j)&&(T.x>j&&(S.x=Math.floor(j/Kt.x),T.x=S.x*Kt.x,dt.mapSize.x=S.x),T.y>j&&(S.y=Math.floor(j/Kt.y),T.y=S.y*Kt.y,dt.mapSize.y=S.y)),dt.map===null||gt===!0||St===!0){const _e=this.type!==Ci?{minFilter:$s,magFilter:$s}:{};dt.map!==null&&dt.map.dispose(),dt.map=new fs(T.x,T.y,_e),dt.map.texture.name=wt.name+".shadowMap",dt.camera.updateProjectionMatrix()}o.setRenderTarget(dt.map),o.clear();const ae=dt.getViewportCount();for(let _e=0;_e<ae;_e++){const Ne=dt.getViewport(_e);N.set(S.x*Ne.x,S.y*Ne.y,S.x*Ne.z,S.y*Ne.w),ct.viewport(N),dt.updateMatrices(wt,_e),x=dt.getFrustum(),z(et,mt,dt.camera,wt,this.type)}dt.isPointLightShadow!==!0&&this.type===Ci&&Q(dt,mt),dt.needsUpdate=!1}v=this.type,w.needsUpdate=!1,o.setRenderTarget(L,I,X)};function Q(K,et){const mt=f.update(tt);V.defines.VSM_SAMPLES!==K.blurSamples&&(V.defines.VSM_SAMPLES=K.blurSamples,q.defines.VSM_SAMPLES=K.blurSamples,V.needsUpdate=!0,q.needsUpdate=!0),K.mapPass===null&&(K.mapPass=new fs(T.x,T.y)),V.uniforms.shadow_pass.value=K.map.texture,V.uniforms.resolution.value=K.mapSize,V.uniforms.radius.value=K.radius,o.setRenderTarget(K.mapPass),o.clear(),o.renderBufferDirect(et,null,mt,V,tt,null),q.uniforms.shadow_pass.value=K.mapPass.texture,q.uniforms.resolution.value=K.mapSize,q.uniforms.radius.value=K.radius,o.setRenderTarget(K.map),o.clear(),o.renderBufferDirect(et,null,mt,q,tt,null)}function Y(K,et,mt,L){let I=null;const X=mt.isPointLight===!0?K.customDistanceMaterial:K.customDepthMaterial;if(X!==void 0)I=X;else if(I=mt.isPointLight===!0?J:C,o.localClippingEnabled&&et.clipShadows===!0&&Array.isArray(et.clippingPlanes)&&et.clippingPlanes.length!==0||et.displacementMap&&et.displacementScale!==0||et.alphaMap&&et.alphaTest>0||et.map&&et.alphaTest>0||et.alphaToCoverage===!0){const ct=I.uuid,gt=et.uuid;let St=W[ct];St===void 0&&(St={},W[ct]=St);let xt=St[gt];xt===void 0&&(xt=I.clone(),St[gt]=xt,et.addEventListener("dispose",rt)),I=xt}if(I.visible=et.visible,I.wireframe=et.wireframe,L===Ci?I.side=et.shadowSide!==null?et.shadowSide:et.side:I.side=et.shadowSide!==null?et.shadowSide:k[et.side],I.alphaMap=et.alphaMap,I.alphaTest=et.alphaToCoverage===!0?.5:et.alphaTest,I.map=et.map,I.clipShadows=et.clipShadows,I.clippingPlanes=et.clippingPlanes,I.clipIntersection=et.clipIntersection,I.displacementMap=et.displacementMap,I.displacementScale=et.displacementScale,I.displacementBias=et.displacementBias,I.wireframeLinewidth=et.wireframeLinewidth,I.linewidth=et.linewidth,mt.isPointLight===!0&&I.isMeshDistanceMaterial===!0){const ct=o.properties.get(I);ct.light=mt}return I}function z(K,et,mt,L,I){if(K.visible===!1)return;if(K.layers.test(et.layers)&&(K.isMesh||K.isLine||K.isPoints)&&(K.castShadow||K.receiveShadow&&I===Ci)&&(!K.frustumCulled||x.intersectsObject(K))){K.modelViewMatrix.multiplyMatrices(mt.matrixWorldInverse,K.matrixWorld);const gt=f.update(K),St=K.material;if(Array.isArray(St)){const xt=gt.groups;for(let _t=0,wt=xt.length;_t<wt;_t++){const dt=xt[_t],Kt=St[dt.materialIndex];if(Kt&&Kt.visible){const ae=Y(K,Kt,L,I);K.onBeforeShadow(o,K,et,mt,gt,ae,dt),o.renderBufferDirect(mt,null,gt,ae,K,dt),K.onAfterShadow(o,K,et,mt,gt,ae,dt)}}}else if(St.visible){const xt=Y(K,St,L,I);K.onBeforeShadow(o,K,et,mt,gt,xt,null),o.renderBufferDirect(mt,null,gt,xt,K,null),K.onAfterShadow(o,K,et,mt,gt,xt,null)}}const ct=K.children;for(let gt=0,St=ct.length;gt<St;gt++)z(ct[gt],et,mt,L,I)}function rt(K){K.target.removeEventListener("dispose",rt);for(const mt in W){const L=W[mt],I=K.target.uuid;I in L&&(L[I].dispose(),delete L[I])}}}const _x={[Ha]:Va,[ka]:Oa,[za]:Fa,[kr]:Ba,[Va]:Ha,[Oa]:ka,[Fa]:za,[Ba]:kr};function xx(o,f){function h(){let B=!1;const Ct=new zn;let Lt=null;const Bt=new zn(0,0,0,0);return{setMask:function(Tt){Lt!==Tt&&!B&&(o.colorMask(Tt,Tt,Tt,Tt),Lt=Tt)},setLocked:function(Tt){B=Tt},setClear:function(Tt,pt,qt,de,Ve){Ve===!0&&(Tt*=de,pt*=de,qt*=de),Ct.set(Tt,pt,qt,de),Bt.equals(Ct)===!1&&(o.clearColor(Tt,pt,qt,de),Bt.copy(Ct))},reset:function(){B=!1,Lt=null,Bt.set(-1,0,0,0)}}}function x(){let B=!1,Ct=!1,Lt=null,Bt=null,Tt=null;return{setReversed:function(pt){if(Ct!==pt){const qt=f.get("EXT_clip_control");pt?qt.clipControlEXT(qt.LOWER_LEFT_EXT,qt.ZERO_TO_ONE_EXT):qt.clipControlEXT(qt.LOWER_LEFT_EXT,qt.NEGATIVE_ONE_TO_ONE_EXT),Ct=pt;const de=Tt;Tt=null,this.setClear(de)}},getReversed:function(){return Ct},setTest:function(pt){pt?vt(o.DEPTH_TEST):Wt(o.DEPTH_TEST)},setMask:function(pt){Lt!==pt&&!B&&(o.depthMask(pt),Lt=pt)},setFunc:function(pt){if(Ct&&(pt=_x[pt]),Bt!==pt){switch(pt){case Ha:o.depthFunc(o.NEVER);break;case Va:o.depthFunc(o.ALWAYS);break;case ka:o.depthFunc(o.LESS);break;case kr:o.depthFunc(o.LEQUAL);break;case za:o.depthFunc(o.EQUAL);break;case Ba:o.depthFunc(o.GEQUAL);break;case Oa:o.depthFunc(o.GREATER);break;case Fa:o.depthFunc(o.NOTEQUAL);break;default:o.depthFunc(o.LEQUAL)}Bt=pt}},setLocked:function(pt){B=pt},setClear:function(pt){Tt!==pt&&(Ct&&(pt=1-pt),o.clearDepth(pt),Tt=pt)},reset:function(){B=!1,Lt=null,Bt=null,Tt=null,Ct=!1}}}function T(){let B=!1,Ct=null,Lt=null,Bt=null,Tt=null,pt=null,qt=null,de=null,Ve=null;return{setTest:function(Le){B||(Le?vt(o.STENCIL_TEST):Wt(o.STENCIL_TEST))},setMask:function(Le){Ct!==Le&&!B&&(o.stencilMask(Le),Ct=Le)},setFunc:function(Le,Yn,En){(Lt!==Le||Bt!==Yn||Tt!==En)&&(o.stencilFunc(Le,Yn,En),Lt=Le,Bt=Yn,Tt=En)},setOp:function(Le,Yn,En){(pt!==Le||qt!==Yn||de!==En)&&(o.stencilOp(Le,Yn,En),pt=Le,qt=Yn,de=En)},setLocked:function(Le){B=Le},setClear:function(Le){Ve!==Le&&(o.clearStencil(Le),Ve=Le)},reset:function(){B=!1,Ct=null,Lt=null,Bt=null,Tt=null,pt=null,qt=null,de=null,Ve=null}}}const S=new h,N=new x,C=new T,J=new WeakMap,W=new WeakMap;let j={},k={},V=new WeakMap,q=[],lt=null,tt=!1,w=null,v=null,Q=null,Y=null,z=null,rt=null,K=null,et=new Ae(0,0,0),mt=0,L=!1,I=null,X=null,ct=null,gt=null,St=null;const xt=o.getParameter(o.MAX_COMBINED_TEXTURE_IMAGE_UNITS);let _t=!1,wt=0;const dt=o.getParameter(o.VERSION);dt.indexOf("WebGL")!==-1?(wt=parseFloat(/^WebGL (\d)/.exec(dt)[1]),_t=wt>=1):dt.indexOf("OpenGL ES")!==-1&&(wt=parseFloat(/^OpenGL ES (\d)/.exec(dt)[1]),_t=wt>=2);let Kt=null,ae={};const _e=o.getParameter(o.SCISSOR_BOX),Ne=o.getParameter(o.VIEWPORT),en=new zn().fromArray(_e),Qe=new zn().fromArray(Ne);function ke(B,Ct,Lt,Bt){const Tt=new Uint8Array(4),pt=o.createTexture();o.bindTexture(B,pt),o.texParameteri(B,o.TEXTURE_MIN_FILTER,o.NEAREST),o.texParameteri(B,o.TEXTURE_MAG_FILTER,o.NEAREST);for(let qt=0;qt<Lt;qt++)B===o.TEXTURE_3D||B===o.TEXTURE_2D_ARRAY?o.texImage3D(Ct,0,o.RGBA,1,1,Bt,0,o.RGBA,o.UNSIGNED_BYTE,Tt):o.texImage2D(Ct+qt,0,o.RGBA,1,1,0,o.RGBA,o.UNSIGNED_BYTE,Tt);return pt}const ft={};ft[o.TEXTURE_2D]=ke(o.TEXTURE_2D,o.TEXTURE_2D,1),ft[o.TEXTURE_CUBE_MAP]=ke(o.TEXTURE_CUBE_MAP,o.TEXTURE_CUBE_MAP_POSITIVE_X,6),ft[o.TEXTURE_2D_ARRAY]=ke(o.TEXTURE_2D_ARRAY,o.TEXTURE_2D_ARRAY,1,1),ft[o.TEXTURE_3D]=ke(o.TEXTURE_3D,o.TEXTURE_3D,1,1),S.setClear(0,0,0,1),N.setClear(1),C.setClear(0),vt(o.DEPTH_TEST),N.setFunc(kr),ce(!1),Yt(zl),vt(o.CULL_FACE),Xe(ji);function vt(B){j[B]!==!0&&(o.enable(B),j[B]=!0)}function Wt(B){j[B]!==!1&&(o.disable(B),j[B]=!1)}function ue(B,Ct){return k[B]!==Ct?(o.bindFramebuffer(B,Ct),k[B]=Ct,B===o.DRAW_FRAMEBUFFER&&(k[o.FRAMEBUFFER]=Ct),B===o.FRAMEBUFFER&&(k[o.DRAW_FRAMEBUFFER]=Ct),!0):!1}function jt(B,Ct){let Lt=q,Bt=!1;if(B){Lt=V.get(Ct),Lt===void 0&&(Lt=[],V.set(Ct,Lt));const Tt=B.textures;if(Lt.length!==Tt.length||Lt[0]!==o.COLOR_ATTACHMENT0){for(let pt=0,qt=Tt.length;pt<qt;pt++)Lt[pt]=o.COLOR_ATTACHMENT0+pt;Lt.length=Tt.length,Bt=!0}}else Lt[0]!==o.BACK&&(Lt[0]=o.BACK,Bt=!0);Bt&&o.drawBuffers(Lt)}function Ce(B){return lt!==B?(o.useProgram(B),lt=B,!0):!1}const un={[Js]:o.FUNC_ADD,[Cu]:o.FUNC_SUBTRACT,[wu]:o.FUNC_REVERSE_SUBTRACT};un[Yu]=o.MIN,un[Zu]=o.MAX;const O={[Gu]:o.ZERO,[Hu]:o.ONE,[Vu]:o.SRC_COLOR,[ku]:o.SRC_ALPHA,[zu]:o.SRC_ALPHA_SATURATE,[Bu]:o.DST_COLOR,[Ou]:o.DST_ALPHA,[Fu]:o.ONE_MINUS_SRC_COLOR,[Nu]:o.ONE_MINUS_SRC_ALPHA,[Uu]:o.ONE_MINUS_DST_COLOR,[Du]:o.ONE_MINUS_DST_ALPHA,[Lu]:o.CONSTANT_COLOR,[Pu]:o.ONE_MINUS_CONSTANT_COLOR,[Iu]:o.CONSTANT_ALPHA,[Ru]:o.ONE_MINUS_CONSTANT_ALPHA};function Xe(B,Ct,Lt,Bt,Tt,pt,qt,de,Ve,Le){if(B===ji){tt===!0&&(Wt(o.BLEND),tt=!1);return}if(tt===!1&&(vt(o.BLEND),tt=!0),B!==qu){if(B!==w||Le!==L){if((v!==Js||z!==Js)&&(o.blendEquation(o.FUNC_ADD),v=Js,z=Js),Le)switch(B){case zr:o.blendFuncSeparate(o.ONE,o.ONE_MINUS_SRC_ALPHA,o.ONE,o.ONE_MINUS_SRC_ALPHA);break;case Hl:o.blendFunc(o.ONE,o.ONE);break;case Vl:o.blendFuncSeparate(o.ZERO,o.ONE_MINUS_SRC_COLOR,o.ZERO,o.ONE);break;case kl:o.blendFuncSeparate(o.DST_COLOR,o.ONE_MINUS_SRC_ALPHA,o.ZERO,o.ONE);break;default:console.error("THREE.WebGLState: Invalid blending: ",B);break}else switch(B){case zr:o.blendFuncSeparate(o.SRC_ALPHA,o.ONE_MINUS_SRC_ALPHA,o.ONE,o.ONE_MINUS_SRC_ALPHA);break;case Hl:o.blendFuncSeparate(o.SRC_ALPHA,o.ONE,o.ONE,o.ONE);break;case Vl:console.error("THREE.WebGLState: SubtractiveBlending requires material.premultipliedAlpha = true");break;case kl:console.error("THREE.WebGLState: MultiplyBlending requires material.premultipliedAlpha = true");break;default:console.error("THREE.WebGLState: Invalid blending: ",B);break}Q=null,Y=null,rt=null,K=null,et.set(0,0,0),mt=0,w=B,L=Le}return}Tt=Tt||Ct,pt=pt||Lt,qt=qt||Bt,(Ct!==v||Tt!==z)&&(o.blendEquationSeparate(un[Ct],un[Tt]),v=Ct,z=Tt),(Lt!==Q||Bt!==Y||pt!==rt||qt!==K)&&(o.blendFuncSeparate(O[Lt],O[Bt],O[pt],O[qt]),Q=Lt,Y=Bt,rt=pt,K=qt),(de.equals(et)===!1||Ve!==mt)&&(o.blendColor(de.r,de.g,de.b,Ve),et.copy(de),mt=Ve),w=B,L=!1}function pe(B,Ct){B.side===Ri?Wt(o.CULL_FACE):vt(o.CULL_FACE);let Lt=B.side===Re;Ct&&(Lt=!Lt),ce(Lt),B.blending===zr&&B.transparent===!1?Xe(ji):Xe(B.blending,B.blendEquation,B.blendSrc,B.blendDst,B.blendEquationAlpha,B.blendSrcAlpha,B.blendDstAlpha,B.blendColor,B.blendAlpha,B.premultipliedAlpha),N.setFunc(B.depthFunc),N.setTest(B.depthTest),N.setMask(B.depthWrite),S.setMask(B.colorWrite);const Bt=B.stencilWrite;C.setTest(Bt),Bt&&(C.setMask(B.stencilWriteMask),C.setFunc(B.stencilFunc,B.stencilRef,B.stencilFuncMask),C.setOp(B.stencilFail,B.stencilZFail,B.stencilZPass)),Zt(B.polygonOffset,B.polygonOffsetFactor,B.polygonOffsetUnits),B.alphaToCoverage===!0?vt(o.SAMPLE_ALPHA_TO_COVERAGE):Wt(o.SAMPLE_ALPHA_TO_COVERAGE)}function ce(B){I!==B&&(B?o.frontFace(o.CW):o.frontFace(o.CCW),I=B)}function Yt(B){B!==Wu?(vt(o.CULL_FACE),B!==X&&(B===zl?o.cullFace(o.BACK):B===Xu?o.cullFace(o.FRONT):o.cullFace(o.FRONT_AND_BACK))):Wt(o.CULL_FACE),X=B}function qe(B){B!==ct&&(_t&&o.lineWidth(B),ct=B)}function Zt(B,Ct,Lt){B?(vt(o.POLYGON_OFFSET_FILL),(gt!==Ct||St!==Lt)&&(o.polygonOffset(Ct,Lt),gt=Ct,St=Lt)):Wt(o.POLYGON_OFFSET_FILL)}function xe(B){B?vt(o.SCISSOR_TEST):Wt(o.SCISSOR_TEST)}function pn(B){B===void 0&&(B=o.TEXTURE0+xt-1),Kt!==B&&(o.activeTexture(B),Kt=B)}function nn(B,Ct,Lt){Lt===void 0&&(Kt===null?Lt=o.TEXTURE0+xt-1:Lt=Kt);let Bt=ae[Lt];Bt===void 0&&(Bt={type:void 0,texture:void 0},ae[Lt]=Bt),(Bt.type!==B||Bt.texture!==Ct)&&(Kt!==Lt&&(o.activeTexture(Lt),Kt=Lt),o.bindTexture(B,Ct||ft[B]),Bt.type=B,Bt.texture=Ct)}function R(){const B=ae[Kt];B!==void 0&&B.type!==void 0&&(o.bindTexture(B.type,null),B.type=void 0,B.texture=void 0)}function M(){try{o.compressedTexImage2D(...arguments)}catch(B){console.error("THREE.WebGLState:",B)}}function Z(){try{o.compressedTexImage3D(...arguments)}catch(B){console.error("THREE.WebGLState:",B)}}function ht(){try{o.texSubImage2D(...arguments)}catch(B){console.error("THREE.WebGLState:",B)}}function yt(){try{o.texSubImage3D(...arguments)}catch(B){console.error("THREE.WebGLState:",B)}}function ot(){try{o.compressedTexSubImage2D(...arguments)}catch(B){console.error("THREE.WebGLState:",B)}}function $t(){try{o.compressedTexSubImage3D(...arguments)}catch(B){console.error("THREE.WebGLState:",B)}}function It(){try{o.texStorage2D(...arguments)}catch(B){console.error("THREE.WebGLState:",B)}}function Xt(){try{o.texStorage3D(...arguments)}catch(B){console.error("THREE.WebGLState:",B)}}function Ot(){try{o.texImage2D(...arguments)}catch(B){console.error("THREE.WebGLState:",B)}}function bt(){try{o.texImage3D(...arguments)}catch(B){console.error("THREE.WebGLState:",B)}}function Pt(B){en.equals(B)===!1&&(o.scissor(B.x,B.y,B.z,B.w),en.copy(B))}function oe(B){Qe.equals(B)===!1&&(o.viewport(B.x,B.y,B.z,B.w),Qe.copy(B))}function Jt(B,Ct){let Lt=W.get(Ct);Lt===void 0&&(Lt=new WeakMap,W.set(Ct,Lt));let Bt=Lt.get(B);Bt===void 0&&(Bt=o.getUniformBlockIndex(Ct,B.name),Lt.set(B,Bt))}function Ut(B,Ct){const Bt=W.get(Ct).get(B);J.get(Ct)!==Bt&&(o.uniformBlockBinding(Ct,Bt,B.__bindingPointIndex),J.set(Ct,Bt))}function me(){o.disable(o.BLEND),o.disable(o.CULL_FACE),o.disable(o.DEPTH_TEST),o.disable(o.POLYGON_OFFSET_FILL),o.disable(o.SCISSOR_TEST),o.disable(o.STENCIL_TEST),o.disable(o.SAMPLE_ALPHA_TO_COVERAGE),o.blendEquation(o.FUNC_ADD),o.blendFunc(o.ONE,o.ZERO),o.blendFuncSeparate(o.ONE,o.ZERO,o.ONE,o.ZERO),o.blendColor(0,0,0,0),o.colorMask(!0,!0,!0,!0),o.clearColor(0,0,0,0),o.depthMask(!0),o.depthFunc(o.LESS),N.setReversed(!1),o.clearDepth(1),o.stencilMask(4294967295),o.stencilFunc(o.ALWAYS,0,4294967295),o.stencilOp(o.KEEP,o.KEEP,o.KEEP),o.clearStencil(0),o.cullFace(o.BACK),o.frontFace(o.CCW),o.polygonOffset(0,0),o.activeTexture(o.TEXTURE0),o.bindFramebuffer(o.FRAMEBUFFER,null),o.bindFramebuffer(o.DRAW_FRAMEBUFFER,null),o.bindFramebuffer(o.READ_FRAMEBUFFER,null),o.useProgram(null),o.lineWidth(1),o.scissor(0,0,o.canvas.width,o.canvas.height),o.viewport(0,0,o.canvas.width,o.canvas.height),j={},Kt=null,ae={},k={},V=new WeakMap,q=[],lt=null,tt=!1,w=null,v=null,Q=null,Y=null,z=null,rt=null,K=null,et=new Ae(0,0,0),mt=0,L=!1,I=null,X=null,ct=null,gt=null,St=null,en.set(0,0,o.canvas.width,o.canvas.height),Qe.set(0,0,o.canvas.width,o.canvas.height),S.reset(),N.reset(),C.reset()}return{buffers:{color:S,depth:N,stencil:C},enable:vt,disable:Wt,bindFramebuffer:ue,drawBuffers:jt,useProgram:Ce,setBlending:Xe,setMaterial:pe,setFlipSided:ce,setCullFace:Yt,setLineWidth:qe,setPolygonOffset:Zt,setScissorTest:xe,activeTexture:pn,bindTexture:nn,unbindTexture:R,compressedTexImage2D:M,compressedTexImage3D:Z,texImage2D:Ot,texImage3D:bt,updateUBOMapping:Jt,uniformBlockBinding:Ut,texStorage2D:It,texStorage3D:Xt,texSubImage2D:ht,texSubImage3D:yt,compressedTexSubImage2D:ot,compressedTexSubImage3D:$t,scissor:Pt,viewport:oe,reset:me}}function vx(o,f,h,x,T,S,N){const C=f.has("WEBGL_multisampled_render_to_texture")?f.get("WEBGL_multisampled_render_to_texture"):null,J=typeof navigator=="undefined"?!1:/OculusBrowser/g.test(navigator.userAgent),W=new cn,j=new WeakMap;let k;const V=new WeakMap;let q=!1;try{q=typeof OffscreenCanvas!="undefined"&&new OffscreenCanvas(1,1).getContext("2d")!==null}catch{}function lt(R,M){return q?new OffscreenCanvas(R,M):Tm("canvas")}function tt(R,M,Z){let ht=1;const yt=nn(R);if((yt.width>Z||yt.height>Z)&&(ht=Z/Math.max(yt.width,yt.height)),ht<1)if(typeof HTMLImageElement!="undefined"&&R instanceof HTMLImageElement||typeof HTMLCanvasElement!="undefined"&&R instanceof HTMLCanvasElement||typeof ImageBitmap!="undefined"&&R instanceof ImageBitmap||typeof VideoFrame!="undefined"&&R instanceof VideoFrame){const ot=Math.floor(ht*yt.width),$t=Math.floor(ht*yt.height);k===void 0&&(k=lt(ot,$t));const It=M?lt(ot,$t):k;return It.width=ot,It.height=$t,It.getContext("2d").drawImage(R,0,0,ot,$t),console.warn("THREE.WebGLRenderer: Texture has been resized from ("+yt.width+"x"+yt.height+") to ("+ot+"x"+$t+")."),It}else return"data"in R&&console.warn("THREE.WebGLRenderer: Image in DataTexture is too big ("+yt.width+"x"+yt.height+")."),R;return R}function w(R){return R.generateMipmaps}function v(R){o.generateMipmap(R)}function Q(R){return R.isWebGLCubeRenderTarget?o.TEXTURE_CUBE_MAP:R.isWebGL3DRenderTarget?o.TEXTURE_3D:R.isWebGLArrayRenderTarget||R.isCompressedArrayTexture?o.TEXTURE_2D_ARRAY:o.TEXTURE_2D}function Y(R,M,Z,ht,yt=!1){if(R!==null){if(o[R]!==void 0)return o[R];console.warn("THREE.WebGLRenderer: Attempt to use non-existing WebGL internal format '"+R+"'")}let ot=M;if(M===o.RED&&(Z===o.FLOAT&&(ot=o.R32F),Z===o.HALF_FLOAT&&(ot=o.R16F),Z===o.UNSIGNED_BYTE&&(ot=o.R8)),M===o.RED_INTEGER&&(Z===o.UNSIGNED_BYTE&&(ot=o.R8UI),Z===o.UNSIGNED_SHORT&&(ot=o.R16UI),Z===o.UNSIGNED_INT&&(ot=o.R32UI),Z===o.BYTE&&(ot=o.R8I),Z===o.SHORT&&(ot=o.R16I),Z===o.INT&&(ot=o.R32I)),M===o.RG&&(Z===o.FLOAT&&(ot=o.RG32F),Z===o.HALF_FLOAT&&(ot=o.RG16F),Z===o.UNSIGNED_BYTE&&(ot=o.RG8)),M===o.RG_INTEGER&&(Z===o.UNSIGNED_BYTE&&(ot=o.RG8UI),Z===o.UNSIGNED_SHORT&&(ot=o.RG16UI),Z===o.UNSIGNED_INT&&(ot=o.RG32UI),Z===o.BYTE&&(ot=o.RG8I),Z===o.SHORT&&(ot=o.RG16I),Z===o.INT&&(ot=o.RG32I)),M===o.RGB_INTEGER&&(Z===o.UNSIGNED_BYTE&&(ot=o.RGB8UI),Z===o.UNSIGNED_SHORT&&(ot=o.RGB16UI),Z===o.UNSIGNED_INT&&(ot=o.RGB32UI),Z===o.BYTE&&(ot=o.RGB8I),Z===o.SHORT&&(ot=o.RGB16I),Z===o.INT&&(ot=o.RGB32I)),M===o.RGBA_INTEGER&&(Z===o.UNSIGNED_BYTE&&(ot=o.RGBA8UI),Z===o.UNSIGNED_SHORT&&(ot=o.RGBA16UI),Z===o.UNSIGNED_INT&&(ot=o.RGBA32UI),Z===o.BYTE&&(ot=o.RGBA8I),Z===o.SHORT&&(ot=o.RGBA16I),Z===o.INT&&(ot=o.RGBA32I)),M===o.RGB&&(Z===o.UNSIGNED_INT_5_9_9_9_REV&&(ot=o.RGB9_E5),Z===o.UNSIGNED_INT_10F_11F_11F_REV&&(ot=o.R11F_G11F_B10F)),M===o.RGBA){const $t=yt?Ol:se.getTransfer(ht);Z===o.FLOAT&&(ot=o.RGBA32F),Z===o.HALF_FLOAT&&(ot=o.RGBA16F),Z===o.UNSIGNED_BYTE&&(ot=$t===Pe?o.SRGB8_ALPHA8:o.RGBA8),Z===o.UNSIGNED_SHORT_4_4_4_4&&(ot=o.RGBA4),Z===o.UNSIGNED_SHORT_5_5_5_1&&(ot=o.RGB5_A1)}return(ot===o.R16F||ot===o.R32F||ot===o.RG16F||ot===o.RG32F||ot===o.RGBA16F||ot===o.RGBA32F)&&f.get("EXT_color_buffer_float"),ot}function z(R,M){let Z;return R?M===null||M===Qs||M===js?Z=o.DEPTH24_STENCIL8:M===xn?Z=o.DEPTH32F_STENCIL8:M===Gr&&(Z=o.DEPTH24_STENCIL8,console.warn("DepthTexture: 16 bit depth attachment is not supported with stencil. Using 24-bit attachment.")):M===null||M===Qs||M===js?Z=o.DEPTH_COMPONENT24:M===xn?Z=o.DEPTH_COMPONENT32F:M===Gr&&(Z=o.DEPTH_COMPONENT16),Z}function rt(R,M){return w(R)===!0||R.isFramebufferTexture&&R.minFilter!==$s&&R.minFilter!==ps?Math.log2(Math.max(M.width,M.height))+1:R.mipmaps!==void 0&&R.mipmaps.length>0?R.mipmaps.length:R.isCompressedTexture&&Array.isArray(R.image)?M.mipmaps.length:1}function K(R){const M=R.target;M.removeEventListener("dispose",K),mt(M),M.isVideoTexture&&j.delete(M)}function et(R){const M=R.target;M.removeEventListener("dispose",et),I(M)}function mt(R){const M=x.get(R);if(M.__webglInit===void 0)return;const Z=R.source,ht=V.get(Z);if(ht){const yt=ht[M.__cacheKey];yt.usedTimes--,yt.usedTimes===0&&L(R),Object.keys(ht).length===0&&V.delete(Z)}x.remove(R)}function L(R){const M=x.get(R);o.deleteTexture(M.__webglTexture);const Z=R.source,ht=V.get(Z);delete ht[M.__cacheKey],N.memory.textures--}function I(R){const M=x.get(R);if(R.depthTexture&&(R.depthTexture.dispose(),x.remove(R.depthTexture)),R.isWebGLCubeRenderTarget)for(let ht=0;ht<6;ht++){if(Array.isArray(M.__webglFramebuffer[ht]))for(let yt=0;yt<M.__webglFramebuffer[ht].length;yt++)o.deleteFramebuffer(M.__webglFramebuffer[ht][yt]);else o.deleteFramebuffer(M.__webglFramebuffer[ht]);M.__webglDepthbuffer&&o.deleteRenderbuffer(M.__webglDepthbuffer[ht])}else{if(Array.isArray(M.__webglFramebuffer))for(let ht=0;ht<M.__webglFramebuffer.length;ht++)o.deleteFramebuffer(M.__webglFramebuffer[ht]);else o.deleteFramebuffer(M.__webglFramebuffer);if(M.__webglDepthbuffer&&o.deleteRenderbuffer(M.__webglDepthbuffer),M.__webglMultisampledFramebuffer&&o.deleteFramebuffer(M.__webglMultisampledFramebuffer),M.__webglColorRenderbuffer)for(let ht=0;ht<M.__webglColorRenderbuffer.length;ht++)M.__webglColorRenderbuffer[ht]&&o.deleteRenderbuffer(M.__webglColorRenderbuffer[ht]);M.__webglDepthRenderbuffer&&o.deleteRenderbuffer(M.__webglDepthRenderbuffer)}const Z=R.textures;for(let ht=0,yt=Z.length;ht<yt;ht++){const ot=x.get(Z[ht]);ot.__webglTexture&&(o.deleteTexture(ot.__webglTexture),N.memory.textures--),x.remove(Z[ht])}x.remove(R)}let X=0;function ct(){X=0}function gt(){const R=X;return R>=T.maxTextures&&console.warn("THREE.WebGLTextures: Trying to use "+R+" texture units while this GPU supports only "+T.maxTextures),X+=1,R}function St(R){const M=[];return M.push(R.wrapS),M.push(R.wrapT),M.push(R.wrapR||0),M.push(R.magFilter),M.push(R.minFilter),M.push(R.anisotropy),M.push(R.internalFormat),M.push(R.format),M.push(R.type),M.push(R.generateMipmaps),M.push(R.premultiplyAlpha),M.push(R.flipY),M.push(R.unpackAlignment),M.push(R.colorSpace),M.join()}function xt(R,M){const Z=x.get(R);if(R.isVideoTexture&&xe(R),R.isRenderTargetTexture===!1&&R.isExternalTexture!==!0&&R.version>0&&Z.__version!==R.version){const ht=R.image;if(ht===null)console.warn("THREE.WebGLRenderer: Texture marked for update but no image data found.");else if(ht.complete===!1)console.warn("THREE.WebGLRenderer: Texture marked for update but image is incomplete");else{ft(Z,R,M);return}}else R.isExternalTexture&&(Z.__webglTexture=R.sourceTexture?R.sourceTexture:null);h.bindTexture(o.TEXTURE_2D,Z.__webglTexture,o.TEXTURE0+M)}function _t(R,M){const Z=x.get(R);if(R.isRenderTargetTexture===!1&&R.version>0&&Z.__version!==R.version){ft(Z,R,M);return}h.bindTexture(o.TEXTURE_2D_ARRAY,Z.__webglTexture,o.TEXTURE0+M)}function wt(R,M){const Z=x.get(R);if(R.isRenderTargetTexture===!1&&R.version>0&&Z.__version!==R.version){ft(Z,R,M);return}h.bindTexture(o.TEXTURE_3D,Z.__webglTexture,o.TEXTURE0+M)}function dt(R,M){const Z=x.get(R);if(R.version>0&&Z.__version!==R.version){vt(Z,R,M);return}h.bindTexture(o.TEXTURE_CUBE_MAP,Z.__webglTexture,o.TEXTURE0+M)}const Kt={[Ku]:o.REPEAT,[Ju]:o.CLAMP_TO_EDGE,[$u]:o.MIRRORED_REPEAT},ae={[$s]:o.NEAREST,[Qu]:o.NEAREST_MIPMAP_NEAREST,[Vr]:o.NEAREST_MIPMAP_LINEAR,[ps]:o.LINEAR,[Ga]:o.LINEAR_MIPMAP_NEAREST,[Ks]:o.LINEAR_MIPMAP_LINEAR},_e={[rd]:o.NEVER,[sd]:o.ALWAYS,[id]:o.LESS,[Dl]:o.LEQUAL,[nd]:o.EQUAL,[ed]:o.GEQUAL,[td]:o.GREATER,[ju]:o.NOTEQUAL};function Ne(R,M){if(M.type===xn&&f.has("OES_texture_float_linear")===!1&&(M.magFilter===ps||M.magFilter===Ga||M.magFilter===Vr||M.magFilter===Ks||M.minFilter===ps||M.minFilter===Ga||M.minFilter===Vr||M.minFilter===Ks)&&console.warn("THREE.WebGLRenderer: Unable to use linear filtering with floating point textures. OES_texture_float_linear not supported on this device."),o.texParameteri(R,o.TEXTURE_WRAP_S,Kt[M.wrapS]),o.texParameteri(R,o.TEXTURE_WRAP_T,Kt[M.wrapT]),(R===o.TEXTURE_3D||R===o.TEXTURE_2D_ARRAY)&&o.texParameteri(R,o.TEXTURE_WRAP_R,Kt[M.wrapR]),o.texParameteri(R,o.TEXTURE_MAG_FILTER,ae[M.magFilter]),o.texParameteri(R,o.TEXTURE_MIN_FILTER,ae[M.minFilter]),M.compareFunction&&(o.texParameteri(R,o.TEXTURE_COMPARE_MODE,o.COMPARE_REF_TO_TEXTURE),o.texParameteri(R,o.TEXTURE_COMPARE_FUNC,_e[M.compareFunction])),f.has("EXT_texture_filter_anisotropic")===!0){if(M.magFilter===$s||M.minFilter!==Vr&&M.minFilter!==Ks||M.type===xn&&f.has("OES_texture_float_linear")===!1)return;if(M.anisotropy>1||x.get(M).__currentAnisotropy){const Z=f.get("EXT_texture_filter_anisotropic");o.texParameterf(R,Z.TEXTURE_MAX_ANISOTROPY_EXT,Math.min(M.anisotropy,T.getMaxAnisotropy())),x.get(M).__currentAnisotropy=M.anisotropy}}}function en(R,M){let Z=!1;R.__webglInit===void 0&&(R.__webglInit=!0,M.addEventListener("dispose",K));const ht=M.source;let yt=V.get(ht);yt===void 0&&(yt={},V.set(ht,yt));const ot=St(M);if(ot!==R.__cacheKey){yt[ot]===void 0&&(yt[ot]={texture:o.createTexture(),usedTimes:0},N.memory.textures++,Z=!0),yt[ot].usedTimes++;const $t=yt[R.__cacheKey];$t!==void 0&&(yt[R.__cacheKey].usedTimes--,$t.usedTimes===0&&L(M)),R.__cacheKey=ot,R.__webglTexture=yt[ot].texture}return Z}function Qe(R,M,Z){return Math.floor(Math.floor(R/Z)/M)}function ke(R,M,Z,ht){const ot=R.updateRanges;if(ot.length===0)h.texSubImage2D(o.TEXTURE_2D,0,0,0,M.width,M.height,Z,ht,M.data);else{ot.sort((bt,Pt)=>bt.start-Pt.start);let $t=0;for(let bt=1;bt<ot.length;bt++){const Pt=ot[$t],oe=ot[bt],Jt=Pt.start+Pt.count,Ut=Qe(oe.start,M.width,4),me=Qe(Pt.start,M.width,4);oe.start<=Jt+1&&Ut===me&&Qe(oe.start+oe.count-1,M.width,4)===Ut?Pt.count=Math.max(Pt.count,oe.start+oe.count-Pt.start):(++$t,ot[$t]=oe)}ot.length=$t+1;const It=o.getParameter(o.UNPACK_ROW_LENGTH),Xt=o.getParameter(o.UNPACK_SKIP_PIXELS),Ot=o.getParameter(o.UNPACK_SKIP_ROWS);o.pixelStorei(o.UNPACK_ROW_LENGTH,M.width);for(let bt=0,Pt=ot.length;bt<Pt;bt++){const oe=ot[bt],Jt=Math.floor(oe.start/4),Ut=Math.ceil(oe.count/4),me=Jt%M.width,B=Math.floor(Jt/M.width),Ct=Ut,Lt=1;o.pixelStorei(o.UNPACK_SKIP_PIXELS,me),o.pixelStorei(o.UNPACK_SKIP_ROWS,B),h.texSubImage2D(o.TEXTURE_2D,0,me,B,Ct,Lt,Z,ht,M.data)}R.clearUpdateRanges(),o.pixelStorei(o.UNPACK_ROW_LENGTH,It),o.pixelStorei(o.UNPACK_SKIP_PIXELS,Xt),o.pixelStorei(o.UNPACK_SKIP_ROWS,Ot)}}function ft(R,M,Z){let ht=o.TEXTURE_2D;(M.isDataArrayTexture||M.isCompressedArrayTexture)&&(ht=o.TEXTURE_2D_ARRAY),M.isData3DTexture&&(ht=o.TEXTURE_3D);const yt=en(R,M),ot=M.source;h.bindTexture(ht,R.__webglTexture,o.TEXTURE0+Z);const $t=x.get(ot);if(ot.version!==$t.__version||yt===!0){h.activeTexture(o.TEXTURE0+Z);const It=se.getPrimaries(se.workingColorSpace),Xt=M.colorSpace===ms?null:se.getPrimaries(M.colorSpace),Ot=M.colorSpace===ms||It===Xt?o.NONE:o.BROWSER_DEFAULT_WEBGL;o.pixelStorei(o.UNPACK_FLIP_Y_WEBGL,M.flipY),o.pixelStorei(o.UNPACK_PREMULTIPLY_ALPHA_WEBGL,M.premultiplyAlpha),o.pixelStorei(o.UNPACK_ALIGNMENT,M.unpackAlignment),o.pixelStorei(o.UNPACK_COLORSPACE_CONVERSION_WEBGL,Ot);let bt=tt(M.image,!1,T.maxTextureSize);bt=pn(M,bt);const Pt=S.convert(M.format,M.colorSpace),oe=S.convert(M.type);let Jt=Y(M.internalFormat,Pt,oe,M.colorSpace,M.isVideoTexture);Ne(ht,M);let Ut;const me=M.mipmaps,B=M.isVideoTexture!==!0,Ct=$t.__version===void 0||yt===!0,Lt=ot.dataReady,Bt=rt(M,bt);if(M.isDepthTexture)Jt=z(M.format===Hr,M.type),Ct&&(B?h.texStorage2D(o.TEXTURE_2D,1,Jt,bt.width,bt.height):h.texImage2D(o.TEXTURE_2D,0,Jt,bt.width,bt.height,0,Pt,oe,null));else if(M.isDataTexture)if(me.length>0){B&&Ct&&h.texStorage2D(o.TEXTURE_2D,Bt,Jt,me[0].width,me[0].height);for(let Tt=0,pt=me.length;Tt<pt;Tt++)Ut=me[Tt],B?Lt&&h.texSubImage2D(o.TEXTURE_2D,Tt,0,0,Ut.width,Ut.height,Pt,oe,Ut.data):h.texImage2D(o.TEXTURE_2D,Tt,Jt,Ut.width,Ut.height,0,Pt,oe,Ut.data);M.generateMipmaps=!1}else B?(Ct&&h.texStorage2D(o.TEXTURE_2D,Bt,Jt,bt.width,bt.height),Lt&&ke(M,bt,Pt,oe)):h.texImage2D(o.TEXTURE_2D,0,Jt,bt.width,bt.height,0,Pt,oe,bt.data);else if(M.isCompressedTexture)if(M.isCompressedArrayTexture){B&&Ct&&h.texStorage3D(o.TEXTURE_2D_ARRAY,Bt,Jt,me[0].width,me[0].height,bt.depth);for(let Tt=0,pt=me.length;Tt<pt;Tt++)if(Ut=me[Tt],M.format!==Ke)if(Pt!==null)if(B){if(Lt)if(M.layerUpdates.size>0){const qt=ad(Ut.width,Ut.height,M.format,M.type);for(const de of M.layerUpdates){const Ve=Ut.data.subarray(de*qt/Ut.data.BYTES_PER_ELEMENT,(de+1)*qt/Ut.data.BYTES_PER_ELEMENT);h.compressedTexSubImage3D(o.TEXTURE_2D_ARRAY,Tt,0,0,de,Ut.width,Ut.height,1,Pt,Ve)}M.clearLayerUpdates()}else h.compressedTexSubImage3D(o.TEXTURE_2D_ARRAY,Tt,0,0,0,Ut.width,Ut.height,bt.depth,Pt,Ut.data)}else h.compressedTexImage3D(o.TEXTURE_2D_ARRAY,Tt,Jt,Ut.width,Ut.height,bt.depth,0,Ut.data,0,0);else console.warn("THREE.WebGLRenderer: Attempt to load unsupported compressed texture format in .uploadTexture()");else B?Lt&&h.texSubImage3D(o.TEXTURE_2D_ARRAY,Tt,0,0,0,Ut.width,Ut.height,bt.depth,Pt,oe,Ut.data):h.texImage3D(o.TEXTURE_2D_ARRAY,Tt,Jt,Ut.width,Ut.height,bt.depth,0,Pt,oe,Ut.data)}else{B&&Ct&&h.texStorage2D(o.TEXTURE_2D,Bt,Jt,me[0].width,me[0].height);for(let Tt=0,pt=me.length;Tt<pt;Tt++)Ut=me[Tt],M.format!==Ke?Pt!==null?B?Lt&&h.compressedTexSubImage2D(o.TEXTURE_2D,Tt,0,0,Ut.width,Ut.height,Pt,Ut.data):h.compressedTexImage2D(o.TEXTURE_2D,Tt,Jt,Ut.width,Ut.height,0,Ut.data):console.warn("THREE.WebGLRenderer: Attempt to load unsupported compressed texture format in .uploadTexture()"):B?Lt&&h.texSubImage2D(o.TEXTURE_2D,Tt,0,0,Ut.width,Ut.height,Pt,oe,Ut.data):h.texImage2D(o.TEXTURE_2D,Tt,Jt,Ut.width,Ut.height,0,Pt,oe,Ut.data)}else if(M.isDataArrayTexture)if(B){if(Ct&&h.texStorage3D(o.TEXTURE_2D_ARRAY,Bt,Jt,bt.width,bt.height,bt.depth),Lt)if(M.layerUpdates.size>0){const Tt=ad(bt.width,bt.height,M.format,M.type);for(const pt of M.layerUpdates){const qt=bt.data.subarray(pt*Tt/bt.data.BYTES_PER_ELEMENT,(pt+1)*Tt/bt.data.BYTES_PER_ELEMENT);h.texSubImage3D(o.TEXTURE_2D_ARRAY,0,0,0,pt,bt.width,bt.height,1,Pt,oe,qt)}M.clearLayerUpdates()}else h.texSubImage3D(o.TEXTURE_2D_ARRAY,0,0,0,0,bt.width,bt.height,bt.depth,Pt,oe,bt.data)}else h.texImage3D(o.TEXTURE_2D_ARRAY,0,Jt,bt.width,bt.height,bt.depth,0,Pt,oe,bt.data);else if(M.isData3DTexture)B?(Ct&&h.texStorage3D(o.TEXTURE_3D,Bt,Jt,bt.width,bt.height,bt.depth),Lt&&h.texSubImage3D(o.TEXTURE_3D,0,0,0,0,bt.width,bt.height,bt.depth,Pt,oe,bt.data)):h.texImage3D(o.TEXTURE_3D,0,Jt,bt.width,bt.height,bt.depth,0,Pt,oe,bt.data);else if(M.isFramebufferTexture){if(Ct)if(B)h.texStorage2D(o.TEXTURE_2D,Bt,Jt,bt.width,bt.height);else{let Tt=bt.width,pt=bt.height;for(let qt=0;qt<Bt;qt++)h.texImage2D(o.TEXTURE_2D,qt,Jt,Tt,pt,0,Pt,oe,null),Tt>>=1,pt>>=1}}else if(me.length>0){if(B&&Ct){const Tt=nn(me[0]);h.texStorage2D(o.TEXTURE_2D,Bt,Jt,Tt.width,Tt.height)}for(let Tt=0,pt=me.length;Tt<pt;Tt++)Ut=me[Tt],B?Lt&&h.texSubImage2D(o.TEXTURE_2D,Tt,0,0,Pt,oe,Ut):h.texImage2D(o.TEXTURE_2D,Tt,Jt,Pt,oe,Ut);M.generateMipmaps=!1}else if(B){if(Ct){const Tt=nn(bt);h.texStorage2D(o.TEXTURE_2D,Bt,Jt,Tt.width,Tt.height)}Lt&&h.texSubImage2D(o.TEXTURE_2D,0,0,0,Pt,oe,bt)}else h.texImage2D(o.TEXTURE_2D,0,Jt,Pt,oe,bt);w(M)&&v(ht),$t.__version=ot.version,M.onUpdate&&M.onUpdate(M)}R.__version=M.version}function vt(R,M,Z){if(M.image.length!==6)return;const ht=en(R,M),yt=M.source;h.bindTexture(o.TEXTURE_CUBE_MAP,R.__webglTexture,o.TEXTURE0+Z);const ot=x.get(yt);if(yt.version!==ot.__version||ht===!0){h.activeTexture(o.TEXTURE0+Z);const $t=se.getPrimaries(se.workingColorSpace),It=M.colorSpace===ms?null:se.getPrimaries(M.colorSpace),Xt=M.colorSpace===ms||$t===It?o.NONE:o.BROWSER_DEFAULT_WEBGL;o.pixelStorei(o.UNPACK_FLIP_Y_WEBGL,M.flipY),o.pixelStorei(o.UNPACK_PREMULTIPLY_ALPHA_WEBGL,M.premultiplyAlpha),o.pixelStorei(o.UNPACK_ALIGNMENT,M.unpackAlignment),o.pixelStorei(o.UNPACK_COLORSPACE_CONVERSION_WEBGL,Xt);const Ot=M.isCompressedTexture||M.image[0].isCompressedTexture,bt=M.image[0]&&M.image[0].isDataTexture,Pt=[];for(let pt=0;pt<6;pt++)!Ot&&!bt?Pt[pt]=tt(M.image[pt],!0,T.maxCubemapSize):Pt[pt]=bt?M.image[pt].image:M.image[pt],Pt[pt]=pn(M,Pt[pt]);const oe=Pt[0],Jt=S.convert(M.format,M.colorSpace),Ut=S.convert(M.type),me=Y(M.internalFormat,Jt,Ut,M.colorSpace),B=M.isVideoTexture!==!0,Ct=ot.__version===void 0||ht===!0,Lt=yt.dataReady;let Bt=rt(M,oe);Ne(o.TEXTURE_CUBE_MAP,M);let Tt;if(Ot){B&&Ct&&h.texStorage2D(o.TEXTURE_CUBE_MAP,Bt,me,oe.width,oe.height);for(let pt=0;pt<6;pt++){Tt=Pt[pt].mipmaps;for(let qt=0;qt<Tt.length;qt++){const de=Tt[qt];M.format!==Ke?Jt!==null?B?Lt&&h.compressedTexSubImage2D(o.TEXTURE_CUBE_MAP_POSITIVE_X+pt,qt,0,0,de.width,de.height,Jt,de.data):h.compressedTexImage2D(o.TEXTURE_CUBE_MAP_POSITIVE_X+pt,qt,me,de.width,de.height,0,de.data):console.warn("THREE.WebGLRenderer: Attempt to load unsupported compressed texture format in .setTextureCube()"):B?Lt&&h.texSubImage2D(o.TEXTURE_CUBE_MAP_POSITIVE_X+pt,qt,0,0,de.width,de.height,Jt,Ut,de.data):h.texImage2D(o.TEXTURE_CUBE_MAP_POSITIVE_X+pt,qt,me,de.width,de.height,0,Jt,Ut,de.data)}}}else{if(Tt=M.mipmaps,B&&Ct){Tt.length>0&&Bt++;const pt=nn(Pt[0]);h.texStorage2D(o.TEXTURE_CUBE_MAP,Bt,me,pt.width,pt.height)}for(let pt=0;pt<6;pt++)if(bt){B?Lt&&h.texSubImage2D(o.TEXTURE_CUBE_MAP_POSITIVE_X+pt,0,0,0,Pt[pt].width,Pt[pt].height,Jt,Ut,Pt[pt].data):h.texImage2D(o.TEXTURE_CUBE_MAP_POSITIVE_X+pt,0,me,Pt[pt].width,Pt[pt].height,0,Jt,Ut,Pt[pt].data);for(let qt=0;qt<Tt.length;qt++){const Ve=Tt[qt].image[pt].image;B?Lt&&h.texSubImage2D(o.TEXTURE_CUBE_MAP_POSITIVE_X+pt,qt+1,0,0,Ve.width,Ve.height,Jt,Ut,Ve.data):h.texImage2D(o.TEXTURE_CUBE_MAP_POSITIVE_X+pt,qt+1,me,Ve.width,Ve.height,0,Jt,Ut,Ve.data)}}else{B?Lt&&h.texSubImage2D(o.TEXTURE_CUBE_MAP_POSITIVE_X+pt,0,0,0,Jt,Ut,Pt[pt]):h.texImage2D(o.TEXTURE_CUBE_MAP_POSITIVE_X+pt,0,me,Jt,Ut,Pt[pt]);for(let qt=0;qt<Tt.length;qt++){const de=Tt[qt];B?Lt&&h.texSubImage2D(o.TEXTURE_CUBE_MAP_POSITIVE_X+pt,qt+1,0,0,Jt,Ut,de.image[pt]):h.texImage2D(o.TEXTURE_CUBE_MAP_POSITIVE_X+pt,qt+1,me,Jt,Ut,de.image[pt])}}}w(M)&&v(o.TEXTURE_CUBE_MAP),ot.__version=yt.version,M.onUpdate&&M.onUpdate(M)}R.__version=M.version}function Wt(R,M,Z,ht,yt,ot){const $t=S.convert(Z.format,Z.colorSpace),It=S.convert(Z.type),Xt=Y(Z.internalFormat,$t,It,Z.colorSpace),Ot=x.get(M),bt=x.get(Z);if(bt.__renderTarget=M,!Ot.__hasExternalTextures){const Pt=Math.max(1,M.width>>ot),oe=Math.max(1,M.height>>ot);yt===o.TEXTURE_3D||yt===o.TEXTURE_2D_ARRAY?h.texImage3D(yt,ot,Xt,Pt,oe,M.depth,0,$t,It,null):h.texImage2D(yt,ot,Xt,Pt,oe,0,$t,It,null)}h.bindFramebuffer(o.FRAMEBUFFER,R),Zt(M)?C.framebufferTexture2DMultisampleEXT(o.FRAMEBUFFER,ht,yt,bt.__webglTexture,0,qe(M)):(yt===o.TEXTURE_2D||yt>=o.TEXTURE_CUBE_MAP_POSITIVE_X&&yt<=o.TEXTURE_CUBE_MAP_NEGATIVE_Z)&&o.framebufferTexture2D(o.FRAMEBUFFER,ht,yt,bt.__webglTexture,ot),h.bindFramebuffer(o.FRAMEBUFFER,null)}function ue(R,M,Z){if(o.bindRenderbuffer(o.RENDERBUFFER,R),M.depthBuffer){const ht=M.depthTexture,yt=ht&&ht.isDepthTexture?ht.type:null,ot=z(M.stencilBuffer,yt),$t=M.stencilBuffer?o.DEPTH_STENCIL_ATTACHMENT:o.DEPTH_ATTACHMENT,It=qe(M);Zt(M)?C.renderbufferStorageMultisampleEXT(o.RENDERBUFFER,It,ot,M.width,M.height):Z?o.renderbufferStorageMultisample(o.RENDERBUFFER,It,ot,M.width,M.height):o.renderbufferStorage(o.RENDERBUFFER,ot,M.width,M.height),o.framebufferRenderbuffer(o.FRAMEBUFFER,$t,o.RENDERBUFFER,R)}else{const ht=M.textures;for(let yt=0;yt<ht.length;yt++){const ot=ht[yt],$t=S.convert(ot.format,ot.colorSpace),It=S.convert(ot.type),Xt=Y(ot.internalFormat,$t,It,ot.colorSpace),Ot=qe(M);Z&&Zt(M)===!1?o.renderbufferStorageMultisample(o.RENDERBUFFER,Ot,Xt,M.width,M.height):Zt(M)?C.renderbufferStorageMultisampleEXT(o.RENDERBUFFER,Ot,Xt,M.width,M.height):o.renderbufferStorage(o.RENDERBUFFER,Xt,M.width,M.height)}}o.bindRenderbuffer(o.RENDERBUFFER,null)}function jt(R,M){if(M&&M.isWebGLCubeRenderTarget)throw new Error("Depth Texture with cube render targets is not supported");if(h.bindFramebuffer(o.FRAMEBUFFER,R),!(M.depthTexture&&M.depthTexture.isDepthTexture))throw new Error("renderTarget.depthTexture must be an instance of THREE.DepthTexture");const ht=x.get(M.depthTexture);ht.__renderTarget=M,(!ht.__webglTexture||M.depthTexture.image.width!==M.width||M.depthTexture.image.height!==M.height)&&(M.depthTexture.image.width=M.width,M.depthTexture.image.height=M.height,M.depthTexture.needsUpdate=!0),xt(M.depthTexture,0);const yt=ht.__webglTexture,ot=qe(M);if(M.depthTexture.format===Wa)Zt(M)?C.framebufferTexture2DMultisampleEXT(o.FRAMEBUFFER,o.DEPTH_ATTACHMENT,o.TEXTURE_2D,yt,0,ot):o.framebufferTexture2D(o.FRAMEBUFFER,o.DEPTH_ATTACHMENT,o.TEXTURE_2D,yt,0);else if(M.depthTexture.format===Hr)Zt(M)?C.framebufferTexture2DMultisampleEXT(o.FRAMEBUFFER,o.DEPTH_STENCIL_ATTACHMENT,o.TEXTURE_2D,yt,0,ot):o.framebufferTexture2D(o.FRAMEBUFFER,o.DEPTH_STENCIL_ATTACHMENT,o.TEXTURE_2D,yt,0);else throw new Error("Unknown depthTexture format")}function Ce(R){const M=x.get(R),Z=R.isWebGLCubeRenderTarget===!0;if(M.__boundDepthTexture!==R.depthTexture){const ht=R.depthTexture;if(M.__depthDisposeCallback&&M.__depthDisposeCallback(),ht){const yt=()=>{delete M.__boundDepthTexture,delete M.__depthDisposeCallback,ht.removeEventListener("dispose",yt)};ht.addEventListener("dispose",yt),M.__depthDisposeCallback=yt}M.__boundDepthTexture=ht}if(R.depthTexture&&!M.__autoAllocateDepthBuffer){if(Z)throw new Error("target.depthTexture not supported in Cube render targets");const ht=R.texture.mipmaps;ht&&ht.length>0?jt(M.__webglFramebuffer[0],R):jt(M.__webglFramebuffer,R)}else if(Z){M.__webglDepthbuffer=[];for(let ht=0;ht<6;ht++)if(h.bindFramebuffer(o.FRAMEBUFFER,M.__webglFramebuffer[ht]),M.__webglDepthbuffer[ht]===void 0)M.__webglDepthbuffer[ht]=o.createRenderbuffer(),ue(M.__webglDepthbuffer[ht],R,!1);else{const yt=R.stencilBuffer?o.DEPTH_STENCIL_ATTACHMENT:o.DEPTH_ATTACHMENT,ot=M.__webglDepthbuffer[ht];o.bindRenderbuffer(o.RENDERBUFFER,ot),o.framebufferRenderbuffer(o.FRAMEBUFFER,yt,o.RENDERBUFFER,ot)}}else{const ht=R.texture.mipmaps;if(ht&&ht.length>0?h.bindFramebuffer(o.FRAMEBUFFER,M.__webglFramebuffer[0]):h.bindFramebuffer(o.FRAMEBUFFER,M.__webglFramebuffer),M.__webglDepthbuffer===void 0)M.__webglDepthbuffer=o.createRenderbuffer(),ue(M.__webglDepthbuffer,R,!1);else{const yt=R.stencilBuffer?o.DEPTH_STENCIL_ATTACHMENT:o.DEPTH_ATTACHMENT,ot=M.__webglDepthbuffer;o.bindRenderbuffer(o.RENDERBUFFER,ot),o.framebufferRenderbuffer(o.FRAMEBUFFER,yt,o.RENDERBUFFER,ot)}}h.bindFramebuffer(o.FRAMEBUFFER,null)}function un(R,M,Z){const ht=x.get(R);M!==void 0&&Wt(ht.__webglFramebuffer,R,R.texture,o.COLOR_ATTACHMENT0,o.TEXTURE_2D,0),Z!==void 0&&Ce(R)}function O(R){const M=R.texture,Z=x.get(R),ht=x.get(M);R.addEventListener("dispose",et);const yt=R.textures,ot=R.isWebGLCubeRenderTarget===!0,$t=yt.length>1;if($t||(ht.__webglTexture===void 0&&(ht.__webglTexture=o.createTexture()),ht.__version=M.version,N.memory.textures++),ot){Z.__webglFramebuffer=[];for(let It=0;It<6;It++)if(M.mipmaps&&M.mipmaps.length>0){Z.__webglFramebuffer[It]=[];for(let Xt=0;Xt<M.mipmaps.length;Xt++)Z.__webglFramebuffer[It][Xt]=o.createFramebuffer()}else Z.__webglFramebuffer[It]=o.createFramebuffer()}else{if(M.mipmaps&&M.mipmaps.length>0){Z.__webglFramebuffer=[];for(let It=0;It<M.mipmaps.length;It++)Z.__webglFramebuffer[It]=o.createFramebuffer()}else Z.__webglFramebuffer=o.createFramebuffer();if($t)for(let It=0,Xt=yt.length;It<Xt;It++){const Ot=x.get(yt[It]);Ot.__webglTexture===void 0&&(Ot.__webglTexture=o.createTexture(),N.memory.textures++)}if(R.samples>0&&Zt(R)===!1){Z.__webglMultisampledFramebuffer=o.createFramebuffer(),Z.__webglColorRenderbuffer=[],h.bindFramebuffer(o.FRAMEBUFFER,Z.__webglMultisampledFramebuffer);for(let It=0;It<yt.length;It++){const Xt=yt[It];Z.__webglColorRenderbuffer[It]=o.createRenderbuffer(),o.bindRenderbuffer(o.RENDERBUFFER,Z.__webglColorRenderbuffer[It]);const Ot=S.convert(Xt.format,Xt.colorSpace),bt=S.convert(Xt.type),Pt=Y(Xt.internalFormat,Ot,bt,Xt.colorSpace,R.isXRRenderTarget===!0),oe=qe(R);o.renderbufferStorageMultisample(o.RENDERBUFFER,oe,Pt,R.width,R.height),o.framebufferRenderbuffer(o.FRAMEBUFFER,o.COLOR_ATTACHMENT0+It,o.RENDERBUFFER,Z.__webglColorRenderbuffer[It])}o.bindRenderbuffer(o.RENDERBUFFER,null),R.depthBuffer&&(Z.__webglDepthRenderbuffer=o.createRenderbuffer(),ue(Z.__webglDepthRenderbuffer,R,!0)),h.bindFramebuffer(o.FRAMEBUFFER,null)}}if(ot){h.bindTexture(o.TEXTURE_CUBE_MAP,ht.__webglTexture),Ne(o.TEXTURE_CUBE_MAP,M);for(let It=0;It<6;It++)if(M.mipmaps&&M.mipmaps.length>0)for(let Xt=0;Xt<M.mipmaps.length;Xt++)Wt(Z.__webglFramebuffer[It][Xt],R,M,o.COLOR_ATTACHMENT0,o.TEXTURE_CUBE_MAP_POSITIVE_X+It,Xt);else Wt(Z.__webglFramebuffer[It],R,M,o.COLOR_ATTACHMENT0,o.TEXTURE_CUBE_MAP_POSITIVE_X+It,0);w(M)&&v(o.TEXTURE_CUBE_MAP),h.unbindTexture()}else if($t){for(let It=0,Xt=yt.length;It<Xt;It++){const Ot=yt[It],bt=x.get(Ot);let Pt=o.TEXTURE_2D;(R.isWebGL3DRenderTarget||R.isWebGLArrayRenderTarget)&&(Pt=R.isWebGL3DRenderTarget?o.TEXTURE_3D:o.TEXTURE_2D_ARRAY),h.bindTexture(Pt,bt.__webglTexture),Ne(Pt,Ot),Wt(Z.__webglFramebuffer,R,Ot,o.COLOR_ATTACHMENT0+It,Pt,0),w(Ot)&&v(Pt)}h.unbindTexture()}else{let It=o.TEXTURE_2D;if((R.isWebGL3DRenderTarget||R.isWebGLArrayRenderTarget)&&(It=R.isWebGL3DRenderTarget?o.TEXTURE_3D:o.TEXTURE_2D_ARRAY),h.bindTexture(It,ht.__webglTexture),Ne(It,M),M.mipmaps&&M.mipmaps.length>0)for(let Xt=0;Xt<M.mipmaps.length;Xt++)Wt(Z.__webglFramebuffer[Xt],R,M,o.COLOR_ATTACHMENT0,It,Xt);else Wt(Z.__webglFramebuffer,R,M,o.COLOR_ATTACHMENT0,It,0);w(M)&&v(It),h.unbindTexture()}R.depthBuffer&&Ce(R)}function Xe(R){const M=R.textures;for(let Z=0,ht=M.length;Z<ht;Z++){const yt=M[Z];if(w(yt)){const ot=Q(R),$t=x.get(yt).__webglTexture;h.bindTexture(ot,$t),v(ot),h.unbindTexture()}}}const pe=[],ce=[];function Yt(R){if(R.samples>0){if(Zt(R)===!1){const M=R.textures,Z=R.width,ht=R.height;let yt=o.COLOR_BUFFER_BIT;const ot=R.stencilBuffer?o.DEPTH_STENCIL_ATTACHMENT:o.DEPTH_ATTACHMENT,$t=x.get(R),It=M.length>1;if(It)for(let Ot=0;Ot<M.length;Ot++)h.bindFramebuffer(o.FRAMEBUFFER,$t.__webglMultisampledFramebuffer),o.framebufferRenderbuffer(o.FRAMEBUFFER,o.COLOR_ATTACHMENT0+Ot,o.RENDERBUFFER,null),h.bindFramebuffer(o.FRAMEBUFFER,$t.__webglFramebuffer),o.framebufferTexture2D(o.DRAW_FRAMEBUFFER,o.COLOR_ATTACHMENT0+Ot,o.TEXTURE_2D,null,0);h.bindFramebuffer(o.READ_FRAMEBUFFER,$t.__webglMultisampledFramebuffer);const Xt=R.texture.mipmaps;Xt&&Xt.length>0?h.bindFramebuffer(o.DRAW_FRAMEBUFFER,$t.__webglFramebuffer[0]):h.bindFramebuffer(o.DRAW_FRAMEBUFFER,$t.__webglFramebuffer);for(let Ot=0;Ot<M.length;Ot++){if(R.resolveDepthBuffer&&(R.depthBuffer&&(yt|=o.DEPTH_BUFFER_BIT),R.stencilBuffer&&R.resolveStencilBuffer&&(yt|=o.STENCIL_BUFFER_BIT)),It){o.framebufferRenderbuffer(o.READ_FRAMEBUFFER,o.COLOR_ATTACHMENT0,o.RENDERBUFFER,$t.__webglColorRenderbuffer[Ot]);const bt=x.get(M[Ot]).__webglTexture;o.framebufferTexture2D(o.DRAW_FRAMEBUFFER,o.COLOR_ATTACHMENT0,o.TEXTURE_2D,bt,0)}o.blitFramebuffer(0,0,Z,ht,0,0,Z,ht,yt,o.NEAREST),J===!0&&(pe.length=0,ce.length=0,pe.push(o.COLOR_ATTACHMENT0+Ot),R.depthBuffer&&R.resolveDepthBuffer===!1&&(pe.push(ot),ce.push(ot),o.invalidateFramebuffer(o.DRAW_FRAMEBUFFER,ce)),o.invalidateFramebuffer(o.READ_FRAMEBUFFER,pe))}if(h.bindFramebuffer(o.READ_FRAMEBUFFER,null),h.bindFramebuffer(o.DRAW_FRAMEBUFFER,null),It)for(let Ot=0;Ot<M.length;Ot++){h.bindFramebuffer(o.FRAMEBUFFER,$t.__webglMultisampledFramebuffer),o.framebufferRenderbuffer(o.FRAMEBUFFER,o.COLOR_ATTACHMENT0+Ot,o.RENDERBUFFER,$t.__webglColorRenderbuffer[Ot]);const bt=x.get(M[Ot]).__webglTexture;h.bindFramebuffer(o.FRAMEBUFFER,$t.__webglFramebuffer),o.framebufferTexture2D(o.DRAW_FRAMEBUFFER,o.COLOR_ATTACHMENT0+Ot,o.TEXTURE_2D,bt,0)}h.bindFramebuffer(o.DRAW_FRAMEBUFFER,$t.__webglMultisampledFramebuffer)}else if(R.depthBuffer&&R.resolveDepthBuffer===!1&&J){const M=R.stencilBuffer?o.DEPTH_STENCIL_ATTACHMENT:o.DEPTH_ATTACHMENT;o.invalidateFramebuffer(o.DRAW_FRAMEBUFFER,[M])}}}function qe(R){return Math.min(T.maxSamples,R.samples)}function Zt(R){const M=x.get(R);return R.samples>0&&f.has("WEBGL_multisampled_render_to_texture")===!0&&M.__useRenderToTexture!==!1}function xe(R){const M=N.render.frame;j.get(R)!==M&&(j.set(R,M),R.update())}function pn(R,M){const Z=R.colorSpace,ht=R.format,yt=R.type;return R.isCompressedTexture===!0||R.isVideoTexture===!0||Z!==Br&&Z!==ms&&(se.getTransfer(Z)===Pe?(ht!==Ke||yt!==ci)&&console.warn("THREE.WebGLTextures: sRGB encoded textures have to use RGBAFormat and UnsignedByteType."):console.error("THREE.WebGLTextures: Unsupported texture color space:",Z)),M}function nn(R){return typeof HTMLImageElement!="undefined"&&R instanceof HTMLImageElement?(W.width=R.naturalWidth||R.width,W.height=R.naturalHeight||R.height):typeof VideoFrame!="undefined"&&R instanceof VideoFrame?(W.width=R.displayWidth,W.height=R.displayHeight):(W.width=R.width,W.height=R.height),W}this.allocateTextureUnit=gt,this.resetTextureUnits=ct,this.setTexture2D=xt,this.setTexture2DArray=_t,this.setTexture3D=wt,this.setTextureCube=dt,this.rebindTextures=un,this.setupRenderTarget=O,this.updateRenderTargetMipmap=Xe,this.updateMultisampleRenderTarget=Yt,this.setupDepthRenderbuffer=Ce,this.setupFrameBufferTexture=Wt,this.useMultisampledRTT=Zt}function Zd(o,f){function h(x,T=ms){let S;const N=se.getTransfer(T);if(x===ci)return o.UNSIGNED_BYTE;if(x===Gl)return o.UNSIGNED_SHORT_4_4_4_4;if(x===Wl)return o.UNSIGNED_SHORT_5_5_5_1;if(x===od)return o.UNSIGNED_INT_5_9_9_9_REV;if(x===ld)return o.UNSIGNED_INT_10F_11F_11F_REV;if(x===cd)return o.BYTE;if(x===hd)return o.SHORT;if(x===Gr)return o.UNSIGNED_SHORT;if(x===Nr)return o.INT;if(x===Qs)return o.UNSIGNED_INT;if(x===xn)return o.FLOAT;if(x===Je)return o.HALF_FLOAT;if(x===ud)return o.ALPHA;if(x===dd)return o.RGB;if(x===Ke)return o.RGBA;if(x===Wa)return o.DEPTH_COMPONENT;if(x===Hr)return o.DEPTH_STENCIL;if(x===fd)return o.RED;if(x===Xl)return o.RED_INTEGER;if(x===pd)return o.RG;if(x===ql)return o.RG_INTEGER;if(x===Yl)return o.RGBA_INTEGER;if(x===Xa||x===qa||x===Ya||x===Za)if(N===Pe)if(S=f.get("WEBGL_compressed_texture_s3tc_srgb"),S!==null){if(x===Xa)return S.COMPRESSED_SRGB_S3TC_DXT1_EXT;if(x===qa)return S.COMPRESSED_SRGB_ALPHA_S3TC_DXT1_EXT;if(x===Ya)return S.COMPRESSED_SRGB_ALPHA_S3TC_DXT3_EXT;if(x===Za)return S.COMPRESSED_SRGB_ALPHA_S3TC_DXT5_EXT}else return null;else if(S=f.get("WEBGL_compressed_texture_s3tc"),S!==null){if(x===Xa)return S.COMPRESSED_RGB_S3TC_DXT1_EXT;if(x===qa)return S.COMPRESSED_RGBA_S3TC_DXT1_EXT;if(x===Ya)return S.COMPRESSED_RGBA_S3TC_DXT3_EXT;if(x===Za)return S.COMPRESSED_RGBA_S3TC_DXT5_EXT}else return null;if(x===Zl||x===$l||x===Jl||x===Kl)if(S=f.get("WEBGL_compressed_texture_pvrtc"),S!==null){if(x===Zl)return S.COMPRESSED_RGB_PVRTC_4BPPV1_IMG;if(x===$l)return S.COMPRESSED_RGB_PVRTC_2BPPV1_IMG;if(x===Jl)return S.COMPRESSED_RGBA_PVRTC_4BPPV1_IMG;if(x===Kl)return S.COMPRESSED_RGBA_PVRTC_2BPPV1_IMG}else return null;if(x===Ql||x===jl||x===tc)if(S=f.get("WEBGL_compressed_texture_etc"),S!==null){if(x===Ql||x===jl)return N===Pe?S.COMPRESSED_SRGB8_ETC2:S.COMPRESSED_RGB8_ETC2;if(x===tc)return N===Pe?S.COMPRESSED_SRGB8_ALPHA8_ETC2_EAC:S.COMPRESSED_RGBA8_ETC2_EAC}else return null;if(x===ec||x===nc||x===ic||x===sc||x===rc||x===ac||x===oc||x===lc||x===cc||x===hc||x===uc||x===dc||x===fc||x===pc)if(S=f.get("WEBGL_compressed_texture_astc"),S!==null){if(x===ec)return N===Pe?S.COMPRESSED_SRGB8_ALPHA8_ASTC_4x4_KHR:S.COMPRESSED_RGBA_ASTC_4x4_KHR;if(x===nc)return N===Pe?S.COMPRESSED_SRGB8_ALPHA8_ASTC_5x4_KHR:S.COMPRESSED_RGBA_ASTC_5x4_KHR;if(x===ic)return N===Pe?S.COMPRESSED_SRGB8_ALPHA8_ASTC_5x5_KHR:S.COMPRESSED_RGBA_ASTC_5x5_KHR;if(x===sc)return N===Pe?S.COMPRESSED_SRGB8_ALPHA8_ASTC_6x5_KHR:S.COMPRESSED_RGBA_ASTC_6x5_KHR;if(x===rc)return N===Pe?S.COMPRESSED_SRGB8_ALPHA8_ASTC_6x6_KHR:S.COMPRESSED_RGBA_ASTC_6x6_KHR;if(x===ac)return N===Pe?S.COMPRESSED_SRGB8_ALPHA8_ASTC_8x5_KHR:S.COMPRESSED_RGBA_ASTC_8x5_KHR;if(x===oc)return N===Pe?S.COMPRESSED_SRGB8_ALPHA8_ASTC_8x6_KHR:S.COMPRESSED_RGBA_ASTC_8x6_KHR;if(x===lc)return N===Pe?S.COMPRESSED_SRGB8_ALPHA8_ASTC_8x8_KHR:S.COMPRESSED_RGBA_ASTC_8x8_KHR;if(x===cc)return N===Pe?S.COMPRESSED_SRGB8_ALPHA8_ASTC_10x5_KHR:S.COMPRESSED_RGBA_ASTC_10x5_KHR;if(x===hc)return N===Pe?S.COMPRESSED_SRGB8_ALPHA8_ASTC_10x6_KHR:S.COMPRESSED_RGBA_ASTC_10x6_KHR;if(x===uc)return N===Pe?S.COMPRESSED_SRGB8_ALPHA8_ASTC_10x8_KHR:S.COMPRESSED_RGBA_ASTC_10x8_KHR;if(x===dc)return N===Pe?S.COMPRESSED_SRGB8_ALPHA8_ASTC_10x10_KHR:S.COMPRESSED_RGBA_ASTC_10x10_KHR;if(x===fc)return N===Pe?S.COMPRESSED_SRGB8_ALPHA8_ASTC_12x10_KHR:S.COMPRESSED_RGBA_ASTC_12x10_KHR;if(x===pc)return N===Pe?S.COMPRESSED_SRGB8_ALPHA8_ASTC_12x12_KHR:S.COMPRESSED_RGBA_ASTC_12x12_KHR}else return null;if(x===mc||x===gc||x===_c)if(S=f.get("EXT_texture_compression_bptc"),S!==null){if(x===mc)return N===Pe?S.COMPRESSED_SRGB_ALPHA_BPTC_UNORM_EXT:S.COMPRESSED_RGBA_BPTC_UNORM_EXT;if(x===gc)return S.COMPRESSED_RGB_BPTC_SIGNED_FLOAT_EXT;if(x===_c)return S.COMPRESSED_RGB_BPTC_UNSIGNED_FLOAT_EXT}else return null;if(x===xc||x===vc||x===yc||x===Mc)if(S=f.get("EXT_texture_compression_rgtc"),S!==null){if(x===xc)return S.COMPRESSED_RED_RGTC1_EXT;if(x===vc)return S.COMPRESSED_SIGNED_RED_RGTC1_EXT;if(x===yc)return S.COMPRESSED_RED_GREEN_RGTC2_EXT;if(x===Mc)return S.COMPRESSED_SIGNED_RED_GREEN_RGTC2_EXT}else return null;return x===js?o.UNSIGNED_INT_24_8:o[x]!==void 0?o[x]:null}return{convert:h}}const yx=`
void main() {

	gl_Position = vec4( position, 1.0 );

}`,Mx=`
uniform sampler2DArray depthColor;
uniform float depthWidth;
uniform float depthHeight;

void main() {

	vec2 coord = vec2( gl_FragCoord.x / depthWidth, gl_FragCoord.y / depthHeight );

	if ( coord.x >= 1.0 ) {

		gl_FragDepth = texture( depthColor, vec3( coord.x - 1.0, coord.y, 1 ) ).r;

	} else {

		gl_FragDepth = texture( depthColor, vec3( coord.x, coord.y, 0 ) ).r;

	}

}`;class Sx{constructor(){this.texture=null,this.mesh=null,this.depthNear=0,this.depthFar=0}init(f,h){if(this.texture===null){const x=new Sc(f.texture);(f.depthNear!==h.depthNear||f.depthFar!==h.depthFar)&&(this.depthNear=f.depthNear,this.depthFar=f.depthFar),this.texture=x}}getMesh(f){if(this.texture!==null&&this.mesh===null){const h=f.cameras[0].viewport,x=new Xn({vertexShader:yx,fragmentShader:Mx,uniforms:{depthColor:{value:this.texture},depthWidth:{value:h.z},depthHeight:{value:h.w}}});this.mesh=new _n(new mi(20,20),x)}return this.mesh}reset(){this.texture=null,this.mesh=null}getDepthTexture(){return this.texture}}class bx extends md{constructor(f,h){super();const x=this;let T=null,S=1,N=null,C="local-floor",J=1,W=null,j=null,k=null,V=null,q=null,lt=null;const tt=typeof XRWebGLBinding!="undefined",w=new Sx,v={},Q=h.getContextAttributes();let Y=null,z=null;const rt=[],K=[],et=new cn;let mt=null;const L=new Fr;L.viewport=new zn;const I=new Fr;I.viewport=new zn;const X=[L,I],ct=new gd;let gt=null,St=null;this.cameraAutoUpdate=!0,this.enabled=!1,this.isPresenting=!1,this.getController=function(ft){let vt=rt[ft];return vt===void 0&&(vt=new $a,rt[ft]=vt),vt.getTargetRaySpace()},this.getControllerGrip=function(ft){let vt=rt[ft];return vt===void 0&&(vt=new $a,rt[ft]=vt),vt.getGripSpace()},this.getHand=function(ft){let vt=rt[ft];return vt===void 0&&(vt=new $a,rt[ft]=vt),vt.getHandSpace()};function xt(ft){const vt=K.indexOf(ft.inputSource);if(vt===-1)return;const Wt=rt[vt];Wt!==void 0&&(Wt.update(ft.inputSource,ft.frame,W||N),Wt.dispatchEvent({type:ft.type,data:ft.inputSource}))}function _t(){T.removeEventListener("select",xt),T.removeEventListener("selectstart",xt),T.removeEventListener("selectend",xt),T.removeEventListener("squeeze",xt),T.removeEventListener("squeezestart",xt),T.removeEventListener("squeezeend",xt),T.removeEventListener("end",_t),T.removeEventListener("inputsourceschange",wt);for(let ft=0;ft<rt.length;ft++){const vt=K[ft];vt!==null&&(K[ft]=null,rt[ft].disconnect(vt))}gt=null,St=null,w.reset();for(const ft in v)delete v[ft];f.setRenderTarget(Y),q=null,V=null,k=null,T=null,z=null,ke.stop(),x.isPresenting=!1,f.setPixelRatio(mt),f.setSize(et.width,et.height,!1),x.dispatchEvent({type:"sessionend"})}this.setFramebufferScaleFactor=function(ft){S=ft,x.isPresenting===!0&&console.warn("THREE.WebXRManager: Cannot change framebuffer scale while presenting.")},this.setReferenceSpaceType=function(ft){C=ft,x.isPresenting===!0&&console.warn("THREE.WebXRManager: Cannot change reference space type while presenting.")},this.getReferenceSpace=function(){return W||N},this.setReferenceSpace=function(ft){W=ft},this.getBaseLayer=function(){return V!==null?V:q},this.getBinding=function(){return k===null&&tt&&(k=new XRWebGLBinding(T,h)),k},this.getFrame=function(){return lt},this.getSession=function(){return T},this.setSession=async function(ft){if(T=ft,T!==null){if(Y=f.getRenderTarget(),T.addEventListener("select",xt),T.addEventListener("selectstart",xt),T.addEventListener("selectend",xt),T.addEventListener("squeeze",xt),T.addEventListener("squeezestart",xt),T.addEventListener("squeezeend",xt),T.addEventListener("end",_t),T.addEventListener("inputsourceschange",wt),Q.xrCompatible!==!0&&await h.makeXRCompatible(),mt=f.getPixelRatio(),f.getSize(et),tt&&"createProjectionLayer"in XRWebGLBinding.prototype){let Wt=null,ue=null,jt=null;Q.depth&&(jt=Q.stencil?h.DEPTH24_STENCIL8:h.DEPTH_COMPONENT24,Wt=Q.stencil?Hr:Wa,ue=Q.stencil?js:Qs);const Ce={colorFormat:h.RGBA8,depthFormat:jt,scaleFactor:S};k=this.getBinding(),V=k.createProjectionLayer(Ce),T.updateRenderState({layers:[V]}),f.setPixelRatio(1),f.setSize(V.textureWidth,V.textureHeight,!1),z=new fs(V.textureWidth,V.textureHeight,{format:Ke,type:ci,depthTexture:new Ul(V.textureWidth,V.textureHeight,ue,void 0,void 0,void 0,void 0,void 0,void 0,Wt),stencilBuffer:Q.stencil,colorSpace:f.outputColorSpace,samples:Q.antialias?4:0,resolveDepthBuffer:V.ignoreDepthValues===!1,resolveStencilBuffer:V.ignoreDepthValues===!1})}else{const Wt={antialias:Q.antialias,alpha:!0,depth:Q.depth,stencil:Q.stencil,framebufferScaleFactor:S};q=new XRWebGLLayer(T,h,Wt),T.updateRenderState({baseLayer:q}),f.setPixelRatio(1),f.setSize(q.framebufferWidth,q.framebufferHeight,!1),z=new fs(q.framebufferWidth,q.framebufferHeight,{format:Ke,type:ci,colorSpace:f.outputColorSpace,stencilBuffer:Q.stencil,resolveDepthBuffer:q.ignoreDepthValues===!1,resolveStencilBuffer:q.ignoreDepthValues===!1})}z.isXRRenderTarget=!0,this.setFoveation(J),W=null,N=await T.requestReferenceSpace(C),ke.setContext(T),ke.start(),x.isPresenting=!0,x.dispatchEvent({type:"sessionstart"})}},this.getEnvironmentBlendMode=function(){if(T!==null)return T.environmentBlendMode},this.getDepthTexture=function(){return w.getDepthTexture()};function wt(ft){for(let vt=0;vt<ft.removed.length;vt++){const Wt=ft.removed[vt],ue=K.indexOf(Wt);ue>=0&&(K[ue]=null,rt[ue].disconnect(Wt))}for(let vt=0;vt<ft.added.length;vt++){const Wt=ft.added[vt];let ue=K.indexOf(Wt);if(ue===-1){for(let Ce=0;Ce<rt.length;Ce++)if(Ce>=K.length){K.push(Wt),ue=Ce;break}else if(K[Ce]===null){K[Ce]=Wt,ue=Ce;break}if(ue===-1)break}const jt=rt[ue];jt&&jt.connect(Wt)}}const dt=new Be,Kt=new Be;function ae(ft,vt,Wt){dt.setFromMatrixPosition(vt.matrixWorld),Kt.setFromMatrixPosition(Wt.matrixWorld);const ue=dt.distanceTo(Kt),jt=vt.projectionMatrix.elements,Ce=Wt.projectionMatrix.elements,un=jt[14]/(jt[10]-1),O=jt[14]/(jt[10]+1),Xe=(jt[9]+1)/jt[5],pe=(jt[9]-1)/jt[5],ce=(jt[8]-1)/jt[0],Yt=(Ce[8]+1)/Ce[0],qe=un*ce,Zt=un*Yt,xe=ue/(-ce+Yt),pn=xe*-ce;if(vt.matrixWorld.decompose(ft.position,ft.quaternion,ft.scale),ft.translateX(pn),ft.translateZ(xe),ft.matrixWorld.compose(ft.position,ft.quaternion,ft.scale),ft.matrixWorldInverse.copy(ft.matrixWorld).invert(),jt[10]===-1)ft.projectionMatrix.copy(vt.projectionMatrix),ft.projectionMatrixInverse.copy(vt.projectionMatrixInverse);else{const nn=un+xe,R=O+xe,M=qe-pn,Z=Zt+(ue-pn),ht=Xe*O/R*nn,yt=pe*O/R*nn;ft.projectionMatrix.makePerspective(M,Z,ht,yt,nn,R),ft.projectionMatrixInverse.copy(ft.projectionMatrix).invert()}}function _e(ft,vt){vt===null?ft.matrixWorld.copy(ft.matrix):ft.matrixWorld.multiplyMatrices(vt.matrixWorld,ft.matrix),ft.matrixWorldInverse.copy(ft.matrixWorld).invert()}this.updateCamera=function(ft){if(T===null)return;let vt=ft.near,Wt=ft.far;w.texture!==null&&(w.depthNear>0&&(vt=w.depthNear),w.depthFar>0&&(Wt=w.depthFar)),ct.near=I.near=L.near=vt,ct.far=I.far=L.far=Wt,(gt!==ct.near||St!==ct.far)&&(T.updateRenderState({depthNear:ct.near,depthFar:ct.far}),gt=ct.near,St=ct.far),ct.layers.mask=ft.layers.mask|6,L.layers.mask=ct.layers.mask&3,I.layers.mask=ct.layers.mask&5;const ue=ft.parent,jt=ct.cameras;_e(ct,ue);for(let Ce=0;Ce<jt.length;Ce++)_e(jt[Ce],ue);jt.length===2?ae(ct,L,I):ct.projectionMatrix.copy(L.projectionMatrix),Ne(ft,ct,ue)};function Ne(ft,vt,Wt){Wt===null?ft.matrix.copy(vt.matrixWorld):(ft.matrix.copy(Wt.matrixWorld),ft.matrix.invert(),ft.matrix.multiply(vt.matrixWorld)),ft.matrix.decompose(ft.position,ft.quaternion,ft.scale),ft.updateMatrixWorld(!0),ft.projectionMatrix.copy(vt.projectionMatrix),ft.projectionMatrixInverse.copy(vt.projectionMatrixInverse),ft.isPerspectiveCamera&&(ft.fov=Em*2*Math.atan(1/ft.projectionMatrix.elements[5]),ft.zoom=1)}this.getCamera=function(){return ct},this.getFoveation=function(){if(!(V===null&&q===null))return J},this.setFoveation=function(ft){J=ft,V!==null&&(V.fixedFoveation=ft),q!==null&&q.fixedFoveation!==void 0&&(q.fixedFoveation=ft)},this.hasDepthSensing=function(){return w.texture!==null},this.getDepthSensingMesh=function(){return w.getMesh(ct)},this.getCameraTexture=function(ft){return v[ft]};let en=null;function Qe(ft,vt){if(j=vt.getViewerPose(W||N),lt=vt,j!==null){const Wt=j.views;q!==null&&(f.setRenderTargetFramebuffer(z,q.framebuffer),f.setRenderTarget(z));let ue=!1;Wt.length!==ct.cameras.length&&(ct.cameras.length=0,ue=!0);for(let O=0;O<Wt.length;O++){const Xe=Wt[O];let pe=null;if(q!==null)pe=q.getViewport(Xe);else{const Yt=k.getViewSubImage(V,Xe);pe=Yt.viewport,O===0&&(f.setRenderTargetTextures(z,Yt.colorTexture,Yt.depthStencilTexture),f.setRenderTarget(z))}let ce=X[O];ce===void 0&&(ce=new Fr,ce.layers.enable(O),ce.viewport=new zn,X[O]=ce),ce.matrix.fromArray(Xe.transform.matrix),ce.matrix.decompose(ce.position,ce.quaternion,ce.scale),ce.projectionMatrix.fromArray(Xe.projectionMatrix),ce.projectionMatrixInverse.copy(ce.projectionMatrix).invert(),ce.viewport.set(pe.x,pe.y,pe.width,pe.height),O===0&&(ct.matrix.copy(ce.matrix),ct.matrix.decompose(ct.position,ct.quaternion,ct.scale)),ue===!0&&ct.cameras.push(ce)}const jt=T.enabledFeatures;if(jt&&jt.includes("depth-sensing")&&T.depthUsage=="gpu-optimized"&&tt){k=x.getBinding();const O=k.getDepthInformation(Wt[0]);O&&O.isValid&&O.texture&&w.init(O,T.renderState)}if(jt&&jt.includes("camera-access")&&tt){f.state.unbindTexture(),k=x.getBinding();for(let O=0;O<Wt.length;O++){const Xe=Wt[O].camera;if(Xe){let pe=v[Xe];pe||(pe=new Sc,v[Xe]=pe);const ce=k.getCameraImage(Xe);pe.sourceTexture=ce}}}}for(let Wt=0;Wt<rt.length;Wt++){const ue=K[Wt],jt=rt[Wt];ue!==null&&jt!==void 0&&jt.update(ue,vt,W||N)}en&&en(ft,vt),vt.detectedPlanes&&x.dispatchEvent({type:"planesdetected",data:vt}),lt=null}const ke=new yd;ke.setAnimationLoop(Qe),this.setAnimationLoop=function(ft){en=ft},this.dispose=function(){}}}const vs=new pi,Tx=new qn;function Ex(o,f){function h(w,v){w.matrixAutoUpdate===!0&&w.updateMatrix(),v.value.copy(w.matrix)}function x(w,v){v.color.getRGB(w.fogColor.value,Bn(o)),v.isFog?(w.fogNear.value=v.near,w.fogFar.value=v.far):v.isFogExp2&&(w.fogDensity.value=v.density)}function T(w,v,Q,Y,z){v.isMeshBasicMaterial||v.isMeshLambertMaterial?S(w,v):v.isMeshToonMaterial?(S(w,v),k(w,v)):v.isMeshPhongMaterial?(S(w,v),j(w,v)):v.isMeshStandardMaterial?(S(w,v),V(w,v),v.isMeshPhysicalMaterial&&q(w,v,z)):v.isMeshMatcapMaterial?(S(w,v),lt(w,v)):v.isMeshDepthMaterial?S(w,v):v.isMeshDistanceMaterial?(S(w,v),tt(w,v)):v.isMeshNormalMaterial?S(w,v):v.isLineBasicMaterial?(N(w,v),v.isLineDashedMaterial&&C(w,v)):v.isPointsMaterial?J(w,v,Q,Y):v.isSpriteMaterial?W(w,v):v.isShadowMaterial?(w.color.value.copy(v.color),w.opacity.value=v.opacity):v.isShaderMaterial&&(v.uniformsNeedUpdate=!1)}function S(w,v){w.opacity.value=v.opacity,v.color&&w.diffuse.value.copy(v.color),v.emissive&&w.emissive.value.copy(v.emissive).multiplyScalar(v.emissiveIntensity),v.map&&(w.map.value=v.map,h(v.map,w.mapTransform)),v.alphaMap&&(w.alphaMap.value=v.alphaMap,h(v.alphaMap,w.alphaMapTransform)),v.bumpMap&&(w.bumpMap.value=v.bumpMap,h(v.bumpMap,w.bumpMapTransform),w.bumpScale.value=v.bumpScale,v.side===Re&&(w.bumpScale.value*=-1)),v.normalMap&&(w.normalMap.value=v.normalMap,h(v.normalMap,w.normalMapTransform),w.normalScale.value.copy(v.normalScale),v.side===Re&&w.normalScale.value.negate()),v.displacementMap&&(w.displacementMap.value=v.displacementMap,h(v.displacementMap,w.displacementMapTransform),w.displacementScale.value=v.displacementScale,w.displacementBias.value=v.displacementBias),v.emissiveMap&&(w.emissiveMap.value=v.emissiveMap,h(v.emissiveMap,w.emissiveMapTransform)),v.specularMap&&(w.specularMap.value=v.specularMap,h(v.specularMap,w.specularMapTransform)),v.alphaTest>0&&(w.alphaTest.value=v.alphaTest);const Q=f.get(v),Y=Q.envMap,z=Q.envMapRotation;Y&&(w.envMap.value=Y,vs.copy(z),vs.x*=-1,vs.y*=-1,vs.z*=-1,Y.isCubeTexture&&Y.isRenderTargetTexture===!1&&(vs.y*=-1,vs.z*=-1),w.envMapRotation.value.setFromMatrix4(Tx.makeRotationFromEuler(vs)),w.flipEnvMap.value=Y.isCubeTexture&&Y.isRenderTargetTexture===!1?-1:1,w.reflectivity.value=v.reflectivity,w.ior.value=v.ior,w.refractionRatio.value=v.refractionRatio),v.lightMap&&(w.lightMap.value=v.lightMap,w.lightMapIntensity.value=v.lightMapIntensity,h(v.lightMap,w.lightMapTransform)),v.aoMap&&(w.aoMap.value=v.aoMap,w.aoMapIntensity.value=v.aoMapIntensity,h(v.aoMap,w.aoMapTransform))}function N(w,v){w.diffuse.value.copy(v.color),w.opacity.value=v.opacity,v.map&&(w.map.value=v.map,h(v.map,w.mapTransform))}function C(w,v){w.dashSize.value=v.dashSize,w.totalSize.value=v.dashSize+v.gapSize,w.scale.value=v.scale}function J(w,v,Q,Y){w.diffuse.value.copy(v.color),w.opacity.value=v.opacity,w.size.value=v.size*Q,w.scale.value=Y*.5,v.map&&(w.map.value=v.map,h(v.map,w.uvTransform)),v.alphaMap&&(w.alphaMap.value=v.alphaMap,h(v.alphaMap,w.alphaMapTransform)),v.alphaTest>0&&(w.alphaTest.value=v.alphaTest)}function W(w,v){w.diffuse.value.copy(v.color),w.opacity.value=v.opacity,w.rotation.value=v.rotation,v.map&&(w.map.value=v.map,h(v.map,w.mapTransform)),v.alphaMap&&(w.alphaMap.value=v.alphaMap,h(v.alphaMap,w.alphaMapTransform)),v.alphaTest>0&&(w.alphaTest.value=v.alphaTest)}function j(w,v){w.specular.value.copy(v.specular),w.shininess.value=Math.max(v.shininess,1e-4)}function k(w,v){v.gradientMap&&(w.gradientMap.value=v.gradientMap)}function V(w,v){w.metalness.value=v.metalness,v.metalnessMap&&(w.metalnessMap.value=v.metalnessMap,h(v.metalnessMap,w.metalnessMapTransform)),w.roughness.value=v.roughness,v.roughnessMap&&(w.roughnessMap.value=v.roughnessMap,h(v.roughnessMap,w.roughnessMapTransform)),v.envMap&&(w.envMapIntensity.value=v.envMapIntensity)}function q(w,v,Q){w.ior.value=v.ior,v.sheen>0&&(w.sheenColor.value.copy(v.sheenColor).multiplyScalar(v.sheen),w.sheenRoughness.value=v.sheenRoughness,v.sheenColorMap&&(w.sheenColorMap.value=v.sheenColorMap,h(v.sheenColorMap,w.sheenColorMapTransform)),v.sheenRoughnessMap&&(w.sheenRoughnessMap.value=v.sheenRoughnessMap,h(v.sheenRoughnessMap,w.sheenRoughnessMapTransform))),v.clearcoat>0&&(w.clearcoat.value=v.clearcoat,w.clearcoatRoughness.value=v.clearcoatRoughness,v.clearcoatMap&&(w.clearcoatMap.value=v.clearcoatMap,h(v.clearcoatMap,w.clearcoatMapTransform)),v.clearcoatRoughnessMap&&(w.clearcoatRoughnessMap.value=v.clearcoatRoughnessMap,h(v.clearcoatRoughnessMap,w.clearcoatRoughnessMapTransform)),v.clearcoatNormalMap&&(w.clearcoatNormalMap.value=v.clearcoatNormalMap,h(v.clearcoatNormalMap,w.clearcoatNormalMapTransform),w.clearcoatNormalScale.value.copy(v.clearcoatNormalScale),v.side===Re&&w.clearcoatNormalScale.value.negate())),v.dispersion>0&&(w.dispersion.value=v.dispersion),v.iridescence>0&&(w.iridescence.value=v.iridescence,w.iridescenceIOR.value=v.iridescenceIOR,w.iridescenceThicknessMinimum.value=v.iridescenceThicknessRange[0],w.iridescenceThicknessMaximum.value=v.iridescenceThicknessRange[1],v.iridescenceMap&&(w.iridescenceMap.value=v.iridescenceMap,h(v.iridescenceMap,w.iridescenceMapTransform)),v.iridescenceThicknessMap&&(w.iridescenceThicknessMap.value=v.iridescenceThicknessMap,h(v.iridescenceThicknessMap,w.iridescenceThicknessMapTransform))),v.transmission>0&&(w.transmission.value=v.transmission,w.transmissionSamplerMap.value=Q.texture,w.transmissionSamplerSize.value.set(Q.width,Q.height),v.transmissionMap&&(w.transmissionMap.value=v.transmissionMap,h(v.transmissionMap,w.transmissionMapTransform)),w.thickness.value=v.thickness,v.thicknessMap&&(w.thicknessMap.value=v.thicknessMap,h(v.thicknessMap,w.thicknessMapTransform)),w.attenuationDistance.value=v.attenuationDistance,w.attenuationColor.value.copy(v.attenuationColor)),v.anisotropy>0&&(w.anisotropyVector.value.set(v.anisotropy*Math.cos(v.anisotropyRotation),v.anisotropy*Math.sin(v.anisotropyRotation)),v.anisotropyMap&&(w.anisotropyMap.value=v.anisotropyMap,h(v.anisotropyMap,w.anisotropyMapTransform))),w.specularIntensity.value=v.specularIntensity,w.specularColor.value.copy(v.specularColor),v.specularColorMap&&(w.specularColorMap.value=v.specularColorMap,h(v.specularColorMap,w.specularColorMapTransform)),v.specularIntensityMap&&(w.specularIntensityMap.value=v.specularIntensityMap,h(v.specularIntensityMap,w.specularIntensityMapTransform))}function lt(w,v){v.matcap&&(w.matcap.value=v.matcap)}function tt(w,v){const Q=f.get(v).light;w.referencePosition.value.setFromMatrixPosition(Q.matrixWorld),w.nearDistance.value=Q.shadow.camera.near,w.farDistance.value=Q.shadow.camera.far}return{refreshFogUniforms:x,refreshMaterialUniforms:T}}function Ax(o,f,h,x){let T={},S={},N=[];const C=o.getParameter(o.MAX_UNIFORM_BUFFER_BINDINGS);function J(Q,Y){const z=Y.program;x.uniformBlockBinding(Q,z)}function W(Q,Y){let z=T[Q.id];z===void 0&&(lt(Q),z=j(Q),T[Q.id]=z,Q.addEventListener("dispose",w));const rt=Y.program;x.updateUBOMapping(Q,rt);const K=f.render.frame;S[Q.id]!==K&&(V(Q),S[Q.id]=K)}function j(Q){const Y=k();Q.__bindingPointIndex=Y;const z=o.createBuffer(),rt=Q.__size,K=Q.usage;return o.bindBuffer(o.UNIFORM_BUFFER,z),o.bufferData(o.UNIFORM_BUFFER,rt,K),o.bindBuffer(o.UNIFORM_BUFFER,null),o.bindBufferBase(o.UNIFORM_BUFFER,Y,z),z}function k(){for(let Q=0;Q<C;Q++)if(N.indexOf(Q)===-1)return N.push(Q),Q;return console.error("THREE.WebGLRenderer: Maximum number of simultaneously usable uniforms groups reached."),0}function V(Q){const Y=T[Q.id],z=Q.uniforms,rt=Q.__cache;o.bindBuffer(o.UNIFORM_BUFFER,Y);for(let K=0,et=z.length;K<et;K++){const mt=Array.isArray(z[K])?z[K]:[z[K]];for(let L=0,I=mt.length;L<I;L++){const X=mt[L];if(q(X,K,L,rt)===!0){const ct=X.__offset,gt=Array.isArray(X.value)?X.value:[X.value];let St=0;for(let xt=0;xt<gt.length;xt++){const _t=gt[xt],wt=tt(_t);typeof _t=="number"||typeof _t=="boolean"?(X.__data[0]=_t,o.bufferSubData(o.UNIFORM_BUFFER,ct+St,X.__data)):_t.isMatrix3?(X.__data[0]=_t.elements[0],X.__data[1]=_t.elements[1],X.__data[2]=_t.elements[2],X.__data[3]=0,X.__data[4]=_t.elements[3],X.__data[5]=_t.elements[4],X.__data[6]=_t.elements[5],X.__data[7]=0,X.__data[8]=_t.elements[6],X.__data[9]=_t.elements[7],X.__data[10]=_t.elements[8],X.__data[11]=0):(_t.toArray(X.__data,St),St+=wt.storage/Float32Array.BYTES_PER_ELEMENT)}o.bufferSubData(o.UNIFORM_BUFFER,ct,X.__data)}}}o.bindBuffer(o.UNIFORM_BUFFER,null)}function q(Q,Y,z,rt){const K=Q.value,et=Y+"_"+z;if(rt[et]===void 0)return typeof K=="number"||typeof K=="boolean"?rt[et]=K:rt[et]=K.clone(),!0;{const mt=rt[et];if(typeof K=="number"||typeof K=="boolean"){if(mt!==K)return rt[et]=K,!0}else if(mt.equals(K)===!1)return mt.copy(K),!0}return!1}function lt(Q){const Y=Q.uniforms;let z=0;const rt=16;for(let et=0,mt=Y.length;et<mt;et++){const L=Array.isArray(Y[et])?Y[et]:[Y[et]];for(let I=0,X=L.length;I<X;I++){const ct=L[I],gt=Array.isArray(ct.value)?ct.value:[ct.value];for(let St=0,xt=gt.length;St<xt;St++){const _t=gt[St],wt=tt(_t),dt=z%rt,Kt=dt%wt.boundary,ae=dt+Kt;z+=Kt,ae!==0&&rt-ae<wt.storage&&(z+=rt-ae),ct.__data=new Float32Array(wt.storage/Float32Array.BYTES_PER_ELEMENT),ct.__offset=z,z+=wt.storage}}}const K=z%rt;return K>0&&(z+=rt-K),Q.__size=z,Q.__cache={},this}function tt(Q){const Y={boundary:0,storage:0};return typeof Q=="number"||typeof Q=="boolean"?(Y.boundary=4,Y.storage=4):Q.isVector2?(Y.boundary=8,Y.storage=8):Q.isVector3||Q.isColor?(Y.boundary=16,Y.storage=12):Q.isVector4?(Y.boundary=16,Y.storage=16):Q.isMatrix3?(Y.boundary=48,Y.storage=48):Q.isMatrix4?(Y.boundary=64,Y.storage=64):Q.isTexture?console.warn("THREE.WebGLRenderer: Texture samplers can not be part of an uniforms group."):console.warn("THREE.WebGLRenderer: Unsupported uniform value type.",Q),Y}function w(Q){const Y=Q.target;Y.removeEventListener("dispose",w);const z=N.indexOf(Y.__bindingPointIndex);N.splice(z,1),o.deleteBuffer(T[Y.id]),delete T[Y.id],delete S[Y.id]}function v(){for(const Q in T)o.deleteBuffer(T[Q]);N=[],T={},S={}}return{bind:J,update:W,dispose:v}}class wx{constructor(f={}){const{canvas:h=_d(),context:x=null,depth:T=!0,stencil:S=!1,alpha:N=!1,antialias:C=!1,premultipliedAlpha:J=!0,preserveDrawingBuffer:W=!1,powerPreference:j="default",failIfMajorPerformanceCaveat:k=!1,reversedDepthBuffer:V=!1}=f;this.isWebGLRenderer=!0;let q;if(x!==null){if(typeof WebGLRenderingContext!="undefined"&&x instanceof WebGLRenderingContext)throw new Error("THREE.WebGLRenderer: WebGL 1 is not supported since r163.");q=x.getContextAttributes().alpha}else q=N;const lt=new Uint32Array(4),tt=new Int32Array(4);let w=null,v=null;const Q=[],Y=[];this.domElement=h,this.debug={checkShaderErrors:!0,onShaderError:null},this.autoClear=!0,this.autoClearColor=!0,this.autoClearDepth=!0,this.autoClearStencil=!0,this.sortObjects=!0,this.clippingPlanes=[],this.localClippingEnabled=!1,this.toneMapping=Oi,this.toneMappingExposure=1,this.transmissionResolutionScale=1;const z=this;let rt=!1;this._outputColorSpace=xd;let K=0,et=0,mt=null,L=-1,I=null;const X=new zn,ct=new zn;let gt=null;const St=new Ae(0);let xt=0,_t=h.width,wt=h.height,dt=1,Kt=null,ae=null;const _e=new zn(0,0,_t,wt),Ne=new zn(0,0,_t,wt);let en=!1;const Qe=new Bl;let ke=!1,ft=!1;const vt=new qn,Wt=new Be,ue=new zn,jt={background:null,fog:null,environment:null,overrideMaterial:null,isScene:!0};let Ce=!1;function un(){return mt===null?dt:1}let O=x;function Xe(b,H){return h.getContext(b,H)}try{const b={alpha:!0,depth:T,stencil:S,antialias:C,premultipliedAlpha:J,preserveDrawingBuffer:W,powerPreference:j,failIfMajorPerformanceCaveat:k};if("setAttribute"in h&&h.setAttribute("data-engine",`three.js r${vd}`),h.addEventListener("webglcontextlost",Lt,!1),h.addEventListener("webglcontextrestored",Bt,!1),h.addEventListener("webglcontextcreationerror",Tt,!1),O===null){const H="webgl2";if(O=Xe(H,b),O===null)throw Xe(H)?new Error("Error creating WebGL context with your selected attributes."):new Error("Error creating WebGL context.")}}catch(b){throw console.error("THREE.WebGLRenderer: "+b.message),b}let pe,ce,Yt,qe,Zt,xe,pn,nn,R,M,Z,ht,yt,ot,$t,It,Xt,Ot,bt,Pt,oe,Jt,Ut,me;function B(){pe=new B_(O),pe.init(),Jt=new Zd(O,pe),ce=new P_(O,pe,f,Jt),Yt=new xx(O,pe),ce.reversedDepthBuffer&&V&&Yt.buffers.depth.setReversed(!0),qe=new V_(O),Zt=new rx,xe=new vx(O,pe,Yt,Zt,ce,Jt,qe),pn=new D_(z),nn=new O_(z),R=new wm(O),Ut=new R_(O,R),M=new z_(O,R,qe,Ut),Z=new G_(O,M,R,qe),bt=new H_(O,ce,xe),It=new L_(Zt),ht=new sx(z,pn,nn,pe,ce,Ut,It),yt=new Ex(z,Zt),ot=new ox,$t=new fx(pe),Ot=new C_(z,pn,nn,Yt,Z,q,J),Xt=new gx(z,Z,ce),me=new Ax(O,qe,ce,Yt),Pt=new I_(O,pe,qe),oe=new k_(O,pe,qe),qe.programs=ht.programs,z.capabilities=ce,z.extensions=pe,z.properties=Zt,z.renderLists=ot,z.shadowMap=Xt,z.state=Yt,z.info=qe}B();const Ct=new bx(z,O);this.xr=Ct,this.getContext=function(){return O},this.getContextAttributes=function(){return O.getContextAttributes()},this.forceContextLoss=function(){const b=pe.get("WEBGL_lose_context");b&&b.loseContext()},this.forceContextRestore=function(){const b=pe.get("WEBGL_lose_context");b&&b.restoreContext()},this.getPixelRatio=function(){return dt},this.setPixelRatio=function(b){b!==void 0&&(dt=b,this.setSize(_t,wt,!1))},this.getSize=function(b){return b.set(_t,wt)},this.setSize=function(b,H,nt=!0){if(Ct.isPresenting){console.warn("THREE.WebGLRenderer: Can't change size while VR device is presenting.");return}_t=b,wt=H,h.width=Math.floor(b*dt),h.height=Math.floor(H*dt),nt===!0&&(h.style.width=b+"px",h.style.height=H+"px"),this.setViewport(0,0,b,H)},this.getDrawingBufferSize=function(b){return b.set(_t*dt,wt*dt).floor()},this.setDrawingBufferSize=function(b,H,nt){_t=b,wt=H,dt=nt,h.width=Math.floor(b*nt),h.height=Math.floor(H*nt),this.setViewport(0,0,b,H)},this.getCurrentViewport=function(b){return b.copy(X)},this.getViewport=function(b){return b.copy(_e)},this.setViewport=function(b,H,nt,it){b.isVector4?_e.set(b.x,b.y,b.z,b.w):_e.set(b,H,nt,it),Yt.viewport(X.copy(_e).multiplyScalar(dt).round())},this.getScissor=function(b){return b.copy(Ne)},this.setScissor=function(b,H,nt,it){b.isVector4?Ne.set(b.x,b.y,b.z,b.w):Ne.set(b,H,nt,it),Yt.scissor(ct.copy(Ne).multiplyScalar(dt).round())},this.getScissorTest=function(){return en},this.setScissorTest=function(b){Yt.setScissorTest(en=b)},this.setOpaqueSort=function(b){Kt=b},this.setTransparentSort=function(b){ae=b},this.getClearColor=function(b){return b.copy(Ot.getClearColor())},this.setClearColor=function(){Ot.setClearColor(...arguments)},this.getClearAlpha=function(){return Ot.getClearAlpha()},this.setClearAlpha=function(){Ot.setClearAlpha(...arguments)},this.clear=function(b=!0,H=!0,nt=!0){let it=0;if(b){let G=!1;if(mt!==null){const Et=mt.texture.format;G=Et===Yl||Et===ql||Et===Xl}if(G){const Et=mt.texture.type,Nt=Et===ci||Et===Qs||Et===Gr||Et===js||Et===Gl||Et===Wl,Vt=Ot.getClearColor(),zt=Ot.getClearAlpha(),re=Vt.r,le=Vt.g,te=Vt.b;Nt?(lt[0]=re,lt[1]=le,lt[2]=te,lt[3]=zt,O.clearBufferuiv(O.COLOR,0,lt)):(tt[0]=re,tt[1]=le,tt[2]=te,tt[3]=zt,O.clearBufferiv(O.COLOR,0,tt))}else it|=O.COLOR_BUFFER_BIT}H&&(it|=O.DEPTH_BUFFER_BIT),nt&&(it|=O.STENCIL_BUFFER_BIT,this.state.buffers.stencil.setMask(4294967295)),O.clear(it)},this.clearColor=function(){this.clear(!0,!1,!1)},this.clearDepth=function(){this.clear(!1,!0,!1)},this.clearStencil=function(){this.clear(!1,!1,!0)},this.dispose=function(){h.removeEventListener("webglcontextlost",Lt,!1),h.removeEventListener("webglcontextrestored",Bt,!1),h.removeEventListener("webglcontextcreationerror",Tt,!1),Ot.dispose(),ot.dispose(),$t.dispose(),Zt.dispose(),pn.dispose(),nn.dispose(),Z.dispose(),Ut.dispose(),me.dispose(),ht.dispose(),Ct.dispose(),Ct.removeEventListener("sessionstart",En),Ct.removeEventListener("sessionend",Xr),Ii.stop()};function Lt(b){b.preventDefault(),console.log("THREE.WebGLRenderer: Context Lost."),rt=!0}function Bt(){console.log("THREE.WebGLRenderer: Context Restored."),rt=!1;const b=qe.autoReset,H=Xt.enabled,nt=Xt.autoUpdate,it=Xt.needsUpdate,G=Xt.type;B(),qe.autoReset=b,Xt.enabled=H,Xt.autoUpdate=nt,Xt.needsUpdate=it,Xt.type=G}function Tt(b){console.error("THREE.WebGLRenderer: A WebGL context could not be created. Reason: ",b.statusMessage)}function pt(b){const H=b.target;H.removeEventListener("dispose",pt),qt(H)}function qt(b){de(b),Zt.remove(b)}function de(b){const H=Zt.get(b).programs;H!==void 0&&(H.forEach(function(nt){ht.releaseProgram(nt)}),b.isShaderMaterial&&ht.releaseShaderCache(b))}this.renderBufferDirect=function(b,H,nt,it,G,Et){H===null&&(H=jt);const Nt=G.isMesh&&G.matrixWorld.determinant()<0,Vt=no(b,H,nt,it,G);Yt.setMaterial(it,Nt);let zt=nt.index,re=1;if(it.wireframe===!0){if(zt=M.getWireframeAttribute(nt),zt===void 0)return;re=2}const le=nt.drawRange,te=nt.attributes.position;let Te=le.start*re,Oe=(le.start+le.count)*re;Et!==null&&(Te=Math.max(Te,Et.start*re),Oe=Math.min(Oe,(Et.start+Et.count)*re)),zt!==null?(Te=Math.max(Te,0),Oe=Math.min(Oe,zt.count)):te!=null&&(Te=Math.max(Te,0),Oe=Math.min(Oe,te.count));const $e=Oe-Te;if($e<0||$e===1/0)return;Ut.setup(G,it,Vt,nt,zt);let He,ze=Pt;if(zt!==null&&(He=R.get(zt),ze=oe,ze.setIndex(He)),G.isMesh)it.wireframe===!0?(Yt.setLineWidth(it.wireframeLinewidth*un()),ze.setMode(O.LINES)):ze.setMode(O.TRIANGLES);else if(G.isLine){let ne=it.linewidth;ne===void 0&&(ne=1),Yt.setLineWidth(ne*un()),G.isLineSegments?ze.setMode(O.LINES):G.isLineLoop?ze.setMode(O.LINE_LOOP):ze.setMode(O.LINE_STRIP)}else G.isPoints?ze.setMode(O.POINTS):G.isSprite&&ze.setMode(O.TRIANGLES);if(G.isBatchedMesh)if(G._multiDrawInstances!==null)Pl("THREE.WebGLRenderer: renderMultiDrawInstances has been deprecated and will be removed in r184. Append to renderMultiDraw arguments and use indirection."),ze.renderMultiDrawInstances(G._multiDrawStarts,G._multiDrawCounts,G._multiDrawCount,G._multiDrawInstances);else if(pe.get("WEBGL_multi_draw"))ze.renderMultiDraw(G._multiDrawStarts,G._multiDrawCounts,G._multiDrawCount);else{const ne=G._multiDrawStarts,Ye=G._multiDrawCounts,Ie=G._multiDrawCount,Pn=zt?R.get(zt).bytesPerElement:1,zi=Zt.get(it).currentProgram.getUniforms();for(let Ln=0;Ln<Ie;Ln++)zi.setValue(O,"_gl_DrawID",Ln),ze.render(ne[Ln]/Pn,Ye[Ln])}else if(G.isInstancedMesh)ze.renderInstances(Te,$e,G.count);else if(nt.isInstancedBufferGeometry){const ne=nt._maxInstanceCount!==void 0?nt._maxInstanceCount:1/0,Ye=Math.min(nt.instanceCount,ne);ze.renderInstances(Te,$e,Ye)}else ze.render(Te,$e)};function Ve(b,H,nt){b.transparent===!0&&b.side===Ri&&b.forceSinglePass===!1?(b.side=Re,b.needsUpdate=!0,Ms(b,H,nt),b.side=wi,b.needsUpdate=!0,Ms(b,H,nt),b.side=Ri):Ms(b,H,nt)}this.compile=function(b,H,nt=null){nt===null&&(nt=b),v=$t.get(nt),v.init(H),Y.push(v),nt.traverseVisible(function(G){G.isLight&&G.layers.test(H.layers)&&(v.pushLight(G),G.castShadow&&v.pushShadow(G))}),b!==nt&&b.traverseVisible(function(G){G.isLight&&G.layers.test(H.layers)&&(v.pushLight(G),G.castShadow&&v.pushShadow(G))}),v.setupLights();const it=new Set;return b.traverse(function(G){if(!(G.isMesh||G.isPoints||G.isLine||G.isSprite))return;const Et=G.material;if(Et)if(Array.isArray(Et))for(let Nt=0;Nt<Et.length;Nt++){const Vt=Et[Nt];Ve(Vt,nt,G),it.add(Vt)}else Ve(Et,nt,G),it.add(Et)}),v=Y.pop(),it},this.compileAsync=function(b,H,nt=null){const it=this.compile(b,H,nt);return new Promise(G=>{function Et(){if(it.forEach(function(Nt){Zt.get(Nt).currentProgram.isReady()&&it.delete(Nt)}),it.size===0){G(b);return}setTimeout(Et,10)}pe.get("KHR_parallel_shader_compile")!==null?Et():setTimeout(Et,10)})};let Le=null;function Yn(b){Le&&Le(b)}function En(){Ii.stop()}function Xr(){Ii.start()}const Ii=new yd;Ii.setAnimationLoop(Yn),typeof self!="undefined"&&Ii.setContext(self),this.setAnimationLoop=function(b){Le=b,Ct.setAnimationLoop(b),b===null?Ii.stop():Ii.start()},Ct.addEventListener("sessionstart",En),Ct.addEventListener("sessionend",Xr),this.render=function(b,H){if(H!==void 0&&H.isCamera!==!0){console.error("THREE.WebGLRenderer.render: camera is not an instance of THREE.Camera.");return}if(rt===!0)return;if(b.matrixWorldAutoUpdate===!0&&b.updateMatrixWorld(),H.parent===null&&H.matrixWorldAutoUpdate===!0&&H.updateMatrixWorld(),Ct.enabled===!0&&Ct.isPresenting===!0&&(Ct.cameraAutoUpdate===!0&&Ct.updateCamera(H),H=Ct.getCamera()),b.isScene===!0&&b.onBeforeRender(z,b,H,mt),v=$t.get(b,Y.length),v.init(H),Y.push(v),vt.multiplyMatrices(H.projectionMatrix,H.matrixWorldInverse),Qe.setFromProjectionMatrix(vt,bc,H.reversedDepth),ft=this.localClippingEnabled,ke=It.init(this.clippingPlanes,ft),w=ot.get(b,Q.length),w.init(),Q.push(w),Ct.enabled===!0&&Ct.isPresenting===!0){const Et=z.xr.getDepthSensingMesh();Et!==null&&ir(Et,H,-1/0,z.sortObjects)}ir(b,H,0,z.sortObjects),w.finish(),z.sortObjects===!0&&w.sort(Kt,ae),Ce=Ct.enabled===!1||Ct.isPresenting===!1||Ct.hasDepthSensing()===!1,Ce&&Ot.addToRenderList(w,b),this.info.render.frame++,ke===!0&&It.beginShadows();const nt=v.state.shadowsArray;Xt.render(nt,b,H),ke===!0&&It.endShadows(),this.info.autoReset===!0&&this.info.reset();const it=w.opaque,G=w.transmissive;if(v.setupLights(),H.isArrayCamera){const Et=H.cameras;if(G.length>0)for(let Nt=0,Vt=Et.length;Nt<Vt;Nt++){const zt=Et[Nt];qr(it,G,b,zt)}Ce&&Ot.render(b);for(let Nt=0,Vt=Et.length;Nt<Vt;Nt++){const zt=Et[Nt];eo(w,b,zt,zt.viewport)}}else G.length>0&&qr(it,G,b,H),Ce&&Ot.render(b),eo(w,b,H);mt!==null&&et===0&&(xe.updateMultisampleRenderTarget(mt),xe.updateRenderTargetMipmap(mt)),b.isScene===!0&&b.onAfterRender(z,b,H),Ut.resetDefaultState(),L=-1,I=null,Y.pop(),Y.length>0?(v=Y[Y.length-1],ke===!0&&It.setGlobalState(z.clippingPlanes,v.state.camera)):v=null,Q.pop(),Q.length>0?w=Q[Q.length-1]:w=null};function ir(b,H,nt,it){if(b.visible===!1)return;if(b.layers.test(H.layers)){if(b.isGroup)nt=b.renderOrder;else if(b.isLOD)b.autoUpdate===!0&&b.update(H);else if(b.isLight)v.pushLight(b),b.castShadow&&v.pushShadow(b);else if(b.isSprite){if(!b.frustumCulled||Qe.intersectsSprite(b)){it&&ue.setFromMatrixPosition(b.matrixWorld).applyMatrix4(vt);const Nt=Z.update(b),Vt=b.material;Vt.visible&&w.push(b,Nt,Vt,nt,ue.z,null)}}else if((b.isMesh||b.isLine||b.isPoints)&&(!b.frustumCulled||Qe.intersectsObject(b))){const Nt=Z.update(b),Vt=b.material;if(it&&(b.boundingSphere!==void 0?(b.boundingSphere===null&&b.computeBoundingSphere(),ue.copy(b.boundingSphere.center)):(Nt.boundingSphere===null&&Nt.computeBoundingSphere(),ue.copy(Nt.boundingSphere.center)),ue.applyMatrix4(b.matrixWorld).applyMatrix4(vt)),Array.isArray(Vt)){const zt=Nt.groups;for(let re=0,le=zt.length;re<le;re++){const te=zt[re],Te=Vt[te.materialIndex];Te&&Te.visible&&w.push(b,Nt,Te,nt,ue.z,te)}}else Vt.visible&&w.push(b,Nt,Vt,nt,ue.z,null)}}const Et=b.children;for(let Nt=0,Vt=Et.length;Nt<Vt;Nt++)ir(Et[Nt],H,nt,it)}function eo(b,H,nt,it){const G=b.opaque,Et=b.transmissive,Nt=b.transparent;v.setupLightsView(nt),ke===!0&&It.setGlobalState(z.clippingPlanes,nt),it&&Yt.viewport(X.copy(it)),G.length>0&&ys(G,H,nt),Et.length>0&&ys(Et,H,nt),Nt.length>0&&ys(Nt,H,nt),Yt.buffers.depth.setTest(!0),Yt.buffers.depth.setMask(!0),Yt.buffers.color.setMask(!0),Yt.setPolygonOffset(!1)}function qr(b,H,nt,it){if((nt.isScene===!0?nt.overrideMaterial:null)!==null)return;v.state.transmissionRenderTarget[it.id]===void 0&&(v.state.transmissionRenderTarget[it.id]=new fs(1,1,{generateMipmaps:!0,type:pe.has("EXT_color_buffer_half_float")||pe.has("EXT_color_buffer_float")?Je:ci,minFilter:Ks,samples:4,stencilBuffer:S,resolveDepthBuffer:!1,resolveStencilBuffer:!1,colorSpace:se.workingColorSpace}));const Et=v.state.transmissionRenderTarget[it.id],Nt=it.viewport||X;Et.setSize(Nt.z*z.transmissionResolutionScale,Nt.w*z.transmissionResolutionScale);const Vt=z.getRenderTarget(),zt=z.getActiveCubeFace(),re=z.getActiveMipmapLevel();z.setRenderTarget(Et),z.getClearColor(St),xt=z.getClearAlpha(),xt<1&&z.setClearColor(16777215,.5),z.clear(),Ce&&Ot.render(nt);const le=z.toneMapping;z.toneMapping=Oi;const te=it.viewport;if(it.viewport!==void 0&&(it.viewport=void 0),v.setupLightsView(it),ke===!0&&It.setGlobalState(z.clippingPlanes,it),ys(b,nt,it),xe.updateMultisampleRenderTarget(Et),xe.updateRenderTargetMipmap(Et),pe.has("WEBGL_multisampled_render_to_texture")===!1){let Te=!1;for(let Oe=0,$e=H.length;Oe<$e;Oe++){const He=H[Oe],ze=He.object,ne=He.geometry,Ye=He.material,Ie=He.group;if(Ye.side===Ri&&ze.layers.test(it.layers)){const Pn=Ye.side;Ye.side=Re,Ye.needsUpdate=!0,Yr(ze,nt,it,ne,Ye,Ie),Ye.side=Pn,Ye.needsUpdate=!0,Te=!0}}Te===!0&&(xe.updateMultisampleRenderTarget(Et),xe.updateRenderTargetMipmap(Et))}z.setRenderTarget(Vt,zt,re),z.setClearColor(St,xt),te!==void 0&&(it.viewport=te),z.toneMapping=le}function ys(b,H,nt){const it=H.isScene===!0?H.overrideMaterial:null;for(let G=0,Et=b.length;G<Et;G++){const Nt=b[G],Vt=Nt.object,zt=Nt.geometry,re=Nt.group;let le=Nt.material;le.allowOverride===!0&&it!==null&&(le=it),Vt.layers.test(nt.layers)&&Yr(Vt,H,nt,zt,le,re)}}function Yr(b,H,nt,it,G,Et){b.onBeforeRender(z,H,nt,it,G,Et),b.modelViewMatrix.multiplyMatrices(nt.matrixWorldInverse,b.matrixWorld),b.normalMatrix.getNormalMatrix(b.modelViewMatrix),G.onBeforeRender(z,H,nt,it,b,Et),G.transparent===!0&&G.side===Ri&&G.forceSinglePass===!1?(G.side=Re,G.needsUpdate=!0,z.renderBufferDirect(nt,H,it,G,b,Et),G.side=wi,G.needsUpdate=!0,z.renderBufferDirect(nt,H,it,G,b,Et),G.side=Ri):z.renderBufferDirect(nt,H,it,G,b,Et),b.onAfterRender(z,H,nt,it,G,Et)}function Ms(b,H,nt){H.isScene!==!0&&(H=jt);const it=Zt.get(b),G=v.state.lights,Et=v.state.shadowsArray,Nt=G.state.version,Vt=ht.getParameters(b,G.state,Et,H,nt),zt=ht.getProgramCacheKey(Vt);let re=it.programs;it.environment=b.isMeshStandardMaterial?H.environment:null,it.fog=H.fog,it.envMap=(b.isMeshStandardMaterial?nn:pn).get(b.envMap||it.environment),it.envMapRotation=it.environment!==null&&b.envMap===null?H.environmentRotation:b.envMapRotation,re===void 0&&(b.addEventListener("dispose",pt),re=new Map,it.programs=re);let le=re.get(zt);if(le!==void 0){if(it.currentProgram===le&&it.lightsStateVersion===Nt)return sr(b,Vt),le}else Vt.uniforms=ht.getUniforms(b),b.onBeforeCompile(Vt,z),le=ht.acquireProgram(Vt,zt),re.set(zt,le),it.uniforms=Vt.uniforms;const te=it.uniforms;return(!b.isShaderMaterial&&!b.isRawShaderMaterial||b.clipping===!0)&&(te.clippingPlanes=It.uniform),sr(b,Vt),it.needsLights=$r(b),it.lightsStateVersion=Nt,it.needsLights&&(te.ambientLightColor.value=G.state.ambient,te.lightProbe.value=G.state.probe,te.directionalLights.value=G.state.directional,te.directionalLightShadows.value=G.state.directionalShadow,te.spotLights.value=G.state.spot,te.spotLightShadows.value=G.state.spotShadow,te.rectAreaLights.value=G.state.rectArea,te.ltc_1.value=G.state.rectAreaLTC1,te.ltc_2.value=G.state.rectAreaLTC2,te.pointLights.value=G.state.point,te.pointLightShadows.value=G.state.pointShadow,te.hemisphereLights.value=G.state.hemi,te.directionalShadowMap.value=G.state.directionalShadowMap,te.directionalShadowMatrix.value=G.state.directionalShadowMatrix,te.spotShadowMap.value=G.state.spotShadowMap,te.spotLightMatrix.value=G.state.spotLightMatrix,te.spotLightMap.value=G.state.spotLightMap,te.pointShadowMap.value=G.state.pointShadowMap,te.pointShadowMatrix.value=G.state.pointShadowMatrix),it.currentProgram=le,it.uniformsList=null,le}function Bi(b){if(b.uniformsList===null){const H=b.currentProgram.getUniforms();b.uniformsList=ja.seqWithValue(H.seq,b.uniforms)}return b.uniformsList}function sr(b,H){const nt=Zt.get(b);nt.outputColorSpace=H.outputColorSpace,nt.batching=H.batching,nt.batchingColor=H.batchingColor,nt.instancing=H.instancing,nt.instancingColor=H.instancingColor,nt.instancingMorph=H.instancingMorph,nt.skinning=H.skinning,nt.morphTargets=H.morphTargets,nt.morphNormals=H.morphNormals,nt.morphColors=H.morphColors,nt.morphTargetsCount=H.morphTargetsCount,nt.numClippingPlanes=H.numClippingPlanes,nt.numIntersection=H.numClipIntersection,nt.vertexAlphas=H.vertexAlphas,nt.vertexTangents=H.vertexTangents,nt.toneMapping=H.toneMapping}function no(b,H,nt,it,G){H.isScene!==!0&&(H=jt),xe.resetTextureUnits();const Et=H.fog,Nt=it.isMeshStandardMaterial?H.environment:null,Vt=mt===null?z.outputColorSpace:mt.isXRRenderTarget===!0?mt.texture.colorSpace:Br,zt=(it.isMeshStandardMaterial?nn:pn).get(it.envMap||Nt),re=it.vertexColors===!0&&!!nt.attributes.color&&nt.attributes.color.itemSize===4,le=!!nt.attributes.tangent&&(!!it.normalMap||it.anisotropy>0),te=!!nt.morphAttributes.position,Te=!!nt.morphAttributes.normal,Oe=!!nt.morphAttributes.color;let $e=Oi;it.toneMapped&&(mt===null||mt.isXRRenderTarget===!0)&&($e=z.toneMapping);const He=nt.morphAttributes.position||nt.morphAttributes.normal||nt.morphAttributes.color,ze=He!==void 0?He.length:0,ne=Zt.get(it),Ye=v.state.lights;if(ke===!0&&(ft===!0||b!==I)){const An=b===I&&it.id===L;It.setState(it,b,An)}let Ie=!1;it.version===ne.__version?(ne.needsLights&&ne.lightsStateVersion!==Ye.state.version||ne.outputColorSpace!==Vt||G.isBatchedMesh&&ne.batching===!1||!G.isBatchedMesh&&ne.batching===!0||G.isBatchedMesh&&ne.batchingColor===!0&&G.colorTexture===null||G.isBatchedMesh&&ne.batchingColor===!1&&G.colorTexture!==null||G.isInstancedMesh&&ne.instancing===!1||!G.isInstancedMesh&&ne.instancing===!0||G.isSkinnedMesh&&ne.skinning===!1||!G.isSkinnedMesh&&ne.skinning===!0||G.isInstancedMesh&&ne.instancingColor===!0&&G.instanceColor===null||G.isInstancedMesh&&ne.instancingColor===!1&&G.instanceColor!==null||G.isInstancedMesh&&ne.instancingMorph===!0&&G.morphTexture===null||G.isInstancedMesh&&ne.instancingMorph===!1&&G.morphTexture!==null||ne.envMap!==zt||it.fog===!0&&ne.fog!==Et||ne.numClippingPlanes!==void 0&&(ne.numClippingPlanes!==It.numPlanes||ne.numIntersection!==It.numIntersection)||ne.vertexAlphas!==re||ne.vertexTangents!==le||ne.morphTargets!==te||ne.morphNormals!==Te||ne.morphColors!==Oe||ne.toneMapping!==$e||ne.morphTargetsCount!==ze)&&(Ie=!0):(Ie=!0,ne.__version=it.version);let Pn=ne.currentProgram;Ie===!0&&(Pn=Ms(it,H,G));let zi=!1,Ln=!1,ts=!1;const Ze=Pn.getUniforms(),kn=ne.uniforms;if(Yt.useProgram(Pn.program)&&(zi=!0,Ln=!0,ts=!0),it.id!==L&&(L=it.id,Ln=!0),zi||I!==b){Yt.buffers.depth.getReversed()&&b.reversedDepth!==!0&&(b._reversedDepth=!0,b.updateProjectionMatrix()),Ze.setValue(O,"projectionMatrix",b.projectionMatrix),Ze.setValue(O,"viewMatrix",b.matrixWorldInverse);const Cn=Ze.map.cameraPosition;Cn!==void 0&&Cn.setValue(O,Wt.setFromMatrixPosition(b.matrixWorld)),ce.logarithmicDepthBuffer&&Ze.setValue(O,"logDepthBufFC",2/(Math.log(b.far+1)/Math.LN2)),(it.isMeshPhongMaterial||it.isMeshToonMaterial||it.isMeshLambertMaterial||it.isMeshBasicMaterial||it.isMeshStandardMaterial||it.isShaderMaterial)&&Ze.setValue(O,"isOrthographic",b.isOrthographicCamera===!0),I!==b&&(I=b,Ln=!0,ts=!0)}if(G.isSkinnedMesh){Ze.setOptional(O,G,"bindMatrix"),Ze.setOptional(O,G,"bindMatrixInverse");const An=G.skeleton;An&&(An.boneTexture===null&&An.computeBoneTexture(),Ze.setValue(O,"boneTexture",An.boneTexture,xe))}G.isBatchedMesh&&(Ze.setOptional(O,G,"batchingTexture"),Ze.setValue(O,"batchingTexture",G._matricesTexture,xe),Ze.setOptional(O,G,"batchingIdTexture"),Ze.setValue(O,"batchingIdTexture",G._indirectTexture,xe),Ze.setOptional(O,G,"batchingColorTexture"),G._colorsTexture!==null&&Ze.setValue(O,"batchingColorTexture",G._colorsTexture,xe));const Vn=nt.morphAttributes;if((Vn.position!==void 0||Vn.normal!==void 0||Vn.color!==void 0)&&bt.update(G,nt,Pn),(Ln||ne.receiveShadow!==G.receiveShadow)&&(ne.receiveShadow=G.receiveShadow,Ze.setValue(O,"receiveShadow",G.receiveShadow)),it.isMeshGouraudMaterial&&it.envMap!==null&&(kn.envMap.value=zt,kn.flipEnvMap.value=zt.isCubeTexture&&zt.isRenderTargetTexture===!1?-1:1),it.isMeshStandardMaterial&&it.envMap===null&&H.environment!==null&&(kn.envMapIntensity.value=H.environmentIntensity),Ln&&(Ze.setValue(O,"toneMappingExposure",z.toneMappingExposure),ne.needsLights&&Zr(kn,ts),Et&&it.fog===!0&&yt.refreshFogUniforms(kn,Et),yt.refreshMaterialUniforms(kn,it,dt,wt,v.state.transmissionRenderTarget[b.id]),ja.upload(O,Bi(ne),kn,xe)),it.isShaderMaterial&&it.uniformsNeedUpdate===!0&&(ja.upload(O,Bi(ne),kn,xe),it.uniformsNeedUpdate=!1),it.isSpriteMaterial&&Ze.setValue(O,"center",G.center),Ze.setValue(O,"modelViewMatrix",G.modelViewMatrix),Ze.setValue(O,"normalMatrix",G.normalMatrix),Ze.setValue(O,"modelMatrix",G.matrixWorld),it.isShaderMaterial||it.isRawShaderMaterial){const An=it.uniformsGroups;for(let Cn=0,rr=An.length;Cn<rr;Cn++){const Pi=An[Cn];me.update(Pi,Pn),me.bind(Pi,Pn)}}return Pn}function Zr(b,H){b.ambientLightColor.needsUpdate=H,b.lightProbe.needsUpdate=H,b.directionalLights.needsUpdate=H,b.directionalLightShadows.needsUpdate=H,b.pointLights.needsUpdate=H,b.pointLightShadows.needsUpdate=H,b.spotLights.needsUpdate=H,b.spotLightShadows.needsUpdate=H,b.rectAreaLights.needsUpdate=H,b.hemisphereLights.needsUpdate=H}function $r(b){return b.isMeshLambertMaterial||b.isMeshToonMaterial||b.isMeshPhongMaterial||b.isMeshStandardMaterial||b.isShadowMaterial||b.isShaderMaterial&&b.lights===!0}this.getActiveCubeFace=function(){return K},this.getActiveMipmapLevel=function(){return et},this.getRenderTarget=function(){return mt},this.setRenderTargetTextures=function(b,H,nt){const it=Zt.get(b);it.__autoAllocateDepthBuffer=b.resolveDepthBuffer===!1,it.__autoAllocateDepthBuffer===!1&&(it.__useRenderToTexture=!1),Zt.get(b.texture).__webglTexture=H,Zt.get(b.depthTexture).__webglTexture=it.__autoAllocateDepthBuffer?void 0:nt,it.__hasExternalTextures=!0},this.setRenderTargetFramebuffer=function(b,H){const nt=Zt.get(b);nt.__webglFramebuffer=H,nt.__useDefaultFramebuffer=H===void 0};const io=O.createFramebuffer();this.setRenderTarget=function(b,H=0,nt=0){mt=b,K=H,et=nt;let it=!0,G=null,Et=!1,Nt=!1;if(b){const zt=Zt.get(b);if(zt.__useDefaultFramebuffer!==void 0)Yt.bindFramebuffer(O.FRAMEBUFFER,null),it=!1;else if(zt.__webglFramebuffer===void 0)xe.setupRenderTarget(b);else if(zt.__hasExternalTextures)xe.rebindTextures(b,Zt.get(b.texture).__webglTexture,Zt.get(b.depthTexture).__webglTexture);else if(b.depthBuffer){const te=b.depthTexture;if(zt.__boundDepthTexture!==te){if(te!==null&&Zt.has(te)&&(b.width!==te.image.width||b.height!==te.image.height))throw new Error("WebGLRenderTarget: Attached DepthTexture is initialized to the incorrect size.");xe.setupDepthRenderbuffer(b)}}const re=b.texture;(re.isData3DTexture||re.isDataArrayTexture||re.isCompressedArrayTexture)&&(Nt=!0);const le=Zt.get(b).__webglFramebuffer;b.isWebGLCubeRenderTarget?(Array.isArray(le[H])?G=le[H][nt]:G=le[H],Et=!0):b.samples>0&&xe.useMultisampledRTT(b)===!1?G=Zt.get(b).__webglMultisampledFramebuffer:Array.isArray(le)?G=le[nt]:G=le,X.copy(b.viewport),ct.copy(b.scissor),gt=b.scissorTest}else X.copy(_e).multiplyScalar(dt).floor(),ct.copy(Ne).multiplyScalar(dt).floor(),gt=en;if(nt!==0&&(G=io),Yt.bindFramebuffer(O.FRAMEBUFFER,G)&&it&&Yt.drawBuffers(b,G),Yt.viewport(X),Yt.scissor(ct),Yt.setScissorTest(gt),Et){const zt=Zt.get(b.texture);O.framebufferTexture2D(O.FRAMEBUFFER,O.COLOR_ATTACHMENT0,O.TEXTURE_CUBE_MAP_POSITIVE_X+H,zt.__webglTexture,nt)}else if(Nt){const zt=H;for(let re=0;re<b.textures.length;re++){const le=Zt.get(b.textures[re]);O.framebufferTextureLayer(O.FRAMEBUFFER,O.COLOR_ATTACHMENT0+re,le.__webglTexture,nt,zt)}}else if(b!==null&&nt!==0){const zt=Zt.get(b.texture);O.framebufferTexture2D(O.FRAMEBUFFER,O.COLOR_ATTACHMENT0,O.TEXTURE_2D,zt.__webglTexture,nt)}L=-1},this.readRenderTargetPixels=function(b,H,nt,it,G,Et,Nt,Vt=0){if(!(b&&b.isWebGLRenderTarget)){console.error("THREE.WebGLRenderer.readRenderTargetPixels: renderTarget is not THREE.WebGLRenderTarget.");return}let zt=Zt.get(b).__webglFramebuffer;if(b.isWebGLCubeRenderTarget&&Nt!==void 0&&(zt=zt[Nt]),zt){Yt.bindFramebuffer(O.FRAMEBUFFER,zt);try{const re=b.textures[Vt],le=re.format,te=re.type;if(!ce.textureFormatReadable(le)){console.error("THREE.WebGLRenderer.readRenderTargetPixels: renderTarget is not in RGBA or implementation defined format.");return}if(!ce.textureTypeReadable(te)){console.error("THREE.WebGLRenderer.readRenderTargetPixels: renderTarget is not in UnsignedByteType or implementation defined type.");return}H>=0&&H<=b.width-it&&nt>=0&&nt<=b.height-G&&(b.textures.length>1&&O.readBuffer(O.COLOR_ATTACHMENT0+Vt),O.readPixels(H,nt,it,G,Jt.convert(le),Jt.convert(te),Et))}finally{const re=mt!==null?Zt.get(mt).__webglFramebuffer:null;Yt.bindFramebuffer(O.FRAMEBUFFER,re)}}},this.readRenderTargetPixelsAsync=async function(b,H,nt,it,G,Et,Nt,Vt=0){if(!(b&&b.isWebGLRenderTarget))throw new Error("THREE.WebGLRenderer.readRenderTargetPixels: renderTarget is not THREE.WebGLRenderTarget.");let zt=Zt.get(b).__webglFramebuffer;if(b.isWebGLCubeRenderTarget&&Nt!==void 0&&(zt=zt[Nt]),zt)if(H>=0&&H<=b.width-it&&nt>=0&&nt<=b.height-G){Yt.bindFramebuffer(O.FRAMEBUFFER,zt);const re=b.textures[Vt],le=re.format,te=re.type;if(!ce.textureFormatReadable(le))throw new Error("THREE.WebGLRenderer.readRenderTargetPixelsAsync: renderTarget is not in RGBA or implementation defined format.");if(!ce.textureTypeReadable(te))throw new Error("THREE.WebGLRenderer.readRenderTargetPixelsAsync: renderTarget is not in UnsignedByteType or implementation defined type.");const Te=O.createBuffer();O.bindBuffer(O.PIXEL_PACK_BUFFER,Te),O.bufferData(O.PIXEL_PACK_BUFFER,Et.byteLength,O.STREAM_READ),b.textures.length>1&&O.readBuffer(O.COLOR_ATTACHMENT0+Vt),O.readPixels(H,nt,it,G,Jt.convert(le),Jt.convert(te),0);const Oe=mt!==null?Zt.get(mt).__webglFramebuffer:null;Yt.bindFramebuffer(O.FRAMEBUFFER,Oe);const $e=O.fenceSync(O.SYNC_GPU_COMMANDS_COMPLETE,0);return O.flush(),await Am(O,$e,4),O.bindBuffer(O.PIXEL_PACK_BUFFER,Te),O.getBufferSubData(O.PIXEL_PACK_BUFFER,0,Et),O.deleteBuffer(Te),O.deleteSync($e),Et}else throw new Error("THREE.WebGLRenderer.readRenderTargetPixelsAsync: requested read bounds are out of range.")},this.copyFramebufferToTexture=function(b,H=null,nt=0){const it=Math.pow(2,-nt),G=Math.floor(b.image.width*it),Et=Math.floor(b.image.height*it),Nt=H!==null?H.x:0,Vt=H!==null?H.y:0;xe.setTexture2D(b,0),O.copyTexSubImage2D(O.TEXTURE_2D,nt,0,0,Nt,Vt,G,Et),Yt.unbindTexture()};const so=O.createFramebuffer(),Dc=O.createFramebuffer();this.copyTextureToTexture=function(b,H,nt=null,it=null,G=0,Et=null){Et===null&&(G!==0?(Pl("WebGLRenderer: copyTextureToTexture function signature has changed to support src and dst mipmap levels."),Et=G,G=0):Et=0);let Nt,Vt,zt,re,le,te,Te,Oe,$e;const He=b.isCompressedTexture?b.mipmaps[Et]:b.image;if(nt!==null)Nt=nt.max.x-nt.min.x,Vt=nt.max.y-nt.min.y,zt=nt.isBox3?nt.max.z-nt.min.z:1,re=nt.min.x,le=nt.min.y,te=nt.isBox3?nt.min.z:0;else{const Vn=Math.pow(2,-G);Nt=Math.floor(He.width*Vn),Vt=Math.floor(He.height*Vn),b.isDataArrayTexture?zt=He.depth:b.isData3DTexture?zt=Math.floor(He.depth*Vn):zt=1,re=0,le=0,te=0}it!==null?(Te=it.x,Oe=it.y,$e=it.z):(Te=0,Oe=0,$e=0);const ze=Jt.convert(H.format),ne=Jt.convert(H.type);let Ye;H.isData3DTexture?(xe.setTexture3D(H,0),Ye=O.TEXTURE_3D):H.isDataArrayTexture||H.isCompressedArrayTexture?(xe.setTexture2DArray(H,0),Ye=O.TEXTURE_2D_ARRAY):(xe.setTexture2D(H,0),Ye=O.TEXTURE_2D),O.pixelStorei(O.UNPACK_FLIP_Y_WEBGL,H.flipY),O.pixelStorei(O.UNPACK_PREMULTIPLY_ALPHA_WEBGL,H.premultiplyAlpha),O.pixelStorei(O.UNPACK_ALIGNMENT,H.unpackAlignment);const Ie=O.getParameter(O.UNPACK_ROW_LENGTH),Pn=O.getParameter(O.UNPACK_IMAGE_HEIGHT),zi=O.getParameter(O.UNPACK_SKIP_PIXELS),Ln=O.getParameter(O.UNPACK_SKIP_ROWS),ts=O.getParameter(O.UNPACK_SKIP_IMAGES);O.pixelStorei(O.UNPACK_ROW_LENGTH,He.width),O.pixelStorei(O.UNPACK_IMAGE_HEIGHT,He.height),O.pixelStorei(O.UNPACK_SKIP_PIXELS,re),O.pixelStorei(O.UNPACK_SKIP_ROWS,le),O.pixelStorei(O.UNPACK_SKIP_IMAGES,te);const Ze=b.isDataArrayTexture||b.isData3DTexture,kn=H.isDataArrayTexture||H.isData3DTexture;if(b.isDepthTexture){const Vn=Zt.get(b),An=Zt.get(H),Cn=Zt.get(Vn.__renderTarget),rr=Zt.get(An.__renderTarget);Yt.bindFramebuffer(O.READ_FRAMEBUFFER,Cn.__webglFramebuffer),Yt.bindFramebuffer(O.DRAW_FRAMEBUFFER,rr.__webglFramebuffer);for(let Pi=0;Pi<zt;Pi++)Ze&&(O.framebufferTextureLayer(O.READ_FRAMEBUFFER,O.COLOR_ATTACHMENT0,Zt.get(b).__webglTexture,G,te+Pi),O.framebufferTextureLayer(O.DRAW_FRAMEBUFFER,O.COLOR_ATTACHMENT0,Zt.get(H).__webglTexture,Et,$e+Pi)),O.blitFramebuffer(re,le,Nt,Vt,Te,Oe,Nt,Vt,O.DEPTH_BUFFER_BIT,O.NEAREST);Yt.bindFramebuffer(O.READ_FRAMEBUFFER,null),Yt.bindFramebuffer(O.DRAW_FRAMEBUFFER,null)}else if(G!==0||b.isRenderTargetTexture||Zt.has(b)){const Vn=Zt.get(b),An=Zt.get(H);Yt.bindFramebuffer(O.READ_FRAMEBUFFER,so),Yt.bindFramebuffer(O.DRAW_FRAMEBUFFER,Dc);for(let Cn=0;Cn<zt;Cn++)Ze?O.framebufferTextureLayer(O.READ_FRAMEBUFFER,O.COLOR_ATTACHMENT0,Vn.__webglTexture,G,te+Cn):O.framebufferTexture2D(O.READ_FRAMEBUFFER,O.COLOR_ATTACHMENT0,O.TEXTURE_2D,Vn.__webglTexture,G),kn?O.framebufferTextureLayer(O.DRAW_FRAMEBUFFER,O.COLOR_ATTACHMENT0,An.__webglTexture,Et,$e+Cn):O.framebufferTexture2D(O.DRAW_FRAMEBUFFER,O.COLOR_ATTACHMENT0,O.TEXTURE_2D,An.__webglTexture,Et),G!==0?O.blitFramebuffer(re,le,Nt,Vt,Te,Oe,Nt,Vt,O.COLOR_BUFFER_BIT,O.NEAREST):kn?O.copyTexSubImage3D(Ye,Et,Te,Oe,$e+Cn,re,le,Nt,Vt):O.copyTexSubImage2D(Ye,Et,Te,Oe,re,le,Nt,Vt);Yt.bindFramebuffer(O.READ_FRAMEBUFFER,null),Yt.bindFramebuffer(O.DRAW_FRAMEBUFFER,null)}else kn?b.isDataTexture||b.isData3DTexture?O.texSubImage3D(Ye,Et,Te,Oe,$e,Nt,Vt,zt,ze,ne,He.data):H.isCompressedArrayTexture?O.compressedTexSubImage3D(Ye,Et,Te,Oe,$e,Nt,Vt,zt,ze,He.data):O.texSubImage3D(Ye,Et,Te,Oe,$e,Nt,Vt,zt,ze,ne,He):b.isDataTexture?O.texSubImage2D(O.TEXTURE_2D,Et,Te,Oe,Nt,Vt,ze,ne,He.data):b.isCompressedTexture?O.compressedTexSubImage2D(O.TEXTURE_2D,Et,Te,Oe,He.width,He.height,ze,He.data):O.texSubImage2D(O.TEXTURE_2D,Et,Te,Oe,Nt,Vt,ze,ne,He);O.pixelStorei(O.UNPACK_ROW_LENGTH,Ie),O.pixelStorei(O.UNPACK_IMAGE_HEIGHT,Pn),O.pixelStorei(O.UNPACK_SKIP_PIXELS,zi),O.pixelStorei(O.UNPACK_SKIP_ROWS,Ln),O.pixelStorei(O.UNPACK_SKIP_IMAGES,ts),Et===0&&H.generateMipmaps&&O.generateMipmap(Ye),Yt.unbindTexture()},this.initRenderTarget=function(b){Zt.get(b).__webglFramebuffer===void 0&&xe.setupRenderTarget(b)},this.initTexture=function(b){b.isCubeTexture?xe.setTextureCube(b,0):b.isData3DTexture?xe.setTexture3D(b,0):b.isDataArrayTexture||b.isCompressedArrayTexture?xe.setTexture2DArray(b,0):xe.setTexture2D(b,0),Yt.unbindTexture()},this.resetState=function(){K=0,et=0,mt=null,Yt.reset(),Ut.reset()},typeof __THREE_DEVTOOLS__!="undefined"&&__THREE_DEVTOOLS__.dispatchEvent(new CustomEvent("observe",{detail:this}))}get coordinateSystem(){return bc}get outputColorSpace(){return this._outputColorSpace}set outputColorSpace(f){this._outputColorSpace=f;const h=this.getContext();h.drawingBufferColorSpace=se._getDrawingBufferColorSpace(f),h.unpackColorSpace=se._getUnpackColorSpace()}}return Object.assign(Da,{ACESFilmicToneMapping:fu,AddEquation:Js,AddOperation:_u,AdditiveBlending:Hl,AgXToneMapping:du,AlphaFormat:ud,AlwaysCompare:sd,AlwaysDepth:Va,ArrayCamera:gd,BackSide:Re,BoxGeometry:ti,BufferAttribute:Or,BufferGeometry:Il,ByteType:cd,CineonToneMapping:pu,ClampToEdgeWrapping:Ju,Color:Ae,ColorManagement:se,ConstantAlphaFactor:Iu,ConstantColorFactor:Lu,CubeReflectionMapping:Zs,CubeRefractionMapping:ds,CubeTexture:au,CubeUVReflectionMapping:hn,CullFaceBack:zl,CullFaceFront:Xu,CullFaceNone:Wu,CustomBlending:qu,CustomToneMapping:hu,Data3DTexture:ou,DataArrayTexture:Ll,DepthFormat:Wa,DepthStencilFormat:Hr,DepthTexture:Ul,DoubleSide:Ri,DstAlphaFactor:Ou,DstColorFactor:Bu,EqualCompare:nd,EqualDepth:za,EquirectangularReflectionMapping:Ua,EquirectangularRefractionMapping:Na,Euler:pi,EventDispatcher:md,ExternalTexture:Sc,FloatType:xn,FrontSide:wi,Frustum:Bl,GLSL3:Nl,GreaterCompare:td,GreaterDepth:Oa,GreaterEqualCompare:ed,GreaterEqualDepth:Ba,HalfFloatType:Je,IntType:Nr,Layers:bu,LessCompare:id,LessDepth:ka,LessEqualCompare:Dl,LessEqualDepth:kr,LinearFilter:ps,LinearMipmapLinearFilter:Ks,LinearMipmapNearestFilter:Ga,LinearSRGBColorSpace:Br,LinearToneMapping:gu,LinearTransfer:Ol,Matrix3:be,Matrix4:qn,MaxEquation:Zu,Mesh:_n,MeshBasicMaterial:iu,MeshDepthMaterial:Tu,MeshDistanceMaterial:Au,MinEquation:Yu,MirroredRepeatWrapping:$u,MixOperation:xu,MultiplyBlending:kl,MultiplyOperation:vu,NearestFilter:$s,NearestMipmapLinearFilter:Vr,NearestMipmapNearestFilter:Qu,NeutralToneMapping:uu,NeverCompare:rd,NeverDepth:Ha,NoBlending:ji,NoColorSpace:ms,NoToneMapping:Oi,NormalBlending:zr,NotEqualCompare:ju,NotEqualDepth:Fa,ObjectSpaceNormalMap:Su,OneFactor:Hu,OneMinusConstantAlphaFactor:Ru,OneMinusConstantColorFactor:Pu,OneMinusDstAlphaFactor:Du,OneMinusDstColorFactor:Uu,OneMinusSrcAlphaFactor:Nu,OneMinusSrcColorFactor:Fu,OrthographicCamera:nu,PCFShadowMap:Fl,PCFSoftShadowMap:cu,PMREMGenerator:Rc,PerspectiveCamera:Fr,Plane:Rl,PlaneGeometry:mi,RED_GREEN_RGTC2_Format:yc,RED_RGTC1_Format:xc,REVISION:vd,RGBADepthPacking:Eu,RGBAFormat:Ke,RGBAIntegerFormat:Yl,RGBA_ASTC_10x10_Format:dc,RGBA_ASTC_10x5_Format:cc,RGBA_ASTC_10x6_Format:hc,RGBA_ASTC_10x8_Format:uc,RGBA_ASTC_12x10_Format:fc,RGBA_ASTC_12x12_Format:pc,RGBA_ASTC_4x4_Format:ec,RGBA_ASTC_5x4_Format:nc,RGBA_ASTC_5x5_Format:ic,RGBA_ASTC_6x5_Format:sc,RGBA_ASTC_6x6_Format:rc,RGBA_ASTC_8x5_Format:ac,RGBA_ASTC_8x6_Format:oc,RGBA_ASTC_8x8_Format:lc,RGBA_BPTC_Format:mc,RGBA_ETC2_EAC_Format:tc,RGBA_PVRTC_2BPPV1_Format:Kl,RGBA_PVRTC_4BPPV1_Format:Jl,RGBA_S3TC_DXT1_Format:qa,RGBA_S3TC_DXT3_Format:Ya,RGBA_S3TC_DXT5_Format:Za,RGBFormat:dd,RGB_BPTC_SIGNED_Format:gc,RGB_BPTC_UNSIGNED_Format:_c,RGB_ETC1_Format:Ql,RGB_ETC2_Format:jl,RGB_PVRTC_2BPPV1_Format:$l,RGB_PVRTC_4BPPV1_Format:Zl,RGB_S3TC_DXT1_Format:Xa,RGFormat:pd,RGIntegerFormat:ql,RedFormat:fd,RedIntegerFormat:Xl,ReinhardToneMapping:mu,RepeatWrapping:Ku,ReverseSubtractEquation:wu,SIGNED_RED_GREEN_RGTC2_Format:Mc,SIGNED_RED_RGTC1_Format:vc,SRGBColorSpace:xd,SRGBTransfer:Pe,ShaderChunk:Me,ShaderLib:gi,ShaderMaterial:Xn,ShortType:hd,SrcAlphaFactor:ku,SrcAlphaSaturateFactor:zu,SrcColorFactor:Vu,SubtractEquation:Cu,SubtractiveBlending:Vl,TangentSpaceNormalMap:Mu,Texture:lu,Uint16BufferAttribute:ru,Uint32BufferAttribute:su,UniformsLib:Dt,UniformsUtils:yu,UnsignedByteType:ci,UnsignedInt101111Type:ld,UnsignedInt248Type:js,UnsignedInt5999Type:od,UnsignedIntType:Qs,UnsignedShort4444Type:Gl,UnsignedShort5551Type:Wl,UnsignedShortType:Gr,VSMShadowMap:Ci,Vector2:cn,Vector3:Be,Vector4:zn,WebGLCoordinateSystem:bc,WebGLCubeRenderTarget:eu,WebGLRenderTarget:fs,WebGLRenderer:wx,WebGLUtils:Zd,WebXRController:$a,ZeroFactor:Gu,createCanvasElement:_d})})(),RoundedBoxGeometry=(()=>{const{BoxGeometry:Da,Vector3:be}=THREE,cn=new be;function Ae(Be,hn,_n,ti,Xn,Re){const li=2*Math.PI*Xn/4,pi=Math.max(Re-2*Xn,0),qn=Math.PI/4;cn.copy(hn),cn[ti]=0,cn.normalize();const se=.5*li/(li+pi),Pe=1-cn.angleTo(Be)/qn;return Math.sign(cn[_n])===1?Pe*se:pi/(li+pi)+se+se*(1-Pe)}class Tn extends Da{constructor(hn=1,_n=1,ti=1,Xn=2,Re=.1){const li=Xn*2+1;if(Re=Math.min(hn/2,_n/2,ti/2,Re),super(1,1,1,li,li,li),this.type="RoundedBoxGeometry",this.parameters={width:hn,height:_n,depth:ti,segments:Xn,radius:Re},li===1)return;const pi=this.toNonIndexed();this.index=null,this.attributes.position=pi.attributes.position,this.attributes.normal=pi.attributes.normal,this.attributes.uv=pi.attributes.uv;const qn=new be,se=new be,Pe=new be(hn,_n,ti).divideScalar(2).subScalar(Re),mi=this.attributes.position.array,wi=this.attributes.normal.array,Bn=this.attributes.uv.array,Nr=mi.length/6,Je=new be,ci=.5/li;for(let xn=0,Ke=0;xn<mi.length;xn+=3,Ke+=2)switch(qn.fromArray(mi,xn),se.copy(qn),se.x-=Math.sign(se.x)*ci,se.y-=Math.sign(se.y)*ci,se.z-=Math.sign(se.z)*ci,se.normalize(),mi[xn+0]=Pe.x*Math.sign(qn.x)+se.x*Re,mi[xn+1]=Pe.y*Math.sign(qn.y)+se.y*Re,mi[xn+2]=Pe.z*Math.sign(qn.z)+se.z*Re,wi[xn+0]=se.x,wi[xn+1]=se.y,wi[xn+2]=se.z,Math.floor(xn/Nr)){case 0:Je.set(1,0,0),Bn[Ke+0]=Ae(Je,se,"z","y",Re,ti),Bn[Ke+1]=1-Ae(Je,se,"y","z",Re,_n);break;case 1:Je.set(-1,0,0),Bn[Ke+0]=1-Ae(Je,se,"z","y",Re,ti),Bn[Ke+1]=1-Ae(Je,se,"y","z",Re,_n);break;case 2:Je.set(0,1,0),Bn[Ke+0]=1-Ae(Je,se,"x","z",Re,hn),Bn[Ke+1]=Ae(Je,se,"z","x",Re,ti);break;case 3:Je.set(0,-1,0),Bn[Ke+0]=1-Ae(Je,se,"x","z",Re,hn),Bn[Ke+1]=1-Ae(Je,se,"z","x",Re,ti);break;case 4:Je.set(0,0,1),Bn[Ke+0]=1-Ae(Je,se,"x","y",Re,hn),Bn[Ke+1]=1-Ae(Je,se,"y","x",Re,_n);break;case 5:Je.set(0,0,-1),Bn[Ke+0]=Ae(Je,se,"x","y",Re,hn),Bn[Ke+1]=1-Ae(Je,se,"y","x",Re,_n);break}}static fromJSON(hn){return new Tn(hn.width,hn.height,hn.depth,hn.segments,hn.radius)}}return Tn})();
window.createAegisEnclosure=createAegisEnclosure;
})();
