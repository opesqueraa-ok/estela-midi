/* WaveKit — waveforms, tiempos y reproductor de loops.
   Extraído y separado de Estela MIDI para usarlo en cualquier app.
   Sin dependencias. Úsalo con <script src="waveform.js"></script> → window.WaveKit

   Partes:
   1. analyze(audioBuffer)            prepara el audio una sola vez (picos, RMS, ganancia)
   2. createVisualizer(canvas, ...)   dibuja: overview, wave, osc, spectrum, spectrogram
   3. createPlayer(audioContext)      reproduce el loop con semitonos y velocidad independientes
   4. Tempo                           cuentas de BPM, compases, semitonos y velocidad
*/
(function(global){
'use strict';
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const hexRgb=h=>{ const n=parseInt(h.slice(1),16); return [(n>>16)&255,(n>>8)&255,n&255]; };
const mod=(a,n)=>((a%n)+n)%n;

/* ======================= 1. Análisis del audio =======================
   Se hace UNA vez al cargar el archivo. Mezcla a mono, calcula la ganancia para
   normalizar y resume el audio en bloques de B muestras (mín, máx y RMS) para
   que dibujar segundos enteros de audio sea rápido. */
function analyze(buf,B){
  B=B||128;
  const n=buf.length, chs=buf.numberOfChannels, sr=buf.sampleRate;
  const L=buf.getChannelData(0), R=chs>1?buf.getChannelData(1):L;
  const data=new Float32Array(n); let peak=0;
  for(let i=0;i<n;i++){ const v=(L[i]+R[i])*0.5; data[i]=v; const a=Math.abs(v); if(a>peak) peak=a; }
  const nb=Math.ceil(n/B), mins=new Float32Array(nb), maxs=new Float32Array(nb), rms=new Float32Array(nb);
  let gmn=0, gmx=0;
  for(let k=0;k<nb;k++){ let mn=1e9,mx=-1e9,s=0,c=0;
    for(let i=k*B,e=Math.min(n,i+B);i<e;i++){ const v=data[i]; if(v<mn) mn=v; if(v>mx) mx=v; s+=v*v; c++; }
    mins[k]=mn; maxs[k]=mx; rms[k]=c?Math.sqrt(s/c):0; if(mn<gmn) gmn=mn; if(mx>gmx) gmx=mx; }
  return {data,L,R,stereo:chs>1,len:n,sr,dur:n/sr,gain:peak>0.001?Math.min(10,0.95/peak):1,B,mins,maxs,rms,gmn,gmx};
}
async function decodeFile(ctx,file){ return ctx.decodeAudioData(await file.arrayBuffer()); }

/* ======================= FFT (para spectrum y spectrogram) ======================= */
const FFTS={};
function getFFT(n){
  if(FFTS[n]) return FFTS[n];
  const rev=new Uint32Array(n), bits=Math.log2(n);
  for(let i=0;i<n;i++){ let r=0; for(let b=0;b<bits;b++) r=(r<<1)|((i>>b)&1); rev[i]=r; }
  const cs=new Float32Array(n/2), sn=new Float32Array(n/2); for(let i=0;i<n/2;i++){ cs[i]=Math.cos(2*Math.PI*i/n); sn[i]=Math.sin(2*Math.PI*i/n); }
  const win=new Float32Array(n); let ws=0; for(let i=0;i<n;i++){ win[i]=0.5-0.5*Math.cos(2*Math.PI*i/(n-1)); ws+=win[i]; }   // ventana Hann
  return FFTS[n]={n,rev,cs,sn,win,ws,re:new Float32Array(n),im:new Float32Array(n),mag:new Float32Array(n/2)};
}
// Magnitudes de frecuencia alrededor del segundo t (ventana de n muestras centrada en t)
function spectrumAt(an,t,n,loop){
  const f=getFFT(n), d=an.data, N=an.len, c=Math.round(t*an.sr)-n/2, re=f.re, im=f.im;
  for(let i=0;i<n;i++){ let j=c+i; if(loop) j=mod(j,N); re[i]=(j>=0&&j<N?d[j]:0)*f.win[i]; im[i]=0; }
  for(let i=0;i<n;i++){ const j=f.rev[i]; if(j>i){ let t1=re[i]; re[i]=re[j]; re[j]=t1; t1=im[i]; im[i]=im[j]; im[j]=t1; } }
  for(let size=2;size<=n;size<<=1){ const half=size>>1, step=n/size;
    for(let i=0;i<n;i+=size) for(let j=0,k=0;j<half;j++,k+=step){ const l=i+j+half, a=f.cs[k], s=f.sn[k];
      const tr=re[l]*a+im[l]*s, ti=im[l]*a-re[l]*s; re[l]=re[i+j]-tr; im[l]=im[i+j]-ti; re[i+j]+=tr; im[i+j]+=ti; } }
  const sc=2/f.ws*an.gain; for(let k=0;k<n/2;k++) f.mag[k]=Math.hypot(re[k],im[k])*sc;
  return f.mag;
}
const edgeCache={};
// Bordes de las bandas: logarítmicas (como se oye) o lineales
function freqEdges(nb,f0,f1,lin){ const key=nb+':'+f0+':'+f1+':'+(lin?1:0); if(edgeCache[key]) return edgeCache[key];
  const e=new Float32Array(nb+1); for(let i=0;i<=nb;i++) e[i]=lin?f0+(f1-f0)*i/nb:f0*Math.pow(f1/f0,i/nb); return edgeCache[key]=e; }
// dB por banda, con inclinación de +3 dB por octava (los agudos se ven parejos con los graves, como MiniMeters)
function bandDb(m,n,sr,edges,out){
  const bin=sr/n, top=n/2-2;
  for(let i=0;i<out.length;i++){
    const lo=edges[i]/bin, hi=edges[i+1]/bin; let v=0;
    if(hi-lo<1.5){ const c=Math.min(top,(lo+hi)/2), k=Math.floor(c), f=c-k; v=m[k]*(1-f)+m[k+1]*f; }
    else for(let k=Math.max(1,Math.floor(lo));k<Math.ceil(hi)&&k<=top;k++) if(m[k]>v) v=m[k];
    out[i]=20*Math.log10(v+1e-9)+3*Math.log2(Math.sqrt(Math.max(1,edges[i])*edges[i+1])/1000);
  }
  return out;
}
const RANGES={full:[30,16000],bass:[20,500],lowmid:[20,2000],mid:[150,5000],high:[2000,20000]};
const SG_MAPS={
  fire:[[0,0,0],[120,0,10],[220,40,0],[255,150,0],[255,240,120],[255,255,255]],
  ice:[[0,0,0],[0,20,80],[0,90,200],[40,200,255],[180,240,255],[255,255,255]],
  magma:[[0,0,4],[40,10,90],[120,30,120],[220,70,90],[252,160,90],[252,253,191]],
  neon:[[0,0,0],[70,0,120],[200,0,180],[255,60,160],[60,220,255],[255,255,255]],
  mono:[[0,0,0],[255,255,255]]
};

/* ======================= 2. Visualizador ======================= */
const DEFAULTS={
  mode:'overview',            // overview | wave | osc | spectrum | spectrogram
  box:{x:0,y:0,w:1,h:1},      // zona del canvas (fracciones 0–1)
  loop:true,                  // el audio se repite: al pasar el final sigue desde el inicio
  color:'#ffffff', color2:'#c7a6ff', colorMode:'solid',   // solid | gradient | level
  alpha:0.9, glow:1, lineWidth:2,
  // overview y wave
  waveStyle:'fill',           // fill | outline | bars | top
  metric:'peak',              // peak (más detalle) | rms (más suave)
  barWidth:4,
  // wave y spectrogram (ventana de tiempo que se desplaza)
  dir:'right',                // sweep (barrido) | right (entra por la derecha) | left
  span:3,                     // segundos visibles
  fade:true,
  // osc (osciloscopio)
  oscMs:55, oscStyle:'line', oscChan:'mono', oscSmooth:0, oscTrail:0, trigger:true,
  // spectrum y spectrogram
  range:'full', scale:'log', gainDb:0,
  specBars:48, specStyle:'bars', specFall:0.85,           // bars | mirror | line | fill
  sgMap:'fire', sgContrast:1, bands:96                    // fire | ice | magma | neon | mono | color | duo
};
function rrPath(c,x,y,w,h,r){ c.beginPath(); if(c.roundRect&&r>0) c.roundRect(x,y,Math.max(0,w),Math.max(0,h),Math.max(0,Math.min(r,w/2,h/2))); else c.rect(x,y,w,h); }

function createVisualizer(canvas,analysis,opts){
  const o=Object.assign({},DEFAULTS,opts||{});
  const vx=canvas.getContext('2d');
  const lay=document.createElement('canvas'), lx=lay.getContext('2d');   // capa de trabajo
  const trl=document.createElement('canvas'), tx=trl.getContext('2d');   // estela del osciloscopio
  const sgCv=document.createElement('canvas'), sgCx=sgCv.getContext('2d');
  let an=analysis, W=0, H=0, DPR=1;
  let sgCache=new Map(), sgKey='', sgLutKey='', sgLut=null, sgImg=null, sgTmp=null, specPrev=null, ovKey='', ovCols=null;

  const at=i=>{ const N=an.len; if(o.loop){ i=mod(i,N); return an.data[i]; } return (i>=0&&i<N)?an.data[i]:0; };
  function size(){ const r=canvas.getBoundingClientRect(); DPR=Math.min(2,window.devicePixelRatio||1);
    const w=Math.max(2,Math.round(r.width*DPR)), h=Math.max(2,Math.round(r.height*DPR));
    if(canvas.width!==w||canvas.height!==h){ canvas.width=w; canvas.height=h; }
    W=w; H=h; for(const c of [lay,trl]) if(c.width!==W||c.height!==H){ c.width=W; c.height=H; } }
  function box(){ const b=o.box, bw=W*b.w, bh=H*b.h, x0=W*b.x, y0=H*b.y; return {bw,bh,x0,y0,cx:x0+bw/2,cy:y0+bh/2}; }
  function paint(c,bx,fromBottom){
    if(o.colorMode==='gradient'){ const g=c.createLinearGradient(bx.x0,0,bx.x0+bx.bw,0); g.addColorStop(0,o.color); g.addColorStop(1,o.color2); return g; }
    if(o.colorMode==='level'){
      if(fromBottom){ const g=c.createLinearGradient(0,bx.y0+bx.bh,0,bx.y0); g.addColorStop(0,o.color); g.addColorStop(1,o.color2); return g; }
      const g=c.createLinearGradient(0,bx.y0,0,bx.y0+bx.bh); g.addColorStop(0,o.color2); g.addColorStop(0.5,o.color); g.addColorStop(1,o.color2); return g; }
    return o.color;
  }
  function layerOut(src){ vx.save(); vx.globalAlpha=o.alpha; if(o.glow>0){ vx.shadowColor=o.color; vx.shadowBlur=o.glow*14*DPR; } vx.drawImage(src,0,0); vx.restore(); }

  /* --- Picos o RMS de un tramo de tiempo (usa los bloques precalculados si el tramo es largo) --- */
  function statsAbs(a,z){            // a<z, dentro de [0,N]
    const B=an.B, d=an.data, big=(z-a)>=B*2; let mn=1e9,mx=-1e9,s=0,c=0;
    if(o.metric==='rms'){ if(big) for(let k=Math.floor(a/B),e=Math.ceil(z/B);k<e;k++){ s+=an.rms[k]*an.rms[k]*B; c+=B; } else for(let i=a;i<z;i++){ s+=d[i]*d[i]; c++; } }
    else if(big) for(let k=Math.floor(a/B),e=Math.ceil(z/B);k<e;k++){ if(an.mins[k]<mn) mn=an.mins[k]; if(an.maxs[k]>mx) mx=an.maxs[k]; }
    else for(let i=a;i<z;i++){ const v=d[i]; if(v<mn) mn=v; if(v>mx) mx=v; }
    return [mn,mx,s,c];
  }
  function waveStats(t0,t1){
    const N=an.len, sr=an.sr; let s0=Math.floor(t0*sr), s1=Math.max(s0+1,Math.floor(t1*sr)), parts=[];
    if(!o.loop){ if(s1<=0||s0>=N) return [0,0]; parts.push(statsAbs(Math.max(0,s0),Math.min(N,s1))); }
    else if(s1-s0>=N) parts.push(statsAbs(0,N));
    else { const a=mod(s0,N), len=s1-s0; if(a+len<=N) parts.push(statsAbs(a,a+len)); else { parts.push(statsAbs(a,N)); parts.push(statsAbs(0,a+len-N)); } }
    if(o.metric==='rms'){ let s=0,c=0; for(const p of parts){ s+=p[2]; c+=p[3]; } const r=c?Math.sqrt(s/c)*1.6:0; return [-r,r]; }
    let mn=1e9,mx=-1e9; for(const p of parts){ if(p[0]<mn) mn=p[0]; if(p[1]>mx) mx=p[1]; } return mn>mx?[0,0]:[mn,mx];
  }
  /* --- Dibuja columnas [xa,xb,mín,máx] con el estilo elegido --- */
  function renderGroups(groups,bx){
    const mid=bx.cy, amp=bx.bh*0.5*an.gain, st=o.waveStyle, fill=paint(lx,bx,st==='top'), base=bx.y0+bx.bh;
    lx.lineJoin='round'; lx.lineCap='round';
    for(const g of groups){ const C=g.c; if(!C.length) continue; lx.globalAlpha=g.dim;
      if(st==='bars'){
        const cw=C[0][1]-C[0][0]; lx.fillStyle=fill; const gap=Math.min(cw*0.4,Math.max(1,o.barWidth*0.5*DPR)), r=Math.min((cw-gap)/2,3*DPR);
        for(const [xa,xb,mn,mx] of C){ const env=Math.max(Math.abs(mn),Math.abs(mx))*amp, w=Math.max(1,xb-xa-gap); rrPath(lx,xa+gap/2,mid-Math.max(env,DPR),w,Math.max(2*env,2*DPR),r); lx.fill(); }
      } else if(st==='top'){
        lx.fillStyle=fill; lx.beginPath(); lx.moveTo(C[0][0],base);
        for(const [xa,xb,mn,mx] of C){ const y=base-Math.max(Math.abs(mn),Math.abs(mx))*amp*2; lx.lineTo(xa,y); lx.lineTo(xb,y); }
        lx.lineTo(C[C.length-1][1],base); lx.closePath(); lx.fill();
      } else {
        const edge=k=>{ lx.beginPath(); C.forEach((q,i)=>{ const y=mid-q[k]*amp; if(i) lx.lineTo(q[0],y); else lx.moveTo(q[0],y); lx.lineTo(q[1],y); }); };
        if(st==='outline'){ lx.strokeStyle=fill; lx.lineWidth=Math.max(1,o.lineWidth*DPR); edge(3); lx.stroke(); edge(2); lx.stroke(); }
        else { lx.fillStyle=fill; lx.beginPath(); lx.moveTo(C[0][0],mid);
          for(const [xa,xb,mn,mx] of C){ lx.lineTo(xa,mid-mx*amp); lx.lineTo(xb,mid-mx*amp); }
          for(let i=C.length-1;i>=0;i--){ lx.lineTo(C[i][1],mid-C[i][2]*amp); lx.lineTo(C[i][0],mid-C[i][2]*amp); }
          lx.closePath(); lx.fill(); }
      }
    }
    lx.globalAlpha=1;
  }
  function colsFor(bx){ const bars=o.waveStyle==='bars', colW=bars?Math.max(2,(o.barWidth+Math.max(1,o.barWidth*0.5))*DPR):2*DPR; return Math.max(8,Math.floor(bx.bw/colW)); }

  /* --- overview: todo el loop de una vez, con cabezal --- */
  function drawOverview(t){
    const bx=box(), cols=colsFor(bx), cw=bx.bw/cols, colDur=an.dur/cols;
    const key=cols+':'+o.metric+':'+an.len;
    if(key!==ovKey){ ovKey=key; ovCols=[]; const lp=o.loop; o.loop=false; for(let c=0;c<cols;c++) ovCols.push(waveStats(c*colDur,(c+1)*colDur)); o.loop=lp; }
    const ph=o.loop?mod(t,an.dur):clamp(t,0,an.dur), cur=ph/an.dur*cols, A=[], Bp=[];
    for(let c=0;c<cols;c++){ const q=[bx.x0+c*cw,bx.x0+(c+1)*cw,ovCols[c][0],ovCols[c][1]]; (c<cur?A:Bp).push(q); }
    lx.clearRect(0,0,W,H); renderGroups([{dim:1,c:A},{dim:0.4,c:Bp}],bx);
    lx.fillStyle=o.color; lx.fillRect(bx.x0+cur*cw-DPR,bx.y0,2*DPR,bx.bh);
    layerOut(lay);
  }
  /* --- wave: ventana de tiempo que se desplaza (o barrido) --- */
  function drawWave(t){
    const bx=box(), {x0,bw}=bx, span=o.span, cols=colsFor(bx), cw=bw/cols, colDur=span/cols, groups=[]; let cursor;
    const tA=o.loop?t:Math.max(0,t);
    if(o.dir==='sweep'){
      const cyc=Math.floor(tA/span), cur=Math.min(cols,(tA-cyc*span)/colDur), A=[], Bp=[];
      for(let c=0;c<cols;c++){
        if(c+1<=cur){ const [mn,mx]=waveStats(cyc*span+c*colDur,cyc*span+(c+1)*colDur); A.push([x0+c*cw,x0+(c+1)*cw,mn,mx]); }
        else if(c<cur){ const [mn,mx]=waveStats(cyc*span+c*colDur,cyc*span+cur*colDur); A.push([x0+c*cw,x0+cur*cw,mn,mx]); }
        if((cyc>0||o.loop)&&c+1>cur){ const a=Math.max(c,cur), [mn,mx]=waveStats((cyc-1)*span+a*colDur,(cyc-1)*span+(c+1)*colDur); Bp.push([x0+a*cw,x0+(c+1)*cw,mn,mx]); }
      }
      groups.push({dim:1,c:A}); if(Bp.length) groups.push({dim:o.fade?0.3:1,c:Bp}); cursor=x0+cur*cw;
    } else {
      const k0=Math.floor(tA/colDur), frac=tA/colDur-k0, left=o.dir==='left', A=[];
      for(let c=-1;c<=cols;c++){ const j=k0-c, [mn,mx]=waveStats(j*colDur,(j+1)*colDur);
        const o0=clamp((c+frac)*cw,0,bw), o1=clamp((c+1+frac)*cw,0,bw); if(o1<=o0) continue;
        A.push(left?[x0+o0,x0+o1,mn,mx]:[x0+bw-o1,x0+bw-o0,mn,mx]); }
      A.sort((p,q)=>p[0]-q[0]); groups.push({dim:1,c:A});
    }
    lx.clearRect(0,0,W,H); renderGroups(groups,bx);
    if(o.dir!=='sweep'&&o.fade){ const left=o.dir==='left', g=lx.createLinearGradient(left?x0:x0+bw,0,left?x0+bw:x0,0);
      g.addColorStop(0,'rgba(0,0,0,1)'); g.addColorStop(0.6,'rgba(0,0,0,0.75)'); g.addColorStop(1,'rgba(0,0,0,0)');
      lx.globalCompositeOperation='destination-in'; lx.fillStyle=g; lx.fillRect(0,0,W,H); lx.globalCompositeOperation='source-over'; }
    if(cursor!==undefined){ lx.fillStyle=o.color; lx.globalAlpha=0.8; lx.fillRect(cursor-DPR/2,bx.y0,DPR,bx.bh); lx.globalAlpha=1; }
    layerOut(lay);
  }
  /* --- osc: osciloscopio (la forma de cada golpe, como en FL Studio) --- */
  function oscTrace(get,s,cols,spc){
    const v=new Float32Array(cols), mn=new Float32Array(cols), mx=new Float32Array(cols);
    for(let c=0;c<cols;c++){ const p=s+c*spc;
      if(spc<=1.5){ const i=Math.floor(p), f=p-i; v[c]=mn[c]=mx[c]=get(i)*(1-f)+get(i+1)*f; }
      else { const i0=Math.floor(p), i1=Math.max(i0+1,Math.floor(p+spc)); let lo=1e9,hi=-1e9,sum=0,cnt=0;
        for(let i=i0;i<i1;i++){ const x=get(i); if(x<lo) lo=x; if(x>hi) hi=x; sum+=x; cnt++; }
        v[c]=sum/cnt; mn[c]=lo; mx[c]=hi; } }
    const R=Math.round(o.oscSmooth*o.oscSmooth*cols*0.04);
    if(R>0){ const q=new Float32Array(cols); for(let c=0;c<cols;c++){ let s2=0,n2=0; for(let k=Math.max(0,c-R);k<=Math.min(cols-1,c+R);k++){ s2+=v[k]; n2++; } q[c]=s2/n2; }
      return {v:q,mn:q,mx:q,smooth:true}; }
    return {v,mn,mx,smooth:spc<=1.5};
  }
  function drawOsc(t,dt){
    const sr=an.sr, win=Math.max(16,Math.round(o.oscMs/1000*sr));
    let s=Math.round(t*sr)-win;
    if(o.trigger){ const lim=s-win; for(let i=s;i>lim;i--){ if(at(i-1)<=0&&at(i)>0){ s=i; break; } } }   // cruce por cero: la forma no tiembla
    const bx=box(), {x0,bw}=bx, mid=bx.cy, amp=bx.bh*0.5*an.gain;
    const cols=Math.max(32,Math.floor(bw/(1.5*DPR))), spc=win/cols, xs=c=>x0+c/(cols-1)*bw;
    const ch=arr=>i=>{ const N=an.len; if(o.loop) return arr[mod(i,N)]; return (i>=0&&i<N)?arr[i]:0; };
    const chans=o.oscChan==='lr'?[[ch(an.L),o.color],[ch(an.R),o.color2]]:[[at,null]];
    const useTrail=o.oscTrail>0.01, c=useTrail?tx:lx, cv=useTrail?trl:lay;
    if(useTrail){ c.globalCompositeOperation='destination-out'; c.fillStyle='rgba(0,0,0,'+(1-Math.pow(o.oscTrail,dt*60)).toFixed(4)+')'; c.fillRect(0,0,W,H); c.globalCompositeOperation='source-over'; }
    else c.clearRect(0,0,W,H);
    const lw=Math.max(1,o.lineWidth*DPR); c.lineJoin='round'; c.lineCap='round';
    for(const [get,solid] of chans){
      const tr=oscTrace(get,s,cols,spc), p=solid||paint(c,bx,false), st=o.oscStyle;
      c.strokeStyle=p; c.fillStyle=p; c.lineWidth=lw;
      if(st==='dots'){ const ps=Math.max(1.5*DPR,lw); c.beginPath(); for(let i=0;i<cols;i+=2) c.rect(xs(i)-ps/2,mid-tr.v[i]*amp-ps/2,ps,ps); c.fill(); }
      else if(st==='bars'){ const step=Math.max(1,Math.round(3*DPR/(bw/cols))); c.beginPath(); for(let i=0;i<cols;i+=step){ c.moveTo(xs(i),mid); c.lineTo(xs(i),mid-tr.v[i]*amp); } c.stroke(); }
      else if(st==='mirror'){ c.beginPath(); for(let i=0;i<cols;i++){ const e=Math.max(Math.abs(tr.mn[i]),Math.abs(tr.mx[i]))*amp; if(i) c.lineTo(xs(i),mid-e); else c.moveTo(xs(i),mid-e); }
        for(let i=cols-1;i>=0;i--){ const e=Math.max(Math.abs(tr.mn[i]),Math.abs(tr.mx[i]))*amp; c.lineTo(xs(i),mid+e); } c.closePath(); c.globalAlpha=0.55; c.fill(); c.globalAlpha=1; c.stroke(); }
      else { c.beginPath();
        if(tr.smooth) for(let i=0;i<cols;i++){ const y=mid-tr.v[i]*amp; if(i) c.lineTo(xs(i),y); else c.moveTo(xs(i),y); }
        else for(let i=0;i<cols;i++){ if(i) c.lineTo(xs(i),mid-tr.mx[i]*amp); else c.moveTo(xs(i),mid-tr.mx[i]*amp); c.lineTo(xs(i),mid-tr.mn[i]*amp); }
        if(st==='fill'){ c.stroke(); c.lineTo(xs(cols-1),mid); c.lineTo(xs(0),mid); c.closePath(); c.globalAlpha=0.45; c.fill(); c.globalAlpha=1; } else c.stroke(); }
    }
    layerOut(cv);
  }
  /* --- spectrum: barras de frecuencia del instante actual --- */
  function drawSpectrum(t,dt){
    const bx=box(), r=RANGES[o.range]||RANGES.full, nb=o.specBars, db=bandDb(spectrumAt(an,t,2048,o.loop),2048,an.sr,freqEdges(nb,r[0],r[1],o.scale==='lin'),new Float32Array(nb));
    if(!specPrev||specPrev.length!==nb) specPrev=new Float32Array(nb);
    const fall=Math.pow(o.specFall,dt*60);
    for(let i=0;i<nb;i++){ const v=clamp((db[i]+90+o.gainDb)/80,0,1); specPrev[i]=Math.max(v,specPrev[i]*fall); }   // sube rápido, baja suave
    const p=paint(lx,bx,true), cw=bx.bw/nb, base=bx.y0+bx.bh, mid=bx.cy, st=o.specStyle;
    lx.clearRect(0,0,W,H); lx.fillStyle=p; lx.strokeStyle=p; lx.lineWidth=Math.max(1,o.lineWidth*DPR); lx.lineJoin='round';
    if(st==='bars'||st==='mirror'){ const gap=Math.max(1,cw*0.25);
      for(let i=0;i<nb;i++){ const h=specPrev[i]*bx.bh, x=bx.x0+i*cw+gap/2;
        if(st==='bars') lx.fillRect(x,base-h,cw-gap,Math.max(DPR,h)); else lx.fillRect(x,mid-h/2,cw-gap,Math.max(DPR,h)); } }
    else { lx.beginPath(); for(let i=0;i<nb;i++){ const x=bx.x0+(i+0.5)*cw, y=base-specPrev[i]*bx.bh; if(i) lx.lineTo(x,y); else lx.moveTo(x,y); }
      if(st==='fill'){ lx.stroke(); lx.lineTo(bx.x0+bx.bw,base); lx.lineTo(bx.x0,base); lx.closePath(); lx.globalAlpha=0.45; lx.fill(); lx.globalAlpha=1; } else lx.stroke(); }
    layerOut(lay);
  }
  /* --- spectrogram: el tiempo avanza en horizontal y las frecuencias van de abajo (graves) a arriba (agudos) --- */
  function sgParams(){ const r=RANGES[o.range]||RANGES.full; return {nb:o.bands,f0:r[0],f1:r[1],lin:o.scale==='lin'}; }
  function sgColumn(g,colDur,pr){
    let c=sgCache.get(g); if(c) return c;
    if(!sgTmp||sgTmp.length!==pr.nb) sgTmp=new Float32Array(pr.nb);
    const db=bandDb(spectrumAt(an,(g+0.5)*colDur,2048,o.loop),2048,an.sr,freqEdges(pr.nb,pr.f0,pr.f1,pr.lin),sgTmp);
    c=new Uint8Array(pr.nb); for(let i=0;i<pr.nb;i++) c[i]=clamp((db[i]+120)/120,0,1)*255|0;     // dB guardados de -120 a 0
    sgCache.set(g,c); if(sgCache.size>8000){ let n=0; for(const k of sgCache.keys()){ sgCache.delete(k); if(++n>2000) break; } }
    return c;
  }
  function getLut(){
    const key=o.sgMap+o.color+o.color2+o.gainDb+o.sgContrast; if(key===sgLutKey) return sgLut;
    const stops=o.sgMap==='color'?[[0,0,0],hexRgb(o.color),[255,255,255]]:o.sgMap==='duo'?[[0,0,0],hexRgb(o.color),hexRgb(o.color2),[255,255,255]]:(SG_MAPS[o.sgMap]||SG_MAPS.fire);
    const lut=new Uint8ClampedArray(1024);
    for(let q=0;q<256;q++){ const db=q/255*120-120; let v=clamp((db+88+o.gainDb)/84,0,1); v=Math.pow(v,o.sgContrast);
      const x=v*(stops.length-1), i=Math.min(stops.length-2,Math.floor(x)), f=x-i, a=stops[i], b=stops[i+1];
      lut.set([a[0]+(b[0]-a[0])*f,a[1]+(b[1]-a[1])*f,a[2]+(b[2]-a[2])*f,255*Math.min(1,v*2.2)],q*4); }
    sgLutKey=key; return sgLut=lut;
  }
  function drawSpectrogram(t){
    const bx=box(), {x0,y0,bw,bh}=bx, pr=sgParams(), cols=Math.max(16,Math.min(1200,Math.floor(bw/(2*DPR)))), colDur=o.span/cols, colW=bw/cols;
    const key=pr.nb+':'+pr.f0+':'+pr.f1+':'+pr.lin+':'+colDur.toFixed(9)+':'+an.len+':'+o.loop;
    if(key!==sgKey){ sgCache.clear(); sgKey=key; }
    const tA=o.loop?t:Math.max(0,t), lut=getLut(), NB=pr.nb;
    if(sgCv.width!==cols||sgCv.height!==NB){ sgCv.width=cols; sgCv.height=NB; sgImg=null; }
    if(!sgImg) sgImg=sgCx.createImageData(cols,NB);
    const px=sgImg.data;
    const put=(c,g,dim)=>{ const col=(g>=0||o.loop)?sgColumn(g,colDur,pr):null;
      for(let i=0;i<NB;i++){ const q=((NB-1-i)*cols+c)*4, l=(col?col[i]:0)*4; px[q]=lut[l]; px[q+1]=lut[l+1]; px[q+2]=lut[l+2]; px[q+3]=lut[l+3]*dim; } };
    let cur=-1, off=0;
    if(o.dir==='sweep'){ const cyc=Math.floor(tA/o.span); cur=Math.min(cols-1,Math.floor((tA-cyc*o.span)/colDur));
      for(let c=0;c<cols;c++){ if(c<=cur) put(c,cyc*cols+c,1); else put(c,(cyc>0||o.loop)?(cyc-1)*cols+c:-1,o.fade?0.3:1); } }
    else { const k0=Math.floor(tA/colDur), frac=tA/colDur-k0, left=o.dir==='left';
      for(let a=0;a<cols;a++) put(left?a:cols-1-a,k0-a,o.fade?Math.max(0.1,1-a/cols*0.9):1);
      off=(left?1:-1)*frac*colW; }
    sgCx.putImageData(sgImg,0,0);
    vx.save(); vx.globalAlpha=o.alpha; vx.beginPath(); vx.rect(x0,y0,bw,bh); vx.clip(); vx.imageSmoothingEnabled=true;
    if(o.glow>0){ vx.shadowColor=o.color; vx.shadowBlur=o.glow*10*DPR; }
    vx.drawImage(sgCv,x0+off,y0,bw,bh); vx.shadowBlur=0;
    if(cur>=0){ vx.fillStyle=o.color; vx.globalAlpha=o.alpha*0.8; vx.fillRect(x0+(cur+1)*colW-DPR/2,y0,DPR,bh); }
    vx.restore();
  }

  return {
    options:o,
    /** Dibuja el segundo t del audio. dt = segundos desde el cuadro anterior (para estelas y caídas). */
    draw(t,dt){ size(); vx.clearRect(0,0,W,H); if(!an) return; dt=dt||1/60;
      if(o.mode==='wave') drawWave(t); else if(o.mode==='osc') drawOsc(t,dt); else if(o.mode==='spectrum') drawSpectrum(t,dt);
      else if(o.mode==='spectrogram') drawSpectrogram(t); else drawOverview(t); },
    set(p){ Object.assign(o,p); if(p&&('oscTrail' in p||'mode' in p)) tx.clearRect(0,0,trl.width,trl.height); },
    setAnalysis(a){ an=a; sgCache.clear(); sgKey=''; ovKey=''; specPrev=null; tx.clearRect(0,0,trl.width,trl.height); },
    /** Para overview: convierte un clic en el canvas a segundo del loop (para saltar a esa parte). */
    timeAtX(clientX){ const r=canvas.getBoundingClientRect(), b=o.box; return clamp(((clientX-r.left)/r.width-b.x)/b.w,0,1)*(an?an.dur:0); }
  };
}

/* ======================= 3. Reproductor de loops =======================
   Velocidad y tono INDEPENDIENTES:
   - La velocidad se hace con playbackRate (acelera y sube el tono a la vez, como un vinilo).
   - Un pitch shifter granular (AudioWorklet) corrige el tono: ratio = 2^(semitonos/12) / velocidad.
   Así ×1.5 de velocidad con 0 semitonos suena más rápido pero en el mismo tono.
   Con keepPitch=false funciona como vinilo: semitonos y velocidad se multiplican. */
const WORKLET=`
class WKPitch extends AudioWorkletProcessor{
  static get parameterDescriptors(){ return [{name:'ratio',defaultValue:1,minValue:0.25,maxValue:4,automationRate:'k-rate'}]; }
  constructor(){ super(); this.W=Math.round(sampleRate*0.05); this.L=this.W*2+16; this.buf=[new Float32Array(this.L),new Float32Array(this.L)]; this.w=0; this.ph=0; }
  process(ins,outs,p){
    const inp=ins[0], out=outs[0], r=p.ratio[0], W=this.W, L=this.L, n=out[0].length;
    const chs=Math.min(2,out.length);
    for(let i=0;i<n;i++){
      for(let c=0;c<2;c++){ const src=inp[c]||inp[0]; this.buf[c][this.w]=src?src[i]:0; }
      this.ph+=(1-r)/W; this.ph-=Math.floor(this.ph);
      const p1=this.ph, p2=(this.ph+0.5)%1, g1=Math.sin(Math.PI*p1)**2, g2=Math.sin(Math.PI*p2)**2;
      for(let c=0;c<chs;c++){ const b=this.buf[c];
        const rd=d=>{ let x=this.w-d-2; x-=Math.floor(x/L)*L; const k=Math.floor(x), f=x-k; return b[k]*(1-f)+b[(k+1)%L]*f; };
        out[c][i]=rd(p1*W)*g1+rd(p2*W)*g2; }
      this.w=(this.w+1)%L;
    }
    return true;
  }
}
registerProcessor('wk-pitch',WKPitch);`;

async function createPlayer(ctx){
  if(!ctx.__wkPitch){   // data: funciona también abriendo el archivo directo (file://); blob: como respaldo
    try{ await ctx.audioWorklet.addModule('data:text/javascript;charset=utf-8,'+encodeURIComponent(WORKLET)); }
    catch(e){ await ctx.audioWorklet.addModule(URL.createObjectURL(new Blob([WORKLET],{type:'text/javascript'}))); }
    ctx.__wkPitch=true; }
  const shifter=new AudioWorkletNode(ctx,'wk-pitch',{numberOfInputs:1,numberOfOutputs:1,outputChannelCount:[2]});
  const vol=ctx.createGain(); shifter.connect(vol); vol.connect(ctx.destination);
  let buf=null, src=null, speed=1, semis=0, keepPitch=true, playing=false, pos=0, t0=0, onEnd=null;
  const pf=()=>Math.pow(2,semis/12);
  const rate=()=>keepPitch?speed:speed*pf();                 // a qué velocidad se lee el audio
  const shift=()=>keepPitch?pf()/speed:1;                    // cuánto corrige el pitch shifter
  function now(){ return playing?pos+(ctx.currentTime-t0)*rate():pos; }
  function apply(){
    if(playing){ pos=now(); t0=ctx.currentTime; }
    if(src) src.playbackRate.setTargetAtTime(rate(),ctx.currentTime,0.005);
    shifter.parameters.get('ratio').setTargetAtTime(clamp(shift(),0.25,4),ctx.currentTime,0.005);
  }
  return {
    load(audioBuffer){ const was=playing; this.stop(); buf=audioBuffer; pos=0; if(was) this.play(); },
    play(){ if(!buf||playing) return; if(ctx.state==='suspended'&&!(window.OfflineAudioContext&&ctx instanceof OfflineAudioContext)) ctx.resume();
      src=ctx.createBufferSource(); src.buffer=buf; src.loop=true; src.playbackRate.value=rate(); src.connect(shifter);
      src.start(0,mod(pos,buf.duration)); t0=ctx.currentTime; playing=true; apply(); },
    pause(){ if(!playing) return; pos=now(); playing=false; try{ src.stop(); }catch(e){} src.disconnect(); src=null; },
    stop(){ this.pause(); pos=0; },
    seek(sec){ const was=playing; this.pause(); pos=sec; if(was) this.play(); },
    /** Posición sin envolver (sigue creciendo en cada vuelta). Pásala tal cual a visualizer.draw(). */
    get position(){ return now(); },
    /** Posición dentro del loop (0 … duración). */
    get loopPosition(){ return buf?mod(now(),buf.duration):0; },
    get duration(){ return buf?buf.duration:0; },
    get playing(){ return playing; },
    setSemitones(s){ semis=clamp(s,-24,24); apply(); }, get semitones(){ return semis; },
    setSpeed(r){ speed=clamp(r,0.25,4); apply(); }, get speed(){ return speed; },
    setKeepPitch(b){ keepPitch=!!b; apply(); }, get keepPitch(){ return keepPitch; },
    setVolume(v){ vol.gain.value=v; },
    output:vol
  };
}

/* ======================= 4. Tiempos, BPM, semitonos ======================= */
const Tempo={
  beatSec:bpm=>60/bpm,                                         // 1 tiempo (negra)
  barSec:(bpm,bpb)=>60/bpm*(bpb||4),                           // 1 compás
  /** Segundo en que cae compás/tiempo (bar y beat empiezan en 1; beat 2.5 = "2 y"). start = dónde empieza el compás 1. */
  barBeatTime:(bar,beat,bpm,bpb,start)=>(start||0)+((bar-1)*(bpb||4)+(beat-1))*60/bpm,
  /** Compás y tiempo más cercanos al segundo t (redondea a medio tiempo). */
  nearestBarBeat(t,bpm,bpb,start){ bpb=bpb||4; const b=Math.max(0,Math.round((t-(start||0))/(60/bpm)*2)/2), bar=Math.floor(b/bpb)+1; return [bar,b-(bar-1)*bpb+1]; },
  /** Ajusta un tiempo a la cuadrícula (div=1 tiempo, 0.5 corchea, 0.25 semicorchea, 4 compás de 4/4). */
  snap:(t,bpm,div,start)=>{ const g=60/bpm*(div||1), s=start||0; return s+Math.round((t-s)/g)*g; },
  /** Adivina el BPM de un loop por su duración: prueba 1, 2, 4, 8 y 16 compases. */
  guessBpm(dur,o){ o=Object.assign({min:70,max:180,bpb:4},o); const out=[];
    for(const bars of [1,2,4,8,16]){ const bpm=60*bars*o.bpb/dur; if(bpm>=o.min&&bpm<=o.max) out.push({bpm:Math.round(bpm*100)/100,bars,clean:Math.abs(bpm-Math.round(bpm))<0.05}); }
    return out.sort((a,b)=>b.clean-a.clean); },
  /** Velocidad para llevar un loop de su BPM original a otro BPM. */
  speedForBpm:(fromBpm,toBpm)=>toBpm/fromBpm,
  /** Velocidad para que un loop de "dur" segundos dure exactamente "beats" tiempos a "bpm" (modo "Al BPM" de Estela). */
  fitRate:(dur,beats,bpm)=>dur/(beats*60/bpm),
  semisToRatio:s=>Math.pow(2,s/12), ratioToSemis:r=>12*Math.log2(r), centsToRatio:c=>Math.pow(2,c/1200),
  fmt(t){ const n=t<0; t=Math.abs(t); const m=Math.floor(t/60), s=t-m*60; return (n?'-':'')+m+':'+(s<10?'0':'')+s.toFixed(2); }
};

global.WaveKit={analyze,decodeFile,createVisualizer,createPlayer,Tempo,spectrumAt,bandDb,freqEdges,DEFAULTS,RANGES,SG_MAPS};
})(typeof window!=='undefined'?window:globalThis);
