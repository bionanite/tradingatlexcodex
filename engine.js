import {arenaFor} from './public/arenas.js'
import {readFileSync} from 'node:fs'
import {freezeVersion,lockStrategies,policyView,verifyStrategies} from './freeze.js'
import {population,decide} from './strategies.js'
export const start=Date.UTC(2026,0,1)/1000
export function load(arena='all'){
  const allowed=arenaFor(arena).symbols
  const dir='data/cache/', read=f=>JSON.parse(readFileSync(dir+f))
  const spreads=read('_spreads.json').halfSpreadBps
  return allowed.toSorted().map(symbol=>{
    const {sym,cls,src,t,o,h,l,c,v}=read(symbol+'.json')
    if(sym!==symbol)throw Error('Unexpected symbol in cache')
    const bars=t.map((time,i)=>({t:time,o:o[i],h:h[i],l:l[i],c:c[i],v:v[i]}))
    return {sym,cls,src,half:cls==='crypto'?Math.max(.75,spreads[sym]):cls==='etf'?1:2,bars}
  })
}

// Greedy intersection by timestamp, with successive windows disjoint.
export function windows(markets,n){
  const index=markets.map(m=>new Map(m.bars.map(b=>[b.t,b])))
  const result=[]
  let end=start
  const mixed=markets.some(m=>m.cls==='crypto')&&markets.some(m=>m.cls!=='crypto')
  const anchor=mixed?markets.find(m=>m.sym==='SPY'):markets[0]
  for(const {t} of anchor.bars){
    if(t<end)continue
    const crypto=!mixed?t:result.length?Math.max(t-1800,Math.ceil(end/3600)*3600):start
    const bars=markets.map((m,i)=>index[i].get(m.cls==='crypto'?crypto:t))
    if(bars.some(b=>!b))continue
    const time=Math.min(t,crypto)
    end=Math.max(t,crypto)+3600
    if(end>Date.UTC(2027,0,1)/1000)break
    result.push({time,end,bars})
    if(result.length===n)return result
  }
  if(n===Infinity)return result
  throw Error('Insufficient common bars')
}
export function fill(m,mid,qty,volume){
  const impact=20*Math.sqrt(Math.abs(qty)/volume)
  const slip=mid*Math.abs(qty)*impact/1e4, spread=mid*Math.abs(qty)*m.half/1e4
  const price=mid*(1+Math.sign(qty)*(impact+m.half)/1e4)
  const fee=Math.abs(qty)*price*(m.cls==='crypto'?4:.5)/1e4
  return {price,slip,spread,fee,cost:spread+slip+fee}
}
import {account,advance,rebalance,liquidate,score,compareRisk} from './portfolio.js'

// Group simultaneous prints so a portfolio never sees a partially updated market.
// At a shared timestamp the prior close precedes the new open.
export function clock(markets){
  const cursors=markets.map(m=>m.bars.findIndex(b=>b.t>=start))
  let prices=markets.map((m,i)=>m.bars[cursors[i]-1].c)
  let volumes=markets.map((m,i)=>m.bars[cursors[i]-1].v)
  let last=start
  return ({bars,end})=>{
    const pending=new Map()
    function add(time,isOpen,i,b){
      const key=2*time+Number(isOpen)
      if(!pending.has(key))pending.set(key,{time,isOpen,updates:new Map()})
      pending.get(key).updates.set(i,b)
    }
    markets.forEach((m,i)=>{
      let b
      while((b=m.bars[cursors[i]])&&b.t+3600<=end){
        // A non-selected bar crossing a settlement is marked at its close only.
        if(b.t>=last)add(b.t,true,i,b)
        add(b.t+3600,false,i,b)
        cursors[i]++
      }
    })
    return [...pending.values()].sort((a,b)=>a.time-b.time||a.isOpen-b.isOpen).map(({time,isOpen,updates})=>{
      const previous=prices,seconds=time-last
      last=time
      prices=prices.slice()
      const order=new Set()
      if(!isOpen)volumes=volumes.slice()
      for(const [i,b] of updates){
        prices[i]=isOpen?b.o:b.c
        if(!isOpen)volumes[i]=b.v
        else if(b===bars[i])order.add(i)
      }
      return {time,isOpen,seconds,prices,previous,volumes,updated:updates,order:order.size?order:null,final:time===end}
    })
  }
}

export function run({arena='all',markets=load(arena),seed='atlas-26',n=1000,policy=decide,onRound=()=>{}}={}){
  if(n<2||n>1000||!Number.isInteger(n))throw Error('Invalid population')
  const allowed=new Set(arenaFor(arena).symbols)
  if(markets.length!==allowed.size||!markets.every(m=>allowed.delete(m.sym)))throw Error('Arena data mismatch')
  const schedule=windows(markets,n),events=clock(markets)
  const drafts=population(seed,markets,n)
  const depth=Math.max(...drafts.flatMap(a=>Object.values(a.lookbacks)))+1
  const warmup=Object.fromEntries(markets.map(({sym,bars})=>
    [sym,bars.filter(b=>b.t+3600<=start).slice(-depth)]))
  const {agents,fingerprints}=lockStrategies(drafts,warmup)
  const inputs=policy===decide?agents:agents.map(policyView)
  const rounds=[]
  const accounts=agents.map((_,id)=>account(id))
  let living=accounts
  const symbols=markets.map(({bars,...info})=>info)
  const idx=Object.fromEntries(markets.map((m,i)=>[m.sym,i]))
  const cursors=markets.map(()=>0)
  const ledger={gross:0,cost:0,finance:0,badDebt:0,calls:0,fills:0}
  let maxDrift=0
  for(const window of schedule){
    const {time,end,bars}=window,round=rounds.length+1
    const history={},open={}
    markets.forEach(({sym,bars:all},i)=>{
      while(all[cursors[i]]?.t+3600<=time)cursors[i]++
      history[sym]=all.slice(Math.max(0,cursors[i]-depth),cursors[i])
      open[sym]=bars[i].t
    })
    const frame={history,open,round,time}
    const ctx={round,markets,agents,ledger,fill}
    const ticks=events(window),settle=ticks.at(-1)
    let loser
    for(const a of living){
      const profile=agents[a.id]
      a.startEquity=a.equity
      a.trades=[]
      a.called=false
      a.targets=null
      const due=(round-1)%profile.cadence===0
      for(const tick of ticks){
        if(due&&tick.time===time&&tick.order&&!a.called&&!a.bankrupt){
          a.targets=rebalance(a,profile,policy(inputs[a.id],frame),idx)
        }
        advance(a,tick,ctx)
      }
      score(a)
      if(!loser||compareRisk(a,loser)<0)loser=a
    }
    const previous=living
    let death=null,share=0
    if(round>1){
      const reason=loser.bankrupt?'bankrupt':loser.idle?'idle':'worst performer'
      liquidate(loser,'death',settle,ctx)
      loser.profit=loser.gross-loser.cost-loser.finance
      loser.pnl=loser.equity-loser.startEquity
      living=living.filter(a=>a!==loser)
      share=loser.equity/living.length
      for(const a of living){
        a.cash+=share
        a.equity+=share
      }
      death={id:loser.id,pnl:loser.pnl,estate:loser.equity,reason:loser.bankrupt?'bankrupt':reason,
        trailing:loser.trailing,average:loser.average}
    }
    const total=living.reduce((s,a)=>s+a.equity,0)
    const drift=total-(1000*n+ledger.gross-ledger.cost-ledger.finance+ledger.badDebt)
    maxDrift=Math.max(maxDrift,Math.abs(drift))
    if(!(maxDrift<1e-5))throw Error('Ledger drift '+drift)
    rounds.push({time,end,open:bars.map(b=>b.t),prices:settle.prices,death,share,total,drift,...ledger})
    onRound(previous,round)
  }
  verifyStrategies(agents,fingerprints)
  if(inputs!==agents)verifyStrategies(inputs,fingerprints)
  const positive={gross:accounts.filter(a=>a.gross>0).length,net:accounts.filter(a=>a.profit>0).length}
  return {arena,agents,symbols,seed,rounds,maxDrift,champion:living[0].id,positive,
    strategyFreeze:{version:freezeVersion,fingerprints}}
}
