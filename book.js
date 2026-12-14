import {run} from './engine.js'
import {parentPort,workerData} from 'node:worker_threads'

import {encode} from './codec.js'

export function build(arena,seed){
  const offsets=[0], chunks=[]
  const replay=run({arena,seed,onRound(rows){
    const buf=encode(rows)
    chunks.push(buf)
    offsets.push(offsets.at(-1)+buf.length)
  }})
  return {manifest:{...replay,offsets},book:Buffer.concat(chunks)}
}

if(parentPort){
  const {manifest,book}=build(workerData.arena,workerData.seed)
  parentPort.postMessage({manifest,bytes:book.buffer},[book.buffer])
}
