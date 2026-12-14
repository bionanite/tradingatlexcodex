import {load} from './engine.js'
import {nextRow} from './codec.js'
import {verifyStrategies} from './freeze.js'
import {basketReturn,split,standalone} from './evaluation.js'

export const caveat='With 1,000 strategies, some will look good by luck alone. Less than a year in one market regime is a small sample. This historical replay is a simulation, not real trading or financial advice.'

// Read only the double-precision account headers. A transfer arrives after
// the closing mark and enters the next round's opening capital.
export function scoreboard({agents,offsets,rounds},book){
  const rows=agents.map((a,id)=>({id,equity:1000,inherited:0,growth:1}))
  for(const [i,{death,share}] of rounds.entries()){
    for(let p=offsets[i];p<offsets[i+1];p=nextRow(book,p)){
      const id=book.readUInt16LE(p),a=rows[id]
      const equity=book.readDoubleLE(p+2)
      const gift=death?.id===id?0:share
      if(a.equity>0)a.growth*=Math.max(0,equity-gift)/a.equity
      a.inherited+=gift
      a.equity=equity
      a.survived=death?.id===id?i:i+1
      a.cost=book.readDoubleLE(p+10)
      a.finance=book.readDoubleLE(p+18)
      a.badDebt=book.readDoubleLE(p+26)
    }
  }
  for(const a of rows){
    a.net=a.cost===0?0:a.equity-1000-a.inherited-a.badDebt
    a.gross=a.net+a.cost+a.finance
    a.return=a.cost===0?0:a.growth-1
    delete a.growth
  }
  rows.sort((a,b)=>b.net-a.net||a.id-b.id)
  rows.forEach((a,i)=>a.rank=i+1)
  return rows
}

export function ranks(values){
  const order=values.map((_,i)=>i).sort((a,b)=>values[a]-values[b])
  const result=[]
  for(let i=0;i<order.length;){
    let j=i+1
    while(j<order.length&&values[order[j]]===values[order[i]])j++
    for(let k=i;k<j;k++)result[order[k]]=(i+1+j)/2
    i=j
  }
  return result
}

export function spearman(x,y){
  const a=ranks(x),b=ranks(y),center=(x.length+1)/2
  let xx=0,yy=0,xy=0
  for(let i=0;i<x.length;i++){
    const u=a[i]-center,v=b[i]-center
    xx+=u*u
    yy+=v*v
    xy+=u*v
  }
  return xx&&yy?xy/Math.sqrt(xx*yy):null
}

export function verdict(top,field,rho){
  const checks=[
    {label:'Top 100 test median above zero',value:top,operator:'>',threshold:0,pass:top>0},
    {label:'Top 100 test median above field',value:top,operator:'>',threshold:field,pass:top>field},
    {label:'Spearman rank correlation',value:rho,operator:'≥',threshold:0.1,pass:rho!==null&&rho>=0.1}
  ]
  return {checks,verdict:checks.every(c=>c.pass)?'Held up':'Did not hold up'}
}

function stats(values){
  values.sort((a,b)=>a-b)
  const n=values.length
  return {mean:values.reduce((a,b)=>a+b,0)/n,median:(values[(n-1)>>1]+values[n>>1])/2}
}

export function summarize(results){
  if(results.length!==1000)throw Error('Expected 1,000 standalone strategies')
  const order=results.toSorted((a,b)=>b.selection-a.selection||a.id-b.id)
  const selectionRank=[]
  order.forEach((a,i)=>selectionRank[a.id]=i+1)
  const groups=[['Top 100',0,100],['Middle 800',100,900],['Bottom 100',900,1000],['All 1,000',0,1000]].map(([name,from,to])=>{
    const members=order.slice(from,to)
    return {name,selection:stats(members.map(a=>a.selection)),test:stats(members.map(a=>a.test)),
      positive:members.filter(a=>a.test>0).length/members.length}
  })
  const rho=spearman(results.map(a=>a.selection),results.map(a=>a.test))
  return {groups,rho,selectionRank,...verdict(groups[0].test.median,groups[3].test.median,rho)}
}

export function report(manifest,book,markets=load(manifest.arena)){
  const {agents,champion,arena,seed,positive,strategyFreeze}=manifest
  verifyStrategies(agents,strategyFreeze.fingerprints)
  const board=scoreboard(manifest,book)
  const {total,gross,cost,finance,badDebt}=manifest.rounds.at(-1)
  const pool={start:1000000,total,change:total/1000000-1,gross,cost,finance,badDebt,positive}
  const {results,end,rounds}=standalone(agents,markets)
  verifyStrategies(agents,strategyFreeze.fingerprints)
  const {selectionRank,...summary}=summarize(results)
  for(const a of board){
    const {selection,test}=results[a.id]
    Object.assign(a,{selection,test,selectionRank:selectionRank[a.id]})
  }
  return {arena,seed,pool,champion,board,split,end,rounds,...summary,cash:0,basket:basketReturn(markets),caveat}
}
