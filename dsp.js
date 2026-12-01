// On-device voice analysis. All math runs in the browser; audio never leaves the phone.
function analyze(x, sr){
  const hop=Math.round(sr*0.01), win=Math.round(sr*0.04);
  const nF=Math.max(0,Math.floor((x.length-win)/hop));
  const rms=new Float32Array(nF);
  for(let f=0;f<nF;f++){let s=0;for(let i=0;i<win;i++){const v=x[f*hop+i];s+=v*v}rms[f]=Math.sqrt(s/win)}
  const sorted=Array.from(rms).sort((a,b)=>a-b);
  const peak=sorted[Math.floor(sorted.length*0.95)]||1e-6;
  const floor=sorted[Math.floor(sorted.length*0.1)]||0;
  const thr=Math.min(peak*0.3,Math.max(peak*0.1,floor*2));
  const voicedE=Array.from(rms,v=>v>thr);
  // pauses
  let pauses=0,run=0,silent=0;
  for(let f=0;f<nF;f++){ if(!voicedE[f]){silent++;run++} else {if(run>=20)pauses++;run=0} }
  if(run>=20)pauses++;
  const pauseRatio=nF?silent/nF:0;
  // F0 + HNR per frame by normalised autocorrelation
  const minLag=Math.floor(sr/400), maxLag=Math.floor(sr/70);
  const f0s=[],hnrs=[];
  for(let f=0;f<nF;f+=2){
    if(!voicedE[f])continue;
    const o=f*hop;let r0=0;for(let i=0;i<win;i++)r0+=x[o+i]*x[o+i];
    if(r0<=0)continue;
    let best=0,bl=0;const ac=new Float32Array(maxLag+2);
    for(let l=minLag;l<=maxLag+1;l++){let s=0;for(let i=0;i<win-l;i++)s+=x[o+i]*x[o+i+l];ac[l]=s/r0}
    for(let l=minLag+1;l<=maxLag;l++){if(ac[l]>ac[l-1]&&ac[l]>=ac[l+1]&&ac[l]>best){best=ac[l];bl=l}}
    if(best>0.5&&bl){f0s.push(sr/bl);hnrs.push(10*Math.log10(Math.min(best,0.999)/(1-Math.min(best,0.999))))}
  }
  const med=a=>{if(!a.length)return NaN;const s=[...a].sort((p,q)=>p-q);return s[Math.floor(s.length/2)]};
  const f0=med(f0s);
  if(!isFinite(f0)||f0s.length<8)return {ok:false,pauses,pauseRatio,reason:'voiced speech not detected'};
  // cycle-level peaks for jitter/shimmer
  const T=sr/f0;const pk=[];
  // start at strongest voiced region
  let startF=0,bestE=0;for(let f=0;f<nF;f++){if(rms[f]>bestE){bestE=rms[f];startF=f}}
  let pos=startF*hop;let end=Math.min(x.length-Math.ceil(T)*2,pos+sr*6);
  // find first peak
  let m=-1,mi=pos;for(let i=pos;i<pos+T;i++){if(x[i]>m){m=x[i];mi=i}}
  let cur=mi;
  const periods=[],amps=[];
  let prev=null;
  while(cur+1.3*T<x.length&&cur<end){
    const c=Math.round(cur+T);let mb=-1e9,mp=c;
    for(let i=Math.round(c-0.25*T);i<=Math.round(c+0.25*T);i++){if(x[i]>mb){mb=x[i];mp=i}}
    // parabolic refine
    const a=x[mp-1],b=x[mp],d=x[mp+1];const den=a-2*b+d;const off=den?0.5*(a-d)/den:0;
    const p=mp+off;
    if(prev!==null){periods.push(p-prev.p);amps.push(b)}
    prev={p,b};cur=mp;
  }
  // use only stable stretch: drop periods far from median
  const mp=med(periods);const J=[],S=[];
  for(let i=1;i<periods.length;i++){
    if(Math.abs(periods[i]-mp)<0.3*mp&&Math.abs(periods[i-1]-mp)<0.3*mp){J.push(Math.abs(periods[i]-periods[i-1]));if(amps[i]>0&&amps[i-1]>0)S.push(Math.abs(amps[i]-amps[i-1])/((amps[i]+amps[i-1])/2))}
  }
  if(J.length<20)return {ok:false,pauses,pauseRatio,f0,reason:'not enough steady voicing (hold "aaah")'};
  const mean=a=>a.reduce((p,q)=>p+q,0)/a.length;
  const jitter=100*mean(J)/mp;
  const shimmer=100*mean(S)/1; // mean relative amplitude difference
  return {ok:true,f0,jitter,shimmer,hnr:med(hnrs),pauses,pauseRatio,cycles:J.length,
    f0sd:Math.sqrt(mean(f0s.map(v=>(v-f0)**2)))};
}
if(typeof module!=='undefined')module.exports={analyze};
