/* 词源 · style.js — 世界的画法（风格）与沙画多层光影动画引擎
 *   ink   水墨晕染（默认）：宣纸、墨、淡彩
 *   sand  沙画：透光灯箱上的多层细沙——
 *         Layer 0  WebGL 透光玻璃底沙与手指雕塑沙埂（assets/sand/lightbox.jpg + grain.jpg）
 *         Layer 1  远景流沙山峦视差层（assets/sand/horizon.png / horizon-night.png）
 *         Layer 2  背景浮沙流霭（assets/sand/veil-amber.png / veil-gold.png）
 *         Layer 3  万物物象 + 擦亮玻璃光晕 + 细石英沙表融合（Style.grain）
 *         Layer 4  前景沙台堆沙边框与微视差（assets/sand/frame.png / frame-night.png）
 *         Layer 5  前景流沙金纱、落沙倾泻粒子、指尖飞砂、拂掌清台动画
 *
 * 物象自己的画法一行不改；所有多层贴图优雅加载，加载前或离线环境自动退回程序渲染。
 */
(function () {
  'use strict';
  const MS = (window.MS = window.MS || {});
  const TAU = Math.PI * 2;
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

  /* 沙画的调色盘：白昼是琥珀透光灯箱（焦糖→深褐），夜里灯熄、沙粒泛起月下暖金。     白昼               夜 */
  const SAND = {
    ink:    [[44, 24, 9],      [242, 218, 170]],
    red:    [[126, 50, 16],    [248, 182, 118]],
    green:  [[72, 52, 20],     [202, 206, 158]],
    leaf:   [[86, 62, 24],     [214, 208, 152]],
    yellow: [[194, 134, 48],   [255, 226, 158]],
    pink:   [[178, 108, 64],   [252, 204, 166]],
    orange: [[166, 86, 26],    [252, 186, 114]],
    blue:   [[62, 46, 32],     [184, 192, 198]],
    paper:  [[246, 214, 152],  [12, 10, 11]],
    white:  [[255, 242, 204],  [254, 242, 210]],
    warm:   [[222, 156, 72],   [255, 214, 138]],
    cream:  [[238, 196, 128],  [252, 232, 184]]
  };

  /* 发光之物（日、灯、火、霞、光）在沙画里不是一团深色的沙，而是擦亮的灯箱玻璃：暖色化作透出的暖光 */
  const GLASS = Object.assign({}, SAND);
  for (const [k, c] of [
    ['red', [255, 234, 182]], ['orange', [255, 244, 208]], ['yellow', [255, 248, 218]],
    ['warm', [255, 240, 198]], ['pink', [255, 238, 196]], ['cream', [255, 248, 220]]
  ]) GLASS[k] = [c, SAND[k][1]];
  const LUM = { sun: 1, lantern: 1, fire: 1, glow: 1, light: 1 };

  /* ---------- 多层贴图资源（Nano Banana 生成 + 透明通道预处理） ---------- */
  const IMG_SRCS = {
    bed: 'assets/sand/lightbox.jpg',
    grain: 'assets/sand/grain.jpg',
    horizon: 'assets/sand/horizon.png',
    horizonN: 'assets/sand/horizon-night.png',
    frame: 'assets/sand/frame.png',
    frameN: 'assets/sand/frame-night.png',
    veilGold: 'assets/sand/veil-gold.png',
    veilAmber: 'assets/sand/veil-amber.png'
  };
  const imgs = {};
  let assetsStarted = false, fluidRef = null, grainPat = null, grainPatCtx = null;

  function loadAssets() {
    if (assetsStarted) return;
    assetsStarted = true;
    for (const k in IMG_SRCS) {
      const im = new Image();
      im.decoding = 'async';
      im.onload = () => {
        imgs[k] = im;
        if (k === 'grain') grainPat = null;
        if (fluidRef && (k === 'bed' || k === 'grain')) fluidRef.setSandTextures(imgs.bed, imgs.grain);
      };
      im.src = IMG_SRCS[k];
    }
  }

  /* ---------- 多层动态与粒子状态 ---------- */
  const A = {
    t: 0,
    wind: 0.12,
    px: 0, py: 0,       // 平滑视差（-1..1）
    motes: [],          // 漂浮于灯箱光束中的微金沙尘
    grains: [],         // 落字倾泻、指尖飞溅、拂掌掀起的物理细沙粒
    sweep: 0,           // 拂掌清台进度（0 = 未启动，0..1.05 进行中）
    sweepDur: 1.05,
    initedW: 0, initedH: 0
  };

  function seedMotes(W, H) {
    A.motes.length = 0;
    A.initedW = W; A.initedH = H;
    const n = 42;
    for (let i = 0; i < n; i++) {
      A.motes.push({
        x: Math.random() * W,
        y: Math.random() * H,
        r: 0.7 + Math.random() * 1.9,
        vx: 4 + Math.random() * 12,
        vy: -2 - Math.random() * 8,
        ph: Math.random() * TAU,
        spd: 1.1 + Math.random() * 2.2,
        a: 0.18 + Math.random() * 0.42
      });
    }
  }

  const S = (MS.Style = {
    name: 'ink',
    list: [['ink', '水墨'], ['sand', '沙画']],
    pal: null,
    label() { return (S.list.find((x) => x[0] === S.name) || S.list[0])[1]; },
    next() { const i = S.list.findIndex((x) => x[0] === S.name); return S.list[(i + 1) % S.list.length][0]; },
    bindFluid(fluid) {
      fluidRef = fluid;
      if (imgs.bed || imgs.grain) fluidRef.setSandTextures(imgs.bed, imgs.grain);
    },
    set(name) {
      if (!S.list.some((x) => x[0] === name)) name = 'ink';
      S.name = name;
      S.pal = name === 'sand' ? SAND : null;
      for (const x of S.list) document.body.classList.toggle(x[0], x[0] === name && name !== 'ink');
      if (name === 'sand') loadAssets();
      return name;
    }
  });

  /* 画一样发光之物之前：四周以软沙暗环衬托，核心透出灯箱玻璃暖光；返回 true 则画完要 leave() */
  S.enter = function (e, ctx, w) {
    if (S.name !== 'sand' || !LUM[e.kind]) return false;
    const day = 1 - w.nightK, ageK = Math.min(1, e.age / 1.8);
    const cx = e.x, cy = e.y, r = e.kind === 'sun' ? (e.r || 42) : e.kind === 'fire' ? 36 : 28;
    if (day > 0.02 && (e.kind === 'sun' || e.kind === 'lantern' || e.kind === 'fire')) {
      ctx.save();
      ctx.globalAlpha *= ageK;
      // 外圈暗沙微衬（压出灯箱明暗层次）
      const gOut = ctx.createRadialGradient(cx, cy, r * 0.9, cx, cy, r * 2.9);
      gOut.addColorStop(0, w.ink(0.32 * day));
      gOut.addColorStop(0.42, w.ink(0.14 * day));
      gOut.addColorStop(1, w.ink(0));
      ctx.fillStyle = gOut;
      ctx.beginPath(); ctx.arc(cx, cy, r * 2.9, 0, TAU); ctx.fill();
      // 内核擦亮玻璃暖晕
      const gIn = ctx.createRadialGradient(cx, cy, 0, cx, cy, r * 1.45);
      gIn.addColorStop(0, 'rgba(255,248,224,' + (0.62 * day) + ')');
      gIn.addColorStop(0.55, 'rgba(255,230,170,' + (0.28 * day) + ')');
      gIn.addColorStop(1, 'rgba(255,220,150,0)');
      ctx.fillStyle = gIn;
      ctx.beginPath(); ctx.arc(cx, cy, r * 1.45, 0, TAU); ctx.fill();
      ctx.restore();
    } else if (w.nightK > 0.15) {
      // 夜色里灯火发出温暖琥珀微晕
      ctx.save();
      ctx.globalAlpha *= ageK * w.nightK;
      const gN = ctx.createRadialGradient(cx, cy, 0, cx, cy, r * 2.4);
      gN.addColorStop(0, 'rgba(255,214,132,0.34)');
      gN.addColorStop(0.45, 'rgba(220,144,58,0.12)');
      gN.addColorStop(1, 'rgba(220,144,58,0)');
      ctx.fillStyle = gN;
      ctx.beginPath(); ctx.arc(cx, cy, r * 2.4, 0, TAU); ctx.fill();
      ctx.restore();
    }
    S.pal = GLASS;
    return true;
  };
  S.lit = (kind) => S.name === 'sand' && !!LUM[kind];
  S.leave = function () { S.pal = S.name === 'sand' ? SAND : null; };

  /* ---------- 互动粒子接口：落字倾沙、指尖飞砂、拂掌清台 ---------- */
  S.burst = function (x, y, count) {
    if (S.name !== 'sand') return;
    const n = count || 36;
    for (let i = 0; i < n; i++) {
      if (A.grains.length > 260) A.grains.shift();
      const ang = Math.random() * TAU, sp = 18 + Math.random() * 88;
      // 一半自上方如指间漏沙倾落，一半向四周扬散
      const pour = i < n * 0.45;
      A.grains.push({
        x: x + (Math.random() - 0.5) * (pour ? 42 : 24),
        y: y + (pour ? -38 - Math.random() * 58 : (Math.random() - 0.5) * 20),
        vx: pour ? (Math.random() - 0.5) * 32 + A.wind * 30 : Math.cos(ang) * sp,
        vy: pour ? 24 + Math.random() * 68 : Math.sin(ang) * sp * 0.7 - 16,
        r: 0.8 + Math.random() * 2.0,
        age: 0,
        life: 0.75 + Math.random() * 1.15,
        kind: Math.random() < 0.35 ? 'spark' : 'sand'
      });
    }
  };

  S.fingerSparks = function (x, y, vx, vy) {
    if (S.name !== 'sand') return;
    const sp = Math.hypot(vx, vy);
    const n = sp > 420 ? 4 : sp > 120 ? 2 : 1;
    const len = sp || 1, nx = -vy / len, ny = vx / len;
    for (let i = 0; i < n; i++) {
      if (A.grains.length > 260) A.grains.shift();
      const side = Math.random() < 0.5 ? 1 : -1;
      const spread = 12 + Math.random() * 14;
      A.grains.push({
        x: x + nx * side * spread + (Math.random() - 0.5) * 6,
        y: y + ny * side * spread + (Math.random() - 0.5) * 6,
        vx: nx * side * (22 + Math.random() * 55) + vx * 0.08,
        vy: ny * side * (22 + Math.random() * 55) + vy * 0.08 - 10,
        r: 0.7 + Math.random() * 1.45,
        age: 0,
        life: 0.42 + Math.random() * 0.55,
        kind: Math.random() < 0.4 ? 'spark' : 'sand'
      });
    }
  };

  S.startSweep = function (W, H) {
    if (S.name !== 'sand') return;
    A.sweep = 0.001;
    // 预先伴随拂掌撒出一批顺风飞扬的沙粒
    for (let i = 0; i < 65; i++) {
      if (A.grains.length > 260) A.grains.shift();
      A.grains.push({
        x: -20 - Math.random() * W * 0.25,
        y: Math.random() * H,
        vx: W * (0.95 + Math.random() * 0.65),
        vy: (Math.random() - 0.5) * 140,
        r: 0.9 + Math.random() * 2.1,
        age: 0,
        life: 0.65 + Math.random() * 0.65,
        kind: Math.random() < 0.45 ? 'spark' : 'sand'
      });
    }
  };

  /* ---------- 每帧推进多层动画 ---------- */
  S.update = function (dt, W, H, world) {
    if (S.name !== 'sand') return;
    loadAssets();
    A.t += dt;
    const wWind = world ? world.wind : 0;
    A.wind += (wWind - A.wind) * Math.min(1, dt * 1.8);
    if (world && world.pointer && world.pointer.x > -500 && W > 1 && H > 1) {
      const tx = clamp((world.pointer.x / W - 0.5) * 2, -1, 1);
      const ty = clamp((world.pointer.y / H - 0.5) * 2, -1, 1);
      A.px += (tx - A.px) * Math.min(1, dt * 2.2);
      A.py += (ty - A.py) * Math.min(1, dt * 2.2);
    }
    if (!A.motes.length || Math.abs(A.initedW - W) > 120 || Math.abs(A.initedH - H) > 120) seedMotes(W, H);

    // 浮光微尘
    for (const m of A.motes) {
      m.ph += dt * m.spd;
      m.x += (m.vx + A.wind * 42 + Math.sin(m.ph * 0.7) * 6) * dt;
      m.y += (m.vy + Math.cos(m.ph * 0.5) * 4) * dt;
      if (m.x > W + 16) m.x = -16;
      else if (m.x < -16) m.x = W + 16;
      if (m.y < -16) { m.y = H + 14; m.x = Math.random() * W; }
      else if (m.y > H + 16) m.y = -14;
    }

    // 物理细沙粒
    const drag = Math.exp(-dt * 2.3);
    for (let i = A.grains.length - 1; i >= 0; i--) {
      const g = A.grains[i];
      g.age += dt;
      if (g.age >= g.life) { A.grains.splice(i, 1); continue; }
      g.vx = g.vx * drag + A.wind * 55 * dt;
      g.vy = g.vy * drag + 85 * dt;
      g.x += g.vx * dt;
      g.y += g.vy * dt;
    }

    // 拂掌清台进度
    if (A.sweep > 0) {
      A.sweep += dt;
      if (A.sweep >= A.sweepDur) A.sweep = 0;
    }
  };

  /* ---------- 辅助：无接缝横向平铺绘制 ---------- */
  function drawSeamlessX(ctx, img, ox, y, w, h, alpha) {
    if (!img || !img.complete || !img.naturalWidth || alpha <= 0.004) return;
    const x0 = ((ox % w) + w) % w;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.drawImage(img, x0 - w, y, w, h);
    ctx.drawImage(img, x0, y, w, h);
    if (x0 + w < w * 1.1) ctx.drawImage(img, x0 + w, y, w, h);
    ctx.restore();
  }

  /* ---------- Layer 1 & 2：物象之后的远景流沙山峦与背景流沙雾 ---------- */
  S.drawBack = function (ctx, W, H, night, opts) {
    if (S.name !== 'sand') return;
    const isScroll = !!(opts && opts.scroll);
    const camX = (opts && opts.camX) || 0;
    const nn = clamp(night / 0.82, 0, 1);
    const parX = isScroll ? -camX * 0.09 : -A.px * 18;
    const parY = isScroll ? 0 : -A.py * 7;

    // Layer 1：远景微动沙峦视差层（柔和托底，不喧宾夺主）
    const hzW = Math.max(W * 1.15, H * 1.9);
    const hzH = hzW * (720 / 1280);
    const hzY = H * 0.56 - hzH * 0.54 + parY + Math.sin(A.t * 0.22) * 3;
    const drift = A.t * 3.8 + parX;
    const baseAl = isScroll ? 0.14 : 0.24;
    if (nn < 0.99 && imgs.horizon) {
      drawSeamlessX(ctx, imgs.horizon, drift, hzY, hzW, hzH, baseAl * (1 - nn));
    }
    if (nn > 0.01 && imgs.horizonN) {
      drawSeamlessX(ctx, imgs.horizonN, drift, hzY, hzW, hzH, (baseAl + 0.06) * nn);
    }

    // Layer 2：背景慢速流沙薄霭
    const vW = Math.max(W * 1.25, H * 2.0);
    const vH = vW * (720 / 1280);
    const vY = (H - vH) * 0.5 + Math.sin(A.t * 0.28) * 14;
    const vDrift = A.t * (11 + A.wind * 26) + parX * 0.6;
    const breathe = 0.85 + 0.15 * Math.sin(A.t * 0.45);
    if (nn < 0.99 && imgs.veilAmber) {
      drawSeamlessX(ctx, imgs.veilAmber, vDrift, vY, vW, vH, 0.13 * breathe * (1 - nn));
    }
    if (nn > 0.01 && imgs.veilGold) {
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      drawSeamlessX(ctx, imgs.veilGold, vDrift, vY, vW, vH, 0.20 * breathe * nn);
      ctx.restore();
    }
  };

  /* ---------- Layer 3：物象表层细石英沙融合（替代生硬二值打孔） ---------- */
  let softPores = null, microSpecks = null, speckKey = '';
  function makeTile(size, fn) {
    const c = document.createElement('canvas'); c.width = c.height = size;
    const g = c.getContext('2d'), im = g.createImageData(size, size), d = im.data;
    for (let i = 0; i < d.length; i += 4) fn(d, i);
    g.putImageData(im, 0, 0);
    return c;
  }

  S.grain = function (ctx, W, H, night) {
    if (S.name !== 'sand') return;
    // 1. 极柔微孔：仅 0..16% 透光沙隙，细枝与人物眉眼清晰不散
    if (!softPores) {
      softPores = makeTile(256, (d, i) => {
        const r = Math.random();
        d[i] = d[i + 1] = d[i + 2] = 0;
        d[i + 3] = r < 0.22 ? 12 + Math.random() * 28 : 0;
      });
    }
    const key = night > 0.5 ? 'n' : 'd';
    if (speckKey !== key) {
      speckKey = key;
      const dark = night > 0.5 ? [96, 76, 46] : [30, 14, 5];
      const lite = night > 0.5 ? [255, 246, 218] : [255, 224, 158];
      microSpecks = makeTile(256, (d, i) => {
        const r = Math.random();
        const c = r < 0.14 ? dark : r > 0.91 ? lite : null;
        if (c) { d[i] = c[0]; d[i + 1] = c[1]; d[i + 2] = c[2]; d[i + 3] = 22 + Math.random() * 58; }
        else d[i + 3] = 0;
      });
    }

    ctx.save();
    // 柔沙透隙
    ctx.globalCompositeOperation = 'destination-out';
    ctx.fillStyle = ctx.createPattern(softPores, 'repeat');
    ctx.fillRect(0, 0, W, H);

    // 真实石英微粒贴图（Nano Banana 无缝沙粒）叠加到物象上
    if (imgs.grain && imgs.grain.complete && imgs.grain.naturalWidth) {
      if (!grainPat || grainPatCtx !== ctx) {
        grainPat = ctx.createPattern(imgs.grain, 'repeat');
        grainPatCtx = ctx;
      }
      if (grainPat) {
        ctx.globalCompositeOperation = 'source-atop';
        ctx.globalAlpha = night > 0.5 ? 0.16 : 0.22;
        ctx.fillStyle = grainPat;
        ctx.fillRect(0, 0, W, H);
      }
    }
    // 细微深浅反光晶粒
    ctx.globalCompositeOperation = 'source-atop';
    ctx.globalAlpha = 1;
    ctx.fillStyle = ctx.createPattern(microSpecks, 'repeat');
    ctx.fillRect(0, 0, W, H);
    ctx.restore();
  };

  /* ---------- Layer 4 & 5：前景堆沙台缘、飞扬金纱流沙、互动沙粒与拂掌清台 ---------- */
  S.drawFront = function (ctx, W, H, night, opts) {
    if (S.name !== 'sand') return;
    const isScroll = !!(opts && opts.scroll);
    const nn = clamp(night / 0.82, 0, 1);

    // Layer 4：前景沙台堆沙边缘（微视差呼吸，手卷模式已有上下堆沙绫边故淡退）
    if (!isScroll) {
      const padX = Math.max(24, W * 0.03), padY = Math.max(14, H * 0.025);
      const fx = -padX + A.px * 12, fy = -padY * 0.25 + A.py * 6;
      const fw = W + padX * 2, fh = H + padY * 1.4;
      if (nn < 0.99 && imgs.frame && imgs.frame.complete) {
        ctx.save(); ctx.globalAlpha = 0.56 * (1 - nn);
        ctx.drawImage(imgs.frame, fx, fy, fw, fh);
        ctx.restore();
      }
      if (nn > 0.01 && imgs.frameN && imgs.frameN.complete) {
        ctx.save(); ctx.globalAlpha = 0.66 * nn;
        ctx.drawImage(imgs.frameN, fx, fy, fw, fh);
        ctx.restore();
      }
    }

    // Layer 5A：前景漂移细沙金纱（与背景层错速形成多层空间感）
    const fvW = Math.max(W * 1.15, H * 1.85);
    const fvH = fvW * (720 / 1280);
    const fvY = (H - fvH) * 0.5 + Math.cos(A.t * 0.34) * 18 + A.py * 10;
    const fvDrift = A.t * (24 + A.wind * 55) + A.px * 22;
    const gustBoost = Math.min(0.18, Math.abs(A.wind) * 0.16);
    if (imgs.veilGold && imgs.veilGold.complete) {
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      const al = (nn > 0.5 ? 0.30 : 0.20) + gustBoost;
      drawSeamlessX(ctx, imgs.veilGold, fvDrift, fvY, fvW, fvH, al);
      ctx.restore();
    }
    if (nn < 0.85 && imgs.veilAmber && imgs.veilAmber.complete && Math.abs(A.wind) > 0.18) {
      drawSeamlessX(ctx, imgs.veilAmber, fvDrift * 1.25 + 180, fvY + 24, fvW, fvH, Math.min(0.22, Math.abs(A.wind) * 0.22) * (1 - nn));
    }

    // Layer 5B：光束中浮游的细金沙尘
    ctx.save();
    for (const m of A.motes) {
      const tw = 0.45 + 0.55 * Math.sin(m.ph);
      const al = m.a * tw * (nn > 0.5 ? 0.95 : 0.72);
      ctx.fillStyle = nn > 0.5
        ? 'rgba(255,232,174,' + al.toFixed(3) + ')'
        : 'rgba(255,244,210,' + al.toFixed(3) + ')';
      ctx.beginPath();
      ctx.arc(m.x + A.px * 8, m.y + A.py * 5, m.r, 0, TAU);
      ctx.fill();
    }
    ctx.restore();

    // Layer 5C：互动倾泻沙粒与指尖飞砂
    if (A.grains.length) {
      ctx.save();
      for (const g of A.grains) {
        const u = g.age / g.life;
        const al = Math.sin(Math.min(1, u * 4.5) * Math.PI * 0.5) * (1 - u * u);
        if (al <= 0.01) continue;
        if (g.kind === 'spark') {
          ctx.fillStyle = 'rgba(255,236,184,' + (al * (nn > 0.5 ? 0.92 : 0.78)).toFixed(3) + ')';
        } else {
          ctx.fillStyle = nn > 0.5
            ? 'rgba(232,198,138,' + (al * 0.82).toFixed(3) + ')'
            : 'rgba(84,42,14,' + (al * 0.76).toFixed(3) + ')';
        }
        ctx.beginPath();
        ctx.arc(g.x, g.y, g.r * (1 - u * 0.3), 0, TAU);
        ctx.fill();
      }
      ctx.restore();
    }

    // Layer 5D：拂掌清台多层流沙浪（替代原先的噪点黑墙）
    if (A.sweep > 0) {
      const p = clamp(A.sweep / A.sweepDur, 0, 1);
      const ep = p * p * (3 - 2 * p);
      const cx = (-0.22 + 1.44 * ep) * W;
      const bw = W * 0.34;
      const env = Math.sin(p * Math.PI);
      ctx.save();
      // 柔和流沙推浪渐变
      const gr = ctx.createLinearGradient(cx - bw, 0, cx + bw * 0.65, 0);
      if (nn > 0.5) {
        gr.addColorStop(0, 'rgba(20,15,12,0)');
        gr.addColorStop(0.45, 'rgba(232,196,132,' + (0.28 * env) + ')');
        gr.addColorStop(0.72, 'rgba(255,236,188,' + (0.42 * env) + ')');
        gr.addColorStop(1, 'rgba(255,236,188,0)');
      } else {
        gr.addColorStop(0, 'rgba(92,46,16,0)');
        gr.addColorStop(0.42, 'rgba(138,76,26,' + (0.36 * env) + ')');
        gr.addColorStop(0.68, 'rgba(72,36,12,' + (0.48 * env) + ')');
        gr.addColorStop(0.84, 'rgba(255,236,188,' + (0.34 * env) + ')');
        gr.addColorStop(1, 'rgba(255,236,188,0)');
      }
      ctx.fillStyle = gr;
      ctx.fillRect(cx - bw, 0, bw * 1.65, H);
      // 伴随拂掌滑过的真实流沙金纱贴图
      const veilImg = nn > 0.5 ? imgs.veilGold : imgs.veilAmber;
      if (veilImg && veilImg.complete) {
        ctx.globalAlpha = 0.65 * env;
        ctx.drawImage(veilImg, cx - bw * 1.1, -H * 0.08, bw * 2.1, H * 1.16);
      }
      if (imgs.veilGold && imgs.veilGold.complete) {
        ctx.globalCompositeOperation = 'screen';
        ctx.globalAlpha = 0.55 * env;
        ctx.drawImage(imgs.veilGold, cx - bw * 0.6, -H * 0.05, bw * 1.6, H * 1.1);
      }
      ctx.restore();
    }
  };
})();
