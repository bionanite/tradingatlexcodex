import {createServer} from 'node:http'
import {readFileSync,existsSync} from 'node:fs'
import {gzipSync} from 'node:zlib'
import {Worker} from 'node:worker_threads'
import {freezeVersion,verifyStrategies} from './freeze.js'
import {arenas} from './public/arenas.js'

const files=new Map([
  ['/', ['text/html',readFileSync('public/index.html')]],
  ['/style.css',['text/css',readFileSync('public/style.css')]],
  ...['app','start','arenas'].map(name=>['/'+name+'.js',['text/javascript',readFileSync('public/'+name+'.js')]])
])

function prepare(manifest,book){
  const {offsets,agents,rounds,strategyFreeze}=manifest
  if(strategyFreeze?.version!==freezeVersion)throw Error('Outdated strategy version')
  verifyStrategies(agents,strategyFreeze.fingerprints)
  if(offsets.at(-1)!==book.length)throw Error('Incomplete replay')
  const index=agents.map(()=>[])
  for(let r=1;r<offsets.length;r++){
    for(let p=offsets[r-1];p<offsets[r];p+=27+42*book[p+26])index[book.readUInt16LE(p)].push(p)
  }
  function row(p){
    const id=book.readUInt16LE(p),equity=book.readDoubleLE(p+2),cost=book.readDoubleLE(p+10),finance=book.readDoubleLE(p+18)
    const legs=[]
    for(let j=0;j<book[p+26];j++){
      const q=p+27+42*j
      legs.push([book[q],book[q+1],...Array.from({length:5},(_,i)=>book.readDoubleLE(q+2+i*8))])
    }
    return {id,equity,cost,finance,legs}
  }
  function round(r){
    const rows=[]
    for(let p=offsets[r-1];p<offsets[r];p+=27+42*book[p+26]){
      const a=row(p),d=rounds[r-1]
      const before=r===1?1000:book.readDoubleLE(index[a.id][r-2]+2)
      a.pnl=a.equity-before-(a.id===d.death?.id?0:d.share)
      rows.push(a)
    }
    return rows
  }
  function agent(id,r){
    const points=index[id].slice(0,r)
    return {profile:agents[id],fingerprint:strategyFreeze.fingerprints[id],curve:points.map(p=>book.readDoubleLE(p+2)),recent:points.slice(-6).map(row)}
  }
  const json=Buffer.from(JSON.stringify(manifest))
  return {json,zipped:gzipSync(json),round,agent}
}

// The CLI owns one optional on-disk replay. HTTP requests never write to disk.
function generate(arena){
  let seed
  if(existsSync('replay/index.json')&&existsSync('replay/book.bin')){
    const manifest=JSON.parse(readFileSync('replay/index.json'))
    if(manifest.arena===arena){
      if(manifest.strategyFreeze?.version===freezeVersion)return prepare(manifest,readFileSync('replay/book.bin'))
      // An old CLI book may predate locked strategies. Rebuild with the same seed.
      seed=manifest.seed
    }
  }
  return new Promise((resolve,reject)=>{
    const worker=new Worker(new URL('./book.js',import.meta.url),{workerData:{arena,seed}})
    worker.once('error',reject)
    worker.once('exit',code=>reject(Error('Worker exited before replay delivery: '+code)))
    worker.once('message',resolve)
  }).then(({manifest,bytes})=>prepare(manifest,Buffer.from(bytes)))
}

// Serialize cold builds, share concurrent requests and keep recent games responsive.
const cache=new Map(),pending=new Map()
let queue=Promise.resolve()
function getReplay(arena){
  if(cache.has(arena)){
    const hit=cache.get(arena)
    cache.delete(arena)
    cache.set(arena,hit)
    return hit
  }
  if(!pending.has(arena)){
    const job=queue.then(()=>generate(arena)).then(result=>{
      cache.set(arena,result)
      if(cache.size>3)cache.delete(cache.keys().next().value)
      return result
    }).finally(()=>pending.delete(arena))
    pending.set(arena,job)
    queue=job.then(()=>{},()=>{})
  }
  return pending.get(arena)
}

async function handle(req,res){
  const url=new URL(req.url,'http://localhost')
  const path=url.pathname,ids=url.searchParams.getAll('arena')
  const arena=ids[0]??'all'
  res.setHeader('Cache-Control','no-store')
  if(ids.length>1||!arenas.has(arena)){
    res.writeHead(400)
    return res.end('Invalid arena')
  }
  if(files.has(path)){
    const [type,body]=files.get(path)
    res.setHeader('Content-Type',type+'; charset=utf-8')
    return res.end(body)
  }
  const round=path.match(/^\/round\/(\d+)$/),agent=path.match(/^\/agent\/(\d+)\/(\d+)$/)
  const r=Number(round?.[1]??agent?.[2])
  if(path!=='/replay'&&(!(r>=1&&r<=1000)||(agent&&+agent[1]>=1000))){
    res.writeHead(404)
    return res.end()
  }
  res.setHeader('Content-Type','application/json; charset=utf-8')
  res.setHeader('X-Atlas-Cache',cache.has(arena)?'hit':pending.has(arena)?'pending':'miss')
  const game=await getReplay(arena)
  if(round)return res.end(JSON.stringify(game.round(r)))
  if(agent)return res.end(JSON.stringify(game.agent(+agent[1],r)))
  if(/gzip/.test(req.headers['accept-encoding'])){
    res.setHeader('Content-Encoding','gzip')
    return res.end(game.zipped)
  }
  res.end(game.json)
}

createServer((req,res)=>handle(req,res).catch(err=>{
  console.error(err)
  res.writeHead(500)
  res.end('Replay unavailable')
})).listen(Number(process.env.PORT||3000),'127.0.0.1',function(){console.log('Trading Atlas  http://127.0.0.1:'+this.address().port)})
