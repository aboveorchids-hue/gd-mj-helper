// 把一張張讀到的牌局狀態，串成完整牌譜（誰打了什麼、誰吃碰、我每次要決定時的手牌）
// 座位：0 我、1 下家、2 對家、3 上家
class Tracker {
  constructor(o = {}) { this.o = o; this.hands = []; this.h = null; this.gone = 0; this.now = 0; }
  static blank(S) { return { wind: -1, windV: [0, 0, 0, 0], round: 0, roundV: [0, 0, 0, 0], dealer: -1, dealerV: [0, 0, 0, 0], streak: 0, streakV: 0, streakN: Array(10).fill(0), ev: [], disp: [[], [], [], []], meld: [[], [], [], []], fl: [0, 0, 0, 0], ting: [0, 0, 0, 0], left: -1, dec: [], partial: false, t0: 0, t1: 0, ended: false, hand: null, drawn: -1, first: null }; }
  start(S, t) { this.h = Tracker.blank(); this.h.t0 = t; this.nNew = 0; this.c = { grow: [null, null, null, null], fix: [{}, {}, {}, {}], meld: [null, null, null, null], meldN: [0, 0, 0, 0], mfix: [{}, {}, {}, {}], fl: ['', '', '', ''], ting: [0, 0, 0, 0], tingAt: [0, 0, 0, 0], hand: '', big: null, left: -1, turnKey: '', claimKey: '', kong: [{}, {}, {}, {}] }; const n = S.riv.reduce((a, r) => a + r.length, 0) + S.meld.reduce((a, r) => a + r.length, 0); this.h.partial = n > 1; this.hands.push(this.h); this.sub = this.h.partial ? 3 : 0; }
  // 新的一盤：牌河都空、剩很多張，而目前這盤已經打過好幾張
  isNew(S, w) { const h = this.h, n = S.riv.reduce((a, r) => a + r.length, 0), m = S.meld.reduce((a, r) => a + r.length, 0), d = h.ev.filter(e => e.k === 'd').length; const ok = S.left >= 45 && n <= 2 && !m && d > n && S.left > h.left; this.nNew = ok ? (this.nNew || 0) + w : 0; return this.nNew >= 4; }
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
    if (!S.ok) { this.gone += w; if (this.h && !this.h.ended && this.gone >= 5) { this.h.ended = true; this.h.t1 = t; this.news.push({ k: 'end' }); } return this.news; }
    if (!this.h) this.start(S, t); else if (this.isNew(S, w)) { if (!this.h.ended) { this.h.ended = true; this.h.t1 = t; } this.start(S, t); }
    const h = this.h, c = this.c; if (h.ended) { if (!this.resume(S)) return this.news; h.ended = false; } this.gone = 0;
    // 風、莊、連莊：投票
    const vote = (V, i, k) => { if (i < 0) return h[k]; V[i]++; let b = 0; for (let j = 1; j < 4; j++) if (V[j] > V[b]) b = j; return b; }; h.wind = vote(h.windV, S.wind, 'wind'); h.round = vote(h.roundV, S.round, 'round'); h.dealer = vote(h.dealerV, S.dealer, 'dealer'); if (S.dealer >= 0 && S.dealer === h.dealer) { h.streakV += S.streak ? w : -w; h.streakV = Math.max(-20, Math.min(20, h.streakV)); if (S.streak) h.streakN[S.streak]++; if (!h.streakSet) h.streak = h.streakV > 0 ? h.streakN.indexOf(Math.max(...h.streakN)) : 0; }
    if (S.left >= 0) { if (S.left === c.left && (h.left < 0 || S.left <= h.left)) h.left = S.left; c.left = S.left; }
    const nb = S.big.filter(x => x >= 0).length; if (nb === 1) { const p = S.big.findIndex(x => x >= 0); c.big = { p, t: S.big[p], at: t }; }
    // 花
    for (let p = 0; p < 4; p++) { const k = S.fl[p].join(); if (k && k === c.fl[p]) for (const f of S.fl[p]) if (!(h.fl[p] >> f & 1) && !h.fl.some(x => x >> f & 1)) { h.fl[p] |= 1 << f; this.add({ k: 'f', p, t: f }); } c.fl[p] = k; }
    // 新的吃碰、新打出的牌：先收集，再照輪流的順序放進牌譜
    const NM = [], ND = [];
    for (let p = 0; p < 4; p++) { const M = S.meld[p], n = h.meld[p].length; const sig = m => m.k + m.t + (m.k === 'chi' ? 'c' + m.c : ''); let ok = true; for (let i = 0; i < n && i < M.length; i++) if (M[i].k !== '?' && sig(M[i]) !== sig(h.meld[p][i]) && !(M[i].t === h.meld[p][i].t && M[i].k !== 'chi' && h.meld[p][i].k !== 'chi')) { ok = false; const f = c.mfix[p], s = sig(M[i]); if (f.i === i && f.s === s) { if ((f.n += w) >= 6 && M[i].p > .8) this.fixMeld(p, i, M[i]); } else c.mfix[p] = { i, s, n: w }; }
      if (ok && M.length > n && M[n].k !== '?') { const m = M[n], s = sig(m); const go = c.meld[p] === s; c.meldN[p] = go ? c.meldN[p] + w : 1; c.meld[p] = s; if (go && (this.fits(p, m) || c.meldN[p] >= 14) && (m.k === 'ak' || m.p > .6)) NM.push({ p, m }); } else c.meld[p] = null;
      for (let i = 0; i < n && i < M.length; i++) { const o = h.meld[p][i], K = c.kong[p]; if (M[i].k === 'mk' && o.k === 'pon' && M[i].t === o.t) { if ((K[i] = (K[i] || 0) + w) >= 3) { o.k = 'mk'; const e = this.add({ k: 'addk', p, t: o.t }), E = h.ev; let j = E.length - 2; while (j >= 0 && E[j].k === 'f') j--; if (j >= 0 && E[j].k === 'd' && E[j].p === p && !E[j].call && t - E[j].at < 3) { E.pop(); E.splice(j, 0, e); for (const D of h.dec) if (D.at > j) D.at++; } } } else if (K[i]) K[i] = 0; } }
    for (let p = 0; p < 4; p++) { const r = S.riv[p].map(x => x.p > .5 ? x.t : -1), D = h.disp[p]; let mis = 0;
      for (let i = 0; i < Math.min(r.length, D.length); i++) if (r[i] >= 0 && r[i] !== D[i].t) { mis++; const f = c.fix[p], k = i + ':' + r[i]; f[k] = (f[k] || 0) + w; if (f[k] >= 6) { D[i].t = r[i]; D[i].fixed = 1; c.fix[p] = {}; this.news.push({ k: 'fix' }); mis--; } }
      if (!mis && r.length > D.length) { const nw = r.slice(D.length), s = nw.join(); if (c.grow[p] === s && nw.every(x => x >= 0)) nw.forEach(x => ND.push({ p, t: x })); c.grow[p] = s; } else c.grow[p] = null; }
    for (let guard = 0; guard < 40 && (NM.length || ND.length); guard++) { const L = this.h.ev.length ? this.h.ev[this.h.ev.length - 1] : null, Ld = this.lastDisc(); let i = NM.findIndex(x => Ld && !Ld.call && Ld.p !== x.p && Ld.t === (x.m.k === 'chi' ? x.m.c : x.m.t) && (x.m.k !== 'chi' || Ld.p === ((x.p + 3) & 3))); let j = -1; const nxt = !L ? h.dealer : Ld && !Ld.call ? (Ld.p + 1) & 3 : L.p;
      if (i < 0) { j = ND.findIndex(x => x.p === nxt); if (j < 0 && NM.length) i = 0; if (j < 0 && i < 0) { let b = 9; ND.forEach((x, k) => { const q = (x.p - nxt) & 3; if (q < b) { b = q; j = k; } }); } }
      if (i >= 0) { const { p, m } = NM.splice(i, 1)[0]; h.meld[p].push({ ...m }); this.call(p, m); c.meld[p] = null; } else { const { p, t } = ND.splice(j, 1)[0]; this.disc(p, t); c.grow[p] = null; } }
    // 聽牌標記：連續看到才算
    for (let p = 0; p < 4; p++) { const y = S.ting[p] > .72; if (y && !c.ting[p]) c.tingAt[p] = t; c.ting[p] = y ? c.ting[p] + w : Math.max(0, c.ting[p] - w); if (h.ting[p] || c.ting[p] < 3) continue;
      // 標記比那張牌進牌河早約 0.3 秒：要算在標記出現之後的那張；等太久還沒有才算最後一張
      let e = null; for (let i = h.ev.length - 1; i >= 0 && !e; i--) if (h.ev[i].k === 'd' && h.ev[i].p === p) e = h.ev[i]; if (e && e.at < c.tingAt[p] - .1 && t - c.tingAt[p] < 2) continue; h.ting[p] = 1; if (e) e.ting = 1; this.news.push({ k: 'ting', p }); }
    this.mine(S, t); return this.news; }
  fixMeld(p, i, m) { const o = this.h.meld[p][i]; Object.assign(o, m); let k = 0; for (const e of this.h.ev) if ((e.k === 'chi' || e.k === 'pon' || e.k === 'ak') && e.p === p) { if (k === i) { e.k = m.k; e.t = m.t; if (m.k === 'chi') e.c = m.c; } k++; } this.c.mfix[p] = {}; this.news.push({ k: 'fix' }); }
  resume(S) { const h = this.h; if (h.left >= 0 && S.left >= 0 && S.left > h.left) return false; let ok = 0; for (let p = 0; p < 4; p++) { const r = S.riv[p]; if (r.length + 2 < h.disp[p].length) return false; for (let i = 0; i < Math.min(r.length, h.disp[p].length); i++) if (r[i].t >= 0) { if (r[i].t !== h.disp[p][i].t) return false; ok++; } } return ok >= 1 || h.ev.length < 6; }
  // 我的手牌與需要我決定的時刻
  mine(S, t) { const h = this.h, c = this.c, nm = S.nm; if (nm !== h.meld[0].length) { c.hand = ''; return; } const good = S.hand.length === 16 - 3 * nm && S.hand.every(x => x >= 0) && S.handP > .6; const key = good ? S.hand.join() + '|' + S.drawn : ''; const st = good && key === c.hand; c.hand = key; if (st) { h.hand = S.hand.slice(); h.drawn = S.drawn; h.handAt = t; if (!h.first) h.first = S.hand.slice(); }
    const L = h.ev.filter(e => e.k !== 'f').pop();
    if (st && S.drawn >= 0 && S.cur === 0 && (!L || L.p !== 0 || L.k !== 'd')) { const after = !!(L && L.p === 0 && (L.k === 'chi' || L.k === 'pon')), k = h.ev.length + ':' + key + (S.bar ? Object.keys(S.btn).filter(x => S.btn[x]).join('+') : ''); if (k !== c.turnKey) { c.turnKey = k; const D = { k: 'turn', at: h.ev.length, hand: S.hand.concat(S.drawn), drawn: after ? -1 : S.drawn, last: S.drawn, left: S.left >= 0 ? S.left : h.left, btn: S.bar ? { ...S.btn } : null, t }; this.push(D); } }
    else if (S.bar && S.drawn < 0 && S.nbtn && h.hand) { const p = S.big.findIndex((x, i) => i && x >= 0); if (p > 0) { const T = S.big[p], k = h.ev.filter(e => e.k !== 'f').length + ':' + p + ':' + T + ':' + Object.keys(S.btn).filter(x => S.btn[x]).join('+'); if (k === c.claimPre && k !== c.claimKey) { c.claimKey = k; const D = { k: 'claim', at: h.ev.length, hand: h.hand.slice(), from: p, tile: T, left: S.left >= 0 ? S.left : h.left, btn: { ...S.btn }, t }; this.push(D); } c.claimPre = k; } } }
  push(D) { const a = this.h.dec, z = a[a.length - 1]; const n = this.h.ev.filter((e, i) => i < D.at && e.k !== 'f').length; D.n = n; if (z && z.k === D.k && (D.k === 'turn' ? z.hand.join() === D.hand.join() : z.n === n && z.tile === D.tile)) { D.t = z.t; a[a.length - 1] = D; } else a.push(D); this.news.push({ k: 'dec', d: D }); }
  // 依規則推算應該剩幾張（用來檢查牌譜有沒有漏）。起手 64 張可摸；補花 1 張；槓多保留 1 張、再補 1 張
  static expLeft(h, upto, drew) { let n = 64, prev = null; for (let i = 0; i < upto; i++) { const e = h.ev[i]; if (e.k === 'f') { n--; continue; } const cont = prev && prev.p === e.p && prev.k !== 'd'; if (e.k === 'd') { if (!cont) n--; } else if (e.k === 'ak' || e.k === 'addk') n -= cont ? 2 : 3; else if (e.k === 'mk') n -= 2; prev = e; } if (drew) n--; return n; }
  // 某個決定當下應該剩幾張
  static expDec(h, D) { if (D.k === 'turn') { const L = h.ev.slice(0, D.at).filter(e => e.k !== 'f').pop(); return Tracker.expLeft(h, D.at, !(L && L.p === 0 && L.k !== 'd')); } const L = h.ev.slice(0, D.at).filter(e => e.k !== 'f').pop(), seen = L && L.k === 'd' && L.p === D.from && L.t === D.tile; const cont = L && L.p === D.from && L.k !== 'd'; return Tracker.expLeft(h, D.at, !seen && !cont); }
}
if (typeof module !== 'undefined') module.exports = { Tracker };
