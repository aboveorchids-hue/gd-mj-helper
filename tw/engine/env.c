// 訓練與對打用：同時進行很多桌牌局，把需要神經網路判斷的局面成批交給 PyTorch
#include "heur.h"
#include "belief.h"
#define API __attribute__((visibility("default")))
#define NOUT 10  // 6 種結果＋4 個台數
#define OST 32   // 網路輸出每列 32 個數（牌：0-9 打、10-19 打＋宣告聽、20-22 三家是否聽這張；局面：0-9 這個局面的結果、10-12 三家是否聽牌）
enum { C_ZIMO, C_HU, C_QIANG, C_BEIMO, C_OTHER, C_DRAW };
#define TSC 4.0f // 台數輸出的單位
typedef struct { u8 kind, p, opt; int row; } Ev; // kind 0 打牌 1 槓 2 不叫 3 叫牌後打牌 4 明槓
typedef struct { int slot; float pr[6], m[4]; u8 greedy; } Smp;
typedef struct { float loss, tai, call, ting; u8 on; } Style; // 對手風格：不怕放槍、愛做大牌、愛叫牌、愛宣告
typedef struct { G g; Rate rt; int pol[4]; Style st[4]; Ev ev[32]; int nev; Act opt[4][8]; int nopt[4]; float ron[4]; u8 need[4]; Act dec[4]; Smp s[4][96]; int ns[4]; long job; u8 alive; int rollP, rollC; u8 br; int bp, bslot, bk; long bgen; float bpk, bt2; int mn, wt0; float mq[6], mm[4]; } Env; // bpk、bt2：這張馬上放槍的機率、放槍時平均幾台（網路估）
// 檢查 AI 還有多少進步空間用：把打到一半的局面存下來，再從那裡把看不到的牌重發很多次、每個選項各打到底
typedef struct { G g; Rate rt; int p, nk, d; Act a[5]; float ev[5], rk[5], t2[5]; Belief b; int tg, cl; Act nx[5]; } Snap; // rk：這張馬上放槍的機率（網路估）、t2：放槍時平均幾台
// 分岔：同一個局面，前幾名的選項用同一副牌各打一圈，到我下一次要打牌時用 AI 自己的估價收尾，當作學習目標（雜訊比整盤輸贏小幾十倍）
#define KB 4
typedef struct { G g; Rate rt; int pol[4]; Style st[4]; u8 kind; int p, slot, k; long gen; Act a, dec[4]; float pk, t2; } Br; // kind 0：自己的動作 a；1：叫牌階段照 dec 走；2：同 1，但等叫完、輪到我打牌時才分岔
typedef struct {
  int n, id; Env *e; Cache C; Rng R; float eps, tau, lam, pHeur, pStyle, pOld, boot; int arena; long jobNext, jobStep, jobEnd; u64 seed0; float *res; int *resPol; int npol; int mirror; int polA, polB; int seats; float rSet, rakeSet; int teach;
  u8 *RX, *RG; float *RQ, *RM; short *RH; u64 *RW; u8 *RF; int cap, head; long pushed; u8 *RC; float *RQ2, *RM2, lamO; // RC：三家的手牌＋牌山裡真正還剩幾張（全知評分用）；RQ2、RM2：全知評分的目標
  long hands, win, tsumo, deal, draw, turns, ting; double taiSum; long passRon, ronN;
  Snap *snap; int snapCap, snapN, snapT0, snapT1, snapCl; float snapP; const Snap *roll; int rollW, rollK, rollT, rollMode; // rollMode：0 看不到的牌全部隨機重發；1 照網路的估計補對手手牌、對手用規則型打；2 對手真正的手牌，只重洗牌山；3 同 1 但對手用網路打
 
  int self, nMain, fixD, cv, nd; // nd：分岔（或試打）回到我時，換幾張不同的摸牌來平均
  Br *bq; int bqN, bqCap; float pB; int b0, bcap, bhead; long bpush, bdone; u8 *BN, *BP; short *BH; float *BQ, *BM; long *BG; // 分岔的樣本放在回放區後半（b0 起）
} Shard;
static const float RTAB[10] = {2, 2, 3, 2.5f, 2, 3, 2.5f, 3, 3, 2.5f}, KTAB[10] = {.15f, .15f, .15f, .15f, .15f, .1f, .1f, .1f, .1f, .1f};

static float evOf(const float *o, Rate rt, const Style *st, float *pr, float *val) {
  float mx = o[0]; for (int i = 1; i < 6; i++) if (o[i] > mx) mx = o[i]; float s = 0; for (int i = 0; i < 6; i++) { pr[i] = __builtin_expf(o[i] - mx); s += pr[i]; } for (int i = 0; i < 6; i++) pr[i] /= s;
  for (int i = 0; i < 4; i++) { val[i] = o[6 + i] * TSC; if (val[i] < 0) val[i] = 0; }
  float wl = 1, wt = 1; if (st && st->on) { wl = st->loss; wt = st->tai; }
  return (1 - rt.rake) * (3 * pr[0] * (rt.r + wt * val[0]) + pr[1] * (rt.r + wt * val[1])) - wl * pr[2] * (rt.r + val[2]) - pr[3] * (rt.r + val[3]); }

// 重發我（me）看不到的牌：三家的暗牌和牌山
static void redeal(G *g, int me, Rng *R) { u8 pool[144], fl[8]; int n = 0, nf = 0; for (int i = g->wp; i < g->wt; i++) if (g->wall[i] >= 34) fl[nf++] = g->wall[i]; else pool[n++] = g->wall[i]; for (int o = 0; o < 4; o++) if (o != me) for (int t = 0; t < 34; t++) for (int k = 0; k < g->p[o].c[t]; k++) pool[n++] = t;
  for (int i = n - 1; i > 0; i--) { int j = rndi(R, i + 1); u8 x = pool[i]; pool[i] = pool[j]; pool[j] = x; } int k = 0; for (int o = 0; o < 4; o++) if (o != me) { Pl *q = &g->p[o]; int m = 0; for (int t = 0; t < 34; t++) m += q->c[t]; memset(q->c, 0, 34); while (m--) q->c[pool[k++]]++; }
  for (int i = 0; i < nf; i++) pool[n++] = fl[i]; int w = n - k; for (int i = w - 1; i > 0; i--) { int j = rndi(R, i + 1); u8 x = pool[k + i]; pool[k + i] = pool[k + j]; pool[k + j] = x; } for (int i = 0; i < w; i++) g->wall[g->wp + i] = pool[k + i]; }
static int hitBy(const G *g, int me, int sk, int t) { for (int o = 0; o < 4; o++) if (o != me && o != sk) { const Pl *q = &g->p[o]; if (q->c[t] < 4 && (waitsP(q) >> t & 1)) return 1; } return 0; } // 有沒有人聽 t
static void rollStart(Shard *S, Env *E) { long j = E->job; int K = S->rollK, W = S->rollW, k = j % K, wi = (j / K) % W; long si = j / ((long)W * K); const Snap *z = &S->roll[si]; E->g = z->g; E->rt = z->rt; int md = S->rollMode & 3; for (int p = 0; p < 4; p++) E->pol[p] = md == 1 && p != z->p ? -1 : 0; Rng q = {mix64(S->seed0 + si * 1000003L + wi)}; if (md == 1 || md == 3) { u8 un[34]; unseenOf(&E->g, z->p, un); int kk = k < z->nk ? k : 0; Act a0 = z->cl ? z->nx[kk] : z->a[kk]; for (int tr = 0; tr < 12; tr++) { fillHidden(&E->g, z->p, un, &z->b, &q); if (z->cl && hitBy(&E->g, z->p, z->g.lastF, z->g.lastD)) continue; if (a0.a != A_DISC || !hitBy(&E->g, z->p, -1, a0.t)) break; } } /* 馬上放槍的部分另外用網路估的機率算，這裡只打「沒放槍」的情形 */ else if (md == 2) { u8 *w = E->g.wall + E->g.wp; for (int i = E->g.wt - E->g.wp - 1; i > 0; i--) { int j2 = rndi(&q, i + 1); u8 x = w[i]; w[i] = w[j2]; w[j2] = x; } } else redeal(&E->g, z->p, &q); E->rollP = z->p; E->rollC = 0; int kk = k < z->nk ? k : 0; E->wt0 = E->g.wt; E->mn = 0; if (S->rollMode & 8) fixDraws(&E->g, z->cl ? nextP(z->g.lastF) : nextP(z->p)); if (!z->cl) { doSelf(&E->g, z->a[kk]); return; } Act d[4]; for (int p = 0; p < 4; p++) d[p] = p == z->p ? z->a[kk] : z->a[kk].a == A_PASS && p != z->g.lastF ? heurClaim(&E->g, p, E->rt, &S->C) : (Act){A_PASS, 0, 0}; doClaims(&E->g, d); if (z->nx[kk].a == A_DISC && E->g.phase == PH_TURN && E->g.cur == z->p) doSelf(&E->g, z->nx[kk]); }
static void brPut(Shard *S, int t, int k, long gen, const float *q, const float *m) { if (t < 0 || S->BG[t] != gen) return; memcpy(S->BQ + ((size_t)t * KB + k) * 6, q, 24); memcpy(S->BM + ((size_t)t * KB + k) * 4, m, 16); if (--S->BP[t] == 0) { S->RF[S->b0 + t] = 2; S->bdone++; } }
// 馬上放槍的部分用網路估的機率（很準）直接算進目標，不靠「剛好有人聽這張」的運氣；真的剛好放槍的那一個選項這次就不算（q[0]＝−1）
static void brStart(Shard *S, Env *E) { for (;;) { E->nev = 0; if (!S->bqN) { E->alive = 0; return; } Br *b = &S->bq[--S->bqN]; if (S->cv && b->pk > 0 && hitBy(&b->g, b->p, -1, b->a.t)) { static const float bad[6] = {-1}; brPut(S, b->slot, b->k, b->gen, bad, bad); continue; }
    E->alive = 1; E->g = b->g; E->rt = b->rt; memcpy(E->pol, b->pol, sizeof E->pol); memcpy(E->st, b->st, sizeof E->st); E->bp = b->p; E->bslot = b->slot; E->bk = b->k; E->bgen = b->gen; E->bpk = S->cv ? b->pk : 0; E->bt2 = b->t2; E->wt0 = E->g.wt; E->mn = 0; if (S->fixD) fixDraws(&E->g, b->kind ? nextP(E->g.lastF) : nextP(b->p)); if (b->kind == 0) doSelf(&E->g, b->a); else doClaims(&E->g, b->dec); return; } }
static void brDone(Shard *S, Env *E, const float *q0, const float *m0) { float q[6], m[4], p = E->bpk; for (int i = 0; i < 6; i++) q[i] = (1 - p) * q0[i]; for (int i = 0; i < 4; i++) m[i] = (1 - p) * m0[i]; q[C_QIANG] += p; m[C_QIANG] += p * E->bt2; brPut(S, E->bslot, E->bk, E->bgen, q, m); }
static void startHand(Shard *S, Env *E) {
  if (E->br) { brStart(S, E); return; }
  Rng *R = &S->R; memset(E->ns, 0, sizeof E->ns); E->nev = 0; E->alive = 1; for (int p = 0; p < 4; p++) { E->pol[p] = S->arena ? 0 : S->self; E->st[p] = (Style){1, 1, 0, 0, 0}; }
  if (S->arena) {
    if (S->jobNext >= S->jobEnd) { E->alive = 0; return; } E->job = S->jobNext; S->jobNext += S->jobStep; long d = E->job / S->mirror; int k = E->job % S->mirror; if (S->roll) { rollStart(S, E); return; } Rng q = {mix64(S->seed0 + d * 7919)}; u64 sd = ((u64)rnd32(&q) << 32) | rnd32(&q); int st = 0; while (st < 9 && rndf(&q) < 0.28f) st++; int dl = rndi(&q, 4), rw = rndi(&q, 4), sw = rndi(&q, 4), tb = rndi(&q, 10); E->rt = (Rate){S->rSet > 0 ? S->rSet : RTAB[tb], S->rSet > 0 ? S->rakeSet : KTAB[tb]};
    // seats：A 坐哪幾個位子（位元），每次輪一個位子
    for (int p = 0; p < 4; p++) E->pol[p] = (S->seats >> ((p + k) & 3)) & 1 ? S->polA : S->polB; newHand(&E->g, sd, dl, rw, st, sw); return; }
  int tb = rndi(R, 10); E->rt = (Rate){RTAB[tb], KTAB[tb]}; int st = 0; while (st < 9 && rndf(R) < 0.28f) st++;
  float u = rndf(R); if (u < S->pHeur) { int n = 1 + rndi(R, 2); for (int i = 0; i < n; i++) E->pol[rndi(R, 4)] = -1; } else if (u < S->pHeur + S->pOld) { int n = 1 + rndi(R, 2); for (int i = 0; i < n; i++) E->pol[rndi(R, 4)] = 1; }
  if (S->teach) for (int p = 0; p < 4; p++) if (E->pol[p] >= 0) E->pol[p] = 1; // 老師模式：大家照老師（1 號網路）打，學生只學
  for (int p = 0; p < 4; p++) if (rndf(R) < S->pStyle) { E->st[p] = (Style){0.15f + 1.5f * rndf(R), 0.5f + 1.5f * rndf(R), -0.6f + 1.2f * rndf(R), -0.6f + 1.2f * rndf(R), 1}; }
  u64 sd = ((u64)rnd32(R) << 32) | rnd32(R); int dl = rndi(R, 4), rw = rndi(R, 4), sw = rndi(R, 4); newHand(&E->g, sd, dl, rw, st, sw); }

static void outcome(const G *g, int p, int *c, float *v) { int b = g->payB[p], t = g->payT[p]; *v = 0; if (b >= 2) { *c = C_ZIMO; *v = t / (float)b; } else if (b == 1) { *c = C_HU; *v = t; } else if (b < 0) { int three = g->payB[g->winner] == 3; *c = three ? C_BEIMO : C_QIANG; *v = -t; } else *c = g->res == R_DRAW ? C_DRAW : C_OTHER; if (*v > 40) *v = 40; }
static void finish(Shard *S, Env *E) {
  const G *g = &E->g; if (E->br) { int c; float v, q[6] = {0}, m[4] = {0}; outcome(g, E->bp, &c, &v); q[c] = 1; if (c < 4) m[c] = v; brDone(S, E, q, m); brStart(S, E); return; }
  if (S->arena) { for (int p = 0; p < 4; p++) { S->res[E->job * 4 + p] = payoff(g, p, E->rt.r, E->rt.rake); S->resPol[E->job * 4 + p] = (E->pol[p] & 255) | ((g->winner == p) << 8) | ((g->res == R_TSUMO && g->winner == p) << 9) | ((g->loser == p) << 10) | ((g->winner == p ? MIN(63, g->so.tai) : 0) << 16) | (g->p[p].ting << 11) | (MIN(7, g->p[p].nm) << 12); } }
  S->hands++; S->turns += g->turn; for (int p = 0; p < 4; p++) S->ting += g->p[p].ting; if (g->res == R_DRAW) S->draw++; else { S->win++; S->taiSum += g->so.tai; if (g->res == R_TSUMO) S->tsumo++; }
  if (!S->arena) for (int p = 0; p < 4; p++) { if (!E->ns[p]) continue; int c; float v; outcome(g, p, &c, &v); float q[6] = {0}, m[4] = {0}; q[c] = 1; if (c < 4) m[c] = v;
    float q2[6], m2[4]; memcpy(q2, q, 24); memcpy(m2, m, 16);
    for (int i = E->ns[p] - 1; i >= 0; i--) { Smp *s = &E->s[p][i]; if (s->slot >= 0) { memcpy(S->RQ + s->slot * 6, q, 24); memcpy(S->RM + s->slot * 4, m, 16); if (S->RC) { memcpy(S->RQ2 + s->slot * 6, q2, 24); memcpy(S->RM2 + s->slot * 4, m2, 16); } S->RF[s->slot] = 2; }
      if (S->RC) { float L = s->greedy ? S->lamO : 0; for (int k = 0; k < 6; k++) q2[k] = L * q2[k] + (1 - L) * s->pr[k]; for (int k = 0; k < 4; k++) m2[k] = L * m2[k] + (1 - L) * s->m[k]; }
      float L = s->greedy ? S->lam : 0; for (int k = 0; k < 6; k++) q[k] = L * q[k] + (1 - L) * s->pr[k]; for (int k = 0; k < 4; k++) m[k] = L * m[k] + (1 - L) * s->m[k]; } }
  E->ns[0] = E->ns[1] = E->ns[2] = E->ns[3] = 0; startHand(S, E); }

static int addRow(Shard *S, Env *E, u8 *X, u8 *Gv, short *pol, int *n, int p, const Pl *h, int mode, u64 ban, int drawn, const u8 *un, int kind, int opt) {
  HA a; analyse(&E->g, p, h, mode, ban, un, &S->C, &a, 1); int r = *n; feats(&E->g, p, h, mode, ban, drawn, E->rt, un, &a, X + (size_t)r * 34 * NC, Gv + (size_t)r * NG); pol[r] = E->pol[p]; (*n)++;
  E->ev[E->nev++] = (Ev){kind, p, opt, r}; return r; }
static Pl afterKong(const Pl *h, Act k) { Pl z = *h; int t = k.t; if (k.a == A_AK) { z.c[t] -= 4; z.n -= 4; z.m[z.nm].type = M_AK; z.m[z.nm++].tile = t; } else { z.c[t]--; z.n--; for (int j = 0; j < z.nm; j++) if (z.m[j].type == M_PON && z.m[j].tile == t) z.m[j].type = M_MK; } return z; }

static void putRow(Shard *S, const Env *E, int p, int row, int t, const u8 *X, const u8 *Gv) {
  memcpy(S->RX + (size_t)t * 34 * NC, X + (size_t)row * 34 * NC, 34 * NC); memcpy(S->RG + (size_t)t * NG, Gv + (size_t)row * NG, NG);
  for (int j = 0; j < 3; j++) { int o = (p + 1 + j) & 3; const Pl *q = &E->g.p[o]; u64 w = 0; if (o != E->g.cur || E->g.phase != PH_TURN) { const CEnt *e = ana16(&S->C, q->c, q->nm, hashC(q->c, q->nm)); w = e->mask | (e->d == 1 ? 1ULL << 40 : 0); w |= (u64)e->d << 48; } S->RW[(size_t)t * 3 + j] = w; }
  if (S->RC) { u8 *rc = S->RC + (size_t)t * 136; const G *g = &E->g; for (int j = 0; j < 3; j++) memcpy(rc + j * 34, g->p[(p + 1 + j) & 3].c, 34); int lv[34]; for (int z = 0; z < 34; z++) { lv[z] = 4 - g->vis[z]; for (int o = 0; o < 4; o++) lv[z] -= g->p[o].c[z]; } for (int o = 0; o < 4; o++) for (int i = 0; i < g->p[o].nm; i++) if (g->p[o].m[i].type == M_AK) lv[g->p[o].m[i].tile] = 0; for (int z = 0; z < 34; z++) rc[102 + z] = MAX(0, lv[z]); } }
INL int learner(const Shard *S, const Env *E, int p) { return !S->arena && E->pol[p] == (S->teach ? 1 : S->self) && !E->st[p].on; }
static int putBr(Shard *S, const Env *E, int p, int row, int n, const u8 *X, const u8 *Gv) { int t = S->bhead; S->bhead = (t + 1) % S->bcap; S->RF[S->b0 + t] = 1; S->BP[t] = n; S->BN[t] = n | (E->br ? 16 : 0); /* 16：叫牌分岔來的 */ S->BG[t] = ++S->bpush; putRow(S, E, p, row, S->b0 + t, X, Gv); return t; }
static void pushBr(Shard *S, const Env *E, int p, int kind, Act a, int slot, int k, float pk, float t2) { if (S->bqN >= S->bqCap) { if (slot >= 0) S->BG[slot] = -1; return; } Br *b = &S->bq[S->bqN++]; b->g = E->g; b->rt = E->rt; memcpy(b->pol, E->pol, sizeof b->pol); memcpy(b->st, E->st, sizeof b->st); b->kind = kind; b->p = p; b->slot = slot; b->k = k; b->gen = slot >= 0 ? S->BG[slot] : 0; b->a = a; b->pk = pk; b->t2 = t2; if (kind) { memcpy(b->dec, E->dec, sizeof b->dec); b->dec[p] = a; } }
// 我要打牌的局面：前 KB−1 名加隨機一個，放在同一筆樣本；槓另外一筆
static void branchTurn(Shard *S, const Env *E, int p, const Act *ca, const float *q, const int *hd, const int *rw, int nc, const u8 *X, const u8 *Gv, const float *outT) {
  int sel[KB], n = 0, nd = 0; u8 us[80] = {0}; for (int k = 0; k < nc; k++) nd += hd[k] < 68; for (; n < KB && n < nd; n++) { int x = -1; if (n == KB - 1) { int r = rndi(&S->R, nd - n); for (int k = 0; k < nc; k++) if (hd[k] < 68 && !us[k] && r-- == 0) { x = k; break; } } else for (int k = 0; k < nc; k++) if (hd[k] < 68 && !us[k] && (x < 0 || q[k] > q[x])) x = k; us[x] = 1; sel[n] = x; }
  if (n) { int t = putBr(S, E, p, rw[sel[0]], n, X, Gv); for (int i = 0; i < n; i++) S->BH[t * KB + i] = hd[sel[i]]; for (int i = 0; i < n; i++) { int h = hd[sel[i]]; const float *o = outT + (size_t)rw[sel[i]] * 34 * OST + (h % 34) * OST; float k1 = 1, pp[6], vv[4]; for (int j = 0; j < 3; j++) k1 *= 1 - 1 / (1 + __builtin_expf(-o[20 + j])); evOf(o + (h >= 34 ? 10 : 0), E->rt, 0, pp, vv); pushBr(S, E, p, 0, ca[sel[i]], t, i, 1 - k1, vv[2]); } }
  for (int k = 0; k < nc; k++) if (hd[k] == 68) { int t = putBr(S, E, p, rw[k], 1, X, Gv); S->BH[t * KB] = 68; pushBr(S, E, p, 0, ca[k], t, 0, 0, 0); } }

static void record(Shard *S, Env *E, int p, int row, int head, const float *pr, const float *val, int greedy, const u8 *X, const u8 *Gv) {
  if (E->br || !learner(S, E, p) || E->ns[p] >= 96) return; Smp *s = &E->s[p][E->ns[p]++]; s->greedy = greedy; for (int k = 0; k < 6; k++) s->pr[k] = pr[k]; for (int k = 0; k < 4; k++) s->m[k] = pr[k] * val[k]; s->slot = -1; if (row < 0) return;
  int t = S->head; S->head = (S->head + 1) % S->cap; S->pushed++; S->RF[t] = 1; s->slot = t; S->RH[t] = head; putRow(S, E, p, row, t, X, Gv); }

// 用網路輸出決定動作。outT：[列][34][20]、outV：[列][10]
static void multiDecide(Shard *S, Env *E, const float *outT, const float *outV, const u8 *X);
static void decide(Shard *S, Env *E, const float *outT, const float *outV, const u8 *X, const u8 *Gv) {
  if (E->mn) { multiDecide(S, E, outT, outV, X); return; }
  G *g = &E->g; Rng *R = &S->R; int i = 0; float pr[6], val[4]; const float eps = E->br ? 0 : S->eps;
  if (g->phase == PH_TURN) {
    int p = g->cur; const Style *st = &E->st[p]; Act ca[80]; float q[80]; int hd[80], rw[80], nc = 0, row = E->ev[0].row; const float *o = outT + (size_t)row * 34 * OST; const Pl *h = &g->p[p];
    for (int t = 0; t < 34; t++) if (h->c[t] && !(g->ban >> t & 1)) { ca[nc] = (Act){A_DISC, t, 0}; q[nc] = evOf(o + t * OST, E->rt, st, pr, val); hd[nc] = t; rw[nc++] = row; if (!h->ting && X[(size_t)row * 34 * NC + t * NC + 43]) { ca[nc] = (Act){A_DISC, t, 1}; q[nc] = evOf(o + t * OST + 10, E->rt, st, pr, val) + (st->on ? st->ting : 0); hd[nc] = 34 + t; rw[nc++] = row; } }
    for (i = 1; i < E->nev; i++) { ca[nc] = E->opt[p][E->ev[i].opt]; q[nc] = evOf(outV + (size_t)E->ev[i].row * OST, E->rt, st, pr, val); hd[nc] = 68; rw[nc++] = E->ev[i].row; }
    int b = 0; for (int k = 1; k < nc; k++) if (q[k] > q[b]) b = k; int c = b;
    if (S->roll && S->rollT > 0 && p == E->rollP && ++E->rollC >= S->rollT) { for (int z = 0; z < 4; z++) S->res[E->job * 4 + z] = 0; S->res[E->job * 4 + p] = q[b]; S->resPol[E->job * 4 + p] = 1 << 30; E->nev = 0; startHand(S, E); return; } // 只打到我第 rollT 次輪到，之後用 AI 自己的估價
    if (S->snap && !S->snapCl && S->snapN < S->snapCap && nc > 1 && g->turn >= S->snapT0 && g->turn < S->snapT1 && rndf(R) < S->snapP) { { int tg = 0; for (int z = 0; z < 4; z++) if (z != p && g->p[z].ting) tg++; Snap *z = &S->snap[S->snapN++]; z->tg = tg; z->cl = 0; for (int j = 0; j < 3; j++) { z->b.rd[j] = 1 / (1 + __builtin_expf(-outV[(size_t)row * OST + 10 + j])); for (int t = 0; t < 34; t++) z->b.wt[j][t] = 1 / (1 + __builtin_expf(-o[t * OST + 20 + j])); } z->g = *g; z->rt = E->rt; z->p = p; z->nk = 0; z->d = 9; for (int t = 0; t < 34; t++) if (h->c[t] && !(g->ban >> t & 1)) { u8 cc[34]; memcpy(cc, h->c, 34); cc[t]--; int dd = distC(cc, h->nm); if (dd < z->d) z->d = dd; }
      u8 us[80] = {0}; for (int m = 0; m < 5 && m < nc; m++) { int x = -1; for (int k = 0; k < nc; k++) if (!us[k] && (x < 0 || q[k] > q[x])) x = k; us[x] = 1; z->a[m] = ca[x]; z->ev[m] = q[x]; z->rk[m] = z->t2[m] = 0; if (hd[x] < 68) { float k1 = 1, pp[6], vv[4]; for (int j = 0; j < 3; j++) k1 *= 1 - z->b.wt[j][ca[x].t]; z->rk[m] = 1 - k1; evOf(o + (hd[x] % 34) * OST + (hd[x] >= 34 ? 10 : 0), E->rt, 0, pp, vv); z->t2[m] = vv[2]; } z->nk++; } } }
    if (S->boot > 0) { Act ha = heurTurn(g, E->rt, &S->C); for (int k = 0; k < nc; k++) if (ca[k].a == ha.a && ca[k].t == ha.t && ca[k].x == ha.x) c = k; if (rndf(R) < eps) c = rndi(R, nc); b = c; }
    else if (eps > 0 && rndf(R) < eps && nc > 1) { float w[80], s = 0; for (int k = 0; k < nc; k++) { w[k] = __builtin_expf((q[k] - q[b]) / S->tau); s += w[k]; } float u = rndf(R) * s; for (c = 0; c < nc - 1; c++) { u -= w[c]; if (u <= 0) break; } }
    const float *ob = hd[b] < 68 ? o + (hd[b] % 34) * OST + (hd[b] >= 34 ? 10 : 0) : outV + (size_t)rw[b] * OST; evOf(ob, E->rt, 0, pr, val);
    if (E->br && p == E->bp) { if (E->bslot >= 0) { float m[4]; for (int k = 0; k < 4; k++) m[k] = pr[k] * val[k]; brDone(S, E, pr, m); } else branchTurn(S, E, p, ca, q, hd, rw, nc, X, Gv, outT); brStart(S, E); return; }
    if (S->bq && !E->br && nc > 1 && S->bqN < S->n - S->nMain && learner(S, E, p) && rndf(R) < S->pB) branchTurn(S, E, p, ca, q, hd, rw, nc, X, Gv, outT);
    record(S, E, p, rw[c], hd[c], pr, val, c == b, X, Gv);
    E->nev = 0; doSelf(g, ca[c]); return; }
  // 叫牌／胡
  struct { int p, kind, row; Act a; } nb[12]; int nnb = 0;
  for (int p = 0; p < 4; p++) if (E->need[p]) { const Style *st = &E->st[p]; float q[10]; int kind[10], opt[10], rw[10], nc = 0, bt[10]; int passI = -1;
    for (int k = 0; k < E->nev; k++) { const Ev *e = &E->ev[k]; if (e->p != p) continue; bt[nc] = -1;
      if (e->kind == 2 || e->kind == 4) { q[nc] = evOf(outV + (size_t)e->row * OST, E->rt, st, pr, val); if (e->kind == 4 && st->on) q[nc] += st->call; }
      else { const float *o = outT + (size_t)e->row * 34 * OST; const u8 *x = X + (size_t)e->row * 34 * NC; float b = -1e9f; for (int t = 0; t < 34; t++) if (x[t * NC + 36]) { float v = evOf(o + t * OST, E->rt, st, pr, val); if (v > b) { b = v; bt[nc] = t; } if (x[t * NC + 43]) { v = evOf(o + t * OST + 10, E->rt, st, pr, val); if (v > b) { b = v; bt[nc] = 34 + t; } } } q[nc] = b + (st->on ? st->call : 0); }
      if (e->kind == 2) passI = nc; kind[nc] = e->kind; opt[nc] = e->opt; rw[nc++] = e->row; }
    int isRon = E->ron[p] > -50; if (isRon) { S->ronN++; int want = S->boot <= 0 && q[passI] > E->ron[p], pass = want || (eps > 0 && rndf(R) < eps * 0.5f); if (want) S->passRon++; evOf(outV + (size_t)rw[passI] * OST, E->rt, 0, pr, val);
      if (pass) { if (!want) { memset(pr, 0, sizeof pr); memset(val, 0, sizeof val); pr[C_HU] = 1; val[C_HU] = E->ron[p] / (1 - E->rt.rake) - E->rt.r; } record(S, E, p, rw[passI], 68, pr, val, want, X, Gv); E->dec[p] = (Act){A_PASS, 0, 0}; } else E->dec[p] = (Act){A_RON, 0, 0}; continue; }
    int b = 0; for (int k = 1; k < nc; k++) if (q[k] > q[b]) b = k; int c = b;
    if (S->snap && S->snapCl && S->snapN < S->snapCap && nc > 1 && g->phase == PH_CLAIM && rndf(R) < S->snapP) { Snap *z = &S->snap[S->snapN++]; memset(z, 0, sizeof *z); z->g = *g; z->rt = E->rt; z->p = p; z->cl = 1; z->d = distC(g->p[p].c, g->p[p].nm); for (int o = 0; o < 4; o++) z->tg += o != p && g->p[o].ting; const float *vo = outV + (size_t)rw[passI] * OST, *to = outT + (size_t)rw[passI] * 34 * OST; for (int j = 0; j < 3; j++) { z->b.rd[j] = 1 / (1 + __builtin_expf(-vo[10 + j])); for (int t = 0; t < 34; t++) z->b.wt[j][t] = 1 / (1 + __builtin_expf(-to[t * OST + 20 + j])); }
      u8 us[10] = {0}; for (int m = 0; m < 5 && m < nc; m++) { int x = -1; for (int k = 0; k < nc; k++) if (!us[k] && (x < 0 || q[k] > q[x])) x = k; us[x] = 1; z->a[m] = kind[x] == 2 ? (Act){A_PASS, 0, 0} : E->opt[p][opt[x]]; z->ev[m] = q[x]; z->nk++; if (kind[x] == 3) { int t = bt[x] % 34; z->nx[m] = (Act){A_DISC, t, bt[x] >= 34}; float k1 = 1, pp[6], vv[4]; for (int j = 0; j < 3; j++) k1 *= 1 - z->b.wt[j][t]; z->rk[m] = 1 - k1; evOf(outT + (size_t)rw[x] * 34 * OST + t * OST + (bt[x] >= 34 ? 10 : 0), E->rt, 0, pp, vv); z->t2[m] = vv[2]; } } }
    if (S->boot > 0) { Act ha = heurClaim(g, p, E->rt, &S->C); c = passI; for (int k = 0; k < nc; k++) if (kind[k] != 2 && E->opt[p][opt[k]].a == ha.a && E->opt[p][opt[k]].t == ha.t) c = k; if (rndf(R) < eps) c = rndi(R, nc); b = c; }
    else if (eps > 0 && rndf(R) < eps && nc > 1) { float w[10], s = 0; for (int k = 0; k < nc; k++) { w[k] = __builtin_expf((q[k] - q[b]) / S->tau); s += w[k]; } float u = rndf(R) * s; for (c = 0; c < nc - 1; c++) { u -= w[c]; if (u <= 0) break; } }
    const float *ob = kind[b] == 3 ? outT + (size_t)rw[b] * 34 * OST + (bt[b] % 34) * OST + (bt[b] >= 34 ? 10 : 0) : outV + (size_t)rw[b] * OST; evOf(ob, E->rt, 0, pr, val);
    if (S->bq && !E->br && nc > 1 && S->bqN < S->n - S->nMain && learner(S, E, p) && rndf(R) < S->pB * 0.6f) { int c1 = -1, c2 = -1; for (int k = 0; k < nc; k++) if (kind[k] != 2) { if (c1 < 0 || q[k] > q[c1]) { c2 = c1; c1 = k; } else if (c2 < 0 || q[k] > q[c2]) c2 = k; } nb[nnb].p = p; nb[nnb].kind = 1; nb[nnb].row = rw[passI]; nb[nnb++].a = (Act){A_PASS, 0, 0}; for (int z = 0; z < 2; z++) { int k = z ? c2 : c1; if (k < 0) continue; nb[nnb].p = p; nb[nnb].kind = kind[k] == 4 ? 1 : 2; nb[nnb].row = rw[k]; nb[nnb++].a = E->opt[p][opt[k]]; } }
    if (kind[c] == 2) { record(S, E, p, rw[c], 68, pr, val, c == b, X, Gv); E->dec[p] = (Act){A_PASS, 0, 0}; }
    else { E->dec[p] = E->opt[p][opt[c]]; if (kind[c] == 4) record(S, E, p, rw[c], 68, pr, val, c == b, X, Gv); else if (c != b) record(S, E, p, -1, 0, pr, val, 0, X, Gv); } }
  for (int k = 0; k < nnb; k++) { int p = nb[k].p, bad = 0; for (int o = 0; o < 4; o++) if (o != p && E->dec[o].a == A_RON) bad = 1; if (bad) continue; if (nb[k].kind == 1) { int t = putBr(S, E, p, nb[k].row, 1, X, Gv); S->BH[t * KB] = 68; pushBr(S, E, p, 1, nb[k].a, t, 0, 0, 0); } else pushBr(S, E, p, 2, nb[k].a, -1, 0, 0, 0); }
  E->nev = 0; doClaims(g, E->dec); }

// 輪到我摸牌、這一圈要結束時：同一個局面換 nd 張不同的摸牌各估一次再平均（摸到什麼是最大的雜訊）。每個選項換的牌相同
static void multiEnd(Shard *S, Env *E) { float r = 1.0f / E->mn, q[6], m[4]; for (int k = 0; k < 6; k++) q[k] = E->mq[k] * r; for (int k = 0; k < 4; k++) m[k] = E->mm[k] * r; E->mn = 0; E->nev = 0;
  if (E->br) { brDone(S, E, q, m); brStart(S, E); return; } Rate R = E->rt; int p = E->rollP; for (int z = 0; z < 4; z++) S->res[E->job * 4 + z] = 0; S->res[E->job * 4 + p] = (1 - R.rake) * (3 * (R.r * q[0] + m[0]) + R.r * q[1] + m[1]) - (R.r * q[2] + m[2]) - (R.r * q[3] + m[3]); S->resPol[E->job * 4 + p] = 1 << 30; startHand(S, E); }
static int multiDraw(Shard *S, Env *E, u8 *X, u8 *Gv, short *pol, int *n) {
  G *g = &E->g, g0; int p = g->cur, t0 = g->drawn, lo = g->sm ? g->sb + 16 : g->wp + 4, len = E->wt0 - lo, cnt = 1; u8 alt[8]; alt[0] = t0; if (len < 4) return 0;
  u64 key = mix64(E->br ? (u64)E->bgen * 1315423911ULL + E->bslot : S->seed0 + (u64)(E->job / S->rollK) * 77 + 5); int st = key % len; for (int j = 0; j < len && cnt < S->nd; j++) { int x = lo + (st + j) % len; if (x < g->wt && g->wall[x] < 34) alt[cnt++] = g->wall[x]; } if (cnt < 2) return 0;
  u8 un[34]; unseenOf(g, p, un); E->nev = 0; E->mn = 0; memset(E->mq, 0, sizeof E->mq); memset(E->mm, 0, sizeof E->mm); g0 = *g;
  for (int k = 0; k < cnt; k++) { int t = alt[k]; *g = g0; Pl *z = &g->p[p]; z->c[t0]--; z->c[t]++; g->drawn = t; E->mn++;
    if (canTsumo(g, 0) >= 0) { doTsumo(g); int c; float v; outcome(g, p, &c, &v); E->mq[c] += 1; if (c < 4) E->mm[c] += v; continue; }
    u8 u2[34]; memcpy(u2, un, 34); u2[t0]++; u2[t]--; if (z->ting) g->ban = ~BIT(t); addRow(S, E, X, Gv, pol, n, p, z, MD_TURN, g->ban, t, u2, 5, t);
    if (!z->ting && E->nev < 24) { Act ks[8]; int nk = kongOpts(g, p, ks); for (int i = 0; i < nk; i++) { Pl y = afterKong(z, ks[i]); addRow(S, E, X, Gv, pol, n, p, &y, MD_KONG, 0, NOTILE, u2, 6, 0); } } }
  *g = g0; if (!E->nev) multiEnd(S, E); return 1; }
static void multiDecide(Shard *S, Env *E, const float *outT, const float *outV, const u8 *X) {
  float pr[6], val[4]; int tg = E->g.p[E->g.cur].ting; for (int i = 0; i < E->nev;) { size_t row = E->ev[i].row; const float *o = outT + row * 34 * OST, *bo = 0; const u8 *x = X + row * 34 * NC; float b = -1e9f, v;
    for (int t = 0; t < 34; t++) if (x[t * NC + 36]) { v = evOf(o + t * OST, E->rt, 0, pr, val); if (v > b) b = v, bo = o + t * OST; if (!tg && x[t * NC + 43]) { v = evOf(o + t * OST + 10, E->rt, 0, pr, val); if (v > b) b = v, bo = o + t * OST + 10; } }
    for (i++; i < E->nev && E->ev[i].kind == 6; i++) { const float *u = outV + (size_t)E->ev[i].row * OST; v = evOf(u, E->rt, 0, pr, val); if (v > b) b = v, bo = u; }
    if (!bo) { E->mn--; continue; } evOf(bo, E->rt, 0, pr, val); for (int k = 0; k < 6; k++) E->mq[k] += pr[k]; for (int k = 0; k < 4; k++) E->mm[k] += pr[k] * val[k]; }
  multiEnd(S, E); }

// 往前推進到下一個需要網路判斷的局面，寫好特徵
static void advance(Shard *S, Env *E, u8 *X, u8 *Gv, short *pol, int *n) {
  for (;;) { if (!E->alive) return; G *g = &E->g; if (g->phase == PH_END) { finish(S, E); continue; }
    if (g->phase == PH_TURN) { int p = g->cur; const Pl *h = &g->p[p]; if (E->pol[p] < 0) { doSelf(g, heurTurn(g, E->rt, &S->C)); continue; }
      if (S->nd > 1 && g->drawn != NOTILE && !g->rinshan && ((E->br && E->bslot >= 0 && p == E->bp) || (S->roll && S->rollT > 0 && p == E->rollP && E->rollC + 1 >= S->rollT)) && multiDraw(S, E, X, Gv, pol, n)) { if (E->nev) return; continue; }
      if (canTsumo(g, 0) >= 0) { doTsumo(g); continue; } Act *ks = E->opt[p]; int nk = kongOpts(g, p, ks); if (h->ting) { if (nk || !((S->bq && (E->br ? p == E->bp : learner(S, E, p))) || (S->roll && (S->rollMode & 4) && p == E->rollP))) { doSelf(g, nk ? ks[0] : (Act){A_DISC, g->drawn, 0}); continue; } g->ban = ~BIT(g->drawn); } /* 訓練時：宣告聽牌後的每一輪也估價，分岔才不用打到底 */
      u8 un[34]; unseenOf(g, p, un); E->nev = 0; addRow(S, E, X, Gv, pol, n, p, h, MD_TURN, g->ban, g->drawn, un, 0, 0); for (int i = 0; i < nk; i++) { Pl z = afterKong(h, ks[i]); addRow(S, E, X, Gv, pol, n, p, &z, MD_KONG, 0, NOTILE, un, 1, i); } return; }
    int f = g->phase == PH_ROB ? g->robP : g->lastF, t = g->phase == PH_ROB ? g->robT : g->lastD, any = 0; E->nev = 0;
    for (int j = 1; j < 4; j++) { int p = (f + j) & 3; E->need[p] = 0; E->dec[p] = (Act){A_PASS, 0, 0}; E->ron[p] = -99; if (E->pol[p] < 0) { E->dec[p] = heurClaim(g, p, E->rt, &S->C); continue; }
      ScOut so; int s = winScore(g, p, t, 0, &so); u8 un[34];
      if (s >= 0) { if (g->p[p].ting && 0) { E->dec[p] = (Act){A_RON, 0, 0}; continue; } E->ron[p] = (1 - E->rt.rake) * (E->rt.r + s + dealerTai(g, p, f)); if (drawable(g) < 4 || E->ron[p] > 12) { E->dec[p] = (Act){A_RON, 0, 0}; continue; } unseenOf(g, p, un); Pl z = g->p[p]; z.passW = 1; z.diting = 0; addRow(S, E, X, Gv, pol, n, p, &z, MD_WAIT, 0, NOTILE, un, 2, 0); E->need[p] = 1; any = 1; continue; }
      if (g->phase == PH_ROB) continue; int k = E->nopt[p] = callOpts(g, p, E->opt[p]); if (!k) continue; unseenOf(g, p, un); E->need[p] = 1; any = 1; addRow(S, E, X, Gv, pol, n, p, &g->p[p], MD_WAIT, 0, NOTILE, un, 2, 0);
      for (int i = 0; i < k; i++) { u64 ban; Pl z = afterCall(g, p, E->opt[p][i], &ban); if (E->opt[p][i].a == A_MK) addRow(S, E, X, Gv, pol, n, p, &z, MD_KONG, 0, NOTILE, un, 4, i); else addRow(S, E, X, Gv, pol, n, p, &z, MD_TURN, ban, NOTILE, un, 3, i); } }
    E->need[f] = 0; E->dec[f] = (Act){A_PASS, 0, 0}; if (any) return; doClaims(g, E->dec); } }

API void init_all(void) { buildTables(); initHash(); }
API int dims(int k) { return k == 0 ? NC : k == 1 ? NG : k == 2 ? NOUT : 0; }
API void *shard_new(int nenv, u64 seed, int id) { Shard *S = calloc(1, sizeof *S); S->n = nenv; S->id = id; S->e = calloc(nenv, sizeof(Env)); S->R.s = mix64(seed * 1000003 + id); S->tau = 0.4f; S->lam = 1; return S; }
API void shard_replay(Shard *S, u8 *RX, u8 *RG, float *RQ, float *RM, short *RH, u64 *RW, u8 *RF, int cap) { S->RX = RX; S->RG = RG; S->RQ = RQ; S->RM = RM; S->RH = RH; S->RW = RW; S->RF = RF; S->cap = cap; S->head = 0; }
API void shard_oracle(Shard *S, u8 *RC, float *RQ2, float *RM2, float lamO) { if (RC) { S->RC = RC; S->RQ2 = RQ2; S->RM2 = RM2; } S->lamO = lamO; }
API void shard_params(Shard *S, float eps, float tau, float lam, float pHeur, float pStyle, float pOld, float boot) { S->boot = boot; S->eps = eps; S->tau = tau; S->lam = lam; S->pHeur = pHeur; S->pStyle = pStyle; S->pOld = pOld; }
API void shard_arena(Shard *S, long first, long step, long end, u64 seed0, float *res, int *resPol, int polA, int polB, int seats, int mirror, float r, float rake) { S->arena = 1; S->jobNext = first; S->jobStep = step; S->jobEnd = end; S->seed0 = seed0; S->res = res; S->resPol = resPol; S->polA = polA; S->polB = polB; S->seats = seats; S->mirror = mirror; S->rSet = r; S->rakeSet = rake; S->eps = 0; }
API void shard_start(Shard *S) { for (int i = 0; i < S->n; i++) startHand(S, &S->e[i]); }
// 一步：先用上一批的網路輸出做決定，再寫出下一批局面；回傳列數
API int shard_step(Shard *S, const float *outT, const float *outV, const u8 *X0, const u8 *G0, u8 *X, u8 *Gv, short *pol) { int n = 0; for (int i = 0; i < S->n; i++) { Env *E = &S->e[i]; if (E->br && !E->alive && S->bqN) brStart(S, E); if (!E->alive) continue; if (E->nev) decide(S, E, outT, outV, X0, G0); advance(S, E, X, Gv, pol, &n); } return n; }
API void shard_stats(Shard *S, double *o) { o[0] = S->hands; o[1] = S->win; o[2] = S->tsumo; o[3] = S->draw; o[4] = S->taiSum; o[5] = S->turns; o[6] = S->pushed; o[7] = S->ting; o[8] = S->passRon; o[9] = S->ronN; S->hands = S->win = S->tsumo = S->draw = S->turns = S->ting = S->passRon = S->ronN = S->pushed = 0; S->taiSum = 0; }
API int snap_size(void) { return sizeof(Snap); }
API void shard_snap(Shard *S, Snap *b, int cap, float prob, int t0, int t1) { S->snap = b; S->snapCap = cap; S->snapN = 0; S->snapP = prob; S->snapT0 = t0; S->snapT1 = t1; }
API int shard_snapn(Shard *S) { return S->snapN; }
API void shard_roll(Shard *S, const Snap *r, int W, int K, int rt) { S->roll = r; S->rollW = W; S->rollK = K; S->rollT = rt; }
API void shard_rollmode(Shard *S, int m) { S->rollMode = m; }
API void shard_snapcl(Shard *S, int on) { S->snapCl = on; }
// 統計：三家打過幾張、吃碰幾組、離胡幾張、有沒有宣告聽牌
API void snap_opp(const Snap *s, int *o) { for (int j = 0; j < 3; j++) { const Pl *q = &s->g.p[(s->p + 1 + j) & 3]; o[4 * j] = q->nd; o[4 * j + 1] = q->nm; o[4 * j + 2] = distC(q->c, q->nm); o[4 * j + 3] = q->ting; } }
// 檢查：照估計補牌一次，回傳三家離胡幾張、是否聽 t
API void snap_fill(const Snap *s, u64 seed, int *o, u8 *w) { static __thread G g; g = s->g; Rng q = {mix64(seed)}; u8 un[34]; unseenOf(&g, s->p, un); fillHidden(&g, s->p, un, &s->b, &q); for (int j = 0; j < 3; j++) { const Pl *h = &g.p[(s->p + 1 + j) & 3]; int d = o[j] = distC(h->c, h->nm); u64 m = d == 1 ? waitsP(h) : 0; for (int t = 0; t < 34; t++) w[j * 34 + t] = m >> t & 1; } }
API void snap_waits(const Snap *s, float *b, u8 *w) { for (int j = 0; j < 3; j++) { const Pl *h = &s->g.p[(s->p + 1 + j) & 3]; u64 m = distC(h->c, h->nm) == 1 ? waitsP(h) : 0; for (int t = 0; t < 34; t++) { w[j * 34 + t] = m >> t & 1; b[j * 35 + 1 + t] = s->b.wt[j][t]; } b[j * 35] = s->b.rd[j]; } }
API void snap_info(const Snap *s, int *I, float *F) { I[0] = s->p; I[1] = s->nk; I[2] = s->d; I[3] = s->g.turn; I[4] = s->g.p[s->p].nm; for (int i = 0; i < 5; i++) { I[5 + i] = s->a[i].a | s->a[i].t << 8 | s->a[i].x << 16; F[i] = s->ev[i]; } for (int t = 0; t < 34; t++) I[10 + t] = s->g.p[s->p].c[t]; F[5] = s->rt.r; F[6] = s->rt.rake; for (int i = 0; i < 5; i++) { F[7 + i] = s->rk[i]; F[12 + i] = s->t2[i]; Act a = s->cl ? s->nx[i] : s->a[i]; F[17 + i] = i < s->nk && a.a == A_DISC ? hitBy(&s->g, s->p, -1, a.t) : 0; } F[22] = s->cl; }
// 開啟分岔：前 nMain 桌正常打，其餘的桌專門跑分岔；cap 之後的回放區給分岔用
API void shard_self(Shard *S, int k) { S->self = k; }
API void shard_nd(Shard *S, int n) { S->nd = n > 8 ? 8 : n; }
API void shard_fixd(Shard *S, int on) { S->fixD = on & 1; S->cv = on >> 1 & 1; }
API void shard_branch(Shard *S, int nMain, float pB, int cap0, int bcap) { S->nMain = nMain; S->pB = pB; if (!S->bq) { S->bqCap = 4096; S->bq = malloc(sizeof(Br) * S->bqCap); S->BN = calloc(bcap, 1); S->BP = calloc(bcap, 1); S->BH = calloc(bcap * KB, 2); S->BQ = calloc((size_t)bcap * KB * 6, 4); S->BM = calloc((size_t)bcap * KB * 4, 4); S->BG = calloc(bcap, sizeof(long)); } S->bqN = 0; S->cap = cap0; S->b0 = cap0; S->bcap = bcap; S->head = 0; S->bhead = 0; for (int i = 0; i < S->n; i++) S->e[i].br = i >= nMain; }
API void shard_bstats(Shard *S, double *o) { o[0] = S->bdone; o[1] = S->bqN; S->bdone = 0; }
API void shard_teach(Shard *S, int on) { S->teach = on; }
API void shard_free(Shard *S) { free(S->e); free(S); }
