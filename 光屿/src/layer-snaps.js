// Snapshot targets once at pointer-down. No canvas reads or layer references
// are needed during a drag. Coordinates stay local to the active artboard.
function collectLayerSnaps(b,selectedLayers,onVisible) {
  if (b.psdArtboard?.hidden) return [];
  const moving=new Set(selectedLayers.map(l=>l.id)), seen=new Set(), targets=[];
  function add(r) {
    const key=[r.x,r.y,r.w,r.h].join(',');
    if (seen.has(key)) return;
    seen.add(key);
    targets.push({bx:r.x,by:r.y,w:r.w,h:r.h});
  }
  function intersect(a,b) {
    const x=Math.max(a.x,b.x),y=Math.max(a.y,b.y);
    const w=Math.min(a.x+a.w,b.x+b.w)-x,h=Math.min(a.y+a.h,b.y+b.h)-y;
    if (w>0 && h>0) return {x,y,w,h};
  }
  function node({layer:l,folder:f,children},limit) {
    if (f) {
      if (!f.visible || f.opacity===0) return;
      if (f.mask && !f.maskDisabled) {
        const r=contentBox(effectiveMask(f));
        if (!r) return;
        limit=intersect(limit,{x:r.left,y:r.top,w:r.right-r.left,h:r.bottom-r.top});
        if (!limit) return;
      }
      return tree(children,limit);
    }
    // Locked content still makes a useful reference. A fully transparent
    // layer does not, even though it has a transform box in the inspector.
    if (moving.has(l.id) || !l.visible || !l.alpha || l.psdReference || l.psdAdjustment ||
        !intersect(l,limit) || !contentBox(masked(l))) return;
    const r=intersect(layerFrame(l),limit);
    if (r) {add(r);onVisible?.(l,r)}
    return r;
  }
  function tree(nodes,limit) {
    let left=Infinity,top=Infinity,right=-Infinity,bottom=-Infinity;
    for (const {base,clips} of clippingRuns(nodes)) {
      const r=node(base,limit);
      if (!r) continue;
      // Clips cannot provide a guide beyond the bounds of their visible base.
      for (const clip of clips) node(clip,r);
      left=Math.min(left,r.x);top=Math.min(top,r.y);
      right=Math.max(right,r.x+r.w);bottom=Math.max(bottom,r.y+r.h);
    }
    if (right>left) return {x:left,y:top,w:right-left,h:bottom-top};
  }
  const board={x:0,y:0,w:b.w,h:b.h};
  add(board);
  tree(layerTree(b.layers),board);
  return targets;
}

function snapLayerMove(frame,dx,dy,candidates,zoom) {
  const scale=Number.isFinite(zoom)&&zoom>0?zoom:1, tolerance=4/scale;
  const moving={bx:frame.x+dx,by:frame.y+dy,w:frame.w,h:frame.h};
  const peers=[],containers=[];
  // A background or panel enclosing the selection offers alignment guides,
  // but must not count as an obstacle between neighbouring objects.
  for (const b of candidates) {
    const encloses=b===candidates[0] || (b.bx<=moving.bx+tolerance && b.by<=moving.by+tolerance &&
      b.bx+b.w>=moving.bx+moving.w-tolerance && b.by+b.h>=moving.by+moving.h-tolerance);
    (encloses?containers:peers).push(b);
  }
  // The artboard solver uses a 6 px threshold. Adjust its scale for 4 px
  // and disable the preset board gap. Only actual equal gaps apply here.
  const options=[];
  for (const refs of [peers,containers]) if (refs.length)
    options.push(snapBoard(moving,refs,scale*6/4,0));
  const lines=[];
  function solve(vertical,raw) {
    let best=Infinity,delta=raw,guides=[];
    for (const result of options) {
      // A distance marker runs along the solved axis, a guide across it.
      const axis=result.lines.filter(l=>{
        const verticalLine=l.x1===l.x2;
        return l.label ? verticalLine===vertical : verticalLine!==vertical;
      });
      if (!axis.length) continue;
      const exact=vertical?result.by-frame.y:result.bx-frame.x;
      const n=Math.round(exact)||0, correction=Math.abs(n-raw);
      if (correction>tolerance || correction>=best || (!raw && n)) continue;
      // Unlike separate artboards, a layer snapped flush to the *outside*
      // of its board would vanish. Never pull it out of view.
      const start=vertical?frame.y:frame.x, size=vertical?frame.h:frame.w;
      const extent=vertical?candidates[0].h:candidates[0].w;
      if (start+n>=extent || start+n+size<=0) continue;
      // Never show equal-distance labels for unequal pixel gaps. For mixed
      // even/odd centres allow the nearest pixel only when visually aligned.
      if (Math.abs(n-exact)>(axis[0].label?1e-6:.5/scale)) continue;
      best=correction;delta=n;guides=axis;
    }
    lines.push(...guides);
    return delta;
  }
  dx=solve(false,dx);dy=solve(true,dy);
  // The two axes may have been solved by different sets of references.
  const x=frame.x+dx,y=frame.y+dy;
  for (const l of lines) {
    if (l.label) continue;
    if (l.x1===l.x2) {
      l.y1=Math.min(l.y1,y);l.y2=Math.max(l.y2,y+frame.h);
    } else {
      l.x1=Math.min(l.x1,x);l.x2=Math.max(l.x2,x+frame.w);
    }
  }
  return {dx,dy,lines};
}
