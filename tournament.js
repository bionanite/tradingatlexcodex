import {mkdirSync,writeFileSync} from 'node:fs'
import {parseArgs} from 'node:util'
import {arenaFor} from './public/arenas.js'
import {build} from './book.js'

function main(){
  const {values,positionals}=parseArgs({options:{arena:{type:'string',multiple:true}},allowPositionals:true})
  if(positionals.length>1||values.arena?.length>1)throw Error('Usage: node tournament.js [seed] [--arena ID]')
  const {id}=arenaFor(values.arena?.[0]??'all')
  console.time('Tournament')
  const {manifest,book}=build(id,positionals[0])
  mkdirSync('replay',{recursive:true})
  writeFileSync('replay/book.bin',book)
  writeFileSync('replay/index.json',JSON.stringify(manifest))
  console.timeEnd('Tournament')
  const {name,type}=manifest.agents[manifest.champion]
  const {total,fills,calls,drift,gross,cost,finance,badDebt}=manifest.rounds.at(-1)
  const inherited=manifest.rounds.reduce((sum,r)=>sum+r.share,0)
  const deaths={idle:0,bankrupt:0,'worst performer':0}
  for(const {death} of manifest.rounds.slice(1))deaths[death.reason]++
  console.log({arena:id,seed:manifest.seed,champion:name,type,equity:total,inherited,netTrading:total-1000-inherited,
    fills,calls,gross,cost,finance,badDebt,positive:manifest.positive,deaths,drift,maxDrift:manifest.maxDrift})
}
try{main()}catch(err){
  console.error(err.message)
  process.exitCode=1
}
