/* Component inspection: physical selection is rendered in enclosure.js; this layer
 * anchors the monochrome labels and descriptions to those same moving parts. */
window.createAegisInspection = function ({ canvas, stage, getRenderer, getLanguage, reducedMotion, invalidate }) {
  const definitions = [
    ['cooling-unit','LIQUID COOLING','液冷系统','Cooling unit','冷却机柜','Cools the returning fluid and sends it back to the rack cold plates. The supply and return headers connect the whole liquid circuit.','将回流的冷却液降温，再送往各组电池架的冷板。供液与回液管路在这里汇合，形成完整循环。',['coolant-supply','coolant-return']],
    ...[1,2,3].map(n => ['rack-'+n,'ENERGY STORAGE','储能单元','Battery rack '+String(n).padStart(2,'0'),'电池架 '+String(n).padStart(2,'0'),'Houses the battery modules. Its cold plate draws heat into the liquid circuit, while guided airflow circulates around the rack.','容纳电池模组。冷板将热量传入液冷回路，定向气流则在电池架周围循环。',['cold-plate-'+n]]),
    ...[1,2,3].map(n => ['cold-plate-'+n,'HEAT TRANSFER','热量传递','Cold plate '+String(n).padStart(2,'0'),'液冷板 '+String(n).padStart(2,'0'),'A broad contact surface transfers rack heat into the coolant. Fluid enters below, travels through the plate and leaves through the upper connection.','大面积接触面将电池架的热量传给冷却液。冷却液从下方进入，流经板内通道，再由上方接口流出。',['coolant-supply','coolant-return']]),
    ['coolant-supply','LIQUID CIRCUIT','液冷回路','Coolant supply','供液管路','Carries cooled fluid from the cooling unit to the lower inlet of each rack plate. The branches distribute it across the three racks.','将冷却液从左侧机柜送往各块冷板的下方入口，支路分别连接三组电池架。',['cooling-unit','cold-plate-2']],
    ['coolant-return','LIQUID CIRCUIT','液冷回路','Coolant return','回液管路','Collects fluid leaving the upper plate outlets and routes it back to the cooling unit to release the absorbed heat.','汇集各块冷板上方流出的冷却液，送回冷却机柜，释放从电池架带走的热量。',['cold-plate-2','cooling-unit']],
    ['blower','AIR CIRCULATION','空气循环','Circulation blower','循环风机','Drives the internal air loop. The lower duct distributes supply air, and the upper return path guides it back to the blower.','推动舱内空气循环。下方风道分配送风，上方回风通道将空气引回风机。',['supply-duct','return-duct']],
    ['supply-duct','AIR DISTRIBUTION','气流分配','Supply air duct','送风风道','Distributes the blower’s discharge along the base of the racks, guiding air through the spaces around the battery cabinets.','沿电池架底部分配送风，引导空气穿过电池柜周围的通道。',['blower','sensor-supply']],
    ['return-duct','AIR CIRCULATION','空气循环','Return air duct','回风风道','Collects air above the racks and guides it back toward the blower, completing the internal circulation path.','收集电池架上方的空气，并将其引向风机，构成舱内的循环风路。',['sensor-return','blower']],
    ['sensor-supply','TEMPERATURE FEEDBACK','温度反馈','Supply-air sensor','送风温度传感器','Reads air temperature in the lower supply duct, giving the controller a view of the cooling conditions entering the racks.','读取下方送风风道的空气温度，让控制器了解进入电池架区域的送风状态。',['supply-duct']],
    ['sensor-rack','TEMPERATURE FEEDBACK','温度反馈','Rack sensor','电池架温度传感器','Reads a representative rack temperature, helping the controller follow changes in the battery area alongside the air-loop readings.','读取电池架上的代表性温度，与风路测温一起，帮助控制器了解电池区域的温度变化。',['rack-2']],
    ['sensor-return','TEMPERATURE FEEDBACK','温度反馈','Return-air sensor','回风温度传感器','Reads the upper return-air temperature. Together with the supply probe, it shows how air temperature changes through the enclosure.','读取上方回风温度。与送风探头配合，反映空气经过舱内循环后的温度变化。',['return-duct','sensor-supply']]
  ];
  const parts = definitions.map((d,i) => ({ id:d[0], code:String(i+1).padStart(2,'0'), category:[d[1],d[2]], title:[d[3],d[4]], description:[d[5],d[6]], related:d[7] }));
  const byId = new Map(parts.map(p => [p.id,p]));
  const el = id => document.getElementById(id);
  const panel = el('componentInfo'), hud = el('inspectionHud'), select = el('componentSelect');
  const point = el('inspectionPoint'), leader = el('inspectionLeader'), brackets = el('inspectionBrackets');
  const links = el('inspectionLinks');
  let available = false, active = null, pinned = false, start = null, suppressHover = false;
  let lastPanelKey = '', pointerPosition = null, hoverPoint = null;
  const index = () => getLanguage() === 'zh-Hans' ? 1 : 0;
  function setActive(id, pin = false) {
    id = available && byId.has(id) ? id : null;
    const changed = active !== id;
    active = id;
    pinned = Boolean(id && pin);
    getRenderer()?.setHoveredComponent?.(id,{immediate:reducedMotion()});
    stage.classList.toggle('inspect-active', Boolean(id));
    panel.hidden = !id;
    hud.hidden = !id;
    select.value = id || '';
    canvas.classList.toggle('part-hovered', Boolean(id));
    panel.dataset.part = id || '';
    el('closeInspection').hidden = !pinned;
    if (id) {
      const part = byId.get(id), lang = index();
      const key = id + lang;
      if (key !== lastPanelKey) {
        el('componentCategory').textContent = (lang ? '部件 ' : 'COMPONENT ') + part.code + ' / ' + part.category[lang];
        el('componentTitle').textContent = part.title[lang];
        el('componentDescription').textContent = part.description[lang];
        el('inspectionCode').textContent = part.code;
        if (!reducedMotion()) {
          el('componentTitle').animate([{opacity:0,transform:'translateY(7px)'},{opacity:1,transform:'translateY(0)'}],{duration:260,easing:'cubic-bezier(.2,.8,.2,1)'});
          el('componentDescription').animate([{opacity:0,clipPath:'inset(0 100% 0 0)'},{opacity:1,clipPath:'inset(0 0 0 0)'}],{duration:360,easing:'cubic-bezier(.2,.7,.2,1)'});
        }
        lastPanelKey = key;
      }
    }
    if (changed) invalidate();
  }
  function pick(event) {
    const bounds = canvas.getBoundingClientRect();
    return getRenderer()?.pickComponent?.((event.clientX-bounds.left)/bounds.width,(event.clientY-bounds.top)/bounds.height) || null;
  }
  function clear() { setActive(null); pointerPosition = null; hoverPoint = null; }
  function suspend() { suppressHover = true; clear(); }
  function setAvailable(value) {
    if (available === value) return;
    available = value;
    stage.classList.toggle('can-inspect', value);
    canvas.classList.toggle('inspectable', value);
    select.hidden = !value;
    if (!value) clear();
  }
  function language() {
    const lang = index(), previous = active;
    select.replaceChildren();
    const prompt = new Option(lang ? '选择部件' : 'Explore components','');
    select.append(prompt);
    for (const part of parts) select.append(new Option(part.code + ' / ' + part.title[lang],part.id));
    select.setAttribute('aria-label', lang ? '选择一个部件，查看结构和介绍' : 'Choose a component to inspect');
    el('closeInspection').textContent = lang ? '关闭' : 'Close';
    el('closeInspection').setAttribute('aria-label',lang ? '关闭部件介绍' : 'Close component inspection');
    if (previous) setActive(previous,pinned);
  }
  function update() {
    if (!active) return;
    const renderer = getRenderer(), projected = renderer?.projectComponent?.(active);
    if (!projected || !projected.visible) { hud.hidden = true; return; }
    hud.hidden = false;
    const parent = stage.getBoundingClientRect(), box = canvas.getBoundingClientRect();
    const map = p => ({x:box.left-parent.left+p.x*box.width,y:box.top-parent.top+p.y*box.height});
    const origin = map(projected);
    point.style.transform = `translate(${origin.x}px,${origin.y}px)`;
    const info = panel.getBoundingClientRect();
    const end = {x:info.left-parent.left+22,y:info.top-parent.top-10};
    // A short horizontal elbow preserves the reference's precise, measured callout.
    const bend = {x:origin.x<end.x?end.x-24:end.x+Math.min(70,Math.abs(origin.x-end.x)*.32),y:end.y};
    leader.setAttribute('points',`${origin.x},${origin.y} ${bend.x},${bend.y} ${end.x},${end.y}`);
    const b=projected.bounds;
    if (b && box.width>480) {
      const a=map({x:b.left,y:b.top}),z=map({x:b.right,y:b.bottom}),m=6,s=10;
      const x=a.x-m,y=a.y-m,r=z.x+m,t=z.y+m;
      brackets.setAttribute('d',`M${x+s},${y}H${x}V${y+s} M${r-s},${y}H${r}V${y+s} M${x},${t-s}V${t}H${x+s} M${r-s},${t}H${r}V${t-s}`);
    } else brackets.setAttribute('d','');
    const relatives = byId.get(active).related.map(id=>({id,p:renderer.projectComponent?.(id)})).filter(d=>d.p?.visible).slice(0,2);
    links.replaceChildren();
    for (const item of relatives) {
      const p=map(item.p);
      if (Math.hypot(p.x-origin.x,p.y-origin.y)<18) continue;
      const path=document.createElementNS('http://www.w3.org/2000/svg','path');
      path.setAttribute('d',`M${origin.x},${origin.y}L${p.x},${p.y} M${p.x-3},${p.y}h6 M${p.x},${p.y-3}v6`);
      links.append(path);
    }
  }
  canvas.addEventListener('pointermove',event=>{
    if (!available || event.pointerType==='touch' || event.buttons || pinned) return;
    if (suppressHover) {
      if (!pointerPosition) { pointerPosition={x:event.clientX,y:event.clientY}; return; }
      if (Math.hypot(event.clientX-pointerPosition.x,event.clientY-pointerPosition.y)<5) return;
      suppressHover=false;
    }
    // Tiny trackpad jitter must not swap a raised rack for its attached plate.
    // Measure from the last actual raycast, so deliberate movement accumulates.
    if (active && pointerPosition && Math.hypot(event.clientX-pointerPosition.x,event.clientY-pointerPosition.y)<2) return;
    pointerPosition={x:event.clientX,y:event.clientY};
    const id=pick(event);
    // Pick only when the user moves. The renderer also keeps resting hit meshes,
    // so a lifted part never repeatedly drops out from under a stationary pointer.
    if(id!==active) setActive(id);
  },{passive:true});
  canvas.addEventListener('pointerleave',()=>{if(!pinned) clear();});
  canvas.addEventListener('pointerdown',event=>{
    if(!available || !event.isPrimary) return;
    start={id:event.pointerId,x:event.clientX,y:event.clientY};
  },{passive:true});
  canvas.addEventListener('pointerup',event=>{
    if(!available || !start || start.id!==event.pointerId) return;
    if(Math.hypot(event.clientX-start.x,event.clientY-start.y)<7) {
      const id=pick(event); setActive(pinned&&id===active?null:id,true);
    }
    start=null;
  },{passive:true});
  canvas.addEventListener('pointercancel',()=>{start=null;});
  select.addEventListener('change',()=>{suppressHover=true;setActive(select.value,true);});
  el('closeInspection').addEventListener('click',clear);
  document.addEventListener('keydown',event=>{if(event.key==='Escape'&&active){clear();select.focus({preventScroll:true});}});
  window.addEventListener('scroll',()=>{if(active) suspend();},{passive:true});
  language();
  return {setAvailable,language,update,clear,suspend,get active(){return active;}};
};
