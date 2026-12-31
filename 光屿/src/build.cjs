process.chdir(__dirname);
const fs=require('fs'),read=p=>fs.readFileSync(p,'utf8');
const styles=['editor','boards','inline-text','inspector','vectors','pen','effects','recovery','smart-objects','smart-controls','psd-report','adjustment-controls','documents'];
const scripts=[
 'vendor/ag-psd','vendor/webp-codec','webp','layer-groups','layer-pick','layer-batch','layer-menu',
 'path-type','type-layout','inline-text','psd-text','psd-special','psd-adjustments','psd-report','psd',
 'desktop','masks','subject','workspace-io','recovery','smart-render','smart-objects','smart-controls','boards','board-example',
 'batch','snap','layer-snaps','layer-selection','inspector','vectors','pen','patterns','effects','documents','editor'
];
const page=read('editor.html').replace('/*style*/',()=>styles.map(s=>read(s+'.css')).join('\n'))
 .replace('/*code*/',()=>`/* Lucide icons\n${read('lucide-LICENSE.txt')} */\nconst icons=${read('icons.json')};\nconst lake='data:image/png;base64,${fs.readFileSync('lake.png').toString('base64')}';\n`+scripts.map(s=>read(s+'.js')).join('\n;\n'));
fs.writeFileSync("../光屿图片编辑器.html",page);
