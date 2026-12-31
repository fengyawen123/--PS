// Preserve the compact warnings API while retaining every affected layer.
// Names are display-only. A selection target must survive duplicate names.
function psdWarnings() {
  const summary=new Set(),report=[];
  let scope={},start=0;
  return {
    report,
    [Symbol.iterator](){return summary[Symbol.iterator]()},
    at(board,layer,groups=layer?.groups||[]){
      scope={board:board.title||board.name,bid:board.bid,id:layer?.id,
        path:[...groups.map(group=>group.name),layer?.name].filter(Boolean).join(' / ')};
      start=report.length;
    },
    identify(id,folder=false){
      for(let i=start;i<report.length;i++)Object.assign(report[i],{id,folder});
    },
    add(message){
      summary.add(message);
      for(let i=start;i<report.length;i++)if(report[i].message===message)return;
      report.push({...scope,message});
    }
  };
}
function psdLayerWarnings(l,warnings){
  if(l.filter!=='none'||l.adj.some(Boolean)||l.levels)
    warnings.add('调色、色阶和滤镜将写入对应图层的像素');
  if(l.mask&&(l.feather||(l.density??100)!==100))
    warnings.add('蒙版的浓度和羽化效果将写入蒙版像素');
  if(smartLayer(l))for(const note of smartRenderNotes(l.psdSpecial.placedLayer))warnings.add(note);
  if(l.psdAdjustment&&!l.psdChanged){
    const note=psdAdjustmentNote(l.psdAdjustment);
    if(note)warnings.add(note);
  }
}
// Preflight without encoding a PSD or allocating full-size canvases.
function psdIssues(list){
  const warnings=psdWarnings(),engine=pathTypeEngine(list);
  for(const board of list){
    const groups=new Set();
    for(const l of board.layers){
      if(l.psdReference&&!l.visible)continue;
      for(const f of l.groups||[])if(!groups.has(f)){
        groups.add(f);
        warnings.at(board,f,l.groups.slice(0,l.groups.indexOf(f)));
        if(f.effects||f.blendMode==='pass through'&&f.opacity<1)
          warnings.add('组样式或穿透混合可能存在显示差异');
        warnings.identify(f.id,true);
      }
      warnings.at(board,l);
      psdLayerWarnings(l,warnings);
      const raster=l.levels||l.filter!=='none'||l.adj.some(Boolean),s=l.psdSpecial;
      if(l.text){
        const t=l.psdText;
        if(raster)warnings.add('调色或滤镜处理过的文字将导出为像素图层');
        else if(pathTypeWarning(t,engine))warnings.add(pathTypeWarning(t,engine));
        const fonts=new Set([l.text.font,t?.style?.font?.name,...(t?.styleRuns||[]).map(r=>r.style?.font?.name)]);
        for(const face of fonts)if(face&&psdLocalFaces.get(face)===null)
          warnings.add('本机缺少字体「'+face+'」，编辑后排版可能变化');
      }
      if(s){
        if((raster||l.psdChanged)&&!l.vector)warnings.add('改过像素或调色的智能对象和矢量图层将按当前外观导出为像素');
        else if(s.placedLayer&&!s.asset)warnings.add('缺少智能对象源文件，将按像素图层导出');
        else if(s.asset?.linkedFile)warnings.add('外链智能对象依赖原始路径，移交 PSD 时请一并提供源文件');
      }
      if(needsEffectReference(l.psdEffects))warnings.add('图层样式在光屿中的显示可能与原稿不同');
      if(l.psdBlendClips===false)warnings.add('已保留独立混合的剪贴设置，当前按组混合预览');
    }
  }
  return warnings.report;
}
function showPsdCheck(list){
  const report=psdIssues(list);
  const count=list.reduce((sum,b)=>sum+b.layers.filter(l=>!l.psdReference||l.visible).length,0);
  showPsdReport(report,[],list.length+' 个画板 · '+count+' 个图层 · '+report.length+' 项提醒');
}
function showPsdReport(report,warnings=[],summary=''){
  const items=report?.length?report:warnings.map(message=>({message}));
  const rows=items.map(({id,board,path,message},i)=>
    '<div class="psdIssue"><div><b>'+esc([board,path].filter(Boolean).join(' / '))+
    '</b><p>'+esc(message)+'</p></div>'+
    (id==null?'':'<button type="button" data-psd-target="'+i+'">定位</button>')+'</div>').join('');
  dialog(summary?'PSD 兼容性检查':'PSD 兼容性说明',
    '<div class="psdReport"><strong>'+esc(summary||'导入时发现 '+items.length+' 项提醒')+'</strong>'+
    (rows||'<p>当前图层未发现已知的兼容性问题。</p>')+
    '<small>检查常见的预览差异和导出限制。请保留原始 PSD，另存 .gy 项目可继续编辑。</small></div>',null,'知道了');
  for(const button of $$('#fields [data-psd-target]')){
    button.onclick=()=>{
      const entry=items[+button.dataset.psdTarget];
      const matches=l=>entry.folder?l.groups?.some(f=>f.id===entry.id):l.id===entry.id;
      const b=boards.find(board=>(entry.bid==null||board.bid===entry.bid)&&board.layers.some(matches));
      if(!b)return;
      modal.close();activateBoard(b,b!==doc,false);selectOnCanvas(b.layers.find(matches));
    };
  }
}
function confirmPsdExport(report,warnings=[],batch=false){
  const items=report?.length?report:warnings.map(message=>({message}));
  const lines=items.slice(0,8).map(item=>{
    const path=[item.board,item.path].filter(Boolean).join(' / ');
    const label=path.length>64?path.slice(0,28)+'…'+path.slice(-32):path;
    return (label?'「'+label+'」':'')+item.message;
  });
  if(items.length>lines.length)lines.push('另有 '+(items.length-lines.length)+' 项，详见「文件 → PSD 兼容性检查」。');
  const ui=$('#progress'),hidden=ui.hidden;
  ui.hidden=true;
  try{
    return confirm(lines.join('\n')+'\n\n保留完整编辑能力请另存 .gy 项目。继续'+(batch?'批量':'')+'导出 PSD 副本？');
  }finally{ui.hidden=hidden}
}
