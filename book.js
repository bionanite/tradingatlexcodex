import {run} from './engine.js'
import {parentPort,workerData} from 'node:worker_threads'

// Fixed 27-byte account header followed by 1–3 42-byte legs.
export function build(arena,seed){
  const offsets=[0], chunks=[]
  const replay=run({arena,seed,onRound(rows){
    const length=rows.reduce((sum,a)=>sum+27+42*a.legs.length,0)
    const buf=Buffer.allocUnsafe(length)
    let p=0
    for(const a of rows){
      p=buf.writeUInt16LE(a.id,p)
      for(const v of [a.equity,a.cost,a.finance])p=buf.writeDoubleLE(v,p)
      p=buf.writeUInt8(a.legs.length,p)
      for(const l of a.legs){
        p=buf.writeUInt8(l.i,p)
        p=buf.writeUInt8(+l.call,p)
        for(const v of [l.qty,l.entry.price,l.exit.price,l.entry.slip,l.exit.slip])p=buf.writeDoubleLE(v,p)
      }
    }
    chunks.push(buf)
    offsets.push(offsets.at(-1)+p)
  }})
  return {manifest:{...replay,offsets},book:Buffer.concat(chunks)}
}

if(parentPort){
  const {manifest,book}=build(workerData.arena,workerData.seed)
  parentPort.postMessage({manifest,bytes:book.buffer},[book.buffer])
}
