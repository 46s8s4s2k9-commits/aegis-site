/* Screen-space atmospheric scattering, driven by time rather than scroll distance.
 * The ground ribbons follow the renderer's projected contact points. */
'use strict';
window.createAegisAtmosphere = function ({canvas, stage}) {
  const ctx = canvas?.getContext('2d', {alpha:true});
  if (!ctx || !stage) return {resize(){}, draw(){}, dispose(){}};
  const clamp = (x, a=0, b=1) => Math.max(a, Math.min(b, x));
  const smooth = (a,b,x) => { const t=clamp((x-a)/(b-a)); return t*t*(3-2*t); };
  const fract = x => x-Math.floor(x);
  const hash = (x,y=0) => fract(Math.sin(x*127.1+y*311.7+18.37)*43758.5453);
  let width=0,height=0,ratio=0,dead=false;
  const grains=Array.from({length:180},(_,i)=>({
    x:hash(i+11),y:hash(i+359),z:hash(i+151),phase:hash(i+683),length:hash(i+37)
  }));
  const rain=Array.from({length:300},(_,i)=>({
    x:hash(i+840),y:hash(i+1221),depth:hash(i+609),phase:hash(i+777)
  }));

  const sheet = new Image();
  sheet.src = 'assets/weather-ribbons.webp';
  function resize() {
    if(dead)return;
    const w=Math.max(1,stage.clientWidth),h=Math.max(1,stage.clientHeight);
    const d=Math.min(window.devicePixelRatio||1,1,Math.sqrt(900000/(w*h)));
    if(w===width&&h===height&&d===ratio)return;
    width=w;height=h;ratio=d;
    canvas.width=Math.round(w*d);canvas.height=Math.round(h*d);
    ctx.setTransform(d,0,0,d,0,0);
  }

  function ribbons(row, time, strength, ground, terrainVisible, detail, coastal) {
    if (!sheet.complete || !sheet.naturalWidth) return;
    const nearSpeed=coastal ? .038 : .060;
    // Two distant veils, then three thinner near-ground streams. The front
    // streams pass across the skid line rather than covering the entire body.
    for(let i=0;i<5;i++) {
      const near=i>1;
      if(near&&terrainVisible<.001)continue;
      const pace=near?nearSpeed*(1+(i-2)*.25):nearSpeed*.24;
      const phase=fract(time*pace+i*.291);
      const span=width*(near?.72:1.10);
      const x=phase*(width+span)-span;
      const y=near ? height*(ground+.007+(i-2)*.025) : height*(.405+i*.038);
      const tall=height*(near ? (coastal?.105:.15) : .095);
      const gust=.68+.32*Math.sin(time*(coastal?.23:.37)+i*2.3);
      ctx.globalAlpha=strength*(near?(coastal?.19:.27):(coastal?.12:.18))*gust*(near?terrainVisible:1)*(1-detail*(near?.48:.72));
      ctx.drawImage(sheet,0,(row+i%2)*112,512,112,x,y-tall*.56,span,tall);
      // A second low-density sheet prevents an obvious empty interval between gusts.
      ctx.globalAlpha*=.55;
      const other=fract(phase+.5)*(width+span)-span;
      ctx.drawImage(sheet,0,(row+(i+1)%2)*112,512,112,other,y-tall*.44,span,tall*.85);
    }
    ctx.globalAlpha=1;
  }

  function fallingRain(time, strength, detail) {
    const area=clamp(width*height/(1440*900),.45,1.25);
    const count=Math.round(220*area);
    const wind=.33+.05*Math.sin(time*.24);
    for(let layer=0;layer<3;layer++) {
      ctx.lineWidth=[.5,.65,1.0][layer];
      ctx.strokeStyle=`rgba(211,227,234,${strength*[.085,.14,.17][layer]*(1-detail*.80)})`;
      ctx.beginPath();
      for(let i=0;i<count;i++) {
        const r=rain[i];
        const band=r.depth<.47?0:r.depth<.91?1:2;
        if(band!==layer)continue;
        const speed=.25+r.depth*.60;
        // One shared wind direction, different fall speeds: depth without a
        // fixed rain texture sliding over the product.
        const py=fract(r.y+time*speed);
        const px=fract(r.x+time*speed*wind*.42);
        const x=px*(width+70)-35,y=py*(height+80)-40;
        const length=(5+r.depth*r.depth*30)*Math.min(1.15,height/760);
        ctx.moveTo(x,y);ctx.lineTo(x+length*wind,y+length);
      }
      ctx.stroke();
    }
  }

  function blownGrit(time, strength, ground, terrainVisible, detail) {
    const count=Math.round(100*clamp(width/1440,.45,1.3));
    ctx.lineCap='round';
    for(let layer=0;layer<2;layer++) {
      ctx.strokeStyle=`rgba(227,199,151,${strength*(layer?.19:.11)*(1-detail*.65)})`;
      ctx.lineWidth=layer?.9:.55;ctx.beginPath();
      for(let i=0;i<count;i++) {
        const p=grains[i],near=p.z>.76;
        if(Number(near)!==layer || near&&terrainVisible<.01)continue;
        const speed=.045+p.z*.13;
        const x=fract(p.x+time*speed)*(width+28)-14;
        const y=height*((near?ground+.03:.43)+p.y*(near?.22:.18))+
          Math.sin(time*(.5+p.z)+p.phase*9)*height*.007;
        const length=near?1.5+p.length*4:.5+p.length*1.1;
        ctx.moveTo(x,y);ctx.lineTo(x+length,y-length*.16);
      }
      ctx.stroke();
    }
    ctx.lineCap='butt';
  }

  function splashes(time, strength, ground, terrainVisible, detail) {
    if(terrainVisible<.01||detail>.55)return;
    ctx.lineWidth=.65;
    const count=width<760?11:18;
    for(let i=0;i<count;i++) {
      const p=grains[i+119],life=fract(time*(.45+p.z*.65)+p.phase);
      if(life>.24)continue;
      const t=life/.24,x=(.04+p.x*.92)*width;
      const y=(ground+.035+p.y*.20)*height;
      const size=(1+p.z*2)*(1+t);
      ctx.strokeStyle=`rgba(207,220,226,${strength*.16*(1-t)*terrainVisible})`;
      ctx.beginPath();ctx.moveTo(x-size,y-size*.7);ctx.lineTo(x,y);
      ctx.lineTo(x+size*.8,y-size*.9);ctx.stroke();
    }
  }

  function draw({coast=0,weight=0,time=0,detail=0,contacts=[],bounds=null,reducedMotion=false}={}) {
    if(dead)return;
    resize();ctx.clearRect(0,0,width,height);
    const field=clamp(Number(weight)||0);
    if(field<.002)return;
    const sea=clamp(Number(coast)||0),macro=clamp(Number(detail)||0);
    const seconds=reducedMotion?13:Math.max(0,Number(time)||0);
    const feet=contacts.filter(p=>p&&Number.isFinite(p.y)).map(p=>p.y);
    const rawGround=feet.length?Math.max(...feet):Number.isFinite(bounds?.bottom)?bounds.bottom:.83;
    const ground=clamp(rawGround,.52,1.30);
    const terrainVisible=1-smooth(.99,1.14,ground);
    ctx.globalCompositeOperation='source-over';
    if(sea<.999) {
      ribbons(0,seconds,field*(1-sea),ground,terrainVisible,macro,false);
      if(!reducedMotion)blownGrit(seconds,field*(1-sea),ground,terrainVisible,macro);
    }
    if(sea>.001) {
      ribbons(2,seconds,field*sea*.83,ground,terrainVisible,macro,true);
      if(!reducedMotion) {
        fallingRain(seconds,field*sea,macro);
        splashes(seconds,field*sea,ground,terrainVisible,macro);
      }
    }
    ctx.globalAlpha=1;
  }
  resize();
  return {resize,draw,dispose(){dead=true;ctx.clearRect(0,0,width,height);}};
};
