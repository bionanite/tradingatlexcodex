import {parseArgs} from 'node:util'
import {arenaFor} from './public/arenas.js'
import {build} from './book.js'
import {report} from './report.js'

const number=new Intl.NumberFormat('en-US',{minimumFractionDigits:2,maximumFractionDigits:2})
const pct=x=>(100*x).toFixed(3)+'%'
const day=t=>new Date(1000*t).toISOString().slice(0,10)
function main(){
  const {values,positionals}=parseArgs({options:{arena:{type:'string',multiple:true}},allowPositionals:true})
  if(positionals.length>1||values.arena?.length>1)throw Error('Usage: node report-cli.js [seed] [--arena ID]')
  const {id,name}=arenaFor(values.arena?.[0]??'all')
  const {manifest,book}=build(id,positionals[0])
  const start=performance.now()
  const r=report(manifest,book)
  const seconds=(performance.now()-start)/1000
  const {pool:p,board}=r
  console.log('\n'+name+' · '+r.seed+' · USDT')
  console.log('Pool '+number.format(p.start)+' → '+number.format(p.total)+' ('+pct(p.change)+')')
  console.log('Market P&L '+number.format(p.gross)+'   Execution costs '+number.format(p.cost)+'   Financing '+number.format(p.finance)+'   Bad debt '+number.format(p.badDebt))
  console.log('Profitable agents before costs '+p.positive.gross+' / 1,000   After costs '+p.positive.net+' / 1,000')
  for(const [label,a] of [['Best trader',board[0]],['Champion',board.find(a=>a.id===r.champion)]]){
    console.log(label+'  '+manifest.agents[a.id].name+'   #'+a.rank+'   Net '+number.format(a.net)+'   Compounded '+pct(a.return))
  }
  console.log('\nStandalone selection Jan 1 – Jun 30, 2026 · Test '+day(r.split)+' to '+day(r.end)+' UTC')
  const line=columns=>console.log(columns.map((s,i)=>i?s.padStart(14):s.padEnd(12)).join(' '))
  line(['Group','Select mean','Select median','Test mean','Test median','Positive test'])
  for(const g of r.groups)line([g.name,...[g.selection.mean,g.selection.median,g.test.mean,g.test.median,g.positive].map(pct)])
  console.log('\nBenchmarks   Cash '+pct(r.cash)+'   Equal weight '+pct(r.basket))
  console.log(r.verdict)
  r.checks.forEach((c,i)=>{
    const fmt=i===2?x=>x===null?'undefined':x.toFixed(6):pct
    console.log((c.pass?'PASS':'FAIL')+'   '+c.label+'   '+fmt(c.value)+' '+c.operator+' '+fmt(c.threshold))
  })
  console.log(r.caveat)
  console.log('Evaluation and report '+seconds.toFixed(2)+' s · '+r.rounds+' decision windows')
}
try{main()}catch(err){console.error(err.message);process.exitCode=1}
