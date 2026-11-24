/* 词源 · yijing.js — 意境：写一句诗，按韵律找到相近的句子，把句中的意象化成画
 *
 * 字音  MS.YIN（poem-data.js）给出库里每个字的普通话读音。由此得：
 *       韵部  按韵母归入十四部（麻 波 皆 开 微 豪 尤 寒 文 唐 庚 齐 支 姑，近于「中华新韵」）
 *       平仄  一声二声为平，三声四声为仄（入声在普通话里已散入四声，这里不追）
 * 检索  在《声律启蒙》、名句选与三卷原文里找最相近的一句——「模糊匹配韵律」：
 *       写的就是句中的几个字   → 直接认出这一句
 *       共有的字、共有的意象   → 意思相近
 *       末字同韵（邻韵减半）   → 能押
 *       平仄的走向相合         → 念起来像
 *       字数相同（五言对五言） → 句式相当
 * 内置拼音也用这张字音表：意境里能敲出库中任何一个字，不限于能活的那些。
 */
(function () {
  'use strict';
  const MS = (window.MS = window.MS || {});
  const Lex = MS.Lex;
  /* 字 → 意象。《声律启蒙》里「乌」是金乌（日），诗里的乌、鸦、鹊却是鸟；另补几个诗里常见的 */
  const OVER = { '乌': '鸟', '鸦': '鸟', '鹊': '鸟', '鸭': '凫', '鹜': '凫', '鸳': '凫', '鸯': '凫' };
  const canon = new Proxy(Lex.canon, { get: (t, c) => OVER[c] || t[c] });
  const Y = (MS.Yi = { yin: {}, byPy: {} });

  /* ---------- 字音 ---------- */
  const GROUPS = {
    '麻': ['a', 'ia', 'ua'], '波': ['o', 'e', 'uo'], '皆': ['ie', 've'], '开': ['ai', 'uai'], '微': ['ei', 'ui'],
    '豪': ['ao', 'iao'], '尤': ['ou', 'iu'], '寒': ['an', 'ian', 'uan', 'van'], '文': ['en', 'in', 'un', 'vn'],
    '唐': ['ang', 'iang', 'uang'], '庚': ['eng', 'ing', 'ong', 'iong', 'ueng'], '齐': ['i', 'er', 'v'], '支': ['-i'], '姑': ['u']
  };
  const G_OF = {}; for (const g in GROUPS) for (const f of GROUPS[g]) G_OF[f] = g;
  const NEAR = { '文': '庚', '庚': '文', '支': '齐', '齐': '支', '波': '皆', '皆': '波', '寒': '唐', '唐': '寒' };
  const INIT = ['zh', 'ch', 'sh', 'b', 'p', 'm', 'f', 'd', 't', 'n', 'l', 'g', 'k', 'h', 'j', 'q', 'x', 'r', 'z', 'c', 's', 'y', 'w'];
  const YW = { yi: 'i', ya: 'ia', ye: 'ie', yao: 'iao', you: 'iu', yan: 'ian', yin: 'in', yang: 'iang', ying: 'ing', yong: 'iong', yu: 'v', yue: 've', yuan: 'van', yun: 'vn', yo: 'o',
    wu: 'u', wa: 'ua', wo: 'uo', wai: 'uai', wei: 'ui', wan: 'uan', wen: 'un', wang: 'uang', weng: 'ueng' };
  function finalOf(py) {
    if (YW[py]) return YW[py];
    const ini = INIT.find((i) => py.indexOf(i) === 0) || '';
    let f = py.slice(ini.length);
    if ('jqx'.indexOf(ini) >= 0 && ini) f = f.replace(/^u/, 'v');                 // ju qu xu 的 u 其实是 ü
    if (f === 'ue') f = 've';
    if (f === 'i' && ['zh', 'ch', 'sh', 'r', 'z', 'c', 's'].indexOf(ini) >= 0) f = '-i';   // 知 痴 诗 日 资 雌 思
    return f;
  }
  const freq = {};
  (function load() {
    const re = /([㐀-鿿])([a-z]+)([1-5])/g; let m;
    while ((m = re.exec(MS.YIN || ''))) {
      const f = finalOf(m[2]);
      Y.yin[m[1]] = { py: m[2], tone: +m[3], group: G_OF[f] || '', ping: +m[3] <= 2 };
      (Y.byPy[m[2]] = Y.byPy[m[2]] || []).push(m[1]);
    }
  })();

  /* ---------- 诗句库 ---------- */
  const isHan = (c) => /[㐀-鿿]/.test(c);
  const plain = (t) => Array.from(t).filter(isHan).join('');
  const CORPUS = [];
  function add(text, src, by, rhyme) {
    const p = plain(text); if (p.length < 3) return;
    const img = []; for (const c of p) { const k = canon[c]; if (k && img.indexOf(k) < 0) img.push(k); freq[c] = (freq[c] || 0) + 1; }
    const last = Y.yin[p[p.length - 1]];
    const parts = text.split(/[，；、。]/).map(plain).filter(Boolean);
    CORPUS.push({ text, src, by, rhyme, p, img, group: last ? last.group : '', tones: tonesOf(p), n: parts[parts.length - 1].length });
  }
  function tonesOf(p) { let s = ''; for (const c of p) { const y = Y.yin[c]; s += y ? (y.ping ? 'P' : 'Z') : '?'; } return s; }
  for (const [text, src] of MS.POEMS || []) add(text, src.replace(/^.*《/, '').replace('》', '') + ' · ' + src.replace(/《.*$/, '').replace(/·$/, ''), src);
  for (const L of Lex.lines) add(L.text, '声律启蒙 · ' + L.rhyme, '《声律启蒙》', L.rhyme);
  Y.size = CORPUS.length;
  // 同音字的先后：能活的字在前，其次看在库里出现得多不多
  for (const py in Y.byPy) Y.byPy[py].sort((a, b) => ((canon[b] === b) - (canon[a] === a)) || ((freq[b] || 0) - (freq[a] || 0)));

  /* 内置拼音的候选：整拼在前，前缀相合的在后 */
  Y.cands = function (buf) {
    if (!buf) return [];
    const out = (Y.byPy[buf] || []).slice();
    if (out.length < 9) {
      const more = [];
      for (const py in Y.byPy) if (py !== buf && py.indexOf(buf) === 0) for (const c of Y.byPy[py]) more.push(c);
      more.sort((a, b) => ((canon[b] === b) - (canon[a] === a)) || ((freq[b] || 0) - (freq[a] || 0)));
      for (const c of more) if (out.length < 27 && out.indexOf(c) < 0) out.push(c);
    }
    return out;
  };

  /* ---------- 模糊匹配 ---------- */
  /* 从句尾对齐，平仄相合的占几成 */
  function toneFit(a, b) {
    const n = Math.min(a.length, b.length, 7); if (n < 3) return 0;
    let hit = 0, tot = 0;
    for (let i = 1; i <= n; i++) { const x = a[a.length - i], y = b[b.length - i]; if (x === '?' || y === '?') continue; tot++; if (x === y) hit++; }
    return tot ? hit / tot : 0;
  }
  Y.match = function (raw, avoid) {
    const p = plain(raw); if (!p) return null;
    const mine = []; for (const c of p) { const k = canon[c]; if (k && mine.indexOf(k) < 0) mine.push(k); }
    const last = Y.yin[p[p.length - 1]], tones = tonesOf(p), set = new Set(p);
    let best = null, list = [];
    for (const L of CORPUS) {
      if (avoid && avoid.indexOf(L.text) >= 0) continue;
      const exact = p.length >= 2 && L.p.indexOf(p) >= 0;
      let chars = 0; for (const c of new Set(L.p)) if (set.has(c)) chars++;
      let img = 0; for (const k of L.img) if (mine.indexOf(k) >= 0) img++;
      if (!exact && !chars && !img && !(last && last.group && last.group === L.group)) continue;
      if (!L.img.length && !exact) continue;                                   // 句里没有能化的意象：画不出来
      const rhyme = !last || !last.group ? 0 : L.group === last.group ? 1 : NEAR[last.group] === L.group ? 0.5 : 0;
      const tf = toneFit(tones, L.tones);
      const score = (exact ? 100 + p.length * 4 : 0) + chars * 6 + img * 10 + rhyme * 14 + tf * 8 + (L.n === p.length ? 4 : 0) + Math.min(L.img.length, 4) * 1.5 + Math.random() * 2;
      const hit = { line: L, score, exact, chars, img, rhyme, tone: tf };
      list.push(hit);
      if (!best || score > best.score) best = hit;
    }
    if (!best) return null;
    list.sort((a, b) => b.score - a.score);
    const L = best.line;
    // 为什么是这一句
    const why = [];
    if (best.exact) why.push('正是此句');
    else {
      const shared = []; for (const c of new Set(L.p)) if (set.has(c)) shared.push(c);
      if (shared.length) why.push('同有「' + shared.slice(0, 4).join('') + '」');
      if (best.rhyme === 1 && last) why.push('同押' + last.group + '韵（' + p[p.length - 1] + ' · ' + L.p[L.p.length - 1] + '）');
      else if (best.rhyme === 0.5 && last) why.push(last.group + '、' + L.group + '邻韵');
      if (best.tone >= 0.6 && p.length >= 3) why.push('平仄合' + '零一二三四五六七八九十'[Math.round(best.tone * 10)] + '成');
    }
    // 要化的意象：先是你写的，再是那一句里的
    const images = mine.slice(); for (const k of L.img) if (images.indexOf(k) < 0) images.push(k);
    if ((images.indexOf('月') >= 0 || images.indexOf('星') >= 0) && !images.some((k) => '日昼夜曙'.indexOf(k) >= 0)) images.unshift('夜');   // 有月有星而不见日：是夜里
    return { input: p, text: L.text, src: L.src, by: L.by, rhyme: L.rhyme, exact: best.exact, why: why.join('，'), images: images.slice(0, 9), mine,
      tones: tones.replace(/P/g, '平').replace(/Z/g, '仄').replace(/\?/g, '·'), group: last ? last.group : '', more: list.slice(1, 4).map((h) => h.line.text) };
  };
})();
