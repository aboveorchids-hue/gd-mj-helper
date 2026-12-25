// 讀牌：把一張 960×720 的遊戲視窗畫面讀成牌局狀態
const TW = {}; // 共用的小工具
TW.b64 = s => { if (typeof Buffer !== 'undefined') return new Uint8Array(Buffer.from(s, 'base64')); const b = atob(s), a = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) a[i] = b.charCodeAt(i); return a; };
TW.imp = { env: new Proxy({}, { get: (t, k) => (...a) => Math[k.replace(/f$/, '')](...a) }) };
class Reader {
  async init(pk) {
    const m = await WebAssembly.instantiate(TW.b64(pk.wasm), { env: {} }); const x = this.x = m.instance.exports; const mem = () => x.memory.buffer; this.mem = mem;
    const q = new Int16Array(TW.b64(pk.w).buffer), w = new Float32Array(mem(), x.wts(), q.length); let k = 0; for (const [n, s] of pk.blocks) for (let i = 0; i < n; i++, k++) w[k] = q[k] * s;
    new Float32Array(mem(), x.quads(), pk.q.length).set(pk.q); this.id = {}; pk.names.forEach((n, i) => this.id[n] = i); this.q = pk.q; this.names = pk.names;
    const p = new Int16Array(TW.b64(pk.pts).buffer), n = p.length / 5, P = new Float32Array(mem(), x.pts(), n * 5); for (let i = 0; i < n; i++) { P[5 * i] = p[5 * i] / 4; P[5 * i + 1] = p[5 * i + 1] / 4; for (let c = 2; c < 5; c++) P[5 * i + c] = p[5 * i + c]; } x.npts(n); this.pt = p;
    let o = 0; this.tp = {}; const T = new Uint8Array(mem(), x.tpl(), 8000); for (const k in pk.tpl) { const a = pk.tpl[k], [h, w] = a[a.length - 1]; this.tp[k] = { w, h, off: [] }; for (let i = 0; i < a.length - 1; i++) { T.set(TW.b64(a[i]), o); x.tplInit(o, w * h); this.tp[k].off.push(o); o += w * h; } }
    this.dig = (pk.dig || []).map(b => { const t = Float32Array.from(TW.b64(b)), m = t.reduce((a, v) => a + v, 0) / t.length; let q = 0; for (let i = 0; i < t.length; i++) { t[i] -= m; q += t[i] * t[i]; } return t.map(v => v / Math.sqrt(q)); });
    return this.fresh(); }
  fresh() { this.fits = []; this.nr = 0; this.lut = this.cal = null; this.x.reset(); return this; } // 換一個畫面來源時重來
  // 整個畫面（RGBA）→ 找遊戲視窗。回傳 {score,s,x,y}（s：視窗 1 格＝畫面幾個像素）。s0：已經知道多大，只找這個大小
  find(d, w, h, s0) { const x = this.x, k = Math.min(1, 300 / Math.max(w, h)), fw = Math.round(w * k), fh = Math.round(h * k), F = new Uint8Array(this.mem(), x.fr(), fw * fh * 3), sx = w / fw, sy = h / fh; let o = 0;
    for (let j = 0; j < fh; j++) { const y0 = Math.floor(j * sy), y1 = Math.max(y0 + 1, Math.floor((j + 1) * sy)); for (let i = 0; i < fw; i++) { const x0 = Math.floor(i * sx), x1 = Math.max(x0 + 1, Math.floor((i + 1) * sx)); let r = 0, g = 0, b = 0, n = 0; for (let y = y0; y < y1; y++) for (let z = x0, p = (y * w + x0) * 4; z < x1; z++, p += 4) { r += d[p]; g += d[p + 1]; b += d[p + 2]; n++; } F[o++] = r / n; F[o++] = g / n; F[o++] = b / n; } }
    const m = Math.min(fw / 960, fh / 720), sc = s0 ? x.find(fw, fh, s0 / sx * .985, s0 / sx * 1.015) : x.find(fw, fh, m * .28, m * 1.003), O = new Float32Array(this.mem(), x.fo(), 3); return { score: sc, s: O[0] * sx, x: O[1] * sx, y: O[2] * sy }; }
  slot(name) { const i = this.id[name], c = this.x.slot(i); return [c, new Float32Array(this.mem(), this.x.probs() + i * 176, 44)[c]]; }
  mean(x0, y0, x1, y1) { this.x.mean(x0, y0, x1, y1); return new Float32Array(this.mem(), this.x.fo(), 3); }
  ncc(k, i, cx, cy, r, ch) { const t = this.tp[k]; return this.x.ncc(Math.round(cx - t.w / 2), Math.round(cy - t.h / 2), t.w, t.h, t.off[i], r, ch === undefined ? -1 : ch); }
  // d：960×720 RGBA
  read(d) {
    const x = this.x, I = new Uint8Array(this.mem(), x.im(), 960 * 720 * 4); I.set(d); const S = { ok: false, table: x.tableScore() }; if (S.table < .55) return S; S.ok = true; if (this.nr++ % 4 === 0) this.fit(I); if (this.lut) { const [R, G, B] = this.lut; for (let o = 0; o < I.length; o += 4) { I[o] = R[I[o]]; I[o + 1] = G[I[o + 1]]; I[o + 2] = B[I[o + 2]]; } }
    // 羅盤：門風、輪到誰、剩幾張、圈風
    const WP = [[480, 375.5], [528.7, 336], [480, 300], [429.5, 336]]; let bw = -1, b2 = -1; S.wind = -1; const c = WP.map(p => [0, 1, 2, 3].map(w => this.ncc('wind', w, p[0], p[1], 1, 2))); for (let w = 0; w < 4; w++) { let s = 0; for (let j = 0; j < 4; j++) s += c[j][(w + j) & 3] / 4; if (s > bw) { b2 = bw; bw = s; S.wind = w; } else if (s > b2) b2 = s; } S.windP = bw; if (bw < .6 || bw - b2 < .1) S.wind = -1;
    const SP = [[[452, 372], [508, 372]], [[529, 318], [529, 354]], [[452, 300], [508, 300]], [[431, 318], [431, 354]]]; S.cur = -1; let nr = 0; SP.forEach((q, j) => { let ok = 0; for (const [a, b] of q) { const m = this.mean(a - 2, b - 2, a + 3, b + 3); if (m[0] > 165 && m[1] < m[0] * .62 && m[2] < m[0] * .42) ok++; } if (ok) { nr++; if (ok > 1 || S.cur < 0) S.cur = j; } }); S.curN = nr;
    S.left = x.left(); { let b = -1, bi = -1; for (let w = 0; w < 4; w++) { const s = this.ncc('small', w, 465.5, 322.5, 1); if (s > b) { b = s; bi = w; } } S.round = b > .6 ? bi : -1; S.roundP = b; }
    // 莊家與連莊
    { let b = .55; S.dealer = -1; [[93.7, 518], [879.3, 212.6], [703.7, 31], [16, 201.7]].forEach((p, j) => { const s = this.ncc('zhuang', 0, p[0], p[1], 2); if (s > b) { b = s; S.dealer = j; } }); S.dealerP = b; S.streak = 0; if (S.dealer >= 0) { const p = [[93.7, 518], [879.3, 212.6], [703.7, 31], [16, 201.7]][S.dealer]; let n = 0, t = 0; const X = Math.round(p[0] + 14), Y = Math.round(p[1] - 6), D = new Uint8Array(this.mem(), x.im(), 960 * 720 * 4); for (let y = Y; y < Y + 14; y++) for (let z = X; z < X + 22; z++) { const o = (y * 960 + z) * 4; t++; if (D[o] > 200 && D[o + 1] > 140 && D[o + 2] < 110 && D[o] - D[o + 2] > 110) n++; } S.streakY = n / t; if (n / t > .03) S.streak = this.digitAt(p[0], p[1]); } }
    // 聽牌標記
    S.ting = [0, 0, 0, 0]; [[480, 470], [792.5, 295], [480.5, 135.5], [168.5, 295]].forEach((p, j) => { S.ting[j] = this.ncc('ting', 0, p[0], p[1], j ? 2 : 0); }); for (let y = 440; y <= 500; y += 6) S.ting[0] = Math.max(S.ting[0], this.ncc('ting', 0, 480, y, 2));
    // 按鈕：顏色鮮豔＝可以按（吃、碰綠色，聽藍色，胡紅橘色），灰色＝不能按
    S.btn = {}; let nb = 0, ng = 0; for (const [k, cx, cy] of [['chi', 241, 560], ['pon', 361, 560], ['kong', 480, 560], ['ting', 599, 560], ['hu', 797, 560]]) { const m = this.mean(cx - 44, cy - 8, cx - 32, cy + 9), hi = Math.max(m[0], m[1], m[2]), lo = Math.min(m[0], m[1], m[2]), lit = hi > 150 && hi - lo > 105; S.btn[k] = lit; if (lit) nb++; else if (hi - lo < 42 && m[0] > 40) ng++; } S.bar = nb + ng >= 4; if (!S.bar) for (const k in S.btn) S.btn[k] = false; S.nbtn = S.bar ? nb : 0;
    // 正在打的牌桌才有的記號：左上角「代打」鈕（認字）、輪到誰誰就有的倒數圈。bare：鈕的位置是空的，看得到遊戲那條深紅底色（不是被別的深色視窗蓋住）
    { const [a, b, c] = this.tone(50, 9, 110, 36); S.auto = a > .45 && this.word() > .6; S.bare = b > .9 && c > 10; S.ring = [[125.5, 486], [910.5, 243], [736, 60], [48, 233]].map((p, j) => { const a = this.ring(p[0], p[1]); return j && a > .98 ? 0 : a; }); }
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
  // 顏色校正：牌桌上固定不動、周圍平坦的點，和做範本時的顏色比，求每個顏色「現在的值 → 原本的值」的二次式。畫面偏亮、偏暗、偏色、對比不同時先換回來再讀；差不多就不動
  fit(I) {
    const p = this.pt, V = []; for (let i = 0; i < p.length; i += 5) { const X = p[i] >> 2, Y = p[i + 1] >> 2; let lo = 999, hi = -1; const m = [0, 0, 0]; for (let y = Y - 1; y <= Y + 1; y++) for (let z = X - 1; z <= X + 1; z++) { const o = (y * 960 + z) * 4, g = I[o] + I[o + 1] + I[o + 2]; if (g < lo) lo = g; if (g > hi) hi = g; for (let c = 0; c < 3; c++) m[c] += I[o + c] / 2295; } if (hi - lo < 45) V.push([m, i]); }
    if (V.length < 150) return; const F = [], at = (f, v) => f[0] + v * (f[1] + v * f[2]);
    for (let c = 0; c < 3; c++) { let f = null; const bin = i => Math.min(4, Math.floor(p[i + 2 + c] / 45)), nb = [0, 0, 0, 0, 0]; for (const [, i] of V) nb[bin(i)]++; // 亮的點很少：依亮度分組加權，兩頭都要對得上
      for (const lim of [90, 45, 25, 15]) { const u = f ? V.filter(([m, i]) => Math.abs(p[i + 2 + c] - at(f, m[c])) <= lim) : V; if (u.length < Math.max(100, V.length * .6)) return;
        const S = [0, 0, 0, 0, 0], T = [0, 0, 0]; for (const [m, i] of u) { let q = 1 / Math.max(12, nb[bin(i)]); for (let e = 0; e < 5; e++) { S[e] += q; if (e < 3) T[e] += q * p[i + 2 + c]; q *= m[c]; } }
        const M = [[S[0], S[1], S[2], T[0]], [S[1], S[2], S[3], T[1]], [S[2], S[3], S[4] + .001 * S[0], T[2]]]; for (let a = 0; a < 3; a++) { if (Math.abs(M[a][a]) < 1e-9) return; for (let b = 0; b < 3; b++) if (b !== a) { const r = M[b][a] / M[a][a]; for (let e = a; e < 4; e++) M[b][e] -= r * M[a][e]; } } f = [0, 1, 2].map(a => M[a][3] / M[a][a]); }
      if (Math.min(f[1], f[1] + 2 * f[2]) < 70 || Math.max(f[1], f[1] + 2 * f[2]) > 560) return; F.push(f); }
    this.fits.push(F); if (this.fits.length > 24) this.fits.shift(); if (this.fits.length < 3) return; // 結算等畫面會整片變暗：取最近幾次裡偏亮的那邊
    const L = [...this.fits].sort((x, y) => at(x[1], .4) - at(y[1], .4))[Math.floor(this.fits.length / 4)], far = (f, g) => Math.max(...f.map((q, c) => Math.max(...[.08, .45, .9].map(v => Math.abs(at(q, v) - (g ? at(g[c], v) : v * 255))))));
    if (this.cal ? far(L, this.cal) < 4 : far(L) < 8) return; if (far(L) < 8) { this.cal = this.lut = null; return; }
    this.cal = L; this.lut = L.map(f => Uint8Array.from({ length: 256 }, (_, v) => Math.max(0, Math.min(255, Math.round(at(f, v / 255))))));
  }
  // 我的吃碰：牌面下面有一條均勻的灰色牌側（手牌沒有）。和同一張牌的白底比，不看絕對亮度，畫面亮暗、清晰度不同也分得出來
  band(g) {
    const D = new Uint8Array(this.mem(), this.x.im(), 960 * 720 * 4);
    for (let q = 0; q < 3; q++) { const X = Math.round(18.6 + 49 * q + 157 * g), H = new Int32Array(766); let n = 0; for (let y = 640; y < 668; y++) for (let z = X + 4; z < X + 44; z++) { const o = (y * 960 + z) * 4; H[D[o] + D[o + 1] + D[o + 2]]++; n++; }
      let th = 765, k = 0; while (th > 0 && (k += H[th]) < n * .08) th--; const f = [1, 1, 1]; k = 1; for (let y = 640; y < 668; y++) for (let z = X + 4; z < X + 44; z++) { const o = (y * 960 + z) * 4; if (D[o] + D[o + 1] + D[o + 2] >= th) { for (let c = 0; c < 3; c++) f[c] += D[o + c]; k++; } } // 牌面最亮的 8%＝白底
      const s = [0, 0, 0]; let l = 0, l2 = 0; n = 0; for (let y = 677; y < 683; y++) for (let z = X + 6; z < X + 42; z++) { const o = (y * 960 + z) * 4, v = D[o] + D[o + 1] + D[o + 2]; l += v; l2 += v * v; n++; for (let c = 0; c < 3; c++) s[c] += D[o + c]; }
      const r = s.map((v, c) => v / n / (f[c] / k)), m = l / n, sd = Math.sqrt(Math.max(0, l2 / n - m * m)) / Math.max(1, m), w = (r[0] + r[1] + r[2]) / 3; if (w < .5 || w > .8 || sd > .055 || Math.max(...r) - Math.min(...r) > .2 || (f[0] + f[1] + f[2]) / k < 150) return false; }
    return true; }
  // 莊旁邊的「×N」：黃色度圖和 1–9 的字形比（錄影裡只出現過 ×1，其他數字用幾種粗體字型的平均當範本）；看不清楚就當 1
  digitAt(cx, cy) { const X = Math.round(cx) + 8, Y = Math.round(cy) - 12, D = new Uint8Array(this.mem(), this.x.im(), 960 * 720 * 4), g = new Float32Array(26 * 36); for (let y = 0; y < 26; y++) for (let z = 0; z < 36; z++) { const o = ((Y + y) * 960 + X + z) * 4; g[y * 36 + z] = Math.max(0, Math.min(D[o], D[o + 1]) - D[o + 2]); }
    let best = .6, b = 1; this.dig.forEach((t, k) => { for (let y = 1; y <= 5; y++) for (let z = 8; z <= 14; z++) { let m = 0, q = 0, c = 0; for (let j = 0, i = 0; j < 18; j++) for (let e = 0; e < 12; e++, i++) { const v = g[(y + j) * 36 + z + e]; m += v; q += v * v; c += v * t[i]; } const r = c / Math.sqrt(q - m * m / 216 + 1); if (r > best) { best = r; b = k + 1; } } }); return b; }
  // 一塊區域裡「亮而且沒有顏色」和「很暗」各佔多少；暗的地方有多紅（紅減綠）
  tone(x0, y0, x1, y1) { const D = new Uint8Array(this.mem(), this.x.im(), 960 * 720 * 4); let a = 0, b = 0, c = 0; for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { const o = (y * 960 + x) * 4, l = D[o] + D[o + 1] + D[o + 2]; if (l > 495 && Math.max(D[o], D[o + 1], D[o + 2]) - Math.min(D[o], D[o + 1], D[o + 2]) < 45) a++; else if (l < 285) { b++; c += D[o] - D[o + 1]; } } const n = (x1 - x0) * (y1 - y0); return [a / n, b / n, c / b || 0]; }
  // 「代打」兩個字有多像（相關係數；樣板 21×11 格，每格 0–15）
  word() { const D = new Uint8Array(this.mem(), this.x.im(), 960 * 720 * 4), a = [], b = [...'eeeeeededeeeeceeeeeeeeee7cd6e9ceeb8ebaaaaceea4dd2c97ed85c555139ed27ec2aa8e7215dda3ded507661247de95deea2dec448aa49deed727eea2deee58fe77efd7228eea2deee58feb4dccb74eeea2deee58fed397ae95eeea2deee58fee822cc58ed845eeeebbeeeecaecaceeaacee'].map(x => parseInt(x, 16)); for (let y = 11; y < 33; y += 2) for (let x = 58; x < 100; x += 2) { let v = 0; for (const o of [0, 4, 3840, 3844]) { const i = (y * 960 + x) * 4 + o; v += D[i] + D[i + 1] + D[i + 2]; } a.push(v); }
    const m = v => v.reduce((p, q) => p + q, 0) / v.length, A = m(a), B = m(b); let p = 0, q = 0, r = 0; a.forEach((v, i) => { const x = v - A, y = b[i] - B; p += x * y; q += x * x; r += y * y; }); return q ? p / Math.sqrt(q * r) : 0; }
  // 倒數圈還剩幾成（0＝沒有）：從 12 點鐘往逆時針是連續的綠弧，另一邊是空的
  ring(cx, cy) { const D = new Uint8Array(this.mem(), this.x.im(), 960 * 720 * 4), K = 96, z = new Uint8Array(K); let tot = 0; for (let i = 0; i < K; i++) { const a = i * Math.PI / 48; let g = 0; for (const r of [40, 42.5, 45]) { const X = Math.max(0, Math.min(959, Math.round(cx + r * Math.sin(a)))), Y = Math.max(0, Math.min(719, Math.round(cy - r * Math.cos(a)))), o = (Y * 960 + X) * 4; if (D[o + 1] > 185 && D[o + 2] < 110 && D[o + 1] - D[o] > 25 && D[o + 1] - D[o + 2] > 110) g++; } tot += z[i] = g > 1 ? 1 : 0; }
    let best = 0, n = 0, on = 0; for (let k = 1, s = 0; k <= K; k++) { s += z[K - k]; const v = 2 * s - k - 3 * (tot - s); if (v > best) { best = v; n = k; on = s; } } return n >= 4 && on >= .75 * n && tot - on <= 6 ? n / K : 0; }
  // 一組吃碰槓；中間那張是被叫的牌。看不懂但有東西時回傳 '?'
  group(p, g) { if (p === 0 && !this.band(g)) return null; const n = 'M' + p + '_' + g + '_', z = [0, 1, 2].map(q => this.slot(n + q)), t = z.map(a => a[0] < 34 && a[1] > .5 ? a[0] : -1);
    if (!(t[0] >= 0 && t[0] === t[1] && t[1] === t[2])) { const k = this.slot('K' + p + '_' + g), side = p & 1 ? [t[2]] : [t[0], t[2]]; if (k[0] < 34 && k[1] > .6 && t[1] !== k[0] && side.every(x => x === k[0])) return { k: 'mk', t: k[0], p: k[1] }; if (!(p & 1) && t[0] >= 0 && t[0] === t[2] && t[1] !== t[0]) return { k: 'mk', t: t[0], p: Math.min(z[0][1], z[2][1]) * .9 }; }
    if (t[0] < 0 && t[2] < 0 && this.yellow(n + 0) > .85 && this.yellow(n + 2) > .85 && this.yellow('K' + p + '_' + g) > .85) return { k: 'ak', t: -1, p: 1 };
    if (t.every(x => x >= 0)) { const pr = Math.min(z[0][1], z[1][1], z[2][1]); if (t[0] === t[1] && t[1] === t[2]) return { k: 'pon', t: t[0], p: pr, raw: t }; const s = [...t].sort((a, b) => a - b); if (s[2] < 27 && s[1] === s[0] + 1 && s[2] === s[0] + 2 && Math.floor(s[0] / 9) === Math.floor(s[2] / 9)) return { k: 'chi', t: s[0], c: t[1], p: pr, raw: t }; }
    return t.some(x => x >= 0) ? { k: '?', t: -1 } : null; }
}
if (typeof module !== 'undefined') module.exports = { Reader, TW };
