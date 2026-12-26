// 把一張張讀到的牌局狀態，串成完整牌譜（誰打了什麼、誰吃碰、我每次要決定時的手牌）
// 座位：0 我、1 下家、2 對家、3 上家
class Tracker {
  constructor(o = {}) { this.o = o; this.hands = []; this.h = null; this.gone = 0; this.now = 0; this.nBack = 0; this.mAt = this.up = -1; this.no = this.stay = 0; this.why = null; }
  static blank(S) { return { wind: -1, windV: [0, 0, 0, 0], round: 0, roundV: [0, 0, 0, 0], dealer: -1, dealerV: [0, 0, 0, 0], streak: 0, streakV: 0, streakN: Array(10).fill(0), ev: [], disp: [[], [], [], []], meld: [[], [], [], []], fl: [0, 0, 0, 0], ting: [0, 0, 0, 0], left: -1, le: 0, dec: [], partial: false, t0: 0, t1: 0, ended: false, hand: null, drawn: -1, first: null, seen: new Set(), pre: [0, 0, 0, 0], snap: null }; }
  static tmp() { return { grow: [null, null, null, null], fix: [{}, {}, {}, {}], meld: [null, null, null, null], meldN: [0, 0, 0, 0], mfix: [{}, {}, {}, {}], fl: ['', '', '', ''], ting: [0, 0, 0, 0], tingAt: [0, 0, 0, 0], hand: '', big: null, left: -1, leftN: 0, turnKey: '', claimKey: '', ask: {}, askN: -1, askT: -9, askS: 0, off: 0, kong: [{}, {}, {}, {}], prev: null, own: -1, again: 0, wait: {}, turn: {}, base: '', mid: 0, mo: 0, moN: 0, un: 0 }; }
  start(S, t) { this.h = Tracker.blank(); this.h.t0 = t; this.nNew = 0; this.c = Tracker.tmp(); const n = S.riv.reduce((a, r) => a + r.length, 0) + S.meld.reduce((a, r) => a + r.length, 0); this.h.partial = n > 1; this.h.pre = S.meld.map(m => n > 1 ? m.length : 0); this.h.snap = S.riv.map(r => r.map(x => x.t)); this.hands.push(this.h); this.sub = this.h.partial ? 3 : 0; }
  // 新的一盤：牌河都空、剩很多張，而目前這盤已經打過好幾張。剩幾張讀不到時看我的手牌：16 張都看得清楚，和這盤最後的手牌差很多
  isNew(S, w) { const h = this.h, n = S.riv.reduce((a, r) => a + r.length, 0), m = S.meld.reduce((a, r) => a + r.length, 0), d = h.ev.filter(e => e.k === 'd').length; const ok = n <= 2 && !m && d > n && !h.seen.has(S.hand.join()) && (S.left >= 45 ? S.left > h.left : S.left < 0 && S.hand.length === 16 && S.handP > .6 && (!h.hand || this.common(S.hand, h.hand) < 11)); this.nNew = Math.max(0, (this.nNew || 0) + (ok ? w : -w)); return this.nNew >= 4; }
  // 兩副手牌有幾張一樣
  common(A, B) { const L = B.slice(); let n = 0; for (const t of A) { const i = L.indexOf(t); if (i >= 0) { L.splice(i, 1); n++; } } return n; }
  // 畫面接不上牌譜：倒帶、拖時間軸、跳到另一盤的中間（真的牌桌不會發生）。滿 1 秒 → 退回到和畫面一樣的那一刻；一直找不到，3 秒後從畫面重新記一盤。回傳 true：這張先不要記
  lost(S, w, t) { const h = this.h, n = S.riv.reduce((a, r) => a + r.length, 0); let odd = 0; S.riv.forEach((r, p) => r.forEach((x, i) => { const y = h.disp[p][i]; if (y && x.t >= 0 && x.p > .5 && x.t !== y.t) odd++; }));
    const back = h.left >= 0 && S.left > h.left && (S.left < 45 || n > 2 || h.seen.has(S.hand.join())) || S.meld.some((m, p) => m.length < h.meld[p].length) && S.riv.some((r, p) => r.length > h.disp[p].length) && this.match(S) >= 0, // 後半：吃碰變少、被叫走的牌又回到牌河（只倒回一點點，剩餘張數沒變）
      gone = h.ended && n > 0 && S.hand.length === 16 - 3 * S.nm && S.hand.every(x => x >= 0) && !this.resume(S); // 一盤剛開始的樣子交給 isNew
    this.stay = gone ? this.stay + w : 0; const far = gone && (S.left >= 0 || this.stay >= 20); // 剩幾張讀不到（羅盤被蓋住）：滿 5 秒才當作別盤，不然會一直停在「這盤結束了」
    if (S.left < 0 && odd < 3 && !far) return this.nBack > 0;
    // 剩餘張數變多，可是吃碰沒有變少、牌河也只少了剛被叫走的牌：不是倒帶，是之前把剩幾張讀得太小（例如聽牌特效蓋住一半，34 讀成 31）。第一張先當沒讀到，連續兩張一樣就改回來
    const more = S.meld.reduce((a, m, p) => a + m.length - h.meld[p].length, 0);
    if (h.left >= 0 && S.left > h.left && !h.ended && odd < 3 && S.meld.every((m, p) => m.length >= h.meld[p].length) && S.riv.reduce((a, r, p) => a + Math.max(0, h.disp[p].length - r.length), 0) <= more) { this.nBack = 0; this.mAt = -1; if (this.up === S.left) { h.left = S.left; this.up = -1; } else { this.up = S.left; S.left = -1; } return false; } this.up = -1;
    if (!back && odd < 3 && !far) { this.nBack = 0; this.mAt = -1; return false; } this.nBack += w; const m = this.match(S); if (m >= 0) this.mAt = m; if (this.nBack < 4) return true;
    const at = this.mAt; if (at >= 0) { this.nBack = 0; this.mAt = -1; h.left = S.left; if (at < h.ev.length || h.ended) this.back(at); return false; }
    if (this.nBack < 12) return true; this.nBack = 0; if (h.partial && !h.ended && odd > 2 && this.sync(S)) return false; if (!h.ended) { h.ended = true; h.t1 = t; } this.start(S, t); return false; }
  // 從中間開始看的這盤，畫面從那之後只有多、沒有跳走，牌河卻對不上：是一開始的先後排錯了，照畫面改，不要重記（不然會每 3 秒重來一次，一直沒有建議）
  sync(S) { const h = this.h, A = h.snap; if (A.flat().length < 4 || !A.every((r, p) => S.riv[p].length >= r.length - 1 && r.every((x, i) => { const y = S.riv[p][i]; return !y || x < 0 || y.t < 0 || y.t === x; }))) return false; S.riv.forEach((r, p) => r.forEach((x, i) => { const y = h.disp[p][i]; if (y && x.t >= 0 && x.p > .5) y.t = x.t; })); this.c.fix = [{}, {}, {}, {}]; this.news.push({ k: 'fix' }); return true; }
  // 牌譜走到第幾件事時，四家的牌河和吃碰跟畫面一模一樣（取最後面的；沒有就 -1）
  match(S) { const E = this.h.ev, R = [[], [], [], []], K = [[], [], [], []]; let at = -1, L = null; const eq = () => S.riv.every((r, p) => r.length === R[p].length && r.every((x, i) => x.t < 0 || x.t === R[p][i])) && S.meld.every((m, p) => m.length === K[p].length && m.every((x, i) => x.k === '?' || (x.k === 'mk') === (K[p][i].k === 'mk')));
    for (let i = 0; i <= E.length; i++) { if (eq()) at = i; const e = E[i]; if (!e || e.k === 'f') continue; if (e.k === 'd') { R[e.p].push(e.t); L = e; } else if (e.k === 'addk') { const m = K[e.p].find(m => m.k === 'pon' && m.t === e.t); if (m) m.k = 'mk'; } else { if (e.k !== 'ak' && L) R[L.p].pop(); K[e.p].push({ k: e.k, t: e.t }); } }
    while (at > 0 && E[at - 1].k === 'f' && !S.fl[E[at - 1].p].includes(E[at - 1].t)) at--; return at; }
  // 牌譜退回到第 at 件事。那一刻的決定先留著（old：畫面上重新看到才算數），後面的拿掉
  back(at) { const h = this.h, E = h.ev; h.ended = h.gone = false; h.ev = []; h.dec = h.dec.filter(D => D.at <= at); h.dec.forEach(D => { if (D.at === at) D.old = 1; }); h.disp = [[], [], [], []]; h.meld = [[], [], [], []]; h.fl = [0, 0, 0, 0]; h.ting = [0, 0, 0, 0]; h.hand = null; h.drawn = -1; this.c = Tracker.tmp(); let L = null;
    for (const e of E.slice(0, at)) { h.ev.push(e); if (e.k === 'f') h.fl[e.p] |= 1 << e.t; else if (e.k === 'd') { e.call = 0; h.disp[e.p].push(e); L = e; if (e.ting) h.ting[e.p] = 1; } else if (e.k === 'addk') { const m = h.meld[e.p].find(m => m.k === 'pon' && m.t === e.t); if (m) m.k = 'mk'; } else { if (e.k !== 'ak' && L) { L.call = 1; h.disp[L.p].pop(); } h.meld[e.p].push({ k: e.k, t: e.t, c: e.c }); } }
    this.gone = 0; this.news.push({ k: 'back' }); }
  lastDisc() { for (let i = this.h.ev.length - 1; i >= 0; i--) { const e = this.h.ev[i]; if (e.k === 'd') return e; if (e.k !== 'f') return null; } return null; }
  add(e) { e.at = this.now; this.h.ev.push(e); this.news.push(e); return e; }
  // 推出來的那張進了牌河才看清楚是別張：換成對的，重新算
  disc(p, t, hidden) { const a = this.h.dec, z = a[a.length - 1]; if (z && z.guess && (z.from === p || z.un && p) && this.h.ev.slice(z.at).every(e => e.k === 'f')) { if (z.tile !== t || z.from !== p) a[a.length - 1] = { ...z, tile: t, from: p, adv: undefined }; a[a.length - 1].guess = a[a.length - 1].un = 0; } const e = this.add({ k: 'd', p, t, call: 0 }); if (!hidden) this.h.disp[p].push(e); return e; }
  // 有人叫牌：找到（或補上）被叫的那張。pre：開始看的時候就已經吃碰好的，被叫的那張早就不在牌河裡，牌河裡一樣的那張是別張
  call(p, m, pre) { const h = this.h, t = m.k === 'chi' ? m.c : m.t; let from = -1, L = this.lastDisc();
    if (m.k === 'ak') { this.add({ k: 'ak', p, t: m.t }); return; }
    if (!pre && L && !L.call && L.p !== p && L.t === t && (m.k !== 'chi' || L.p === ((p + 3) & 3))) { from = L.p; const D = h.disp[from], i = D.lastIndexOf(L); if (i >= 0) D.splice(i, 1); }
    else { from = m.k === 'chi' ? (p + 3) & 3 : this.c.big && this.c.big.t === t && this.c.big.p !== p ? this.c.big.p : this.next() >= 0 && this.next() !== p ? this.next() : (p + 3) & 3; L = this.disc(from, t, true); }
    L.call = 1; this.add({ k: m.k, p, t: m.t, c: t, from }); }
  // 下一個該行動的人
  next() { const h = this.h; let L = null; for (let i = h.ev.length - 1; i >= 0; i--) if (h.ev[i].k !== 'f') { L = h.ev[i]; break; } return !L ? h.dealer : L.k === 'd' && !L.call ? (L.p + 1) & 3 : L.k === 'd' ? -1 : L.p; }
  // 這組吃碰和目前的牌譜接得上嗎（被叫的牌看過、剛剛才放大過、剛才問過我而且別家沒有還沒記的吃碰，或輪到的人剛打、只是沒拍到）
  fits(p, m, S) { const L = this.lastDisc(), h = this.h, t = m.k === 'chi' ? m.c : m.t, z = h.dec[h.dec.length - 1]; if (!p && z && z.k === 'claim' && !z.old && z.tile === t && this.only(z) && S.meld.every((M, q) => !q || M.length <= h.meld[q].length)) return true; const b = this.c.big; if (m.k !== 'ak' && b && b.t === t && b.p !== p && (m.k !== 'chi' || b.p === ((p + 3) & 3)) && this.now - b.at < 3) return true; if (m.k === 'ak') return this.next() === p && h.left >= 0 && Tracker.expLeft(h, h.ev.length, 1) - h.left >= 2; if (L && !L.call && L.p !== p && L.t === t && (m.k !== 'chi' || L.p === ((p + 3) & 3))) return true; const f = this.next(); if (f === p || f < 0) return false; if (m.k === 'chi' && f !== ((p + 3) & 3)) return false; if (f === 0 && h.hand && h.hand.concat(h.drawn).indexOf(t) < 0) return false; return true; }
  feed(S, t) {
    this.news = []; const w = Math.max(.2, Math.min(1, (t - this.now) / .25)); this.now = t; // w：這張畫面算多久（0.25 秒＝1），讀得快慢都用同樣長的時間當門檻
    if (!S.ok) { this.why = null; this.gone += w; if (this.h && !this.h.ended && this.gone >= 5) { this.h.ended = this.h.gone = true; this.h.t1 = t; this.news.push({ k: 'end' }); } return this.news; }
    if (S.left >= 0 && !(S.cov > .06) && Math.abs(64 - S.riv.reduce((a, r) => a + r.length, 0) - S.fl.reduce((a, r) => a + r.length, 0) - 3 * S.meld.reduce((a, r) => a + r.filter(m => m.k === 'mk' || m.k === 'ak').length, 0) - S.left) > 10) S.left = -1; // 和桌上的牌差太多：發牌動畫，或被字蓋到而讀錯（牌桌被蓋住一塊時本來就對不起來，不檢查）
    if (!this.h) this.start(S, t); else if (this.isNew(S, w)) { const o = this.h; if (!o.ended) { o.ended = true; o.t1 = t; } this.start(S, t); if (!o.gone) this.c.prev = o; }
    if (this.lost(S, w, t)) { this.why = null; return this.news; }
    const h = this.h, c = this.c; if (h.ended) { if (!this.resume(S)) return this.news; h.ended = h.gone = false; } this.gone = 0;
    // 風、莊、連莊：投票
    const vote = (V, i, k) => { if (i < 0) return h[k]; V[i]++; let b = 0; for (let j = 1; j < 4; j++) if (V[j] > V[b]) b = j; return b; }; h.wind = vote(h.windV, S.wind, 'wind'); h.round = vote(h.roundV, S.round, 'round'); h.dealer = vote(h.dealerV, S.dealer, 'dealer'); if (S.dealer >= 0 && S.dealer === h.dealer) { h.streakV += S.streak ? w : -w; h.streakV = Math.max(-20, Math.min(20, h.streakV)); if (S.streak) h.streakN[S.streak]++; if (!h.streakSet) h.streak = h.streakV > 0 ? h.streakN.indexOf(Math.max(...h.streakN)) : 0; }
    if (S.left >= 0) { c.leftN = S.left === c.left ? c.leftN + w : 0; c.left = S.left; if (c.leftN > 0 && (h.left < 0 || S.left <= h.left && (h.left - S.left <= 4 || c.leftN >= 4))) h.left = S.left; }
    const nb = S.big.filter(x => x >= 0).length; if (nb === 1) { const p = S.big.findIndex(x => x >= 0); c.big = { p, t: S.big[p], at: t }; }
    // 花
    for (let p = 0; p < 4; p++) { const k = S.fl[p].join(); if (k && k === c.fl[p]) for (const f of S.fl[p]) if (!(h.fl[p] >> f & 1) && !h.fl.some(x => x >> f & 1)) { h.fl[p] |= 1 << f; this.add({ k: 'f', p, t: f }); } c.fl[p] = k; }
    // 新的吃碰、新打出的牌：先收集，再照輪流的順序放進牌譜
    const NM = [], ND = [];
    for (let p = 0; p < 4; p++) { const M = S.meld[p], n = h.meld[p].length; const sig = m => m.k + (m.k === 'ak' ? '' : m.t) + (m.k === 'chi' ? 'c' + m.c : ''); let ok = true; for (let i = 0; i < n && i < M.length; i++) if (M[i].k !== '?' && !(M[i].k === 'ak' && M[i].t < 0) && sig(M[i]) !== sig(h.meld[p][i]) && !(M[i].t === h.meld[p][i].t && M[i].k !== 'chi' && h.meld[p][i].k !== 'chi')) { ok = false; const f = c.mfix[p], s = sig(M[i]); if (f.i === i && f.s === s) { if ((f.n += w) >= 6 && M[i].p > .8) this.fixMeld(p, i, M[i]); } else c.mfix[p] = { i, s, n: w }; }
      if (ok && M.length > n && M[n].k !== '?' && !(p === 0 && M[n].k === 'ak')) { const m = M[n], s = sig(m); const go = c.meld[p] === s; c.meldN[p] = go ? c.meldN[p] + w : 1; c.meld[p] = s; if (go && (this.fits(p, m, S) || c.meldN[p] >= (n < h.pre[p] ? 4 : 14)) && (m.k === 'ak' || m.p > .6) && (m.k !== 'mk' || c.meldN[p] >= 4)) NM.push({ p, m, pre: n < h.pre[p] }); } else c.meld[p] = null; // 碰的動畫途中偶爾有一兩張像明槓，所以明槓要連續看到約 0.75 秒才記
      for (let i = 0; i < n && i < M.length; i++) { const o = h.meld[p][i], K = c.kong[p]; if (M[i].k === 'mk' && o.k === 'pon' && M[i].t === o.t) { if ((K[i] = (K[i] || 0) + w) >= 3) { o.k = 'mk'; const e = this.add({ k: 'addk', p, t: o.t }), E = h.ev; let j = E.length - 2; while (j >= 0 && !(E[j].k === 'd' && E[j].p === p) && t - E[j].at < 3) j--; if (j >= 0 && E[j].k === 'd' && E[j].p === p && !E[j].call && t - E[j].at < 3) { E.pop(); E.splice(j, 0, e); for (const D of h.dec) if (D.at > j) D.at++; } } } else if (M[i].k === 'pon' && o.k === 'mk' && M[i].t === o.t && M[i].p > .8) { if ((K[i] = Math.min(0, K[i] || 0) - w) <= -8) { K[i] = 0; this.unkong(p, i); } } else if (K[i]) K[i] = 0; } }
    for (let p = 0; p < 4; p++) { const r = S.riv[p].map(x => x.p > .5 ? x.t : -1), D = h.disp[p]; let mis = 0;
      for (let i = 0; i < Math.min(r.length, D.length); i++) if (r[i] >= 0 && r[i] !== D[i].t) { mis++; const f = c.fix[p], k = i + ':' + r[i]; f[k] = (f[k] || 0) + w; if (f[k] >= 6) { D[i].t = r[i]; D[i].fixed = 1; c.fix[p] = {}; this.news.push({ k: 'fix' }); mis--; } }
      // 他新的吃碰還沒記進去（從牌局中間開始看時）：那之後打的牌等一下再記，先後才不會反
      if (!mis && r.length > D.length) { const nw = r.slice(D.length), s = nw.join(); if (c.grow[p] === s && nw.every(x => x >= 0) && !(c.meld[p] && c.meldN[p] > 1 && !NM.some(x => x.p === p))) nw.forEach(x => ND.push({ p, t: x })); c.grow[p] = s; } else c.grow[p] = null; }
    for (let guard = 0; guard < 40 && (NM.length || ND.length); guard++) { const L = this.h.ev.filter(e => e.k !== 'f').pop(), Ld = this.lastDisc(); let i = NM.findIndex(x => !x.pre && Ld && !Ld.call && Ld.p !== x.p && Ld.t === (x.m.k === 'chi' ? x.m.c : x.m.t) && (x.m.k !== 'chi' || Ld.p === ((x.p + 3) & 3))); let j = -1; const nxt = !L ? h.dealer : Ld && !Ld.call ? (Ld.p + 1) & 3 : L.p;
      if (i < 0) { j = ND.findIndex(x => x.p === nxt); if (j < 0 && NM.length) i = 0; if (j < 0 && i < 0) { let b = 9; ND.forEach((x, k) => { const q = (x.p - nxt) & 3; if (q < b) { b = q; j = k; } }); } }
      if (i >= 0) { const { p, m, pre } = NM.splice(i, 1)[0]; h.meld[p].push({ ...m }); this.call(p, m, pre); c.meld[p] = null; } else { const { p, t } = ND.splice(j, 1)[0]; this.disc(p, t); c.grow[p] = null; } }
    // 聽牌標記：連續看到才算
    for (let p = 0; p < 4; p++) { const y = S.ting[p] > .72; if (y && !c.ting[p]) c.tingAt[p] = t; c.ting[p] = y ? c.ting[p] + w : Math.max(0, c.ting[p] - w); if (h.ting[p] || c.ting[p] < 3) continue;
      // 標記比那張牌進牌河早約 0.3 秒：要算在標記出現之後的那張；等太久還沒有才算最後一張
      let e = null; for (let i = h.ev.length - 1; i >= 0 && !e; i--) if (h.ev[i].k === 'd' && h.ev[i].p === p) e = h.ev[i]; if (e && e.at < c.tingAt[p] - .1 && t - c.tingAt[p] < 2) continue; h.ting[p] = 1; if (e) e.ting = 1; this.news.push({ k: 'ting', p }); }
    if (S.left >= 0 && S.left === h.left) { const L = h.ev.filter(e => e.k !== 'f').pop(); h.le = Tracker.expLeft(h, h.ev.length, S.cur === 0 && S.drawn >= 0 && !(L && L.p === 0 && L.k !== 'd')); }
    this.mine(S, t, w); return this.news; }
  // 剩幾張讀不到時（羅盤被蓋住）：用上次讀到的，扣掉牌譜在那之後多出來的；從來沒讀到過就照牌譜算（被蓋住的牌沒算到，會偏多）。牌桌被蓋住一塊、又比牌譜少很多的，是字被蓋到而讀錯，也用估的。D.est：只是估的
  leftOf(S, D) { const h = this.h, x = Tracker.expDec(h, D); if (S.left >= 0 && !(S.cov > .06 && S.left < x - 12)) return S.left; D.est = h.left < 0 || h.le - x > 3 ? 1 : 0; return Math.max(1, h.left < 0 || x <= h.left && h.left - x <= 3 ? x : h.left - Math.max(0, h.le - x)); }
  // p 的第 i 組吃碰槓是牌譜裡的哪一件事
  evOf(p, i) { return this.h.ev.filter(e => e.p === p && ['chi', 'pon', 'mk', 'ak'].includes(e.k))[i]; }
  fixMeld(p, i, m) { Object.assign(this.h.meld[p][i], m); const e = this.evOf(p, i); if (e) { e.k = m.k; e.t = m.t; if (m.k === 'chi') e.c = m.c; } this.c.mfix[p] = {}; this.news.push({ k: 'fix' }); }
  unkong(p, i) { const h = this.h, o = h.meld[p][i], e = this.evOf(p, i); o.k = 'pon'; if (e && e.k === 'mk') e.k = 'pon'; else { const j = h.ev.findIndex(x => x.k === 'addk' && x.p === p && x.t === o.t); if (j >= 0) { h.ev.splice(j, 1); for (const D of h.dec) if (D.at > j) D.at--; } } this.news.push({ k: 'fix' }); }
  resume(S) { const h = this.h, hid = S.left < 0; if (h.left >= 0 && S.left > h.left) return false; let ok = 0; for (let p = 0; p < 4; p++) { const r = S.riv[p]; if (r.length + 2 < h.disp[p].length && !hid) return false; for (let i = 0; i < Math.min(r.length, h.disp[p].length); i++) if (r[i].t >= 0) { if (r[i].t !== h.disp[p][i].t) return false; ok++; } } return ok >= (hid ? 2 : 1) || h.ev.length < 6; } // hid：羅盤被蓋住，牌河可能也有一塊看不到
  // ---- 我自己的吃碰槓看不出是哪一組（暗槓是蓋著的、那裡被蓋住）：用多這一組之前和之後的手牌倒推，才不會從此都沒有建議 ----
  // 畫面上比記錄的多幾組：數得到的（S.nm），或是手牌靠右排、從右邊數剛好少 3 的倍數張，左邊那幾張又不是手牌
  more(S) { const nr = this.h.meld[0].length, H = S.hand, n = H.length, hp = S.hp || H.map(() => S.handP), ok = i => H[i] >= 0 && hp[i] > .6; let k = 0; while (k < n && ok(n - 1 - k)) k++; if (k % 3 !== 1) return 0; if (S.nm > nr) return k === n ? S.nm - nr : 0; const want = 16 - 3 * nr; if (k >= want) return 0; for (let i = n - want; i < n - k; i++) if (ok(i)) return 0; return (want - k) / 3; }
  extra(S, w) { const h = this.h, c = this.c, nr = h.meld[0].length, x = this.more(S), L = h.meld[0][nr - 1]; if (x !== c.mo) { c.mo = x; c.moN = 0; }
    // 用猜的那一組後來發現不是：手牌多出 3 張，每張都看得清楚
    c.un = L && L.x && S.nm < nr && S.hand.length === 16 - 3 * S.nm && S.hand.every(t => t >= 0) && S.handP > .6 ? c.un + w : 0; if (c.un >= 6) { c.un = 0; const e = this.evOf(0, nr - 1), j = h.ev.indexOf(e); h.meld[0].pop(); if (j >= 0) { h.ev.splice(j, 1); for (const D of h.dec) if (D.at > j) D.at--; } this.news.push({ k: 'fix' }); return; }
    if (!x) return; c.moN += w; if (c.moN < 2) return; const A = S.hand.slice(S.hand.length - (16 - 3 * (nr + x))), z = h.dec[h.dec.length - 1], M = S.meld[0][nr], d = x === 1 ? this.deduce(A, S) : null;
    // 暗槓（我手上本來就有四張）馬上記；看不出是哪一組的等 1 秒；看得出來的照平常的方式記，別家有還沒記的吃碰也等它先記，3.5 秒還沒記到才用推的
    if (c.moN >= (d && d.k === 'ak' ? 2 : !(M && ['chi', 'pon', 'mk'].includes(M.k)) && S.meld.every((M, q) => !q || M.length <= h.meld[q].length) ? 4 : 14)) { if (d) this.assume(d, z); else if (S.nm > nr && c.moN >= 14) this.assume({ k: 'ak', t: this.unseen(A), x: 1 }, null); } }
  // 上一個決定的手牌少了哪幾張，剛好是一組（吃、碰、明槓：加上問我的那張；暗槓：四張一樣的）
  deduce(A, S) { const h = this.h, z = h.dec[h.dec.length - 1]; if (!z || z.old) return null; const f = h.ev.slice(z.at).find(e => e.k !== 'f' && !(z.k === 'claim' && e.k === 'd' && e.p === z.from && e.t === z.tile)); if (f && !(f.k === 'd' && f.p === 0)) return null; // 那之後別人先動了：不是我叫的
    const now = S.drawn >= 0 ? A.concat(S.drawn) : A, R0 = S.riv[0], my = R0.length ? R0[R0.length - 1].t : -1; let best = null, bs = 9; const go = (m, out, spare) => { const Q = z.hand.slice(); for (const t of out) { const i = Q.indexOf(t); if (i < 0) return; Q.splice(i, 1); } let miss = 0; for (const t of now) { const i = Q.indexOf(t); if (i < 0) miss++; else Q.splice(i, 1); } const s = miss * 2 + (Q.length === 1 && Q[0] !== my ? 1 : 0); if (miss <= spare && s < bs) { bs = s; best = m; } };
    if (z.k === 'turn') { for (const t of new Set(z.hand)) if (z.hand.filter(x => x === t).length === 4) go({ k: 'ak', t }, [t, t, t, t], 1); return best; }
    const T = z.tile; if (z.from === 3 && T < 27) for (const [a, b, l] of [[1, 2, 0], [-1, 1, -1], [-2, -1, -2]]) if (T % 9 + l >= 0 && T % 9 + l <= 6) go({ k: 'chi', t: T + l, c: T }, [T + a, T + b], 0); go({ k: 'pon', t: T }, [T, T], 0); go({ k: 'mk', t: T }, [T, T, T], 1); return best; }
  // 記下倒推出來的那一組。我在那之後已經打出去的牌先拿下來，記好再放回去，先後才不會反
  assume(m, z) { const h = this.h, E = h.ev, i = z ? E.findIndex((e, j) => j >= z.at && e.k === 'd' && e.p === 0) : -1, tail = i >= 0 ? E.splice(i) : [], n = E.length; h.meld[0].push({ p: 1, ...m }); this.call(0, m); for (const D of h.dec) if (D !== z && D.at >= n && tail.length) D.at += E.length - n; E.push(...tail); this.c.mo = this.c.moN = 0; this.c.meld[0] = null; }
  // 完全猜不到是哪張的暗槓：挑一種四張都沒看過的（不挑字牌，才不會多算台）
  unseen(A) { const n = Array(34).fill(0), h = this.h, B = t => { if (t >= 0) n[t]++; }; A.forEach(B); h.disp.flat().forEach(e => B(e.t)); h.meld.flat().forEach(m => (m.k === 'chi' ? [m.t, m.t + 1, m.t + 2] : [m.t, m.t, m.t]).forEach(B)); for (const t of [4, 13, 22, 3, 12, 21, 5, 14, 23, 2, 11, 20, 6, 15, 24, 1, 10, 19, 7, 16, 25, 0, 9, 18, 8, 17, 26, 27, 28, 29, 30, 31, 32, 33]) if (!n[t]) return t; return 4; }
  // 我的手牌與需要我決定的時刻
  // why：該我決定卻還說不出是哪一手的原因（tile 看不出是哪張、hu 只能胡而看不出是哪張、meld 吃碰組數對不上、hand 手牌看不清楚）、從什麼時候開始、是不是問我要不要吃碰
  mine(S, t, w) { const h = this.h, c = this.c; this.extra(S, w); const qb = S.big.findIndex((x, i) => i && x >= 0); if (S.veil && !S.bar && S.drawn < 0 && qb > 0 && (S.cur < 0 || S.cur === qb) && h.hand && Tracker.wins(h.hand, S.big[qb])) S = { ...S, bar: true, btn: { ...S.btn, hu: true } }; /* 按鈕那一排被蓋住，但放大的那張能讓我胡 */ const nr = h.meld[0].length, B = S.btn, z0 = h.dec[h.dec.length - 1], asking = S.bar && (B.chi || B.pon || B.kong || B.hu) && (S.cur !== 0 || S.drawn < 0 && S.big.some((x, i) => i && x >= 0));
    const open = !!z0 && !z0.old && (asking ? z0.k === 'claim' && (S.cur < 0 || z0.un || S.cur === z0.from) && this.only(z0) : z0.k === 'turn' && z0.no === this.no), why = k => { this.why = !k || open || !asking && !(S.cur < 1 && S.drawn >= 0) ? null : { k, ask: asking, at: this.why && this.why.ask === asking ? this.why.at : t }; }; let nm = S.nm; // open：這一手已經有了
    // 組數對不上：剛吃碰完、還沒記進去時會有一下子。畫面上比記錄的少而且久到 1.5 秒＝那幾組看不清楚，手牌靠右排，照記錄的組數取右邊那些
    if (nm !== nr) { c.off += w; if (nm > nr || c.off < 6 && nr - nm > h.meld[0].filter(m => m.k === 'ak').length || !S.hp || S.hand.length !== 16 - 3 * nm) { c.hand = ''; return why('meld'); } const k = 3 * (nr - nm); S = { ...S, hand: S.hand.slice(k), handP: Math.min(1, ...S.hp.slice(k)), use: S.use && S.use.slice(k) }; nm = nr; } else c.off = 0; const good = S.hand.length === 16 - 3 * nm && S.hand.every(x => x >= 0) && S.handP > .6; const key = good ? S.hand.join() + '|' + S.drawn : ''; const st = good && key === c.hand; c.hand = key; if (!asking) why(st ? '' : 'hand'); if (st) { h.hand = S.hand.slice(); h.drawn = S.drawn; h.handAt = t; h.seen.add(S.hand.join()); if (!h.first) { h.first = S.hand.slice(); const o = c.prev; if (o && o.first && o.first.length === 16 && o.first.slice().sort().join() === h.first.slice().sort().join()) { this.hands.splice(this.hands.indexOf(o), 1); this.news.push({ k: 'drop', h: o }); } c.prev = null; } }
    const L = h.ev.filter(e => e.k !== 'f').pop();
    // 手牌偶爾有一兩張畫面會讀錯（例如重新對準的瞬間），所以每一種讀法都記下最近看了多久（1.5 秒減半），最久的才算。
    // 輪到我時，扣掉摸的那張應該和等牌時一樣（吃碰後是整副一樣），一樣的可信 4 倍。no：第幾次輪到我，同一次只留一個決定
    const id = H => H.slice().sort((a, b) => a - b).join(), top = o => Object.values(o).reduce((a, b) => b.w > (a ? a.w : 0) ? b : a, null), see = (o, H, x) => { for (const k in o) o[k].w *= .5 ** (w / 6); const k = id(H), q = o[k] = o[k] || { w: 0, id: k, hand: H.slice() }; q.w += x; return q; };
    const mine = h.ev.filter(e => e.p === 0 && e.k !== 'f'), own = mine.length; if (c.own !== own) { const b = top(c.wait), e = mine[own - 1]; c.base = ''; if (b && own === c.own + 1 && ['chi', 'pon', 'mk'].includes(e.k)) { const H = b.hand.slice(); for (const x of e.k === 'chi' ? [e.t, e.t + 1, e.t + 2].filter(x => x !== e.c) : Array(e.k === 'mk' ? 3 : 2).fill(e.t)) if (H.includes(x)) H.splice(H.indexOf(x), 1); c.base = id(H); } c.own = own; c.wait = {}; c.turn = {}; c.mid = 0; this.no++; }
    if (st && S.drawn < 0) { if (c.mid) { c.wait = {}; c.turn = {}; c.mid = 0; this.no++; } see(c.wait, S.hand, w); } // 剛輪過我：牌出掉了，等牌時的手牌重新看起
    // 羅盤被蓋住時（cur＝-1），摸牌的位置有牌就是輪到我。記錄裡最後一件事是我打牌：剛打完的那一下不算；滿 1 秒還有摸的牌，就是又輪到我、別家打的沒讀到
    const turn = st && S.drawn >= 0 && (S.cur === 0 || S.cur < 0 && !(asking && S.big.some((x, i) => i && x >= 0))), just = turn && !!L && L.p === 0 && L.k === 'd'; c.again = just ? c.again + w : 0; if (just && c.again < 4) return;
    if (turn) { const after = !!(L && L.p === 0 && (L.k === 'chi' || L.k === 'pon')), k = h.ev.length + ':' + key + (S.bar ? Object.keys(S.btn).filter(x => S.btn[x]).join('+') : ''), H = S.hand.concat(S.drawn);
      const q = top(c.wait), base = q ? q.id : c.base, me = see(c.turn, H, base && (base === id(S.hand) || base === id(H)) ? 4 * w : w), z = h.dec[h.dec.length - 1], same = !!z && z.k === 'turn' && z.no === this.no, old = same && c.turn[id(z.hand)]; c.mid = 1;
      if (k !== c.turnKey && (!old || old === me || me.w > old.w)) { c.turnKey = k; const D = { k: 'turn', at: h.ev.length, no: this.no, hand: H, drawn: after ? -1 : S.drawn, last: S.drawn, btn: S.bar ? { ...S.btn } : null, t }; D.left = this.leftOf(S, D); this.push(D, same); } }
    // 問我要不要吃碰：同一個問題看到兩張畫面就算（中間閃一下沒關係），用推的要 0.5 秒，按鈕被蓋住的要 1 秒；幾種讀法都有時，最近看得最久的才算
    else if (asking) { if (t - c.askT > 1.2) c.askS = t; c.askT = t; const n = h.ev.filter(e => e.k !== 'f').length, Hs = [(top(c.wait) || h).hand, h.hand, S.hand.length === 16 - 3 * nm && S.hand.every(x => x >= 0) && S.hand].filter(Boolean); if (c.askN !== n) { c.askN = n; c.ask = {}; } for (const k in c.ask) c.ask[k].w *= .5 ** (w / 6);
      if (!Hs.length) return why('hand'); let a = null, H; for (H of Hs) if (a = this.asked(S, H)) break; if (!a) return why(S.big.some((x, i) => i && x >= 0) ? 'hand' : B.chi || B.pon || B.kong ? 'tile' : 'hu'); why('');
      const [p, T, guess, alt, un] = a, k = n + ':' + p + ':' + T + ':' + Object.keys(B).filter(x => B[x]).join('+'), q = c.ask[k] = c.ask[k] || { w: 0, n: 0 }; q.w += guess || S.half ? w : 4 * w; q.n += un ? w / 2 : guess ? w : S.half ? w / 2 : 1; if (q.n < 2 || k === c.claimKey || q !== top(c.ask)) return; c.claimKey = k;
      const same = !!z0 && z0.k === 'claim' && (z0.from === p || z0.un && z0.t >= c.askS) && this.only(z0); if (same && !z0.old && z0.tile === T && (S.half || z0.btn && Object.keys(B).every(x => B[x] === z0.btn[x]))) return; // 同一個問題（可能只是那張進了牌河，或看清楚是另一張）
      const D = { k: 'claim', at: same ? z0.at : h.ev.length, hand: H.slice(), from: p, tile: T, btn: { ...B }, guess: guess ? 1 : 0, alt: alt || [], un: un ? 1 : 0, t }; D.left = this.leftOf(S, D); this.push(D, same); } }
  // 那次問我以後，除了那張牌進牌河（和補花）沒有別的事
  only(D) { return this.h.ev.slice(D.at).every(e => e.k === 'f' || e.k === 'd' && (e.p === D.from || D.un && e.p) && e.t === D.tile && !e.call); }
  // 被問的是哪一張：[誰打的, 哪張, 是不是推的, 還可能是哪幾張, 誰打的也看不出來]；要和亮的按鈕、我的手牌對得上（吃要有搭子、碰要有一對）。1 放大的那張；2 看不清楚的話，羅盤指的那家剛進牌河的那張；
  // 3 再不行就倒推：能吃能碰的手牌是亮的，找哪一張牌會剛好讓這幾張亮起來（例如亮 六、七條 → 五條或八條），能胡的就找哪一張會讓我胡。有兩種可能時取放大牌比較像的、還沒看到比較多張的。
  // 羅盤也看不到時：能吃的一定是上家打的，不然就照輪流的順序（碰和胡，是誰打的影響不大）
  asked(S, H) { const h = this.h, z = h.dec[h.dec.length - 1], q = S.big.findIndex((x, i) => i && x >= 0), B = S.btn, call = B.chi || B.pon || B.kong, un = q <= 0 && S.cur < 0 ? 1 : 0, nx = this.next(), p = q > 0 ? q : !un ? S.cur : B.chi ? 3 : nx > 0 ? nx : 3; if (p <= 0) return null;
    if (un && z && z.k === 'claim' && !z.old && z.t >= this.c.askS && this.only(z)) return [z.from, z.tile, z.guess, z.alt, z.un]; // 同一次問我，中途羅盤和放大的牌都被蓋住：還是那一張
    const pairs = t => t < 27 ? [[-2, -1], [-1, 1], [1, 2]].filter(([a, b]) => t % 9 + a >= 0 && t % 9 + b <= 8 && H.includes(t + a) && H.includes(t + b)).map(([a, b]) => [t + a, t + b]) : [], n = t => H.filter(x => x === t).length, eat = (t, P) => P === 3 && pairs(t).length > 0;
    const can = (t, P) => S.half ? B.chi && eat(t, P) || n(t) > 1 : (!B.chi || eat(t, P)) && (!B.pon || n(t) > 1) && (!B.kong || n(t) > 2), fit = (t, P) => can(t, P) && (!B.hu || Tracker.wins(H, t)), L = this.lastDisc(); if (q > 0 && can(S.big[q], p)) return [p, S.big[q], 0]; if (!un && L && L.p === p && !L.call && fit(L.t, p)) return [p, L.t, 0]; if (call ? !S.use : !B.hu) return null;
    const set = L => [...new Set(L)].sort().join(), lit = !call ? '' : set(S.use.map((u, i) => u ? S.hand[i] >= 0 ? S.hand[i] : H[i] : -1).filter(t => t >= 0)), seen = Array(34).fill(0); for (const t of H) seen[t]++; for (const e of this.h.ev) if (e.k === 'd') seen[e.t] += e.call ? 0 : 1; else if (e.k === 'chi') for (const i of [0, 1, 2]) seen[e.t + i]++; else if (e.k !== 'f' && e.t >= 0) seen[e.t] += { pon: 3, addk: 1 }[e.k] || 4; const C = [];
    for (const P of un && S.half ? [3, nx > 0 && nx < 3 ? nx : 2] : [p]) for (let t = 0; t < 34; t++) if (fit(t, P) && !C.some(c => c[1] === t) && set([...(B.chi && eat(t, P) ? pairs(t).flat() : []), ...((B.pon || B.kong) && n(t) > 1 ? [t] : [])]) === lit) C.push([(S.bigQ && !un ? S.bigQ[P][t] + 1e-7 : 1) * (Math.max(0, 4 - seen[t]) + .2) * (un && L && L.p && !L.call && L.t === t ? 3 : 1), t, P]);
    C.sort((a, b) => b[0] - a[0]); if (!C.length) return null; const [, T, F] = C[0]; return [un && !B.chi && L && L.p && !L.call && L.t === T ? L.p : F, T, 1, C.slice(1).map(x => x[1]), un]; }
  // 手牌（3 的倍數多 1 張）加上 t 能不能胡：一對加上全部是順子或刻子
  static wins(H, t) { const c = Array(34).fill(0); for (const x of H) if (x >= 0) c[x]++; if (++c[t] > 4) return false; const sets = i => { while (i < 34 && !c[i]) i++; if (i > 33) return true; if (c[i] > 2) { c[i] -= 3; const r = sets(i); c[i] += 3; if (r) return true; } if (i > 26 || i % 9 > 6 || !c[i + 1] || !c[i + 2]) return false; for (const j of [0, 1, 2]) c[i + j]--; const r = sets(i); for (const j of [0, 1, 2]) c[i + j]++; return r; }; for (let i = 0; i < 34; i++) if (c[i] > 1) { c[i] -= 2; const r = sets(0); c[i] += 2; if (r) return true; } return false; }
  push(D, same) { const a = this.h.dec, z = a[a.length - 1]; const n = this.h.ev.filter((e, i) => i < D.at && e.k !== 'f').length; D.n = n; if (z && z.k === D.k && (same || (D.k === 'turn' ? z.hand.join() === D.hand.join() : z.n === n && z.tile === D.tile))) { D.t = z.t; a[a.length - 1] = D; } else a.push(D); this.news.push({ k: 'dec', d: D }); }
  // 依規則推算應該剩幾張（用來檢查牌譜有沒有漏）。起手 64 張可摸；補花 1 張；槓多保留 1 張、再補 1 張
  static expLeft(h, upto, drew) { let n = 64, prev = null; for (let i = 0; i < upto; i++) { const e = h.ev[i]; if (e.k === 'f') { n--; continue; } const cont = prev && prev.p === e.p && prev.k !== 'd'; if (e.k === 'd') { if (!cont) n--; } else if (e.k === 'ak' || e.k === 'addk') n -= cont ? 2 : 3; else if (e.k === 'mk') n -= 2; prev = e; } if (drew) n--; return n; }
  // 某個決定當下應該剩幾張
  static expDec(h, D) { if (D.k === 'turn') { const L = h.ev.slice(0, D.at).filter(e => e.k !== 'f').pop(); return Tracker.expLeft(h, D.at, !(L && L.p === 0 && L.k !== 'd')); } const L = h.ev.slice(0, D.at).filter(e => e.k !== 'f').pop(), seen = L && L.k === 'd' && L.p === D.from && L.t === D.tile; const cont = L && L.p === D.from && L.k !== 'd'; return Tracker.expLeft(h, D.at, !seen && !cont); }
}
// 分享來的畫面是哪一種。replay＝true（使用者按「看回顧」）：一律當回顧，因為回顧的畫面可能和正在打的一模一樣，從畫面分不出來；
// 只有看到配桌畫面（等人入桌，回顧不會有）才改當正在打的牌桌（table），使用者說「這是回顧」就改回來。
// replay＝false（按「正在打」），每一盤各自判斷：
//   live   正在打的牌桌：左上角有「代打」鈕，或有會動的倒數圈（看過一次，這一盤就一直算）
//   replay 牌局回顧：這一盤從頭到現在兩樣都沒看過（被別的視窗蓋住、看不到有沒有的時候不算）
//   pause  播放中的影片停在我要決定的時候：我的倒數圈停住不動（真的牌桌每 0.25 秒就少一截），而且久到就算是真的牌桌、只是畫面卡住，那一手的 6 秒也一定跑完了
//   hold   我的倒數圈停住 1.5 秒以上、還沒久到 pause（left：還要幾秒）；other 影片停在別家
//   wait   還看不出來
// h.live：true 正在打的、false 牌局回顧、undefined 還不知道
class Source {
  constructor(replay) { this.replay = !!replay; this.table = false; this.q = 0; this.h = null; this.t = 0; this.state = 'wait'; this.left = 0; }
  feed(S, h, t) { const dt = Math.max(0, Math.min(.5, t - this.t)); this.t = t; if (S.queue) { if (++this.q === 2) this.table = true; } else if (S.ok) this.q = 0; if (h !== this.h) { this.h = h; this.sign = this.bare = this.free = this.turns = this.still = 0; this.cur = this.at = -1; this.arc = this.top = 0; } if (!S.ok || !h || h.ended) { this.still = 0; return this.state = 'wait'; }
    if (this.replay && !this.table) { h.live = false; return this.state = 'replay'; }
    const p = S.ring.findIndex(a => a > 0), a = p < 0 ? 0 : S.ring[p], seen = S.hand.length > 0 && S.hand.every(x => x >= 0); // 手牌讀得到＝發完牌了，畫面也沒被蓋住
    if (p >= 0 && p === this.at && Math.abs(a - this.arc) < .025) this.still += dt; else { this.still = 0; this.top = p === this.at && a < this.arc ? this.top : a; this.at = p; this.arc = a; }
    const run = p >= 0 && this.top - a >= .06; // 倒數圈真的在走，不是畫面上固定的圖案
    if (S.auto || run) { this.sign++; this.bare = this.free = this.turns = 0; } else if (seen) { const vis = !S.hide && !(S.cov > .015); if (S.bare) this.bare += dt; if (vis) this.free += dt; if (S.cur >= 0 && S.cur !== this.cur) { if (this.cur >= 0 && vis) this.turns++; this.cur = S.cur; } }
    if (this.table || this.sign > 1) h.live = true; else if (this.bare >= 2 || (this.free >= 10 && this.turns > 3)) h.live = false;
    this.left = Math.max(3, a * 6 + .5) - this.still; return this.state = h.live === false ? 'replay' : p === 0 && this.left <= 0 ? 'pause' : p === 0 && this.still >= 1.5 ? 'hold' : p > 0 && this.still >= 3 ? 'other' : h.live ? 'live' : 'wait'; }
}
if (typeof module !== 'undefined') module.exports = { Tracker, Source };
