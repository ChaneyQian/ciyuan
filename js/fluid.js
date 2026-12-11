/* 词源 · fluid.js — 水墨流体（WebGL stable-fluids）
 * 染料贴图的三个通道分别是三种颜料的浓度：R=墨  G=朱  B=青。
 * 显示时按「减色」叠在宣纸上（白昼），或按「发光」叠在夜色上（夜）。
 * 以后做「世界风格切换」时，只需要替换 display 着色器即可（沙画 / 像素 / 皮影）。
 */
(function () {
  'use strict';
  const MS = (window.MS = window.MS || {});

  const VERT = `
    precision highp float;
    attribute vec2 aPosition;
    varying vec2 vUv, vL, vR, vT, vB;
    uniform vec2 texelSize;
    void main () {
      vUv = aPosition * 0.5 + 0.5;
      vL = vUv - vec2(texelSize.x, 0.0);
      vR = vUv + vec2(texelSize.x, 0.0);
      vT = vUv + vec2(0.0, texelSize.y);
      vB = vUv - vec2(0.0, texelSize.y);
      gl_Position = vec4(aPosition, 0.0, 1.0);
    }`;

  const FRAG = {
    clear: `
      precision mediump float;
      varying vec2 vUv;
      uniform sampler2D uTexture;
      uniform float value;
      void main () { gl_FragColor = value * texture2D(uTexture, vUv); }`,

    splat: `
      precision highp float;
      varying vec2 vUv;
      uniform sampler2D uTarget;
      uniform float aspectRatio;
      uniform vec3 color;
      uniform vec2 point;
      uniform float radius;
      void main () {
        vec2 p = vUv - point;
        p.x *= aspectRatio;
        vec3 s = exp(-dot(p, p) / radius) * color;
        gl_FragColor = vec4(texture2D(uTarget, vUv).xyz + s, 1.0);
      }`,

    // 泼水：把一圈之内的墨冲淡
    wash: `
      precision highp float;
      varying vec2 vUv;
      uniform sampler2D uTarget;
      uniform float aspectRatio;
      uniform vec2 point;
      uniform float radius;
      uniform float strength;
      void main () {
        vec2 p = vUv - point;
        p.x *= aspectRatio;
        float k = 1.0 - strength * exp(-dot(p, p) / radius);
        gl_FragColor = vec4(texture2D(uTarget, vUv).xyz * k, 1.0);
      }`,

    advection: `
      precision highp float;
      varying vec2 vUv;
      uniform sampler2D uVelocity;
      uniform sampler2D uSource;
      uniform vec2 texelSize;
      uniform vec2 dyeTexelSize;
      uniform float dt;
      uniform float dissipation;
      uniform float negDiss;
      uniform float manual;
      vec4 bilerp (sampler2D sam, vec2 uv, vec2 tsize) {
        vec2 st = uv / tsize - 0.5;
        vec2 iuv = floor(st);
        vec2 fuv = fract(st);
        vec4 a = texture2D(sam, (iuv + vec2(0.5, 0.5)) * tsize);
        vec4 b = texture2D(sam, (iuv + vec2(1.5, 0.5)) * tsize);
        vec4 c = texture2D(sam, (iuv + vec2(0.5, 1.5)) * tsize);
        vec4 d = texture2D(sam, (iuv + vec2(1.5, 1.5)) * tsize);
        return mix(mix(a, b, fuv.x), mix(c, d, fuv.x), fuv.y);
      }
      void main () {
        vec4 result;
        if (manual > 0.5) {
          vec2 coord = vUv - dt * bilerp(uVelocity, vUv, texelSize).xy * texelSize;
          result = bilerp(uSource, coord, dyeTexelSize);
        } else {
          vec2 coord = vUv - dt * texture2D(uVelocity, vUv).xy * texelSize;
          result = texture2D(uSource, coord);
        }
        vec4 k = vec4(dissipation);
        if (negDiss >= 0.0) k = mix(k, vec4(negDiss), vec4(lessThan(result, vec4(0.0))));   // 负值（沙画里手指拨开的痕）另有消退的快慢
        gl_FragColor = result / (1.0 + k * dt);
      }`,

    divergence: `
      precision mediump float;
      varying highp vec2 vUv, vL, vR, vT, vB;
      uniform sampler2D uVelocity;
      void main () {
        float L = texture2D(uVelocity, vL).x;
        float R = texture2D(uVelocity, vR).x;
        float T = texture2D(uVelocity, vT).y;
        float B = texture2D(uVelocity, vB).y;
        vec2 C = texture2D(uVelocity, vUv).xy;
        if (vL.x < 0.0) L = -C.x;
        if (vR.x > 1.0) R = -C.x;
        if (vT.y > 1.0) T = -C.y;
        if (vB.y < 0.0) B = -C.y;
        gl_FragColor = vec4(0.5 * (R - L + T - B), 0.0, 0.0, 1.0);
      }`,

    curl: `
      precision mediump float;
      varying highp vec2 vUv, vL, vR, vT, vB;
      uniform sampler2D uVelocity;
      void main () {
        float L = texture2D(uVelocity, vL).y;
        float R = texture2D(uVelocity, vR).y;
        float T = texture2D(uVelocity, vT).x;
        float B = texture2D(uVelocity, vB).x;
        gl_FragColor = vec4(0.5 * (R - L - T + B), 0.0, 0.0, 1.0);
      }`,

    vorticity: `
      precision highp float;
      varying vec2 vUv, vL, vR, vT, vB;
      uniform sampler2D uVelocity;
      uniform sampler2D uCurl;
      uniform float curl;
      uniform float dt;
      void main () {
        float L = texture2D(uCurl, vL).x;
        float R = texture2D(uCurl, vR).x;
        float T = texture2D(uCurl, vT).x;
        float B = texture2D(uCurl, vB).x;
        float C = texture2D(uCurl, vUv).x;
        vec2 force = 0.5 * vec2(abs(T) - abs(B), abs(R) - abs(L));
        force /= length(force) + 0.0001;
        force *= curl * C;
        force.y *= -1.0;
        vec2 vel = texture2D(uVelocity, vUv).xy + force * dt;
        gl_FragColor = vec4(clamp(vel, -1000.0, 1000.0), 0.0, 1.0);
      }`,

    pressure: `
      precision mediump float;
      varying highp vec2 vUv, vL, vR, vT, vB;
      uniform sampler2D uPressure;
      uniform sampler2D uDivergence;
      void main () {
        float L = texture2D(uPressure, vL).x;
        float R = texture2D(uPressure, vR).x;
        float T = texture2D(uPressure, vT).x;
        float B = texture2D(uPressure, vB).x;
        float d = texture2D(uDivergence, vUv).x;
        gl_FragColor = vec4((L + R + B + T - d) * 0.25, 0.0, 0.0, 1.0);
      }`,

    gradient: `
      precision mediump float;
      varying highp vec2 vUv, vL, vR, vT, vB;
      uniform sampler2D uPressure;
      uniform sampler2D uVelocity;
      void main () {
        float L = texture2D(uPressure, vL).x;
        float R = texture2D(uPressure, vR).x;
        float T = texture2D(uPressure, vT).x;
        float B = texture2D(uPressure, vB).x;
        vec2 v = texture2D(uVelocity, vUv).xy - vec2(R - L, T - B);
        gl_FragColor = vec4(v, 0.0, 1.0);
      }`,

    // 宣纸 + 墨：水墨晕染（原始风格）与 沙画灯箱（多层光学透沙）
    display: `
      precision highp float;
      varying vec2 vUv, vL, vR, vT, vB;
      uniform sampler2D uDye;
      uniform sampler2D uSandBed;
      uniform sampler2D uSandGrain;
      uniform vec2 resolution;
      uniform float night;
      uniform float time;
      uniform vec3 tint;
      uniform float sand;
      uniform float hasBed;
      uniform float hasGrain;
      float hash (vec2 p) {
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }
      float vnoise (vec2 p) {
        vec2 i = floor(p), f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
                   mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
      }
      void main () {
        vec2 px = gl_FragCoord.xy;
        // 纸纹：横竖帘纹 + 纤维 + 大块的旧色
        float fiber = vnoise(px * vec2(0.9, 0.035)) * 0.5 + vnoise(px * vec2(0.035, 0.9)) * 0.5;
        float grain = hash(px);
        float cloud = vnoise(px * 0.004) * 0.6 + vnoise(px * 0.013) * 0.4;
        float paperTex = (fiber - 0.5) * 0.045 + (grain - 0.5) * 0.028 + (cloud - 0.5) * 0.05;
        vec2 q = vUv - 0.5;
        float vig = smoothstep(0.35, 0.95, length(q * vec2(1.0, 0.85)));

        vec3 raw = texture2D(uDye, vUv).rgb;
        vec3 d = max(raw, 0.0);
        // 墨的边缘比中心深（水渍边），用浓度梯度近似
        vec3 dl = texture2D(uDye, vL).rgb, dr = texture2D(uDye, vR).rgb;
        vec3 dt = texture2D(uDye, vT).rgb, db = texture2D(uDye, vB).rgb;
        float tot = d.r + d.g + d.b;
        if (sand > 0.5) {
          // —— 沙画：透光灯箱上的细石英沙。连续光学透射 + 微粒浮雕，告别二值噪点
          float glow = 1.0 - smoothstep(0.06, 0.92, length(q * vec2(0.96, 1.08)));
          float breathe = 1.0 + 0.016 * sin(time * 0.65 + vUv.x * 2.2) + 0.01 * cos(time * 0.42 - vUv.y * 1.9);
          // 细沙微粒纹理：优先采样 Nano Banana 生成的无缝石英微粒贴图，辅以多尺度程序细纹
          float gTex = hasGrain > 0.5
            ? (texture2D(uSandGrain, px / 280.0).r * 0.62 + texture2D(uSandGrain, px / 620.0 + vec2(0.37, 0.61)).g * 0.38)
            : (vnoise(px * 0.38) * 0.55 + vnoise(px * 0.14 + 9.2) * 0.45);
          float gSpark = hash(floor(px / 1.4));
          float grainDelta = (gTex - 0.5) * 0.52 + (gSpark - 0.5) * 0.14;

          // 灯箱底沙：优先使用真实透光沙盘贴图，柔和呼吸微动
          vec2 bedUv = clamp((vUv - 0.5) * (0.985 + 0.008 * sin(time * 0.25)) + 0.5 + vec2(sin(time * 0.18) * 0.003, cos(time * 0.14) * 0.002), 0.002, 0.998);
          float sweepArc = vnoise(vec2(px.x * 0.0028 + px.y * 0.0014, px.y * 0.019 - px.x * 0.0045));
          vec3 procBed = mix(vec3(0.68, 0.41, 0.17), vec3(0.99, 0.89, 0.66), glow);
          procBed *= 0.94 + 0.08 * sweepArc + grainDelta * 0.07;
          vec3 bedDay = hasBed > 0.5 ? texture2D(uSandBed, bedUv).rgb : procBed;
          bedDay = mix(bedDay, procBed, 0.28) * tint * breathe;

          // 手指拨开的亮痕：边缘保留细沙拖丝与零星滞留沙粒，不再是生硬色块
          float wipeRaw = max(-raw.r, 0.0);
          float bristle = (vnoise(px * 0.065 + vec2(time * 0.02, 0.0)) - 0.5) * 0.11 + (gTex - 0.5) * 0.18;
          float wipe = smoothstep(0.05, 0.32, wipeRaw + bristle * smoothstep(0.02, 0.18, wipeRaw));
          vec3 clearGlass = mix(vec3(0.95, 0.76, 0.45), vec3(1.0, 0.95, 0.80), glow) * tint * breathe;
          clearGlass *= 1.0 + (gTex - 0.5) * 0.05;
          // 亮痕中心偶尔残留一两粒极细反光石英砂
          float stray = smoothstep(0.87, 0.98, gTex * 0.7 + gSpark * 0.3) * wipe * 0.22;
          vec3 baseDay = mix(bedDay, clearGlass, wipe * 0.88);
          baseDay = mix(baseDay, vec3(0.46, 0.25, 0.09), stray);

          // 沙埂（被推到两边的沙）与落沙：按比尔-朗伯光学厚度透出琥珀→焦糖→深褐
          float ridge = max(-raw.g, 0.0) * (1.0 - wipe * 0.86);
          float amt = d.r * 2.15 + d.g * 1.7 + d.b * 1.7 + ridge * 2.95;
          float cov = 1.0 - exp(-amt * 1.38);
          // 只在有沙与过渡边缘强化真实沙粒质感，空盘保持通透洁净
          float edgeBand = cov * (1.0 - cov) * 4.0;
          float covG = clamp(cov + grainDelta * (0.16 * smoothstep(0.02, 0.25, cov) + 0.34 * edgeBand), 0.0, 1.0);
          float vis = smoothstep(0.03, 0.96, covG);

          // 三维沙堆斜坡迎光浮雕（由流体与沙埂高度梯度计算法线）
          float hl = max(dl.r, 0.0) + max(dl.g, 0.0) + max(dl.b, 0.0) + max(-dl.g, 0.0) * 1.4;
          float hr = max(dr.r, 0.0) + max(dr.g, 0.0) + max(dr.b, 0.0) + max(-dr.g, 0.0) * 1.4;
          float ht = max(dt.r, 0.0) + max(dt.g, 0.0) + max(dt.b, 0.0) + max(-dt.g, 0.0) * 1.4;
          float hb = max(db.r, 0.0) + max(db.g, 0.0) + max(db.b, 0.0) + max(-db.g, 0.0) * 1.4;
          float slope = clamp((ht - hb - (hr - hl)) * 1.35, -0.45, 0.45);
          float rimGlow = smoothstep(0.08, 0.42, covG) * (1.0 - smoothstep(0.42, 0.82, covG));

          // 透光沙色阶：薄沙透暖金琥珀 → 中沙呈焦糖赭褐 → 厚沙如天鹅绒深咖
          vec3 thinAmber = vec3(0.76, 0.45, 0.15);
          vec3 midSienna = vec3(0.39, 0.19, 0.062);
          vec3 deepUmber = vec3(0.115, 0.058, 0.024);
          vec3 sandCol = vis < 0.5
            ? mix(thinAmber, midSienna, vis * 2.0)
            : mix(midSienna, deepUmber, (vis - 0.5) * 2.0);
          sandCol *= 0.88 + 0.24 * gTex;
          // 透光边缘暖金散射 + 沙堆斜面受光 + 朱/青矿物微暖色相
          sandCol += rimGlow * vec3(0.16, 0.085, 0.02);
          sandCol += slope * vec3(0.18, 0.11, 0.045) * smoothstep(0.1, 0.6, vis);
          sandCol += d.g * vec3(0.14, 0.025, 0.005) + d.b * vec3(0.0, 0.035, 0.03);
          // 细微石英反光点
          sandCol += smoothstep(0.955, 0.995, gSpark * 0.55 + gTex * 0.45) * vec3(0.24, 0.17, 0.08) * (1.0 - vis * 0.5);
          vec3 sday = mix(baseDay, sandCol, vis);

          // 夜：灯箱熄灭，暗墨玻璃台面上沙粒泛起月下暖金微光
          float bedLum = dot(bedDay, vec3(0.299, 0.587, 0.114));
          vec3 nbg = vec3(0.038, 0.032, 0.038) * (0.62 + 0.68 * glow) + vec3(0.032, 0.024, 0.014) * bedLum;
          nbg *= 1.0 - 0.52 * wipe;
          // 月光下细微底沙光泽（柔和而不刺眼）
          nbg += smoothstep(0.68, 0.98, gTex) * vec3(0.055, 0.044, 0.028) * (1.0 - wipe) * (0.4 + 0.6 * glow);
          vec3 nSand = mix(vec3(0.66, 0.54, 0.34), vec3(0.96, 0.85, 0.62), smoothstep(0.15, 0.85, vis));
          nSand *= 0.82 + 0.36 * gTex;
          nSand += slope * vec3(0.14, 0.11, 0.07);
          nSand += d.g * vec3(0.10, -0.04, -0.08) + d.b * vec3(-0.08, 0.02, 0.07);
          vec3 snight = mix(nbg, nSand, vis * mix(0.68, 0.96, vis));

          float nn = smoothstep(0.0, 0.82, night);                               // 卷里的夜只到八分：沙画里灯箱这时已经熄尽，不留半明半暗的浑色
          gl_FragColor = vec4(mix(sday, snight, nn), 1.0);
          return;
        }
        float edge = length(vec2((dr.r + dr.g + dr.b) - (dl.r + dl.g + dl.b),
                                 (dt.r + dt.g + dt.b) - (db.r + db.g + db.b)));
        float pool = 1.0 + 0.7 * edge / (0.4 + tot);
        // 墨吃进纸纤维：纸纹调制浓度
        float soak = 1.0 + ((fiber - 0.5) * 0.55 + (grain - 0.5) * 0.25) * mix(1.0, 0.12, night);
        d *= soak * pool;

        // 白昼：减色
        vec3 paper = vec3(0.925, 0.902, 0.848) * tint + paperTex;
        paper *= 1.0 - vig * 0.10;
        vec3 absorb = d.r * vec3(2.9, 2.85, 2.7)
                    + d.g * vec3(0.30, 2.60, 2.50)
                    + d.b * vec3(2.50, 1.05, 0.75);
        vec3 day = paper * exp(-absorb);

        // 夜：淡墨发光
        vec3 bg = vec3(0.030, 0.040, 0.055) + paperTex * 0.16;
        bg *= 1.0 - vig * 0.45;
        vec3 e = 1.0 - exp(-d * 2.2);
        vec3 nightc = bg + e.r * vec3(0.66, 0.68, 0.66)
                         + e.g * vec3(0.86, 0.22, 0.17)
                         + e.b * vec3(0.22, 0.70, 0.72);

        gl_FragColor = vec4(mix(day, nightc, night), 1.0);
      }`
  };

  function Fluid(canvas) {
    this.canvas = canvas;
    this.ok = false;
    this.night = 0;
    this.tint = [1, 1, 1];
    this.cfg = {
      simRes: 144, dyeRes: 720,
      velDissipation: 0.55, dyeDissipation: 0.14,
      pressureIters: 18, curl: 24
    };
    const opts = { alpha: false, depth: false, stencil: false, antialias: false, preserveDrawingBuffer: false };
    let gl = canvas.getContext('webgl2', opts);
    const gl2 = !!gl;
    if (!gl) gl = canvas.getContext('webgl', opts) || canvas.getContext('experimental-webgl', opts);
    if (!gl) return;
    this.gl = gl;

    let halfFloat, linear = true;
    if (gl2) {
      gl.getExtension('EXT_color_buffer_float');
      gl.getExtension('EXT_color_buffer_half_float');
      halfFloat = gl.HALF_FLOAT;
    } else {
      const hf = gl.getExtension('OES_texture_half_float');
      if (!hf) return;
      halfFloat = hf.HALF_FLOAT_OES;
      linear = !!gl.getExtension('OES_texture_half_float_linear');
    }
    this.fmt = { internal: gl2 ? gl.RGBA16F : gl.RGBA, format: gl.RGBA, type: halfFloat };
    this.linear = linear;
    if (!this._supported()) return;

    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, -1, 1, 1, 1, 1, -1]), gl.STATIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array([0, 1, 2, 0, 2, 3]), gl.STATIC_DRAW);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.enableVertexAttribArray(0);

    const vs = this._shader(gl.VERTEX_SHADER, VERT);
    this.prog = {};
    for (const k in FRAG) this.prog[k] = this._program(vs, this._shader(gl.FRAGMENT_SHADER, FRAG[k]));
    this._dummyTex = this._makeTex(null, gl.CLAMP_TO_EDGE);
    this.sandBedTex = null;
    this.sandGrainTex = null;
    this.t0 = performance.now();
    this.ok = true;
    this.resize();

    canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.ok = false; });
    canvas.addEventListener('webglcontextrestored', () => location.reload());
  }

  Fluid.prototype._shader = function (type, src) {
    const gl = this.gl, s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) console.error(gl.getShaderInfoLog(s));
    return s;
  };
  Fluid.prototype._program = function (vs, fs) {
    const gl = this.gl, p = gl.createProgram();
    gl.attachShader(p, vs); gl.attachShader(p, fs);
    gl.bindAttribLocation(p, 0, 'aPosition');
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) console.error(gl.getProgramInfoLog(p));
    const u = {}, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < n; i++) { const name = gl.getActiveUniform(p, i).name; u[name] = gl.getUniformLocation(p, name); }
    return { p, u };
  };
  Fluid.prototype._supported = function () {
    const gl = this.gl, f = this.fmt;
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, f.internal, 4, 4, 0, f.format, f.type, null);
    const fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.deleteFramebuffer(fbo); gl.deleteTexture(tex);
    return ok;
  };
  Fluid.prototype._fbo = function (w, h, filter) {
    const gl = this.gl, f = this.fmt;
    gl.activeTexture(gl.TEXTURE0);
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, f.internal, w, h, 0, f.format, f.type, null);
    const fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    gl.viewport(0, 0, w, h);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    return { tex, fbo, w, h, tx: 1 / w, ty: 1 / h };
  };
  Fluid.prototype._double = function (w, h, filter) {
    let a = this._fbo(w, h, filter), b = this._fbo(w, h, filter);
    return { get read() { return a; }, get write() { return b; }, swap() { const t = a; a = b; b = t; }, w, h, tx: 1 / w, ty: 1 / h };
  };
  Fluid.prototype._res = function (res) {
    const gl = this.gl;
    let ar = gl.drawingBufferWidth / gl.drawingBufferHeight;
    if (ar < 1) ar = 1 / ar;
    const min = Math.round(res), max = Math.round(res * ar);
    return gl.drawingBufferWidth > gl.drawingBufferHeight ? { w: max, h: min } : { w: min, h: max };
  };

  Fluid.prototype.resize = function () {
    if (!this.gl) return;
    const c = this.canvas, dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    const w = Math.max(2, Math.floor(c.clientWidth * dpr)), h = Math.max(2, Math.floor(c.clientHeight * dpr));
    if (c.width === w && c.height === h && this.vel) return;
    c.width = w; c.height = h;
    this.cssW = c.clientWidth; this.cssH = c.clientHeight;
    if (!this.ok) return;
    const gl = this.gl, s = this._res(this.cfg.simRes), d = this._res(this.cfg.dyeRes);
    const lin = this.linear ? gl.LINEAR : gl.NEAREST;
    // 窗口变了就重新铺纸（墨迹不保留，简单可靠）
    this.vel = this._double(s.w, s.h, lin);
    this.dye = this._double(d.w, d.h, lin);
    this.div = this._fbo(s.w, s.h, gl.NEAREST);
    this.curlT = this._fbo(s.w, s.h, gl.NEAREST);
    this.prs = this._double(s.w, s.h, gl.NEAREST);
  };

  Fluid.prototype._use = function (name) {
    const pr = this.prog[name];
    this.gl.useProgram(pr.p);
    return pr.u;
  };
  Fluid.prototype._blit = function (target) {
    const gl = this.gl;
    if (target) { gl.viewport(0, 0, target.w, target.h); gl.bindFramebuffer(gl.FRAMEBUFFER, target.fbo); }
    else { gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight); gl.bindFramebuffer(gl.FRAMEBUFFER, null); }
    gl.drawElements(gl.TRIANGLES, 6, gl.UNSIGNED_SHORT, 0);
  };
  Fluid.prototype._bind = function (unit, fbo) {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, fbo.tex);
    return unit;
  };

  /* x,y 为页面像素；vx,vy 为像素/秒；pig=[墨,朱,青] 浓度；r 为像素半径 */
  Fluid.prototype.splat = function (x, y, vx, vy, pig, r) {
    if (!this.ok) return;
    const gl = this.gl, W = this.cssW, H = this.cssH;
    const px = x / W, py = 1 - y / H, rad = (r / H) * (r / H);
    let u = this._use('splat');
    gl.uniform1f(u.aspectRatio, W / H);
    gl.uniform2f(u.point, px, py);
    gl.uniform1f(u.radius, rad);
    if (vx || vy) {
      gl.uniform1i(u.uTarget, this._bind(0, this.vel.read));
      gl.uniform3f(u.color, vx * this.vel.w / W, -vy * this.vel.h / H, 0);
      this._blit(this.vel.write); this.vel.swap();
    }
    if (pig && (pig[0] || pig[1] || pig[2])) {
      gl.uniform1i(u.uTarget, this._bind(0, this.dye.read));
      gl.uniform3f(u.color, pig[0], pig[1], pig[2]);
      this._blit(this.dye.write); this.dye.swap();
    }
  };

  /* 泼水：冲淡墨色并向外推开 */
  Fluid.prototype.wash = function (x, y, r, strength) {
    if (!this.ok) return;
    const gl = this.gl, W = this.cssW, H = this.cssH;
    const u = this._use('wash');
    gl.uniform1f(u.aspectRatio, W / H);
    gl.uniform2f(u.point, x / W, 1 - y / H);
    gl.uniform1f(u.radius, (r / H) * (r / H));
    gl.uniform1f(u.strength, strength);
    gl.uniform1i(u.uTarget, this._bind(0, this.dye.read));
    this._blit(this.dye.write); this.dye.swap();
  };

  /* 整体褪色（「空」字） */
  Fluid.prototype.fade = function (k) {
    if (!this.ok) return;
    const gl = this.gl, u = this._use('clear');
    gl.uniform1i(u.uTexture, this._bind(0, this.dye.read));
    gl.uniform1f(u.value, k);
    this._blit(this.dye.write); this.dye.swap();
  };

  Fluid.prototype.step = function (dt) {
    if (!this.ok) return;
    const gl = this.gl, c = this.cfg, vel = this.vel;
    gl.disable(gl.BLEND);
    let u = this._use('curl');
    gl.uniform2f(u.texelSize, vel.tx, vel.ty);
    gl.uniform1i(u.uVelocity, this._bind(0, vel.read));
    this._blit(this.curlT);

    u = this._use('vorticity');
    gl.uniform2f(u.texelSize, vel.tx, vel.ty);
    gl.uniform1i(u.uVelocity, this._bind(0, vel.read));
    gl.uniform1i(u.uCurl, this._bind(1, this.curlT));
    gl.uniform1f(u.curl, c.curl);
    gl.uniform1f(u.dt, dt);
    this._blit(vel.write); vel.swap();

    u = this._use('divergence');
    gl.uniform2f(u.texelSize, vel.tx, vel.ty);
    gl.uniform1i(u.uVelocity, this._bind(0, vel.read));
    this._blit(this.div);

    u = this._use('clear');
    gl.uniform1i(u.uTexture, this._bind(0, this.prs.read));
    gl.uniform1f(u.value, 0.8);
    this._blit(this.prs.write); this.prs.swap();

    u = this._use('pressure');
    gl.uniform2f(u.texelSize, vel.tx, vel.ty);
    gl.uniform1i(u.uDivergence, this._bind(0, this.div));
    for (let i = 0; i < c.pressureIters; i++) {
      gl.uniform1i(u.uPressure, this._bind(1, this.prs.read));
      this._blit(this.prs.write); this.prs.swap();
    }

    u = this._use('gradient');
    gl.uniform2f(u.texelSize, vel.tx, vel.ty);
    gl.uniform1i(u.uPressure, this._bind(0, this.prs.read));
    gl.uniform1i(u.uVelocity, this._bind(1, vel.read));
    this._blit(vel.write); vel.swap();

    u = this._use('advection');
    gl.uniform2f(u.texelSize, vel.tx, vel.ty);
    gl.uniform2f(u.dyeTexelSize, vel.tx, vel.ty);
    gl.uniform1f(u.manual, this.linear ? 0 : 1);
    gl.uniform1i(u.uVelocity, this._bind(0, vel.read));
    gl.uniform1i(u.uSource, this._bind(0, vel.read));
    gl.uniform1f(u.dt, dt);
    gl.uniform1f(u.dissipation, c.velDissipation);
    gl.uniform1f(u.negDiss, -1);
    this._blit(vel.write); vel.swap();

    gl.uniform2f(u.dyeTexelSize, this.dye.tx, this.dye.ty);
    gl.uniform1i(u.uVelocity, this._bind(0, vel.read));
    gl.uniform1i(u.uSource, this._bind(1, this.dye.read));
    gl.uniform1f(u.dissipation, c.dyeDissipation);
    gl.uniform1f(u.negDiss, c.negDissipation == null ? -1 : c.negDissipation);
    this._blit(this.dye.write); this.dye.swap();
  };

  Fluid.prototype._makeTex = function (img, wrap) {
    const gl = this.gl, tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
    if (img) {
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    } else {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([128, 128, 128, 255]));
    }
    return tex;
  };
  /* 注入沙画灯箱底图与无缝细沙微粒贴图（本地 file:// 若跨域受限则自动退回程序纹理） */
  Fluid.prototype.setSandTextures = function (bedImg, grainImg) {
    if (!this.ok) return;
    const gl = this.gl;
    try {
      if (bedImg && !this.sandBedTex) this.sandBedTex = this._makeTex(bedImg, gl.CLAMP_TO_EDGE);
      if (grainImg && !this.sandGrainTex) this.sandGrainTex = this._makeTex(grainImg, gl.REPEAT);
    } catch (err) { /* 静默退回程序沙纹 */ }
  };

  Fluid.prototype.render = function () {
    if (!this.ok) return;
    const gl = this.gl, u = this._use('display');
    gl.uniform2f(u.texelSize, this.dye.tx, this.dye.ty);
    gl.uniform2f(u.resolution, gl.drawingBufferWidth, gl.drawingBufferHeight);
    gl.uniform1f(u.night, this.night);
    gl.uniform1f(u.sand, this.sand || 0);
    gl.uniform1f(u.hasBed, this.sandBedTex ? 1 : 0);
    gl.uniform1f(u.hasGrain, this.sandGrainTex ? 1 : 0);
    gl.uniform1f(u.time, (performance.now() - this.t0) / 1000);
    gl.uniform3f(u.tint, this.tint[0], this.tint[1], this.tint[2]);
    gl.uniform1i(u.uDye, this._bind(0, this.dye.read));
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, this.sandBedTex || this._dummyTex);
    gl.uniform1i(u.uSandBed, 1);
    gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, this.sandGrainTex || this._dummyTex);
    gl.uniform1i(u.uSandGrain, 2);
    this._blit(null);
  };

  MS.Fluid = Fluid;
})();
