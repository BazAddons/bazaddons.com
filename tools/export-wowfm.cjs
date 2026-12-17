
const fs=require('node:fs'), p=require('node:path'), cp=require('node:child_process'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const repo=process.argv[2]||'C:/Code/Baz Addons/WoWFM', rt='preview/wow-fm-web', out=rt+'/dj-export', source=JSON.parse(fs.readFileSync('tools/wowfm-base-schedule.json','utf8'));
fs.mkdirSync(out+'/clips',{recursive:true});
const read=n=>fs.readFileSync(p.join(repo,n),'utf8');
const entries=source.stations.map(()=>({tracks:new Map(),breaks:[],chatter:[],ads:[],lines:new Map(),backs:new Map(),program:[]}));
const oggs=s=>[...s.matchAll(/path=\[\[[^\]]*\\([^\\\]]+\.ogg)\]\]/g)].map(m=>m[1]);
const get=(line,title)=>({title:title.replace(/\u0007/g,' / '),src:p.join(repo,'Audio',oggs(line)[0])});
for(const line of read('Playlist.lua').split(/\r?\n/)){
 const m=line.match(/table\.insert\(app\.stations\[(\d+)\]\.(tracks|breaks),/),t=line.match(/title="([^"]+)"/);if(!m||!t||!oggs(line).length)continue;
 const s=entries[+m[1]-1], a=get(line,t[1]);
 if(m[2]==='breaks')s.breaks.push(a);else {
  const chosen=line.includes('clean={')?oggs(line)[1]:oggs(line)[0];
  s.program.push({...a,src:p.join(repo,'Audio',chosen)});
  if(line.includes('lead={')&&oggs(line)[2])s.tracks.set(t[1],{title:'DJ intro',src:p.join(repo,'Audio',oggs(line)[2])});
 }
}
for(const line of read('Talk.lua').split(/\r?\n/)){
 const m=line.match(/table\.insert\(app\.talk\[(\d+)\]\.(chatter|ads|lines|backs)(?:\["([^"]+)"\])?,/);if(!m||!oggs(line).length)continue;
 const s=entries[+m[1]-1], title=line.match(/title="([^"]+)"/)?.[1], a=get(line,title||(m[2]==='backs'?'On the way out':'DJ intro'));
 if(m[3]){const v=s[m[2]].get(m[3])||[];v.push(a);s[m[2]].set(m[3],v);}else s[m[2]].push(a);
}
const run=(cmd,argv)=>cp.execFileSync(cmd,argv,{encoding:'utf8',stdio:['ignore','pipe','pipe']});
const probe=f=>+run('ffprobe',['-v','error','-show_entries','format=duration','-of','default=nw=1:nk=1',f]);
const clips=new Map();
function clip(x){if(!clips.has(x.src)){
 assert(fs.existsSync(x.src),x.src);
 const path=p.resolve(out,'clips','clip-'+crypto.createHash('sha256').update(fs.readFileSync(x.src)).digest('hex').slice(0,20)+'.mp3');
 if(!fs.existsSync(path) && !fs.existsSync(out+'/clips/'+p.basename(path)))run('ffmpeg',['-nostdin','-v','error','-y','-i',x.src,'-vn','-map_metadata','-1','-ar','44100','-ac','2','-b:a','128k',path]);
 clips.set(x.src,{path,duration:probe(path)});
 }return {...x,...clips.get(x.src)};
}
// Resolve the addon song list anew on every run. Preserve the existing URLs
// only if the original addon source fingerprint is unchanged since the last run.
const baselineFile=out+'/sources.json', persisted=fs.existsSync(baselineFile)?JSON.parse(fs.readFileSync(baselineFile,'utf8')):JSON.parse(fs.readFileSync('tools/wowfm-sources.json','utf8'));
const selected={};
for(const [i,s] of source.stations.entries()){
 const prior=new Map(s.tracks.map(t=>[t.title,t]));
 s.tracks=entries[i].program.map(x=>{
   const id=i+':'+x.title, fileHash=crypto.createHash('sha256').update(fs.readFileSync(x.src)).digest('hex');
   const prev=persisted[id], original=prior.get(x.title);
   if(prev?.hash===fileHash){
      selected[id]=prev; return prev.track;
   }
   if(!prev && original && !fs.existsSync(baselineFile)){
      selected[id]={hash:fileHash,track:original};return original;
   }
   const c=clip(x),track={title:x.title,artist:x.artist||original?.artist||'',duration:+c.duration.toFixed(4),url:'https://audio.bazaddons.com/'+p.basename(c.path)};
   selected[id]={hash:fileHash,track};return track;
 });
 assert(s.tracks.length,s.name);
 const db=entries[i], program=[], outTracks=[];let bi=0,ci=0,ai=0;
 const add=(x,kind,artist='')=>{const c=clip(x); program.push({title:c.title,kind,artist,duration:+c.duration.toFixed(4),url:'https://audio.bazaddons.com/'+p.basename(c.path)});};
 const songs=s.tracks;
 // Repeat the music pass enough to cycle through every available station break.
 const count=Math.max(songs.length,Math.ceil((db.breaks.length+db.chatter.length+db.ads.length)*3/songs.length)*songs.length);
 const breakers=[...db.breaks,...db.chatter,...db.ads];
 for(let n=0;n<count;n++){
  const t=songs[n%songs.length], pass=Math.floor(n/songs.length), intro=db.lines.get(t.title), back=db.backs.get(t.title);
  if((n+pass)%4!==3){const x=intro?.[pass%intro.length]||db.tracks.get(t.title);if(x)add({...x,title:'DJ intro / '+t.title},'intro');}
  program.push({...t,kind:'program'});
  if((n+1)%3===0&&breakers.length){
   const slot=bi++, b=breakers[slot%breakers.length], isOpener=db.ads.includes(b)||/^Station ID|^Sponsor/.test(b.title);
   if(!isOpener&&slot%5===4&&db.ads.length)add(db.ads[ai++%db.ads.length],'break');
   add(b,'break');
   if(isOpener&&db.chatter.length)add(db.chatter[ci++%db.chatter.length],'break');
  }else if(n%3===0&&back?.length)add(back[pass%back.length],'break');
 }
 s.tracks=program;
 console.log(s.name,program.length,'segments;',program.filter(x=>x.kind==='intro').length,'intros;',program.filter(x=>x.kind==='break').length,'breaks');
}
source.epoch='2026-12-17T00:00:00Z';
fs.writeFileSync(out+'/schedule.json',JSON.stringify(source));
fs.writeFileSync(baselineFile,JSON.stringify(selected));
const files=fs.readdirSync(out+'/clips');
console.log('Clips',files.length,'bytes',files.reduce((n,f)=>n+fs.statSync(out+'/clips/'+f).size,0));

