// ===== 進攻模擬＋防守風險＋綜合建議 =====
var AI = (function () {
  'use strict';
  // state: {hand:[], drawn:null|t, melds:[[{type,tile}]x4], discards:[[]x4], flowers:[4], roundWind, seatWind, dealer(座位0-3), streak, wallLeft, tenpai:[null|0..1 x4], riskWeight, sims}
  // 座位：0 我、1 下家、2 對家、3 上家

  function meldTiles(x) {
    if (x.tile == null) { // 對手的吃碰看不清楚：看得清的那幾張算看得到（你自己改過的、讀得出來的、或至少他拿走的那張）
      if (x.ts) return x.ts.filter(function (t) { return t != null; });
      if (x.seen) return x.seen.slice();
      return x.got != null ? [x.got] : [];
    }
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
  // 桌面上看得到的（四家牌河＋四家吃碰，不含自己的暗牌）：和絕張要其他三張都在桌面上
  function tableCounts(st) {
    var v = MJ.zeros();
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
  function oppTurn(st, s) { return Math.max((st.discards[s] || []).length, (st.discN && st.discN[s]) || 0); } // 被吃碰拿走的牌也算（打過幾張）
  function tenpaiProb(st, s) {
    if (st.tenpai && st.tenpai[s] != null) return st.tenpai[s];
    var turn = oppTurn(st, s), melds = (st.melds[s] || []).length;
    if (13 - 3 * melds <= 1) return 0.95; // 四組吃碰：手上只剩一張，一定在等
    var base = 1 / (1 + Math.exp(-(turn - 10) / 2.2)) * 0.75; // 第 6 巡約 10%、第 10 巡約 38%、第 14 巡約 64%
    var p = base + melds * 0.12 * (turn >= 4 ? 1 : 0.5);
    if (melds >= 3) p = Math.max(p, 0.7);
    if (st.wallLeft != null && st.wallLeft < 24) p += (24 - Math.max(0, st.wallLeft)) / 24 * 0.08; // 牌快摸完了：大家都比較可能聽了
    // 後半段還在打中張生牌（3–7、桌上還沒人打過）：多半已經聽了在硬打
    var d = st.discards[s] || [];
    if (turn >= 8 && d.length >= 3) {
      var tb = tableCounts(st), push = 0;
      for (var i = d.length - 3; i < d.length; i++) { var t = d[i]; if (t < 27 && MJ.numOf(t) >= 3 && MJ.numOf(t) <= 7 && tb[t] <= 1) push++; }
      p += Math.min(2, push) * 0.04;
    }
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

  // ---------- 對手推測：這家如果已經聽牌，手上可能是什麼牌 ----------
  // 從還沒看到的牌抽幾百種「聽牌的手」（配合他的吃碰）。每種都用遊戲的算番規則算：等的牌胡了不到 3 番（莊家 2 番）就不算。
  // 證據：他打過的牌附近，手上比較不會有；他剛打掉的牌、他上次打牌後別人打出來他沒胡的牌，幾乎不會是他在等的（沒有振聽，但胡得到他就會胡）。
  function oppWind(st, s) { return (st.seatWind + s) % 4; }
  function hashRng(str) {
    var h = 2166136261 >>> 0;
    for (var i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
    var a = h || 1;
    return function () { a = (a + 0x6D2B79F5) >>> 0; var t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  }
  function pickW(ws, tot, rnd) { var x = rnd() * tot; for (var i = 0; i < ws.length; i++) { x -= ws[i]; if (x < 0) return i; } return ws.length - 1; }
  function allowAll() { return true; }
  // 從牌堆 u 拿一組（順子或刻子）放進手牌 c
  function takeSet(u, c, rnd, allow, pungMul, chowOK) {
    var ws = [], ids = [], tot = 0, t, w;
    if (chowOK) for (var q = 0; q < 3; q++) for (var r = 0; r < 7; r++) {
      t = q * 9 + r; if (!allow(t)) continue;
      w = u[t] * u[t + 1] * u[t + 2]; if (w > 0) { ws.push(w); ids.push(t); tot += w; }
    }
    if (pungMul > 0) for (t = 0; t < 34; t++) {
      if (u[t] < 3 || !allow(t)) continue;
      w = (u[t] === 4 ? 4 : 1) * pungMul; ws.push(w); ids.push(100 + t); tot += w;
    }
    if (!tot) return false;
    var id = ids[pickW(ws, tot, rnd)];
    if (id >= 100) { t = id - 100; u[t] -= 3; c[t] += 3; } else { u[id]--; u[id + 1]--; u[id + 2]--; c[id]++; c[id + 1]++; c[id + 2]++; }
    return true;
  }
  function takePair(u, c, rnd, allow, distinct) {
    var ws = [], ids = [], tot = 0;
    for (var t = 0; t < 34; t++) { if (u[t] < 2 || !allow(t) || (distinct && c[t])) continue; var w = u[t] * (u[t] - 1) / 2; ws.push(w); ids.push(t); tot += w; }
    if (!tot) return false;
    var x = ids[pickW(ws, tot, rnd)]; u[x] -= 2; c[x] += 2; return true;
  }
  function takeOne(u, c, rnd, allow, distinct) {
    var ws = [], ids = [], tot = 0;
    for (var t = 0; t < 34; t++) { if (!u[t] || !allow(t) || (distinct && c[t])) continue; ws.push(u[t]); ids.push(t); tot += u[t]; }
    if (!tot) return false;
    var x = ids[pickW(ws, tot, rnd)]; u[x]--; c[x]++; return true;
  }
  // 兩張的搭子：兩面（23～78）、坎張（13～79）、邊張（12、89）
  function takeTaatsu(u, c, rnd, allow, kind) {
    var ws = [], ids = [], tot = 0, dd = kind === 'kan' ? 2 : 1;
    for (var t = 0; t < 27; t++) {
      var r = t % 9;
      var ok = kind === 'ryan' ? r >= 1 && r <= 6 : kind === 'kan' ? r <= 6 : (r === 0 || r === 7);
      if (!ok || !allow(t) || !allow(t + dd)) continue;
      var w = u[t] * u[t + dd]; if (w > 0) { ws.push(w); ids.push(t); tot += w; }
    }
    if (!tot) return false;
    var x = ids[pickW(ws, tot, rnd)]; u[x]--; u[x + dd]--; c[x]++; c[x + dd]++; return true;
  }
  var SHAPES = ['ryan', 'kan', 'pen', 'shan', 'tanki'], SHAPE_W = [0.42, 0.14, 0.07, 0.19, 0.18];
  // 一手聽牌：need 組面子要湊（四組減掉吃碰），手上 3×need+1 張
  function buildHand(u, c, rnd, need, kind, allow, pungMul, chowOK) {
    if (kind === 'qd') { for (var i = 0; i < 6; i++) if (!takePair(u, c, rnd, allow, true)) return false; return takeOne(u, c, rnd, allow, true); }
    var shape = need === 0 ? 'tanki' : kind === 'pung' ? (rnd() < 0.6 ? 'shan' : 'tanki') : SHAPES[pickW(SHAPE_W, 1, rnd)];
    var nSets = shape === 'tanki' ? need : need - 1;
    for (var j = 0; j < nSets; j++) if (!takeSet(u, c, rnd, allow, pungMul, chowOK)) return false;
    if (shape === 'tanki') return takeOne(u, c, rnd, allow, false);
    if (!takePair(u, c, rnd, allow, false)) return false;
    if (shape === 'shan') return takePair(u, c, rnd, allow, true);
    return takeTaatsu(u, c, rnd, allow, shape);
  }
  // 看不清的吃碰：照他拿走的那張猜是哪一組
  function sampleMeld(u, rnd, x) {
    var seen = meldTiles(x); // 看得清的那幾張（已經不在牌堆裡了）
    if (seen.length) {
      var opts = [], ws = [], tot = 0, g = seen[0];
      var tryMeld = function (type, tile, three, w) { // 這組三張扣掉看得到的，剩下的從牌堆拿
        var rest = three.slice();
        for (var i = 0; i < seen.length; i++) { var j = rest.indexOf(seen[i]); if (j < 0) return; rest.splice(j, 1); }
        var need = {}; rest.forEach(function (t) { need[t] = (need[t] || 0) + 1; });
        if (!Object.keys(need).every(function (t) { return u[t] >= need[t]; })) return;
        rest.forEach(function (t) { w *= u[t] / 4; });
        opts.push({ type: type, tile: tile, use: rest }); ws.push(w); tot += w;
      };
      tryMeld('pon', g, [g, g, g], 1.2);
      if (g < 27) for (var a = g - 2; a <= g; a++) if (a >= 0 && ((a / 9) | 0) === ((g / 9) | 0) && a % 9 <= 6) tryMeld('chi', a, [a, a + 1, a + 2], 2);
      if (!tot) return null;
      var o = opts[pickW(ws, tot, rnd)]; o.use.forEach(function (t) { u[t]--; });
      return { type: o.type, tile: o.tile };
    }
    var c = MJ.zeros(); if (!takeSet(u, c, rnd, allowAll, 3, true)) return null;
    for (var t = 0; t < 34; t++) { if (c[t] === 3) return { type: 'pon', tile: t }; if (c[t]) return { type: 'chi', tile: t }; }
    return null;
  }
  // 他大概在做什麼（抽樣的比例）：門清多半是一般牌；吃碰過的，同一門的多半做混一色／清一色，全是碰的可能做碰碰和
  function oppStyles(st, s) {
    var ms = st.melds[s] || [], open = ms.some(function (x) { return x.type !== 'akong'; });
    var pmz = isPMZ(st);
    if (!open) return pmz ? [{ k: 'gen', w: 0.92 }, { k: 'suit', w: 0.08, suit: null, hon: false }] : [{ k: 'gen', w: 0.86 }, { k: 'suit', w: 0.08, suit: null, hon: false }, { k: 'qd', w: 0.06 }];
    var suits = {}, hon = false, allPung = true;
    ms.forEach(function (x) {
      var t = x.tile != null ? x.tile : x.got;
      if (x.type === 'chi' || x.tile == null) allPung = false;
      if (t == null) return;
      if (t >= 27) hon = true; else suits[MJ.suitOf(t)] = 1;
    });
    var ks = Object.keys(suits).map(Number), res = [];
    if (ks.length <= 1) res.push({ k: 'suit', w: pmz ? 0.15 : 0.4, suit: ks.length ? ks[0] : null, hon: hon }); // 跑馬仔沒有番：不太會刻意做一色
    if (allPung && !pmz) res.push({ k: 'pung', w: 0.2 }); // 跑馬仔不能吃，副露本來就全是碰：不代表在做碰碰和
    res.push({ k: 'gen', w: 1 - res.reduce(function (a, x) { return a + x.w; }, 0) });
    return res;
  }
  // 他上次打牌之後，別人打出來的牌（他都沒胡）；再前一次到上次之間的（那時手牌只差一張）
  function passedTiles(st, s) {
    var tl = st.timeline || [], last = -1, prev = -1;
    for (var i = tl.length - 1; i >= 0; i--) if (tl[i][0] === s) { if (last < 0) last = i; else { prev = i; break; } }
    var since = [], before = [];
    for (i = last + 1; i < tl.length; i++) if (tl[i][0] !== s) since.push(tl[i][1]);
    if (last >= 0) for (i = prev + 1; i < last; i++) if (tl[i][0] !== s) before.push(tl[i][1]);
    return { since: since, before: before };
  }
  // 快速判斷：c 能不能剛好拆成面子（＋一對將）。推測對手時要算很多手，不用完整的向聽計算
  function canSets(c, i) {
    while (i < 34 && !c[i]) i++;
    if (i >= 34) return true;
    if (c[i] >= 3) { c[i] -= 3; var ok = canSets(c, i); c[i] += 3; if (ok) return true; }
    if (i < 27 && i % 9 <= 6 && c[i + 1] && c[i + 2]) { c[i]--; c[i + 1]--; c[i + 2]--; var ok2 = canSets(c, i); c[i]++; c[i + 1]++; c[i + 2]++; if (ok2) return true; }
    return false;
  }
  function isWinShape(c, closed) {
    for (var t = 0; t < 34; t++) if (c[t] >= 2) { c[t] -= 2; var ok = canSets(c, 0); c[t] += 2; if (ok) return true; }
    if (closed) { var pairs = 0; for (t = 0; t < 34; t++) { if (c[t] === 2) pairs++; else if (c[t] === 4) pairs += 2; else if (c[t]) return false; } return pairs === 7; }
    return false;
  }
  function fastWaits(c, closed) {
    var r = [];
    for (var t = 0; t < 34; t++) {
      if (c[t] >= 4) continue;
      var near = c[t] > 0;
      if (!near && t < 27) { var q = t % 9; for (var d = -2; d <= 2 && !near; d++) if (d && q + d >= 0 && q + d <= 8 && c[t + d]) near = true; }
      if (!near) continue;
      c[t]++; if (isWinShape(c, closed)) r.push(t); c[t]--;
    }
    return r;
  }
  // 很快估一手胡牌大約幾番（推測對手用，只看幾個大番）。sure：光這些大番就確定夠三番（門前清、清／混一色、斷么、碰碰和、風刻、雙箭刻、七對）
  function quickFan(c, melds, W, R, closed, qd) {
    var su = [0, 0, 0, 0], yao = false, f = 0, sure = 0, dr = 0, allTrip = true, name = '', big = 0, t;
    var note = function (n, v, isSure) { f += v; if (isSure) sure += v; if (v > big) { big = v; name = n; } };
    var add = function (q, n) { su[q < 27 ? (q / 9) | 0 : 3] += n; if (q >= 27 || q % 9 === 0 || q % 9 === 8) yao = true; };
    for (t = 0; t < 34; t++) if (c[t]) add(t, c[t]);
    var wt = 0, hon = function (q) { if (q === 27 + W) note('門風刻', 3, true); if (q === 27 + R) note('圈風刻', 3, true); if (q >= 31) dr++; else wt++; };
    melds.forEach(function (x) {
      meldTiles(x).forEach(function (q) { add(q, 1); });
      if (x.type === 'chi') allTrip = false; else if (x.tile >= 27) hon(x.tile);
    });
    for (t = 27; t < 34; t++) if (c[t] >= 3) hon(t);
    var dPair = c[31] === 2 || c[32] === 2 || c[33] === 2, wPair = c[27] === 2 || c[28] === 2 || c[29] === 2 || c[30] === 2;
    if (dr === 3) note('大三元', 40, true); else if (dr === 2 && dPair) note('小三元', 20, true); else if (dr === 2) note('雙箭刻', 5, true); else if (dr === 1) note('箭刻', 1, false);
    if (wt === 4) note('大四喜', 40, true); else if (wt === 3 && wPair) note('小四喜', 20, true); else if (wt === 3) note('三風刻', 7, true);
    var ns = (su[0] > 0) + (su[1] > 0) + (su[2] > 0);
    if (ns === 1 && !su[3]) note('清一色', 10, true); else if (ns === 1) note('混一色', 5, true); else if (ns === 0) note('字一色', 20, true);
    if (!yao) note('斷么', 3, true);
    if (qd) note('七對', 10, true);
    if (allTrip && !qd) { var pairs = 0, ok = true; for (t = 0; t < 34; t++) { if (c[t] === 2) pairs++; else if (c[t] && c[t] !== 3) ok = false; } if (ok && pairs === 1) note('碰碰和', 5, true); }
    if (!qd && !su[3]) { var noTrip = true; for (t = 0; t < 27; t++) if (c[t] >= 3) noTrip = false; if (noTrip && melds.every(function (x) { return x.type === 'chi'; })) note('平和', 3, false); }
    if (closed) { f += 3; sure += 3; } // 門前清（不拿來當「在做什麼」的名字）
    return { f: f + 1.5, sure: sure, name: name }; // 1.5：喜相逢、連六、缺一門、坎張之類的小番，平均大約這麼多
  }
  var NOT_SHAPE = { '門前清': 1, '自摸': 1, '不求人': 1, '和絕張': 1, '單釣將': 1, '坎張': 1, '邊張': 1 };
  function topName(list) { for (var i = 0; i < list.length; i++) if (!NOT_SHAPE[list[i][0]]) return list[i][0]; return list.length ? list[0][0] : ''; }
  var MODEL_MEMO = [];
  function oppModel(st, s, u, passed) {
    var ms = st.melds[s] || [], disc = st.discards[s] || [];
    var pmz = isPMZ(st), key = JSON.stringify([s, disc, ms, oppWind(st, s), st.roundWind, st.dealer === s, u, passed, pmz]);
    for (var mi = 0; mi < MODEL_MEMO.length; mi++) if (MODEL_MEMO[mi].k === key) return MODEL_MEMO[mi].m;
    var k = ms.length, need = Math.max(0, 4 - k), open = ms.some(function (x) { return x.type !== 'akong'; });
    var styles = oppStyles(st, s), styleW = styles.map(function (x) { return x.w; }), rnd = hashRng(key);
    var isDealer = st.dealer === s, W = oppWind(st, s), t, i;
    // 他打過的牌：手上留同一張的機會變小、旁邊的牌也小一點
    var hl = []; for (t = 0; t < 34; t++) hl.push(0);
    var sc = [0, 0, 0];
    disc.forEach(function (d) {
      hl[d] += Math.log(0.6);
      if (d < 27) {
        sc[MJ.suitOf(d)]++;
        var r = d % 9;
        [-2, -1, 1, 2].forEach(function (q) { if (r + q >= 0 && r + q <= 8) hl[d + q] += Math.log(Math.abs(q) === 1 ? 0.92 : 0.96); });
      }
    });
    // 他在等這張的證據：剛打掉的、他沒胡的
    var wf = []; for (t = 0; t < 34; t++) wf.push(1);
    disc.forEach(function (d, j) { var back = disc.length - 1 - j; wf[d] = Math.min(wf[d], back === 0 ? 0.08 : back === 1 ? 0.3 : 0.55); });
    passed.before.forEach(function (d) { wf[d] = Math.min(wf[d], 0.5); });
    passed.since.forEach(function (d) { wf[d] = Math.min(wf[d], 0.03); });
    var P = MJ.zeros(), F = MJ.zeros(), tot = 0, totAll = 0, totV = 0, nValid = 0, fanSum = 0, pat = {};
    // 固定的次數（不看時間）：同一個牌局，每次、每個核心算出來都一樣，建議才不會跳來跳去
    var maxTry = open ? 700 : 320, target = 200, exactLeft = 260;
    for (var it = 0; it < maxTry && nValid < target; it++) {
      var uu = u.slice(), melds = [], bad = false;
      for (i = 0; i < ms.length; i++) { var mx = ms[i].tile != null ? ms[i] : sampleMeld(uu, rnd, ms[i]); if (!mx) { bad = true; break; } melds.push(mx); }
      if (bad) continue;
      var sty = styles[pickW(styleW, 1, rnd)], allow = allowAll, pungMul = 3, chowOK = true;
      if (sty.k === 'suit') {
        var X = sty.suit;
        if (X == null) { var sw = sc.map(function (n) { return Math.exp(-0.3 * n); }); X = pickW(sw, sw[0] + sw[1] + sw[2], rnd); }
        var hon = sty.hon || rnd() < 0.5;
        allow = (function (X, hon) { return function (q) { return q < 27 ? ((q / 9) | 0) === X : hon; }; })(X, hon);
      } else if (sty.k === 'pung') { chowOK = false; pungMul = 1; }
      var c = MJ.zeros();
      if (!buildHand(uu, c, rnd, need, sty.k, allow, pungMul, chowOK)) continue;
      var lw = 0; for (t = 0; t < 34; t++) if (c[t]) lw += c[t] * hl[t];
      var wt = Math.exp(lw), waits = fastWaits(c, k === 0 && !pmz), valid = [], closed = !open;
      if (pmz) waits.forEach(function (w) { valid.push({ t: w, fan: 1, top: '胡' }); }); // 跑馬仔沒有番數門檻：聽了就能胡
      for (i = 0; i < waits.length && !pmz; i++) {
        var w = waits[i]; c[w]++;
        var qf = quickFan(c, melds, W, st.roundWind, closed, sty.k === 'qd');
        if (MJ.qualifies(qf.sure, isDealer)) valid.push({ t: w, fan: qf.f, top: qf.name }); // 大番就夠三番：不用細算
        else if (!closed && exactLeft-- > 0) { // 吃碰過、又沒有明顯的大番：用遊戲的算番規則細算（最多細算這麼多次）
          var r = MJ.scoreHand({ hand: c.slice(), counts: true, melds: melds, winTile: w, selfDraw: false, seatWind: W, roundWind: st.roundWind });
          if (r && MJ.qualifies(r.fan, isDealer)) valid.push({ t: w, fan: r.fan, top: topName(r.list) });
        }
        c[w]--;
      }
      totAll += wt;
      if (!valid.length) continue;
      totV += wt;
      for (i = 0; i < valid.length; i++) wt *= wf[valid[i].t]; // 等的牌剛被打出來他卻沒胡：這手不太可能
      nValid++; tot += wt;
      var fs = 0;
      valid.forEach(function (v) { P[v.t] += wt; F[v.t] += wt * v.fan; fs += v.fan; pat[v.top] = (pat[v.top] || 0) + wt / valid.length; });
      fanSum += wt * fs / valid.length;
    }
    var m = { n: nValid, validFrac: totAll > 0 ? Math.min(1, totV / totAll) : 0, pw: [], fan: [], meanFan: tot > 0 ? fanSum / tot : 0, pattern: null, share: 0 };
    for (t = 0; t < 34; t++) { m.pw.push(tot > 0 ? P[t] / tot : 0); m.fan.push(P[t] > 0 ? F[t] / P[t] : 0); }
    Object.keys(pat).forEach(function (n) { if (tot > 0 && pat[n] / tot > m.share) { m.share = pat[n] / tot; m.pattern = n; } });
    MODEL_MEMO.unshift({ k: key, m: m }); if (MODEL_MEMO.length > 24) MODEL_MEMO.pop();
    return m;
  }

  // 每張牌的放槍機率、放槍平均賠幾番。base：吃碰前後只差一張的情況，沿用同一份推測（省時間）；light：只要聽牌機率
  var REF_LOSS = 9; // 「一般大小」的一手（門清＋平和左右、含花）：放槍賠這麼多算 1 倍
  var DT_MEMO = [];
  function dangerTable(st, base, light) {
    var unseen = unseenCounts(st);
    var pmz = isPMZ(st);
    var key = base || light ? null : JSON.stringify([pmz, st.discards, st.melds.slice(1), st.flowers, st.roundWind, st.seatWind, st.dealer, st.streak, st.discN || null, (st.timeline || []).slice(-24), st.wallLeft, st.tenpai || null, unseen]);
    if (key) for (var mi = 0; mi < DT_MEMO.length; mi++) if (DT_MEMO[mi].k === key) return DT_MEMO[mi].v;
    var res = { opp: [], perTile: [] }, db = MJ.dealerBonus(st.streak);
    for (var s = 1; s <= 3; s++) {
      var tp = tenpaiProb(st, s), ps = passedTiles(st, s), ws = [], tot = 0, t;
      for (t = 0; t < 34; t++) { ws[t] = waitWeight(st, s, t, unseen); tot += ws[t]; }
      var heurFan = pmz ? 1 : estOppFan(st, s), extra = pmz ? 0 : (st.flowers[s] || 0) + (st.dealer === s || st.dealer === 0 ? db : 0); // 跑馬仔：放槍一律賠 1 底
      var model = light ? null : base ? base.opp[s].model : (tp >= 0.04 ? oppModel(st, s, unseen, ps) : null);
      var open = (st.melds[s] || []).some(function (x) { return x.type !== 'akong'; });
      if (model && open && model.n) tp *= 0.6 + 0.4 * model.validFrac; // 吃碰過、又很難湊到三番：聽了也不一定能胡
      var a = model ? Math.min(1, model.n / 60) : 0, pw = [], fan = [], since = {};
      ps.since.forEach(function (x) { since[x] = 1; });
      for (t = 0; t < 34; t++) {
        var ph = tot > 0 ? Math.min(0.9, 2.2 * ws[t] / tot * 3) : 0;
        if (since[t]) ph *= 0.03;
        pw[t] = a * (model ? model.pw[t] : 0) + (1 - a) * ph;
        fan[t] = pmz ? 1 : model && model.fan[t] > 0 ? a * model.fan[t] + (1 - a) * heurFan : heurFan;
      }
      var meanFan = pmz ? 1 : model && model.n ? a * model.meanFan + (1 - a) * heurFan : heurFan;
      var loss = meanFan + extra;
      var waitsTop = [];
      for (t = 0; t < 34; t++) if (pw[t] >= 0.08) waitsTop.push({ t: t, p: pw[t] });
      waitsTop.sort(function (x, y) { return y.p - x.p; });
      res.opp[s] = { tenpai: tp, fan: pmz ? 0 : Math.round(meanFan + (st.flowers[s] || 0)), loss: loss, threat: pmz ? tp : tp * loss / REF_LOSS, pw: pw, fanAt: fan, extra: extra, w: ws, tot: tot,
        tendency: suitTendency(st, s), model: model, pattern: model && model.share >= 0.3 ? model.pattern : null, waits: waitsTop.slice(0, 5), passed: ps.since };
    }
    for (var t2 = 0; t2 < 34; t2++) {
      var miss = 1, risk = 0;
      for (var s2 = 1; s2 <= 3; s2++) {
        var o = res.opp[s2], pd = o.tenpai * o.pw[t2];
        miss *= 1 - pd;
        risk += pd * (o.fanAt[t2] + o.extra);
      }
      res.perTile[t2] = { p: Math.min(0.95, 1 - miss), risk: risk };
    }
    if (key) { DT_MEMO.unshift({ k: key, v: res }); if (DT_MEMO.length > 12) DT_MEMO.pop(); }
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
    var haz = 0.02, maxTp = 0, maxThreat = 0, threatSeat = 1;
    for (var s = 1; s <= 3; s++) {
      haz += danger.opp[s].tenpai * 0.12; maxTp = Math.max(maxTp, danger.opp[s].tenpai);
      var th = danger.opp[s].threat != null ? danger.opp[s].threat : danger.opp[s].tenpai;
      if (th > maxThreat) { maxThreat = th; threatSeat = s; }
    }
    // 有人可能聽牌了才開始顧防守：聽牌機率 25% 以下完全不管，65% 以上全力防
    var df = Math.max(0, Math.min(1, (maxTp - 0.25) / 0.4));
    return { unseen: unseen, N: Math.max(1, N), T: Math.max(1, Math.floor(st.wallLeft / 4)), haz: Math.min(0.35, haz), maxTp: maxTp, maxThreat: maxThreat, threatSeat: threatSeat, df: df };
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
    if (open) add({ name: '已夠番', fan: 0, rate: 1, sh: MJ.shanten, noMenzen: true }); // 吃碰的牌已經有番（例如碰了門風）：怎麼湊都行
    // 單一個字牌刻子：門風刻、圈風刻各 3 番、箭刻 1 番（已經碰了的算在 bonus 裡）
    var hasPon = function (t) { return ms.some(function (x) { return x.type !== 'chi' && x.tile === t; }); };
    var sw = 27 + st.seatWind, rwd = 27 + st.roundWind;
    if (!hasPon(sw)) add({ name: '門風刻', fan: 3 + (sw === rwd ? 3 : 0), rate: 0.5, sh: reqPattern({ trips: [sw] }, ms) });
    if (rwd !== sw && !hasPon(rwd)) add({ name: '圈風刻', fan: 3, rate: 0.5, sh: reqPattern({ trips: [rwd] }, ms) });
    [31, 32, 33].forEach(function (dg) { if (!hasPon(dg)) add({ name: '箭刻', fan: 1, rate: 0.5, sh: reqPattern({ trips: [dg] }, ms) }); });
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
    if (isPMZ(st)) return []; // 跑馬仔沒有番數：不用看牌型
    var all = st.hand.slice(); if (st.drawn != null) all.push(st.drawn);
    var m = st.melds[0].length, n = all.length + 3 * m;
    if (n !== 13 && n !== 14) return null;
    var c = MJ.toCounts(all), danger = dangerTable(st, null, true), gp = gameParams(st, danger), defs = liveDefs(st, c, m), best = {};
    var consider = function (c13, d) { dirAttack(st, c13, m, gp, defs).list.forEach(function (x) { var b = best[x.name]; if (!b || x.ev > b.ev) { x.discard = d; best[x.name] = x; } }); };
    if (n === 14) { for (var t = 0; t < 34; t++) if (c[t]) { c[t]--; consider(c, t); c[t]++; } } else consider(c, null);
    var dl = st.dealer === 0 ? 1 : 0; // 最快過三番：只列夠三番的方向，最快的排前面
    return Object.keys(best).map(function (k) { var x = best[k]; return { name: x.name, fan: x.fan, shanten: x.s, uke: x.uke, discard: x.discard, p: x.p, ev: x.ev }; })
      .filter(function (x) { return x.fan + dl >= 3; }).sort(function (a, b) { return a.shanten - b.shanten || b.uke - a.uke || b.fan - a.fan; });
  }
  var TSUMO_SHARE = 0.35; // 只有自摸才夠三番的聽牌：算 0.35 張（胡牌裡大約這麼多是自摸）
  // ---------- 最快過三番：有效向聽（離「能胡三番以上的聽牌」還差幾步）＋有效進張 ----------
  // 聽牌時：哪幾張胡了夠三番（放槍夠＝1 張，只有自摸才夠＝0.35 張）
  function validWaits(st, c13, m, unseen, memo) {
    var key = 'v' + c13.join(''), hit = memo && memo.get(key); if (hit) return hit;
    var W = 0, WR = 0, FW = 0, tiles = [], detail = [], hand = toList(c13), fl = st.flowers[0] || 0, tb = tableCounts(st);
    for (var w = 0; w < 34; w++) {
      var u = unseen[w]; if (!u || c13[w] >= 4) continue;
      c13[w]++;
      if (MJ.shanten(c13, m) === -1) {
        // 規劃時不靠「無番和」：吃碰後完全沒番的牌，只要多一個小番（缺一門、邊張…）就變成不夠番
        var base = { hand: hand.concat([w]), melds: st.melds[0], winTile: w, seatWind: st.seatWind, roundWind: st.roundWind, lastTile: tb[w] === 3, noChicken: true };
        var ron = winValue(st, Object.assign({ selfDraw: false }, base), fl), tsu = winValue(st, Object.assign({ selfDraw: true }, base), fl);
        var k = ron && ron.ok ? 1 : tsu && tsu.ok ? TSUMO_SHARE : 0;
        if (k) { W += u * k; if (k === 1) WR += u; FW += u * k * (ron && ron.ok ? ron.fan : tsu.fan); tiles.push(w); }
        detail.push({ t: w, n: u, how: ron && ron.ok ? 'ron' : tsu && tsu.ok ? 'tsumo' : 'no', fan: ron ? ron.fan : tsu ? tsu.fan : 0 }); // 每張等的牌：還剩幾張、能不能胡
      }
      c13[w]--;
    }
    var r = { W: W, WR: WR, FW: FW, fan: W ? FW / W : 0, tiles: tiles, detail: detail }; // FW：能胡的張數 × 胡了幾番（聽牌的好壞）
    if (memo) memo.set(key, r);
    return r;
  }
  // 摸一張、打一張就能變成夠三番的聽牌：哪些牌摸到有用（all：連不會讓一般向聽變少的牌也試，聽牌但番不夠時用）
  function oneStep(st, c13, m, unseen, memo, all) {
    var key = 'o' + (all ? 1 : 0) + c13.join(''), hit = memo && memo.get(key); if (hit) return hit;
    var U = 0, Q = 0, WW = 0, tiles = [];
    for (var x = 0; x < 34; x++) {
      var u = unseen[x]; if (!u || c13[x] >= 4) continue;
      c13[x]++;
      if (all || MJ.shanten(c13, m) <= 0) {
        var best = null;
        for (var d = 0; d < 34; d++) {
          if (!c13[d] || d === x) continue;
          c13[d]--;
          // 摸到這張後聽哪一種：「能胡的張數 × 番數」最多的
          if (MJ.shanten(c13, m) === 0) { var vw = validWaits(st, c13, m, unseen, memo); if (vw.WR > 0 && (!best || vw.FW > best.FW || (vw.FW === best.FW && vw.W > best.W))) best = vw; }
          c13[d]++;
        }
        if (best) { U += u; Q += u * best.FW; WW += u * best.W; tiles.push(x); }
      }
      c13[x]--;
    }
    // Q：每張能聽牌的牌「剩幾張 × 聽牌後的（能胡張數×番數）」加起來 ≈ 進張 × 聽牌後平均能胡幾張 × 平均幾番
    var r = { U: U, Q: Q, win: U ? WW / U : 0, fan: WW ? Q / WW : 0, tiles: tiles };
    if (memo) memo.set(key, r);
    return r;
  }
  // 離聽牌還遠：看三番以上、跟吃碰合得來的牌型（方向），取最快的；有效進張＝會讓這些最快牌型變快的牌
  function dirValid(st, c13, m, unseen, defs) {
    var isDealer = st.dealer === 0, best = null;
    defs.forEach(function (d) {
      if (d.fan + (isDealer ? 1 : 0) < 3) return;
      var c = c13.map(function (n, t) { return d.keep(t) ? n : 0; }), s0 = d.sh(c, m);
      if (best && s0 > best.vs) return;
      var tiles = [];
      for (var t = 0; t < 34; t++) {
        if (!d.keep(t) || !unseen[t] || c[t] >= 4) continue;
        c[t]++; if (d.sh(c, m) < s0) tiles.push(t); c[t]--;
      }
      var e = { vs: s0, tiles: tiles, fan: d.fan, name: d.name };
      if (!best || s0 < best.vs) best = { vs: s0, set: {}, list: [] };
      tiles.forEach(function (t) { best.set[t] = 1; });
      best.list.push(e);
    });
    if (!best) return { vs: 8, uke: 0, tiles: [], fan: 0, target: '—' };
    var ts = Object.keys(best.set).map(Number), uke = ts.reduce(function (a, t) { return a + unseen[t]; }, 0);
    var tops = best.list.map(function (e) { return { e: e, u: e.tiles.reduce(function (a, t) { return a + unseen[t]; }, 0) }; }).sort(function (a, b) { return b.u - a.u || b.e.fan - a.e.fan; });
    var maxFan = Math.max.apply(null, best.list.map(function (e) { return e.fan; }));
    return { vs: best.vs, uke: uke, tiles: ts, fan: maxFan, target: tops[0].e.name };
  }
  // 聽的牌已經全部看得到了（剩 0 張）：列出來給你對照遊戲的糊牌提示
  function deadWaits(c13, m, unseen) {
    var r = [];
    for (var w = 0; w < 34; w++) { if (unseen[w] || c13[w] >= 4) continue; c13[w]++; if (MJ.shanten(c13, m) === -1) r.push({ t: w, n: 0, how: 'dead', fan: 0 }); c13[w]--; }
    return r;
  }
  function validInfo(st, c13, m, unseen, defs, memo) {
    var s = MJ.shanten(c13, m);
    if (s === 0) {
      var vw = validWaits(st, c13, m, unseen, memo);
      if (vw.WR > 0) return { vs: 0, uke: vw.W, q: vw.FW, win: vw.W, tiles: vw.tiles, fan: vw.fan, target: '聽牌', exact: true, s: s, waits: vw.detail.concat(deadWaits(c13, m, unseen)) }; // 要有放槍也夠三番的牌才算聽好（只有自摸夠的，遊戲的糊牌提示會顯示不到三番）
      var o0 = oneStep(st, c13, m, unseen, memo, true); // 聽了但番不夠：換一張變成夠番的聽牌
      if (o0.U > 0) return { vs: 1, uke: o0.U, q: o0.Q, win: o0.win, tiles: o0.tiles, fan: o0.fan, target: '換聽湊番', exact: true, s: s };
    } else if (s === 1) {
      var o1 = oneStep(st, c13, m, unseen, memo, false);
      if (o1.U > 0) return { vs: 1, uke: o1.U, q: o1.Q, win: o1.win, tiles: o1.tiles, fan: o1.fan, target: '一向聽', exact: true, s: s };
    }
    var dv = dirValid(st, c13, m, unseen, defs);
    dv.vs = Math.max(dv.vs, s <= 1 ? 2 : s); dv.s = s;
    return dv;
  }
  // 排序用：有效向聽少的優先。一樣向聽時：聽牌和一向聽比 q（進張 × 聽牌後能胡幾張 × 番數，就是接下來能贏到的番數），
  // 離聽牌更遠的比有效進張、再比番數；最後比較沒用的牌先打
  function rankKey(r) { return -r.vs * 1e7 + (r.q != null ? r.q : r.uke * 10 + Math.min(99, r.fan || 0) * 0.05); }
  function speedScore(r) { return rankKey(r) - (r.keep || 0) * 0.001; }
  // 一張候選牌的評估：c13＝打掉後的手牌
  // ======================== 跑馬仔（st.rule === 'pmz'） ========================
  // 只能碰、槓，不能吃；不用花牌；湊成 4 組＋1 對（或十三么）就能胡，不能胡七對、七星不靠；沒有番數
  // 收分（底）：放槍 1（放槍的人付）；自摸 3（三家各 1）＋抽馬（每中 1 馬再 3）；搶槓 3（被搶的人付，沒有馬）
  // 槓：大明槓 1.5（放槓的人付）、加槓 1.5（三家各 0.5）、暗槓 3（三家各 1）；贏家拿的抽 15%
  function isPMZ(st) { return !!st && st.rule === 'pmz'; }
  var PMZ_RAKE = 0.85, PMZ_MEMO = new Map(), PMZW_MEMO = new Map();
  function pmzShanten(c, m) { // 一般牌型（4 組＋1 對）和十三么，不算七對、七星不靠
    var key = c.join('') + m, v = PMZ_MEMO.get(key);
    if (v !== undefined) return v;
    var sh = MJ.shantenStd(c, m);
    if (m === 0) {
      var yk = 0, yp = 0;
      for (var i = 0; i < 34; i++) if (MJ.isYao(i) && c[i] >= 1) { yk++; if (c[i] >= 2) yp = 1; }
      sh = Math.min(sh, 13 - yk - yp);
    }
    if (PMZ_MEMO.size > 300000) PMZ_MEMO.clear();
    PMZ_MEMO.set(key, sh);
    return sh;
  }
  function pmzWaits(c, m) { // 13 張聽哪些牌
    var key = c.join('') + m, v = PMZW_MEMO.get(key);
    if (v !== undefined) return v;
    var r = [];
    for (var t = 0; t < 34; t++) { if (c[t] >= 4) continue; c[t]++; if (pmzShanten(c, m) === -1) r.push(t); c[t]--; }
    if (PMZW_MEMO.size > 100000) PMZW_MEMO.clear();
    PMZW_MEMO.set(key, r);
    return r;
  }
  function pmzUkeire(c, m, unseen) {
    var s0 = pmzShanten(c, m), list = [], total = 0;
    for (var t = 0; t < 34; t++) {
      if (c[t] >= 4) continue;
      c[t]++; var s1 = pmzShanten(c, m); c[t]--;
      if (s1 < s0) { var n = unseen ? unseen[t] : 4 - c[t]; if (n > 0) { list.push(t); total += n; } }
    }
    return { shanten: s0, tiles: list, count: total };
  }
  function shOf(st) { return isPMZ(st) ? pmzShanten : MJ.shanten; }
  // 中馬的牌：看贏家是莊家的哪一家（莊家／莊家的下家／對家／上家）
  var HORSE = [
    [27, 0, 4, 8, 9, 13, 17, 18, 22, 26],   // 莊家：東、一五九
    [28, 31, 32, 33, 1, 5, 10, 14, 19, 23], // 下家：南、中發白、二六
    [29, 31, 32, 33, 2, 6, 11, 15, 20, 24], // 對家：西、中發白、三七
    [30, 31, 32, 33, 3, 7, 12, 16, 21, 25]  // 上家：北、中發白、四八
  ];
  function horseSet(st, seat) { var d = st.dealer == null ? seat : st.dealer; return HORSE[((seat - d) % 4 + 4) % 4]; }
  // seat 自摸的話平均中幾馬（after：自摸那張之後牌牆還剩幾張）
  function horseHits(st, unseen, seat, after) {
    var set = horseSet(st, seat), N = 0, M = 0;
    for (var t = 0; t < 34; t++) { N += unseen[t]; if (set.indexOf(t) >= 0) M += unseen[t]; }
    var p = N > 0 ? M / N : 40 / 136;
    if (after <= 0) return 1;      // 最後一張自摸：算中 1 馬
    if (after === 1) return 1 + p; // 倒數第二張：先中 1 馬，再看最後一張
    return Math.min(4, after) * p;
  }
  // 我自摸、我胡別人放槍、別人自摸（我要付）各值幾底；贏的錢已扣 15%
  function pmzValues(st, gp) {
    var hits = horseHits(st, gp.unseen, 0, Math.max(0, (st.wallLeft || 0) - 1));
    var Vt = 3 * (1 + hits) * PMZ_RAKE, Vr = PMZ_RAKE;
    return { hits: hits, Vt: Vt, Vr: Vr, Vwin: 0.5 * Vt + 0.5 * Vr, otherTsumo: 1 + 4 * 40 / 136 };
  }
  // 這張打掉後：還差幾步、進張、聽牌等幾張（一向聽時：摸到後打最好的那張，平均聽幾張）、胡率、期望值
  function evalPMZ(st, c13, m, gp, danger, opts) {
    var unseen = gp.unseen, sh = pmzShanten(c13, m), t;
    var r = { vs: sh, shanten: sh, stdShanten: sh, uke: 0, q: null, win: null, waits: null, ukeTiles: [], fan: 0, dir: '', dirFan: 0, exact: true, plans: [] };
    if (sh <= 0) {
      var W = 0, det = [];
      pmzWaits(c13, m).forEach(function (w) { det.push({ t: w, n: unseen[w], how: 'ron', fan: 0 }); W += unseen[w]; });
      r.uke = W; r.q = W; r.win = W; r.waits = det; r.ukeTiles = det.filter(function (x) { return x.n > 0; }).map(function (x) { return x.t; });
    } else {
      var U = 0, Q = 0;
      for (t = 0; t < 34; t++) {
        if (!unseen[t] || c13[t] >= 4) continue;
        c13[t]++;
        if (pmzShanten(c13, m) < sh) {
          U += unseen[t]; r.ukeTiles.push(t);
          if (sh === 1) { // 摸到這張以後打哪張聽最多張
            var bw = 0;
            for (var d = 0; d < 34; d++) {
              if (!c13[d]) continue;
              c13[d]--;
              if (pmzShanten(c13, m) === 0) {
                var Wd = 0; pmzWaits(c13, m).forEach(function (w) { Wd += Math.max(0, unseen[w] - (w === t ? 1 : 0)); });
                if (Wd > bw) bw = Wd;
              }
              c13[d]++;
            }
            Q += unseen[t] * bw;
          }
        }
        c13[t]--;
      }
      r.uke = U;
      if (sh === 1) { r.q = Q; r.win = U > 0 ? Q / U : 0; }
    }
    r.wait = sh === 0 ? r.uke : 0;
    var w0 = sh === 0 ? r.uke : sh === 1 && r.win > 0 ? r.win : 5 * gp.N / 123, pv = pmzValues(st, gp);
    r.pWin = r.pFast = sh < 0 ? 1 : winProb(sh, r.uke, w0, gp, opts.T);
    r.avgFan = 0; r.V = pv.Vwin; r.ev = r.pWin * r.V; r.f = 1; r.se = 0;
    return r;
  }
  // 跑馬仔的打牌順序：先比快（向聽），一樣快的比期望值（胡的機會×胡了平均拿幾底 − 這張放槍要賠的 1 底）；不棄胡
  function finishPMZ(rows, st) {
    rows.forEach(function (r) { r.score = -r.vs * 1e7 + (r.q != null ? r.q : r.uke) * 10; r.evNet = r.ev - (r.riskRaw || 0); });
    var fast = rows.slice().sort(function (a, b) { return b.score - a.score; })[0];
    rows.sort(function (a, b) { return a.vs !== b.vs ? a.vs - b.vs : b.evNet - a.evNet; });
    var top = rows[0];
    top.why = top.tile !== fast.tile && top.pDeal < fast.pDeal - 0.005 ? 'pmzsafe' : 'fast';
    top.fastTile = fast.tile; top.riskOf = fast.pDeal; top.fastDRisk = fast.dRisk; top.foldReason = null; top.fastVs = fast.vs; top.gain = null;
    rows.forEach(function (r) { r.close = r !== top && r.vs === top.vs && r.evNet >= top.evNet - 0.03 * Math.max(1, Math.abs(top.evNet)); });
    return rows;
  }
  // 別人放槍給你：胡（1 底；搶槓 3 底）還是不胡、等自摸？不胡會過水到你下次摸牌
  // before：輪到你摸牌前，還有幾家要打牌（這段時間過水不能胡）
  function pmzSkipEV(st, gp, danger, W, before) {
    var vals = pmzValues(st, gp), N = gp.N, T = gp.T;
    var pt = Math.min(0.5, W / N), pr = Math.min(0.4, W / N * 0.8), h = gp.haz / 3;
    var pD = 0, nn = 0;
    for (var t = 0; t < 34; t++) if (gp.unseen[t]) { pD += danger.perTile[t].p * gp.unseen[t]; nn += gp.unseen[t]; }
    pD = nn ? pD / nn : 0.03;
    var S = 1, ev = 0, o;
    for (o = 0; o < before; o++) { ev -= S * h * 0.5 * vals.otherTsumo; S *= 1 - h; }
    for (var k = 0; k < T; k++) {
      var hk = Math.min(0.15, h * (1 + 0.1 * k)), dk = Math.min(0.3, pD * (1 + 0.1 * k)); // 越後面越多人聽牌：別人胡、我放槍的機會都變大
      ev += S * pt * vals.Vt; S *= 1 - pt;   // 我摸牌：自摸
      ev -= S * dk; S *= 1 - dk;             // 我打牌：放槍
      for (o = 0; o < 3; o++) {             // 三家各打一張：別人胡（一半自摸要我付）、或打出我等的牌（我胡）
        ev -= S * hk * 0.5 * vals.otherTsumo; S *= 1 - hk;
        ev += S * pr * vals.Vr; S *= 1 - pr;
      }
    }
    return ev;
  }
  // 胡還是等自摸：等自摸的期望值要明顯比較高（1.3 倍＋0.1 底）才不胡；seat：誰放槍；rob：搶槓（3 底）
  function pmzRonChoice(row, seat, rob) {
    var pr = row && row.pmzRon; if (!pr) return null;
    var ronV = rob ? pr.rob : pr.ron, sk = pr.skip[seat >= 1 && seat <= 3 ? seat : 1];
    return { skip: sk >= ronV * 1.3 + 0.1, ronV: ronV, skipV: sk, W: pr.W };
  }
  function evalDiscard(st, c13, m, gp, danger, opts) {
    if (isPMZ(st)) return evalPMZ(st, c13, m, gp, danger, opts);
    var defs = opts.defs || liveDefs(st, c13, m);
    var vi = validInfo(st, c13, m, gp.unseen, defs, opts.memo || new Map());
    var r = { vs: vi.vs, shanten: vi.vs, stdShanten: vi.s, uke: vi.uke, q: vi.q, win: vi.win, waits: vi.waits || null, ukeTiles: vi.tiles, fan: vi.fan, dir: vi.target, dirFan: Math.round(vi.fan * 10) / 10, exact: !!vi.exact };
    r.wait = vi.vs === 0 ? vi.uke : 0;
    // 聽牌後等幾張：聽牌時就是現在等的；一向聽時用「摸到後聽牌，平均能胡幾張」；更遠用一般手牌的平均
    var w = vi.vs === 0 ? vi.uke : vi.vs === 1 && vi.win > 0 ? vi.win : 5 * gp.N / 123;
    r.pWin = r.pFast = winProb(vi.vs, vi.uke, w, gp, opts.T);
    r.avgFan = vi.fan; r.V = winValueEst(st, Math.max(3, vi.fan)); r.ev = r.pWin * r.V; r.f = 1; r.se = 0;
    // 這張打掉後的各種做法，各自的胡率、番數、期望值：
    // 一向聽、聽牌時，最快的那條已經實際算過番（就用上面算的），牌型只看慢一步的（清一色、碰碰和…）；
    // 更遠的時候每個夠三番的牌型各算各的（同樣快的、慢一步的），不把「進張最多的」和「番最大的」混在一起
    r.plans = vi.vs <= 1 ? [{ name: vi.target, s: vi.vs, p: r.pWin, fan: vi.fan, v: r.V, ev: r.ev, fast: 1 }] : [];
    if (!opts.noBig) r.plans = r.plans.concat(bigPlans(st, c13, m, gp, defs, vi.vs <= 1 ? vi.vs + 1 : vi.vs, vi.vs + bigCfg(st).steps, opts.T, opts.extraFan));
    return r;
  }
  // 快還是大：比最快的慢最多 steps 步、期望值（胡率×胡牌收分−這張的放槍損失）高 gain% 以上，才改打做大的那張（差一點點照最快，建議不會跳來跳去）
  // 主畫面可以調（st.bigGain：幾 %，st.bigSteps：最多慢幾步）；預設 30%、1 步
  var BIG_MIN = 0.3; // 期望值至少要多這麼多分（很小的數字差 30% 沒有意義）
  function bigCfg(st) {
    var g = st && st.bigGain, k = st && st.bigSteps;
    return { gain: 1 + (g >= 0 ? g : 30) / 100, steps: k >= 1 && k <= 2 ? k : 1 };
  }
  // 夠三番的牌型裡，還差 minS～cap 步的：胡率（照這個牌型能用的牌算）、番數、期望值；同名的只留最好的
  function bigPlans(st, c13, m, gp, defs, minS, cap, T, extraFan) {
    var isDealer = st.dealer === 0, unseen = gp.unseen, best = {};
    defs.forEach(function (d) {
      if (d.fan + (isDealer ? 1 : 0) < 3) return;
      if (d.pre != null && d.pre > cap) return; // 打牌前就差太多了
      var c = c13.map(function (n, t) { return d.keep(t) ? n : 0; }), s0 = d.sh(c, m);
      if (s0 < minS || s0 > cap) return;
      var uke = 0;
      for (var t = 0; t < 34; t++) {
        if (!d.keep(t) || !unseen[t] || c[t] >= 4) continue;
        c[t]++; if (d.sh(c, m) < s0) uke += unseen[t]; c[t]--;
      }
      if (!uke) return;
      var fan = d.fan + (extraFan || 0), p = winProb(s0, uke, s0 === 0 ? uke : 5 * gp.N / 123 * d.rate, gp, T, d.rate), v = winValueEst(st, fan), ev = p * v;
      if (!best[d.name] || ev > best[d.name].ev) best[d.name] = { name: d.name, s: s0, p: p, fan: fan, v: v, ev: ev };
    });
    return Object.keys(best).map(function (k) { return best[k]; });
  }
  // 最快那張要走的那條路：它的胡率是上限，比它慢（或一樣快）的做法，胡率不會算得比它高
  // （估出來比較高，多半是公式把「進張多但比較遠」算得太樂觀）。所以做大的那張只能靠番數贏：番數要大到期望值還高 30%
  function fastRef(f, cap) { var e = planEV(f, cap, 1); return { e: e, p: e.plan ? e.plan.p : (f.pWin || 0) }; }
  // gross：胡率（最多算到最快那條的胡率）× 胡牌收分；ev：再扣掉這張的放槍損失
  function planEV(r, cap, pRef) {
    var b = null, g = 0;
    (r.plans || []).forEach(function (p) { if (p.s > cap) return; var e = Math.min(p.p, pRef) * p.v; if (!b || e > g) { b = p; g = e; } });
    return { plan: b, gross: g, ev: g - (r.riskRaw || 0) };
  }
  // 做大要兩個都成立：①牌本身（不算放槍）期望值高 30% 以上，也就是真的大很多；②扣掉放槍損失後也還高 30% 以上（不會為了做大去打很危險的牌）
  function bigBetter(f, o, gain) {
    if (!(f.gross > 0) || o.gross < gain * f.gross || o.gross - f.gross < BIG_MIN) return false;
    return f.ev > 0 ? o.ev >= gain * f.ev : o.ev > f.ev;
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
    var tsumo = null, pmz = isPMZ(st), SHF = shOf(st);
    if (pmz && st.drawn != null && pmzShanten(c14, m) === -1) {
      var hv = horseHits(st, unseen, 0, Math.max(0, st.wallLeft || 0));
      tsumo = { ok: true, fan: 0, pmz: true, hits: hv, pay: 3 * (1 + hv) * PMZ_RAKE };
    } else if (!pmz && st.drawn != null && MJ.shanten(c14, m) === -1) {
      var last = tableCounts(st)[st.drawn] === 3;
      tsumo = winValue(st, { hand: all, melds: st.melds[0], winTile: st.drawn, selfDraw: true, seatWind: st.seatWind, roundWind: st.roundWind, haitei: st.wallLeft <= 0, lastTile: last }, st.flowers[0] || 0);
      if (tsumo) tsumo.detail = MJ.scoreHand({ hand: all, melds: st.melds[0], winTile: st.drawn, selfDraw: true, seatWind: st.seatWind, roundWind: st.roundWind, haitei: st.wallLeft <= 0, lastTile: last });
    }
    var list = [];
    for (var t = 0; t < 34; t++) if (c14[t] && !banned(st, t)) { c14[t]--; list.push({ tile: t, s: SHF(c14, m) }); c14[t]++; }
    if (!list.length) return { error: '手上的牌都是剛吃碰完不能打的牌' };
    var minS = Math.min.apply(null, list.map(function (x) { return x.s; }));
    if (opts.only) list = list.filter(function (x) { return opts.only.indexOf(x.tile) >= 0; });
    var defs = pmz ? [] : liveDefs(st, c14, m), memo = new Map();
    var rows = list.map(function (x) {
      var c13 = c14.slice(); c13[x.tile]--;
      var near = x.s <= minS + 1;
      var r = evalDiscard(st, c13, m, gp, danger, { open: open, tp: tp, wait: near, defs: defs, memo: memo });
      r.tile = x.tile; r.skipped = false;
      var d = danger.perTile[x.tile];
      r.pDeal = d.p; r.riskRaw = d.risk; r.dRisk = d.risk / REF_LOSS; r.risk = d.risk * gp.df; r.df = gp.df;
      r.keep = keepValue(c14, x.tile, st);
      r.score = speedScore(r); r.maxTp = gp.maxTp; r.maxThreat = gp.maxThreat; r.threatSeat = gp.threatSeat;
      return r;
    });
    var kong = null;
    if (!opts.only) { finish(rows, st); kong = kongAdvice(st, rows); }
    return { rows: rows, danger: danger, tsumo: tsumo, shanten14: SHF(c14, m), unseen: unseen, df: gp.df, open: open, maxTp: gp.maxTp, kong: kong, rule: pmz ? 'pmz' : 'gd' };
  }
  // 剛吃碰完：遊戲不讓打的牌（st.ban）
  function banned(st, t) { return !!(st.ban && st.ban.indexOf(t) >= 0); }

  // ---------- 輪到我：暗槓（手上四張）、加槓（碰了又摸到第四張）要不要槓 ----------
  // 跟明槓同一套：槓了不會變慢就槓（暗槓 3 番、明槓 1 番，還多摸一張）；慢了但番大很多才照做大門檻槓；
  // 不慢、但不槓（留著）的期望值高很多就不槓。加槓那張很危險（可能被搶槓胡）就不加；棄胡中不槓。
  function kongOptions(st) {
    var all = st.hand.slice(); if (st.drawn != null) all.push(st.drawn);
    var c = MJ.toCounts(all), out = [];
    for (var t = 0; t < 34; t++) if (c[t] === 4) out.push({ kind: 'akong', tile: t });
    st.melds[0].forEach(function (x, i) { if (x.type === 'pon' && x.tile != null && c[x.tile] >= 1) out.push({ kind: 'addkong', tile: x.tile, mi: i }); });
    return out;
  }
  function kongAdvice(st, rows) {
    var ks = kongOptions(st);
    if (!ks.length || !rows || !rows.length) return null;
    if (st.folded || rows[0].why === 'fold') return { action: 'none', kind: ks[0].kind, tile: ks[0].tile, why: 'fold' };
    var top = rows[0], fast = rows.filter(function (x) { return x.tile === top.fastTile; })[0] || top;
    var danger = dangerTable(st), m = st.melds[0].length, bc = bigCfg(st);
    var tp = [0, danger.opp[1].tenpai, danger.opp[2].tenpai, danger.opp[3].tenpai];
    var opts = ks.map(function (k) {
      var hand = st.hand.slice(); if (st.drawn != null) hand.push(st.drawn);
      var mine, mm;
      if (k.kind === 'akong') { for (var i = 0; i < 4; i++) hand.splice(hand.indexOf(k.tile), 1); mine = st.melds[0].concat([{ type: 'akong', tile: k.tile }]); mm = m + 1; }
      else { hand.splice(hand.indexOf(k.tile), 1); mine = st.melds[0].map(function (x, i) { return i === k.mi ? { type: 'mkong', tile: k.tile } : x; }); mm = m; }
      var s2 = {}; Object.keys(st).forEach(function (key) { s2[key] = st[key]; });
      s2.hand = hand; s2.drawn = null; s2.melds = [mine].concat(st.melds.slice(1)); s2.ban = null;
      var g2 = gameParams(s2, danger);
      // 槓完馬上補一張（多摸一次）；暗槓 3 番、明槓 1 番（一向聽以內實際算番時已經算進去，牌型那邊另外加）
      var r = evalDiscard(s2, MJ.toCounts(hand), mm, g2, danger, { open: isOpen(mine), tp: tp, T: g2.T + 1, extraFan: k.kind === 'akong' ? 3 : 1 });
      var d = danger.perTile[k.tile];
      r.riskRaw = k.kind === 'addkong' ? d.risk : 0; r.pDeal = k.kind === 'addkong' ? d.p : 0; r.dRisk = r.riskRaw / REF_LOSS; // 加槓：那張可能被搶槓
      return { kind: k.kind, tile: k.tile, r: r };
    });
    if (isPMZ(st)) { // 跑馬仔：暗槓三家各付 1 底、加槓三家各付 0.5 底（被搶槓的話你一個人付 3 底，槓也不算）
      var ref = top.ev - (top.riskRaw || 0), pb = null;
      opts.forEach(function (o) {
        o.bonus = (o.kind === 'akong' ? 3 : 1.5) * PMZ_RAKE;
        o.rob = o.kind === 'addkong' ? danger.perTile[o.tile].p * (3 + o.bonus) : 0;
        o.gain = o.bonus - o.rob + o.r.ev - ref;
        if (!pb || o.gain > pb.gain) pb = o;
      });
      var po = { kind: pb.kind, tile: pb.tile, vs: pb.r.vs, fan: 0, pDeal: pb.kind === 'addkong' ? danger.perTile[pb.tile].p : 0, bonus: pb.bonus, pmz: true };
      if (pb.gain > 0.05) { po.action = pb.kind; po.why = 'pmz'; }
      else { po.action = 'none'; po.why = pb.rob > pb.bonus * 0.5 ? 'chankan' : 'slow'; }
      return po;
    }
    var b = opts.sort(function (x, y) { return rankKey(y.r) - rankKey(x.r); })[0], out = { kind: b.kind, tile: b.tile, vs: b.r.vs, fan: b.r.fan, pDeal: b.r.pDeal };
    // 加槓：那張很危險（聽牌時放槍損失 0.2、其他 0.12 倍一般大小以上）就不加，免得被搶槓
    if (b.kind === 'addkong' && b.r.dRisk > (top.vs === 0 ? RISKY0 : RISKY1)) { out.action = 'none'; out.why = 'chankan'; return out; }
    var go = b.r.vs <= fast.vs;
    if (go) { // 槓不會變慢：不槓（留著）有沒有好很多
      var cap = b.r.vs + bc.steps, fb = fastRef(b.r, cap), eo = planEV(fast, cap, fb.p);
      if (bigBetter(fb.e, eo, bc.gain)) { out.action = 'none'; out.why = 'big'; out.gain = fb.e.ev > 0 ? eo.ev / fb.e.ev : null; return out; }
      out.action = b.kind; out.why = null; return out;
    }
    // 槓了會變慢：番大很多（最多慢 steps 步、期望值高門檻以上）才槓
    var cap2 = fast.vs + bc.steps, fp = fastRef(fast, cap2), ek = planEV(b.r, cap2, fp.p);
    if (bigBetter(fp.e, ek, bc.gain)) { out.action = b.kind; out.why = 'big'; out.gain = fp.e.ev > 0 ? ek.ev / fp.e.ev : null; return out; }
    out.action = 'none'; out.why = 'slow'; return out;
  }

  // 排序；標出「跟第一名差不多」的牌；寫下這次為什麼這樣打（多核心時各自算完再合起來排）
  // 很危險才防守：有人很可能聽牌了（60% 以上），而且我還差兩步以上 → 打最安全的；不然照最快過三番
  var DEFEND_TP = 0.6;
  // 棄胡：來不及了（還差很遠、牌快摸完）或有人很可能聽了、自己還差 2 向聽以上。棄了就一路打安全牌，只有聽牌而且打的牌夠安全才回頭
  var FOLD_WALL = { 2: 36, 3: 48 }, RISKY1 = 0.12, RISKY0 = 0.2, SAFE_BACK = 0.05;
  // maxTh：最危險那家的「聽牌機率 × 放槍要賠的番 ÷ 一般大小」：一般大小的牌就等於聽牌機率；做大牌的提早防、小牌可以多拚
  function foldReason(st, bestVs, maxTh) {
    if (bestVs >= 2 && maxTh >= DEFEND_TP) return 'danger';
    var w = st && st.wallLeft;
    if (w != null && bestVs >= 2 && w <= FOLD_WALL[Math.min(3, bestVs)]) return 'late';
    return null;
  }
  function defending(maxTh, bestVs, st) { return !!(st && st.folded) || !!foldReason(st, bestVs, maxTh); }
  function finish(rows, st) {
    if (isPMZ(st)) return finishPMZ(rows, st);
    if (!rows.length) return rows;
    rows.forEach(function (r) { r.score = speedScore(r); });
    var bestVs = Math.min.apply(null, rows.map(function (r) { return r.vs; })), maxTh = rows[0].maxThreat != null ? rows[0].maxThreat : (rows[0].maxTp || 0);
    var bc = bigCfg(st), fast = rows.slice().sort(function (a, b) { return b.score - a.score; })[0], cap = fast.vs + bc.steps, fr = fastRef(fast, cap), pRef = fr.p;
    rows.forEach(function (r) { var e = r === fast ? fr.e : planEV(r, cap, pRef); r.plan = e.plan; r.evGross = e.gross; r.evNet = e.ev; });
    var fe = fr.e;
    var dr = function (r) { return r.dRisk != null ? r.dRisk : r.pDeal; }; // 放槍風險（乘上會賠多大）
    var bySafe = function (a, b) { return dr(a) - dr(b) || a.pDeal - b.pDeal || b.score - a.score; };
    var why = 'fast', reason = foldReason(st, bestVs, maxTh);
    if (st && st.folded) {
      // 已經棄胡：聽牌了、而且打的那張夠安全才回頭
      var back = rows.filter(function (r) { return r.vs === 0 && dr(r) <= SAFE_BACK; }).sort(function (a, b) { return b.score - a.score; })[0];
      if (back) { rows.sort(function (a, b) { return b.score - a.score; }); rows.splice(rows.indexOf(back), 1); rows.unshift(back); why = 'back'; }
      else { rows.sort(bySafe); why = 'fold'; reason = 'kept'; }
    } else if (reason) { rows.sort(bySafe); why = 'fold'; }
    else {
      rows.sort(function (a, b) { return b.score - a.score; });
      // 快還是大：期望值最高的那張，比最快的高 30% 以上（而且最多慢一步）就改打它
      var big = rows.filter(function (r) { return r !== fast && bigBetter(fe, { gross: r.evGross, ev: r.evNet }, bc.gain); }).sort(function (a, b) { return b.evNet - a.evNet; })[0];
      if (big) { rows.splice(rows.indexOf(big), 1); rows.unshift(big); why = 'big'; }
      var late = (st && st.wallLeft != null && st.wallLeft <= FOLD_WALL[2]) || maxTh >= DEFEND_TP;
      var lim = bestVs === 0 ? RISKY0 : bestVs === 1 && late ? RISKY1 : null;
      if (lim != null && dr(rows[0]) > lim) { // 要打的那張太危險（放槍機率×會賠多大）：改打夠安全的裡面最好的（都不夠安全就打最安全的）
        var ok = rows.filter(function (r) { return dr(r) <= lim; });
        var pick = ok.length ? ok[0] : rows.slice().sort(bySafe)[0];
        rows.splice(rows.indexOf(pick), 1); rows.unshift(pick); why = 'risky';
      }
    }
    var top = rows[0];
    top.why = why === 'fast' ? (top.tile === fast.tile ? 'fast' : 'safe') : why;
    top.foldReason = reason; top.riskOf = fast.pDeal; top.fastTile = fast.tile; top.fastDRisk = dr(fast);
    var fp = fr.e.plan; // 最快那張要走的那條（顯示用）
    top.fastVs = fast.vs; top.fastP = fp ? fp.p : fast.pWin; top.fastFan = fp ? fp.fan : fast.fan; top.fastEV = fast.evNet;
    top.gain = top.why === 'big' && fast.evNet > 0 ? top.evNet / fast.evNet : null;
    rows.forEach(function (r) {
      r.close = r !== top && (top.why === 'big' ? !!(r.plan && top.plan && r.plan.name === top.plan.name && r.plan.s === top.plan.s && r.evNet >= top.evNet * 0.95)
        : top.why === 'fast' && r.vs === top.vs && (top.q != null && r.q != null ? r.q >= top.q * 0.9 : r.uke >= top.uke * 0.9));
    });
    top.fanTie = top.q == null && rows.some(function (r) { return r !== top && r.vs === top.vs && r.uke === top.uke && r.fan < top.fan; });
    top.qNote = top.why === 'fast' && top.q != null && rows.some(function (r) { return r !== top && r.vs === top.vs && r.uke > top.uke + 0.5; }); // 進張不是最多，但聽牌後比較好胡或番比較大
    return rows;
  }
  // 先算出要算哪些牌、大概多重，讓多個背景執行緒平均分工
  function candidates(st) {
    var all = st.hand.slice(); if (st.drawn != null) all.push(st.drawn);
    var c14 = MJ.toCounts(all), m = st.melds[0].length, list = [], open = isOpen(st.melds[0]);
    var SHF = shOf(st);
    for (var t = 0; t < 34; t++) if (c14[t] && !banned(st, t)) { c14[t]--; list.push({ tile: t, s: SHF(c14, m) }); c14[t]++; }
    if (!list.length) return [];
    var minS = Math.min.apply(null, list.map(function (x) { return x.s; }));
    list.forEach(function (x) { x.cost = x.s > minS + 1 ? 0.05 : (open ? (x.s === minS ? 2 : 1) : 0.3) + (x.s === 1 ? 0.5 : 0); });
    return list;
  }

  // ---------- 別人打牌時：要不要糊／槓／碰／吃 ----------
  // 在「等別人打牌」（暗牌＋副露 = 13 張、沒有摸牌）時先算好：每張可能被打出來的牌，叫了值多少、不叫值多少
  // 等別人打牌時：手上這 13 張離「能胡三番以上的聽牌」還差幾步（有效向聽）、有效進張幾張
  function handStatus(st) {
    var m = st.melds[0].length;
    if (st.drawn != null || st.hand.length + 3 * m !== 13) return null;
    var c = MJ.toCounts(st.hand), unseen = unseenCounts(st);
    if (isPMZ(st)) { var gp = gameParams(st, dangerTable(st, null, true)), pr = evalPMZ(st, c, m, gp, null, { T: gp.T }); return { vs: pr.vs, uke: pr.uke, fan: 0, tiles: pr.ukeTiles, waits: pr.waits, pmz: true }; }
    var vi = validInfo(st, c, m, unseen, liveDefs(st, c, m), new Map());
    return { vs: vi.vs, uke: vi.uke, fan: vi.fan, tiles: vi.tiles || null, waits: vi.waits || null };
  }
  function claimPlan(st) {
    var m = st.melds[0].length;
    if (st.drawn != null || st.hand.length + 3 * m !== 13) return null;
    var pmz = isPMZ(st), SHF = shOf(st);
    var c = MJ.toCounts(st.hand), unseen = unseenCounts(st), s0 = SHF(c, m), tb = tableCounts(st);
    var isDealer = st.dealer === 0, db = MJ.dealerBonus(st.streak), fl = st.flowers[0] || 0;
    var tiles = [];
    for (var t = 0; t < 34; t++) {
      if (unseen[t] <= 0) continue; // 四張都看得到了，不會再有人打
      var e = { tile: t, ron: null, opts: [] };
      if (c[t] < 4) {
        c[t]++;
        if (pmz && pmzShanten(c, m) === -1) e.ron = { fan: 0, ok: true, pmz: true, list: [], pay: PMZ_RAKE };
        else if (!pmz && MJ.shanten(c, m) === -1) {
          var r = MJ.scoreHand({ hand: toList(c), melds: st.melds[0], winTile: t, selfDraw: false, seatWind: st.seatWind, roundWind: st.roundWind, lastTile: tb[t] === 3, haitei: st.wallLeft <= 0 });
          if (r) e.ron = { fan: r.fan, ok: MJ.qualifies(r.fan, isDealer), list: r.list, pay: r.fan + fl + (isDealer ? db : 0), payFromDealer: r.fan + fl + db };
        }
        c[t]--;
      }
      if (c[t] >= 2) e.opts.push({ kind: 'pon', use: [t, t], meld: { type: 'pon', tile: t } });
      if (c[t] >= 3) e.opts.push({ kind: 'kong', use: [t, t, t], meld: { type: 'mkong', tile: t } });
      if (t < 27 && !pmz) { // 吃：只有上家打的才能吃（跑馬仔不能吃）
        var n = MJ.numOf(t);
        [[-2, -1], [-1, 1], [1, 2]].forEach(function (d) {
          if (n + d[0] < 1 || n + d[1] > 9) return;
          var a = t + d[0], b = t + d[1];
          if (c[a] && c[b]) e.opts.push({ kind: 'chi', use: [a, b], meld: { type: 'chi', tile: Math.min(a, t) } });
        });
      }
      if (e.ron || e.opts.length) tiles.push(e);
    }
    var plan = { s0: s0, tiles: tiles, open: isOpen(st.melds[0]), base: dangerTable(st) };
    planUnits(st, plan);
    return plan;
  }
  function afterClaim(st, o) {
    var hand = st.hand.slice();
    o.use.forEach(function (x) { var k = hand.indexOf(x); if (k >= 0) hand.splice(k, 1); });
    var melds = st.melds.map(function (ms, i) { return i === 0 ? ms.concat([o.meld]) : ms; });
    return { hand: hand, drawn: null, melds: melds, discards: st.discards, flowers: st.flowers, roundWind: st.roundWind, seatWind: st.seatWind, dealer: st.dealer, streak: st.streak, wallLeft: st.wallLeft, tenpai: st.tenpai, riskWeight: st.riskWeight, sims: st.sims, discN: st.discN, timeline: st.timeline, folded: st.folded, bigGain: st.bigGain, bigSteps: st.bigSteps, rule: st.rule };
  }
  // 那張牌被打出去了（不叫的話它就在牌河裡）
  function minusTile(st, t) { var s2 = JSON.parse(JSON.stringify(st)); s2.discards[1] = s2.discards[1].concat([t]); return s2; }
  // 要算的工作：不叫（那張被打出去後照常摸牌）、叫了以後打某張、槓了以後補一張
  // 吃碰完馬上要打的那一張，遊戲不讓打的牌：剛吃／碰的那種；吃的話還有另一頭（用 2萬3萬 吃 4萬 → 4萬、1萬 都不能打）
  function claimBan(meld, t) {
    if (!meld || t == null) return [];
    if (meld.type === 'pon') return [t];
    if (meld.type !== 'chi') return [];
    var lo = meld.tile, n = MJ.numOf(t), ban = [t];
    if (t === lo && n <= 6) ban.push(t + 3);
    else if (t === lo + 2 && n >= 4) ban.push(t - 3);
    return ban;
  }
  function planUnits(st, plan) {
    var units = [], m = st.melds[0].length;
    plan.tiles.forEach(function (e) {
      if (!e.opts.length) return;
      units.push({ key: 'p' + e.tile, kind: 'pass', t: e.tile, cost: plan.open ? 1 : 0.4 });
      e.opts.forEach(function (o, oi) {
        if (o.kind === 'kong') { units.push({ key: 'k' + e.tile + '_' + oi, kind: 'kong', t: e.tile, oi: oi, cost: 1 }); return; }
        var s2 = afterClaim(st, o), c2 = MJ.toCounts(s2.hand), unseen2 = unseenCounts(s2), list = [], ban = claimBan(o.meld, e.tile);
        var UKF = isPMZ(st) ? pmzUkeire : MJ.ukeire;
        for (var d = 0; d < 34; d++) if (c2[d] && ban.indexOf(d) < 0) { c2[d]--; var uk = UKF(c2, m + 1, unseen2); list.push({ d: d, s: uk.shanten, uke: uk.count }); c2[d]++; }
        if (!list.length) { o.skip = true; return; } // 手上剩的都是不能打的牌：不能這樣叫
        var minS = Math.min.apply(null, list.map(function (x) { return x.s; }));
        o.minS = minS;
        // 叫了向聽數也沒有變少（沒有變快）：不用叫，也不用算
        if (minS > plan.s0) { o.skip = true; return; } // 叫了反而變慢：不用算
        var minL = list.filter(function (x) { return x.s === minS; });
        o.cands = minL.slice().sort(function (a, b) { return b.uke - a.uke; }).slice(0, 3);
        var dg = dangerTable(s2, plan.base), safest = minL.slice().sort(function (a, b) { return dg.perTile[a.d].risk - dg.perTile[b.d].risk; })[0];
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
        var sp = minusTile(st, u.t), dp = dangerTable(sp, plan.base), gp = gameParams(sp, dp), tp = [0, dp.opp[1].tenpai, dp.opp[2].tenpai, dp.opp[3].tenpai];
        r = evalDiscard(sp, MJ.toCounts(st.hand), m, gp, dp, { open: plan.open, tp: tp });
      } else {
        var o = e.opts[u.oi], s2 = afterClaim(st, o), d2 = dangerTable(s2, plan.base), g2 = gameParams(s2, d2), tp2 = [0, d2.opp[1].tenpai, d2.opp[2].tenpai, d2.opp[3].tenpai], c2 = MJ.toCounts(s2.hand);
        if (u.kind === 'kong') r = evalDiscard(s2, c2, m + 1, g2, d2, { open: true, tp: tp2, T: g2.T + 1, extraFan: 1 });
        else { c2[u.d]--; r = evalDiscard(s2, c2, m + 1, g2, d2, { open: true, tp: tp2 }); }
      }
      out.push({ key: u.key, ev: r.ev, pWin: r.pWin, pFast: r.pFast, f: r.f, avgFan: r.avgFan, shanten: r.shanten, uke: r.uke, q: r.q, win: r.win, se: r.se || 0, dir: r.dir, dirFan: r.dirFan, vs: r.vs, fan: r.fan, plans: r.plans });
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
  // 要不要叫：叫了有效向聽變少才叫（槓不會變慢就槓，還多摸一張）；很危險、自己又還遠的時候不叫
  // 快還是大：比較快的那個（叫或不叫）跟另一個比，另一個最多慢一步、期望值高 30% 以上，就選另一個（例如做門清、清一色時不為了快一步去碰小牌）
  function claimChoice(row, list) {
    var sc = list.filter(function (x) { return x.score != null; }).sort(function (a, b) { return b.score - a.score; });
    if (!sc.length || !row.pass) return { action: 'pass', best: sc[0] || null, close: false };
    if (row.pmz) { // 跑馬仔：碰了變快就碰；大明槓放槓的人付 1.5 底：槓了（最多慢一步）少掉的胡牌機會 × 胡了平均拿幾底，比 1.5 底少就槓
      var kb = sc.filter(function (x) { return x.kind === 'kong'; })[0], pb = sc.filter(function (x) { return x.kind === 'pon'; })[0], pv0 = row.pass.vs;
      if (kb && kb.vs <= pv0 + 1 && ((row.pass.pWin || 0) - (kb.pWin || 0)) * (row.vwin || 1) < 1.5 * PMZ_RAKE) return { action: 'kong', best: kb, close: false, why: 'pmzkong' };
      if (pb && pb.vs < pv0) return { action: 'pon', best: pb, close: false };
      return { action: 'pass', best: sc[0], close: false, why: kb ? 'pmzslow' : null };
    }
    var b = sc[0], pv = row.pass.vs, bc = row.big || bigCfg(null);
    if (row.defend) return { action: 'pass', best: b, close: false, why: 'safe' };
    var go = b.kind === 'kong' ? b.vs <= pv : b.vs < pv;
    if (go) { // 叫比較快：不叫（留著做大）有沒有好很多
      var cap = b.vs + bc.steps, fb = fastRef(b, cap), ef = fb.e, eo = planEV(row.pass, cap, fb.p);
      if (bigBetter(ef, eo, bc.gain)) return { action: 'pass', best: b, close: false, why: 'big', gain: ef.ev > 0 ? eo.ev / ef.ev : null, ev: eo.ev, fastEV: ef.ev, plan: eo.plan };
      return { action: b.kind, best: b, close: false };
    }
    // 不叫比較快（或一樣快）：叫了番大很多（最多慢一步）才叫，選期望值最高的叫法
    var cap2 = pv + bc.steps, fp2 = fastRef(row.pass, cap2), ep = fp2.e, pr2 = fp2.p;
    var bb = null, be = null;
    sc.forEach(function (x) { var e = planEV(x, cap2, pr2); if (bigBetter(ep, e, bc.gain) && (!be || e.ev > be.ev)) { bb = x; be = e; } });
    if (bb) return { action: bb.kind, best: bb, close: false, why: 'big', gain: ep.ev > 0 ? be.ev / ep.ev : null, ev: be.ev, fastEV: ep.ev, plan: be.plan };
    return { action: 'pass', best: b, close: false };
  }
  // 把結果整理成「每張牌：要不要叫、叫了打哪張」；分數跟打牌建議用同一套（最快聽牌＋危險時防守＋番不夠時湊番）
  function claimSummary(st, plan, res) {
    var m = st.melds[0].length, danger = dangerTable(st), gp = gameParams(st, danger);
    var key = rankKey; // 跟打牌建議同一套比法
    var passRisk = nextRisk(MJ.toCounts(st.hand), m, danger); // 不叫的話，下一手要打的牌大約多危險
    return plan.tiles.map(function (e) {
      var row = { tile: e.tile, ron: e.ron, opts: [], pass: null, best: null, action: 'pass', close: false };
      var p = res['p' + e.tile];
      if (p) row.pass = { vs: p.vs, uke: p.uke, q: p.q, win: p.win, fan: p.fan, pWin: p.pWin, ev: p.ev, score: key(p), plans: p.plans, riskRaw: passRisk };
      e.opts.forEach(function (o, oi) {
        var x = { kind: o.kind, use: o.use, meld: o.meld, skip: !!o.skip, minS: o.minS };
        if (o.kind === 'kong') {
          var k = res['k' + e.tile + '_' + oi];
          if (k) { x.vs = k.vs; x.uke = k.uke; x.q = k.q; x.win = k.win; x.fan = k.fan; x.pWin = k.pWin; x.score = key(k); x.plans = k.plans; x.riskRaw = passRisk; }
        } else if (!o.skip) {
          var s2 = afterClaim(st, o), d2 = dangerTable(s2, danger);
          (o.cands || []).forEach(function (cd) {
            var r = res['c' + e.tile + '_' + oi + '_' + cd.d]; if (!r) return;
            var sc = key(r) - 0.001 * keepValue(MJ.toCounts(s2.hand), cd.d, s2);
            if (x.score == null || sc > x.score) { x.score = sc; x.vs = r.vs; x.uke = r.uke; x.q = r.q; x.win = r.win; x.fan = r.fan; x.pWin = r.pWin; x.discard = cd.d; x.pDeal = d2.perTile[cd.d].p; x.shanten = r.vs; x.plans = r.plans; x.riskRaw = d2.perTile[cd.d].risk; }
          });
        }
        row.opts.push(x);
      });
      row.defend = !!row.pass && !isPMZ(st) && defending(gp.maxThreat, row.pass.vs, st); row.big = bigCfg(st);
      if (isPMZ(st)) {
        row.pmz = true; row.vwin = pmzValues(st, gp).Vwin;
        if (e.ron && e.ron.ok) { // 胡 or 等自摸：看是誰放槍（輪到你摸牌前還有幾家要打）
          var hc = MJ.toCounts(st.hand), W = 0;
          pmzWaits(hc, m).forEach(function (w) { W += Math.max(0, gp.unseen[w] - (w === e.tile ? 1 : 0)); });
          row.pmzRon = { ron: PMZ_RAKE, rob: 3 * PMZ_RAKE, W: W, skip: [null, pmzSkipEV(st, gp, danger, W, 2), pmzSkipEV(st, gp, danger, W, 1), pmzSkipEV(st, gp, danger, W, 0)] };
        }
      }
      row.up = claimChoice(row, row.opts.filter(function (x) { return isPMZ(st) || x.kind !== 'kong'; })); // 上家打的：廣東只能吃、碰（這個遊戲不能槓上家的牌）；跑馬仔誰打的都能槓
      row.other = claimChoice(row, row.opts.filter(function (x) { return x.kind !== 'chi'; }));
      row.best = row.up.best; row.close = row.up.close;
      row.action = e.ron && e.ron.ok ? 'ron' : row.up.action;
      return row;
    });
  }
  return { handStatus: handStatus, tableCounts: tableCounts, advise: advise, directions: directions, finish: finish, candidates: candidates, dangerTable: dangerTable, tenpaiProb: tenpaiProb, unseenCounts: unseenCounts, meldTiles: meldTiles, estOppFan: estOppFan,
    claimPlan: claimPlan, claimEval: claimEval, claimSummary: claimSummary, claimChoice: claimChoice, claimBan: claimBan, kongAdvice: kongAdvice, isPMZ: isPMZ, pmzValues: pmzValues, pmzRonChoice: pmzRonChoice, afterClaim: afterClaim, winProb: winProb, gameParams: gameParams };
})();
if (typeof module !== 'undefined') module.exports = AI;
