
const product='App data lab',initialTheme='carbon',repository='Site__Tool__Google__Appdata'
const disclaimer='Simulated data only. Independent of Google.'
const parts=['Full Google Drive tool','Project map component','File inspector','Cleanup review and receipt','API integration for another service']
const concepts=[['Project map','Follow one file across two projects.'],['Guided run','Take one decision at a time.'],['File inspector','Start from the files and their owners.'],['API console','Inspect each request and its result.'],['Field notes','Record a prediction and print the evidence.']]
let serial=1,run=createRun(),pendingPlan,tab=0,fileId='',prediction='',inspectStep=-1
const steps=['Create a probe','Check client B','Check client C','Measure storage','Review cleanup']
const resources=['files.create','files.list','files.list','about.get','Run receipts']
function task(s){
 const n=s.pending, count=n+' file'+(n===1?'':'s')
 if(s.stage===1&&s.mismatch)return ['Different account','Client B is using a different test identity. Restore the same account before comparing.', 'Match account & check B']
 if(s.stage===3&&s.quota===0)return ['Usage unchanged','The sample is already there. Check usage again without writing another file.','Read usage again']
 return [
 ['Create a test file','Client A will place a tiny file called probe.json in its hidden Drive folder.','Create test file'],
 ['Can B find it?','B is another app in the same Cloud project. Look for the file ID using the same test account.','Check client B'],
 ['Try another project','Client C is the control. Look for the same ID from a different Cloud project.','Check client C'],
 ['Measure storage','Compare usage before and after one 1 MiB sample. You can skip this and review cleanup.','Add 1 MiB & compare'],
 ['Review your files','Only the '+count+' created in this run are eligible. Check their IDs before removal.','Review '+count],
 ['One file remains','The simulation refused one removal. Review only the remaining file.','Review remaining file'],
 ['Run closed','All files created by this run were removed. The two earlier files are still present.','Start another run']
 ][s.stage]
}
const outcome=v=>v===null?'Unchecked':v?'ID found':'ID not found'
const storage=s=>s.quota===null?'Unmeasured':s.quota===0?'No change yet':'+1 MiB observed'
function finding(s){
 if(s.stage>=5&&s.seenC===null)return "Checks stopped before the control. No conclusion."
 if(s.seenC===true)return 'Inconclusive. C also found the ID, so the control failed.'
 if(s.seenC===false)return s.seenB?'B found the ID. C did not. This suggests visibility within the project.':'Neither B nor C found the ID. One run cannot establish isolation.'
 if(s.mismatch)return 'Comparison paused because accounts differ.'
 if(s.seenB!==null)return 'B '+(s.seenB?'found':'did not find')+' the ID. Check C before drawing a conclusion.'
 
 return s.stage?'Probe created. Its contents have not been read.':'No files created in this run.'
}
const pill=(s)=>`<div class="tagline"><span class="dot"></span><strong>Simulation</strong> / Google Drive · No account needed</div>`
const planBar=s=>`<div class="progress" role="progressbar" aria-valuemin="1" aria-valuemax="5" aria-valuenow="${Math.min(5,s.stage+1)}" aria-label="Step ${Math.min(5,s.stage+1)} of 5">${steps.map((x,i)=>'<span class="'+(s.stage>=i?'filled':'')+'"></span>').join('')}</div>`
function cta(s){return B('next',task(s)[2]+ic('arrow'),'main','data-rev="'+s.revision+'"')}
function stepCard(s){
 const [headline,detail]=task(s)
 return `<section class="stepbox pad"><div class="stack tight"><div class="between kicker"><span>${s.stage===6?'Complete':'Step '+String(Math.min(5,s.stage+1)).padStart(2,'0')+' / 05'}</span><span class="mono">${esc(s.id)}</span></div>${planBar(s)}</div><div class="stack tight"><h2>${headline}</h2><p>${detail}</p></div><div class="stack tight">${cta(s)}${B('method',ic('code')+' See the API','method')}</div></section>`
}
function recordBar(s){
 return `<section class="rbar between"><div class="row">${ic('book')}<div><strong>${s.stage===6?'Run receipt':'Run record'}</strong><p class="small">${finding(s)} ${s.quota!==null?storage(s)+'.':''}</p></div></div><div class="row">${B('log','View log ('+s.events.length+')','line') }${s.pending&&s.stage<4?B('review','Review cleanup','flat'):''}</div></section>`
}
function matrix(s){
 return `<div class="observations">${[['Client A',s.stage?s.stage===6?'Cleaned up':'Probe created':'Ready'],['Client B',outcome(s.seenB)],['Client C',outcome(s.seenC)],['Storage',storage(s)]].map(([k,v])=>'<div><small>'+k+'</small><strong>'+v+'</strong></div>').join('')}</div>`
}

// A two-colour inventory, split by the source of the creation receipt.
function inventory(s) {
 const pct=100*s.pending/s.files.length
 return `<div class="inventory"><svg viewBox="0 0 104 104" aria-hidden="true"><circle cx="52" cy="52" r="43" fill="none" stroke="var(--other)" stroke-width="10"/><circle class="fileArc" cx="52" cy="52" r="43" fill="none" stroke="var(--accent)" stroke-width="10" pathLength="100" stroke-dasharray="${pct} 100" transform="rotate(-90 52 52)"/><text x="52" y="63" font-size="31" font-weight="700" fill="currentColor" text-anchor="middle">${s.files.length}</text></svg><div><strong>Folder inventory</strong><span><i></i>${s.pending} from this run</span><span><i></i>2 protected</span></div></div>`
}

// The tape encodes steps, never fabricated timing, throughput or usage.
function apiTape(s,selected){
 const done=[s.stage>0,s.seenB!==null,s.seenC!==null,s.quota!==null,s.stage===6]
 return `<div class="apiTape"><svg viewBox="0 0 720 74" aria-hidden="true">${done.map((isDone,i)=>{
  const col=i===selected?'var(--accent)':isDone?'var(--other)':'var(--muted)'
  const teeth=Array.from({length:28},(_,j)=>{
   const h=isDone?22+((j*19+i*7)%37):i===selected?15+Math.round(43*Math.sin(Math.PI*j/28)**2):j%7===0?19:8
   return '<rect x="'+j*5+'" y="'+(37-h/2)+'" width="3.2" height="'+h+'"/>'
  }).join('')
  return `<g transform="translate(${i*144+2} 0)" fill="${col}" class="${i===selected?'selectedSignal':''}">${teeth}</g>`
 }).join('')}</svg><div>${['WRITE','SAME','CONTROL','QUOTA','CLOSE'].map((item,i)=>'<span class="'+(i===selected?'currentOp':'')+'">'+item+(done[i]?' ✓':'')+'</span>').join('')}</div></div>`
}

// A print-inspired section divider. The three pins mirror the actual clients.
function fieldPlate(s){
 const lines=Array.from({length:41},(_,i)=>{
  const y=18+i*2.4
  return `<path d="M-10 ${y+9} Q92 ${y-22} 175 ${y+8} T352 ${y+6} Q440 ${y-23} 524 ${y+5} T695 ${y+1} T881 ${y+12} T1020 ${y+4}" opacity="${.78-.012*i}"/>`
 }).join('')
 return `<svg class="plate" viewBox="0 0 990 116" aria-hidden="true"><g stroke="var(--accent)" stroke-width=".9" fill="none">${lines}</g><g fill="var(--surface)" stroke="var(--fg)" stroke-width="1.5"><path class="penRoute" pathLength="100" fill="none" stroke-dasharray="2 2" d="M197 52Q349 -14 475 51T793 54"/>${[197,475,793].map((x,i)=>`<circle cx="${x}" cy="53" r="24" fill="${[s.stage>0,s.seenB,s.seenC][i]?'var(--fg)':'var(--surface)'}"/><text x="${x}" y="62" font-style="italic" font-size="27" text-anchor="middle" fill="${[s.stage>0,s.seenB,s.seenC][i]?'var(--bg)':'var(--fg)'}" stroke="none">${'ABC'[i]}</text>`).join('')}</g></svg>`
}

function view(i,preview=false){
 const s=run.snapshot(), [title,desc]=task(s)
 const controls=B('scenario',ic('options')+' '+(s.scenario==='shared'?'Scenarios':{isolated:'Separate',denied:'Mismatch',control:'Control',delay:'Delayed',partial:'Partial'}[s.scenario])+' '+ic('down'),'line')
 const intro=(heading,sub='')=>`<div class="intro"><div>${pill(s)}<h1>${heading}</h1>${sub?'<p>'+sub+'</p>':''}</div>${controls}</div>`
 const tail=recordBar(s)
 switch(i){
 case 0:return intro('Who can see <em>this file?</em>','Follow one hidden file across three clients and two Google Cloud projects.')+`<div class="card mapframe"><div class="maparea"><div class="between maphead"><strong>Project map</strong><span class="hint">${s.pending} in this run · 2 protected</span></div><div class="diagram">${projectMap(s,theme,'d'+(++unique))}${['A','B','C'].map((v,j)=>B('client-'+j,'<span class="sr">Inspect client '+v+'</span>','hit n'+j)).join('')}</div><div class="mapkey small">A + B · Project 01 &nbsp; / &nbsp; C · Project 02</div><div class="legend">${[s.stage===6?'Closed':'Writer',outcome(s.seenB),outcome(s.seenC)].map((v,j)=>B('client-'+j,'<b>'+['A','B','C'][j]+'</b> '+v,'legendItem')).join('')}</div></div>${stepCard(s)}</div>`+tail
 case 1:{
   const done=[s.stage>0,s.seenB!==null,s.seenC!==null,s.quota!==null&&s.stage!==3,s.stage===6]
   const state=['A · Writer','B · Same project','C · Other project','A · Storage','File review','File review','Run closed'][s.stage]
   return `<div class="between lessonHead">${pill(s)}${controls}</div>
   <div class="lesson">
    <ol>${['Create file','Check B','Check C','Storage','Cleanup'].map((v,j)=>'<li class="'+(s.stage<6&&Math.min(s.stage,4)===j?'active':'')+'"><b>'+(done[j]?'✓':s.stage>j?'·':j+1)+'</b><span>'+v+'</span></li>').join('')}</ol>
    <div class="guideHero">
     <section class="stack"><span class="kicker">Guided run · ${s.stage===6?'Finished':Math.min(s.stage+1,5)+' of 5'}</span><h1>${title}</h1><p>${desc}</p><div class="row">${cta(s)}${B('why','Why this step?','flat')}</div></section>
     <div class="glassArt"><img src="glass.webp" alt="" width="1672" height="941"><div><b>${state}</b><span>${esc(s.id)}</span></div></div>
    </div>
   </div>`+tail}
 case 2:{
  const rows=s.files.filter(f=>!tab||f.owned===(tab===1)),f=rows.find(f=>f.id===fileId)||rows.at(-1)
  return intro('File inspector','Compare file IDs and see what belongs to this run.')+`<div class="card folders"><div class="browserlist"><div class="row">${['All files','This run','Protected'].map((v,k)=>B('tab-'+k,v,k===tab?'selected':'','aria-pressed="'+(tab===k)+'"')).join('')}</div>${rows.map(r=>B('file-'+esc(r.id),ic('doc')+'<span>'+esc(r.name)+'<small>'+esc(r.role)+' · '+esc(r.id)+'</small></span>'+(r.owned?ic('tick'):ic('lock')),'filerow '+(f===r?'selected':''),'aria-pressed="'+(f===r)+'"')).join('')||'<p class="pad">No files in this view.</p>'}</div><section class="fileDetail pad stack">${inventory(s)}${f?`<div class="kicker">${f.owned?'This run':'Protected'}</div><h2>${esc(f.name)}</h2><dl class="attributes"><div><dt>File ID</dt><dd>${esc(f.id)}</dd></div><div><dt>Size</dt><dd>${esc(f.size)}</dd></div><div><dt>Source</dt><dd>${esc(f.run)}</dd></div></dl><p class="small">${f.owned?'A creation receipt ties this ID to the run.':'Created outside this run. A matching filename never authorises removal.'}</p>`:'<h2>Choose another filter</h2>'}</section></div><section class="between strip"><div><h2>${title}</h2><p class="small">${desc}</p></div>${cta(s)}</section>`+tail}
 case 3:{
  const n=inspectStep<0?Math.min(s.stage,4):inspectStep
  return intro('Request console')+`<div class="terminal card"><div class="stack tight calls">${steps.map((t,j)=>B('op-'+j,'<span class="mono">'+['POST','GET','GET',s.stage===3&&s.quota===0?'GET':'MULTI','PLAN'][j]+'</span>'+t,n===j?'selected':'','aria-pressed="'+(n===j)+'"')).join('')}</div><section class="stack pad">${apiTape(s,n)}<div class="between"><strong class="mono">SIMULATED / ${resources[n]}</strong>${B('method','API notes '+ic('ext'))}</div><pre>${esc(request(s,n))}</pre><strong class="mono">Observation</strong><pre>${esc(reply(s,n))}</pre></section></div><div class="between strip"><div><h2>${title}</h2><p class="small">${desc}</p></div>${cta(s)}</div>`+tail}
 case 4:return `<article class="journal"><div class="between">${pill(s)}${controls}</div><div class="byline"><span>Experimental record · ${esc(s.id)}</span>${B('print','Print record '+ic('export'),'noprint')}</div><h1>Field notes on <em>app data</em></h1>${fieldPlate(s)}<div class="paperBody"><section class="stack"><h2>Does a project set the boundary?</h2><p>Client A creates a probe. Client B shares its project. C belongs to another one.</p><div class="row noprint">${['B only','Neither','Both'].map((t,j)=>B('guess-'+j,t,t===prediction?'selected':'line','aria-pressed="'+(t===prediction)+'"')).join('')}</div><p class="guess">Prediction · ${prediction||'Undecided'}</p><p>${finding(s)}</p></section><section class="stack"><h2>Observations</h2>${matrix(s)}<p class="small">Simulated. Visibility never proves content access. Usage changes may have other causes.</p></section></div><div class="between strip noprint"><div><strong>${title}</strong><div class="small">${desc}</div></div>${cta(s)}</div></article>`+tail
 }
}
function request(s,n){
 return [`POST  appDataFolder / client A\nname    probe.json\nsize    64 bytes · create only`,...['B','C'].map(k=>`GET   files.list / client ${k}\nspace   appDataFolder\nmatch   ${s.stage?s.id+'-probe':'pending receipt'} by ID\npages   complete before absence`),s.stage===3&&s.quota===0?'GET   storageQuota / A · read only':`GET   storageQuota / A\nPOST  quota.bin · once only\nGET   storageQuota / A · recheck`,`LOCAL  preview only\nsource   creation receipts\nids      ${run.plan().files.map(f=>f.id).join(', ')||'none'}`][n]
}
function reply(s,n){return [s.stage?'Created '+s.id+'-probe':'Not run',s.mismatch?(s.stage>=5?'Skipped · account mismatch':'Paused · account mismatch'):outcome(s.seenB),outcome(s.seenC),storage(s),s.stage===6?'Closed':s.pending+' eligible · 2 protected'][n]}
function devInfo(){
 const p=gh+repository+'/blob/b75ea5005745bb2b794f1e75c6aa0cc2471ac4d2/site/api/v0/v0.2/v0.2.0/'
 return `<div class="stack tight rule"><h3>Use the versioned module</h3><p class="small">Site v0.1.7 includes G17 v0.2.0. The original test uses its own script. After explicit consent and an app data grant, a read-only lookup looks like this.</p><pre>import { createAppData } from
  '/api/v0/v0.2/v0.2.0/index.mjs'

const app = createAppData(session)
const file = await app.find('example.json')</pre><div class="row">${link(p+'README.md','API guide')} · ${link(p+'manifest.json','File hashes')} · ${link(p+'appdata.mjs','Module')}</div></div>
 <p class="alert small">Keep the original cleanup disabled. The name-based helper cannot establish ownership. This demo uses an offline run model and does not load the API.</p>`
}
function clean(){
 pendingPlan=run.plan()
 if(!pendingPlan.files.length)return box('Nothing to remove','No active creation receipts.')
 const n=pendingPlan.files.length
 box('Review cleanup',`<p><strong>${esc(pendingPlan.id)} · Client A</strong> created these simulated files. Only these IDs will be attempted. The run closes when none remain.</p><div class="stack tight">${pendingPlan.files.map(f=>`<div class="between rule"><div><strong>${esc(f.name)}</strong><br><code>${esc(f.id)}</code></div><span>${esc(f.size)}</span></div>`).join('')}</div>
 <div class="alert"><strong>2 earlier files protected</strong><p class="small">An older probe.json has a different ID. It and settings.json will stay untouched.</p></div><div class="between">${B('close','Cancel','line') }${B('confirm','Remove '+n+' simulated file'+(n===1?'':'s'),'main bad')}</div>`)
}
let lastStep=-Infinity
function act(a,el){
 const s=run.snapshot(),refresh=()=>draw('[data-act="next"]',run.snapshot().events.at(-1)||'New simulation')
 if(a==='scenario'||(a==='next'&&s.stage===6))return box('Choose a scenario','<p>Start a fresh simulation. This replaces the in-memory example and log. No Google account is involved.</p><div class="stack tight">'+Object.entries(cases).map(([k,v])=>B('case-'+k,'<span>'+v[0]+'<small>'+v[1]+'</small></span>'+ic('arrow'),'choice')).join('')+'</div>'+B('close','Keep current run','line'))
 if(a.startsWith('case-')){closeBox();run=createRun(++serial,a.slice(5));tab=0;fileId='';inspectStep=-1;prediction='';refresh();return}
 if(a==='next'&&typeof performance!=='undefined'){const time=performance.now();if(time-lastStep<390)return;lastStep=time}
 if(a==='next'&&s.stage<4){if(run.next(Number(el.dataset.rev))){inspectStep=-1;refresh()}return}
 if(a==='next'||a==='review')return clean()
 if(a==='confirm'){closeBox();if(run.confirm(pendingPlan)){pendingPlan=null;refresh()}else box('Scope changed','Review the receipts again.');return}
 if(a==='method'||a==='why'){const n=design===3&&inspectStep>=0?inspectStep:Math.min(s.stage,4)
 return box(steps[n],`<p>${['A creation receipt proves which file belongs to this run. A name alone cannot.','B checks visibility inside project 01. Matching the ID says nothing about reading file contents.','C is a negative control. Finding the ID here makes the comparison inconclusive.','Usage can lag or change for other reasons. Recheck the reading without creating another file.','Only this run’s creation receipts are eligible. No listing is used to plan cleanup.'][n]}</p><pre>${esc(request(s,n))}</pre><p class="small">Illustrative operation. Nothing is sent.</p>${B('fork','Explore the module '+ic('arrow'),'line')}`)}
 if(a.startsWith('client-')){let n=+a.slice(7);return box('Client '+['A','B','C'][n],`<h3>Project 0${n===2?2:1}</h3><p>${['The writer. A creates one small marker file and, optionally, a storage sample.','Same project as A, different OAuth client. B checks for the exact ID.','Different project. C checks whether the marker crosses the expected boundary.'][n]}</p><pre>${reply(s,n)}</pre>`)}
 if(a==='log')return box('Run '+esc(s.id)+' · Simulation',matrix(s)+`<p>${finding(s)}</p><ol class="small">${s.events.map(e=>'<li>'+esc(e)+'</li>').join('')||'<li>Waiting for the first step.</li>'}</ol><p class="hint">Only metadata was checked. A usage change does not establish its cause.</p>${B('receipt','Save JSON receipt '+ic('export'),'line')}`)
 if(a==='receipt')return download(s.id+'.json',JSON.stringify({simulation:true,run:s.id,scenario:s.scenario,finding:finding(s),events:s.events,remaining:run.plan().files.map(f=>f.id)},null,2),'application/json')
 if(a==='print')return window.print()
 if(a.startsWith('op-'))inspectStep=+a.slice(3)
 if(a.startsWith('guess-'))prediction=['B only','Neither','Both'][+a.slice(6)]
 if(a.startsWith('tab-'))tab=+a.slice(4)
 if(a.startsWith('file-'))fileId=a.slice(5)
 draw('[data-act="'+a+'"]')
}

