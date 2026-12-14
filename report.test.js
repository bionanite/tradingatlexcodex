import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {build} from './book.js'
import {load,start,fill} from './engine.js'
import {decode,nextRow} from './codec.js'
import {population} from './strategies.js'
import {lockStrategies} from './freeze.js'
import {standalone,split,basketReturn} from './evaluation.js'
import {report,verdict,summarize,spearman,ranks} from './report.js'
import {scatter} from './public/money.js'

// Captured directly from Part 1 before adding the reporting code.
const baseline={
  all:['758bd99fd2fe8349cd84d2243cba5692fcaf01a934b97e2f50e910d8fbc6b5f6','9ea772ca1b1b994b68514fd6938223ba25036e8ce29de232b1f61f6e3779a4e5'],
  BTC:['3f634c42bcdef30882e0ab2ea1a88006d3410e039a046f3287ad74c74c6714fe','dcf59e5007b26b3d8d447abf5b67eaf9afe90b046cbeefc165290722682e3333']
}
const hashes=({manifest,book})=>[JSON.stringify(manifest),book].map(bytes=>createHash('sha256').update(bytes).digest('hex'))
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-6,a+' != '+b)
for(const arena of ['all','BTC']){
  test(arena+' Part 1 bytes unchanged before, during and after reporting, independent trading ledger',()=>{
    const original=build(arena)
    assert.deepEqual(hashes(original),baseline[arena])
    const {manifest,book}=original
    const r=report(manifest,book)
    assert.deepEqual(hashes(original),baseline[arena])
    const again=build(arena)
    assert.equal(JSON.stringify(again.manifest),JSON.stringify(manifest))
    assert.ok(again.book.equals(book))
    const state=manifest.agents.map(()=>({cash:1000,capital:1000,growth:1,gifts:0}))
    for(const [i,d] of manifest.rounds.entries()){
      for(let p=manifest.offsets[i];p<manifest.offsets[i+1];p=nextRow(book,p)){
        const row=decode(book,p),a=state[row.id]
        for(const t of row.trades){
          const fee=Math.abs(t.qty)*t.price*(manifest.symbols[t.i].cls==='crypto'?4:.5)/10000
          a.cash-=t.qty*t.price+fee
        }
        const marked=a.cash+row.positions.reduce((s,[j,q])=>s+q*d.prices[j],0)-row.finance
        a.net=marked-1000
        a.growth*=(marked+a.gifts)/a.capital
        if(d.death?.id!==row.id)a.gifts+=d.share
        a.capital=row.equity
      }
    }
    assert.equal(r.board.length,1000)
    r.board.forEach((a,i)=>{
      const s=state[a.id]
      assert.equal(a.rank,i+1)
      if(i)assert.ok(a.net<=r.board[i-1].net)
      near(a.net,s.net)
      near(a.net+a.inherited,s.capital-1000)
      near(a.gross-a.cost-a.finance,a.net)
      near(a.return,s.growth-1)
    })
    near(r.board.reduce((s,a)=>s+a.net,0),r.pool.total-r.pool.start)
    assert.equal(r.board.filter(a=>a.net>0).length,r.pool.positive.net)
    assert.equal(r.board.filter(a=>a.gross>0).length,r.pool.positive.gross)
    const svg=scatter(r.board,manifest.agents,312)
    assert.equal(svg.match(/<circle /g).length,1000)
    assert.equal(svg.match(/class="highlight"/g).length,100)
    assert.equal(svg.match(/class="zero"/g).length,2)
    assert.doesNotMatch(svg,/NaN|Infinity/)
  })
}

function profiles(markets,n){
  const history=Object.fromEntries(markets.map(m=>[m.sym,m.bars.filter(b=>b.t+3600<=start)]))
  return lockStrategies(population('atlas-26',markets,n),history).agents
}

test('all July and later OHLCV can change without changing any selection rank or earlier marks',()=>{
  const markets=load('TSLA'),agents=profiles(markets,1000)
  const changed=markets.map(m=>({...m,bars:m.bars.map(b=>b.t<split?b:
    {...b,o:200,h:220,l:180,c:201,v:1234567})}))
  function evaluate(data){
    const hash=createHash('sha256')
    const {results}=standalone(agents,data,{onRound(rows,end){
      if(end<=split)hash.update(Buffer.from(Float64Array.from(rows,a=>a.equity).buffer))
    }})
    return {results,hash:hash.digest('hex'),rank:summarize(results).selectionRank}
  }
  const a=evaluate(markets),b=evaluate(changed)
  assert.equal(a.hash,b.hash)
  assert.deepEqual(a.results.map(x=>x.mid),b.results.map(x=>x.mid))
  assert.deepEqual(a.rank,b.rank)
  assert.notDeepEqual(a.results.map(x=>x.test),b.results.map(x=>x.test))
})

test('standalone accounts are independent, deterministic and free of transfers and eliminations',()=>{
  const markets=load('all'),agents=profiles(markets,8)
  const id=3
  function trace(roster,index){
    const curve=[]
    const result=standalone(roster,markets,{onRound(rows,end){
      assert.equal(rows.length,roster.length)
      for(const a of rows){
        near(a.equity,1000+a.gross-a.finance-a.cost+a.badDebt)
        assert.ok(!a.trades.some(t=>t.reason==='death'))
      }
      curve.push([end,rows[index].equity])
    }})
    assert.equal(result.end,Math.max(...markets.map(m=>m.bars.at(-1).t+3600)))
    return curve
  }
  const together=trace(agents,id)
  assert.deepEqual(together,trace([agents[id]],0))
  assert.deepEqual(together,trace(agents,id))
})

test('split keeps positions, includes elapsed interest and marks before the first July gap',()=>{
  const markets=load('TSLA')
  const warm=markets[0].bars.filter(b=>b.t<start).map((b,i)=>({...b,c:100+i}))
  const bar=(t,o)=>({t,o,h:o,l:o,c:o,v:1e7})
  markets[0].bars=[...warm,bar(split-6*3600,100),bar(split+12*3600,130)]
  const profile={type:'Momentum',symbols:['TSLA'],lookbacks:{TSLA:21},cadence:10,band:.05,leverage:1.5}
  const entry=fill(markets[0],100,15,warm.at(-1).v)
  const owed=500+entry.cost
  const afterHour=owed*(1+.08/8760)
  const [a]=standalone([profile],markets).results
  near(a.mid,1500-afterHour*(1+5*.08/8760))
  near(a.final,1950-afterHour*(1+17*.08/8760)*(1+.08/8760))
  near(a.test,a.final/a.mid-1)
  // The same opening trade, now short into a gap beyond collateral.
  markets[0].bars.at(-1).o=300
  const bankrupt=standalone([{...profile,type:'Reversion'}],markets).results[0]
  assert.equal(bankrupt.final,0)
  assert.equal(bankrupt.test,-1)
})

test('benchmark spends equal cash budgets inclusive of costs on a flat price path',()=>{
  const markets=load('commodities')
  for(const m of markets)for(const b of m.bars)Object.assign(b,{o:100,c:100})
  const result=basketReturn(markets)
  assert.ok(result<0&&result>-.001)
})
test('Spearman uses midranks for ties and no evidence when undefined',()=>{
  assert.deepEqual(ranks([9,1,1,5]),[4,1.5,1.5,3])
  near(spearman([1,1,2,3],[3,3,2,1]),-1)
  assert.equal(spearman([1,1],[2,3]),null)
})
test('verdict gates are strict for both medians and inclusive for correlation',()=>{
  for(const [top,field,rho,expected] of [
    [0,-.2,.3,[false,true,true]],[.1,.1,.2,[true,false,true]],
    [.2,.1,.09999,[true,true,false]],[.2,.1,.1,[true,true,true]]
  ]){
    const result=verdict(top,field,rho)
    assert.deepEqual(result.checks.map(c=>c.pass),expected)
    assert.equal(result.verdict,expected.every(Boolean)?'Held up':'Did not hold up')
  }
})
