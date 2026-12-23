// ===== 新 AI（自我對打訓練的網路，WebAssembly）：廣東麻雀都用它；跑馬仔沒練過、或載入失敗時，用原本的 AI =====
var NEWAI = (function () {
  var PACK = /*NEWAIPACK*/null, X = null, IO, FO, on = true, booting = null, err = null;
  var TY = { chi: 1, pon: 2, mkong: 3, akong: 4 }, KIND = { 6: 'pon', 7: 'kong', 8: 'chi' };
  function bytes(b) { var s = atob(b), a = new Uint8Array(s.length); for (var i = 0; i < s.length; i++) a[i] = s.charCodeAt(i); return a; }
  // 載入（開網頁時就先載）。一定會 resolve：失敗時 error() 有原因，active() 是 false → 用原本的 AI
  function boot() {
    if (!booting) booting = Promise.resolve().then(function () {
      if (!PACK) throw new Error('沒有資料');
      return WebAssembly.instantiate(bytes(PACK.wasm), { env: { js_exp: Math.exp } });
    }).then(function (m) {
      var e = m.instance.exports; e.init();
      var q = new Int16Array(bytes(PACK.w).buffer), w = new Float32Array(e.memory.buffer, e.net(), e.npar()), k = 0;
      PACK.blocks.forEach(function (b) { for (var i = 0; i < b[0]; i++, k++) w[k] = q[k] * b[1]; });
      IO = new Int32Array(e.memory.buffer, e.io(), 4096); FO = new Float32Array(e.memory.buffer, e.fo(), 2048); X = e;
    }).catch(function (e) { err = e || new Error('不明原因'); });
    return booting;
  }
  // 牌局 → 引擎。tl：這局打牌的先後順序 [座位, 牌]；t/from：別人打的那張（問吃碰時）
  function load(st, tl, t, from) {
    var i, s, claim = t != null, vis = AI.tableCounts(st), seq = tl.slice(), cnt = [0, 0, 0, 0];
    seq.forEach(function (x) { cnt[x[0]]++; });
    if ([0, 1, 2, 3].some(function (p) { return cnt[p] < st.discards[p].length; })) { // 中途才開始看：照牌河一巡一巡排
      seq = []; for (i = 0; i < 24; i++) for (s = 0; s < 4; s++) if (st.discards[s][i] != null) seq.push([s, st.discards[s][i]]);
    }
    if (claim) { seq.push([from, t]); vis[t]++; }
    IO[0] = st.dealer || 0; IO[1] = st.roundWind || 0; IO[2] = st.streak || 0; IO[3] = st.seatWind || 0; IO[4] = Math.max(0, st.wallLeft); IO[5] = st.drawn == null ? -1 : st.drawn;
    IO[6] = claim ? t : 0; IO[7] = claim ? from : 0; IO[8] = claim ? 1 : 0;
    var ban = st.ban || []; IO[13] = Math.min(2, ban.length); IO[14] = ban[0] || 0; IO[15] = ban[1] || 0;
    var c = MJ.toCounts(st.hand.concat(!claim && st.drawn != null ? [st.drawn] : []));
    for (i = 0; i < 34; i++) { IO[20 + i] = c[i]; IO[100 + i] = Math.min(4, vis[i]); }
    for (s = 0; s < 4; s++) { IO[9 + s] = st.flowers[s] || 0; var ms = st.melds[s] || []; IO[60 + s * 9] = ms.length; ms.forEach(function (m, k) { IO[61 + s * 9 + k * 2] = TY[m.type] || 2; IO[62 + s * 9 + k * 2] = m.tile == null ? -1 : m.tile; }); }
    IO[140] = seq.length; seq.forEach(function (x, k) { IO[141 + 2 * k] = x[0]; IO[142 + 2 * k] = x[1]; });
  }
  function active(st) { return !!(on && X && st.rule !== 'pmz'); }
  // 輪到我打：照新 AI 的期望值重新排
  function discard(r, st, tl) {
    if (!active(st) || !r.rows || !r.rows.length) return r;
    load(st, tl); var n = X.anSelf(), m = {}, i;
    for (i = 0; i < n; i++) { var o = i * 16; m[FO[o]] = { q: FO[o + 1], pd: FO[o + 3], win: FO[o + 4] + FO[o + 5] }; }
    r.rows.forEach(function (x) { var y = m[x.tile]; x.nq = y ? y.q : -99; x.evNet = y ? y.q : null; if (y) { x.pWin = y.win; x.pDeal = y.pd; x.ev = y.q; } });
    r.rows.sort(function (a, b) { return b.nq - a.nq; });
    var top = r.rows[0]; top.why = 'nn'; top.gain = r.rows[1] && r.rows[1].nq > -90 ? top.nq - r.rows[1].nq : null;
    r.rows.forEach(function (x) { x.close = x !== top && top.nq - x.nq < 0.15; });
    r.kong = null; var nk = IO[2000], bk = null; for (i = 0; i < nk; i++) { var z = 400 + i * 16; if (!bk || FO[z + 2] > bk.q) bk = { a: FO[z], t: FO[z + 1], q: FO[z + 2] }; }
    if (bk) { var kd = bk.a === 2 ? 'akong' : 'addkong', d = bk.q - top.nq; r.kong = { action: d > 0 ? kd : 'none', kind: kd, tile: bk.t, why: 'nn', diff: d, vs: top.vs, pDeal: 0 }; }
    return r;
  }
  // 別人打牌：要不要叫。r.nn.up（上家打的）、r.nn.other（別家打的）＝{ q0：不叫的分數, list：每種叫法的分數（高的在前），o.discard＝叫了之後打哪張 }
  function choose(side, ok) { // ok：遊戲亮著的按鈕（沒給＝都可以叫）
    var b = side.list.filter(function (x) { return !ok || ok[x.o.kind]; })[0], d = b ? b.q - side.q0 : null;
    return { action: b && d > 0 ? b.o.kind : 'pass', best: b ? b.o : null, close: false, why: 'nn', gain: d };
  }
  function claims(rows, st, tl) {
    if (!active(st) || !(st.wallLeft > 0)) return rows;
    rows.forEach(function (r) {
      if (!r.opts.length) return;
      var one = function (from) {
        load(st, tl, r.tile, from); var n = X.anClaim(), side = { q0: FO[2], list: [] };
        for (var i = 1; i < n; i++) {
          var k = KIND[FO[i * 4]], t = FO[i * 4 + 1], q = FO[i * 4 + 2], d = FO[i * 4 + 3];
          var o = r.opts.filter(function (x) { return x.kind === k && (k !== 'chi' || x.meld.tile === t); })[0];
          if (o) side.list.push({ q: q, o: Object.assign({}, o, { discard: d >= 0 ? d : undefined, score: o.score == null ? 0 : o.score }) });
        }
        side.list.sort(function (a, b) { return b.q - a.q; });
        return side;
      };
      r.nn = { up: one(3), other: one(2) }; r.up = choose(r.nn.up); r.other = choose(r.nn.other);
      if (!r.pass) r.pass = { vs: 0, uke: 0 };
      r.best = r.up.best; r.close = false; r.action = r.ron && r.ron.ok ? 'ron' : r.up.action;
    });
    return rows;
  }
  return { boot: boot, set: function (v) { on = v; }, settled: function () { return !!(X || err); }, error: function () { return err; }, active: active, discard: discard, claims: claims, choose: choose };
})();
