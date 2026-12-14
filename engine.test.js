import test from 'node:test'
import assert from 'node:assert/strict'
import {run,load,fill,windows,start} from './engine.js'
import {decide,population} from './strategies.js'
import {account,rebalance,advance,compareRisk} from './portfolio.js'

const markets=load()
const near=(a,b,tol=1e-7)=>assert.ok(Math.abs(a-b)<tol,a+' != '+b)
function constant(arena){
  return load(arena).map(m=>({...m,bars:m.bars.map(({t})=>({t,o:100,h:100,l:100,c:100,v:1e6}))}))
}
for(const arena of ['all','BTC']){
  test(arena+' future bars cannot affect prior orders or fills',()=>{
    const baseline=load(arena),n=50,cut=windows(baseline,n)[30].time
    function trace(data){
      const actions=[],fills=[]
      run({markets:data,n,arena,policy(a,view){
        const orders=decide(a,view)
        if(view.time<=cut){
          for(const bars of Object.values(view.history))assert.ok(bars.at(-1).t+3600<=view.time)
          actions.push([a.name,orders])
        }
        return orders
      },onRound(rows,r){
        if(r<=30)for(const a of rows)fills.push([a.id,...a.trades])
      }})
      return {actions,fills}
    }
    const edited=baseline.map(m=>({...m,bars:m.bars.map(b=>b.t<cut?b:
      {...b,o:b.o*1.08,c:b.o*1.06,l:b.o*1.05,h:b.o*1.09,v:b.v*3})}))
    const before=trace(baseline)
    assert.ok(before.actions.length>=n&&before.fills.some(row=>row.length>1))
    assert.deepEqual(trace(edited),before)
  })
}
test('entry uses opening price and past liquidity only',()=>{
  const data=constant('BTC')
  function first(){
    let entries
    run({arena:'BTC',markets:data,n:3,policy:()=>[['BTC',.5]],onRound(rows,r){
      if(r===1)entries=rows.map(a=>a.trades[0])
    }})
    return entries
  }
  const entries=first()
  Object.assign(data[0].bars.find(b=>b.t===start),{h:110,l:90,c:99,v:1})
  assert.deepEqual(first(),entries)
})
test('deterministic profiles, orders and ledger',()=>{
  function replay(seed){
    const rows=[]
    const result=run({markets,n:36,seed,onRound:r=>rows.push(JSON.stringify(r))})
    return {rows,result}
  }
  assert.deepEqual(replay('A'),replay('A'))
  assert.notDeepEqual(replay('A').result.agents,replay('B').result.agents)
})
test('unchanged and inside-band targets create no fill or cost, larger changes trade only the delta',()=>{
  const a=account(0),profile={symbols:['BTC'],band:.05,leverage:1}
  const ctx={agents:[profile],markets:load('BTC'),fill,ledger:{cost:0,fills:0,calls:0,gross:0,finance:0}}
  const tick={previous:[100],prices:[100],volumes:[1e6],seconds:3600,order:new Set([0])}
  function target(w){
    a.targets=rebalance(a,profile,w?[['BTC',w]]:[],{BTC:0})
    advance(a,tick,ctx)
  }
  target(.5)
  const cost=a.cost
  assert.equal(a.positions.get(0),5)
  target(.5)
  target(.52)
  assert.equal(a.cost,cost)
  assert.equal(a.trades.length,1)
  target(.75)
  near(a.trades[1].qty,.75*(1000-cost)/100-5)
  target(0)
  assert.equal(a.positions.size,0)
  assert.equal(a.trades.length,3)
})
test('carried stock is marked at close and a short pays elapsed borrow through the weekend',()=>{
  const data=constant('TSLA'),bars=data[0].bars.filter(b=>b.t>=start)
  // January 2 is Friday. Keep one bar on each side of the weekend.
  data[0].bars=data[0].bars.filter(b=>b.t<start||b===bars[6]||b.t>=bars[7].t)
  bars[7].c=bars[7].h=102
  let first
  const game=run({arena:'TSLA',markets:data,n:3,policy:a=>[['TSLA',-.5/a.leverage]],onRound(rows,r){
    if(r===1)first=structuredClone(rows)
    if(r===2){
      const a=rows.find(a=>a.positions.size)
      const seconds=bars[7].t-bars[6].t
      assert.ok(seconds>60*3600)
      assert.equal(a.trades.length,0)
      assert.equal(a.positions.get(0),-5)
      near(a.gross,-10)
      near(a.finance-first[a.id].finance,500*.05*seconds/(365*86400))
      near(a.pnl,-10-(a.finance-first[a.id].finance))
    }
  }})
  assert.ok(game.rounds[1].finance>game.rounds[0].finance)
})
test('borrowed cash accrues at 8% and a margin call sells the entire portfolio',()=>{
  const a=account(0),profile={symbols:['A','B'],band:.03,leverage:2}
  const market={cls:'equity',half:2}
  const ctx={round:1,agents:[profile],markets:[market,market],fill,ledger:{cost:0,fills:0,calls:0,gross:0,finance:0}}
  a.targets=rebalance(a,profile,[['A',.5],['B',.5]],{A:0,B:1})
  const tick={previous:[100,100],prices:[100,100],volumes:[1e6,1e6],seconds:0,order:new Set([0,1])}
  advance(a,tick,ctx)
  const borrowed=-a.cash
  advance(a,{...tick,seconds:48*3600,prices:[80,100],order:null,final:true},ctx)
  near(a.finance,borrowed*.08*48/8760)
  assert.equal(a.positions.size,0)
  assert.equal(ctx.ledger.calls,1)
  assert.equal(a.trades.filter(t=>t.reason==='margin'&&t.cost>0).length,2)
})
test('a gap books bad debt and queues simultaneous bankruptcies one per round',()=>{
  const data=constant('TSLA')
  for(const b of data[0].bars.filter(b=>b.t>=start).slice(1))Object.assign(b,{o:300,c:300,h:300,l:300})
  let id=0
  const game=run({n:4,arena:'TSLA',markets:data,policy:a=>id++<2?[['TSLA',-.6/a.leverage]]:[]})
  assert.ok(game.rounds[1].badDebt>400)
  assert.equal(game.rounds[1].calls,2)
  assert.deepEqual(game.rounds.slice(1,3).map(d=>d.death.reason),['bankrupt','bankrupt'])
  for(const d of game.rounds)near(d.total,4000+d.gross-d.cost-d.finance+d.badDebt)
})
test('one idle policy dies before active loss makers, and cannot win',()=>{
  let first
  const game=run({arena:'BTC',markets:constant('BTC'),n:80,policy(a){
    first??=a.name
    return a.name===first?[]:[['BTC',.5]]
  }})
  assert.equal(game.rounds[1].death.id,0)
  assert.equal(game.rounds[1].death.reason,'idle')
  assert.notEqual(game.champion,0)
  const x={id:1,idle:true,average:.04,profit:-5},y={...x,id:2,profit:-10}
  assert.ok(compareRisk(y,x)<0)
  assert.ok(compareRisk({...x,average:.01},y)<0)
})
test('independent 24-round returns and exposure ranking, single death, estate and ledger',()=>{
  const n=100,history=Array.from({length:n},()=>[]),money=Array(n).fill(1000),dead=new Set()
  const states=[]
  const {rounds,maxDrift}=run({markets,n,onRound:rows=>states.push(structuredClone(rows))})
  rounds.forEach(({death,share,total,gross,cost,finance,badDebt},r)=>{
    const rows=states[r]
    assert.equal(rows.length,n-dead.size)
    const scores=[]
    let sum=0
    for(const a of rows){
      assert.ok(!dead.has(a.id))
      const dies=a.id===death?.id
      const exit=a.trades.filter(t=>t.reason==='death').reduce((s,t)=>s+t.cost,0)
      const before=a.equity-(dies?0:share)+exit
      const h=history[a.id]
      h.push([before/money[a.id],a.exposure])
      if(h.length>24)h.shift()
      const avg=h.reduce((s,x)=>s+x[1],0)/h.length
      const ret=h.reduce((s,x)=>s*x[0],1)-1
      near(a.trailing,ret)
      near(a.average,avg)
      scores.push([avg<.1?0:1,avg<.1?avg:ret,a.profit+exit,a.id])
      near(a.equity,money[a.id]+a.pnl+(dies?0:share))
      money[a.id]=a.equity
      if(!dies)sum+=a.equity
      else assert.equal(a.equity,death.estate)
    }
    if(!r)assert.equal(death,null)
    else{
      scores.sort((a,b)=>a[0]-b[0]||a[1]-b[1]||a[2]-b[2]||a[3]-b[3])
      assert.equal(death.id,scores[0][3])
      near(death.estate,share*(rows.length-1))
      dead.add(death.id)
    }
    near(total,sum)
    near(total,1000*n+gross-cost-finance+badDebt)
  })
  assert.equal(dead.size,n-1)
  assert.ok(maxDrift<1e-7)
})
test('both directions cross spread and pay size-dependent impact and fee',()=>{
  const m={cls:'crypto',half:1}
  for(const side of [-1,1]){
    const f=fill(m,100,side,100)
    assert.equal(f.spread,.01)
    assert.equal(f.slip,.02)
    assert.equal(f.fee,f.price*4/1e4)
    assert.ok((f.price-100)*side>0)
    assert.ok(fill(m,100,side*4,100).slip>4*f.slip)
  }
})
test('all 1000 windows contain fresh bars with no overlap',()=>{
  let end=start
  for(const w of windows(markets,1000)){
    assert.ok(w.time>=end&&w.end<Date.UTC(2027,0,1)/1000)
    assert.equal(w.bars.length,32)
    assert.ok(w.bars.every(b=>b.t>=w.time&&b.t+3600<=w.end))
    end=w.end
  }
})
test('unique names, configuration ranges, cash and missing history',()=>{
  const profiles=population('atlas-26',markets,1000)
  assert.equal(new Set(profiles.map(a=>a.name)).size,1000)
  assert.equal(new Set(profiles.map(a=>[a.type,a.period,a.leverage,a.cadence,a.band,...a.symbols.toSorted()].join())).size,1000)
  assert.ok(new Set(profiles.map(a=>a.type)).size>=12)
  for(const a of profiles){
    assert.ok(a.period>=3&&a.period<=20&&a.cadence>=5&&a.cadence<=15&&a.band>=.03&&a.band<=.1)
    assert.ok(a.symbols.every(sym=>a.lookbacks[sym]===a.period*(markets.find(m=>m.sym===sym).cls==='crypto'?24:7)))
    assert.deepEqual(decide(a,{history:Object.fromEntries(a.symbols.map(s=>[s,[]]))}),[])
  }
  assert.equal(run({markets,n:2,policy:()=>[]}).rounds.at(-1).fills,0)
  assert.throws(()=>run({markets,n:2,policy:a=>[[a.symbols[0],1.1]]}),/Leverage/)
})
