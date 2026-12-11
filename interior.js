/* Adapted from AEGIS Technology's Inside the container section.
 * Exterior framing belongs to the scroll scene. The equipment meshes, routed
 * manifolds, cold plate sections and air handler come from the Technology viewer.
 */
window.createAegisInterior = function createAegisInterior(THREE, RoundedBoxGeometry) {
  'use strict';

  const createAirSystem = (() => {
    // Illustrative internal air handler. The blower discharges into the low supply
    // header. Three rack passages share that header and the overhead return header.

    const vector = (x,y,z) => new THREE.Vector3(x,y,z);
    const passages = [-1.68,-.31,1.07];
    const blowerX = 2.585;
    const supplyY = .477;
    const returnY = 2.357;
    const supplyZ = .75;
    const returnZ = -.22;
    const impellerY = .73;

    // A routed centreline with straight sections and tangent bends.
    function route(vertices, radius) {
      const points = vertices.map(p => vector(...p));
      const path = new THREE.CurvePath();
      let current = points[0];
      for (let i=1;i<points.length-1;i++) {
        const corner = points[i];
        const before = points[i-1].clone().sub(corner);
        const after = points[i+1].clone().sub(corner);
        const bend = Math.min(radius,before.length()*.44,after.length()*.44);
        const a = corner.clone().addScaledVector(before.normalize(),bend);
        const b = corner.clone().addScaledVector(after.normalize(),bend);
        path.add(new THREE.LineCurve3(current,a));
        path.add(new THREE.QuadraticBezierCurve3(a,corner,b));
        current=b;
      }
      path.add(new THREE.LineCurve3(current,points.at(-1)));
      return path;
    }

    const flowVertex = `
      varying vec2 airUV;
      void main(){
        airUV=uv;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`;
    const flowFragment = `
      varying vec2 airUV;
      uniform float clock, strength;
      uniform vec3 tint;
      void main(){
        // The broad velocity bands have a feathered transverse profile and soft,
        // travelling leading edges. No outlines, hard dashes, or luminous cores.
        float across=airUV.y;
        float s=airUV.x+across*across*.104-clock;
        float drift=.085*sin(s*3.0+across*.7);
        float profile=1.-smoothstep(.28,1.,abs(across+drift));
        float pulse=fract(s/1.17);
        float band=smoothstep(.07,.62,pulse)*(1.-smoothstep(.62,.92,pulse));
        float secondary=.5+.5*cos(5.3*s+2.5*across);
        float alpha=strength*profile*(.13+.67*band+.10*secondary);
        gl_FragColor=vec4(tint,alpha);
        #include <colorspace_fragment>
      }`;

    // UV.x measures actual distance along the duct so long and short branches
    // transport their bands at the same speed.
    function airSheet(path, section, phase, material) {
      const length=path.getLength(), count=Math.max(14,Math.ceil(length*32));
      const positions=[], uvs=[], indices=[];
      for(let j=0;j<=count;j++) {
        const u=j/count, at=path.getPointAt(u), tangent=path.getTangentAt(u);
        const spread=section(u,tangent);
        for(let k=0;k<=4;k++) {
          const s=(k-2)/2;
          const point=at.clone().addScaledVector(spread,s);
          positions.push(point.x,point.y,point.z);
          uvs.push(length*u+phase,s);
          if(j<count && k<4) {
            const v=j*5+k;
            indices.push(v,v+5,v+1,v+1,v+5,v+6);
          }
        }
      }
      const geometry=new THREE.BufferGeometry();
      geometry.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
      geometry.setAttribute('uv',new THREE.Float32BufferAttribute(uvs,2));
      geometry.setIndex(indices);
      const sheet=new THREE.Mesh(geometry,material);
      sheet.renderOrder=6;
      return sheet;
    }

    function createAirSystem(){
      const group = new THREE.Group();
      group.name='Internal recirculating air handler';
      const steel=(color,metalness,roughness)=>new THREE.MeshStandardMaterial({color,metalness,roughness});
      const zinc=steel(0x909b9f,.76,.39), folded=steel(0x6f8086,.72,.43);
      const inside=steel(0x57676b,.52,.50), dark=steel(0x354347,.44,.54);
      const wheelMetal=steel(0x8c9b9c,.76,.33), trim=steel(0xa9b2b4,.83,.31);
      const skins=[];
      const geometryCache=new Map();
      function mesh(name,geometry,material,x,y,z,parent=group) {
        const part=new THREE.Mesh(geometry,material);
        part.name=name;
        part.position.set(x,y,z);
        part.castShadow=true;
        part.receiveShadow=true;
        parent.add(part);
        return part;
      }
      function sheet(name,x,y,z,w,h,d,material=folded){
        const key=[w,h,d].join(',');
        if(!geometryCache.has(key))geometryCache.set(key,new THREE.BoxGeometry(w,h,d));
        return mesh(name,geometryCache.get(key),material,x,y,z);
      }
      function skin(part){
        // Only the cut face dissolves. Fixed lips, mounting flanges, and the
        // remaining duct walls stay opaque to preserve the physical boundaries.
        part.material=part.material.clone();
        part.material.transparent=true;
        skins.push(part);
        return part;
      }
      function run(name,start,end,y,z,height,depth,mat) {
        return sheet(name,(start+end)/2,y,z,end-start,height,depth,mat);
      }
      function piercedRun(name,start,end,y,z,height,depth){
        let left=start;
        for (const x of passages){
          run(name,left,x-.113,y,z,height,depth,folded);
          left=x+.113;
        }
        run(name,left,end,y,z,height,depth,folded);
      }
      const start=-1.83, discharge=blowerX-.278;
      // Folded lower duct: real openings in its rear wall lead to short diffuser
      // shoes that end just inside each unobstructed inter-rack passage.
      run('Supply pan',start,discharge,.374,supplyZ,.018,.254,zinc);
      piercedRun('Slotted supply header rear web',start,discharge,supplyY,.625,.211,.014);
      skin(run('Supply header service cover',start,discharge,supplyY,.868,.206,.014,zinc));
      skin(run('Supply header top cover',start,discharge,.579,supplyZ,.017,.254,zinc));
      run('Supply upper folded edge',start,discharge,.579,.873,.018,.020,trim);
      run('Supply lower folded edge',start,discharge,.374,.873,.018,.020,folded);
      sheet('Supply header end cap',start,supplyY,supplyZ,.022,.218,.258);
      sheet('Supply probe mounting pad',-1.48,.493,.877,.184,.102,.012,folded);
      for (const x of passages) {
        sheet('Distribution shoe',x,.375,.478,.225,.016,.289,inside);
        for(const side of [-1,1]) sheet('Distribution shoe folded cheek',x+side*.115,.456,.478,.012,.173,.289,folded);
      }
      // Top collector: extraction slots in the underside align with the same
      // passages. The upper manifold ends directly above the return downcomer.
      const headerEnd=blowerX+.171;
      run('Return back sheet',start,headerEnd,returnY,-.388,.207,.016,folded);
      piercedRun('Return collector slotted underside',start,blowerX-.171,2.254,returnZ,.016,.341);
      skin(run('Upper return fascia',start,headerEnd,returnY,-.058,.206,.015,zinc));
      skin(run('Upper return service lid',start,headerEnd,2.46,returnZ,.017,.347,zinc));
      run('Upper lid folded edge',start,headerEnd,2.46,-.052,.018,.018,trim);
      run('Upper collector lower edge',start,headerEnd,2.255,-.052,.018,.018,folded);
      sheet('Return end cap left',start,returnY,returnZ,.018,.213,.35);
      sheet('Return end cap right',headerEnd,returnY,returnZ,.018,.213,.35);
      sheet('Return probe mounting pad',2.61,2.36,-.051,.189,.107,.014,folded);
      // The riser and its boot turn the collected air forward into the central
      // inlet eye on the rear side of the centrifugal impeller.
      const floor=.565;
      const riserMid=(2.253+floor)/2, riserHeight=2.253-floor;
      sheet('Return downcomer back',blowerX,riserMid,-.388,.35,riserHeight,.016);
      for(const side of [-1,1]) {
        skin(sheet('Return riser folded side',blowerX+side*.170,riserMid,returnZ,.016,riserHeight,.343,zinc));
        sheet('Fan inlet boot cheek',blowerX+side*.170,impellerY,.282,.016,.328,.651,folded);
      }
      skin(sheet('Return riser access face',blowerX,(2.254+.893)/2,-.058,.337,2.254-.893,.014,zinc));
      skin(sheet('Inlet boot lid',blowerX,.893,.282,.352,.016,.654,zinc));
      sheet('Inlet boot pan',blowerX,floor,.109,.352,.016,.994,folded);

      const eyeRadius=.129, back=.621, front=.874;
      function circularHole(shape,radius){
        const hole=new THREE.Path();
        hole.absarc(0,0,radius,0,Math.PI*2,true);
        shape.holes.push(hole);
      }
      function plate(shape,depth){
        return new THREE.ExtrudeGeometry(shape,{depth,curveSegments:28,bevelEnabled:false});
      }
      const bootEnd=new THREE.Shape();
      bootEnd.moveTo(-.177,-.167);bootEnd.lineTo(.177,-.167);
      bootEnd.lineTo(.177,.167);bootEnd.lineTo(-.177,.167);bootEnd.closePath();
      circularHole(bootEnd,eyeRadius);
      mesh('Punched axial inlet transition',plate(bootEnd,.018),folded,blowerX,impellerY,back-.018);
      // Tapered scroll joins the straight take-off at the cutwater. The rear
      // circular inlet is formed in the casing, at the end of the return boot.
      const outline=[[-.278,-.355],[0,-.355]];
      const turns=43;
      for(let i=1;i<=turns;i++){
        const t=i/turns, angle=-Math.PI/2+t*(2*Math.PI-.34), radius=.355-.154*t;
        outline.push([Math.cos(angle)*radius,Math.sin(angle)*radius]);
      }
      outline.push([-.278,-.151]);
      function scrollPlate(hole){
        const s=new THREE.Shape(outline.map(([x,y])=>new THREE.Vector2(x,y)));
        s.closePath();
        if(hole)circularHole(s,hole);
        return s;
      }
      mesh('Blower scroll rear cheek with axial eye',plate(scrollPlate(eyeRadius),.014),dark,blowerX,impellerY,back);
      const sideVerts=[], sideIndices=[];
      for(const [x,y] of outline) sideVerts.push(x,y,0,x,y,front-back);
      // Omit the closing wall across the take-off so air can exit the scroll.
      for(let i=0;i<outline.length-1;i++){
        const n=2*i;
        sideIndices.push(n,n+2,n+1,n+2,n+3,n+1);
      }
      const sides=new THREE.BufferGeometry();
      sides.setAttribute('position',new THREE.Float32BufferAttribute(sideVerts,3));
      sides.setIndex(sideIndices);sides.computeVertexNormals();
      const scrollFinish=steel(0x4a595c,.65,.41);scrollFinish.side=THREE.DoubleSide;
      mesh('Formed centrifugal scroll casing',sides,scrollFinish,blowerX,impellerY,back);
      skin(mesh('Blower inspection cover',plate(scrollPlate(0),.014),dark,blowerX,impellerY,front));
      // Restrained stamped boss: the inspection side is closed in Overview.
      function circular(name,radius,depth,x,y,z,mat,parent=group){
        const part=mesh(name,new THREE.CylinderGeometry(radius,radius,depth,40),mat,x,y,z,parent);
        part.rotation.x=Math.PI/2;
        return part;
      }
      skin(circular('Pressed external bearing boss',.081,.024,blowerX,impellerY,front+.019,folded));
      function ring(name,radius,gauge,x,y,z,mat){
        return mesh(name,new THREE.TorusGeometry(radius,gauge,8,48),mat,x,y,z);
      }
      ring('Inlet eye rolled lip',eyeRadius,.012,blowerX,impellerY,back,trim);
      const rotor=new THREE.Group();
      rotor.name='Single housed centrifugal impeller';
      rotor.position.set(blowerX,impellerY,back+.025);group.add(rotor);
      // A centrifugal wheel has backward-curved vanes between shrouds, not an
      // exposed propeller. Only the cutaway shows the turning wheel.
      const blades=new THREE.Shape();
      blades.moveTo(.062,-.005);
      blades.quadraticCurveTo(.115,-.012,.168,-.077);
      blades.lineTo(.175,-.072);
      blades.quadraticCurveTo(.127,-.006,.063,.004);
      blades.closePath();
      const bladeGeometry=plate(blades,.125);
      for(let i=0;i<10;i++){
        const vane=mesh('Backward curved vane',bladeGeometry,wheelMetal,0,0,.020,rotor);
        vane.scale.y=-1;
        vane.rotation.z=i*Math.PI/5;
      }
      const shroud=new THREE.Shape();
      shroud.absarc(0,0,.188,0,2*Math.PI,false);circularHole(shroud,eyeRadius-.007);
      mesh('Impeller inlet shroud',plate(shroud,.012),wheelMetal,0,0,.006,rotor);
      circular('Impeller backplate',.189,.014,0,0,.153,inside,rotor);
      circular('Impeller shaft cap',.037,.018,0,0,.166,trim,rotor);
      // The fixed central backplate and service-side cover are sectioned in
      // Airflow, revealing the vanes without misidentifying this as an axial fan.
      skin(rotor.getObjectByName('Impeller backplate'));
      for(const x of [2.45,2.74])sheet('Blower mounting foot',x,.368,.738,.117,.030,.218,dark);
      for (const x of [discharge-.017,discharge+.008]) {
        sheet('Outlet flange top',x,.585,supplyZ,.012,.019,.266,trim);
        sheet('Outlet flange bottom',x,.375,supplyZ,.012,.019,.266,folded);
        sheet('Outlet flange face',x,supplyY,.874,.012,.215,.014,trim);
      }

      // Common trunks are drawn once. At each port a separate ribbon departs,
      // spreads along the actual inter-rack gap and enters the shared upper header.
      function field(color) {
        return new THREE.ShaderMaterial({
          transparent:true,depthWrite:false,side:THREE.DoubleSide,forceSinglePass:true,toneMapped:false,
          uniforms:{clock:{value:0},strength:{value:0},tint:{value:new THREE.Color(color)}},
          vertexShader:flowVertex,fragmentShader:flowFragment
        });
      }
      const supplyField=field(0x459e99),returnField=field(0x579b97);
      const streams=new THREE.Group();streams.name='Air distribution velocity ribbons';
      group.add(streams);
      function stream(name,path,width,phase,mat){
        const surface=airSheet(path,width,phase,mat);
        surface.name=name;streams.add(surface);
        return path.getLength();
      }
      const supplyLength=stream('Supply flow from scroll outlet to outlets',
        route([[discharge,supplyY,supplyZ],[passages[0],supplyY,supplyZ]],0),
        ()=>vector(0,.080,.058),0,supplyField);
      let longest=0;
      for (const x of passages) {
        const path=route([[x,supplyY,supplyZ],[x,supplyY,-.13],[x,.86,-.13],
          [x,1.71,-.23],[x,returnY,returnZ]],.155);
        const distance=stream('Ascending supply sheet in rack clearance',path,(u,t)=>{
          const spread=Math.abs(t.y);
          return vector(.090+.013*spread,0,-.11*spread);
        },discharge-x,supplyField);
        if(x===passages[0])longest=distance;
      }
      const overhead=route([[passages[0],returnY,returnZ],[blowerX,returnY,returnZ],
        [blowerX,impellerY,returnZ],[blowerX,impellerY,back+.06]],.125);
      const overheadLength=stream('Shared upper collection and blower return',overhead,(u,t)=>{
        // A screen-readable section also fits inside the duct through both turns.
        return vector(-t.y*.105+Math.abs(t.z)*.092,t.x*.071,.050*Math.abs(t.x));
      },supplyLength+longest,returnField);
      const throughWheel=route([[blowerX,impellerY,back+.06],[blowerX,impellerY,supplyZ],
        [blowerX+.095,impellerY-.078,supplyZ],[blowerX+.104,impellerY-.18,supplyZ],
        [blowerX+.04,supplyY+.024,supplyZ],[blowerX-.035,supplyY,supplyZ],[discharge,supplyY,supplyZ]],.048);
      stream('Air turns radially into tangential discharge',throughWheel,(u,t)=>vector(
        -t.y*.050+Math.abs(t.z)*.052,t.x*.052,.030*Math.abs(t.x)),
        supplyLength+longest+overheadLength,returnField);

      let clock=0, lastFade=-1;
      function update({airflow=0,dt=0}){
        const cutaway=THREE.MathUtils.smoothstep(airflow,.04,.90);
        if(Math.abs(cutaway-lastFade)>.002 || ((cutaway===0 || cutaway===1) && cutaway!==lastFade)){
          for(const face of skins){
            face.material.opacity=1-.93*cutaway;
            face.material.depthWrite=cutaway<.05;
            face.castShadow=cutaway<.25;
            face.renderOrder=cutaway>0?2:0;
          }
          lastFade=cutaway;
        }
        const strength=.90*airflow;
        streams.visible=strength>.015;
        if(streams.visible){
          const step=Math.max(0,Math.min(dt,.1));
          clock+=step*.60;
          rotor.rotation.z-=step*3.0*airflow;
          for(const mat of [supplyField,returnField]){
            mat.uniforms.clock.value=clock;
            mat.uniforms.strength.value=strength;
          }
        }
      }
      update({});
      return {group,update};
    }
    return createAirSystem;
  })();

  const {createAirflowAssembly, createAirflowStreams} = (() => {
    // Sectioned internal ventilation hardware. All coordinates describe the explanatory model.

    const AIR_PATH = Object.freeze({
      passages: Object.freeze([-1.68, -.31, 1.07]),
      blowerX: 2.61, blowerY: .742, inletZ: .56, dischargeX: 2.29,
      supplyY: .479, supplyZ: .76, returnY: 2.365, returnZ: .02,
      topBend: .19, bottomBend: .175
    });

    function createAirflowAssembly() {
      const assembly = new THREE.Group();
      assembly.name = 'Sectioned internal recirculation assembly';
      const A = AIR_PATH;
      const steel = (color, metalness, roughness) =>
        new THREE.MeshStandardMaterial({color, metalness, roughness, side: THREE.DoubleSide});
      const sheet = steel(0x87969a, .69, .46);
      const edge = steel(0xa7b1b2, .78, .41);
      const inside = steel(0x617379, .52, .53);
      const painted = steel(0x647378, .34, .52);
      const gasket = steel(0x323f43, .12, .71);
      // A cut face has an extremely faint tint. The folded borders, inside wall,
      // flange joints and the complete blower body stay solid.
      const section = new THREE.MeshStandardMaterial({
        color: 0x9eafb0, metalness: .12, roughness: .56, transparent: true,
        opacity: .095, depthWrite: false, side: THREE.DoubleSide, forceSinglePass:true
      });
      const unitBox = new THREE.BoxGeometry(1,1,1);
      const vector = (x,y,z) => new THREE.Vector3(x,y,z);
      function part(name, geometry, material, position = [0,0,0]) {
        const obj = new THREE.Mesh(geometry, material);
        obj.name = name;
        obj.position.set(...position);
        obj.castShadow = material !== section;
        obj.receiveShadow = material !== section;
        if (material === section) obj.renderOrder = 2;
        assembly.add(obj);
        return obj;
      }
      function box(name, pos, dimensions, material = sheet) {
        const obj = part(name, unitBox, material, pos);
        obj.scale.set(...dimensions);
        return obj;
      }
      function straight(name,x0,x1,y,z,height,depth,material=sheet) {
        return box(name,[(x0+x1)/2,y,z],[x1-x0,height,depth],material);
      }
      function apertureSide(name,x0,x1,y,z,height,depth,halfWidth) {
        let x = x0;
        for (const opening of A.passages) {
          straight(name,x,opening-halfWidth,y,z,height,depth);
          x = opening + halfWidth;
        }
        straight(name,x,x1,y,z,height,depth);
      }
      function xsleeve(name,x,y,z,h,d) {
        // Return flanges face one another around a genuine open through-passage.
        const lip=.017, width=.022;
        for (const sign of [-1,1]) {
          box(name,[x,y+sign*(h+lip)/2,z],[width,lip,d+2*lip],edge);
          box(name,[x,y,z+sign*(d+lip)/2],[width,h,lip],edge);
        }
      }
      const left = -1.826, right = A.dischargeX-.046;
      const sy = A.supplyY, sz = A.supplyZ;
      const halfHeight=.097, halfDepth=.139, gauge=.012;
      straight('Supply duct bottom',left,right,sy-halfHeight,sz,gauge,halfDepth*2,inside);
      apertureSide('Supply duct rear web between outlets',left,right,sy,sz-halfDepth,
        halfHeight*2,gauge,.114);
      straight('Supply service-side section',left,right,sy,sz+halfDepth,halfHeight*2,gauge,section);
      straight('Supply duct top section',left,right,sy+halfHeight,sz,gauge,halfDepth*2,section);
      for (const sign of [-1,1]) {
        straight('Supply folded section edge',left,right,sy+sign*(halfHeight-.011),sz+halfDepth,.026,.018,edge);
      }
      straight('Supply lid rear hem',left,right,sy+halfHeight,sz-halfDepth,.015,.023,edge);
      box('Supply closed end',[left,sy,sz],[gauge,.205,.29]);
      xsleeve('Lower blower discharge flange',right,sy,sz,.198,.280);
      box('Supply probe support',[-1.48,.495,.891],[.15,.073,.013],painted);

      // Three port throats point toward the service-side base of rack clearances.
      // The back of each throat is open. The air turns upward in free rack space.
      for (const x of A.passages) {
        const outletZ=.265, joinZ=sz-halfDepth;
        const z=(outletZ+joinZ)/2, depth=joinZ-outletZ;
        box('Outlet shoe floor',[x,sy-.077,z],[.225,.009,depth],inside);
        box('Outlet shoe inspection section',[x,.530,z],[.225,.008,depth],section);
        box('Outlet top throat return',[x,.553,joinZ],[.226,.046,gauge]);
        box('Outlet bottom throat return',[x,.390,joinZ],[.226,.025,gauge]);
        for (const sign of [-1,1]) {
          box('Distribution throat cheek',[x+sign*.112,.467,z],[.010,.126,depth]);
          box('Distribution throat turned edge',[x+sign*.108,.530,z],[.017,.009,depth],edge);
        }
      }

      const ry = A.returnY, rz = A.returnZ, bx=A.blowerX, by=A.blowerY;
      const hx=.103, hz=.139; // rectangular return header height/2 and depth/2
      const bendX = bx-A.topBend, bendY = ry-A.topBend;
      straight('Collector rear wall',left,bendX,ry,rz-hz,hx*2,gauge,inside);
      apertureSide('Collector bottom with intake slots',left,bendX,ry-hx,rz,gauge,hz*2,.113);
      straight('Collector fascia section',left,bendX,ry,rz+hz,2*hx,gauge,section);
      straight('Collector top section',left,bendX,ry+hx,rz,gauge,2*hz,section);
      for (const sign of [-1,1]) {
        straight('Collector cut edge',left,bendX,ry+sign*(hx-.01),rz+hz,.026,gauge,edge);
      }
      straight('Collector rear folded edge',left,bendX,ry+hx,rz-hz,.021,.023,edge);
      box('Collector closed end',[left,ry,rz],[gauge,hx*2,hz*2]);
      // Intake rims outline the three open collector slots. There is no solid
      // plate spanning a rack outlet, including where a seam crosses the header.
      for (const x of A.passages) {
        for (const s of [-1,1]) {
          box('Return inlet slot lip',[x+s*.117,ry-hx-.007,rz],[.014,.018,.288],edge);
          box('Return inlet slot lip',[x,ry-hx-.007,rz+s*.138],[.222,.018,.012],edge);
        }
      }

      function strip(name, pairs, material) {
        const vertices=[], indices=[];
        pairs.forEach(([a,b],i)=>{
          vertices.push(...a.toArray(),...b.toArray());
          if(i)indices.push(2*i-2,2*i-1,2*i,2*i-1,2*i+1,2*i);
        });
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute('position',new THREE.Float32BufferAttribute(vertices,3));
        geometry.setIndex(indices); geometry.computeVertexNormals();
        return part(name,geometry,material);
      }
      // Cross section is continuous all the way through each radiused turn.
      // Narrow fixed lips border the sectioned face through the same bends.
      function sweptDuct(name,frames,width,depth,styles) {
        const point=(frame,u,v) => frame.center.clone()
          .addScaledVector(frame.a,u*width).addScaledVector(frame.b,v*depth);
        const face=(label,p,q,material) => strip(name+' '+label,
          frames.map(f=>[point(f,...p),point(f,...q)]),material);
        face('first side',[-1,-1],[-1,1],styles[0]);
        face('second side',[1,1],[1,-1],styles[1]);
        face('rear wall',[1,-1],[-1,-1],styles[2]);
        face('front inspection section',[-1,1],[1,1],styles[3]);
        if(styles[3]===section) {
          face('front lip',[-1,1.007],[-.82,1.007],edge);
          face('front lip',[.82,1.007],[1,1.007],edge);
        }
        if(styles[1]===section) face('outer flange',[1.007,.83],[1.007,1],edge);
      }
      const rectangularFrame=(center,a,b)=>({center,a,b});
      const upper=[];
      for(let i=0;i<=18;i++){
        const t=(1-i/18)*Math.PI/2, cos=Math.cos(t), sin=Math.sin(t);
        upper.push(rectangularFrame(vector(bendX+A.topBend*cos,bendY+A.topBend*sin,rz),
          vector(cos,sin,0),vector(0,0,1)));
      }
      sweptDuct('Collector turning elbow',upper,hx,hz,[inside,section,sheet,section]);
      const elbowY = by+A.bottomBend;
      sweptDuct('Enclosed side return', [bendY,elbowY].map(y=>
        rectangularFrame(vector(bx,y,rz),vector(1,0,0),vector(0,0,1))),
        hx,hz,[inside,sheet,inside,section]);
      const lower=[];
      for(let i=0;i<=20;i++){
        const t=i/20*Math.PI/2,cos=Math.cos(t),sin=Math.sin(t);
        lower.push(rectangularFrame(vector(bx,elbowY-A.bottomBend*sin,rz+A.bottomBend*(1-cos)),
          vector(1,0,0),vector(0,sin,cos)));
      }
      sweptDuct('Return to blower inlet elbow',lower,hx,hz,[inside,sheet,inside,section]);
      const throatZ=.425, spigotZ=A.inletZ-.03, radius=.111;
      sweptDuct('Return inlet boot',[rz+A.bottomBend,throatZ].map(z=>
        rectangularFrame(vector(bx,by,z),vector(1,0,0),vector(0,1,0))),
        hx,hz,[inside,sheet,inside,section]);
      const transition=[];
      for(let i=0;i<=64;i++) {
        const angle=i*Math.PI/32, x=Math.cos(angle), y=Math.sin(angle);
        const edgeScale=1/Math.max(Math.abs(x),Math.abs(y));
        transition.push([vector(bx+hx*x*edgeScale,by+hz*y*edgeScale,throatZ),
          vector(bx+radius*x,by+radius*y,spigotZ)]);
      }
      strip('Rectangular boot to round inlet transition',transition,sheet);

      function bandZ(name,z,r0,r1,material) {
        const s=new THREE.Shape();
        s.absarc(0,0,r1,0,2*Math.PI,false);
        const hole=new THREE.Path(); hole.absarc(0,0,r0,0,2*Math.PI,true);s.holes.push(hole);
        part(name,new THREE.ExtrudeGeometry(s,{depth:.016,curveSegments:24,bevelEnabled:false}),material,[bx,by,z]);
      }
      const rearZ=.61, frontZ=.905;
      const inlet=new THREE.CylinderGeometry(radius,radius,rearZ-spigotZ,48,1,true);
      const spigot=part('Blower axial inlet neck',inlet,sheet,[bx,by,(rearZ+spigotZ)/2]);
      spigot.rotation.x=Math.PI/2;
      bandZ('Inlet casing flange',rearZ-.015,.110,.145,edge);
      bandZ('Flexible inlet joint',A.inletZ-.008,.110,.122,gasket);

      // The cabinet encloses a centrifugal scroll: axial suction on its rear,
      // tangential rectangular take-off at lower left. Neither service face opens.
      const volute = new THREE.Path();
      volute.moveTo(-.32,-.360);volute.lineTo(.051,-.360);
      volute.bezierCurveTo(.178,-.360,.260,-.279,.260,-.165);
      volute.lineTo(.260,.078);
      volute.bezierCurveTo(.260,.199,.168,.282,.050,.282);
      volute.lineTo(-.045,.282);
      volute.bezierCurveTo(-.166,.282,-.239,.201,-.239,.096);
      volute.lineTo(-.239,-.072);
      volute.quadraticCurveTo(-.239,-.134,-.184,-.169);
      volute.lineTo(-.32,-.169);
      const housingProfile = volute.getPoints(12).map(p=>[p.x,p.y]);
      function cheek(name,z,thickness,material,axialHole) {
        const shape=new THREE.Shape(housingProfile.map(([x,y])=>new THREE.Vector2(x,y)));
        shape.closePath();
        if(axialHole){
          const eye=new THREE.Path();eye.absarc(0,0,radius,0,2*Math.PI,true);
          shape.holes.push(eye);
        }
        part(name,new THREE.ExtrudeGeometry(shape,{depth:thickness,curveSegments:24,bevelEnabled:false}),material,[bx,by,z]);
      }
      const casingPairs=housingProfile.map(([x,y])=>[
        vector(bx+x,by+y,rearZ),vector(bx+x,by+y,frontZ)
      ]);
      // Do not close the final segment of the profile: this opening is the
      // tangential discharge interface, matched to the supply trunk on x=2.29.
      strip('Enclosed blower formed shell',casingPairs,painted);
      cheek('Blower inlet casting',rearZ,.013,painted,true);
      cheek('Removable blower service face',frontZ,.016,painted,false);
      const seamPairs=housingProfile.map(([x,y])=>[
        vector(bx+x*1.003,by+y*1.003,frontZ-.012),
        vector(bx+x*1.003,by+y*1.003,frontZ+.004)
      ]);
      strip('Bolted face gasket seam',seamPairs,gasket);
      // Shallow pressed service hatch with a discreet latch. The viewer sees
      // an enclosure and its duct connections rather than an exposed impeller.
      const door=new THREE.Shape();
      door.moveTo(-.16,-.12);door.lineTo(.139,-.12);door.lineTo(.177,-.082);
      door.lineTo(.177,.141);door.lineTo(.125,.186);door.lineTo(-.106,.186);
      door.lineTo(-.16,.133);door.closePath();
      part('Pressed blower access hatch',new THREE.ExtrudeGeometry(door,{
        depth:.011, bevelEnabled:true,bevelThickness:.003,bevelSize:.003,bevelSegments:1
      }),sheet,[bx,by,frontZ+.018]);
      box('Access latch recess',[bx+.127,by+.030,frontZ+.035],[.019,.058,.003],gasket);
      const fastener=new THREE.CylinderGeometry(.012,.012,.009,6);
      for(const [x,y] of [[-.138,.121],[.145,-.088]]) {
        const head=part('Captive service fastener',fastener,edge,[bx+x,by+y,frontZ+.035]);
        head.rotation.x=Math.PI/2;
      }
      // The round axial inlet is narrower than the discharge throat. The short
      // adapter changes front/rear width to the supply plenum's clear aperture.
      const gaugeEnd=.010;
      const endLeft=right;
      const startFront=sz+halfDepth, startBack=sz-halfDepth;
      for(const [name,first,last,material] of [
        ['rear',startBack,rearZ,sheet], ['front',startFront,frontZ,section]
      ]) {
        strip('Discharge coupling '+name,[
          [vector(endLeft,sy-halfHeight,first),vector(endLeft,sy+halfHeight,first)],
          [vector(A.dischargeX,by-.36,last),vector(A.dischargeX,by-.169,last)]
        ],material);
      }
      for(const [name,liftA,liftB,material] of [
        ['floor',sy-halfHeight,by-.36,inside], ['lid',sy+halfHeight,by-.169,section]
      ]) {
        strip('Discharge coupling '+name,[
          [vector(endLeft,liftA,startBack),vector(endLeft,liftA,startFront)],
          [vector(A.dischargeX,liftB,rearZ),vector(A.dischargeX,liftB,frontZ)]
        ],material);
      }
      xsleeve('Discharge casing lip',A.dischargeX+gaugeEnd,sy,sz,.198,.291);
      for(const x of [bx-.151,bx+.153]){
        box('Blower mounting foot',[x,.37,sz],[.093,.036,.25],painted);
      }
      return assembly;
    }

    // Stream traces for the Airflow cutaway. Positions share the actual supply
    // ports, collector openings and return bends with the sheet-metal assembly.

    const point = (x, y, z) => new THREE.Vector3(x, y, z);
    const quarter = 4 * (Math.SQRT2 - 1) / 3;
    const fullWidth = .035;

    // Keep the bends tangent to the approaching and departing straight runs.
    function roundedRoute(vertices, radii) {
      const path = new THREE.CurvePath();
      let start = vertices[0];
      for (let i = 1; i < vertices.length - 1; i++) {
        const corner = vertices[i];
        const incoming = vertices[i-1].clone().sub(corner);
        const outgoing = vertices[i+1].clone().sub(corner);
        const radius = Math.min(radii[i-1], incoming.length()*.46, outgoing.length()*.46);
        const before = corner.clone().addScaledVector(incoming.normalize(), radius);
        const after = corner.clone().addScaledVector(outgoing.normalize(), radius);
        path.add(new THREE.LineCurve3(start, before));
        path.add(new THREE.QuadraticBezierCurve3(before, corner, after));
        start = after;
      }
      path.add(new THREE.LineCurve3(start, vertices.at(-1)));
      return path;
    }

    function pathThroughPassage(passage, strand) {
      const p = AIR_PATH;
      const x = p.passages[passage];
      const index = 2*passage + strand;
      // Lanes peel out of the lower header in pairs. Small transverse spacing
      // keeps each trace in its own continuous routed lane, including at junctions.
      const heightOffset = (index-2.5)*.0155;
      const depthOffset = (strand-.5)*.070 + (passage-1)*.012;
      const side = strand === 0 ? -.049 : .049;
      const exitX = x+side*.72;
      const gapX = x+side;
      // The supply shoes taper vertically. Compress the bundle at discharge so
      // even a view-facing ribbon remains clear of each shoe's upper sheet.
      const sy = p.supplyY+(index-2.5)*.010;
      const sz = p.supplyZ+depthOffset;
      const ry = p.returnY+heightOffset;
      // A shallow offset leaves room for the return-air probe on the rear edge.
      const returnDepth = depthOffset+.014;
      const rz = p.returnZ+returnDepth;
      const upperX = p.blowerX-p.topBend;
      const upperY = p.returnY-p.topBend;
      const lowerY = p.blowerY+p.bottomBend;
      const lowerZ = p.returnZ+p.bottomBend;
      const downX = p.blowerX+heightOffset;

      const path = roundedRoute([
        point(p.dischargeX+.004,sy,sz),
        point(exitX,sy,sz),
        point(exitX,sy,-.11+depthOffset),
        point(gapX,1.05,-.105+depthOffset),
        point(gapX,1.72,-.025+depthOffset),
        point(exitX,ry,rz),
        point(upperX,ry,rz)
      ], [.085,.105,.20,.18,.068]);
      const returnStart = path.getLength() - (upperX-exitX);

      // Concentric 90-degree bends keep every trace within the same cross
      // section as the upper elbow, descending column and round inlet adapter.
      const topRadius = p.topBend+heightOffset;
      const bottomRadius = p.bottomBend-returnDepth;
      const topStart = point(upperX,ry,rz);
      const topEnd = point(downX,upperY,rz);
      path.add(new THREE.CubicBezierCurve3(
        topStart,point(upperX+quarter*topRadius,ry,rz),
        point(downX,upperY+quarter*topRadius,rz),topEnd
      ));
      const bottomStart = point(downX,lowerY,rz);
      path.add(new THREE.LineCurve3(topEnd,bottomStart));
      const bottomEnd = point(downX,lowerY-bottomRadius,lowerZ);
      path.add(new THREE.CubicBezierCurve3(
        bottomStart,point(downX,lowerY-quarter*bottomRadius,rz),
        point(downX,bottomEnd.y,lowerZ-quarter*bottomRadius),bottomEnd
      ));
      path.add(new THREE.LineCurve3(bottomEnd,point(downX,bottomEnd.y,p.inletZ+.004)));
      return {path, returnStart};
    }

    // Expanding an unlit ribbon in view space keeps the thread readable edge-on
    // without creating tube silhouettes. All depth tests remain enabled.
    const vertexShader = `
      attribute vec3 direction;
      attribute float side, distanceOnRoute, returnBlend, stagger;
      varying float across, along, returning;
      void main() {
        vec4 center = modelViewMatrix * vec4(position,1.);
        vec3 tangent = mat3(modelViewMatrix) * direction;
        vec3 normal = cross(tangent,normalize(-center.xyz));
        normal /= max(length(normal),.15);
        center.xyz += normal * side * ${fullWidth/2};
        gl_Position = projectionMatrix * center;
        across = side;
        along = distanceOnRoute + stagger;
        returning = returnBlend;
      }
    `;

    const fragmentShader = `
      uniform float clock, opacity;
      uniform vec3 feedTint, returnTint, highlight;
      varying float along, across, returning;
      void main() {
        // A short travelling dash with a broad leading shoulder that tapers to
        // a pointed nose. Its direction is readable when animation is paused.
        float positionInPulse = mod(along-clock, .91);
        float edge = abs(across);
        float shoulder = smoothstep(.21,.285,positionInPulse);
        float tip = 1.-smoothstep(.285,.37,positionInPulse);
        float width = .45 + shoulder * .50;
        width *= tip;
        float fade = max(fwidth(across)*.80,.07);
        float trace = 1.-smoothstep(.18,.34+fade,edge);
        float pulse = smoothstep(.025,.18,positionInPulse) *
          (1.-smoothstep(width-fade,width+fade,edge)) *
          (1.-smoothstep(.355,.37,positionInPulse));
        vec3 tint = mix(feedTint,returnTint,returning);
        vec3 ink = mix(tint,highlight,.34*pulse);
        float alpha = opacity * (.53*trace + (.98-.53*trace)*pulse);
        gl_FragColor = vec4(ink,alpha);
        #include <colorspace_fragment>
      }
    `;

    function createAirflowStreams() {
      const group = new THREE.Group();
      group.name = 'Distributed internal airflow';
      const vertices=[], directions=[], sides=[], distances=[], returns=[], offsets=[], indices=[];
      for (let passage=0; passage<AIR_PATH.passages.length; passage++) {
        for (let strand=0; strand<2; strand++) {
          const {path,returnStart} = pathThroughPassage(passage,strand);
          const length=path.getLength();
          const steps=Math.ceil(length/.021);
          const start=vertices.length/3;
          const stagger=.17*strand+.11*passage;
          for (let i=0; i<=steps; i++) {
            // CurvePath.getPoint already uses distance across the child curves.
            const pos=path.getPoint(i/steps);
            const before=path.getPoint(Math.max(i-.1,0)/steps);
            const after=path.getPoint(Math.min(i+.1,steps)/steps);
            const tangent=after.sub(before).normalize();
            for(const sign of [-1,1]) {
              vertices.push(pos.x,pos.y,pos.z);
              directions.push(tangent.x,tangent.y,tangent.z);
              sides.push(sign);
              distances.push(length*i/steps);
              returns.push(THREE.MathUtils.smoothstep(length*i/steps,returnStart-.22,returnStart));
              offsets.push(stagger);
            }
            if(i < steps) {
              const a=start+i*2;
              indices.push(a,a+2,a+1,a+1,a+2,a+3);
            }
          }
        }
      }
      const geometry = new THREE.BufferGeometry();
      for (const [name,values,size] of [
        ['position',vertices,3],['direction',directions,3],['side',sides,1],
        ['distanceOnRoute',distances,1],['returnBlend',returns,1],['stagger',offsets,1]
      ]) geometry.setAttribute(name,new THREE.Float32BufferAttribute(values,size));
      geometry.setIndex(indices);
      const uniforms = {
        clock:{value:0},opacity:{value:1},
        feedTint:{value:new THREE.Color(0x2e9997)},
        returnTint:{value:new THREE.Color(0x498d8b)},
        highlight:{value:new THREE.Color(0xb3e8df)}
      };
      const material = new THREE.ShaderMaterial({
        uniforms,vertexShader,fragmentShader,transparent:true,depthWrite:false,
        side:THREE.DoubleSide,forceSinglePass:true,toneMapped:false
      });
      const traces = new THREE.Mesh(geometry,material);
      traces.name='Six supply-to-return trajectories through three rack passages';
      traces.renderOrder=6;
      group.add(traces);
      return {group,update(time,opacity=1) {
        group.visible=opacity>.005;
        uniforms.opacity.value=THREE.MathUtils.clamp(opacity,0,1);
        if(group.visible) uniforms.clock.value=(time*.45)%91;
      }};
    }
    return {createAirflowAssembly, createAirflowStreams};
  })();

  // Sectioned thermal-management model. Scene dimensions and values are illustrative.

  const v = (x, y, z) => new THREE.Vector3(x, y, z);

  // Straight runs joined by tangent bends. Every branch ends at a manifold or a component.
  function route(points, bend = .075) {
    const vertices = points.map(p => v(...p));
    const curve = new THREE.CurvePath();
    let start = vertices[0];
    for (let i = 1; i < vertices.length - 1; i++) {
      const last = vertices[i-1], corner = vertices[i], next = vertices[i+1];
      const radius = Math.min(bend, .46 * last.distanceTo(corner), .46 * next.distanceTo(corner));
      const before = corner.clone().addScaledVector(last.clone().sub(corner).normalize(), radius);
      const after = corner.clone().addScaledVector(next.clone().sub(corner).normalize(), radius);
      curve.add(new THREE.LineCurve3(start, before));
      curve.add(new THREE.QuadraticBezierCurve3(before, corner, after));
      start = after;
    }
    curve.add(new THREE.LineCurve3(start, vertices[vertices.length-1]));
    return curve;
  }

  // Small, tileable roughness maps break up specular highlights. Material color and
  // normals stay neutral: the grain reads in reflected light only.
  function surfaceFinish(brushed) {
    const size=128, bytes=new Uint8Array(size*size*4);
    let seed=brushed?39:17;
    function noise() {
      seed=(Math.imul(1664525,seed)+1013904223)>>>0;
      return seed/4294967296;
    }
    for (let y=0;y<size;y++) {
      const streak=noise();
      for (let x=0;x<size;x++) {
        const sample=brushed ? .77*streak+.23*noise() : noise();
        const tone=Math.round((brushed?169:185)+sample*(brushed?77:57));
        const index=(y*size+x)*4;
        bytes[index]=bytes[index+1]=bytes[index+2]=tone;
        bytes[index+3]=255;
      }
    }
    const texture=new THREE.DataTexture(bytes,size,size);
    texture.wrapS=texture.wrapT=THREE.RepeatWrapping;
    texture.magFilter=THREE.LinearFilter;
    texture.minFilter=THREE.LinearMipmapLinearFilter;
    texture.generateMipmaps=true;
    texture.repeat.set(brushed?2:5,brushed?5:5);
    texture.needsUpdate=true;
    return texture;
  }

  function createThermalScene() {
    const group = new THREE.Group();
    group.name = 'AEGIS Technology thermal interior';
    const components = new Map();
    function component(id, anchor, parent=group) {
      const root = new THREE.Group();
      root.name = id;
      root.userData.aegisComponent = id;
      parent.add(root);
      components.set(id, {id, root, anchor, members:[]});
      return root;
    }
    function addHitSurface(id, object) {
      if (object.material.isShaderMaterial || object.material.isMeshBasicMaterial) {
        object.userData.aegisPickThrough = true;
        return;
      }
      object.userData.aegisComponent = id;
      components.get(id).members.push(object);
    }
    function isShown(object) {
      for (let node=object; node; node=node.parent) if (!node.visible) return false;
      return true;
    }
    function getComponents() {
      return [...components.values()].map(({id,root,anchor,members}) => ({
        id, root, anchor, meshes:members.filter(isShown)
      }));
    }
    const geometry = new Map();
    function cached(key, make) {
      if (!geometry.has(key)) geometry.set(key, make());
      return geometry.get(key);
    }
    function solid(color, metalness = .29, roughness = .49, extra = {}) {
      return new THREE.MeshStandardMaterial({ color, metalness, roughness, ...extra });
    }
    function mesh(shape, material, x, y, z, parent = group) {
      const object = new THREE.Mesh(shape, material);
      object.position.set(x,y,z);
      object.castShadow = !material.transparent;
      object.receiveShadow = true;
      parent.add(object);
      if (parent.userData.aegisComponent) addHitSurface(parent.userData.aegisComponent,object);
      return object;
    }
    function box(name, w,h,d, x,y,z, material, radius=.014, parent=group) {
      const shape = cached('box'+[w,h,d,radius], () => RoundedBoxGeometry ? new RoundedBoxGeometry(w,h,d,1,Math.min(radius,w*.45,h*.45,d*.45)) : new THREE.BoxGeometry(w,h,d));
      const object = mesh(shape,material,x,y,z,parent);
      object.name = name;
      return object;
    }
    function ring(radius, tube, material, x,y,z, parent=group) {
      const shape = cached('ring'+[radius,tube], () => new THREE.TorusGeometry(radius,tube,8,48));
      return mesh(shape,material,x,y,z,parent);
    }
    function disk(radius, depth, material, x,y,z, parent=group) {
      const shape = cached('disk'+[radius,depth], () => new THREE.CylinderGeometry(radius,radius,depth,32));
      const object = mesh(shape,material,x,y,z,parent);
      object.rotation.x = Math.PI / 2;
      return object;
    }
    // Flat stock is cut before extrusion. Repetitions on the same part share
    // one geometry and one draw, including the holes in the mounting heads.
    function stamping(name,key,profiles,depth,bevel,x,y,z,material,parent) {
      const shape=cached('stamping/'+key,()=>new THREE.ExtrudeGeometry(profiles(),{
        depth,bevelEnabled:bevel>0,bevelSize:bevel,bevelThickness:bevel,
        bevelSegments:2,curveSegments:5,steps:1
      }));
      const part=mesh(shape,material,x,y,z,parent);
      part.name=name;
      return part;
    }
    function roundedProfile(w,h,r,cx=0,cy=0) {
      const p=new THREE.Shape(), l=cx-w/2, b=cy-h/2, t=cy+h/2, right=cx+w/2;
      p.moveTo(l+r,b);
      p.lineTo(right-r,b);p.quadraticCurveTo(right,b,right,b+r);
      p.lineTo(right,t-r);p.quadraticCurveTo(right,t,right-r,t);
      p.lineTo(l+r,t);p.quadraticCurveTo(l,t,l,t-r);
      p.lineTo(l,b+r);p.quadraticCurveTo(l,b,l+r,b);
      p.closePath();
      return p;
    }
    function chamferedProfile(w,h,c,cx=0,cy=0) {
      const l=cx-w/2,b=cy-h/2,t=cy+h/2,r=cx+w/2;
      const p=new THREE.Shape();
      p.moveTo(l+c,b);p.lineTo(r-c,b);p.lineTo(r,b+c);p.lineTo(r,t-c);
      p.lineTo(r-c,t);p.lineTo(l+c,t);p.lineTo(l,t-c);p.lineTo(l,b+c);p.closePath();
      return p;
    }
    function screwPattern(key,centers,radius,x,y,z,material,parent) {
      return stamping('Socket head fasteners',key,()=>centers.map(([cx,cy])=>{
        const head=new THREE.Shape(),socket=new THREE.Path();
        head.absarc(cx,cy,radius,0,Math.PI*2,false);
        for(let i=0;i<6;i++){
          const a=i*Math.PI/3;
          const sx=cx+Math.cos(a)*radius*.50,sy=cy+Math.sin(a)*radius*.50;
          if(i===0)socket.moveTo(sx,sy);else socket.lineTo(sx,sy);
        }
        socket.closePath();head.holes.push(socket);
        return head;
      }),.0025,.0008,x,y,z,material,parent);
    }
    const powder=surfaceFinish(false), grain=surfaceFinish(true);
    const paint=(color,roughness,extra={})=>solid(color,.32,roughness,{roughnessMap:powder,...extra});
    const alloy=(color,roughness,extra={})=>solid(color,.79,roughness,{roughnessMap:grain,...extra});
    const edge=alloy(0x949fa2,.43);
    const chassis=paint(0x475259,.56);
    const seal=solid(0x20262b,.08,.79);
    const rackSkin=paint(0x303a40,.48);
    const rackCap=paint(0x505b61,.46);
    const rackTrim=alloy(0x829095,.45);
    const equipment=paint(0x96a3a6,.46);
    const controller=solid(0x17282e,.38,.33);
    const lamp=solid(0x70bcad,.18,.37,{emissive:0x4d9485,emissiveIntensity:.10});
    const supplyColor=new THREE.Color(0x397f91), returnColor=new THREE.Color(0x8a7893);
    const steelColor=new THREE.Color(0x818c8f);
    const supply=alloy(supplyColor,.43);
    const coolantReturn=alloy(returnColor,.45);
    const plate=alloy(0xc1c6c5,.34);
    const windowPlate=plate.clone();
    windowPlate.transparent=true;
    const plateEdge=alloy(0x849392,.40);
    const ferrule=alloy(0x9da8a8,.38);
    const channel=alloy(0x49767d,.40,{transparent:true,depthWrite:false});
    const eye=solid(0xc78c4a,.48,.43,{emissive:0xad6e2c,emissiveIntensity:.08});

    // Refrigeration and control occupy one service enclosure on their own skid.
    const skidX=-2.34;
    const coolingUnit = component('cooling-unit',v(skidX,1.55,.55));
    box('Cooling skid',.99,.10,1.34,skidX,.401,-.14,chassis,.006,coolingUnit);
    box('Cooling unit cabinet',1.04,1.79,1.32,skidX,1.35,-.15,equipment,.024,coolingUnit);
    box('Folded enclosure lid',1.034,.041,1.314,skidX,2.244,-.15,rackTrim,.010,coolingUnit);
    box('Raised service lid',.94,.028,1.18,skidX,2.269,-.15,equipment,.012,coolingUnit);
    box('Access cover rebate',.969,1.66,.021,skidX,1.349,.516,seal,.009,coolingUnit);
    stamping('Punched cabinet service door','skid-door',()=>{
      const door=roundedProfile(.943,1.202,.028);
      door.holes.push(roundedProfile(.779,.352,.021,0,-.302));
      return door;
    },.013,.004,skidX,1.149,.532,equipment,coolingUnit);
    // Tilted louvre blades have a rolled lower lip and cast real shadows onto
    // the darker door rebate. Their opening communicates the cabinet's scale.
    const grille=cached('folded door grille',()=>{
      const vertices=[],indices=[];
      for(let i=0;i<6;i++){
        const y=-.141+i*.055;
        const profile=[[y+.022,0],[y+.016,.008],[y-.008,.039],[y-.020,.039],[y-.020,.023],[y+.012,0]];
        const n=vertices.length/3;
        for(const x of [-.383,.383])for(const [yy,zz] of profile)vertices.push(x,yy,zz);
        for(let j=0;j<profile.length;j++){
          const k=(j+1)%profile.length;
          indices.push(n+j,n+k,n+j+6,n+k,n+k+6,n+j+6);
        }
      }
      const g=new THREE.BufferGeometry();
      g.setAttribute('position',new THREE.Float32BufferAttribute(vertices,3));
      g.setIndex(indices); const folded=g.toNonIndexed();g.dispose();folded.computeVertexNormals();return folded;
    });
    mesh(grille,rackCap,skidX,.847,.530,coolingUnit).name='Folded intake louvers';
    box('Control cabinet fascia',.948,.399,.033,skidX,1.974,.526,equipment,.010,coolingUnit);
    box('Recessed control bezel',.459,.152,.031,skidX-.134,2.015,.549,chassis,.014,coolingUnit);
    box('Smoked display glass',.376,.081,.007,skidX-.134,2.017,.566,controller,.004,coolingUnit);
    box('Controller status',.045,.009,.004,skidX-.251,2.017,.571,lamp,.001,coolingUnit);
    box('Service latch inset',.080,.227,.015,skidX+.356,1.43,.552,seal,.012,coolingUnit);
    stamping('Recessed swing handle','skid-handle',()=>{
      const handle=roundedProfile(.055,.181,.021);
      handle.holes.push(roundedProfile(.026,.112,.010,0,.009));return handle;
    },.016,.002,skidX+.356,1.43,.561,edge,coolingUnit);
    for(const y of [.717,1.556])box('Access hinge',.051,.125,.037,skidX-.477,y,.549,rackTrim,.012,coolingUnit);
    screwPattern('skid-fascia-screws',[[-.429,-.145],[.429,-.145],[-.429,.145],[.429,.145]],
      .013,skidX,1.974,.545,edge,coolingUnit);

    const centers=[-1,.38,1.76];
    const racks = centers.map((x,index) => component('rack-'+(index+1),v(x,1.80,.27)));
    for(const [index,x] of centers.entries()){
      const rack = racks[index];
      box('Rack pedestal',1.045,.09,1.13,x,.397,-.316,chassis,.005,rack);
      box('Battery rack',.985,1.65,.965,x,1.28,-.362,rackSkin,.018,rack);
      const modules=[.675,.975,1.275,1.575,1.875];
      for(const y of modules){
        box('Removable battery module',1.040,.276,1.080,x,y,-.300,rackSkin,.024,rack);
      }
      stamping('Pressed module fronts','rack drawer fronts',()=>modules.map(y=>{
        const face=chamferedProfile(.981,.250,.024,0,y);
        for(const side of [-1,1]){
          face.holes.push(roundedProfile(.103,.064,.022,side*.403,y+.005));
        }
        return face;
      }),.008,.0035,x,0,.243,rackCap,rack);
      // Folded grab-slot lips and returned tray edges are physical relief,
      // keeping the battery drawers readable in a travelling macro shot.
      stamping('Rolled module pull collars','drawer pull collars',()=>modules.flatMap(y=>[-1,1].map(side=>{
        const lip=roundedProfile(.117,.078,.025,side*.403,y+.005);
        lip.holes.push(roundedProfile(.102,.063,.021,side*.403,y+.005));return lip;
      })),.003,.001,x,0,.253,rackTrim,rack);
      stamping('Folded drawer bottom returns','drawer edge returns',()=>modules.map(y=>
        roundedProfile(.965,.012,.003,0,y-.126)),.027,.001,x,0,.225,rackTrim,rack);
      stamping('Recessed module grips','drawer grip returns',()=>modules.flatMap(y=>[-1,1].map(sign=>
        roundedProfile(.066,.010,.003,sign*.403,y-.013))),.010,.001,x,0,.239,seal,rack);
      stamping('Rack upright fixing apertures','rack upright apertures',()=>[-1,1].map(sign=>{
        const stile=roundedProfile(.025,1.599,.004,sign*.526,1.28);
        for(let row=0;row<18;row++)stile.holes.push(roundedProfile(.009,.025,.002,sign*.526,.531+row*.088));
        return stile;
      }),.004,.0005,x,0,.264,rackTrim,rack);
      const panelBolts=modules.flatMap(y=>[[-.452,y-.070],[.452,y-.070]]);
      screwPattern('rack fasteners',panelBolts,.013,x,0,.255,rackTrim,rack);
      for(const sign of [-1,1]){
        box('Rack frame stile',.038,1.643,.058,x+sign*.526,1.28,.232,rackTrim,.006,rack);
      }
      box('Rack cover',1.068,.041,1.095,x,2.135,-.31,rackCap,.006,rack);
      box('Raised battery access lid',.964,.025,.949,x,2.158,-.31,rackSkin,.009,rack);
    }
    const blower = component('blower',v(2.585,.73,.895));
    const supplyDuct = component('supply-duct',v(.12,.48,.873));
    const returnDuct = component('return-duct',v(1.00,2.36,-.05));
    function addBearingCover(parent,x,y,frontZ) {
      // The bearing face seals the service side of the centrifugal blower.
      // Its concentric turned surfaces meet the casting through four short webs.
      const profile=[[.012,0],[.139,0],[.146,.007],[.146,.017],[.137,.026],
        [.113,.026],[.105,.035],[.083,.037],[.078,.052],[.065,.058],[.018,.058],[0,.056]];
      const turned=cached('centrifugal bearing end bell',()=>new THREE.LatheGeometry(
        profile.map(([r,h])=>new THREE.Vector2(r,h)),56));
      const bell=mesh(turned,edge,x,y,frontZ,parent);
      bell.rotation.x=Math.PI/2;
      bell.name='Turned blower bearing housing';
      stamping('Cast bearing supports','bearing webs',()=>[.78,2.36,3.93,5.50].map(a=>{
        const p=new THREE.Shape(), cs=Math.cos(a),sn=Math.sin(a);
        const outline=[[.106,-.026],[.183,-.017],[.192,0],[.183,.017],[.106,.026]];
        outline.forEach(([r,t],i)=>{
          const px=r*cs-t*sn,py=r*sn+t*cs;
          if(i===0)p.moveTo(px,py);else p.lineTo(px,py);
        });
        p.closePath();return p;
      }),.021,.003,x,y,frontZ-.001,plateEdge,parent);
      screwPattern('blower flange screws',[-1,1].flatMap(i=>[-1,1].map(j=>[i*.121,j*.121])),
        .013,x,y,frontZ+.024,ferrule,parent);
    }
    function mountAirHardware(assembly,sectioned=false) {
      const owners = [blower,supplyDuct,returnDuct];
      const branches = owners.map(owner => {
        const branch = new THREE.Group();
        branch.userData.aegisComponent=owner.userData.aegisComponent;
        owner.add(branch);
        return branch;
      });
      // Each version of the handler has its own folded sections, blower casing
      // and ducts. They share the same movable component roots and hit IDs.
      for (const part of [...assembly.children]) {
        if (part.name==='Distributed internal airflow' || part.name==='Air distribution velocity ribbons') {
          part.traverse(node => { if (node.isMesh) node.userData.aegisPickThrough = true; });
          continue;
        }
        let ownerIndex = 0;
        if (/^(?:Supply |Slotted supply |Distribution |Lower blower discharge |Outlet (?:shoe|top|bottom) |Discharge coupling )/.test(part.name)) ownerIndex = 1;
        if (/^(?:Return |Upper |Fan inlet boot |Inlet boot |Collector |Enclosed side return |Rectangular boot to round )/.test(part.name)) ownerIndex = 2;
        branches[ownerIndex].add(part);
        part.traverse(node => {
          if (node.isMesh) addHitSurface(owners[ownerIndex].userData.aegisComponent,node);
        });
      }
      addBearingCover(branches[0],sectioned?2.61:2.585,sectioned?.742:.73,sectioned?.938:.897);
      return branches;
    }
    const airSystem=createAirSystem();
    const closedAirBranches = mountAirHardware(airSystem.group);
    group.add(airSystem.group);
    // Build the sectioned air handler only when the visitor opens its tab.
    // Other views keep their original equipment, including its sensor-demo state.
    let airTab = null;
    function showAirflowTab(selected) {
      if (selected && !airTab) {
        const assembly = createAirflowAssembly();
        const streams = createAirflowStreams();
        assembly.name = 'Airflow tab circulation assembly';
        assembly.add(streams.group);
        group.add(assembly);
        airTab = { assembly, streams, branches:mountAirHardware(assembly,true) };
      }
      airSystem.group.visible = !selected;
      for (const branch of closedAirBranches) branch.visible = !selected;
      if (airTab) {
        airTab.assembly.visible = selected;
        for (const branch of airTab.branches) branch.visible = selected;
      }
    }

    const streams=[];
    // The fluid cue follows the very same centreline as the underlying pipe.
    function pipe(points,material,radius,phase=0,insidePlate=false,owner) {
      const curve=route(points,.060), length=curve.getLength();
      const segments=Math.max(12,Math.ceil(length*28));
      const shape=new THREE.TubeGeometry(curve,segments,radius,20,false);
      const parent = owner || (material===supply ? supplyHeader : returnHeader);
      const body=mesh(shape,material,0,0,0,parent);
      body.name=insidePlate?'Internal cooling plate passage':'Coolant pipe';
      const highlight=new THREE.ShaderMaterial({
        transparent:true,depthWrite:false,
        uniforms:{uTime:{value:0},uStrength:{value:0},uLength:{value:length},
          uPhase:{value:phase},uColor:{value:new THREE.Color(0xa5d6d6)}},
        vertexShader:'varying float along;void main(){along=uv.x;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}',
        fragmentShader:`varying float along; uniform float uTime,uLength,uPhase,uStrength;
          uniform vec3 uColor;
          void main(){float f=fract((along*uLength+uPhase-uTime)/.68);
            float pulse=smoothstep(.23,.74,f)*(1.-smoothstep(.74,.86,f));
            gl_FragColor=vec4(uColor,uStrength*(.16+.84*pulse));
            #include <colorspace_fragment>
          }`
      });
      const stroke=new THREE.Mesh(new THREE.TubeGeometry(curve,segments,radius+.0017,10,false),highlight);
      stroke.name='Coolant in motion';stroke.renderOrder=4;
      stroke.userData.aegisPickThrough = true;
      parent.add(stroke);
      streams.push({body,stroke,insidePlate});
      return length;
    }
    function pipeCollar(name,x,y,z,radius,depth,axis,material,segments,parent){
      const shape=cached('collar'+[radius,depth,segments],
        ()=>new THREE.CylinderGeometry(radius,radius,depth,segments));
      const collar=mesh(shape,material,x,y,z,parent);
      collar.name=name;
      if(axis==='x')collar.rotation.z=Math.PI/2;
      return collar;
    }
    function compressionNut(name,x,y,z,radius,length,axis,material,parent) {
      const geometry=cached('compression nut/'+radius+'/'+length,()=>{
        const section = [[.45,-.50],[.76,-.50],[.96,-.38],[1,-.26],[1,.24],[.97,.34],[.78,.49],[.45,.49]];
        return new THREE.LatheGeometry(section.map(([r,h])=>new THREE.Vector2(r*radius,h*length)),6);
      });
      const nut=mesh(geometry,material,x,y,z,parent);
      nut.name=name;
      if(axis==='x')nut.rotation.z=Math.PI/2;
      if(axis==='z')nut.rotation.x=Math.PI/2;
      return nut;
    }
    const low=.573, high=2.102, manifoldZ=.501, portX=-1.822, last=centers.at(-1);
    const supplyHeader = component('coolant-supply',v(.60,low,manifoldZ));
    const returnHeader = component('coolant-return',v(-.75,high,manifoldZ));
    pipe([[portX,low,.37],[portX+.10,low,.37],[portX+.10,low,manifoldZ],[last-.23,low,manifoldZ]],supply,.035);
    pipe([[last+.18,high,manifoldZ],[portX+.10,high,manifoldZ],[portX+.10,high,.37],[portX,high,.37]],coolantReturn,.035);
    for (const y of [low,high]){
      const header = y===low ? supplyHeader : returnHeader;
      pipeCollar('Unit port flange',portX+.009,y,.37,.070,.030,'x',ferrule,20,header);
      compressionNut('Cabinet compression union',portX+.049,y,.37,.067,.052,'x',ferrule,header);
      pipeCollar('Compression sleeve',portX+.078,y,.37,.044,.018,'x',plateEdge,24,header);
      for(const x of centers){
        const branchX=x+(y===low ? -.23 : .18);
        // The two rings straddle the tee. On the blind end only the inboard
        // ring is needed because the last branch turns directly into the rack.
        const endX=last+(y===low ? -.23 : .18);
        for(const sign of [-1,1])if(branchX+sign*.039<endX){
          pipeCollar('Brazed branch collar',branchX+sign*.039,y,manifoldZ,.046,.025,'x',ferrule,24,header);
        }
      }
      for(const x of [-.75,.60]) {
        box('Header standoff',.045,.039,.217,x,y,.365,edge,.003,header);
        pipeCollar('Saddle clamp',x,y,manifoldZ,.042,.042,'x',ferrule,20,header);
      }
    }
    for(const [index,x] of centers.entries()){
      const left=x-.23,right=x+.18,trackZ=.282,plateY=1.337,plateH=.905;
      const inletY=plateY-plateH*.5, outletY=plateY+plateH*.5;
      const sectioned=index===1;
      const coldPlate = component('cold-plate-'+(index+1),v(x-.025,plateY,.303),racks[index]);
      // The central laminated plate opens optically in liquid mode; the other
      // two retain their closed, flat metallic skins. All flow cues lie on tubes
      // or within the physical thickness of the exposed plate.
      const plateX=x-.025;
      stamping('Bonded cold plate backing','plate backing',()=>chamferedProfile(.635,.943,.065),
        .014,.003,plateX,plateY,.258,plateEdge,coldPlate);
      stamping('Cold plate machined flange','plate frame',()=>{
        const rim=chamferedProfile(.624,.933,.063);
        rim.holes.push(roundedProfile(.497,.781,.055));
        return rim;
      },.025,.004,plateX,plateY,.275,plate,coldPlate);
      const cover=stamping('Brazed aluminium cold plate','plate insert',()=>roundedProfile(.495,.779,.054),
        .006,.002,plateX,plateY,.294,sectioned?windowPlate:plate,coldPlate);
      cover.renderOrder=sectioned?1:0;
      screwPattern('plate socket screws',[[-.237,.409],[.237,.409],[-.237,-.409],[.237,-.409],[-.28,0],[.28,0]],
        .0185,plateX,plateY,.305,ferrule,coldPlate);
      if(!sectioned){
        stamping('Coined cover ribs','plate cover stamp',()=>[-.146,0,.146].map((cx,i)=>
          roundedProfile(.061,i===1 ? .550 : .610,.030,cx,0)),
          .0025,.004,plateX,plateY,.300,plate,coldPlate);
      }

      const startPhase=(left-portX)+.13;
      const branchLength=pipe([[left,low,manifoldZ],[left,low,trackZ],[left,inletY,trackZ]],
        supply,.023,startPhase);
      let returnPhase=startPhase+branchLength+.90;
      if(sectioned){
        const mid=x-.046;
        const channelLength=pipe([[left,inletY,trackZ],[left,outletY-.12,trackZ],
          [mid,outletY-.12,trackZ],[mid,inletY+.14,trackZ],[right,inletY+.14,trackZ],
          [right,outletY,trackZ]],channel,.010,startPhase+branchLength,true,coldPlate);
        returnPhase=startPhase+branchLength+channelLength;
      }
      pipe([[right,outletY,trackZ],[right,high,trackZ],[right,high,manifoldZ]],
        coolantReturn,.023,returnPhase);
      for (const [cx,y] of [[left,inletY-.018],[right,outletY+.018]]){
        const direction = y<plateY ? -1 : 1;
        compressionNut('Cold plate union',cx,y+direction*.029,trackZ,.046,.064,'y',ferrule,coldPlate);
        pipeCollar('Cold plate tube ferrule',cx,y+direction*.066,trackZ,.032,.024,'y',plateEdge,20,coldPlate);
      }
    }
    const sensors=[
      {id:'sensor-supply',position:v(-1.48,.50,.890),mount:supplyDuct},
      {id:'sensor-rack',position:v(.735,1.57,.274),mount:racks[1]},
      {id:'sensor-return',position:v(2.61,2.36,-.035),mount:returnDuct}
    ];
    const halos=[],probePulses=[];
    for (const {id,position:p,mount} of sensors){
      const probe = component(id,p.clone(),mount);
      stamping('Probe mounting flange','probe bracket',()=>chamferedProfile(.142,.088,.018),
        .007,.002,p.x,p.y,p.z-.023,rackTrim,probe);
      compressionNut('Probe retaining nut',p.x,p.y,p.z-.001,.053,.029,'z',ferrule,probe);
      disk(.049,.031,controller,p.x,p.y,p.z,probe);
      disk(.020,.014,eye,p.x,p.y,p.z+.018,probe);
      const lead=cached('sensor shielded lead',()=>new THREE.TubeGeometry(route([
        [.044,0,0],[.078,0,0],[.086,-.036,0],[.086,-.074,-.009],[.086,-.074,-.029]
      ],.014),24,.008,8,false));
      mesh(lead,seal,p.x,p.y,p.z,probe).name='Probe shielded lead';
      pipeCollar('Cable strain relief',p.x+.056,p.y,p.z,.014,.029,'x',plateEdge,16,probe);
      const halo=new THREE.MeshBasicMaterial({color:0xac7d45,transparent:true,opacity:0,depthWrite:false});
      halos.push(halo);
      ring(.066,.004,halo,p.x,p.y,p.z+.027,probe);
      // These rings are attached to real probes; their expansion makes each
      // sensing location readable from the wider view without a fabricated value.
      for(let i=0;i<2;i++){
        const material=new THREE.MeshBasicMaterial({color:0xe6a64a,transparent:true,opacity:0,depthWrite:false});
        const pulse=ring(.076,.0026,material,p.x,p.y,p.z+.033,probe);
        pulse.renderOrder=6;pulse.userData.aegisPickThrough=true;
        probePulses.push({mesh:pulse,material,phase:i*.5+probePulses.length*.11});
      }
    }
    const heatField = new THREE.ShaderMaterial({
      transparent:true,depthWrite:false,side:THREE.FrontSide,
      uniforms:{strength:{value:0},time:{value:0}},
      vertexShader:'varying vec2 loc;void main(){loc=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}',
      fragmentShader:`varying vec2 loc;uniform float strength,time;void main(){
        float w=exp(-8.*dot(loc-vec2(.77,.69),loc-vec2(.77,.69)));
        float edge=smoothstep(0.,.09,min(min(loc.x,1.-loc.x),min(loc.y,1.-loc.y)));
        float scan=exp(-70.*pow(loc.y-fract(time*.16),2.));
        vec3 cool=vec3(.10,.43,.44),warm=vec3(.93,.49,.13);
        gl_FragColor=vec4(mix(cool,warm,w),strength*edge*(.16+.39*w+.14*scan));
        #include <colorspace_fragment>
        }`
    });
    const thermalFace=mesh(new THREE.PlaneGeometry(.991,1.50),heatField,.38,1.284,.322,racks[1]);
    thermalFace.name='Illustrative local temperature field';thermalFace.renderOrder=2;

    let disposed = false;
    const strength = value => Number.isFinite(value) ? THREE.MathUtils.clamp(value,0,1) : 0;

    const focusedSupply=new THREE.Color(0x159cb3),focusedReturn=new THREE.Color(0x8c66ad);
    function update({air=0,liquid=0,sensors=0,focus={},progress=0,time=0} = {}) {
      if (disposed) return;
      const airflow = strength(air), monitor = strength(sensors);
      liquid = strength(liquid);
      const now = Number.isFinite(time) ? time : 0;
      const motionTime = Math.max(0,now) + strength(progress)*1.5;
      const liquidFocus=strength(focus.liquid),sensorFocus=strength(focus.sensors);
      showAirflowTab(airflow>.01);
      // Scroll scenes can overlap. Keep the two header finishes distinguishable
      // during the coolant stage, including its overlap with sensing.
      const quiet = (1-liquid)*Math.min(1,airflow*.77+monitor*.50);
      supply.color.copy(supplyColor).lerp(steelColor,quiet);
      coolantReturn.color.copy(returnColor).lerp(steelColor,quiet);
      supply.color.lerp(focusedSupply,liquidFocus*.85);
      coolantReturn.color.lerp(focusedReturn,liquidFocus*.70);
      supply.emissive.copy(focusedSupply);supply.emissiveIntensity=liquidFocus*.22;
      coolantReturn.emissive.copy(focusedReturn);coolantReturn.emissiveIntensity=liquidFocus*.17;
      windowPlate.opacity = 1-.92*liquid;
      windowPlate.depthWrite = liquid<.04;
      channel.opacity = liquid;
      eye.emissiveIntensity = .08+.65*monitor;
      for (const halo of halos) halo.opacity = monitor*(.70+.25*Math.sin(motionTime*2.4));
      for(const pulse of probePulses){
        const phase=(motionTime*.42+pulse.phase)%1;
        pulse.mesh.scale.setScalar(1+phase*1.8);
        pulse.material.opacity=sensorFocus*.75*(1-phase)*(1-phase);
        pulse.mesh.visible=sensorFocus>.001;
      }
      heatField.uniforms.strength.value = sensorFocus*.95;
      heatField.uniforms.time.value = motionTime;
      for (const {body,stroke,insidePlate} of streams) {
        const brightness = liquid*.97;
        if (insidePlate) body.visible = liquid>.007;
        stroke.visible = brightness>.007;
        stroke.material.uniforms.uTime.value = motionTime*.39;
        stroke.material.uniforms.uStrength.value = brightness;
      }
      if (airTab?.assembly.visible) airTab.streams.update(motionTime,airflow);
    }

    function dispose() {
      if (disposed) return;
      disposed = true;
      const geometries = new Set(geometry.values());
      const materials = new Set();
      group.traverse(object => {
        if (object.geometry) geometries.add(object.geometry);
        if (object.material) materials.add(object.material);
      });
      group.removeFromParent();
      group.clear();
      components.clear();
      for (const shape of geometries) shape.dispose();
      for (const material of materials) material.dispose();
      powder.dispose();
      grain.dispose();
    }

    update();
    return {
      root:group, update, dispose, getComponents,
      anchors:{
        air:v(2.585,.73,.895),
        liquid:v(-.75,high,manifoldZ),
        sensors:sensors[0].position.clone()
      }
    };
  }

  return createThermalScene();
};

// An additive configuration study for the refined enclosure. Both variants
// share its racks, cold plates, controller, headers and outer shell.
window.createAegisComparison = function createAegisComparison(THREE, RoundedBoxGeometry, variant, counts={}) {
  if (variant!=='pro' && variant!=='pro-max') throw new RangeError('Unknown AEGIS comparison variant');
  const maxModel = variant==='pro-max';
  const fanCount = counts.fans ?? (maxModel ? 6 : 3);
  const sensorCount = counts.sensors ?? (maxModel ? 10 : 4);
  if (!Number.isInteger(fanCount) || fanCount<1 || !Number.isInteger(sensorCount) || sensorCount<1) {
    throw new RangeError('Fan and probe counts must be positive integers');
  }
  const vec=(x,y,z)=>new THREE.Vector3(x,y,z);
  const root=new THREE.Group();
  root.name=maxModel?'AEGIS Pro Max comparison hardware':'AEGIS Pro comparison hardware';
  const geometry=new Map(), materials=new Set(), rotors=[], finishes=new Set(), flowMaterials=[];
  const anchors={fans:[],sensors:[]};
  const detailViews={
    sensor:{target:vec(.38,1.35,.274),bounds:new THREE.Box3(vec(-.175,.62,.19),vec(.935,2.08,.36)),indices:[]},
    fan:{target:vec(2.609,.910,.445),bounds:new THREE.Box3(vec(2.302,.445,.18),vec(2.916,1.385,.565)),indices:[]}
  };
  const focus={
    target:vec(0,1.40,0),
    bounds:new THREE.Box3(vec(-2.94,.35,-1.15),vec(2.94,2.67,.96)),
    yaw:.15,elevation:.30
  };
  function cached(key,create) {
    if (!geometry.has(key)) geometry.set(key,create());
    return geometry.get(key);
  }
  function metal(color,metalness,roughness,extra={}) {
    const material=new THREE.MeshStandardMaterial({color,metalness,roughness,...extra});
    materials.add(material);
    return material;
  }
  // Fine surface variation belongs to the metal, so the macro view retains
  // material detail when the camera moves around it.
  function microFinish(brushed){
    const n=256,data=new Uint8Array(n*n*4);let seed=812;
    const noise=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
    for(let y=0;y<n;y++){
      const band=noise();
      for(let x=0;x<n;x++){
        const i=(y*n+x)*4,value=Math.round(228+20*(brushed ? .8*band+.2*noise() : noise()));
        data[i]=data[i+1]=data[i+2]=value;data[i+3]=255;
      }
    }
    const tex=new THREE.DataTexture(data,n,n);tex.wrapS=tex.wrapT=THREE.RepeatWrapping;
    tex.repeat.set(8,10);tex.generateMipmaps=true;tex.minFilter=THREE.LinearMipmapLinearFilter;
    tex.magFilter=THREE.LinearFilter;tex.needsUpdate=true;finishes.add(tex);return tex;
  }
  const brushed=microFinish(true),powder=microFinish(false);
  const frame=metal(0x89979c,.64,.41,{roughnessMap:brushed});
  const bright=metal(0xc3cdd0,.80,.31,{roughnessMap:brushed});
  const charcoal=metal(0x34444d,.34,.45,{roughnessMap:powder});
  const throat=metal(0x1b272c,.18,.56);
  const vanes=metal(0x657980,.61,.32);
  const guard=metal(0x8c9a9e,.78,.31);
  const bronze=metal(0xb58545,.59,.30);
  const probeBand=metal(0xeab465,.25,.31,{emissive:0x9a551e,emissiveIntensity:.19});
  function part(parent,name,geo,material,x=0,y=0,z=0) {
    const node=new THREE.Mesh(geo,material);
    node.name=name;
    node.position.set(x,y,z);
    node.castShadow=true;
    node.receiveShadow=true;
    parent.add(node);
    return node;
  }
  function block(parent,name,w,h,d,x,y,z,material,corner=.006) {
    const shape=cached(['block',w,h,d,corner].join('/'),()=>
      RoundedBoxGeometry && corner>0 ?
        new RoundedBoxGeometry(w,h,d,corner>=.014?2:1,Math.min(w*.40,h*.40,d*.40,corner)) : new THREE.BoxGeometry(w,h,d));
    return part(parent,name,shape,material,x,y,z);
  }
  function disc(parent,name,r,depth,x,y,z,material,sides=32) {
    const shape=cached(['disc',r,depth,sides].join('/'),()=>new THREE.CylinderGeometry(r,r,depth,sides));
    const node=part(parent,name,shape,material,x,y,z);
    node.rotation.x=Math.PI/2;
    return node;
  }
  function torus(parent,name,r,width,z,material) {
    const g=cached(['ring',r,width].join('/'),()=>new THREE.TorusGeometry(r,width,6,48));
    return part(parent,name,g,material,0,0,z);
  }
  function stamping(parent,name,key,profile,depth,bevel,material,x=0,y=0,z=0){
    const g=cached(key,()=>new THREE.ExtrudeGeometry(profile(),{
      depth,bevelEnabled:bevel>0,bevelSize:bevel,bevelThickness:bevel,
      bevelSegments:2,curveSegments:12
    }));
    return part(parent,name,g,material,x,y,z);
  }
  // The hex recess terminates on a darker, recessed floor. Both the rim
  // and the socket walls are geometry and remain readable in oblique views.
  function socket(parent,name,r,h,x,y,z) {
    const makeProfile=()=>{
      const face=new THREE.Shape(),hole=new THREE.Path();
      face.absarc(0,0,r,0,Math.PI*2,false);
      for(let i=0;i<6;i++){
        const a=i*Math.PI/3,sx=Math.cos(a)*r*.50,sy=Math.sin(a)*r*.50;
        if(i===0)hole.moveTo(sx,sy);else hole.lineTo(sx,sy);
      }
      hole.closePath();face.holes.push(hole);return face;
    };
    disc(parent,'Socket well floor',r*.70,h*.30,x,y,z+h*.15,charcoal,16);
    return stamping(parent,name,'hex socket '+r+'/'+h,makeProfile,h*.70,r*.07,bright,
      x,y,z+h*.29);
  }
  function turned(parent,name,key,section,segments,material,x=0,y=0,z=0) {
    const g=cached(key,()=>new THREE.LatheGeometry(section.map(([r,l])=>new THREE.Vector2(r,l)),segments));
    return part(parent,name,g,material,x,y,z);
  }
  function fanFrame() {
    const profile=new THREE.Shape();
    profile.absarc(0,0,.201,0,Math.PI*2,false);
    const aperture=new THREE.Path();aperture.absarc(0,0,.174,0,Math.PI*2,true);
    profile.holes.push(aperture);
    return new THREE.ExtrudeGeometry(profile,{
      depth:.064,bevelEnabled:true,bevelSize:.0035,bevelThickness:.0035,bevelSegments:2,curveSegments:18
    });
  }
  function impeller() {
    // The wheel takes air through its front eye. Backward-curved blades
    // discharge around its circumference into the common pressure chamber.
    const pos=[],index=[],steps=10;
    for(let blade=0;blade<9;blade++) {
      const phase=blade*2*Math.PI/9;
      const base=pos.length/3;
      for(let i=0;i<=steps;i++) {
        const f=i/steps,r=.077+.085*f;
        const center=phase-.86*f+.19*f*f;
        for(const upper of [0,1])for(const edge of [-1,1]) {
          const angle=center+edge*.036+(upper ? .22*(1-f) : 0);
          const zz=upper ? -.009-.041*f : -.112;
          pos.push(Math.cos(angle)*r,Math.sin(angle)*r,zz);
        }
      }
      for(let i=0;i<steps;i++){
        const a=base+i*4,b=a+4;
        index.push(a+2,b+2,b+3,a+2,b+3,a+3,a,a+1,b+1,a,b+1,b,
          a,b,b+2,a,b+2,a+2,a+1,a+3,b+3,a+1,b+3,b+1);
      }
      const tip=base+steps*4;
      index.push(tip,tip+1,tip+3,tip,tip+3,tip+2);
    }
    const g=new THREE.BufferGeometry();
    g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));g.setIndex(index);
    g.computeVertexNormals();
    return g;
  }
  const casing=cached('circular fan mounting counterflange',fanFrame);
  const blades=cached('backward-curved plenum wheel',impeller);
  const inlet=cached('rolled fan inlet bell',()=>{
    const section=[[.199,.004],[.199,.009],[.193,.015],[.183,.016],
      [.174,.012],[.166,.005],[.159,-.007],[.153,-.023],[.150,-.040],[.150,-.061],
      [.154,-.070],[.158,-.069],[.155,-.059],[.155,-.041],[.161,-.013],[.170,.001],[.183,.007],[.199,.004]];
    return new THREE.LatheGeometry(section.map(([r,h])=>new THREE.Vector2(r,h)),72);
  });
  const rackCenters=[-1,.38,1.76];
  const perRack=(total,index)=>Math.floor(total/3)+(index<total%3?1:0);
  function mountFan(x,y,z,size) {
    const i=rotors.length;
    const station=new THREE.Group();station.name='Guarded circulation fan '+(i+1);
    station.position.set(x,y,z);station.scale.setScalar(size);
    root.add(station);
    detailViews.fan.indices.push(i);
    anchors.fans.push(vec(x,y,z+.03*size));
    part(station,'Bolted intake counterflange',casing,charcoal,0,0,-.056);
    const bell=part(station,'Rolled inlet bell',inlet,frame);bell.rotation.x=Math.PI/2;
    const rotor=part(station,'Backward-curved centrifugal wheel',blades,vanes,0,0,-.008);
    rotor.userData.rotorIndex=i;
    rotors.push(rotor);
    disc(station,'Impeller back disc',.162,.013,0,0,-.126,charcoal);
    const hub = cached('plenum wheel centre cone',()=>new THREE.LatheGeometry(
      [[.075,-.119],[.068,-.091],[.052,-.062],[.028,-.043],[.010,-.038],[0,-.037]]
        .map(([r,h])=>new THREE.Vector2(r,h)),32));
    part(station,'Formed wheel hub',hub,bright).rotation.x=Math.PI/2;
    // The turned shroud joins the outer ends of the curved vanes. Its
    // open eye remains visible behind the domed wire guard.
    turned(station,'Impeller inlet shroud','wheel shroud',
      [[.135,-.043],[.136,-.038],[.165,-.054],[.166,-.061],[.135,-.043]],
      64,vanes).rotation.x=Math.PI/2;
    const hoopProfile=[[.174,.026],[.143,.033],[.111,.040],[.078,.045],[.045,.048]];
    for(const [radius,height] of hoopProfile)
      torus(station,'Welded guard hoop',radius,radius>.17 ? .0038 : .0025,height,guard);
    const stay=cached('formed guard stays',()=>new THREE.TubeGeometry(new THREE.CatmullRomCurve3(
      [vec(.190,0,.014),vec(.182,0,.022),vec(.143,0,.032),vec(.078,0,.044),vec(.044,0,.047)]),
      12,.0037,8,false));
    for(let spoke=0;spoke<4;spoke++){
      const wire=part(station,'Radial wire guard stay',stay,guard);
      wire.rotation.z=Math.PI*.25+Math.PI*.50*spoke;
    }
    for(const sx of [-1,1])for(const sy of [-1,1]){
      socket(station,'Intake flange socket screw',.012,.009,sx*.133,sy*.133,.012);
    }
  }

  function rectangle(path,left,bottom,right,top) {
    path.moveTo(left,bottom);path.lineTo(right,bottom);path.lineTo(right,top);
    path.lineTo(left,top);path.closePath();
    return path;
  }
  function sheet(key,shape){
    return cached(key,()=>new THREE.ExtrudeGeometry(shape,{
      depth:.010,bevelEnabled:true,bevelThickness:.0015,bevelSize:.0015,
      bevelSegments:1,curveSegments:16
    }));
  }
  // A low, serviceable blower plinth leaves the three racks legible. The
  // upper collector curves down into its sealed return chamber; the lower
  // supply channel leaves the plenum and opens into the inter-rack passages.
  // The same cartridge size is used in both variants: one or two columns.
  const bayX=2.609,faceZ=.461,fanY=.910;
  const casingLeft=2.323,casingRight=2.895;
  const rows=Math.min(3,fanCount),columns=Math.ceil(fanCount/rows);
  const pitchX=.526/columns,scale=Math.min(.60,pitchX/.424);
  function softRectangle(left,bottom,right,top,r){
    const p=new THREE.Shape();
    p.moveTo(left+r,bottom);p.lineTo(right-r,bottom);p.quadraticCurveTo(right,bottom,right,bottom+r);
    p.lineTo(right,top-r);p.quadraticCurveTo(right,top,right-r,top);
    p.lineTo(left+r,top);p.quadraticCurveTo(left,top,left,top-r);
    p.lineTo(left,bottom+r);p.quadraticCurveTo(left,bottom,left+r,bottom);p.closePath();return p;
  }
  const face=softRectangle(-.277,-.436,.277,.436,.069);
  for(let i=0;i<fanCount;i++){
    const column=Math.floor(i/rows),inColumn=Math.min(rows,fanCount-column*rows);
    const dx=(column-(columns-1)/2)*pitchX,dy=(i%rows-(inColumn-1)/2)*.263;
    const bore=new THREE.Path();bore.absarc(dx,dy,.175*scale,0,Math.PI*2,true);
    face.holes.push(bore);
    mountFan(bayX+dx,fanY+dy,faceZ+.012+.056*scale,scale);
  }
  part(root,'Rounded indoor return cartridge plate',sheet('punched low fan bulkhead',face),frame,bayX,fanY,faceZ);
  // Extruded perimeter has a genuine return and gasket, rather than a flat
  // outline. Individual fan cartridges are inset within this service lip.
  stamping(root,'Continuous formed service surround','low blower service surround',()=>{
    const p=softRectangle(-.300,-.459,.300,.459,.084);
    p.holes.push(softRectangle(-.276,-.435,.276,.435,.067));return p;
  },.059,.002,frame,bayX,fanY,.478);
  stamping(root,'Continuous blower cover gasket','low blower gasket',()=>{
    const p=softRectangle(-.286,-.445,.286,.445,.075);
    p.holes.push(softRectangle(-.276,-.435,.276,.435,.066));return p;
  },.007,.001,throat,bayX,fanY,.476);
  for(const side of [-1,1])for(const end of [-1,1]){
    socket(root,'Captive blower cover screw',.011,.007,bayX+side*.225,fanY+end*.390,.478);
  }
  block(root,'Isolated blower pedestal',.605,.068,1.318,bayX,.385,-.182,charcoal,.012);
  block(root,'Pressed condensate base',.581,.039,1.318,bayX,.438,-.182,frame,.008);
  for(const x of [bayX-.235,bayX+.235]){
    block(root,'Elastomer vibration foot',.078,.027,.137,x,.425,.330,throat,.007);
    block(root,'Galvanized mounting shoe',.115,.015,.185,x,.445,.330,bright,.005);
  }
  block(root,'Blower inner cheek',.016,.911,1.302,casingLeft,.911,-.182,charcoal,.007);
  const access=softRectangle(-.651,-.457,.651,.457,.072);
  access.holes.push(softRectangle(.105,-.325,.445,.305,.032));
  const cheek=part(root,'Curved side service panel',sheet('low blower coil side',access),frame,casingRight-.002,.911,-.182);
  cheek.rotation.y=Math.PI/2;
  const windowMaterial=metal(0x789092,.06,.18,{transparent:true,opacity:.20,depthWrite:false});
  block(root,'Coil inspection pane',.006,.646,.356,casingRight,.901,-.457,windowMaterial);
  for(const z of [-.632,-.282])block(root,'Viewport gasket',.018,.646,.010,casingRight+.009,.901,z,throat,.002);
  block(root,'Rear plenum wall',.574,.917,.018,bayX,.911,-.828,charcoal,.006);
  block(root,'Folded blower crown',.583,.033,1.300,bayX,1.369,-.182,frame,.015);
  block(root,'Blower cover rolled edge',.587,.017,.052,bayX,1.384,.435,bright,.006);
  // Parallel fin stock, actual return bends and a drain pan remain visible
  // through the side inspection opening on the close-up's right-hand face.
  const coilEnd=bayX+.252,coilFront=-.421,coilBack=-.485;
  for(const x of [bayX-.252,coilEnd])block(root,'Cooling coil tube sheet',.009,.720,.144,x,.857,-.453,frame,.002);
  for(let i=0;i<70;i++)block(root,'Aluminium coil fin',.0015,.696,.139,bayX-.244+i*.00708,.857,-.453,vanes,0);
  const returnBend=cached('coil hairpin return',()=>{
    const arc=new THREE.CurvePath();
    arc.add(new THREE.LineCurve3(vec(0,0,.032),vec(.008,0,.032)));
    arc.add(new THREE.CatmullRomCurve3(Array.from({length:9},(_,i)=>{
      const a=i*Math.PI/8;return vec(.008+.022*Math.sin(a),0,.032*Math.cos(a));
    })));
    arc.add(new THREE.LineCurve3(vec(.008,0,-.032),vec(0,0,-.032)));
    return new THREE.TubeGeometry(arc,22,.007,8,false);
  });
  for(const z of [coilFront,coilBack]){
    const header=disc(root,'Coil tube header',.014,.718,bayX-.267,.857,z,bronze,24);header.rotation.x=0;
  }
  for(let row=0;row<8;row++){
    const y=.545+row*.089;
    for(const z of [coilFront,coilBack]){
      const tube=disc(root,'Coil tube',.007,.522,bayX-.006,y,z,bronze,16);tube.rotation.set(0,0,Math.PI/2);
    }
    part(root,'Formed coil return bend',returnBend,bronze,coilEnd+.003,y,-.453);
  }
  block(root,'Condensate collection pan',.560,.049,.198,bayX,.487,-.458,frame,.006);
  const drain=disc(root,'Condensate drain',.014,.125,bayX+.221,.414,-.458,charcoal,12);drain.rotation.x=0;

  const passages=[-1.680,-.310,1.070],ductLeft=-1.801,ductRight=2.405;
  const ductWidth=ductRight-ductLeft,ductX=(ductLeft+ductRight)/2,ductZ=-.224;
  // Open-section collector: narrow folded lips, seams and punched branches
  // give the reference silhouette without masking the coolant return header.
  block(root,'Upper collector back web',ductWidth,.214,.014,ductX,2.354,-.392,frame,.003);
  block(root,'Upper collector front lower return',ductWidth,.062,.018,ductX,2.281,-.055,frame,.003);
  block(root,'Upper collector rolled lip',ductWidth,.018,.021,ductX,2.313,-.051,bright,.003);
  block(root,'Upper collector rear rolled lip',ductWidth,.016,.021,ductX,2.466,-.390,bright,.003);
  block(root,'Collector end cap',.019,.214,.350,ductLeft,2.354,ductZ,frame,.003);
  let edge=ductLeft;
  for(const [a,b] of [...passages.map(x=>[x-.094,x+.094]),[ductRight,ductRight]]){
    if(a-edge>.002)block(root,'Collector floor between branches',a-edge,.016,.340,(a+edge)/2,2.252,ductZ,frame,.002);
    edge=b;
  }
  // The curved return is built as inner and outer skins, with a seam down
  // each side; the radius is visible in silhouette from either camera.
  const turnOutline=(offset=0)=>{
    const p=new THREE.Shape();
    p.moveTo(2.397,2.466+offset);p.quadraticCurveTo(2.891+offset,2.466+offset,2.891+offset,2.035);
    p.lineTo(2.891+offset,1.368);p.lineTo(2.565-offset,1.368);p.lineTo(2.565-offset,2.035);
    p.quadraticCurveTo(2.565-offset,2.252-offset,2.397,2.252-offset);p.closePath();return p;
  };
  stamping(root,'Radiused return duct back cheek','curved return back',()=>turnOutline(),.014,.002,frame,0,0,-.395);
  const turnPath=new THREE.CurvePath();
  turnPath.add(new THREE.QuadraticBezierCurve3(vec(2.397,2.466,0),vec(2.891,2.466,0),vec(2.891,2.035,0)));
  turnPath.add(new THREE.LineCurve3(vec(2.891,2.035,0),vec(2.891,1.368,0)));
  const innerPath=new THREE.CurvePath();
  innerPath.add(new THREE.QuadraticBezierCurve3(vec(2.397,2.252,0),vec(2.565,2.252,0),vec(2.565,2.035,0)));
  innerPath.add(new THREE.LineCurve3(vec(2.565,2.035,0),vec(2.565,1.368,0)));
  for(const [name,path]of [['Outer radius skin',turnPath],['Inner radius skin',innerPath]]){
    const shape=cached(name,()=>{
      const points=path.getPoints(36),vertices=[],indices=[];
      for(const p of points)for(const z of [-.385,-.051])vertices.push(p.x,p.y,z);
      for(let i=0;i<points.length-1;i++){const n=2*i;indices.push(n,n+2,n+1,n+1,n+2,n+3);}
      const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(vertices,3));g.setIndex(indices);g.computeVertexNormals();return g;
    });
    const skin=metal(0x7d8d92,.65,.42,{roughnessMap:brushed,side:THREE.DoubleSide});
    part(root,name,shape,skin);
    const seam=cached(name+' rolled seam',()=>new THREE.TubeGeometry(path,64,.007,8,false));
    part(root,name+' rolled seam',seam,bright,0,0,-.044);
  }
  for(const x of [-.96,.42,1.80]){
    block(root,'Collector reinforcing saddle',.026,.216,.016,x,2.355,-.399,bright,.003);
    block(root,'Collector wall bracket',.052,.037,.715,x,2.356,-.751,frame,.003);
    block(root,'Collector wall cleat',.098,.112,.020,x,2.384,-1.113,frame,.003);
    socket(root,'Collector flange screw',.009,.005,x,2.286,-.039);
  }
  // The lower U-channel is mounted on feet and has real distribution
  // openings leading between the racks. Its cut edge is intentionally thin.
  const lowLeft=-1.801,lowRight=casingLeft,lowX=(lowLeft+lowRight)/2,lowW=lowRight-lowLeft;
  block(root,'Supply duct formed pan',lowW,.018,.272,lowX,.375,.747,frame,.003);
  block(root,'Supply duct sectioned front web',lowW,.128,.014,lowX,.442,.877,frame,.003);
  block(root,'Supply duct upper folded lip',lowW,.016,.022,lowX,.510,.877,bright,.003);
  block(root,'Supply duct left end plate',.018,.211,.270,lowLeft,.479,.747,frame,.003);
  edge=lowLeft;
  for(const [a,b]of [...passages.map(x=>[x-.104,x+.104]),[lowRight,lowRight]]){
    if(a-edge>.002)block(root,'Supply header punched rear web',a-edge,.211,.014,(a+edge)/2,.479,.617,frame,.002);
    edge=b;
  }
  for(const x of passages){
    block(root,'Supply diffuser shoe',.211,.016,.297,x,.375,.475,frame,.002);
    for(const sign of [-1,1])block(root,'Supply diffuser upright',.012,.174,.297,x+sign*.105,.455,.475,frame,.002);
  }
  // A short forward take-off joins the low header to the fan plenum;
  // there is no floating gap between the finished duct and the housing.
  block(root,'Blower discharge transition pan',.299,.018,.423,2.462,.375,.674,frame,.003);
  block(root,'Blower discharge outer cheek',.016,.128,.423,2.605,.442,.674,frame,.003);
  block(root,'Blower discharge front return',.295,.128,.014,2.460,.442,.877,frame,.003);
  block(root,'Discharge rolled lip',.301,.016,.022,2.460,.510,.877,bright,.003);
  for(const x of [-1.20,.18,1.56]){
    block(root,'Duct support foot',.048,.031,.304,x,.360,.747,charcoal,.004);
    block(root,'Folded duct joint strap',.022,.126,.020,x,.442,.888,bright,.003);
    socket(root,'Lower duct captive screw',.008,.005,x,.437,.902);
  }
  // Subtle dimensional flow filaments stay inside the open channels and
  // rack passages. Their geometry follows the connected duct route.
  function flowLine(key,points,radius=.006){
    const curve=new THREE.CatmullRomCurve3(points.map(p=>vec(...p)),false,'centripetal');
    const material=new THREE.ShaderMaterial({transparent:true,depthWrite:false,
      uniforms:{time:{value:0}},
      vertexShader:'varying float along;void main(){along=uv.x;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
      fragmentShader:'varying float along;uniform float time;void main(){float wave=pow(.5+.5*sin(along*42.-time*1.5),8.);gl_FragColor=vec4(.30,.76,.72,.14+.26*wave);#include <colorspace_fragment>}'.replace(';#include',';\n#include')
    });materials.add(material);flowMaterials.push(material);
    part(root,key,cached(key,()=>new THREE.TubeGeometry(curve,80,radius,8,false)),material);
  }
  flowLine('Continuous return flow',[[-1.72,2.357,-.205],[1.80,2.357,-.205],[2.40,2.350,-.205],
    [2.701,2.246,-.205],[2.730,1.470,-.205],[2.730,1.300,-.220]],.009);
  flowLine('Lower supply flow',[[2.320,.463,.752],[1.60,.463,.752],[-.40,.463,.752],[-1.71,.463,.752]],.008);
  for(const x of passages)flowLine('Rack passage circulation '+x,[[x,.463,.730],[x,.479,.250],
    [x,.800,-.235],[x,1.900,-.235],[x,2.350,-.224]],.005);

  function lead(parent,key,points,radius=.0041){
    const cable=cached('sensor lead/'+key,()=>new THREE.TubeGeometry(
      new THREE.CatmullRomCurve3(points.map(p=>vec(...p)),false,'centripetal'),18,radius,8,false));
    return part(parent,'Strain-relieved signal lead',cable,throat);
  }
  function newProbe(x,y,z){
    const node=new THREE.Group();
    node.name='Contact temperature probe '+(anchors.sensors.length+1);
    node.position.set(x,y,z);root.add(node);
    return node;
  }
  const shoeProfile=()=>{
    const p=new THREE.Shape(),w=.0635,h=.031,c=.008;
    p.moveTo(-w+c,-h);p.lineTo(w-c,-h);p.lineTo(w,-h+c);p.lineTo(w,h-c);
    p.lineTo(w-c,h);p.lineTo(-w+c,h);p.lineTo(-w,h-c);p.lineTo(-w,-h+c);p.closePath();
    for(const sign of [-1,1]){
      const bore=new THREE.Path();bore.absarc(sign*.047,sign*.020,.0048,0,Math.PI*2,true);
      p.holes.push(bore);
    }
    return p;
  };
  // A spring strap arches around the actual sensing sheath. Both flanges
  // return to the contact shoe and the bore underneath stays hollow.
  const bridgeProfile=()=>{
    const p=new THREE.Shape();
    p.moveTo(-.029,.008);p.lineTo(-.018,.008);p.lineTo(-.018,.020);
    p.absarc(0,.020,.018,Math.PI,0,true);
    p.lineTo(.018,.008);p.lineTo(.029,.008);p.lineTo(.029,.0055);
    p.lineTo(.015,.0055);p.lineTo(.015,.020);
    p.absarc(0,.020,.015,0,Math.PI,false);
    p.lineTo(-.015,.0055);p.lineTo(-.029,.0055);p.closePath();return p;
  };
  const bridgeBasis=new THREE.Matrix4().makeBasis(vec(0,1,0),vec(0,0,1),vec(1,0,0));
  function mountContact(node,side) {
    stamping(node,'Bevelled contact shoe','contact shoe with drilled mounting ears',shoeProfile,
      .005,.0011,bright,0,0,.001);
    for(const sign of [-1,1]){
      socket(node,'Contact shoe socket screw',.0081,.0058,sign*.047,sign*.020,.007);
    }
    // The flattened copper pad conducts heat to the sleeved contact
    // element. The connector and boot face the nearby rack upright.
    block(node,'Copper thermal contact pad',.061,.027,.008,-side*.011,0,.010,bronze,.003);
    const axis=-side*Math.PI/2;
    turned(node,'Metal sensing sheath','RTD sheath profile',[[0,-.053],[.007,-.053],
      [.0115,-.050],[.013,-.045],[.013,.017],[.011,.021],[0,.021]],
      30,bright,0,0,.021).rotation.z=axis;
    const strap=stamping(node,'Formed spring retainer','contact bridge',bridgeProfile,
      .024,.0006,frame,-side*.011-.012,0,0);
    strap.quaternion.setFromRotationMatrix(bridgeBasis);
    for(const sign of [-1,1])disc(node,'Retainer weld stud',.0039,.0028,
      -side*.011,sign*.023,.009,bright,16);
    turned(node,'Threaded cable ferrule','contact cable ferrule',
      [[0,.014],[.012,.014],[.012,.021],[.015,.023],[.015,.035],[.012,.038],[0,.038]],
      6,bronze,0,0,.021).rotation.z=axis;
    turned(node,'Connector insulation band','sensor insulator',
      [[0,.035],[.011,.035],[.013,.038],[.013,.046],[.010,.049],[0,.049]],
      24,probeBand,0,0,.021).rotation.z=axis;
    turned(node,'Ribbed cable strain relief','sensor boot',
      [[0,.047],[.0105,.047],[.012,.050],[.012,.054],[.009,.055],[.011,.057],
        [.011,.060],[.008,.061],[.009,.063],[.009,.066],[.006,.071],[.0041,.074],[0,.074]],
      24,throat,0,0,.021).rotation.z=axis;
    lead(node,'rack '+side,[[side*.072,0,.021],[side*.092,-.001,.021],
      [side*.109,-.013,.022],[side*.113,-.044,.018],[side*.113,-.089,.017],
      [side*.113,-.112,.001]]);
    const cableClip=block(node,'Stile cable saddle',.026,.012,.005,side*.113,-.071,.008,bright,.002);
    const saddleWire=cached('sensor cable retaining loop',()=>new THREE.TubeGeometry(
      new THREE.CatmullRomCurve3([vec(-.012,0,.002),vec(-.007,0,.004),
        vec(-.0055,0,.012),vec(0,0,.016),vec(.0055,0,.012),vec(.007,0,.004),vec(.012,0,.002)]),
      14,.0017,6,false));
    part(node,'Raised cable retaining loop',saddleWire,frame,cableClip.position.x,-.071,.008);
    const grommet=torus(node,'Rack harness grommet',.0066,.0023,.009,throat);
    grommet.position.x=side*.113;grommet.position.y=-.108;
  }
  // Contact shoes fasten against exposed drawer faces, above their pulls
  // and outside the plates. The cable exits toward the nearest rack stile.
  const levels=[.750,1.350,1.950];
  for(const [rack,center] of rackCenters.entries()){
    const count=perRack(sensorCount-1,rack);
    for(let i=0;i<count;i++){
      const level=count===1?[2,1,0][rack]:Math.round(i*2/(count-1));
      const y=count<=3?levels[level]:levels[0]+(levels[2]-levels[0])*i/(count-1);
      const side=(level+(rack===2?1:0))%2===0?1:-1;
      if(rack===1)detailViews.sensor.indices.push(anchors.sensors.length);
      const x=center+side*.412;
      const sensor=newProbe(x,y,.254);
      mountContact(sensor,side);
      anchors.sensors.push(vec(x+side*.042,y,.288));
    }
  }
  // The final element reads coolant leaving the cooling cabinet, where a
  // strap hugs the existing 70 mm supply line ahead of the first branch.
  const outlet=newProbe(-1.59,.573,.501);
  const strap=torus(outlet,'Outlet pipe saddle',.037,.005,0,bright);
  strap.rotation.y=Math.PI/2;
  block(outlet,'Pipe contact block',.056,.030,.050,0,.040,.003,bronze,.006);
  const neck=disc(outlet,'Hex sensor gland',.022,.026,0,.065,.003,bright,6);
  neck.rotation.x=0;
  const ferrule=disc(outlet,'Outlet probe ferrule',.014,.045,0,.093,.003,probeBand,12);
  ferrule.rotation.x=0;
  const cableEntry=turned(outlet,'Cabinet cable-entry gland','cooling cabinet probe gland',
    [[0,0],[.017,0],[.017,.008],[.013,.012],[.010,.023],[.007,.026],[0,.026]],
    6,frame,-.231,.112,-.130);
  cableEntry.rotation.z=-Math.PI/2;
  lead(outlet,'outlet',[[0,.114,.003],[-.010,.149,-.003],[-.050,.164,-.027],
    [-.128,.150,-.067],[-.178,.118,-.123],[-.201,.112,-.130],[-.228,.112,-.130]]);
  anchors.sensors.push(vec(-1.59,.666,.504));

  // Only the impellers move independently. Hardware with the same geometry
  // and finish shares an instanced draw across bays and probe stations.
  root.updateMatrixWorld(true);
  const batches=new Map(),rotorSet=new Set(rotors);
  root.traverse(o=>{
    if(!o.isMesh||rotorSet.has(o))return;
    const key=o.geometry.uuid+'/'+o.material.uuid;
    if(!batches.has(key))batches.set(key,[]);
    batches.get(key).push(o);
  });
  for(const nodes of batches.values()){
    if(nodes.length<2)continue;
    const first=nodes[0],batch=new THREE.InstancedMesh(first.geometry,first.material,nodes.length);
    batch.name=first.name;
    batch.castShadow=true;batch.receiveShadow=true;
    nodes.forEach((o,i)=>{batch.setMatrixAt(i,o.matrixWorld);o.removeFromParent();});
    batch.instanceMatrix.needsUpdate=true;batch.computeBoundingSphere();
    root.add(batch);
  }

  const suppress=['blower','supply-duct','return-duct','sensor-supply','sensor-rack','sensor-return',
    'Internal recirculating air handler','Airflow tab circulation assembly','Illustrative local temperature field'];
  let concealed = null, childCount = -1;
  function hiddenRoots(interior){
    // The sectional air handler is mounted lazily. Refresh the list when it appears.
    const current = interior.root.children.length;
    if (current !== childCount) {
      concealed = suppress.map(name=>interior.root.getObjectByName(name)).filter(Boolean);
      childCount = current;
    }
    return concealed;
  }
  let disposed=false;
  function update({time=0,detail=0}={}){
    if(disposed)return;
    const elapsed=Number.isFinite(time)?time:0,phase=Number.isFinite(detail)?detail:0;
    for(const material of flowMaterials)material.uniforms.time.value=elapsed;
    for(const [index,rotor] of rotors.entries()){
      rotor.rotation.z=.31*index+elapsed*.61+phase*.40;
    }
  }
  function dispose(){
    if(disposed)return;
    disposed=true;
    root.removeFromParent();
    root.traverse(o=>{if(o.isInstancedMesh)o.dispose();});
    root.clear();
    geometry.forEach(g=>g.dispose());materials.forEach(m=>m.dispose());finishes.forEach(t=>t.dispose());
  }
  update();
  return {root,focus,detailViews,anchors,hiddenRoots,update,dispose};
};
