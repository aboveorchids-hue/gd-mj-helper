// 讀牌：把一張 960×720 的遊戲視窗畫面讀成牌局狀態
const TW = {}; // 共用的小工具
TW.b64 = s => { if (typeof Buffer !== 'undefined') return new Uint8Array(Buffer.from(s, 'base64')); const b = atob(s), a = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) a[i] = b.charCodeAt(i); return a; };
TW.imp = { env: new Proxy({}, { get: (t, k) => (...a) => Math[k.replace(/f$/, '')](...a) }) };
class Reader {
  async init(pk) {
    const m = await WebAssembly.instantiate(TW.b64(pk.wasm), { env: {} }); const x = this.x = m.instance.exports; const mem = () => x.memory.buffer; this.mem = mem;
    const q = new Int16Array(TW.b64(pk.w).buffer), w = new Float32Array(mem(), x.wts(), q.length); let k = 0; for (const [n, s] of pk.blocks) for (let i = 0; i < n; i++, k++) w[k] = q[k] * s;
    new Float32Array(mem(), x.quads(), pk.q.length).set(pk.q); this.id = {}; pk.names.forEach((n, i) => this.id[n] = i); this.q = pk.q; this.names = pk.names;
    const p = new Int16Array(TW.b64(pk.pts).buffer), n = p.length / 5, P = new Float32Array(mem(), x.pts(), n * 5); for (let i = 0; i < n; i++) { P[5 * i] = p[5 * i] / 4; P[5 * i + 1] = p[5 * i + 1] / 4; for (let c = 2; c < 5; c++) P[5 * i + c] = p[5 * i + c]; } x.npts(n);
    let o = 0; this.tp = {}; const T = new Uint8Array(mem(), x.tpl(), 8000); for (const k in pk.tpl) { const a = pk.tpl[k], [h, w] = a[a.length - 1]; this.tp[k] = { w, h, off: [] }; for (let i = 0; i < a.length - 1; i++) { T.set(TW.b64(a[i]), o); x.tplInit(o, w * h); this.tp[k].off.push(o); o += w * h; } }
    x.reset(); return this; }
  // 整個畫面（RGBA）→ 找遊戲視窗。回傳 {score,s,x,y}（s：視窗 1 格＝畫面幾個像素）
  find(d, w, h) { const x = this.x, k = Math.min(1, 300 / Math.max(w, h)), fw = Math.round(w * k), fh = Math.round(h * k), F = new Uint8Array(this.mem(), x.fr(), fw * fh * 3), sx = w / fw, sy = h / fh; let o = 0;
    for (let j = 0; j < fh; j++) { const y0 = Math.floor(j * sy), y1 = Math.max(y0 + 1, Math.floor((j + 1) * sy)); for (let i = 0; i < fw; i++) { const x0 = Math.floor(i * sx), x1 = Math.max(x0 + 1, Math.floor((i + 1) * sx)); let r = 0, g = 0, b = 0, n = 0; for (let y = y0; y < y1; y++) for (let z = x0, p = (y * w + x0) * 4; z < x1; z++, p += 4) { r += d[p]; g += d[p + 1]; b += d[p + 2]; n++; } F[o++] = r / n; F[o++] = g / n; F[o++] = b / n; } }
    const m = Math.min(fw / 960, fh / 720), sc = x.find(fw, fh, m * .28, m * 1.003), O = new Float32Array(this.mem(), x.fo(), 3); return { score: sc, s: O[0] * sx, x: O[1] * sx, y: O[2] * sy }; }
  slot(name) { const i = this.id[name], c = this.x.slot(i); return [c, new Float32Array(this.mem(), this.x.probs() + i * 176, 44)[c]]; }
  mean(x0, y0, x1, y1) { this.x.mean(x0, y0, x1, y1); return new Float32Array(this.mem(), this.x.fo(), 3); }
  ncc(k, i, cx, cy, r, ch) { const t = this.tp[k]; return this.x.ncc(Math.round(cx - t.w / 2), Math.round(cy - t.h / 2), t.w, t.h, t.off[i], r, ch === undefined ? -1 : ch); }
  // d：960×720 RGBA
  read(d) {
    const x = this.x; new Uint8Array(this.mem(), x.im(), 960 * 720 * 4).set(d); const S = { ok: false, table: x.tableScore() }; if (S.table < .55) return S; S.ok = true;
    // 羅盤：門風、輪到誰、剩幾張、圈風
    const WP = [[480, 375.5], [528.7, 336], [480, 300], [429.5, 336]]; let bw = -1, b2 = -1; S.wind = -1; const c = WP.map(p => [0, 1, 2, 3].map(w => this.ncc('wind', w, p[0], p[1], 1, 2))); for (let w = 0; w < 4; w++) { let s = 0; for (let j = 0; j < 4; j++) s += c[j][(w + j) & 3] / 4; if (s > bw) { b2 = bw; bw = s; S.wind = w; } else if (s > b2) b2 = s; } S.windP = bw; if (bw < .6 || bw - b2 < .1) S.wind = -1;
    const SP = [[[452, 372], [508, 372]], [[529, 318], [529, 354]], [[452, 300], [508, 300]], [[431, 318], [431, 354]]]; S.cur = -1; let nr = 0; SP.forEach((q, j) => { let ok = 0; for (const [a, b] of q) { const m = this.mean(a - 2, b - 2, a + 3, b + 3); if (m[0] > 165 && m[1] < 130 && m[2] < 90) ok++; } if (ok) { nr++; if (ok > 1 || S.cur < 0) S.cur = j; } }); S.curN = nr;
    S.left = x.left(); { let b = -1, bi = -1; for (let w = 0; w < 4; w++) { const s = this.ncc('small', w, 465.5, 322.5, 1); if (s > b) { b = s; bi = w; } } S.round = b > .6 ? bi : -1; S.roundP = b; }
    // 莊家與連莊
    { let b = .55; S.dealer = -1; [[93.7, 518], [879.3, 212.6], [703.7, 31], [16, 201.7]].forEach((p, j) => { const s = this.ncc('zhuang', 0, p[0], p[1], 2); if (s > b) { b = s; S.dealer = j; } }); S.dealerP = b; S.streak = 0; if (S.dealer >= 0) { const p = [[93.7, 518], [879.3, 212.6], [703.7, 31], [16, 201.7]][S.dealer]; let n = 0, t = 0; const X = Math.round(p[0] + 14), Y = Math.round(p[1] - 6), D = new Uint8Array(this.mem(), x.im(), 960 * 720 * 4); for (let y = Y; y < Y + 14; y++) for (let z = X; z < X + 22; z++) { const o = (y * 960 + z) * 4; t++; if (D[o] > 200 && D[o + 1] > 140 && D[o + 2] < 110 && D[o] - D[o + 2] > 110) n++; } S.streakY = n / t; if (n / t > .05) S.streak = 1; } }
    // 聽牌標記
    S.ting = [0, 0, 0, 0]; [[480, 470], [792.5, 295], [480.5, 135.5], [168.5, 295]].forEach((p, j) => { S.ting[j] = this.ncc('ting', 0, p[0], p[1], j ? 2 : 0); }); for (let y = 440; y <= 500; y += 6) S.ting[0] = Math.max(S.ting[0], this.ncc('ting', 0, 480, y, 2));
    // 按鈕：顏色鮮豔＝可以按（吃、碰綠色，聽藍色，胡紅橘色），灰色＝不能按
    S.btn = {}; let nb = 0, ng = 0; for (const [k, cx, cy] of [['chi', 241, 560], ['pon', 361, 560], ['kong', 480, 560], ['ting', 599, 560], ['hu', 797, 560]]) { const m = this.mean(cx - 44, cy - 8, cx - 32, cy + 9), hi = Math.max(m[0], m[1], m[2]), lo = Math.min(m[0], m[1], m[2]), lit = hi > 150 && hi - lo > 105; S.btn[k] = lit; if (lit) nb++; else if (hi - lo < 42 && m[0] > 40) ng++; } S.bar = nb + ng >= 4; if (!S.bar) for (const k in S.btn) S.btn[k] = false; S.nbtn = S.bar ? nb : 0;
    // 牌河
    S.riv = [[], [], [], []]; const cap = [40, 30, 30, 30]; for (let p = 0; p < 4; p++) { const r = S.riv[p]; let miss = 0; for (let k = 0; k < cap[p]; k++) { const n = 'R' + p + '_' + k; if (!(n in this.id)) break; const [c, pr] = this.slot(n); if (c < 34) { r.push({ t: c, p: pr }); miss = 0; } else { r.push({ t: -1, p: pr, c }); if (++miss >= 2) break; } } while (r.length && r[r.length - 1].t < 0) r.pop(); }
    // 放大的牌（剛打出、或正在問我要不要叫）
    S.big = [0, 1, 2, 3].map(p => { const [c, pr] = this.slot('P' + p); return c < 34 && pr > .7 ? c : -1; });
    // 吃碰槓
    S.meld = [[], [], [], []]; for (let p = 0; p < 4; p++) { const L = []; for (let g = 0; g < 5; g++) { const m = this.group(p, g); L.push(m); if (!m && g && !L[g - 1]) break; } while (L.length && (!L[L.length - 1] || L[L.length - 1].k === '?')) L.pop(); S.meld[p] = L.map(m => m || { k: '?', t: -1 }); }
    // 花
    S.fl = [0, 1, 2, 3].map(p => { const f = []; for (let k = 0; k < 8; k++) { const [c, pr] = this.slot('F' + p + '_' + k); if (c >= 34 && c < 42 && pr > .5) f.push(c - 34); else break; } return f; });
    // 我的手牌：靠右排，摸到（或叫牌後）的那張在最右邊
    let nm = 0; while (nm < 5 && this.band(nm)) nm++; S.nm = nm; S.hand = []; S.handP = 1; for (let k = 3 * nm; k < 16; k++) { const [c, pr] = this.slot('H' + k); S.hand.push(c < 34 ? c : -1); S.handP = Math.min(S.handP, c < 34 ? pr : 0); } { const [c, pr] = this.slot('HD'); S.drawn = c < 34 && pr > .6 ? c : -1; } S.runs = x.ran(); return S; }
  yellow(name) { const q = this.id[name] * 6, Q = this.q, D = new Uint8Array(this.mem(), this.x.im(), 960 * 720 * 4); let n = 0; for (let j = 0; j < 6; j++) for (let i = 0; i < 6; i++) { const u = (i + .5) / 6, v = (j + .5) / 6, X = Math.round(Q[q] + u * Q[q + 2] + v * Q[q + 4]), Y = Math.round(Q[q + 1] + u * Q[q + 3] + v * Q[q + 5]), o = (Y * 960 + X) * 4; if (D[o] > 170 && D[o + 1] > 120 && D[o] - D[o + 2] > 90 && D[o + 1] - D[o + 2] > 50) n++; } return n / 36; }
  // 我的吃碰：下緣是固定灰色的牌側（手牌沒有）
  band(g) { for (let q = 0; q < 3; q++) { const X = Math.round(18.6 + 49 * q + 157 * g), m = this.mean(X + 8, 676, X + 40, 684), lb = (m[0] + m[1] + m[2]) / 3, cf = Math.max(m[0], m[1], m[2]) - Math.min(m[0], m[1], m[2]); if (cf > 11 || Math.abs(lb - 157) > 13) return false; } return true; }
  // 一組吃碰槓；中間那張是被叫的牌。看不懂但有東西時回傳 '?'
  group(p, g) { if (p === 0 && !this.band(g)) return null; const n = 'M' + p + '_' + g + '_', z = [0, 1, 2].map(q => this.slot(n + q)), t = z.map(a => a[0] < 34 && a[1] > .5 ? a[0] : -1);
    if (!(t[0] >= 0 && t[0] === t[1] && t[1] === t[2])) { const k = this.slot('K' + p + '_' + g), side = p & 1 ? [t[2]] : [t[0], t[2]]; if (k[0] < 34 && k[1] > .6 && t[1] !== k[0] && side.every(x => x === k[0])) return { k: 'mk', t: k[0], p: k[1] }; if (!(p & 1) && t[0] >= 0 && t[0] === t[2] && t[1] !== t[0]) return { k: 'mk', t: t[0], p: Math.min(z[0][1], z[2][1]) * .9 }; }
    if (t[0] < 0 && t[2] < 0 && this.yellow(n + 0) > .85 && this.yellow(n + 2) > .85 && this.yellow('K' + p + '_' + g) > .85) return { k: 'ak', t: -1, p: 1 };
    if (t.every(x => x >= 0)) { const pr = Math.min(z[0][1], z[1][1], z[2][1]); if (t[0] === t[1] && t[1] === t[2]) return { k: 'pon', t: t[0], p: pr, raw: t }; const s = [...t].sort((a, b) => a - b); if (s[2] < 27 && s[1] === s[0] + 1 && s[2] === s[0] + 2 && Math.floor(s[0] / 9) === Math.floor(s[2] / 9)) return { k: 'chi', t: s[0], c: t[1], p: pr, raw: t }; }
    return t.some(x => x >= 0) ? { k: '?', t: -1 } : null; }
}
if (typeof module !== 'undefined') module.exports = { Reader, TW };
