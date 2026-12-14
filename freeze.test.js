import test from 'node:test'
import assert from 'node:assert/strict'
import {load,run,start} from './engine.js'
import {decide} from './strategies.js'
import {fingerprint,verifyStrategies} from './freeze.js'

// Independently reconstruct the startup classification from chronological closes.
function expectedMode(a,history){
  const ratios=a.symbols.map(sym=>{
    const closes=history[sym].slice(-a.period-1).map(b=>{
      assert.ok(b.t+3600<=start)
      return b.c
    })
    const distance=closes.slice(1).reduce((sum,c,i)=>sum+Math.abs(c-closes[i]),0)
    return distance===0?0:Math.abs(closes.at(-1)-closes[0])/distance
  })
  return ratios.reduce((s,v)=>s+v,0)/ratios.length>0.32?'trend-following':'mean-reversion'
}

for(const arena of ['all','BTC']){
  test(arena+' - every live decision preserves the first fingerprint and Adaptive rule',()=>{
    const seen=new Map(),modes=new Set()
    const game=run({arena,policy(a,frame){
      const hash=fingerprint(a)
      if(!seen.has(a.name)){
        assert.ok(Object.isFrozen(a)&&Object.isFrozen(a.symbols))
        seen.set(a.name,{first:hash,visits:0})
        if(a.type==='Adaptive'){
          assert.equal(a.mode,expectedMode(a,frame.history))
          assert.ok(a.description.includes(a.mode))
          modes.add(a.mode)
        }
      }
      const record=seen.get(a.name)
      assert.equal(hash,record.first)
      record.last=hash
      record.visits++
      const orders=decide(a,frame)
      if(a.type==='Adaptive'){
        // Check which rule actually drives both the market ranking and the side.
        const type=a.mode==='trend-following'?'Momentum':'Reversion'
        assert.deepEqual(orders,decide({...a,type},frame))
      }
      return orders
    }})
    assert.equal(seen.size,1000)
    assert.equal(modes.size,2)
    const exits=new Map(game.rounds.flatMap((r,i)=>r.death?[[r.death.id,i+1]]:[]))
    assert.equal(exits.size,999)
    game.agents.forEach((a,id)=>{
      const {first,last,visits}=seen.get(a.name)
      assert.equal(visits,exits.get(id)??1000)
      assert.equal(first,last)
      assert.equal(first,game.strategyFreeze.fingerprints[id])
      assert.equal(last,fingerprint(a))
    })
  })
}

test('Adaptive choices for the entire field ignore all 2026 OHLCV, including the first fill',()=>{
  const markets=load()
  function firstModes(data){
    const modes=new Map(),done=Error('first frame complete')
    assert.throws(()=>run({markets:data,policy(a,frame){
      if(a.type==='Adaptive')modes.set(a.name,a.mode)
      return decide(a,frame)
    },onRound(){throw done}}),err=>err===done)
    return modes
  }
  const original=firstModes(markets)
  assert.equal(original.size,75)
  const altered=markets.map(m=>({...m,bars:m.bars.map((b,i)=>{
    if(b.t+3600<=start)return b
    const o=100+i
    return {t:b.t,o,h:o+2,l:o-2,c:o+1,v:1e8}
  })}))
  assert.deepEqual(firstModes(altered),original)
})

test('attempting to mutate a locked profile stops the run before settlement',()=>{
  const markets=load('BTC')
  for(const mutate of [
    a=>{a.type='Session'},a=>{a.symbols=['ETH']},a=>{a.symbols[0]='ETH'},
    a=>a.symbols.push('ETH'),a=>{a.period++},a=>{a.leverage=2},
    a=>{a.mode='changed'},a=>{a.threshold=1},a=>{delete a.mode},
    a=>Reflect.set(a,'type','Session'),a=>Reflect.set(a.symbols,0,'ETH')
  ]){
    let attempted=false,settled=false
    assert.throws(()=>run({arena:'BTC',markets,policy(a,frame){
      if(a.type==='Adaptive'){
        attempted=true
        mutate(a)
      }
      return decide(a,frame)
    },onRound(){settled=true}}),TypeError)
    assert.ok(attempted)
    assert.equal(settled,false)
  }
})

test('the closing audit rejects a changed mode even with unchanged family and parameters',()=>{
  const a={type:'Adaptive',symbols:['BTC'],period:12,leverage:1,mode:'trend-following'}
  const changed={...a,mode:'mean-reversion'}
  assert.notEqual(fingerprint(changed),fingerprint(a))
  assert.throws(()=>verifyStrategies([changed],[fingerprint(a)]),/Strategy changed/)
})

test('Session ignores unrelated hours even with a strong downtrend',()=>{
  const bars=Array.from({length:9},(_,i)=>({t:i*3600,o:101-i,c:100-i,h:102-i,l:99-i,v:10}))
  const frame={history:{BTC:bars},open:{BTC:12*3600}}
  const a={type:'Session',period:8,symbols:['BTC']}
  assert.deepEqual(decide({...a,type:'Trend'},frame),[['BTC',-1]])
  assert.deepEqual(decide(a,frame),[['BTC',1]]) // zero signal uses the fixed long tie-break
  frame.open.BTC=25*3600
  assert.deepEqual(decide(a,frame),[['BTC',-1]])
})
