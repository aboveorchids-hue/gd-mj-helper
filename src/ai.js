// ===== 進攻模擬＋防守風險＋綜合建議 =====
var AI = (function () {
  'use strict';
  // state: {hand:[], drawn:null|t, melds:[[{type,tile}]x4], discards:[[]x4], flowers:[4], roundWind, seatWind, dealer(座位0-3), streak, wallLeft, tenpai:[null|0..1 x4], riskWeight, sims}
  // 座位：0 我、1 下家、2 對家、3 上家

  function meldTiles(x) {
    if (x.tile == null) return []; // 對手副露看不清是哪幾張
    if (x.type === 'chi') return [x.tile, x.tile + 1, x.tile + 2];
    var n = x.type === 'pon' ? 3 : 4, r = []; for (var i = 0; i < n; i++) r.push(x.tile); return r;
  }
  function visibleCounts(st) {
    var v = MJ.zeros();
    st.hand.forEach(function (t) { v[t]++; });
    if (st.drawn != null) v[st.drawn]++;
    for (var s = 0; s < 4; s++) {
      (st.discards[s] || []).forEach(function (t) { v[t]++; });
      (st.melds[s] || []).forEach(function (x) { meldTiles(x).forEach(function (t) { v[t]++; }); });
    }
    return v;
  }
  function unseenCounts(st) {
    var v = visibleCounts(st), u = MJ.zeros();
    for (var i = 0; i < 34; i++) u[i] = Math.max(0, 4 - v[i]);
    return u;
  }

  // ---------- 對手聽牌估計 ----------
  function tenpaiProb(st, s) {
    if (st.tenpai && st.tenpai[s] != null) return st.tenpai[s];
    var turn = (st.discards[s] || []).length;
    var melds = (st.melds[s] || []).length;
    var base = 1 / (1 + Math.exp(-(turn - 10) / 2.2)); // 第 6 巡約 14%、第 10 巡 50%、第 14 巡 86%
    base = base * 0.75;
    var p = base + melds * 0.12 * (turn >= 4 ? 1 : 0.5);
    if (melds >= 3) p = Math.max(p, 0.7);
    return Math.min(0.95, Math.max(0.02, p));
  }

  // 對手在做哪門（從副露、打牌推斷）
  function suitTendency(st, s) {
    var ms = st.melds[s] || [], suits = {}, honorMeld = false;
    ms.forEach(function (x) { if (x.tile == null) return; if (x.tile >= 27) honorMeld = true; else suits[MJ.suitOf(x.tile)] = 1; });
    var ks = Object.keys(suits);
    var dis = [0, 0, 0, 0]; (st.discards[s] || []).forEach(function (t) { dis[MJ.suitOf(t)]++; });
    var nd = (st.discards[s] || []).length;
    var res = { focus: null, strength: 0 };
    if (ks.length === 1 && ms.length >= 2) res = { focus: +ks[0], strength: 0.85 };
    else if (ks.length === 1 && ms.length === 1 && nd >= 6) {
      var f = +ks[0];
      if (dis[f] <= 1) res = { focus: f, strength: 0.6 };
    } else if (ks.length === 0 && nd >= 8) {
      // 沒副露，看打牌：某花色幾乎沒打 → 可能在做
      for (var q = 0; q < 3; q++) if (dis[q] === 0 && dis[(q + 1) % 3] + dis[(q + 2) % 3] >= 6) res = { focus: q, strength: 0.5 };
    }
    return res;
  }

  // 估計對手這手牌值幾番（胡了要付多少）
  function estOppFan(st, s) {
    var fan = 6, tnd = suitTendency(st, s), ms = st.melds[s] || [];
    if (tnd.focus != null) fan += tnd.strength > 0.7 ? 6 : 3;
    var pons = ms.filter(function (x) { return x.type !== 'chi'; }).length;
    if (pons >= 3) fan += 4;
    ms.forEach(function (x) { if (x.tile != null && (x.tile >= 31 || x.tile === 27 + st.roundWind)) fan += 1; if (x.type === 'mkong' || x.type === 'akong') fan += 2; });
    return fan;
  }

  // 某張牌對某對手的「被等」權重
  function waitWeight(st, s, t, unseen) {
    var u = unseen[t];
    if (u <= 0) return 0;
    var w;
    if (t >= 27) w = u >= 2 ? 0.9 : 0.45; // 字牌：剩 1 張只剩單釣
    else {
      var n = MJ.numOf(t);
      w = [0.6, 0.8, 1.0, 1.1, 1.15, 1.1, 1.0, 0.8, 0.6][n - 1];
      // 周圍的牌都看不到了 → 順子等這張的機會下降
      var sNeighbors = 0;
      [-2, -1, 1, 2].forEach(function (d) { var m = n + d; if (m >= 1 && m <= 9) sNeighbors += unseen[t + d]; });
      w *= 0.5 + 0.5 * Math.min(1, sNeighbors / 8);
      w *= 0.6 + 0.4 * (u / 4);
    }
    var dis = st.discards[s] || [];
    if (dis.indexOf(t) >= 0) w *= 0.35; // 沒有振聽，但打過的牌通常不是在等的牌
    // 最近 3 張打出的牌旁邊比較安全一點
    var tnd = suitTendency(st, s);
    if (tnd.focus != null) {
      if (t >= 27) w *= 1.2;
      else if (MJ.suitOf(t) === tnd.focus) w *= 1 + 1.5 * tnd.strength;
      else w *= 1 - 0.9 * tnd.strength;
    }
    return w;
  }

  function dangerTable(st) {
    var unseen = unseenCounts(st);
    var res = { opp: [], perTile: [] };
    for (var s = 1; s <= 3; s++) {
      var p = tenpaiProb(st, s), ws = [], tot = 0;
      for (var t = 0; t < 34; t++) { ws[t] = waitWeight(st, s, t, unseen); tot += ws[t]; }
      var db = MJ.dealerBonus(st.streak);
      var loss = estOppFan(st, s) + (st.flowers[s] || 0) + (st.dealer === s ? db : 0) + (st.dealer === 0 ? db : 0);
      res.opp[s] = { tenpai: p, fan: estOppFan(st, s), loss: loss, w: ws, tot: tot, tendency: suitTendency(st, s) };
    }
    for (var t2 = 0; t2 < 34; t2++) {
      var risk = 0, pdeal = 0;
      for (var s2 = 1; s2 <= 3; s2++) {
        var o = res.opp[s2];
        var pw = o.tot > 0 ? Math.min(0.9, 2.2 * o.w[t2] / o.tot * 3) : 0; // 平均約 2 種聽牌
        var pd = o.tenpai * pw;
        pdeal += pd;
        risk += pd * o.loss;
      }
      res.perTile[t2] = { p: Math.min(0.95, pdeal), risk: risk };
    }
    return res;
  }

  // ---------- 進攻：蒙地卡羅 ----------
  var _seed = 1;
  function seed(n) { _seed = (n * 2654435761) >>> 0 || 1; }
  function rnd() { // mulberry32：每種打法用同一組亂數，比較才公平
    _seed = (_seed + 0x6D2B79F5) >>> 0; var t = _seed;
    t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  function usefulness(c, t) {
    var u = c[t] * 3;
    if (t < 27) {
      var n = MJ.numOf(t);
      [-2, -1, 1, 2].forEach(function (d) { var m = n + d; if (m >= 1 && m <= 9 && c[t + d]) u += (Math.abs(d) === 1 ? 2 : 1); });
      if (n === 1 || n === 9) u -= 0.5;
    } else u -= 0.8;
    return u;
  }
  function greedyDiscard(c, m) {
    var best = null, bs = 99, bu = 99;
    for (var t = 0; t < 34; t++) {
      if (!c[t]) continue;
      c[t]--;
      var s = MJ.shanten(c, m);
      c[t]++;
      var u = usefulness(c, t) + rnd() * 0.3;
      if (s < bs || (s === bs && u < bu)) { bs = s; bu = u; best = t; }
    }
    return best;
  }
  function winValue(st, ctx, flowers) {
    var r = MJ.scoreHand(ctx);
    if (!r) return null;
    var isDealer = st.dealer === 0;
    if (!MJ.qualifies(r.fan, isDealer)) return { ok: false, fan: r.fan };
    var db = MJ.dealerBonus(st.streak), base = r.fan + flowers, pay;
    if (ctx.selfDraw) pay = isDealer ? 3 * (base + db) : 3 * base + db;
    else pay = base + (isDealer ? db : db / 3);
    return { ok: true, fan: r.fan, pay: pay };
  }

  function simulate(st, c13, unseen, opts) {
    var m = st.melds[0].length;
    var N = opts.sims, rounds = Math.max(1, Math.floor(st.wallLeft / 4));
    var flowers = st.flowers[0] || 0;
    var pool = [];
    for (var t = 0; t < 34; t++) for (var k = 0; k < unseen[t]; k++) pool.push(t);
    var wins = 0, paySum = 0, fanSum = 0, pay2 = 0;
    var endHaz = 0.02;
    for (var s = 1; s <= 3; s++) endHaz += opts.tp[s] * 0.12;
    var RON_SEEN = 0.45; // 別家打出的牌不是隨機的：會避開危險牌、留住有用的牌
    for (var it = 0; it < N; it++) {
      seed(it + 1);
      var bag = pool.slice(), bl = bag.length, c = c13.slice();
      var won = null;
      function draw() { if (bl <= 0) return -1; var j = (rnd() * bl) | 0, x = bag[j]; bag[j] = bag[bl - 1]; bl--; return x; }
      for (var r = 0; r < rounds && !won; r++) {
        var sh = MJ.shanten(c, m);
        // 其他三家各打一張
        for (var o = 0; o < 3 && !won; o++) {
          var d = draw(); if (d < 0) break;
          if (sh === 0 && c[d] < 4 && rnd() < RON_SEEN) {
            c[d]++;
            if (MJ.shanten(c, m) === -1) {
              var v = winValue(st, { hand: toList(c), melds: st.melds[0], winTile: d, selfDraw: false, seatWind: st.seatWind, roundWind: st.roundWind }, flowers);
              if (v && v.ok) won = v;
            }
            c[d]--;
          }
        }
        if (won) break;
        if (rnd() < Math.min(0.35, endHaz * (1 + r * 0.08))) break; // 別家先胡
        var x = draw(); if (x < 0) break;
        c[x]++;
        if (MJ.shanten(c, m) === -1) {
          var v2 = winValue(st, { hand: toList(c), melds: st.melds[0], winTile: x, selfDraw: true, seatWind: st.seatWind, roundWind: st.roundWind, haitei: bl === 0 }, flowers);
          if (v2 && v2.ok) { won = v2; break; }
        }
        var dd = greedyDiscard(c, m);
        c[dd]--;
      }
      if (won) { wins++; paySum += won.pay; fanSum += won.fan; pay2 += won.pay * won.pay; }
    }
    var ev = paySum / N, varr = Math.max(0, pay2 / N - ev * ev);
    return { pWin: wins / N, ev: ev, se: Math.sqrt(varr / N), avgFan: wins ? fanSum / wins : 0 };
  }
  function toList(c) { var r = []; for (var i = 0; i < 34; i++) for (var k = 0; k < c[i]; k++) r.push(i); return r; }

  // ---------- 綜合建議 ----------
  function advise(st, opts) {
    opts = opts || {};
    var sims = opts.sims || st.sims || 200;
    var all = st.hand.slice(); if (st.drawn != null) all.push(st.drawn);
    var c14 = MJ.toCounts(all), m = st.melds[0].length;
    if (all.length + 3 * m !== 14) return { error: '手牌張數不對：暗牌 ' + all.length + ' 張＋副露 ' + m + ' 組（應為 14 張）' };
    var unseen = unseenCounts(st);
    var danger = dangerTable(st);
    var tp = [0, danger.opp[1].tenpai, danger.opp[2].tenpai, danger.opp[3].tenpai];
    var rw = st.riskWeight == null ? 1.2 : st.riskWeight;
    // 自摸可胡？
    var tsumo = null;
    if (st.drawn != null && MJ.shanten(c14, m) === -1) {
      tsumo = winValue(st, { hand: all, melds: st.melds[0], winTile: st.drawn, selfDraw: true, seatWind: st.seatWind, roundWind: st.roundWind, haitei: st.wallLeft <= 0 }, st.flowers[0] || 0);
      if (tsumo) tsumo.detail = MJ.scoreHand({ hand: all, melds: st.melds[0], winTile: st.drawn, selfDraw: true, seatWind: st.seatWind, roundWind: st.roundWind });
    }
    var rows = [], seen = {};
    var s14 = MJ.shanten(c14, m);
    for (var t = 0; t < 34; t++) {
      if (!c14[t] || seen[t]) continue; seen[t] = 1;
      var c13 = c14.slice(); c13[t]--;
      var uk = MJ.ukeire(c13, m, unseen);
      rows.push({ tile: t, shanten: uk.shanten, uke: uk.count, ukeTiles: uk.tiles, c13: c13 });
    }
    var minS = Math.min.apply(null, rows.map(function (r) { return r.shanten; }));
    if (opts.only) rows = rows.filter(function (r) { return opts.only.indexOf(r.tile) >= 0; });
    rows.forEach(function (r) {
      var d = danger.perTile[r.tile];
      r.pDeal = d.p; r.risk = d.risk;
      if (r.shanten <= minS + 1) {
        var sim = simulate(st, r.c13, unseen, { sims: r.shanten === minS ? sims : Math.round(sims / 2), tp: tp });
        r.pWin = sim.pWin; r.ev = sim.ev; r.se = sim.se; r.avgFan = sim.avgFan;
      } else { r.pWin = 0; r.ev = 0; r.se = 0; r.avgFan = 0; r.skipped = true; }
      r.score = r.ev - rw * r.risk;
      delete r.c13;
    });
    if (!opts.only) finish(rows);
    return { rows: rows, danger: danger, tsumo: tsumo, shanten14: s14, unseen: unseen };
  }

  // 排序並標出「跟第一名差距在模擬誤差內」的牌（多核心時各自算完再合起來排）
  function finish(rows) {
    rows.sort(function (a, b) { return b.score - a.score; });
    var top = rows[0], band = 1.5 * Math.sqrt(2) * (top && top.se || 0);
    rows.forEach(function (r) { r.close = r !== top && top.score - r.score <= band; });
    return rows;
  }
  // 先算出要模擬哪些牌、大概多重，讓多個背景執行緒平均分工
  function candidates(st) {
    var all = st.hand.slice(); if (st.drawn != null) all.push(st.drawn);
    var c14 = MJ.toCounts(all), m = st.melds[0].length, list = [];
    for (var t = 0; t < 34; t++) if (c14[t]) { c14[t]--; list.push({ tile: t, s: MJ.shanten(c14, m) }); c14[t]++; }
    var minS = Math.min.apply(null, list.map(function (x) { return x.s; }));
    list.forEach(function (x) { x.cost = x.s === minS ? 2 : x.s === minS + 1 ? 1 : 0.05; });
    return list;
  }
  return { advise: advise, finish: finish, candidates: candidates, dangerTable: dangerTable, tenpaiProb: tenpaiProb, unseenCounts: unseenCounts, meldTiles: meldTiles, estOppFan: estOppFan };
})();
if (typeof module !== 'undefined') module.exports = AI;
