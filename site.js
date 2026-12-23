(() => {'use strict';document.addEventListener('DOMContentLoaded',()=>{
 const $=id=>document.getElementById(id),header=document.querySelector('.site-header'),motion=matchMedia('(prefers-reduced-motion: reduce)'),stage=$('stage'),hasJourney=Boolean(stage);
 document.documentElement.lang='en';
 const lang=()=>document.documentElement.lang.startsWith('zh')?'zh':'en';
 function translate(){document.querySelectorAll('[data-en][data-zh]').forEach(n=>n.textContent=n.dataset[lang()].replace(/\\n/g,'\n'));$('menuToggle')?.setAttribute('aria-label',lang()==='zh'?'打开导航':'Open navigation');}
 function closeMenu(){header?.classList.remove('menu-open');$('menuToggle')?.setAttribute('aria-expanded','false');$('menuToggle')?.setAttribute('aria-label',lang()==='zh'?'打开导航':'Open navigation');}
 $('menuToggle')?.addEventListener('click', event => {
   const on = header.classList.toggle('menu-open');
   $('menuToggle').setAttribute('aria-expanded', String(on));
   $('menuToggle').setAttribute('aria-label', on ? (lang()==='zh'?'关闭导航':'Close navigation') : (lang()==='zh'?'打开导航':'Open navigation'));
   if (on && event.detail === 0) $('mainNav')?.querySelector('a')?.focus({preventScroll:true});
 });
 document.addEventListener('keydown',e=>{if(e.key==='Escape'&&header?.classList.contains('menu-open')){closeMenu();$('menuToggle').focus();}});
 const backToTop = $('backToTop');
 backToTop.addEventListener('click', () => {
   closeMenu();
   if (location.hash) history.replaceState(history.state, '', location.pathname + location.search);
   if (hasJourney && window.aegisExperience) window.aegisExperience.reset();
   else window.scrollTo(0, 0);
   $('home').focus({preventScroll: true});
 });
 function visitSection(target, immediate = false) {
   if (target.id === 'journey' && window.aegisExperience) {
     window.aegisExperience.explore();
     return;
   }
   window.aegisExperience?.stop();
   if (!window.aegisChapters?.goTo(target, {immediate})) {
     const skipMotion = immediate || motion.matches || Math.abs(target.getBoundingClientRect().top) > innerHeight * 1.8;
     target.scrollIntoView({behavior: skipMotion ? 'auto' : 'smooth', block: 'start'});
   }
   if (!target.hasAttribute('tabindex')) target.tabIndex = -1;
   target.focus({preventScroll: true});
 }
 document.querySelectorAll('a[href^="#"]').forEach(link => link.addEventListener('click', event => {
   if (link.id === 'home' || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
   const target = document.getElementById(link.hash.slice(1));
   if (!target) return;
   event.preventDefault();
   closeMenu();
   if (location.hash !== link.hash) {
     if (header?.contains(link)) history.pushState(null, '', link.hash);
     else history.replaceState(null, '', link.hash);
   }
   visitSection(target, header?.contains(link));
 }));
 $('home')?.addEventListener('click',()=>{window.aegisChapters?.stop();closeMenu();});
 const storyLink = document.querySelector('#mainNav a[href="/aegis-site/story/"]');
 if (location.pathname === '/aegis-site/story/') storyLink?.setAttribute('aria-current', 'page');
 else if (location.pathname.startsWith('/aegis-site/team/')) storyLink?.setAttribute('aria-current', 'location');
 window.addEventListener('pageshow', closeMenu);
 let frame=0;const scenes=[...document.querySelectorAll('.image-scene:not([data-story-depth])')],lightScenes=[...document.querySelectorAll('[data-header="light"]')];
 function render(){frame=0;
   backToTop.toggleAttribute('hidden', window.scrollY <= 96);
   if (header) {
     const y = header.getBoundingClientRect().height * .5;
     const inScene = lightScenes.some(s => {
       const r = s.getBoundingClientRect();
       return r.top <= y && r.bottom > y;
     });
     const rect = stage?.getBoundingClientRect();
     const inDeployment = Boolean(rect && rect.bottom > y && rect.top <= 0 && stage.classList.contains('deployed'));
     header.classList.toggle('over-image', inScene || inDeployment);
     if (header.classList.contains('in-field') !== inDeployment) {
       if (!inDeployment && innerWidth > 760) closeMenu();
       header.classList.toggle('in-field', inDeployment);
       if (inDeployment && $('mainNav')?.contains(document.activeElement) && !header.classList.contains('menu-open')) {
         $('menuToggle').focus({preventScroll:true});
       }
     }
   }
   if(!motion.matches)for(const s of scenes){const r=s.getBoundingClientRect();if(r.bottom<0||r.top>innerHeight)continue;const img=s.querySelector('.scene-image');if(!img)continue;const f=(r.top+r.height/2-innerHeight/2)/(r.height+innerHeight);img.style.transform=`translateY(${f*28}px) scale(1.055)`;}}
 function queue(){if(!frame)frame=requestAnimationFrame(render);}window.addEventListener('scroll',queue,{passive:true});window.addEventListener('resize',queue);motion.addEventListener('change',queue);if(stage)new MutationObserver(queue).observe(stage,{attributes:true,attributeFilter:['class']});
 window.addEventListener('pageshow', queue);
 window.addEventListener('aegis:language',translate);translate();queue();
 function restoreSection() {
   if (!hasJourney || !['#journey','#adrc','#results','#team','#people','#contact'].includes(location.hash)) return;
   const target = document.getElementById(location.hash.slice(1));
   if (target) visitSection(target, true);
 }
 window.addEventListener('hashchange', restoreSection);
 if (location.hash) requestAnimationFrame(() => requestAnimationFrame(restoreSection));

});})();

// Defer the optional cache manager until the initial page and poster have loaded.
(() => {
  const source = document.currentScript?.src;
  if (!source || !window.isSecureContext || typeof VideoDecoder !== 'function') return;
  window.addEventListener('load', () => {
    const script = document.createElement('script');
    script.src = new URL('tour-cache.js?v=warm-1', source).href;
    script.fetchPriority = 'low';
    document.head.append(script);
  }, {once:true});
})();
