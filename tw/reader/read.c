// 讀牌：遊戲視窗縮成 960×720 的 RGBA 畫面 → 每一格是什麼牌、數字、風、莊、聽、按鈕
// 同一份程式編成 wasm（網頁）和一般函式庫（測試）
typedef unsigned char u8; typedef unsigned int u32; typedef unsigned long size_t_;
#ifdef WASM
#define EX(n) __attribute__((export_name(#n))) n
void *memcpy(void *d, const void *s, size_t_ n) { u8 *a = d; const u8 *b = s; while (n--) *a++ = *b++; return d; }
void *memset(void *d, int c, size_t_ n) { u8 *a = d; while (n--) *a++ = c; return d; }
#else
#include <string.h>
#define EX(n) __attribute__((visibility("default"))) n
#endif
#define W 960
#define H 720
#define NS 400      // 最多幾格
#define CW 24
#define CH 32
#define NC_ 44
typedef float f4 __attribute__((vector_size(16)));
#define LD(p) (*(const f4 *)(p))
static u8 IM[W * H * 4] __attribute__((aligned(16)));
static float Q[NS][6];                 // 每格：左上角 (x,y)、往右向量、往下向量
static float PW[60000] __attribute__((aligned(16))); // 權重
static u8 CR[NS][CH * CW * 3]; static float PR[NS][NC_]; static u8 has[NS]; static u8 tmp[CH * CW * 3];
u8 *EX(im)(void) { return IM; } float *EX(quads)(void) { return &Q[0][0]; } float *EX(wts)(void) { return PW; } float *EX(probs)(void) { return &PR[0][0]; } u8 *EX(crops)(void) { return &CR[0][0]; } u8 *EX(tmpc)(void) { return tmp; }
static inline float sqrt_(float x) { return __builtin_sqrtf(x); }

// 取樣：24×32，每格 2×2 點雙線性平均（和訓練時的 samp() 一樣）
static void crop(const float *q, u8 *o) {
  for (int y = 0; y < CH; y++) for (int x = 0; x < CW; x++) { float r = 0, g = 0, b = 0;
    for (int j = 0; j < 2; j++) for (int i = 0; i < 2; i++) { float u = (x * 2 + i + .5f) / (CW * 2), v = (y * 2 + j + .5f) / (CH * 2), X = q[0] + u * q[2] + v * q[4] - .5f, Y = q[1] + u * q[3] + v * q[5] - .5f;
      X = X < 0 ? 0 : X > W - 1.001f ? W - 1.001f : X; Y = Y < 0 ? 0 : Y > H - 1.001f ? H - 1.001f : Y; int x0 = (int)X, y0 = (int)Y; float fx = X - x0, fy = Y - y0; const u8 *a = IM + (y0 * W + x0) * 4, *c = a + W * 4; float w0 = (1 - fx) * (1 - fy), w1 = fx * (1 - fy), w2 = (1 - fx) * fy, w3 = fx * fy;
      r += a[0] * w0 + a[4] * w1 + c[0] * w2 + c[4] * w3; g += a[1] * w0 + a[5] * w1 + c[1] * w2 + c[5] * w3; b += a[2] * w0 + a[6] * w1 + c[2] * w2 + c[6] * w3; }
    *o++ = (u8)(r * .25f); *o++ = (u8)(g * .25f); *o++ = (u8)(b * .25f); } }

// 3×3 卷積＋ReLU＋2×2 取最大。w：[9][ci][co]，後面接 co 個偏移量
static float B0[(CH + 2) * (CW + 2) * 4] __attribute__((aligned(16))), B1[(CH / 2 + 2) * (CW / 2 + 2) * 16] __attribute__((aligned(16))), B2[(CH / 4 + 2) * (CW / 4 + 2) * 32] __attribute__((aligned(16))), B3[(CH / 8) * (CW / 8) * 64] __attribute__((aligned(16)));
// in：(h+2)×(w+2)×ci（四周補 0）；out：(h/2 + 2·po)×(w/2 + 2·po)×co
static void conv(const float *in, int h, int w, int ci, int cs, int co, const float *wt, float *out, int po) {
  int st = (w + 2) * cs, ow = (w / 2 + 2 * po) * co; const float *bi = wt + 9 * ci * co;
  for (int c = 0; c < co; c += 16) for (int y = 0; y < h; y += 2) for (int x = 0; x < w; x += 2) { f4 m0 = {0}, m1 = {0}, m2 = {0}, m3 = {0};
    for (int k = 0; k < 4; k++) { const float *p = in + ((y + (k >> 1)) * st) + (x + (k & 1)) * cs; f4 a = LD(bi + c), b = LD(bi + c + 4), d = LD(bi + c + 8), e = LD(bi + c + 12); const float *q = wt + c;
      for (int i = 0; i < 3; i++) for (int j = 0; j < 3; j++) { const float *r = p + i * st + j * cs; for (int z = 0; z < ci; z++, q += co) { float v = r[z]; f4 s = {v, v, v, v}; a += s * LD(q); b += s * LD(q + 4); d += s * LD(q + 8); e += s * LD(q + 12); } }
#define MX(m, a) m = (f4)(((__typeof__(a > m))a & (a > m)) | ((__typeof__(a > m))m & ~(a > m)))
      MX(m0, a); MX(m1, b); MX(m2, d); MX(m3, e); }
    float *o = out + (y / 2 + po) * ow + (x / 2 + po) * co + c; *(f4 *)o = m0; *(f4 *)(o + 4) = m1; *(f4 *)(o + 8) = m2; *(f4 *)(o + 12) = m3; } }
static float exp_(float x) { if (x < -60) return 0; float y = x * 1.44269504f; int i = (int)(y < 0 ? y - 1 : y); float f = y - i; float p = 1 + f * (.6931472f + f * (.2402265f + f * (.0555041f + f * (.0096181f + f * .0013333f)))); union { int i; float f; } u = {(i + 127) << 23}; return p * u.f; }
static void cnn(const u8 *c, float *pr) {
  float g[CH * CW], m = 0, s = 0; for (int i = 0; i < CH * CW; i++) { g[i] = (c[3 * i] + c[3 * i + 1] + c[3 * i + 2]) / 3.0f; m += g[i]; } m /= CH * CW; for (int i = 0; i < CH * CW; i++) s += (g[i] - m) * (g[i] - m); s = sqrt_(s / (CH * CW - 1)) + 6; float k = 120 / (m + 40); k = k < .6f ? .6f : k > 1.8f ? 1.8f : k;
  for (int y = 0; y < CH; y++) for (int x = 0; x < CW; x++) { int i = y * CW + x; float *o = B0 + ((y + 1) * (CW + 2) + x + 1) * 4; o[0] = (g[i] - m) / s; o[1] = (c[3 * i] - c[3 * i + 1]) / 64.0f * k; o[2] = (c[3 * i + 2] - c[3 * i + 1]) / 64.0f * k; }
  const float *w = PW; conv(B0, CH, CW, 3, 4, 16, w, B1, 1); w += 9 * 3 * 16 + 16; conv(B1, CH / 2, CW / 2, 16, 16, 32, w, B2, 1); w += 9 * 16 * 32 + 32; conv(B2, CH / 4, CW / 4, 32, 32, 64, w, B3, 0); w += 9 * 32 * 64 + 64;
  float mx = -1e9f; const float *bi = w + 768 * NC_; for (int j = 0; j < NC_; j++, w += 768) { f4 a = {0}; for (int i = 0; i < 768; i += 4) a += LD(B3 + i) * LD(w + i); pr[j] = a[0] + a[1] + a[2] + a[3] + bi[j]; if (pr[j] > mx) mx = pr[j]; }
  float t = 0; for (int j = 0; j < NC_; j++) { pr[j] = exp_(pr[j] - mx); t += pr[j]; } for (int j = 0; j < NC_; j++) pr[j] /= t; }

static int runs;
int EX(ran)(void) { int r = runs; runs = 0; return r; }
void EX(reset)(void) { memset(has, 0, sizeof has); }
// 讀第 i 格：回傳最像的類別；畫面和上次幾乎一樣就用上次的結果
int EX(slot)(int i) {
  crop(Q[i], tmp); int d = 0, mxd = 0; if (has[i]) for (int y = 0; y < CH; y += 4) for (int x = 0; x < CW * 3; x += 12) { int e = 0; for (int a = 0; a < 4; a++) for (int b = 0; b < 12; b++) { int z = tmp[(y + a) * CW * 3 + x + b] - CR[i][(y + a) * CW * 3 + x + b]; e += z < 0 ? -z : z; } d += e; if (e > mxd) mxd = e; }
  if (!has[i] || d > 3 * CH * CW * 3 || mxd > 9 * 48) { memcpy(CR[i], tmp, sizeof tmp); has[i] = 1; runs++; cnn(tmp, PR[i]); }
  int b = 0; for (int j = 1; j < NC_; j++) if (PR[i][j] > PR[i][b]) b = j; return b; }
void EX(cnnT)(float *pr) { cnn(tmp, pr); } // 測試用：直接辨識 tmp
void EX(cropT)(int i) { crop(Q[i], tmp); }

// ---- 顏色與範本 ----
static int box(int x0, int y0, int x1, int y1, float *o) { float r = 0, g = 0, b = 0; int n = 0; for (int y = y0; y < y1; y++) for (int x = x0; x < x1; x++) { const u8 *p = IM + (y * W + x) * 4; r += p[0]; g += p[1]; b += p[2]; n++; } o[0] = r / n; o[1] = g / n; o[2] = b / n; return n; }
static float FO[80]; float *EX(fo)(void) { return FO; }
void EX(mean)(int x0, int y0, int x1, int y1) { box(x0, y0, x1, y1, FO); }
// 灰階正規化相關：畫面 (x,y) 開始 w×h 和範本 t（已去平均、除以長度）；在 ±r 內找最好。整塊同一個顏色的（被純色視窗蓋住）不算：浮點誤差會算出很高的假分數
static u8 TB[8000]; static float TF[8000]; u8 *EX(tpl)(void) { return TB; }
void EX(tplInit)(int off, int n) { float m = 0, s = 0; for (int i = 0; i < n; i++) m += TB[off + i]; m /= n; for (int i = 0; i < n; i++) { TF[off + i] = TB[off + i] - m; s += TF[off + i] * TF[off + i]; } s = 1 / sqrt_(s + 1e-6f); for (int i = 0; i < n; i++) TF[off + i] *= s; }
float EX(ncc)(int x, int y, int w, int h, int off, int r, int ch) { float best = -1; const float *t = TF + off; for (int dy = -r; dy <= r; dy++) for (int dx = -r; dx <= r; dx++) { float m = 0, s = 0, c = 0; for (int j = 0; j < h; j++) for (int i = 0; i < w; i++) { const u8 *p = IM + ((y + dy + j) * W + x + dx + i) * 4; float v = ch < 0 ? (p[0] + p[1] + p[2]) / 3.0f : p[ch]; m += v; s += v * v; c += v * t[j * w + i]; } s -= m * m / (w * h); if (s < 4.0f * w * h) continue; float q = c / sqrt_(s + 1); if (q > best) best = q; } return best; }

// ---- 七段數字：剩餘張數 ----
static float yel(float x, float y) { float r = 0, g = 0, b = 0; for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) { const u8 *p = IM + (((int)(y + j)) * W + (int)(x + i)) * 4; r += p[0]; g += p[1]; b += p[2]; } r /= 9; g /= 9; b /= 9; float v = (r < g ? r : g) - b; return v; }
static const u8 SEG[10] = {0x77, 0x24, 0x5d, 0x6d, 0x2e, 0x6b, 0x7b, 0x27, 0x7f, 0x6f}; // a,f,b,g,e,c,d
static int digit(float x0, float *cf) { static const float sx[7] = {7.5f, 2, 13, 7.5f, 2, 13, 7.5f}, sy[7] = {332.5f, 337.5f, 337.5f, 342, 347, 347, 351.5f}; float v[7]; int b = 0; float mn = 999; for (int i = 0; i < 7; i++) { v[i] = yel(x0 + sx[i], sy[i]); if (v[i] > 85) b |= 1 << i; float d = v[i] - 85; d = d < 0 ? -d : d; if (d < mn) mn = d; } *cf = mn; if (!b) return -2; for (int i = 0; i < 10; i++) if (SEG[i] == b) return i; if (b == 0x25) return 7; return -1; }
int EX(left)(void) { float a, b, c; int l = digit(462, &a), r = digit(481, &b), m = digit(471.5f, &c); FO[0] = a; FO[1] = b; FO[2] = c; if (l > 0 && r >= 0) return l * 10 + r; if (m >= 0 && r < 0) return m; return -1; } // 右邊那位讀得出數字、左邊沒有：左半邊被蓋住（46 會看成 1），不能當成個位數

// ---- 找遊戲視窗：用固定不動的點和範本比對 ----
#define FW 400
static u8 FR[FW * FW * 3]; static float PT[1200][5]; static int npt; u8 *EX(fr)(void) { return FR; } float *EX(pts)(void) { return &PT[0][0]; } void EX(npts)(int n) { npt = n; }
// 相關係數。幾乎同一個顏色的地方（網頁的白底）不算：變化太小，浮點誤差會算出大於 1 的假分數。顏色先減 128 再累加，誤差才小
static float corr(float sx, float sxx, float st, float stt, float sxt, int n) { float a = sxx - sx * sx / n, b = stt - st * st / n; return a < 36.0f * n || b <= 0 ? -1 : (sxt - sx * st / n) / sqrt_(a * b); }
// 被別的視窗、通知、泡泡蓋住的點不算：牌桌樣板都是深色的（最亮 R 134、G 169、B 143），比這亮很多的一定不是牌桌。剩不到兩成就當作不是牌桌
#define LITE(r, g, b) ((r) > 190 || (g) > 215 || (b) > 150)
// 深色的視窗（深色模式）也不算：黑到深灰、沒有顏色，而牌桌那一點 t 本來是有顏色的（綠、褐、紫）
static float hi3(const float *v) { float a = v[0] > v[1] ? v[0] : v[1]; return a > v[2] ? a : v[2]; }
static float lo3(const float *v) { float a = v[0] < v[1] ? v[0] : v[1]; return a < v[2] ? a : v[2]; }
static int over(const float *v, const float *t) { if (LITE(v[0], v[1], v[2])) return 1; float a = hi3(v); return a < 62 && a - lo3(v) < 9 && hi3(t) - lo3(t) >= 30; }
static float SH; // 上次 scoreAt 有幾成的點沒被蓋住
static float scoreAt(int fw, int fh, float s, float x0, float y0, int step) { // 三色一起的正規化相關
  float sx = 0, sxx = 0, st = 0, stt = 0, sxt = 0; int n = 0, k = 0; for (int i = 0; i < npt; i += step) { float X = x0 + PT[i][0] * s - .5f, Y = y0 + PT[i][1] * s - .5f; if (X < 0 || Y < 0 || X >= fw - 1 || Y >= fh - 1) { if (X < -1.5f || Y < -1.5f || X > fw + .5f || Y > fh + .5f) continue; X = X < 0 ? 0 : X >= fw - 1 ? fw - 1.01f : X; Y = Y < 0 ? 0 : Y >= fh - 1 ? fh - 1.01f : Y; } int a = (int)X, b = (int)Y; float fx = X - a, fy = Y - b; const u8 *p = FR + (b * fw + a) * 3, *q = p + fw * 3;
    float v[3]; for (int c = 0; c < 3; c++) v[c] = (p[c] * (1 - fx) + p[c + 3] * fx) * (1 - fy) + (q[c] * (1 - fx) + q[c + 3] * fx) * fy; n++; if (over(v, PT[i] + 2)) continue; k++;
    for (int c = 0; c < 3; c++) { float u = v[c] - 128, t = PT[i][2 + c]; sx += u; sxx += u * u; st += t; stt += t * t; sxt += u * t; } }
  SH = n ? (float)k / n : 0; return n * step < npt * 9 / 10 || k * 5 < n ? -1 : corr(sx, sxx, st, stt, sxt, k * 3); }
// 先用三十幾個點、取最近的一格很快看一眼，差太多的位置就不細算（整個畫面找一次快好幾倍）
#define NQ 48
static float QT[NQ][5]; static int nq; static void quick(float s) { nq = 0; int k = npt / 36 > 0 ? npt / 36 : 1; for (int i = k / 2; i < npt && nq < NQ; i += k, nq++) { QT[nq][0] = PT[i][0] * s; QT[nq][1] = PT[i][1] * s; for (int c = 2; c < 5; c++) QT[nq][c] = PT[i][c]; } }
static float glance(int fw, int fh, float x0, float y0) { float sx = 0, sxx = 0, st = 0, stt = 0, sxt = 0; int k = 0; for (int i = 0; i < nq; i++) { int a = (int)(x0 + QT[i][0] + 8) - 8, b = (int)(y0 + QT[i][1] + 8) - 8; a = a < 0 ? 0 : a >= fw ? fw - 1 : a; b = b < 0 ? 0 : b >= fh ? fh - 1 : b; const u8 *p = FR + (b * fw + a) * 3; float e[3] = {p[0], p[1], p[2]}; if (over(e, QT[i] + 2)) continue; k++; for (int c = 0; c < 3; c++) { float v = p[c] - 128, t = QT[i][2 + c]; sx += v; sxx += v * v; st += t; stt += t * t; sxt += v * t; } }
  return k * 5 < nq ? -1 : corr(sx, sxx, st, stt, sxt, k * 3); }
// FR 是整個畫面縮小後的 fw×fh。蓋住一邊時，縮小的、避開那塊的假位置會比真的還像，所以把差很多的幾個位置都交出去，由網頁實際讀讀看。
// 遊戲通常放到最大：大小是最大的（差 6% 以內）自己留 NB 個，不會被縮小的擠掉。
// 回傳幾個，FO[5i..]＝比例（視窗 1 格＝畫面幾格）、左上角、像不像、幾成沒被蓋住；照像不像排（蓋住愈多扣愈多，最多 .12）
#define NC 12
#define NB 5
static float CD[2][NC][5]; static int nc[2]; static const int NM[2] = {NC - NB, NB}; static float big;
static void cand(const float *q) { // 放進名單：和已經有的差不多位置就只留好的
  int z = q[0] >= big, n = nc[z]; float (*C)[5] = CD[z]; for (int i = 0; i < n; i++) { float w = C[i][0] * W, d = q[0] / C[i][0], a = q[1] + q[0] * W / 2 - C[i][1] - w / 2, b = q[2] + q[0] * H / 2 - C[i][2] - C[i][0] * H / 2; if (d > .93f && d < 1.075f && a * a + b * b < w * w * .0036f) { if (C[i][4] >= q[4]) return; for (; i + 1 < n; i++) memcpy(C[i], C[i + 1], 20); n--; break; } }
  if (n == NM[z] && C[n - 1][4] >= q[4]) return; int j = n < NM[z] ? n++ : n - 1; while (j > 0 && C[j - 1][4] < q[4]) { memcpy(C[j], C[j - 1], 20); j--; } memcpy(C[j], q, 20); nc[z] = n; }
int EX(find)(int fw, int fh, float smin, float smax) { float fit = (float)fw / W < (float)fh / H ? (float)fw / W : (float)fh / H; big = .94f * fit; nc[0] = nc[1] = 0;
  for (float s = smin; s <= smax * 1.0001f; s *= 1.03f) { int z = s >= big; float ww = W * s, hh = H * s; quick(s); for (float y = -2; y <= fh - hh + 2; y += 2) for (float x = -2; x <= fw - ww + 2; x += 2) { if (glance(fw, fh, x, y) < .3f) continue; float q[5] = {s, x, y, 0, 0}; float v = scoreAt(fw, fh, s, x, y, 8); if (v <= .3f || (nc[z] == NM[z] && v + .05f <= CD[z][NM[z] - 1][4])) continue; q[3] = scoreAt(fw, fh, s, x, y, 2); q[4] = q[3] - .12f * (1 - SH); if (q[3] > .3f) cand(q); } }
  static float R[NC][5]; int nr = 0; for (int z = 0; z < 2; z++) for (int i = 0; i < nc[z]; i++) memcpy(R[nr++], CD[z][i], 20); nc[0] = nc[1] = 0;
  for (int k = 0; k < nr; k++) { float s = R[k][0], x = R[k][1], y = R[k][2], v = scoreAt(fw, fh, s, x, y, 1), ds = .02f * s, dx = 1.5f; for (int it = 0; it < 60 && dx > .02f; it++) { int im = 0; static const signed char D[8][3] = {{1, 0, 0}, {-1, 0, 0}, {0, 1, 0}, {0, -1, 0}, {0, 0, 1}, {0, 0, -1}, {1, -1, -1}, {-1, 1, 1}}; for (int d = 0; d < 8; d++) { float s1 = s + D[d][0] * ds, x1 = x + D[d][1] * dx - (D[d][0] ? D[d][0] * ds * (d < 6 ? W / 2 : 0) : 0), y1 = y + D[d][2] * dx - (D[d][0] ? D[d][0] * ds * (d < 6 ? H / 2 : 0) : 0); if (d >= 6) { x1 = x; y1 = y; } float w = scoreAt(fw, fh, s1, x1, y1, 1); if (w > v) { v = w; s = s1; x = x1; y = y1; im = 1; } } if (!im) { ds *= .5f; dx *= .5f; } }
    scoreAt(fw, fh, s, x, y, 1); float q[5] = {s, x, y, v, v - .12f * (1 - SH)}; if (v > .2f) cand(q); }
  int n = 0, a = 0, b = 0; while (a < nc[0] || b < nc[1]) { const float *q = b >= nc[1] || (a < nc[0] && CD[0][a][4] > CD[1][b][4]) ? CD[0][a++] : CD[1][b++]; memcpy(FO + 5 * n, q, 16); FO[5 * n + 4] = 1 - (q[3] - q[4]) / .12f; n++; } return n; }
// 目前 IM 和固定點的相似度（判斷是不是在牌桌上）。FO[0]：不算被蓋住的點時有多像，FO[1]：被蓋住幾成
float EX(tableScore)(void) { float a[2][5] = {{0}}; int n = 0, k = 0; for (int i = 0; i < npt; i++) { const u8 *p = IM + ((int)PT[i][1] * W + (int)PT[i][0]) * 4; float e[3] = {p[0], p[1], p[2]}; int ok = !over(e, PT[i] + 2); n++; k += ok; for (int c = 0; c < 3; c++) { float v = p[c] - 128, t = PT[i][2 + c]; for (int z = 0; z <= ok; z++) { a[z][0] += v; a[z][1] += v * v; a[z][2] += t; a[z][3] += t * t; a[z][4] += v * t; } } }
  FO[1] = 1 - (float)k / n; FO[0] = k * 5 < n ? -1 : corr(a[1][0], a[1][1], a[1][2], a[1][3], a[1][4], k * 3); return corr(a[0][0], a[0][1], a[0][2], a[0][3], a[0][4], n * 3); }
