// Dragging uses world coordinates. Only the snapping threshold and search
// radius are in screen pixels, so zooming never changes the intended gap.
function snapBoard(moving, others, zoom, gap) {
  const scale = Number.isFinite(zoom) && zoom > 0 ? zoom : 1;
  const tolerance = 6 / scale, reach = 540 / scale;
  const spacing = Number.isFinite(gap) && gap > 0 ? gap : 0;
  const lines = [];

  // Transpose the axes to reuse the same logic for rows and columns.
  function solve(vertical) {
    const [p, q, w, h] = vertical ? ['by','bx','h','w'] : ['bx','by','w','h'];
    const start = moving[p], size = moving[w], end = start + size;
    const top = moving[q], bottom = top + moving[h];
    const left = [], right = [];
    let best = null;

    // First minimize the correction. For ties, prefer a repeated gap over
    // the preset gap, then choose the nearest matching alignment guide.
    function offer(position, kind, distance, render) {
      const offset = Math.abs(position - start);
      if (offset > tolerance) return;
      if (best && (offset > best.offset ||
          (offset === best.offset && (kind > best.kind ||
           (kind === best.kind && distance >= best.distance))))) return;
      best = {position, offset, kind, distance, render};
    }
    function line(a,b,c,d,label) {
      const result = vertical ? {x1:b,y1:a,x2:d,y2:c} : {x1:a,y1:b,x2:c,y2:d};
      if (label) result.label = label;
      lines.push(result);
    }
    for (const b of others) {
      if (b === moving) continue;
      const lo = b[p], hi = lo + b[w], t = b[q], u = t + b[h];
      const cross = Math.max(t - bottom, top - u, 0);
      if (cross > reach) continue;
      const overlap = Math.min(bottom,u) - Math.max(top,t);
      if (overlap >= Math.min(moving[h], b[h]) * .15) {
        if (hi <= start + tolerance) left.push(b);
        if (lo >= end - tolerance) right.push(b);
      }
      // Same-side edges, centres, and abutting edges. Do not attract an
      // edge to a centre: that can accidentally stack boards halfway.
      function align(target, anchor) {
        if (Math.abs(target - anchor - start) > tolerance) return;
        offer(target - anchor, 2, cross, otherPosition => {
          line(target, Math.min(t,otherPosition), target, Math.max(u,otherPosition + moving[h]));
        });
      }
      align(lo,0); align(hi,size); align((lo+hi)/2,size/2);
      align(hi,0); align(lo,size);
    }

    // Keep only immediate neighbours in the current lane. This avoids
    // snapping through an intervening board to a more distant one.
    left.sort((a,b) => (b[p]+b[w]) - (a[p]+a[w]));
    right.sort((a,b) => a[p]-b[p]);
    const prev = left[0], next = right[0];
    function gaps(position, amount, refs, spans) {
      if (!(amount > 0) || amount > Math.max(reach,spacing) ||
          Math.abs(position-start) > tolerance) return;
      if (prev && position < prev[p]+prev[w]) return;
      if (next && position + size > next[p]) return;
      // A partly overlapping board can never enter left/right. A gap guide
      // passing through it would claim that occupied space is empty.
      if (others.some(b => b !== moving && b[p] < position + size && b[p]+b[w] > position &&
          b[q] < bottom && b[q]+b[h] > top)) return;
      const t = Math.max(...refs.map(b => b[q]));
      const u = Math.min(...refs.map(b => b[q]+b[h]));
      if (Math.max(top,t) >= Math.min(bottom,u)) return;
      offer(position, refs.length === 2 ? 0 : 1, amount, otherPosition => {
        const a = Math.max(t,otherPosition), b = Math.min(u,otherPosition + moving[h]);
        if (a >= b) return;
        const mid = (a+b)/2;
        const label = Math.round(amount * 100) / 100 + ' px';
        for (const x of spans) line(x,mid,x+amount,mid,label);
      });
    }
    if (prev && next) {
      const a = prev[p]+prev[w], amount = (next[p]-a-size)/2;
      gaps(a+amount,amount,[prev,next],[a,next[p]-amount]);
    }
    if (prev) {
      const a = prev[p]+prev[w];
      if (left[1]) {
        const b = left.find(r => r[p]+r[w] <= prev[p]);
        if (b) {
          const edge = b[p]+b[w], amount = prev[p]-edge;
          gaps(a+amount,amount,[b,prev],[edge,a]);
        }
      }
      gaps(a+spacing,spacing,[prev],[a]);
    }
    if (next) {
      const a = next[p]-size;
      if (right[1]) {
        const edge = next[p]+next[w];
        const b = right.find(r => r[p] >= edge);
        if (b) {
          const amount = b[p]-edge;
          gaps(a-amount,amount,[next,b],[next[p]-amount,edge]);
        }
      }
      gaps(a-spacing,spacing,[next],[next[p]-spacing]);
    }
    return best;
  }
  const x = solve(false), y = solve(true);
  const bx = x?.position ?? moving.bx, by = y?.position ?? moving.by;
  x?.render(by); y?.render(bx);
  return {bx,by,lines};
}
