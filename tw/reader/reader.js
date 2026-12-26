// 讀牌：把一張 960×720 的遊戲視窗畫面讀成牌局狀態
const TW = {}; // 共用的小工具
TW.b64 = s => { if (typeof Buffer !== 'undefined') return new Uint8Array(Buffer.from(s, 'base64')); const b = atob(s), a = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) a[i] = b.charCodeAt(i); return a; };
TW.imp = { env: new Proxy({}, { get: (t, k) => (...a) => Math[k.replace(/f$/, '')](...a) }) };
// 認字用的樣板：左上角「代打」鈕、配桌畫面的「離開配桌」鈕
const WORDS = { auto: ['eeeeeededeeeeceeeeeeeeee7cd6e9ceeb8ebaaaaceea4dd2c97ed85c555139ed27ec2aa8e7215dda3ded507661247de95deea2dec448aa49deed727eea2deee58fe77efd7228eea2deee58feb4dccb74eeea2deee58fed397ae95eeea2deee58fee822cc58ed845eeeebbeeeecaecaceeaacee', 21, 58, 11],
  queue: ['00000000000000000000000000011000000001100001229321864102677527775146667456662000119543319abba7b6a206c79c5d77d149dda589ae500012ca9982868889ebc906d9ac5daae226bb72000a501899ca996197c9df97b406d89c5d78d17cddd8121b502d76667b819b9acbdbd806c6763878e17798899ccf602e98888c9157c867b8c516a3ddbd83d17977a9c733102bbbbbbb719cdbc9a7c406a2896b42d1793379c410002566a75542a9a9b9dae717a5ddbe94d178aa8ac411229abbecbaa5aaaacaa7b317a1a74b22d178448ac405812484b59951a315c8cddc27a4b23b5bb14aaab6bc9c72ba52b414a631034110011231200225300110002565101101411001', 44, 436, 520] };
// 比牌桌亮很多的點＝被別的視窗、通知、泡泡蓋住，找位置、校色時都不算（和 read.c 的 LITE 一樣）
const LITE = (r, g, b) => r > 190 || g > 215 || b > 150;
// 黑到深灰、沒有顏色：深色模式的視窗。找位置、校色時還要那一點的範本 t 本來是有顏色的（和 read.c 的 over 一樣）
const DUSK = (r, g, b) => Math.max(r, g, b) < 62 && Math.max(r, g, b) - Math.min(r, g, b) < 9, OVER = (r, g, b, t, i) => LITE(r, g, b) || DUSK(r, g, b) && Math.max(t[i], t[i + 1], t[i + 2]) - Math.min(t[i], t[i + 1], t[i + 2]) >= 30;
class Reader {
  async init(pk) {
    const m = await WebAssembly.instantiate(TW.b64(pk.wasm), { env: {} }); const x = this.x = m.instance.exports; const mem = () => x.memory.buffer; this.mem = mem;
    const q = new Int16Array(TW.b64(pk.w).buffer), w = new Float32Array(mem(), x.wts(), q.length); let k = 0; for (const [n, s] of pk.blocks) for (let i = 0; i < n; i++, k++) w[k] = q[k] * s;
    new Float32Array(mem(), x.quads(), pk.q.length).set(pk.q); this.id = {}; pk.names.forEach((n, i) => this.id[n] = i); this.q = pk.q; this.names = pk.names;
    const p = new Int16Array(TW.b64(pk.pts).buffer), n = p.length / 5, P = new Float32Array(mem(), x.pts(), n * 5); for (let i = 0; i < n; i++) { P[5 * i] = p[5 * i] / 4; P[5 * i + 1] = p[5 * i + 1] / 4; for (let c = 2; c < 5; c++) P[5 * i + c] = p[5 * i + c]; } x.npts(n); this.pt = p; this.flat = pk.flat;
    let o = 0; this.tp = {}; const T = new Uint8Array(mem(), x.tpl(), 8000); for (const k in pk.tpl) { const a = pk.tpl[k], [h, w] = a[a.length - 1]; this.tp[k] = { w, h, off: [] }; for (let i = 0; i < a.length - 1; i++) { T.set(TW.b64(a[i]), o); x.tplInit(o, w * h); this.tp[k].off.push(o); o += w * h; } }
    this.dig = (pk.dig || []).map(b => { const t = Float32Array.from(TW.b64(b)), m = t.reduce((a, v) => a + v, 0) / t.length; let q = 0; for (let i = 0; i < t.length; i++) { t[i] -= m; q += t[i] * t[i]; } return t.map(v => v / Math.sqrt(q)); });
    return this.fresh(); }
  fresh() { this.fits = []; this.nr = 0; this.lut = this.cal = null; this.x.reset(); return this; } // 換一個畫面來源時重來
  // 整個畫面（RGBA）→ 找遊戲視窗。回傳幾個可能的位置，最像的在前面：[{score,share,s,x,y}]（s：視窗 1 格＝畫面幾個像素；share：幾成沒被蓋住）。s0：已經知道多大，只找這個大小
  find(d, w, h, s0) { const x = this.x, k = Math.min(1, 300 / Math.max(w, h)), fw = Math.round(w * k), fh = Math.round(h * k), F = new Uint8Array(this.mem(), x.fr(), fw * fh * 3), sx = w / fw, sy = h / fh; let o = 0;
    for (let j = 0; j < fh; j++) { const y0 = Math.floor(j * sy), y1 = Math.max(y0 + 1, Math.floor((j + 1) * sy)); for (let i = 0; i < fw; i++) { const x0 = Math.floor(i * sx), x1 = Math.max(x0 + 1, Math.floor((i + 1) * sx)); let r = 0, g = 0, b = 0, n = 0; for (let y = y0; y < y1; y++) for (let z = x0, p = (y * w + x0) * 4; z < x1; z++, p += 4) { r += d[p]; g += d[p + 1]; b += d[p + 2]; n++; } F[o++] = r / n; F[o++] = g / n; F[o++] = b / n; } }
    const m = Math.min(fw / 960, fh / 720), sc = s0 ? x.find(fw, fh, s0 / sx * .985, s0 / sx * 1.015) : x.find(fw, fh, m * .28, m * 1.003), O = new Float32Array(this.mem(), x.fo(), 60), L = []; for (let i = 0; i < sc; i++) L.push({ s: O[5 * i] * sx, x: O[5 * i + 1] * sx, y: O[5 * i + 2] * sy, score: O[5 * i + 3], share: O[5 * i + 4] }); return L; }
  // 位置微調。d：照目前的位置裁好的 960×720。找牌桌用的是縮到 300 格的小圖，常差 2–6 格，而差 4 格就會讀錯，所以用原尺寸再對一次。
  // 回傳 {now, score, s, x, y}：現在和對準以後的相似度，倍率和左上角還要改多少（遊戲格）。min：至少幾成的點沒被蓋住才算
  refine(d, min = .55) { const p = this.pt, N = p.length; let k = 0; const at = (s, x, y) => { let a = 0, b = 0, c = 0, e = 0, f = 0, n = 0, all = 0; const Z = [0, 0, 0]; k++; for (let i = 0; i < N; i += 5) { const X = p[i] / 4 * s + x, Y = p[i + 1] / 4 * s + y; if (X < 0 || Y < 0 || X >= 959 || Y >= 719) continue; const u = X | 0, v = Y | 0, g = X - u, h = Y - v, o = (v * 960 + u) * 4, A = (1 - g) * (1 - h), B = g * (1 - h), C = (1 - g) * h, D = g * h; for (let q = 0; q < 3; q++) Z[q] = d[o + q] * A + d[o + 4 + q] * B + d[o + 3840 + q] * C + d[o + 3844 + q] * D; all += 3; if (OVER(Z[0], Z[1], Z[2], p, i + 2)) continue; for (let q = 0; q < 3; q++) { const z = Z[q], t = p[i + 2 + q]; a += z; b += z * z; c += t; e += t * t; f += z * t; } n += 3; } if (all < N * .54 || n < all * min) return -1; const m = b - a * a / n; return m > 36 * n ? (f - a * c / n) / Math.sqrt(m * (e - c * c / n)) : -1; };
    let s = 1, x = 0, y = 0, v = at(1, 0, 0); const now = v; for (const q of [1, .985, 1.015]) for (let a = -12; a <= 12; a += 4) for (let b = -8; b <= 8; b += 4) { const x1 = a - (q - 1) * 480, y1 = b - (q - 1) * 360, w = at(q, x1, y1); if (w > v) { v = w; s = q; x = x1; y = y1; } } // 先粗略看一圈，免得卡在旁邊
    for (let r = 3; r > .1 && k < 600;) { let hit = false; for (const [a, b, c] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) { const s1 = s + c * r / 480, x1 = x + a * r - c * r, y1 = y + b * r - c * r * .75, w = at(s1, x1, y1); if (w > v) { v = w; s = s1; x = x1; y = y1; hit = true; } } if (!hit) r /= 2; }
    return { now, score: v, s, x, y }; }
  slot(name) { const i = this.id[name], c = this.x.slot(i); return [c, new Float32Array(this.mem(), this.x.probs() + i * 176, 44)[c]]; }
  mean(x0, y0, x1, y1) { this.x.mean(x0, y0, x1, y1); return new Float32Array(this.mem(), this.x.fo(), 3); }
  ncc(k, i, cx, cy, r, ch) { const t = this.tp[k]; return this.x.ncc(Math.round(cx - t.w / 2), Math.round(cy - t.h / 2), t.w, t.h, t.off[i], r, ch === undefined ? -1 : ch); }
  // 整排手牌讀得多清楚（0–16）：固定點被蓋住太多、對不準的時候，改用手牌來對
  row(d) { const x = this.x; new Uint8Array(this.mem(), x.im(), 960 * 720 * 4).set(d); x.reset(); let a = 0; for (let k = 0; k < 16; k++) { const [c, pr] = this.slot('H' + k); if (c < 34) a += pr; } return a; }
  // d：960×720 RGBA
  read(d) {
    const x = this.x, I = new Uint8Array(this.mem(), x.im(), 960 * 720 * 4); I.set(d); const S = { ok: false, table: x.tableScore() }, [rest, cov] = new Float32Array(this.mem(), x.fo(), 2);
    // cov：牌桌被蓋住幾成。蓋住一點點，整體的相似度就會掉很多；沒蓋住的地方（至少兩成）夠像，而且中間的羅盤或整排手牌讀得到，就照樣讀（結算畫面兩樣都沒有）；只有六、七成像的（同時開著遊戲的設定選單），要整排手牌讀得到
    const part = S.table < .55 && cov > .004 && rest >= .6; S.cov = cov; if (S.table < .55 && !part || this.flash(I) > .025) return S; S.ok = true; if (this.nr++ % 4 === 0) this.fit(I); if (this.lut) { const [R, G, B] = this.lut; for (let o = 0; o < I.length; o += 4) { I[o] = R[I[o]]; I[o + 1] = G[I[o + 1]]; I[o + 2] = B[I[o + 2]]; } }
    if ((S.open = this.shown(I))) { S.ok = false; return S; } // 攤牌的畫面手牌和吃碰連在一起，不能照平常的位置讀
    // 羅盤：門風、輪到誰、剩幾張、圈風
    const WP = [[480, 375.5], [528.7, 336], [480, 300], [429.5, 336]]; let bw = -1, b2 = -1; S.wind = -1; const c = WP.map(p => [0, 1, 2, 3].map(w => this.ncc('wind', w, p[0], p[1], 1, 2))); for (let w = 0; w < 4; w++) { let s = 0; for (let j = 0; j < 4; j++) s += c[j][(w + j) & 3] / 4; if (s > bw) { b2 = bw; bw = s; S.wind = w; } else if (s > b2) b2 = s; } S.windP = bw; if (bw < .6 || bw - b2 < .1) S.wind = -1;
    const SP = [[[452, 372], [508, 372]], [[529, 318], [529, 354]], [[452, 300], [508, 300]], [[431, 318], [431, 354]]]; S.cur = -1; let nr = 0; SP.forEach((q, j) => { let ok = 0; for (const [a, b] of q) { const m = this.mean(a - 2, b - 2, a + 3, b + 3); if (m[0] > 165 && m[1] < m[0] * .62 && m[2] < m[0] * .42) ok++; } if (ok) { nr++; if (ok > 1 || S.cur < 0) S.cur = j; } }); S.curN = nr;
    // 剩幾張：黃字，平常藍色最多 127；有淺色的點就是被別的視窗蓋到，蓋到一點就不讀（46 會看成 1）
    S.left = x.left(); for (let y = 331; y < 356 && S.left >= 0; y += 4) for (let z = 460; z < 500; z += 4) { const m = this.mean(z, y, z + 3, y + 3); if (m[2] > 165 && m[0] > 165) { S.left = -1; break; } } { let b = -1, bi = -1; for (let w = 0; w < 4; w++) { const s = this.ncc('small', w, 465.5, 322.5, 1); if (s > b) { b = s; bi = w; } } S.round = b > .6 ? bi : -1; S.roundP = b; }
    // 莊家與連莊
    { let b = .55; S.dealer = -1; [[93.7, 518], [879.3, 212.6], [703.7, 31], [16, 201.7]].forEach((p, j) => { const s = this.ncc('zhuang', 0, p[0], p[1], 2); if (s > b) { b = s; S.dealer = j; } }); S.dealerP = b; S.streak = 0; if (S.dealer >= 0) { const p = [[93.7, 518], [879.3, 212.6], [703.7, 31], [16, 201.7]][S.dealer]; let n = 0, t = 0; const X = Math.round(p[0] + 14), Y = Math.round(p[1] - 6), D = new Uint8Array(this.mem(), x.im(), 960 * 720 * 4); for (let y = Y; y < Y + 14; y++) for (let z = X; z < X + 22; z++) { const o = (y * 960 + z) * 4; t++; if (D[o] > 200 && D[o + 1] > 140 && D[o + 2] < 110 && D[o] - D[o + 2] > 110) n++; } S.streakY = n / t; if (n / t > .03) S.streak = this.digitAt(p[0], p[1]); } }
    // 聽牌標記
    S.ting = [0, 0, 0, 0]; [[480, 470], [792.5, 295], [480.5, 135.5], [168.5, 295]].forEach((p, j) => { S.ting[j] = this.ncc('ting', 0, p[0], p[1], j ? 2 : 0); }); for (let y = 440; y <= 500; y += 6) S.ting[0] = Math.max(S.ting[0], this.ncc('ting', 0, 480, y, 2));
    // 按鈕：顏色鮮豔＝可以按（吃、碰綠色，聽藍色，胡紅橘色），偏綠的暗灰色＝不能按（最亮的顏色 65–128、差 23–30；白底、純灰的是別的視窗）。veil：那一排被別的視窗蓋住
    S.btn = {}; const seen = {}; let nb = 0, ng = 0, nv = 0; for (const [k, cx, cy] of [['chi', 241, 560], ['pon', 361, 560], ['kong', 480, 560], ['ting', 599, 560], ['hu', 797, 560]]) { const m = this.mean(cx - 44, cy - 8, cx - 32, cy + 9), hi = Math.max(m[0], m[1], m[2]), lo = Math.min(m[0], m[1], m[2]), lit = hi > 150 && hi - lo > 105; S.btn[k] = lit; seen[k] = lit ? 1 : hi - lo < 42 && hi - lo > 8 && m[0] > 40 && hi < 175 ? 0 : -1; if (lit) nb++; else if (!seen[k]) ng++; else if (LITE(m[0], m[1], m[2]) || DUSK(m[0], m[1], m[2])) nv++; } S.veil = nv > 2; S.bar = nb + ng >= 4; if (!S.bar) for (const k in S.btn) S.btn[k] = false; S.nbtn = S.bar ? nb : 0;
    // 正在打的牌桌才有的記號：左上角「代打」鈕（認字）、輪到誰誰就有的倒數圈。bare：鈕的位置是空的，看得到遊戲那條深紅底色（不是被別的深色視窗蓋住）。hide：有倒數圈的位置被淺色或深色視窗蓋住（平常最多六成是那樣）
    { const [a, b, c] = this.tone(50, 9, 110, 36); S.auto = a > .45 && this.word(WORDS.auto) > .6; S.bare = b > .9 && c > 10; S.hide = false; S.ring = [[125.5, 486], [910.5, 243], [736, 60], [48, 233]].map((p, j) => { const a = this.ring(p[0], p[1]); if (!a && this.lite > .85) S.hide = true; return j && a > .98 ? 0 : a; }); }
    // 配桌畫面（等人入桌）：中間下面有綠色的「離開配桌」鈕
    S.queue = [413, 530].every(X => { const m = this.mean(X, 526, X + 16, 541); return m[1] > 130 && m[1] > m[0] + 80 && m[1] > m[2] + 80; }) && this.word(WORDS.queue) > .6;
    // 牌河
    S.riv = [[], [], [], []]; const cap = [40, 30, 30, 30]; for (let p = 0; p < 4; p++) { const r = S.riv[p]; let miss = 0; for (let k = 0; k < cap[p]; k++) { const n = 'R' + p + '_' + k; if (!(n in this.id)) break; const [c, pr] = this.slot(n); if (c < 34) { r.push({ t: c, p: pr }); miss = 0; } else { r.push({ t: -1, p: pr, c }); if (++miss >= 2) break; } } while (r.length && r[r.length - 1].t < 0) r.pop(); }
    // 放大的牌（剛打出、或正在問我要不要叫）
    S.big = [0, 1, 2, 3].map(p => { const [c, pr] = this.slot('P' + p); return c < 34 && pr > .7 ? c : -1; });
    // 吃碰槓
    S.meld = [[], [], [], []]; for (let p = 0; p < 4; p++) { const L = []; for (let g = 0; g < 5; g++) { const m = this.group(p, g); L.push(m); if (!m && g && !L[g - 1]) break; } while (L.length && (!L[L.length - 1] || L[L.length - 1].k === '?')) L.pop(); S.meld[p] = L.map(m => m || { k: '?', t: -1 }); }
    // 花
    S.fl = [0, 1, 2, 3].map(p => { const f = []; for (let k = 0; k < 8; k++) { const [c, pr] = this.slot('F' + p + '_' + k); if (c >= 34 && c < 42 && pr > .5) f.push(c - 34); else break; } return f; });
    // 我的手牌：靠右排，摸到（或叫牌後）的那張在最右邊
    let nm = 0; while (nm < 5 && (this.band(nm) || this.back(nm))) nm++; S.nm = nm; S.hand = []; S.hp = []; for (let k = 3 * nm; k < 16; k++) { const [c, pr] = this.slot('H' + k); S.hand.push(c < 34 ? c : -1); S.hp.push(c < 34 ? pr : 0); } S.handP = Math.min(1, ...S.hp); { const [c, pr] = this.slot('HD'); S.drawn = c < 34 && pr > .6 ? c : -1; }
    // 問我要不要吃碰時，拿得來用的手牌是亮的、其他變暗：use＝每張亮不亮（沒有變暗就是 null）。放大的牌看不清楚時，另外附上每種牌有多像
    S.use = null; if (S.cur !== 0) { const W = S.hand.map((c, i) => c < 0 ? -1 : this.lum('H' + (3 * nm + i))), V = W.filter(v => v >= 0), lo = Math.min(...V), hi = Math.max(...V); if (V.length && hi > lo * 1.35) S.use = W.map(v => v > (lo + hi) / 2); }
    // 吃、碰、槓的按鈕被別的視窗蓋住（half；只蓋住其中一個也算）：沒輪到我、手牌卻有幾張變暗，就是在問我（六段錄影每秒看 12 張，只有這時候才這樣；按鈕剛要出現或剛消失的那一兩張也會，所以要滿 1 秒才算）。看不到的按鈕當作可以按，實際行不行由手牌決定
    S.half = S.cur !== 0 && S.drawn < 0 && !!S.use && (!S.bar || seen.chi < 0 || seen.pon < 0 || seen.kong < 0); if (S.half) { S.bar = true; S.btn = { chi: seen.chi !== 0, pon: seen.pon !== 0, kong: seen.kong !== 0, ting: false, hu: seen.hu === 1 }; S.nbtn = Object.values(S.btn).filter(Boolean).length; }
    if (S.nbtn && !S.big.some((c, p) => p && c >= 0)) S.bigQ = [0, 1, 2, 3].map(p => Array.from(new Float32Array(this.mem(), x.probs() + this.id['P' + p] * 176, 34)));
    if (part && (S.wind < 0 || rest < .7) && !(S.handP > .6)) S.ok = false; S.runs = x.ran(); return S; }
  // 一張牌的白底多亮（最亮的 8%）
  lum(name) { const q = this.id[name] * 6, Q = this.q, D = new Uint8Array(this.mem(), this.x.im(), 960 * 720 * 4), H = new Int32Array(766); let n = 0; for (let y = Math.round(Q[q + 1]) + 3; y < Q[q + 1] + Q[q + 5] - 3; y += 2) for (let z = Math.round(Q[q]) + 3; z < Q[q] + Q[q + 2] - 3; z += 2) { const o = (y * 960 + z) * 4; H[D[o] + D[o + 1] + D[o + 2]]++; n++; } let th = 765, k = 0; while (th > 0 && (k += H[th]) < n * .08) th--; return th; }
  yellow(name) { const q = this.id[name] * 6, Q = this.q, D = new Uint8Array(this.mem(), this.x.im(), 960 * 720 * 4); let n = 0; for (let j = 0; j < 6; j++) for (let i = 0; i < 6; i++) { const u = (i + .5) / 6, v = (j + .5) / 6, X = Math.round(Q[q] + u * Q[q + 2] + v * Q[q + 4]), Y = Math.round(Q[q + 1] + u * Q[q + 3] + v * Q[q + 5]), o = (Y * 960 + X) * 4; if (D[o] > 170 && D[o + 1] > 120 && D[o] - D[o + 2] > 90 && D[o + 1] - D[o + 2] > 50) n++; } return n / 36; }
  // 胡、自摸時整片的紫色特效佔桌面中間多少
  flash(I) { let n = 0, k = 0; for (let y = 190; y < 560; y += 6) for (let x = 120; x < 860; x += 6) { const o = (y * 960 + x) * 4, r = I[o], g = I[o + 1], b = I[o + 2]; n++; if (b > 150 && r > 95 && g < b - 70 && g < r - 20) k++; } return k / n; }
  // 牌面的白色現在是什麼顏色：牌河和我的手牌那兩塊裡最亮的 0.4%（0–1）
  white(I) { const H = new Int32Array(766), P = []; let n = 0; for (const [x0, y0, x1, y1] of [[195, 200, 770, 520], [14, 612, 950, 690]]) for (let y = y0; y < y1; y += 3) for (let x = x0; x < x1; x += 3) { const o = (y * 960 + x) * 4; H[I[o] + I[o + 1] + I[o + 2]]++; P.push(o); n++; } let th = 765, k = 0; while (th > 0 && (k += H[th]) < n * .004) th--; if (th < 330) return null; const m = [0, 0, 0]; k = 0; for (const o of P) if (I[o] + I[o + 1] + I[o + 2] >= th) { for (let c = 0; c < 3; c++) m[c] += I[o + c]; k++; } return m.map(v => v / k / 255); }
  // 四家的牌都攤開了（胡牌以後）：三家的手牌都看不到黃色牌背，對家那排往下一點全是白的牌面，而且上面有花色（一片空白的是別的視窗）
  shown(I) { const f = (x0, y0, x1, y1, w, t) => { let n = 0, k = 0; for (let y = y0; y < y1; y += 2) { const X = Math.round(x0 + (x1 - x0) * (y - y0) / (y1 - y0)); for (let x = X; x < X + w; x += 2) { const o = (y * 960 + x) * 4; n++; if (t(I[o], I[o + 1], I[o + 2])) k++; } } return k / n; }, Y = (r, g, b) => r > 170 && g > 110 && r - b > 90 && g - b > 50;
    return f(237, 132, 237, 166, 194, Y) < .05 && f(290, 160, 290, 182, 140, (r, g, b) => Math.min(r, g, b) > 150 && Math.max(r, g, b) - Math.min(r, g, b) < 45) > .4 && f(290, 160, 290, 182, 140, (r, g, b) => Math.min(r, g, b) < 130) > .06 && f(78, 330, 23, 480, 44, Y) < .1 && f(806, 175, 846, 300, 44, Y) < .1; }
  // 顏色校正：牌桌上固定不動、周圍平坦的點，和做範本時的顏色比，求每個顏色「現在的值 → 原本的值」的二次式。畫面偏亮、偏暗、偏色、對比不同時先換回來再讀；差不多就不動
  fit(I) {
    const p = this.pt, V = []; for (let i = 0; i < 5 * this.flat; i += 5) { const X = p[i] >> 2, Y = p[i + 1] >> 2; let lo = 999, hi = -1; const m = [0, 0, 0]; for (let y = Y - 1; y <= Y + 1; y++) for (let z = X - 1; z <= X + 1; z++) { const o = (y * 960 + z) * 4, g = I[o] + I[o + 1] + I[o + 2]; if (g < lo) lo = g; if (g > hi) hi = g; for (let c = 0; c < 3; c++) m[c] += I[o + c] / 2295; } if (hi - lo < 45 && !OVER(m[0] * 255, m[1] * 255, m[2] * 255, p, i + 2)) V.push([m, p.subarray(i + 2, i + 5)]); }
    if (V.length < 150) return; const wh = this.white(I); if (wh) for (let i = 0; i < 40; i++) V.push([wh, [254, 252, 252]]); // 牌桌本身都偏暗，亮的那頭用牌面的白色對，算 40 點的份量
    const F = [], at = (f, v) => f[0] + v * (f[1] + v * f[2]);
    for (let c = 0; c < 3; c++) { let f = null; const bin = q => Math.min(4, Math.floor(q[c] / 45)), nb = [0, 0, 0, 0, 0]; for (const [, q] of V) nb[bin(q)]++; // 亮的點很少：依亮度分組加權，兩頭都要對得上
      for (const lim of [90, 45, 25, 15]) { const u = f ? V.filter(([m, q]) => Math.abs(q[c] - at(f, m[c])) <= lim) : V; if (u.length < Math.max(100, V.length * .6)) return;
        const S = [0, 0, 0, 0, 0], T = [0, 0, 0]; for (const [m, z] of u) { let q = 1 / Math.max(12, nb[bin(z)]); for (let e = 0; e < 5; e++) { S[e] += q; if (e < 3) T[e] += q * z[c]; q *= m[c]; } }
        const M = [[S[0], S[1], S[2], T[0]], [S[1], S[2], S[3], T[1]], [S[2], S[3], S[4] + .001 * S[0], T[2]]]; for (let a = 0; a < 3; a++) { if (Math.abs(M[a][a]) < 1e-9) return; for (let b = 0; b < 3; b++) if (b !== a) { const r = M[b][a] / M[a][a]; for (let e = a; e < 4; e++) M[b][e] -= r * M[a][e]; } } f = [0, 1, 2].map(a => M[a][3] / M[a][a]); }
      if (Math.min(f[1], f[1] + 2 * f[2]) < 70 || Math.max(f[1], f[1] + 2 * f[2]) > 560) return; F.push(f); }
    this.fits.push(F); if (this.fits.length > 24) this.fits.shift(); if (this.fits.length < 3) return; // 結算等畫面會整片變暗：取最近幾次裡偏亮的那邊
    const L = [...this.fits].sort((x, y) => at(x[1], .4) - at(y[1], .4))[Math.floor(this.fits.length / 4)], far = (f, g) => Math.max(...f.map((q, c) => Math.max(...[.08, .45, .9].map(v => Math.abs(at(q, v) - (g ? at(g[c], v) : v * 255))))));
    if (this.cal ? far(L, this.cal) < 4 : far(L) < 8) return; if (far(L) < 8) { this.cal = this.lut = null; return; }
    this.cal = L; this.lut = L.map(f => Uint8Array.from({ length: 256 }, (_, v) => Math.max(0, Math.min(255, Math.round(at(f, v / 255))))));
  }
  // 我的吃碰：牌面下面有一條均勻的灰色牌側（手牌沒有），在第 671–683 列。量中間 6 列，再往上、往下 4 列各量一次，位置差到 7 格也認得出來。
  // 和同一張牌的白底比，不看絕對亮度，畫面亮暗、清晰度不同也分得出來
  band(g) {
    const D = new Uint8Array(this.mem(), this.x.im(), 960 * 720 * 4);
    const F = [0, 1, 2].map(q => { const X = Math.round(18.6 + 49 * q + 157 * g), H = new Int32Array(766); let n = 0; for (let y = 640; y < 668; y++) for (let z = X + 4; z < X + 44; z++) { const o = (y * 960 + z) * 4; H[D[o] + D[o + 1] + D[o + 2]]++; n++; }
      let th = 765, k = 0; while (th > 0 && (k += H[th]) < n * .08) th--; const f = [1, 1, 1]; k = 1; for (let y = 640; y < 668; y++) for (let z = X + 4; z < X + 44; z++) { const o = (y * 960 + z) * 4; if (D[o] + D[o + 1] + D[o + 2] >= th) { for (let c = 0; c < 3; c++) f[c] += D[o + c]; k++; } } return [X, f.map(v => v / k)]; }); // 牌面最亮的 8%＝白底
    return [0, -4, 4].some(dy => F.every(([X, f]) => { const s = [0, 0, 0]; let l = 0, l2 = 0, n = 0; for (let y = 674 + dy; y < 680 + dy; y++) for (let z = X + 6; z < X + 42; z++) { const o = (y * 960 + z) * 4, v = D[o] + D[o + 1] + D[o + 2]; l += v; l2 += v * v; n++; for (let c = 0; c < 3; c++) s[c] += D[o + c]; }
      const r = s.map((v, c) => v / n / f[c]), m = l / n, sd = Math.sqrt(Math.max(0, l2 / n - m * m)) / Math.max(1, m), w = (r[0] + r[1] + r[2]) / 3; return w >= .5 && w <= .8 && sd <= .055 && Math.max(...r) - Math.min(...r) <= .2 && f[0] + f[1] + f[2] >= 150; })); }
  // 我的第 g 組是蓋著的（暗槓）：三張裡至少兩張整片是牌背的黃色
  back(g) { let n = 0; for (let q = 0; q < 3; q++) if (this.yellow('M0_' + g + '_' + q) > .6) n++; return n > 1; }
  // 莊旁邊的「×N」：黃色度圖和 1–9 的字形比（錄影裡只出現過 ×1，其他數字用幾種粗體字型的平均當範本）；看不清楚就當 1
  digitAt(cx, cy) { const X = Math.round(cx) + 8, Y = Math.round(cy) - 12, D = new Uint8Array(this.mem(), this.x.im(), 960 * 720 * 4), g = new Float32Array(26 * 36); for (let y = 0; y < 26; y++) for (let z = 0; z < 36; z++) { const o = ((Y + y) * 960 + X + z) * 4; g[y * 36 + z] = Math.max(0, Math.min(D[o], D[o + 1]) - D[o + 2]); }
    let best = .6, b = 1; this.dig.forEach((t, k) => { for (let y = 1; y <= 5; y++) for (let z = 8; z <= 14; z++) { let m = 0, q = 0, c = 0; for (let j = 0, i = 0; j < 18; j++) for (let e = 0; e < 12; e++, i++) { const v = g[(y + j) * 36 + z + e]; m += v; q += v * v; c += v * t[i]; } const r = c / Math.sqrt(q - m * m / 216 + 1); if (r > best) { best = r; b = k + 1; } } }); return b; }
  // 一塊區域裡「亮而且沒有顏色」和「很暗」各佔多少；暗的地方有多紅（紅減綠）
  tone(x0, y0, x1, y1) { const D = new Uint8Array(this.mem(), this.x.im(), 960 * 720 * 4); let a = 0, b = 0, c = 0; for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { const o = (y * 960 + x) * 4, l = D[o] + D[o + 1] + D[o + 2]; if (l > 495 && Math.max(D[o], D[o + 1], D[o + 2]) - Math.min(D[o], D[o + 1], D[o + 2]) < 45) a++; else if (l < 285) { b++; c += D[o] - D[o + 1]; } } const n = (x1 - x0) * (y1 - y0); return [a / n, b / n, c / b || 0]; }
  // 固定位置的字有多像（相關係數）。w：[樣板（每 2 格一點，每點 0–15）, 一列幾點, 左, 上]。位置差 1.5 格就認不出來，所以左右上下各試 2 格，取最像的
  word([t, k, X, Y]) { const D = new Uint8Array(this.mem(), this.x.im(), 960 * 720 * 4), b = [...t].map(x => parseInt(x, 16)), B = b.reduce((p, q) => p + q, 0) / b.length, r = Math.sqrt(b.reduce((p, q) => p + (q - B) ** 2, 0)), h = 2 * b.length / k; let best = 0;
    for (let e = -2; e <= 2; e++) for (let f = -2; f <= 2; f++) { let n = 0, m = 0, q = 0, c = 0; for (let y = Y + e; y < Y + h + e; y += 2) for (let x = X + f; x < X + 2 * k + f; x += 2) { let v = 0; for (const o of [0, 4, 3840, 3844]) { const i = (y * 960 + x) * 4 + o; v += D[i] + D[i + 1] + D[i + 2]; } m += v; q += v * v; c += v * (b[n++] - B); } best = Math.max(best, c / r / Math.sqrt(q - m * m / n + 1)); } return best; }
  // 倒數圈還剩幾成（0＝沒有）：從 12 點鐘往逆時針是連續的綠弧，另一邊是空的
  ring(cx, cy) { const D = new Uint8Array(this.mem(), this.x.im(), 960 * 720 * 4), K = 96, z = new Uint8Array(K); let tot = 0; this.lite = 0; for (let i = 0; i < K; i++) { const a = i * Math.PI / 48; let g = 0; for (const r of [40, 42.5, 45]) { const X = Math.max(0, Math.min(959, Math.round(cx + r * Math.sin(a)))), Y = Math.max(0, Math.min(719, Math.round(cy - r * Math.cos(a)))), o = (Y * 960 + X) * 4; if (D[o + 1] > 185 && D[o + 2] < 110 && D[o + 1] - D[o] > 25 && D[o + 1] - D[o + 2] > 110) g++; if (LITE(D[o], D[o + 1], D[o + 2]) || DUSK(D[o], D[o + 1], D[o + 2])) this.lite += 1 / 3 / K; } tot += z[i] = g > 1 ? 1 : 0; }
    let best = 0, n = 0, on = 0; for (let k = 1, s = 0; k <= K; k++) { s += z[K - k]; const v = 2 * s - k - 3 * (tot - s); if (v > best) { best = v; n = k; on = s; } } return n >= 4 && on >= .75 * n && tot - on <= 6 ? n / K : 0; }
  // 一組吃碰槓；中間那張是被叫的牌。看不懂但有東西時回傳 '?'
  group(p, g) { if (p === 0 && !this.band(g)) return this.back(g) ? { k: 'ak', t: -1, p: 1 } : null; const n = 'M' + p + '_' + g + '_', z = [0, 1, 2].map(q => this.slot(n + q)), t = z.map(a => a[0] < 34 && a[1] > .5 ? a[0] : -1);
    if (!(t[0] >= 0 && t[0] === t[1] && t[1] === t[2])) { const k = this.slot('K' + p + '_' + g), side = p & 1 ? [t[2]] : [t[0], t[2]]; if (k[0] < 34 && k[1] > .6 && t[1] !== k[0] && side.every(x => x === k[0])) return { k: 'mk', t: k[0], p: k[1] }; if (!(p & 1) && t[0] >= 0 && t[0] === t[2] && t[1] !== t[0]) return { k: 'mk', t: t[0], p: Math.min(z[0][1], z[2][1]) * .9 }; }
    if (t[0] < 0 && t[2] < 0 && this.yellow(n + 0) > .85 && this.yellow(n + 2) > .85 && this.yellow('K' + p + '_' + g) > .85) return { k: 'ak', t: -1, p: 1 };
    if (t.every(x => x >= 0)) { const pr = Math.min(z[0][1], z[1][1], z[2][1]); if (t[0] === t[1] && t[1] === t[2]) return { k: 'pon', t: t[0], p: pr, raw: t }; const s = [...t].sort((a, b) => a - b); if (s[2] < 27 && s[1] === s[0] + 1 && s[2] === s[0] + 2 && Math.floor(s[0] / 9) === Math.floor(s[2] / 9)) return { k: 'chi', t: s[0], c: t[1], p: pr, raw: t }; }
    return t.some(x => x >= 0) ? { k: '?', t: -1 } : null; }
}
if (typeof module !== 'undefined') module.exports = { Reader, TW, WORDS };
