document.addEventListener('DOMContentLoaded', () => {
  'use strict';
  const words = {
    en: {
      sectionName: 'Thermal systems', kicker: 'Energy storage systems',
      titleTop: 'Battery', titleBottom: 'cooling',
      rotateHint: 'Hover to inspect · drag to rotate', touchHint: 'Tap to inspect · drag to rotate',
      play: 'Play tour', pause: 'Pause tour', replay: 'Replay tour',
      home: 'AEGIS home',
      canvas: 'Cutaway of an AEGIS battery storage cabinet.',
      rotateCanvas: 'AEGIS cabinet interior. Drag or use the arrow keys to rotate. Press Home for the front view.',
      systems: ['Internal airflow', 'Coolant circuit', 'Temperature sensors'],
      details: [
        ['Cabinet interior', 'The battery racks share a cooling unit. Each rack has its own cold plate.'],
        ['Internal airflow', 'Fans circulate air around the racks. Ducts carry the air back to the fan bay.'],
        ['Liquid cooling', 'Coolant absorbs heat in the rack cold plates and carries it back to the cooling unit.'],
        ['Temperature sensing', 'Probes on the racks and coolant lines measure temperature at several points inside the cabinet.'],
        ['Explore in 3D', 'Rotate the cabinet and inspect its cooling components.'],
      ],
      deploymentAudience: {pro: 'Designed for solar storage in hot, dry inland climates.', 'pro-max': 'Designed for hot, humid coastal and island sites.'},
      deploymentHardware: 'Pro Max adds circulation fans and temperature probes to the Pro layout.',
      poster: 'AEGIS battery storage cabinet with four service doors.',
      interiorPoster: 'Cabinet cutaway showing the battery racks, cold plates and cooling unit.',
      stills: {wide: 'cabinet overview', sensor: 'temperature probe detail', fan: 'circulation fan detail'}
    },
    'zh-Hans': {
      sectionName: '热管理系统', kicker: '储能系统',
      titleTop: '电池', titleBottom: '冷却系统',
      rotateHint: '悬停查看部件 · 拖动旋转', touchHint: '点按查看部件 · 拖动旋转',
      play: '播放导览', pause: '暂停导览', replay: '重新播放导览',
      home: 'AEGIS 首页',
      canvas: 'AEGIS 储能柜内部结构。',
      rotateCanvas: 'AEGIS 储能柜内部结构。拖动或使用方向键旋转，按 Home 键恢复正面视角。',
      systems: ['柜内气流', '液冷回路', '温度传感器'],
      details: [
        ['储能柜内部结构', '各电池架共用一台冷却机组，每个电池架都配有独立的液冷板。'],
        ['柜内气流', '风机驱动空气流经电池架周围，再经风道返回风机舱。'],
        ['液冷回路', '冷却液在电池架的冷板内吸收热量，再将热量带回冷却机组。'],
        ['温度监测', '安装在电池架和冷却管路上的探头测量柜内多个位置的温度。'],
        ['探索三维模型', '旋转储能柜，查看内部冷却部件。'],
      ],
      deploymentAudience: {pro: '面向炎热干燥的内陆光伏储能站设计。', 'pro-max': '面向炎热潮湿的沿海及海岛储能站设计。'},
      deploymentHardware: '与 Pro 相比，Pro Max 的设计增加了循环风机和测温点。',
      poster: '配有四扇检修门的 AEGIS 储能柜。',
      interiorPoster: '储能柜剖视图，可见电池架、液冷板和冷却机组。',
      stills: {wide: '储能柜全貌', sensor: '温度探头特写', fan: '循环风机特写'}
    }
  };
  const el = (id) => document.getElementById(id);
  const canvas = el('enclosure');
  const poster = el('poster');
  const openingCopy = el('openingCopy');
  const stillIntro = el('stillIntro');
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const clamp = (value) => Math.min(1, Math.max(0, value));
  const INSPECTION_STOP = 1;
  const CABINET_CLOSED = 1.301;
  const PRO_ARRIVAL_STOP = 1.78;
  const PRO_DEPARTURE_STOP = 2.705;
  const PRO_MAX_ARRIVAL_STOP = 3.8;
  const END = 5.40;
  // Each stop pairs tour progress with cumulative visible cabinet change.
  // Sampled between stops from the desktop and portrait model renders with ambient animation frozen.
  const sectionMotion = [
    [0, 0], [0.49, 60], [0.66, 96], [0.79, 126], [0.91, 135],
    [INSPECTION_STOP, 146], [PRO_ARRIVAL_STOP, 219], [2.085, 377], [2.38, 534], [PRO_DEPARTURE_STOP, 735],
    [PRO_MAX_ARRIVAL_STOP, 896], [4.105, 1036], [4.4, 1176], [4.725, 1363], [END, 1518],
  ];
  // Elapsed milliseconds at the authored stages of each transition.
  const handoffTimings = [
    [[INSPECTION_STOP, 0], [CABINET_CLOSED, 3000], [PRO_ARRIVAL_STOP, 4000]],
    [[PRO_DEPARTURE_STOP, 0], [PRO_MAX_ARRIVAL_STOP, 3000]],
  ];
  const travelPoints = [[0,0],[.58,1.1136],[.72,2.5536],[.86,3.9936],[.96,4.7616],[1.03,5.5296],[1.30,6.048],[END,14.248]];
  function interpolatePath(points, value, from, to) {
    const next = points.findIndex(point => point[from] >= value);
    const index = next < 0 ? points.length - 1 : Math.max(1, next);
    const a = points[index - 1], b = points[index];
    const fraction = clamp((value - a[from]) / (b[from] - a[from]));
    return a[to] + fraction * (b[to] - a[to]);
  }
  const travel = p => interpolatePath(travelPoints, p, 0, 1);
  const untravel = y => interpolatePath(travelPoints, y, 1, 0);
  const cabinetChangeAt = p => interpolatePath(sectionMotion, p, 0, 1);
  const scrollAt = p => travel(p) / travel(END) * scrollDistance;
  const progressAt = y => sequence(untravel(y / scrollDistance * travel(END)));
  const sequence = value => Math.min(END, Math.max(0, value));
  const lang = 'en';
  let renderer = null;
  let enabled = false;
  let fallbackActive = false;
  let pendingFrame = 0;
  let playing = false;
  let playbackStart = 0;
  let playbackFrom = 0;
  let playbackScroll = 0;
  let progress = 0;
  let lastFrameTime = 0;
  let scrollDistance = 1, layoutWidth = 0, lastScrollFraction = 0;
  let lastRenderTime = -Infinity;
  let lastRenderProgress = -1;
  let storyProgress = -1;
  let journeyBottom = Infinity;
  let sectionScrollStops = [];
  let detailIndex = -1;
  let copyArrival = null;
  let canRotate = false;
  let pointer = null;
  const orbit = { yaw: 0, pitch: 0 };
  const desiredOrbit = { yaw: 0, pitch: 0 };
  const stage = el('stage');
  const journey = el('journey');
  const product = el('product');
  const annotations = [el('airLabel'), el('liquidLabel'), el('sensorLabel')];
  let staticVariant = 'pro', staticView = 'wide';
  const viewData=JSON.parse(el('deploymentViews').textContent);
  let landscapeSize = '';
  const weatherCanvas = el('weatherCanvas');
  let atmosphere = null;
  let loadingModel = null;
  let contextLost = false;
  let modelFailed = false, tour = null, tourFailed = false;
  let focusModel = false, modelScripts = null;
  function leaveInspection() {
    focusModel = false;
    if (!renderer || tourFailed) return;
    inspection.setAvailable(false);
    setRotationEnabled(false);
    renderer.dispose();
    renderer = null;
    canvas.hidden = true;
    lastRenderProgress = -1;
  }
  const inspectButton = el('inspectModel');
  let weatherTime=0;
  const inspection = window.createAegisInspection({canvas,stage,getRenderer:()=>renderer,getLanguage:()=>lang,
    reducedMotion:()=>motion.matches,invalidate:()=>{lastRenderProgress=-1;queue();}});
  const deploymentInspection=window.createAegisDeploymentInspection({stage,getLanguage:()=>lang});
  function smooth(start, end, value) {
    const fraction = clamp((value - start) / (end - start));
    return fraction * fraction * (3 - 2 * fraction);
  }
  function updateStory() {
    storyProgress = progress;
    openingCopy.inert = enabled && !motion.matches && progress >= .32;
    const center = smooth(.23, .38, progress);
    stage.style.setProperty('--center', center.toFixed(4));
    const opening = smooth(.355, .47, progress) * (1 - smooth(.59, .72, progress));
    stage.style.setProperty('--opening', opening.toFixed(4));
    const comparison = smooth(1.30, 1.48, progress);
    stage.style.setProperty('--comparison', comparison.toFixed(5));
    stage.classList.toggle('deployed', progress > 1.30);
    stage.style.setProperty('--field', smooth(1.32,1.47,progress).toFixed(5));
    stage.style.setProperty('--inspect-layout', (enabled ? smooth(.63, .72, progress) : 0).toFixed(4));
    stage.style.setProperty('--model-scale', (1 + .10 * center).toFixed(4));
    stage.style.setProperty('--hero-opacity', (1 - smooth(.22, .33, progress)).toFixed(4));
    stage.style.setProperty('--hero-shift', (-25 * center).toFixed(1) + 'px');
    const exploring = progress >= .96 && progress <= 1.03;
    const opacity = exploring ? 1 : smooth(.32, .39, progress) * (1 - smooth(.95, .96, progress));
    el('detailCopy').classList.toggle('is-exploring', exploring);
    stage.style.setProperty('--detail-opacity', opacity.toFixed(4));
    el('detailCopy').hidden = opacity === 0;
    el('detailCopy').setAttribute('aria-hidden', String(opacity < .05));
    const index = exploring ? 4 : progress < .58 ? 0 : progress < .72 ? 1 : progress < .86 ? 2 : 3;
    if (index !== detailIndex) {
      detailIndex = index;
      el('detailTitle').textContent = words[lang].details[index][0];
      el('detailDescription').textContent = words[lang].details[index][1];
      copyArrival?.cancel();
      if (!motion.matches && progress >= .72 && progress < 1.03) {
        copyArrival = el('detailCopy').animate?.([{transform:'translateY(12px)'},{transform:'translateY(0)'}],
          {duration:420,easing:'cubic-bezier(.2,.7,.2,1)'});
      }
    }
  }
  function updateAnnotations() {
    if (progress > 1.025) { annotations.forEach(label=>label.style.opacity='0'); return; }
    if (progress < .60) { annotations.forEach(label => label.style.opacity = '0'); return; }
    const positions = (renderer || tour)?.projectAnchors?.();
    const explore = smooth(.96,.995,progress);
    const reveal = [
      Math.max(smooth(.60,.68,progress)*(1-smooth(.72,.76,progress)),explore),
      Math.max(smooth(.72,.76,progress)*(1-smooth(.86,.89,progress)),explore),
      smooth(.86,.895,progress)
    ];
    const productWidth = product.clientWidth;
    for (const [i, key] of ['air', 'liquid', 'sensors'].entries()) {
      const point = positions?.[key];
      const label = annotations[i];
      const visible = Boolean(point && point.visible !== false && Number.isFinite(point.x) && Number.isFinite(point.y)
        && point.x > .025 && point.x < .975 && point.y > .025 && point.y < .975);
      label.style.opacity = visible ? reveal[i].toFixed(3) : '0';
      if (visible) {
        label.style.left = (clamp(point.x) * 100).toFixed(2) + '%';
        label.style.top = (clamp(point.y) * 100).toFixed(2) + '%';
        label.classList.toggle('flip', (1 - point.x) * productWidth < 190);
      }
    }
    // Rotating the system can project labels onto one another. Keep the clearest
    // label in each space instead of covering the model with overlapping text.
    const visibleLabels = annotations.filter(label => Number(label.style.opacity) >= .05);
    if (!visibleLabels.length) return;
    const copy = el('detailCopy').getBoundingClientRect();
    const bounds = visibleLabels.map(label => [label, label.querySelector('span').getBoundingClientRect()]);
    const occupied = [];
    for (const [label, rect] of bounds) {
      const overlaps = (other) => rect.left < other.right + 5 && rect.right > other.left - 5
        && rect.top < other.bottom + 5 && rect.bottom > other.top - 5;
      if (rect.left < 8 || rect.right > innerWidth - 8 || rect.bottom > innerHeight - 45 || overlaps(copy)
        || occupied.some(overlaps)) label.style.opacity = '0';
      else occupied.push(rect);
    }
  }

  function frameLandscapes() {
    const w=stage.clientWidth,h=stage.clientHeight;
    for(const [id,sourceHorizon] of [['desertLandscape',.365],['coastLandscape',.42],['desertGround',.365],['coastGround',.42]]){
      const img=el(id),nw=img.naturalWidth||1672,nh=img.naturalHeight||941;
      const scale=Math.max(w/nw,h/nh,h*.36/(nh*sourceHorizon),h*.64/(nh*(1-sourceHorizon)));
      img.style.width=nw*scale+'px';img.style.height=nh*scale+'px';
      img.style.left=(w-nw*scale)*.5+'px';img.style.top=(h*.36-nh*scale*sourceHorizon)+'px';
    }
    atmosphere?.resize();
  }
  function paintWeather(coast,weight,state=null) {
    if (!weight || !renderer || fallbackActive || motion.matches) return;
    if (!atmosphere) atmosphere = window.createAegisAtmosphere?.({canvas:weatherCanvas,stage});
    atmosphere?.draw({coast,weight,time:weatherTime,detail:state?.detail?.weight||0,
      contacts:state?.contacts,bounds:state?.bounds,reducedMotion:motion.matches});
  }
  function staticProgress() {
    return ({wide:2.38,sensor:2.085,fan:2.705})[staticView]+(staticVariant==='pro'?0:2.02);
  }
  function staticState() {
    const portrait=matchMedia('(orientation:portrait)').matches;
    const group=viewData[portrait?'portrait':'desktop'],value=group[staticVariant==='pro'?'pro':'max'][staticView];
    const w=stage.clientWidth,h=stage.clientHeight,k=Math.min(w/group.width,h/group.height),x=(w-group.width*k)/2,y=(h-group.height*k)/2;
    const m=new DOMMatrix().translate(x,y).scale(k).multiply(new DOMMatrix(value.optics.groundMatrix3d)).scale(1/k).translate(-x,-y);
    // Posters use object-fit:contain, so their calibrated points need the same letterboxing.
    const mapPoint=point=>point&&({...point,x:(x+point.x*group.width*k)/w,y:(y+point.y*group.height*k)/h});
    // Exact return-header projection from the unchanged overview camera (world -.75,2.102,.501).
    const liquid=portrait?{x:.38124333190624254,y:.6195101438647351}:{x:.5778435693462102,y:.5133331147107989};
    const anchors={fans:value.anchors.fans.map(mapPoint),sensors:value.anchors.sensors.map(mapPoint),
      liquid:staticView==='wide'?mapPoint({...liquid,visible:true}):null};
    const bounds={left:(x+value.bounds.left*group.width*k)/w,right:(x+value.bounds.right*group.width*k)/w,
      top:(y+value.bounds.top*group.height*k)/h,bottom:(y+value.bounds.bottom*group.height*k)/h};
    return {...value,variant:staticVariant==='pro'?'pro':'pro-max',opening:1,phase:'open',anchors,bounds,
      sensors:anchors.sensors,fans:anchors.fans,optics:{...value.optics,groundMatrix3d:Array.from(m.toFloat64Array())}};
  }
  function setOptics(optics) {
    const far=optics?.far||{scale:1,tx:0,ty:0},w=stage.clientWidth,h=stage.clientHeight;
    el('landscapeFar').style.transform=`translate(${far.tx*w}px,${far.ty*h}px) scale(${far.scale})`;
    // Perspective supplies the depth. Keep source detail intact during close-ups.
    el('landscapeFar').style.filter='none';
    el('landscapeGround').style.transform=optics?.groundMatrix3d?`matrix3d(${optics.groundMatrix3d.join(',')})`:'none';
    el('landscapeGround').style.filter='none';
  }
  function updateDeployment() {
    const visible=progress>1.30;
    if (!visible && el('deploymentCopy').hidden) return;
    if ((!tour || renderer) && progress > 1.08) loadLandscape('desert');
    if ((!tour || renderer) && progress > 3.05) loadLandscape('coast');
    const field=smooth(1.30,1.48,progress),coast=smooth(3.36,3.54,progress);
    el('deploymentEnvironments').hidden=!visible;
    el('deploymentCopy').hidden=!visible;
    el('deploymentEnvironments').style.opacity=field.toFixed(4);
    el('coastLandscape').style.opacity=el('coastGround').style.opacity=coast.toFixed(4);
    el('desertGround').style.opacity=(1-coast).toFixed(4);
    weatherCanvas.style.opacity=field.toFixed(4);
    if(!visible){
      paintWeather(0,0);stage.style.setProperty('--macro','0');stage.classList.remove('macro-view');
      deploymentInspection.update(null,false);return;
    }
    const name=progress<3.44?'pro':'pro-max';
    const state=fallbackActive?staticState():(renderer || tour)?.projectDeployment?.();
    const usable=Boolean(state&&state.variant===name&&progress<=5.40);
    const weight=state?.detail?.weight||0;
    stage.style.setProperty('--macro',weight.toFixed(4));
    stage.classList.toggle('macro-view',weight>.2);
    setOptics(state?.optics);
    const titleTransition=1-smooth(3.36,3.44,progress)*(1-smooth(3.44,3.54,progress));
    el('deploymentCopy').style.opacity=(smooth(1.39,1.53,progress)*titleTransition).toFixed(4);
    const title = name==='pro'?'AEGIS Pro':'AEGIS Pro Max';
    if (el('deploymentTitle').textContent !== title) el('deploymentTitle').textContent = title;
    // Introduce the use case after the product arrives; keep it readable through close-ups.
    const local=progress-(name==='pro'?0:2.02);
    const reveal=fallbackActive||motion.matches?1:smooth(1.53,1.66,local);
    const hardwareReveal=fallbackActive||motion.matches?1:smooth(1.65,1.78,local);
    const audience=el('deploymentAudience'),hardware=el('deploymentHardware');
    const audienceText=words[lang].deploymentAudience[name];
    if(audience.textContent!==audienceText)audience.textContent=audienceText;
    if(hardware.textContent!==words[lang].deploymentHardware)hardware.textContent=words[lang].deploymentHardware;
    audience.style.setProperty('--reveal',reveal.toFixed(4));
    audience.setAttribute('aria-hidden',String(reveal<.05));
    hardware.hidden=name!=='pro-max';
    hardware.style.setProperty('--reveal',hardwareReveal.toFixed(4));
    hardware.setAttribute('aria-hidden',String(name!=='pro-max'||hardwareReveal<.05));
    deploymentInspection.update(state,usable&&!playing);
    paintWeather(coast,field,state);
  }
  function updateStaticPoster() {
    const key=staticVariant==='pro'?'pro':'max',detail=staticView==='wide'?'':staticView+'-';
    poster.src=`assets/deployment-${key}-${detail}${matchMedia('(orientation:portrait)').matches?'portrait':'poster'}.webp?v=clarity-3`;
    const model = staticVariant === 'pro' ? 'AEGIS Pro' : 'AEGIS Pro Max';
    poster.alt = model + ' ' + words[lang].stills[staticView];
  }
  function selectStaticVariant(name,view=staticView) {
    staticVariant=name;staticView=view;progress=staticProgress();
    document.querySelectorAll('[data-variant]').forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.variant===name)));
    document.querySelectorAll('[data-view]').forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.view===view)));
    el('staticViewChoice').value=name+':'+view;
    lastRenderProgress=-1;updateStaticPoster();updateStory();
    if(enabled)queue();else updateDeployment();
  }

  function endDrag() {
    if (pointer && canvas.hasPointerCapture?.(pointer.id)) canvas.releasePointerCapture(pointer.id);
    pointer = null;
    canvas.classList.remove('dragging');
  }
  function setRotationEnabled(value) {
    const label = words[lang][value ? 'rotateCanvas' : 'canvas'];
    if (value === canRotate && canvas.getAttribute('aria-label') === label) return;
    if (canRotate !== value) {
      canRotate = value;
      canvas.classList.toggle('rotatable', value);
      if (value) {
        canvas.tabIndex = 0;
        canvas.setAttribute('aria-keyshortcuts', 'ArrowLeft ArrowRight ArrowUp ArrowDown Home');
      } else {
        endDrag();
        canvas.removeAttribute('tabindex');
        canvas.removeAttribute('aria-keyshortcuts');
        if (document.activeElement === canvas) canvas.blur();
      }
    }
    el('hint').hidden = !enabled || !value;
    const hint = value ? words[lang][matchMedia('(hover: none)').matches ? 'touchHint' : 'rotateHint'] : '';
    if (el('hintText').textContent !== hint) el('hintText').textContent = hint;
    canvas.setAttribute('aria-label', label);
  }
  function clearOrbit() {
    orbit.yaw = desiredOrbit.yaw = 0;
    orbit.pitch = desiredOrbit.pitch = 0;
  }

  function language() {
    document.documentElement.lang = lang;
    for (const key of ['sectionName', 'kicker', 'titleTop', 'titleBottom']) {
      el(key).textContent = words[lang][key];
    }
    el('home').setAttribute('aria-label', words[lang].home);
    canvas.setAttribute('aria-label', words[lang].canvas);
    if (fallbackActive) updateStaticPoster();
    else poster.alt = words[lang].poster;
    annotations.forEach((label, i) => { label.querySelector('span').textContent = words[lang].systems[i]; });
    detailIndex = -1;
    updateStory();
    playbackLabel();
    setRotationEnabled(canRotate);
    inspection.language();
    updateDeployment();
    window.dispatchEvent(new CustomEvent('aegis:language',{detail:lang}));
    const zh=lang==='zh-Hans';
    document.querySelectorAll('[data-view]').forEach(b=>b.textContent=({wide:zh?'整体':'Overview',sensor:zh?'测温探头':'Sensors',fan:zh?'循环风机':'Fans'})[b.dataset.view]);
    el('stillLabel').textContent=zh?'型号与视图':'Model and view';
    el('hardwareOptions').label=zh?'热管理系统':'Thermal systems';
    [...el('hardwareOptions').children].forEach(o=>{const [variant,v]=o.value.split(':');o.textContent=(variant==='pro'?'AEGIS Pro':'AEGIS Pro Max')+' · '+({wide:zh?'整体':'Overview',sensor:zh?'测温探头':'Sensors',fan:zh?'循环风机':'Fans'})[v];});
  }
  function playbackLabel() {
    const label = words[lang][playing ? 'pause' : progress > END-.002 ? 'replay' : 'play'];
    if (el('playText').textContent !== label) el('playText').textContent = label;
    el('play').setAttribute('aria-pressed', String(playing));
  }
  function stopPlayback() {
    if (!playing) return;
    playing = false;
    playbackLabel();
  }
  function queue() {
    if (!pendingFrame && enabled && !document.hidden) pendingFrame = requestAnimationFrame(paint);
  }
  function measure() {
    journey.style.height=enabled&&!motion.matches?`${(1+travel(END))*100}${CSS.supports('height','100svh') ? 'svh' : 'vh'}`:'auto';
    const nextDistance = Math.max(1, journey.offsetHeight - stage.offsetHeight);
    const width = innerWidth;
    if (enabled && layoutWidth && width !== layoutWidth && lastScrollFraction > 0 && lastScrollFraction <= 1) {
      // Keep the current camera position when rotation changes the length of the sticky rail.
      window.scrollTo(0, lastScrollFraction * nextDistance);
    }
    layoutWidth = width;
    scrollDistance = nextDistance;
    sectionScrollStops = sectionMotion.map(([p]) => scrollAt(p));
    journeyBottom = journey.getBoundingClientRect().bottom + window.scrollY;
    lastRenderProgress = -1;
    const size=stage.clientWidth+'x'+stage.clientHeight;
    if(size!==landscapeSize){landscapeSize=size;frameLandscapes();}
    if(fallbackActive){updateStaticPoster();updateDeployment();}
    queue();
  }
  function showScene(value) {
    enabled = value;
    storyProgress = -1;
    const useStills = !enabled || motion.matches;
    if (useStills) {
      stillIntro.append(openingCopy);
      openingCopy.inert = false;
    } else {
      stage.insertBefore(openingCopy, el('detailCopy'));
    }
    stillIntro.hidden = !useStills;
    el('journey').classList.toggle('live', enabled&&!motion.matches);
    stage.classList.toggle('still-mode',!enabled||motion.matches);
    el('staticVariants').hidden=enabled&&!motion.matches;
    el('hint').hidden = true;
    el('play').hidden = !enabled || motion.matches;
    canvas.hidden = !enabled || !renderer;
    poster.hidden = enabled && Boolean(renderer);
    fallbackActive = !enabled;
    if (!enabled) {
      disposeTour();
      inspectButton.hidden = true;
    }
    setRotationEnabled(false);
    if (!enabled) inspection.setAvailable(false);
    if (!enabled) {
      stopPlayback();
      progress = staticProgress();
      updateStaticPoster();
      updateStory();
      updateDeployment();
      annotations.forEach((label) => { label.style.opacity = '0'; });
    }
    measure();
  }
  function paint(time) {
    pendingFrame = 0;
    if (!enabled) return;
    const y = window.scrollY;
    // WebKit may clamp scrollY before dispatching the rotation resize.
    if (innerWidth === layoutWidth) lastScrollFraction = y / scrollDistance;
    // A scrollbar drag or an assistive scroll takes priority over autoplay.
    if (playing && Math.abs(y - playbackScroll) > 1) stopPlayback();
    if (!playing && journeyBottom - y <= 0) {
      leaveInspection();
      progress = END;
      lastRenderProgress = -1;
      lastFrameTime = 0;
      return;
    }
    const elapsed = lastFrameTime ? Math.max(0, Math.min(time - lastFrameTime, 80)) : 16;
    lastFrameTime = time;
    weatherTime = time/1000;
    if (playing) {
      progress = sequence(untravel(travel(playbackFrom) + (time - playbackStart) / 5200));
      window.scrollTo(0, scrollAt(progress));
      playbackScroll = window.scrollY;
      if (progress === END) stopPlayback();
    } else {
      // The chapter controller already eases the scroll position.
      progress = motion.matches ? staticProgress() : progressAt(y);
    }
    if (!tourFailed && (playing || progress < .96 || progress > 1.03)) leaveInspection();
    const inspectable = Boolean(renderer) && !playing && progress >= .985 && progress <= 1.025;
    setRotationEnabled(inspectable);
    inspection.setAvailable(inspectable);
    if (progress <= .92 || progress >= 1.10) clearOrbit();
    const response = motion.matches ? 1 : 1 - Math.exp(-elapsed / 65);
    for (const axis of ['yaw', 'pitch']) {
      orbit[axis] += (desiredOrbit[axis] - orbit[axis]) * response;
      if (Math.abs(desiredOrbit[axis] - orbit[axis]) < .0001) orbit[axis] = desiredOrbit[axis];
    }
    const orbitMoving = orbit.yaw !== desiredOrbit.yaw || orbit.pitch !== desiredOrbit.pitch;
    const animateSystems = progress > .58 && progress <= 5.40 && !motion.matches;
    const viewChanged = progress !== lastRenderProgress || orbitMoving;
    if (progress !== storyProgress) updateStory();
    if (!renderer) {
      if (progress > 0 || playing) startTour();
      const ready = tour?.draw(travel(progress) / travel(END));
      const interactive = !playing && progress >= .96 && progress <= 1.03;
      if (inspectButton.hidden === interactive) inspectButton.hidden = !interactive;
      if (interactive) {
        const busy = String(Boolean(loadingModel));
        const unavailable = modelFailed || contextLost;
        const disabled = String(unavailable);
        const label = unavailable ? '3D unavailable' : loadingModel ? 'Loading 3D…' : 'Open 3D model';
        if (inspectButton.getAttribute('aria-busy') !== busy) inspectButton.setAttribute('aria-busy', busy);
        if (inspectButton.getAttribute('aria-disabled') !== disabled) inspectButton.setAttribute('aria-disabled', disabled);
        if (inspectButton.textContent !== label) inspectButton.textContent = label;
      }
      if (poster.hidden !== Boolean(ready)) poster.hidden = Boolean(ready);
      if (viewChanged) {
        updateDeployment();
        updateAnnotations();
      }
      // The poster and captions follow native scroll even while the 3D files arrive.
      const preview = progress < .36 ? 'assets/enclosure-poster.webp' : 'assets/interior-poster.webp';
      if (!ready && poster.getAttribute('src') !== preview) {
        poster.src = preview;
        poster.alt = progress < .36 ? words[lang].poster : words[lang].interiorPoster;
      }
      lastRenderProgress = progress;
      if (playing) queue();
      return;
    }
    const hoverMoving = renderer.isHoverAnimating?.();
    if (viewChanged || hoverMoving || (animateSystems && time - lastRenderTime >= 1000 / 30 - 1)) {
      try {
        if (renderer.draw(progress, motion.matches ? 0 : time / 1000, orbit) === false) {
          showScene(false);
          return;
        }
      } catch {
        showScene(false);
        return;
      }
      lastRenderTime = time;
      lastRenderProgress = progress;
      if (viewChanged || hoverMoving) {
        updateAnnotations();
        updateDeployment();
        inspection.update();
      } else if (progress > 1.30) {
        paintWeather(smooth(3.36,3.54,progress), smooth(1.30,1.48,progress), renderer.projectDeployment?.());
      }
    }
    playbackLabel();
    if (playing || animateSystems || orbitMoving || renderer.isHoverAnimating?.()) queue();
  }
  function reset() {
    inspection.clear();
    deploymentInspection.clear();
    stopPlayback();
    if(fallbackActive||motion.matches){
      selectStaticVariant('pro','wide');
      window.scrollTo({top: 0, behavior: 'auto'});
      return;
    }
    window.scrollTo(0, 0);
    queue();
  }

  document.querySelectorAll('[data-variant]').forEach(button=>button.addEventListener('click',()=>selectStaticVariant(button.dataset.variant)));
  document.querySelectorAll('[data-view]').forEach(button=>button.addEventListener('click',()=>selectStaticVariant(staticVariant,button.dataset.view)));
  el('staticViewChoice').addEventListener('change',event=>selectStaticVariant(...event.target.value.split(':')));
  for(const id of ['desertLandscape','coastLandscape','desertGround','coastGround'])el(id).addEventListener('load',frameLandscapes);
  frameLandscapes();
  el('home').addEventListener('click', (event) => {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    reset();
  });
  el('play').addEventListener('click', () => {
    window.aegisChapters?.stop();
    if (playing) {
      // Align native scroll with the paused view before returning control to scrolling.
      window.scrollTo(0, scrollAt(progress));
      stopPlayback();
      window.aegisChapters?.holdPosition();
      return;
    }
    if (progress > END-.002) { progress = 0; clearOrbit(); window.scrollTo(0, 0); }
    playbackFrom = progress;
    playbackStart = performance.now();
    playbackScroll = window.scrollY;
    playing = true;
    inspection.clear();
    setRotationEnabled(false);
    playbackLabel();
    queue();
  });
  canvas.addEventListener('pointerdown', (event) => {
    if (!canRotate || !event.isPrimary || event.button !== 0) return;
    inspection.suspend();
    pointer = { id: event.pointerId, type: event.pointerType, x: event.clientX, y: event.clientY,
      yaw: desiredOrbit.yaw, pitch: desiredOrbit.pitch, started: event.pointerType !== 'touch' };
    if (event.pointerType !== 'touch') {
      event.preventDefault();
      canvas.setPointerCapture(event.pointerId);
      canvas.classList.add('dragging');
    }
  });
  canvas.addEventListener('pointermove', (event) => {
    if (!pointer || pointer.id !== event.pointerId || !canRotate) return;
    const dx = event.clientX - pointer.x, dy = event.clientY - pointer.y;
    if (!pointer.started) {
      if (Math.abs(dy) > 7 && Math.abs(dy) > Math.abs(dx)) { endDrag(); return; }
      if (Math.abs(dx) < 6) return;
      pointer.started = true;
      canvas.setPointerCapture(event.pointerId);
      canvas.classList.add('dragging');
    }
    const sensitivity = 2 * Math.PI / Math.max(360, canvas.getBoundingClientRect().width);
    desiredOrbit.yaw = pointer.yaw - dx * sensitivity;
    desiredOrbit.pitch = Math.max(-.42, Math.min(.74, pointer.pitch + dy * sensitivity * .7));
    lastRenderProgress = -1;
    queue();
  });
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) canvas.addEventListener(type, endDrag);
  canvas.addEventListener('keydown', (event) => {
    if (!canRotate || !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home'].includes(event.key)) return;
    event.preventDefault();
    event.stopPropagation();
    inspection.suspend();
    if (event.key === 'Home') { desiredOrbit.yaw = 0; desiredOrbit.pitch = 0; }
    else {
      const step = event.shiftKey ? .25 : .12;
      if (event.key === 'ArrowLeft') desiredOrbit.yaw += step;
      if (event.key === 'ArrowRight') desiredOrbit.yaw -= step;
      if (event.key === 'ArrowUp') desiredOrbit.pitch = Math.min(.74, desiredOrbit.pitch + step);
      if (event.key === 'ArrowDown') desiredOrbit.pitch = Math.max(-.42, desiredOrbit.pitch - step);
    }
    lastRenderProgress = -1;
    queue();
  });
  canvas.addEventListener('webglcontextlost', event => {
    event.preventDefault();
    contextLost = true;
    if (tourFailed) showScene(false);
    else { leaveInspection(); queue(); }
  });
  canvas.addEventListener('webglcontextrestored', () => {
    contextLost = false;
    showScene(!motion.matches && (!tourFailed || Boolean(renderer)));
  });
  window.addEventListener('wheel', stopPlayback, {passive:true});
  window.addEventListener('touchmove', stopPlayback, { passive: true });
  document.addEventListener('keydown', (event) => {
    if (['ArrowDown','ArrowUp','PageDown','PageUp','Home','End','Escape'].includes(event.key) ||
        (event.key === ' ' && event.target === document.body)) stopPlayback();
  });
  window.addEventListener('scroll', () => {
    queue();
  }, { passive: true });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { stopPlayback(); cancelAnimationFrame(pendingFrame); pendingFrame = 0; }
    else { lastFrameTime = 0; queue(); }
  });
  motion.addEventListener('change', () => {
    stopPlayback();
    if (motion.matches) leaveInspection();
    showScene(!motion.matches && (!tourFailed || (!contextLost && !modelFailed)));
  });
  function restoreExteriorLink() {
    if (!['#assembly','#flow','#sensing','#environment'].includes(location.hash)) return;
    try { history.replaceState(history.state, '', location.pathname + location.search + '#exterior'); } catch {}
    reset();
  }
  window.addEventListener('hashchange', restoreExteriorLink);
  restoreExteriorLink();
  function modelTransitionPlan(from, to) {
    if (!enabled || motion.matches || Math.max(from, to) > scrollDistance + 2) return;
    const low = Math.min(from, to), high = Math.max(from, to);
    const timing = handoffTimings.find(points =>
      low >= scrollAt(points[0][0]) - 2 && high <= scrollAt(points[points.length - 1][0]) + 2);

    if (!timing) {
      const change = cabinetChangeAt(progressAt(high)) - cabinetChangeAt(progressAt(low));
      return [{to, duration: 510 + 4 * change}];
    }

    const markers = timing.map(([progress, elapsed]) => [scrollAt(progress), elapsed]);
    const elapsedAt = y => markers.find(([position]) => Math.abs(position - y) <= 2)?.[1]
      ?? interpolatePath(markers, y, 0, 1);
    const first = elapsedAt(from), last = elapsedAt(to);
    const lowTime = Math.min(first, last), highTime = Math.max(first, last);
    const points = markers.filter(([, elapsed]) => elapsed > lowTime && elapsed < highTime);
    if (last < first) points.reverse();
    points.push([to, last]);
    return points.map(([position, elapsed], index) => ({
      to: position,
      duration: Math.abs(elapsed - (index === 0 ? first : points[index - 1][1])),
    }));
  }

  window.aegisExperience = {
    get playing() { return playing; },
    scrollStops() {
      return enabled && !motion.matches ? sectionScrollStops.slice() : [];
    },
    modelTransitionPlan,
    modelTransitionDuration(from, to) {
      return modelTransitionPlan(from, to)?.reduce((sum, part) => sum + part.duration, 0);
    },
    seek(p) {
      stopPlayback();
      inspection.clear();
      deploymentInspection.clear();
      if (!enabled || motion.matches) {
        const variant = p > 3.44 ? 'pro-max' : 'pro';
        const view = p === 2.085 || p === 4.105 ? 'sensor' : p === 2.705 || p === 4.725 ? 'fan' : 'wide';
        selectStaticVariant(variant, view);
        window.scrollTo({top: 0, behavior: 'auto'});
        return;
      }
      progress = sequence(p);
      lastRenderProgress = -1;
      clearOrbit();
      window.scrollTo({top: scrollAt(progress), behavior: 'auto'});
      window.aegisChapters?.holdPosition();
      queue();
    },
    stop: stopPlayback,
    explore: exploreSystem,
    reset,
  };
  function exploreSystem() {
    window.aegisChapters?.stop();
    window.aegisExperience.seek(INSPECTION_STOP);
    if (!enabled || motion.matches) {
      stage.scrollIntoView({behavior: 'auto', block: 'start'});
      el('staticViewChoice').focus({preventScroll: true});
    } else {
      if (renderer) canvas.focus({preventScroll:true});
      else {
        inspectButton.hidden = false;
        inspectButton.focus({preventScroll:true});
      }
    }
  }
  el('exploreSystem').addEventListener('click', exploreSystem);
  inspectButton.addEventListener('click', () => {
    if (modelFailed || contextLost || loadingModel) return;
    window.aegisExperience.seek(INSPECTION_STOP);
    inspectButton.focus({preventScroll:true});
    focusModel = true;
    loadModel();
  });
  language();
  function loadLandscape(name) {
    for (const suffix of ['Landscape','Ground']) {
      const img = el(name + suffix);
      if (!img.hasAttribute('src')) img.src = img.dataset.src;
    }
  }
  function loadScript(src) {
    return new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = src;
      script.onload = resolve;
      script.onerror = reject;
      document.head.append(script);
    });
  }
  function disposeTour() {
    tour?.dispose();
    tour = null;
  }
  function startTour() {
    if (tour || renderer || tourFailed || motion.matches || !enabled) return;
    tour = window.createAegisTour(stage, () => { lastRenderProgress = -1; queue(); }, () => {
      tourFailed = true;
      disposeTour();
      if (modelFailed || contextLost) showScene(false);
      else loadModel();
    });
  }
  function loadModel() {
    if (loadingModel || renderer || modelFailed || motion.matches || contextLost) return;
    modelScripts ||= Promise.all([
      loadScript('interior.js?v=perf-1'),
      loadScript('outdoor-world.js?v=perf-1'),
      loadScript('enclosure.js?v=hd-tour-1')
    ]);
    const needed = () => enabled && !motion.matches && !contextLost && (tourFailed || focusModel);
    loadingModel = modelScripts.then(async () => {
      if (!needed()) return;
      canvas.hidden = false;
      canvas.style.visibility = 'hidden';
      const model = await window.createAegisEnclosure(canvas);
      if (!model) throw new Error('WebGL unavailable');
      if (!needed()) { model.dispose(); return; }
      renderer = model;
      disposeTour();
      canvas.hidden = false;
      poster.hidden = true;
    }).catch(() => {
      modelFailed = true;
      if (tourFailed) showScene(false);
    }).finally(() => {
      canvas.hidden = !renderer;
      canvas.style.removeProperty('visibility');
      if (renderer) {
        if (focusModel && document.activeElement === inspectButton) {
          canvas.tabIndex = 0;
          canvas.focus({preventScroll:true});
        }
        inspectButton.hidden = true;
      }
      focusModel = false;
      loadingModel = null;
      lastRenderProgress = -1;
      queue();
    });
  }
  showScene(!motion.matches);
  progress = enabled ? progressAt(window.scrollY) : staticProgress();
  if ('ResizeObserver' in window) new ResizeObserver(measure).observe(el('product'));
  window.addEventListener('resize', measure, {passive:true});
});
