/* One continuous photograph, with the headline clipped behind its moving skyline.
 * The image and the type mask share the same camera and depth projection. */
(() => {
  'use strict';
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const finePointer = matchMedia('(hover: hover) and (pointer: fine)');
  const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
  const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };

  // Normalized skyline of the approved art-plateau photograph, left to right.
  // Shared by the depth field and the title mask; all colour comes from the original image.
  const ridge = [[0,.725],[.08,.71],[.14,.675],[.17,.654],[.20,.645],[.24,.615],
    [.276,.596],[.30,.596],[.335,.586],[.36,.576],[.38,.56],[.40,.535],
    [.43,.514],[.45,.503],[.47,.49],[.49,.477],[.51,.469],[.54,.462],
    [.565,.455],[.59,.458],[.61,.44],[.635,.425],[.65,.402],[.665,.384],
    [.69,.372],[.71,.35],[.73,.333],[.745,.305],[.766,.292],[.785,.276],
    [.797,.252],[.815,.235],[.834,.241],[.85,.238],[.867,.232],[.884,.232],
    [.898,.232],[.916,.251],[.94,.262],[.97,.288],[1,.274]];

  function framing(source, width, height, objectPosition) {
    const scale = Math.max(width / source.naturalWidth, height / source.naturalHeight);
    const coverX = width / (source.naturalWidth * scale), coverY = height / (source.naturalHeight * scale);
    const [px, py] = objectPosition.split(' ').map(v => parseFloat(v) / 100);
    return { cropX: coverX / 1.06, cropY: coverY / 1.06,
      centerX: (1 - coverX) * (Number.isFinite(px) ? px : .52) + coverX / 2,
      centerY: (1 - coverY) * (Number.isFinite(py) ? py : .55) + coverY / 2 };
  }

  const vertexSource = `attribute vec2 a_position;
    varying vec2 v_uv;
    void main(){ v_uv=vec2(a_position.x*.5+.5,.5-a_position.y*.5); gl_Position=vec4(a_position,0.,1.); }`;
  const fragmentSource = `precision highp float;
    uniform sampler2D u_image, u_depth;
    uniform vec2 u_crop, u_center, u_motion, u_pixel;
    uniform float u_push;
    varying vec2 v_uv;
    void main(){
      vec2 base=(v_uv-.5)*u_crop+u_center;
      vec2 anchor=vec2(.68,.48);
      vec2 field=texture2D(u_depth,base).rg;
      vec2 ray=u_motion+(base-anchor)*u_push;
      vec2 uv=base-ray*field.r;
      // One correction keeps the depth field attached to the actual image.
      field=texture2D(u_depth,uv).rg;
      uv=base-ray*field.r;
      vec3 color=texture2D(u_image,uv).rgb;
      // Only the existing near mist is softened; the mountain stays in focus.
      float radius=field.g*2.6;
      if(radius>.08){
        vec2 r=u_pixel*radius;
        color=color*.28;
        color+=texture2D(u_image,uv+vec2(r.x,0.)).rgb*.12;
        color+=texture2D(u_image,uv-vec2(r.x,0.)).rgb*.12;
        color+=texture2D(u_image,uv+vec2(0.,r.y)).rgb*.12;
        color+=texture2D(u_image,uv-vec2(0.,r.y)).rgb*.12;
        color+=texture2D(u_image,uv+r*.7071).rgb*.06;
        color+=texture2D(u_image,uv-r*.7071).rgb*.06;
        color+=texture2D(u_image,uv+vec2(r.x,-r.y)*.7071).rgb*.06;
        color+=texture2D(u_image,uv+vec2(-r.x,r.y)*.7071).rgb*.06;
      }
      gl_FragColor=vec4(color,1.);
    }`;

  function makeDepthField() {
    const width = 512, height = 288;
    const data = new Uint8Array(width * height * 4);
    let segment = 0;
    for (let x = 0; x < width; x++) {
      const u = x / (width - 1);
      while (segment < ridge.length - 2 && u > ridge[segment + 1][0]) segment++;
      const a = ridge[segment], b = ridge[segment + 1];
      const edge = a[1] + (b[1] - a[1]) * ((u - a[0]) / (b[0] - a[0]));
      for (let y = 0; y < height; y++) {
        const v = y / (height - 1);
        const mountain = smooth(edge - .028, edge + .028, v);
        const nearMist = smooth(.80 - u * .025 + Math.sin(u * 7) * .02, .99, v);
        const mountainDepth = .40 + .16 * smooth(edge + .10, .85, v);
        const depth = (.10 + (mountainDepth - .10) * mountain) * (1 - nearMist) + .98 * nearMist;
        const i = (y * width + x) * 4;
        data[i] = Math.round(depth * 255);
        data[i + 1] = Math.round(nearMist * 255);
        data[i + 2] = 0;
        data[i + 3] = 255;
      }
    }
    return { width, height, data };
  }

  function createRenderer(canvas, source) {
    const gl = canvas.getContext('webgl', { alpha: false, antialias: false,
      depth: false, stencil: false, powerPreference: 'low-power', preserveDrawingBuffer: false });
    if (!gl) return null;
    const shaders = [];
    const compile = (type, text) => {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, text); gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) { gl.deleteShader(shader); throw new Error('Depth shader unavailable'); }
      shaders.push(shader); return shader;
    };
    let program, buffer;
    const textures = [];
    try {
      program = gl.createProgram();
      gl.attachShader(program, compile(gl.VERTEX_SHADER, vertexSource));
      gl.attachShader(program, compile(gl.FRAGMENT_SHADER, fragmentSource));
      gl.linkProgram(program);
      if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error('Depth renderer unavailable');
      gl.useProgram(program);
      buffer = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1,-1,1,-1,-1,1,-1,1,1,-1,1,1]), gl.STATIC_DRAW);
      const position = gl.getAttribLocation(program, 'a_position');
      gl.enableVertexAttribArray(position); gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);
      const texture = (unit) => {
        const result = gl.createTexture(); textures.push(result);
        gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, result);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      };
      texture(0);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
      texture(1);
      const depth = makeDepthField();
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, depth.width, depth.height, 0, gl.RGBA, gl.UNSIGNED_BYTE, depth.data);
      const uniform = name => gl.getUniformLocation(program, name);
      gl.uniform1i(uniform('u_image'), 0); gl.uniform1i(uniform('u_depth'), 1);
      const crop = uniform('u_crop'), center = uniform('u_center');
      const motion = uniform('u_motion'), pixel = uniform('u_pixel'), push = uniform('u_push');
      let cropX = 1, cropY = 1, width = 1, height = 1;
      return {
        resize(w, h, objectPosition) {
          width = Math.max(w, 1); height = Math.max(h, 1);
          const ratio = Math.min(devicePixelRatio || 1, 1.5, Math.sqrt(2400000 / (width * height)));
          canvas.width = Math.round(width * ratio); canvas.height = Math.round(height * ratio);
          gl.viewport(0, 0, canvas.width, canvas.height);
          const frame = framing(source, width, height, objectPosition);
          cropX = frame.cropX; cropY = frame.cropY;
          gl.uniform2f(crop, cropX, cropY);
          gl.uniform2f(center, frame.centerX, frame.centerY);
          gl.uniform2f(pixel, cropX / width, cropY / height);
        },
        draw(x, y, progress) {
          gl.uniform2f(motion, x * 20 * cropX / width, (y * 9 + progress * 66) * cropY / height);
          gl.uniform1f(push, progress * .025);
          gl.drawArrays(gl.TRIANGLES, 0, 6);
        },
        dispose() { textures.forEach(t => gl.deleteTexture(t)); shaders.forEach(s => gl.deleteShader(s)); gl.deleteBuffer(buffer); gl.deleteProgram(program); }
      };
    } catch (_) {
      textures.forEach(t => gl.deleteTexture(t)); shaders.forEach(s => gl.deleteShader(s));
      if (buffer) gl.deleteBuffer(buffer); if (program) gl.deleteProgram(program);
      return null;
    }
  }

  function install(section) {
    const source = section.querySelector('.scene-image');
    const title = section.querySelector('.story-cover-copy h2');
    const copy = section.querySelector('.story-cover-copy');
    if (!source || !title || !('IntersectionObserver' in window) || !('ResizeObserver' in window)) return;
    section.setAttribute('data-depth-layered', '');
    let renderer = null, canvas = null, failed = false, visible = false, near = false;
    let frame = 0, lastTime = 0, measureNeeded = true, sizeNeeded = true, typeLayoutNeeded = true;
    let width = 1, height = 1;
    const current = { x: 0, y: 0, scroll: 0 }, target = { x: 0, y: 0, scroll: 0 };

    function pause() {
      cancelAnimationFrame(frame); frame = 0; lastTime = 0;
      section.removeAttribute('data-depth-active');
    }
    function queue() {
      if (!frame && visible && !document.hidden) frame = requestAnimationFrame(render);
    }
    function initialize() {
      if (renderer || failed || !near || !finePointer.matches || reduced.matches || !source.complete || !source.naturalWidth) return;
      canvas = document.createElement('canvas'); canvas.className = 'story-depth-canvas'; canvas.setAttribute('aria-hidden', 'true');
      renderer = createRenderer(canvas, source);
      if (!renderer) { failed = true; return; }
      canvas.addEventListener('webglcontextlost', event => {
        event.preventDefault(); pause(); section.removeAttribute('data-depth-ready');
        renderer = null; canvas.remove(); failed = true; queue();
      });
      section.insertBefore(canvas, source.nextSibling);
      sizeNeeded = measureNeeded = true;
      queue();
    }
    function fitHeading(view) {
      // Place the headline against the actual ridge. Keep at least two-thirds of
      // every letter visible, even when the language or line wrapping changes.
      copy.style.top = '0px'; title.style.transform = 'none';
      const sectionRect = section.getBoundingClientRect();
      const edge = ridge.map(([u,v]) => [((u-view.centerX)/view.cropX+.5)*width, ((v-view.centerY)/view.cropY+.5)*height]);
      const edgeAt = x => {
        let i=0; while(i<edge.length-2 && edge[i+1][0]<x)i++;
        const a=edge[i],b=edge[i+1];return a[1]+(b[1]-a[1])*(x-a[0])/(b[0]-a[0]);
      };
      let top = height;
      const walker=document.createTreeWalker(title,NodeFilter.SHOW_TEXT);
      let node; const range=document.createRange();
      while((node=walker.nextNode()))for(let i=0;i<node.textContent.length;i++){
        if(/\s|[，。,.]/.test(node.textContent[i]))continue;
        range.setStart(node,i);range.setEnd(node,i+1);
        const rect=range.getBoundingClientRect();if(!rect.width||!rect.height)continue;
        const x=rect.left+rect.width*.7-sectionRect.left;
        top=Math.min(top,edgeAt(x)-(rect.top-sectionRect.top)-rect.height*.67);
      }
      copy.style.top = `${Math.max(94,Math.min(top,height*.42)).toFixed(2)}px`;
      typeLayoutNeeded = false;
    }
    function render(time) {
      frame = 0;
      if (!visible || document.hidden || !source.naturalWidth) return;
      if (measureNeeded) {
        const rect = section.getBoundingClientRect();
        target.scroll = clamp((innerHeight / 2 - rect.top - rect.height / 2) / (innerHeight + rect.height), -.5, .5);
        width = rect.width; height = rect.height; measureNeeded = false;
      }
      if (sizeNeeded && renderer) { renderer.resize(width, height, getComputedStyle(source).objectPosition); sizeNeeded = false; }
      if(typeLayoutNeeded)fitHeading(framing(source,width,height,getComputedStyle(source).objectPosition));
      const ease = 1 - Math.exp(-Math.min(lastTime ? time - lastTime : 16.7, 64) / 180);
      lastTime = time;
      for (const key of ['x', 'y', 'scroll']) current[key] += (target[key] - current[key]) * ease;
      const animated = renderer && !reduced.matches;
      if (animated) {
        renderer.draw(current.x, current.y, current.scroll);
        section.setAttribute('data-depth-ready', ''); section.setAttribute('data-depth-active', '');
      }
      // Only the headline is masked. The link's accessible name and foreground CTA remain intact.
      const view = framing(source, width, height, getComputedStyle(source).objectPosition);
      const x = animated ? current.x : 0, y = animated ? current.y : 0, progress = animated ? current.scroll : 0;
      const mx = x * 20 * view.cropX / width, my = (y * 9 + progress * 66) * view.cropY / height, push = progress * .025;
      title.style.transform = `translate3d(${x * -3}px,${y * -2 + progress * -30}px,0)`;
      const sr = section.getBoundingClientRect(), tr = title.getBoundingClientRect();
      const points = ridge.map(([u,v]) => {
        const depth = .25;
        const bx = (u + mx * depth - .68 * push * depth) / (1 - push * depth);
        const by = (v + my * depth - .48 * push * depth) / (1 - push * depth);
        const sx = ((bx - view.centerX) / view.cropX + .5) * width;
        const sy = ((by - view.centerY) / view.cropY + .5) * height;
        return `${(sx + sr.left - tr.left).toFixed(2)}px ${(sy + sr.top - tr.top).toFixed(2)}px`;
      });
      // Traverse the sky above the ridge, so every glyph below it sits behind the mountain.
      title.style.clipPath = `polygon(-100vw -100vh,200vw -100vh,${points.reverse().join(',')})`;
      section.setAttribute('data-depth-occlusion', '');
      const unsettled = Math.abs(target.x - current.x) + Math.abs(target.y - current.y) + Math.abs(target.scroll - current.scroll) > .0008;
      if (unsettled && !reduced.matches) queue(); else lastTime = 0;
    }
    const observer = new IntersectionObserver(entries => {
      const entry = entries[0]; near = entry.isIntersecting && entry.intersectionRect.height > 0;
      visible = near; measureNeeded = true;
      if (near) { initialize(); queue(); } else pause();
    }, { rootMargin: '0px', threshold: [0, .001] });
    observer.observe(section);
    const resize = new ResizeObserver(() => { typeLayoutNeeded = sizeNeeded = measureNeeded = true; queue(); }); resize.observe(section); resize.observe(title);
    document.fonts?.ready.then(() => { typeLayoutNeeded = measureNeeded = true; queue(); });
    window.addEventListener('aegis:language', () => { typeLayoutNeeded = measureNeeded = true; queue(); });
    source.addEventListener('load', () => { initialize(); measureNeeded = true; queue(); }, { once: true });
    window.addEventListener('scroll', () => { measureNeeded = true; queue(); }, { passive: true });
    window.addEventListener('resize', () => { typeLayoutNeeded = sizeNeeded = measureNeeded = true; queue(); }, { passive: true });
    section.addEventListener('pointermove', event => {
      if (!finePointer.matches || reduced.matches || event.pointerType === 'touch') return;
      const rect = section.getBoundingClientRect();
      target.x = clamp((event.clientX - rect.left) / rect.width * 2 - 1, -1, 1);
      target.y = clamp((event.clientY - rect.top) / rect.height * 2 - 1, -1, 1); queue();
    }, { passive: true });
    section.addEventListener('pointerleave', () => { target.x = target.y = 0; queue(); }, { passive: true });
    finePointer.addEventListener('change', () => { target.x = target.y = 0; queue(); });
    reduced.addEventListener('change', () => {
      if (reduced.matches) { pause(); section.removeAttribute('data-depth-ready'); queue(); }
      else { initialize(); sizeNeeded = measureNeeded = true; queue(); }
    });
    document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); else { measureNeeded = true; queue(); } });
    window.addEventListener('pagehide', pause);
    window.addEventListener('pageshow', () => { measureNeeded = true; queue(); });
  }
  const start = () => document.querySelectorAll('[data-story-depth]').forEach(install);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true }); else start();
})();
