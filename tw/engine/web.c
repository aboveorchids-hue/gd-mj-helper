// 網頁用（wasm）：給建議、檢討、練習桌。牌局規則、特徵、網路都和訓練時同一份
#define WASM 1
#include "heur.h"
#include "netw.h"
#include "belief.h"
#define EX(n) __attribute__((export_name(#n))) n
void *memcpy(void *d, const void *s, size_t n) { u8 *a = d; const u8 *b = s; while (n--) *a++ = *b++; return d; }
void *memset(void *d, int c, size_t n) { u8 *a = d; while (n--) *a++ = c; return d; }
int memcmp(const void *a, const void *b, size_t n) { const u8 *x = a, *y = b; for (; n--; x++, y++) if (*x != *y) return *x - *y; return 0; }
float expf(float x) { if (x < -80) return 0; if (x > 80) x = 80; float y = x * 1.44269504f; int i = (int)(y < 0 ? y - 1 : y); float f = y - i; float p = 1 + f * (.69314718f + f * (.24022651f + f * (.05550411f + f * (.00961813f + f * (.00133336f + f * .000154f))))); union { int i; float f; } u = {(i + 127) << 23}; return p * u.f; }
#define MAXN 3
static WNet NT[MAXN]; static int nNet, TTA = 1; static Cache CA; static G g; static i32 IO[4096]; static float FO[8192]; static Rate RT = {2, .15f};
i32 *EX(io)(void) { return IO; } float *EX(fo)(void) { return FO; } float *EX(netp)(int k) { return NT[k].p; }
void EX(init)(void) { buildTables(); initHash(); }
int EX(netset)(int k, int H, int L, int HG) { int n = netwInit(&NT[k], H, L, HG); if (k + 1 > nNet) nNet = k + 1; return n; }
void EX(nets)(int n, int tta) { nNet = n; TTA = tta; }
void EX(rate)(float r, float rake) { RT.r = r; RT.rake = rake; }

// ---- 網路：幾個網路、幾種左右翻轉平均 ----
#define TSC 4.0f
INL int flT(int t, int f) { return t < 27 && (f >> (t / 9) & 1) ? t / 9 * 9 + 8 - t % 9 : t; }
static u8 X1[34 * NC], X2[34 * NC], G1[NG]; static float o1[34 * OUTN] __attribute__((aligned(16))), v1[OUTN] __attribute__((aligned(16)));
static void evalNet(float *oT, float *oV) { // X1、G1 → oT[34][32]、oV[32]
  int c = 0; memset(oT, 0, 34 * OUTN * 4); memset(oV, 0, OUTN * 4);
  for (int k = 0; k < nNet; k++) for (int z = 0; z < TTA; z++) { int f = TTA == 2 ? z * 7 : TTA == 4 ? (z == 0 ? 0 : z == 1 ? 7 : z == 2 ? 1 : 6) : z; const u8 *x = X1; if (f) { for (int t = 0; t < 34; t++) memcpy(X2 + flT(t, f) * NC, X1 + t * NC, NC); x = X2; } forwardW(&NT[k], x, G1, o1, v1); for (int t = 0; t < 34; t++) { const float *u = o1 + flT(t, f) * OUTN; for (int j = 0; j < OUTN; j++) oT[t * OUTN + j] += u[j]; } for (int j = 0; j < OUTN; j++) oV[j] += v1[j]; c++; }
  float s = 1.0f / c; for (int i = 0; i < 34 * OUTN; i++) oT[i] *= s; for (int i = 0; i < OUTN; i++) oV[i] *= s; }
static float evOf(const float *o, Rate rt, float *pr, float *val) {
  float mx = o[0]; for (int i = 1; i < 6; i++) if (o[i] > mx) mx = o[i]; float s = 0; for (int i = 0; i < 6; i++) { pr[i] = expf(o[i] - mx); s += pr[i]; } for (int i = 0; i < 6; i++) pr[i] /= s;
  for (int i = 0; i < 4; i++) { val[i] = o[6 + i] * TSC; if (val[i] < 0) val[i] = 0; }
  return (1 - rt.rake) * (3 * pr[0] * (rt.r + val[0]) + pr[1] * (rt.r + val[1])) - pr[2] * (rt.r + val[2]) - pr[3] * (rt.r + val[3]); }
static float sg(float x) { return 1 / (1 + expf(-x)); }

typedef struct { Act a; float ev, pr[6], val[4]; int d; float U; u64 um; float risk, tr, E2; Act nx; } Opt; // nx：叫牌之後最好的打法
static Opt OP[96]; static int nOP; static float OT[34 * OUTN], OV[OUTN]; static float WAITP[3][34], READYP[3]; static HA H1;
static Pl afterKong(const Pl *h, Act k) { Pl z = *h; int t = k.t; if (k.a == A_AK) { z.c[t] -= 4; z.n -= 4; z.m[z.nm].type = M_AK; z.m[z.nm++].tile = t; } else { z.c[t]--; z.n--; for (int j = 0; j < z.nm; j++) if (z.m[j].type == M_PON && z.m[j].tile == t) z.m[j].type = M_MK; } return z; }
static void row(const G *q, int p, const Pl *h, int mode, u64 ban, int drawn, const u8 *un, HA *a) { analyse(q, p, h, mode, ban, un, &CA, a, 1); feats(q, p, h, mode, ban, drawn, RT, un, a, X1, G1); evalNet(OT, OV); }
static void oppInfo(void) { for (int j = 0; j < 3; j++) { READYP[j] = sg(OV[10 + j]); for (int t = 0; t < 34; t++) WAITP[j][t] = sg(OT[t * OUTN + 20 + j]); } }
static float riskOf(int t) { float k = 1; for (int j = 0; j < 3; j++) k *= 1 - WAITP[j][t]; return 1 - k; }
static Opt *addO(Act a) { Opt *o = &OP[nOP++]; memset(o, 0, sizeof *o); o->a = a; o->d = -1; return o; }
// p 在 q 這個局面要打哪張（或槓、自摸）：選項寫到 OP，回傳最好的編號
static int thinkTurn(const G *q, int p, int info) {
  nOP = 0; const Pl *h = &q->p[p]; ScOut so; int zs = q->drawn == NOTILE ? -1 : canTsumo(q, &so), best = 0; Act ks[8]; int nk = kongOpts(q, p, ks); u8 un[34]; unseenOf(q, p, un);
  if (zs >= 0) { Opt *o = addO((Act){A_TSUMO, q->drawn, 0}); float s = 0; for (int i = 0; i < 4; i++) if (i != p) s += RT.r + zs + dealerTai(q, p, i); o->ev = s * (1 - RT.rake); o->pr[0] = 1; o->val[0] = zs; o->d = 0; if (!info) return 0; }
  if (h->ting) { for (int i = 0; i < nk; i++) { Opt *o = addO(ks[i]); o->ev = .1f; } addO((Act){A_DISC, q->drawn, 0}); return 0; }
  row(q, p, h, MD_TURN, q->ban, q->drawn, un, &H1); oppInfo();
  for (int t = 0; t < 34; t++) if (h->c[t] && !(q->ban >> t & 1)) for (int x = 0; x <= (H1.da[t] == 1); x++) { Opt *o = addO((Act){A_DISC, t, x}); o->ev = evOf(OT + t * OUTN + 10 * x, RT, o->pr, o->val); o->d = H1.da[t]; o->U = H1.U[t]; o->um = H1.um[t]; o->tr = H1.tr[t]; o->E2 = H1.E2[t]; o->risk = riskOf(t); }
  for (int i = 0; i < nk; i++) { Pl z = afterKong(h, ks[i]); HA a; row(q, p, &z, MD_KONG, 0, NOTILE, un, &a); Opt *o = addO(ks[i]); o->ev = evOf(OV, RT, o->pr, o->val); o->d = a.d; o->U = a.U[0]; o->um = a.um[0]; }
  for (int i = 1; i < nOP; i++) if (OP[i].ev > OP[best].ev) best = i; return zs >= 0 ? 0 : best; }
// 別人打出一張（或補槓）時 p 要不要叫。mask：允許哪些（位元 1 吃 2 碰 4 槓 8 胡；15＝全部）
static int thinkClaim(const G *q, int p, int mask) {
  nOP = 0; int rob = q->phase == PH_ROB, f = rob ? q->robP : q->lastF, t = rob ? q->robT : q->lastD, best = 0; ScOut so; int s = mask & 8 ? winScore(q, p, t, 0, &so) : -1; u8 un[34]; unseenOf(q, p, un); Pl z = q->p[p]; if (s >= 0) { z.passW = 1; z.diting = 0; }
  HA a; row(q, p, &z, MD_WAIT, 0, NOTILE, un, &a); oppInfo(); { Opt *o = addO((Act){A_PASS, 0, 0}); o->ev = evOf(OV, RT, o->pr, o->val); o->d = a.d; o->U = a.U[0]; o->um = a.um[0]; o->tr = a.tr[0]; }
  if (s >= 0) { Opt *o = addO((Act){A_RON, t, 0}); o->ev = (1 - RT.rake) * (RT.r + s + dealerTai(q, p, f)); o->pr[1] = 1; o->val[1] = s; o->d = 0; return (drawable(q) < 4 || o->ev > 12 || o->ev >= OP[0].ev) ? 1 : 0; }
  if (rob) return 0; Act c[8]; int k = callOpts(q, p, c);
  for (int i = 0; i < k; i++) { int m = c[i].a == A_CHI ? 1 : c[i].a == A_PON ? 2 : 4; if (!(mask & m)) continue; u64 ban; Pl y = afterCall(q, p, c[i], &ban); Opt *o;
    if (c[i].a == A_MK) { row(q, p, &y, MD_KONG, 0, NOTILE, un, &a); o = addO(c[i]); o->ev = evOf(OV, RT, o->pr, o->val); o->d = a.d; o->U = a.U[0]; o->um = a.um[0]; }
    else { row(q, p, &y, MD_TURN, ban, NOTILE, un, &a); o = addO(c[i]); o->ev = -1e9f; for (int d = 0; d < 34; d++) if (y.c[d] && !(ban >> d & 1)) for (int x = 0; x <= (a.da[d] == 1); x++) { float pr[6], v[4], e = evOf(OT + d * OUTN + 10 * x, RT, pr, v); if (e > o->ev) { o->ev = e; memcpy(o->pr, pr, 24); memcpy(o->val, v, 16); o->nx = (Act){A_DISC, d, x}; o->d = a.da[d]; o->U = a.U[d]; o->um = a.um[d]; o->tr = a.tr[d]; } } } }
  for (int i = 1; i < nOP; i++) if (OP[i].ev > OP[best].ev) best = i; return best; }
static int putOpts(int best) { // FO：每個選項 28 個數；IO[3000..]：有用的牌
  for (int i = 0; i < nOP; i++) { const Opt *o = &OP[i]; float *f = FO + i * 28; f[0] = o->a.a; f[1] = o->a.t; f[2] = o->a.x; f[3] = o->ev; for (int k = 0; k < 6; k++) f[4 + k] = o->pr[k]; for (int k = 0; k < 4; k++) f[10 + k] = o->val[k]; f[14] = o->d; f[15] = o->U; f[16] = o->risk; f[17] = o->tr; f[18] = o->E2; f[19] = o->nx.a; f[20] = o->nx.t; f[21] = o->nx.x; IO[3000 + 2 * i] = (u32)o->um; IO[3001 + 2 * i] = (u32)(o->um >> 32); }
  float *f = FO + 96 * 28; for (int j = 0; j < 3; j++) { f[j] = READYP[j]; for (int t = 0; t < 34; t++) f[3 + j * 34 + t] = WAITP[j][t]; } IO[2999] = best; return nOP; }

// ---- 由牌譜重建牌局：IO＝[莊,圈風,連,我的門風,剩幾張,事件數, 事件×4…]，手牌在 IO[2000..2033]、摸到的牌 IO[2034]（−1 沒有）、過水中 IO[2035] ----
enum { E_FL, E_D, E_CHI, E_PON, E_MK, E_AK, E_ADDK };
static void pubD(G *q, int p, int t, int ting) { Pl *h = &q->p[p]; if (ting && !h->ting) { h->ting = 1; h->tingAt = h->nd; h->diting = h->nd == 0 && h->nm == 0; } if (!h->ting || h->tingAt == h->nd) for (int z = 0; z < 34; z++) h->ps[z] *= 0.75f; h->ps[t] = 1; if (h->nd < MAXD) { h->d[h->nd] = t; h->dc[h->nd] = 0; h->dt[h->nd] = q->turn; h->nd++; } q->turn++; q->vis[t]++; h->lastOwn = t; h->passP = 0; q->lastD = t; q->lastF = p; q->drawn = NOTILE; q->ban = 0; q->phase = PH_CLAIM; q->cur = p; }
static void settlePass(G *q) { if (q->phase != PH_CLAIM) return; for (int i = 1; i < 4; i++) q->p[(q->lastF + i) & 3].ps[q->lastD] = 1; q->phase = PH_TURN; } // 沒有人胡
void EX(load)(void) {
  memset(&g, 0, sizeof g); g.dealer = IO[0]; g.rw = IO[1]; g.streak = IO[2]; g.sw0 = IO[3]; int left = IO[4], n = IO[5]; g.drawn = g.robT = g.lastD = NOTILE; g.lastF = g.robP = g.winner = g.loser = -1; for (int p = 0; p < 4; p++) g.p[p].lastOwn = NOTILE; g.phase = PH_TURN; g.cur = g.dealer;
  for (int i = 0; i < n; i++) { const i32 *e = IO + 6 + 4 * i; int k = e[0], p = e[1], t = e[2], x = e[3]; Pl *h = &g.p[p];
    if (k == E_FL) { h->fl |= 1 << t; continue; } if (k == E_D) { settlePass(&g); pubD(&g, p, t, x); continue; }
    settlePass(&g); int f = g.lastF; g.cur = p; g.drawn = NOTILE;
    if (k == E_CHI) { int c = x; for (int j = 0; j < 3; j++) if (t + j != c) g.vis[t + j]++; h->m[h->nm].type = M_CHI; h->mfrom[h->nm] = 3; h->m[h->nm++].tile = t; if (f >= 0 && g.p[f].nd) g.p[f].dc[g.p[f].nd - 1] = 1; g.ban = chiBan(t, c); }
    else if (k == E_PON || k == E_MK) { int m = k == E_PON ? 2 : 3; h->m[h->nm].type = m == 2 ? M_PON : M_MK; h->mfrom[h->nm] = f >= 0 ? (f - p) & 3 : 0; h->m[h->nm++].tile = t; g.vis[t] += m; if (f >= 0 && g.p[f].nd) g.p[f].dc[g.p[f].nd - 1] = 1; if (m == 3) { g.nk++; g.ban = 0; } else g.ban = BIT(t); }
    else if (k == E_AK) { h->m[h->nm].type = M_AK; h->m[h->nm++].tile = t < 0 ? 33 : t; g.nk++; g.ban = 0; if (t < 0) h->m[h->nm - 1].tile = 0; }
    else if (k == E_ADDK) { for (int j = 0; j < h->nm; j++) if (h->m[j].type == M_PON && h->m[j].tile == t) h->m[j].type = M_MK; g.vis[t]++; g.nk++; g.ban = 0; for (int q = 0; q < 4; q++) if (q != p) g.p[q].ps[t] = 1; } }
  Pl *me = &g.p[0]; me->n = 0; for (int t = 0; t < 34; t++) { me->c[t] = IO[2000 + t]; me->n += me->c[t]; } g.drawn = IO[2034] < 0 ? NOTILE : IO[2034]; me->passW = IO[2035]; if (IO[2035]) me->diting = 0;
  if (g.drawn != NOTILE) for (int i = n - 1; i >= 0; i--) { const i32 *e = IO + 6 + 4 * i; if (e[1] != 0 || e[0] == E_D) break; if (e[0] == E_FL && g.turn) g.rinshan = 1; if (e[0] == E_AK || e[0] == E_ADDK || e[0] == E_MK) { g.rinshan = 1; g.mk = e[0] == E_MK; break; } } /* 這張是不是補來的 */ for (int p = 1; p < 4; p++) g.p[p].n = 16 - 3 * g.p[p].nm; g.wp = 0; g.wt = left + RESERVE + g.nk; }
int EX(adviseTurn)(void) { settlePass(&g); g.cur = 0; g.phase = PH_TURN; if (g.drawn != NOTILE) g.ban = 0; return putOpts(thinkTurn(&g, 0, 1)); }
int EX(adviseClaim)(int mask) { g.phase = PH_CLAIM; return putOpts(thinkClaim(&g, 0, mask)); }
int EX(adviseRob)(int p, int t) { settlePass(&g); g.phase = PH_ROB; g.robP = p; g.robT = t; return putOpts(thinkClaim(&g, 0, 8)); }

// ---- 實際打一圈比較：照網路的估計補上對手的手牌，每個選項用同一副牌打到我下一次要打牌，再用網路估價 ----
#define SK 5
typedef struct { Act a, nx; float ev, risk, cost; double s, s2, sd, sd2; int n; } SOpt; // sd：和第一個選項的差
static G S0; static Belief SBF; static SOpt SO[SK]; static int sN, sMe, sClaim; static u8 sUn[34];
static int hitBy(const G *q, int me, int skip, int t) { for (int o = 0; o < 4; o++) if (o != me && o != skip) { const Pl *h = &q->p[o]; if (h->c[t] < 4 && (waitsP(h) >> t & 1)) return 1; } return 0; }
static float leafEV(const G *q, int me) { // 輪到我打牌：網路估價最好的選項
  const Pl *h = &q->p[me]; Act ks[8]; int nk = h->ting ? 0 : kongOpts(q, me, ks); u8 un[34]; unseenOf(q, me, un); HA a; u64 ban = h->ting ? ~BIT(q->drawn) : q->ban; float b = -1e9f, pr[6], v[4]; row(q, me, h, MD_TURN, ban, q->drawn, un, &a);
  for (int t = 0; t < 34; t++) if (h->c[t] && !(ban >> t & 1)) for (int x = 0; x <= (!h->ting && a.da[t] == 1); x++) { float e = evOf(OT + t * OUTN + 10 * x, RT, pr, v); if (e > b) b = e; }
  for (int i = 0; i < nk; i++) { Pl z = afterKong(h, ks[i]); row(q, me, &z, MD_KONG, 0, NOTILE, un, &a); float e = evOf(OV, RT, pr, v); if (e > b) b = e; } return b; }
static float playRound(G *q, int me, int nn) { // nn＝1：對手用網路打（只在檢查時用），0：規則型
  for (int gd = 0; gd < 60; gd++) {
    if (q->phase == PH_END) return payoff(q, me, RT.r, RT.rake);
    if (q->phase == PH_TURN) { int p = q->cur; if (p != me) { doSelf(q, nn ? OP[thinkTurn(q, p, 0)].a : heurTurn(q, RT, &CA)); continue; } if (canTsumo(q, 0) >= 0) { doTsumo(q); continue; } if (q->p[p].ting) { Act ks[8]; int nk = kongOpts(q, p, ks); if (nk) { doSelf(q, ks[0]); continue; } } return leafEV(q, me); }
    int rob = q->phase == PH_ROB, f = rob ? q->robP : q->lastF; Act a[4]; for (int p = 0; p < 4; p++) a[p] = (Act){A_PASS, 0, 0}; for (int j = 1; j < 4; j++) { int p = (f + j) & 3; if (p == me || nn) { Act c[8]; if (winScore(q, p, rob ? q->robT : q->lastD, 0, 0) >= 0 || (!rob && callOpts(q, p, c))) a[p] = OP[thinkClaim(q, p, 15)].a; } else a[p] = heurClaim(q, p, RT, &CA); } doClaims(q, a); }
  return 0; }
// 由剛算完的建議（OP）挑前 k 個選項。claim＝1：叫牌的決定
int EX(sbegin)(int k, int claim) { S0 = g; sMe = claim ? 0 : g.cur; sClaim = claim; unseenOf(&S0, sMe, sUn); memcpy(SBF.rd, READYP, sizeof READYP); memcpy(SBF.wt, WAITP, sizeof WAITP); sN = 0; if (k > SK) k = SK; u8 us[96] = {0};
  for (int i = 0; i < nOP; i++) if (OP[i].a.a == A_TSUMO || OP[i].a.a == A_RON) return 0;
  for (; sN < k && sN < nOP; sN++) { int b = -1; for (int i = 0; i < nOP; i++) if (!us[i] && (b < 0 || OP[i].ev > OP[b].ev)) b = i; us[b] = 1; const Opt *o = &OP[b]; SOpt *z = &SO[sN]; memset(z, 0, sizeof *z); z->a = o->a; z->nx = o->nx; z->ev = o->ev; int t = o->a.a == A_DISC ? o->a.t : (o->a.a == A_CHI || o->a.a == A_PON) ? o->nx.t : -1; z->risk = t >= 0 ? riskOf(t) : 0; z->cost = RT.r + o->val[2]; }
  return sN < 2 ? 0 : sN; }
// 走一個選項、打一圈。q 的暗牌和牌山已經補好
static float runOpt(G *q, const SOpt *z, int nn) {
  if (sClaim) { Act a[4]; for (int p = 0; p < 4; p++) { a[p] = (Act){A_PASS, 0, 0}; if (p == sMe) a[p] = z->a; else if (z->a.a == A_PASS && p != S0.lastF) { Act c[8]; a[p] = !nn ? heurClaim(q, p, RT, &CA) : winScore(q, p, q->lastD, 0, 0) >= 0 || callOpts(q, p, c) ? OP[thinkClaim(q, p, 15)].a : a[p]; } } doClaims(q, a); if (z->nx.a == A_DISC && q->phase == PH_TURN && q->cur == sMe && q->drawn == NOTILE) doSelf(q, z->nx); }
  else doSelf(q, z->a);
  return playRound(q, sMe, nn); }
INL int tileOf(const SOpt *z) { return z->a.a == A_DISC ? z->a.t : z->nx.a == A_DISC ? z->nx.t : -1; }
static void addV(SOpt *z, float v, float v0) { z->n++; z->s += v; z->s2 += v * v; z->sd += v - v0; z->sd2 += (v - v0) * (v - v0); }
static void putS(const SOpt *S, float *f) { for (int i = 0; i < sN; i++, f += 10) { const SOpt *z = &S[i]; f[0] = z->a.a; f[1] = z->a.t; f[2] = z->a.x; f[3] = z->ev; f[4] = z->n; f[5] = z->s; f[6] = z->s2; f[7] = z->sd; f[8] = z->sd2; f[9] = z->risk; } }
// 每個選項再打 n 次；FO+7000：每個選項 [動作,牌,聽,原本估價,次數,和,平方和,差的和,差的平方和,馬上放槍機率]
void EX(srun)(int n, u32 seed) { static G q; for (int w = 0; w < n; w++) { float v0 = 0; for (int i = 0; i < sN; i++) { SOpt *z = &SO[i]; Rng R = {mix64(((u64)seed << 20) + w)}; int t = tileOf(z);
      for (int tr = 0; tr < 12; tr++) { q = S0; fillHidden(&q, sMe, sUn, &SBF, &R); if (sClaim && hitBy(&q, sMe, S0.lastF, S0.lastD)) continue; if (t < 0 || !hitBy(&q, sMe, -1, t)) break; } // 馬上放槍的部分直接用機率算，不靠運氣
      fixDraws(&q, nextP(sClaim ? S0.lastF : sMe)); float v = runOpt(&q, z, 0); if (t >= 0) v = (1 - z->risk) * v - z->risk * z->cost; if (!i) v0 = v; addV(z, v, v0); } }
  putS(SO, FO + 7000); }
// 檢查用：對手拿真正的手牌、用網路打，只重洗牌山（練習桌的牌局才有真正的手牌）。結果在 FO+7100
void EX(strue)(int n, u32 seed) { static G q; static SOpt ST[SK]; for (int i = 0; i < sN; i++) { ST[i] = SO[i]; ST[i].n = 0; ST[i].s = ST[i].s2 = ST[i].sd = ST[i].sd2 = 0; }
  for (int w = 0; w < n; w++) { float v0 = 0; for (int i = 0; i < sN; i++) { SOpt *z = &ST[i]; Rng R = {mix64(((u64)seed << 20) + w)}; int t = tileOf(z); q = S0; for (int k = q.wt - q.wp - 1; k > 0; k--) { int j = rndi(&R, k + 1); u8 x = q.wall[q.wp + k]; q.wall[q.wp + k] = q.wall[q.wp + j]; q.wall[q.wp + j] = x; }
      int hit = t >= 0 && hitBy(&q, sMe, -1, t); fixDraws(&q, nextP(sClaim ? S0.lastF : sMe)); float v = runOpt(&q, z, 1); if (t >= 0) v += (hit - z->risk) * z->cost; if (!i) v0 = v; addV(z, v, v0); } } // 用估得很準的放槍機率抵掉「剛好放槍」的運氣
  putS(ST, FO + 7100); }

// ---- 練習桌 ----
static G GS[4]; void EX(gsave)(int k) { GS[k] = g; } void EX(grest)(int k) { g = GS[k]; }
void EX(gnew)(u32 a, u32 b, int dl, int rw, int st, int sw) { newHand(&g, ((u64)a << 32) | b, dl, rw, st, sw); }
int EX(gphase)(void) { return g.phase; } int EX(gcur)(void) { return g.cur; }
void EX(gturn)(int a, int t, int x) { doSelf(&g, (Act){a, t, x}); }
void EX(gclaims)(void) { Act a[4]; for (int p = 0; p < 4; p++) a[p] = (Act){IO[2 * p], IO[2 * p + 1], 0}; doClaims(&g, a); }
int EX(gaiTurn)(int p, int heur) { Act a = heur ? heurTurn(&g, RT, &CA) : OP[thinkTurn(&g, p, 0)].a; return a.a | a.t << 8 | a.x << 16; }
// 有沒有任何可以叫的：0 沒有；位元 1 吃 2 碰 4 槓 8 胡
int EX(gcan)(int p) { int f = g.phase == PH_ROB ? g.robP : g.lastF; if (p == f) return 0; int m = winScore(&g, p, g.phase == PH_ROB ? g.robT : g.lastD, 0, 0) >= 0 ? 8 : 0; if (g.phase == PH_CLAIM) { Act c[8]; int k = callOpts(&g, p, c); for (int i = 0; i < k; i++) m |= c[i].a == A_CHI ? 1 : c[i].a == A_PON ? 2 : 4; } return m; }
int EX(gaiClaim)(int p, int heur) { if (!gcan(p)) return 0; if (heur) { Act a = heurClaim(&g, p, RT, &CA); return a.a | a.t << 8; } Act a = OP[thinkClaim(&g, p, 15)].a; return a.a | a.t << 8; }
int EX(gthinkTurn)(void) { return putOpts(thinkTurn(&g, g.cur, 1)); } int EX(gthinkClaim)(int p) { return putOpts(thinkClaim(&g, p, 15)); }
int EX(gdump)(void) { i32 *o = IO; *o++ = g.phase; *o++ = g.cur; *o++ = g.drawn == NOTILE ? -1 : g.drawn; *o++ = g.lastD == NOTILE ? -1 : g.lastD; *o++ = g.lastF; *o++ = g.robT == NOTILE ? -1 : g.robT; *o++ = g.robP; *o++ = drawable(&g); *o++ = (u32)g.ban; *o++ = (u32)(g.ban >> 32); *o++ = g.res; *o++ = g.winner; *o++ = g.loser; *o++ = g.dealer; *o++ = g.rw; *o++ = g.streak; *o++ = g.sw0; *o++ = g.so.tai; *o++ = g.so.n; for (int i = 0; i < 24; i++) { *o++ = g.so.id[i]; *o++ = g.so.v[i]; }
  for (int p = 0; p < 4; p++) { const Pl *q = &g.p[p]; for (int t = 0; t < 34; t++) *o++ = q->c[t]; *o++ = q->nm; for (int i = 0; i < 5; i++) { *o++ = q->m[i].type; *o++ = q->m[i].tile; *o++ = q->mfrom[i]; } *o++ = q->fl; *o++ = q->ting; *o++ = q->tingAt; *o++ = q->passW; *o++ = q->nd; for (int i = 0; i < MAXD; i++) { *o++ = q->d[i]; *o++ = q->dc[i]; } *o++ = g.payB[p]; *o++ = g.payT[p]; } return (int)(o - IO); }
// 算台：IO[2000..] 手牌（含胡的那張）、IO[0]＝副露數、IO[1..]＝(種類,牌)×、IO[20]＝胡的牌、IO[21] 自摸、IO[22] 門風、IO[23] 圈風、IO[24] 花、IO[25] 旗標 → 台數（不含莊連），IO[30..]：項目
int EX(score)(void) { u8 c[34]; Meld m[5]; for (int t = 0; t < 34; t++) c[t] = IO[2000 + t]; for (int i = 0; i < IO[0]; i++) { m[i].type = IO[1 + 2 * i]; m[i].tile = IO[2 + 2 * i]; } u32 k[4]; mkKeys(c, k); if (distK(k, 5 - IO[0])) return -1; ScIn in = {c, m, IO[0], IO[20], IO[21], IO[22], IO[23], IO[24], IO[25], -1}; ScOut so; int s = scoreHand(&in, &so); IO[30] = so.n; for (int i = 0; i < so.n; i++) { IO[31 + 2 * i] = so.id[i]; IO[32 + 2 * i] = so.v[i]; } return s; }
int EX(dist)(int nm) { u8 c[34]; for (int t = 0; t < 34; t++) c[t] = IO[2000 + t]; u32 k[4]; mkKeys(c, k); return distK(k, 5 - nm); }
// 和訓練程式對答案：直接給特徵 → 網路輸出
u8 *EX(fx)(void) { return X1; } u8 *EX(fg)(void) { return G1; } float *EX(ftest)(void) { evalNet(OT, OV); return OT; } float *EX(ftestV)(void) { return OV; }
