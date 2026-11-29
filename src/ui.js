// ===== 介面、讀牌、牌局紀錄 =====
(function () {
  'use strict';
  var $ = function (s) { return document.querySelector(s); };
  // 不用 alert/confirm（有些環境會擋），改用頁面上的提示
  var toastT = null;
  function alert(msg) { var t = $('#toast'); t.textContent = msg; t.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(function () { t.classList.remove('on'); }, Math.max(2500, msg.length * 90)); }
  var armed = {};
  function confirm2(key, btn, msg) { // 按兩次才執行
    if (armed[key] && Date.now() - armed[key] < 3000) { armed[key] = 0; return true; }
    armed[key] = Date.now(); alert(msg + '：3 秒內再按一次確認'); return false;
  }
  var SEATS = ['我', '下家', '對家', '上家'];
  var WINDS = ['東', '南', '西', '北'];
  var LBL_F = 34, LBL_E = 35, LBL_B = 36; // 花、空格、牌背
  var STORE = 'mjhelper.v1';

  function load() { try { return JSON.parse(localStorage.getItem(STORE) || 'null'); } catch (e) { return null; } }
  function save() {
    try { localStorage.setItem(STORE, JSON.stringify({ regions: CFG.regions, templates: CFG.templates, settings: settingsOf() })); $('#saveNote').textContent = '已存在這台 iPad'; }
    catch (e) { $('#saveNote').textContent = '無法存到瀏覽器（請用「匯出設定」備份）'; }
  }

  // ---------- 牌局狀態 ----------
  function newState() {
    return { hand: [], drawn: null, melds: [[], [], [], []], discards: [[], [], [], []], flowers: [0, 0, 0, 0], roundWind: 0, seatWind: 0, dealer: 0, streak: 0, wallLeft: 72, tenpai: [null, null, null, null], riskWeight: 1.2, sims: 400 };
  }
  var S = newState();
  var LOG = [];

  // 區域：[代號, 名稱, 列, 每列格數, 牌的旋轉, 排列順序, 群組, 預設框(原生像素 x0,y0,x1,y1；以 2384×3180 直式畫面為準)]
  var NW = 2384, NH = 3180;
  var REGION_DEFS = [
    ['hand', '我的手牌（靠右對齊）', 1, 13, 0, 'lr-tb', 'tile', [22, 2440, 2145, 2690]],
    ['drawn', '我摸到的牌', 1, 1, 0, 'lr-tb', 'tile', [2197, 2440, 2354, 2690]],
    ['melds0', '我的吃碰槓（靠左）', 1, 12, 0, 'lr-tb', 'tile', [38, 2481, 1710, 2690]],
    ['disc0', '我的牌河', 2, 12, 0, 'lr-tb', 'tile', [522, 2070, 1415, 2236]],
    ['disc1', '下家牌河', 3, 7, 0, 'rl-tb', 'tile', [1220, 1815, 1740, 2064]],
    ['disc2', '對家牌河', 2, 10, 0, 'rl-tb', 'tile', [825, 1645, 1570, 1811]],
    ['disc3', '上家牌河', 3, 7, 0, 'lr-tb', 'tile', [647, 1815, 1168, 2064]],
    ['flow0', '我的花', 1, 8, 0, 'lr-tb', 'flow', [480, 2225, 1068, 2330]],
    ['wall', '剩餘牌數（兩位數）', 1, 2, 0, 'lr-tb', 'digit', [1650, 1048, 1718, 1100]],
    ['round', '圈風（東風東局的第一個字）', 1, 1, 0, 'lr-tb', 'wind', [268, 2711, 318, 2759]],
    ['seat', '門風（門風北的最後一個字）', 1, 1, 0, 'lr-tb', 'wind', [2295, 2711, 2348, 2759]],
    ['dealer0', '莊字圖示（我）', 1, 1, 0, 'lr-tb', 'dealer', [2046, 2702, 2114, 2766]],
    ['dealer1', '莊字圖示（下家）', 1, 1, 0, 'lr-tb', 'dealer', [1752, 1956, 1856, 2046]],
    ['dealer2', '莊字圖示（對家）', 1, 1, 0, 'lr-tb', 'dealer', [1578, 1690, 1672, 1778]],
    ['dealer3', '莊字圖示（上家）', 1, 1, 0, 'lr-tb', 'dealer', [696, 1720, 798, 1808]],
    ['melds1', '下家吃碰槓（斜放一疊）', 4, 3, 0, 'lr-tb', 'om1', null],
    ['melds2', '對家吃碰槓（倒放一排）', 4, 3, 0, 'lr-tb', 'om2', null],
    ['melds3', '上家吃碰槓（斜放一疊）', 4, 3, 0, 'lr-tb', 'om3', null],
    ['flow1', '下家的花', 1, 8, 0, 'lr-tb', 'flow', null],
    ['flow2', '對家的花', 1, 8, 0, 'lr-tb', 'flow', null],
    ['flow3', '上家的花', 1, 8, 0, 'lr-tb', 'flow', null]
  ];
  var DEF_BY = {}; REGION_DEFS.forEach(function (d) { DEF_BY[d[0]] = d; });
  // 對手的吃碰槓：一組一組疊著放。x0,y0=第一組第一張的左上角，tw,th=一張的大小，sx,sy=同一組下一張的位移，gx,gy=組與組之間多出來的空隙（原生像素）
  var STACK_DEFS = {
    // 下家、上家的副露放在牌牆尾端，位置會跟著牌牆長短移動：沿著 track 這條線找第一組牌當起點
    melds1: { x0: 2087, y0: 2140, tw: 100, th: 35, sx: -24, sy: -33, gx: -15, gy: -24 },
    melds2: { rot: 180, x0: 1603, y0: 1560, tw: 46, th: 52, sx: -47.5, sy: 0, gx: -14, gy: 0 },
    melds3: { x0: 535, y0: 1650, tw: 80, th: 27, sx: -20, sy: 27.5, gx: -8, gy: 12, track: [660, 1525, 380, 1880] }
  };
  function defaultRegions() {
    var r = {};
    REGION_DEFS.forEach(function (d) {
      var st = STACK_DEFS[d[0]];
      if (st) { r[d[0]] = { stack: true, x0: st.x0 / NW, y0: st.y0 / NH, tw: st.tw / NW, th: st.th / NH, sx: st.sx / NW, sy: st.sy / NH, gx: st.gx / NW, gy: st.gy / NH, track: st.track ? [st.track[0] / NW, st.track[1] / NH, st.track[2] / NW, st.track[3] / NH] : null, rows: 4, cols: 3, rot: st.rot || 0, order: 'lr-tb', w: 1, h: 1, x: 0, y: 0 }; return; }
      var b = d[7];
      r[d[0]] = b ? { x: b[0] / NW, y: b[1] / NH, w: (b[2] - b[0]) / NW, h: (b[3] - b[1]) / NH, rows: d[2], cols: d[3], rot: d[4], order: d[5] }
        : { x: 0, y: 0, w: 0, h: 0, rows: d[2], cols: d[3], rot: d[4], order: d[5] };
    });
    return r;
  }
  var DEFAULT_TEMPLATES = /*DEFAULT_TEMPLATES*/[];
  var CFG = { regions: defaultRegions(), templates: DEFAULT_TEMPLATES.slice() };
  var saved = load();
  if (saved) {
    if (saved.regions) Object.keys(saved.regions).forEach(function (k) { if (STACK_DEFS[k] && !saved.regions[k].stack) return; if (CFG.regions[k]) { CFG.regions[k] = saved.regions[k]; if (!CFG.regions[k].order) CFG.regions[k].order = DEF_BY[k][5]; } });
    if (saved.templates && saved.templates.length) CFG.templates = saved.templates;
  }

  // ---------- 牌的畫法 ----------
  function tileHTML(t, extra) {
    extra = extra || '';
    if (t === LBL_F) return '<span class="tile flower ' + extra + '">花</span>';
    if (t === LBL_E) return '<span class="tile empty ' + extra + '">空</span>';
    if (t === LBL_B) return '<span class="tile back ' + extra + '">背</span>';
    if (t < 27) {
      var cls = ['man', 'pin', 'sou'][MJ.suitOf(t)];
      return '<span class="tile ' + cls + ' ' + extra + '"><b>' + MJ.numOf(t) + '</b><i>' + ['萬', '筒', '索'][MJ.suitOf(t)] + '</i></span>';
    }
    var hc = t >= 31 ? ['red', 'grn', 'blu'][t - 31] : 'wind';
    return '<span class="tile hon ' + hc + ' ' + extra + '"><b>' + MJ.tname(t) + '</b></span>';
  }

  // ---------- 選牌器 ----------
  var pickCb = null;
  function openPicker(title, cb, opts) {
    opts = opts || {};
    pickCb = cb;
    $('#pkTitle').textContent = title;
    var h = '';
    for (var t = 0; t < 34; t++) { h += '<button class="pk" data-t="' + t + '">' + tileHTML(t) + '</button>'; if (t === 8 || t === 17 || t === 26) h += '<br>'; }
    if (opts.digits) { h = ''; for (var dg = 0; dg <= 9; dg++) h += '<button class="pk" data-t="' + (40 + dg) + '"><span class="tile"><b>' + dg + '</b></span></button>'; h += '<button class="pk" data-t="' + LBL_E + '">' + tileHTML(LBL_E) + '</button>'; }
    else if (opts.special) h += '<br><button class="pk" data-t="' + LBL_F + '">' + tileHTML(LBL_F) + '</button><button class="pk" data-t="' + LBL_E + '">' + tileHTML(LBL_E) + '</button><button class="pk" data-t="' + LBL_B + '">' + tileHTML(LBL_B) + '</button>';
    $('#pkGrid').innerHTML = h;
    $('#pkMeld').style.display = opts.meld ? '' : 'none';
    $('#picker').classList.add('on');
  }
  document.addEventListener('click', function (e) {
    var b = e.target.closest('.pk');
    if (b && pickCb) {
      var t = +b.dataset.t, cb = pickCb;
      if (!$('#pkKeep').checked) { $('#picker').classList.remove('on'); pickCb = null; }
      cb(t, $('#pkMeldType').value);
    }
  });
  $('#pkClose').onclick = function () { $('#picker').classList.remove('on'); pickCb = null; };

  // ---------- 牌局編輯畫面 ----------
  function renderState() {
    var h = '';
    var hand = S.hand.slice().sort(function (a, b) { return a - b; });
    S.hand = hand;
    h += '<div class="row"><span class="lab">手牌 ' + hand.length + '</span><span class="tiles">';
    hand.forEach(function (t, i) { h += '<span class="tap" data-act="rmHand" data-i="' + i + '">' + tileHTML(t) + '</span>'; });
    h += '</span><button class="sm" data-act="addHand">＋</button>';
    h += '<span class="lab">摸牌</span><span class="tap" data-act="drawn">' + (S.drawn == null ? '<span class="tile empty">—</span>' : tileHTML(S.drawn, 'hl')) + '</span></div>';
    for (var s = 0; s < 4; s++) {
      h += '<div class="seat"><div class="seatHead"><b>' + SEATS[s] + '</b>' + (S.dealer === s ? '<span class="badge">莊</span>' : '') +
        ' <span class="mini">花 <button class="sm" data-act="flower" data-s="' + s + '" data-d="-1">−</button> ' + S.flowers[s] + ' <button class="sm" data-act="flower" data-s="' + s + '" data-d="1">＋</button></span>';
      if (s > 0) {
        var tp = S.tenpai[s];
        h += ' <select data-act="tenpai" data-s="' + s + '"><option value=""' + (tp == null ? ' selected' : '') + '>聽牌：自動估</option><option value="0.9"' + (tp === 0.9 ? ' selected' : '') + '>看起來聽了</option><option value="0.05"' + (tp === 0.05 ? ' selected' : '') + '>應該還沒聽</option></select>';
      }
      h += '</div><div class="row"><span class="lab">吃碰槓</span><span class="tiles">';
      S.melds[s].forEach(function (x, i) {
        h += '<span class="meld tap" data-act="rmMeld" data-s="' + s + '" data-i="' + i + '">' + (x.tile == null ? '<span class="tile empty smt">?</span><span class="tile empty smt">?</span><span class="tile empty smt">?</span>' : AI.meldTiles(x).map(function (t) { return tileHTML(t, 'smt'); }).join('')) + '<em>' + { chi: '吃', pon: '碰', mkong: '明槓', akong: '暗槓' }[x.type] + '</em></span>';
      });
      h += '</span><button class="sm" data-act="addMeld" data-s="' + s + '">＋</button></div>';
      h += '<div class="row"><span class="lab">牌河 ' + S.discards[s].length + '</span><span class="tiles">';
      S.discards[s].forEach(function (t, i) { h += '<span class="tap" data-act="rmDisc" data-s="' + s + '" data-i="' + i + '">' + tileHTML(t, 'smt') + '</span>'; });
      h += '</span><button class="sm" data-act="addDisc" data-s="' + s + '">＋</button></div></div>';
    }
    $('#stateBox').innerHTML = h;
    $('#roundWind').value = S.roundWind; $('#seatWind').value = S.seatWind; $('#dealer').value = S.dealer;
    $('#streak').value = S.streak; $('#wallLeft').value = S.wallLeft; $('#riskW').value = S.riskWeight; $('#riskWv').textContent = S.riskWeight.toFixed(1);
    $('#sims').value = S.sims;
  }
  $('#stateBox').addEventListener('click', function (e) {
    var el = e.target.closest('[data-act]'); if (!el) return;
    var a = el.dataset.act, s = +el.dataset.s, i = +el.dataset.i;
    if (a === 'rmHand') { S.hand.splice(i, 1); changed(); }
    else if (a === 'addHand') openPicker('加到手牌（可連續點）', function (t) { S.hand.push(t); changed(); }, {});
    else if (a === 'drawn') {
      if (S.drawn != null) { S.drawn = null; changed(); }
      else openPicker('摸到的牌', function (t) { S.drawn = t; changed(); }, {});
    }
    else if (a === 'flower') { S.flowers[s] = Math.max(0, S.flowers[s] + +el.dataset.d); changed(); }
    else if (a === 'rmMeld') { S.melds[s].splice(i, 1); changed(); }
    else if (a === 'addMeld') openPicker(SEATS[s] + '的吃碰槓（吃選最小那張）', function (t, ty) {
      if (ty === 'chi' && (t >= 27 || MJ.numOf(t) > 7)) { alert('吃要選順子最小的那張（1～7）'); return; }
      S.melds[s].push({ type: ty, tile: t });
      if (s === 0) removeFromHand(ty, t);
      changed();
    }, { meld: true });
    else if (a === 'rmDisc') { S.discards[s].splice(i, 1); changed(); }
    else if (a === 'addDisc') openPicker(SEATS[s] + '打出的牌（可連續點）', function (t) { S.discards[s].push(t); changed(); }, {});
  });
  $('#stateBox').addEventListener('change', function (e) {
    var el = e.target; if (el.dataset.act === 'tenpai') { S.tenpai[+el.dataset.s] = el.value === '' ? null : +el.value; changed(); }
  });
  function removeFromHand(ty, t) {
    // 自己吃碰時，從手牌拿掉對應的牌（被吃碰的那張不在手上）
    var need = ty === 'chi' ? [t, t + 1, t + 2] : ty === 'pon' ? [t, t] : ty === 'mkong' ? [t, t, t] : [t, t, t, t];
    if (ty === 'chi') {
      // 只拿掉手上有的兩張
      var removed = 0;
      need.forEach(function (x) { var k = S.hand.indexOf(x); if (k >= 0 && removed < 2) { S.hand.splice(k, 1); removed++; } });
    } else need.forEach(function (x) { var k = S.hand.indexOf(x); if (k >= 0) S.hand.splice(k, 1); else if (S.drawn === x) S.drawn = null; });
  }
  ['roundWind', 'seatWind', 'dealer', 'streak', 'wallLeft', 'sims'].forEach(function (id) {
    $('#' + id).addEventListener('change', function () { S[id] = +this.value; changed(); });
  });
  $('#riskW').addEventListener('input', function () { S.riskWeight = +this.value; $('#riskWv').textContent = S.riskWeight.toFixed(1); });
  $('#riskW').addEventListener('change', function () { changed(); });
  $('#btnReset').onclick = function () { if (confirm2('reset', this, '清空整個牌局')) { var keep = settingsOf(); S = newState(); applySettings(keep); LOG = []; renderLog(); changed(); } };
  $('#btnDiscard').onclick = function () {
    // 照建議（或自己選）把一張牌打出去：從手牌移到我的牌河
    openPicker('我打出哪一張？', function (t) {
      var all = S.hand.slice(); if (S.drawn != null) all.push(S.drawn);
      var k = all.indexOf(t); if (k < 0) { alert('手上沒有這張'); return; }
      all.splice(k, 1); S.hand = all; S.drawn = null; S.discards[0].push(t);
      S.wallLeft = Math.max(0, S.wallLeft - 1);
      addLog('我 打 ' + MJ.tname(t)); changed();
    }, {});
  };
  function settingsOf() { return { roundWind: S.roundWind, seatWind: S.seatWind, dealer: S.dealer, streak: S.streak, riskWeight: S.riskWeight, sims: S.sims }; }
  function applySettings(o) { if (o) Object.keys(o).forEach(function (k) { S[k] = o[k]; }); }
  if (saved && saved.settings) applySettings(saved.settings);

  var autoTimer = null;
  function changed() {
    for (var q = 0; q < 4; q++) if (JSON.stringify(RAW[q].filter(function (x) { return x != null; })) !== JSON.stringify(S.discards[q])) RAW[q] = S.discards[q].slice();
    renderState();
    $('#autoAnalyze').checked && scheduleAnalyze();
  }
  function scheduleAnalyze() { clearTimeout(autoTimer); autoTimer = setTimeout(analyze, 250); }

  // ---------- 分析：用多個背景執行緒（iPad Pro M2 有 8 核心）平行模擬 ----------
  var pool = [], jobId = 0;
  function coreCount() {
    var hc = navigator.hardwareConcurrency || 8;
    var want = +$('#cores').value || 0;
    return Math.max(1, Math.min(16, want || Math.max(hc, 8)));
  }
  function getPool(n) {
    if (pool.length === n) return pool;
    pool.forEach(function (w) { w.terminate(); });
    pool = [];
    var src = document.getElementById('engine').textContent +
      '\nself.onmessage=function(e){var r=AI.advise(e.data.st,{sims:e.data.st.sims,only:e.data.only});self.postMessage({id:e.data.id,r:r});};';
    var url;
    try { url = URL.createObjectURL(new Blob([src], { type: 'text/javascript' })); } catch (e) { return []; }
    for (var i = 0; i < n; i++) { try { pool.push(new Worker(url)); } catch (e) { break; } }
    return pool;
  }
  function analyze() {
    var all = S.hand.length + (S.drawn != null ? 1 : 0) + 3 * S.melds[0].length;
    if (all !== 14) { $('#advice').innerHTML = '<p class="muted">輪到你打牌時（手牌＋摸牌＋副露 = 14 張）才會給建議。現在是 ' + all + ' 張。</p>'; if ($('#sAdvice')) $('#sAdvice').innerHTML = '<div class="muted">等你摸牌…</div>'; return; }
    var st = JSON.parse(JSON.stringify(S));
    var id = ++jobId, t0 = performance.now();
    var cands = AI.candidates(st).sort(function (a, b) { return b.cost - a.cost; });
    var ws = getPool(coreCount());
    if (!ws.length) { $('#advice').innerHTML = '<p class="muted">計算中…</p>'; setTimeout(function () { showAdvice(AI.advise(st, { sims: st.sims }), 1, performance.now() - t0); }, 10); return; }
    // 依工作量平均分給每個執行緒
    var buckets = ws.map(function () { return { load: 0, tiles: [] }; });
    cands.forEach(function (c) { buckets.sort(function (a, b) { return a.load - b.load; }); buckets[0].tiles.push(c.tile); buckets[0].load += c.cost; });
    var jobs = buckets.filter(function (b) { return b.tiles.length; });
    $('#advice').innerHTML = '<p class="muted">計算中…（' + jobs.length + ' 個核心，每張牌模擬 ' + S.sims + ' 次）</p>';
    var done = 0, merged = null;
    jobs.forEach(function (b, i) {
      var w = ws[i];
      w.onmessage = function (e) {
        if (e.data.id !== jobId) return;
        var r = e.data.r;
        if (r.error) { showAdvice(r); return; }
        if (!merged) merged = r; else merged.rows = merged.rows.concat(r.rows);
        if (++done === jobs.length) { AI.finish(merged.rows); showAdvice(merged, jobs.length, performance.now() - t0); }
      };
      w.postMessage({ id: id, st: st, only: b.tiles });
    });
  }
  $('#btnAnalyze').onclick = analyze;

  function pct(x) { return (x * 100).toFixed(x < 0.1 ? 1 : 0) + '%'; }
  function showAdvice(r, cores, ms) {
    if (r.error) { $('#advice').innerHTML = '<p class="warn">' + r.error + '</p>'; return; }
    var h = '';
    if (r.tsumo) {
      if (r.tsumo.ok) h += '<div class="big good">可以自摸！' + r.tsumo.fan + ' 番（不含花），每家約付 ' + Math.round(r.tsumo.pay / 3) + '　' + r.tsumo.detail.list.map(function (x) { return x[0] + (x[2] > 1 ? '×' + x[2] : ''); }).join('、') + '</div>';
      else h += '<div class="big warn">牌已成形但只有 ' + r.tsumo.fan + ' 番，未到 3 番起糊</div>';
    }
    var top = r.rows[0];
    h += '<div class="big">建議打：' + tileHTML(top.tile, 'hl') + '<span class="sub">' + (top.shanten <= 0 ? (top.shanten === 0 ? '聽牌' : '') : top.shanten + ' 向聽') + '・進張 ' + top.uke + ' 張・胡率 ' + pct(top.pWin) + '・放槍率 ' + pct(top.pDeal) + '</span></div>';
    h += '<table class="adv"><tr><th>打</th><th>向聽</th><th>進張</th><th>胡到≥3番</th><th>胡時平均番</th><th>進攻值</th><th>放槍率</th><th>風險</th><th>分數</th></tr>';
    r.rows.forEach(function (x, i) {
      h += '<tr class="' + (i === 0 ? 'best' : '') + '"><td>' + tileHTML(x.tile, 'smt') + '</td><td>' + x.shanten + '</td><td title="' + x.ukeTiles.map(MJ.tname).join(' ') + '">' + x.uke + '</td><td>' + (x.skipped ? '—' : pct(x.pWin)) + '</td><td>' + (x.avgFan ? x.avgFan.toFixed(1) : '—') + '</td><td>' + x.ev.toFixed(2) + '</td><td class="' + (x.pDeal > 0.08 ? 'warn' : '') + '">' + pct(x.pDeal) + '</td><td>' + x.risk.toFixed(2) + '</td><td><b>' + x.score.toFixed(2) + '</b>' + (x.close ? ' <span class="mini">≈</span>' : '') + '</td></tr>';
    });
    h += '</table><div class="opp">';
    for (var s = 1; s <= 3; s++) {
      var o = r.danger.opp[s];
      h += '<span>' + SEATS[s] + '：聽牌機率 ' + pct(o.tenpai) + '・估 ' + o.fan + ' 番' + (o.tendency.focus != null ? '・疑似做' + ['萬', '筒', '索'][o.tendency.focus] + '子' : '') + '</span>';
    }
    h += '</div><p class="muted">進攻值＝模擬中「胡到 3 番以上」的平均收分；風險＝放槍機率 × 對方估計番數（放槍一家全付）；分數＝進攻值 − ' + S.riskWeight.toFixed(1) + ' × 風險。' + (cores ? '（' + cores + ' 核心，' + (ms / 1000).toFixed(1) + ' 秒）' : '') + '標 ≈ 的跟建議那張差距在模擬誤差內，可以自己挑（例如進張多的）；想分得更清楚就把模擬次數調高。</p>';
    $('#advice').innerHTML = h;
    var sb = $('#sAdvice');
    if (sb) {
      var s2 = (r.tsumo && r.tsumo.ok ? '<div class="big good">可以自摸！' + r.tsumo.fan + ' 番</div>' : '') +
        '<div class="sBig">打 ' + tileHTML(top.tile, 'hl') + '</div><div class="muted">胡率 ' + pct(top.pWin) + '・放槍率 ' + pct(top.pDeal) +
        (r.rows[1] ? '・次選 ' + MJ.tname(r.rows[1].tile) + (r.rows[2] ? '、' + MJ.tname(r.rows[2].tile) : '') : '') + '</div>';
      sb.innerHTML = s2;
    }
  }

  // ---------- 算番試算 ----------
  $('#btnCalc').onclick = function () {
    var all = S.hand.slice(); if (S.drawn != null) all.push(S.drawn);
    var win = S.drawn != null ? S.drawn : null;
    if (win == null) { $('#calcOut').innerHTML = '<p class="warn">請把「胡的那張牌」放在摸牌格。</p>'; return; }
    var ctx = { hand: all, melds: S.melds[0], winTile: win, selfDraw: $('#cSelf').checked, seatWind: S.seatWind, roundWind: S.roundWind, lastTile: $('#cLast').checked, haitei: $('#cHaitei').checked, rinshan: $('#cRinshan').checked, chankan: $('#cChankan').checked, tianhe: $('#cTian').checked, dihe: $('#cDi').checked, renhe: $('#cRen').checked };
    var r = MJ.scoreHand(ctx);
    if (!r) { $('#calcOut').innerHTML = '<p class="warn">這手牌還沒胡（手牌＋副露要湊成 4 組＋1 對，或七對、十三么、十三不靠、組合龍）。</p>'; return; }
    var isD = S.dealer === 0, db = MJ.dealerBonus(S.streak), fl = S.flowers[0];
    var h = '<table class="adv"><tr><th>番種</th><th>番</th></tr>' + r.list.map(function (x) { return '<tr><td>' + x[0] + (x[2] > 1 ? ' ×' + x[2] : '') + '</td><td>' + x[1] * x[2] + '</td></tr>'; }).join('') + '</table>';
    h += '<p>牌型番數：<b>' + r.fan + '</b>' + (isD ? '　莊家 +' + db : '') + '　花 +' + fl + '</p>';
    h += '<p>' + (MJ.qualifies(r.fan, isD) ? '✅ 夠 3 番起糊' : '❌ 不夠 3 番，不能胡') + '</p>';
    var base = r.fan + fl;
    if (ctx.selfDraw) h += '<p>自摸：' + (isD ? '三家各付 ' + (base + db) : '閒家各付 ' + base + '，莊家付 ' + (base + db)) + '</p>';
    else h += '<p>放槍：放槍那家付 ' + (base + (isD ? db : 0)) + (isD ? '' : '（若放槍的是莊家則付 ' + (base + db) + '）') + '</p>';
    $('#calcOut').innerHTML = h;
  };

  // ---------- 牌局紀錄 ----------
  function addLog(s) { LOG.push('[' + new Date().toLocaleTimeString() + '] ' + s); renderLog(); }
  function renderLog() { $('#logBox').textContent = LOG.slice(-200).reverse().join('\n') || '（還沒有紀錄）'; }
  $('#btnLogCopy').onclick = function () { var t = LOG.join('\n'); try { navigator.clipboard.writeText(t).then(function () { alert('已複製 ' + LOG.length + ' 行'); }, function () { alert('無法複製，請直接選取文字'); }); } catch (e) { alert('無法複製，請直接選取文字'); } };

  // ================= 讀牌 =================
  var frame = document.createElement('canvas'); // 原尺寸畫面
  var fctx = frame.getContext('2d', { willReadFrequently: true });
  var view = $('#view'), vctx = view.getContext('2d');
  var video = $('#video');
  var stream = null, liveTimer = null;
  var curRegion = 'hand', mode = 'draw', curPage = 'pGame';

  var regSel = $('#regSel');
  REGION_DEFS.forEach(function (d) { var o = document.createElement('option'); o.value = d[0]; o.textContent = d[1]; regSel.appendChild(o); });
  regSel.onchange = function () { curRegion = regSel.value; syncRegInputs(); drawView(); };
  function syncRegInputs() { var r = CFG.regions[curRegion]; $('#rRows').value = r.rows; $('#rCols').value = r.cols; $('#rRot').value = r.rot; $('#rOrder').value = r.order || 'lr-tb'; }
  ['rRows', 'rCols', 'rRot', 'rOrder'].forEach(function (id) {
    $('#' + id).addEventListener('change', function () { var r = CFG.regions[curRegion]; r.rows = +$('#rRows').value; r.cols = +$('#rCols').value; r.rot = +$('#rRot').value; r.order = $('#rOrder').value; save(); drawView(); });
  });
  $('#btnRegReset').onclick = function () { if (confirm2('regreset', this, '把所有框還原成錄影版的位置')) { CFG.regions = defaultRegions(); save(); syncRegInputs(); drawView(); } };
  $('#btnTplReset').onclick = function () { if (confirm2('tplreset', this, '把範本還原成錄影版（會刪掉你自己標的）')) { CFG.templates = DEFAULT_TEMPLATES.slice(); save(); $('#tplCount').textContent = CFG.templates.length; } };
  document.querySelectorAll('input[name=mode]').forEach(function (el) { el.onchange = function () { mode = el.value; }; });

  $('#btnShare').onclick = async function () {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getDisplayMedia) { alert('這個瀏覽器不能分享螢幕，請改用「上傳截圖」。'); return; }
    try {
      stream = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 5 }, audio: false });
      video.srcObject = stream; await video.play();
      stream.getVideoTracks()[0].addEventListener('ended', stopShare);
      $('#shareState').textContent = '分享中';
      setTimeout(function () { chooseRotation(); checkAspect(); }, 600);
    } catch (e) { alert('無法開始分享（' + e.message + '）。如果是在 Claude 的預覽框裡開的，請改用下載的 HTML 檔放到 https 網址開，或先用「上傳截圖」。'); }
  };
  function checkAspect() {
    if (!frame.width) return;
    var ar = frame.width / frame.height, want = NW / NH;
    if (Math.abs(ar - want) > 0.03) alert('畫面比例跟錄影不同（' + frame.width + '×' + frame.height + '），預設框可能對不準，請到「讀牌」檢查框的位置。');
  }
  function stopShare() { if (stream) stream.getTracks().forEach(function (t) { t.stop(); }); stream = null; $('#shareState').textContent = '未分享'; $('#live').checked = false; clearInterval(liveTimer); }
  $('#btnStop').onclick = stopShare;
  // iPad 分享出來的畫面常常是「橫的」（整個畫面轉了 90°），要轉回直的才對得上框
  var rotDir = 0, badFrames = 0, alignCount = 0; // 0=不轉，1=順時針轉 90°，-1=逆時針轉 90°
  function drawVideo(dir) {
    var vw = video.videoWidth, vh = video.videoHeight;
    if (!dir) { frame.width = vw; frame.height = vh; fctx.drawImage(video, 0, 0); return; }
    frame.width = vh; frame.height = vw;
    fctx.save();
    if (dir === 1) { fctx.translate(vh, 0); fctx.rotate(Math.PI / 2); } else { fctx.translate(0, vw); fctx.rotate(-Math.PI / 2); }
    fctx.drawImage(video, 0, 0); fctx.restore();
  }
  // 手牌區自動對位：上下左右小範圍試，找最像牌的位置（iPad 實際畫面跟錄影可能差幾個像素）
  var handOff = { x: 0, y: 0 };
  function shiftRegions(dx, dy) {
    ['hand', 'drawn', 'melds0'].forEach(function (k) { var r = CFG.regions[k]; if (r && r.w) { r.x += dx; r.y += dy; } });
  }
  function handScore() {
    var R = readRegion('hand'); if (!R) return 0;
    return R.reduce(function (a, c) { return a + (c.l < 34 ? Math.max(0, c.s) : 0); }, 0);
  }
  function alignHand() {
    shiftRegions(-handOff.x, -handOff.y); handOff = { x: 0, y: 0 };
    measureTable();
    var best = { s: handScore(), x: 0, y: 0 };
    [-0.03, -0.024, -0.018, -0.012, -0.006, 0, 0.006, 0.012, 0.018, 0.024, 0.03].forEach(function (dy) {
      [-0.012, -0.006, 0, 0.006, 0.012].forEach(function (dx) {
        if (!dx && !dy) return;
        shiftRegions(dx, dy); var s = handScore(); shiftRegions(-dx, -dy);
        if (s > best.s + 0.5) best = { s: s, x: dx, y: dy };
      });
    });
    shiftRegions(best.x, best.y); handOff = { x: best.x, y: best.y };
    return best.s;
  }
  function frameScore() { // 這個方向讀得出多少東西
    var R = recognize(), sc = 0;
    if (R.hand) sc += R.hand.filter(function (c) { return !c.low && c.l < 34; }).length;
    if (readNumber(R.wall) != null) sc += 5;
    if (R.seat && !R.seat[0].low) sc += 2;
    return sc;
  }
  function chooseRotation() {
    var land = video.videoWidth > video.videoHeight, opts = land ? [1, -1, 0] : [0, 1, -1], best = opts[0], bs = -1;
    opts.forEach(function (d) { drawVideo(d); var s = frameScore(); if (s > bs) { bs = s; best = d; } });
    rotDir = best; drawVideo(rotDir);
    alignHand();
    return bs;
  }
  function grabVideo() {
    if (!stream || !video.videoWidth) return false;
    drawVideo(rotDir);
    if (curPage === 'pRead') drawView();
    return true;
  }
  $('#btnGrab').onclick = function () { if (!grabVideo()) alert('還沒開始分享畫面'); };
  function loadImageToFrame(src, cb) {
    var img = new Image();
    img.onload = function () { frame.width = img.naturalWidth; frame.height = img.naturalHeight; fctx.drawImage(img, 0, 0); drawView(); if (cb) cb(); };
    img.src = src;
  }
  $('#fileIn').onchange = function () {
    var f = this.files[0]; if (!f) return;
    var u = URL.createObjectURL(f);
    loadImageToFrame(u, function () { URL.revokeObjectURL(u); checkAspect(); if ($('#recOnUpload').checked) recognizeAndApply(false); });
    this.value = '';
  };
  $('#live').onchange = function () {
    clearInterval(liveTimer);
    if (this.checked) {
      if (!stream) { alert('請先開始分享畫面'); this.checked = false; return; }
      liveTimer = setInterval(liveTick, Math.max(500, +$('#liveMs').value || 1500));
    }
  };

  function liveTick() {
    if (!grabVideo()) return;
    var rec = recognizeAndApply(true);
    var n = rec && rec.hand ? rec.hand.filter(function (c) { return c.l < 34 && (!c.low || c.s > 0.3); }).length : 0;
    badFrames = n >= 4 ? 0 : badFrames + 1;
    if (badFrames === 6) { chooseRotation(); } // 一直讀不到：重新判斷畫面方向、重新對位手牌
    else if (n >= 4 && handUnsure >= 3 && ++alignCount % 10 === 0) alignHand();
    simpleStatus(n);
  }
  function drawView() {
    if (!frame.width) { view.width = 10; view.height = 10; return; }
    var W = Math.min(view.parentElement.clientWidth || 900, 1400);
    var sc = W / frame.width;
    view.width = W; view.height = Math.round(frame.height * sc);
    vctx.drawImage(frame, 0, 0, view.width, view.height);
    Object.keys(CFG.regions).forEach(function (k) {
      var r = CFG.regions[k]; if (!r.w) return;
      if (r.stack) {
        vctx.strokeStyle = k === curRegion ? '#ff2d55' : 'rgba(255,200,0,.9)'; vctx.lineWidth = k === curRegion ? 2 : 1;
        cellRects(r).forEach(function (c) { vctx.strokeRect(c.x * view.width, c.y * view.height, c.w * view.width, c.h * view.height); });
        if (lastRec[k]) lastRec[k].forEach(function (cell) { if (cell.low && cell.l !== LBL_E) { vctx.strokeStyle = '#ff9500'; vctx.lineWidth = 2; vctx.strokeRect(cell.x * view.width, cell.y * view.height, cell.w * view.width, cell.h * view.height); } });
        return;
      }
      var x = r.x * view.width, y = r.y * view.height, w = r.w * view.width, h = r.h * view.height;
      vctx.strokeStyle = k === curRegion ? '#ff2d55' : 'rgba(0,200,255,.8)';
      vctx.lineWidth = k === curRegion ? 2.5 : 1.2;
      vctx.strokeRect(x, y, w, h);
      vctx.lineWidth = 0.6;
      for (var i = 1; i < r.cols; i++) { vctx.beginPath(); vctx.moveTo(x + w * i / r.cols, y); vctx.lineTo(x + w * i / r.cols, y + h); vctx.stroke(); }
      for (var j = 1; j < r.rows; j++) { vctx.beginPath(); vctx.moveTo(x, y + h * j / r.rows); vctx.lineTo(x + w, y + h * j / r.rows); vctx.stroke(); }
      if (k === curRegion) { vctx.fillStyle = '#ff2d55'; vctx.font = '12px sans-serif'; vctx.fillText(labelOf(k), x + 2, y - 3 > 10 ? y - 3 : y + 12); }
      if (lastRec[k]) lastRec[k].forEach(function (cell) {
        if (cell.low) { vctx.strokeStyle = '#ff9500'; vctx.lineWidth = 2; vctx.strokeRect(cell.x * view.width, cell.y * view.height, cell.w * view.width, cell.h * view.height); }
      });
    });
    renderPreview();
  }
  function labelOf(k) { return DEF_BY[k] ? DEF_BY[k][1] : k; }
  function groupOf(k) { return DEF_BY[k] ? DEF_BY[k][6] : 'tile'; }

  // 拖曳畫框／點格子標範本
  var drag = null;
  function evPos(e) { var b = view.getBoundingClientRect(); return { x: (e.clientX - b.left) / b.width, y: (e.clientY - b.top) / b.height }; }
  view.addEventListener('pointerdown', function (e) {
    if (!frame.width) return;
    var p = evPos(e);
    if (mode === 'draw') { drag = { x0: p.x, y0: p.y }; view.setPointerCapture(e.pointerId); e.preventDefault(); }
    else labelAt(p);
  });
  view.addEventListener('pointermove', function (e) {
    if (!drag) return;
    var p = evPos(e), r = CFG.regions[curRegion];
    if (r.stack) { r.x0 = p.x; r.y0 = p.y; drawView(); return; }
    r.x = Math.min(drag.x0, p.x); r.y = Math.min(drag.y0, p.y); r.w = Math.abs(p.x - drag.x0); r.h = Math.abs(p.y - drag.y0);
    drawView();
  });
  view.addEventListener('pointerup', function () { if (drag) { drag = null; save(); drawView(); } });

  // 每一格的位置，依「那一家的打牌順序」排好
  function cellRects(r) {
    if (r.stack) {
      var res = [];
      for (var j = 0; j < r.rows; j++) for (var k = 0; k < r.cols; k++) {
        res.push({ x: r.x0 + k * r.sx + j * (r.cols * r.sx + r.gx), y: r.y0 + k * r.sy + j * (r.cols * r.sy + r.gy), w: r.tw, h: r.th, r: j, c: k, order: j * 10 + k });
      }
      return res;
    }
    var out = [], ord = r.order || 'lr-tb', rl = ord.indexOf('rl') === 0, bt = ord.indexOf('bt') > 0;
    var cw = r.w / r.cols, ch = r.h / r.rows;
    for (var i = 0; i < r.rows; i++) for (var j = 0; j < r.cols; j++) {
      var rr = bt ? r.rows - 1 - i : i, cc = rl ? r.cols - 1 - j : j;
      out.push({ x: r.x + j * cw, y: r.y + i * ch, w: cw, h: ch, r: i, c: j, order: rr * 1000 + cc });
    }
    out.sort(function (a, b) { return a.order - b.order; });
    return out;
  }
  function labelAt(p) {
    var r = CFG.regions[curRegion];
    if (!r.w) { alert('這個區域還沒畫框'); return; }
    var cells = cellRects(r), hit = null;
    cells.forEach(function (c) { if (p.x >= c.x && p.x < c.x + c.w && p.y >= c.y && p.y < c.y + c.h) hit = c; });
    if (!hit) { alert('請點在「' + labelOf(curRegion) + '」的框裡面'); return; }
    var feat = features(hit, r.rot), grp = groupOf(curRegion);
    openPicker('這格是什麼？（存成範本）', function (t) {
      CFG.templates.push({ l: t, k: grp, g: feat.g, c: feat.c });
      save(); $('#tplCount').textContent = CFG.templates.length;
      renderPreview();
    }, { special: true, digits: grp === 'digit' });
  }

  // ---------- 特徵與比對 ----------
  // 先切成 72×96 轉正，再自己做 4×4 平均縮到 18×24：不同瀏覽器縮圖結果比較一致
  var FW = 18, FH = 24, BW = 72, BH = 96;
  var bcan = document.createElement('canvas'); bcan.width = BW; bcan.height = BH;
  var bc = bcan.getContext('2d', { willReadFrequently: true });
  var fcan = document.createElement('canvas'); fcan.width = FW; fcan.height = FH;
  var fc = fcan.getContext('2d');
  function features(cell, rot) {
    var sx = cell.x * frame.width, sy = cell.y * frame.height, sw = cell.w * frame.width, sh = cell.h * frame.height;
    var inset = 0.08; sx += sw * inset; sy += sh * inset; sw *= 1 - 2 * inset; sh *= 1 - 2 * inset;
    bc.save(); bc.imageSmoothingEnabled = true; bc.imageSmoothingQuality = 'high';
    bc.clearRect(0, 0, BW, BH); bc.translate(BW / 2, BH / 2); bc.rotate(-rot * Math.PI / 180);
    var dw = (rot === 90 || rot === 270) ? BH : BW, dh = (rot === 90 || rot === 270) ? BW : BH;
    bc.drawImage(frame, sx, sy, sw, sh, -dw / 2, -dh / 2, dw, dh);
    bc.restore();
    var d = bc.getImageData(0, 0, BW, BH).data;
    var R = new Float32Array(FW * FH), G = new Float32Array(FW * FH), B = new Float32Array(FW * FH);
    for (var y = 0; y < BH; y++) for (var x = 0; x < BW; x++) {
      var k = (y * BW + x) * 4, q = ((y >> 2) * FW + (x >> 2));
      R[q] += d[k]; G[q] += d[k + 1]; B[q] += d[k + 2];
    }
    var n = FW * FH, g = new Array(n), mean = 0;
    for (var i = 0; i < n; i++) { R[i] /= 16; G[i] /= 16; B[i] /= 16; g[i] = 0.3 * R[i] + 0.59 * G[i] + 0.11 * B[i]; mean += g[i]; }
    mean /= n;
    var n2 = 0; for (i = 0; i < n; i++) { g[i] -= mean; n2 += g[i] * g[i]; }
    var nn = Math.sqrt(n2) || 1, std = Math.sqrt(n2 / n);
    for (i = 0; i < n; i++) g[i] = Math.round(g[i] / nn * 1000) / 1000;
    // 顏色：每塊 RGB 除以整格平均亮度 → 畫面變暗也不受影響
    var c = [], lm = mean || 1;
    for (var by = 0; by < 4; by++) for (var bx = 0; bx < 3; bx++) {
      var rr = 0, gg = 0, bb = 0, m = 0;
      for (y = by * 6; y < by * 6 + 6; y++) for (x = bx * 6; x < bx * 6 + 6; x++) { var p = y * FW + x; rr += R[p]; gg += G[p]; bb += B[p]; m++; }
      c.push(Math.round(rr / m / lm * 100) / 100, Math.round(gg / m / lm * 100) / 100, Math.round(bb / m / lm * 100) / 100);
    }
    // 預覽圖
    var img = fc.createImageData(FW, FH);
    for (i = 0; i < n; i++) { img.data[i * 4] = R[i]; img.data[i * 4 + 1] = G[i]; img.data[i * 4 + 2] = B[i]; img.data[i * 4 + 3] = 255; }
    fc.putImageData(img, 0, 0);
    return { g: g, c: c, std: std, mean: mean };
  }
  function similarity(a, t) {
    var dot = 0; for (var i = 0; i < a.g.length; i++) dot += a.g[i] * t.g[i];
    var cd = 0; for (i = 0; i < a.c.length; i++) cd += Math.abs(a.c[i] - t.c[i]);
    cd /= a.c.length;
    return dot - 1.2 * cd;
  }
  var GROUP_LABELS = { tile: null, flow: [LBL_F, LBL_E], digit: null, wind: [27, 28, 29, 30] };
  function classify(f, grp) {
    var byLabel = {}, any = false;
    CFG.templates.forEach(function (t) {
      var tg = t.k || 'tile';
      var ok = tg === grp || (grp === 'flow' && tg === 'tile' && (t.l === LBL_E)) || (grp.indexOf('om') === 0 && tg === 'tile' && t.l < 34 && omUseTiles[grp]);
      if (!ok) return;
      any = true;
      var s = similarity(f, t); if (!(t.l in byLabel) || s > byLabel[t.l]) byLabel[t.l] = s;
    });
    if (!any) return grp.indexOf('om') === 0 ? { l: -1, s: 0, low: true } : { l: LBL_E, s: 0, low: true, none: true };
    var best = -9, bl = LBL_E, second = -9;
    Object.keys(byLabel).forEach(function (l) { var s = byLabel[l]; if (s > best) { second = best; best = s; bl = +l; } else if (s > second) second = s; });
    var thr = +$('#thr').value, mg = 0.03;
    if (grp === 'digit') { thr = Math.min(thr, 0.35); mg = 0.12; }
    if (grp === 'wind') { thr = Math.min(thr, 0.4); mg = 0.1; }
    if (grp.indexOf('om') === 0) { thr = Math.max(thr, 0.8); mg = 0.06; }
    return { l: bl, s: best, low: best < thr || (best - second < mg && Object.keys(byLabel).length > 1), eSim: (LBL_E in byLabel) ? byLabel[LBL_E] : -9 };
  }

  var lastRec = {}, tableLum = 0;
  var omUseTiles = { om1: false, om2: true, om3: false }; // 對家的副露是正面倒放，轉 180° 後可以直接用一般牌的範本
  function measureTable() { // 桌面中間一小塊的亮度，當作「空位」的基準
    var x = Math.round(1150 / NW * frame.width), y = Math.round(1900 / NH * frame.height), w = Math.max(1, Math.round(100 / NW * frame.width)), h = Math.max(1, Math.round(60 / NH * frame.height));
    var d = fctx.getImageData(x, y, w, h).data, s = 0;
    for (var i = 0; i < d.length; i += 4) s += (d[i] + d[i + 1] + d[i + 2]) / 3;
    tableLum = s / (w * h);
  }
  function tileFrac(cell) {
    var x = Math.round(cell.x * frame.width), y = Math.round(cell.y * frame.height), w = Math.max(1, Math.round(cell.w * frame.width)), h = Math.max(1, Math.round(cell.h * frame.height));
    if (x < 0 || y < 0 || x + w > frame.width || y + h > frame.height) return 0;
    var d = fctx.getImageData(x, y, w, h).data, n = 0;
    for (var i = 0; i < d.length; i += 4) {
      var r = d[i], g = d[i + 1], b = d[i + 2];
      if ((r + g + b) / 3 > tableLum * 1.12 && Math.abs(r - g) < 14 && Math.abs(g - b) < 16) n++;
    }
    return n / (w * h);
  }
  function anchorStack(r) {
    if (r._x0 == null) { r._x0 = r.x0; r._y0 = r.y0; }
    var t = r.track, N = 100, best = null, run = false, offs = [-30, -18, -6, 6].map(function (o) { return o / NW; });
    for (var i = 0; i <= N; i++) {
      var hit = false;
      for (var q = 0; q < offs.length; q++) {
        var ax = t[0] + (t[2] - t[0]) * i / N + offs[q], ay = t[1] + (t[3] - t[1]) * i / N, sum = 0, ok = true;
        for (var k = 0; k < 3; k++) { var f = tileFrac({ x: ax + k * r.sx + r.tw * 0.15, y: ay + k * r.sy + r.th * 0.15, w: r.tw * 0.7, h: r.th * 0.7 }); sum += f; if (f < 0.3) ok = false; }
        if (ok) { hit = true; if (!best || sum > best.sum) best = { sum: sum, x: ax, y: ay }; }
      }
      if (hit) run = true; else if (run) break; // 只看第一組（最靠起點），取對得最準的位置
    }
    // 格子位置不動（固定格子認得出牌時最準）；這裡只記下「沿著牌牆有沒有看到一組副露」，固定格子沒看到時用來補一組看不清的
    r.x0 = r._x0; r.y0 = r._y0; r._found = !!best;
  }
  function readRegion(k) {
    var r = CFG.regions[k]; if (!r || !r.w) return null;
    var grp = groupOf(k);
    if (grp === 'dealer') return null;
    if (r.stack && r.track) anchorStack(r);
    // 手牌區：有牌被點起來時整排會左右移一點，所以左右各試幾個位置
    var shifts = (k === 'hand' || k === 'drawn' || k === 'melds0') ? [0, -0.12, 0.12, -0.24, 0.24] : [0];
    return cellRects(r).map(function (cell) {
      var best = null;
      for (var i = 0; i < shifts.length; i++) {
        var cc = { x: cell.x + shifts[i] * cell.w, y: cell.y, w: cell.w, h: cell.h };
        var ff = features(cc, r.rot);
        // 幾乎沒有明暗變化的格子就是空的（桌面、牌的底邊）
        var om = grp.indexOf('om') === 0, c;
        if (om) {
          // 對手副露：先看這格是不是一張白白的牌（比桌面亮、沒什麼顏色），有牌才去認是哪張
          if (tileFrac(cc) < 0.3) c = { l: LBL_E, s: 1, low: false };
          else { c = classify(ff, grp); if (c.l === LBL_E || c.low) c = { l: -1, s: 0, low: true }; }
        } else c = ((grp === 'tile' || grp === 'flow') && ff.std < 7) ? { l: LBL_E, s: 1, low: false } : classify(ff, grp);
        if (!best || c.s > best.s) best = c;
        if (c.s > 0.9 && !c.low) break;
        if (shifts.length === 1) break;
      }
      return { l: best.l, s: best.s, low: best.low, x: cell.x, y: cell.y, w: cell.w, h: cell.h, r: cell.r, c: cell.c };
    });
  }
  function recognize() {
    var out = {};
    measureTable();
    Object.keys(CFG.regions).forEach(function (k) { var v = readRegion(k); if (v) out[k] = v; });
    // 判斷我有幾組副露：試 m=0..4，看哪種切法最像
    var bestM = 0, bestScore = -9;
    if (out.hand && out.melds0) {
      for (var m = 0; m <= 4; m++) {
        var cells = out.melds0.slice(0, 3 * m).concat(out.hand.slice(3 * m));
        var bad = cells.filter(function (c) { return c.l === LBL_E; }).length;
        var sc = cells.reduce(function (a, c) { return a + c.s; }, 0) / cells.length - 0.15 * bad;
        if (sc > bestScore + 0.02) { bestScore = sc; bestM = m; }
      }
      out.hand = out.hand.slice(3 * bestM);
      out.melds0 = out.melds0.slice(0, 3 * bestM);
      out.hand.forEach(function (c) { c.low = c.low && c.l !== LBL_E; });
    }
    out._m = bestM;
    lastRec = out;
    return out;
  }
  function tilesOf(cells) { return (cells || []).filter(function (c) { return c.l < 34; }).map(function (c) { return c.l; }); }
  function parseMelds(cells, maxM) {
    var g = (cells || []).map(function (c) { return c.l; });
    var melds = [], i = 0;
    while (i < g.length && melds.length < (maxM == null ? 4 : maxM)) {
      var a = g.slice(i, i + 4);
      var backs = a.filter(function (x) { return x === LBL_B; }).length;
      var faces = a.filter(function (x) { return x < 34; });
      if (a.length === 4 && faces.length >= 1 && faces.every(function (x) { return x === faces[0]; }) && backs + faces.length === 4) {
        melds.push({ type: backs >= 2 ? 'akong' : 'mkong', tile: faces[0] }); i += 4; continue;
      }
      var b = g.slice(i, i + 3);
      if (b.length === 3 && b.every(function (x) { return x < 34; })) {
        if (b[0] === b[1] && b[1] === b[2]) { melds.push({ type: 'pon', tile: b[0] }); i += 3; continue; }
        var s = b.slice().sort(function (x, y) { return x - y; });
        if (s[0] < 27 && MJ.suitOf(s[0]) === MJ.suitOf(s[2]) && s[1] === s[0] + 1 && s[2] === s[0] + 2) { melds.push({ type: 'chi', tile: s[0] }); i += 3; continue; }
      }
      i++;
    }
    return melds;
  }
  // 對手的副露：每組 3 格，至少 2 格有牌就算一組；3 張都認得才知道是什麼
  function parseStack(cells) {
    var groups = {}, out = [];
    cells.forEach(function (c) { (groups[c.r] = groups[c.r] || []).push(c); });
    for (var j = 0; j < 4; j++) {
      var g = groups[j] || [];
      var occ = g.filter(function (c) { return c.l !== LBL_E; });
      if (occ.length < 2) break;
      var t = occ.filter(function (c) { return !c.low && c.l >= 0 && c.l < 34; }).map(function (c) { return c.l; });
      var m = { type: 'pon', tile: null };
      if (t.length === 3) {
        var s2 = t.slice().sort(function (a, b) { return a - b; });
        if (s2[0] === s2[2]) m = { type: 'pon', tile: s2[0] };
        else if (s2[0] < 27 && MJ.suitOf(s2[0]) === MJ.suitOf(s2[2]) && s2[1] === s2[0] + 1 && s2[2] === s2[0] + 2) m = { type: 'chi', tile: s2[0] };
      } else if (t.length === 2 && t[0] === t[1]) m = { type: 'pon', tile: t[0] };
      out.push(m);
    }
    return out;
  }
  // 牌河只會「往後加」；被特效擋住、讀不準的格子沿用舊的
  function mergeRiver(old, cells) {
    var res = old.slice();
    for (var i = 0; i < cells.length; i++) {
      var c = cells[i];
      if (c.l >= 34 || c.low) continue;
      if (i < res.length) { if (res[i] == null || (res[i] !== c.l && c.s > 0.75)) res[i] = c.l; }
      else if (i === res.length || c.s > 0.8) { while (res.length < i) res.push(null); res.push(c.l); }
    }
    while (res.length && res[res.length - 1] == null) res.pop();
    return res;
  }
  function readNumber(cells) {
    if (!cells || cells.some(function (c) { return c.low && c.l !== LBL_E; })) return null;
    var ds = cells.filter(function (c) { return c.l >= 40 && c.l <= 49; }).map(function (c) { return c.l - 40; });
    if (!ds.length) return null;
    return ds.reduce(function (a, d) { return a * 10 + d; }, 0);
  }
  // 莊家：看哪一家旁邊有紅色的「莊」字圖示
  function redFrac(k) {
    var r = CFG.regions[k]; if (!r || !r.w || !frame.width) return 0;
    var x = Math.round(r.x * frame.width), y = Math.round(r.y * frame.height), w = Math.max(1, Math.round(r.w * frame.width)), h = Math.max(1, Math.round(r.h * frame.height));
    var d = fctx.getImageData(x, y, w, h).data, n = 0;
    for (var i = 0; i < d.length; i += 4) if (d[i] - d[i + 1] > 45 && d[i] > 90) n++;
    return n / (w * h);
  }
  function detectDealer() {
    var best = -1, bv = 0.15;
    for (var s = 0; s < 4; s++) { var v = redFrac('dealer' + s); if (v > bv) { bv = v; best = s; } }
    return best;
  }
  var pendingDealer = false;
  var RAW = [[], [], [], []]; // 牌河原始位置（被擋住讀不到的格子先留 null）
  var meldSeen = [0, 0, 0, 0], lastHandKey = '', handUnsure = 0;
  function recognizeAndApply(quiet) {
    if (!frame.width) { if (!quiet) alert('還沒有畫面'); return; }
    if (!CFG.templates.length) { if (!quiet) alert('還沒有任何範本：請先切到「標範本」，點格子告訴我那是哪張牌。'); return; }
    $('#demoNote').style.display = 'none';
    var rec = recognize();
    var ns = JSON.parse(JSON.stringify(S)), lows = 0, notes = [];
    // 新的一局：牌河全空、剩餘牌數變多
    var wall = readNumber(rec.wall);
    var allEmpty = [0, 1, 2, 3].every(function (s) { var c = rec['disc' + s]; return c && c.every(function (x) { return x.l === LBL_E && !x.low; }); });
    if (allEmpty && wall != null && wall > S.wallLeft + 8) {
      RAW = [[], [], [], []]; meldSeen = [0, 0, 0, 0];
      ns = newState(); ns.roundWind = S.roundWind; ns.seatWind = S.seatWind; ns.dealer = S.dealer; ns.streak = S.streak; ns.riskWeight = S.riskWeight; ns.sims = S.sims;
      pendingDealer = true; addLog('—— 新的一局 ——');
    }
    // 畫面是不是正常的牌桌（手牌讀得清楚、剩餘牌數讀得到）；結算、動畫時不更新對手副露
    var tableOK = wall != null && rec.hand && rec.hand.every(function (c) { return !c.low; });
    // 手牌：有讀不準的格子就先不更新（可能被特效擋住或正在抬起）
    if (rec.hand) {
      var handLow = rec.hand.filter(function (c) { return c.low; }).length;
      lows += handLow;
      // 讀不太準的格子也先用「最像的那張」，但要連續兩張畫面讀到一樣的手牌才更新（避免動畫、抬起的牌造成跳動）
      var guess = rec.hand.filter(function (c) { return c.l < 34 && (!c.low || c.s > 0.3); }).map(function (c) { return c.l; });
      var key = guess.join(',') + '|' + (rec._m || 0);
      var stable = key === lastHandKey; lastHandKey = key;
      if (!quiet || (guess.length >= 4 && handLow <= 4 && stable)) {
        ns.hand = guess;
        ns.melds[0] = parseMelds(rec.melds0, rec._m);
        handUnsure = rec.hand.filter(function (c) { return c.l < 34 && c.low; }).length;
      }
    }
    if (rec.drawn) {
      var dc = rec.drawn[0];
      if (!dc.low || (dc.l < 34 && dc.s > 0.3)) ns.drawn = dc.l < 34 ? dc.l : null; else lows++;
    }
    for (var s = 0; s < 4; s++) {
      var dk = rec['disc' + s];
      if (dk) {
        lows += dk.filter(function (c) { return c.low; }).length;
        RAW[s] = quiet ? mergeRiver(RAW[s], dk) : dk.map(function (c) { return c.l < 34 && !c.low ? c.l : null; });
        while (RAW[s].length && RAW[s][RAW[s].length - 1] == null) RAW[s].pop();
        ns.discards[s] = RAW[s].filter(function (x) { return x != null; });
      }
      if (s > 0 && rec['melds' + s] && (!quiet || tableOK)) {
        var om = parseStack(rec['melds' + s]);
        if (!om.length && CFG.regions['melds' + s]._found) om = [{ type: 'pon', tile: null }];
        // 一局之內副露只會變多，而且一次最多多一組；要連續兩張畫面都看到才算（避免特效、結算畫面誤判）
        var okGrow = om.length === ns.melds[s].length || (om.length === ns.melds[s].length + 1 && meldSeen[s] === om.length);
        meldSeen[s] = om.length;
        if (!quiet || okGrow) {
          ns.melds[s] = om.map(function (m, i) { var old = ns.melds[s][i]; return (m.tile == null && old && old.tile != null) ? old : m; });
        }
      }
      if (rec['flow' + s]) { // 花只會變多：數讀得很確定的花
        var fc2 = rec['flow' + s].filter(function (c) { return c.l === LBL_F && !c.low; }).length;
        ns.flowers[s] = quiet ? Math.max(ns.flowers[s], fc2) : fc2;
      }
    }
    // 剩餘牌數只會變少（新的一局除外）；讀不到時用「上次的數 − 新打出的張數」估
    var newDisc = ns.discards.reduce(function (a, x) { return a + x.length; }, 0) - S.discards.reduce(function (a, x) { return a + x.length; }, 0);
    if (wall != null && (allEmpty || !quiet || (wall <= S.wallLeft && wall >= S.wallLeft - 8))) ns.wallLeft = wall;
    else if ($('#autoWall').checked && newDisc > 0) ns.wallLeft = Math.max(0, S.wallLeft - newDisc);
    if (rec.round && !rec.round[0].low) ns.roundWind = rec.round[0].l - 27;
    if (rec.seat && !rec.seat[0].low) ns.seatWind = rec.seat[0].l - 27;
    // 莊家：先看「莊」字圖示；看不到時，用一局開始後第一個打牌的人
    var dz = detectDealer();
    if (dz >= 0) { if (dz !== S.dealer) addLog('莊家是 ' + SEATS[dz]); ns.dealer = dz; pendingDealer = false; }
    else if (pendingDealer && [0, 1, 2, 3].every(function (q) { return !S.discards[q].length; })) {
      var first = [0, 1, 2, 3].filter(function (q) { return ns.discards[q].length; });
      if (first.length === 1 && ns.discards[first[0]].length === 1) { ns.dealer = first[0]; addLog('莊家是 ' + SEATS[first[0]] + '（第一個打牌）'); }
      if (first.length) pendingDealer = false;
    }
    diffLog(S, ns);
    var before = JSON.stringify([S.hand, S.drawn, S.discards, S.melds, S.flowers, S.wallLeft, S.seatWind, S.roundWind]);
    var after = JSON.stringify([ns.hand, ns.drawn, ns.discards, ns.melds, ns.flowers, ns.wallLeft, ns.seatWind, ns.roundWind]);
    S = ns;
    $('#recNote').textContent = '辨識完成' + (lows ? '：有 ' + lows + ' 格不確定（橘框）' + (quiet ? '，先沿用上一次的結果' : '，請到「牌局」點牌修正') : '') + '　' + new Date().toLocaleTimeString();
    if (curPage === 'pRead') drawView();
    if (before !== after || !quiet) { renderState(); if ($('#autoAnalyze').checked) scheduleAnalyze(); }
    return rec;
  }
  $('#btnRec').onclick = function () { recognizeAndApply(false); };

  function diffLog(a, b) {
    for (var s = 0; s < 4; s++) {
      var oa = a.discards[s], ob = b.discards[s];
      if (ob.length > oa.length && oa.every(function (t, i) { return ob[i] === t; }))
        ob.slice(oa.length).forEach(function (t, k) { addLog('第' + (oa.length + k + 1) + '張 ' + SEATS[s] + ' 打 ' + MJ.tname(t)); });
      else if (ob.length < oa.length && ob.length) addLog(SEATS[s] + ' 的 ' + MJ.tname(oa[oa.length - 1]) + ' 被拿走（吃碰槓）');
      if (b.melds[s].length > a.melds[s].length)
        b.melds[s].slice(a.melds[s].length).forEach(function (x) { addLog(SEATS[s] + (x.tile == null ? ' 吃碰了一組（牌看不清，可點「讀牌」標範本）' : ' ' + { chi: '吃', pon: '碰', mkong: '明槓', akong: '暗槓' }[x.type] + ' ' + AI.meldTiles(x).map(MJ.tname).join(''))); });
      if (b.flowers[s] > a.flowers[s]) addLog(SEATS[s] + ' 補花（共 ' + b.flowers[s] + ' 張）');
    }
    if (b.drawn != null && b.drawn !== a.drawn) addLog('我 摸到 ' + MJ.tname(b.drawn));
    if (b.seatWind !== a.seatWind) addLog('門風：' + WINDS[b.seatWind]);
    if (b.roundWind !== a.roundWind) addLog('圈風：' + WINDS[b.roundWind]);
  }

  function labelText(l) { return l < 34 ? MJ.tname(l) : l === LBL_F ? '花' : l === LBL_B ? '背' : (l >= 40 && l <= 49) ? String(l - 40) : '·'; }
  // 目前區域的切圖預覽（確認方向對不對）
  function renderPreview() {
    var r = CFG.regions[curRegion], box = $('#preview');
    box.innerHTML = '';
    if (!r || !r.w || !frame.width) return;
    var recs = readRegion(curRegion);
    cellRects(r).forEach(function (cell, i) {
      features(cell, r.rot);
      var c = document.createElement('canvas'); c.width = FW; c.height = FH; c.className = 'pv';
      c.getContext('2d').drawImage(fcan, 0, 0);
      var wrap = document.createElement('span'); wrap.className = 'pvw';
      wrap.appendChild(c);
      var rec = recs && recs[i];
      if (rec) { var lab = document.createElement('small'); lab.textContent = labelText(rec.l); if (rec.low) lab.className = 'warn'; wrap.appendChild(lab); }
      box.appendChild(wrap);
    });
  }

  // ---------- 簡單模式：一個按鈕＝分享畫面＋自動讀牌＋自動建議 ----------
  function simpleStatus(n) {
    var el = $('#sStatus'); if (!el) return;
    if (!stream) { el.textContent = '還沒開始'; return; }
    if (n >= 4) el.textContent = '讀牌中 ✓' + (handUnsure ? '（手牌有 ' + handUnsure + ' 張不太確定，可到「進階 → 牌局」點牌修正）' : '');
    else el.textContent = '畫面上找不到手牌：請確認遊戲在下半部視窗、正在牌桌上（大廳、結算畫面時不會讀）';
    var h = '';
    S.hand.forEach(function (t) { h += tileHTML(t, 'smt'); });
    if (S.drawn != null) h += ' ' + tileHTML(S.drawn, 'smt hl');
    S.melds[0].forEach(function (x) { h += ' <span class="meld">' + AI.meldTiles(x).map(function (t) { return tileHTML(t, 'smt'); }).join('') + '</span>'; });
    $('#sHand').innerHTML = h || '<span class="muted">（還沒讀到）</span>';
    $('#sInfo').textContent = '圈風 ' + WINDS[S.roundWind] + '・門風 ' + WINDS[S.seatWind] + '・莊家 ' + SEATS[S.dealer] + '・剩 ' + S.wallLeft + ' 張';
    if (stream) {
      // 縮圖上畫出手牌、摸牌、剩餘牌數的框：框沒對準牌，就是位置或大小不對
      var c = $('#sThumb'), w = 260, hh = Math.round(w * frame.height / Math.max(1, frame.width)); c.width = w; c.height = hh;
      var x = c.getContext('2d'); x.drawImage(frame, 0, 0, w, hh);
      ['hand', 'drawn', 'wall', 'seat', 'disc0', 'disc1', 'disc2', 'disc3'].forEach(function (k) {
        var r = CFG.regions[k]; if (!r || !r.w) return;
        x.strokeStyle = k === 'hand' ? '#ff2d55' : '#00c8ff'; x.lineWidth = k === 'hand' ? 2 : 1;
        x.strokeRect(r.x * w, r.y * hh, r.w * w, r.h * hh);
      });
      var vw = video.videoWidth, vh = video.videoHeight;
      $('#sDiag').textContent = '分享畫面 ' + vw + '×' + vh + '・轉向 ' + ({ 0: '不轉', 1: '順時針 90°', '-1': '逆時針 90°' })[rotDir] + '・讀到 ' + n + ' 張手牌・' + new Date().toLocaleTimeString();
    }
  }
  $('#sStart').onclick = async function () {
    if (stream) { stopShare(); $('#sStart').textContent = '開始'; simpleStatus(0); return; }
    $('#autoAnalyze').checked = true;
    MJDEBUG.reset(); renderState(); // 清掉示範牌局
    await $('#btnShare').onclick();
    if (!stream) return;
    $('#sStart').textContent = '停止';
    setTimeout(function () { $('#live').checked = true; $('#live').onchange(); }, 900);
  };
  $('#sMore').onclick = function () { document.body.classList.toggle('adv'); };

  // 給自動測試／產生範本用
  window.MJDEBUG = {
    CFG: CFG, loadImage: loadImageToFrame, cellRects: cellRects, features: features, recognize: recognize, recognizeAndApply: recognizeAndApply,
    tileFrac: function (c) { return tileFrac(c); }, chooseRotationFrom: function (d) { rotDir = d; },
    featuresCell: function (k, j, kk) { var R = CFG.regions[k], c = cellRects(R).filter(function (x) { return x.r === j && x.c === kk; })[0]; return features(c, R.rot); },
    featuresAt: function (k, r, c) { var R = CFG.regions[k], cw = R.w / R.cols, ch = R.h / R.rows; return features({ x: R.x + c * cw, y: R.y + r * ch, w: cw, h: ch }, R.rot); },
    state: function () { return S; }, log: function () { return LOG; }, setState: function (o) { S = o; renderState(); }, reset: function () { S = newState(); LOG = []; RAW = [[], [], [], []]; pendingDealer = true; }
  };

  // 範本管理
  $('#tplCount').textContent = CFG.templates.length;
  $('#btnTplList').onclick = function () {
    var cnt = {}; CFG.templates.forEach(function (t) { cnt[t.l] = (cnt[t.l] || 0) + 1; });
    var missing = [];
    for (var t = 0; t < 34; t++) if (!cnt[t]) missing.push(MJ.tname(t));
    alert('共 ' + CFG.templates.length + ' 個範本。\n還沒有範本的牌：' + (missing.join(' ') || '無（34 種都有了）') + '\n數字還沒標：' + (dmiss.join(' ') || '無') + '\n圈風/門風字還沒標：' + (wmiss.join(' ') || '無') + '\n空格範本：' + (cnt[LBL_E] || 0) + '　花：' + (cnt[LBL_F] || 0) + '　牌背：' + (cnt[LBL_B] || 0));
  };
  $('#btnTplUndo').onclick = function () { CFG.templates.pop(); save(); $('#tplCount').textContent = CFG.templates.length; };
  $('#btnTplClear').onclick = function () { if (confirm2('tpl', this, '刪掉全部範本')) { CFG.templates = []; save(); $('#tplCount').textContent = 0; } };
  $('#btnExport').onclick = function () {
    var txt = JSON.stringify({ regions: CFG.regions, templates: CFG.templates, settings: settingsOf() });
    $('#cfgText').value = txt; $('#cfgBox').style.display = '';
    try { var blob = new Blob([txt], { type: 'application/json' }); var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'mj-helper-settings.json'; a.click(); } catch (e) { }
    if (navigator.clipboard) navigator.clipboard.writeText(txt).then(function () { alert('設定已複製到剪貼簿（也顯示在下方文字框）'); }, function () { alert('設定顯示在下方文字框，可全選複製'); });
  };
  function importText(txt) {
      try { var o = JSON.parse(txt); if (o.regions) CFG.regions = o.regions; if (o.templates) CFG.templates = o.templates; applySettings(o.settings); save(); $('#tplCount').textContent = CFG.templates.length; syncRegInputs(); drawView(); renderState(); alert('匯入完成'); }
      catch (e) { alert('設定格式不對'); }
  }
  $('#impIn').onchange = function () { var f = this.files[0]; if (f) f.text().then(importText); this.value = ''; };
  $('#btnImpText').onclick = function () { importText($('#cfgText').value); };
  $('#btnShowCfg').onclick = function () { $('#cfgBox').style.display = $('#cfgBox').style.display ? '' : 'none'; };

  // ---------- 分頁 ----------
  document.querySelectorAll('.tabs button').forEach(function (b) {
    b.onclick = function () {
      document.querySelectorAll('.tabs button').forEach(function (x) { x.classList.toggle('on', x === b); });
      document.querySelectorAll('.page').forEach(function (p) { p.classList.toggle('on', p.id === b.dataset.p); });
      curPage = b.dataset.p;
      if (b.dataset.p === 'pRead') drawView();
    };
  });
  window.addEventListener('resize', function () { drawView(); });

  // 示範牌局（第一次打開時看得到效果）
  if (!S.hand.length) {
    var P = function (s) { var o = [], b = []; for (var i = 0; i < s.length; i++) { var ch = s[i]; if (/[0-9]/.test(ch)) b.push(+ch); else { var base = { m: 0, p: 9, s: 18, z: 27 }[ch]; b.forEach(function (n) { o.push(base + n - 1); }); b = []; } } return o; };
    S.hand = P('2345m3467p56s1z55z'); S.drawn = P('8s')[0];
    S.discards = [P('9m1p'), P('1m9s2z4z'), P('3z1s9p7m'), P('2z1p4z')];
    S.melds[2] = [{ type: 'pon', tile: 32 }]; S.flowers = [1, 0, 2, 0]; S.wallLeft = 70;
    $('#demoNote').style.display = '';
  }
  syncRegInputs();
  renderState(); renderLog();
  $('#gdmNote').textContent = (navigator.mediaDevices && navigator.mediaDevices.getDisplayMedia) ? '這個瀏覽器支援螢幕分享。' : '這個瀏覽器偵測不到螢幕分享功能，請用「上傳截圖」。';
})();
