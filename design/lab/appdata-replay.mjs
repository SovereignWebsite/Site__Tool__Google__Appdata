// Local diagnostic. Node 22+ with no dependencies. See README.md.
// Input must be exactly the reviewed script, byte for byte. This confirms
// the original defect. A passing replay is NOT evidence a fix is safe.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'

const source = readFileSync(process.argv[2] || 'site/test/test.js')
assert.equal(createHash('sha256').update(source).digest('hex'),
  '790b83c4659bd5e102511cc037b9f92606da54cb8dcfbe24d13f1b65b1e91290',
  'Replay accepts only the reviewed v0.1.7 script. Supply its unedited local path.')
const other = Object.freeze([
  {id:'prior', name:'probe-100.json'},
  {id:'settings', name:'preferences.json'},
  {id:'wrapper', name:'wrapped-key.json'}
].map(item => Object.freeze(item)))

function page({configured=true, deny='', alias=false}={}) {
  const click={}, logs=[], reads=[], posts=[], targets=[]
  const output={textContent:'Ready.', appendChild(line){logs.push(line.textContent)}}
  const document={
    getElementById(k){
      return k==='out' ? output : {addEventListener(event, cb){click[k]=cb}}
    },
    createElement(){return {}}
  }
  const google={accounts:{oauth2:{
    initTokenClient({client_id,callback}) {
      return {requestAccessToken(){callback({access_token:client_id})}}
    },
    hasGrantedAllScopes(){return true}
  }}}
  const window={APPDATA_TEST:configured?{clientA:'fakeA',clientB:'fakeB',clientC:'fakeC'}:{}}
  const ok=(status,obj)=>({ok:status<400,status,json:async()=>obj})
  // Inert recorder. No network, no storage operations and no real credentials.
  async function record(address, opts) {
    const client=opts.headers.Authorization.slice(-1)
    const url=new URL(address)
    switch (opts.method || 'GET') {
      case 'GET':
        reads.push({client,url})
        if (url.pathname.endsWith('/about')) return ok(200,{storageQuota:{usage:'0',usageInDrive:'0'}})
        if (client==='B' && alias) return ok(200,{files:[{id:'unrelated',name:posts[0].name}]})
        if (client==='A') return ok(200,{files:[...other,...posts]})
        return ok(200,{files:[]})
      case 'POST': {
        const item={id:'new-'+posts.length,name:opts.body.match(/"name":"([^"]+)"/)[1]}
        posts.push(item)
        return ok(200,item)
      }
      case 'DELETE': {
        const id=url.pathname.split('/').pop()
        targets.push(id)
        if (id===deny) return ok(403,{error:{message:'simulated refusal'}})
        return ok(204,{})
      }
      default: throw new Error('Unhandled simulation event')
    }
  }
  runInNewContext(source.toString(),{window,document,google,fetch:record,setTimeout:cb=>cb()},
    {timeout:1000,codeGeneration:{strings:false,wasm:false}})
  return {logs,reads,posts,targets,async press(k) {
    click[k]()
    await new Promise(resolve=>setImmediate(resolve))
  }}
}

const off = page({configured:false})
await off.press('x')
assert.deepEqual(off.targets,[])
assert.equal(off.reads.length,0)
assert.match(off.logs.join(' '),/not set/)
console.log('Blank configuration: no file intents.')

const empty = page()
await empty.press('x')
assert.equal(empty.posts.length,0)
assert.deepEqual(empty.targets,['prior','settings','wrapper'])
assert.equal(empty.reads[0].url.searchParams.get('pageSize'),'100')
console.log('Fresh configured simulation: 0 writes, 3 unrelated targets.')

const normal = page({deny:'settings'})
for (const key of ['a','q','x']) await normal.press(key)
assert.equal(normal.posts.length,2)
assert.deepEqual(normal.targets,['prior','settings','wrapper','new-0','new-1'])
assert.ok(normal.logs.some(line=>line.includes('simulated refusal')))
assert.ok(!normal.logs.some(line=>line.includes('deleted')))
console.log('Probe + quota: 2 writes, 5 targets. One refusal gives a generic error.')

const dupe = page({alias:true})
for (const key of ['a','b']) await dupe.press(key)
assert.ok(dupe.logs.some(line=>line.includes('SHARED')))
assert.equal(dupe.reads.filter(x=>x.client==='B').length,1)
console.log('Different ID, same name: SHARED after a list operation alone.')

const recheck = page()
for (const key of ['q','q']) await recheck.press(key)
assert.equal(recheck.posts.length,2)
assert.ok(recheck.posts.every(item=>item.name.startsWith('quota-')))
console.log('Two quota checks produce two uploads in the recorder.')
console.log('Reproduced v0.1.7 behaviour. No network requests or actual file changes.')
