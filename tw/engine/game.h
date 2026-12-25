// 牌局流程（神來也 16 張）：發牌、補花、摸打、吃碰槓、聽、胡、流局、結算
#ifndef TW_GAME_H
#define TW_GAME_H
#include "core.h"
typedef struct { u64 s; } Rng;
INL u64 mix64(u64 z) { z += 0x9E3779B97F4A7C15ULL; z = (z ^ (z >> 30)) * 0xBF58476D1CE4E5B9ULL; z = (z ^ (z >> 27)) * 0x94D049BB133111EBULL; return z ^ (z >> 31); }
INL u32 rnd32(Rng *r) { r->s += 0x9E3779B97F4A7C15ULL; u64 z = r->s; z = (z ^ (z >> 30)) * 0xBF58476D1CE4E5B9ULL; z = (z ^ (z >> 27)) * 0x94D049BB133111EBULL; return (u32)((z ^ (z >> 31)) >> 32); }
INL int rndi(Rng *r, int n) { return (int)(((u64)rnd32(r) * n) >> 32); }
INL float rndf(Rng *r) { return (rnd32(r) >> 8) * (1.0f / 16777216.0f); }

#define RESERVE 16   // 最後留 16 張不能摸，每槓一次多留一張
#define MAXD 44
enum { PH_TURN, PH_CLAIM, PH_ROB, PH_END };
enum { R_NONE, R_TSUMO, R_RON, R_DRAW, R_FLOWER }; // R_FLOWER：八仙過海／七搶一
enum { A_PASS, A_DISC, A_TSUMO, A_AK, A_ADDK, A_CHI, A_PON, A_MK, A_RON };
typedef struct { u8 a, t, x; } Act; // A_DISC：t 打出的牌、x＝1 宣告聽牌；A_CHI：t＝順子最小那張
typedef struct {
  u8 c[34], n;          // 暗牌
  Meld m[5]; u8 nm; u8 mfrom[5]; // mfrom：這組叫的是誰打的（相對座位；暗槓 0）
  u8 fl;                // 花（8 個位元）
  u8 ting, diting, tingAt; // 宣告聽牌、地聽有效、宣告時是自己第幾張打出的牌
  u8 passW;             // 過水中（不能胡）
  u64 passP;            // 過水碰
  u8 lastOwn;           // 自己上一張打出的牌（下次打牌前不能吃回）
  u8 d[MAXD], dc[MAXD], nd; u8 dt[MAXD]; // 打過的牌、是否被叫走、那時是全桌第幾張
  float ps[34];         // 對這一家「有人打過而他沒胡」的新鮮度（宣告聽牌後不再衰減）
} Pl;
typedef struct {
  u8 wall[144]; int wp, wt, nk;
  Pl p[4];
  int dealer, rw, sw0, streak; // 莊家、圈風、0 號座位的門風、連幾
  int cur, phase, drawn, rinshan, mk; // mk：這張是明槓補來的（不可自摸）
  int lastD, lastF, robT, robP; u64 ban;
  u8 vis[34]; int turn;    // 公開看得到的張數；全桌已打出幾張
  int res, winner, loser; ScOut so; int pay[4]; // pay：各家付（負）或收（正）的台數單位×(底另外算)，見 settle
  int payT[4], payB[4];    // 各家收付的台數與底數
  u8 sm, sc[4]; int sb, sp; // sm＝1：試打時各家的摸牌順序固定（有人吃碰也不會讓我摸到不同的牌），比較選項時運氣才會抵掉
} G;
INL int seatW(const G *g, int p) { return (g->sw0 + p) & 3; }
INL int drawable(const G *g) { int d = g->wt - g->wp - RESERVE - g->nk; return d < 0 ? 0 : d; }
INL int nextP(int p) { return (p + 1) & 3; }
INL int dealerTai(const G *g, int a, int b) { return a == g->dealer || b == g->dealer ? 1 + 2 * g->streak : 0; }
static void own34(const Pl *p, u8 *a) { ownCount(p->c, p->m, p->nm, a); }

static int winFlags(const G *g, int p, int sd) {
  const Pl *q = &g->p[p]; int f = 0; if (q->ting) f |= q->diting ? F_DITING : F_TING;
  if (sd) { if (g->rinshan && !g->mk) f |= F_RINSHAN; if (drawable(g) == 0) f |= F_HAITEI;
    if (q->nd == 0 && q->nm == 0) f |= p == g->dealer ? F_TIAN : F_DI; else if (q->nd == 0 && p != g->dealer) f |= F_DI; }
  else { if (g->phase == PH_ROB) f |= F_ROB; else if (g->p[g->lastF].nd == 1) f |= F_REN; }
  return f; }
// p 用 t 胡（榮）或已經在手上的 drawn 自摸，台數（不含莊連）；-1 不能胡
static int winScore(const G *g, int p, int t, int sd, ScOut *so) {
  const Pl *q = &g->p[p]; if (q->passW) return -1; if (sd && g->mk) return -1;
  u8 c[34]; memcpy(c, q->c, 34); if (!sd) { if (c[t] >= 4) return -1; c[t]++; }
  u32 k[4]; mkKeys(c, k); if (distK(k, 5 - q->nm)) return -1;
  ScIn in = {c, q->m, q->nm, t, sd, seatW(g, p), g->rw, q->fl, winFlags(g, p, sd), -1}; return scoreHand(&in, so); }

static void endHand(G *g, int res, int w, int l) { g->phase = PH_END; g->res = res; g->winner = w; g->loser = l; }
// 收付：payB＝幾個底、payT＝幾台
static void payOne(G *g, int from, int to, int base, int tai) { g->payB[from] -= base; g->payB[to] += base; g->payT[from] -= tai; g->payT[to] += tai; }
static void settle(G *g, int res, int w, int l, int tai) {
  memset(g->payB, 0, sizeof g->payB); memset(g->payT, 0, sizeof g->payT);
  if (res == R_RON) payOne(g, l, w, 1, tai + dealerTai(g, w, l));
  else if (res == R_TSUMO) for (int o = 0; o < 4; o++) if (o != w) payOne(g, o, w, 1, tai + dealerTai(g, w, o));
  endHand(g, res, w, l); }

// ---- 花胡（八仙過海、七搶一）：回傳 1＝本盤結束 ----
static int takeTail(G *g) { if (g->sm) while (g->wt > g->sb && g->wall[g->wt - 1] == NOTILE) g->wt--, g->wp--; return g->wt > g->wp ? g->wall[--g->wt] : 0; }
INL void fixDraws(G *g, int first) { g->sm = 1; memset(g->sc, 0, 4); g->sb = g->wp; g->sp = first; } // first：下一個摸牌的人
static int takeHead(G *g, int p) { if (!g->sm) return g->wall[g->wp++]; int i = g->sb + 4 * g->sc[p]++ + ((p - g->sp) & 3); if (i >= g->wt || g->wall[i] == NOTILE) for (i = g->sb; i < g->wt - 1 && g->wall[i] == NOTILE; i++); int t = g->wall[i]; g->wall[i] = NOTILE; g->wp++; return t; }
static int handDone(const G *g, int p, int t) { u8 c[34]; memcpy(c, g->p[p].c, 34); if (c[t] >= 4) return 0; c[t]++; return distC(c, g->p[p].nm) == 0; }
static int flowerWin(G *g, int p, int start) { // p 剛拿到一張花
  int n = POPC(g->p[p].fl), rob = -1, w = -1;
  if (n == 8) w = p;
  else for (int o = 0; o < 4; o++) if (o != p && (g->p[o].fl | g->p[p].fl) == 255) { if (POPC(g->p[o].fl) == 7) { w = o; rob = p; } else if (n == 7) { w = p; rob = o; } }
  if (w < 0) return 0;
  memset(g->payB, 0, sizeof g->payB); memset(g->payT, 0, sizeof g->payT); g->so.n = 0; g->so.tai = 0; int ph = start ? 4 : 0;
  int t; do t = takeTail(g); while (t >= 34); // 補牌（花已經收齊，不會再補到花）
  Pl *q = &g->p[w]; int dn = !start && handDone(g, w, t); u8 c[34]; memcpy(c, q->c, 34); if (c[t] < 4) c[t]++;
  int bf = F_RINSHAN | (q->ting ? F_TING : 0);
  if (rob < 0) { ScIn in = {c, q->m, q->nm, t, 1, seatW(g, w), g->rw, 255, bf | F_BAXIAN, -1}; int s = dn ? scoreHand(&in, &g->so) : (addT(&g->so, T_BAXIAN, 8), 8) + ph; if (ph) addT(&g->so, T_PEIHUA, ph);
    for (int o = 0; o < 4; o++) if (o != w) payOne(g, o, w, 1, s + dealerTai(g, w, o)); }
  else if (rob == p) { ScIn in = {c, q->m, q->nm, t, 1, seatW(g, w), g->rw, 255, bf | F_QIQIANG, -1}; int s = dn ? scoreHand(&in, &g->so) : (addT(&g->so, T_QIQIANG, 8), 8) + ph; if (ph) addT(&g->so, T_PEIHUA, ph); payOne(g, rob, w, 1, s + dealerTai(g, w, rob)); }
  else if (!dn) { addT(&g->so, T_QIQIANG, 8); if (ph) addT(&g->so, T_PEIHUA, ph); payOne(g, rob, w, 1, 8 + ph + dealerTai(g, w, rob)); }
  else { ScIn in = {c, q->m, q->nm, t, 1, seatW(g, w), g->rw, 0, bf, -1}; int s = scoreHand(&in, &g->so), f = flowerTai(q->fl, seatW(g, w)); addT(&g->so, T_QIQIANG, 8);
    for (int o = 0; o < 4; o++) if (o != w) payOne(g, o, w, 1, s + (o == rob ? 8 : f) + dealerTai(g, w, o)); }
  endHand(g, R_FLOWER, w, rob); return 1; }

// 摸牌：tail＝1 從槓尾補。摸到花就補。回傳 0＝沒牌（流局）或本盤結束
static int drawTile(G *g, int p, int tail) {
  g->rinshan = tail; g->ban = 0;
  for (;;) {
    if (drawable(g) <= 0) { endHand(g, R_DRAW, -1, -1); memset(g->payB, 0, sizeof g->payB); memset(g->payT, 0, sizeof g->payT); return 0; }
    int t = tail ? takeTail(g) : takeHead(g, p);
    if (t >= 34) { g->p[p].fl |= 1 << (t - 34); if (flowerWin(g, p, 0)) return 0; tail = 1; g->rinshan = 1; continue; }
    g->p[p].c[t]++; g->p[p].n++; g->drawn = t; g->cur = p; g->phase = PH_TURN; return 1; } }

static void deal(G *g, int dealer, int rw, int streak, int sw0) { // 牌山已經洗好
  g->wp = 0; g->wt = 144; g->nk = 0; g->dealer = dealer; g->rw = rw; g->streak = streak; g->sw0 = sw0;
  for (int i = 0; i < 4; i++) { g->p[i].lastOwn = NOTILE; }
  g->lastD = g->drawn = g->robT = NOTILE; g->lastF = g->robP = -1; g->winner = g->loser = -1;
  int nf[4] = {0};
  for (int i = 0; i < 64; i++) { int p = (dealer + i / 4) & 3, t = g->wall[g->wp++]; if (t >= 34) { g->p[p].fl |= 1 << (t - 34); nf[p]++; } else { g->p[p].c[t]++; g->p[p].n++; } }
  for (int i = 0; i < 4; i++) { int p = (dealer + i) & 3; while (nf[p] > 0) { int t = takeTail(g); if (t >= 34) g->p[p].fl |= 1 << (t - 34); else { g->p[p].c[t]++; g->p[p].n++; nf[p]--; } } }
  for (int p = 0; p < 4; p++) if (g->p[p].fl && flowerWin(g, p, 1)) return;
  drawTile(g, dealer, 0); g->rinshan = 0; }
static void newHand(G *g, u64 seed, int dealer, int rw, int streak, int sw0) {
  memset(g, 0, sizeof *g); Rng r = {mix64(seed)}; int n = 0;
  for (int t = 0; t < 34; t++) for (int i = 0; i < 4; i++) g->wall[n++] = t; for (int i = 0; i < 8; i++) g->wall[n++] = 34 + i;
  for (int i = 143; i > 0; i--) { int j = rndi(&r, i + 1); u8 x = g->wall[i]; g->wall[i] = g->wall[j]; g->wall[j] = x; }
  deal(g, dealer, rw, streak, sw0); }

// ---- 可以做的動作 ----
INL int canTsumo(const G *g, ScOut *so) { return g->drawn == NOTILE ? -1 : winScore(g, g->cur, g->drawn, 1, so); }
static u64 waitsP(const Pl *p) { u8 own[34]; own34(p, own); u32 k[4]; mkKeys(p->c, k); u64 a; return distM(k, 5 - p->nm, own, &a) == 1 ? a : 0; }
static int kongOpts(const G *g, int p, Act *a) { // 自己摸牌後的暗槓、補槓
  const Pl *q = &g->p[p]; int n = 0; if (g->drawn == NOTILE || drawable(g) < 1) return 0;
  for (int i = 0; i < q->nm; i++) if (q->m[i].type == M_PON && q->c[q->m[i].tile]) a[n++] = (Act){A_ADDK, q->m[i].tile, 0};
  if (q->nm < 5) for (int t = 0; t < 34; t++) if (q->c[t] == 4) {
    if (q->ting) { if (t != g->drawn) continue; Pl z = *q; z.c[t]--; u64 w0 = waitsP(&z); z.c[t] -= 3; z.m[z.nm].type = M_AK; z.m[z.nm++].tile = t; if (waitsP(&z) != w0) continue; } // 宣告聽牌後：聽的牌不變才能暗槓
    a[n++] = (Act){A_AK, t, 0}; }
  return n; }
INL u64 chiBan(int low, int t) { u64 b = BIT(t); int r = low % 9; if (t == low && r + 3 <= 8) b |= BIT(low + 3); if (t == low + 2 && r >= 1) b |= BIT(low - 1); return b; }
INL int hasLegal(const u8 *c, u64 ban) { for (int t = 0; t < 34; t++) if (c[t] && !(ban >> t & 1)) return 1; return 0; }
// 別人打出 lastD 後，p 可以叫的（不含胡）
static int callOpts(const G *g, int p, Act *a) {
  const Pl *q = &g->p[p]; int t = g->lastD, n = 0; if (g->phase != PH_CLAIM || p == g->lastF || q->ting || drawable(g) <= 3) return 0;
  if (q->c[t] >= 2 && !(q->passP >> t & 1)) { u8 c[34]; memcpy(c, q->c, 34); c[t] -= 2; if (hasLegal(c, BIT(t))) a[n++] = (Act){A_PON, t, 0}; }
  if (q->c[t] == 3 && nextP(g->lastF) != p) a[n++] = (Act){A_MK, t, 0};
  if (nextP(g->lastF) == p && t < 27 && q->lastOwn != t) { int r = t % 9;
    for (int s = MAX(0, r - 2); s <= MIN(6, r); s++) { int l = t - r + s, ok = 1; u8 c[34]; memcpy(c, q->c, 34); for (int j = 0; j < 3; j++) if (l + j != t) { if (!c[l + j]) ok = 0; else c[l + j]--; } if (ok && hasLegal(c, chiBan(l, t))) a[n++] = (Act){A_CHI, l, 0}; } }
  return n; }

// ---- 執行 ----
static void afterDiscardPass(G *g) { drawTile(g, nextP(g->lastF), 0); g->mk = 0; }
static void removeTiles(Pl *q, int t, int n) { q->c[t] -= n; q->n -= n; }
static void doDiscard(G *g, int t, int ting) {
  int p = g->cur; Pl *q = &g->p[p]; removeTiles(q, t, 1);
  if (ting && !q->ting) { q->ting = 1; q->tingAt = q->nd; q->diting = q->nd == 0 && q->nm == 0; }
  if (!q->ting || q->tingAt == q->nd) for (int z = 0; z < 34; z++) q->ps[z] *= 0.75f; // 自己打牌＝手牌可能變了，之前「過了沒胡」的把握變小
  q->ps[t] = 1;
  q->d[q->nd] = t; q->dc[q->nd] = 0; q->dt[q->nd] = g->turn; q->nd++; g->turn++; g->vis[t]++; q->lastOwn = t; q->passP = 0;
  if (q->passW) { u64 w = waitsP(q); if (!(w >> t & 1)) q->passW = 0; }
  g->lastD = t; g->lastF = p; g->drawn = NOTILE; g->ban = 0; g->mk = 0; g->rinshan = 0; g->phase = PH_CLAIM; }
static void doTsumo(G *g) { int w = g->cur; int s = winScore(g, w, g->drawn, 1, &g->so); settle(g, R_TSUMO, w, -1, s); }
static void doAK(G *g, int t) { Pl *q = &g->p[g->cur]; removeTiles(q, t, 4); q->m[q->nm].type = M_AK; q->mfrom[q->nm] = 0; q->m[q->nm++].tile = t; g->nk++; g->mk = 0; drawTile(g, g->cur, 1); }
static void finishAddK(G *g) { int p = g->robP, t = g->robT; Pl *q = &g->p[p]; for (int i = 0; i < q->nm; i++) if (q->m[i].type == M_PON && q->m[i].tile == t) q->m[i].type = M_MK; g->vis[t]++; g->nk++; g->mk = 0; g->robT = NOTILE; g->robP = -1; drawTile(g, p, 1); }
static void doSelf(G *g, Act a) {
  if (a.a != A_TSUMO && g->drawn != NOTILE && canTsumo(g, 0) >= 0) { g->p[g->cur].passW = 1; g->p[g->cur].diting = 0; } // 能自摸而不胡：過水
  if (a.a == A_TSUMO) doTsumo(g);
  else if (a.a == A_AK) doAK(g, a.t);
  else if (a.a == A_ADDK) { removeTiles(&g->p[g->cur], a.t, 1); g->robT = a.t; g->robP = g->cur; g->drawn = NOTILE; g->phase = PH_ROB; }
  else doDiscard(g, a.t, a.x); }
// 其他三家的決定都到齊後處理。a[p]：每家的動作（出牌者忽略）
static void doClaims(G *g, const Act *a) {
  int rob = g->phase == PH_ROB, f = rob ? g->robP : g->lastF, t = rob ? g->robT : g->lastD;
  for (int i = 1; i < 4; i++) { int p = (f + i) & 3; if (a[p].a == A_RON) { int s = winScore(g, p, t, 0, &g->so); if (s >= 0) { if (!rob) g->p[f].dc[g->p[f].nd - 1] = 1; settle(g, R_RON, p, f, s); return; } } }
  // 過水：能胡不胡
  for (int i = 1; i < 4; i++) { int p = (f + i) & 3; Pl *q = &g->p[p]; if (winScore(g, p, t, 0, 0) >= 0) { q->passW = 1; q->diting = 0; } if (!rob) q->ps[t] = 1; else q->ps[t] = 1; }
  if (rob) { finishAddK(g); return; }
  for (int i = 1; i < 4; i++) { int p = (f + i) & 3; Pl *q = &g->p[p]; if (a[p].a == A_PON || a[p].a == A_MK) {
    int n = a[p].a == A_PON ? 2 : 3; removeTiles(q, t, n); q->m[q->nm].type = n == 2 ? M_PON : M_MK; q->mfrom[q->nm] = (f - p) & 3; q->m[q->nm++].tile = t; g->vis[t] += n; g->p[f].dc[g->p[f].nd - 1] = 1; g->cur = p; g->phase = PH_TURN; g->drawn = NOTILE;
    if (n == 3) { g->nk++; g->mk = 0; if (drawTile(g, p, 1)) g->mk = 1; } else { g->ban = BIT(t); }
    return; } }
  for (int i = 1; i < 4; i++) { int p = (f + i) & 3; Pl *q = &g->p[p]; if (q->c[t] >= 2 && !q->ting && drawable(g) > 3) q->passP |= BIT(t); } // 可碰不碰
  { int p = nextP(f); Pl *q = &g->p[p]; if (a[p].a == A_CHI) { int l = a[p].t; for (int j = 0; j < 3; j++) if (l + j != t) { removeTiles(q, l + j, 1); g->vis[l + j]++; }
      q->m[q->nm].type = M_CHI; q->mfrom[q->nm] = 3; q->m[q->nm++].tile = l; g->p[f].dc[g->p[f].nd - 1] = 1; g->cur = p; g->phase = PH_TURN; g->drawn = NOTILE; g->ban = chiBan(l, t); return; } }
  afterDiscardPass(g); }

// 某一家這盤的輸贏（以台為單位；r＝底÷台，rake＝抽成，只抽贏家）
INL float payoff(const G *g, int p, float r, float rake) { float v = g->payB[p] * r + g->payT[p]; return v > 0 ? v * (1 - rake) : v; }
#endif
