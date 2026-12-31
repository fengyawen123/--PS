const fs=require('fs'),lucide=require('lucide');
const icons={};
for (const name of `Move SquareDashed Crop Pipette Brush Eraser PaintBucket Type Square Circle Minus Hand ZoomIn Plus Undo2 Redo2 Download FolderOpen Image ImagePlus FilePlus Save ChevronDown ChevronUp ChevronRight Scan Maximize Minimize PanelsTopLeft Columns2 PanelRight Keyboard RotateCcw RotateCw RefreshCcw X Check Eye EyeOff LockKeyhole LockKeyholeOpen Trash2 Copy Layers SlidersHorizontal History Pencil Ruler AlignStartVertical AlignCenterVertical AlignEndVertical AlignStartHorizontal AlignCenterHorizontal AlignEndHorizontal ArrowDown ArrowUp ArrowLeftRight Sun Contrast Droplets Thermometer Palette Mountain Blend FlipHorizontal2 FlipVertical2 Grid2x2 MoreHorizontal Menu MousePointer2 Focus Settings2 Paintbrush WandSparkles Sparkles Lock LockOpen SquarePlus CircleHelp CircleDashed RectangleHorizontal PanelRightOpen PanelRightClose ZoomOut Scaling BoxSelect ScanLine GalleryVerticalEnd FileImage ChartNoAxesColumn ChartSpline`.split(' ')){
  if(!lucide[name]){console.log(name);continue}
  icons[name]=lucide[name].map(([tag,attrs])=>'<'+tag+' '+Object.entries(attrs).map(([k,v])=>k+'="'+v+'"').join(' ')+'/>').join('')
}
fs.writeFileSync("icons.json",JSON.stringify(icons))
