// Run with node src/layer-snaps-test.cjs. No browser or dependencies.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const source=['snap','layer-groups','layer-snaps'].map(n=>
  fs.readFileSync(__dirname+'/'+n+'.js','utf8')).join('\n;\n');
let reads=0;
const {collect,move}=Function('masked','contentBox','effectiveMask','layerFrame',
  '"use strict";'+source+';return {collect:collectLayerSnaps,move:snapLayerMove}')(
  l=>l, l=>{reads++;return l.empty?null:l}, f=>f.mask, l=>l.bounds||l);
let uid=0;
const rect=(x,y,w=40,h=20)=>({x,y,w,h});
const layer=(x,y,w,h,extra)=>({id:++uid,visible:true,alpha:100,...rect(x,y,w,h),...extra});
const doc=layers=>({w:800,h:600,bx:1000,by:-400,layers});
const board={bx:0,by:0,w:800,h:600};
const visible={visible:true,opacity:1};
const maskedGroup={...visible,mask:{left:110,top:100,right:130,bottom:145}};
const active=layer(25,40),second=layer(80,150);
const refs=collect(doc([
  active,second,layer(10,20,40,20,{visible:false}),layer(15,25,50,20,{alpha:0}),
  layer(45,40,50,30,{empty:true}),layer(45,30,50,30,{groups:[{...visible,opacity:0}]}),
  layer(40,35,45,40,{groups:[{...visible,visible:false}]}),layer(-100,10),
  layer(0,0,800,600),layer(10,20,40,20,{psdReference:true}),
  layer(35,45,50,20,{psdAdjustment:true}),layer(100,90,80,40,{groups:[maskedGroup]}),
  layer(220,150,60,40,{lock:true}),layer(200,120,30,150,{psdClipping:true}),
  layer(300,120,40,20,{visible:false}),layer(290,125,60,15,{psdClipping:true}),
  layer(0,0,800,600,{bounds:rect(450,150,30,60)}),layer(780,450)
]),[active,second]);
assert.deepEqual(refs,[board,{bx:110,by:100,w:20,h:30},
  {bx:220,by:150,w:60,h:40},{bx:220,by:150,w:10,h:40},
  {bx:450,by:150,w:30,h:60},{bx:780,by:450,w:20,h:20}]);
assert.deepEqual(collect({...doc([active]),psdArtboard:{hidden:true}},[]),[]);
const first=layer(100,80),next=layer(160,80),backdrop=layer(40,40,400,200);
const row=collect(doc([backdrop,first,next]),[]);
const column=collect(doc([layer(70,80),layer(70,120)]),[]);
const middle=collect(doc([layer(100,80),layer(220,80)]),[]);
const alone=collect(doc([layer(100,80)]),[]);
const start=Object.freeze(rect(25,40));
const before=reads;
function check(targets,dx,dy,x,y,labels=[],scale=1,frame=start) {
  const result=move(frame,dx,dy,Object.freeze(targets),scale);
  assert.deepEqual([result.dx,result.dy],[x,y]);
  assert.ok(Number.isInteger(result.dx)&&Number.isInteger(result.dy));
  assert.deepEqual(result.lines.filter(l=>l.label).map(l=>l.label),labels);
  assert.ok(result.lines.length<=4);
  for(const l of result.lines) {
    assert.ok([l.x1,l.x2,l.y1,l.y2].every(Number.isFinite));
    assert.notEqual(l.x1===l.x2,l.y1===l.y2);
  }
  return result.lines;
}
assert.deepEqual(check([board],-22,-36,-25,-40),[
  {x1:0,y1:0,x2:0,y2:600},{x1:0,y1:0,x2:800,y2:0}
]);
check([board],354,247,355,250);
check([board],732,536,735,540);
check([board],-20,-35,-20,-35);
check([board],-20,-35,-25,-40,[],.5);
check([board],-22,-38,-22,-40,[],2);
check([board],-28,41,-28,41,[],1,rect(25,40,4,4));
check([board],774,41,774,41,[],1,rect(25,40,4,4));
check(alone,78,43,75,40);
check(alone,112,39,115,40);
check(alone,80,43,80,40);
check(alone,0,42,0,40,[],1,rect(102,40));
check(alone,78,480,78,480);
check(row,192,43,195,40,['20 px','20 px']);
check(row,17,42,15,40,['20 px','20 px']);
check(column,46,117,45,120,['20 px','20 px']);
check(middle,137,38,135,40,['20 px','20 px']);
check([board],354,247,355,250,[],1,rect(25,40,41,21));
check([board],354,247,354,247,[],8,rect(25,40,41,21));
check([],3,1,3,1);
assert.equal(reads,before,'pointer motion should not reread layer pixels');
console.log('Layer snap targets, board guides, equal spacing, masks and zoom OK');
