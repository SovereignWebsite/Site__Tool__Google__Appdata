// Synthetic data model. No network, browser storage, user accounts or Google SDK.
// Every view receives a snapshot. Only the creating run holds file receipts.
const cases = {
  shared:  ['Same project sees the file','B sees the probe ID. C cannot find it. Storage changes by 1 MiB.'],
  isolated:['Neither client sees it','B and C complete their checks without finding the ID.'],
  denied:  ['Account mismatch','B uses a different test identity. The comparison pauses until corrected.'],
  control: ['Unexpected visibility','C finds the ID across projects. The control fails.'],
  delay:   ['Delayed storage reading','The first storage reading is unchanged. Read again without writing.'],
  partial: ['Partial cleanup','One removal is refused once. Retry only the outstanding file.']
}
function createRun(serial=1,scenario='shared'){
  if(!Object.hasOwn(cases,scenario)) throw Error('Unknown scenario')
  const id='R'+String(serial).padStart(3,'0')
  const context={run:id,owner:'demo-01',client:'A',project:'01'}
  const records=new Map([['prior-1',{id:'prior-1',name:'probe.json',role:'Earlier run',size:'64 B',run:'R000'}],['prior-2',{id:'prior-2',name:'settings.json',role:'Existing settings',size:'2 KiB',run:'Existing'}]])
  const receipts=new Map(), events=[]
  let stage=0, mismatch=false, delayed=false, retry=false, seenB=null, seenC=null, quota=null, revision=0
  function record(note){events.push(note);revision++}
  function add(kind){
    const file=Object.freeze({...context,id:id+'-'+kind,name:kind==='probe'?'probe.json':'quota.bin',role:kind==='probe'?'Test file':'Storage sample',size:kind==='probe'?'64 B':'1 MiB'})
    records.set(file.id,file)
    receipts.set(file.id,file)
  }
  function plan(){
    const files=[...receipts.values()].filter(f=>f===records.get(f.id) && Object.keys(context).every(k=>f[k]===context[k]))
    return Object.freeze({id,revision,files:Object.freeze(files)})
  }
  function confirm(p){
    const actual=plan()
    if(!p||p.id!==id||p.revision!==revision||!actual.files.length||actual.files.length!==p.files?.length||!actual.files.every((f,i)=>f===p.files[i])) return false
    stage=5
    for(const f of actual.files){
      if(scenario==='partial' && !retry && f===actual.files.at(-1)){
        retry=true
        record(f.id+' kept. Simulated refusal. Retry this file only.')
        continue
      }
      records.delete(f.id)
      receipts.delete(f.id)
      record(f.id+' removed from simulation.')
    }
    if(!receipts.size){stage=6;record('Run closed. Both pre-existing files remain.')}
    return true
  }
  function next(at){
    if(at!==revision) return false
    switch(stage){
      case 0:
        add('probe');record('A created probe.json · '+id+'-probe.');stage=1; break
      case 1:
        if(scenario==='denied'&&!mismatch){mismatch=true;record('B paused. Different account. No lookup made.');break}
        if(mismatch){record('Same test account restored.');mismatch=false}
        seenB=scenario!=='isolated';record('B '+(seenB?'found':'did not find')+' the exact probe ID.');stage=2;break
      case 2:
        seenC=scenario==='control';record('C '+(seenC?'found':'did not find')+' the exact probe ID.');stage=3;break
      case 3:
        if(!delayed){add('quota');record('A created one 1 MiB sample · '+id+'-quota.')}
        if(scenario==='delay'&&!delayed){delayed=true;quota=0;record('No change observed yet.');break}
        quota=1048576;record('Usage rose by 1,048,576 bytes. Cause unconfirmed.');stage=4;break
      default:return false
    }
    return true
  }
  function snapshot(){
    return {id,stage,scenario,revision,seenB,seenC,mismatch,quota,retry,events:[...events],files:[...records.values()].map(f=>({...f,owned:receipts.get(f.id)===f})),pending:plan().files.length}
  }
  return {next,plan,confirm,snapshot}
}
if(typeof module!=='undefined')module.exports={createRun,cases}
