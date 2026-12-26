// AI 的包裝：載入 wasm 與網路，給建議、跑練習桌
const ACTN = ['pass', 'disc', 'tsumo', 'ak', 'addk', 'chi', 'pon', 'mk', 'ron'];
const TAIN = ['莊家', '連莊', '聽牌', '自摸', '門清', '門清自摸', '圈風', '門風', '三元牌', '花牌', '花槓', '配牌花胡', '八仙過海', '七搶一', '天胡', '地胡', '人胡', '地聽', '大四喜', '小四喜', '大三元', '小三元', '字一色', '清一色', '湊一色', '五暗刻', '四暗刻', '三暗刻', '碰碰胡', '平胡', '全求人', '半求人', '中洞', '邊張', '單吊', '搶槓', '槓上開花', '海底撈月'];
class AI {
  // 真正的差 ≈ A×網路估的差＋B×試打的差；試打和網路的差距的變異數 ≈ T0＋T1×網路估的差（都由 train/search_eval.py 的對照量出來）
  static A = .25; static B = .75; static T0 = .0015; static T1 = .081;
  async init(wasm, nets, tta) {
    const b64 = s => { if (typeof Buffer !== 'undefined') return new Uint8Array(Buffer.from(s, 'base64')); const b = atob(s), a = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) a[i] = b.charCodeAt(i); return a; };
    const m = await WebAssembly.instantiate(typeof wasm === 'string' ? b64(wasm) : wasm, {}), x = this.x = m.instance.exports; x.init(); this.buf = x.memory.buffer; this.io = new Int32Array(this.buf, x.io(), 4096); this.fo = new Float32Array(this.buf, x.fo(), 8192);
    nets.forEach((n, k) => { const q = new Int16Array(b64(n.q).buffer), s = new Float32Array(b64(n.s).buffer), w = new Float32Array(this.buf, x.netp(k), n.n); for (let i = 0; i < n.n; i++) w[i] = q[i] * s[i >> 8]; if (x.netset(k, ...n.cfg) !== n.n) throw new Error('網路大小不對'); });
    this.nn = nets.length; x.nets(nets.length, tta || 1); return this; }
  rate(r, rake) { this.x.rate(r, rake); this.r = r; this.rake = rake; }
  // 讀出選項
  opts(n) { const F = this.fo, I = this.io, L = []; for (let i = 0; i < n; i++) { const f = F.subarray(i * 28, i * 28 + 28), um = []; for (let t = 0; t < 34; t++) if ((t < 32 ? I[3000 + 2 * i] >>> t : I[3001 + 2 * i] >>> (t - 32)) & 1) um.push(t); const o = { a: ACTN[f[0]], t: f[1], ting: !!f[2], ev: f[3], pr: Array.from(f.slice(4, 10)), val: Array.from(f.slice(10, 14)), d: f[14], U: f[15], risk: f[16], tai: f[17], E2: f[18], um }; if (f[19]) o.next = { t: f[20], ting: !!f[21] }; L.push(o); }
    const b = I[2999], W = F.subarray(96 * 28); return { opts: L, best: b, ready: [W[0], W[1], W[2]], wait: [0, 1, 2].map(j => Array.from(W.slice(3 + j * 34, 37 + j * 34))) }; }
  // 牌譜 h 的某個決定 D（格式見 tracker.js）→ 建議
  load(h, D) { const I = this.io, E = []; let last = null; for (const e of h.ev.slice(0, D.at)) { const k = { f: 0, d: 1, chi: 2, pon: 3, mk: 4, ak: 5, addk: 6 }[e.k]; E.push([k, e.p, e.t, e.k === 'd' ? (e.ting ? 1 : 0) : e.k === 'chi' ? e.c : 0]); if (e.k !== 'f') last = e; }
    if (D.k === 'claim' && !(last && last.k === 'd' && !(last.call && last !== h.ev[D.at - 1]) && last.p === D.from && last.t === D.tile)) E.push([1, D.from, D.tile, D.ting ? 1 : 0]);
    I[0] = Math.max(0, h.dealer); I[1] = h.round; I[2] = h.streak; I[3] = Math.max(0, h.wind); I[4] = D.left; I[5] = E.length; E.forEach((e, i) => I.set(e, 6 + 4 * i)); I.fill(0, 2000, 2034); for (const t of D.hand) if (t >= 0) I[2000 + t]++; I[2034] = D.k === 'turn' ? D.drawn : -1; I[2035] = D.passW ? 1 : 0; this.x.load(); }
  advise(h, D) { this.load(h, D); let n; if (D.rob) n = this.x.adviseRob(D.from, D.tile); else if (D.k === 'turn') n = this.x.adviseTurn(); else { const b = D.btn; n = this.x.adviseClaim(b ? (b.chi ? 1 : 0) | (b.pon ? 2 : 0) | (b.kong ? 4 : 0) | 8 : 15); } const r = this.opts(n);
    // 剩幾張是估的（羅盤被蓋住，通常牌河也有看不到的）：不賭等更大的，能胡就胡
    if (D.est) { const w = r.opts.findIndex(o => o.a === 'ron' || o.a === 'tsumo'); if (w >= 0) { r.best = w; for (const o of r.opts) o.ev = Math.min(o.ev, r.opts[w].ev); } } return r; }
  // ---- 實際打一圈比較 ----
  // 剛算完建議後呼叫：前 k 名可以比的話回傳選項數（0＝不用比，例如可以胡）
  deepBegin(claim, k) { return this.x.sbegin(k, claim ? 1 : 0); }
  // 每個選項再打 n 次（同一副牌），回傳累計：[{a,t,ting,n,sd,sd2}]，sd＝和第一名的差的總和
  deepRun(m, n, seed) { this.x.nets(this.nn, 1); this.x.srun(n, seed >>> 0); this.x.nets(this.nn, this.tta || 1); const f = this.fo.subarray(7000, 7000 + 10 * m), L = []; for (let i = 0; i < m; i++) { const q = f.subarray(i * 10); L.push({ a: ACTN[q[0]], t: q[1], ting: !!q[2], n: q[4], s: q[5], sd: q[7], sd2: q[8] }); } return L; }
  // 一次做完：最多 n 次或 ms 毫秒
  deep(claim, k, n, ms, seed) { const m = this.deepBegin(claim, k); if (!m) return null; const t0 = performance.now(); let L, c = 0; do { L = this.deepRun(m, 16, seed + c); c++; } while (c * 16 < n && performance.now() - t0 < ms); return L; }
  // 把試打結果（可以是好幾份）併進建議 r：試打愈不穩定，就愈靠向網路估的差
  static mix(r, Ls) { Ls = Ls.filter(Boolean); if (!Ls.length) return r; const find = z => r.opts.find(o => o.a === z.a && (o.a !== 'disc' && o.a !== 'chi' && o.a !== 'ak' && o.a !== 'addk' || o.t === z.t) && !!o.ting === z.ting), base = find(Ls[0][0]); if (!base) return r; const e0 = base.ev, done = [base];
    Ls[0].forEach((z, i) => { if (!i) return; const o = find(z); if (!o) return; let n = 0, s = 0, s2 = 0; for (const L of Ls) if (L[i]) { n += L[i].n; s += L[i].sd; s2 += L[i].sd2; } if (n < 8) return; const m = s / n, p = o.ev - e0, se2 = Math.max(1e-6, (s2 / n - m * m) / n), v = AI.T0 + AI.T1 * Math.abs(p), L = (m * v + p * se2) / (v + se2); o.net = o.ev; o.ev = e0 + AI.A * p + AI.B * L; o.rolls = n; done.push(o); });
    if (done.length > 1) { base.net = e0; base.rolls = done[1].rolls; let b = done[0]; for (const o of done) if (o.ev > b.ev) b = o; r.best = r.opts.indexOf(b); r.rolls = base.rolls; } return r; }
  dist(c, nm) { const I = this.io; for (let t = 0; t < 34; t++) I[2000 + t] = c[t]; return this.x.dist(nm); }
  // ---- 練習桌 ----
  deal(seed, dealer, round, streak, wind) { this.x.gnew(seed & 0xffffffff, Math.floor(seed / 4294967296) & 0xffffffff, dealer, round, streak, wind); return this.dump(); }
  dump() { this.x.gdump(); const I = this.io; let k = 0; const nx = () => I[k++], g = {}; for (const n of ['phase', 'cur', 'drawn', 'lastD', 'lastF', 'robT', 'robP', 'left', 'ban0', 'ban1', 'res', 'winner', 'loser', 'dealer', 'round', 'streak', 'wind', 'tai']) g[n] = nx(); g.ban = []; for (let t = 0; t < 34; t++) if ((t < 32 ? g.ban0 >>> t : g.ban1 >>> (t - 32)) & 1) g.ban.push(t); const n = nx(); g.items = []; for (let i = 0; i < 24; i++) { const id = nx(), v = nx(); if (i < n) g.items.push([TAIN[id], v]); }
    g.p = [0, 1, 2, 3].map(() => { const q = { c: [] }; for (let t = 0; t < 34; t++) q.c.push(nx()); const nm = nx(); q.m = []; for (let i = 0; i < 5; i++) { const ty = nx(), t = nx(), f = nx(); if (i < nm) q.m.push({ k: ['', 'chi', 'pon', 'mk', 'ak'][ty], t, from: f }); } q.fl = nx(); q.ting = nx(); q.tingAt = nx(); q.passW = nx(); const nd = nx(); q.d = []; for (let i = 0; i < 44; i++) { const t = nx(), c = nx(); if (i < nd) q.d.push({ t, call: c }); } q.payB = nx(); q.payT = nx(); return q; }); return g; }
  aiTurn(p, heur) { const v = this.x.gaiTurn(p, heur ? 1 : 0); return { a: v & 255, t: v >> 8 & 255, x: v >> 16 & 255 }; }
  aiClaim(p, heur) { const v = this.x.gaiClaim(p, heur ? 1 : 0); return { a: v & 255, t: v >> 8 & 255 }; }
  turn(a) { this.x.gturn(a.a, a.t, a.x || 0); }
  claims(L) { L.forEach((a, p) => { this.io[2 * p] = a ? a.a : 0; this.io[2 * p + 1] = a ? a.t : 0; }); this.x.gclaims(); }
  can(p) { const m = this.x.gcan(p); return { chi: !!(m & 1), pon: !!(m & 2), kong: !!(m & 4), hu: !!(m & 8), any: m }; }
  thinkTurn() { return this.opts(this.x.gthinkTurn()); }
  thinkClaim(p) { return this.opts(this.x.gthinkClaim(p)); }
}
// 背景執行緒：收到一個決定就算建議、再試打
function deepWorker() { let ai = null; self.onmessage = async e => { const m = e.data; try { if (m.init) { ai = await new AI().init(m.wasm, m.nets, m.tta); ai.tta = m.tta; self.postMessage({ ready: 1 }); return; } ai.rate(m.r, m.rake); ai.advise(m.h, m.D); self.postMessage({ id: m.id, L: ai.deep(m.D.k === 'claim', m.k, m.n, m.ms, m.seed) }); } catch (x) { self.postMessage({ id: m.id, L: null, err: String(x) }); } }; }
// w：可以用的執行緒，各自一次做一件（w.j）。做太久沒回答（比時限多 6 秒）或出錯的，關掉換新的，那件事當作沒有結果，不會讓別人一直等
class Pool {
  constructor(pack, tta, n) { this.w = []; this.q = []; this.id = this.ok = this.lost = 0; const src = `const ACTN=${JSON.stringify(ACTN)},TAIN=${JSON.stringify(TAIN)};${AI.toString()};(${deepWorker.toString()})()`, url = URL.createObjectURL(new Blob([src], { type: 'text/javascript' }));
    this.ready = new Promise((yes, no) => { this.add = () => { const w = new Worker(url), end = L => { clearTimeout(w.tm); const j = w.j; w.j = null; if (j) j.yes(L); };
      w.kill = () => { w.terminate(); this.w = this.w.filter(x => x !== w); end(null); if (++this.lost < 20) this.add(); else if (!this.w.length) for (const j of this.q.splice(0)) j.yes(null); this.pump(); };
      w.onerror = () => { if (this.w.includes(w)) w.kill(); else no(new Error('背景執行緒不能用')); };
      w.onmessage = e => { if (e.data.ready) { this.ok++; this.w.push(w); yes(); } else if (w.j && e.data.id === w.j.m.id) end(e.data.L); this.pump(); }; w.postMessage({ init: 1, wasm: pack.wasm, nets: pack.nets, tta }); }; for (let i = 0; i < n; i++) this.add(); }); }
  pump() { for (const w of this.w) while (!w.j && this.q.length) { const j = this.q.shift(); if (j.dead && j.dead()) { j.yes(null); continue; } w.j = j; w.tm = setTimeout(w.kill, j.m.ms + 6000); w.postMessage(j.m); } }
  job(m, first, dead) { return new Promise(yes => { m.id = ++this.id; this.q[first ? 'unshift' : 'push']({ m, dead, yes }); this.pump(); }); }
}
if (typeof module !== 'undefined') module.exports = { AI, ACTN, TAIN, Pool };
