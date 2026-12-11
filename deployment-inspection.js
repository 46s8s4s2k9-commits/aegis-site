/* Three system explanations, revealed only when a projected component is inspected. */
window.createAegisDeploymentInspection = function ({stage, getLanguage}) {
  const systems = [
    {id:'air', title:['Air moves.','气流，循序而行。'], label:['Explore internal air circulation','查看内部循环风路'],
      body:['Circulation fans carry air along a dedicated internal path, around the battery racks and back through the air-handling bay.','循环风机推动气流沿独立内循环风路，流经电池架周围，再回到空气处理风室。']},
    {id:'liquid', title:['Liquid carries heat.','液冷，带走热量。'], label:['Explore the liquid cooling circuit','查看液冷回路'],
      body:['Cold plates transfer battery heat into the coolant. Supply and return lines connect the racks to the cooling unit.','冷板将电池热量传入冷却液。供液与回液管路连接电池架与冷却机组，让热量进入冷却回路。']},
    {id:'sensors', title:['Sensors listen.','感知，回应变化。'], label:['Explore temperature sensing','查看温度感知'],
      body:['Contact probes follow local temperature changes. Their distributed readings inform the controller’s next cooling adjustment.','接触式探头捕捉局部温度变化。分布式测温，为控制器的每一次冷却调整提供依据。']}
  ];
  const root=document.createElement('div');
  root.id='deploymentSystems';root.className='deployment-systems';root.hidden=true;
  const panel=document.createElement('aside');
  panel.id='deploymentSystemInfo';panel.className='deployment-system-info';panel.hidden=true;
  panel.setAttribute('aria-labelledby','deploymentSystemTitle');panel.setAttribute('aria-live','polite');
  const title=document.createElement('h3');title.id='deploymentSystemTitle';
  const description=document.createElement('p');
  const close=document.createElement('button');close.type='button';close.className='deployment-system-close';
  panel.append(close,title,description);
  const buttons=systems.map(system=>{
    const button=document.createElement('button');button.type='button';button.className='deployment-system-point';
    button.dataset.system=system.id;button.setAttribute('aria-controls',panel.id);button.setAttribute('aria-expanded','false');
    const icon=document.createElement('span');icon.setAttribute('aria-hidden','true');button.append(icon);root.append(button);
    return button;
  });
  root.append(panel);stage.append(root);
  let active=-1,pinned=false,available=false,context='',state=null,leaveTimer=0,suppressUntil=0,restoringFocus=false;
  const languageIndex=()=>getLanguage()==='zh-Hans'?1:0;
  const stopLeave=()=>{clearTimeout(leaveTimer);leaveTimer=0;};
  function layout(){
    if(active<0)return;
    const box=stage.getBoundingClientRect(),heading=document.getElementById('deploymentTitle').getBoundingClientRect();
    const narrow=box.width<760,margin=narrow?24:Math.max(24,heading.left-box.left);
    const modelLeft=(state?.bounds?.left??.365)*box.width;
    const clearWidth=modelLeft-margin-20;
    const width=narrow?Math.min(350,box.width-48):Math.min(340,Math.max(245,clearWidth),box.width-48);
    panel.style.width=width+'px';
    let top=heading.bottom-box.top+(narrow?19:27);
    const height=panel.offsetHeight;
    top=Math.min(top,box.height-height-22);
    panel.style.left=margin+'px';panel.style.top=Math.max(74,top)+'px';
  }
  function clear(restore=false){
    if (active < 0) return;
    const previous=active;stopLeave();active=-1;pinned=false;panel.hidden=true;
    buttons.forEach(button=>{button.setAttribute('aria-expanded','false');button.classList.remove('active');});
    if(restore&&previous>=0&&!buttons[previous].hidden){restoringFocus=true;buttons[previous].focus({preventScroll:true});restoringFocus=false;}
  }
  function show(index,pin=false){
    if(!available||buttons[index].hidden)return;
    stopLeave();active=index;pinned=pin;
    buttons.forEach((button,i)=>{button.setAttribute('aria-expanded',String(i===active));button.classList.toggle('active',i===active);});
    const system=systems[index],lang=languageIndex();
    title.textContent=system.title[lang];description.textContent=system.body[lang];panel.hidden=false;layout();
  }
  function scheduleLeave(){
    stopLeave();if(pinned)return;
    leaveTimer=setTimeout(()=>{
      if(!panel.matches(':hover')&&document.activeElement!==buttons[active]&&!panel.contains(document.activeElement))clear();
    },160);
  }
  buttons.forEach((button,index)=>{
    // Pointer motion expresses intent; layout moving beneath a still cursor does not.
    button.addEventListener('pointermove',event=>{
      if(event.pointerType==='mouse'&&performance.now()>suppressUntil&&!pinned)show(index);
    });
    button.addEventListener('pointerleave',scheduleLeave);
    button.addEventListener('focus',()=>{if(!restoringFocus)show(index);});
    button.addEventListener('blur',scheduleLeave);
    button.addEventListener('click',()=>{if(active===index&&pinned)clear();else show(index,true);});
  });
  panel.addEventListener('pointerenter',stopLeave);panel.addEventListener('pointerleave',scheduleLeave);
  panel.addEventListener('focusout',scheduleLeave);
  close.addEventListener('click',()=>clear(true));
  document.addEventListener('pointerdown',event=>{if(active>=0&&!root.contains(event.target))clear();});
  document.addEventListener('keydown',event=>{if(event.key==='Escape'&&active>=0){event.preventDefault();clear(true);}});
  window.addEventListener('scroll',()=>{suppressUntil=performance.now()+200;clear();},{passive:true});
  function language(){
    const lang=languageIndex();buttons.forEach((button,i)=>button.setAttribute('aria-label',systems[i].label[lang]));
    close.textContent=lang?'关闭':'Close';close.setAttribute('aria-label',lang?'关闭系统介绍':'Close system explanation');
    if(active>=0)show(active,pinned);
  }
  window.addEventListener('aegis:language',language);
  function visible(point){return point&&point.visible!==false&&Number.isFinite(point.x)&&Number.isFinite(point.y)&&point.x>.045&&point.x<.955&&point.y>.16&&point.y<.92;}
  function nearest(points,target){
    return points.filter(visible).sort((a,b)=>(a.x-target.x)**2+(a.y-target.y)**2-((b.x-target.x)**2+(b.y-target.y)**2))[0];
  }
  function update(next,enabled){
    state=next;
    const nextContext=(state?.variant||'')+':'+((state?.detail?.weight||0)>.2?state.detail.kind:'wide');
    available=Boolean(enabled&&state?.phase==='open'&&state.opening>.98);
    if(context!==nextContext){suppressUntil=performance.now()+250;clear();}
    if(!available)clear();context=nextContext;root.hidden=!available;
    if(!available)return;
    const anchors=state.anchors||{},detail=state.detail,macro=(detail?.weight||0)>.2?detail.kind:null;
    const fans=anchors.fans||[],sensors=anchors.sensors||[];
    const fan=nearest(fans,{x:.67,y:.60});
    const selected=(detail?.kind==='sensor'?detail.indices||[]:[]).map(i=>sensors[i]).filter(Boolean);
    const sensor=nearest(selected.length?selected:sensors,{x:.56,y:.62});
    const points=[macro==='sensor'?null:fan,macro?null:anchors.liquid,macro==='fan'?null:sensor];
    points.forEach((point,index)=>{
      const button=buttons[index];button.hidden=!visible(point);
      if(!button.hidden){button.style.left=point.x*100+'%';button.style.top=point.y*100+'%';}
      if(button.hidden&&active===index)clear();
    });
    // Small screens can project neighbouring systems into the same tap target.
    // Keep the selected component and suppress only the colliding passive marker.
    const placed=[];
    for(const index of [active,0,1,2].filter((value,index,list)=>value>=0&&list.indexOf(value)===index)){
      const button=buttons[index];if(button.hidden)continue;
      const point=points[index],x=point.x*stage.clientWidth,y=point.y*stage.clientHeight;
      if(placed.some(other=>Math.hypot(other.x-x,other.y-y)<44)){button.hidden=true;continue;}
      placed.push({x,y});
    }
    if(active>=0)layout();
  }
  language();return {update,clear(){suppressUntil=performance.now()+250;clear();},language};
};
