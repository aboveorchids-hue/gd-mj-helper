// 讀牌（綠色牌桌佈景）：輸入整張畫面的像素，輸出讀到的牌局。
// 座標：「遊戲座標」＝錄影裡遊戲視窗的像素（寬 2300），畫面座標＝ox + s × 遊戲座標。
var VISION = (function () {
  var GW = 20, GH = 24, K = 4, NF = GW * GH;
  var TPL = /*VTPL*/null; // {tpl:[{v,l,q}], ...}
  var T = {}; // 每種畫法的範本：[{l, f:Float32Array}]
  var LABELS = ['1m', '2m', '3m', '4m', '5m', '6m', '7m', '8m', '9m', '1p', '2p', '3p', '4p', '5p', '6p', '7p', '8p', '9p', '1s', '2s', '3s', '4s', '5s', '6s', '7s', '8s', '9s', 'E', 'S', 'W', 'N', 'C', 'F', 'P'];
  var LID = {}; LABELS.forEach(function (l, i) { LID[l] = i; }); LID.fl = 34;
  function decodeTpl() {
    if (!TPL) return;
    TPL.tpl.forEach(function (t) {
      var bin = atob(t.q), f = new Float32Array(bin.length), n = 0;
      for (var i = 0; i < bin.length; i++) { var v = bin.charCodeAt(i); if (v > 127) v -= 256; f[i] = v; n += v * v; }
      n = Math.sqrt(n) || 1; for (i = 0; i < f.length; i++) f[i] /= n;
      (T[t.v] = T[t.v] || []).push({ l: LID[t.l], f: f, u: 0 });
    });
    // 自己的吃碰：手牌範本＋吃碰專用範本
    T.HM2 = (T.H || []).concat(T.MH2 || []); // MH2：用新的切法切的吃碰範本（舊的 MH／HM 不再用）
  }
  decodeTpl();
  function addTemplate(v, l, f) { (T[v] = T[v] || []).push({ l: l, f: f, u: 1 }); }

  // ---------- 版面（遊戲座標） ----------
  var SL = []; // [view, key, x, y, w, h]
  (function () {
    var k, g, q, r, c, n;
    for (k = 0; k < 13; k++) SL.push(['H', 'hand' + k, 62 + 152.5 * k, 1427, 142, 200]);
    SL.push(['H', 'drawn', 2082, 1427, 142, 200]);
    for (g = 0; g < 4; g++) {
      for (q = 0; q < 3; q++) SL.push(['M', 'm0_' + g + '_' + q, 78 + 137 * (3 * g + q) + 25 * g, 1424, 131, 154]);
      SL.push(['M', 'm0top_' + g, 215 + 436 * g, 1361, 131, 154]);
    }
    [926, 1018, 834].forEach(function (y, r) { for (c = 0; c < 10; c++) SL.push(['R0', 'r0_' + r + '_' + c, 764 + 76.6 * c, y, 73, 84]); });
    for (k = 0; k < 8; k++) SL.push(['R0', 'f0_' + k, 483 + 76.5 * k, 1112, 73, 84]);
    for (r = 0; r < 3; r++) for (c = 0; c < 6; c++) {
      SL.push(['R', 'r1_' + r + '_' + c, 1718 - 70.2 * c, 678 + 80 * r, 67, 78]);
      SL.push(['R', 'r3_' + r + '_' + c, 504 + 70 * c, 678 + 80 * r, 67, 78]);
    }
    [509, 589, 429].forEach(function (y, r) { for (c = 0; c < 9; c++) SL.push(['R', 'r2_' + r + '_' + c, 1425.5 - 70.2 * c, y, 67, 78]); });
    for (g = 0; g < 4; g++) for (q = 0; q < 3; q++) {
      n = 3 * g + q;
      SL.push(['L', 'm3_' + g + '_' + q, 345 - 13 * n - 7 * g, 359 + 44 * n + 14 * g, 90, 41]);
      SL.push(['Rt', 'm1_' + g + '_' + q, 2113 - 13 * n - 7 * g, 1154 - 44 * n - 14 * g, 90, 41]);
      SL.push(['T', 'm2_' + g + '_' + q, 1562 - 57 * n - 14 * g, 379, 54, 62]);
    }
    for (k = 0; k < 8; k++) {
      SL.push(['L', 'f3_' + k, 416 - 13 * k, 432 + 44 * k, 77, 38]);
      SL.push(['Rt', 'f1_' + k, 2006 + 13 * k, 1067 + 42 * k, 77, 38]);
      SL.push(['T', 'f2_' + k, 1534 - 51 * k, 449, 47, 56]);
    }
    SL.push(['B', 'pop3', 334, 596, 159, 206]); SL.push(['B', 'pop1', 1794, 596, 159, 206]);
    SL.push(['B', 'pop2', 1064, 315, 159, 206]); SL.push(['B', 'pop0', 1064, 965, 159, 206]);
  })();
  var SLK = {}; SL.forEach(function (s) { SLK[s[1]] = s; });
  var ROT = { H: 0, M: 0, R0: 0, R: 0, B: 0, L: 270, Rt: 90, T: 180 };

  // ---------- 像素工具 ----------
  var IMG = null; // {d, w, h}
  var G = { s: 1, ox: 0, oy: 0, ok: false };
  function px(gx) { return G.ox + G.s * gx; }
  function py(gy) { return G.oy + G.s * gy; }
  function at(x, y) { x = x | 0; y = y | 0; if (x < 0) x = 0; else if (x >= IMG.w) x = IMG.w - 1; if (y < 0) y = 0; else if (y >= IMG.h) y = IMG.h - 1; return (y * IMG.w + x) * 4; }
  // 一塊（遊戲座標）裡「白白的牌面」占多少
  function whiteFrac(x, y, w, h, lo) {
    var x0 = px(x), y0 = py(y), x1 = px(x + w), y1 = py(y + h), n = 0, m = 0, d = IMG.d, st = Math.max(1, Math.round((x1 - x0) / 24));
    lo = lo || 175;
    for (var yy = y0; yy < y1; yy += st) for (var xx = x0; xx < x1; xx += st) {
      var i = at(xx, yy), r = d[i], g = d[i + 1], b = d[i + 2], mn = Math.min(r, g, b), mx = Math.max(r, g, b);
      n++; if (mn > lo && mx - mn < 50) m++;
    }
    return n ? m / n : 0;
  }
  function meanRGB(x, y, w, h) {
    var x0 = px(x), y0 = py(y), x1 = px(x + w), y1 = py(y + h), n = 0, R = 0, Gg = 0, B = 0, d = IMG.d, st = Math.max(1, Math.round((x1 - x0) / 16));
    for (var yy = y0; yy < y1; yy += st) for (var xx = x0; xx < x1; xx += st) { var i = at(xx, yy); R += d[i]; Gg += d[i + 1]; B += d[i + 2]; n++; }
    return n ? [R / n, Gg / n, B / n] : [0, 0, 0];
  }
  // 特徵：跟 Python 版一模一樣（20×24 格，每格 4×4 個取樣點；灰階標準化＋兩個顏色差）
  var CELL = new Float32Array(NF * 3);
  function feat(x, y, w, h, rot, sub) {
    var u0 = sub ? sub[0] : 0, v0 = sub ? sub[1] : 0, u1 = sub ? sub[2] : 1, v1 = sub ? sub[3] : 1;
    var X = px(x), Y = py(y), W = w * G.s, H = h * G.s, d = IMG.d, NX = GW * K, NY = GH * K;
    CELL.fill(0);
    for (var j = 0; j < NY; j++) {
      var V = v0 + (v1 - v0) * (j + 0.5) / NY, cj = (j / K) | 0;
      for (var i = 0; i < NX; i++) {
        var U = u0 + (u1 - u0) * (i + 0.5) / NX, sx, sy;
        if (rot === 0) { sx = X + U * W; sy = Y + V * H; }
        else if (rot === 180) { sx = X + (1 - U) * W; sy = Y + (1 - V) * H; }
        else if (rot === 90) { sx = X + V * W; sy = Y + (1 - U) * H; }
        else { sx = X + (1 - V) * W; sy = Y + U * H; }
        var ix = Math.floor(sx), iy = Math.floor(sy);
        if (ix < 0) ix = 0; else if (ix >= IMG.w) ix = IMG.w - 1;
        if (iy < 0) iy = 0; else if (iy >= IMG.h) iy = IMG.h - 1;
        var p = (iy * IMG.w + ix) * 4, c = (cj * GW + ((i / K) | 0)) * 3;
        CELL[c] += d[p]; CELL[c + 1] += d[p + 1]; CELL[c + 2] += d[p + 2];
      }
    }
    var f = new Float32Array(NF * 3), kk = K * K, mean = 0, k;
    for (k = 0; k < NF; k++) { var r = CELL[3 * k] / kk, g = CELL[3 * k + 1] / kk, b = CELL[3 * k + 2] / kk; f[k] = (r + g + b) / 3; f[NF + k] = (r - g) / 64 * 0.7; f[2 * NF + k] = (b - g) / 64 * 0.7; mean += f[k]; }
    mean /= NF; var vr = 0; for (k = 0; k < NF; k++) vr += (f[k] - mean) * (f[k] - mean);
    var sd = Math.sqrt(vr / NF) + 4; for (k = 0; k < NF; k++) f[k] = (f[k] - mean) / sd;
    var nn = 0; for (k = 0; k < 3 * NF; k++) nn += f[k] * f[k]; nn = Math.sqrt(nn) || 1;
    for (k = 0; k < 3 * NF; k++) f[k] /= nn;
    return f;
  }
  // 比對：每種牌取最像的範本；top=頭兩名
  function match(v, f, rowFrom, rowTo, only) {
    var ts = T[v] || [], best = {}, i, k;
    for (i = 0; i < ts.length; i++) {
      var t = ts[i], s = 0;
      if (only && !only(t.l)) continue;
      if (rowFrom || rowTo) { // 只比一部分：上面被箭頭蓋住時比下半部；萬子比上半部的數字
        var a = 0, b = 0, c = 0, o = (rowFrom || 0) * GW, e = (rowTo || GH) * GW;
        for (var ch = 0; ch < 3; ch++) for (k = ch * NF + o; k < ch * NF + e; k++) { a += t.f[k] * f[k]; b += t.f[k] * t.f[k]; c += f[k] * f[k]; }
        s = a / Math.sqrt(b * c + 1e-9);
      } else for (k = 0; k < t.f.length; k++) s += t.f[k] * f[k];
      if (!(t.l in best) || s > best[t.l]) best[t.l] = s;
    }
    var ls = Object.keys(best).map(Number).sort(function (a, b) { return best[b] - best[a]; });
    return { l: ls.length ? ls[0] : -1, s: ls.length ? best[ls[0]] : 0, s2: ls.length > 1 ? best[ls[1]] : 0, all: best };
  }
  // 讀一格：先在原位比，不夠像再上下左右挪一點找
  var SHIFT = { H: [0.06, 0.08], M: [0.05, 0.05], R0: [0.06, 0.06], R: [0.06, 0.06], B: [0.05, 0.05], L: [0.06, 0.1], Rt: [0.06, 0.1], T: [0.07, 0.07] };
  // 自己的吃碰用手牌的範本比（牌面跟手牌一樣，只是比較矮）：框往上多拿一點、下面少拿一點
  // 自己的吃碰：切掉下面灰色和橘色的牌底、左右各多拿一點，跟手牌的牌面才對得上（大小兩種視窗的一萬到七萬、筒、索都試過）
  var SUBM = [-0.03, -0.05, 1.03, 0.85];
  function readSlot(s, opt) {
    var v0 = s[0], x = s[2], y = s[3], w = s[4], h = s[5], rot = ROT[v0], rowFrom = opt && opt.rowFrom;
    var hm = v0 === 'M' && s[1].indexOf('m0top') !== 0; // 槓上面那張還是用原本的吃碰範本
    var v = hm ? 'HM2' : v0, sub = hm ? SUBM : null;
    var f = feat(x, y, w, h, rot, sub), m = match(v, f, rowFrom), best = m, bf = f, bdx = 0, bdy = 0;
    if (m.s < 0.86) {
      var sx = SHIFT[v0][0] * w, sy = SHIFT[v0][1] * h;
      for (var a = -2; a <= 2; a++) for (var b = -2; b <= 2; b++) {
        if (!a && !b) continue;
        var f2 = feat(x + a * sx / 2, y + b * sy / 2, w, h, rot, sub), m2 = match(v, f2, rowFrom);
        if (m2.s > best.s) { best = m2; bf = f2; bdx = a; bdy = b; }
      }
    }
    // 萬子：下面的「萬」都一樣，只比上半部的數字
    if (best.l >= 0 && best.l < 9 && !rowFrom) {
      var cand = Object.keys(best.all).map(Number).filter(function (l) { return l < 9 && best.all[l] > best.s - 0.15; });
      if (cand.length > 1) {
        var fine = match(v, bf, 0, v === 'L' || v === 'Rt' ? 12 : 11, function (l) { return cand.indexOf(l) >= 0; });
        best = { l: fine.l, s: best.all[fine.l], s2: best.s2, all: best.all, fine: fine.s, fine2: fine.s2, fineAll: fine.all };
        best.s2 = Math.max.apply(null, Object.keys(best.all).filter(function (l) { return +l !== fine.l; }).map(function (l) { return best.all[l]; }));
        best.fm = fine.s - fine.s2;
      }
    }
    best.f = bf; best.dx = bdx; best.dy = bdy; best.tv = v;
    return best;
  }

  // ---------- 找牌桌（綠色桌面） ----------
  function isFelt(i) { var d = IMG.d, r = d[i], g = d[i + 1], b = d[i + 2]; return g > 1.5 * r + 8 && g > 1.5 * b + 8 && g > 30; }
  function isFeltD(i) { var d = IMG.d, r = d[i], g = d[i + 1], b = d[i + 2]; return g > 1.4 * r + 4 && g > 1.4 * b + 4 && g > 20; }
  function calibrate() {
    // 桌面最寬的那幾列＝遊戲視窗的左右邊（2243 寬）；桌面下緣在 1403；再用中間那條直線找桌面上緣（239）
    var w = IMG.w, h = IMG.h, st = Math.max(1, Math.round(w / 600)), y, x, Ls = {}, Rs = {}, nRow = 0, minRun = Math.max(20, w * 0.08);
    for (y = 0; y < h; y += st) {
      var cur = 0, cs = 0, first = -1, last = -1;
      for (x = 0; x < w; x += st) {
        if (isFelt((y * w + x) * 4)) { if (!cur) cs = x; cur++; if (cur * st >= minRun) { if (first < 0) first = cs; last = x; } } else cur = 0;
      }
      if (first >= 0) { nRow++; var lb = Math.round(first / st), rb = Math.round(last / st); Ls[lb] = (Ls[lb] || 0) + 1; Rs[rb] = (Rs[rb] || 0) + 1; }
    }
    // 左右邊：很多列都停在同一個位置（直的視窗邊）
    var mode = function (H) { var bk = null, bn = 0; Object.keys(H).forEach(function (k) { var n = H[k] + (H[+k - 1] || 0) + (H[+k + 1] || 0); if (n > bn) { bn = n; bk = +k; } }); return bk == null ? null : { k: bk, n: bn }; };
    // 視窗邊＝桌面最遠到得了的地方（中間被牌、按鈕擋住的列只會比較短）
    var ext = function (H, dir, mn) { var bk = null, bn = 0; Object.keys(H).forEach(function (k) { var n = H[k] + (H[+k - 1] || 0) + (H[+k + 1] || 0); if (n >= mn && (bk == null || dir * (+k - bk) > 0)) { bk = +k; bn = n; } }); return bk == null ? null : { k: bk, n: bn }; };
    var pairs = [], seen = {};
    [[ext(Ls, -1, 8), ext(Rs, 1, 8)], [mode(Ls), mode(Rs)], [ext(Ls, -1, 4), ext(Rs, 1, 4)]].forEach(function (pr) {
      if (!pr[0] || !pr[1] || pr[0].n < 4 || pr[1].n < 4 || pr[1].k <= pr[0].k) return;
      var key = pr[0].k + ',' + pr[1].k; if (seen[key]) return; seen[key] = 1; pairs.push([pr[0].k * st, pr[1].k * st]);
    });
    var bestAll = null;
    // 同分時選比較寬的（真的視窗邊一定是最外面那個）
    pairs.forEach(function (pr) { var r = calibLR(pr[0], pr[1], st); if (r) { r.sc += 0.05 * (pr[1] - pr[0]) / IMG.w; if (!bestAll || r.sc > bestAll.sc) bestAll = r; } });
    return bestAll ? bestAll.g : null;
  }
  function calibLR(L, R, st) {
    var w = IMG.w, h = IMG.h, y, x, yy = null;
    // 細找：在那附近的列上找精確的邊
    var refineEdge = function (x0, dir) {
      var vals = [];
      for (y = 0; y < h; y += st * 2) {
        var x1 = x0; if (!isFelt((y * w + x1) * 4)) { var ok = false; for (var k = 1; k <= 2 * st; k++) if (isFelt((y * w + x1 - dir * k) * 4)) { x1 -= dir * k; ok = true; break; } if (!ok) continue; }
        var cnt = 0; while (cnt < 3 * st && x1 + dir >= 0 && x1 + dir < w && isFelt((y * w + x1 + dir) * 4)) { x1 += dir; cnt++; }
        if (cnt < 3 * st) vals.push(x1);
      }
      if (!vals.length) return x0;
      vals.sort(function (a, b) { return a - b; }); return vals[vals.length >> 1];
    };
    L = refineEdge(L, -1); R = refineEdge(R, 1);
    var s = (R - L + 1) / 2243, ox = L - 23 * s, mid = [Math.round(h / 2)];
    if (!(s > 0.15 && s < 4)) return null;
    // 上下位置：幾個候選（桌面上緣 239、下緣 1403），再用羅盤上緣（751）細調，挑最像牌桌的
    var cands = [];
    var xa = Math.max(0, Math.round(ox + 400 * s)), xb = Math.min(w - 1, Math.round(ox + 1900 * s)), xs = Math.max(1, Math.round((xb - xa) / 150));
    var frac = function (yy) { var n = 0, m = 0; for (var xx = xa; xx <= xb; xx += xs) { n++; if (isFeltD((yy * w + xx) * 4)) m++; } return m / n; };
    for (y = 0; y < h - 1; y += st) if (frac(y) >= 0.4 && frac(Math.min(h - 1, y + Math.round(20 * s))) >= 0.4) { cands.push(y - 239 * s); break; }
    [600, 1144, 1700].forEach(function (gx) {
      var xx = Math.round(ox + gx * s); if (xx < 0 || xx >= w) return;
      for (var yy = h - 6; yy > 5; yy--) { var k2 = 0; for (var q = 0; q < 5; q++) if (isFelt(((yy - q) * w + xx) * 4)) k2++; if (k2 === 5) { cands.push(yy - 1403 * s); break; } }
    });
    var cx2 = Math.round(ox + 1144 * s);
    var bright = function (yy) { var i = (yy * w + cx2) * 4, d = IMG.d; return d[i + 1] > 70 && d[i + 1] > 1.4 * d[i] + 4 && d[i + 1] > 1.4 * d[i + 2] + 4; };
    var best = null, keep = G;
    cands.forEach(function (oy0) {
      var oy = oy0, yc = Math.round(oy0 + 815 * s), yl = Math.round(oy0 + 660 * s);
      for (y = Math.min(h - 1, yc); y > Math.max(3, yl); y--) if (bright(y - 1) && bright(y - 2) && bright(y - 3)) { if (Math.abs(y - 751 * s - oy0) < 30 * s) oy = y - 751 * s; break; }
      var scoreAt = function (oyy) { var g = { s: s, ox: ox, oy: oyy, ok: true }, sc = geoScore(g); var kg = G; G = g; if (readWall() != null) sc += 0.5; if (readTurn() != null) sc += 0.3; G = kg; return sc; };
      var sc = scoreAt(oy), bo = oy;
      for (var d = -12; d <= 12; d += 3) { if (!d) continue; var s2 = scoreAt(oy + d * s); if (s2 > sc + 0.01) { sc = s2; bo = oy + d * s; } } // 上下再挪一點找最像的
      oy = bo; var g = { s: s, ox: ox, oy: oy, ok: true };
      if (typeof DBGCAL !== 'undefined') console.log('cand', oy0.toFixed(1), '->', oy.toFixed(1), sc.toFixed(2));
      if (!best || sc > best.sc) best = { sc: sc, g: g };
    });
    return best;
  }
  function _unused() {
    var s = 1, ox = 0, oy = 0;
    if (!(s > 0.15 && s < 4)) return null;
    return { s: s, ox: ox, oy: oy, ok: true };
  }

  // ---------- 各部分 ----------
  function slotOcc(s, lo) { return whiteFrac(s[2] + s[4] * 0.1, s[3] + s[5] * 0.1, s[4] * 0.8, s[5] * 0.8, lo); }
  function tileCell(s, opt) {
    var r = readSlot(s, opt);
    return { l: r.l, s: r.s, s2: r.s2, low: r.s < 0.62 || (r.fm != null ? r.fm < 0.06 : r.s - r.s2 < 0.04), all: r.all, fineAll: r.fineAll, f: r.f, v: r.tv, key: s[1], x: s[2] + r.dx * SHIFT[s[0]][0] * s[4] / 2, y: s[3] + r.dy * SHIFT[s[0]][1] * s[5] / 2, w: s[4], h: s[5] };
  }
  function markerOn(s) { // 最新打出的那張上面的紅色箭頭
    var x0 = s[2] + s[4] * 0.2, y0 = s[3] - s[5] * 0.25, n = 0, m = 0, d = IMG.d;
    for (var yy = 0; yy < 6; yy++) for (var xx = 0; xx < 6; xx++) {
      var i = at(px(x0 + s[4] * 0.6 * xx / 5), py(y0 + s[5] * 0.5 * yy / 5)), r = d[i], g = d[i + 1], b = d[i + 2]; n++;
      if (r > 180 && g < 120 && b < 80 && r - g > 90) m++;
    }
    return m / n > 0.12;
  }
  // 手牌：平常的位置、輪到你時整排放大一點的位置，取比較像的
  function handCell(s) {
    var a = tileCell(s);
    if (a.s >= 0.9) return a;
    var b = tileCell(['H', s[1], s[2] - 2, s[3] - 12, 146, 215]);
    return b.s > a.s ? b : a;
  }
  // 點了一張準備打：那張牌會往上浮。找每張牌的上緣（從上往下第一條整條都是白的線）
  function tileTop(x, w, y0) {
    for (var y = y0 - 96; y <= y0 + 24; y += 3) if (whiteFrac(x + w * 0.22, y, w * 0.56, 2, 170) > 0.7) return y;
    return null;
  }
  function liftOf(top, ref) { return top != null && ref != null && ref - top >= 12 ? Math.min(110, ref - top) : 0; }
  // 一塊區域亮度的第 80 百分位（牌面白底的亮度，不受符號顏色影響）
  function lev80(x, y, w, h) {
    var v = [], d = IMG.d;
    for (var yy = 0; yy < 8; yy++) for (var xx = 0; xx < 12; xx++) { var i = at(px(x + w * (xx + 0.5) / 12), py(y + h * (yy + 0.5) / 8)); v.push((d[i] + d[i + 1] + d[i + 2]) / 3); }
    v.sort(function (a, b) { return a - b; }); return v[Math.floor(v.length * 0.8)];
  }
  // 手牌那一排的某個位置是什麼：自己的吃碰（白牌面、下面灰色側邊）、手牌（下面也是牌面）、暗槓的牌背（金色）、空的
  function rowClass(x, w, dy) {
    dy = dy || 0;
    var face = lev80(x + w * 0.18, 1440 - dy, w * 0.64, 120), bot = lev80(x + w * 0.2, 1600 - dy, w * 0.6, 18);
    var c = meanRGB(x + w * 0.2, 1450 - dy, w * 0.6, 100);
    if (c[0] > 150 && c[2] < 120 && c[0] - c[2] > 60 && c[0] - c[1] < 90) return 'gold'; // 牌背：金色
    if (c[2] > 160 && c[2] - c[0] > 60 && c[2] - c[1] > 10) return 'gold'; // 牌背：藍色
    if (face >= 200 && bot < 0.8 * face) return 'meld';
    if (face >= 100 && bot >= 0.85 * face) return 'hand';
    return 'empty';
  }
  function readHand(out) {
    // 自己的吃碰：三張都是「白牌面＋灰色側邊」；暗槓：牌背金色、中間上面疊一張牌面
    var groups = [];
    for (var g = 0; g < 4; g++) {
      var cls = [0, 1, 2].map(function (q) { var s = SLK['m0_' + g + '_' + q]; return rowClass(s[2], s[4]); });
      var faces = cls.filter(function (c) { return c === 'meld'; }).length, gold = cls.filter(function (c) { return c === 'gold'; }).length, cells = [], q;
      var topS = SLK['m0top_' + g], topOcc = whiteFrac(topS[2] + 20, topS[3] + 15, topS[4] - 40, 50, 150) > 0.5;
      if (faces === 3) {
        for (q = 0; q < 3; q++) cells.push(tileCell(SLK['m0_' + g + '_' + q]));
        if (topOcc) cells.push(tileCell(topS));
        groups.push({ cells: cells, kind: topOcc ? 'mkong' : 'open' });
      } else if (gold >= 2 && topOcc) {
        groups.push({ cells: [tileCell(topS)], kind: 'akong' });
      } else break;
    }
    out.melds0 = groups;
    var hand = [];
    var startX = groups.length ? SLK['m0_' + (groups.length - 1) + '_2'][2] + 131 : 0;
    // 每張牌的上緣：被點起來（準備打）的那張會比其他張高，往上移再讀，才不會讀錯或漏掉
    var ks = [], tops = [], k, ds = SLK.drawn;
    for (k = 0; k < 13; k++) { var sk = SLK['hand' + k]; if (sk[2] < startX - 5) continue; ks.push(k); tops.push(tileTop(sk[2], sk[4], sk[3])); }
    var dTop = tileTop(ds[2], ds[4], ds[3]);
    var known = tops.concat([dTop]).filter(function (t) { return t != null; }).sort(function (a, b) { return a - b; });
    var ref = known.length >= 3 ? known[Math.floor(known.length / 2)] : null; // 大多數牌的上緣（中位數）
    out.lifted = null;
    ks.forEach(function (k, i) {
      var s2 = SLK['hand' + k], dy = liftOf(tops[i], ref);
      if (dy) { s2 = [s2[0], s2[1], s2[2], s2[3] - dy, s2[4], s2[5]]; out.lifted = { k: k, dy: dy }; }
      var face = lev80(s2[2] + 25, s2[3] + 15, s2[4] - 50, 130);
      if (face >= 100 && rowClass(s2[2], s2[4], dy) !== 'meld') { var cc = handCell(s2); cc.br = meanRGB(s2[2] + 20, s2[3] + 30, s2[4] - 40, s2[5] - 60); if (dy) cc.lift = dy; hand.push(cc); }
    });
    out.hand = hand;
    var ddy = liftOf(dTop, ref); if (ddy) { ds = [ds[0], ds[1], ds[2], ds[3] - ddy, ds[4], ds[5]]; out.lifted = { k: 'drawn', dy: ddy }; }
    out.drawn = whiteFrac(ds[2] + 20, ds[3] + 40, ds[4] - 40, ds[5] - 60, 110) > 0.35 ? handCell(ds) : null;
    // 張數對不上（吃碰後的動畫、讀錯）：標出來，讀牌那邊先不採用
    var n = hand.length + (out.drawn ? 1 : 0) + 3 * groups.length;
    out.handCountOK = n === 13 || n === 14;
  }
  // 牌河：照打出去的順序
  var RIVER = {
    0: { v: 'R0', key: 'r0', rows: [0, 1, 2], cols: 10 },
    1: { v: 'R', key: 'r1', rows: [0, 1, 2], cols: 6 },
    2: { v: 'R', key: 'r2', rows: [0, 1, 2], cols: 9 },
    3: { v: 'R', key: 'r3', rows: [0, 1, 2], cols: 6 }
  };
  function readRivers(out) {
    out.rivers = []; out.marker = null;
    for (var p = 0; p < 4; p++) {
      var R = RIVER[p], list = [];
      R.rows.forEach(function (r) {
        for (var c = 0; c < R.cols; c++) {
          var s = SLK[R.key + '_' + r + '_' + c];
          if (slotOcc(s) < 0.3) continue;
          var mk = markerOn(s), cell = tileCell(s, mk ? { rowFrom: 9 } : null);
          cell.mk = mk; cell.r = r; cell.c = c;
          if (mk && cell.l < 9) cell.low = true; // 萬子的數字被箭頭蓋住
          if (cell.s < 0.45) continue; // 不像牌（別的東西蓋到）
          list.push(cell);
          if (mk) out.marker = { p: p, i: list.length - 1 };
        }
      });
      out.rivers.push(list);
    }
  }
  function s0v(p) { return p === 1 ? 'Rt' : p === 2 ? 'T' : 'L'; }
  function readOppMelds(out) {
    out.omelds = [null, [], [], []]; out.flowers = [0, 0, 0, 0];
    var MK = { 1: ['m1', 'f1', 'Rt'], 2: ['m2', 'f2', 'T'], 3: ['m3', 'f3', 'L'] };
    out.hintPanel = hintPanel();
    for (var p = 1; p < 4; p++) {
      var mk = MK[p];
      if (p === 1 && out.hintPanel) { out.omelds[1] = null; out.flowers[1] = -1; continue; } // 遊戲的「糊牌提示」蓋住下家的吃碰
      for (var g = 0; g < 4; g++) {
        var cells = [], occ = 0;
        for (var q = 0; q < 3; q++) {
          var s = SLK[mk[0] + '_' + g + '_' + q];
          if (slotOcc(s, 150) > (p === 2 ? 0.2 : 0.4)) { occ++; var c = tileCell(s); c.r = g; c.c = q; cells.push(c); } else cells.push(null);
        }
        if (occ < 2 || !cells.some(function (c) { return c && !c.low; })) break;
        // 槓：第一張上面再疊一張，把第二張蓋住；第一、三張一樣但第二張讀不到（或不一樣）
        var a0 = cells[0], a1 = cells[1], a2 = cells[2];
        var kongX = null;
        if (a0 && a2 && !a0.low && !a2.low && a0.l === a2.l && a0.l < 34 && (!a1 || a1.low || a1.l !== a0.l)) kongX = a0.l;
        else {
          // 疊起來那張在中間附近：大範圍找一下
          var good = cells.filter(function (c) { return c && !c.low && c.l < 34; });
          var bad = cells.filter(function (c) { return !c || c.low || c.l >= 34; }).length;
          var lbs = good.map(function (c) { return c.l; });
          var uniq = lbs.filter(function (l, i) { return lbs.indexOf(l) === i; });
          if (uniq.length === 1 && (bad >= 1 || lbs.length < 3) && !(lbs.length === 3)) kongX = uniq[0];
        }
        if (kongX != null) { // 確認：疊起來的那張不在原本的格子上（往上或往下偏）
          var sm = SLK[mk[0] + '_' + g + '_1'], bestR = 0, vv = s0v(p);
          for (var dy = -0.9; dy <= 0.91; dy += 0.15) for (var dx = -0.3; dx <= 0.31; dx += 0.1) {
            if (Math.abs(dy) < 0.29) continue;
            var mm = match(vv, feat(sm[2] + dx * sm[4], sm[3] + dy * sm[5], sm[4], sm[5], ROT[vv]));
            if (mm.l === kongX && mm.s > bestR) bestR = mm.s;
          }
          if (bestR > 0.78 && !(a1 && !a1.low && a1.l === kongX)) { cells.kong = true; cells.kl = kongX; }
        }
        out.omelds[p].push(cells);
      }
      for (var k = 0; k < 8; k++) { var fs = SLK[mk[1] + '_' + k]; if (slotOcc(fs, 150) > (p === 2 ? 0.25 : 0.4)) out.flowers[p]++; else break; }
    }
    var n0 = 0; for (k = 0; k < 8; k++) { var f0 = SLK['f0_' + k]; if (slotOcc(f0) > 0.35) n0++; else break; }
    out.flowers[0] = n0;
  }
  // 遊戲右邊的「糊牌提示」（深色半透明）
  function hintPanel() {
    var n = 0, m = 0, d = IMG.d;
    for (var yy = 0; yy < 12; yy++) for (var xx = 0; xx < 10; xx++) {
      var i = at(px(1960 + 140 * xx / 9), py(980 + 180 * yy / 11)), r = d[i], g = d[i + 1], b = d[i + 2]; n++;
      if (g - Math.max(r, b) < 15 && (r + g + b) / 3 < 80) m++;
    }
    return m / n > 0.2;
  }
  // 七段顯示的數字
  var SEG = { 63: 0, 6: 1, 91: 2, 79: 3, 102: 4, 109: 5, 125: 6, 7: 7, 39: 7, 127: 8, 111: 9, 103: 9 };
  function yellow(gx, gy) { var i = at(px(gx), py(gy)), d = IMG.d; return d[i] > 170 && d[i + 1] > 140 && d[i + 2] < 120; }
  function seg7(x0) {
    var w = 32, h = 53, y0 = 793, pts = [[0.5, 0.05], [0.88, 0.27], [0.88, 0.73], [0.5, 0.95], [0.12, 0.73], [0.12, 0.27], [0.5, 0.5]], code = 0, any = 0;
    pts.forEach(function (p, i) {
      var on = 0; for (var a = -1; a <= 1; a++) for (var b = -1; b <= 1; b++) if (yellow(x0 + p[0] * w + a * 2, y0 + p[1] * h + b * 2)) on++;
      if (on >= 3) { code |= 1 << i; any++; }
    });
    if (!any) return -1;
    return code in SEG ? SEG[code] : -2;
  }
  function readWall() {
    var a = seg7(1108), b = seg7(1152);
    if (a === -2 || b === -2) return null;
    if (a >= 0 && b >= 0) return a * 10 + b;
    var c = seg7(1130); if (c >= 0 && a < 0 && b < 0) return c;
    if (a < 0 && b >= 0) return b;
    return null;
  }
  // 羅盤：輪到誰（紅色那格）
  function readTurn() {
    var B = [[0, 1100, 880, 100, 40], [1, 1245, 760, 45, 100], [2, 1100, 700, 100, 40], [3, 1010, 760, 45, 100]], best = -1, bv = 0;
    B.forEach(function (b) {
      var n = 0, m = 0, d = IMG.d;
      for (var yy = 0; yy < 8; yy++) for (var xx = 0; xx < 8; xx++) { var i = at(px(b[1] + b[3] * xx / 7), py(b[2] + b[4] * yy / 7)); n++; if (d[i] > 170 && d[i + 1] < 90 && d[i + 2] < 90) m++; }
      if (m / n > bv) { bv = m / n; best = b[0]; }
    });
    return bv > 0.25 ? best : null;
  }
  // 圈風：羅盤中間「東風南」的第一個字
  function readRound() {
    var f = feat(1096, 762, 30, 24, 0), m = match('W', f);
    return m.l >= 27 && m.s > 0.5 ? { l: m.l, s: m.s, s2: m.s2 } : null;
  }
  // 門風：羅盤下方（你這邊）那個字
  function readSeat() { // 四個字一起看：你、下家、對家、上家一定照「東南西北」的順序排
    var P = [[1122, 879, 43, 35], [1237, 783, 41, 37], [1124, 701, 40, 37], [1003, 785, 44, 35]];
    var ms = P.map(function (b) { return match('W', feat(b[0], b[1], b[2], b[3], 0)).all; });
    var best = -1, bs = -9, second = -9;
    for (var k = 0; k < 4; k++) {
      var sc = 0; for (var p = 0; p < 4; p++) sc += ms[p][27 + (k + p) % 4] || 0;
      if (sc > bs) { second = bs; bs = sc; best = k; } else if (sc > second) second = sc;
    }
    return bs / 4 > 0.5 ? { l: 27 + best, s: bs / 4, s2: second / 4 } : null;
  }
  // 莊：頭像左上角的橘色圓「莊」
  var BADGE = { 2: [1600, 30, 140, 120], 3: [0, 430, 140, 120], 1: [1950, 420, 200, 140] };
  function readDealer() {
    var found = [];
    Object.keys(BADGE).forEach(function (p) {
      var b = BADGE[p], n = 0, m = 0, d = IMG.d;
      for (var yy = 0; yy < 24; yy++) for (var xx = 0; xx < 24; xx++) { var i = at(px(b[0] + b[2] * xx / 23), py(b[1] + b[3] * yy / 23)); n++; if (d[i] > 200 && d[i + 1] > 120 && d[i + 1] < 200 && d[i + 2] < 60) m++; }
      if (m >= 12) found.push(+p);
    });
    return found.length === 1 ? found[0] : null;
  }
  // 吃碰槓胡的按鈕
  function btn(x) { var c = meanRGB(x - 30, 1270, 60, 40); return c; }
  function readPrompt() {
    var cancel = btn(2127);
    if (!(cancel[1] > 150 && cancel[0] < 170 && cancel[2] < 150)) return null;
    var g = function (c) { return c[1] > 180 && c[1] - c[0] > 55; };
    var hu = btn(1885);
    return { chi: g(btn(585)), pon: g(btn(865)), kong: g(btn(1145)), win: hu[0] > 100 && hu[0] - hu[1] > 25 };
  }
  // 放大顯示的那張：整張白、上下左右的邊都白。你打牌的位置跟你牌河第二排有重疊，只看中間會把牌河的小牌當成剛打的牌
  function isPopupTile(s) {
    var x = s[2], y = s[3], w = s[4], h = s[5];
    var L = whiteFrac(x + 4, y + 20, w * 0.1, h - 40, 150), R = whiteFrac(x + w * 0.9 - 4, y + 20, w * 0.1, h - 40, 150);
    var T = whiteFrac(x + 10, y + 6, w - 20, h * 0.12, 150), B = whiteFrac(x + 10, y + h * 0.84, w - 20, h * 0.12, 150);
    return T > 0.4 && B > 0.4 && (L + R) / 2 > 0.45 && whiteFrac(x + 15, y + 15, w - 30, h - 30, 150) > 0.3;
  }
  function readPopup() {
    for (var p = 0; p < 4; p++) {
      var s = SLK['pop' + p];
      if (isPopupTile(s)) {
        var c = tileCell(s); if (c.s > 0.5) return { p: p, l: c.l, s: c.s, low: c.low, cell: c };
      }
    }
    return null;
  }

  // 定期檢查牌桌位置有沒有跑掉（遊戲視窗被移動或縮放了一點：舊位置還勉強對得上，平常不會自己發現，牌卻會讀錯）。
  // 用最近一張畫面重新找；新位置要讀得比舊位置好（有把握的手牌比較多、讀得到牌數），而且連續兩次都找到同一個新位置才換
  var DRIFT = null;
  function readScore() { var o = {}; readHand(o); return o.hand.filter(function (c) { return !c.low; }).length + (o.handCountOK ? 2 : 0) + (readWall() != null ? 2 : 0); }
  function recheck() {
    if (!G.ok || !IMG) return false;
    var g = calibrate(); if (!g) { DRIFT = null; return false; }
    var d = Math.max(Math.abs(g.ox - G.ox), Math.abs(g.oy - G.oy), Math.abs(g.s - G.s) * 1000);
    if (d < 8) { DRIFT = null; return false; }
    var kg = G, qc = readScore(); G = g; var qg = readScore(), sure = readWall() != null || readRound() != null; G = kg;
    if (!sure || qg <= qc) { DRIFT = null; return false; }
    if (DRIFT && Math.abs(DRIFT.ox - g.ox) < 4 && Math.abs(DRIFT.oy - g.oy) < 4 && Math.abs(DRIFT.s - g.s) < 0.004) { G = g; DRIFT = null; return true; }
    DRIFT = g; return false;
  }
  function read(img, opt) {
    IMG = img;
    var out = { ok: false };
    var sc = G.ok && !(opt && opt.recal) ? geoScore(G) : 0;
    if (sc < 0.6) {
      var g = calibrate();
      if (g) {
        var sg = geoScore(g), kg = G; G = g; var sure = readWall() != null || readRound() != null; G = kg;
        if (sg >= 0.6 && sure && sg > sc) { G = g; sc = sg; } // 新找到的位置：要看得到羅盤的牌數或紅色那格才算
      }
    }
    out.score = sc;
    if (!G.ok || sc < 0.5) { out.noTable = true; return out; }
    out.ok = true; out.geo = { s: G.s, ox: G.ox, oy: G.oy };
    out.revealed = whiteFrac(830, 335, 700, 55, 175) > 0.35; // 一局結束：對家的牌翻開了
    readHand(out); readRivers(out); readOppMelds(out);
    out.wall = readWall(); out.turn = readTurn(); out.round = readRound(); out.seat = readSeat(); out.dealer = readDealer();
    out.prompt = readPrompt(); out.popup = readPopup();
    return out;
  }
  var FP = [[700, 265], [1500, 265], [650, 620], [1600, 620], [1500, 1150], [1700, 1150]];
  var CD = [[1030, 810], [1258, 810], [1144, 722], [1144, 897]], CB = [[960, 810], [1330, 810]];
  function brightAt(gx, gy) { var n = 0; for (var a = -2; a <= 2; a++) { var i = at(px(gx + a * 4), py(gy)), d = IMG.d; if (d[i + 1] > 70 && d[i + 1] > 1.4 * d[i] + 4 && d[i + 1] > 1.4 * d[i + 2] + 4) n++; } return n >= 3; }
  function geoScore(g) {
    var keep = G; G = g; var n = 0;
    FP.forEach(function (p) { if (isFeltAt(p[0], p[1])) n++; });
    CD.forEach(function (p) { if (!brightAt(p[0], p[1])) n++; });
    CB.forEach(function (p) { if (brightAt(p[0], p[1])) n++; });
    G = keep; return n / (FP.length + CD.length + CB.length);
  }
  function isFeltAt(gx, gy) { if (!IMG) return false; var n = 0; for (var a = -2; a <= 2; a++) if (isFeltD(at(px(gx + a * 8), py(gy)))) n++; return n >= 3; }
  return {
    recheck: recheck, read: read, feat: function (x, y, w, h, rot, sub) { return feat(x, y, w, h, rot, sub); }, match: match, slots: SL, slot: function (k) { return SLK[k]; },
    geo: function () { return G; }, setGeo: function (g) { G = g; }, setImage: function (img) { IMG = img; }, calibrate: function () { return calibrate(); },
    addTemplate: addTemplate, labels: LABELS, templates: T, rot: ROT
  };
})();
if (typeof module !== 'undefined') module.exports = VISION;
