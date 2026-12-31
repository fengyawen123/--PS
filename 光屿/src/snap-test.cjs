// No browser or npm dependencies. Run with node src/snap-test.cjs.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const code = fs.readFileSync(__dirname+'/snap.js','utf8');
const snap = Function('"use strict";'+code+';return snapBoard')();
const board = (bx,by,w=100,h=80) => Object.freeze({bx,by,w,h});
const first = board(0,0), second = board(140,0);
function check(m, refs, x, y, labels=[], zoom=1, gap=64) {
  const {bx,by,lines}=snap(m,Object.freeze(refs),zoom,gap);
  assert.deepEqual([bx,by],[x,y]);
  assert.deepEqual(lines.filter(l=>l.label).map(l=>l.label),labels);
  assert.ok(lines.length<=4);
  for (const l of lines) {
    assert.ok([l.x1,l.y1,l.x2,l.y2].every(Number.isFinite));
    assert.ok((l.x1===l.x2)!==(l.y1===l.y2));
  }
  return lines;
}
assert.deepEqual(check(board(102,4),[first],100,0),[
  {x1:100,y1:0,x2:100,y2:80}, {x1:0,y1:0,x2:200,y2:0}
]);
check(board(103,4),[first],100,4,[],2);
check(board(110,9),[first],100,0,[],.5);
check(board(0,5000),[first],0,5000);
check(board(7,8),[first],7,8);
check(board(-75,-4,80),[first],-80,0);
check(board(16,140,60),[first],20,144,['64 px']);
check(board(73,100,30),[first],70,100);
check(board(159,0),[first],164,0,['64 px']);
check(board(5,-142),[first],0,-144,['64 px']);
check(board(164,220),[first],164,220);
check(board(277,3),[first,second],280,0,['40 px','40 px']);
check(board(-137,3),[first,second],-140,0,['40 px','40 px']);
check(board(140,2),[first,board(281,0)],140.5,0,['40.5 px','40.5 px']);
check(board(3,245),[first,board(0,120)],0,240,['40 px','40 px']);
check(board(2,117),[first,board(0,240)],0,120,['40 px','40 px']);
check(board(164,1),[first,second],164,0);
check(board(3,4),[first,board(5,6)],5,6);
check(board(3,4),[],3,4);
console.log('Artboard snapping checks passed.');
