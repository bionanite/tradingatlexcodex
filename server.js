import {decode,nextRow} from './codec.js'
import {createServer} from 'node:http'
import {readFileSync,existsSync} from 'node:fs'
import {gzipSync} from 'node:zlib'
import {Worker} from 'node:worker_threads'
import {freezeVersion,verifyStrategies} from './freeze.js'
import {arenas} from './public/arenas.js'

const files=new Map([
  ['/', ['text/html',readFileSync('public/index.html')]],
  ['/style.css',['text/css',readFileSync('public/style.css')]],
  ...['app','start','arenas','money'].map(name=>['/'+name+'.js',['text/javascript',readFileSync('public/'+name+'.js')]])
])

function prepare(manifest,book){
  const {offsets,agents,rounds,strategyFreeze}=manifest
  if(strategyFreeze?.version!==freezeVersion)throw Error('Outdated strategy version')
  verifyStrategies(agents,strategyFreeze.fingerprints)
  if(offsets.at(-1)!==book.length)throw Error('Incomplete replay')
  const index=agents.map(()=>[])
  for(let r=1;r<offsets.length;r++){
    for(let p=offsets[r-1];p<offsets[r];p=nextRow(book,p))index[book.readUInt16LE(p)].push(p)
  }
  function round(r){
    const rows=[]
    for(let p=offsets[r-1];p<offsets[r];p=nextRow(book,p)){
      const a=decode(book,p),d=rounds[r-1]
      const before=r===1?1000:book.readDoubleLE(index[a.id][r-2]+2)
      a.pnl=a.equity-before-(a.id===d.death?.id?0:d.share)
      rows.push(a)
    }
    return rows
  }
  function agent(id,r){
    const points=index[id].slice(0,r)
    const recent=[]
    for(let j=points.length-1;j>=0&&recent.length<10;j--){
      const p=points[j]
      if(book[p+43])for(const trade of decode(book,p).trades.reverse())recent.push({...trade,round:j+1})
    }
    return {profile:agents[id],fingerprint:strategyFreeze.fingerprints[id],
      curve:points.map(p=>book.readDoubleLE(p+2)),last:decode(book,points.at(-1)),recent:recent.slice(0,10)}
  }
  const json=Buffer.from(JSON.stringify(manifest))
  return {json,zipped:gzipSync(json),round,agent,source:{manifest,book}}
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

async function evaluate(arena){
  const game=await replays.get(arena)
  const result=await new Promise((resolve,reject)=>{
    // Structured clone gives the worker a private copy. Never transfer the
    // replay buffer: it must remain readable while analysis is running.
    const worker=new Worker(new URL('./report-worker.js',import.meta.url),{workerData:game.source})
    worker.once('error',reject)
    worker.once('exit',code=>reject(Error('Report worker exited before delivery: '+code)))
    worker.once('message',resolve)
  })
  const json=Buffer.from(JSON.stringify(result))
  return {json,zipped:gzipSync(json)}
}

// Separate queues so report work cannot hold up a replay cache hit or build.
function bounded(build){
  const cache=new Map(),pending=new Map()
  let queue=Promise.resolve()
  function get(arena){
    if(cache.has(arena)){
      const hit=cache.get(arena)
      cache.delete(arena)
      cache.set(arena,hit)
      return hit
    }
    if(!pending.has(arena)){
      const job=queue.then(()=>build(arena)).then(result=>{
        cache.set(arena,result)
        if(cache.size>3)cache.delete(cache.keys().next().value)
        return result
      }).finally(()=>pending.delete(arena))
      pending.set(arena,job)
      queue=job.then(()=>{},()=>{})
    }
    return pending.get(arena)
  }
  return {get,status:arena=>cache.has(arena)?'hit':pending.has(arena)?'pending':'miss'}
}
const replays=bounded(generate),reports=bounded(evaluate)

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
  if(path!=='/replay'&&path!=='/report'&&(!(r>=1&&r<=1000)||(agent&&+agent[1]>=1000))){
    res.writeHead(404)
    return res.end()
  }
  res.setHeader('Content-Type','application/json; charset=utf-8')
  const store=path==='/report'?reports:replays
  res.setHeader('X-Atlas-Cache',store.status(arena))
  const game=await store.get(arena)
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
