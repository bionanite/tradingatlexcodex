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
  throw Error('Insufficient common bars')
}
export function fill(m,mid,qty,volume){
  const impact=20*Math.sqrt(Math.abs(qty)/volume)
  const slip=mid*Math.abs(qty)*impact/1e4, spread=mid*Math.abs(qty)*m.half/1e4
  const price=mid*(1+Math.sign(qty)*(impact+m.half)/1e4)
  const fee=Math.abs(qty)*price*(m.cls==='crypto'?4:.5)/1e4
  return {price,slip,spread,fee,cost:spread+slip+fee}
}
export function execute(m,b,volume,budget,lev,side){
  const qty=budget*lev*side/b.o
  const entry=fill(m,b.o,qty,volume)
  // Isolated collateral. Solve |q|P = 2.2 * (collateral - costs + q(P - open)).
  const stop=(budget-entry.cost-qty*b.o)/(Math.abs(qty)/2.2-qty)
  const call=side>0?b.l<=stop:b.h>=stop
  const mid=call?stop:b.c
  const exit=fill(m,mid,-qty,volume)
  const finance=budget*((side<0?lev*.05:0)+Math.max(0,lev-1)*.08)/8760
  return {qty,entry,exit,call,finance,gross:qty*(mid-b.o),cost:entry.cost+exit.cost}
}
export function run({arena='all',markets=load(arena),seed='atlas-26',n=1000,policy=decide,onRound=()=>{}}={}){
  if(n<2||n>1000||!Number.isInteger(n))throw Error('Invalid population')
  const allowed=new Set(arenaFor(arena).symbols)
  if(markets.length!==allowed.size||!markets.every(m=>allowed.delete(m.sym)))throw Error('Arena data mismatch')
  const schedule=windows(markets,n)
  // Clamp to the warm-up cutoff even if the first eligible session starts later.
  const cutoff=Math.min(start,schedule[0].time)
  const warmup=Object.fromEntries(markets.map(({sym,bars})=>
    [sym,bars.filter(b=>b.t+3600<=cutoff).slice(-96)]))
  const {agents,fingerprints}=lockStrategies(population(seed,markets,n),warmup)
  const inputs=policy===decide?agents:agents.map(policyView)
  const rounds=[]
  let living=agents.map((a,id)=>({id,equity:1000,cost:0,finance:0}))
  const symbols=markets.map(({bars,...info})=>info)
  const idx=Object.fromEntries(markets.map((m,i)=>[m.sym,i]))
  const cursors=markets.map(()=>0)
  let gross=0,cost=0,finance=0,maxDrift=0,calls=0,fills=0
  for(const {time,end,bars} of schedule){
    const history={},open={}
    markets.forEach(({sym,bars:all},i)=>{
      while(all[cursors[i]]?.t+3600<=time)cursors[i]++
      history[sym]=all.slice(cursors[i]-96,cursors[i])
      open[sym]=bars[i].t
    })
    const frame={history,open}
    let loser
    for(const a of living){
      const profile=agents[a.id], orders=policy(inputs[a.id],frame)
      if(!(Math.abs(orders.reduce((v,[,w])=>v+Math.abs(w),0)-1)<1e-9)||
        new Set(orders.map(([s])=>s)).size!==orders.length)throw Error('Exposure required')
      a.pnl=0
      a.legs=orders.map(([sym,w])=>{
        if(!Object.hasOwn(idx,sym))throw Error('Order outside arena')
        if(!profile.symbols.includes(sym))throw Error('Order outside locked markets')
        const i=idx[sym]
        const leg=execute(markets[i],bars[i],history[sym].at(-1).v,a.equity*Math.abs(w),profile.leverage,Math.sign(w))
        gross+=leg.gross;cost+=leg.cost;finance+=leg.finance
        calls+=Number(leg.call);fills+=2
        a.cost+=leg.cost;a.finance+=leg.finance
        a.pnl+=leg.gross-leg.cost-leg.finance
        return {i,...leg}
      })
      a.equity+=a.pnl
      if(!(a.equity>0))throw Error('Insolvency')
      if(!loser||a.pnl<loser.pnl||(a.pnl===loser.pnl&&a.id<loser.id))loser=a
    }
    const previous=living
    let death=null,share=0
    if(rounds.length){
      living=living.filter(a=>a!==loser)
      share=loser.equity/living.length
      for(const a of living)a.equity+=share
      const worst=loser.legs.reduce((x,y)=>x.gross-x.cost-x.finance<=y.gross-y.cost-y.finance?x:y)
      death={id:loser.id,pnl:loser.pnl,estate:loser.equity,reason:
        (worst.call?'Margin call · ':'')+(worst.qty>0?'Long ':'Short ')+markets[worst.i].sym+
        (worst.gross>=0?' · costs / relative rank':'')}
    }
    const total=living.reduce((s,a)=>s+a.equity,0),drift=total-(1000*n+gross-cost-finance)
    maxDrift=Math.max(maxDrift,Math.abs(drift))
    if(!(maxDrift<1e-5))throw Error('Ledger drift '+drift)
    rounds.push({time,end,open:markets.map(m=>open[m.sym]),prices:bars.map(b=>b.c),death,share,total,drift,gross,cost,finance,calls,fills})
    onRound(previous,rounds.length)
  }
  verifyStrategies(agents,fingerprints)
  if(inputs!==agents)verifyStrategies(inputs,fingerprints)
  return {arena,agents,symbols,seed,rounds,maxDrift,champion:living[0].id,
    strategyFreeze:{version:freezeVersion,fingerprints}}
}
