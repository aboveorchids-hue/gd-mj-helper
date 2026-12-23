// 牌局狀態機＋特徵＋神經網路＋策略
#ifndef GAME_H
#define GAME_H
#include "core.h"
#ifdef WASM
double js_exp(double);
#define EXPF(x) ((float)js_exp((double)(x)))
#else
#include <math.h>
#define EXPF(x) expf(x)
#endif
#define NONE 255
typedef struct { u64 s; } Rng;
INL u32 rnext(Rng *r) { r->s ^= r->s << 13; r->s ^= r->s >> 7; r->s ^= r->s << 17; return (u32)(r->s >> 32); }
INL int rint_(Rng *r, int n) { return (int)(((u64)rnext(r) * n) >> 32); }
INL float rflt(Rng *r) { return (rnext(r) >> 8) * (1.0f / 16777216.0f); }
INL u64 mix64(u64 x) { x ^= x >> 30; x *= 0xbf58476d1ce4e5b9ULL; x ^= x >> 27; x *= 0x94d049bb133111ebULL; return x ^ (x >> 31); }

typedef struct { u8 c[34]; Meld m[4]; u8 nm, open, fl, n; } Hand; // n：暗牌張數
enum { PH_SELF, PH_CLAIM, PH_ROB, PH_END };
enum { A_DISCARD = 0, A_TSUMO, A_AK, A_ADDK, A_PASS, A_RON, A_PON, A_MK, A_CHI }; // CHI: tile=最小張
typedef struct { u8 a, t; } Act;
enum { R_NONE, R_TSUMO, R_RON, R_DRAW };
typedef struct {
  Hand h[4]; u8 disc[4][40], dcl[4][40], nd[4]; u8 wall[144]; i32 wp, wt, left; // wp 前端、wt 尾端
  u8 dealer, roundW, streak, sw0, cur, phase, drawn, rinshan, lastD, lastFrom, ban[2], nban, first, anyMeld;
  u8 vis[34]; float pass[4][34]; u8 robT;
  u8 res, winner, loser; i16 fan; i16 pts[4]; u8 wtile, wflags; Rng rng; i32 turns;
} G;
INL int seatW(const G *g, int p) { return (p + g->sw0) & 3; } // 門風固定跟座位走（跟誰當莊無關）
INL int dbonus(const G *g) { return 1 + (g->streak > 9 ? 9 : g->streak); }
INL int validFan(int fan, int dealer) { return fan >= 0 && fan + (dealer ? 1 : 0) >= 3; }

static int drawTile(G *g, int p, int tail) { // 摸一張（花牌自動補）；沒牌了回傳 -1
  for (;;) { if (g->left <= 0) return -1; int t = tail ? g->wall[--g->wt] : g->wall[g->wp++]; g->left--; if (t >= 34) { g->h[p].fl++; tail = 1; continue; } return t; } }
static void addT(G *g, int p, int t) { g->h[p].c[t]++; g->h[p].n++; }
static void newHand(G *g, u64 seed, int dealer, int roundW, int streak, int sw0) {
  memset(g, 0, sizeof *g); g->rng.s = mix64(seed + 0x9E3779B97F4A7C15ULL) | 1; for (int i = 0; i < 8; i++) rnext(&g->rng);
  int n = 0; for (int t = 0; t < 34; t++) for (int k = 0; k < 4; k++) g->wall[n++] = t; for (int k = 0; k < 8; k++) g->wall[n++] = 34 + k;
  for (int i = 143; i > 0; i--) { int j = rint_(&g->rng, i + 1); u8 x = g->wall[i]; g->wall[i] = g->wall[j]; g->wall[j] = x; }
  g->wt = 144; g->dealer = dealer; g->sw0 = sw0; g->roundW = roundW; g->streak = streak; g->first = 1; g->left = 128; g->lastD = NONE; g->robT = NONE;
  for (int r = 0; r < 13; r++) for (int q = 0; q < 4; q++) { int p = (dealer + q) & 3; int t = drawTile(g, p, 0); addT(g, p, t); }
  g->cur = dealer; g->drawn = drawTile(g, dealer, 0); addT(g, dealer, g->drawn); g->phase = PH_SELF; }

static int winFlags(const G *g, int p, int t, int sd) {
  int f = 0; if (sd) { if (g->vis[t] == 3) f |= W_LAST; if (g->left <= 0) f |= W_HAITEI; if (g->rinshan) f |= W_RINSHAN; if (g->first && p == g->dealer) f |= W_TIAN; else if (!g->anyMeld && g->nd[p] == 0) f |= W_DI; }
  else { if (g->phase == PH_ROB) f |= W_CHANKAN; else if (g->vis[t] == 4) f |= W_LAST; if (g->left <= 0 && g->phase != PH_ROB) f |= W_HAITEI; }
  return f; }
static int canTsumo(const G *g, int p, ScoreOut *o) { if (g->drawn == NONE) return 0; const Hand *h = &g->h[p]; u32 k[4]; mkKeys(h->c, k); if (distAny(h->c, k, h->nm)) return 0;
  int f = scoreHand(h->c, h->m, h->nm, g->drawn, 1, seatW(g, p), g->roundW, winFlags(g, p, g->drawn, 1), -1, o); return validFan(f, p == g->dealer) ? f : 0; }
static int canRon(const G *g, int p, int t, ScoreOut *o) { const Hand *h = &g->h[p]; if (h->c[t] >= 4) return 0; u8 c[34]; memcpy(c, h->c, 34); c[t]++; u32 k[4]; mkKeys(c, k); if (distAny(c, k, h->nm)) return 0;
  int f = scoreHand(c, h->m, h->nm, t, 0, seatW(g, p), g->roundW, winFlags(g, p, t, 0), -1, o); return validFan(f, p == g->dealer) ? f : 0; }
static void endWin(G *g, int w, int from, int fan, int t) { // from==w 自摸
  int base = fan + g->h[w].fl, db = dbonus(g); g->winner = w; g->loser = from; g->fan = fan; g->wtile = t; g->phase = PH_END;
  if (from == w) { g->res = R_TSUMO; for (int p = 0; p < 4; p++) if (p != w) { int x = base + ((w == g->dealer || p == g->dealer) ? db : 0); g->pts[p] -= x; g->pts[w] += x; } }
  else { g->res = R_RON; int x = base + ((w == g->dealer || from == g->dealer) ? db : 0); g->pts[from] -= x; g->pts[w] += x; } }
static void nextDraw(G *g, int p, int rin) { g->cur = p; g->nban = 0; g->rinshan = rin; int t = drawTile(g, p, rin); if (t < 0) { g->phase = PH_END; g->res = R_DRAW; g->drawn = NONE; return; } g->drawn = t; addT(g, p, t); g->phase = PH_SELF; }
static int kongOpts(const G *g, int p, Act *o) { int n = 0; const Hand *h = &g->h[p]; if (g->left <= 0 || g->drawn == NONE) return 0; for (int t = 0; t < 34; t++) if (h->c[t] == 4) { o[n].a = A_AK; o[n++].t = t; }
  for (int i = 0; i < h->nm; i++) if (h->m[i].type == M_PON && h->c[h->m[i].tile]) { o[n].a = A_ADDK; o[n++].t = h->m[i].tile; } return n; }
// 自己的動作
static void actSelf(G *g, Act a) {
  int p = g->cur; Hand *h = &g->h[p];
  if (a.a == A_TSUMO) { ScoreOut o; int f = canTsumo(g, p, &o); g->wflags = winFlags(g, p, g->drawn, 1); endWin(g, p, p, f, g->drawn); return; }
  if (a.a == A_AK) { h->c[a.t] -= 4; h->n -= 4; h->m[h->nm].type = M_AK; h->m[h->nm++].tile = a.t; g->vis[a.t] = 4; g->first = 0; g->anyMeld = 1; nextDraw(g, p, 1); return; }
  if (a.a == A_ADDK) { g->robT = a.t; g->lastFrom = p; g->phase = PH_ROB; return; }
  h->c[a.t]--; h->n--; g->disc[p][g->nd[p]] = a.t; g->dcl[p][g->nd[p]++] = 0; g->vis[a.t]++; g->first = 0; g->drawn = NONE; g->rinshan = 0; g->nban = 0; g->turns++;
  for (int t = 0; t < 34; t++) g->pass[p][t] *= 0.75f; g->pass[p][a.t] = 1; g->lastD = a.t; g->lastFrom = p; g->phase = PH_CLAIM; }
static void finishKong(G *g) { int p = g->cur; Hand *h = &g->h[p]; int t = g->robT; h->c[t]--; h->n--; for (int i = 0; i < h->nm; i++) if (h->m[i].type == M_PON && h->m[i].tile == t) h->m[i].type = M_MK; g->vis[t]++; g->robT = NONE; nextDraw(g, p, 1); }
// 別人的選項（不含胡）
static int claimOpts(const G *g, int p, Act *o) { int n = 0, t = g->lastD, from = g->lastFrom; if (p == from || g->left <= 0) return 0; const Hand *h = &g->h[p]; if (h->nm >= 4) return 0;
  if (h->c[t] >= 2) { o[n].a = A_PON; o[n++].t = t; } if (h->c[t] >= 3 && ((from + 1) & 3) != p) { o[n].a = A_MK; o[n++].t = t; }
  if (t < 27 && ((from + 1) & 3) == p) { int r = t % 9; for (int s = -2; s <= 0; s++) { int lo = r + s; if (lo < 0 || lo > 6) continue; int b = t - r + lo, ok = 1; for (int q = 0; q < 3; q++) if (b + q != t && !h->c[b + q]) ok = 0; if (ok) { o[n].a = A_CHI; o[n++].t = b; } } }
  return n; }
static int banOf(Act a, int t, u8 *ban) { int n = 0; if (a.a == A_PON) ban[n++] = t; else if (a.a == A_CHI) { ban[n++] = t; if (t == a.t && t % 9 <= 5) ban[n++] = t + 3; else if (t == a.t + 2 && t % 9 >= 3) ban[n++] = t - 3; } return n; }
static void applyClaim(Hand *h, Act a, int t) { if (a.a == A_CHI) { for (int q = 0; q < 3; q++) if (a.t + q != t) { h->c[a.t + q]--; h->n--; } h->m[h->nm].type = M_CHI; h->m[h->nm++].tile = a.t; } else { int k = a.a == A_PON ? 2 : 3; h->c[t] -= k; h->n -= k; h->m[h->nm].type = a.a == A_PON ? M_PON : M_MK; h->m[h->nm++].tile = t; } h->open = 1; }
// 三家的決定都收齊後結算；act[from] 不看
static void resolveClaims(G *g, const Act *act) {
  int from = g->lastFrom, t = g->phase == PH_ROB ? g->robT : g->lastD;
  for (int q = 1; q < 4; q++) { int p = (from + q) & 3; if (act[p].a == A_RON) { ScoreOut o; int f = canRon(g, p, t, &o); if (!f) continue; g->wflags = winFlags(g, p, t, 0); endWin(g, p, from, f, t); return; } }
  for (int p = 0; p < 4; p++) if (p != from) g->pass[p][t] = 1;
  if (g->phase == PH_ROB) { finishKong(g); return; }
  if (g->left <= 0) { g->phase = PH_END; g->res = R_DRAW; return; }
  int who = -1; for (int q = 1; q < 4; q++) { int p = (from + q) & 3; if (act[p].a == A_PON || act[p].a == A_MK) { who = p; break; } }
  if (who < 0 && act[(from + 1) & 3].a == A_CHI) who = (from + 1) & 3;
  if (who < 0) { nextDraw(g, (from + 1) & 3, 0); return; }
  Act a = act[who]; Hand *h = &g->h[who]; applyClaim(h, a, t); g->anyMeld = 1; g->dcl[from][g->nd[from] - 1] = 1 + who;
  if (a.a == A_CHI) { for (int q = 0; q < 3; q++) if (a.t + q != t) g->vis[a.t + q]++; } else g->vis[t] += a.a == A_PON ? 2 : 3;
  if (a.a == A_MK) { nextDraw(g, who, 1); return; }
  g->cur = who; g->drawn = NONE; g->rinshan = 0; g->nban = banOf(a, t, g->ban); g->phase = PH_SELF; }

// ---------- 聽牌資訊（快取） ----------
typedef struct { u64 key; u8 n, any; u8 t[13]; u8 fr[13], ft[13]; } TInfo; // fr/ft：番數（0＝不夠番）
#ifdef WASM
#define TCB 15
#else
#define TCB 18
#endif
typedef struct { TInfo tc[1 << TCB]; } Cache;
static u64 ZH[34][5], ZM[5][34], ZC[64];
static void initHash(void) { u64 s = 1234567; for (int i = 0; i < 34; i++) for (int k = 0; k < 5; k++) ZH[i][k] = k ? mix64(++s) : 0; for (int i = 0; i < 5; i++) for (int t = 0; t < 34; t++) ZM[i][t] = mix64(++s); for (int i = 0; i < 64; i++) ZC[i] = mix64(++s); }
static u64 hkey(const u8 *c, const Meld *m, int nm, int sw, int rw, int dl) { u64 h = ZC[sw * 4 + rw + 16 * dl]; for (int i = 0; i < 34; i++) h ^= ZH[i][c[i]]; for (int i = 0; i < nm; i++) h += ZM[m[i].type][m[i].tile]; return h; }
static const TInfo *tenInfo(Cache *C, const u8 *c13, const Meld *m, int nm, int sw, int rw, int dl) {
  u64 h = hkey(c13, m, nm, sw, rw, dl); TInfo *e = &C->tc[h >> (64 - TCB)]; if (e->key == h) return e;
  e->key = h; e->n = 0; e->any = 0; u64 w = waitsM(c13, nm); if (!w) return e; int uq = POPC(w) == 1; u8 c[34]; memcpy(c, c13, 34); e->any = 1;
  for (u64 x = w; x && e->n < 13; x &= x - 1) { int t = CTZ(x); c[t]++; int a = scoreHand(c, m, nm, t, 0, sw, rw, 0, uq, 0), b = scoreHand(c, m, nm, t, 1, sw, rw, 0, uq, 0); c[t]--;
    int i = e->n++; e->t[i] = t; e->fr[i] = validFan(a, dl) ? (a > 200 ? 200 : a) : 0; e->ft[i] = validFan(b, dl) ? (b > 200 ? 200 : b) : 0; }
  return e; }

// ---------- 路線特徵 ----------
enum { RO_ANY, RO_PH, RO_TY, RO_PP, RO_HY, RO_QY, RO_YK, RO_YJ, RO_WMQ, RO_SP, RO_BK, RO_KL, RO_C5, RO_C7, NRO };
typedef struct { u8 d[NRO]; u8 n[NRO]; int dv; u64 mv; int nv; int hasFan; int hs; } RoF;
typedef struct { const u8 *u; int sw, rw, dealer; } HC; // u：沒看到的張數
INL int cntU(u64 m, const u8 *u) { int n = 0; for (; m; m &= m - 1) n += u[CTZ(m)]; return n; }
static int dPP(const u8 *c, int need, u64 *add) {
  int a = 0, b = 0, s = 0; for (int i = 0; i < 34; i++) { if (c[i] >= 3) a++; else if (c[i] == 2) b++; else if (c[i] == 1) s++; }
  int p2 = a + b, d;
  if (a > need) d = 0; else if (p2 >= need + 1) d = need - a; else if (b >= 1) { int r = need - (p2 - 1); d = (b - 1) + (r <= s ? 2 * r : 2 * s + 3 * (r - s)); } else if (a >= 1) { int r = need - a; int s2 = s > 0 ? s - 1 : 0; d = (s > 0 ? 1 : 2) + (r <= s2 ? 2 * r : 2 * s2 + 3 * (r - s2)); } else { int s2 = s > 0 ? s - 1 : 0; d = (s > 0 ? 1 : 2) + (need <= s2 ? 2 * need : 2 * s2 + 3 * (need - s2)); }
  if (add) { u64 m = 0; for (int i = 0; i < 34; i++) { if (c[i] == 2) m |= BIT(i); else if (c[i] == 1 && p2 < need + 1) m |= BIT(i); } if (b == 1 && p2 < need + 1 && a + b <= need) { for (int i = 0; i < 34; i++) if (c[i] == 2 && a + 1 < need + 1 && need - a >= 1 && 0) m &= ~BIT(i); } *add = m; }
  return d; }
typedef struct { u8 q[3]; u8 val; } Pat; static Pat PATS[80]; static int NPAT;
static void initPats(void) { int n = 0; for (int s = 0; s < 3; s++) { PATS[n++] = (Pat){{s * 9, s * 9 + 3, s * 9 + 6}, 7}; for (int d = 1; d <= 2; d++) for (int r = 0; r + 2 * d <= 6; r++) PATS[n++] = (Pat){{s * 9 + r, s * 9 + r + d, s * 9 + r + 2 * d}, 7}; }
  static const u8 P[6][3] = {{0, 1, 2}, {0, 2, 1}, {1, 0, 2}, {1, 2, 0}, {2, 0, 1}, {2, 1, 0}};
  for (int i = 0; i < 6; i++) { PATS[n++] = (Pat){{P[i][0] * 9, P[i][1] * 9 + 3, P[i][2] * 9 + 6}, 5}; for (int r = 0; r <= 4; r++) PATS[n++] = (Pat){{P[i][0] * 9 + r, P[i][1] * 9 + r + 1, P[i][2] * 9 + r + 2}, 5}; }
  for (int r = 0; r <= 6; r++) PATS[n++] = (Pat){{r, 9 + r, 18 + r}, 5}; NPAT = n; }
static void patRoutes(const Hand *h, int lim, u8 *d5, u8 *d7, u64 *m5, u64 *m7) { // 三組順子的牌型（清龍、步高、花龍、三色）；先算距離，最短的才算有用的牌
  *d5 = *d7 = 15; *m5 = *m7 = 0; int nm = h->nm; struct { u8 q, d, f, miss, used; } L[80]; int nl = 0; int need = 4 - nm; (void)need;
  V10 sv[4]; u32 k0[4]; mkKeys(h->c, k0); for (int s = 0; s < 4; s++) unp(s < 3 ? TSTD[k0[s]] : THON[k0[3]], sv[s]);
  for (int q = 0; q < NPAT; q++) {
    const Pat *P = &PATS[q]; int used = 0, f = 0; for (int i = 0; i < nm; i++) { int hit = 0; if (h->m[i].type == M_CHI) for (int j = 0; j < 3; j++) if (!(used >> j & 1) && P->q[j] == h->m[i].tile) { used |= 1 << j; hit = 1; break; } if (!hit) f++; }
    if (f > 1) continue; int cap = P->val == 7 ? *d7 : *d5; if (cap > lim) cap = lim;
    u8 nd[34]; u64 seen = 0; int miss = 0; for (int j = 0; j < 3; j++) if (!(used >> j & 1)) for (int z = 0; z < 3; z++) { int t = P->q[j] + z; if (!(seen & BIT(t))) { nd[t] = 0; seen |= BIT(t); } if (++nd[t] > h->c[t]) miss++; }
    if (miss > cap) continue; u32 k[4] = {k0[0], k0[1], k0[2], k0[3]}; int ch = 0;
    for (u64 x = seen; x; x &= x - 1) { int t = CTZ(x), u = nd[t] > h->c[t] ? h->c[t] : nd[t]; k[t / 9] -= u * P5[t % 9]; ch |= 1 << (t / 9); }
    V10 v[3], A, B; for (int s = 0; s < 3; s++) if (ch >> s & 1) unp(TSTD[k[s]], v[s]); else memcpy(v[s], sv[s], 10);
    int nn = 1 - f; comb(v[0], v[1], A, nn); comb(v[2], sv[3], B, nn); int d = miss + fin(A, B, nn); if (d > cap) continue;
    L[nl].q = q; L[nl].d = d; L[nl].f = f; L[nl].miss = miss; L[nl++].used = used; if (P->val == 7) *d7 = d; else *d5 = d; }
  for (int i = 0; i < nl; i++) { const Pat *P = &PATS[L[i].q]; if (L[i].d != (P->val == 7 ? *d7 : *d5)) continue; u8 r[34], nd[34]; u64 seen = 0, mm = 0; memcpy(r, h->c, 34);
    for (int j = 0; j < 3; j++) if (!(L[i].used >> j & 1)) for (int z = 0; z < 3; z++) { int t = P->q[j] + z; if (!(seen & BIT(t))) { nd[t] = 0; seen |= BIT(t); } if (++nd[t] > h->c[t]) mm |= BIT(t); else r[t]--; }
    u32 k[4]; mkKeys(r, k); u64 a; routeM(RT_STD, k, 1 - L[i].f, r, &a); a |= mm; if (P->val == 7) *m7 |= a; else *m5 |= a; } }
static void routes(const Hand *h, const HC *x, RoF *o) {
  static const u8 TSEQt[4] = {L_SEQ, L_SEQ, L_SEQ, L_NULL}, TTYt[4] = {L_TY, L_TY, L_TY, L_NULL}, TYJt[4] = {L_YJ, L_YJ, L_YJ, L_HON};
  static const u8 TF[3][4] = {{L_STD, L_NULL, L_NULL, L_HON}, {L_NULL, L_STD, L_NULL, L_HON}, {L_NULL, L_NULL, L_STD, L_HON}}, TQ[3][4] = {{L_STD, L_NULL, L_NULL, L_NULL}, {L_NULL, L_STD, L_NULL, L_NULL}, {L_NULL, L_NULL, L_STD, L_NULL}};
  const u8 *c = h->c; u32 k[4]; mkKeys(c, k); int nm = h->nm, need = 4 - nm; u64 ms[NRO]; for (int i = 0; i < NRO; i++) { o->d[i] = 15; o->n[i] = 0; ms[i] = 0; }
  int allChi = 1, noYao = 1, allPon = 1, yj = 1, su = 0, hon = 0, wt = 0, dt = 0, yk = 0, ty = 0, dup = 0, kg = 0, akg = 0;
  for (int i = 0; i < nm; i++) { int t = h->m[i].tile, ck = h->m[i].type == M_CHI; if (ck) { allPon = 0; su |= 1 << (t / 9); if (t % 9 == 0 || t % 9 == 6) noYao = 0; else yj = 0; } else { allChi = 0; if (isYao(t)) noYao = 0; else yj = 0; if (t >= 27) hon = 1; else su |= 1 << (t / 9); if (t == 27 + x->sw) yk++; if (t == 27 + x->rw) yk++; if (t >= 31) dt++; else if (t >= 27) wt++; }
    int cat = t < 27 ? t / 9 : t < 31 ? 3 : 4; if (ty >> cat & 1) dup = 1; ty |= 1 << cat; if (h->m[i].type >= M_MK) kg++; if (h->m[i].type == M_AK) akg++; }
  o->hasFan = yk > 0 || dt >= 2 || kg >= 2 || akg >= 1;
  o->d[RO_ANY] = distAnyM(c, k, nm, &ms[RO_ANY]); int base = o->d[RO_ANY], lim = base + 2;
  if (allChi) o->d[RO_PH] = routeM(TSEQt, k, need, c, &ms[RO_PH]);
  if (noYao) o->d[RO_TY] = routeM(TTYt, k, need, c, &ms[RO_TY]);
  if (allPon) o->d[RO_PP] = dPP(c, need, &ms[RO_PP]);
  if (yj) { int d = routeD(TYJt, k, need); if (d <= lim) routeM(TYJt, k, need, c, &ms[RO_YJ]); o->d[RO_YJ] = d; }
  o->hs = -1;
  for (int s = 0; s < 3; s++) if (!(su & ~(1 << s))) { int d = routeD(TF[s], k, need); if (d < o->d[RO_HY]) { o->d[RO_HY] = d; o->hs = s; } if (!hon) { int e = routeD(TQ[s], k, need); if (e < o->d[RO_QY]) { o->d[RO_QY] = e; ms[RO_QY] = s; } } }
  if (o->hs >= 0 && o->d[RO_HY] <= lim) routeM(TF[o->hs], k, need, c, &ms[RO_HY]);
  if (o->d[RO_QY] <= lim) { int s = (int)ms[RO_QY]; routeM(TQ[s], k, need, c, &ms[RO_QY]); } else ms[RO_QY] = 0;
  if (yk) { o->d[RO_YK] = base; ms[RO_YK] = ms[RO_ANY]; }
  else if (need > 0) for (int q = 0; q < 2; q++) { int w = 27 + (q ? x->rw : x->sw); if (q && x->rw == x->sw) break; int hv = c[w] > 3 ? 3 : c[w]; if (hv + x->u[w] < 3) continue; int ms1 = 3 - hv; if (ms1 > 2) continue; u8 r[34]; memcpy(r, c, 34); r[w] -= hv; u32 k2[4]; memcpy(k2, k, sizeof k2); k2[3] -= hv * P5[w - 27]; u64 a; int d = ms1 + routeM(RT_STD, k2, need - 1, r, &a); if (ms1) a |= BIT(w); if (d < o->d[RO_YK]) { o->d[RO_YK] = d; ms[RO_YK] = a; } }
  if (!dup) { int tot = 0, bs = 0, n = 0; u64 a = 0; for (int s = 0; s < 5; s++) { if (ty >> s & 1) continue; int A, B; if (s < 3) { u64 v = TSTD[k[s]]; A = v >> 4 & 15; B = v >> 20 & 15; } else { int mx = 0; for (int t = s == 3 ? 27 : 31; t < (s == 3 ? 31 : 34); t++) if (c[t] > mx) mx = c[t]; A = mx >= 3 ? 0 : 3 - mx; B = mx >= 2 ? 0 : 2 - mx; } tot += A; if (A - B > bs) bs = A - B; n++; } if (n == need + 1) { o->d[RO_WMQ] = tot - bs; (void)a; } }
  if (nm == 0) { u64 hv = haveM(c); o->d[RO_SP] = d7p(c, &ms[RO_SP]); o->d[RO_BK] = dBK(hv, &ms[RO_BK]); }
  if (nm <= 1 && base <= 5) { o->d[RO_KL] = dKL(c, haveM(c), nm, &ms[RO_KL]); }
  if (base <= 5) patRoutes(h, lim > 6 ? 6 : lim, &o->d[RO_C5], &o->d[RO_C7], &ms[RO_C5], &ms[RO_C7]);
  // 夠三番的最短距離
  int dv = 15; u64 mv = 0;
  if (!h->open || o->hasFan) { dv = base; mv = ms[RO_ANY]; }
  else { static const u8 L[] = {RO_PH, RO_TY, RO_PP, RO_HY, RO_YK, RO_YJ, RO_WMQ, RO_KL, RO_C5, RO_C7}; for (int i = 0; i < 10; i++) { int r = L[i]; if (o->d[r] < dv) { dv = o->d[r]; mv = ms[r]; } else if (o->d[r] == dv) mv |= ms[r]; } }
  o->dv = dv; o->mv = mv; int nn = cntU(mv, x->u); o->nv = nn; for (int i = 0; i < NRO; i++) if (o->d[i] <= dv + 2 && o->d[i] < 15) { int n = cntU(ms[i], x->u); o->n[i] = n > 120 ? 120 : n; } }

// ---------- 神經網路 ----------
#define DIN 192
#define DH 96
#define DOUT 36
#define VIN 136
#define VH1 160
#define VH2 64
#define VOUT 9
typedef struct { float w1[DH][DIN], b1[DH], w2[DOUT][DH], b2[DOUT]; } NetD;
typedef struct { float w1[VH1][VIN], b1[VH1], w2[VH2][VH1], b2[VH2], w3[VOUT][VH2], b3[VOUT]; } NetV;
typedef struct { NetD d; NetV v; } Net;
INL float dotp(const float *a, const float *b, int n) { float s = 0; for (int i = 0; i < n; i++) s += a[i] * b[i]; return s; }
INL float lrelu(float x) { return x > 0 ? x : 0.05f * x; }
INL float sigm(float x) { if (x < -20) return 0; if (x > 20) return 1; return 1.0f / (1.0f + EXPF(-x)); }
static void fwdD(const NetD *n, const float *x, float *h, float *o) { for (int i = 0; i < DH; i++) h[i] = lrelu(n->b1[i] + dotp(n->w1[i], x, DIN)); for (int i = 0; i < DOUT; i++) o[i] = n->b2[i] + dotp(n->w2[i], h, DH); }
static void fwdV(const NetV *n, const float *x, float *h1, float *h2, float *o) { for (int i = 0; i < VH1; i++) h1[i] = lrelu(n->b1[i] + dotp(n->w1[i], x, VIN)); for (int i = 0; i < VH2; i++) h2[i] = lrelu(n->b2[i] + dotp(n->w2[i], h1, VH1)); for (int i = 0; i < VOUT; i++) o[i] = n->b3[i] + dotp(n->w3[i], h2, VH2); }
// V 的輸出：0-4 softmax（自摸、胡別人、放槍、被自摸、沒事）；5-8：對應的分數 /30 /10 /10 /10
static const float VSC[4] = {30, 10, 10, 10};
static float evOf(const float *o, float *pr, float *val) { float m = o[0]; for (int i = 1; i < 5; i++) if (o[i] > m) m = o[i]; float s = 0, e[5]; for (int i = 0; i < 5; i++) { e[i] = EXPF(o[i] - m); s += e[i]; } for (int i = 0; i < 5; i++) pr[i] = e[i] / s; for (int i = 0; i < 4; i++) { float v = o[5 + i]; val[i] = (v > 0 ? v : 0) * VSC[i]; } return pr[0] * val[0] + pr[1] * val[1] - pr[2] * val[2] - pr[3] * val[3]; }

static void featD(const G *g, int p, int o, const u8 *u, float *x) { // p 看 o
  memset(x, 0, DIN * sizeof(float)); for (int i = 0; i < g->nd[o]; i++) { int t = g->disc[o][i]; x[t] += 0.5f; if (i < 5) x[34 + t] = 1; }
  for (int t = 0; t < 34; t++) { x[68 + t] = u[t] * 0.25f; x[102 + t] = g->pass[o][t]; } const Hand *h = &g->h[o]; int cc = 0, pc = 0, kc = 0;
  for (int i = 0; i < h->nm; i++) { int t = h->m[i].tile; if (t > 33) { pc++; continue; } if (h->m[i].type == M_CHI) { cc++; for (int q = 0; q < 3; q++) x[136 + t + q] += 0.33f; } else { x[136 + t] += 1; pc++; if (h->m[i].type >= M_MK) kc++; } }
  float *y = x + 170; y[h->nm] = 1; y[5] = cc * 0.25f; y[6] = pc * 0.25f; y[7] = kc * 0.5f; y[8] = g->nd[o] / 18.0f; y[9] = g->left / 75.0f; y[10] = o == g->dealer; y[11 + seatW(g, o)] = 1; y[15 + g->roundW] = 1; y[19] = h->fl * 0.25f; y[20] = ((g->cur - o + 4) & 3) * 0.33f; y[21] = 1; (void)p; }
typedef struct { float risk[34], pdeal[34]; float pt[4], lf[4]; u8 u[34]; int p; } Ctx; // 對每張牌的放槍損失
static float payAdj(const G *g, int w, int from) { return g->h[w].fl + ((w == g->dealer || from == g->dealer) ? dbonus(g) : 0); }
static void mkCtx(const G *g, int p, const Net *N, Ctx *C) {
  C->p = p; for (int t = 0; t < 34; t++) { int v = 4 - g->vis[t] - g->h[p].c[t]; C->u[t] = v < 0 ? 0 : v; C->risk[t] = 0; C->pdeal[t] = 0; } if (!N) { for (int o = 0; o < 4; o++) C->pt[o] = C->lf[o] = 0; return; }
  float keep[34]; for (int t = 0; t < 34; t++) keep[t] = 1;
  for (int o = 0; o < 4; o++) { C->pt[o] = C->lf[o] = 0; if (o == p) continue; float x[DIN], h[DH], y[DOUT]; featD(g, p, o, C->u, x); fwdD(&N->d, x, h, y); C->pt[o] = sigm(y[34]); float f = y[35] * 10; if (f < 3) f = 3; C->lf[o] = f + payAdj(g, o, p);
    for (int t = 0; t < 34; t++) { if (!C->u[t] && !g->h[p].c[t]) continue; float q = sigm(y[t]); keep[t] *= 1 - q; C->risk[t] += q * C->lf[o]; } }
  for (int t = 0; t < 34; t++) C->pdeal[t] = 1 - keep[t]; }

// 一向聽：摸到每張有用的牌後，最好的聽牌能胡幾張、多少番
static void isha(Cache *CA, const Hand *h, const HC *x, u64 use, float *n1, float *aw, float *av) {
  u8 c[34]; memcpy(c, h->c, 34); float N = 0, W = 0, V = 0; u32 k[4]; mkKeys(c, k); int nm = h->nm;
  for (u64 m = use; m; m &= m - 1) { int t = CTZ(m); if (!x->u[t]) continue; c[t]++; k[suitOf(t)] += P5[rk(t)]; u64 r = routeRem(RT_STD, k, 4 - nm, c, 1);
    if (nm == 0) { u64 hv = haveM(c); for (u64 y = hv & ~r; y; y &= y - 1) { int b = CTZ(y); c[b]--; if (d7p(c, 0) == 1 || dBK(haveM(c), 0) == 1 || dSSY(c, 0) == 1) r |= BIT(b); c[b]++; } }
    if (nm <= 1) { u64 hv = haveM(c); int kl = 0; for (int q = 0; q < 6; q++) if (POPC(hv & KNITM[q]) >= 8) kl = 1; if (kl) for (u64 y = hv & ~r; y; y &= y - 1) { int b = CTZ(y); c[b]--; if (dKL(c, haveM(c), nm, 0) == 1) r |= BIT(b); c[b]++; } }
    float bq = 0, bw = 0, bv = 0; for (; r; r &= r - 1) { int b = CTZ(r); c[b]--; const TInfo *e = tenInfo(CA, c, h->m, nm, x->sw, x->rw, x->dealer); float w = 0, v = 0; for (int i = 0; i < e->n; i++) { int uu = x->u[e->t[i]] - (e->t[i] == t); if (uu <= 0) continue; float a = e->fr[i] ? 1.0f : 0, z = e->ft[i] ? 1.0f : 0; w += uu * (0.6f * a + 0.4f * z); v += uu * (0.55f * e->fr[i] + 0.45f * 3 * e->ft[i]); } c[b]++; if (v > bq) { bq = v; bw = w; bv = v; } }
    c[t]--; k[suitOf(t)] -= P5[rk(t)]; if (bq > 0) { N += x->u[t]; W += x->u[t] * bw; V += x->u[t] * bv; } }
  *n1 = N; *aw = N > 0 ? W / N : 0; *av = N > 0 ? V / N : 0; }

// 13 張狀態 → V 的特徵。dist：輪到我摸牌前還有幾家要摸
static void featV(const G *g, int p, const Hand *h, const Ctx *C, int dist, Cache *CA, float *x, RoF *R) {
  memset(x, 0, VIN * sizeof(float)); HC hc = {C->u, seatW(g, p), g->roundW, p == g->dealer}; routes(h, &hc, R); int q = 0;
  for (int i = 0; i < NRO; i++) { int d = R->d[i]; x[q++] = d >= 15 ? 1.3f : (d > 9 ? 9 : d) * 0.125f; x[q++] = R->n[i] * 0.03f; } // 28
  int dv = R->dv; int di = dv < 1 ? 1 : dv > 7 ? 7 : dv; float nn = R->nv * 0.03f; if (nn > 3) nn = 3; x[q + di - 1] = 1; q += 7; x[q + di - 1] = nn; q += 7; // 42
  // 精確：聽牌／一向聽
  int da = R->d[RO_ANY]; float *e = x + q; q += 14;
  if (da == 1) { const TInfo *ti = tenInfo(CA, h->c, h->m, h->nm, hc.sw, hc.rw, hc.dealer); float wr = 0, wt = 0, vr = 0, vt = 0, yao = 0, seen = 0; for (int i = 0; i < ti->n; i++) { int t = ti->t[i], uu = C->u[t]; if (!uu) continue; if (ti->fr[i]) { wr += uu; vr += uu * ti->fr[i]; if (isYao(t)) yao += uu; seen += uu * (g->vis[t] > 0); } if (ti->ft[i]) { wt += uu; vt += uu * ti->ft[i]; } }
    e[0] = 1; e[1] = wr * 0.1f; e[2] = wt * 0.1f; e[3] = wr > 0 ? vr / wr * 0.05f : 0; e[4] = wt > 0 ? vt / wt * 0.05f : 0; e[5] = vr * 0.01f; e[6] = vt * 0.01f; e[7] = wr > 0 ? yao / wr : 0; e[8] = wr > 0 ? seen / wr : 0; e[9] = wr == 0 && wt == 0; }
  if (da == 2 || dv == 2) { u64 use = dv == 2 ? R->mv : 0; if (da == 2) { u64 z; u32 k[4]; mkKeys(h->c, k); distAnyM(h->c, k, h->nm, &z); use |= z; } float n1, aw, av; isha(CA, h, &hc, use, &n1, &aw, &av); e[10] = 1; e[11] = n1 * 0.04f; e[12] = aw * 0.12f; e[13] = av * 0.012f; }
  // 手牌型態
  int pr = 0, tr = 0, yn = 0, hn = 0, iso = 0, mx = 0, dp = 0, wp = 0; int su[3] = {0, 0, 0}; for (int t = 0; t < 34; t++) { int v = h->c[t]; if (!v) continue; if (v == 2) pr++; if (v >= 3) tr++; if (isYao(t)) yn += v; if (t >= 27) hn += v; else su[t / 9] += v; if (t >= 31 && v >= 2) dp++; if ((t == 27 + hc.sw || t == 27 + hc.rw) && v >= 2) wp++; }
  for (int i = 0; i < h->nm; i++) if (h->m[i].tile < 27) su[h->m[i].tile / 9] += 3; for (int s = 0; s < 3; s++) if (su[s] > mx) mx = su[s]; (void)iso;
  x[q++] = pr * 0.2f; x[q++] = tr * 0.33f; x[q++] = yn * 0.1f; x[q++] = hn * 0.15f; x[q++] = mx * 0.08f; x[q++] = dp * 0.5f; x[q++] = wp * 0.5f; // 63
  x[q + h->nm] = 1; q += 5; x[q++] = h->open; x[q++] = R->hasFan; int pt = 0, kg = 0; for (int i = 0; i < h->nm; i++) { pt += h->m[i].type != M_CHI; kg += h->m[i].type >= M_MK; } x[q++] = pt * 0.3f; x[q++] = kg * 0.5f; // 72
  int dl = p == g->dealer; float db = dbonus(g); x[q++] = dl; x[q++] = dl ? db * 0.2f : 0; x[q++] = dl ? 0 : db * 0.2f; x[q++] = h->fl * 0.3f; x[q++] = g->left / 75.0f; float dr = (g->left - dist) / 4.0f; if (dr < 0) dr = 0; x[q++] = dr / 18; x[q++] = dr < 4 ? (4 - dr) * 0.25f : 0; x[q + dist] = 1; q += 4; // 83
  // 對手
  float keep = 1; for (int z = 1; z < 4; z++) { int o = (p + z) & 3; x[q++] = C->pt[o]; x[q++] = C->lf[o] * 0.05f; x[q++] = g->h[o].nm * 0.3f; x[q++] = o == g->dealer; x[q++] = C->pt[o] * C->lf[o] * 0.08f; keep *= 1 - C->pt[o]; } x[q++] = 1 - keep; // 99
  // 自己手牌的安全程度
  float r3[3] = {9, 9, 9}, sum = 0; int n = 0; for (int t = 0; t < 34; t++) for (int v = 0; v < h->c[t]; v++) { float r = C->risk[t]; sum += r; n++; if (r < r3[0]) { r3[2] = r3[1]; r3[1] = r3[0]; r3[0] = r; } else if (r < r3[1]) { r3[2] = r3[1]; r3[1] = r; } else if (r < r3[2]) r3[2] = r; }
  x[q++] = n ? sum / n : 0; x[q++] = r3[0] > 5 ? 0 : r3[0] * 2; x[q++] = r3[1] > 5 ? 0 : r3[1] * 2; x[q++] = r3[2] > 5 ? 0 : r3[2] * 2; // 103
  // 交叉項：距離 × 剩餘巡數、距離 × 威脅
  for (int i = 1; i <= 5; i++) x[q++] = di == i ? dr / 18 : 0; for (int i = 1; i <= 5; i++) x[q++] = di == i ? 1 - keep : 0; // 113
  x[q++] = nn * dr / 18; x[q++] = e[1] * dr / 18; x[q++] = e[2] * dr / 18; x[q++] = e[11] * dr / 18; x[q++] = e[12] * e[11]; x[q++] = e[13] * e[11]; x[q++] = e[5] * dr / 18; x[q++] = e[6] * dr / 18; x[q++] = 1; // 122
  x[q++] = R->d[RO_C5] <= dv + 1; x[q++] = R->d[RO_C7] <= dv + 1; x[q++] = R->d[RO_HY] <= dv + 1; x[q++] = R->d[RO_QY] <= dv + 1; x[q++] = R->d[RO_PP] <= dv + 1; x[q++] = R->d[RO_PH] <= dv; x[q++] = R->d[RO_TY] <= dv; x[q++] = R->d[RO_SP] <= dv + 1; // 130
}

// ---------- 策略 ----------
typedef struct { const Net *N; Cache *CA; float eps, tau; Rng *rng; int heur; float beta; int fast; float skip; } Pol; // heur：只用規則（一開始產生資料用）
typedef struct { Act a; float q; float x[VIN]; int has; float pr[5], val[4]; float risk; RoF R; } Best;
static float hScore(const RoF *R, const Ctx *C, int t, const Hand *h) { // 純規則：最快夠三番＋進張
  float s = -R->dv * 10.0f + R->nv * 0.08f; if (h->nm == 0 || !h->open) s += 0.3f; (void)C; (void)t; if (R->d[RO_SP] == R->dv) s += 0.4f; if (R->d[RO_C7] <= R->dv) s += 0.5f; if (R->d[RO_C5] <= R->dv) s += 0.3f; if (R->d[RO_HY] <= R->dv) s += 0.3f; return s; }
static float evalState(const Pol *P, const G *g, int p, const Hand *h, const Ctx *C, int dist, Best *b) {
  featV(g, p, h, C, dist, P->CA, b->x, &b->R); b->has = 1; if (P->heur) return hScore(&b->R, C, 0, h);
  float h1[VH1], h2[VH2], o[VOUT]; fwdV(&P->N->v, b->x, h1, h2, o); return evOf(o, b->pr, b->val); }
// 14 張（或吃碰後）挑一張打。回傳最好的；all 可拿到每張的分數（檢討用）
typedef struct { u8 t; float q, risk, pd; float pr[5], val[4]; u8 d, n; } Row;
static int bestDiscard(const Pol *P, const G *g, int p, Hand *h, const Ctx *C, const u8 *ban, int nban, Best *best, Row *rows, int explore) {
  int cand[14], n = 0; int dd[34], mind = 99; u32 k[4]; mkKeys(h->c, k);
  for (int t = 0; t < 34; t++) if (h->c[t]) { int bad = 0; for (int i = 0; i < nban; i++) if (ban[i] == t) bad = 1; if (bad) continue; cand[n++] = t; h->c[t]--; k[suitOf(t)] -= P5[rk(t)]; dd[t] = distAny(h->c, k, h->nm); k[suitOf(t)] += P5[rk(t)]; h->c[t]++; if (dd[t] < mind) mind = dd[t]; }
  if (!n) return 0; float thr = 0; for (int o = 0; o < 4; o++) if (o != p && C->pt[o] > thr) thr = C->pt[o]; int lim = rows ? 99 : P->fast ? mind + h->open + (thr > 0.4f) : mind + (h->open ? 2 : 1) + (thr > 0.25f ? 2 : 0);
  float bq = -1e9f, qs[14]; int nb = 0, idx[14]; Best tmp; best->has = 0; float qbest = -1e9f; int m = 0;
  for (int i = 0; i < n; i++) { int t = cand[i]; if (dd[t] > lim) continue; h->c[t]--; h->n--; float v = evalState(P, g, p, h, C, 3, &tmp); h->c[t]++; h->n++;
    float q = P->heur ? v + (t >= 27 ? 0.02f : 0) + rflt(P->rng) * 0.01f : -C->risk[t] + (1 - C->pdeal[t]) * v; tmp.a.a = A_DISCARD; tmp.a.t = t; tmp.q = q; tmp.risk = C->risk[t]; qs[m] = q; idx[m++] = t; nb++;
    if (rows) { Row *r = &rows[nb - 1]; r->t = t; r->q = q; r->risk = C->risk[t]; r->pd = C->pdeal[t]; memcpy(r->pr, tmp.pr, sizeof r->pr); memcpy(r->val, tmp.val, sizeof r->val); r->d = tmp.R.dv; r->n = tmp.R.nv > 255 ? 255 : tmp.R.nv; }
    if (q > bq) { bq = q; *best = tmp; } }
  qbest = bq;
  if (explore && P->eps > 0 && m > 1 && rflt(P->rng) < P->eps) { float s = 0, w[14]; for (int i = 0; i < m; i++) { float d = (qs[i] - qbest) / P->tau; w[i] = d < -12 ? 0 : EXPF(d); s += w[i]; } float r = rflt(P->rng) * s; int pick = 0; for (int i = 0; i < m; i++) { r -= w[i]; if (r <= 0) { pick = i; break; } }
    if (idx[pick] != best->a.t) { int t = idx[pick]; h->c[t]--; h->n--; evalState(P, g, p, h, C, 3, best); h->c[t]++; h->n++; best->a.a = A_DISCARD; best->a.t = t; best->risk = C->risk[t]; } best->q = qbest; }
  return nb; }
// 多想一步：下一次摸到每種牌之後，照同一套分數打最好的那張，取平均（聽牌時另外加上這一圈胡到別人的機會）
static float lookV(const Pol *P0, const G *g, int p, const Hand *h, const Ctx *C, int dist) {
  Pol P = *P0; P.eps = 0; P.fast = 1; P.beta = 0; G z = *g; z.left -= dist + 1; if (z.left < 0) return 0; int N = 0; for (int t = 0; t < 34; t++) N += C->u[t]; if (!N) return 0;
  int dl = p == g->dealer; const TInfo ti = *tenInfo(P.CA, h->c, h->m, h->nm, seatW(g, p), g->roundW, dl); float pr = 0, rv = 0, db = dbonus(g), W = 0; for (int i = 0; i < ti.n; i++) if (ti.fr[i]) { int u = C->u[ti.t[i]]; W += u; rv += u * (ti.fr[i] + h->fl + (dl ? db : db / 3)); }
  if (W > 0) { rv /= W; pr = 1; for (int i = 0; i < dist; i++) pr *= 1 - 0.9f * W / N; pr = 1 - pr; }
  float s = 0; Ctx D = *C; for (int t = 0; t < 34; t++) { int u = C->u[t]; if (!u) continue; float v = -1e9f; for (int i = 0; i < ti.n; i++) if (ti.t[i] == t && ti.ft[i]) v = 3 * (ti.ft[i] + h->fl) + (dl ? 3 * db : db);
    if (v < -1e8f) { Hand y = *h; y.c[t]++; y.n++; D.u[t]--; Best b; b.q = 0; bestDiscard(&P, &z, p, &y, &D, 0, 0, &b, 0, 0); v = b.q; D.u[t]++; } s += u * v; }
  return pr * rv + (1 - pr) * s / N; }
#define LK_D 0.8f
static void refineRows(const Pol *P, const G *g, int p, const Hand *h0, const Ctx *C, Row *rows, int n) { // rows 依原分數；只重算差不多的前幾名
  int o[14]; for (int i = 0; i < n; i++) { int j = i; while (j > 0 && rows[o[j - 1]].q < rows[i].q) { o[j] = o[j - 1]; j--; } o[j] = i; } int k = 0; while (k < n && k < 4 && rows[o[k]].q > rows[o[0]].q - LK_D) k++; if (k < 2) return;
  float V[4], L[4], off = 0; for (int i = 0; i < k; i++) { Row *r = &rows[o[i]]; V[i] = (r->q + r->risk) / (1 - r->pd + 1e-6f); Hand y = *h0; y.c[r->t]--; y.n--; L[i] = lookV(P, g, p, &y, C, 3); off += V[i] - L[i]; } off /= k;
  for (int i = 0; i < k; i++) { Row *r = &rows[o[i]]; r->q = -r->risk + (1 - r->pd) * ((1 - P->beta) * V[i] + P->beta * (L[i] + off)); } }
static Best chooseSelf(const Pol *P, const G *g, Row *rows, int *nrows) {
  int p = g->cur; Best b; b.has = 0; ScoreOut so; if (g->drawn != NONE && canTsumo(g, p, &so)) { b.a.a = A_TSUMO; b.a.t = g->drawn; b.q = 99; return b; }
  Ctx C; mkCtx(g, p, P->heur ? 0 : P->N, &C); Hand h = g->h[p]; int nr; if (P->beta > 0 && !P->heur) { Row rr[14]; nr = bestDiscard(P, g, p, &h, &C, g->ban, g->nban, &b, rr, 0); refineRows(P, g, p, &h, &C, rr, nr); int bi = 0; for (int i = 1; i < nr; i++) if (rr[i].q > rr[bi].q) bi = i; if (nr) { b.a.a = A_DISCARD; b.a.t = rr[bi].t; b.q = rr[bi].q; b.has = 0; } } else nr = bestDiscard(P, g, p, &h, &C, g->ban, g->nban, &b, rows, 1); if (nrows) *nrows = nr;
  Act ks[8]; int nk = kongOpts(g, p, ks); for (int i = 0; i < nk; i++) { Hand z = g->h[p]; int t = ks[i].t; if (ks[i].a == A_AK) { z.c[t] -= 4; z.n -= 4; z.m[z.nm].type = M_AK; z.m[z.nm++].tile = t; } else { z.c[t]--; z.n--; for (int j = 0; j < z.nm; j++) if (z.m[j].type == M_PON && z.m[j].tile == t) z.m[j].type = M_MK; }
    Best e; float v = evalState(P, g, p, &z, &C, 0, &e); if (P->heur) v += 1.0f; else if (ks[i].a == A_ADDK) v = -C.risk[t] + (1 - C.pdeal[t]) * v; e.q = v; e.a = ks[i]; e.risk = ks[i].a == A_ADDK ? C.risk[t] : 0; if (v > b.q) b = e; }
  return b; }
typedef struct { Act a; float q; u8 dt; } COpt;
static int NORON = 0;
static Best chooseClaim(const Pol *P, const G *g, int p, COpt *co, int *nco) { // 別人打牌（或加槓）時
  Best b; b.has = 0; b.q = 0; b.a.a = A_PASS; b.a.t = 0; ScoreOut so; int t = g->phase == PH_ROB ? g->robT : g->lastD; int f = NORON ? 0 : canRon(g, p, t, &so); if (nco) *nco = 0; if (f) { if (P->skip > 0 && !P->heur && g->phase != PH_ROB && g->left > 6) { // 胡這張 vs 不胡、繼續等（自摸三家付）
      float R = f + payAdj(g, p, g->lastFrom); Ctx C; mkCtx(g, p, P->N, &C); Best e; float v = evalState(P, g, p, &g->h[p], &C, ((p - g->lastFrom + 4) & 3) - 1, &e); if (v > R * P->skip) { e.a.a = A_PASS; e.a.t = 0; e.q = v; e.risk = 0; return e; } }
    b.a.a = A_RON; b.a.t = t; b.q = 99; return b; }
  if (g->phase == PH_ROB) return b; Act o[8]; int n = claimOpts(g, p, o); if (!n) return b;
  Ctx C; mkCtx(g, p, P->heur ? 0 : P->N, &C); int dist = ((p - g->lastFrom + 4) & 3) - 1; Best ps; float v0 = evalState(P, g, p, &g->h[p], &C, dist, &ps); ps.a = b.a; ps.q = v0; ps.risk = 0; b = ps; int d0 = ps.R.dv; int k = 0; if (co) { co[k].a = ps.a; co[k].q = v0; co[k++].dt = NONE; }
  for (int i = 0; i < n; i++) { Hand h = g->h[p]; applyClaim(&h, o[i], t); Best e; if (o[i].a == A_MK) { float v = evalState(P, g, p, &h, &C, 0, &e); if (P->heur && e.R.dv > d0) v -= 50; e.q = v; e.a = o[i]; if (co) { co[k].a = o[i]; co[k].q = v; co[k++].dt = NONE; } if (v > b.q + (P->heur ? 2 : 0)) b = e; continue; }
    u8 ban[2]; int nb = banOf(o[i], t, ban); if (!bestDiscard(P, g, p, &h, &C, ban, nb, &e, 0, 0)) continue; float v = e.q; if (co) { co[k].a = o[i]; co[k].q = v; co[k++].dt = e.a.t; } if (P->heur) v -= 4.0f; if (v > b.q) { e.q = v; e.a = o[i]; e.has = 0; b = e; } }
  if (nco) *nco = k; return b; }
// 扣手氣：這次摸到的牌，比「牌牆剩下的牌平均」好多少（平均為 0，不影響公平，只減少誤差）
static float drawVal(const Pol *P, const G *g, int p, const Hand *h13, const Ctx *C, int t) {
  int dl = p == g->dealer; const TInfo *ti = tenInfo(P->CA, h13->c, h13->m, h13->nm, seatW(g, p), g->roundW, dl); float db = dbonus(g); for (int i = 0; i < ti->n; i++) if (ti->t[i] == t && ti->ft[i]) return 3 * (ti->ft[i] + h13->fl) + (dl ? 3 * db : db);
  Hand y = *h13; y.c[t]++; y.n++; Ctx D = *C; if (D.u[t]) D.u[t]--; Best b; b.q = 0; bestDiscard(P, g, p, &y, &D, 0, 0, &b, 0, 0); return b.q; }
static float luck(const Pol *P0, const G *g0) { // 剛摸完牌時呼叫
  if (g0->drawn == NONE) return 0; Pol P = *P0; P.eps = 0; P.fast = 1; P.beta = 0; G g = *g0; int p = g.cur, dr = g.drawn; Hand h = g.h[p]; h.c[dr]--; h.n--; g.h[p] = h; Ctx C; mkCtx(&g, p, P.N, &C); C.u[dr] = C.u[dr];
  int cnt[34] = {0}, N = 0; cnt[dr]++; N++; for (int i = g0->wp; i < g0->wt; i++) if (g0->wall[i] < 34) { cnt[g0->wall[i]]++; N++; } float s = 0, v = 0; for (int t = 0; t < 34; t++) if (cnt[t]) { float x = h.c[t] >= 4 ? 0 : drawVal(&P, &g, p, &h, &C, t); if (x > 60) x = 60; s += cnt[t] * x; if (t == dr) v = x; } return v - s / N; }
#endif
