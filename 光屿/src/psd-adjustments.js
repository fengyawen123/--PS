// Native PSD adjustments operate on the composite below the layer, never on
// its (usually absent) cache. Keep descriptors immutable for undo and export.
const psdAdjustmentNames=new Map([
  ['invert','反相'],['levels','色阶'],['curves','曲线'],['threshold','阈值'],
  ['posterize','色调分离'],['black & white','黑白'],['exposure','曝光度'],
  ['brightness/contrast','亮度/对比度']
]);
function psdAdjustmentNote(a) {
  if(!a)return '';
  const label=psdAdjustmentNames.get(a.type);
  if(!label)return '暂不显示此调整（'+a.type+'），保留原参数供 PSD 回写';
  if(a.type==='black & white'&&a.useTint)return '黑白预览未模拟色调，PSD 保留原参数';
  if(['black & white','exposure','brightness/contrast','threshold'].includes(a.type)||
      (a.type==='curves'&&!a.values))return label+'为近似预览，PSD 保留原参数';
  return '';
}
function psdAdjustmentMap(a) {
  // Generate channel tables only once per draw, even for a large document.
  const byte=v=>clamp(round(v),0,255);
  if(a.type==='black & white'){
    const r=a.reds??40,g=a.greens??40,b=a.blues??20,y=a.yellows??60,m=a.magentas??80,c=a.cyans??60;
    return (d,i)=>{
      const R=d[i],G=d[i+1],B=d[i+2];
      const low=Math.min(R,G,B), high=Math.max(R,G,B), mid=R+G+B-high-low;
      const primary=high===R?r:high===G?g:b, secondary=low===R?c:low===G?m:y;
      d[i]=d[i+1]=d[i+2]=byte(low+((high-mid)*primary+(mid-low)*secondary)/100);
    };
  }
  if(a.type==='threshold'){
    const level=a.level??128;
    return (d,i)=>{d[i]=d[i+1]=d[i+2]=(.299*d[i]+.587*d[i+1]+.114*d[i+2])>=level?255:0};
  }
  function sampleCurve(n,v) {
    const values=a.values?.[n];
    if(values?.length===256)return values[v];
    const points=a.channels?.[n];
    if(!Array.isArray(points)||!points.length)return v;
    if(v<=points[0].input)return points[0].output;
    for(let i=1;i<points.length;i++){
      const p=points[i-1],q=points[i];
      if(v<=q.input)return p.output+(v-p.input)*(q.output-p.output)/(q.input-p.input);
    }
    return points.at(-1).output;
  }
  function sampleLevels(n,v) {
    const p=a.channels?.[n];
    if(!p)return v;
    const low=p.shadowInput??0,high=p.highlightInput??255;
    const t=clamp((v-low)/Math.max(1,high-low),0,1)**(1/Math.max(.01,p.midtoneInput??1));
    return (p.shadowOutput??0)*(1-t)+(p.highlightOutput??255)*t;
  }
  function value(ch,v) {
    switch(a.type){
      case 'invert':return 255-v;
      case 'posterize':{
        const n=clamp(a.levels??4,2,255)-1;
        return round(v*n/255)*255/n;
      }
      case 'levels':return sampleLevels(0,sampleLevels(ch,v));
      case 'curves':return sampleCurve(0,sampleCurve(ch,v));
      case 'exposure':{
        const x=v/255,linear=x<=.04045?x/12.92:((x+.055)/1.055)**2.4;
        const y=clamp(linear*2**(a.exposure||0)+(a.offset||0),0,1)**(1/Math.max(.01,a.gamma??1));
        return 255*(y<=.0031308?12.92*y:1.055*y**(1/2.4)-.055);
      }
      case 'brightness/contrast':{
        const contrast=clamp((a.contrast||0)/100,-1,.99);
        const mean=a.meanValue??127.5,bright=a.brightness||0;
        const x=a.useLegacy?v+bright:v+bright*(bright>0?255-v:v)/150;
        return (x-mean)*(contrast>=0?1/(1-contrast):1+contrast)+mean;
      }
    }
  }
  const tables=[1,2,3].map(ch=>Uint8ClampedArray.from({length:256},(_,v)=>value(ch,v)));
  return (d,i)=>{d[i]=tables[0][d[i]];d[i+1]=tables[1][d[i+1]];d[i+2]=tables[2][d[i+2]]};
}
function paintPsdAdjustment(g,l) {
  if(!psdAdjustmentNames.has(l.psdAdjustment.type))return;
  const apply=psdAdjustmentMap(l.psdAdjustment);
  const {width:w,height:h}=g.canvas,opacity=l.alpha/100;
  const strip=Math.min(h,Math.max(1,Math.floor(262144/w)));
  const mask=!l.maskDisabled&&effectiveMask(l);
  const s=l.psdSpecial;
  const vector=s?.vectorMask&&!s.vectorMask.disable&&psdPathMask(s,l.src.width,l.src.height);
  const mg=(mask||vector)&&ctx(cn(w,strip));
  // In clipping runs g maps board space into the base layer's coordinates.
  const matrix=mg&&g.getTransform().multiply(fromLocal(l));
  const blend=l.mode!=='source-over'&&ctx(cn(w,strip));
  const top=blend&&ctx(cn(w,strip));
  try{
    for(let y=0;y<h;y+=strip){
      const height=Math.min(strip,h-y);
      const image=g.getImageData(0,y,w,height),d=image.data;
      let alpha;
      if(mg){
        mg.resetTransform();mg.clearRect(0,0,w,strip);
        mg.setTransform(matrix.a,matrix.b,matrix.c,matrix.d,matrix.e,matrix.f-y);
        mg.globalCompositeOperation='source-over';mg.drawImage(mask||vector,0,0);
        if(mask&&vector){mg.globalCompositeOperation='destination-in';mg.drawImage(vector,0,0)}
        alpha=mg.getImageData(0,0,w,height).data;
      }
      // Canvas blend operations modify alpha. Blend on opaque scratch
      // buffers, then restore the silhouette and mix by the mask strength.
      if(blend){
        const copy=new ImageData(new Uint8ClampedArray(d),w,height),rgb=copy.data;
        for(let i=3;i<rgb.length;i+=4)rgb[i]=255;
        blend.putImageData(copy,0,0);
        for(let i=0;i<rgb.length;i+=4)apply(rgb,i);
        top.putImageData(copy,0,0);
        blend.globalCompositeOperation=l.mode;blend.drawImage(top.canvas,0,0);
        const out=blend.getImageData(0,0,w,height).data;
        for(let i=0;i<d.length;i+=4){
          const t=alpha?opacity*alpha[i+3]/255:opacity;
          for(let j=i;j<i+3;j++)d[j]+=t*(out[j]-d[j]);
        }
      }else{
        for(let i=0;i<d.length;i+=4){
          if(!d[i+3])continue;
          const t=alpha?opacity*alpha[i+3]/255:opacity;
          if(!t)continue;
          const r=d[i],green=d[i+1],b=d[i+2];
          apply(d,i);
          if(t!==1){
            d[i]=r+t*(d[i]-r);d[i+1]=green+t*(d[i+1]-green);d[i+2]=b+t*(d[i+2]-b);
          }
        }
      }
      g.putImageData(image,0,y);
    }
  }finally{
    for(const c of [mg?.canvas,blend?.canvas,top?.canvas,vector])if(c)c.width=0;
  }
}

// The document history shares descriptors by reference. Always replace the
// changed descriptor (and channel) so undo restores the native PSD values.
function psdAdjustmentPanel(p,l,channel=0) {
  const a=l.psdAdjustment,type=a.type,title=psdAdjustmentNames.get(type)||type;
  const levels=type==='levels';
  const controls=new Map([
    ['levels',[
      ['shadowInput','输入黑场',0,254,0],['midtoneInput','中间调',.01,9.99,1,.01],
      ['highlightInput','输入白场',1,255,255],['shadowOutput','输出黑场',0,255,0],
      ['highlightOutput','输出白场',0,255,255]
    ]],
    ['brightness/contrast',[['brightness','亮度',-150,150,0],['contrast','对比度',-100,100,0]]],
    ['black & white',[
      ['reds','红色',-200,300,40],['yellows','黄色',-200,300,60],
      ['greens','绿色',-200,300,40],['cyans','青色',-200,300,60],
      ['blues','蓝色',-200,300,20],['magentas','洋红',-200,300,80]
    ]],
    ['exposure',[['exposure','曝光度',-20,20,0,.01],['offset','位移',-.5,.5,0,.001],['gamma','灰度系数',.01,9.99,1,.01]]],
    ['threshold',[['level','阈值',1,255,128]]],
    ['posterize',[['levels','色阶数',2,255,4]]]
  ]).get(type)||[];
  const values=levels?a.channels?.[channel]||{}:a;
  const info=psdAdjustmentNote(a)||'可在图层面板调整不透明度，也可用蒙版控制作用范围。';
  const items=controls.map(([key,label,min,max,defaultValue,step=1],i)=>{
    const attrs=' data-psd-control="'+i+'" min="'+min+'" max="'+max+'" step="'+step+'" value="'+esc(values[key]??defaultValue)+'"';
    return '<div class="control"><label for="native-'+key+'">'+label+'</label>'+
      '<input type="number" id="native-'+key+'"'+attrs+'><input type="range" aria-label="'+label+'"'+attrs+'></div>';
  });
  p.innerHTML='<div class="psdAdjustment"><b>'+esc(title)+' · 调整图层</b>'+
    (levels?select('通道','channels',{0:'RGB',1:'红',2:'绿',3:'蓝'},String(channel)):'')+
    items.join('')+'<small>'+esc(info)+'</small></div>';
  if(layerLocked(l)||!layerVisible(l)||doc.psdArtboard?.hidden)
    for(const el of p.querySelectorAll('input'))el.disabled=true;
  if(levels)p.querySelector('select').onchange=e=>psdAdjustmentPanel(p,l,+e.target.value);
  const pane=p.querySelector('.psdAdjustment');
  function update(el,final){
    if(el.dataset.psdControl===undefined||cur()!==l)return;
    if(!writable(l,true)){if(final)psdAdjustmentPanel(p,l,channel);return}
    const [key,label,min,max,initial,step=1]=controls[+el.dataset.psdControl];
    const value=el.valueAsNumber;
    if(!Number.isFinite(value)&&!final)return;
    const current=l.psdAdjustment;
    const source=levels?current.channels?.[channel]||{}:current;
    let n=Number.isFinite(value)?clamp(+(round(value/step)*step).toFixed(4),min,max):source[key]??initial;
    if(key==='shadowInput')n=Math.min(n,(source.highlightInput??255)-1);
    if(key==='highlightInput')n=Math.max(n,(source.shadowInput??0)+1);
    for(const t of el.parentElement.querySelectorAll('input'))if(t!==el||final)t.value=n;
    if(n!==(source[key]??initial)){
      if(levels){
        const channels=[...(current.channels||[])];
        channels[channel]={...source,[key]:n};
        l.psdAdjustment={...current,channels};
      }else l.psdAdjustment={...current,[key]:n};
      pending=true;compare=false;draw();status();
    }
    if(final&&pending)commit(title+' · '+label,false);
  }
  pane.oninput=e=>update(e.target,false);
  pane.onchange=e=>update(e.target,true);
}
