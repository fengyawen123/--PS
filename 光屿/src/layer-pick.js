// Pick in board-local coordinates. Reuse one tiny readback surface so a
// click doesn't need to copy an entire layer or its mask back from the GPU.
let pickContext;
const pickVectorMasks = new WeakMap();
function pickAlpha(source, point, matrix) {
  const g = pickContext ??= cn(1, 1).getContext('2d', {willReadFrequently:true});
  g.resetTransform();
  g.clearRect(0, 0, 1, 1);
  g.translate(-point.x, -point.y);
  if (matrix) g.transform(matrix.a,matrix.b,matrix.c,matrix.d,matrix.e,matrix.f);
  g.drawImage(source, 0, 0);
  return g.getImageData(0, 0, 1, 1).data[3] / 255;
}

function* pickCandidates(p, textOnly, target=doc) {
  if (target.psdArtboard?.hidden || p.x<0 || p.y<0 || p.x>=target.w || p.y>=target.h) return;
  // Sample the actual board pixel at this position. Subpixel interpolation
  // here can make the transparent side of a clipping edge clickable.
  const point={x:Math.floor(p.x),y:Math.floor(p.y)};
  const maskAlpha=f=>f.mask&&!f.maskDisabled?pickAlpha(effectiveMask(f),point):1;
  function baseAlpha({layer:l,folder:f,children}) {
    // A locked layer or a non-text layer can still mask selectable content.
    // Text bases clip to glyph alpha, not the editable text bounding box.
    if (l) return l.visible && l.alpha && inside(p,l)
      ? pickAlpha(masked(l),point,fromLocal(l))*l.alpha/100 : 0;
    if (!f.visible || !f.opacity) return 0;
    let alpha=0;
    for (const {base} of clippingRuns(children)) {
      alpha+=(1-alpha)*baseAlpha(base);
      if (alpha>=1) break;
    }
    return alpha*f.opacity*maskAlpha(f);
  }
  function* pickTree(nodes,opacity) {
    for (const {base,clips} of clippingRuns(nodes).reverse()) {
      if (clips.length) {
        const a=opacity*baseAlpha(base);
        if (a>0) for (const clip of clips.reverse()) yield* pickNode(clip,a);
      }
      yield* pickNode(base,opacity);
    }
  }
  function* pickNode({layer:l,folder:f,children},opacity) {
    if (f) {
      if (!f.visible || f.lock || !f.opacity) return;
      const a=opacity*f.opacity*maskAlpha(f);
      if (a>0) yield* pickTree(children,a);
      return;
    }
    if ((textOnly && !l.text) || l.psdReference || l.psdAdjustment ||
        !l.visible || l.lock || !l.alpha || !inside(p,l)) return;
    let alpha = opacity*l.alpha/100;
    const m = fromLocal(l);
    if (l.mask && !l.maskDisabled) alpha *= pickAlpha(effectiveMask(l),point,m);
    if (!alpha) return;
    if (l.text) {
      // Spaces between glyphs should be editable, but not masked-out regions.
      const s = l.psdSpecial;
      if (s?.vectorMask && !s.vectorMask.disable && !l.psdChanged) {
        const old=pickVectorMasks.get(l.src);
        if (old?.s!==s) pickVectorMasks.set(l.src,{s,mask:psdPathMask(s,l.src.width,l.src.height)});
        alpha *= pickAlpha(pickVectorMasks.get(l.src).mask,point,m);
      }
    } else {
      // Colour adjustments do not change alpha. Use the unfiltered pixels.
      alpha *= pickAlpha(psdVectorPixels(l,l.src),point,m);
    }
    if (alpha>0) yield {layer:l,alpha};
  }
  yield* pickTree(layerTree(target.layers),1);
}

function hitLayers(p, target=doc) {
  return Array.from(pickCandidates(p,false,target), c=>c.layer);
}
function hit(p, options={}) {
  let fallback;
  for (const candidate of pickCandidates(p,options.textOnly)) {
    // A very faint overlay shouldn't eat a click on a title or image.
    // Keep the strongest weak layer when that's all the point contains.
    const {layer,alpha}=candidate;
    if (layer.text || alpha>=.25) return layer;
    if (!fallback || alpha>fallback.alpha) fallback=candidate;
  }
  return fallback?.layer;
}
