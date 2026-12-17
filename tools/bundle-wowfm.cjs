const fs=require('node:fs'),p=require('node:path'),cp=require('node:child_process'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const root=p.resolve(process.argv[2]||'preview/wow-fm-web/dj-export');
const manifest=p.join(root,'schedule.json'),clips=p.join(root,'clips'),bundles=p.join(root,'bundles');
fs.mkdirSync(bundles,{recursive:true});
const d=JSON.parse(fs.readFileSync(manifest,'utf8'));
const all=d.stations.flatMap(s=>s.tracks);
const unique=new Map();
for(const t of all){
 const key=t.url.split('/').at(-1);
 if(key.startsWith('clip-')&&fs.existsSync(p.join(clips,key)))unique.set(key,t.duration);
}
const keys=[...unique.keys()].sort(), lookup=new Map(), outputs=[];
for(let n=0;n<keys.length;n+=32){
 const group=keys.slice(n,n+32),hash=crypto.createHash('sha256').update('concat-v2\n'+group.join('\n')).digest('hex').slice(0,20),name='wofm-dj-'+hash+'.mp3',file=p.join(bundles,name);
 outputs.push(name);
 if(!fs.existsSync(file)){
 const list=p.join(root,'bundle-concat.txt');
 fs.writeFileSync(list,group.map(k=>"file '"+p.join(clips,k).replaceAll('\\','/').replaceAll("'","'\\''")+"'").join('\n'));
 cp.execFileSync('ffmpeg',['-nostdin','-v','error','-y','-f','concat','-safe','0','-i',list,'-ac','2','-ar','44100','-b:a','128k','-map_metadata','-1',file],{stdio:'pipe'});
 }
 let start=0;
 const duration=+cp.execFileSync('ffprobe',['-v','error','-show_entries','format=duration','-of','default=nw=1:nk=1',file],{encoding:'utf8'});
 for(const [i,k] of group.entries()){
  const piece=i===group.length-1?duration-start:unique.get(k);
  lookup.set(k,{url:'https://audio.bazaddons.com/'+name,start:+start.toFixed(3),duration:+piece.toFixed(3)});
  start+=piece;
 }
 assert(Math.abs(duration-group.reduce((a,k)=>a+unique.get(k),0))<2,JSON.stringify({name,duration,start,expected:group.reduce((a,k)=>a+unique.get(k),0)}));
}
for(const t of all){const key=t.url.split('/').at(-1);if(lookup.has(key))Object.assign(t,lookup.get(key));}
fs.writeFileSync(p.join(root,'web-schedule.json'),JSON.stringify(d));
console.log({unique:keys.length,bundles:outputs,totalBytes:outputs.reduce((n,f)=>n+fs.statSync(p.join(bundles,f)).size,0)});
