import test from 'node:test'
import assert from 'node:assert/strict'
import {run,load,fill,windows,start,execute} from './engine.js'
import {decide,population} from './strategies.js'
const markets=load()
test('future OHLCV cannot affect decisions, including the opening bar',()=>{
  const n=24,cut=windows(markets,n)[11].time
  function trace(data){
    const actions=[]
    run({markets:data,n,policy(a,view){
      const orders=decide(a,view)
      if(Math.min(...Object.values(view.open))<=cut){
        for(const bars of Object.values(view.history))assert.ok(bars.at(-1).t+3600<=cut)
        actions.push([a.name,orders])
      }
      return orders
    }})
    return actions
  }
  const edited=markets.map(m=>({...m,bars:m.bars.map(b=>b.t+3600<=cut?b:
    {...b,o:b.o*1.08,c:b.o*1.06,l:b.o*1.05,h:b.o*1.09,v:b.v*3})}))
  const baseline=trace(markets)
  assert.ok(baseline.length>100)
  assert.deepEqual(trace(edited),baseline)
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
test('one lowest net P&L out, equal estate, balance at every step',()=>{
  const n=80,states=[]
  const {rounds,maxDrift}=run({markets,n,onRound:r=>states.push(structuredClone(r))})
  const money=Array(n).fill(1000),dead=new Set()
  rounds.forEach(({death,share,total,gross,cost,finance},r)=>{
    const rows=states[r]
    assert.equal(rows.length,n-dead.size)
    if(!r)assert.equal(death,null)
    else{
      assert.equal(death.pnl,Math.min(...rows.map(a=>a.pnl)))
      assert.ok(Math.abs(death.estate-share*(rows.length-1))<1e-8)
      dead.add(death.id)
    }
    let sum=0
    for(const a of rows){
      assert.ok(a.legs.length)
      const dies=a.id===death?.id
      assert.ok(dies||!dead.has(a.id))
      money[a.id]+=a.pnl+(dies?0:share)
      assert.ok(Math.abs(money[a.id]-a.equity)<1e-8)
      if(!dies)sum+=a.equity
      else assert.equal(a.equity,death.estate)
    }
    assert.ok(Math.abs(total-sum)<1e-8)
    assert.ok(Math.abs(total-(1000*n+gross-cost-finance))<1e-7)
  })
  assert.equal(dead.size,n-1)
  assert.ok(maxDrift<1e-7)
})
test('both directions cross spread, pay impact and fee, financing and margin apply',()=>{
  const m={cls:'crypto',half:1}
  for(const side of [-1,1]){
    const f=fill(m,100,side,100)
    assert.equal(f.spread,.01)
    assert.equal(f.slip,.02)
    assert.equal(f.fee,f.price*4/1e4)
    assert.ok((f.price-100)*side>0)
    assert.ok(fill(m,100,side*4,100).slip>4*f.slip)
    const l=execute(m,{o:100,h:130,l:70,c:100},10000,1000,2,side)
    assert.ok(l.call&&l.finance>0&&l.gross<0&&l.cost>0)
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
test('full roster has unique names and configurations and deploys capital',()=>{
  const profiles=population('atlas-26',markets,1000)
  assert.equal(new Set(profiles.map(a=>a.name)).size,1000)
  assert.equal(new Set(profiles.map(a=>[a.type,a.period,a.leverage,...a.symbols.toSorted()].join())).size,1000)
  assert.ok(new Set(profiles.map(a=>a.type)).size>=12)
  assert.throws(()=>run({markets,n:2,policy:()=>[]}),/Exposure/)
})
