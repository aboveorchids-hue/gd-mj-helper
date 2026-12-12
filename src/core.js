// ===== 廣東麻雀（新章）小助手：核心引擎 =====
// 牌編碼：0-8 萬、9-17 筒、18-26 索、27-30 東南西北、31-33 中發白；花牌另計數量
var MJ = (function () {
  'use strict';
  var SUITS = ['萬', '筒', '索'];
  var HON = ['東', '南', '西', '北', '中', '發', '白'];
  function tname(t) { return t < 27 ? (t % 9 + 1) + SUITS[(t / 9) | 0] : HON[t - 27]; }
  function isHonor(t) { return t >= 27; }
  function isTerm(t) { return t < 27 && (t % 9 === 0 || t % 9 === 8); }
  function isYao(t) { return t >= 27 || t % 9 === 0 || t % 9 === 8; }
  function suitOf(t) { return t < 27 ? (t / 9) | 0 : 3; }
  function numOf(t) { return t % 9 + 1; }
  function isWind(t) { return t >= 27 && t <= 30; }
  function isDragon(t) { return t >= 31; }
  function zeros() { var a = new Array(34); for (var i = 0; i < 34; i++) a[i] = 0; return a; }
  function toCounts(list) { var c = zeros(); for (var i = 0; i < list.length; i++) c[list[i]]++; return c; }
  function sum(c) { var s = 0; for (var i = 0; i < 34; i++) s += c[i]; return s; }

  // ---------- 向聽數 ----------
  var memo = new Map();
  function shantenStd(c, m) {
    var cc = c.slice(), best = 8;
    function dfs(i, me, ta, pr) {
      while (i < 34 && cc[i] === 0) i++;
      if (i >= 34) {
        var t = Math.min(ta, 4 - me);
        var s = 8 - 2 * me - t - pr;
        if (s < best) best = s;
        return;
      }
      if (cc[i] >= 3) { cc[i] -= 3; dfs(i, me + 1, ta, pr); cc[i] += 3; }
      if (i < 27 && i % 9 <= 6 && cc[i + 1] && cc[i + 2]) { cc[i]--; cc[i + 1]--; cc[i + 2]--; dfs(i, me + 1, ta, pr); cc[i]++; cc[i + 1]++; cc[i + 2]++; }
      if (cc[i] >= 2) {
        cc[i] -= 2;
        if (!pr) dfs(i, me, ta, 1);
        if (me + ta < 4) dfs(i, me, ta + 1, pr);
        cc[i] += 2;
      }
      if (me + ta < 4) {
        if (i < 27 && i % 9 <= 7 && cc[i + 1]) { cc[i]--; cc[i + 1]--; dfs(i, me, ta + 1, pr); cc[i]++; cc[i + 1]++; }
        if (i < 27 && i % 9 <= 6 && cc[i + 2]) { cc[i]--; cc[i + 2]--; dfs(i, me, ta + 1, pr); cc[i]++; cc[i + 2]++; }
      }
      cc[i]--; dfs(i + 1, me, ta, pr); cc[i]++;
    }
    dfs(0, m, 0, 0);
    return best;
  }
  var KNIT = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]];
  function knitTiles(p) { // p[s]=該花色用 147(0)/258(1)/369(2)
    var r = [];
    for (var s = 0; s < 3; s++) for (var k = 0; k < 3; k++) r.push(s * 9 + p[s] + k * 3);
    return r;
  }
  function shanten(c, m) {
    var key = c.join('') + m;
    var v = memo.get(key);
    if (v !== undefined) return v;
    var s = shantenStd(c, m);
    if (m === 0) {
      var pairs = 0, kinds = 0, yk = 0, yp = 0;
      for (var i = 0; i < 34; i++) {
        if (c[i] >= 1) kinds++;
        if (c[i] >= 2) pairs++;
        if (isYao(i) && c[i] >= 1) { yk++; if (c[i] >= 2) yp = 1; }
      }
      s = Math.min(s, 6 - pairs + Math.max(0, 7 - kinds));
      s = Math.min(s, 13 - yk - yp);
      for (var q = 0; q < 6; q++) {
        var kt = knitTiles(KNIT[q]), cnt = 0;
        for (var j = 0; j < 9; j++) if (c[kt[j]]) cnt++;
        var cnt2 = cnt;
        for (var h = 27; h < 34; h++) if (c[h]) cnt2++;
        s = Math.min(s, 13 - cnt2); // 十三不靠
      }
    }
    if (m <= 1) { // 組合龍
      for (var q2 = 0; q2 < 6; q2++) {
        var kt2 = knitTiles(KNIT[q2]), rest = c.slice(), k2 = 0;
        for (var j2 = 0; j2 < 9; j2++) if (rest[kt2[j2]]) { rest[kt2[j2]]--; k2++; }
        if (k2 >= 6) s = Math.min(s, shantenStd(rest, m + 3) + (9 - k2));
      }
    }
    if (memo.size > 300000) memo.clear();
    memo.set(key, s);
    return s;
  }

  // 進張：13 張手牌 → 哪些牌能降低向聽
  function ukeire(c, m, unseen) {
    var s0 = shanten(c, m), list = [], total = 0;
    for (var t = 0; t < 34; t++) {
      if (c[t] >= 4) continue;
      c[t]++;
      var s1 = shanten(c, m);
      c[t]--;
      if (s1 < s0) { var n = unseen ? unseen[t] : 4 - c[t]; if (n > 0) { list.push(t); total += n; } }
    }
    return { shanten: s0, tiles: list, count: total };
  }

  // ---------- 拆牌 ----------
  function decompose(c, need) {
    var res = [], cc = c.slice(), sets = [];
    function rec(i) {
      while (i < 34 && cc[i] === 0) i++;
      if (i >= 34) { if (sets.length === need) res.push(sets.slice()); return; }
      if (sets.length >= need) return;
      if (cc[i] >= 3) { cc[i] -= 3; sets.push({ k: 'trip', tile: i }); rec(i); sets.pop(); cc[i] += 3; }
      if (i < 27 && i % 9 <= 6 && cc[i + 1] && cc[i + 2]) {
        cc[i]--; cc[i + 1]--; cc[i + 2]--; sets.push({ k: 'seq', tile: i }); rec(i); sets.pop(); cc[i]++; cc[i + 1]++; cc[i + 2]++;
      }
    }
    var out = [];
    for (var p = 0; p < 34; p++) {
      if (cc[p] < 2) continue;
      cc[p] -= 2; res = []; rec(0); cc[p] += 2;
      for (var r = 0; r < res.length; r++) out.push({ pair: p, sets: res[r] });
    }
    return out;
  }
  function isComplete(c, m) { return shanten(c, m) === -1; }

  // ---------- 番種 ----------
  var FAN = {
    '四方大發': 40, '大四喜': 40, '大三元': 40, '綠一色': 40, '九蓮寶燈': 40, '四槓': 40, '連七對': 40, '十三么': 40, '天和': 40, '地和': 40, '人和': 40,
    '清么九': 20, '小四喜': 20, '小三元': 20, '字一色': 20, '四暗刻': 20, '一色雙龍會': 20, '一色四同順': 20, '一色四節高': 20,
    '清一色': 10, '七對': 10, '混么九': 10, '三槓': 10, '全雙刻': 10, '一色四步高': 10, '一色三同順': 10, '一色三節高': 10, '全大': 10, '全中': 10, '全小': 10, '七星不靠': 10,
    '清龍': 7, '三色雙龍會': 7, '一色三步高': 7, '全帶五': 7, '三同刻': 7, '三暗刻': 7, '十三不靠': 7, '組合龍': 7, '大於五': 7, '小於五': 7, '三風刻': 7,
    '碰碰和': 5, '混一色': 5, '花龍': 5, '推不倒': 5, '三色三同順': 5, '三色三節高': 5, '三色三步高': 5, '五門齊': 5, '全求人': 5, '不求人': 5, '雙暗槓': 5, '雙箭刻': 5, '無番和': 5, '妙手回春': 5, '海底撈月': 5, '槓上開花': 5, '搶槓和': 5,
    '門前清': 3, '平和': 3, '斷么': 3, '全帶么': 3, '圈風刻': 3, '門風刻': 3, '和絕張': 3, '四歸一': 3, '雙同刻': 3, '雙暗刻': 3, '暗槓': 3, '雙明槓': 3,
    '一般高': 1, '喜相逢': 1, '連六': 1, '老少副': 1, '幺九刻': 1, '箭刻': 1, '明槓': 1, '缺一門': 1, '無字': 1, '邊張': 1, '坎張': 1, '單釣將': 1, '自摸': 1
  };
  // 不重複計：成立左邊番種時，右邊必然成立的番種不另計
  var EXCL = {
    '大四喜': ['圈風刻', '門風刻', '三風刻', '碰碰和', '幺九刻', '小四喜'],
    '四方大發': ['大四喜', '圈風刻', '門風刻', '三風刻', '碰碰和', '幺九刻', '小四喜'],
    '大三元': ['雙箭刻', '箭刻', '小三元'],
    '綠一色': ['混一色', '清一色'],
    '九蓮寶燈': ['清一色', '門前清', '不求人', '無字', '缺一門', '幺九刻'],
    '四槓': ['三槓', '雙明槓', '雙暗槓', '明槓', '暗槓', '單釣將', '碰碰和'],
    '連七對': ['清一色', '七對', '門前清', '不求人', '單釣將', '無字', '缺一門'],
    '十三么': ['五門齊', '門前清', '不求人', '單釣將', '混么九', '全帶么'],
    '清么九': ['碰碰和', '幺九刻', '全帶么', '無字', '混么九', '雙同刻', '三同刻'],
    '小四喜': ['三風刻', '幺九刻'],
    '小三元': ['雙箭刻', '箭刻'],
    '字一色': ['碰碰和', '全帶么', '幺九刻', '混么九', '缺一門'],
    '四暗刻': ['門前清', '不求人', '碰碰和', '三暗刻', '雙暗刻'],
    '一色雙龍會': ['平和', '七對', '清一色', '一般高', '老少副', '無字', '缺一門'],
    '一色四同順': ['一色三同順', '一色三節高', '四歸一', '一般高', '七對'],
    '一色四節高': ['一色三同順', '一色三節高', '碰碰和'],
    '清一色': ['無字', '缺一門'],
    '七對': ['門前清', '不求人', '單釣將'],
    '混么九': ['碰碰和', '幺九刻', '全帶么'],
    '三槓': ['雙明槓', '雙暗槓', '明槓', '暗槓'],
    '全雙刻': ['碰碰和', '斷么', '無字'],
    '一色四步高': ['一色三步高'],
    '一色三同順': ['一色三節高', '一般高'],
    '一色三節高': ['一色三同順'],
    '全大': ['無字', '大於五'], '全中': ['無字', '斷么'], '全小': ['無字', '小於五'],
    '七星不靠': ['五門齊', '不求人', '門前清', '十三不靠', '單釣將'],
    '三色雙龍會': ['喜相逢', '老少副', '無字', '平和'],
    '全帶五': ['斷么'],
    '三同刻': ['雙同刻'],
    '三暗刻': ['雙暗刻'],
    '十三不靠': ['五門齊', '不求人', '門前清', '單釣將'],
    '大於五': ['無字'], '小於五': ['無字'],
    '三風刻': [],
    '混一色': ['缺一門'],
    '推不倒': ['缺一門'],
    '全求人': ['單釣將'],
    '不求人': ['門前清', '自摸'],
    '雙暗槓': ['暗槓', '雙暗刻'],
    '雙箭刻': ['箭刻'],
    '妙手回春': ['自摸'],
    '槓上開花': ['自摸'],
    '搶槓和': ['和絕張'],
    '平和': ['無字'],
    '斷么': ['無字'],
    '雙明槓': ['明槓']
  };

  // 多組牌組合番（就高不就低＋套算一次）
  function comboCandidates(sets, pair) {
    var cands = [], n = sets.length;
    var seqIdx = [], tripIdx = [];
    for (var i = 0; i < n; i++) { if (sets[i].k === 'seq') seqIdx.push(i); else if (sets[i].tile < 27) tripIdx.push(i); }
    function S(i) { return suitOf(sets[i].tile); }
    function N(i) { return numOf(sets[i].tile); }
    function add(name, idx) { cands.push({ name: name, val: FAN[name], idx: idx.slice().sort() }); }
    function combos(arr, k, f) {
      var cur = [];
      (function go(st) {
        if (cur.length === k) { f(cur.slice()); return; }
        for (var a = st; a < arr.length; a++) { cur.push(arr[a]); go(a + 1); cur.pop(); }
      })(0);
    }
    function sortedNums(idx) { return idx.map(N).sort(function (a, b) { return a - b; }); }
    function arith(ns, d) { for (var q = 1; q < ns.length; q++) if (ns[q] - ns[q - 1] !== d) return false; return true; }
    function allSameSuit(idx) { for (var q = 1; q < idx.length; q++) if (S(idx[q]) !== S(idx[0])) return false; return true; }
    function allDiffSuit(idx) { var u = {}; for (var q = 0; q < idx.length; q++) u[S(idx[q])] = 1; return Object.keys(u).length === idx.length; }
    // 4 組順子
    if (seqIdx.length === 4) {
      var ns = sortedNums(seqIdx);
      if (allSameSuit(seqIdx)) {
        if (arith(ns, 0)) add('一色四同順', seqIdx);
        else if (arith(ns, 1) || arith(ns, 2)) add('一色四步高', seqIdx);
        if (ns.join() === '1,1,7,7' && pair < 27 && suitOf(pair) === S(seqIdx[0]) && numOf(pair) === 5) add('一色雙龍會', seqIdx);
      }
      // 三色雙龍會
      if (ns.join() === '1,1,7,7' && pair < 27 && numOf(pair) === 5) {
        var bySuit = {};
        seqIdx.forEach(function (i) { (bySuit[S(i)] = bySuit[S(i)] || []).push(N(i)); });
        var ks = Object.keys(bySuit);
        if (ks.length === 2 && ks.indexOf(String(suitOf(pair))) < 0 && bySuit[ks[0]].sort().join() === '1,7' && bySuit[ks[1]].sort().join() === '1,7') add('三色雙龍會', seqIdx);
      }
    }
    combos(seqIdx, 3, function (idx) {
      var ns = sortedNums(idx);
      if (allSameSuit(idx)) {
        if (arith(ns, 0)) add('一色三同順', idx);
        else if (arith(ns, 1) || arith(ns, 2)) add('一色三步高', idx);
        if (ns.join() === '1,4,7') add('清龍', idx);
      } else if (allDiffSuit(idx)) {
        if (ns.join() === '1,4,7') add('花龍', idx);
        if (arith(ns, 0)) add('三色三同順', idx);
        if (arith(ns, 1)) add('三色三步高', idx);
      }
    });
    combos(seqIdx, 2, function (idx) {
      var a = sets[idx[0]], b = sets[idx[1]];
      if (S(idx[0]) === S(idx[1])) {
        var d = Math.abs(N(idx[0]) - N(idx[1]));
        if (d === 0) add('一般高', idx);
        if (d === 3) add('連六', idx);
        if (d === 6) add('老少副', idx);
      } else if (a.tile % 9 === b.tile % 9) add('喜相逢', idx);
    });
    // 刻子類
    if (tripIdx.length === 4 && allSameSuit(tripIdx) && arith(sortedNums(tripIdx), 1)) add('一色四節高', tripIdx);
    combos(tripIdx, 3, function (idx) {
      var ns = sortedNums(idx);
      if (allSameSuit(idx) && arith(ns, 1)) add('一色三節高', idx);
      if (allDiffSuit(idx) && arith(ns, 1)) add('三色三節高', idx);
      if (allDiffSuit(idx) && arith(ns, 0)) add('三同刻', idx);
    });
    combos(tripIdx, 2, function (idx) {
      if (S(idx[0]) !== S(idx[1]) && N(idx[0]) === N(idx[1])) add('雙同刻', idx);
    });
    return cands;
  }
  function subsetOf(a, b) { for (var i = 0; i < a.length; i++) if (b.indexOf(a[i]) < 0) return false; return true; }
  function bestCombos(cands) {
    var best = { total: 0, list: [] };
    var chosen = [];
    function dfs(used, total) {
      if (total > best.total) best = { total: total, list: chosen.slice() };
      for (var i = 0; i < cands.length; i++) {
        var c = cands[i];
        if (chosen.indexOf(c) >= 0) continue;
        var fresh = 0, old = 0;
        for (var q = 0; q < c.idx.length; q++) { if (used[c.idx[q]]) old++; else fresh++; }
        if (!fresh || old > 1) continue; // 套算一次：要帶進新牌組，且只能跟已算過的牌組搭配一次
        var bad = false;
        for (var j = 0; j < chosen.length; j++) if (subsetOf(c.idx, chosen[j].idx) || subsetOf(chosen[j].idx, c.idx)) { bad = true; break; }
        if (bad) continue; // 不拆開重組、就高不就低
        chosen.push(c);
        var u2 = used.slice(); c.idx.forEach(function (x) { u2[x] = 1; });
        dfs(u2, total + c.val);
        chosen.pop();
      }
    }
    dfs([0, 0, 0, 0], 0);
    return best.list;
  }

  // 等待的牌（13 張狀態）
  function waits(c13, m) {
    var r = [];
    for (var t = 0; t < 34; t++) { if (c13[t] >= 4) continue; c13[t]++; if (shanten(c13, m) === -1) r.push(t); c13[t]--; }
    return r;
  }

  // 整手牌的牌型番（只看牌的集合）
  function tileFans(allTiles, F) {
    var suits = {}, hon = false, yaoOnly = true, termOnly = true, noYao = true;
    var tc = zeros();
    allTiles.forEach(function (t) {
      tc[t]++;
      if (t >= 27) hon = true; else suits[suitOf(t)] = 1;
      if (!isYao(t)) { yaoOnly = false; termOnly = false; } else noYao = false;
      if (t >= 27) termOnly = false;
    });
    var ns = Object.keys(suits).length;
    if (!hon && ns === 1) F('清一色');
    if (hon && ns === 1) F('混一色');
    if (hon && ns === 0) F('字一色');
    if (allTiles.every(function (t) { return [19, 20, 21, 23, 25, 32].indexOf(t) >= 0; })) F('綠一色');
    if (ns === 2) F('缺一門');
    if (!hon) F('無字');
    if (noYao) F('斷么');
    if (termOnly) F('清么九');
    else if (yaoOnly && hon && ns > 0) F('混么九');
    if (!hon) {
      var nums = allTiles.map(numOf);
      var all = function (f) { return nums.every(f); };
      if (all(function (x) { return x >= 7; })) F('全大');
      else if (all(function (x) { return x >= 4 && x <= 6; })) F('全中');
      else if (all(function (x) { return x <= 3; })) F('全小');
      if (all(function (x) { return x >= 6; })) F('大於五');
      else if (all(function (x) { return x <= 4; })) F('小於五');
    }
    var TBD = [9, 10, 11, 12, 13, 16, 17, 19, 21, 22, 23, 25, 26, 33];
    if (allTiles.every(function (t) { return TBD.indexOf(t) >= 0; })) F('推不倒');
    return tc;
  }

  function finalize(fans, noChicken) { // noChicken：不算「無番和」（規劃打法時用：無番和太容易被一個小番破壞）
    // fans: {name:count}
    Object.keys(fans).sort(function (a, b) { return FAN[b] - FAN[a]; }).forEach(function (n) {
      if (!fans[n]) return; // 已被更高番種排除的，不再去排除別人
      (EXCL[n] || []).forEach(function (x) { if (x !== n) delete fans[x]; });
    });
    var list = [], total = 0;
    Object.keys(fans).forEach(function (n) { if (fans[n] > 0) { list.push([n, FAN[n], fans[n]]); total += FAN[n] * fans[n]; } });
    if (total === 0 && !noChicken) { list.push(['無番和', 5, 1]); total = 5; }
    list.sort(function (a, b) { return b[1] - a[1]; });
    return { fan: total, list: list };
  }

  function situational(ctx, fans, menzen) {
    function F(n, k) { fans[n] = (fans[n] || 0) + (k || 1); }
    if (ctx.selfDraw) {
      if (menzen) F('不求人');
      F('自摸');
      if (ctx.haitei) F('妙手回春');
      if (ctx.rinshan) F('槓上開花');
    } else {
      if (menzen) F('門前清');
      if (ctx.haitei) F('海底撈月');
      if (ctx.chankan) F('搶槓和');
    }
    if (ctx.lastTile) F('和絕張');
    if (ctx.tianhe) F('天和');
    if (ctx.dihe) F('地和');
    if (ctx.renhe) F('人和');
  }

  // 主函數：算一手胡牌的番
  // ctx: {hand:[牌...](暗牌含胡的那張), melds:[{type:'chi'|'pon'|'mkong'|'akong', tile}], winTile, selfDraw,
  //       seatWind 0-3, roundWind 0-3, lastTile, haitei, rinshan, chankan, tianhe, dihe, renhe}
  function scoreHand(ctx) {
    var c = Array.isArray(ctx.hand) && ctx.hand.length === 34 && ctx.counts ? ctx.hand : toCounts(ctx.hand);
    var melds = ctx.melds || [];
    var m = melds.length;
    if (shanten(c, m) !== -1) return null;
    var openMelds = melds.filter(function (x) { return x.type !== 'akong'; }).length;
    var menzen = openMelds === 0;
    var allTiles = [];
    for (var i = 0; i < 34; i++) for (var k = 0; k < c[i]; k++) allTiles.push(i);
    melds.forEach(function (x) {
      if (x.type === 'chi') allTiles.push(x.tile, x.tile + 1, x.tile + 2);
      else { var n = (x.type === 'pon') ? 3 : 4; for (var q = 0; q < n; q++) allTiles.push(x.tile); }
    });
    var c13 = c.slice(); c13[ctx.winTile]--;
    var wl = waits(c13, m);
    var uniqueWait = wl.length === 1;
    var best = null;
    function consider(r) { if (r && (!best || r.fan > best.fan)) best = r; }

    // ---- 特殊牌型 ----
    if (m === 0) {
      // 十三么
      var yk = 0; for (i = 0; i < 34; i++) if (isYao(i) && c[i]) yk++;
      if (yk === 13 && sum(c) === 14) { var f0 = { '十三么': 1 }; situational(ctx, f0, true); consider(finalize(f0, ctx.noChicken)); }
      // 七對
      var pairs = 0; for (i = 0; i < 34; i++) pairs += (c[i] / 2) | 0;
      var odd = false; for (i = 0; i < 34; i++) if (c[i] % 2) odd = true;
      if (pairs === 7 && !odd) {
        var f1 = { '七對': 1 };
        var tc = tileFans(allTiles, function (n) { f1[n] = (f1[n] || 0) + 1; });
        for (i = 0; i < 34; i++) if (c[i] === 4) f1['四歸一'] = (f1['四歸一'] || 0) + 1;
        // 連七對
        for (var s = 0; s < 3; s++) for (var st = 0; st <= 2; st++) {
          var ok = true; for (var q = 0; q < 7; q++) if (c[s * 9 + st + q] !== 2) ok = false;
          if (ok) f1['連七對'] = 1;
        }
        var g = c.filter(function (x) { return x; }).length;
        situational(ctx, f1, true);
        consider(finalize(f1, ctx.noChicken));
      }
      // 十三不靠 / 七星不靠
      if (sum(c) === 14 && c.every(function (x) { return x <= 1; })) {
        for (var p = 0; p < 6; p++) {
          var kt = knitTiles(KNIT[p]), good = true, kn = 0;
          for (i = 0; i < 27; i++) if (c[i]) { if (kt.indexOf(i) < 0) good = false; else kn++; }
          if (!good) continue;
          var hn = 0; for (i = 27; i < 34; i++) hn += c[i];
          var f2 = {};
          if (hn === 7) f2['七星不靠'] = 1; else f2['十三不靠'] = 1;
          if (kn === 9) f2['組合龍'] = 1;
          situational(ctx, f2, true);
          consider(finalize(f2, ctx.noChicken));
        }
      }
    }
    // 組合龍＋一組＋將
    if (m <= 1) {
      for (var p2 = 0; p2 < 6; p2++) {
        var kt2 = knitTiles(KNIT[p2]), rest = c.slice(), okk = true;
        kt2.forEach(function (t) { if (rest[t]) rest[t]--; else okk = false; });
        if (!okk) continue;
        var ds = decompose(rest, 1 - m);
        ds.forEach(function (d) {
          var f3 = { '組合龍': 1 };
          var allSets = d.sets.map(function (x) { return x; });
          melds.forEach(function (x) { allSets.push({ k: x.type === 'chi' ? 'seq' : 'trip', tile: x.tile }); });
          tileFans(allTiles, function (n) { if (['缺一門', '無字', '混一色', '清一色', '斷么'].indexOf(n) < 0) f3[n] = (f3[n] || 0) + 1; else if (n === '無字') f3[n] = 1; });
          if (allSets[0].k === 'seq' && d.pair < 27) f3['平和'] = 1;
          var types = {}; allTiles.forEach(function (t) { types[t < 27 ? suitOf(t) : (t < 31 ? 'w' : 'd')] = 1; });
          if (Object.keys(types).length === 5) f3['五門齊'] = 1;
          situational(ctx, f3, menzen);
          consider(finalize(f3, ctx.noChicken));
        });
      }
    }

    // ---- 一般牌型 ----
    var decs = decompose(c, 4 - m);
    decs.forEach(function (d) {
      // 胡牌那張可以歸到哪一組
      var opts = [];
      if (d.pair === ctx.winTile) opts.push({ where: 'pair' });
      d.sets.forEach(function (s, si) {
        if (s.k === 'trip' && s.tile === ctx.winTile) opts.push({ where: si, shape: 'trip' });
        if (s.k === 'seq' && ctx.winTile >= s.tile && ctx.winTile <= s.tile + 2) {
          var pos = ctx.winTile - s.tile, n0 = numOf(s.tile), shape;
          if (pos === 1) shape = 'kan';
          else if ((pos === 2 && n0 === 1) || (pos === 0 && n0 === 7)) shape = 'pen';
          else shape = 'ryan';
          opts.push({ where: si, shape: shape });
        }
      });
      opts.forEach(function (o) {
        var sets = d.sets.map(function (s, si) {
          return { k: s.k, tile: s.tile, conc: !(s.k === 'trip' && o.where === si && !ctx.selfDraw), kong: false, open: false };
        });
        melds.forEach(function (x) {
          sets.push({ k: x.type === 'chi' ? 'seq' : 'trip', tile: x.tile, conc: x.type === 'akong', kong: x.type === 'mkong' || x.type === 'akong', akong: x.type === 'akong', open: x.type !== 'akong' });
        });
        var fans = {};
        function F(n, k) { fans[n] = (fans[n] || 0) + (k || 1); }
        tileFans(allTiles, F);
        var trips = sets.filter(function (s) { return s.k === 'trip'; });
        var seqs = sets.filter(function (s) { return s.k === 'seq'; });
        // 九蓮寶燈
        if (m === 0 && fans['清一色']) {
          var s9 = suitOf(ctx.winTile), pat = [3, 1, 1, 1, 1, 1, 1, 1, 3], okj = true;
          for (var q = 0; q < 9; q++) if (c13[s9 * 9 + q] !== pat[q]) okj = false;
          if (okj) F('九蓮寶燈');
        }
        if (trips.length === 4) F('碰碰和');
        var hasYao = function (s) { return s.k === 'trip' ? isYao(s.tile) : (numOf(s.tile) === 1 || numOf(s.tile) === 7); };
        if (isYao(d.pair) && sets.every(hasYao)) F('全帶么');
        var has5 = function (s) { return s.tile < 27 && (s.k === 'trip' ? numOf(s.tile) === 5 : numOf(s.tile) >= 3 && numOf(s.tile) <= 5); };
        if (d.pair < 27 && numOf(d.pair) === 5 && sets.every(has5)) F('全帶五');
        if (trips.length === 4 && d.pair < 27 && numOf(d.pair) % 2 === 0 && trips.every(function (s) { return s.tile < 27 && numOf(s.tile) % 2 === 0; })) F('全雙刻');
        var types = {}; sets.forEach(function (s) { types[s.tile < 27 ? suitOf(s.tile) : (s.tile < 31 ? 'w' : 'd')] = 1; });
        types[d.pair < 27 ? suitOf(d.pair) : (d.pair < 31 ? 'w' : 'd')] = 1;
        if (Object.keys(types).length === 5) F('五門齊');
        if (seqs.length === 4 && d.pair < 27) F('平和');
        if (openMelds === 4 && !ctx.selfDraw && o.where === 'pair') F('全求人');
        // 四歸一
        var tc2 = toCounts(allTiles);
        for (var t = 0; t < 34; t++) if (tc2[t] === 4 && !sets.some(function (s) { return s.kong && s.tile === t; })) F('四歸一');
        // 暗刻
        var an = trips.filter(function (s) { return s.conc; }).length;
        if (an === 4) F('四暗刻'); else if (an === 3) F('三暗刻'); else if (an === 2) F('雙暗刻');
        // 槓
        var mk = sets.filter(function (s) { return s.kong && !s.akong; }).length, ak = sets.filter(function (s) { return s.akong; }).length;
        if (mk + ak === 4) F('四槓');
        else if (mk + ak === 3) F('三槓');
        else if (ak === 2) F('雙暗槓');
        else if (mk === 2) F('雙明槓');
        else { if (ak) F('暗槓', ak); if (mk) F('明槓', mk); }
        // 風、箭
        var windT = trips.filter(function (s) { return isWind(s.tile); });
        var dragT = trips.filter(function (s) { return isDragon(s.tile); });
        if (windT.length === 4) F(d.pair === 32 ? '四方大發' : '大四喜'); // 四方大發＝大四喜＋發作將
        else if (windT.length === 3 && isWind(d.pair)) F('小四喜');
        else if (windT.length === 3) F('三風刻');
        if (dragT.length === 3) F('大三元');
        else if (dragT.length === 2 && isDragon(d.pair)) F('小三元');
        else if (dragT.length === 2) F('雙箭刻');
        else if (dragT.length === 1) F('箭刻');
        var yj = 0;
        trips.forEach(function (s) {
          var tt = s.tile;
          var rw = 27 + ctx.roundWind, sw = 27 + ctx.seatWind;
          if (tt === rw) F('圈風刻');
          if (tt === sw) F('門風刻');
          if (isTerm(tt)) yj++;
          else if (isWind(tt) && tt !== rw && tt !== sw && windT.length < 3) yj++;
        });
        if (yj) F('幺九刻', yj);
        // 組合番
        bestCombos(comboCandidates(sets, d.pair)).forEach(function (x) { F(x.name); });
        // 聽牌形狀
        if (uniqueWait) {
          if (o.where === 'pair') F('單釣將');
          else if (o.shape === 'kan') F('坎張');
          else if (o.shape === 'pen') F('邊張');
        }
        situational(ctx, fans, menzen);
        var r = finalize(fans, ctx.noChicken);
        consider(r);
      });
    });
    return best;
  }

  // 起糊判斷：番數（不含花）＋莊家最多 1 番 ≥ 3
  function dealerBonus(streak) { return 1 + Math.min(9, streak || 0); }
  function qualifies(fan, isDealer) { return fan + (isDealer ? 1 : 0) >= 3; }

  return {
    tname: tname, isHonor: isHonor, isYao: isYao, isTerm: isTerm, suitOf: suitOf, numOf: numOf, zeros: zeros, toCounts: toCounts, sum: sum,
    shanten: shanten, shantenStd: shantenStd, ukeire: ukeire, waits: waits, decompose: decompose, scoreHand: scoreHand, FAN: FAN, dealerBonus: dealerBonus, qualifies: qualifies
  };
})();
if (typeof module !== 'undefined') module.exports = MJ;
