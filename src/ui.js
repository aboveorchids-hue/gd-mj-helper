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
    try { localStorage.setItem(STORE, JSON.stringify({ userTemplates3: CFG.userTemplates, settings: settingsOf() })); $('#saveNote').textContent = '已存在這台 iPad'; }
    catch (e) { $('#saveNote').textContent = '無法存到瀏覽器（請用「匯出設定」備份）'; }
  }

  // ---------- 牌局狀態 ----------
  function newState() {
    return { hand: [], drawn: null, melds: [[], [], [], []], discards: [[], [], [], []], flowers: [0, 0, 0, 0], roundWind: 0, seatWind: 0, dealer: 0, streak: 0, wallLeft: 72, tenpai: [null, null, null, null], riskWeight: 1.2, sims: 400 };
  }
  var S = newState();
  var LOG = [];

  // 你教過的牌：[{v: 畫法, l: 牌, q: 特徵}]（舊版紫色牌桌的框、範本都不用了）
  var CFG = { userTemplates: [] };
  var saved = load();
  if (saved && saved.userTemplates3) CFG.userTemplates = saved.userTemplates3;

  // ---------- 牌的畫法 ----------
  function tileHTML(t, extra) {
    extra = extra || '';
    if (t === LBL_F) return '<span class="tile flower ' + extra + '">花</span>';
    if (t === LBL_E) return '<span class="tile empty ' + extra + '">空</span>';
    if (t === LBL_B) return '<span class="tile back ' + extra + '">背</span>';
    if (t >= 9 && t < 27) return '<span class="tile pic ' + (t < 18 ? 'pin' : 'sou') + ' ' + extra + '">' + tileSVG(t) + '</span>';
    if (t < 27) {
      var cls = ['man', 'pin', 'sou'][MJ.suitOf(t)];
      return '<span class="tile ' + cls + ' ' + extra + '"><b>' + MJ.numOf(t) + '</b><i>' + ['萬', '筒', '索'][MJ.suitOf(t)] + '</i></span>';
    }
    var hc = t >= 31 ? ['red', 'grn', 'blu'][t - 31] : 'wind';
    return '<span class="tile hon ' + hc + ' ' + extra + '"><b>' + MJ.tname(t) + '</b></span>';
  }

  // 筒、條畫成真的麻將牌的樣子（圓點、竹子）
  var SVGC = {};
  var CB = '#1d58b8', CG = '#147a3b', CR = '#c0261b', CK = '#222';
  function dot(x, y, r, c) {
    return '<circle cx="' + x + '" cy="' + y + '" r="' + r + '" fill="' + c + '"/><circle cx="' + x + '" cy="' + y + '" r="' + (r * 0.55) + '" fill="#fffdf6"/><circle cx="' + x + '" cy="' + y + '" r="' + (r * 0.36) + '" fill="' + c + '"/>';
  }
  function stick(x, y, h, c, rot) {
    var w = 15, g = '<g' + (rot ? ' transform="rotate(' + rot + ' ' + x + ' ' + y + ')"' : '') + '>';
    g += '<rect x="' + (x - w / 2) + '" y="' + (y - h / 2) + '" width="' + w + '" height="' + h + '" rx="5" fill="' + c + '"/>';
    g += '<rect x="' + (x - 1.5) + '" y="' + (y - h / 2 + 4) + '" width="3" height="' + (h - 8) + '" fill="#fffdf6" opacity=".55"/>';
    g += '<rect x="' + (x - w / 2 - 1) + '" y="' + (y - 2) + '" width="' + (w + 2) + '" height="4" rx="2" fill="' + c + '"/>';
    return g + '</g>';
  }
  function tileSVG(t) {
    if (SVGC[t]) return SVGC[t];
    var n = t % 9 + 1, h = '', i;
    if (t < 18) { // 筒
      var P = {
        1: [[50, 68, 34, 'big']], 2: [[50, 38, 17, CG], [50, 98, 17, CB]], 3: [[24, 28, 15, CB], [50, 68, 15, CR], [76, 108, 15, CG]],
        4: [[28, 38, 16, CB], [72, 38, 16, CG], [28, 98, 16, CG], [72, 98, 16, CB]], 5: [[26, 30, 14, CB], [74, 30, 14, CG], [50, 68, 14, CR], [26, 106, 14, CG], [74, 106, 14, CB]],
        6: [[30, 26, 13, CG], [70, 26, 13, CG], [30, 74, 13, CR], [70, 74, 13, CR], [30, 108, 13, CR], [70, 108, 13, CR]],
        7: [[22, 18, 11, CG], [50, 32, 11, CG], [78, 46, 11, CG], [30, 82, 12, CR], [70, 82, 12, CR], [30, 112, 12, CR], [70, 112, 12, CR]],
        8: [[30, 20, 12, CB], [70, 20, 12, CB], [30, 52, 12, CB], [70, 52, 12, CB], [30, 84, 12, CB], [70, 84, 12, CB], [30, 116, 12, CB], [70, 116, 12, CB]],
        9: [[22, 24, 12, CB], [50, 24, 12, CB], [78, 24, 12, CB], [22, 68, 12, CR], [50, 68, 12, CR], [78, 68, 12, CR], [22, 112, 12, CG], [50, 112, 12, CG], [78, 112, 12, CG]]
      }[n];
      P.forEach(function (d) {
        if (d[3] !== 'big') d = [d[0], d[1], Math.min(d[2] * 1.18, n === 2 ? 21 : n >= 7 ? 13.5 : n >= 5 ? 15.5 : 18), d[3]];
        if (d[3] === 'big') { h += '<circle cx="50" cy="68" r="38" fill="' + CG + '"/><circle cx="50" cy="68" r="31" fill="#fffdf6"/><circle cx="50" cy="68" r="25" fill="' + CB + '"/><circle cx="50" cy="68" r="17" fill="#fffdf6"/><circle cx="50" cy="68" r="11" fill="' + CR + '"/>'; for (i = 0; i < 8; i++) { var a = i * Math.PI / 4; h += '<circle cx="' + (50 + 28 * Math.cos(a)).toFixed(1) + '" cy="' + (68 + 28 * Math.sin(a)).toFixed(1) + '" r="2.6" fill="#fffdf6"/>'; } }
        else h += dot(d[0], d[1], d[2], d[3]);
      });
    } else { // 條
      if (n === 1) { // 一條：小鳥
        h += '<path d="M30 112 Q20 70 44 54 Q40 30 58 26 Q74 24 74 40 L84 42 L74 48 Q72 62 62 70 Q76 92 70 116 Z" fill="' + CG + '"/>';
        h += '<path d="M30 112 Q26 124 18 128 M38 114 Q38 126 34 132 M46 114 Q50 126 50 132" stroke="' + CB + '" stroke-width="4" fill="none" stroke-linecap="round"/>';
        h += '<circle cx="62" cy="36" r="4" fill="#fffdf6"/><circle cx="62" cy="36" r="2" fill="' + CK + '"/><path d="M44 54 Q54 74 50 96" stroke="' + CR + '" stroke-width="5" fill="none" stroke-linecap="round"/>';
      } else {
        var L = 44, S = {
          2: [[50, 36, CG], [50, 100, CB]], 3: [[50, 36, CG], [28, 100, CB], [72, 100, CB]], 4: [[28, 36, CG], [72, 36, CB], [28, 100, CB], [72, 100, CG]],
          5: [[22, 36, CG], [78, 36, CB], [50, 68, CR], [22, 100, CB], [78, 100, CG]], 6: [[20, 36, CG], [50, 36, CG], [80, 36, CG], [20, 100, CB], [50, 100, CB], [80, 100, CB]],
          7: [[50, 22, CR, 30], [20, 68, CG, 34], [50, 68, CG, 34], [80, 68, CG, 34], [20, 112, CB, 34], [50, 112, CB, 34], [80, 112, CB, 34]],
          8: [[18, 36, CG, 0, 18], [40, 36, CG, 0, -18], [60, 36, CG, 0, 18], [82, 36, CG, 0, -18], [18, 100, CB, 0, -18], [40, 100, CB, 0, 18], [60, 100, CB, 0, -18], [82, 100, CB, 0, 18]],
          9: [[20, 24, CG, 34], [50, 24, CR, 34], [80, 24, CB, 34], [20, 68, CG, 34], [50, 68, CR, 34], [80, 68, CB, 34], [20, 112, CG, 34], [50, 112, CR, 34], [80, 112, CB, 34]]
        }[n];
        S.forEach(function (d) { h += stick(d[0], d[1], d[3] || L, d[2], d[4] || 0); });
      }
    }
    return (SVGC[t] = '<svg viewBox="0 0 100 136" preserveAspectRatio="xMidYMid meet">' + h + '</svg>');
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
    else if (a === 'rmMeld') { S.melds[s].splice(i, 1); fixEdit('m', s); changed(); }
    else if (a === 'addMeld') openPicker(SEATS[s] + '的吃碰槓（吃選最小那張）', function (t, ty) {
      if (ty === 'chi' && (t >= 27 || MJ.numOf(t) > 7)) { alert('吃要選順子最小的那張（1～7）'); return; }
      S.melds[s].push({ type: ty, tile: t });
      if (s === 0) removeFromHand(ty, t);
      fixEdit('m', s); changed();
    }, { meld: true });
    else if (a === 'rmDisc') { S.discards[s].splice(i, 1); fixEdit('d', s); changed(); }
    else if (a === 'addDisc') openPicker(SEATS[s] + '打出的牌（可連續點）', function (t) { S.discards[s].push(t); fixEdit('d', s); changed(); }, {});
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
    $('#autoAnalyze').checked && scheduleAnalyze(true);
  }
  // manual：你自己改了牌（或按了重算）：這手的建議可以換；畫面自動讀到的小修正不換
  function scheduleAnalyze(manual) { if (manual) LOCK.key = ''; clearTimeout(autoTimer); autoTimer = setTimeout(analyze, 250); }

  // ---------- 分析：用多個背景執行緒（iPad Pro M2 有 8 核心）平行模擬 ----------
  var pool = [], jobId = 0, busy = false, jobKind = '';
  // 預設用全部核心：iPad Pro M2 是 8 核心（Safari 回報的數字可能比較小，至少用 8 個）；想省電可以改 4 或 2
  function allCores() { return Math.max(1, Math.min(16, Math.max(navigator.hardwareConcurrency || 8, 8))); }
  function coreCount() {
    var want = +$('#cores').value || 0;
    return want ? Math.min(want, allCores()) : allCores();
  }
  if ($('#cores') && $('#cores').options[0]) $('#cores').options[0].text = '全部（' + allCores() + '）';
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
  // 這一局是不是已經棄胡（棄了就打安全牌到底，聽牌而且打的牌夠安全才回頭）
  // 做大的門檻（主畫面可以調，存在這台機器）：比最快的最多慢 steps 步、期望值高 gain% 以上才改打做大的那張；吃碰也一樣
  var BIGCFG = { gain: 30, steps: 1 };
  // 規則：廣東（gd）或跑馬仔（pmz）；主畫面切換，記在這台機器
  var RULE = 'gd';
  try { if (localStorage.getItem('mjhelper.rule') === 'pmz') RULE = 'pmz'; } catch (e) { }
  function pmzOn() { return RULE === 'pmz'; }
  try { var bcS = JSON.parse(localStorage.getItem('mjhelper.big') || 'null'); if (bcS) { if (bcS.gain >= 0) BIGCFG.gain = +bcS.gain; if (bcS.steps >= 1 && bcS.steps <= 2) BIGCFG.steps = +bcS.steps; } } catch (e) { }
  var FOLD = false, FOLDCTX = null; // FOLDCTX：棄胡那時的剩餘張數（之後剩餘張數反而變多＝已經是新的一局，棄胡自動取消）
  // 開局約 70 張，每摸一張就少一張：照桌上已經打出、吃碰、補花的張數，剩餘張數至少還有這麼多（讀錯或還是上一局的數字時，不要因此以為快摸完了）
  function wallFloor(st) {
    var n = 0;
    for (var s = 0; s < 4; s++) n += Math.max(DISCN[s] || 0, st.discards[s].length) + st.melds[s].length + (st.flowers[s] || 0);
    return 60 - n;
  }
  function aiState() {
    if (FOLD && FOLDCTX && S.wallLeft > FOLDCTX.wall + 6) { FOLD = false; FOLDCTX = null; addLog('看起來是新的一局：取消棄胡'); }
    var st = JSON.parse(JSON.stringify(S)); st.folded = FOLD; st.discN = DISCN.slice(); st.timeline = TL.slice(-60); st.bigGain = BIGCFG.gain; st.bigSteps = BIGCFG.steps; st.rule = RULE;
    if (st.wallLeft != null) st.wallLeft = Math.max(st.wallLeft, wallFloor(st));
    return st;
  }
  var CB = { n: null, disc: 0, ban: [] }; // 剛吃碰時：副露數、那時你打過幾張、不能打的牌
  function banAfterClaim(nm) {
    if (!nm || (nm.type !== 'chi' && nm.type !== 'pon') || nm.tile == null) return [];
    var tiles = AI.meldTiles(nm), t = null;
    if (LASTQ && Date.now() - LASTQ.at < 30000 && tiles.indexOf(LASTQ.t) >= 0) t = LASTQ.t; // 遊戲問你要不要吃碰的那張
    else if (LASTD && Date.now() - LASTD.at < 20000 && tiles.indexOf(LASTD.t) >= 0) t = LASTD.t; // 剛剛別人打的那張
    else if (nm.type === 'pon') t = nm.tile;
    if (t != null) return AI.claimBan(nm, t);
    // 不知道吃的是哪張：三種可能都排除（寧可少一個選擇，也不要建議遊戲不讓打的牌）
    var all = [];
    tiles.forEach(function (x) { AI.claimBan(nm, x).forEach(function (b) { if (all.indexOf(b) < 0) all.push(b); }); });
    return all;
  }
  function analyze() {
    var all = S.hand.length + (S.drawn != null ? 1 : 0) + 3 * S.melds[0].length;
    if (all === 13 && S.drawn == null) { if (CB.n === S.melds[0].length) CB.ban = []; analyzeClaims(); return; } // 吃碰完已經打掉一張了：限制解除
    if (all !== 14) {
      jobId++; // 還在算的舊結果作廢
      $('#advice').innerHTML = '<p class="muted">輪到你打牌時（手牌＋摸牌＋副露 = 14 張）會建議打哪張；等別人打牌時（13 張）會先算好吃碰。現在是 ' + all + ' 張。</p>';
      ADV.mode = 'none'; ADV.msg = all ? '手牌讀到 ' + all + ' 張（要 13 或 14 張），等畫面穩定…' : '等手牌出現…'; renderSimpleAdvice(); return;
    }
    var st = aiState();
    // 剛吃碰完、還沒打牌：遊戲不讓打剛吃／碰的那種牌（吃的話還有另一頭）
    if (CB.n !== st.melds[0].length) CB = { n: st.melds[0].length, disc: DISCN[0], ban: CB.n != null && st.melds[0].length === CB.n + 1 ? banAfterClaim(st.melds[0][st.melds[0].length - 1]) : [] };
    if (CB.ban.length && DISCN[0] === CB.disc) st.ban = CB.ban.slice();
    var id = ++jobId, t0 = performance.now();
    var cands = AI.candidates(st).sort(function (a, b) { return b.cost - a.cost; });
    // 同一手牌重算：舊的建議先留著（不要閃一下「算一下…」），算好再換（鎖住的那張不會變）
    var same = ADV.mode === 'discard' && ADV.r && ADV.st && handKeyOf(ADV.st) === handKeyOf(st);
    ADV.mode = 'discard'; if (!same) { ADV.r = null; ADV.pre = null; } ADV.st = st;
    // 剛吃碰完：先拿「等別人打牌時」算好的「叫了之後打哪張」頂著，馬上就有建議，算完再換成新的
    var cc = ADV.claim;
    if (cc && cc.rows && st.melds[0].length === cc.st.melds[0].length + 1) {
      var nm = st.melds[0][st.melds[0].length - 1];
      cc.rows.forEach(function (r) { r.opts.forEach(function (o) { if (o.discard != null && o.meld && o.meld.tile === nm.tile && (o.meld.type === nm.type || (o.meld.type !== 'chi' && nm.type !== 'chi'))) ADV.pre = { t: o.discard }; }); });
      // 吃碰時說的「然後打○○」：吃碰完照樣建議那張（還在手上、遊戲也讓打的話），不要前後說得不一樣
      if (ADV.pre && (st.ban || []).indexOf(ADV.pre.t) >= 0) ADV.pre = null;
      if (ADV.pre && handKeyOf(st) !== LOCK.key) LOCK = { key: handKeyOf(st), tile: ADV.pre.t, top: null, soft: false, claim: true };
    }
    renderSimpleAdvice();
    var ws = getPool(coreCount());
    if (!ws.length) { $('#advice').innerHTML = '<p class="muted">計算中…</p>'; setTimeout(function () { showAdvice(NEWAI.discard(AI.advise(st, { sims: st.sims }), st, TL), 1, performance.now() - t0); }, 10); return; }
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
        if (++done === jobs.length) { busy = false; AI.finish(merged.rows, st); merged.kong = AI.kongAdvice(st, merged.rows); NEWAI.discard(merged, st, TL); showAdvice(merged, jobs.length, performance.now() - t0); }
      };
      w.postMessage({ id: id, st: st, only: b.tiles });
    });
  }
  $('#btnAnalyze').onclick = function () { LOCK.key = ''; analyze(); };

  // ---------- 等別人打牌時：先把「每張牌被打出來時要不要糊／槓／碰／吃」算好 ----------
  function claimKeys(st) {
    var nd = st.discards.reduce(function (a, d) { return a + d.length; }, 0);
    var hk = JSON.stringify([st.hand.slice().sort(function (a, b) { return a - b; }), st.melds[0], st.seatWind, st.roundWind, st.dealer, st.streak, st.flowers[0], st.riskWeight, st.sims, st.bigGain, st.bigSteps, st.rule]);
    return { hand: hk, full: hk + '|' + Math.floor(nd / 6) + '|' + JSON.stringify(st.melds.slice(1).map(function (m) { return m.length; })) + JSON.stringify(st.tenpai) };
  }
  function analyzeClaims() {
    var st = aiState(), keys = claimKeys(st);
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
    if (NEWAI.active(c.st)) NEWAI.claims(c.rows, c.st, TL); else if (old) stickClaims(old, c.rows);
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
    var h = '<p><b>等別人打牌：每張牌被打出來時要不要叫</b>（' + (c.ms ? (c.ms / 1000).toFixed(1) + ' 秒' : '') + '）</p><table class="adv"><tr><th>牌</th><th>上家打</th><th>下家／對家打</th><th>不叫</th><th>叫了最好的打法</th></tr>';
    c.rows.forEach(function (r) {
      var cell = function (d) { return (d.action === 'pass' ? '過' : ACT[d.action] + (d.best && d.best.discard != null ? ' → 打 ' + MJ.tname(d.best.discard) : '')) + (d.close ? ' ≈' : ''); };
      var pk = r.pmzRon ? [3, 1, 2].map(function (s) { return AI.pmzRonChoice(r, s, false).skip ? 1 : 0; }) : null;
      var ron = r.ron ? (r.ron.pmz ? (pk && pk[0] && pk[1] && pk[2] ? '<b>不胡</b>，等自摸' : pk && (pk[0] || pk[1] || pk[2]) ? '<b>胡</b>（有些家打的不胡，等自摸）' : '<b>胡</b>（1 底）') : r.ron.ok ? '<b>胡</b> ' + r.ron.fan + ' 番' : '胡不了（' + r.ron.fan + ' 番不夠 3 番）') : '';
      h += '<tr><td>' + tileHTML(r.tile, 'smt') + '</td><td>' + (ron || cell(r.up)) + '</td><td>' + (ron || cell(r.other)) + '</td><td>' + (r.pass ? r.pass.vs + ' 向聽・進張 ' + Math.round(r.pass.uke) : '—') + '</td><td>' +
        (r.up.best && r.up.best.vs != null ? ACT[r.up.best.kind] + '：' + r.up.best.vs + ' 向聽・進張 ' + Math.round(r.up.best.uke) : '—') + '</td></tr>';
    });
    $('#advice').innerHTML = h + '</table><p class="muted">' + (pmzOn() ? '跑馬仔：沒有番數，湊成 4 組＋1 對就能胡。碰了有效向聽變少才碰；大明槓誰打的都能槓（上家打的也可以），放槓的人付 1.5 底，槓了最多慢一步、少掉的胡牌機會補得回來就槓。別人放槍時，等自摸的期望值明顯比較高才不胡。'
      : '最快過三番：叫了之後（再打最好的一張）有效向聽變少才叫；槓不會變慢就槓。向聽、進張都是「離能胡三番以上的聽牌」算的。') + '</p>';
  }

  function pct(x) { return (x * 100).toFixed(x < 0.1 ? 1 : 0) + '%'; }
  // 同一手牌（輪到你、手上的牌沒變）：建議鎖住。這段時間畫面只會讀到小修正（牌河、剩餘張數），重算出來的差異不值得讓你換牌。
  // 只有你自己改了牌、按了重算，或手上的牌真的變了，才換。剛吃碰完先拿「叫的時候說的然後打哪張」（soft：一樣快才留著）
  var LOCK = { key: '', tile: null, top: null, soft: false };
  function handKeyOf(st) { return JSON.stringify([st.hand.slice().sort(function (a, b) { return a - b; }), st.drawn, st.melds[0]]); }
  var TOPF = ['why', 'foldReason', 'riskOf', 'fastTile', 'fastDRisk', 'fanTie', 'qNote', 'fastVs', 'fastP', 'fastFan', 'gain'];
  function stickTop(r) {
    var key = ADV.st ? handKeyOf(ADV.st) : '', rows = r.rows;
    // 剛進入棄胡、回頭進攻、或棄胡被取消（新的一局）時，照這次算的，不沿用上一次
    var flip = rows[0] && LOCK.top && ((LOCK.top.why === 'fold') !== (rows[0].why === 'fold'));
    if (key === LOCK.key && LOCK.tile != null && rows[0] && rows[0].tile !== LOCK.tile && !flip) {
      var i = rows.findIndex(function (x) { return x.tile === LOCK.tile; });
      // 吃碰時說的那張：除非這次是因為危險要改打安全牌（棄胡、防守、這張太危險），不然照吃碰時說的
      if (i > 0 && (!LOCK.soft || rows[i].vs <= rows[0].vs) && !(LOCK.claim && /^(fold|safe|risky)$/.test(rows[0].why || ''))) {
        var prev = rows.splice(i, 1)[0], src = LOCK.top || rows[0];
        TOPF.forEach(function (f) { prev[f] = src[f]; }); // 說明文字也照上一次的
        if (!LOCK.top) prev.why = rows[0].why;
        prev.close = false; rows.unshift(prev);
      }
    }
    var t = rows[0], snap = null;
    if (t) { snap = {}; TOPF.forEach(function (f) { snap[f] = t[f]; }); }
    LOCK = { key: key, tile: t ? t.tile : null, top: snap, soft: false };
  }
  function threatSeat(d) { var s = 1; for (var q = 2; q <= 3; q++) if ((d.opp[q].threat || d.opp[q].tenpai) > (d.opp[s].threat || d.opp[s].tenpai)) s = q; return s; }
  function whyText(r) { // 這次為什麼這樣打（最快過三番）
    if (r.rule === 'pmz') return pmzWhy(r);
    var top = r.rows[0], u = Math.round(top.uke), f = Math.round(top.fan * 10) / 10;
    var sh = top.vs === 0 ? (top.waits && top.waits.length ? '打了就聽牌：' + waitText(top.waits) : '打了就聽牌，能胡三番以上的有 ' + u + ' 張')
      : top.vs === 1 && top.win != null ? '打了 1 向聽，有效進張 ' + u + ' 張，聽牌後平均能胡 ' + Math.round(top.win) + ' 張'
      : '打了 ' + top.vs + ' 向聽，有效進張 ' + u + ' 張';
    var s = threatSeat(r.danger), o = r.danger.opp[s];
    var bv = Math.min.apply(null, r.rows.map(function (x) { return x.vs; }));
    var who = o.fan >= 12 && o.tenpai < 0.6 ? SEATS[s] + '可能在做大牌（約 ' + o.fan + ' 番、聽牌約 ' + pct(o.tenpai) + '）' : SEATS[s] + '很可能聽牌了（約 ' + pct(o.tenpai) + (o.fan >= 12 ? '、約 ' + o.fan + ' 番' : '') + '）';
    if (top.why === 'fold') {
      var rs = top.foldReason === 'kept' ? '這局已經棄胡' : top.foldReason === 'late' ? '還差 ' + bv + ' 向聽、只剩 ' + S.wallLeft + ' 張，來不及了' : who + '，你還差 ' + bv + ' 向聽';
      return '棄胡：' + rs + '，打安全牌到這局結束（放槍約 ' + pct(top.pDeal) + '）';
    }
    if (top.why === 'back') return '回頭進攻：聽牌了，而且這張夠安全（放槍約 ' + pct(top.pDeal) + '）・' + sh;
    if (top.why === 'risky') return '這張比較危險就不打：最快的打法要打 ' + MJ.tname(top.fastTile) + '（放槍約 ' + pct(top.riskOf) + '），改打安全一點的（約 ' + pct(top.pDeal) + '）・' + sh;
    if (top.why === 'safe') return '防守：' + who + '，先打安全的・' + sh;
    if (top.why === 'nn' && top.nq != null) return '新 AI：期望 ' + (top.nq >= 0 ? '+' : '') + top.nq.toFixed(1) + ' 分' + (top.gain >= 0.1 ? '，比第二名高 ' + top.gain.toFixed(1) : '，和第二名差不多') + '・' + sh;
    if (top.why === 'big' && top.plan) return bigText(top);
    var tg = top.vs === 0 ? '胡了約 ' + f + ' 番' : top.dir === '一向聽' || top.dir === '換聽湊番' ? (top.win != null ? '約 ' : '聽牌後約 ') + f + ' 番' : '目標 ' + top.dir + '（約 ' + f + ' 番）';
    return '最快過三番：' + sh + '・' + tg + (top.fanTie ? '・一樣快，選番數高的' : '') + (top.qNote ? '・進張不是最多，但聽牌後比較好胡或番比較大' : '');
  }
  // 跑馬仔：最快胡牌；一樣快的挑比較安全的；聽牌時寫自摸平均拿幾底
  function pmzWhy(r) {
    var top = r.rows[0], u = Math.round(top.uke);
    var sh = top.vs === 0 ? '打了就聽牌：' + waitText(top.waits, true) : top.vs === 1 && top.win != null ? '打了 1 向聽，有效進張 ' + u + ' 張，聽牌後平均能胡 ' + Math.round(top.win) + ' 張' : '打了 ' + top.vs + ' 向聽，有效進張 ' + u + ' 張';
    var v = AI.pmzValues(ADV.st || aiState(), AI.gameParams(ADV.st || aiState(), r.danger));
    var tail = top.vs === 0 ? '・自摸平均約 ' + v.Vt.toFixed(1) + ' 底（3 底＋平均中 ' + v.hits.toFixed(1) + ' 馬，已扣 15%），胡別人的 0.85 底' : '';
    if (top.why === 'pmzsafe') return '一樣快，挑比較安全的：最快的也可以打 ' + MJ.tname(top.fastTile) + '（放槍約 ' + pct(top.riskOf) + '），這張約 ' + pct(top.pDeal) + '・' + sh + tail;
    return '最快胡牌：' + sh + tail;
  }
  // 做大：比最快的慢一步（或一樣快）但期望值高很多
  function bigText(top) {
    var pl = top.plan, st = pl.s === 0 ? '聽牌' : pl.s + ' 向聽';
    var what = pl.fast ? (pl.s === 0 ? '聽牌' : '打了 ' + st) : pl.name.replace(/([萬筒索])$/, '（$1）') + ' ' + st;
    return '做大：' + what + '（約 ' + Math.round(pl.fan) + ' 番）・' + (pl.s > top.fastVs ? '比最快的慢一步' : '跟最快的一樣快') + '，' + (top.gain ? '期望值高 ' + Math.round((top.gain - 1) * 100) + '%' : '期望值比較高') + '・最快是打 ' + MJ.tname(top.fastTile) + '（胡率 ' + pct(top.fastP) + '、約 ' + Math.round(top.fastFan || 0) + ' 番）';
  }
  function showAdvice(r, cores, ms) {
    if (r.error) { $('#advice').innerHTML = '<p class="warn">' + r.error + '</p>'; ADV.mode = 'none'; ADV.msg = r.error; renderSimpleAdvice(); return; }
    var h = '';
    if (r.tsumo) {
      if (r.tsumo.ok && r.tsumo.pmz) h += '<div class="big good">可以自摸！三家各付 1 底，再抽馬（平均中 ' + r.tsumo.hits.toFixed(1) + ' 馬，每中 1 馬再拿 3 底），扣 15% 後約 ' + r.tsumo.pay.toFixed(1) + ' 底</div>';
      else if (r.tsumo.ok) h += '<div class="big good">可以自摸！' + r.tsumo.fan + ' 番（不含花），每家約付 ' + Math.round(r.tsumo.pay / 3) + '　' + r.tsumo.detail.list.map(function (x) { return x[0] + (x[2] > 1 ? '×' + x[2] : ''); }).join('、') + '</div>';
      else h += '<div class="big warn">牌已成形但只有 ' + r.tsumo.fan + ' 番，未到 3 番起糊</div>';
    }
    var freshWhy = r.rows[0] ? r.rows[0].why : null; // 這次重算出來的（鎖住的舊建議不算）：決定要不要進入／取消棄胡
    stickTop(r);
    var top = r.rows[0];
    if (r.kong) h += '<div class="' + (r.kong.action === 'none' ? 'muted' : 'big') + '">' + (r.kong.action === 'none' ? kongNo(r.kong) : KNAME[r.kong.action] + ' ' + MJ.tname(r.kong.tile) + '！' + kongWhy(r.kong)) + '</div>';
    h += '<div class="big">' + (r.kong && r.kong.action !== 'none' ? '不槓的話打：' : '建議打：') + tileHTML(top.tile, 'hl') + '<span class="sub">' + whyText(r) + '</span></div>';
    var pz = r.rule === 'pmz'; // 跑馬仔沒有番數：不顯示目標牌型、番數
    h += '<table class="adv"><tr><th>打</th><th>有效向聽</th><th>有效進張</th><th>聽牌後能胡</th>' + (pz ? '' : '<th>目標</th><th>約幾番</th>') + '<th>胡牌機率（估）</th><th>放槍率</th><th>期望值</th></tr>';
    r.rows.forEach(function (x, i) {
      h += '<tr class="' + (i === 0 ? 'best' : '') + '"><td>' + tileHTML(x.tile, 'smt') + '</td><td>' + x.vs + (x.stdShanten !== x.vs ? ' <span class="mini">（一般 ' + x.stdShanten + '）</span>' : '') + '</td><td title="' + x.ukeTiles.map(MJ.tname).join(' ') + '">' + (Math.round(x.uke * 10) / 10) + '</td><td>' + (x.vs === 0 ? Math.round(x.uke) + ' 張' : x.win != null ? '平均 ' + Math.round(x.win * 10) / 10 + ' 張' : '—') + '</td>' + (pz ? '' : '<td>' + (x.dir || '—') + '</td><td>' + (x.fan ? Math.round(x.fan * 10) / 10 : '—') + '</td>') + '<td>' + pct(x.pWin) + '</td><td class="' + (x.pDeal > 0.08 ? 'warn' : '') + '">' + pct(x.pDeal) + '</td><td title="' + (x.plan ? x.plan.name + '・' + x.plan.s + ' 向聽・約 ' + Math.round(x.plan.fan) + ' 番・胡率 ' + pct(x.plan.p) : '') + '">' + (x.evNet != null ? x.evNet.toFixed(1) : '—') + '</td></tr>';
    });
    h += '</table><div class="opp">';
    for (var s = 1; s <= 3; s++) {
      var o = r.danger.opp[s];
      h += '<span>' + SEATS[s] + '：聽牌機率 ' + pct(o.tenpai) + (r.rule === 'pmz' ? '' : '・估 ' + o.fan + ' 番') + (o.pattern ? '・多半是' + o.pattern : o.tendency.focus != null ? '・疑似做' + ['萬', '筒', '索'][o.tendency.focus] + '子' : '') + '</span>';
    }
    if (r.rule === 'pmz') h += '</div><p class="muted">打法（跑馬仔）：最快胡牌。先比有效向聽，再比期望值＝胡率×胡了平均拿幾底（自摸 3 底＋馬、胡別人 1 底，扣 15%）−這張放槍要賠的 1 底，所以一樣快的會挑比較安全的。不棄胡。碰了變快才碰。槓有底注拿：大明槓（誰打的都能槓，上家打的也可以；放槓的人付 1.5 底）槓了最多慢一步、少掉的胡牌機會補得回來就槓；暗槓、加槓不會變慢就槓。別人放槍時，等自摸的期望值明顯比較高（聽的張數多、還很早）就建議不胡。' + (cores ? '（' + cores + ' 核心，' + (ms / 1000).toFixed(1) + ' 秒）' : '') + '標 ≈ 的跟建議那張差不多。</p>'; else
    h += '</div><p class="muted">打法：最快過三番，大很多時做大。每張牌打掉後，算「離一副能胡三番以上的聽牌還差幾步」（有效向聽）和「摸到哪些牌會變快」（有效進張）。一向聽、聽牌時每種摸牌、打牌、胡牌都實際算番，不到三番的不算；更遠的時候看三番以上、跟吃碰合得來的牌型（門清、斷么、平和、風刻、碰碰和、混一色…）哪個最快。先比有效向聽，再比有效進張，一樣快才選番數高的。期望值＝胡率×胡牌收分−這張的放槍損失（分）；有一張比最快的慢最多 ' + BIGCFG.steps + ' 步、期望值卻高 ' + BIGCFG.gain + '% 以上，就改打那張做大（主畫面「做大門檻」可以調）。只有很危險時（有人聽牌機率 60% 以上、你還差兩步以上）才改打最安全的。吃碰也一樣：叫了變快才叫，但不叫（留著做大）的期望值高 ' + BIGCFG.gain + '% 以上就不叫。' + (cores ? '（' + cores + ' 核心，' + (ms / 1000).toFixed(1) + ' 秒）' : '') + '標 ≈ 的跟建議那張差不多快。</p>';
    $('#advice').innerHTML = h;
    if (r.rows && r.rows[0] && ADV.st && handKeyOf(ADV.st) === handKeyOf(S)) {
      if (freshWhy === 'fold' && !FOLD) { FOLD = true; FOLDCTX = { wall: S.wallLeft }; addLog('棄胡：之後打安全牌到這局結束'); }
      else if (freshWhy === 'back' && FOLD) { FOLD = false; FOLDCTX = null; addLog('聽牌了、打的牌也夠安全：回頭進攻'); }
    }
    ADV.mode = 'discard'; ADV.r = r; renderSimpleAdvice();
  }

  // ---------- 簡單模式的建議：大字大牌，一眼看得到 ----------
  // LASTQ：最近一次遊戲問你要不要吃碰時，被打出來的那張、那時你的手牌和副露數（用來推出你吃碰成的那組）
  // AUTOM：這局你吃碰成的各組（照被叫的那張＋手上少掉的牌推出來；比副露讀牌準，萬字副露常常讀錯）
  var LASTQ = null, AUTOM = [];
  var CLAIMQ = null, LASTD = null, SELFQ = null, MISLOG = {}; // CLAIMQ：遊戲正在問要不要吃碰（手牌變暗，亮著的是要用到的牌）；LASTD：剛剛誰打了什麼
  function seatDecision(r, s) { return allowedDecision(r, s === 3 ? r.up : r.other); }
  // 遊戲正在問這張：只建議遊戲有亮的按鈕（例如沒亮「槓」就不說槓）
  function allowedDecision(r, d) {
    var q = gameAsking(r.tile);
    if (!q || !d || d.action === 'pass' || d.action === 'ron') return d;
    var ok = { chi: q.opts.chi, pon: q.opts.pon, kong: q.opts.kong };
    if (!ok.chi && !ok.pon && !ok.kong) return d; // 按鈕都沒讀到：不知道，照算的
    if (pmzOn() && ok.chi) return d; // 跑馬仔沒有「上」：讀到「上」亮著，一定是按鈕讀錯（位置或顏色跟廣東桌不一樣），照算的
    if (ok[d.action]) return d;
    return AI.claimChoice(r, r.opts.filter(function (x) { return ok[x.kind]; })); // 只在亮著的按鈕裡，照同一套規則再選一次
  }
  // 能不能胡：遊戲有跳出按鈕時聽遊戲的（遊戲算番一定對）；沒有時才用小助手自己算的
  function gameAsking(t) { return CLAIMQ && CLAIMQ.t === t && Date.now() - CLAIMQ.at < 15000 ? CLAIMQ : null; }
  // 'yes' 可以胡；'check' 遊戲好像亮了糊，但讀到的手牌湊不成胡（多半是有一邊讀錯）；'no'
  function ronState(r) { var q = gameAsking(r.tile); if (q) return q.opts.win ? (r.ron ? 'yes' : 'check') : 'no'; return r.ron && r.ron.ok ? 'yes' : 'no'; }
  function ronOK(r) { return ronState(r) === 'yes'; }
  function tsumoOK(r) { if (stream && lastRec && lastRec.ok) return !!(SELFQ && SELFQ.win); return !!(r.tsumo && r.tsumo.ok); }
  // 小助手算的跟遊戲不一樣：寫進牌局紀錄（附手牌、番種），方便回頭查是哪個番算錯
  function handDesc() {
    return '手牌 ' + S.hand.slice().sort(function (a, b) { return a - b; }).map(MJ.tname).join('') + (S.drawn != null ? '＋摸 ' + MJ.tname(S.drawn) : '') +
      (S.melds[0].length ? '、吃碰 ' + S.melds[0].map(function (x) { return AI.meldTiles(x).map(MJ.tname).join(''); }).join(' ') : '') +
      '、門風 ' + WINDS[S.seatWind] + '、圈風 ' + WINDS[S.roundWind] + '、莊家 ' + SEATS[S.dealer] + '、花 ' + (S.flowers[0] || 0);
  }
  function fanDesc(list) { return list ? list.map(function (x) { return x[0] + ' ' + x[1] + (x[2] > 1 ? '×' + x[2] : ''); }).join('、') : ''; }
  function checkRonMismatch(r) {
    var q = gameAsking(r.tile); if (!q) return;
    var key = 'r' + q.at + '|' + r.tile; if (MISLOG[key]) return;
    var ours = !!(r.ron && r.ron.ok), game = !!q.opts.win;
    if (ours === game) return;
    MISLOG[key] = 1;
    addLog('⚠ ' + (pmzOn() ? '能不能胡' : '番數') + '跟遊戲對不上：' + SEATS[q.s] + '打 ' + MJ.tname(r.tile) + '，遊戲' + (game ? '可以胡' : '不給胡') + '；小助手算' + (r.ron ? (r.ron.pmz ? '可以胡' : ' ' + r.ron.fan + ' 番（' + fanDesc(r.ron.list) + '）') : '這張胡不了') + '。' + handDesc());
  }
  function checkTsumoMismatch(r) {
    if (!(stream && lastRec && lastRec.ok) || !SELFQ) return;
    var key = 't' + SELFQ.at; if (MISLOG[key]) return;
    var ours = !!(r.tsumo && r.tsumo.ok), game = !!SELFQ.win;
    if (ours === game || (!game && !r.tsumo)) return; // 遊戲只問槓、我們也沒胡：正常
    MISLOG[key] = 1;
    addLog('⚠ ' + (pmzOn() ? '能不能胡' : '番數') + '跟遊戲對不上：自摸 ' + MJ.tname(S.drawn) + '，遊戲' + (game ? '可以胡' : '不給胡') + '；小助手算' + (r.tsumo ? (r.tsumo.pmz ? '可以胡' : ' ' + r.tsumo.fan + ' 番（' + fanDesc(r.tsumo.detail && r.tsumo.detail.list) + '）') : '手牌沒有胡') + '。' + handDesc());
  }
  var CLAIMLOCK = { key: null, d: null };
  // 跑馬仔搶槓：打這張的人本來碰了這張（他在加槓）
  function isRob(t, seat) { return seat >= 1 && seat <= 3 && (S.melds[seat] || []).some(function (x) { return x.type === 'pon' && x.tile === t; }); }
  // 遊戲問要不要吃碰胡時，小助手怎麼說：每次問只記一次（附讀到的按鈕、手牌），之後回頭查為什麼這樣建議
  var CLOG = '', ALOG = '';
  function claimLog(r, seat, text) {
    var q = gameAsking(r.tile); if (!q) return;
    var key = q.at + '|' + r.tile; if (CLOG === key) return; CLOG = key;
    var lit = [['chi', '上'], ['pon', '碰'], ['kong', '槓'], ['win', '糊']].filter(function (x) { return q.opts[x[0]]; }).map(function (x) { return x[1]; }).join('、') || '沒讀到';
    addLog('遊戲問：' + (seat == null || seat < 0 ? '別人' : SEATS[seat]) + '打 ' + MJ.tname(r.tile) + '（遊戲亮著：' + lit + '）→ 小助手：' + text + '。' + handDesc());
  }
  var BTN = { chi: '上', pon: '碰', kong: '槓' };
  function nnPass(d) { return d.gain != null ? '新 AI：叫了反而少約 ' + Math.max(0, -d.gain).toFixed(1) + ' 分' : '新 AI：不叫比較好'; }
  function bannerFor(r, seat) { // seat：誰打的（不知道時給 null）
    var t = tileHTML(r.tile, 'big');
    var who = seat == null || seat < 0 ? '別人打' : SEATS[seat] + '打';
    checkRonMismatch(r);
    if (ronOK(r) && r.pmzRon) { // 跑馬仔：胡 or 等自摸
      var pc = AI.pmzRonChoice(r, seat, isRob(r.tile, seat));
      claimLog(r, seat, pc.skip ? '不胡，等自摸（等自摸約 ' + pc.skipV.toFixed(1) + ' 底、胡這張 ' + pc.ronV.toFixed(2) + ' 底）' : '胡');
      if (pc.skip) return '<div class="banner no">' + who + ' ' + t + '<span class="bw">不胡，等自摸</span><span class="bs">還聽 ' + pc.W + ' 張：等自摸平均約 ' + pc.skipV.toFixed(1) + ' 底，胡這張只拿 ' + pc.ronV.toFixed(2) + ' 底（不胡要等你下次摸牌後才能再胡）</span></div>';
      return '<div class="banner ron">' + who + ' ' + t + '<span class="bw">胡！</span><span class="bs">' + (isRob(r.tile, seat) ? '搶槓：被搶的人付 3 底' : '拿 1 底；等自摸平均只有 ' + pc.skipV.toFixed(1) + ' 底') + '</span></div>';
    }
    if (ronOK(r)) { claimLog(r, seat, '胡'); return '<div class="banner ron">' + who + ' ' + t + '<span class="bw">胡！</span><span class="bs">' + (r.ron && r.ron.ok ? (r.ron.pmz ? '拿 1 底' : r.ron.fan + ' 番') : '遊戲說可以胡') + '</span></div>'; }
    if (ronState(r) === 'check') { claimLog(r, seat, '糊？（遊戲好像可以糊，但讀到的手牌胡不了）'); return '<div class="banner wait">' + who + ' ' + t + '<span class="bw">糊？</span><span class="bs">遊戲好像可以糊，但小助手讀到的手牌胡不了：請看遊戲的「糊」有沒有亮</span></div>'; }
    var d0 = seat === 3 ? r.up : r.other; // 小助手自己算的（還沒看遊戲亮了哪些按鈕）
    var d = seat == null || seat < 0 ? allowedDecision(r, r.other) : seatDecision(r, seat); // 不知道誰打的、或不是上家打的：只能碰槓
    if (!r.pass && r.opts.some(function (x) { return !x.skip; })) return '<div class="banner wait">' + who + ' ' + t + '<span class="bs">還在算…</span></div>';
    // 遊戲還在問同一張：第一次說的就不改（中途重算不換說法）
    var qk = CLAIMQ ? [CLAIMQ.s, CLAIMQ.t, CLAIMQ.at, r.tile, seat].join('|') : null;
    if (qk && CLAIMLOCK.key === qk) { d = CLAIMLOCK.d; d0 = CLAIMLOCK.d0 || d0; } else if (qk) CLAIMLOCK = { key: qk, d: d, d0: d0 };
    // 小助手算要叫，但讀到遊戲那個按鈕沒亮，只好改說別的：寫出來（多半是按鈕讀錯，或遊戲真的不給叫）
    var btnNote = d0 && d0.action !== 'pass' && d0.action !== d.action && BTN[d0.action] ? '小助手算' + ACT[d0.action] + '比較好，但讀到遊戲的「' + BTN[d0.action] + '」沒亮' : '';
    var dtext = d.action === 'pass' ? '過' : ACT[d.best.kind] + (d.best.discard != null ? '，然後打 ' + MJ.tname(d.best.discard) : '');
    var PWHY = { safe: '有人很可能聽了，先不叫', big: '留著做大', pmzslow: '槓了慢太多' };
    claimLog(r, seat, dtext + (btnNote ? '（' + btnNote + '）' : d.action === 'pass' ? '（' + (d.why === 'nn' ? nnPass(d) : PWHY[d.why] || '叫了也沒有更快') + '）' : ''));
    if (d.action === 'pass') return '<div class="banner no">' + who + ' ' + t + '<span class="bw">過</span><span class="bs">' + (btnNote ? btnNote : d.why === 'nn' ? nnPass(d) : d.why === 'safe' ? '有人很可能聽了，先不叫' : d.why === 'big' ? '叫了比較快，但不叫留著做' + (d.plan && !d.plan.fast ? d.plan.name : '大') + (d.plan ? '（約 ' + Math.round(d.plan.fan) + ' 番）' : '') + '，' + (d.gain ? '期望值高 ' + Math.round((d.gain - 1) * 100) + '%' : '期望值比較高') : d.why === 'pmzslow' ? '槓了慢太多，少掉的胡牌機會比槓拿的 1.5 底還多' : '叫了也沒有更快') + '</span></div>';
    var b = d.best;
    return '<div class="banner go">' + who + ' ' + t + '<span class="bw">' + ACT[b.kind] + '！</span>' + (b.kind === 'chi' ? '<span class="bs">用 ' + b.use.map(function (x) { return tileHTML(x, 'mid'); }).join('') + '</span>' : '') +
      (b.discard != null ? '<span class="bs">然後打</span>' + tileHTML(b.discard, 'big') : '') + (b.vs != null ? '<span class="bs">（' + (b.vs === 0 ? '叫了就聽牌' : '叫了 ' + b.vs + ' 向聽') + (d.why === 'nn' ? '；新 AI：比過多約 ' + d.gain.toFixed(1) + ' 分' : d.why === 'big' ? '；沒有比較快，但番大很多，' + (d.gain ? '期望值高 ' + Math.round((d.gain - 1) * 100) + '%' : '期望值比較高') : d.why === 'pmzkong' ? '；放槓的人付 1.5 底' : '') + '）</span>' : '') + (btnNote ? '<span class="bs">（' + btnNote + '）</span>' : '') + '</div>';
  }
  function focusRows(rows) { // 遊戲正在問的那張；不然就是剛剛別人打的那張
    var res = [];
    if (CLAIMQ && CLAIMQ.t != null && Date.now() - CLAIMQ.at < 15000) { // 遊戲放大顯示的那張就是在問的那張
      rows.forEach(function (r) { if (r.tile === CLAIMQ.t) res.push({ r: r, seat: CLAIMQ.s }); });
      if (res.length) return res;
    }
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
    if (stream) return res; // 分享畫面時只在遊戲真的在問的時候給吃碰建議（不然會提到已經過去的牌）
    if (LASTD && Date.now() - LASTD.at < 6000) rows.forEach(function (r) {
      if (r.tile !== LASTD.t) return;
      var can = (r.ron && r.ron.ok) || r.opts.some(function (o) { return LASTD.s === 3 || o.kind !== 'chi'; });
      if (can) res.push({ r: r, seat: LASTD.s });
    });
    return res;
  }
  // ---------- 語音提示（國語）：只念動作和牌 ----------
  var VOICE = { on: false, last: '', voice: null };
  try { VOICE.on = localStorage.getItem('mjhelper.voice') === '1'; } catch (e) { }
  var NUMS = '一二三四五六七八九', SUITW = ['萬', '筒', '條'], HONW = ['東風', '南風', '西風', '北風', '紅中', '發財', '白板'];
  function sayTile(t) { return t < 27 ? NUMS[t % 9] + SUITW[(t / 9) | 0] : HONW[t - 27]; }
  function pickVoice() {
    if (!window.speechSynthesis) return null;
    var vs = speechSynthesis.getVoices();
    return vs.filter(function (v) { return /zh[-_]TW/i.test(v.lang); })[0] || vs.filter(function (v) { return /^zh/i.test(v.lang) && !/HK|yue/i.test(v.lang); })[0] || null;
  }
  if (window.speechSynthesis) speechSynthesis.onvoiceschanged = function () { VOICE.voice = pickVoice(); };
  function speak(text, key) {
    if (!VOICE.on || !window.speechSynthesis) return;
    if (key && key === VOICE.last) return;
    if (key) VOICE.last = key;
    try {
      speechSynthesis.cancel();
      var u = new SpeechSynthesisUtterance(text);
      u.lang = 'zh-TW'; u.rate = 1.1; if (!VOICE.voice) VOICE.voice = pickVoice(); if (VOICE.voice) u.voice = VOICE.voice;
      speechSynthesis.speak(u);
    } catch (e) { }
  }
  function setVoice(on) {
    VOICE.on = on; try { localStorage.setItem('mjhelper.voice', on ? '1' : '0'); } catch (e) { }
    if ($('#sVoice')) $('#sVoice').checked = on;
    if (on) { VOICE.last = ''; speak('語音提示開啟'); } // iPad 要按一下才能出聲：開的時候先念一句
    else if (window.speechSynthesis) speechSynthesis.cancel();
  }
  function voiceDiscard(r) {
    var top = r.rows[0], pre = '';
    if (tsumoOK(r)) { speak('自摸！', SELFQ ? 'tsumo|' + SELFQ.at : 'd|' + handKeyOf(S) + '|tsumo'); return; }
    if (r.kong && (r.kong.action === 'akong' || r.kong.action === 'addkong')) { speak(KNAME[r.kong.action] + sayTile(r.kong.tile), 'd|' + handKeyOf(S) + '|k' + r.kong.tile); return; }
    if (top.why === 'fold') pre = '棄胡，';
    else if (top.why === 'big') pre = '做大，';
    else if ((top.why === 'safe' || top.why === 'risky') && r.danger) pre = '小心' + SEATS[threatSeat(r.danger)] + '，';
    speak(pre + '打' + sayTile(top.tile), 'd|' + handKeyOf(S) + '|' + top.tile);
  }
  function voiceClaim(f) {
    var r = f.r, seat = f.seat, key = 'c|' + (CLAIMQ ? CLAIMQ.at : '') + '|' + r.tile;
    if (ronOK(r) && r.pmzRon && AI.pmzRonChoice(r, seat, isRob(r.tile, seat)).skip) { speak('不胡，等自摸', key); return; }
    if (ronOK(r)) { speak('胡！', key); return; }
    if (ronState(r) === 'check') { speak('看一下能不能胡', key); return; }
    if (!r.pass && r.opts.some(function (x) { return !x.skip; })) return; // 還在算
    var d = seat == null || seat < 0 ? allowedDecision(r, r.other) : seatDecision(r, seat);
    if (d.action === 'pass') { speak('過', key); return; }
    var b = d.best;
    // 吃：先說用手上哪兩張（只說數字，例如上家打五萬、用三萬四萬吃 →「三四吃」）
    var use = b.kind === 'chi' && b.use ? b.use.slice().sort(function (x, y) { return x - y; }).map(function (t) { return NUMS[t % 9]; }).join('') : '';
    speak(use + ACT[b.kind] + (b.discard != null ? '，打' + sayTile(b.discard) : ''), key);
  }
  // 暗槓、加槓：建議槓／不槓的理由
  var KNAME = { akong: '暗槓', addkong: '加槓' };
  function kongWhy(kg) {
    if (kg.why === 'nn') return '新 AI：槓比不槓多約 ' + kg.diff.toFixed(1) + ' 分，再補摸一張';
    if (kg.pmz) return kg.kind === 'akong' ? '三家各付 1 底（共 3 底），再補摸一張' : '三家各付 0.5 底（共 1.5 底），再補摸一張；被搶槓的機會約 ' + pct(kg.pDeal);
    var closed = !S.melds[0].some(function (x) { return x.type !== 'akong'; });
    var fan = kg.kind === 'akong' ? '多 3 番（暗槓）' + (closed ? '，還是門清' : '') : '多 1 番（明槓）';
    if (kg.why === 'big') return '槓了慢一步，但番大很多' + (kg.gain ? '，期望值高 ' + Math.round((kg.gain - 1) * 100) + '%' : '');
    return '槓了不會變慢（' + (kg.vs === 0 ? '還是聽牌' : kg.vs + ' 向聽') + '），' + fan + '，再補摸一張';
  }
  function kongNo(kg) {
    var nm = KNAME[kg.kind] + ' ' + MJ.tname(kg.tile);
    if (kg.pmz) return kg.why === 'chankan' ? '可以' + nm + '，但可能被搶槓（約 ' + pct(kg.pDeal) + '），被搶要一個人付 3 底：先不加槓' : '可以' + nm + '，但槓了會變慢，拿的底注補不回來：不槓';
    if (kg.why === 'nn') return '可以' + nm + '，但新 AI 算不槓比較好（差約 ' + (-kg.diff).toFixed(1) + ' 分）';
    if (kg.why === 'fold') return '可以' + nm + '，但已經棄胡：不槓，留著當安全牌';
    if (kg.why === 'chankan') return '可以' + nm + '，但這張可能被搶槓胡（放槍率約 ' + pct(kg.pDeal) + '）：先不加槓';
    if (kg.why === 'big') return '可以' + nm + '，但不槓留著做大比較好' + (kg.gain ? '（期望值高 ' + Math.round((kg.gain - 1) * 100) + '%）' : '');
    return '可以' + nm + '，但槓了會變慢：不槓';
  }
  function renderSimpleAdvice() {
    var sb = $('#sAdvice'); if (!sb) return;
    var h = '', warn0 = '';
    // 遊戲已經跳出自摸的「糊」：不管建議算好沒，先說可以自摸
    if (stream && SELFQ && SELFQ.win && !(ADV.mode === 'discard' && ADV.r && ADV.st && handKeyOf(ADV.st) === handKeyOf(S))) { warn0 = '<div class="banner ron"><span class="bw">自摸！</span><span class="bs">遊戲說可以胡</span></div>'; speak('自摸！', 'tsumo|' + SELFQ.at); }
    var warn = handUnsure ? '<div class="sWarn">⚠ 手牌有 ' + handUnsure + ' 張讀不太準（橘框），建議可能不對：點一下那張告訴我</div>' : '';
    if (ADV.mode === 'discard') {
      var r = ADV.r;
      // 手牌已經變了（剛摸了別張、讀牌剛更新）：舊的建議不要顯示，等新的算好
      var hasT = function (t) { return S.drawn === t || S.hand.indexOf(t) >= 0; };
      if (r && (!ADV.st || handKeyOf(ADV.st) !== handKeyOf(S) || !r.rows.length || !hasT(r.rows[0].tile))) r = null;
      if (ADV.pre && !hasT(ADV.pre.t)) ADV.pre = null;
      if (!r && ADV.pre) h = '<div class="dMain"><span class="dLab">打</span>' + tileHTML(ADV.pre.t, 'huge') + '<span class="dSub">吃碰前先算好的<br>正在重新算…</span></div>';
      else if (!r) h = '<div class="dMain"><span class="dLab">算一下…</span></div>';
      else {
        var top = r.rows[0];
        checkTsumoMismatch(r);
        var ak = handKeyOf(S) + '|' + top.tile + '|' + (r.kong ? r.kong.action : '') + '|' + tsumoOK(r);
        if (ak !== ALOG) { ALOG = ak; addLog('小助手：' + (tsumoOK(r) ? '自摸！' : (r.kong && (r.kong.action === 'akong' || r.kong.action === 'addkong') ? KNAME[r.kong.action] + ' ' + MJ.tname(r.kong.tile) + '，不槓的話' : '') + '打 ' + MJ.tname(top.tile) + '（' + whyText(r).split('・')[0] + '）')); }
        if (tsumoOK(r)) h += '<div class="banner ron"><span class="bw">自摸！</span><span class="bs">' + (r.tsumo && r.tsumo.ok ? (r.tsumo.pmz ? '3 底＋抽馬（平均中 ' + r.tsumo.hits.toFixed(1) + ' 馬）' : r.tsumo.fan + ' 番＋花 ' + (S.flowers[0] || 0)) : '遊戲說可以胡') + '</span></div>';
        else if (r.tsumo && r.tsumo.ok && SELFQ) h += '<div class="sWarn">小助手算' + (r.tsumo.pmz ? '可以胡' : ' ' + r.tsumo.fan + ' 番') + '，但遊戲沒有給胡（已記進牌局紀錄）</div>';
        voiceDiscard(r);
        var kg = r.kong, kgo = kg && (kg.action === 'akong' || kg.action === 'addkong') && !tsumoOK(r);
        if (kgo) h += '<div class="banner go"><span class="bw">' + KNAME[kg.action] + '！</span>' + tileHTML(kg.tile, 'mid') + '<span class="bs">' + kongWhy(kg) + '</span></div>';
        else if (kg && kg.action === 'none' && !tsumoOK(r)) h += '<div class="muted">' + kongNo(kg) + '</div>';
        h += '<div class="dMain"><span class="dLab">' + (kgo ? '不槓的話打' : '打') + '</span>' + tileHTML(top.tile, 'huge') + '<span class="dSub">' + whyText(r).replace('・', '<br>') + '<br>胡率 ' + pct(top.why === 'big' && top.plan ? top.plan.p : top.pWin) + '・放槍 ' + pct(top.pDeal) + '</span></div>';
        var alt = r.rows.slice(1, 3).filter(function (x) { return x.close; });
        if (alt.length) h += '<div class="muted">差不多的：' + alt.map(function (x) { return tileHTML(x.tile, 'mid'); }).join(' ') + '</div>';
      }
    } else if (ADV.mode === 'claim' && ADV.claim) {
      var c = ADV.claim, rows = c.rows || c.plan.tiles.map(function (e) { return { tile: e.tile, ron: e.ron, opts: e.opts.map(function (o) { return { kind: o.kind, use: o.use, skip: !!o.skip }; }), up: { action: 'pass' }, other: { action: 'pass' }, pass: null }; });
      var foc = focusRows(rows);
      // 只有要做選擇的時候才給建議：遊戲在問要不要吃碰胡（或剛有人打了我能叫的牌）
      if (CLAIMQ && !foc.length && Date.now() - CLAIMQ.at < 15000) {
        h += '<div class="banner wait"><span class="bs">遊戲在問要不要吃碰，這張我沒算到，請自己判斷</span></div>';
        if (CLOG !== CLAIMQ.at + '|?') { CLOG = CLAIMQ.at + '|?'; addLog('遊戲問：' + SEATS[CLAIMQ.s] + '打 ' + (CLAIMQ.t != null ? MJ.tname(CLAIMQ.t) : '?') + ' → 小助手沒算到這張（讀到的手牌叫不了）。' + handDesc()); }
      }
      foc.forEach(function (f) { h += bannerFor(f.r, f.seat); });
      if (CLAIMQ && Date.now() - CLAIMQ.at < 15000 && foc.length) voiceClaim(foc[0]); // 只在遊戲問的時候念
      if (!h) h = '<div class="muted">等別人打牌…（輪到你打牌、或可以吃碰胡的時候才會出建議）</div>';
    } else h = '<div class="muted">' + (ADV.msg || '等你摸牌…') + '</div>';
    sb.innerHTML = warn0 + warn + h;
    markRecTile();
  }
  function markRecTile() { // 手牌那排把建議打的那張框起來
    document.querySelectorAll('#sHand .tile.rec').forEach(function (el) { el.classList.remove('rec'); });
    if (ADV.mode !== 'discard' || !ADV.r || !ADV.r.rows.length || !ADV.st || handKeyOf(ADV.st) !== handKeyOf(S)) return;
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

  // ================= 讀牌（綠色牌桌佈景） =================
  var frame = document.createElement('canvas'); // 分享畫面（已轉正）
  var fctx = frame.getContext('2d', { willReadFrequently: true });
  var view = $('#view'), vctx = view.getContext('2d');
  var video = $('#video');
  var stream = null, liveTimer = null, curPage = 'pGame';
  var RAW = [[], [], [], []];
  var lastMy = [], handUnsure = 0, lastHand = [], lastDrawn = null, lastOpp = [null, [], [], []], overTiles = [];
  var MCLAIM = [[], [], [], []], DISCN = [0, 0, 0, 0], TL = []; // TL：這一局打牌的先後順序 [座位, 牌]（推測對手：誰上次打牌之後、別人打了什麼他沒胡）
  // 你改過的：這一局之內讀牌不會再蓋掉（OVR.riv[家][第幾張]、OVR.m[家][第幾組]；在「牌局」頁手動增刪就整家鎖住，只接後面新增的）
  var OVR = newOvr(), lastRiv = [[], [], [], []];
  function newOvr() { return { riv: [{}, {}, {}, {}], m: [{}, {}, {}, {}], dfix: [null, null, null, null], mfix: [null, null, null, null] }; }
  function fixEdit(kind, s) {
    if (kind === 'd') OVR.dfix[s] = { list: S.discards[s].slice(), readLen: lastRec && lastRec.ok ? lastRec.rivers[s].length : S.discards[s].length };
    else OVR.mfix[s] = { list: JSON.parse(JSON.stringify(S.melds[s])), readLen: lastRec && lastRec.ok ? (s === 0 ? lastRec.melds0.length : (lastRec.omelds[s] || []).length) : S.melds[s].length };
  }
  var lastRec = null, recFrame = 0, LASTP = [null, null, null, null]; // LASTP：每家剛剛放大顯示打出的那張
  var MKAT = [null, null, null, null]; // MKAT：每家牌河的箭頭（最新打的那張）在第幾張、什麼時候出現的
  var ST = {}; // 連續幾張畫面讀到一樣的東西
  function stable(name, key) { var o = ST[name]; if (o && o.k === key) o.n++; else ST[name] = o = { k: key, n: 1 }; return o.n; }
  var firstTurn = null, pendingDealer = true, dealerSeen = false, prevDealer = null, streakPending = false, noBadgeN = 0, wallSeen = false;

  // 你教過的牌（存成 VISION 的範本）
  function b64q(f) { var mx = 0, i; for (i = 0; i < f.length; i++) mx = Math.max(mx, Math.abs(f[i])); var s = ''; for (i = 0; i < f.length; i++) { var v = Math.round(f[i] / (mx || 1) * 127); s += String.fromCharCode(v < 0 ? v + 256 : v); } return btoa(s); }
  function unq(q) { var bin = atob(q), f = new Float32Array(bin.length), n = 0, i; for (i = 0; i < bin.length; i++) { var v = bin.charCodeAt(i); if (v > 127) v -= 256; f[i] = v; n += v * v; } n = Math.sqrt(n) || 1; for (i = 0; i < f.length; i++) f[i] /= n; return f; }
  function loadUserTemplates() {
    Object.keys(VISION.templates).forEach(function (v) { VISION.templates[v] = VISION.templates[v].filter(function (t) { return !t.u; }); });
    CFG.userTemplates.forEach(function (t) { VISION.addTemplate(t.v, t.l, unq(t.q)); });
    $('#tplCount').textContent = CFG.userTemplates.length;
  }
  loadUserTemplates();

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
  // iPad 分享出來的畫面有時是橫的（整個畫面轉了 90°），要轉回來
  var rotDir = 0, badFrames = 0;
  function drawVideo(dir) {
    var vw = video.videoWidth, vh = video.videoHeight;
    if (!dir) { if (frame.width !== vw) frame.width = vw; if (frame.height !== vh) frame.height = vh; fctx.drawImage(video, 0, 0); return; }
    if (dir === 2) { frame.width = vw; frame.height = vh; fctx.save(); fctx.translate(vw, vh); fctx.rotate(Math.PI); fctx.drawImage(video, 0, 0); fctx.restore(); return; }
    frame.width = vh; frame.height = vw;
    fctx.save();
    if (dir === 1) { fctx.translate(vh, 0); fctx.rotate(Math.PI / 2); } else { fctx.translate(0, vw); fctx.rotate(-Math.PI / 2); }
    fctx.drawImage(video, 0, 0); fctx.restore();
  }
  function pixels() { return { w: frame.width, h: frame.height, d: fctx.getImageData(0, 0, frame.width, frame.height).data }; }
  // 這個方向讀起來像不像牌桌：找得到牌桌、讀得到牌數、手牌讀得出來
  function readQuality(r) { if (!r || !r.ok) return 0; var n = r.hand.filter(function (c) { return !c.low; }).length; return r.score + (r.wall != null ? 1 : 0) + (r.turn != null ? 0.5 : 0) + n / 13; }
  function chooseRotation() { // 每個方向都試一次，讀得最好的就是對的方向（也可以在「畫面診斷」自己選）
    if (!video.videoWidth) return;
    var fixed = $('#rotSel') ? $('#rotSel').value : 'auto';
    if (fixed !== 'auto') { rotDir = +fixed; drawVideo(rotDir); VISION.read(pixels(), { recal: true }); return; }
    var keep = VISION.geo(), best = null;
    [0, 1, -1, 2].forEach(function (d) {
      drawVideo(d); VISION.setGeo({ ok: false });
      var r = VISION.read(pixels(), { recal: true }), q = readQuality(r);
      if (!best || q > best.q) best = { q: q, d: d, g: VISION.geo() };
    });
    rotDir = best.d; drawVideo(rotDir);
    VISION.setGeo(best.q > 0 ? best.g : keep);
  }
  function grabVideo() {
    if (!stream || !video.videoWidth) return false;
    drawVideo(rotDir);
    return true;
  }
  $('#btnGrab').onclick = function () { if (!grabVideo()) alert('還沒開始分享畫面'); else drawView(); };
  function geoNote() { var g = VISION.geo(); $('#recNote').textContent = g.ok ? '找到牌桌：大小 ' + Math.round(g.s * 100) + '%、位置 (' + Math.round(g.ox) + ', ' + Math.round(g.oy) + ')' : '找不到牌桌（大廳、結算畫面時找不到是正常的）'; }
  $('#btnCal').onclick = function () { if (!frame.width) { alert('還沒有畫面'); return; } VISION.read(pixels(), { recal: true }); geoNote(); drawView(); };
  // 主畫面的「重新找牌桌」：用現在的畫面重新找（找不到就連方向一起試）
  if ($('#sRecal')) $('#sRecal').onclick = function () {
    if (!stream || !grabVideo()) { alert('還沒開始分享畫面'); return; }
    var r = VISION.read(pixels(), { recal: true });
    if (!r.ok) chooseRotation();
    recognizeAndApply(true); simpleStatus();
    var g = VISION.geo(); $('#sStatus').textContent = g.ok ? '重新找到牌桌了（大小 ' + Math.round(g.s * 100) + '%）' : '找不到牌桌：遊戲要在畫面上、而且是綠色牌桌';
  };
  function loadImageToFrame(src, cb, keepGeo) {
    var img = new Image();
    img.onload = function () {
      frame.width = img.naturalWidth; frame.height = img.naturalHeight; fctx.drawImage(img, 0, 0);
      if (!keepGeo) VISION.setGeo({ ok: false });
      if (cb) cb(); drawView();
    };
    img.src = src;
  }
  $('#fileIn').onchange = function () {
    var f = this.files[0]; if (!f) return;
    var u = URL.createObjectURL(f);
    loadImageToFrame(u, function () { URL.revokeObjectURL(u); if ($('#recOnUpload').checked) recognizeAndApply(false); geoNote(); });
    this.value = '';
  };
  $('#live').onchange = function () {
    clearInterval(liveTimer);
    if (this.checked) {
      if (!stream) { alert('請先開始分享畫面'); this.checked = false; return; }
      liveTimer = setInterval(liveTick, Math.max(500, +$('#liveMs').value || 1200));
    }
  };
  function liveTick() { if (!grabVideo()) return; liveStep(); }
  var recheckN = 0, lastRecheck = 0;
  function liveStep() {
    var rec = recognizeAndApply(true);
    badFrames = rec && rec.ok && (rec.wall != null || rec.hand.length >= 4) ? 0 : badFrames + 1;
    if (badFrames > 0 && badFrames % 6 === 0 && stream) chooseRotation(); // 一直讀不到：可能換了方向
    else if (rec && rec.ok) {
      // 每 5 張畫面（手牌讀起來怪怪的時候每 2 張）檢查一次牌桌位置有沒有跑掉，跑掉了自己換，不用按「重新找牌桌」
      var odd = !rec.handCountOK || rec.hand.filter(function (c) { return c.low; }).length >= 2;
      recheckN++;
      if (recheckN % 5 === 0 || (odd && recheckN - lastRecheck >= 2)) {
        lastRecheck = recheckN;
        if (VISION.recheck()) { addLog('牌桌位置跑掉了：已自動重新找牌桌'); rec = recognizeAndApply(true); }
      }
    }
    simpleStatus();
    return rec;
  }

  // ---------- 把讀到的東西變成牌局 ----------
  function lab(c) { return c && c.l >= 0 && c.l < 34 ? c.l : null; }
  // 吃碰前的手牌 q.hand（13 張）和現在的手牌比，少掉的牌＋被叫的那張 q.t 能組成一組，就是你剛吃碰成的那組
  function inferMeld(q, now) {
    if (now.some(function (x) { return x == null; })) return null;
    var c = MJ.toCounts(q.hand);
    now.forEach(function (x) { c[x]--; }); // 現在手上的牌（槓的話含補的那張，會變成 -1）
    var gone = [];
    for (var t = 0; t < 34; t++) for (var k = 0; k < c[t]; k++) gone.push(t);
    var add = 0; for (var u = 0; u < 34; u++) if (c[u] < 0) add -= c[u];
    var x = q.t;
    if (gone.length === 2 && add === 0 && gone[0] === x && gone[1] === x) return { type: 'pon', tile: x };
    if (gone.length === 3 && add <= 1 && gone.every(function (y) { return y === x; })) return { type: 'mkong', tile: x };
    if (gone.length === 2 && add === 0 && x < 27) {
      var tri = gone.concat([x]).sort(function (a, b) { return a - b; });
      if (tri[1] === tri[0] + 1 && tri[2] === tri[0] + 2 && Math.floor(tri[0] / 9) === Math.floor(tri[2] / 9)) return { type: 'chi', tile: tri[0] };
    }
    return null;
  }
  function ownMeld(g) { // 自己的一組吃碰槓
    var ls = g.cells.map(lab).filter(function (x) { return x != null; });
    if (g.kind === 'akong') return ls.length ? { type: 'akong', tile: ls[0] } : null;
    if (g.kind === 'mkong') { var m = mode(ls); return m != null ? { type: 'mkong', tile: m } : null; }
    return meldOf(ls) || meldDecode(g.cells);
  }
  // 三張讀出來湊不成吃或碰：每張拿分數前幾名的讀法，找湊得成吃或碰、分數加起來最高的那組
  function meldDecode(cells) {
    if (!cells || cells.length !== 3) return null;
    var opts = cells.map(function (c) {
      if (!c || !c.all) return [];
      return Object.keys(c.all).map(Number).filter(function (l) { return l < 34; })
        .sort(function (a, b) { return c.all[b] - c.all[a]; }).slice(0, 5).map(function (l) { return { l: l, s: c.all[l] }; });
    });
    var best = null;
    opts[0].forEach(function (a) { opts[1].forEach(function (b) { opts[2].forEach(function (d) {
      var m = meldOf([a.l, b.l, d.l]), sc = a.s + b.s + d.s;
      if (m && (!best || sc > best.s)) best = { m: m, s: sc };
    }); }); });
    return best && best.s / 3 > 0.45 ? best.m : null;
  }
  function mode(ls) { var c = {}, b = null; ls.forEach(function (x) { c[x] = (c[x] || 0) + 1; if (b == null || c[x] > c[b]) b = x; }); return b; }
  function meldOf(ls) {
    if (ls.length !== 3) return null;
    var s = ls.slice().sort(function (a, b) { return a - b; });
    if (s[0] === s[2]) return { type: 'pon', tile: s[0] };
    if (s[2] < 27 && ((s[0] / 9) | 0) === ((s[2] / 9) | 0) && s[1] === s[0] + 1 && s[2] === s[0] + 2) return { type: 'chi', tile: s[0] };
    return null;
  }
  function oppMeld(cells) { // 對手的一組：看不清的牌就先記「看得到的那張」
    var good = cells.filter(function (c) { return c && !c.low && c.l < 34; }).map(lab);
    if (cells.kong) { var k = cells.kl != null ? cells.kl : mode(good); return k != null ? { type: 'mkong', tile: k } : { type: 'pon', tile: null }; }
    var m = good.length === 3 ? meldOf(good) : null;
    if (m) return m;
    if (cells.length === 3 && cells.every(function (c) { return c && c.l < 34; })) { m = meldDecode(cells); if (m) return m; } // 三張都讀到了但湊不成：找最像的吃或碰
    if (good.length === 2 && good[0] === good[1]) return { type: 'pon', tile: good[0] };
    var r = { type: 'pon', tile: null, got: good.length ? good[0] : null };
    if (good.length > 1) r.seen = good; // 看得清的不只一張：都算看得到（算剩幾張時扣掉）
    return r;
  }
  function riverList(p, cells, prev) {
    var mi = cells.findIndex(function (c) { return c.mk; });
    if (mi >= 0 && (!MKAT[p] || MKAT[p].i !== mi)) MKAT[p] = { i: mi, at: Date.now() };
    // 被箭頭蓋住：用放大顯示的那張，但只限箭頭出現前後 5 秒內看到的放大（就是這張）。
    // 沒看到這張的放大時，不能拿這家上一張放大的牌來用（以前會讓同一家看起來一直打同一張）
    var useP = mi >= 0 && LASTP[p] && MKAT[p] && Math.abs(MKAT[p].at - LASTP[p].at) < 5000;
    return cells.map(function (c, i) {
      if (c.mk && useP) return LASTP[p].t;
      if (!c.low) return c.l;
      if (prev && prev[i] != null) return prev[i];
      return c.l < 34 ? c.l : null;
    });
  }
  function recognizeAndApply(quiet) {
    if (!frame.width) { if (!quiet) alert('還沒有畫面'); return null; }
    $('#demoNote').style.display = 'none';
    var rec = VISION.read(pixels(), quiet ? null : { recal: !VISION.geo().ok });
    lastRec = rec; recFrame++;
    if (!rec.ok) { if (!quiet) $('#recNote').textContent = '找不到牌桌'; return rec; }
    var ns = JSON.parse(JSON.stringify(S));
    var wall = rec.wall, rivN = rec.rivers.reduce(function (a, l) { return a + l.length; }, 0);
    var hadPlay = S.discards.some(function (d) { return d.length; }) || S.melds.some(function (m) { return m.length; });
    // 新的一局（連續兩張畫面都這樣才算）：剩餘牌數變多或門風變了，而且（至少兩家的牌河跟之前接不起來（變短、或開頭的牌不一樣），
    // 或每家牌河都還不到 4 張）；或牌河一下子幾乎全不見
    var sRiv = S.discards.reduce(function (a, d) { return a + d.length; }, 0), diffSeats = 0;
    for (var dp = 0; dp < 4; dp++) {
      var rl = rec.rivers[dp], sl = S.discards[dp];
      if (rl.length < sl.length - 1) { diffSeats++; continue; }
      var nn = Math.min(rl.length, sl.length), bad = 0;
      for (var di = 0; di < nn; di++) if (rl[di].l !== sl[di]) bad++;
      if (nn >= 1 && bad > nn / 2) diffSeats++;
    }
    var wallUp = wall != null && wall > S.wallLeft + 6, seatChg = !!rec.seat && rec.seat.l - 27 !== S.seatWind && rec.seat.s - rec.seat.s2 > 0.05;
    var maxRiv = Math.max.apply(null, rec.rivers.map(function (l) { return l.length; }));
    // 手牌一下子換了大半（讀得很清楚的牌有 6 張以上是原本沒有的），牌河又幾乎是空的：多半是新的一局（剩餘張數一時讀不到也認得出來）
    var jump = 0;
    if (!rec.revealed && rec.hand.length >= 10 && S.hand.length >= 10) { // 原本就有一副手牌（剛開局手牌還沒收進來時不算）
      var have = MJ.toCounts(S.hand.concat(S.drawn != null ? [S.drawn] : []));
      rec.hand.concat(rec.drawn ? [rec.drawn] : []).forEach(function (c) { var l = lab(c); if (c.low || l == null) return; if (have[l] > 0) have[l]--; else jump++; });
    }
    var newHand = hadPlay && (((wallUp || seatChg) && (diffSeats >= 2 || maxRiv <= 3)) || (wall != null && sRiv >= 8 && rivN <= 2 && diffSeats >= 3) || (jump >= 6 && maxRiv <= 3)); // 結算畫面也看不到牌河：要看得到剩餘牌數才算
    if (newHand && stable('newhand', 1) >= 2) {
      handEndSummary();
      RAW = [[], [], [], []]; MCLAIM = [[], [], [], []]; DISCN = [0, 0, 0, 0]; TL = []; ST = {}; OVR = newOvr();
      prevDealer = dealerSeen ? S.dealer : null; dealerSeen = false; firstTurn = null; streakPending = prevDealer != null; noBadgeN = 0;
      ns = newState(); ns.roundWind = S.roundWind; ns.seatWind = seatChg ? rec.seat.l - 27 : S.seatWind; ns.dealer = S.dealer; ns.streak = S.streak; ns.riskWeight = S.riskWeight; ns.sims = S.sims; // 門風換了就直接用讀到的（不然下一張又會以為換局）
      if (wall != null) ns.wallLeft = wall;
      // 上一局的建議、鎖、棄胡都不要帶過來
      FOLD = false; FOLDCTX = null; LOCK = { key: '', tile: null, top: null, soft: false }; CLAIMLOCK = { key: null, d: null }; AUTOM = []; LASTQ = null;
      ADV.r = null; ADV.pre = null; ADV.claim = null; ADV.claimKey = ''; jobId++; busy = false; // 上一局還在算的也不要了
      pendingDealer = true; addLog('—— 新的一局 ——');
    } else if (newHand && quiet) { if (rec.seat) stable('seat', rec.seat.l); return rec; } // 可能是新的一局：等下一張畫面確認，這張先不收（不要拿上一局的牌河、剩餘張數去算建議）
    else stable('newhand', 0);
    var lows = 0;
    // 遊戲在問要不要吃碰槓胡：記下剛打出的那張、手牌哪幾張是亮的
    var hadQ = !!CLAIMQ, oldQ = CLAIMQ;
    if (rec.popup && !rec.popup.low) { LASTP[rec.popup.p] = { t: rec.popup.l, at: Date.now() }; if (rec.popup.p !== 0) LASTD = { s: rec.popup.p, t: rec.popup.l, at: Date.now() }; }
    CLAIMQ = null;
    if (rec.prompt && (rec.prompt.chi || rec.prompt.pon || rec.prompt.kong || rec.prompt.win) && rec.popup && rec.popup.p !== 0) {
      var br = rec.hand.map(function (c) { return c.br ? (c.br[0] + c.br[1] + c.br[2]) / 3 : 0; }), mx = Math.max.apply(null, br.concat([1]));
      var light = rec.hand.filter(function (c, i) { return br[i] >= mx * 0.93; }).map(lab);
      CLAIMQ = { light: light, at: oldQ && oldQ.t === rec.popup.l && oldQ.s === rec.popup.p ? oldQ.at : Date.now(), t: rec.popup.l, s: rec.popup.p, opts: rec.prompt }; // 同一次詢問：時間不變（語音只念一次）
      if (S.hand.length + 3 * S.melds[0].length === 13 && S.drawn == null) LASTQ = { t: rec.popup.l, s: rec.popup.p, at: Date.now(), hand: S.hand.slice(), mlen: S.melds[0].length };
    }
    // 輪到我時遊戲跳出的按鈕（自摸的「糊」、暗槓、加槓）
    var oldS = SELFQ; SELFQ = null;
    if (rec.prompt && !CLAIMQ && (rec.turn === 0 || rec.drawn)) SELFQ = { win: !!rec.prompt.win, kong: !!rec.prompt.kong, at: oldS ? oldS.at : Date.now() };
    var selfChanged = !!oldS !== !!SELFQ || (oldS && SELFQ && oldS.win !== SELFQ.win);
    // 手牌、摸牌、自己的吃碰
    var hc = rec.hand, dc = rec.drawn, hLow = hc.filter(function (c) { return c.low; }).length + (dc && dc.low ? 1 : 0);
    // 自己的吃碰：讀不清的那組沿用之前的（你改過的優先）
    // 剛吃碰完、多了一組：用「被叫的那張」＋「手上少掉的兩張（槓是三張）」推出這組，比讀副露準
    if (LASTQ && Date.now() - LASTQ.at < 30000 && rec.melds0.length === LASTQ.mlen + 1 && !AUTOM[LASTQ.mlen] && !OVR.m[0][LASTQ.mlen] && hLow === 0 && !rec.revealed) {
      var im = inferMeld(LASTQ, hc.map(lab).concat(dc ? [lab(dc)] : []));
      if (im) { AUTOM[LASTQ.mlen] = im; addLog('你' + { chi: '吃', pon: '碰', mkong: '槓' }[im.type] + '：' + AI.meldTiles(im).map(MJ.tname).join('') + '（照被叫的牌和手上少掉的牌）'); }
    }
    var my = rec.melds0.map(function (g, j) { var o = S.melds[0][j]; return OVR.m[0][j] || AUTOM[j] || ownMeld(g) || (o && o.tile != null ? o : null); }), myOK = my.every(function (m) { return m; });
    var n = hc.length + (dc ? 1 : 0) + 3 * my.length;
    if (hc.length && !rec.revealed) {
      var hkey = hc.map(lab).join(',') + '|' + lab(dc) + '|' + JSON.stringify(my);
      var hs = stable('hand', hkey);
      // 遊戲在問吃碰時手牌會變暗：全部讀得很清楚、而且連續兩次一樣才收
      var qOK = !CLAIMQ || (n === 13 && hLow === 0 && hs >= 2);
      if (qOK && (!quiet || ((n === 13 || n === 14) && myOK && (hLow === 0 || hs >= 2)))) {
        ns.hand = hc.map(lab).filter(function (x) { return x != null; });
        ns.drawn = dc ? lab(dc) : null;
        var my2 = my.filter(function (m) { return m; });
        if (OVR.mfix[0]) my2 = OVR.mfix[0].list.concat(my2.slice(OVR.mfix[0].readLen));
        ns.melds[0] = my2; lastMy = rec.melds0;
        lastHand = hc; lastDrawn = dc; handUnsure = hLow;
      }
      lows += hLow;
    }
    // 牌河：一局之內只會一張一張變多；被吃碰走時最後一張不見。其他變化（被動畫擋住）要連續好幾張畫面一樣才算
    var frozen = rec.revealed; // 一局結束翻牌：牌河、吃碰都不再更新
    for (var p = 0; p < 4 && !frozen; p++) {
      var cells = rec.rivers[p], prev = S.discards[p], list = riverList(p, cells, prev.length === cells.length || prev.length === cells.length - 1 ? prev : null);
      Object.keys(OVR.riv[p]).forEach(function (i) { if (+i < list.length) list[+i] = OVR.riv[p][i]; });
      list = list.filter(function (x) { return x != null; });
      if (OVR.dfix[p]) list = OVR.dfix[p].list.concat(list.slice(OVR.dfix[p].readLen));
      var low = cells.filter(function (c) { return c.low; }).length; lows += low;
      var rk = list.join(','), rs = stable('riv' + p, rk);
      if (rk === prev.join(',')) continue;
      var pre = prev.every(function (t, i) { return list[i] === t; });
      var grow = list.length > prev.length && list.length <= prev.length + 2 && pre;
      var claimed = list.length === prev.length - 1 && list.every(function (t, i) { return prev[i] === t; });
      var ok = !quiet || (grow && (!cells[cells.length - 1].low || rs >= 2)) || (claimed && rs >= 2) || (list.length >= prev.length - 1 && list.length <= prev.length + 1 && rs >= 3) || (rs >= 6 && list.length >= prev.length);
      if (ok) { RAW[p] = list.slice(); ns.discards[p] = list; lastRiv[p] = cells; }
    }
    // 對手的吃碰槓、花（一次多一組／一張；跳太多要等久一點）
    for (p = 1; p < 4 && !frozen; p++) {
      var om = rec.omelds[p];
      if (om) {
        var ms = om.map(function (g, j) { return OVR.m[p][j] || oppMeld(g); });
        if (OVR.mfix[p]) ms = OVR.mfix[p].list.concat(ms.slice(OVR.mfix[p].readLen));
        var mk = JSON.stringify(ms.map(function (m) { return [m.type, m.tile, m.got]; })), os = stable('om' + p, mk), old = S.melds[p]; // 看得清幾張（seen）會跳動：不算在「有沒有變」裡
        var okm = !quiet || (ms.length >= old.length && os >= (ms.length <= old.length + 1 ? 3 : 6));
        if (okm) {
          ns.melds[p] = ms.map(function (m, i) { var o = old[i]; return (m.tile == null && o && o.tile != null) ? o : m; });
          lastOpp[p] = OVR.mfix[p] ? null : om;
        }
      }
      var fl = rec.flowers[p];
      if (fl >= 0 && fl !== S.flowers[p]) { var fs = stable('fl' + p, fl); if (!quiet || (fl > S.flowers[p] && fs >= (fl === S.flowers[p] + 1 ? 2 : 5))) ns.flowers[p] = fl; }
    }
    var f0 = rec.flowers[0];
    if (f0 !== S.flowers[0] && (!quiet || (f0 > S.flowers[0] && stable('fl0', f0) >= (f0 === S.flowers[0] + 1 ? 2 : 5)))) ns.flowers[0] = f0; // 一次多好幾張（結算畫面常誤讀）要看久一點
    // 剩餘牌數：只會變少（新的一局除外）
    var wc = wall != null ? stable('wall', wall) : 0;
    if (wall != null && (!quiet || !wallSeen || (wall <= S.wallLeft && wall >= S.wallLeft - 8) || wc >= (wall > S.wallLeft + 6 ? 6 : 3))) { ns.wallLeft = wall; wallSeen = true; }
    // 圈風
    if (rec.round && stable('round', rec.round.l) >= (quiet ? 3 : 1)) ns.roundWind = rec.round.l - 27;
    // 門風：羅盤中間你這邊（下方）的字
    if (rec.seat && stable('seat', rec.seat.l) >= (quiet ? 2 : 1)) ns.seatWind = rec.seat.l - 27;
    // 莊家：頭像上的「莊」；三家都沒有就是我
    // 一局之內莊家不會變：確定了就不輕易改（要連續很多張畫面都看到別家有「莊」才改）
    if (rivN === 0 && rec.turn != null && firstTurn == null) firstTurn = rec.turn; // 一局開始第一個打牌的就是莊家
    if (rec.dealer != null) {
      noBadgeN = 0; var dsn = stable('dealer', rec.dealer);
      if (!quiet || rec.dealer === S.dealer || (!dealerSeen && dsn >= 2) || dsn >= 12) setDealer(ns, rec.dealer, '「莊」字');
    } else if (hc.length >= 4 && !dealerSeen && ++noBadgeN >= (quiet ? 6 : 1)) {
      if (firstTurn != null) setDealer(ns, firstTurn, '這局第一個打牌'); else setDealer(ns, 0, '三家都沒有「莊」字');
    }
    if (streakPending && dealerSeen) {
      ns.streak = ns.dealer === prevDealer ? Math.min(9, S.streak + 1) : 0;
      streakPending = false;
      addLog(ns.streak ? '連莊 ' + ns.streak : '換莊，連莊歸零');
    }
    // 檢查：同一張牌看到超過 4 張，表示有地方讀錯
    var cnt = MJ.zeros();
    ns.hand.forEach(function (t) { cnt[t]++; }); if (ns.drawn != null) cnt[ns.drawn]++;
    ns.discards.forEach(function (d) { d.forEach(function (t) { cnt[t]++; }); });
    ns.melds.forEach(function (ms2) { ms2.forEach(function (x) { AI.meldTiles(x).forEach(function (t) { cnt[t]++; }); }); });
    overTiles = []; for (var t = 0; t < 34; t++) if (cnt[t] > 4) overTiles.push(MJ.tname(t));
    diffLog(S, ns);
    var before = JSON.stringify([S.hand, S.drawn, S.discards, S.melds, S.flowers, S.wallLeft, S.seatWind, S.roundWind, S.dealer, S.streak]);
    var after = JSON.stringify([ns.hand, ns.drawn, ns.discards, ns.melds, ns.flowers, ns.wallLeft, ns.seatWind, ns.roundWind, ns.dealer, ns.streak]);
    S = ns;
    if (!quiet || curPage === 'pRead') $('#recNote').textContent = '辨識完成' + (lows ? '：有 ' + lows + ' 張不確定（橘框）' : '') + '　' + new Date().toLocaleTimeString();
    if (curPage === 'pRead') drawView();
    if (before !== after || !quiet) { renderState(); if ($('#autoAnalyze').checked) scheduleAnalyze(); }
    if (hadQ !== !!CLAIMQ || selfChanged || (LASTD && Date.now() - LASTD.at < 2500)) renderSimpleAdvice();
    return rec;
  }
  function setDealer(ns, d, why) {
    if (d !== S.dealer || !dealerSeen) { if (d !== S.dealer) addLog('莊家是 ' + SEATS[d] + '（' + why + '）'); }
    ns.dealer = d; dealerSeen = true; pendingDealer = false;
  }
  $('#btnRec').onclick = function () { recognizeAndApply(false); simpleStatus(); };
  // 一局結束時，把這局讀到的東西整理進紀錄，方便回頭對帳
  function handEndSummary() {
    if (!S.discards.some(function (d) { return d.length; })) return;
    addLog('—— 這局結束 —— 牌河 ' + S.discards.map(function (d, i) { return SEATS[i] + ' ' + d.length + ' 張'; }).join('、') + (overTiles.length ? '；可能讀錯：' + overTiles.join('、') : ''));
  }
  function meldText(x) { return x.tile == null ? '吃碰（看不清）' : ({ chi: '吃', pon: '碰', mkong: '槓', akong: '暗槓' }[x.type]) + ' ' + AI.meldTiles(x).map(MJ.tname).join(''); }
  function diffLog(a, b) {
    var st0 = TL.length ? (TL[TL.length - 1][0] + 1) % 4 : 0; // 同一張畫面好幾家都多了一張：照打牌順序（上次打的人的下家先）
    for (var si = 0; si < 4; si++) {
      var s = (st0 + si) % 4;
      var oa = a.discards[s], ob = b.discards[s];
      if (ob.length > oa.length && oa.every(function (t, i) { return ob[i] === t; }))
        ob.slice(oa.length).forEach(function (t, k) { DISCN[s] = Math.max(DISCN[s] + 1, oa.length + k + 1); TL.push([s, t]); addLog('第' + DISCN[s] + '張 ' + SEATS[s] + ' 打 ' + MJ.tname(t)); });
      if (b.melds[s].length > a.melds[s].length) b.melds[s].slice(a.melds[s].length).forEach(function (x) { addLog(SEATS[s] + ' ' + meldText(x)); });
      if (b.flowers[s] > a.flowers[s]) addLog(SEATS[s] + ' 補花（共 ' + b.flowers[s] + ' 張）');
    }
    if (b.drawn != null && b.drawn !== a.drawn) addLog('我 摸到 ' + MJ.tname(b.drawn));
    if (b.seatWind !== a.seatWind) addLog('門風：' + WINDS[b.seatWind]);
    if (b.roundWind !== a.roundWind) addLog('圈風：' + WINDS[b.roundWind]);
  }

  // ---------- 畫面上的框（進階頁） ----------
  function recCells(rec) {
    if (!rec || !rec.ok) return [];
    var out = rec.hand.slice();
    if (rec.drawn) out.push(rec.drawn);
    rec.melds0.forEach(function (g) { out = out.concat(g.cells); });
    rec.rivers.forEach(function (l) { out = out.concat(l); });
    rec.omelds.forEach(function (o) { if (o) o.forEach(function (g) { g.forEach(function (c) { if (c) out.push(c); }); }); });
    if (rec.popup) out.push(rec.popup.cell);
    return out;
  }
  function drawCells(ctx, w, h, rec, labels) {
    var g = VISION.geo(); if (!g.ok) return;
    var k = w / frame.width;
    recCells(rec).forEach(function (c) {
      var x = (g.ox + g.s * c.x) * k, y = (g.oy + g.s * c.y) * k, ww = g.s * c.w * k, hh = g.s * c.h * k;
      ctx.strokeStyle = c.low ? '#ff9500' : '#00c8ff'; ctx.lineWidth = c.low ? 2 : 1; ctx.strokeRect(x, y, ww, hh);
      if (labels && c.l >= 0) { ctx.fillStyle = c.low ? '#ff9500' : '#00e0ff'; ctx.font = Math.max(10, Math.round(hh * 0.35)) + 'px sans-serif'; ctx.fillText(c.l < 34 ? MJ.tname(c.l) : '花', x + 1, y - 2); }
    });
  }
  function drawView() {
    if (!frame.width) return;
    var w = view.parentNode.clientWidth || 600, h = Math.round(w * frame.height / frame.width);
    view.width = w; view.height = h;
    vctx.drawImage(frame, 0, 0, w, h);
    drawCells(vctx, w, h, lastRec, true);
  }

  // ---------- 簡單模式：一個按鈕＝分享畫面＋自動讀牌＋自動建議；讀錯的牌點一下就能教它 ----------
  function teach(cell, title, after) {
    openPicker(title, function (t) {
      if (cell && cell.f && t >= 0 && t <= 34) {
        VISION.addTemplate(cell.v, t, cell.f);
        CFG.userTemplates.push({ v: cell.v, l: t, q: b64q(cell.f) }); save(); $('#tplCount').textContent = CFG.userTemplates.length;
      }
      if (cell) { cell.l = t; cell.low = false; cell.s = 1; }
      after(t);
      if (cell && cell.f) alert('記住了：之後會認得這張');
    }, {});
  }
  // 改一組吃碰槓：選種類和牌（吃選最小那張）；點的那張順便教給讀牌
  // 吃碰槓裡畫面上看到的那幾張（看不清的是 null）
  function meldShown(x, cells) {
    if (x.ts) return x.ts.slice();
    if (x.tile != null) return AI.meldTiles(x).slice();
    return [0, 1, 2].map(function (q) { var c = cells && cells[q]; return c && !c.low && c.l < 34 ? c.l : null; });
  }
  // 改一張：其他張照原本的，再看三張是吃、碰還是還不完整
  function meldFromTiles(ts, x) {
    var known = ts.filter(function (u) { return u != null; });
    if (ts.length === 4) return { type: x.type === 'akong' ? 'akong' : 'mkong', tile: known[known.length - 1] };
    if (known.length === 3) { var m = meldOf(ts); if (m) return m; }
    return { type: 'pon', tile: null, got: known.length ? known[0] : null, ts: ts };
  }
  // 點吃碰裡的一張：選這一張是什麼牌（槓的話四張一起改）
  function meldFix(cells, q, x, title, after) {
    var ts = meldShown(x, cells), was = ts[q];
    openPicker(title, function (t) {
      if (t < 0 || t > 33) return;
      if (ts.length === 4) ts = [t, t, t, t]; else ts[q] = t;
      // 教讀牌：找畫面上讀成原本那張的格子（吃的顯示順序跟畫面不一定一樣）
      var cell = null;
      if (cells) { var c0 = cells[q]; if (c0 && (c0.l === was || was == null)) cell = c0; else { var same = cells.filter(function (c) { return c && c.l === was; }); if (same.length === 1) cell = same[0]; } }
      if (cell && cell.f) { VISION.addTemplate(cell.v, t, cell.f); CFG.userTemplates.push({ v: cell.v, l: t, q: b64q(cell.f) }); save(); $('#tplCount').textContent = CFG.userTemplates.length; cell.l = t; cell.low = false; }
      after(meldFromTiles(ts, x));
    }, {});
  }
  var dirKey = '', patText = '', hsText = '';
  // 聽哪幾張、各還剩幾張（扣掉你手上、牌河、吃碰看得到的），方便跟遊戲的糊牌提示對照
  function waitText(d, pmz) {
    if (!d || !d.length) return '';
    if (pmz || pmzOn()) { var tot = 0; return d.slice().sort(function (a, b) { return a.t - b.t; }).map(function (x) { tot += x.n; return MJ.tname(x.t) + '剩' + x.n; }).join('、') + '（共 ' + d.reduce(function (a, x) { return a + x.n; }, 0) + ' 張）'; }
    var nr = 0, nt = 0;
    var list = d.slice().sort(function (a, b) { return a.t - b.t; }).map(function (x) {
      if (x.how === 'ron') nr += x.n; else if (x.how === 'tsumo') nt += x.n;
      return MJ.tname(x.t) + '剩' + x.n + (x.how === 'tsumo' ? '（自摸才夠番）' : x.how === 'no' ? '（不夠三番）' : '');
    });
    return list.join('、') + '（能胡三番以上共 ' + nr + ' 張' + (nt ? '，另 ' + nt + ' 張只能自摸' : '') + '）';
  }
  function statusText(vs, uke, waits) { return vs === 0 ? (waits && waits.length ? '聽牌：' + waitText(waits) : '聽牌，' + (pmzOn() ? '能胡的有 ' : '能胡三番以上的有 ') + Math.round(uke) + ' 張') : vs + ' 向聽・進張 ' + Math.round(uke) + ' 張'; }
  function simpleStatus() {
    var el = $('#sStatus'); if (!el) return;
    var rec = lastRec, n = rec && rec.ok ? rec.hand.length : 0;
    if (!stream) el.textContent = '還沒開始';
    else if (!rec || !rec.ok) el.textContent = '找不到牌桌（大廳、結算畫面時是正常的）';
    else if (n < 4) el.textContent = '看到牌桌了，等手牌出現…';
    else el.textContent = CLAIMQ ? '遊戲在問要不要吃碰 ↓' : '讀牌中 ✓';
    var h = '';
    lastHand.forEach(function (c, i) { h += '<span class="tap" data-hi="' + i + '">' + tileHTML(c.l, 'smt' + (c.low ? ' unsure' : '')) + '</span>'; });
    if (S.drawn != null) h += ' <span class="tap" data-hd="1">' + tileHTML(S.drawn, 'smt hl' + (lastDrawn && lastDrawn.low ? ' unsure' : '')) + '</span>';
    S.melds[0].forEach(function (x, j) { h += ' <span class="meld">' + meldShown(x, lastMy[j] && lastMy[j].cells).map(function (t, q) { return '<span class="tap" data-mj="' + j + '" data-mq="' + q + '">' + (t != null ? tileHTML(t, 'smt') : '<span class="tile empty smt unsure">?</span>') + '</span>'; }).join('') + '</span>'; });
    $('#sHand').innerHTML = h || '<span class="muted">（還沒讀到）</span>';
    markRecTile();
    // 對手的吃碰：看不清的牌顯示「?」，點一下就能教
    var o = '';
    for (var s = 1; s < 4; s++) {
      if (!S.melds[s].length && !S.flowers[s]) continue;
      o += '<span class="oppSeat">' + SEATS[s] + '：';
      S.melds[s].forEach(function (x, j) {
        if (x.tile != null) o += '<span class="meld">' + AI.meldTiles(x).map(function (t, q) { return '<span class="tap" data-os="' + s + '" data-oj="' + j + '" data-oq="' + q + '">' + tileHTML(t, 'smt') + '</span>'; }).join('') + '</span>';
        else o += '<span class="meld">' + meldShown(x, lastOpp[s] && lastOpp[s][j]).map(function (u, q) { return '<span class="tap" data-os="' + s + '" data-oj="' + j + '" data-oq="' + q + '">' + (u != null ? tileHTML(u, 'smt') : '<span class="tile empty smt unsure">?</span>') + '</span>'; }).join('') + '</span>';
      });
      if (S.flowers[s]) o += ' 花 ' + S.flowers[s];
      o += '</span>';
    }
    $('#sOpp').innerHTML = o;
    // 四家牌河：點一下可以改
    var rv = '';
    for (var p2 = 0; p2 < 4; p2++) {
      rv += '<div class="row"><span class="lab">' + SEATS[p2] + '</span><span class="tiles">' + S.discards[p2].map(function (t, i) { return '<span class="tap" data-rp="' + p2 + '" data-ri="' + i + '">' + tileHTML(t, 'smt' + (OVR.riv[p2][i] != null ? ' hl' : '')) + '</span>'; }).join('') + '</span></div>';
    }
    $('#sRiv').innerHTML = rv;
    var warn = overTiles.length ? '⚠ ' + overTiles.join('、') + ' 看到超過 4 張，可能有讀錯' : '';
    // 目前幾向聽（離能胡三番以上的聽牌還差幾步）、進張幾張、在做什麼牌型（最快的兩個、值幾番）
    var dk = JSON.stringify([S.hand, S.drawn, S.melds, S.discards, S.wallLeft, S.flowers, S.dealer, S.seatWind, S.roundWind, RULE]);
    if (dk !== dirKey) {
      var Sr = Object.assign({}, S, { rule: RULE });
      dirKey = dk; var ds = AI.directions(Sr), hs = AI.handStatus(Sr);
      patText = !ds ? '' : pmzOn() ? '' : ds.length ? '牌型：' + ds.slice(0, 2).map(function (d) { return d.name + '（' + d.fan + '番）'; }).join('、') : '牌型：吃碰的牌已經湊不出夠番的牌型';
      hsText = hs ? statusText(hs.vs, hs.uke, hs.waits) : '';
    }
    var cur = hsText; // 等別人打牌：手上這 13 張
    if (S.drawn != null) { // 輪到你：照建議打之後
      cur = '';
      if (ADV.mode === 'discard' && ADV.r && ADV.r.rows.length && ADV.st && handKeyOf(ADV.st) === handKeyOf(S)) cur = statusText(ADV.r.rows[0].vs, ADV.r.rows[0].uke, ADV.r.rows[0].waits) + '（照建議打之後）';
    }
    $('#sDir').textContent = [cur ? '目前 ' + cur : '', patText].filter(Boolean).join('・');
    $('#sInfo').textContent = '圈風 ' + WINDS[S.roundWind] + '・門風 ' + WINDS[S.seatWind] + '・莊家 ' + SEATS[S.dealer] + (S.streak ? '（連 ' + S.streak + '）' : '') + '・剩 ' + S.wallLeft + ' 張' + (warn ? '　' + warn : '');
    if (stream && frame.width && $('#sDiagBox').open) {
      // 縮圖上畫出讀牌的框：框沒對準牌，就是位置或大小不對
      var c = $('#sThumb'), w = 300, hh = Math.round(w * frame.height / Math.max(1, frame.width)); c.width = w; c.height = hh;
      var x = c.getContext('2d'); x.drawImage(frame, 0, 0, w, hh); drawCells(x, w, hh, lastRec, false);
      var g = VISION.geo();
      $('#sDiag').textContent = '分享畫面 ' + video.videoWidth + '×' + video.videoHeight + '・轉向 ' + ({ 0: '不轉', 1: '順時針 90°', '-1': '逆時針 90°', 2: '180°' })[rotDir] +
        (rec && rec.ok ? '・牌桌大小 ' + Math.round(g.s * 100) + '%' : '・找不到牌桌') + '・讀到 ' + n + ' 張手牌・' + new Date().toLocaleTimeString();
    }
  }
  $('#sHand').addEventListener('click', function (e) {
    var mel = e.target.closest('[data-mj]');
    if (mel) {
      var j = +mel.dataset.mj, q = +mel.dataset.mq, g = lastMy[j];
      meldFix(g ? g.cells : null, q, S.melds[0][j], '你吃碰的這張是什麼？', function (m) {
        S.melds[0][j] = m; OVR.m[0][j] = m; ST.hand = null;
        renderState(); scheduleAnalyze(true); simpleStatus();
      });
      return;
    }
    var el = e.target.closest('[data-hi],[data-hd]'); if (!el) return;
    if (el.dataset.hd) {
      teach(lastDrawn, '摸到的這張是什麼？', function (t) { S.drawn = t; renderState(); scheduleAnalyze(true); simpleStatus(); });
      return;
    }
    var i = +el.dataset.hi, cell = lastHand[i];
    teach(cell, '這張手牌是什麼？', function () {
      S.hand = lastHand.map(lab).filter(function (x) { return x != null; }); ST.hand = null;
      renderState(); scheduleAnalyze(true); simpleStatus();
    });
  });
  $('#sOpp').addEventListener('click', function (e) {
    var el = e.target.closest('[data-os]'); if (!el) return;
    var s = +el.dataset.os, j = +el.dataset.oj, q = +el.dataset.oq;
    var g = lastOpp[s] && lastOpp[s][j];
    meldFix(g, q, S.melds[s][j], SEATS[s] + '吃碰的這張是什麼？', function (m) {
      S.melds[s][j] = m; OVR.m[s][j] = m; ST['om' + s] = null;
      renderState(); scheduleAnalyze(true); simpleStatus();
    });
  });
  $('#sRiv').addEventListener('click', function (e) {
    var el = e.target.closest('[data-rp]'); if (!el) return;
    var p = +el.dataset.rp, i = +el.dataset.ri, cell = lastRiv[p] && lastRiv[p][i];
    teach(cell, SEATS[p] + '打出的第 ' + (i + 1) + ' 張是什麼？', function (t) {
      S.discards[p][i] = t; OVR.riv[p][i] = t; ST['riv' + p] = null;
      renderState(); scheduleAnalyze(true); simpleStatus();
    });
  });
  // 開錄影檔：直接在頁面播放錄影、邊播邊讀牌；新 AI 只在這裡用
  var FILEURL = null, lastVT = 0;
  function closeFile() { if (!FILEURL) return; URL.revokeObjectURL(FILEURL); FILEURL = null; NEWAI.set(false); video.pause(); video.removeAttribute('src'); video.load(); video.controls = false; document.body.classList.remove('filemode'); LOCK = { key: '', tile: null, top: null, soft: false }; ADV.claimKey = ''; ADV.claim = null; }
  $('#sOpen').onclick = function () { $('#vidIn').click(); };
  $('#vidIn').onchange = async function () {
    var f = this.files[0]; this.value = ''; if (!f) return;
    if (stream) stopShare(); closeFile();
    $('#autoAnalyze').checked = true; if (VOICE.on) setVoice(true);
    resetGame(); renderState(); VISION.setGeo({ ok: false });
    FILEURL = URL.createObjectURL(f); video.srcObject = null; video.src = FILEURL; video.controls = true; document.body.classList.add('filemode'); $('#sAdvice').parentNode.insertBefore(video, $('#sAdvice'));
    $('#sStatus').textContent = '開啟錄影中…'; NEWAI.set(true);
    try { await Promise.all([NEWAI.boot(), video.play()]); } catch (e) { alert('這個影片打不開（' + e.message + '）'); closeFile(); return; }
    stream = { getTracks: function () { return []; }, file: true }; lastVT = video.currentTime; $('#sStart').textContent = '停止'; $('#shareState').textContent = '播放錄影中';
    setTimeout(function () { if (!stream) return; chooseRotation(); geoNote(); $('#live').checked = true; $('#live').onchange(); }, 900);
  };
  video.addEventListener('seeked', function () { if (FILEURL && Math.abs(video.currentTime - lastVT) > 4) { resetGame(); renderState(); renderSimpleAdvice(); } lastVT = video.currentTime; }); // 跳到別的地方：牌局重新讀
  video.addEventListener('timeupdate', function () { if (!video.seeking) lastVT = video.currentTime; });
  $('#sStart').onclick = async function () {
    if (stream) { stopShare(); closeFile(); $('#sStart').textContent = '開始'; simpleStatus(); return; }
    $('#autoAnalyze').checked = true;
    if (VOICE.on) setVoice(true); // 趁按按鈕的時候讓 iPad 允許出聲
    resetGame(); renderState(); // 清掉示範牌局
    await $('#btnShare').onclick();
    if (!stream) return;
    $('#sStart').textContent = '停止';
    setTimeout(function () { $('#live').checked = true; $('#live').onchange(); }, 900);
  };
  if ($('#rotSel')) $('#rotSel').onchange = function () { if (stream) { chooseRotation(); simpleStatus(); } };
  if ($('#sVoice')) { $('#sVoice').checked = VOICE.on; $('#sVoice').onchange = function () { setVoice(this.checked); }; }
  // 做大的設定：改了馬上重算（輪到你時換建議；吃碰的也重算）
  function setBig() {
    try { localStorage.setItem('mjhelper.big', JSON.stringify(BIGCFG)); } catch (e) { }
    addLog('做大：期望值高 ' + BIGCFG.gain + '% 以上、最多慢 ' + BIGCFG.steps + ' 步才改打');
    ADV.claimKey = '';
    if (S.hand.length) scheduleAnalyze(true);
  }
  if ($('#sBigGain')) {
    $('#sBigGain').value = String(BIGCFG.gain); if ($('#sBigGain').value !== String(BIGCFG.gain)) { BIGCFG.gain = 30; $('#sBigGain').value = '30'; }
    $('#sBigGain').onchange = function () { BIGCFG.gain = +this.value; setBig(); };
  }
  if ($('#sBigSteps')) { $('#sBigSteps').value = String(BIGCFG.steps); $('#sBigSteps').onchange = function () { BIGCFG.steps = +this.value; setBig(); }; }
  // 規則切換：跑馬仔沒有番數，不用「做大門檻」
  function showRule() { if ($('#bigBox')) $('#bigBox').style.display = pmzOn() ? 'none' : ''; }
  if ($('#sRule')) {
    $('#sRule').value = RULE; showRule();
    $('#sRule').onchange = function () {
      RULE = this.value === 'pmz' ? 'pmz' : 'gd';
      try { localStorage.setItem('mjhelper.rule', RULE); } catch (e) { }
      FOLD = false; FOLDCTX = null; LOCK = { key: '', tile: null, top: null, soft: false }; CLAIMLOCK = { key: null, d: null }; ADV.claimKey = '';
      showRule(); addLog('規則：' + (pmzOn() ? '跑馬仔（只能碰槓、沒有番數、自摸抽馬）' : '廣東（三番起胡）'));
      if (S.hand.length) scheduleAnalyze(true);
    };
  }
  $('#sMore').onclick = function () { document.body.classList.toggle('adv'); };
  function resetGame() { CB = { n: null, disc: 0, ban: [] }; AUTOM = []; LASTQ = null; FOLD = false; FOLDCTX = null; LOCK = { key: '', tile: null, top: null, soft: false }; CLAIMQ = null; LASTD = null; SELFQ = null; MISLOG = {}; LASTP = [null, null, null, null]; MKAT = [null, null, null, null]; ADV = { mode: 'none', r: null, claim: null, claimKey: '', handKey: '', msg: '' }; var keep = settingsOf(); S = newState(); applySettings(keep); LOG = []; RAW = [[], [], [], []]; MCLAIM = [[], [], [], []]; DISCN = [0, 0, 0, 0]; TL = []; ST = {}; pendingDealer = true; dealerSeen = false; prevDealer = null; streakPending = false; noBadgeN = 0; wallSeen = false; firstTurn = null; lastHand = []; lastDrawn = null; lastOpp = [null, [], [], []]; overTiles = []; OVR = newOvr(); lastRiv = [[], [], [], []]; renderLog(); }

  // 給自動測試用
  window.MJDEBUG = {
    tileHTML: function (t, c) { return tileHTML(t, c); },
    loadImage: loadImageToFrame, recognizeAndApply: recognizeAndApply, liveStep: function () { return liveStep(); },
    vision: VISION, lastRec: function () { return lastRec; },
    adv: function () { return ADV; }, banner: function (r, seat) { return bannerFor(r, seat); }, fold: function () { return FOLD; }, busy: function () { return busy; }, claimQ: function () { return CLAIMQ; }, setClaimQ: function (q) { CLAIMQ = q; }, lastD: function () { return LASTD; }, analyze: function () { analyze(); },
    state: function () { return S; }, log: function () { return LOG; }, setState: function (o) { S = o; renderState(); }, reset: function () { resetGame(); },
    simple: function () { simpleStatus(); }, frame: frame,
    testStream: function (st) { stream = st; video.srcObject = st; return video.play(); }, chooseRotation: function () { chooseRotation(); return rotDir; }
  };

  // 範本管理（你教過的牌）
  $('#btnTplUndo').onclick = function () { if (!CFG.userTemplates.length) { alert('沒有你教過的牌'); return; } CFG.userTemplates.pop(); save(); loadUserTemplates(); };
  $('#btnTplClear').onclick = function () { if (confirm2('tpl', this, '刪掉你教過的牌')) { CFG.userTemplates = []; save(); loadUserTemplates(); } };
  $('#btnExport').onclick = function () {
    var txt = JSON.stringify({ userTemplates3: CFG.userTemplates, settings: settingsOf() });
    $('#cfgText').value = txt; $('#cfgBox').style.display = '';
    if (navigator.clipboard) navigator.clipboard.writeText(txt).then(function () { alert('設定已複製到剪貼簿（也顯示在下方文字框）'); }, function () { alert('設定顯示在下方文字框，可全選複製'); });
  };
  function importText(txt) {
    try {
      var o = JSON.parse(txt);
      if (o.userTemplates3) CFG.userTemplates = o.userTemplates3;
      applySettings(o.settings); save(); loadUserTemplates(); renderState(); alert('匯入完成');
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
  renderState(); renderLog();
  $('#gdmNote').textContent = (navigator.mediaDevices && navigator.mediaDevices.getDisplayMedia) ? '這個瀏覽器支援螢幕分享。' : '這個瀏覽器偵測不到螢幕分享功能，請用「上傳截圖」。';
})();
