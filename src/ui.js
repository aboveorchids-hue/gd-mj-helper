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
  var STORE = 'mjhelper.v2';

  function load() { try { return JSON.parse(localStorage.getItem(STORE) || 'null'); } catch (e) { return null; } }
  function save() {
    try { localStorage.setItem(STORE, JSON.stringify({ regVer: REG_VER, regions: CFG.regions, userTemplates: CFG.userTemplates, settings: settingsOf() })); $('#saveNote').textContent = '已存在這台 iPad'; }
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
    ['disc0', '我的牌河', 2, 15, 0, 'lr-tb', 'tile', [522, 2070, 1638, 2236]],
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
    ['melds3', '上家吃碰槓（斜放一疊）', 4, 3, 0, 'lr-tb', 'om3', null]
  ];
  var DEF_BY = {}; REGION_DEFS.forEach(function (d) { DEF_BY[d[0]] = d; });
  // 對手的吃碰槓：一組一組疊著放。x0,y0=第一組第一張的左上角，tw,th=一張的大小，sx,sy=同一組下一張的位移，gx,gy=組與組之間多出來的空隙（原生像素）
  var STACK_DEFS = {
    // 上家的第一組在左上角（離你最遠那端），找不到時沿著 track 這條線找第一組牌當起點
    melds1: { x0: 2087, y0: 2140, tw: 100, th: 35, sx: -24, sy: -33, gx: -15, gy: -24 },
    melds2: { rot: 180, x0: 1603, y0: 1560, tw: 46, th: 52, sx: -47.5, sy: 0, gx: -14, gy: 0 },
    melds3: { x0: 597, y0: 1568, tw: 80, th: 27, sx: -20, sy: 27.5, gx: -8, gy: 12, track: [660, 1525, 380, 1880] }
  };
  var OLD_STACK0 = { melds3: [535, 1650] }; // 舊版預設的起點（存下來的設定是這個就換成新的）
  // 對手吃碰槓的每一張牌：牌面在畫面上是個平行四邊形（原生座標）。拉正之後跟牌河的範本比。
  // P0＝第一組第一張「轉正後牌面的左上角」；d＝同一組的下一張；e＝組與組之間多出來的空隙；U、V＝轉正後往右一整張、往下一整張；
  // per＝每往後一組間距放大多少、sz＝牌面放大多少（透視：越靠近你越大）；box＝看「這格有沒有牌」的方框（相對 P：x, y, 寬, 高）
  // 一組吃的牌：被吃的那張放中間，另外兩張小的在前、大的在後
  var STACKQ = {
    melds1: { P0: [2113.3, 2169], d: [-27, -38], e: [-1.5, -13.4], U: [-18, -25], V: [79, 0], per: -0.11, sz: -0.04, box: [-26.6, -30, 100, 35] },
    melds2: { P0: [1647.7, 1598.6], d: [-47, 0], e: [-14, 0], U: [-41.4, 0], V: [0, -41.6], per: 0, sz: 0, box: [-44.7, -38.6, 46, 52] },
    melds3: { P0: [660.5, 1570], d: [-16.5, 24], e: [-5, 7.7], U: [-15.8, 22.6], V: [-64, 0], per: 0.105, sz: 0.06, box: [-63.8, -2.1, 74.4, 25.1] }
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
  // 舊版存下來（或匯入）的上家副露起點是錯的那個位置：換成新的預設
  function fixOldStacks(regs) {
    Object.keys(OLD_STACK0).forEach(function (k) {
      var r = regs[k], o = OLD_STACK0[k], d = STACK_DEFS[k];
      if (r && r.stack && Math.abs(r.x0 * NW - o[0]) < 1.5 && Math.abs(r.y0 * NH - o[1]) < 1.5) { r.x0 = d.x0 / NW; r.y0 = d.y0 / NH; }
    });
  }
  var DEFAULT_TEMPLATES = /*DEFAULT_TEMPLATES*/[];
  var CFG = { regions: defaultRegions(), templates: DEFAULT_TEMPLATES.slice(), userTemplates: [] }; // 內建範本＋你自己教的
  var REG_VER = 3; // 預設框改過時加 1：舊版存下來的框就不用（簡單模式不會手動改框）
  var saved = load();
  if (saved) {
    if (saved.regions && saved.regVer === REG_VER) Object.keys(saved.regions).forEach(function (k) { if (STACK_DEFS[k] && !saved.regions[k].stack) return; if (CFG.regions[k]) { CFG.regions[k] = saved.regions[k]; if (!CFG.regions[k].order) CFG.regions[k].order = DEF_BY[k][5]; } });
    fixOldStacks(CFG.regions);
    if (saved.userTemplates && saved.userTemplates.length) { CFG.userTemplates = saved.userTemplates; CFG.templates = DEFAULT_TEMPLATES.concat(CFG.userTemplates); }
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
        var q3 = '<span class="tile empty smt">?</span>';
        h += '<span class="meld tap" data-act="rmMeld" data-s="' + s + '" data-i="' + i + '">' + (x.tile == null ? q3 + (x.got != null ? tileHTML(x.got, 'smt') : q3) + q3 : AI.meldTiles(x).map(function (t) { return tileHTML(t, 'smt'); }).join('')) + '<em>' + (x.tile == null ? '吃碰' : { chi: '吃', pon: '碰', mkong: '明槓', akong: '暗槓' }[x.type]) + '</em></span>';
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
  var pool = [], jobId = 0, busy = false, jobKind = '';
  function coreCount() {
    var hc = navigator.hardwareConcurrency || 8;
    var want = +$('#cores').value || 0;
    return Math.max(1, Math.min(16, want || Math.max(hc, 8)));
  }
  function getPool(n) {
    if (pool.length === n && !busy) return pool;
    // 上一次還沒算完就有新的牌：舊的不要了，直接換一批新的執行緒
    pool.forEach(function (w) { w.terminate(); });
    pool = []; busy = false;
    var src = document.getElementById('engine').textContent +
      '\nself.onmessage=function(e){var d=e.data,r;if(d.kind==="claim")r=AI.claimEval(d.st,d.keys,d.sims);else r=AI.advise(d.st,{sims:d.st.sims,only:d.only});self.postMessage({id:d.id,r:r});};';
    var url;
    try { url = URL.createObjectURL(new Blob([src], { type: 'text/javascript' })); } catch (e) { return []; }
    for (var i = 0; i < n; i++) { try { pool.push(new Worker(url)); } catch (e) { break; } }
    return pool;
  }
  // 目前的建議（簡單模式顯示用）：discard＝輪到我打牌；claim＝等別人打牌（先算好吃碰）；none＝其他
  var ADV = { mode: 'none', r: null, claim: null, claimKey: '', handKey: '', msg: '' };
  function analyze() {
    var all = S.hand.length + (S.drawn != null ? 1 : 0) + 3 * S.melds[0].length;
    if (all === 13 && S.drawn == null) { analyzeClaims(); return; }
    if (all !== 14) {
      jobId++; // 還在算的舊結果作廢
      $('#advice').innerHTML = '<p class="muted">輪到你打牌時（手牌＋摸牌＋副露 = 14 張）會建議打哪張；等別人打牌時（13 張）會先算好吃碰。現在是 ' + all + ' 張。</p>';
      ADV.mode = 'none'; ADV.msg = all ? '手牌讀到 ' + all + ' 張（要 13 或 14 張），等畫面穩定…' : '等手牌出現…'; renderSimpleAdvice(); return;
    }
    var st = JSON.parse(JSON.stringify(S));
    var id = ++jobId, t0 = performance.now();
    var cands = AI.candidates(st).sort(function (a, b) { return b.cost - a.cost; });
    ADV.mode = 'discard'; ADV.r = null; ADV.st = st; ADV.pre = null;
    // 剛吃碰完：先拿「等別人打牌時」算好的「叫了之後打哪張」頂著，馬上就有建議，算完再換成新的
    var cc = ADV.claim;
    if (cc && cc.rows && st.melds[0].length === cc.st.melds[0].length + 1) {
      var nm = st.melds[0][st.melds[0].length - 1];
      cc.rows.forEach(function (r) { r.opts.forEach(function (o) { if (o.discard != null && o.meld && o.meld.tile === nm.tile && (o.meld.type === nm.type || (o.meld.type !== 'chi' && nm.type !== 'chi'))) ADV.pre = { t: o.discard }; }); });
    }
    renderSimpleAdvice();
    var ws = getPool(coreCount());
    if (!ws.length) { $('#advice').innerHTML = '<p class="muted">計算中…</p>'; setTimeout(function () { showAdvice(AI.advise(st, { sims: st.sims }), 1, performance.now() - t0); }, 10); return; }
    // 依工作量平均分給每個執行緒
    var buckets = ws.map(function () { return { load: 0, tiles: [] }; });
    cands.forEach(function (c) { buckets.sort(function (a, b) { return a.load - b.load; }); buckets[0].tiles.push(c.tile); buckets[0].load += c.cost; });
    var jobs = buckets.filter(function (b) { return b.tiles.length; });
    $('#advice').innerHTML = '<p class="muted">計算中…（' + jobs.length + ' 個核心）</p>';
    var done = 0, merged = null; busy = true; jobKind = 'discard';
    jobs.forEach(function (b, i) {
      var w = ws[i];
      w.onmessage = function (e) {
        if (e.data.id !== jobId) return;
        var r = e.data.r;
        if (r.error) { busy = false; showAdvice(r); return; }
        if (!merged) merged = r; else merged.rows = merged.rows.concat(r.rows);
        if (++done === jobs.length) { busy = false; AI.finish(merged.rows); showAdvice(merged, jobs.length, performance.now() - t0); }
      };
      w.postMessage({ id: id, st: st, only: b.tiles });
    });
  }
  $('#btnAnalyze').onclick = analyze;

  // ---------- 等別人打牌時：先把「每張牌被打出來時要不要糊／槓／碰／吃」算好 ----------
  function claimKeys(st) {
    var nd = st.discards.reduce(function (a, d) { return a + d.length; }, 0);
    var hk = JSON.stringify([st.hand.slice().sort(function (a, b) { return a - b; }), st.melds[0], st.seatWind, st.roundWind, st.dealer, st.streak, st.flowers[0], st.riskWeight, st.sims]);
    return { hand: hk, full: hk + '|' + Math.floor(nd / 6) + '|' + JSON.stringify(st.melds.slice(1).map(function (m) { return m.length; })) + JSON.stringify(st.tenpai) };
  }
  function analyzeClaims() {
    var st = JSON.parse(JSON.stringify(S)), keys = claimKeys(st);
    if (busy && jobKind === 'discard') jobId++; // 上一手的打牌建議還在算：不要了
    ADV.mode = 'claim';
    if (keys.full === ADV.claimKey && ADV.claim) { renderSimpleAdvice(); return; }
    if (ADV.claim && ADV.claim.pending && keys.hand === ADV.handKey && busy) { renderSimpleAdvice(); return; } // 同一手牌還在算：先算完（只是多了幾張牌河，差不多）
    var plan = AI.claimPlan(st); if (!plan) return;
    jobId++; // 還在算的舊結果作廢（例如上一手的打牌建議）
    var keep = ADV.claim && keys.hand === ADV.handKey ? ADV.claim.rows : null; // 只是多了幾張牌河：舊的結果先留著用
    ADV.claimKey = keys.full; ADV.handKey = keys.hand;
    ADV.claim = { plan: plan, rows: keep, pending: true, st: st, t0: performance.now() };
    $('#advice').innerHTML = '<p class="muted">等別人打牌：計算吃碰建議…</p>';
    // 要算的組合很多時，每個少模擬幾次（總量大約固定），讓建議在別人打牌前就出來
    var units = plan.units, sims = Math.round(Math.max(80, Math.min(st.sims / 2, 8000 / Math.max(1, units.length))));
    if (!units.length) { finishClaims({}); return; }
    var ws = getPool(coreCount());
    if (!ws.length) { setTimeout(function () { var res = {}; AI.claimEval(st, null, sims).forEach(function (r) { res[r.key] = r; }); finishClaims(res); }, 10); return; }
    var buckets = ws.map(function () { return { keys: [], load: 0 }; });
    units.forEach(function (u) { buckets.sort(function (a, b) { return a.load - b.load; }); buckets[0].keys.push(u.key); buckets[0].load += u.cost; });
    var jobs = buckets.filter(function (b) { return b.keys.length; }), done = 0, res = {}, id = ++jobId; busy = true; jobKind = 'claim';
    jobs.forEach(function (b, i) {
      ws[i].onerror = function (e) { console.error('claim worker', e.message); };
      ws[i].onmessage = function (e) {
        if (e.data.id !== jobId) return;
        e.data.r.forEach(function (r) { res[r.key] = r; });
        if (++done === jobs.length) { busy = false; finishClaims(res); }
      };
      ws[i].postMessage({ id: id, kind: 'claim', st: st, keys: b.keys, sims: sims });
    });
    renderSimpleAdvice();
  }
  function finishClaims(res) {
    var c = ADV.claim; if (!c) return;
    var old = c.rows;
    c.rows = AI.claimSummary(c.st, c.plan, res); c.pending = false; c.ms = performance.now() - c.t0;
    if (old) stickClaims(old, c.rows);
    renderClaimTable(); renderSimpleAdvice();
  }
  var ACT = { pon: '碰', kong: '槓', chi: '吃', ron: '胡', pass: '過' };
  // 同一手牌重算吃碰表時（只是多了幾張牌河）：差不多的地方維持上一次的說法，不要一下吃一下過、一下打這張一下打那張
  function stickClaims(oldRows, rows) {
    rows.forEach(function (r) {
      var o = oldRows.filter(function (x) { return x.tile === r.tile; })[0]; if (!o) return;
      r.opts.forEach(function (x) {
        var ox = o.opts.filter(function (y) { return y.kind === x.kind && JSON.stringify(y.use) === JSON.stringify(x.use); })[0];
        if (!ox || ox.discard == null || x.discard == null || ox.discard === x.discard || !x.cand) return;
        var prev = x.cand.filter(function (q) { return q.d === ox.discard; })[0];
        if (prev && x.score - prev.score <= Math.max(0.03, 0.05 * Math.abs(x.score)) + 1.5 * (x.se || 0)) x.discard = ox.discard;
      });
      ['up', 'other'].forEach(function (k) {
        if (r[k] && o[k] && r[k].close && r[k].action !== o[k].action) {
          r[k].action = o[k].action;
          if (o[k].action !== 'pass') r[k].best = r.opts.filter(function (x) { return x.kind === o[k].action && x.score != null; }).sort(function (a, b) { return b.score - a.score; })[0] || r[k].best;
        }
      });
      r.best = r.up.best; r.close = r.up.close; r.action = r.ron && r.ron.ok ? 'ron' : r.up.action;
    });
  }
  function renderClaimTable() { // 進階頁的完整表
    var c = ADV.claim; if (!c || !c.rows) return;
    var h = '<p><b>等別人打牌：每張牌被打出來時要不要叫</b>（' + (c.ms ? (c.ms / 1000).toFixed(1) + ' 秒' : '') + '）</p><table class="adv"><tr><th>牌</th><th>上家打</th><th>下家／對家打</th><th>不叫的分數</th><th>叫了最好的打法</th></tr>';
    c.rows.forEach(function (r) {
      var cell = function (d) { return (d.action === 'pass' ? '過' : ACT[d.action] + (d.best && d.best.discard != null ? ' → 打 ' + MJ.tname(d.best.discard) : '')) + (d.close ? ' ≈' : ''); };
      var ron = r.ron ? (r.ron.ok ? '<b>胡</b> ' + r.ron.fan + ' 番' : '胡不了（' + r.ron.fan + ' 番不夠 3 番）') : '';
      h += '<tr><td>' + tileHTML(r.tile, 'smt') + '</td><td>' + (ron || cell(r.up)) + '</td><td>' + (ron || cell(r.other)) + '</td><td>' + (r.pass ? r.pass.score.toFixed(2) : '—') + '</td><td>' +
        (r.up.best ? ACT[r.up.best.kind] + ' ' + r.up.best.score.toFixed(2) + '（胡率 ' + pct(r.up.best.pWin || 0) + '）' : '—') + '</td></tr>';
    });
    $('#advice').innerHTML = h + '</table><p class="muted">分數＝進攻值 − 防守權重 × 風險；不叫的話下一巡也要打一張，用「打了不會變慢的牌裡最安全那張」估風險。≈ 表示兩邊差不多。</p>';
  }

  function pct(x) { return (x * 100).toFixed(x < 0.1 ? 1 : 0) + '%'; }
  // 同一手牌：上一次建議的那張還在「差不多」的範圍內，就繼續建議它（不要一下這張一下那張）
  var STICK = { key: '', tile: null };
  function handKeyOf(st) { return JSON.stringify([st.hand.slice().sort(function (a, b) { return a - b; }), st.drawn, st.melds[0]]); }
  function stickTop(r) {
    var key = ADV.st ? handKeyOf(ADV.st) : '', rows = r.rows;
    if (key === STICK.key && STICK.tile != null && rows[0] && rows[0].tile !== STICK.tile) {
      var i = rows.findIndex(function (x) { return x.tile === STICK.tile; });
      if (i > 0 && rows[i].close) { var prev = rows.splice(i, 1)[0]; prev.why = rows[0].why; prev.close = false; rows.unshift(prev); rows[1].close = true; }
    }
    STICK = { key: key, tile: rows[0] ? rows[0].tile : null };
  }
  function whyText(r) { // 這次為什麼這樣打
    var top = r.rows[0], sh = top.shanten === 0 ? '打了就聽牌（等 ' + top.uke + ' 張）' : top.shanten < 0 ? '' : '打了 ' + top.shanten + ' 向聽、進張 ' + top.uke + ' 張';
    if (top.why === 'safe') {
      var s = 1; for (var q = 2; q <= 3; q++) if (r.danger.opp[q].tenpai > r.danger.opp[s].tenpai) s = q;
      return '防守：' + SEATS[s] + '可能聽牌了（約 ' + pct(r.danger.opp[s].tenpai) + '），先打安全一點的・' + sh;
    }
    var exact = top.dir === '聽牌' || top.dir === '一向聽';
    var dir = !top.dir || top.dir === '—' ? '' : exact ? '照實際番數算，胡了約 ' + top.dirFan + ' 番' : top.dir + '（約 ' + top.dirFan + ' 番）';
    if (top.why === 'dir') return (exact ? '番數比較高：' + dir + '，值得慢一點' : '做' + dir + '：照這個方向打，值得慢一點') + '・' + sh;
    return '最快：' + sh + (dir ? '・' + (exact ? dir : '方向 ' + dir) : '');
  }
  function showAdvice(r, cores, ms) {
    if (r.error) { $('#advice').innerHTML = '<p class="warn">' + r.error + '</p>'; ADV.mode = 'none'; ADV.msg = r.error; renderSimpleAdvice(); return; }
    var h = '';
    if (r.tsumo) {
      if (r.tsumo.ok) h += '<div class="big good">可以自摸！' + r.tsumo.fan + ' 番（不含花），每家約付 ' + Math.round(r.tsumo.pay / 3) + '　' + r.tsumo.detail.list.map(function (x) { return x[0] + (x[2] > 1 ? '×' + x[2] : ''); }).join('、') + '</div>';
      else h += '<div class="big warn">牌已成形但只有 ' + r.tsumo.fan + ' 番，未到 3 番起糊</div>';
    }
    stickTop(r);
    var top = r.rows[0];
    h += '<div class="big">建議打：' + tileHTML(top.tile, 'hl') + '<span class="sub">' + whyText(r) + '</span></div>';
    h += '<table class="adv"><tr><th>打</th><th>打完向聽</th><th>進張</th><th>聽牌後等幾張</th><th>胡牌機率（估）</th><th>方向</th><th>進攻值</th><th>放槍率</th><th>風險</th><th>分數</th></tr>';
    r.rows.forEach(function (x, i) {
      h += '<tr class="' + (i === 0 ? 'best' : '') + '"><td>' + tileHTML(x.tile, 'smt') + '</td><td>' + x.shanten + '</td><td title="' + x.ukeTiles.map(MJ.tname).join(' ') + '">' + x.uke + '</td><td>' + (x.shanten <= 1 ? x.wait.toFixed(1) : '—') + '</td><td>' + pct(x.pWin) + '</td><td>' + (x.dir || '—') + (x.dirFan ? ' ' + x.dirFan + '番' : '') + '</td><td>' + x.ev.toFixed(2) + '</td><td class="' + (x.pDeal > 0.08 ? 'warn' : '') + '">' + pct(x.pDeal) + '</td><td>' + x.risk.toFixed(2) + '</td><td><b>' + x.score.toFixed(2) + '</b>' + (x.close ? ' <span class="mini">≈</span>' : '') + '</td></tr>';
    });
    h += '</table><div class="opp">';
    for (var s = 1; s <= 3; s++) {
      var o = r.danger.opp[s];
      h += '<span>' + SEATS[s] + '：聽牌機率 ' + pct(o.tenpai) + '・估 ' + o.fan + ' 番' + (o.tendency.focus != null ? '・疑似做' + ['萬', '筒', '索'][o.tendency.focus] + '子' : '') + '</span>';
    }
    h += '</div><p class="muted">打法分兩段：離聽牌還遠時照方向估——每種靠打牌能做的牌型（平和、斷么、混一色、清一色、碰碰和、七對、三色、花龍、清龍、字牌刻子、么九、全大中小…約 40 種）各算「還差幾步、進張、牌摸完前做得出來的機率、值幾番」，取最划算的方向；一向聽、聽牌時直接算「會胡哪幾張、胡了實際幾番」（邊張、單釣、和絕張、自摸這些都算進去，不夠 3 番的不算）。同一手牌算出來一定一樣。有人可能聽牌時（聽牌機率超過 25%）才開始扣放槍風險，越可能聽牌扣越多。分數＝進攻值 − ' + S.riskWeight.toFixed(1) + ' × 風險。' + (cores ? '（' + cores + ' 核心，' + (ms / 1000).toFixed(1) + ' 秒）' : '') + '標 ≈ 的跟建議那張差不多。</p>';
    $('#advice').innerHTML = h;
    ADV.mode = 'discard'; ADV.r = r; renderSimpleAdvice();
  }

  // ---------- 簡單模式的建議：大字大牌，一眼看得到 ----------
  var CLAIMQ = null, LASTD = null; // CLAIMQ：遊戲正在問要不要吃碰（手牌變暗，亮著的是要用到的牌）；LASTD：剛剛誰打了什麼
  function seatDecision(r, s) { return s === 3 ? r.up : r.other; }
  function bannerFor(r, seat) { // seat：誰打的（不知道時給 null）
    var t = tileHTML(r.tile, 'big');
    var who = seat == null || seat < 0 ? '別人打' : SEATS[seat] + '打';
    if (r.ron && r.ron.ok) return '<div class="banner ron">' + who + ' ' + t + '<span class="bw">胡！</span><span class="bs">' + r.ron.fan + ' 番</span></div>';
    var d = seat == null || seat < 0 ? r.other : seatDecision(r, seat); // 不知道誰打的、或不是上家打的：只能碰槓
    if (!r.pass && r.opts.some(function (x) { return !x.skip; })) return '<div class="banner wait">' + who + ' ' + t + '<span class="bs">還在算…</span></div>';
    if (d.action === 'pass') return '<div class="banner no">' + who + ' ' + t + '<span class="bw">過</span><span class="bs">' + (d.best && d.close ? '（' + ACT[d.best.kind] + '也可以，差不多）' : d.best ? '叫了分數比較低' : '叫了也沒變快') + '</span></div>';
    var b = d.best;
    return '<div class="banner go">' + who + ' ' + t + '<span class="bw">' + ACT[b.kind] + '！</span>' + (b.kind === 'chi' ? '<span class="bs">用 ' + b.use.map(function (x) { return tileHTML(x, 'mid'); }).join('') + '</span>' : '') +
      (b.discard != null ? '<span class="bs">然後打</span>' + tileHTML(b.discard, 'big') : '') + (d.close ? '<span class="bs">（跟不叫差不多）</span>' : '') + '</div>';
  }
  function focusRows(rows) { // 遊戲正在問的那張；不然就是剛剛別人打的那張
    var res = [];
    if (CLAIMQ && Date.now() - CLAIMQ.at < 15000) {
      var L = {}; CLAIMQ.light.forEach(function (t) { if (t < 34) L[t] = 1; });
      var lk = Object.keys(L).sort().join(',');
      rows.forEach(function (r) {
        var u = {}; r.opts.forEach(function (o) { o.use.forEach(function (t) { u[t] = 1; }); });
        var uk = Object.keys(u).sort().join(','), uo = {};
        r.opts.filter(function (o) { return o.kind !== 'chi'; }).forEach(function (o) { o.use.forEach(function (t) { uo[t] = 1; }); });
        // 亮著的牌包含吃要用的牌 → 一定是上家打的；只有碰要用的牌 → 不知道是誰（照只能碰槓算）
        if (uk === lk) res.push({ r: r, seat: Object.keys(uo).sort().join(',') === lk ? -1 : 3 });
        else if (Object.keys(uo).sort().join(',') === lk) res.push({ r: r, seat: -1 });
      });
      if (res.length) return res;
    }
    // 沒看到遊戲在問（例如讀不到變暗）：剛有人打了一張，而且我真的能叫（上家打的才能吃；下家、對家打的只能碰、槓、胡）
    if (LASTD && Date.now() - LASTD.at < 6000) rows.forEach(function (r) {
      if (r.tile !== LASTD.t) return;
      var can = (r.ron && r.ron.ok) || r.opts.some(function (o) { return LASTD.s === 3 || o.kind !== 'chi'; });
      if (can) res.push({ r: r, seat: LASTD.s });
    });
    return res;
  }
  function renderSimpleAdvice() {
    var sb = $('#sAdvice'); if (!sb) return;
    var h = '', warn = handUnsure ? '<div class="sWarn">⚠ 手牌有 ' + handUnsure + ' 張讀不太準（橘框），建議可能不對：點一下那張告訴我</div>' : '';
    if (ADV.mode === 'discard') {
      var r = ADV.r;
      if (!r && ADV.pre) h = '<div class="dMain"><span class="dLab">打</span>' + tileHTML(ADV.pre.t, 'huge') + '<span class="dSub">吃碰前先算好的<br>正在重新算…</span></div>';
      else if (!r) h = '<div class="dMain"><span class="dLab">算一下…</span></div>';
      else {
        var top = r.rows[0];
        if (r.tsumo && r.tsumo.ok) h += '<div class="banner ron"><span class="bw">自摸！</span><span class="bs">' + r.tsumo.fan + ' 番＋花 ' + (S.flowers[0] || 0) + '</span></div>';
        h += '<div class="dMain"><span class="dLab">打</span>' + tileHTML(top.tile, 'huge') + '<span class="dSub">' + whyText(r).replace('・', '<br>') + '<br>胡率 ' + pct(top.pWin) + '・放槍 ' + pct(top.pDeal) + '</span></div>';
        var alt = r.rows.slice(1, 3).filter(function (x) { return x.close; });
        if (alt.length) h += '<div class="muted">差不多的：' + alt.map(function (x) { return tileHTML(x.tile, 'mid'); }).join(' ') + '</div>';
      }
    } else if (ADV.mode === 'claim' && ADV.claim) {
      var c = ADV.claim, rows = c.rows || c.plan.tiles.map(function (e) { return { tile: e.tile, ron: e.ron, opts: e.opts.map(function (o) { return { kind: o.kind, use: o.use, skip: !!o.skip }; }), up: { action: 'pass' }, other: { action: 'pass' }, pass: null }; });
      var foc = focusRows(rows);
      // 只有要做選擇的時候才給建議：遊戲在問要不要吃碰胡（或剛有人打了我能叫的牌）
      if (CLAIMQ && !foc.length && Date.now() - CLAIMQ.at < 15000) h += '<div class="banner wait"><span class="bs">遊戲在問要不要吃碰，這張我沒算到，請自己判斷</span></div>';
      foc.forEach(function (f) { h += bannerFor(f.r, f.seat); });
      if (!h) h = '<div class="muted">等別人打牌…（輪到你打牌、或可以吃碰胡的時候才會出建議）</div>';
    } else h = '<div class="muted">' + (ADV.msg || '等你摸牌…') + '</div>';
    sb.innerHTML = warn + h;
    markRecTile();
  }
  function markRecTile() { // 手牌那排把建議打的那張框起來
    document.querySelectorAll('#sHand .tile.rec').forEach(function (el) { el.classList.remove('rec'); });
    if (ADV.mode !== 'discard' || !ADV.r || !ADV.r.rows.length) return;
    var t = ADV.r.rows[0].tile;
    if (S.drawn === t) { var d = document.querySelector('#sHand [data-hd] .tile'); if (d) { d.classList.add('rec'); return; } }
    var els = document.querySelectorAll('#sHand [data-hi]');
    for (var i = 0; i < els.length; i++) if (lastHand[+els[i].dataset.hi] && lastHand[+els[i].dataset.hi].l === t) { els[i].querySelector('.tile').classList.add('rec'); return; }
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
  var frame = document.createElement('canvas'); // 分享畫面（已轉正）
  var fctx = frame.getContext('2d', { willReadFrequently: true });
  var view = $('#view'), vctx = view.getContext('2d');
  var video = $('#video');
  var stream = null, liveTimer = null;
  var curRegion = 'hand', mode = 'draw', curPage = 'pGame';
  var HAND_KEYS = { hand: 1, drawn: 1, melds0: 1 };

  // ---------- 遊戲畫面在分享畫面裡的位置（自動校正） ----------
  // 所有框都以「錄影原生畫面」（2384×3180）記錄。GEO 把框換到目前的畫面：
  // 畫面座標（先把畫面縮放成寬 2384） = o + s × 原生座標。遊戲開在別的位置、縮小、或是在「照片」裡播錄影都能對上。
  var GEO = { s: 1, ox: 0, oy: 0, score: 0, found: true };
  var RES = { x: 0, y: 0 }; // 手牌區額外微調（畫面比例）
  function frameHn() { return frame.width ? frame.height * NW / frame.width : NH; }
  function mapRect(c, key) {
    var Hn = frameHn();
    var o = { x: (GEO.ox + GEO.s * c.x * NW) / NW, y: (GEO.oy + GEO.s * c.y * NH) / Hn, w: c.w * GEO.s, h: c.h * GEO.s * NH / Hn, r: c.r, c: c.c, order: c.order };
    if (key && HAND_KEYS[key]) { o.x += RES.x; o.y += RES.y; }
    return o;
  }
  function unmapRect(c, key) {
    var Hn = frameHn(), x = c.x, y = c.y;
    if (key && HAND_KEYS[key]) { x -= RES.x; y -= RES.y; }
    return { x: (x * NW - GEO.ox) / GEO.s / NW, y: (y * Hn - GEO.oy) / GEO.s / NH, w: c.w / GEO.s, h: c.h / GEO.s * Hn / NH };
  }
  var REF = /*REF_DATA*/null; // 錄影畫面下方（手牌＋底部黑條）的灰階縮圖，用來找遊戲畫面
  (function () {
    if (!REF) return;
    ['r16', 'r4'].forEach(function (k) {
      var bin = atob(REF[k].b64), d = new Float32Array(bin.length);
      for (var i = 0; i < bin.length; i++) d[i] = bin.charCodeAt(i);
      REF[k].d = d;
    });
  })();
  function grayOf(div) {
    var w = Math.round(NW / div), h = Math.round(frame.height * w / frame.width);
    var c = document.createElement('canvas'); c.width = w; c.height = h;
    var x = c.getContext('2d', { willReadFrequently: true });
    x.imageSmoothingEnabled = true; x.imageSmoothingQuality = 'high';
    x.drawImage(frame, 0, 0, w, h);
    var d = x.getImageData(0, 0, w, h).data, g = new Float32Array(w * h);
    for (var i = 0, j = 0; i < g.length; i++, j += 4) g[i] = 0.299 * d[j] + 0.587 * d[j + 1] + 0.114 * d[j + 2];
    var img = { w: w, h: h, g: g }, W = w + 1, S1 = new Float64Array(W * (h + 1)), S2 = new Float64Array(W * (h + 1));
    for (var y = 1; y <= h; y++) {
      var r1 = 0, r2 = 0;
      for (var xx = 1; xx <= w; xx++) { var v = g[(y - 1) * w + xx - 1]; r1 += v; r2 += v * v; S1[y * W + xx] = S1[(y - 1) * W + xx] + r1; S2[y * W + xx] = S2[(y - 1) * W + xx] + r2; }
    }
    img.S1 = S1; img.S2 = S2; img.W = W;
    return img;
  }
  function scaleTpl(ref, s) { // 雙線性縮放範本，減掉平均
    var tw = Math.max(4, Math.round(ref.w * s)), th = Math.max(4, Math.round(ref.h * s)), t = new Float32Array(tw * th), m = 0;
    for (var y = 0; y < th; y++) {
      var sy = Math.min(ref.h - 1.001, Math.max(0, (y + 0.5) / s - 0.5)), y0 = sy | 0, fy = sy - y0;
      for (var x = 0; x < tw; x++) {
        var sx = Math.min(ref.w - 1.001, Math.max(0, (x + 0.5) / s - 0.5)), x0 = sx | 0, fx = sx - x0;
        var a = ref.d[y0 * ref.w + x0], b = ref.d[y0 * ref.w + x0 + 1], c = ref.d[(y0 + 1) * ref.w + x0], d = ref.d[(y0 + 1) * ref.w + x0 + 1];
        var v = (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy;
        t[y * tw + x] = v; m += v;
      }
    }
    m /= t.length;
    var n2 = 0; for (var i = 0; i < t.length; i++) { t[i] -= m; n2 += t[i] * t[i]; }
    return { w: tw, h: th, t: t, n: Math.sqrt(n2) || 1 };
  }
  function nccAt(img, tp, x, y) { // 正規化相關係數
    var W = img.W, x1 = x + tp.w, y1 = y + tp.h, n = tp.w * tp.h;
    var s1 = img.S1[y1 * W + x1] - img.S1[y * W + x1] - img.S1[y1 * W + x] + img.S1[y * W + x];
    var s2 = img.S2[y1 * W + x1] - img.S2[y * W + x1] - img.S2[y1 * W + x] + img.S2[y * W + x];
    var v = s2 - s1 * s1 / n; if (v <= 1e-6) return -1;
    var dot = 0, g = img.g, t = tp.t, iw = img.w;
    for (var j = 0; j < tp.h; j++) { var o = (y + j) * iw + x, q = j * tp.w; for (var i = 0; i < tp.w; i++) dot += g[o + i] * t[q + i]; }
    return dot / (Math.sqrt(v) * tp.n);
  }
  function geoSearch() { // 粗找：寬 149 的縮圖上試各種大小與位置
    var g = grayOf(16), best = { v: -2 };
    for (var s = 0.45; s <= 1.031; s += 0.02) {
      var tp = scaleTpl(REF.r16, s); if (tp.w > g.w || tp.h > g.h) continue;
      for (var y = Math.floor(g.h * 0.3); y + tp.h <= g.h; y++) for (var x = 0; x + tp.w <= g.w; x++) {
        var v = nccAt(g, tp, x, y); if (v > best.v) best = { v: v, s: s, x: x, y: y };
      }
    }
    return best;
  }
  function geoRefine(c) { // 細調：寬 596 的縮圖
    var g = grayOf(4), b = { v: -2 };
    for (var s = c.s - 0.03; s <= c.s + 0.0301; s += 0.005) {
      var tp = scaleTpl(REF.r4, s);
      for (var y = c.y * 4 - 10; y <= c.y * 4 + 10; y += 2) for (var x = c.x * 4 - 10; x <= c.x * 4 + 10; x += 2) {
        if (x < 0 || y < 0 || x + tp.w > g.w || y + tp.h > g.h) continue;
        var v = nccAt(g, tp, x, y); if (v > b.v) b = { v: v, s: s, x: x, y: y, tp: tp };
      }
    }
    if (b.tp) {
      var b2 = b;
      for (var dy = -1; dy <= 1; dy++) for (var dx = -1; dx <= 1; dx++) {
        var x2 = b.x + dx, y2 = b.y + dy; if (x2 < 0 || y2 < 0 || x2 + b.tp.w > g.w || y2 + b.tp.h > g.h) continue;
        var v2 = nccAt(g, b.tp, x2, y2); if (v2 > b2.v) b2 = { v: v2, s: b.s, x: x2, y: y2, tp: b.tp };
      }
      b = b2;
    }
    // 跟「位置大小都跟錄影一樣」比：差不多就用原樣，最準
    var tpI = scaleTpl(REF.r4, 1), yI = Math.round(REF.y0 / 4);
    if (tpI.w <= g.w && yI + tpI.h <= g.h) {
      var vI = nccAt(g, tpI, 0, yI);
      if (vI >= b.v - 0.01) return { v: vI, s: 1, ox: 0, oy: 0 };
    }
    return { v: b.v, s: b.s, ox: b.x * 4, oy: b.y * 4 - b.s * REF.y0 };
  }
  // 遊戲畫面最下面那條黑色資訊列（「廣麻新章…門風」）：上緣和左右兩端可以量到一兩個像素，
  // 拿它把位置、大小對準（牌河、剩餘牌數這些小格子差幾個像素就會讀錯）
  var BAR = { top: 2692.6, x0: 2, w: 2380 }; // 錄影原生座標裡黑條的上緣、左端、寬度
  function barMeasure(g, span) { // 在 g 預測的位置附近找黑條，回傳量到的上緣、左右端（畫面座標，寬 2384）
    if (!frame.width) return null;
    span = span || 70;
    var k = frame.width / NW, predTop = (g.oy + g.s * BAR.top) * k;
    var x0 = Math.max(0, Math.round((g.ox + g.s * BAR.x0 - 60) * k)), x1 = Math.min(frame.width, Math.round((g.ox + g.s * (BAR.x0 + BAR.w) + 60) * k));
    var y0 = Math.max(0, Math.round(predTop - span * k)), y1 = Math.min(frame.height, Math.round(predTop + span * k));
    if (y1 - y0 < 24 || x1 - x0 < 100) return null;
    var w = x1 - x0, h = y1 - y0, d = fctx.getImageData(x0, y0, w, h).data, BL = 24;
    var cx0 = Math.round(w * 0.3), cx1 = Math.round(w * 0.7), lum = [], blk = [];
    for (var y = 0; y < h; y++) {
      var sm = 0, nb = 0, n = 0;
      for (var x = cx0; x < cx1; x += 2) { var i = (y * w + x) * 4, L = (d[i] + d[i + 1] + d[i + 2]) / 3; sm += L; if (L < BL) nb++; n++; }
      lum.push(sm / n); blk.push(nb / n);
    }
    var need = Math.max(8, Math.round(40 * g.s * k)), top = -1;
    for (y = 3; y < h - need; y++) {
      if (blk[y] < 0.85 || blk[y - 3] > 0.3) continue;
      var ok = true; for (var q = 1; q <= need; q++) if (blk[y + q] < 0.5) { ok = false; break; }
      if (ok) { top = y; break; }
    }
    if (top < 0) return null;
    var hi = lum[top - 3], mid = (hi + lum[top]) / 2, yy;
    if (lum[top - 1] > mid) yy = top - 1 + (lum[top - 1] - mid) / Math.max(1, lum[top - 1] - lum[top]);
    else yy = top - 2 + (lum[top - 2] - mid) / Math.max(1, lum[top - 2] - lum[top - 1]);
    // 左右兩端：黑條最上面幾列（字和「門風」標籤還沒開始的地方），黑色一路延伸到哪裡
    var xl = 1e9, xr = -1, xm = Math.round(w / 2);
    for (y = top + 1; y <= top + 6 && y < h; y++) {
      var row = y * w * 4, Lx = function (x) { var i = row + x * 4; return (d[i] + d[i + 1] + d[i + 2]) / 3; };
      if (Lx(xm) >= BL) continue;
      var a = xm, b = xm, gap = 0, x2;
      for (x2 = xm - 1; x2 >= 0; x2--) { if (Lx(x2) < BL) { a = x2; gap = 0; } else if (++gap > 3) break; } // 偶爾一兩點不黑沒關係
      gap = 0;
      for (x2 = xm + 1; x2 < w; x2++) { if (Lx(x2) < BL) { b = x2; gap = 0; } else if (++gap > 3) break; }
      xl = Math.min(xl, a); xr = Math.max(xr, b);
    }
    var res = { top: (y0 + yy) / k };
    // 兩端外面要是「不黑」的（視窗外的桌布）；黑色一路連到畫面邊緣（全螢幕、照片 App 播影片的黑邊）就量不到寬度
    if (xr > xl && x0 + xl > 3 && x0 + xr < frame.width - 4) {
      var ry = (top + 3) * w * 4, outL = 0, outR = 0, nn = 0;
      for (var q2 = 3; q2 <= 6; q2++) {
        if (xl - q2 >= 0) { var i1 = ry + (xl - q2) * 4; outL += (d[i1] + d[i1 + 1] + d[i1 + 2]) / 3; }
        if (xr + q2 < w) { var i2 = ry + (xr + q2) * 4; outR += (d[i2] + d[i2 + 1] + d[i2 + 2]) / 3; }
        nn++;
      }
      if (outL / nn > BL + 10 && outR / nn > BL + 10) { res.left = (x0 + xl) / k; res.right = (x0 + xr + 1) / k; }
    }
    return res;
  }
  function barRefine(g, span) {
    var m = barMeasure(g, span); if (!m) return null;
    if (m.left == null) return { s: g.s, ox: g.ox, oy: m.top - g.s * BAR.top, partial: true }; // 只量得到上緣：只修上下
    var s = (m.right - m.left) / BAR.w;
    if (!(s > 0.3) || Math.abs(s - g.s) > 0.05) return null;
    return { s: s, ox: m.left - s * BAR.x0, oy: m.top - s * BAR.top };
  }
  function calibrate() {
    if (!frame.width || !REF) return GEO;
    var c = geoSearch();
    if (c.v < 0.45) { GEO.found = false; GEO.score = c.v; return GEO; }
    var f = geoRefine(c);
    GEO = { s: f.s, ox: f.ox, oy: f.oy, score: f.v, found: f.v > 0.5 };
    RES = { x: 0, y: 0 };
    var b = GEO.found ? barRefine(GEO) : null; // 用黑色資訊列再對準一次
    if (b) { GEO.s = b.s; GEO.ox = b.ox; GEO.oy = b.oy; GEO.bar = true; }
    // 再確認一次：手牌位置上真的有一排牌（避免在大廳、結算畫面誤認）
    // 桌面要是藍灰色、手牌位置要有一排亮亮的牌
    if (GEO.found) { measureTable(); if (f.v < 0.7 || tableRGB[2] < tableRGB[0] + 5 || handEvidence() < 4) GEO.found = false; }
    if (GEO.found) alignHandResidual();
    return GEO;
  }
  function handEvidence() { // 手牌位置上有幾格是「亮亮的牌面」
    var r = CFG.regions.hand; if (!r || !r.w) return 0;
    return cellRects(r, 'hand').filter(function (c) { return brightFrac({ x: c.x + c.w * 0.15, y: c.y + c.h * 0.2, w: c.w * 0.7, h: c.h * 0.6 }) > 0.35; }).length;
  }
  function brightFrac(cell) {
    var p = pxRect(cell); if (!p) return 0;
    var d = fctx.getImageData(p.x, p.y, p.w, p.h).data, n = 0;
    for (var i = 0; i < d.length; i += 4) if ((d[i] + d[i + 1] + d[i + 2]) / 3 > tableLum * 1.12) n++;
    return n / (p.w * p.h);
  }
  // 手牌區再細調幾個像素（找最像牌的位置）
  function handScore() {
    var R = readRegion('hand', true); if (!R) return 0;
    return R.reduce(function (a, c) { return a + (c.l < 34 ? Math.max(0, c.s) : 0); }, 0);
  }
  function alignHandResidual() {
    measureTable();
    var best = { s: handScore(), x: 0, y: 0 };
    [-0.006, -0.004, -0.002, 0.002, 0.004, 0.006].forEach(function (dy) {
      RES = { x: 0, y: dy }; var s = handScore(); if (s > best.s + 0.4) best = { s: s, x: 0, y: dy };
    });
    var by = best.y;
    [-0.004, 0.004].forEach(function (dx) {
      RES = { x: dx, y: by }; var s = handScore(); if (s > best.s + 0.4) best = { s: s, x: dx, y: by };
    });
    RES = { x: best.x, y: best.y };
  }

  // ---------- 區域設定（進階） ----------
  var regSel = $('#regSel');
  REGION_DEFS.forEach(function (d) { var o = document.createElement('option'); o.value = d[0]; o.textContent = d[1]; regSel.appendChild(o); });
  regSel.onchange = function () { curRegion = regSel.value; syncRegInputs(); drawView(); };
  function syncRegInputs() { var r = CFG.regions[curRegion]; $('#rRows').value = r.rows; $('#rCols').value = r.cols; $('#rRot').value = r.rot; $('#rOrder').value = r.order || 'lr-tb'; }
  ['rRows', 'rCols', 'rRot', 'rOrder'].forEach(function (id) {
    $('#' + id).addEventListener('change', function () { var r = CFG.regions[curRegion]; r.rows = +$('#rRows').value; r.cols = +$('#rCols').value; r.rot = +$('#rRot').value; r.order = $('#rOrder').value; save(); drawView(); });
  });
  $('#btnRegReset').onclick = function () { if (confirm2('regreset', this, '把所有框還原成錄影版的位置')) { CFG.regions = defaultRegions(); save(); syncRegInputs(); drawView(); } };
  $('#btnTplReset').onclick = function () { if (confirm2('tplreset', this, '刪掉你自己標的範本，只留內建的')) { CFG.userTemplates = []; CFG.templates = DEFAULT_TEMPLATES.slice(); save(); $('#tplCount').textContent = CFG.templates.length; } };
  $('#btnCal').onclick = function () { if (!frame.width) { alert('還沒有畫面'); return; } calibrate(); geoNote(); drawView(); };
  function geoNote() { $('#recNote').textContent = GEO.found ? '找到牌桌：大小 ' + Math.round(GEO.s * 100) + '%、位置 (' + Math.round(GEO.ox) + ', ' + Math.round(GEO.oy) + ')' : '找不到牌桌（大廳、結算畫面時找不到是正常的）'; }
  document.querySelectorAll('input[name=mode]').forEach(function (el) { el.onchange = function () { mode = el.value; }; });

  // ---------- 螢幕分享 ----------
  $('#btnShare').onclick = async function () {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getDisplayMedia) { alert('這個瀏覽器不能分享螢幕，請改用「上傳截圖」。'); return; }
    try {
      stream = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 5 }, audio: false });
      video.srcObject = stream; await video.play();
      stream.getVideoTracks()[0].addEventListener('ended', stopShare);
      $('#shareState').textContent = '分享中';
      setTimeout(function () { chooseRotation(); geoNote(); }, 600);
    } catch (e) { alert('無法開始分享（' + e.message + '）。如果是在 Claude 的預覽框裡開的，請改用 GitHub 的網址開，或先用「上傳截圖」。'); }
  };
  function stopShare() { if (stream) stream.getTracks().forEach(function (t) { t.stop(); }); stream = null; $('#shareState').textContent = '未分享'; $('#live').checked = false; clearInterval(liveTimer); }
  $('#btnStop').onclick = stopShare;
  // iPad 分享出來的畫面常常是橫的（整個畫面轉了 90°），要轉回直的
  var rotDir = 0, badFrames = 0; // 0=不轉，1=順時針轉 90°，-1=逆時針轉 90°
  function drawVideo(dir) {
    var vw = video.videoWidth, vh = video.videoHeight;
    if (!dir) { frame.width = vw; frame.height = vh; fctx.drawImage(video, 0, 0); return; }
    frame.width = vh; frame.height = vw;
    fctx.save();
    if (dir === 1) { fctx.translate(vh, 0); fctx.rotate(Math.PI / 2); } else { fctx.translate(0, vw); fctx.rotate(-Math.PI / 2); }
    fctx.drawImage(video, 0, 0); fctx.restore();
  }
  function chooseRotation() { // 每個方向都找一次牌桌，最像的就是對的方向
    if (!video.videoWidth) return;
    var land = video.videoWidth > video.videoHeight, opts = land ? [1, -1, 0] : [0, 1, -1], best = null;
    opts.forEach(function (d) { drawVideo(d); var c = geoSearch(); if (!best || c.v > best.v) best = { v: c.v, d: d }; });
    rotDir = best.d; drawVideo(rotDir);
    calibrate();
  }
  function grabVideo() {
    if (!stream || !video.videoWidth) return false;
    drawVideo(rotDir);
    if (curPage === 'pRead') drawView();
    return true;
  }
  $('#btnGrab').onclick = function () { if (!grabVideo()) alert('還沒開始分享畫面'); };
  function loadImageToFrame(src, cb, cal) {
    var img = new Image();
    img.onload = function () {
      frame.width = img.naturalWidth; frame.height = img.naturalHeight; fctx.drawImage(img, 0, 0); SQC = {};
      if (cal) { calibrate(); geoNote(); }
      drawView(); if (cb) cb();
    };
    img.src = src;
  }
  $('#fileIn').onchange = function () {
    var f = this.files[0]; if (!f) return;
    var u = URL.createObjectURL(f);
    loadImageToFrame(u, function () { URL.revokeObjectURL(u); if ($('#recOnUpload').checked) recognizeAndApply(false); }, true);
    this.value = '';
  };
  $('#live').onchange = function () {
    clearInterval(liveTimer);
    if (this.checked) {
      if (!stream) { alert('請先開始分享畫面'); this.checked = false; return; }
      liveTimer = setInterval(liveTick, Math.max(500, +$('#liveMs').value || 1500));
    }
  };
  function handCount(rec) { return rec && rec.hand ? rec.hand.filter(function (c) { return c.l < 34 && (!c.low || c.s > 0.3); }).length : 0; }
  function liveTick() {
    if (!grabVideo()) return;
    liveStep();
  }
  var stepN = 0;
  function liveStep() {
    // 每隔幾張畫面用黑色資訊列微調一次位置（視窗被稍微移動、縮放時跟得上）
    if (GEO.found && ++stepN % 8 === 0) {
      var b = barRefine(GEO, 40);
      if (b && (Math.abs(b.s - GEO.s) > 0.002 || Math.abs(b.ox - GEO.ox) > 1.5 || Math.abs(b.oy - GEO.oy) > 1.5)) { GEO.s = b.s; GEO.ox = b.ox; GEO.oy = b.oy; GEO.bar = true; RES = { x: 0, y: 0 }; alignHandResidual(); }
    }
    var rec = recognizeAndApply(true);
    var n = handCount(rec), lowN = rec && rec.hand ? rec.hand.filter(function (c) { return c.low; }).length : 0;
    var good = n >= 4 && lowN <= n / 3; // 讀得到幾張、而且大多讀得清楚，才算位置對
    badFrames = good ? 0 : badFrames + 1;
    if (good && n >= 6 && !GEO.found) GEO.found = true; // 手牌讀得出來，就表示牌桌位置是對的
    // 一直讀不到手牌：重新找牌桌（視窗被移動、縮放、換方向時）
    if (badFrames > 0 && badFrames % (GEO.found ? 6 : 2) === 0) { if (stream) chooseRotation(); else calibrate(); } // 還沒找到牌桌時找勤一點
    simpleStatus(n);
    return n;
  }

  // ---------- 畫面上的框（進階） ----------
  function drawView() {
    if (!frame.width) { view.width = 10; view.height = 10; return; }
    var W = Math.min(view.parentElement.clientWidth || 900, 1400);
    var sc = W / frame.width;
    view.width = W; view.height = Math.round(frame.height * sc);
    vctx.drawImage(frame, 0, 0, view.width, view.height);
    Object.keys(CFG.regions).forEach(function (k) {
      var r = CFG.regions[k];
      if (r.stack) {
        vctx.strokeStyle = k === curRegion ? '#ff2d55' : 'rgba(255,200,0,.9)'; vctx.lineWidth = k === curRegion ? 2 : 1;
        cellRects(r, k).forEach(function (c) { vctx.strokeRect(c.x * view.width, c.y * view.height, c.w * view.width, c.h * view.height); });
        return;
      }
      if (!r.w) return;
      var m = mapRect({ x: r.x, y: r.y, w: r.w, h: r.h }, k);
      var x = m.x * view.width, y = m.y * view.height, w = m.w * view.width, h = m.h * view.height;
      vctx.strokeStyle = k === curRegion ? '#ff2d55' : 'rgba(0,200,255,.8)';
      vctx.lineWidth = k === curRegion ? 2.5 : 1.2;
      vctx.strokeRect(x, y, w, h);
      vctx.lineWidth = 0.6;
      for (var i = 1; i < r.cols; i++) { vctx.beginPath(); vctx.moveTo(x + w * i / r.cols, y); vctx.lineTo(x + w * i / r.cols, y + h); vctx.stroke(); }
      for (var j = 1; j < r.rows; j++) { vctx.beginPath(); vctx.moveTo(x, y + h * j / r.rows); vctx.lineTo(x + w, y + h * j / r.rows); vctx.stroke(); }
      if (k === curRegion) { vctx.fillStyle = '#ff2d55'; vctx.font = '12px sans-serif'; vctx.fillText(labelOf(k), x + 2, y - 3 > 10 ? y - 3 : y + 12); }
    });
    Object.keys(lastRec).forEach(function (k) {
      var cells = lastRec[k]; if (!Array.isArray(cells)) return;
      cells.forEach(function (cell) { if (cell.low && cell.l !== LBL_E) { vctx.strokeStyle = '#ff9500'; vctx.lineWidth = 2; vctx.strokeRect(cell.x * view.width, cell.y * view.height, cell.w * view.width, cell.h * view.height); } });
    });
    renderPreview();
  }
  function labelOf(k) { return DEF_BY[k] ? DEF_BY[k][1] : k; }
  function groupOf(k) { return DEF_BY[k] ? DEF_BY[k][6] : 'tile'; }

  // 拖曳畫框／點格子標範本（畫的框會換回原生座標存起來）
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
    if (r.stack) { var u = unmapRect({ x: p.x, y: p.y, w: 0, h: 0 }, curRegion); r.x0 = u.x; r.y0 = u.y; drawView(); return; }
    var n = unmapRect({ x: Math.min(drag.x0, p.x), y: Math.min(drag.y0, p.y), w: Math.abs(p.x - drag.x0), h: Math.abs(p.y - drag.y0) }, curRegion);
    r.x = n.x; r.y = n.y; r.w = n.w; r.h = n.h;
    drawView();
  });
  view.addEventListener('pointerup', function () { if (drag) { drag = null; save(); drawView(); } });

  // 每一格的位置（已換算到目前畫面），依「那一家的打牌順序」排好
  function cellRects(r, key) {
    if (r.stack) {
      var res = [];
      if (STACKQ[key]) {
        var base = stackBase(key, null);
        for (var j0 = 0; j0 < r.rows; j0++) for (var k0 = 0; k0 < 3; k0++) { var tq = stackTile(key, base, j0, k0); res.push(mapRect({ x: tq.box.x / NW, y: tq.box.y / NH, w: tq.box.w / NW, h: tq.box.h / NH, r: j0, c: k0, order: j0 * 10 + k0 }, key)); }
        return res;
      }
      for (var j = 0; j < r.rows; j++) for (var k = 0; k < r.cols; k++) {
        res.push(mapRect({ x: r.x0 + k * r.sx + j * (r.cols * r.sx + r.gx), y: r.y0 + k * r.sy + j * (r.cols * r.sy + r.gy), w: r.tw, h: r.th, r: j, c: k, order: j * 10 + k }, key));
      }
      return res;
    }
    var out = [], ord = r.order || 'lr-tb', rl = ord.indexOf('rl') === 0, bt = ord.indexOf('bt') > 0;
    var cw = r.w / r.cols, ch = r.h / r.rows;
    // 我的吃碰槓比手牌矮又扁：切的範圍換成「跟手牌一樣的比例」（往上多切一點、上面露出的桌面塗成牌的顏色），就能直接用手牌的範本認
    var mv = key === 'melds0' && r.rows === 1;
    for (var i = 0; i < r.rows; i++) for (var j2 = 0; j2 < r.cols; j2++) {
      var rr = bt ? r.rows - 1 - i : i, cc = rl ? r.cols - 1 - j2 : j2;
      var o = mapRect(mv ? { x: r.x + j2 * cw, y: r.y - 0.124 * r.h, w: cw, h: 0.775 * r.h, r: i, c: j2, order: rr * 1000 + cc } : { x: r.x + j2 * cw, y: r.y + i * ch, w: cw, h: ch, r: i, c: j2, order: rr * 1000 + cc }, key);
      if (mv) o.fillTop = 0.179;
      out.push(o);
    }
    out.sort(function (a, b) { return a.order - b.order; });
    return out;
  }
  function labelAt(p) {
    var r = CFG.regions[curRegion];
    if (!r.stack && !r.w) { alert('這個區域還沒畫框'); return; }
    var cells = cellRects(r, curRegion), hit = null;
    cells.forEach(function (c) { if (p.x >= c.x && p.x < c.x + c.w && p.y >= c.y && p.y < c.y + c.h) hit = c; });
    if (!hit) { alert('請點在「' + labelOf(curRegion) + '」的框裡面'); return; }
    var grp = groupOf(curRegion), quad = r.stack && STACKQ[curRegion], feat;
    if (quad) { var tq = stackTile(curRegion, stackBase(curRegion, null), hit.r, hit.c, null); feat = quadFeatures(tq.P, tq.U, tq.V); }
    else feat = features(hit, r.rot);
    openPicker('這格是什麼？（存成範本）', function (t) {
      addUserTemplate({ l: t, k: grp, g: feat.g, c: feat.c, v: quad ? 'q' : curRegion.indexOf('disc') === 0 ? 'r' : undefined });
      renderPreview();
    }, { special: true, digits: grp === 'digit' });
  }
  function addUserTemplate(t) {
    t = { l: t.l, k: t.k, g: t.g.map(function (v) { return Math.round(v * 1000) / 1000; }), c: t.c, v: t.v };
    CFG.userTemplates.push(t); CFG.templates.push(t); save();
    $('#tplCount').textContent = CFG.templates.length;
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
    return featFromCanvas(cell.fillTop ? Math.max(0, Math.min(BH, Math.round((cell.fillTop - inset) / (1 - 2 * inset) * BH))) : 0);
  }
  // 斜放的牌（上家、下家的副露）：牌面在畫面上是平行四邊形。P＝轉正後牌面的左上角，U＝往右一整張的寬，V＝往下一整張的高（原生座標）。
  // 整個拉成直立的 72×96 再算特徵，就能直接跟手牌、牌河的範本比
  function quadFeatures(P, U, V) {
    var k = frame.width / NW, s = GEO.s * k;
    var px = (GEO.ox + GEO.s * P.x) * k, py = (GEO.oy + GEO.s * P.y) * k;
    var a = U.x * s / BW, b = U.y * s / BW, c = V.x * s / BH, d = V.y * s / BH, det = a * d - b * c;
    if (!det) return null;
    var ia = d / det, ib = -b / det, ic = -c / det, id = a / det;
    bc.save(); bc.setTransform(1, 0, 0, 1, 0, 0); bc.clearRect(0, 0, BW, BH);
    bc.imageSmoothingEnabled = true; bc.imageSmoothingQuality = 'high';
    bc.setTransform(ia, ib, ic, id, -(ia * px + ic * py), -(ib * px + id * py));
    bc.drawImage(frame, 0, 0);
    bc.restore();
    return featFromCanvas(0);
  }
  function featFromCanvas(fr) {
    var d = bc.getImageData(0, 0, BW, BH).data;
    if (fr) { // 上面那條是桌面：塗成跟牌面差不多的顏色（手牌最上面那條也是淺色的）
      var lums = [];
      for (var q = fr * BW * 4; q < d.length; q += 4) lums.push(d[q] + d[q + 1] + d[q + 2]);
      lums.sort(function (a, b) { return b - a; });
      var cut = lums[Math.floor(lums.length * 0.15)] || 0, fR = 0, fG = 0, fB = 0, fn = 0;
      for (q = fr * BW * 4; q < d.length; q += 4) if (d[q] + d[q + 1] + d[q + 2] >= cut) { fR += d[q]; fG += d[q + 1]; fB += d[q + 2]; fn++; }
      if (fn) { fR = fR / fn * 0.96; fG = fG / fn * 0.96; fB = fB / fn * 0.96; }
      for (q = 0; q < fr * BW * 4; q += 4) { d[q] = fR; d[q + 1] = fG; d[q + 2] = fB; }
    }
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
    for (i = 0; i < n; i++) g[i] = g[i] / nn;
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
  // 顏色比對用「色差方向」：把每塊的 (R−G, B−G) 依整體大小正規化。
  // 錄影（畫面偏暗）和直接分享（畫面亮）只差一個倍數，正規化後一樣。
  function chromaOf(c) {
    if (c.q) return c.q;
    var v = new Float32Array(24), s = 0;
    for (var i = 0; i < 12; i++) { v[2 * i] = c[3 * i] - c[3 * i + 1]; v[2 * i + 1] = c[3 * i + 2] - c[3 * i + 1]; s += v[2 * i] * v[2 * i] + v[2 * i + 1] * v[2 * i + 1]; }
    var rms = Math.sqrt(s / 24), k = 1 / Math.max(rms, SIMW.floor);
    for (i = 0; i < 24; i++) v[i] *= k;
    return v;
  }
  var SIMW = { mode: 1, w: 0.2, floor: 0.03, w0: 1.2 };
  function similarity(a, t) {
    var dot = 0; for (var i = 0; i < a.g.length; i++) dot += a.g[i] * t.g[i];
    if (SIMW.mode === 2) return dot;
    if (SIMW.mode === 0) {
      var cd = 0; for (i = 0; i < a.c.length; i++) cd += Math.abs(a.c[i] - t.c[i]);
      return dot - SIMW.w0 * cd / a.c.length;
    }
    var qa = a.q || (a.q = chromaOf(a.c)), qt = t.q || (t.q = chromaOf(t.c)), d2 = 0;
    for (i = 0; i < 24; i++) d2 += Math.abs(qa[i] - qt[i]);
    return dot - SIMW.w * d2 / 24;
  }
  // 數字那一塊在 18×24 特徵圖裡的位置（手牌比例切法 / 牌河切法）
  var NUMWIN = { h: { r0: 4, r1: 14, c0: 3, c1: 15 }, r: { r0: 1, r1: 9, c0: 3, c1: 15 } };
  function localCorr(a, b, w) {
    var n = 0, ma = 0, mb = 0, x, y, i;
    for (y = w.r0; y < w.r1; y++) for (x = w.c0; x < w.c1; x++) { i = y * FW + x; ma += a[i]; mb += b[i]; n++; }
    ma /= n; mb /= n;
    var sab = 0, saa = 0, sbb = 0;
    for (y = w.r0; y < w.r1; y++) for (x = w.c0; x < w.c1; x++) { i = y * FW + x; var p = a[i] - ma, q = b[i] - mb; sab += p * q; saa += p * p; sbb += q * q; }
    return sab / (Math.sqrt(saa * sbb) || 1);
  }
  // 四筒、五筒只差中間那一顆：前兩名是四筒、五筒時，再只比「中間那一塊」
  var PINWIN = { h: { r0: 11, r1: 19, c0: 6, c1: 12 }, r: { r0: 9, r1: 16, c0: 6, c1: 12 } };
  function manRerank(f, byLabel, view) {
    var ls = Object.keys(byLabel).map(Number).filter(function (l) { return l < 34; }).sort(function (a, b) { return byLabel[b] - byLabel[a]; });
    if (ls.length < 2) return;
    var cand, w;
    if (ls[0] <= 8) { cand = ls.filter(function (l) { return l <= 8 && byLabel[l] > byLabel[ls[0]] - 0.12; }); w = NUMWIN[view === 'r' ? 'r' : 'h']; }
    else if ((ls[0] === 12 || ls[0] === 13) && (ls[1] === 12 || ls[1] === 13) && byLabel[ls[1]] > byLabel[ls[0]] - 0.15) { cand = [12, 13]; w = PINWIN[view === 'r' ? 'r' : 'h']; }
    else return;
    if (cand.length < 2) return;
    var loc = {};
    CFG.templates.forEach(function (t) {
      if ((t.k || 'tile') !== 'tile' || cand.indexOf(t.l) < 0 || (view === 'r') !== (t.v === 'r')) return;
      var c = localCorr(f.g, t.g, w); if (!(t.l in loc) || c > loc[t.l]) loc[t.l] = c;
    });
    cand.forEach(function (l) { if (l in loc) byLabel[l] = 0.5 * byLabel[l] + 0.5 * loc[l]; });
  }
  var omUseTiles = { om1: false, om2: true, om3: false }; // 對家的副露是正面倒放，轉 180° 後可以直接用一般牌的範本
  // view：'h' 只比「手牌比例」切的範本，'r' 只比「牌河比例」切的範本；不給就全部比
  function classify(f, grp, view) {
    var byLabel = {}, any = false;
    CFG.templates.forEach(function (t) {
      var tg = t.k || 'tile';
      var ok = tg === grp || (grp === 'flow' && tg === 'tile' && (t.l === LBL_E)) || (grp.indexOf('om') === 0 && tg === 'tile' && t.l < 34 && omUseTiles[grp]);
      if (!ok) return;
      if (view && tg === 'tile' && (view === 'r') !== (t.v === 'r')) return;
      any = true;
      var s = similarity(f, t); if (!(t.l in byLabel) || s > byLabel[t.l]) byLabel[t.l] = s;
    });
    if (!any) return grp.indexOf('om') === 0 ? { l: -1, s: 0, low: true } : { l: LBL_E, s: 0, low: true, none: true };
    // 萬子的數字（一二三五…）只差幾筆，整張比起來很像：前幾名都是萬子時，再只比「數字那一塊」
    if (grp === 'tile' && view) manRerank(f, byLabel, view); // 萬子數字、四五筒
    var best = -9, bl = LBL_E, second = -9;
    Object.keys(byLabel).forEach(function (l) { var s = byLabel[l]; if (s > best) { second = best; best = s; bl = +l; } else if (s > second) second = s; });
    var thr = +$('#thr').value || 0.55, mg = 0.03;
    if (grp === 'digit') { thr = Math.min(thr, 0.35); mg = 0.12; }
    if (grp === 'wind') { thr = Math.min(thr, 0.4); mg = 0.1; }
    if (grp.indexOf('om') === 0) { thr = Math.max(thr, 0.72); mg = 0.06; }
    return { l: bl, s: best, low: best < thr || (best - second < mg && Object.keys(byLabel).length > 1), all: byLabel };
  }

  var lastRec = {}, tableLum = 0;
  function pxRect(cell) {
    var x = Math.round(cell.x * frame.width), y = Math.round(cell.y * frame.height), w = Math.max(1, Math.round(cell.w * frame.width)), h = Math.max(1, Math.round(cell.h * frame.height));
    if (x < 0 || y < 0 || x + w > frame.width || y + h > frame.height) return null;
    return { x: x, y: y, w: w, h: h };
  }
  var tableRGB = [0, 0, 0];
  function measureTable() { // 桌面中間一小塊的亮度，當作「空位」的基準
    var p = pxRect(mapRect({ x: 1150 / NW, y: 1900 / NH, w: 100 / NW, h: 60 / NH })); if (!p) return;
    var d = fctx.getImageData(p.x, p.y, p.w, p.h).data, s = 0, r = 0, g = 0, b = 0;
    for (var i = 0; i < d.length; i += 4) { s += (d[i] + d[i + 1] + d[i + 2]) / 3; r += d[i]; g += d[i + 1]; b += d[i + 2]; }
    var n = p.w * p.h;
    tableLum = s / n; tableRGB = [r / n, g / n, b / n];
  }
  function tileFrac(cell) { // 這格有多少是「白白的牌面」（比桌面亮、沒什麼顏色）
    var p = pxRect(cell); if (!p) return 0;
    var d = fctx.getImageData(p.x, p.y, p.w, p.h).data, n = 0;
    for (var i = 0; i < d.length; i += 4) {
      var r = d[i], g = d[i + 1], b = d[i + 2];
      if ((r + g + b) / 3 > tableLum * 1.12 && Math.abs(r - g) < 14 && Math.abs(g - b) < 16) n++;
    }
    return n / (p.w * p.h);
  }
  function nat(x, y, w, h) { return { x: x / NW, y: y / NH, w: w / NW, h: h / NH }; }

  var SHIFT_H = [[0, 0], [-0.12, 0], [0.12, 0], [-0.24, 0], [0.24, 0]];
  var SHIFT_2D = [[0, 0], [-0.15, 0], [0.15, 0], [0, -0.15], [0, 0.15], [-0.15, -0.15], [0.15, -0.15], [-0.15, 0.15], [0.15, 0.15]];
  var SHIFT_W = SHIFT_2D.concat([[0, 0.22], [0, -0.22]]); // 風字：有些範本切的位置偏上或偏下
  function readCell(cell, rot, grp, shifts, view) {
    var best = null;
    for (var i = 0; i < shifts.length; i++) {
      if (i > 0 && best && !best.low && best.s > 0.6 && (shifts === SHIFT_2D || shifts === SHIFT_W) && grp !== 'digit') break; // 小格子：正中間讀得清楚就不再挪動（數字每個位置都試）
      var cc = { x: cell.x + shifts[i][0] * cell.w, y: cell.y + shifts[i][1] * cell.h, w: cell.w, h: cell.h, fillTop: cell.fillTop };
      var ff = features(cc, rot);
      var c = ((grp === 'tile' || grp === 'flow') && ff.std < 7) ? { l: LBL_E, s: 1, low: false } : classify(ff, grp, view);
      c.f = ff;
      if (!best || c.s > best.s) best = c;
      if (c.s > 0.9 && !c.low) break;
    }
    return best;
  }
  // 牌河的牌：用兩種切法各認一次——原本的切法比「牌河範本」，換成手牌比例的切法比「手牌範本」（換佈景、範本不夠時也認得）
  var RIVER_H = { dy: -0.181, h: 1.072, fill: 0.202 };
  var RIVER_J = [[0, 0], [0, -0.06], [0, 0.06], [-0.07, 0], [0.07, 0]]; // 讀不清楚時上下左右挪一點再試（位置差幾個像素就會讀錯）
  function readRiverCell(cell, rot) {
    var a = readCell(cell, rot, 'tile', [[0, 0]], 'r');
    if (a.l === LBL_E && !a.low) return a;
    if (a.l < 34 && !a.low && a.s > 0.85) return a;
    var best = a;
    for (var i = 0; i < RIVER_J.length; i++) {
      var dx = RIVER_J[i][0] * cell.w, dy = RIVER_J[i][1] * cell.h;
      if (i > 0) { var a2 = readCell({ x: cell.x + dx, y: cell.y + dy, w: cell.w, h: cell.h }, rot, 'tile', [[0, 0]], 'r'); if (a2.l < 34 && a2.s > best.s) best = a2; }
      var b = readCell({ x: cell.x + dx, y: cell.y + dy + RIVER_H.dy * cell.h, w: cell.w, h: RIVER_H.h * cell.h, fillTop: RIVER_H.fill }, rot, 'tile', [[0, 0]], 'h');
      if (b.l < 34 && b.s > best.s) best = b;
      if (best.l < 34 && !best.low && best.s > 0.85) break;
    }
    return best;
  }
  function readRegion(k, quick) {
    var r = CFG.regions[k]; if (!r) return null;
    var grp = groupOf(k);
    if (grp === 'dealer') return null;
    if (r.stack) return readStack(k);
    if (!r.w) return null;
    var shifts = quick ? [[0, 0]] : HAND_KEYS[k] ? SHIFT_H : grp === 'wind' ? SHIFT_W : grp === 'digit' ? SHIFT_2D : [[0, 0]];
    var river = k.indexOf('disc') === 0 && grp === 'tile';
    return cellRects(r, k).map(function (cell) {
      var b = river ? readRiverCell(cell, r.rot) : readCell(cell, r.rot, grp, shifts, grp === 'tile' ? 'h' : undefined);
      return { l: b.l, s: b.s, low: b.low, x: cell.x, y: cell.y, w: cell.w, h: cell.h, r: cell.r, c: cell.c, f: { g: b.f.g, c: b.f.c }, all: k === 'melds0' ? b.all : undefined };
    });
  }
  // 對手的吃碰槓：一組一組往下讀。每張牌把斜斜的牌面拉正，跟牌河的範本比（上家、下家的牌是橫躺的，以前只能比很少的專用範本）
  function stackBase(k, shift) { // 第一組第一張的位置；進階頁拖過框的話整疊跟著移動
    var G = STACKQ[k], r = CFG.regions[k], def = STACK_DEFS[k], x = G.P0[0], y = G.P0[1];
    if (r && r.stack && def) { x += r.x0 * NW - def.x0; y += r.y0 * NH - def.y0; }
    if (shift) { x += shift.x; y += shift.y; }
    return { x: x, y: y };
  }
  // 第 j 組第 q 張（原生座標）；four[g]＝第 g 組是「四張排成一排」的槓
  function stackTile(k, base, j, q, four) {
    var G = STACKQ[k], x = base.x, y = base.y;
    for (var g = 0; g < j; g++) {
      var ss = 1 + G.per * g, se = 1 + G.per * (g + 0.5), n = four && four[g] ? 4 : 3;
      x += n * G.d[0] * ss + G.e[0] * se; y += n * G.d[1] * ss + G.e[1] * se;
    }
    var s1 = 1 + G.per * j, z = 1 + G.sz * j;
    x += q * G.d[0] * s1; y += q * G.d[1] * s1;
    return { P: { x: x, y: y }, U: { x: G.U[0] * z, y: G.U[1] * z }, V: { x: G.V[0] * z, y: G.V[1] * z }, box: { x: x + G.box[0] * z, y: y + G.box[1] * z, w: G.box[2] * z, h: G.box[3] * z } };
  }
  function natBox(b, dx, dy) { return nat(b.x + (dx || 0), b.y + (dy || 0), b.w, b.h); }
  // 拉正的牌面：比牌河範本＋你在這一家點「?」教過的範本
  function classifyQuad(f, grp) {
    var c = classify(f, 'tile', 'r'), all = c.all || {};
    CFG.templates.forEach(function (t) { if (t.k === grp && t.v === 'q') { var s = similarity(f, t); if (!(t.l in all) || s > all[t.l]) all[t.l] = s; } });
    var best = -9, bl = LBL_E, second = -9;
    Object.keys(all).forEach(function (l) { var s = all[l]; if (s > best) { second = best; best = s; bl = +l; } else if (s > second) second = s; });
    return { l: bl, s: best, low: bl >= 34 || best < 0.62 || best - second < 0.05, all: all };
  }
  // 一組三張一起讀；位置差幾個像素就會讀錯，整組一起在附近挪一挪，找最清楚的位置
  var QSHIFT = [[0, 0], [-3, 0], [3, 0], [0, -3], [0, 3], [-3, -3], [3, -3], [-3, 3], [3, 3], [-6, 0], [6, 0], [0, -6], [0, 6]];
  function readQuadGroup(k, grp, tiles, occ, drift) {
    var nOcc = occ.filter(Boolean).length, best = null;
    for (var i = 0; i < QSHIFT.length; i++) {
      var dx = drift.x + QSHIFT[i][0], dy = drift.y + QSHIFT[i][1], cells = [], sum = 0;
      for (var q = 0; q < 3; q++) {
        if (!occ[q]) { cells.push({ l: LBL_E, s: 1, low: false, f: null }); continue; }
        var t = tiles[q], f = quadFeatures({ x: t.P.x + dx, y: t.P.y + dy }, t.U, t.V);
        var c = f ? classifyQuad(f, grp) : { l: -1, s: 0, low: true, all: null };
        c.f = f; if (c.l < 34) sum += Math.max(0, c.s); cells.push(c);
      }
      if (!best || sum > best.sum) best = { sum: sum, cells: cells, dx: dx, dy: dy };
      if (best.sum / nOcc >= (i === 0 ? 0.8 : 0.86)) break; // 預估的位置就很清楚，不用再挪
    }
    var out = best.cells.map(function (c, q) {
      var m = mapRect(natBox(tiles[q].box, best.dx, best.dy), k);
      if (occ[q] && (c.l >= 34 || c.low)) c = { l: -1, s: c.s, low: true, f: c.f, all: c.all };
      var tq = tiles[q], qd = { P: { x: tq.P.x + best.dx, y: tq.P.y + best.dy }, U: tq.U, V: tq.V };
      return { l: c.l, s: c.s, low: c.low, x: m.x, y: m.y, w: m.w, h: m.h, c: q, f: c.f ? { g: c.f.g, c: c.f.c } : null, fv: 'q', qd: qd, all: c.all || undefined };
    });
    var conf = out.every(function (c) { return c.l === LBL_E || !c.low; }) || !!jointGuess(out);
    return { cells: out, drift: { x: best.dx, y: best.dy }, conf: conf };
  }
  var SQC = {}, recFrame = 0; // 對手副露讀過的結果：同一組讀清楚了，就隔幾張畫面才重讀
  function readStack(k, shift) {
    var r = CFG.regions[k], grp = groupOf(k), out = [], groups = [], four = [];
    var gk = [GEO.s, GEO.ox, GEO.oy, frame.width, r.x0, r.y0, shift ? shift.x : 0, shift ? shift.y : 0].map(function (v) { return Math.round(v * 1000); }).join(',');
    var cache = SQC[k]; if (!cache || cache.gk !== gk) cache = SQC[k] = { gk: gk, g: [] };
    var base = stackBase(k, shift), drift = { x: 0, y: 0 };
    for (var j = 0; j < 4; j++) {
      var tiles = [0, 1, 2].map(function (q) { return stackTile(k, base, j, q, four); });
      var boxes = tiles.map(function (t) { return mapRect(natBox(t.box, drift.x, drift.y), k); });
      var occ = boxes.map(function (b) { return tileFrac(b) >= 0.3; });
      var nOcc = occ.filter(Boolean).length;
      if (nOcc < 2) {
        tiles.forEach(function (t, q) { var m = mapRect(natBox(t.box, drift.x, drift.y), k); out.push({ l: LBL_E, s: 1, low: false, x: m.x, y: m.y, w: m.w, h: m.h, r: j, c: q, f: null }); });
        break;
      }
      // 跟上次讀的時候比：有牌的格子一樣、顏色也差不多，就沿用上次的結果
      var sig = boxes.map(function (b) { return meanRGB(b) || [0, 0, 0]; }), cg = cache.g[j], rd;
      var same = cg && cg.occ === occ.join() && cg.sig.every(function (v, q) { return cdist(v, sig[q]) < 10; });
      if (same && recFrame - cg.at < (cg.conf ? 10 : 2)) rd = cg;
      else { rd = readQuadGroup(k, grp, tiles, occ, drift); rd.occ = occ.join(); rd.sig = sig; rd.at = recFrame; cache.g[j] = rd; }
      drift = rd.drift;
      rd.cells.forEach(function (c) { var o = {}; Object.keys(c).forEach(function (x) { o[x] = c[x]; }); o.r = j; out.push(o); });
      var gv = 0, kong = false, raised = false;
      if (k === 'melds2') {
        // 槓：第 3 張後面的空隙被第 4 張蓋住，或是第 4 張疊在中間那張上面
        var t0 = tiles[0], G = STACKQ[k];
        gv = tileFrac(mapRect(nat(t0.box.x + 2.5 * G.d[0] + 0.5 * G.e[0] + t0.box.w * 0.4 + drift.x, t0.box.y + t0.box.h * 0.35 + drift.y, t0.box.w * 0.2, t0.box.h * 0.3), k));
        var b1 = tiles[1].box, up = tileFrac(mapRect(nat(b1.x + b1.w * 0.2 + drift.x, b1.y - b1.h * 0.38 + drift.y, b1.w * 0.6, b1.h * 0.3), k));
        raised = up > 0.35; kong = gv > 0.55 || raised;
      }
      groups.push({ kong: kong, gap: gv, raised: raised });
      four.push(kong && !raised);
    }
    out.groups = groups;
    if (!groups.length && r.track && !shift) {
      // 預設的位置沒有：沿著牌牆找第一組，找得到而且讀得清楚才算
      var a = anchorStack(r, k);
      if (a) {
        var t00 = stackTile(k, stackBase(k, null), 0, 0, null), sh = { x: a.x - t00.box.x, y: a.y - t00.box.y };
        if (Math.abs(sh.x) > 4 || Math.abs(sh.y) > 4) {
          var o2 = readStack(k, sh);
          if (o2.groups.length && o2.some(function (c) { return c.l >= 0 && c.l < 34 && !c.low; })) return o2;
        }
        out.found = true;
      }
    }
    return out;
  }
  // 上家的第一組沒在固定位置：沿著牌牆找有沒有一組（回傳第一張方框的左上角，原生座標）
  function anchorStack(r, k) {
    var t = r.track, N = 100, offs = [-30, -18, -6, 6];
    for (var i = 0; i <= N; i++) {
      for (var q = 0; q < offs.length; q++) {
        var ax = t[0] + (t[2] - t[0]) * i / N + offs[q] / NW, ay = t[1] + (t[3] - t[1]) * i / N, ok = true;
        for (var kk = 0; kk < 3 && ok; kk++) if (tileFrac(mapRect({ x: ax + kk * r.sx + r.tw * 0.15, y: ay + kk * r.sy + r.th * 0.15, w: r.tw * 0.7, h: r.th * 0.7 }, k)) < 0.3) ok = false;
        if (ok) return { x: ax * NW, y: ay * NH };
      }
    }
    return null;
  }
  // 我有幾組吃碰：吃碰的牌比手牌矮，手牌那排最上面一條，吃碰的位置露出來的是桌面。
  // 拿最右邊那張手牌當「牌」的顏色、最左邊的桌面當「桌面」的顏色，看手牌從第幾格開始（不靠範本，換佈景也能用）
  function meanRGB(cell) {
    var p = pxRect(cell); if (!p) return null;
    var d = fctx.getImageData(p.x, p.y, p.w, p.h).data, r = 0, g = 0, b = 0, n = d.length / 4;
    for (var i = 0; i < d.length; i += 4) { r += d[i]; g += d[i + 1]; b += d[i + 2]; }
    return [r / n, g / n, b / n];
  }
  function cdist(a, b) { var x = a[0] - b[0], y = a[1] - b[1], z = a[2] - b[2]; return Math.sqrt(x * x + y * y + z * z); }
  function handStartGeo() {
    var r = CFG.regions.hand; if (!r || !r.w || r.stack) return null;
    var cw = r.w / r.cols, strips = [], aboves = [];
    for (var i = 0; i < r.cols; i++) {
      var st = meanRGB(mapRect({ x: r.x + (i + 0.25) * cw, y: r.y + 0.028 * r.h, w: 0.5 * cw, h: 0.108 * r.h }, 'hand'));
      // 同一格再往上一點（手牌上方的桌面；莊家圖示等偶爾擋到一兩格，取中位數就好）
      var ab = meanRGB(mapRect({ x: r.x + (i + 0.25) * cw, y: r.y - 0.2 * r.h, w: 0.5 * cw, h: 0.06 * r.h }, 'hand'));
      if (!st || !ab) return null; strips.push(st); aboves.push(ab);
    }
    // 桌面的顏色：各格上方的中位數。遊戲問吃碰時，用不到的牌會蓋一層暗色，紫色桌面上暗掉的牌跟桌面差不多亮，
    // 所以不拿「最像牌的那格」當標準，只看「跟桌面差多少」，門檻用固定的小數字
    var med = function (ch) { var v = aboves.map(function (a) { return a[ch]; }).sort(function (a, b) { return a - b; }); return v[v.length >> 1]; };
    var ref = [med(0), med(1), med(2)];
    var dists = strips.map(function (s) { return cdist(s, ref); });
    var contrast = Math.max.apply(null, dists);
    if (contrast < 15) return null; // 手牌那排沒有牌（或畫面太暗分不出來）
    var thr = Math.max(10, 0.2 * contrast), tileRef = strips[dists.indexOf(contrast)];
    var isTile = dists.map(function (d) { return d > thr; }); // 被選起來的牌往上凸，這條還是蓋得到牌面
    var start = r.cols; while (start > 0 && isTile[start - 1]) start--;
    return { start: start, contrast: contrast, ref: ref, tileRef: tileRef, thr: thr };
  }
  function cellBright(c) { // 牌面最亮那一成的亮度
    var p = pxRect({ x: c.x + c.w * 0.2, y: c.y + c.h * 0.1, w: c.w * 0.6, h: c.h * 0.85 }); if (!p) return 0;
    var d = fctx.getImageData(p.x, p.y, p.w, p.h).data, hist = new Uint32Array(64), n = 0;
    for (var i = 0; i < d.length; i += 8) { hist[Math.min(63, ((d[i] + d[i + 1] + d[i + 2]) / 12) | 0)]++; n++; }
    var k = n * 0.1, acc = 0; for (var b = 63; b >= 0; b--) { acc += hist[b]; if (acc >= k) return b * 4 + 2; }
    return 0;
  }
  function recognize() {
    var out = {};
    recFrame++;
    measureTable();
    Object.keys(CFG.regions).forEach(function (k) { var v = readRegion(k); if (v) out[k] = v; });
    var bestM = 0, start = 0;
    if (out.hand && out.melds0) {
      var geo = handStartGeo();
      if (geo && geo.start > 0) {
        start = geo.start; bestM = Math.min(4, Math.ceil(start / 3)); out._hs = geo;
        // 吃碰的位置真的有牌（不是桌面、發牌動畫）才算：每組三張的牌面都要不像桌面
        var mr = CFG.regions.melds0, mcw = mr.w / mr.cols, okM = 0;
        for (var g = 0; g < bestM; g++) {
          var okg = true;
          for (var q = 0; q < 3 && okg; q++) {
            var body = meanRGB(mapRect({ x: mr.x + (3 * g + q + 0.25) * mcw, y: mr.y + 0.4 * mr.h, w: 0.5 * mcw, h: 0.3 * mr.h }, 'melds0'));
            if (!body || cdist(body, geo.ref) < geo.thr) okg = false;
          }
          if (!okg) break;
          okM++;
        }
        bestM = okM;
      }
      else if (!geo) {
        // 分不出來時：試 m=0..4，看哪種切法最像
        var bestScore = -9;
        for (var m = 0; m <= 4; m++) {
          var cells = out.melds0.slice(0, 3 * m).concat(out.hand.slice(3 * m));
          var bad = cells.filter(function (c) { return c.l === LBL_E; }).length;
          var sc = cells.reduce(function (a, c) { return a + c.s; }, 0) / cells.length - 0.15 * bad;
          if (sc > bestScore + 0.02) { bestScore = sc; bestM = m; }
        }
        start = 3 * bestM;
      }
      out.hand = out.hand.slice(start);
      out.melds0 = out.melds0.slice(0, 4 * bestM); // 槓有 4 張
      out.hand.forEach(function (c) { c.low = c.low && c.l !== LBL_E; });
      // 遊戲在問「要不要吃碰」時，手牌裡用不到的牌會變暗，只有要用到的牌是亮的
      if (out.hand.length >= 4) {
        var br = out.hand.map(cellBright), mx = Math.max.apply(null, br), light = [], dark = 0;
        out.hand.forEach(function (c, i) { c.br = mx ? br[i] / mx : 1; if (c.br >= 0.93) light.push(c.l); else if (c.br <= 0.86) dark++; });
        if (mx > 40 && dark >= 4 && light.length >= 1 && light.length <= 6) out.prompt = { light: light };
      }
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
  // 我的吃碰：每組 3 格一起看，在所有「碰（三張一樣）」「吃（同花色連三張，順序不拘）」裡挑整組最像的，
  // 單張讀錯也不會整組不見（不然張數不對就不給建議）。槓的第 4 張疊在中間那張上面：看中間那張上方有沒有牌
  var PERM3 = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]], ownMeldConf = [];
  function parseMeldsJoint(cells, m, hs) {
    var res = [], r = CFG.regions.melds0;
    for (var g = 0; g < m; g++) {
      var cs = (cells || []).slice(3 * g, 3 * g + 3); if (cs.length < 3) break;
      var sim = function (c, t) { return c.all && c.all[t] != null ? c.all[t] : (c.l === t ? c.s : -0.3); };
      var best = null, t, sc;
      for (t = 0; t < 34; t++) { sc = sim(cs[0], t) + sim(cs[1], t) + sim(cs[2], t); if (!best || sc > best.sc) best = { sc: sc, type: 'pon', tile: t }; }
      for (var su = 0; su < 3; su++) for (var a = 0; a < 7; a++) {
        var t0 = su * 9 + a;
        for (var q = 0; q < 6; q++) { var p = PERM3[q]; sc = sim(cs[0], t0 + p[0]) + sim(cs[1], t0 + p[1]) + sim(cs[2], t0 + p[2]); if (sc > best.sc) best = { sc: sc, type: 'chi', tile: t0 }; }
      }
      var md = { type: best.type, tile: best.tile };
      ownMeldConf[g] = best.sc / 3;
      if (md.type === 'pon' && hs && r && r.w) { // 中間那張上方露出的是牌（不是桌面）→ 槓
        var cw = r.w / r.cols, rgb = meanRGB(mapRect({ x: r.x + (3 * g + 1.25) * cw, y: r.y - (34 / 209) * r.h, w: 0.5 * cw, h: (27 / 209) * r.h }, 'melds0'));
        if (rgb && cdist(rgb, hs.ref) > hs.thr) md.type = 'mkong';
      }
      res.push(md);
    }
    return res;
  }
  // 一組三張的所有可能（碰、吃）和每一種有多像。這個遊戲吃的牌「被吃的那張放中間、另外兩張小的在前」，照這樣排的多給一點分
  function meldCombos(g, only) {
    var sim = function (c, t) { return c && c.all && c.all[t] != null ? c.all[t] : (c && c.l === t && !c.low ? c.s : -0.3); };
    var list = only;
    if (!list) { list = []; for (var t = 0; t < 34; t++) list.push({ type: 'pon', tile: t }); for (var su = 0; su < 3; su++) for (var a = 0; a < 7; a++) list.push({ type: 'chi', tile: su * 9 + a }); }
    return list.map(function (m) {
      var sc = -9;
      if (m.type !== 'chi') sc = sim(g[0], m.tile) + sim(g[1], m.tile) + sim(g[2], m.tile);
      else for (var q = 0; q < 6; q++) { var p = PERM3[q]; sc = Math.max(sc, sim(g[0], m.tile + p[0]) + sim(g[1], m.tile + p[1]) + sim(g[2], m.tile + p[2]) + (q < 3 ? 0.1 : 0)); }
      return { type: m.type, tile: m.tile, sc: sc };
    }).sort(function (x, y) { return y.sc - x.sc; });
  }
  // 對手的一組讀不清楚時：三張一起看，在所有碰／吃裡挑最像的；要明顯比第二像的好才採用（不然還是顯示「?」）
  function jointGuess(g) {
    if (g.length !== 3 || g.some(function (c) { return !c.all; })) return null;
    var combos = meldCombos(g);
    return combos[0].sc / 3 >= 0.45 && combos[0].sc - combos[1].sc >= 0.06 ? combos[0] : null;
  }
  function parseStack(cells) {
    var out = [], groups = cells.groups || [];
    for (var j = 0; j < groups.length; j++) {
      var g = cells.filter(function (c) { return c.r === j; });
      var t = g.filter(function (c) { return !c.low && c.l >= 0 && c.l < 34; }).map(function (c) { return c.l; });
      var kong = groups[j].kong, m = { type: kong ? 'mkong' : 'pon', tile: null };
      if (t.length === 3) {
        var s2 = t.slice().sort(function (a, b) { return a - b; });
        if (s2[0] === s2[2]) m = { type: kong ? 'mkong' : 'pon', tile: s2[0] };
        else if (s2[0] < 27 && MJ.suitOf(s2[0]) === MJ.suitOf(s2[2]) && s2[1] === s2[0] + 1 && s2[2] === s2[0] + 2) m = { type: 'chi', tile: s2[0] };
      } else if (t.length === 2 && t[0] === t[1]) m = { type: kong ? 'mkong' : 'pon', tile: t[0] };
      if (m.tile == null) { var jg = jointGuess(g); if (jg) m = { type: jg.type === 'pon' && kong ? 'mkong' : jg.type, tile: jg.tile }; }
      out.push(m);
    }
    if (!out.length && cells.found) out.push({ type: 'pon', tile: null });
    return out;
  }
  // 牌河只會「往後加」；被特效擋住、讀不準的格子先留空，之後看得到再補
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
    var p = pxRect(mapRect({ x: r.x, y: r.y, w: r.w, h: r.h })); if (!p) return 0;
    var d = fctx.getImageData(p.x, p.y, p.w, p.h).data, n = 0;
    for (var i = 0; i < d.length; i += 4) if (d[i] - d[i + 1] > 45 && d[i] > 90) n++;
    return n / (p.w * p.h);
  }
  function detectDealer() { // 最紅的那一家，而且要明顯比其他家紅
    var v = [0, 1, 2, 3].map(function (s) { return redFrac('dealer' + s); });
    var best = 0; for (var s = 1; s < 4; s++) if (v[s] > v[best]) best = s;
    var second = Math.max.apply(null, v.filter(function (x, i) { return i !== best; }));
    return v[best] > 0.05 && v[best] > 3 * second + 0.01 ? best : -1;
  }
  // 對手的花：對家是倒放的一排小牌（一張一張數）；上家、下家是平放在牌牆尾端的小牌（疊在一起，只能看出有沒有）
  function oppFlowers() {
    var res = [0, 0, 0, 0], n = 0;
    for (var k = 0; k < 8; k++) { if (tileFrac(mapRect(nat(1550 - 40 * k, 1624, 28, 18))) > 0.35) n++; else break; }
    res[2] = n;
    res[3] = tileFrac(mapRect(nat(630, 1655, 90, 75))) > 0.06 ? 1 : 0;
    res[1] = tileFrac(mapRect(nat(1990, 2112, 65, 48))) > 0.08 ? 1 : 0;
    return res;
  }

  var pendingDealer = false, dealerSeen = false, prevDealer = null, streakPending = false;
  var flowerCand = [{}, {}, {}, {}], lastAccept = null, meldDropN = 0, lastDrawnL = null;
  function flowerStable(s, v) { var c = flowerCand[s]; if (c.v === v) c.n++; else { c.v = v; c.n = 1; } return c.n >= 3; }
  var RAW = [[], [], [], []]; // 牌河原始位置（被擋住讀不到的格子先留 null）
  var meldSeen = [0, 0, 0, 0], lastHandKey = '', handUnsure = 0, overTiles = [], wallSeen = false, wallCand = null, wallCandN = 0, seatCand = null, seatCandN = 0;
  // 被吃碰走的牌：LASTANY＝最近打出的那張（誰、牌河第幾格、哪張）；那格變空了就是被拿走了 → 從牌河拿掉，記在 CLAIMS，
  // 再跟「剛多出來的那組」配對（MCLAIM[誰][第幾組]＝拿了誰的哪張）。DISCN＝每家打了幾張（含被拿走的），紀錄的「第幾張」用
  var LASTANY = null, goneN = 0, CLAIMS = [], PENDM = [], MCLAIM = [[], [], [], []], DISCN = [0, 0, 0, 0], claimF0 = 0;
  function resetClaims() { LASTANY = null; goneN = 0; CLAIMS = []; PENDM = []; MCLAIM = [[], [], [], []]; DISCN = [0, 0, 0, 0]; SQC = {}; claimF0 = recFrame; }
  // 牌河第 i 格的牌不見了：那格是空的、後面也沒有牌，前一格還在
  function riverGone(cells, i) {
    if (!cells || !cells[i] || tileFrac(cells[i]) > 0.12) return false;
    for (var q = i + 1; q < cells.length; q++) if (cells[q].l < 34 && !cells[q].low) return false;
    return i === 0 || tileFrac(cells[i - 1]) > 0.3;
  }
  // 拿了 s 打的 t：碰、槓誰都可以；吃只有 s 的下家可以
  function claimOptions(t, s, p) {
    var o = [{ type: 'pon', tile: t }];
    if (p === (s + 1) % 4 && t < 27) { var n = t % 9; for (var a = Math.max(0, n - 2); a <= Math.min(6, n); a++) o.push({ type: 'chi', tile: t - n + a }); }
    return o;
  }
  // 知道這組拿了哪張：讀到的對得上就用讀到的；不然用三張的樣子在可能的幾種裡挑；挑不出來就先記「拿了哪張」
  function applyClaim(m, c, p, cells) {
    var opts = claimOptions(c.t, c.s, p), kong = m && m.type === 'mkong', best = null;
    if (m && m.tile != null && opts.some(function (o) { return o.tile === m.tile && (o.type === m.type || (o.type === 'pon' && m.type === 'mkong')); })) { m.got = c.t; return m; }
    // 三張都讀得很清楚、卻跟被拿走的牌對不上：多半是配錯對，相信讀到的
    if (m && m.tile != null && cells && cells.every(function (x) { return x.l >= 0 && x.l < 34 && !x.low; })) { c.bad = true; return m; }
    if (opts.length === 1) best = opts[0];
    else if (cells && cells.length === 3) { var cs = meldCombos(cells, opts); if (cs[0].sc / 3 >= 0.5 && cs[0].sc - cs[1].sc >= 0.08) best = cs[0]; }
    if (best) return { type: best.type === 'pon' && kong ? 'mkong' : best.type, tile: best.tile, got: c.t };
    return { type: kong ? 'mkong' : 'pon', tile: null, got: c.t };
  }
  function stackCellsOf(rec, p, j) {
    var cs = rec && rec['melds' + p]; if (!cs) return null;
    var g = cs.filter(function (c) { return c.r === j; }).sort(function (a, b) { return a.c - b.c; });
    return g.length === 3 ? g : null;
  }
  function meldText(x, c) { // c：拿了誰打的哪張（知道的話）
    var from = c ? SEATS[c.s] + '打的 ' + MJ.tname(c.t) : '';
    if (x.tile == null) return c ? '吃碰了一組：拿了' + from + '，另外兩張看不清（可以在上面點「?」告訴我）' : '吃碰了一組（牌看不清，可以在上面點「?」告訴我）';
    return { chi: '吃', pon: '碰', mkong: '槓', akong: '暗槓' }[x.type] + ' ' + AI.meldTiles(x).map(MJ.tname).join('') + (c ? '（' + from + '）' : '');
  }
  var lastHand = [], lastDrawn = null, lastOpp = [null, [], [], []];
  function recognizeAndApply(quiet) {
    if (!frame.width) { if (!quiet) alert('還沒有畫面'); return; }
    $('#demoNote').style.display = 'none';
    var rec = recognize();
    var ns = JSON.parse(JSON.stringify(S)), lows = 0;
    // 新的一局：牌河幾乎都空了，而且剩餘牌數變多（或門風換了）。
    // 空的格子不一定讀得「很確定是空的」（紫色桌面有花紋），所以改成數「讀得很確定的牌」有幾張
    var wall = readNumber(rec.wall);
    var allEmpty = [0, 1, 2, 3].every(function (s) { var c = rec['disc' + s]; return c && c.every(function (x) { return x.l === LBL_E && !x.low; }); });
    var rivTiles = 0;
    [0, 1, 2, 3].forEach(function (q) { (rec['disc' + q] || []).forEach(function (c) { if (c.l < 34 && !c.low && c.s > 0.75) rivTiles++; }); });
    var seatNow = rec.seat && !rec.seat[0].low ? rec.seat[0].l - 27 : null;
    var hadPlay = S.discards.some(function (d) { return d.length; }) || S.melds.some(function (m) { return m.length; });
    var newHand = (allEmpty && wall != null && wall > S.wallLeft + 8) ||
      (hadPlay && rivTiles <= 1 && ((wall != null && wall > S.wallLeft + 8 && wall >= 60) || (seatNow != null && seatNow >= 0 && seatNow < 4 && seatNow !== S.seatWind && wallSeen)));
    if (newHand) {
      handEndSummary();
      RAW = [[], [], [], []]; meldSeen = [0, 0, 0, 0]; flowerCand = [{}, {}, {}, {}]; resetClaims();
      prevDealer = dealerSeen ? S.dealer : null; dealerSeen = false; streakPending = prevDealer != null;
      ns = newState(); ns.roundWind = S.roundWind; ns.seatWind = S.seatWind; ns.dealer = S.dealer; ns.streak = S.streak; ns.riskWeight = S.riskWeight; ns.sims = S.sims;
      pendingDealer = true; addLog('—— 新的一局 ——');
    }
    var handCells = rec.hand || [], handLow = handCells.filter(function (c) { return c.low; }).length;
    var handGood = handCells.filter(function (c) { return c.l < 34 && !c.low; }).length;
    // 正常的牌桌畫面（看得到牌數、手牌大多讀得清楚）；結算、動畫時不更新對手副露和花
    var tableOK = GEO.found !== false && wall != null && handGood >= Math.max(1, handCells.filter(function (c) { return c.l !== LBL_E; }).length - 2);
    // 手牌：讀不太準的格子也先用「最像的那張」；有不準的格子時，要連續兩張畫面一樣才更新
    // 遊戲在問要不要吃碰：記下亮著的牌；這時候手牌變暗，先不要更新手牌（免得算好的吃碰建議被洗掉）
    var hadQ = !!CLAIMQ;
    CLAIMQ = rec.prompt && (S.hand.length + 3 * S.melds[0].length === 13) ? { light: rec.prompt.light, at: Date.now() } : null;
    var handHeld = false; lastAccept = null; // 這張畫面的手牌先不採用（等下一張確認）時，摸牌也先不動，免得「舊手牌＋新摸牌」湊成錯的 14 張
    if (rec.hand && !CLAIMQ) {
      lows += handLow;
      var guessCells = handCells.filter(function (c) { return c.l < 34 && (!c.low || c.s > 0.3); });
      var guess = guessCells.map(function (c) { return c.l; });
      var key = guess.join(',') + '|' + (rec._m || 0);
      var stable = key === lastHandKey; lastHandKey = key;
      lastAccept = { n: guess.length, low: handLow, stable: stable, m: rec._m || 0 };
      // 吃碰組數變了：要連續兩張畫面都一樣才算；變少（吃碰不見了）更少見，要連續三張
      var mNow = rec._m || 0, mOld = ns.melds[0].length; // ns：新的一局時已經清空
      meldDropN = mNow < mOld ? meldDropN + 1 : 0;
      // 剛吃碰完（等牌 13 張 → 多一組、加上右邊那張剛好 14 張）：不用等第二張畫面，馬上採用（要趕在你打牌前給建議）
      var dNow = rec.drawn && rec.drawn[0] && rec.drawn[0].l < 34 && !rec.drawn[0].low ? 1 : 0;
      var justClaimed = mNow === mOld + 1 && handLow <= 1 && ns.drawn == null && ns.hand.length + 3 * mOld === 13 && guess.length + dNow + 3 * mNow === 14;
      var okM = mNow === mOld || (mNow > mOld ? (stable || justClaimed) : meldDropN >= 3);
      // 讀不太準的格子不能太多（發牌動畫、結算畫面時常常整排都讀不準）
      if (!quiet || (guess.length >= 4 && handLow <= Math.min(4, Math.floor(guess.length / 3)) && (handLow === 0 || stable) && okM)) {
        ns.hand = guess;
        ns.melds[0] = rec._hs ? parseMeldsJoint(rec.melds0, rec._m, rec._hs) : parseMelds(rec.melds0, rec._m);
        handUnsure = guessCells.filter(function (c) { return c.low; }).length;
        lastHand = guessCells;
      } else handHeld = true;
    }
    if (rec.drawn && !handHeld && !CLAIMQ) {
      // 摸牌：剛摸進來時牌還在滑動，可能看不清（例如五筒看成四筒）；不夠確定時要連續兩張畫面一樣才採用
      var dc = rec.drawn[0], dStable = dc.l === lastDrawnL; lastDrawnL = dc.l;
      if ((!dc.low && dc.s >= 0.8) || ((!dc.low || (dc.l < 34 && dc.s > 0.3)) && dStable)) { ns.drawn = dc.l < 34 ? dc.l : null; lastDrawn = dc.l < 34 ? dc : null; } else lows++;
    }
    var rawLen0 = RAW.map(function (r) { return r.length; }), omN = [rec._m || 0, -1, -1, -1];
    if (!quiet) resetClaims();
    for (var s = 0; s < 4; s++) {
      var dk = rec['disc' + s];
      if (dk) {
        lows += dk.filter(function (c) { return c.low; }).length;
        RAW[s] = quiet ? mergeRiver(RAW[s], dk) : dk.map(function (c) { return c.l < 34 && !c.low ? c.l : null; });
        while (RAW[s].length && RAW[s][RAW[s].length - 1] == null) RAW[s].pop();
        ns.discards[s] = RAW[s].filter(function (x) { return x != null; });
      }
      if (s > 0 && rec['melds' + s] && (!quiet || tableOK)) {
        var om = parseStack(rec['melds' + s]); omN[s] = om.length;
        // 一局之內副露只會變多，而且一次最多多一組；要連續兩張畫面都看到才算
        var okGrow = om.length === ns.melds[s].length || (om.length > ns.melds[s].length && meldSeen[s] === om.length);
        meldSeen[s] = om.length;
        if (!quiet || okGrow) {
          ns.melds[s] = om.map(function (m, i) { var old = ns.melds[s][i]; return (m.tile == null && old && old.tile != null) ? old : m; });
          lastOpp[s] = rec['melds' + s];
        }
      }
      if (s === 0 && rec.flow0) { // 我的花：數讀得很確定的花，只會變多（連續幾張畫面都一樣才算，免得讀錯一次就卡住）
        var fc2 = rec.flow0.filter(function (c) { return c.l === LBL_F && !c.low; }).length;
        ns.flowers[0] = quiet ? (fc2 > ns.flowers[0] && flowerStable(0, fc2) ? fc2 : ns.flowers[0]) : fc2;
      }
    }
    if (tableOK) { var ofl = oppFlowers(); for (s = 1; s < 4; s++) if (ofl[s] > ns.flowers[s] && (!quiet || flowerStable(s, ofl[s]))) ns.flowers[s] = ofl[s]; }
    if (quiet && !newHand) {
      // 最近打出的那張不見了 → 被吃碰（或被胡）走了。連續兩張畫面才算；同時看到別家多了一組就馬上算
      if (LASTANY) {
        var la = LASTANY;
        if (RAW[la.s].length === la.i + 1 && RAW[la.s][la.i] === la.t && riverGone(rec['disc' + la.s], la.i)) {
          goneN++;
          var newMeld = [0, 1, 2, 3].some(function (q) { return q !== la.s && omN[q] > S.melds[q].length; });
          if (goneN >= 2 || newMeld) {
            RAW[la.s].splice(la.i, 1); ns.discards[la.s] = RAW[la.s].filter(function (x) { return x != null; });
            CLAIMS.push({ s: la.s, t: la.t, f: recFrame, by: null }); LASTANY = null; goneN = 0;
          }
        } else goneN = 0;
      }
      // 剛打出來的牌：同一張畫面有好幾家都多了，照打牌順序取最後一家
      var grown = [0, 1, 2, 3].filter(function (q) { return RAW[q].length > rawLen0[q] && RAW[q][RAW[q].length - 1] != null; });
      if (grown.length) {
        var from = LASTANY ? LASTANY.s : 3, pick = grown[0], bd = -1;
        grown.forEach(function (q) { var d = (q - from + 4) % 4 || 4; if (d > bd) { bd = d; pick = q; } });
        LASTANY = { s: pick, i: RAW[pick].length - 1, t: RAW[pick][RAW[pick].length - 1] }; goneN = 0;
      }
      // 多出來的一組 ↔ 被拿走的牌（前後幾張畫面內才算；剛開始讀到的副露是本來就有的，不配）
      var F = recFrame;
      if (F - claimF0 > 2) for (var p = 0; p < 4; p++) for (var j = S.melds[p].length; j < ns.melds[p].length; j++) if (!MCLAIM[p][j] && !PENDM.some(function (x) { return x.p === p && x.j === j; })) PENDM.push({ p: p, j: j, f: F });
      PENDM = PENDM.filter(function (x) { return F - x.f <= 6 && x.j < ns.melds[x.p].length && !MCLAIM[x.p][x.j]; });
      CLAIMS = CLAIMS.filter(function (c) { return F - c.f <= 6 && c.by == null; });
      PENDM.forEach(function (pm) {
        var best = null;
        CLAIMS.forEach(function (c) { if (c.by == null && c.s !== pm.p && Math.abs(c.f - pm.f) <= 4 && (!best || Math.abs(c.f - pm.f) < Math.abs(best.f - pm.f))) best = c; });
        if (best) { best.by = pm.p; MCLAIM[pm.p][pm.j] = { t: best.t, s: best.s, late: pm.j < S.melds[pm.p].length }; }
      });
      // 拿了哪張知道了：碰一定是三張一樣；吃要含那張（我自己的吃碰讀得很清楚，不用改）
      for (p = 1; p < 4; p++) ns.melds[p] = ns.melds[p].map(function (m, j) {
        var c = MCLAIM[p][j]; if (!c || c.bad) return m;
        var m2 = applyClaim(m, c, p, stackCellsOf(rec, p, j));
        if (c.late) { c.late = false; if (m.tile == null || m2.tile !== m.tile || m2.type !== m.type) addLog('↳ ' + SEATS[p] + '剛剛那組：' + meldText(m2, c)); }
        return m2;
      });
    }
    // 剛剛有人打了一張（只多一張才算；一開始讀到整條牌河不算）
    for (s = 1; s < 4; s++) if (ns.discards[s].length === S.discards[s].length + 1) LASTD = { s: s, t: ns.discards[s][ns.discards[s].length - 1], at: Date.now() };
    // 剩餘牌數只會變少（新的一局除外）；讀不到時用「上次的數 − 新打出的張數」估
    var newDisc = ns.discards.reduce(function (a, x) { return a + x.length; }, 0) - S.discards.reduce(function (a, x) { return a + x.length; }, 0);
    // 第一次讀到、或連續兩張畫面讀到一樣的數字，就直接採用（中途才開始分享時）
    if (wall != null && wall === wallCand) wallCandN++; else wallCandN = 1;
    wallCand = wall;
    var wallOK = wall != null && (allEmpty || !quiet || !wallSeen || (wall <= S.wallLeft && wall >= S.wallLeft - 8) || wallCandN >= 4);
    if (wallOK) { ns.wallLeft = wall; wallSeen = true; }
    else if ($('#autoWall').checked && newDisc > 0) ns.wallLeft = Math.max(0, S.wallLeft - newDisc);
    if (rec.round && !rec.round[0].low) ns.roundWind = rec.round[0].l - 27;
    // 門風：以遊戲右下角「門風X」為準。讀到跟現在不一樣的，要連續兩張畫面都一樣才換（新的一局一開始、手動辨識除外）
    if (seatNow != null && seatNow >= 0 && seatNow < 4) {
      if (seatNow === seatCand) seatCandN++; else { seatCand = seatNow; seatCandN = 1; }
      if (seatNow !== S.seatWind && (newHand || !quiet || seatCandN >= 2)) ns.seatWind = seatNow;
    }
    // 莊家：先看「莊」字圖示；看不到時，用一局開始後第一個打牌的人
    var dz = tableOK || !quiet ? detectDealer() : -1;
    if (dz >= 0) {
      if (dz !== S.dealer) addLog('莊家是 ' + SEATS[dz]);
      ns.dealer = dz; pendingDealer = false; dealerSeen = true;
    } else if (pendingDealer && [0, 1, 2, 3].every(function (q) { return !S.discards[q].length; })) {
      var first = [0, 1, 2, 3].filter(function (q) { return ns.discards[q].length; });
      if (first.length === 1 && ns.discards[first[0]].length === 1) { ns.dealer = first[0]; dealerSeen = true; addLog('莊家是 ' + SEATS[first[0]] + '（第一個打牌）'); }
      if (first.length) pendingDealer = false;
    }
    // 連莊：同一家接著當莊就加 1（最多 9），換人當莊就歸零
    if (streakPending && dealerSeen) {
      ns.streak = ns.dealer === prevDealer ? Math.min(9, S.streak + 1) : 0;
      streakPending = false;
      addLog(ns.streak ? '連莊 ' + ns.streak : '換莊，連莊歸零');
    }
    // 檢查：同一張牌看到超過 4 張，表示有地方讀錯
    var cnt = MJ.zeros();
    ns.hand.forEach(function (t) { cnt[t]++; }); if (ns.drawn != null) cnt[ns.drawn]++;
    ns.discards.forEach(function (d) { d.forEach(function (t) { cnt[t]++; }); });
    ns.melds.forEach(function (ms) { ms.forEach(function (x) { AI.meldTiles(x).forEach(function (t) { cnt[t]++; }); }); });
    overTiles = []; for (var t = 0; t < 34; t++) if (cnt[t] > 4) overTiles.push(MJ.tname(t));
    diffLog(S, ns);
    var before = JSON.stringify([S.hand, S.drawn, S.discards, S.melds, S.flowers, S.wallLeft, S.seatWind, S.roundWind, S.dealer, S.streak]);
    var after = JSON.stringify([ns.hand, ns.drawn, ns.discards, ns.melds, ns.flowers, ns.wallLeft, ns.seatWind, ns.roundWind, ns.dealer, ns.streak]);
    S = ns;
    if (!quiet || curPage === 'pRead') $('#recNote').textContent = '辨識完成' + (lows ? '：有 ' + lows + ' 格不確定（橘框）' : '') + '　' + new Date().toLocaleTimeString();
    if (curPage === 'pRead') drawView();
    if (before !== after || !quiet) { renderState(); if ($('#autoAnalyze').checked) scheduleAnalyze(); }
    if (hadQ !== !!CLAIMQ || (LASTD && Date.now() - LASTD.at < 2500)) renderSimpleAdvice();
    return rec;
  }
  $('#btnRec').onclick = function () { recognizeAndApply(false); };
  // 一局結束時，把這局讀到的東西整理進紀錄，方便回頭對帳
  function handEndSummary() {
    if (!S.discards.some(function (d) { return d.length; })) return;
    var gaps = RAW.reduce(function (a, r) { return a + r.filter(function (x) { return x == null; }).length; }, 0);
    addLog('—— 這局結束 —— 牌河 ' + S.discards.map(function (d, i) { return SEATS[i] + ' ' + d.length + ' 張'; }).join('、') +
      (gaps ? '；有 ' + gaps + ' 張被擋住沒讀到' : '；牌河完整') + (overTiles.length ? '；可能讀錯：' + overTiles.join('、') : ''));
  }

  function diffLog(a, b) {
    for (var s = 0; s < 4; s++) {
      var oa = a.discards[s], ob = b.discards[s];
      if (ob.length > oa.length && oa.every(function (t, i) { return ob[i] === t; }))
        ob.slice(oa.length).forEach(function (t, k) { DISCN[s] = Math.max(DISCN[s] + 1, oa.length + k + 1); addLog('第' + DISCN[s] + '張 ' + SEATS[s] + ' 打 ' + MJ.tname(t)); });
      if (b.melds[s].length > a.melds[s].length)
        b.melds[s].slice(a.melds[s].length).forEach(function (x, k) { var c = MCLAIM[s][a.melds[s].length + k]; addLog(SEATS[s] + ' ' + meldText(x, c && !c.bad ? c : null)); });
      if (b.flowers[s] > a.flowers[s]) addLog(SEATS[s] + ' 補花（共 ' + b.flowers[s] + ' 張）');
    }
    if (b.drawn != null && b.drawn !== a.drawn) addLog('我 摸到 ' + MJ.tname(b.drawn));
    if (b.seatWind !== a.seatWind) addLog('門風：' + WINDS[b.seatWind]);
    if (b.roundWind !== a.roundWind) addLog('圈風：' + WINDS[b.roundWind]);
  }

  function labelText(l) { return l < 34 && l >= 0 ? MJ.tname(l) : l === LBL_F ? '花' : l === LBL_B ? '背' : (l >= 40 && l <= 49) ? String(l - 40) : '·'; }
  // 目前區域的切圖預覽（確認方向對不對）
  function renderPreview() {
    var r = CFG.regions[curRegion], box = $('#preview');
    box.innerHTML = '';
    if (!r || (!r.stack && !r.w) || !frame.width) return;
    var recs = readRegion(curRegion);
    var cells = r.stack ? (recs || []) : cellRects(r, curRegion);
    cells.forEach(function (cell, i) {
      if (cell.qd) quadFeatures(cell.qd.P, cell.qd.U, cell.qd.V); else features(cell, r.rot);
      var c = document.createElement('canvas'); c.width = FW; c.height = FH; c.className = 'pv';
      c.getContext('2d').drawImage(fcan, 0, 0);
      var wrap = document.createElement('span'); wrap.className = 'pvw';
      wrap.appendChild(c);
      var rec = recs && recs[i];
      if (rec) { var lab = document.createElement('small'); lab.textContent = labelText(rec.l); if (rec.low) lab.className = 'warn'; wrap.appendChild(lab); }
      box.appendChild(wrap);
    });
  }

  // ---------- 簡單模式：一個按鈕＝分享畫面＋自動讀牌＋自動建議；讀錯的牌點一下就能教它 ----------
  function teach(cell, grp, title, after) {
    if (!cell || !cell.f) { alert('這張要等下一次讀到畫面才能修正'); return; }
    openPicker(title, function (t) {
      addUserTemplate({ l: t, k: grp, g: cell.f.g, c: cell.f.c, v: cell.fv });
      cell.l = t; cell.low = false; cell.s = 1;
      after(t);
      alert('記住了：之後會認得這張');
    }, {});
  }
  var dirKey = '', dirText = '';
  function simpleStatus(n) {
    var el = $('#sStatus'); if (!el) return;
    if (!stream) el.textContent = '還沒開始';
    else if (!GEO.found) el.textContent = '找不到牌桌（大廳、結算畫面時是正常的）';
    else if (n < 4) el.textContent = '看到牌桌了，等手牌出現…';
    else el.textContent = CLAIMQ ? '遊戲在問要不要吃碰 ↓' : '讀牌中 ✓';
    var h = '';
    lastHand.forEach(function (c, i) { h += '<span class="tap" data-hi="' + i + '">' + tileHTML(c.l, 'smt' + (c.low ? ' unsure' : '')) + '</span>'; });
    if (S.drawn != null) h += ' <span class="tap" data-hd="1">' + tileHTML(S.drawn, 'smt hl' + (lastDrawn && lastDrawn.low ? ' unsure' : '')) + '</span>';
    S.melds[0].forEach(function (x, j) { var un = ownMeldConf[j] != null && ownMeldConf[j] < 0.6 ? ' unsure' : ''; h += ' <span class="meld">' + AI.meldTiles(x).map(function (t) { return tileHTML(t, 'smt' + un); }).join('') + '</span>'; });
    $('#sHand').innerHTML = h || '<span class="muted">（還沒讀到）</span>';
    markRecTile();
    // 對手的吃碰：看不清的牌顯示「?」，點一下就能教
    var o = '';
    for (var s = 1; s < 4; s++) {
      if (!S.melds[s].length && !S.flowers[s]) continue;
      o += '<span class="oppSeat">' + SEATS[s] + '：';
      S.melds[s].forEach(function (x, j) {
        if (x.tile != null) o += '<span class="meld">' + AI.meldTiles(x).map(function (t) { return tileHTML(t, 'smt'); }).join('') + '</span>';
        else o += '<span class="meld">' + [0, 1, 2].map(function (q) { return q === 1 && x.got != null ? tileHTML(x.got, 'smt') : '<span class="tap" data-os="' + s + '" data-oj="' + j + '" data-oq="' + q + '"><span class="tile empty smt unsure">?</span></span>'; }).join('') + '</span>';
      });
      if (S.flowers[s]) o += ' 花 ' + S.flowers[s];
      o += '</span>';
    }
    $('#sOpp').innerHTML = o;
    var warn = overTiles.length ? '⚠ ' + overTiles.join('、') + ' 看到超過 4 張，可能有讀錯' : '';
    // 目前的方向（前三名）：做得出來的機率、值幾番
    var dk = JSON.stringify([S.hand, S.drawn, S.melds[0], S.discards, S.melds, S.wallLeft]);
    if (dk !== dirKey) {
      dirKey = dk; var ds = AI.directions(S), ok = ds ? ds.filter(function (d) { return d.p >= 0.005; }).slice(0, 3) : [];
      dirText = !ds ? '' : ok.length ? '方向：' + ok.map(function (d) { return d.name + ' ' + Math.round(d.p * 100) + '%（' + d.fan + '番）'; }).join('・')
        : ds.length ? '方向：常見牌型都很難湊夠番（最接近的是' + ds.slice().sort(function (a, b) { return a.shanten - b.shanten; })[0].name + '，還差 ' + (ds.slice().sort(function (a, b) { return a.shanten - b.shanten; })[0].shanten + 1) + ' 步）' : '方向：吃碰的牌已經湊不出夠番的牌型';
    }
    $('#sDir').textContent = dirText;
    $('#sInfo').textContent = '圈風 ' + WINDS[S.roundWind] + '・門風 ' + WINDS[S.seatWind] + '・莊家 ' + SEATS[S.dealer] + (S.streak ? '（連 ' + S.streak + '）' : '') + '・剩 ' + S.wallLeft + ' 張' + (warn ? '　' + warn : '');
    if (stream && frame.width && $('#sDiagBox').open) {
      // 縮圖上畫出讀牌的框：框沒對準牌，就是位置或大小不對
      var c = $('#sThumb'), w = 260, hh = Math.round(w * frame.height / Math.max(1, frame.width)); c.width = w; c.height = hh;
      var x = c.getContext('2d'); x.drawImage(frame, 0, 0, w, hh);
      ['hand', 'drawn', 'wall', 'seat', 'disc0', 'disc1', 'disc2', 'disc3'].forEach(function (k) {
        var r = CFG.regions[k]; if (!r || !r.w) return;
        var m = mapRect({ x: r.x, y: r.y, w: r.w, h: r.h }, k);
        x.strokeStyle = k === 'hand' ? '#ff2d55' : '#00c8ff'; x.lineWidth = k === 'hand' ? 2 : 1;
        x.strokeRect(m.x * w, m.y * hh, m.w * w, m.h * hh);
      });
      $('#sDiag').textContent = '分享畫面 ' + video.videoWidth + '×' + video.videoHeight + '・轉向 ' + ({ 0: '不轉', 1: '順時針 90°', '-1': '逆時針 90°' })[rotDir] +
        (GEO.found ? '・牌桌大小 ' + Math.round(GEO.s * 100) + '%' : '・找不到牌桌') + '・讀到 ' + n + ' 張手牌・' + new Date().toLocaleTimeString();
    }
  }
  $('#sHand').addEventListener('click', function (e) {
    var el = e.target.closest('[data-hi],[data-hd]'); if (!el) return;
    if (el.dataset.hd) {
      teach(lastDrawn, 'tile', '摸到的這張是什麼？', function (t) { S.drawn = t; renderState(); scheduleAnalyze(); simpleStatus(lastHand.length); });
      return;
    }
    var i = +el.dataset.hi, cell = lastHand[i];
    teach(cell, 'tile', '這張手牌是什麼？', function () {
      S.hand = lastHand.map(function (c) { return c.l; }); lastHandKey = '';
      renderState(); scheduleAnalyze(); simpleStatus(lastHand.length);
    });
  });
  $('#sOpp').addEventListener('click', function (e) {
    var el = e.target.closest('[data-os]'); if (!el) return;
    var s = +el.dataset.os, j = +el.dataset.oj, q = +el.dataset.oq;
    var cells = lastOpp[s] || [], cell = cells.filter(function (c) { return c.r === j && c.c === q; })[0];
    teach(cell, groupOf('melds' + s), SEATS[s] + '吃碰的這張是什麼？', function (t) {
      cell.all = null; // 之後用你教的這張，不用原本比對的分數
      var g = cells.filter(function (c) { return c.r === j; }).sort(function (a, b) { return a.c - b.c; });
      var cl = MCLAIM[s][j];
      if (cl && !cl.bad && S.melds[s][j]) { // 知道拿了誰的哪張：教一張通常就猜得出整組
        S.melds[s][j] = applyClaim(S.melds[s][j], cl, s, g.length === 3 ? g : null);
        renderState(); scheduleAnalyze(); simpleStatus(lastHand.length); return;
      }
      // 三張都知道了就補上這組
      var known = g.filter(function (c) { return c.l >= 0 && c.l < 34 && !c.low; }).map(function (c) { return c.l; }).sort(function (a, b) { return a - b; });
      if (known.length === 3) {
        if (known[0] === known[2]) S.melds[s][j] = { type: 'pon', tile: known[0] };
        else if (known[0] < 27 && known[1] === known[0] + 1 && known[2] === known[0] + 2) S.melds[s][j] = { type: 'chi', tile: known[0] };
      } else if (known.length === 2 && known[0] === known[1]) S.melds[s][j] = { type: 'pon', tile: known[0] };
      renderState(); scheduleAnalyze(); simpleStatus(lastHand.length);
    });
  });
  $('#sStart').onclick = async function () {
    if (stream) { stopShare(); $('#sStart').textContent = '開始'; simpleStatus(0); return; }
    $('#autoAnalyze').checked = true;
    resetGame(); renderState(); // 清掉示範牌局
    await $('#btnShare').onclick();
    if (!stream) return;
    $('#sStart').textContent = '停止';
    setTimeout(function () { $('#live').checked = true; $('#live').onchange(); }, 900);
  };
  $('#sMore').onclick = function () { document.body.classList.toggle('adv'); };
  function resetGame() { CLAIMQ = null; LASTD = null; flowerCand = [{}, {}, {}, {}]; stepN = 0; ADV = { mode: 'none', r: null, claim: null, claimKey: '', handKey: '', msg: '' }; var keep = settingsOf(); S = newState(); applySettings(keep); LOG = []; RAW = [[], [], [], []]; pendingDealer = true; dealerSeen = false; prevDealer = null; streakPending = false; lastHand = []; lastDrawn = null; lastOpp = [null, [], [], []]; meldSeen = [0, 0, 0, 0]; overTiles = []; wallSeen = false; wallCand = null; wallCandN = 0; seatCand = null; seatCandN = 0; resetClaims(); renderLog(); }

  // 給自動測試／產生範本用
  window.MJDEBUG = {
    CFG: CFG, loadImage: loadImageToFrame, cellRects: cellRects, features: features, recognize: recognize, recognizeAndApply: recognizeAndApply,
    redFrac: function (k) { return redFrac(k); }, handEvidence: function () { measureTable(); return handEvidence(); }, calibrate: function () { return calibrate(); }, liveStep: function () { return liveStep(); }, geo: function () { return GEO; }, setGeo: function (g) { GEO = g; RES = { x: 0, y: 0 }; },
    tileFrac: function (c) { return tileFrac(c); }, oppFlowers: function () { measureTable(); return oppFlowers(); },
    readRegion: function (k) { measureTable(); return readRegion(k); }, handStartGeo: function () { return handStartGeo(); },
    barMeasure: function (g) { return barMeasure(g || GEO); }, barRefine: function (g) { return barRefine(g || GEO); },
    top3: function (k, i, view) { var R = CFG.regions[k], c = cellRects(R, k)[i]; if (view === 'h' && k.indexOf('disc') === 0) c = { x: c.x, y: c.y + RIVER_H.dy * c.h, w: c.w, h: RIVER_H.h * c.h, fillTop: RIVER_H.fill }; measureTable(); var r = classify(features(c, R.rot), 'tile', view); return Object.keys(r.all).map(function (l) { return [+l, r.all[l]]; }).sort(function (a, b) { return b[1] - a[1]; }).slice(0, 4); },
    acc: function () { return lastAccept; },
    quadTop: function (P, U, V, view, n) { measureTable(); var f = quadFeatures(P, U, V); if (!f) return null; var r = classify(f, 'tile', view); return Object.keys(r.all).map(function (l) { return [+l, +r.all[l].toFixed(3)]; }).sort(function (a, b) { return b[1] - a[1]; }).slice(0, n || 5); },
    top3cell: function (c, rot, view, grp) { measureTable(); var r = classify(features(c, rot), grp || 'tile', view); return Object.keys(r.all).map(function (l) { return [+l, r.all[l]]; }).sort(function (a, b) { return b[1] - a[1]; }).slice(0, 3); },
    adv: function () { return ADV; }, claimQ: function () { return CLAIMQ; }, lastD: function () { return LASTD; }, analyze: function () { analyze(); },
    cellFeat: function (k, i, view) { // 給產生範本用：第 i 格用某種切法的特徵
      var R = CFG.regions[k], c = cellRects(R, k)[i];
      if (view === 'h' && k.indexOf('disc') === 0) c = { x: c.x, y: c.y + RIVER_H.dy * c.h, w: c.w, h: RIVER_H.h * c.h, fillTop: RIVER_H.fill };
      var f = features(c, R.rot); return { g: f.g, c: f.c };
    },
    featuresCell: function (k, j, kk) { var R = CFG.regions[k], c = cellRects(R, k).filter(function (x) { return x.r === j && x.c === kk; })[0]; return features(c, R.rot); },
    featuresAt: function (k, r, c) { var R = CFG.regions[k], cw = R.w / R.cols, ch = R.h / R.rows; return features(mapRect({ x: R.x + c * cw, y: R.y + r * ch, w: cw, h: ch }, k), R.rot); },
    state: function () { return S; }, log: function () { return LOG; }, setState: function (o) { S = o; renderState(); }, reset: function () { resetGame(); },
    simple: function (n) { simpleStatus(n); }, sim: function (a, t) { return similarity(a, t); }, simw: SIMW, clearQ: function () { CFG.templates.forEach(function (t) { delete t.q; }); }
  };

  // 範本管理
  $('#tplCount').textContent = CFG.templates.length;
  $('#btnTplList').onclick = function () {
    var cnt = {}; CFG.templates.forEach(function (t) { cnt[t.l] = (cnt[t.l] || 0) + 1; });
    var missing = []; for (var t = 0; t < 34; t++) if (!cnt[t]) missing.push(MJ.tname(t));
    var wmiss = []; for (t = 27; t <= 30; t++) if (!CFG.templates.some(function (x) { return x.k === 'wind' && x.l === t; })) wmiss.push(WINDS[t - 27]);
    alert('共 ' + CFG.templates.length + ' 個範本（你自己標的 ' + CFG.userTemplates.length + ' 個）。還沒有範本的牌：' + (missing.join(' ') || '無') + '；門風字還沒標：' + (wmiss.join(' ') || '無'));
  };
  $('#btnTplUndo').onclick = function () { if (!CFG.userTemplates.length) { alert('沒有你自己標的範本'); return; } var t = CFG.userTemplates.pop(); var i = CFG.templates.lastIndexOf(t); if (i >= 0) CFG.templates.splice(i, 1); save(); $('#tplCount').textContent = CFG.templates.length; };
  $('#btnTplClear').onclick = function () { if (confirm2('tpl', this, '刪掉你自己標的範本')) { CFG.userTemplates = []; CFG.templates = DEFAULT_TEMPLATES.slice(); save(); $('#tplCount').textContent = CFG.templates.length; } };
  $('#btnExport').onclick = function () {
    var txt = JSON.stringify({ regions: CFG.regions, userTemplates: CFG.userTemplates, settings: settingsOf() });
    $('#cfgText').value = txt; $('#cfgBox').style.display = '';
    if (navigator.clipboard) navigator.clipboard.writeText(txt).then(function () { alert('設定已複製到剪貼簿（也顯示在下方文字框）'); }, function () { alert('設定顯示在下方文字框，可全選複製'); });
  };
  function importText(txt) {
    try {
      var o = JSON.parse(txt);
      if (o.regions) { CFG.regions = o.regions; fixOldStacks(CFG.regions); }
      if (o.userTemplates) { CFG.userTemplates = o.userTemplates; CFG.templates = DEFAULT_TEMPLATES.concat(CFG.userTemplates); }
      applySettings(o.settings); save(); $('#tplCount').textContent = CFG.templates.length; syncRegInputs(); drawView(); renderState(); alert('匯入完成');
    } catch (e) { alert('設定格式不對'); }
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
