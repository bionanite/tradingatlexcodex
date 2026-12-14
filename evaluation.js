// Read-only replay analysis. No selection or performance data enters the policy.
import {clock,windows,fill} from './engine.js'
import {account,advance,rebalance,financing} from './portfolio.js'
import {decide} from './strategies.js'

export const split=Date.UTC(2026,6,1)/1000

export function standalone(agents,markets,{onRound}={}){
  const schedule=windows(markets,Infinity)
  const rounds=schedule.length
  const end=Math.max(...markets.map(m=>m.bars.at(-1).t+3600))
  // Price the tail after the final common decision, including any unmatched bars.
  if(schedule.at(-1).end<end)schedule.push({end,bars:[]})
  const events=clock(markets)
  const idx=Object.fromEntries(markets.map((m,i)=>[m.sym,i]))
  const depth=Math.max(...agents.flatMap(a=>Object.values(a.lookbacks)))+1
  const cursors=markets.map(()=>0)
  const accounts=agents.map((_,id)=>account(id))
  const selectionEquity=agents.map(()=>null)
  // These counters are write-only in advance. They never influence any account.
  const ledger={gross:0,cost:0,finance:0,badDebt:0,calls:0,fills:0}
  for(const [k,window] of schedule.entries()){
    const {time,bars}=window,round=k+1
    const history={},open={}
    if(time!==undefined)markets.forEach(({sym,bars:all},i)=>{
      while(all[cursors[i]]?.t+3600<=time)cursors[i]++
      history[sym]=all.slice(Math.max(0,cursors[i]-depth),cursors[i])
      open[sym]=bars[i].t
    })
    const ticks=events(window),frame={history,open,round,time}
    const ctx={round,markets,agents,ledger,fill}
    for(const a of accounts){
      const profile=agents[a.id]
      a.trades=[]
      a.called=false
      a.targets=null
      const due=(round-1)%profile.cadence===0
      for(const tick of ticks){
        if(selectionEquity[a.id]===null&&(tick.time>split||(tick.time===split&&tick.isOpen))){
          // Mark before the first July print. Accrue any partial overnight interval
          // without posting it twice or creating a synthetic decision at midnight.
          const elapsed=split-(tick.time-tick.seconds)
          selectionEquity[a.id]=Math.max(0,a.equity-financing(a,elapsed))
        }
        if(a.bankrupt)continue
        if(due&&tick.time===time&&tick.order&&!a.called){
          a.targets=rebalance(a,profile,decide(profile,frame),idx)
        }
        advance(a,tick,ctx)
      }
    }
    onRound?.(accounts,window.end)
  }
  const results=accounts.map((a,id)=>{
    const mid=selectionEquity[id]
    if(mid===null)throw Error('Evaluation requires data on both sides of July 1')
    return {id,mid,final:a.equity,selection:mid/1000-1,test:mid===0?0:a.equity/mid-1}
  })
  return {rounds,end,results}
}

// Equal cash budgets, inclusive of entry costs. No leverage, rebalance or exit.
export function basketReturn(markets){
  const budget=1000/markets.length
  let value=0
  for(const m of markets){
    const i=m.bars.findIndex(b=>b.t>=split)
    const mid=m.bars[i].o,volume=m.bars[i-1].v
    let lo=0,hi=budget/mid
    for(let j=0;j<60;j++){
      const q=(lo+hi)/2
      if(q*mid+fill(m,mid,q,volume).cost>budget)hi=q
      else lo=q
    }
    value+=lo*m.bars.at(-1).c
  }
  return value/1000-1
}
