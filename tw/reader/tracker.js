// 把一張張讀到的牌局狀態，串成完整牌譜（誰打了什麼、誰吃碰、我每次要決定時的手牌）
// 座位：0 我、1 下家、2 對家、3 上家
class Tracker {
  constructor(o = {}) { this.o = o; this.hands = []; this.h = null; this.gone = 0; this.now = 0; this.nBack = 0; this.mAt = this.up = -1; this.no = 0; }
  static blank(S) { return { wind: -1, windV: [0, 0, 0, 0], round: 0, roundV: [0, 0, 0, 0], dealer: -1, dealerV: [0, 0, 0, 0], streak: 0, streakV: 0, streakN: Array(10).fill(0), ev: [], disp: [[], [], [], []], meld: [[], [], [], []], fl: [0, 0, 0, 0], ting: [0, 0, 0, 0], left: -1, dec: [], partial: false, t0: 0, t1: 0, ended: false, hand: null, drawn: -1, first: null, seen: new Set() }; }
  static tmp() { return { grow: [null, null, null, null], fix: [{}, {}, {}, {}], meld: [null, null, null, null], meldN: [0, 0, 0, 0], mfix: [{}, {}, {}, {}], fl: ['', '', '', ''], ting: [0, 0, 0, 0], tingAt: [0, 0, 0, 0], hand: '', big: null, left: -1, leftN: 0, turnKey: '', claimKey: '', kong: [{}, {}, {}, {}], prev: null, own: -1, wait: {}, turn: {}, base: '', mid: 0 }; }
  start(S, t) { this.h = Tracker.blank(); this.h.t0 = t; this.nNew = 0; this.c = Tracker.tmp(); const n = S.riv.reduce((a, r) => a + r.length, 0) + S.meld.reduce((a, r) => a + r.length, 0); this.h.partial = n > 1; this.hands.push(this.h); this.sub = this.h.partial ? 3 : 0; }
  // 新的一盤：牌河都空、剩很多張，而目前這盤已經打過好幾張
  isNew(S, w) { const h = this.h, n = S.riv.reduce((a, r) => a + r.length, 0), m = S.meld.reduce((a, r) => a + r.length, 0), d = h.ev.filter(e => e.k === 'd').length; const ok = S.left >= 45 && n <= 2 && !m && d > n && S.left > h.left && !h.seen.has(S.hand.join()); this.nNew = ok ? (this.nNew || 0) + w : 0; return this.nNew >= 4; }
  // 畫面接不上牌譜：倒帶、拖時間軸、跳到另一盤的中間（真的牌桌不會發生）。滿 1 秒 → 退回到和畫面一樣的那一刻；一直找不到，3 秒後從畫面重新記一盤。回傳 true：這張先不要記
  lost(S, w, t) { const h = this.h, n = S.riv.reduce((a, r) => a + r.length, 0); let odd = 0; S.riv.forEach((r, p) => r.forEach((x, i) => { const y = h.disp[p][i]; if (y && x.t >= 0 && x.p > .5 && x.t !== y.t) odd++; }));
    const back = h.left >= 0 && S.left > h.left && (S.left < 45 || n > 2 || h.seen.has(S.hand.join())) || S.meld.some((m, p) => m.length < h.meld[p].length) && S.riv.some((r, p) => r.length > h.disp[p].length) && this.match(S) >= 0, // 後半：吃碰變少、被叫走的牌又回到牌河（只倒回一點點，剩餘張數沒變）
      far = h.ended && n > 0 && S.left >= 0 && S.hand.length === 16 - 3 * S.nm && S.hand.every(x => x >= 0) && !this.resume(S); // 一盤剛開始的樣子交給 isNew
    if (S.left < 0 && odd < 3) return this.nBack > 0;
    // 剩餘張數變多，可是吃碰沒有變少、牌河也只少了剛被叫走的牌：不是倒帶，是之前把剩幾張讀得太小（例如聽牌特效蓋住一半，34 讀成 31）。第一張先當沒讀到，連續兩張一樣就改回來
    const more = S.meld.reduce((a, m, p) => a + m.length - h.meld[p].length, 0);
    if (h.left >= 0 && S.left > h.left && !h.ended && odd < 3 && S.meld.every((m, p) => m.length >= h.meld[p].length) && S.riv.reduce((a, r, p) => a + Math.max(0, h.disp[p].length - r.length), 0) <= more) { this.nBack = 0; this.mAt = -1; if (this.up === S.left) { h.left = S.left; this.up = -1; } else { this.up = S.left; S.left = -1; } return false; } this.up = -1;
    if (!back && odd < 3 && !far) { this.nBack = 0; this.mAt = -1; return false; } this.nBack += w; const m = this.match(S); if (m >= 0) this.mAt = m; if (this.nBack < 4) return true;
    const at = this.mAt; if (at >= 0) { this.nBack = 0; this.mAt = -1; h.left = S.left; if (at < h.ev.length || h.ended) this.back(at); return false; }
    if (this.nBack < 12) return true; this.nBack = 0; if (!h.ended) { h.ended = true; h.t1 = t; } this.start(S, t); return false; }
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
  disc(p, t, hidden) { const e = this.add({ k: 'd', p, t, call: 0 }); if (!hidden) this.h.disp[p].push(e); return e; }
  // 有人叫牌：找到（或補上）被叫的那張
  call(p, m) { const h = this.h, t = m.k === 'chi' ? m.c : m.t; let from = -1, L = this.lastDisc();
    if (m.k === 'ak') { this.add({ k: 'ak', p, t: m.t }); return; }
    if (L && !L.call && L.p !== p && L.t === t && (m.k !== 'chi' || L.p === ((p + 3) & 3))) { from = L.p; const D = h.disp[from], i = D.lastIndexOf(L); if (i >= 0) D.splice(i, 1); }
    else { from = m.k === 'chi' ? (p + 3) & 3 : this.c.big && this.c.big.t === t && this.c.big.p !== p ? this.c.big.p : this.next() >= 0 && this.next() !== p ? this.next() : (p + 3) & 3; L = this.disc(from, t, true); }
    L.call = 1; this.add({ k: m.k, p, t: m.t, c: t, from }); }
  // 下一個該行動的人
  next() { const h = this.h; let L = null; for (let i = h.ev.length - 1; i >= 0; i--) if (h.ev[i].k !== 'f') { L = h.ev[i]; break; } return !L ? h.dealer : L.k === 'd' && !L.call ? (L.p + 1) & 3 : L.k === 'd' ? -1 : L.p; }
  // 這組吃碰和目前的牌譜接得上嗎（被叫的牌看過，或輪到的人剛打、只是沒拍到）
  fits(p, m) { const L = this.lastDisc(), h = this.h, t = m.k === 'chi' ? m.c : m.t; if (m.k === 'ak') return this.next() === p && h.left >= 0 && Tracker.expLeft(h, h.ev.length, 1) - h.left >= 2; if (L && !L.call && L.p !== p && L.t === t && (m.k !== 'chi' || L.p === ((p + 3) & 3))) return true; const f = this.next(); if (f === p || f < 0) return false; if (m.k === 'chi' && f !== ((p + 3) & 3)) return false; if (f === 0 && h.hand && h.hand.concat(h.drawn).indexOf(t) < 0) return false; return true; }
  feed(S, t) {
    this.news = []; const w = Math.max(.2, Math.min(1, (t - this.now) / .25)); this.now = t; // w：這張畫面算多久（0.25 秒＝1），讀得快慢都用同樣長的時間當門檻
    if (!S.ok) { this.gone += w; if (this.h && !this.h.ended && this.gone >= 5) { this.h.ended = this.h.gone = true; this.h.t1 = t; this.news.push({ k: 'end' }); } return this.news; }
    if (S.left >= 0 && Math.abs(64 - S.riv.reduce((a, r) => a + r.length, 0) - S.fl.reduce((a, r) => a + r.length, 0) - 3 * S.meld.reduce((a, r) => a + r.filter(m => m.k === 'mk' || m.k === 'ak').length, 0) - S.left) > 10) S.left = -1; // 和桌上的牌差太多：發牌動畫，或被字蓋到而讀錯
    if (!this.h) this.start(S, t); else if (this.isNew(S, w)) { const o = this.h; if (!o.ended) { o.ended = true; o.t1 = t; } this.start(S, t); if (!o.gone) this.c.prev = o; }
    if (this.lost(S, w, t)) return this.news;
    const h = this.h, c = this.c; if (h.ended) { if (!this.resume(S)) return this.news; h.ended = h.gone = false; } this.gone = 0;
    // 風、莊、連莊：投票
    const vote = (V, i, k) => { if (i < 0) return h[k]; V[i]++; let b = 0; for (let j = 1; j < 4; j++) if (V[j] > V[b]) b = j; return b; }; h.wind = vote(h.windV, S.wind, 'wind'); h.round = vote(h.roundV, S.round, 'round'); h.dealer = vote(h.dealerV, S.dealer, 'dealer'); if (S.dealer >= 0 && S.dealer === h.dealer) { h.streakV += S.streak ? w : -w; h.streakV = Math.max(-20, Math.min(20, h.streakV)); if (S.streak) h.streakN[S.streak]++; if (!h.streakSet) h.streak = h.streakV > 0 ? h.streakN.indexOf(Math.max(...h.streakN)) : 0; }
    if (S.left >= 0) { c.leftN = S.left === c.left ? c.leftN + w : 0; c.left = S.left; if (c.leftN > 0 && (h.left < 0 || S.left <= h.left && (h.left - S.left <= 4 || c.leftN >= 4))) h.left = S.left; }
    const nb = S.big.filter(x => x >= 0).length; if (nb === 1) { const p = S.big.findIndex(x => x >= 0); c.big = { p, t: S.big[p], at: t }; }
    // 花
    for (let p = 0; p < 4; p++) { const k = S.fl[p].join(); if (k && k === c.fl[p]) for (const f of S.fl[p]) if (!(h.fl[p] >> f & 1) && !h.fl.some(x => x >> f & 1)) { h.fl[p] |= 1 << f; this.add({ k: 'f', p, t: f }); } c.fl[p] = k; }
    // 新的吃碰、新打出的牌：先收集，再照輪流的順序放進牌譜
    const NM = [], ND = [];
    for (let p = 0; p < 4; p++) { const M = S.meld[p], n = h.meld[p].length; const sig = m => m.k + m.t + (m.k === 'chi' ? 'c' + m.c : ''); let ok = true; for (let i = 0; i < n && i < M.length; i++) if (M[i].k !== '?' && sig(M[i]) !== sig(h.meld[p][i]) && !(M[i].t === h.meld[p][i].t && M[i].k !== 'chi' && h.meld[p][i].k !== 'chi')) { ok = false; const f = c.mfix[p], s = sig(M[i]); if (f.i === i && f.s === s) { if ((f.n += w) >= 6 && M[i].p > .8) this.fixMeld(p, i, M[i]); } else c.mfix[p] = { i, s, n: w }; }
      if (ok && M.length > n && M[n].k !== '?') { const m = M[n], s = sig(m); const go = c.meld[p] === s; c.meldN[p] = go ? c.meldN[p] + w : 1; c.meld[p] = s; if (go && (this.fits(p, m) || c.meldN[p] >= 14) && (m.k === 'ak' || m.p > .6) && (m.k !== 'mk' || c.meldN[p] >= 4)) NM.push({ p, m }); } else c.meld[p] = null; // 碰的動畫途中偶爾有一兩張像明槓，所以明槓要連續看到約 0.75 秒才記
      for (let i = 0; i < n && i < M.length; i++) { const o = h.meld[p][i], K = c.kong[p]; if (M[i].k === 'mk' && o.k === 'pon' && M[i].t === o.t) { if ((K[i] = (K[i] || 0) + w) >= 3) { o.k = 'mk'; const e = this.add({ k: 'addk', p, t: o.t }), E = h.ev; let j = E.length - 2; while (j >= 0 && !(E[j].k === 'd' && E[j].p === p) && t - E[j].at < 3) j--; if (j >= 0 && E[j].k === 'd' && E[j].p === p && !E[j].call && t - E[j].at < 3) { E.pop(); E.splice(j, 0, e); for (const D of h.dec) if (D.at > j) D.at++; } } } else if (M[i].k === 'pon' && o.k === 'mk' && M[i].t === o.t && M[i].p > .8) { if ((K[i] = Math.min(0, K[i] || 0) - w) <= -8) { K[i] = 0; this.unkong(p, i); } } else if (K[i]) K[i] = 0; } }
    for (let p = 0; p < 4; p++) { const r = S.riv[p].map(x => x.p > .5 ? x.t : -1), D = h.disp[p]; let mis = 0;
      for (let i = 0; i < Math.min(r.length, D.length); i++) if (r[i] >= 0 && r[i] !== D[i].t) { mis++; const f = c.fix[p], k = i + ':' + r[i]; f[k] = (f[k] || 0) + w; if (f[k] >= 6) { D[i].t = r[i]; D[i].fixed = 1; c.fix[p] = {}; this.news.push({ k: 'fix' }); mis--; } }
      // 他新的吃碰還沒記進去（從牌局中間開始看時）：那之後打的牌等一下再記，先後才不會反
      if (!mis && r.length > D.length) { const nw = r.slice(D.length), s = nw.join(); if (c.grow[p] === s && nw.every(x => x >= 0) && !(c.meld[p] && c.meldN[p] > 1 && !NM.some(x => x.p === p))) nw.forEach(x => ND.push({ p, t: x })); c.grow[p] = s; } else c.grow[p] = null; }
    for (let guard = 0; guard < 40 && (NM.length || ND.length); guard++) { const L = this.h.ev.filter(e => e.k !== 'f').pop(), Ld = this.lastDisc(); let i = NM.findIndex(x => Ld && !Ld.call && Ld.p !== x.p && Ld.t === (x.m.k === 'chi' ? x.m.c : x.m.t) && (x.m.k !== 'chi' || Ld.p === ((x.p + 3) & 3))); let j = -1; const nxt = !L ? h.dealer : Ld && !Ld.call ? (Ld.p + 1) & 3 : L.p;
      if (i < 0) { j = ND.findIndex(x => x.p === nxt); if (j < 0 && NM.length) i = 0; if (j < 0 && i < 0) { let b = 9; ND.forEach((x, k) => { const q = (x.p - nxt) & 3; if (q < b) { b = q; j = k; } }); } }
      if (i >= 0) { const { p, m } = NM.splice(i, 1)[0]; h.meld[p].push({ ...m }); this.call(p, m); c.meld[p] = null; } else { const { p, t } = ND.splice(j, 1)[0]; this.disc(p, t); c.grow[p] = null; } }
    // 聽牌標記：連續看到才算
    for (let p = 0; p < 4; p++) { const y = S.ting[p] > .72; if (y && !c.ting[p]) c.tingAt[p] = t; c.ting[p] = y ? c.ting[p] + w : Math.max(0, c.ting[p] - w); if (h.ting[p] || c.ting[p] < 3) continue;
      // 標記比那張牌進牌河早約 0.3 秒：要算在標記出現之後的那張；等太久還沒有才算最後一張
      let e = null; for (let i = h.ev.length - 1; i >= 0 && !e; i--) if (h.ev[i].k === 'd' && h.ev[i].p === p) e = h.ev[i]; if (e && e.at < c.tingAt[p] - .1 && t - c.tingAt[p] < 2) continue; h.ting[p] = 1; if (e) e.ting = 1; this.news.push({ k: 'ting', p }); }
    this.mine(S, t, w); return this.news; }
  // p 的第 i 組吃碰槓是牌譜裡的哪一件事
  evOf(p, i) { return this.h.ev.filter(e => e.p === p && ['chi', 'pon', 'mk', 'ak'].includes(e.k))[i]; }
  fixMeld(p, i, m) { Object.assign(this.h.meld[p][i], m); const e = this.evOf(p, i); if (e) { e.k = m.k; e.t = m.t; if (m.k === 'chi') e.c = m.c; } this.c.mfix[p] = {}; this.news.push({ k: 'fix' }); }
  unkong(p, i) { const h = this.h, o = h.meld[p][i], e = this.evOf(p, i); o.k = 'pon'; if (e && e.k === 'mk') e.k = 'pon'; else { const j = h.ev.findIndex(x => x.k === 'addk' && x.p === p && x.t === o.t); if (j >= 0) { h.ev.splice(j, 1); for (const D of h.dec) if (D.at > j) D.at--; } } this.news.push({ k: 'fix' }); }
  resume(S) { const h = this.h; if (h.left >= 0 && S.left >= 0 && S.left > h.left) return false; let ok = 0; for (let p = 0; p < 4; p++) { const r = S.riv[p]; if (r.length + 2 < h.disp[p].length) return false; for (let i = 0; i < Math.min(r.length, h.disp[p].length); i++) if (r[i].t >= 0) { if (r[i].t !== h.disp[p][i].t) return false; ok++; } } return ok >= 1 || h.ev.length < 6; }
  // 我的手牌與需要我決定的時刻
  mine(S, t, w) { const h = this.h, c = this.c, nm = S.nm; if (nm !== h.meld[0].length) { c.hand = ''; return; } const good = S.hand.length === 16 - 3 * nm && S.hand.every(x => x >= 0) && S.handP > .6; const key = good ? S.hand.join() + '|' + S.drawn : ''; const st = good && key === c.hand; c.hand = key; if (st) { h.hand = S.hand.slice(); h.drawn = S.drawn; h.handAt = t; h.seen.add(S.hand.join()); if (!h.first) { h.first = S.hand.slice(); const o = c.prev; if (o && o.first && o.first.length === 16 && o.first.slice().sort().join() === h.first.slice().sort().join()) { this.hands.splice(this.hands.indexOf(o), 1); this.news.push({ k: 'drop', h: o }); } c.prev = null; } }
    const L = h.ev.filter(e => e.k !== 'f').pop();
    // 手牌偶爾有一兩張畫面會讀錯（例如重新對準的瞬間），所以每一種讀法都記下最近看了多久（1.5 秒減半），最久的才算。
    // 輪到我時，扣掉摸的那張應該和等牌時一樣（吃碰後是整副一樣），一樣的可信 4 倍。no：第幾次輪到我，同一次只留一個決定
    const id = H => H.slice().sort((a, b) => a - b).join(), top = o => Object.values(o).reduce((a, b) => b.w > (a ? a.w : 0) ? b : a, null), see = (o, H, x) => { for (const k in o) o[k].w *= .5 ** (w / 6); const k = id(H), q = o[k] = o[k] || { w: 0, id: k, hand: H.slice() }; q.w += x; return q; };
    const mine = h.ev.filter(e => e.p === 0 && e.k !== 'f'), own = mine.length; if (c.own !== own) { const b = top(c.wait), e = mine[own - 1]; c.base = ''; if (b && own === c.own + 1 && ['chi', 'pon', 'mk'].includes(e.k)) { const H = b.hand.slice(); for (const x of e.k === 'chi' ? [e.t, e.t + 1, e.t + 2].filter(x => x !== e.c) : Array(e.k === 'mk' ? 3 : 2).fill(e.t)) if (H.includes(x)) H.splice(H.indexOf(x), 1); c.base = id(H); } c.own = own; c.wait = {}; c.turn = {}; c.mid = 0; this.no++; }
    if (st && S.drawn < 0) { if (c.mid) { c.wait = {}; c.turn = {}; c.mid = 0; this.no++; } see(c.wait, S.hand, w); } // 剛輪過我：牌出掉了，等牌時的手牌重新看起
    if (st && S.drawn >= 0 && S.cur === 0 && (!L || L.p !== 0 || L.k !== 'd')) { const after = !!(L && L.p === 0 && (L.k === 'chi' || L.k === 'pon')), k = h.ev.length + ':' + key + (S.bar ? Object.keys(S.btn).filter(x => S.btn[x]).join('+') : ''), H = S.hand.concat(S.drawn);
      const q = top(c.wait), base = q ? q.id : c.base, me = see(c.turn, H, base && (base === id(S.hand) || base === id(H)) ? 4 * w : w), z = h.dec[h.dec.length - 1], same = !!z && z.k === 'turn' && z.no === this.no, old = same && c.turn[id(z.hand)]; c.mid = 1;
      if (k !== c.turnKey && (!old || old === me || me.w > old.w)) { c.turnKey = k; const D = { k: 'turn', at: h.ev.length, no: this.no, hand: H, drawn: after ? -1 : S.drawn, last: S.drawn, left: S.left >= 0 ? S.left : h.left, btn: S.bar ? { ...S.btn } : null, t }; if (S.left < 0) { const x = Tracker.expDec(h, D); if (x <= h.left && h.left - x <= 3) D.left = x; } this.push(D, same); } }
    else if (S.bar && S.drawn < 0 && S.nbtn && h.hand) { const p = S.big.findIndex((x, i) => i && x >= 0); if (p > 0) { const T = S.big[p], k = h.ev.filter(e => e.k !== 'f').length + ':' + p + ':' + T + ':' + Object.keys(S.btn).filter(x => S.btn[x]).join('+'); if (k === c.claimPre && k !== c.claimKey) { c.claimKey = k; const D = { k: 'claim', at: h.ev.length, hand: (top(c.wait) || h).hand.slice(), from: p, tile: T, left: S.left >= 0 ? S.left : h.left, btn: { ...S.btn }, t }; this.push(D); } c.claimPre = k; } } }
  push(D, same) { const a = this.h.dec, z = a[a.length - 1]; const n = this.h.ev.filter((e, i) => i < D.at && e.k !== 'f').length; D.n = n; if (z && z.k === D.k && (D.k === 'turn' ? same || z.hand.join() === D.hand.join() : z.n === n && z.tile === D.tile)) { D.t = z.t; a[a.length - 1] = D; } else a.push(D); this.news.push({ k: 'dec', d: D }); }
  // 依規則推算應該剩幾張（用來檢查牌譜有沒有漏）。起手 64 張可摸；補花 1 張；槓多保留 1 張、再補 1 張
  static expLeft(h, upto, drew) { let n = 64, prev = null; for (let i = 0; i < upto; i++) { const e = h.ev[i]; if (e.k === 'f') { n--; continue; } const cont = prev && prev.p === e.p && prev.k !== 'd'; if (e.k === 'd') { if (!cont) n--; } else if (e.k === 'ak' || e.k === 'addk') n -= cont ? 2 : 3; else if (e.k === 'mk') n -= 2; prev = e; } if (drew) n--; return n; }
  // 某個決定當下應該剩幾張
  static expDec(h, D) { if (D.k === 'turn') { const L = h.ev.slice(0, D.at).filter(e => e.k !== 'f').pop(); return Tracker.expLeft(h, D.at, !(L && L.p === 0 && L.k !== 'd')); } const L = h.ev.slice(0, D.at).filter(e => e.k !== 'f').pop(), seen = L && L.k === 'd' && L.p === D.from && L.t === D.tile; const cont = L && L.p === D.from && L.k !== 'd'; return Tracker.expLeft(h, D.at, !seen && !cont); }
}
// 分享來的畫面是哪一種。replay＝true（使用者按「看回顧」）：一律當回顧，因為回顧的畫面可能和正在打的一模一樣，從畫面分不出來；
// 只有看到配桌畫面（等人入桌，回顧不會有）才改當正在打的牌桌（table），使用者說「這是回顧」就改回來。
// replay＝false（按「正在打」），每一盤各自判斷：
//   live   正在打的牌桌：左上角有「代打」鈕，或有會動的倒數圈（看過一次，這一盤就一直算）
//   replay 牌局回顧：這一盤從頭到現在兩樣都沒看過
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
    if (S.auto || run) { this.sign++; this.bare = this.free = this.turns = 0; } else if (seen) { this.free += dt; if (S.bare) this.bare += dt; if (S.cur >= 0 && S.cur !== this.cur) { if (this.cur >= 0) this.turns++; this.cur = S.cur; } }
    if (this.table || this.sign > 1) h.live = true; else if (this.bare >= 2 || (this.free >= 10 && this.turns > 3)) h.live = false;
    this.left = Math.max(3, a * 6 + .5) - this.still; return this.state = h.live === false ? 'replay' : p === 0 && this.left <= 0 ? 'pause' : p === 0 && this.still >= 1.5 ? 'hold' : p > 0 && this.still >= 3 ? 'other' : h.live ? 'live' : 'wait'; }
}
if (typeof module !== 'undefined') module.exports = { Tracker, Source };
