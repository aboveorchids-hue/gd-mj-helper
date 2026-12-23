#include "game.h"
#include <pthread.h>
#include <time.h>
#include <unistd.h>
static double now(void){struct timespec t;clock_gettime(CLOCK_MONOTONIC,&t);return t.tv_sec+t.tv_nsec*1e-9;}
#define NPAR (sizeof(Net)/sizeof(float))
static Net W; static float *M1,*M2; static long STEP=0; static pthread_mutex_t LK=PTHREAD_MUTEX_INITIALIZER;
static double LR=1e-3, LAM=1.0, EPS=0.12, TAU=0.5; static int HEUR=0; static volatile int STOP=0;
static void initNet(Net*n,u64 seed){Rng r={mix64(seed)|1};float*p=(float*)n;
#define IW(a,rows,cols,g) for(int i=0;i<rows;i++)for(int j=0;j<cols;j++){float u=0;for(int q=0;q<6;q++)u+=rflt(&r)-0.5f;(a)[i][j]=u*1.41f*(g)/sqrtf(cols);}
 memset(p,0,sizeof *n);IW(n->d.w1,DH,DIN,1.2f)IW(n->d.w2,DOUT,DH,0.3f)IW(n->v.w1,VH1,VIN,1.2f)IW(n->v.w2,VH2,VH1,1.2f)IW(n->v.w3,VOUT,VH2,0.2f)
 for(int i=0;i<34;i++)n->d.b2[i]=-3.5f;n->d.b2[34]=-1.5f;n->d.b2[35]=0.9f;n->v.b3[4]=1;n->v.b3[5]=1;n->v.b3[6]=1;n->v.b3[7]=1;n->v.b3[8]=1;}
typedef struct{float x[VIN];float q[5],m[4];float pr[5],val[4];}VS;
typedef struct{float x[DIN];u8 w[34];u8 ten;float fan;}DS;
typedef struct{VS*v[4];int nv[4];DS*d;int nd;}Rec;
#define MAXV 80
#define MAXD 200
static Rec*mkRec(void){Rec*r=calloc(1,sizeof*r);for(int i=0;i<4;i++)r->v[i]=malloc(sizeof(VS)*MAXV);r->d=malloc(sizeof(DS)*MAXD);return r;}
static void pushV(Rec*r,int p,const Best*b){if(!r||!b->has||r->nv[p]>=MAXV)return;VS*s=&r->v[p][r->nv[p]++];memcpy(s->x,b->x,sizeof s->x);memcpy(s->pr,b->pr,sizeof s->pr);memcpy(s->val,b->val,sizeof s->val);}
static void pushD(Rec*r,G*g,int p,Cache*CA,Rng*R){if(!r||r->nd>=MAXD)return;int o=(p+1+rint_(R,3))&3;u8 u[34];for(int t=0;t<34;t++){int v=4-g->vis[t]-g->h[p].c[t];u[t]=v<0?0:v;}float x[DIN];featD(g,p,o,u,x);
 const TInfo*e=tenInfo(CA,g->h[o].c,g->h[o].m,g->h[o].nm,seatW(g,o),g->roundW,o==g->dealer);DS*d=&r->d[r->nd++];int pm[3]={0,1,2};for(int i=2;i>0;i--){int j=rint_(R,i+1);int t=pm[i];pm[i]=pm[j];pm[j]=t;}
#define MP(t) ((t)<27?pm[(t)/9]*9+(t)%9:(t))
 memset(d->w,0,34);d->ten=0;d->fan=0;float f=0,n=0;for(int i=0;i<e->n;i++)if(e->fr[i]&&u[e->t[i]]+g->h[p].c[e->t[i]]>0){d->w[MP(e->t[i])]=1;d->ten=1;int k=u[e->t[i]]+g->h[p].c[e->t[i]];f+=k*(e->fr[i]>40?40:e->fr[i]);n+=k;}if(n>0)d->fan=f/n;
 memcpy(d->x,x,sizeof x);for(int b=0;b<170;b+=34)for(int t=0;t<34;t++)d->x[b+MP(t)]=x[b+t];}
typedef struct{long hands,win[4],tsu[4],deal[4],pts[4],fan[4],ten;}St;
static __thread float LUCK[4];static __thread const Pol*LP=0;
static void playHand(G*g,const Pol*pol,Rec*r,Rng*R,Cache*CA){
 while(g->phase!=PH_END){
  if(g->phase==PH_SELF){int p=g->cur;if(LP&&g->drawn!=NONE)LUCK[p]+=luck(LP,g);if(r&&g->nd[p]>=2)pushD(r,g,p,CA,R);Best b=chooseSelf(&pol[p],g,0,0);actSelf(g,b.a);
    if(b.a.a==A_DISCARD){Act a[4];Best cb[4];for(int q=1;q<4;q++){int o=(p+q)&3;cb[o]=chooseClaim(&pol[o],g,o,0,0);a[o]=cb[o].a;}a[p].a=A_PASS;int t=g->lastD;(void)t;resolveClaims(g,a);
      if(!(g->phase==PH_END&&g->res==R_RON)){pushV(r,p,&b);for(int q=1;q<4;q++){int o=(p+q)&3;if(a[o].a==A_PASS&&cb[o].has)pushV(r,o,&cb[o]);else if(r&&a[o].a==A_PASS&&g->phase!=PH_END&&!pol[o].heur&&rflt(R)<0.06f){/* 沒得叫的狀態也學一點 */
         }}}
      for(int q=1;q<4;q++){int o=(p+q)&3;if(a[o].a==A_MK&&g->phase!=PH_END&&g->cur==o&&g->rinshan)pushV(r,o,&cb[o]);}}
    else if(b.a.a==A_AK&&g->phase!=PH_END)pushV(r,p,&b);
    else if(b.a.a==A_ADDK){Act a[4];for(int o=0;o<4;o++)a[o].a=A_PASS;for(int q=1;q<4;q++){int o=(p+q)&3;Best c=chooseClaim(&pol[o],g,o,0,0);a[o]=c.a;}resolveClaims(g,a);if(g->phase!=PH_END)pushV(r,p,&b);}
  } else {fprintf(stderr,"phase?\n");exit(1);} } }
static void addSt(St*s,const G*g){s->hands++;for(int p=0;p<4;p++)s->pts[p]+=g->pts[p];if(g->res==R_TSUMO){s->win[g->winner]++;s->tsu[g->winner]++;s->fan[g->winner]+=g->fan;}else if(g->res==R_RON){s->win[g->winner]++;s->deal[g->loser]++;s->fan[g->winner]+=g->fan;}}
static void rndCtx(Rng*R,int*dl,int*rw,int*st){*dl=rint_(R,4);*rw=rint_(R,4);*st=0;while(*st<9&&rflt(R)<0.28f)(*st)++;}
// ---- 梯度 ----
static double lossV,lossD;static long cntV,cntD;
static void gradV(const Net*n,Net*g,const VS*s,double*L){float h1[VH1],h2[VH2],o[VOUT],pr[5],val[4];fwdV(&n->v,s->x,h1,h2,o);evOf(o,pr,val);float go[VOUT];double l=0;
 for(int i=0;i<5;i++){go[i]=pr[i]-s->q[i];if(s->q[i]>0)l-=s->q[i]*log(pr[i]+1e-9);}
 for(int i=0;i<4;i++){float w=s->q[i];go[5+i]=0;if(w>1e-4f){float t=s->m[i]/w/VSC[i];float d=o[5+i]-t;if(d>1.5f)d=1.5f;if(d<-1.5f)d=-1.5f;go[5+i]=0.6f*w*d;}}
 *L+=l;float g2[VH2],g1[VH1];memset(g2,0,sizeof g2);memset(g1,0,sizeof g1);
 for(int i=0;i<VOUT;i++){float e=go[i];if(e==0)continue;g->v.b3[i]+=e;for(int j=0;j<VH2;j++){g->v.w3[i][j]+=e*h2[j];g2[j]+=e*n->v.w3[i][j];}}
 for(int i=0;i<VH2;i++){float e=g2[i]*(h2[i]>0?1:0.05f);g->v.b2[i]+=e;for(int j=0;j<VH1;j++){g->v.w2[i][j]+=e*h1[j];g1[j]+=e*n->v.w2[i][j];}}
 for(int i=0;i<VH1;i++){float e=g1[i]*(h1[i]>0?1:0.05f);g->v.b1[i]+=e;for(int j=0;j<VIN;j++)g->v.w1[i][j]+=e*s->x[j];}}
static void gradD(const Net*n,Net*g,const DS*s,double*L){float h[DH],o[DOUT],go[DOUT];fwdD(&n->d,s->x,h,o);double l=0;
 for(int i=0;i<35;i++){float p=sigm(o[i]);float y=i<34?s->w[i]:s->ten;go[i]=(p-y)*(i==34?1.0f:1.0f);l-=y?log(p+1e-9):log(1-p+1e-9);}
 go[35]=0;if(s->ten){float d=o[35]-s->fan/10;if(d>1.5f)d=1.5f;go[35]=0.5f*d;}*L+=l;float g1[DH];memset(g1,0,sizeof g1);
 for(int i=0;i<DOUT;i++){float e=go[i];g->d.b2[i]+=e;for(int j=0;j<DH;j++){g->d.w2[i][j]+=e*h[j];g1[j]+=e*n->d.w2[i][j];}}
 for(int i=0;i<DH;i++){float e=g1[i]*(h[i]>0?1:0.05f);g->d.b1[i]+=e;for(int j=0;j<DIN;j++)g->d.w1[i][j]+=e*s->x[j];}}
static void adam(const Net*g,double nvS,double ndS){float*w=(float*)&W;const float*gg=(const float*)g;STEP++;double b1=0.9,b2=0.999;double c1=1-pow(b1,STEP),c2=1-pow(b2,STEP);float lr=LR*sqrt(c2)/c1;size_t nd=sizeof(NetD)/4;float sd=ndS>0?1/ndS:0,sv=nvS>0?1/nvS:0;
 for(size_t i=0;i<NPAR;i++){float x=gg[i]*(i<nd?sd:sv);M1[i]=0.9f*M1[i]+0.1f*x;M2[i]=0.999f*M2[i]+0.001f*x*x;w[i]-=lr*(M1[i]/(sqrtf(M2[i])+1e-8f)+1e-6f*w[i]);}}
static St TS;static long HANDS=0,TARGET=0;static double T0;
typedef struct{int id;u64 seed;}TA;
static void*trainTh(void*a){TA*ta=a;Rng R={mix64(ta->seed)|1};Cache*CA=calloc(1,sizeof*CA);Rec*rec[8];for(int i=0;i<8;i++)rec[i]=mkRec();Net*gr=malloc(sizeof(Net));Net*L=malloc(sizeof(Net));St st={0};
 while(!STOP){pthread_mutex_lock(&LK);memcpy(L,&W,sizeof W);double eps=EPS,lam=LAM;int heur=HEUR;pthread_mutex_unlock(&LK);int nh=6;
  Pol pol[4];for(int i=0;i<4;i++)pol[i]=(Pol){L,CA,eps,TAU,&R,heur};
  memset(gr,0,sizeof*gr);double lv=0,ld=0;long nv=0,nd=0;memset(&st,0,sizeof st);
  for(int h=0;h<nh;h++){Rec*r=rec[h];for(int p=0;p<4;p++)r->nv[p]=0;r->nd=0;G g;int dl,rw,sk;rndCtx(&R,&dl,&rw,&sk);{u64 sd=((u64)rnext(&R)<<32);sd|=rnext(&R);newHand(&g,sd,dl,rw,sk,rint_(&R,4));}playHand(&g,pol,r,&R,CA);addSt(&st,&g);
   for(int p=0;p<4;p++){int c=4;float v=0;if(g.res==R_TSUMO){if(g.winner==p){c=0;v=g.pts[p];}else{c=3;v=-g.pts[p];}}else if(g.res==R_RON){if(g.winner==p){c=1;v=g.pts[p];}else if(g.loser==p){c=2;v=-g.pts[p];}}
    float q[5]={0},m[4]={0};q[c]=1;if(c<4){float cap=c==0?150:60;m[c]=v>cap?cap:v;}
    for(int i=r->nv[p]-1;i>=0;i--){VS*s=&r->v[p][i];memcpy(s->q,q,sizeof q);memcpy(s->m,m,sizeof m);if(lam<1&&!heur)for(int k=0;k<5;k++){q[k]=lam*q[k]+(1-lam)*s->pr[k];if(k<4)m[k]=lam*m[k]+(1-lam)*s->pr[k]*s->val[k];}gradV(L,gr,s,&lv);nv++;}}
   for(int i=0;i<r->nd;i++){gradD(L,gr,&r->d[i],&ld);nd++;}}
  pthread_mutex_lock(&LK);adam(gr,nv,nd);lossV+=lv;cntV+=nv;lossD+=ld;cntD+=nd;HANDS+=nh;for(int p=0;p<4;p++){TS.win[p]+=st.win[p];TS.tsu[p]+=st.tsu[p];TS.fan[p]+=st.fan[p];TS.deal[p]+=st.deal[p];}TS.hands+=nh;if(HANDS>=TARGET)STOP=1;pthread_mutex_unlock(&LK);}
 return 0;}
// ---- 對打 ----
static float BA=0,BB=0,SA=0,SB=0;static const Net*LN;static double CL=0.667;typedef struct{const Net*A,*B;int ha,hb;long n;u64 seed;double s,s2,a,a2;long hands;St sa,sb;}AA;
static void*arenaTh(void*a){AA*x=a;Rng R={mix64(x->seed)|1};Cache*CA=calloc(1,sizeof*CA);Pol PA={x->A,CA,0,1,&R,x->ha,BA,0,SA},PB={x->B,CA,0,1,&R,x->hb,BB,0,SB};
 for(long i=0;i<x->n;i++){u64 sd=((u64)rnext(&R)<<32)|rnext(&R);int dl,rw,sk;rndCtx(&R,&dl,&rw,&sk);int sw=rint_(&R,4);double tot=0,lk=0;Pol PL_={LN,CA,0,1,&R,0,0,1,0};LP=&PL_;for(int k=0;k<2;k++){memset(LUCK,0,sizeof LUCK);Pol pol[4];for(int p=0;p<4;p++)pol[p]=((p+k)&1)?PB:PA;G g;newHand(&g,sd,dl,rw,sk,sw);playHand(&g,pol,0,&R,CA);for(int p=0;p<4;p++)lk+=((p+k)&1)?-LUCK[p]:LUCK[p];for(int p=0;p<4;p++){St*s=((p+k)&1)?&x->sb:&x->sa;s->pts[0]+=g.pts[p];if(!((p+k)&1))tot+=g.pts[p];if(g.res!=R_DRAW&&g.winner==p){s->win[0]++;s->fan[0]+=g.fan;if(g.res==R_TSUMO)s->tsu[0]++;}if(g.res==R_RON&&g.loser==p)s->deal[0]++;s->hands++;}}
  tot/=4;x->s+=tot;x->s2+=tot*tot;double ad=tot-CL*lk/4;x->a+=ad;x->a2+=ad*ad;x->hands++;}LP=0;free(CA);return 0;}
static double arena(const Net*A,int ha,const Net*B,int hb,long n,u64 seed,const char*nm){LN=ha?B:A;AA t[2];pthread_t th[2];for(int i=0;i<2;i++){memset(&t[i],0,sizeof t[i]);t[i].A=A;t[i].B=B;t[i].ha=ha;t[i].hb=hb;t[i].n=n/2;t[i].seed=seed*7+i;pthread_create(&th[i],0,arenaTh,&t[i]);}double s=0,s2=0,q=0,q2=0;long h=0;St a={0},b={0};for(int i=0;i<2;i++){pthread_join(th[i],0);s+=t[i].s;s2+=t[i].s2;q+=t[i].a;q2+=t[i].a2;h+=t[i].hands;
#define AC(f) a.f+=t[i].sa.f;b.f+=t[i].sb.f;
 AC(win[0])AC(tsu[0])AC(deal[0])AC(fan[0])AC(hands)}double m=s/h,se=sqrt((s2/h-m*m)/h),ma=q/h,sa=sqrt((q2/h-ma*ma)/h);printf("  arena %-14s adv/hand %+.3f ± %.3f (luck-adj %+.3f ± %.3f) | A win %.1f%% tsu %.1f%% deal %.1f%% fan %.1f | B win %.1f%% tsu %.1f%% deal %.1f%% fan %.1f\n",nm,m,1.96*se,ma,1.96*sa,100.0*a.win[0]/a.hands,100.0*a.tsu[0]/a.hands,100.0*a.deal[0]/a.hands,(double)a.fan[0]/a.win[0],100.0*b.win[0]/b.hands,100.0*b.tsu[0]/b.hands,100.0*b.deal[0]/b.hands,(double)b.fan[0]/b.win[0]);fflush(stdout);return m;}
static void saveN(const Net*n,const char*f){FILE*o=fopen(f,"wb");fwrite(n,sizeof*n,1,o);fclose(o);}static int loadN(Net*n,const char*f){FILE*o=fopen(f,"rb");if(!o)return 0;int r=fread(n,sizeof*n,1,o);fclose(o);return r;}
static void phase(long hands,double lr,double lam,double eps,int heur,u64 seed){LR=lr;LAM=lam;EPS=eps;HEUR=heur;TARGET=HANDS+hands;STOP=0;lossV=lossD=0;cntV=cntD=0;memset(&TS,0,sizeof TS);double t=now();pthread_t th[2];TA ta[2];for(int i=0;i<2;i++){ta[i].id=i;ta[i].seed=seed*31+i;pthread_create(&th[i],0,trainTh,&ta[i]);}for(int i=0;i<2;i++)pthread_join(th[i],0);double dt=now()-t;long w=0,ts=0,f=0,d=0;for(int p=0;p<4;p++){w+=TS.win[p];ts+=TS.tsu[p];f+=TS.fan[p];d+=TS.deal[p];}
 printf("[%6.0fs] hands %ld (%.0f/s) lr %.1e lam %.2f lossV %.4f (%.0f/hand) lossD %.4f | win %.1f%% tsumo %.1f%% fan %.1f\n",now()-T0,HANDS,TS.hands/dt,lr,lam,lossV/cntV,(double)cntV/TS.hands,lossD/cntD,100.0*w/TS.hands,100.0*ts/TS.hands,(double)f/w);fflush(stdout);}
int main(int argc,char**argv){T0=now();buildTables();initKnit();initHash();initPats();M1=calloc(NPAR,4);M2=calloc(NPAR,4);printf("params %zu, init %.2fs\n",NPAR,now()-T0);
 const char*cmd=argc>1?argv[1]:"test";
 if(!strcmp(cmd,"test")){initNet(&W,1);phase(400,1e-3,1,0,1,1);phase(400,1e-3,1,0.1,0,2);arena(&W,0,&W,1,400,3,"new-vs-heur");}
 if(!strcmp(cmd,"train")){ // train out prefix budgetSeconds [init]
  double bud=atof(argv[3]);if(argc>4)loadN(&W,argv[4]);else initNet(&W,atoi(argc>5?argv[5]:"1"));static Net prev;char fn[200];
  if(argc<=4){phase(6000,1.5e-3,1,0,1,11);arena(&W,0,&W,1,1500,3,"vs heur");}
  int it=0;while(now()-T0<bud){double fr=(now()-T0)/bud;double lr=1.2e-3*pow(0.06,fr);double lam=fr<0.15?1.0:fr<0.4?0.9:0.8;prev=W;phase(6000,lr,lam,0.12*(1-fr*0.6),0,100+it);it++;if(it%4==0){arena(&W,0,&W,1,1200,5+it,"vs heur");}snprintf(fn,200,"%s.bin",argv[2]);saveN(&W,fn);if(it%8==0){snprintf(fn,200,"%s_%d.bin",argv[2],it);saveN(&W,fn);}}}
 if(!strcmp(cmd,"arena")){static Net A,B;int ha=0,hb=0;if(!strcmp(argv[2],"heur"))ha=1;else loadN(&A,argv[2]);if(!strcmp(argv[3],"heur"))hb=1;else loadN(&B,argv[3]);if(argc>6)BA=atof(argv[6]);if(argc>7)BB=atof(argv[7]);if(argc>8)SA=atof(argv[8]);if(argc>9)SB=atof(argv[9]);arena(&A,ha,&B,hb,atol(argv[4]),argc>5?atoi(argv[5]):77,"");}
 return 0;}
