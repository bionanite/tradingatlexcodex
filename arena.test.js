import test from 'node:test'
import assert from 'node:assert/strict'
import {spawn,spawnSync} from 'node:child_process'
import {once} from 'node:events'
import {arenas} from './public/arenas.js'
import {load,run,windows,start} from './engine.js'
import {decide,population} from './strategies.js'
import {nextRow,decode} from './codec.js'
import {build} from './book.js'

test('every arena has 1000 real windows, unique profiles and isolated histories and orders',()=>{
  assert.equal(arenas.size,37)
  for(const [arena,{symbols}] of arenas){
    const markets=load(arena)
    const expected=symbols.toSorted()
    assert.deepEqual(markets.map(m=>m.sym),expected)
    const frames=windows(markets,1000)
    let end=start
    for(const w of frames){
      assert.ok(w.time>=end&&w.end<=Date.UTC(2027,0,1)/1000)
      assert.ok(w.bars.every(b=>b.t>=w.time&&b.t+3600<=w.end))
      end=w.end
    }
    const profiles=population('atlas-26',markets,1000)
    assert.equal(new Set(profiles.map(p=>p.name)).size,1000)
    assert.equal(new Set(profiles.map(p=>[p.type,p.period,p.leverage,p.cadence,p.band,...p.symbols.toSorted()].join())).size,1000)
    assert.ok(profiles.every(p=>p.symbols.length&&p.symbols.every(s=>symbols.includes(s))))
    assert.equal(new Set(profiles.map(p=>p.type)).size,symbols.length===1?7:13)
    run({arena,markets,n:15,policy(p,view){
      assert.deepEqual(Object.keys(view.history),expected)
      assert.deepEqual(Object.keys(view.open),expected)
      const orders=decide(p,view)
      assert.ok(orders.every(([sym])=>symbols.includes(sym)))
      return orders
    }})
  }
  assert.throws(()=>run({arena:'BTC',n:2,policy:()=>[['ETH',1]]}),/outside arena/)
})

for(const arena of ['all','BTC','TSLA','commodities']){
  test(arena+' complete deterministic ledger and binary trade history',()=>{
    const a=build(arena),b=build(arena)
    assert.deepEqual(a.manifest,b.manifest)
    assert.ok(a.book.equals(b.book))
    const {agents,rounds,champion,maxDrift,symbols,offsets}=a.manifest
    assert.equal(agents.length,1000)
    assert.equal(rounds.length,1000)
    assert.equal(rounds[0].death,null)
    assert.ok(maxDrift<1e-6)
    const alive=new Set(agents.keys())
    let fills=0
    for(const [r,d] of rounds.entries()){
      let sum=0,count=0
      for(let p=offsets[r];p<offsets[r+1];p=nextRow(a.book,p)){
        const {id,equity,positions,trades}=decode(a.book,p)
        assert.ok(alive.has(id))
        count++
        if(id===d.death?.id){
          assert.equal(equity,d.death.estate)
          assert.equal(positions.length,0)
        }else sum+=equity
        for(const [i] of positions)assert.ok(agents[id].symbols.includes(symbols[i].sym))
        for(const t of trades){
          assert.ok(agents[id].symbols.includes(symbols[t.i].sym))
          assert.ok(t.cost>0&&t.slip>0&&t.qty!==0)
          fills++
        }
      }
      assert.equal(fills,d.fills)
      assert.equal(count,alive.size)
      if(r){
        assert.ok(alive.delete(d.death.id))
        assert.equal(d.share,d.death.estate/alive.size)
      }
      assert.ok(Math.abs(sum-1e6-d.gross+d.cost+d.finance-d.badDebt)<1e-6)
    }
    assert.deepEqual([...alive],[champion])
  })
}

test('invalid and duplicate arenas fail in the CLI and HTTP service',async t=>{
  const invalid=['','btc','BTC ','../BTC','BTC/../../','unknown','constructor','__proto__','all,BTC']
  for(const cli of ['tournament.js','report-cli.js'])for(const id of invalid){
    const result=spawnSync(process.execPath,[cli,'--arena',id],{encoding:'utf8'})
    assert.equal(result.status,1)
    assert.match(result.stderr,/Invalid arena/)
  }
  assert.equal(spawnSync(process.execPath,['tournament.js','--arena','BTC','--arena','ETH']).status,1)
  const child=spawn(process.execPath,['server.js'],{env:{...process.env,PORT:'0'}})
  t.after(async()=>{if(child.exitCode===null){child.kill();await once(child,'exit')}})
  const [out]=await once(child.stdout,'data')
  const base=out.toString().trim().split(' ').at(-1)
  for(const id of invalid){
    for(const route of ['/','/report','/replay','/round/1','/agent/1/2']){
      assert.equal((await fetch(base+route+'?arena='+encodeURIComponent(id))).status,400)
    }
  }
  assert.equal((await fetch(base+'/replay?arena=BTC&arena=ETH')).status,400)
  assert.equal((await fetch(base+'/report?arena=BTC&arena=ETH')).status,400)
  assert.equal(spawnSync(process.execPath,['report-cli.js','--arena','BTC','--arena','ETH']).status,1)
})

test('exact idle ties resolve by cumulative trading profit then numeric ID',()=>{
  const {rounds}=run({arena:'BTC',n:10,policy:()=>[]})
  assert.deepEqual(rounds.slice(1).map(r=>r.death.id),[0,1,2,3,4,5,6,7,8])
  assert.ok(rounds.slice(1).every(r=>r.death.reason==='idle'))
})

test('default whole market matches the predeclared carry-strategy run',()=>{
  const {agents,champion,rounds}=run()
  assert.equal(agents[champion].name,'Royal Crest')
  assert.ok(Math.abs(rounds.at(-1).total-897294.43776309)<1e-6)
})
