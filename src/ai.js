// ===== 進攻模擬＋防守風險＋綜合建議 =====
var AI = (function () {
  'use strict';
  // state: {hand:[], drawn:null|t, melds:[[{type,tile}]x4], discards:[[]x4], flowers:[4], roundWind, seatWind, dealer(座位0-3), streak, wallLeft, tenpai:[null|0..1 x4], riskWeight, sims}
  // 座位：0 我、1 下家、2 對家、3 上家

  function meldTiles(x) {
    if (x.tile == null) return x.got != null ? [x.got] : []; // 對手副露看不清是哪幾張（知道拿了別人哪張的話，至少那張算看得到）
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
    ms.forEach(function (x) { var t = x.tile != null ? x.tile : x.got; if (t == null) return; if (t >= 27) honorMeld = true; else suits[MJ.suitOf(t)] = 1; });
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
    ms.forEach(function (x) { var t = x.tile != null ? x.tile : (x.got != null && x.got >= 27 ? x.got : null); if (t != null && (t >= 31 || t === 27 + st.roundWind)) fan += 1; if (x.type === 'mkong' || x.type === 'akong') fan += 2; });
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
    var wins = 0, paySum = 0, fanSum = 0, pay2 = 0, completes = 0;
    var endHaz = 0.02;
    for (var s = 1; s <= 3; s++) endHaz += opts.tp[s] * 0.12;
    var RON_SEEN = 0.45; // 別家打出的牌不是隨機的：會避開危險牌、留住有用的牌
    for (var it = 0; it < N; it++) {
      seed(it + 1);
      var bag = pool.slice(), bl = bag.length, c = c13.slice();
      var won = null, gotComplete = false;
      function draw() { if (bl <= 0) return -1; var j = (rnd() * bl) | 0, x = bag[j]; bag[j] = bag[bl - 1]; bl--; return x; }
      for (var r = 0; r < rounds && !won; r++) {
        var sh = MJ.shanten(c, m), skipOthers = r === 0 && opts.drawFirst;
        // 其他三家各打一張（槓完先補一張，不用等）
        for (var o = 0; o < 3 && !won && !skipOthers; o++) {
          var d = draw(); if (d < 0) break;
          if (sh === 0 && c[d] < 4 && rnd() < RON_SEEN) {
            c[d]++;
            if (MJ.shanten(c, m) === -1) {
              var v = winValue(st, { hand: toList(c), melds: st.melds[0], winTile: d, selfDraw: false, seatWind: st.seatWind, roundWind: st.roundWind }, flowers);
              if (v && v.ok) won = v; else if (v) gotComplete = true;
            }
            c[d]--;
          }
        }
        if (won) break;
        if (!skipOthers && rnd() < Math.min(0.35, endHaz * (1 + r * 0.08))) break; // 別家先胡
        var x = draw(); if (x < 0) break;
        c[x]++;
        if (MJ.shanten(c, m) === -1) {
          var v2 = winValue(st, { hand: toList(c), melds: st.melds[0], winTile: x, selfDraw: true, seatWind: st.seatWind, roundWind: st.roundWind, haitei: bl === 0, rinshan: skipOthers }, flowers);
          if (v2 && v2.ok) { won = v2; break; }
          if (v2) gotComplete = true;
        }
        var dd = greedyDiscard(c, m);
        c[dd]--;
      }
      if (won) { wins++; paySum += won.pay; fanSum += won.fan; pay2 += won.pay * won.pay; }
      if (won || gotComplete) completes++;
    }
    var ev = paySum / N, varr = Math.max(0, pay2 / N - ev * ev);
    return { pWin: wins / N, ev: ev, se: Math.sqrt(varr / N), avgFan: wins ? fanSum / wins : 0, wins: wins, completes: completes };
  }
  function toList(c) { var r = []; for (var i = 0; i < 34; i++) for (var k = 0; k < c[i]; k++) r.push(i); return r; }

  // ---------- 打牌建議：最快聽牌優先，危險時才防守，吃碰後番不夠才湊番 ----------
  // 每張候選牌：打掉後的向聽數、進張數 → 估「牌摸完、別人先胡之前，我胡得到的機率」（不用亂數，同一手牌結果固定）
  function isOpen(ms) { return (ms || []).some(function (x) { return x.type !== 'akong'; }); }
  function gameParams(st, danger) {
    var unseen = unseenCounts(st), N = 0;
    for (var i = 0; i < 34; i++) N += unseen[i];
    var haz = 0.02, maxTp = 0;
    for (var s = 1; s <= 3; s++) { haz += danger.opp[s].tenpai * 0.12; maxTp = Math.max(maxTp, danger.opp[s].tenpai); }
    // 有人可能聽牌了才開始顧防守：聽牌機率 25% 以下完全不管，65% 以上全力防
    var df = Math.max(0, Math.min(1, (maxTp - 0.25) / 0.4));
    return { unseen: unseen, N: Math.max(1, N), T: Math.max(1, Math.floor(st.wallLeft / 4)), haz: Math.min(0.35, haz), maxTp: maxTp, df: df };
  }
  // s：打完後的向聽；u：進張張數；w：聽牌後等幾張；T：我還能摸幾次
  // 第一步用這手牌真正的進張；之後幾步的進張用一般手牌的平均（越接近聽牌，有用的牌越少）
  var UTYP = [5, 20, 32, 44, 54, 62, 68, 72, 76];
  // rate：之後幾步的有效牌比一般手牌少多少（例如清一色只有一門的牌有用、三色要等特定幾張）
  function winProb(s, u, w, gp, T, rate) {
    if (s < 0) return 1;
    T = T == null ? gp.T : T;
    var sc = gp.N / 123 * (rate == null ? 1 : rate), a = [];
    for (var k = 1; k <= s; k++) a[k] = Math.min(0.9, (k === s ? u : UTYP[Math.min(8, k)] * sc) / gp.N);
    var pw = Math.min(0.9, (s === 0 ? u : w) / gp.N * 1.9); // 聽牌後：自摸＋別人放槍
    var cur = []; for (k = 0; k <= s; k++) cur.push(0); cur[s] = 1;
    var won = 0;
    for (var t = 0; t < T; t++) {
      for (k = 0; k <= s; k++) cur[k] *= 1 - gp.haz; // 這一巡別人先胡了
      won += cur[0] * pw;
      var nx = cur.map(function () { return 0; }); nx[0] = cur[0] * (1 - pw);
      for (k = 1; k <= s; k++) { nx[k - 1] += cur[k] * a[k]; nx[k] += cur[k] * (1 - a[k]); }
      cur = nx;
    }
    return won;
  }
  var SPEED = 0.35; // 向聽多一，進攻值只剩三成多：先比向聽、再比進張（「最快聽牌優先」）；只有危險或番不夠時才可能選慢一步的
  // 一向聽：摸到每張有效牌、打掉最好的一張之後，平均會聽幾張（聽牌的好壞）
  function waitAfter(c13, m, unseen, tiles) {
    var tot = 0, ws = 0;
    tiles.forEach(function (x) {
      var n = unseen[x]; if (!n || c13[x] >= 4) return;
      c13[x]++; unseen[x]--;
      var best = 0;
      for (var d = 0; d < 34; d++) {
        if (!c13[d]) continue;
        c13[d]--;
        if (MJ.shanten(c13, m) === 0) { var uk = MJ.ukeire(c13, m, unseen); if (uk.count > best) best = uk.count; }
        c13[d]++;
      }
      c13[x]--; unseen[x]++;
      tot += n * best; ws += n;
    });
    return ws ? tot / ws : 0;
  }
  function winValueEst(st, fan) { // 胡一次大約收多少（自摸三家付、放槍一家付，平均約兩倍）
    var db = MJ.dealerBonus(st.streak), base = fan + (st.flowers[0] || 0);
    return 2 * base + (st.dealer === 0 ? 2 * db : 0.7 * db);
  }
  function keepValue(c, t, st) { // 越大越該留（分數差不多時，先打孤張字牌、邊張）
    if (t >= 27) return (c[t] >= 2 ? 3 : 0) + ((t >= 31 || t === 27 + st.seatWind || t === 27 + st.roundWind) ? 0.5 : 0);
    var n = MJ.numOf(t), v = n >= 3 && n <= 7 ? 0.6 : (n === 2 || n === 8) ? 0.4 : 0.2;
    [-2, -1, 1, 2].forEach(function (d) { var k = n + d; if (k >= 1 && k <= 9 && c[t + d]) v += Math.abs(d) === 1 ? 1 : 0.6; });
    if (c[t] >= 2) v += 1.5;
    return v;
  }
  // ---------- 方向（牌型）：每種牌型各自算「還差幾步、進張、牌摸完前做得出來的機率、值幾番」 ----------
  // 吃碰過的牌要跟那個方向合得來；不屬於那個方向的手牌，當成之後要換掉的牌
  var SUITN = ['萬', '筒', '索'];
  // 只准用某些刻子、順子、將的向聽數（斷么、全帶么用）
  function blockShanten(c, m, R) {
    var cc = c.slice(), best = 8;
    function dfs(i, me, ta, pr) {
      while (i < 34 && cc[i] === 0) i++;
      if (i >= 34) { var s = 8 - 2 * me - Math.min(ta, 4 - me) - pr; if (s < best) best = s; return; }
      if (cc[i] >= 3 && R.trip(i)) { cc[i] -= 3; dfs(i, me + 1, ta, pr); cc[i] += 3; }
      if (i < 27 && i % 9 <= 6 && cc[i + 1] && cc[i + 2] && R.seq(i)) { cc[i]--; cc[i + 1]--; cc[i + 2]--; dfs(i, me + 1, ta, pr); cc[i]++; cc[i + 1]++; cc[i + 2]++; }
      if (cc[i] >= 2) {
        cc[i] -= 2;
        if (!pr && R.pair(i)) dfs(i, me, ta, 1);
        if (me + ta < 4 && R.trip(i)) dfs(i, me, ta + 1, pr);
        cc[i] += 2;
      }
      if (me + ta < 4 && i < 27) {
        if (i % 9 <= 7 && cc[i + 1] && ((i % 9 >= 1 && R.seq(i - 1)) || (i % 9 <= 6 && R.seq(i)))) { cc[i]--; cc[i + 1]--; dfs(i, me, ta + 1, pr); cc[i]++; cc[i + 1]++; }
        if (i % 9 <= 6 && cc[i + 2] && R.seq(i)) { cc[i]--; cc[i + 2]--; dfs(i, me, ta + 1, pr); cc[i]++; cc[i + 2]++; }
      }
      cc[i]--; dfs(i + 1, me, ta, pr); cc[i]++;
    }
    dfs(0, m, 0, 0);
    return best;
  }
  function pongShanten(c, m) { var need = 4 - m, t = 0, p = 0; for (var i = 0; i < 34; i++) { if (c[i] >= 3) t++; else if (c[i] === 2) p++; } t = Math.min(t, need); return 2 * need - 2 * t - Math.min(p, need - t + 1); }
  function pairsShanten(c) { var p = 0, k = 0; for (var i = 0; i < 34; i++) { if (c[i]) k++; if (c[i] >= 2) p++; } return 6 - Math.min(7, p) + Math.max(0, 7 - k); }
  function isOpenMeld(x) { return x.type !== 'akong'; }
  var ANYNP = { trip: function () { return true; }, seq: function () { return true; }, pair: function () { return false; } };
  // 一定要有某幾組（順子 seqs、刻子 trips）、某一對將（pair）的牌型：缺幾張＋剩下的牌湊另外幾組的向聽
  function reqPattern(spec, ms) {
    var seqs = (spec.seqs || []).slice(), trips = (spec.trips || []).slice(), free = 0;
    ms.forEach(function (x) {
      var k = x.type === 'chi' ? seqs.indexOf(x.tile) : x.tile != null ? trips.indexOf(x.tile) : -1;
      if (k >= 0) { if (x.type === 'chi') seqs.splice(k, 1); else trips.splice(k, 1); } else free++;
    });
    var nReq = (spec.seqs || []).length + (spec.trips || []).length;
    if (free > 4 - nReq) return null;
    var rest = 4 - nReq - free; // 剩下的牌還要湊幾組
    return function (c) {
      var cc = c.slice(), miss = 0, k, tk;
      seqs.forEach(function (t0) { for (k = 0; k < 3; k++) { if (cc[t0 + k] > 0) cc[t0 + k]--; else miss++; } });
      trips.forEach(function (t) { tk = Math.min(3, cc[t]); cc[t] -= tk; miss += 3 - tk; });
      if (spec.pair != null) { tk = Math.min(2, cc[spec.pair]); cc[spec.pair] -= tk; miss += 2 - tk; return miss + (rest ? blockShanten(cc, 4 - rest, ANYNP) - 1 : -1); }
      return miss + MJ.shanten(cc, 4 - rest);
    };
  }
  function seqPattern(req, ms) { return reqPattern({ seqs: req }, ms); }
  // 十三不靠：三門各取 147／258／369 其中一組（不能重複），加上字牌，湊 14 張不同的牌
  function knitShanten(c) {
    var best = 13, P = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]];
    P.forEach(function (p) { var n = 0; for (var su = 0; su < 3; su++) for (var k = 0; k < 3; k++) if (c[su * 9 + p[su] + k * 3]) n++; for (var z = 27; z < 34; z++) if (c[z]) n++; best = Math.min(best, 13 - Math.min(14, n)); });
    return best;
  }
  function orphanShanten(c) { var k = 0, pr = 0; [0, 8, 9, 17, 18, 26, 27, 28, 29, 30, 31, 32, 33].forEach(function (t) { if (c[t]) k++; if (c[t] >= 2) pr = 1; }); return 13 - k - pr; }
  function dirDefs(st) {
    var ms = st.melds[0] || [], open = ms.some(isOpenMeld), mt = [], mz = open ? 0 : 3; ms.forEach(function (x) { mt = mt.concat(meldTiles(x)); });
    var num = function (t) { return t < 27 ? MJ.numOf(t) : 0; };
    var simple = function (t) { return t < 27 && num(t) >= 2 && num(t) <= 8; }, yao = function (t) { return t >= 27 || num(t) === 1 || num(t) === 9; };
    var bonus = 0; ms.forEach(function (x) { if (x.type === 'chi' || x.tile == null || x.tile < 27) return; if (x.tile >= 31) bonus += 1; if (x.tile === 27 + st.seatWind) bonus += 3; if (x.tile === 27 + st.roundWind) bonus += 3; });
    var all = function () { return true; }, none = function () { return false; }, defs = [];
    var noChi = ms.every(function (x) { return x.type !== 'chi'; }), closedOnly = !ms.length;
    // add：fan＝完成時大約幾番（門清的話另加門前清 3 番）；rate＝之後幾步有效牌比一般手牌少多少
    var add = function (d) {
      if (d.ok === false || !d.sh) return;
      d.keep = d.keep || all;
      if (d.keep !== all && !mt.every(d.keep)) return; // 副露裡有不屬於這個方向的牌
      if (!d.noMenzen) d.fan += mz;
      if (!d.noBonus) d.fan += bonus;
      defs.push(d);
    };
    // 只准某些牌、某些刻子／順子／將的牌型
    var blk = function (keep, trip, seq, pair) { var R = { trip: trip, seq: seq, pair: pair }; return function (c, m) { return blockShanten(c, m, R); }; };
    var seqIn = function (keep) { return function (t) { return t < 27 && num(t) <= 7 && keep(t) && keep(t + 1) && keep(t + 2); }; };
    var std = function (keep) { return blk(keep, keep, seqIn(keep), keep); };
    var pons = function (keep) { return blk(keep, keep, none, keep); };
    if (!open) add({ name: '門清', fan: 4, rate: 1, sh: MJ.shanten, noMenzen: true });
    add({ name: '平和', fan: 3, rate: 0.85, ok: noChi ? ms.length === 0 : ms.every(function (x) { return x.type === 'chi'; }), sh: blk(all, none, function (t) { return t < 27; }, function (t) { return t < 27; }) });
    add({ name: '斷么', fan: 3, rate: 0.9, keep: simple, sh: std(simple) });
    add({ name: '斷么平和', fan: 6, rate: 0.75, keep: simple, ok: ms.every(function (x) { return x.type === 'chi'; }), sh: blk(simple, none, seqIn(simple), simple) });
    add({ name: '全帶么', fan: 3, rate: 0.45, ok: ms.every(function (x) { return meldTiles(x).some(yao); }), sh: blk(all, yao, function (t) { return t < 27 && (num(t) === 1 || num(t) === 7); }, yao) });
    var suitKeep = [0, 1, 2].map(function (su) { return function (t) { return t < 27 && MJ.suitOf(t) === su; }; });
    for (var su = 0; su < 3; su++) (function (su) {
      var inSu = suitKeep[su], half = function (t) { return inSu(t) || t >= 27; };
      add({ name: '混一色' + SUITN[su], fan: 5, rate: 0.75, keep: half, sh: MJ.shanten });
      add({ name: '清一色' + SUITN[su], fan: 10, rate: 0.45, keep: inSu, sh: MJ.shanten });
      add({ name: '清龍' + SUITN[su], fan: 7, rate: 0.3, sh: seqPattern([su * 9, su * 9 + 3, su * 9 + 6], ms) });
      add({ name: '混一色碰碰和' + SUITN[su], fan: 10, rate: 0.3, keep: half, ok: noChi, sh: pons(half) });
      add({ name: '清一色清龍' + SUITN[su], fan: 17, rate: 0.25, keep: inSu, sh: seqPattern([su * 9, su * 9 + 3, su * 9 + 6], ms) });
      if (closedOnly) {
        add({ name: '混一色七對' + SUITN[su], fan: 15, rate: 0.35, keep: half, sh: function (c) { return pairsShanten(c); }, noMenzen: true });
        add({ name: '清一色七對' + SUITN[su], fan: 20, rate: 0.3, keep: inSu, sh: function (c) { return pairsShanten(c); }, noMenzen: true });
      }
      for (var a = 0; a < 7; a++) {
        var t0 = su * 9 + a;
        add({ name: '一色三同順', fan: 10, rate: 0.2, sh: seqPattern([t0, t0, t0], ms) });
        add({ name: '一色三節高', fan: 10, rate: 0.2, ok: noChi, sh: reqPattern({ trips: [t0, t0 + 1, t0 + 2] }, ms) });
        if (a <= 4) add({ name: '一色三步高', fan: 7, rate: 0.25, sh: seqPattern([t0, t0 + 1, t0 + 2], ms) });
        if (a <= 2) add({ name: '一色三步高', fan: 7, rate: 0.25, sh: seqPattern([t0, t0 + 2, t0 + 4], ms) });
      }
      add({ name: '一色雙龍會' + SUITN[su], fan: 20, rate: 0.15, sh: reqPattern({ seqs: [su * 9, su * 9, su * 9 + 6, su * 9 + 6], pair: su * 9 + 4 }, ms), noMenzen: false });
    })(su);
    add({ name: '碰碰和', fan: 5, rate: 0.35, ok: noChi, sh: pongShanten });
    if (closedOnly) {
      add({ name: '七對', fan: 10, rate: 0.4, sh: function (c) { return pairsShanten(c); }, noMenzen: true, noBonus: true });
      add({ name: '四暗刻', fan: 20, rate: 0.3, sh: pongShanten, noMenzen: true });
      add({ name: '十三么', fan: 40, rate: 0.3, keep: yao, sh: function (c) { return orphanShanten(c); }, noMenzen: true });
      add({ name: '十三不靠', fan: 7, rate: 0.35, sh: function (c) { return knitShanten(c); } });
    }
    var hon = function (t) { return t >= 27; }, term = function (t) { return t < 27 && (num(t) === 1 || num(t) === 9); };
    add({ name: '混么九', fan: 10, rate: 0.3, keep: yao, ok: noChi, sh: pons(yao) });
    add({ name: '清么九', fan: 20, rate: 0.25, keep: term, ok: noChi, sh: pons(term) });
    add({ name: '字一色', fan: 20, rate: 0.25, keep: hon, ok: noChi, sh: pons(hon) });
    var even = function (t) { return t < 27 && num(t) % 2 === 0; };
    add({ name: '全雙刻', fan: 10, rate: 0.25, keep: even, ok: noChi, sh: pons(even) });
    [['全大', 7, 9, 10], ['全中', 4, 6, 10], ['全小', 1, 3, 10], ['大於五', 6, 9, 7], ['小於五', 1, 4, 7]].forEach(function (q) {
      var k = function (t) { return t < 27 && num(t) >= q[1] && num(t) <= q[2]; };
      add({ name: q[0], fan: q[3], rate: 0.35, keep: k, sh: std(k) });
    });
    var TBD = [9, 10, 11, 12, 13, 16, 17, 19, 21, 22, 23, 25, 26, 33], tbd = function (t) { return TBD.indexOf(t) >= 0; };
    add({ name: '推不倒', fan: 5, rate: 0.4, keep: tbd, sh: std(tbd) });
    var GRN = [19, 20, 21, 23, 25, 32], grn = function (t) { return GRN.indexOf(t) >= 0; };
    add({ name: '綠一色', fan: 40, rate: 0.2, keep: grn, sh: std(grn) });
    // 字牌刻子的牌型
    var DR = [31, 32, 33], WD = [27, 28, 29, 30];
    add({ name: '大三元', fan: 40, rate: 0.2, sh: reqPattern({ trips: DR }, ms), noBonus: true });
    DR.forEach(function (p) {
      var two = DR.filter(function (x) { return x !== p; });
      add({ name: '小三元', fan: 20, rate: 0.25, sh: reqPattern({ trips: two, pair: p }, ms), noBonus: true });
      add({ name: '雙箭刻', fan: 5, rate: 0.3, sh: reqPattern({ trips: two }, ms), noBonus: true });
    });
    add({ name: '大四喜', fan: 40, rate: 0.15, sh: reqPattern({ trips: WD }, ms), noBonus: true });
    WD.forEach(function (p) {
      var three = WD.filter(function (x) { return x !== p; });
      add({ name: '小四喜', fan: 20, rate: 0.2, sh: reqPattern({ trips: three, pair: p }, ms), noBonus: true });
      add({ name: '三風刻', fan: 7, rate: 0.25, sh: reqPattern({ trips: three }, ms), noBonus: true });
    });
    // 三門的牌型
    var PERM = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]];
    for (var n = 0; n < 9; n++) {
      if (n < 7) add({ name: '三色三同順', fan: 5, rate: 0.3, sh: seqPattern([n, 9 + n, 18 + n], ms) });
      add({ name: '三同刻', fan: 7, rate: 0.25, ok: true, sh: reqPattern({ trips: [n, 9 + n, 18 + n] }, ms) });
    }
    PERM.forEach(function (p) {
      add({ name: '花龍', fan: 5, rate: 0.3, sh: seqPattern([p[0] * 9, p[1] * 9 + 3, p[2] * 9 + 6], ms) });
      add({ name: '三色雙龍會', fan: 7, rate: 0.2, sh: reqPattern({ seqs: [p[0] * 9, p[0] * 9 + 6, p[1] * 9, p[1] * 9 + 6], pair: p[2] * 9 + 4 }, ms) });
    });
    for (n = 0; n < 7; n++) PERM.forEach(function (p) {
      if (n <= 4) add({ name: '三色三步高', fan: 5, rate: 0.3, sh: seqPattern([p[0] * 9 + n, p[1] * 9 + n + 1, p[2] * 9 + n + 2], ms) });
      if (n <= 6 && n + 2 <= 8) add({ name: '三色三節高', fan: 5, rate: 0.25, sh: reqPattern({ trips: [p[0] * 9 + n, p[1] * 9 + n + 1, p[2] * 9 + n + 2] }, ms) });
    });
    return defs;
  }
  function dirEval(d, c13, m, unseen) {
    var c = c13.map(function (n, t) { return d.keep(t) ? n : 0; }), s0 = d.sh(c, m), uke = 0;
    for (var t = 0; t < 34; t++) {
      if (!d.keep(t) || !unseen[t] || c[t] >= 4) continue;
      c[t]++; if (d.sh(c, m) < s0) uke += unseen[t]; c[t]--;
    }
    return { s: s0, uke: uke };
  }
  // 一副 13 張牌各方向的機率與價值；進攻值＝最好的方向＋第二好的一點點（兩個方向都用得到的牌比較值得留）
  function dirAttack(st, c13, m, gp, defs, T, extraFan) {
    var list = [];
    defs.forEach(function (d) {
      if (d.pre != null && d.pre > 6) return;
      var e = dirEval(d, c13, m, gp.unseen);
      var p = e.s < 0 ? 1 : winProb(e.s, e.uke, e.s === 0 ? e.uke : 5 * gp.N / 123 * d.rate, gp, T, d.rate);
      var same = list.filter(function (x) { return x.name === d.name; })[0]; // 同名的（例如花龍的六種排法）只留最好的
      if (same && same.p >= p) return;
      if (same) list.splice(list.indexOf(same), 1);
      list.push({ name: d.name, fan: d.fan + (extraFan || 0), s: e.s, uke: e.uke, p: p, ev: p * winValueEst(st, d.fan + (extraFan || 0)) });
    });
    list.sort(function (a, b) { return b.ev - a.ev; });
    var top = list[0] || { name: '—', fan: 0, s: 8, uke: 0, p: 0, ev: 0 };
    return { list: list, top: top, ev: top.ev + (list[1] ? 0.15 * list[1].ev : 0) };
  }
  // 只算有希望的方向：14 張時缺太多（離完成 6 步以上）的先不算，省時間
  function liveDefs(st, c, m) {
    var defs = dirDefs(st);
    defs.forEach(function (d) { var cc = c.map(function (n, t) { return d.keep(t) ? n : 0; }); d.pre = d.sh(cc, m); });
    var minPre = Math.min.apply(null, defs.map(function (d) { return d.pre; }));
    return defs.filter(function (d) { return d.pre <= Math.max(5, minPre + 3); });
  }
  function directions(st) {
    var all = st.hand.slice(); if (st.drawn != null) all.push(st.drawn);
    var m = st.melds[0].length, n = all.length + 3 * m;
    if (n !== 13 && n !== 14) return null;
    var c = MJ.toCounts(all), danger = dangerTable(st), gp = gameParams(st, danger), defs = liveDefs(st, c, m), best = {};
    var consider = function (c13, d) { dirAttack(st, c13, m, gp, defs).list.forEach(function (x) { var b = best[x.name]; if (!b || x.ev > b.ev) { x.discard = d; best[x.name] = x; } }); };
    if (n === 14) { for (var t = 0; t < 34; t++) if (c[t]) { c[t]--; consider(c, t); c[t]++; } } else consider(c, null);
    return Object.keys(best).map(function (k) { var x = best[k]; return { name: x.name, fan: x.fan, shanten: x.s, uke: x.uke, discard: x.discard, p: x.p, ev: x.ev }; }).sort(function (a, b) { return b.ev - a.ev; });
  }
  // ---------- 快聽牌時：不用估，直接算「會胡哪幾張、胡了實際幾番、收多少」 ----------
  // 用真正的算番，所以邊張、坎張、單釣將、和絕張、自摸、各種附帶的番都會算進去；不夠 3 番的胡牌不算
  var TSUMO_SHARE = 0.35; // 胡牌裡大約多少是自摸
  function tenpaiValue(st, c13, m, unseen, memo) {
    var key = c13.join(''), hit = memo && memo.get(key); if (hit) return hit;
    var W = 0, VW = 0, FW = 0, hand = toList(c13), fl = st.flowers[0] || 0;
    for (var w = 0; w < 34; w++) {
      var u = unseen[w]; if (!u || c13[w] >= 4) continue;
      c13[w]++;
      if (MJ.shanten(c13, m) === -1) {
        var h14 = hand.concat([w]), base = { hand: h14, melds: st.melds[0], winTile: w, seatWind: st.seatWind, roundWind: st.roundWind, lastTile: u === 1 };
        var ron = winValue(st, Object.assign({ selfDraw: false }, base), fl), tsu = winValue(st, Object.assign({ selfDraw: true }, base), fl);
        var pay = (ron && ron.ok ? (1 - TSUMO_SHARE) * ron.pay : 0) + (tsu && tsu.ok ? TSUMO_SHARE * tsu.pay : 0);
        if (pay > 0) { W += u; VW += u * pay; FW += u * ((tsu && tsu.ok ? tsu.fan : 0) * TSUMO_SHARE + (ron && ron.ok ? ron.fan : 0) * (1 - TSUMO_SHARE)); }
      }
      c13[w]--;
    }
    var r = { W: W, V: W ? VW / W : 0, fan: W ? FW / W : 0 };
    if (memo) memo.set(key, r);
    return r;
  }
  // 聽牌或一向聽的 13 張：回傳 { p 胡牌機率, V 胡了平均收多少, fan 平均番, ev }；兩向聽以上回傳 null
  function exactNear(st, c13, m, gp, T, memo) {
    var s = MJ.shanten(c13, m), unseen = gp.unseen;
    if (s > 1) return null;
    if (s === 0) {
      var t0 = tenpaiValue(st, c13, m, unseen, memo);
      var p0 = t0.W ? winProb(0, t0.W, t0.W, gp, T) : 0;
      return { s: 0, p: p0, V: t0.V, fan: t0.fan, ev: p0 * t0.V, W: t0.W };
    }
    // 一向聽：摸到每一張有效牌、打掉最好的一張變聽牌，聽得好不好、值多少
    var A = 0, AW = 0, WV = 0, WF = 0;
    for (var x = 0; x < 34; x++) {
      var u = unseen[x]; if (!u || c13[x] >= 4) continue;
      c13[x]++;
      if (MJ.shanten(c13, m) === 0) {
        var best = null;
        for (var d = 0; d < 34; d++) {
          if (!c13[d] || d === x && c13[d] === 1) continue;
          c13[d]--;
          if (MJ.shanten(c13, m) === 0) { var tv = tenpaiValue(st, c13, m, unseen, memo); if (!best || tv.W * tv.V > best.W * best.V) best = tv; }
          c13[d]++;
        }
        if (best && best.W) { A += u; AW += u * best.W; WV += u * best.W * best.V; WF += u * best.W * best.fan; }
      }
      c13[x]--;
    }
    if (!A) return { s: 1, p: 0, V: 0, fan: 0, ev: 0, W: 0 };
    var Wbar = AW / A, p1 = winProb(1, A, Wbar, gp, T);
    return { s: 1, p: p1, V: WV / AW, fan: WF / AW, ev: p1 * WV / AW, W: Wbar };
  }
  // 一張候選牌的評估：c13＝打掉後的手牌
  function evalDiscard(st, c13, m, gp, danger, opts) {
    var uk = MJ.ukeire(c13, m, gp.unseen), r = { shanten: uk.shanten, uke: uk.count, ukeTiles: uk.tiles };
    r.wait = uk.shanten === 0 ? uk.count : uk.shanten === 1 && opts.wait !== false ? waitAfter(c13, m, gp.unseen.slice(), uk.tiles) : 5 * gp.N / 123;
    var a = dirAttack(st, c13, m, gp, opts.defs || liveDefs(st, c13, m), opts.T, opts.extraFan);
    r.dir = a.top.name; r.dirFan = a.top.fan; r.dirList = a.list.slice(0, 3).map(function (x) { return { name: x.name, p: x.p, fan: x.fan }; });
    r.pFast = a.top.p; r.f = 1; r.avgFan = a.top.fan;
    r.V = winValueEst(st, a.top.fan); r.pWin = a.top.p; r.ev = a.ev; r.se = 0;
    // 快聽牌：用實際算番的結果；比方向估的好就用它（方向還是會留著，可能值得換更大的牌型）
    var ex = exactNear(st, c13, m, gp, opts.T, opts.memo);
    if (ex) {
      r.exact = ex;
      if (ex.ev >= a.ev || ex.s === 0) {
        r.dir = ex.s === 0 ? '聽牌' : '一向聽'; r.dirFan = Math.round(ex.fan * 10) / 10;
        r.pFast = r.pWin = ex.p; r.avgFan = ex.fan; r.V = ex.V;
        r.ev = Math.max(ex.ev, a.ev * (ex.s === 0 ? 0.5 : 1)); // 已經聽牌了，要換方向得先拆掉，所以方向的分數打對折
      }
    }
    return r;
  }
  function advise(st, opts) {
    opts = opts || {};
    var sims = opts.sims || st.sims || 200;
    var all = st.hand.slice(); if (st.drawn != null) all.push(st.drawn);
    var c14 = MJ.toCounts(all), m = st.melds[0].length;
    if (all.length + 3 * m !== 14) return { error: '手牌張數不對：暗牌 ' + all.length + ' 張＋副露 ' + m + ' 組（應為 14 張）' };
    var danger = dangerTable(st), gp = gameParams(st, danger), unseen = gp.unseen;
    var tp = [0, danger.opp[1].tenpai, danger.opp[2].tenpai, danger.opp[3].tenpai];
    var rw = st.riskWeight == null ? 1.2 : st.riskWeight, open = isOpen(st.melds[0]);
    var tsumo = null;
    if (st.drawn != null && MJ.shanten(c14, m) === -1) {
      tsumo = winValue(st, { hand: all, melds: st.melds[0], winTile: st.drawn, selfDraw: true, seatWind: st.seatWind, roundWind: st.roundWind, haitei: st.wallLeft <= 0 }, st.flowers[0] || 0);
      if (tsumo) tsumo.detail = MJ.scoreHand({ hand: all, melds: st.melds[0], winTile: st.drawn, selfDraw: true, seatWind: st.seatWind, roundWind: st.roundWind });
    }
    var list = [];
    for (var t = 0; t < 34; t++) if (c14[t]) { c14[t]--; list.push({ tile: t, s: MJ.shanten(c14, m) }); c14[t]++; }
    var minS = Math.min.apply(null, list.map(function (x) { return x.s; }));
    if (opts.only) list = list.filter(function (x) { return opts.only.indexOf(x.tile) >= 0; });
    var defs = liveDefs(st, c14, m), memo = new Map();
    var rows = list.map(function (x) {
      var c13 = c14.slice(); c13[x.tile]--;
      var near = x.s <= minS + 1;
      var r = evalDiscard(st, c13, m, gp, danger, { open: open, tp: tp, wait: near, defs: defs, memo: memo });
      r.tile = x.tile; r.skipped = false;
      var d = danger.perTile[x.tile];
      r.pDeal = d.p; r.riskRaw = d.risk; r.risk = d.risk * gp.df; r.df = gp.df;
      r.keep = keepValue(c14, x.tile, st);
      r.score = r.ev - rw * r.risk - 0.002 * r.keep;
      return r;
    });
    if (!opts.only) finish(rows);
    return { rows: rows, danger: danger, tsumo: tsumo, shanten14: MJ.shanten(c14, m), unseen: unseen, df: gp.df, open: open };
  }

  // 排序；標出「跟第一名差不多」的牌；寫下這次為什麼這樣打（多核心時各自算完再合起來排）
  function finish(rows) {
    rows.sort(function (a, b) { return b.score - a.score; });
    var top = rows[0]; if (!top) return rows;
    var band = Math.max(0.02, 0.04 * Math.abs(top.ev)) + 1.5 * Math.sqrt(2) * (top.se || 0);
    rows.forEach(function (r) { r.close = r !== top && top.score - r.score <= band; });
    var fast = rows.slice().sort(function (a, b) { return a.shanten - b.shanten || b.pFast - a.pFast; })[0];
    top.why = top.tile === fast.tile ? 'fast' : (top.risk < fast.risk - 0.05 ? 'safe' : 'dir');
    return rows;
  }
  // 先算出要算哪些牌、大概多重，讓多個背景執行緒平均分工
  function candidates(st) {
    var all = st.hand.slice(); if (st.drawn != null) all.push(st.drawn);
    var c14 = MJ.toCounts(all), m = st.melds[0].length, list = [], open = isOpen(st.melds[0]);
    for (var t = 0; t < 34; t++) if (c14[t]) { c14[t]--; list.push({ tile: t, s: MJ.shanten(c14, m) }); c14[t]++; }
    var minS = Math.min.apply(null, list.map(function (x) { return x.s; }));
    list.forEach(function (x) { x.cost = x.s > minS + 1 ? 0.05 : (open ? (x.s === minS ? 2 : 1) : 0.3) + (x.s === 1 ? 0.5 : 0); });
    return list;
  }

  // ---------- 別人打牌時：要不要糊／槓／碰／吃 ----------
  // 在「等別人打牌」（暗牌＋副露 = 13 張、沒有摸牌）時先算好：每張可能被打出來的牌，叫了值多少、不叫值多少
  function claimPlan(st) {
    var m = st.melds[0].length;
    if (st.drawn != null || st.hand.length + 3 * m !== 13) return null;
    var c = MJ.toCounts(st.hand), unseen = unseenCounts(st), s0 = MJ.shanten(c, m);
    var isDealer = st.dealer === 0, db = MJ.dealerBonus(st.streak), fl = st.flowers[0] || 0;
    var tiles = [];
    for (var t = 0; t < 34; t++) {
      if (unseen[t] <= 0) continue; // 四張都看得到了，不會再有人打
      var e = { tile: t, ron: null, opts: [] };
      if (c[t] < 4) {
        c[t]++;
        if (MJ.shanten(c, m) === -1) {
          var r = MJ.scoreHand({ hand: toList(c), melds: st.melds[0], winTile: t, selfDraw: false, seatWind: st.seatWind, roundWind: st.roundWind, lastTile: unseen[t] === 1, haitei: st.wallLeft <= 0 });
          if (r) e.ron = { fan: r.fan, ok: MJ.qualifies(r.fan, isDealer), list: r.list, pay: r.fan + fl + (isDealer ? db : 0), payFromDealer: r.fan + fl + db };
        }
        c[t]--;
      }
      if (c[t] >= 2) e.opts.push({ kind: 'pon', use: [t, t], meld: { type: 'pon', tile: t } });
      if (c[t] >= 3) e.opts.push({ kind: 'kong', use: [t, t, t], meld: { type: 'mkong', tile: t } });
      if (t < 27) { // 吃：只有上家打的才能吃
        var n = MJ.numOf(t);
        [[-2, -1], [-1, 1], [1, 2]].forEach(function (d) {
          if (n + d[0] < 1 || n + d[1] > 9) return;
          var a = t + d[0], b = t + d[1];
          if (c[a] && c[b]) e.opts.push({ kind: 'chi', use: [a, b], meld: { type: 'chi', tile: Math.min(a, t) } });
        });
      }
      if (e.ron || e.opts.length) tiles.push(e);
    }
    var plan = { s0: s0, tiles: tiles, open: isOpen(st.melds[0]) };
    planUnits(st, plan);
    return plan;
  }
  function afterClaim(st, o) {
    var hand = st.hand.slice();
    o.use.forEach(function (x) { var k = hand.indexOf(x); if (k >= 0) hand.splice(k, 1); });
    var melds = st.melds.map(function (ms, i) { return i === 0 ? ms.concat([o.meld]) : ms; });
    return { hand: hand, drawn: null, melds: melds, discards: st.discards, flowers: st.flowers, roundWind: st.roundWind, seatWind: st.seatWind, dealer: st.dealer, streak: st.streak, wallLeft: st.wallLeft, tenpai: st.tenpai, riskWeight: st.riskWeight, sims: st.sims };
  }
  // 那張牌被打出去了（不叫的話它就在牌河裡）
  function minusTile(st, t) { var s2 = JSON.parse(JSON.stringify(st)); s2.discards[1] = s2.discards[1].concat([t]); return s2; }
  // 要算的工作：不叫（那張被打出去後照常摸牌）、叫了以後打某張、槓了以後補一張
  function planUnits(st, plan) {
    var units = [], m = st.melds[0].length;
    plan.tiles.forEach(function (e) {
      if (!e.opts.length) return;
      units.push({ key: 'p' + e.tile, kind: 'pass', t: e.tile, cost: plan.open ? 1 : 0.4 });
      e.opts.forEach(function (o, oi) {
        if (o.kind === 'kong') { units.push({ key: 'k' + e.tile + '_' + oi, kind: 'kong', t: e.tile, oi: oi, cost: 1 }); return; }
        var s2 = afterClaim(st, o), c2 = MJ.toCounts(s2.hand), unseen2 = unseenCounts(s2), list = [];
        for (var d = 0; d < 34; d++) if (c2[d]) { c2[d]--; var uk = MJ.ukeire(c2, m + 1, unseen2); list.push({ d: d, s: uk.shanten, uke: uk.count }); c2[d]++; }
        var minS = Math.min.apply(null, list.map(function (x) { return x.s; }));
        o.minS = minS;
        // 叫了向聽數也沒有變少（沒有變快）：不用叫，也不用算
        if (minS >= plan.s0 && !(plan.s0 === 0 && minS === 0)) { o.skip = true; return; }
        var minL = list.filter(function (x) { return x.s === minS; });
        o.cands = minL.slice().sort(function (a, b) { return b.uke - a.uke; }).slice(0, 2);
        var dg = dangerTable(s2), safest = minL.slice().sort(function (a, b) { return dg.perTile[a.d].risk - dg.perTile[b.d].risk; })[0];
        if (safest && o.cands.indexOf(safest) < 0) o.cands.push(safest);
        o.cands.forEach(function (x) { units.push({ key: 'c' + e.tile + '_' + oi + '_' + x.d, kind: 'claim', t: e.tile, oi: oi, d: x.d, cost: 1 }); });
      });
    });
    plan.units = units;
  }
  function claimEval(st, keys, sims) {
    var plan = claimPlan(st); if (!plan) return [];
    var out = [], m = st.melds[0].length;
    plan.units.forEach(function (u) {
      if (keys && keys.indexOf(u.key) < 0) return;
      var e = plan.tiles.filter(function (x) { return x.tile === u.t; })[0], r;
      if (u.kind === 'pass') {
        var sp = minusTile(st, u.t), dp = dangerTable(sp), gp = gameParams(sp, dp), tp = [0, dp.opp[1].tenpai, dp.opp[2].tenpai, dp.opp[3].tenpai];
        r = evalDiscard(sp, MJ.toCounts(st.hand), m, gp, dp, { open: plan.open, tp: tp });
      } else {
        var o = e.opts[u.oi], s2 = afterClaim(st, o), d2 = dangerTable(s2), g2 = gameParams(s2, d2), tp2 = [0, d2.opp[1].tenpai, d2.opp[2].tenpai, d2.opp[3].tenpai], c2 = MJ.toCounts(s2.hand);
        if (u.kind === 'kong') r = evalDiscard(s2, c2, m + 1, g2, d2, { open: true, tp: tp2, T: g2.T + 1, extraFan: 1 });
        else { c2[u.d]--; r = evalDiscard(s2, c2, m + 1, g2, d2, { open: true, tp: tp2 }); }
      }
      out.push({ key: u.key, ev: r.ev, pWin: r.pWin, pFast: r.pFast, f: r.f, avgFan: r.avgFan, shanten: r.shanten, uke: r.uke, se: r.se || 0, dir: r.dir, dirFan: r.dirFan });
    });
    return out;
  }
  // 不叫的話，下一次也要打一張：在「打了不會變慢」的牌裡挑最安全的，估它的風險（跟「叫了以後打最好的那張」比才公平）
  function nextRisk(c, m, danger) {
    var list = [];
    for (var t = 0; t < 34; t++) { if (!c[t]) continue; c[t]--; list.push({ t: t, s: MJ.shanten(c, m) }); c[t]++; }
    if (!list.length) return 0;
    var minS = Math.min.apply(null, list.map(function (x) { return x.s; }));
    return Math.min.apply(null, list.filter(function (x) { return x.s === minS; }).map(function (x) { return danger.perTile[x.t].risk; }));
  }
  // 把結果整理成「每張牌：要不要叫、叫了打哪張」；分數跟打牌建議用同一套（最快聽牌＋危險時防守＋番不夠時湊番）
  function claimSummary(st, plan, res) {
    var rw = st.riskWeight == null ? 1.2 : st.riskWeight, m = st.melds[0].length;
    var danger = dangerTable(st), gp = gameParams(st, danger), riskNext = nextRisk(MJ.toCounts(st.hand), m, danger) * gp.df;
    return plan.tiles.map(function (e) {
      var row = { tile: e.tile, ron: e.ron, opts: [], pass: null, best: null, action: 'pass', close: false };
      var p = res['p' + e.tile];
      if (p) row.pass = { ev: p.ev, se: p.se || 0, pWin: p.pWin, score: p.ev - rw * riskNext };
      e.opts.forEach(function (o, oi) {
        var x = { kind: o.kind, use: o.use, meld: o.meld, skip: !!o.skip, minS: o.minS };
        var s2 = afterClaim(st, o), d2 = dangerTable(s2), g2 = gameParams(s2, d2);
        if (o.kind === 'kong') {
          var k = res['k' + e.tile + '_' + oi];
          if (k) { x.ev = k.ev; x.se = k.se || 0; x.pWin = k.pWin; x.score = k.ev - rw * nextRisk(MJ.toCounts(s2.hand), m + 1, d2) * g2.df; }
        } else if (!o.skip) {
          x.cand = [];
          (o.cands || []).forEach(function (cd) {
            var r = res['c' + e.tile + '_' + oi + '_' + cd.d]; if (!r) return;
            var sc = r.ev - rw * d2.perTile[cd.d].risk * g2.df - 0.002 * keepValue(MJ.toCounts(s2.hand), cd.d, s2);
            x.cand.push({ d: cd.d, score: sc, se: r.se || 0 });
            if (x.score == null || sc > x.score) { x.score = sc; x.ev = r.ev; x.se = r.se || 0; x.pWin = r.pWin; x.discard = cd.d; x.pDeal = d2.perTile[cd.d].p; x.shanten = r.shanten; x.uke = r.uke; }
          });
        }
        row.opts.push(x);
      });
      // 比「叫了最好的打法」跟「不叫」：上家打的吃碰槓都可以，下家、對家打的只能碰槓
      function decide(list) {
        var sc = list.filter(function (x) { return x.score != null; }).sort(function (a, b) { return b.score - a.score; });
        if (!sc.length || !row.pass) return { action: 'pass', best: sc[0] || null, close: false };
        var b = sc[0], band = Math.max(0.03, 0.05 * Math.abs(row.pass.score)) + Math.sqrt((b.se || 0) * (b.se || 0) + (row.pass.se || 0) * (row.pass.se || 0));
        return { action: b.score > row.pass.score + 0.3 * band ? b.kind : 'pass', best: b, close: Math.abs(b.score - row.pass.score) <= band };
      }
      row.up = decide(row.opts);
      row.other = decide(row.opts.filter(function (x) { return x.kind !== 'chi'; }));
      row.best = row.up.best; row.close = row.up.close;
      row.action = e.ron && e.ron.ok ? 'ron' : row.up.action;
      return row;
    });
  }
  return { advise: advise, directions: directions, finish: finish, candidates: candidates, dangerTable: dangerTable, tenpaiProb: tenpaiProb, unseenCounts: unseenCounts, meldTiles: meldTiles, estOppFan: estOppFan,
    claimPlan: claimPlan, claimEval: claimEval, claimSummary: claimSummary, afterClaim: afterClaim, winProb: winProb, gameParams: gameParams };
})();
if (typeof module !== 'undefined') module.exports = AI;
