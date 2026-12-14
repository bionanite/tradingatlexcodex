// Run against the local server. Exercise client data flow without a browser or DOM library.
import assert from 'node:assert/strict'
import {fingerprint} from './freeze.js'
import {arenas,arenaFor} from './public/arenas.js'
import {readFileSync} from 'node:fs'
const base='http://127.0.0.1:'+(process.env.PORT||3000)
const {id,name,symbols}=arenaFor(process.argv[2]??'all')
const query='?arena='+id
const http=globalThis.fetch
globalThis.fetch=async path=>{
  const res=await http(base+path)
  assert.equal(res.status,200,path)
  return res
}
const html=await (await fetch('/')).text()
assert.match(html,/Trading Atlas/)
for(const asset of ['/style.css','/app.js','/start.js','/arenas.js','/money.js']){
  assert.equal(await (await fetch(asset)).text(),readFileSync('public'+asset,'utf8'))
}
assert.match(html,/<form id="picker" method="get" action="\/"/)
assert.equal(await (await fetch('/'+query)).text(),html)
const response=await fetch('/replay'+query)
const book=await response.json()
assert.equal(book.arena,id)
assert.deepEqual(book.symbols.map(m=>m.sym),symbols.toSorted())
const repeat=await fetch('/replay'+query)
assert.equal(repeat.headers.get('x-atlas-cache'),'hit')
assert.equal((await repeat.json()).champion,book.champion)
console.log(id,book.agents[book.champion].name,book.rounds.at(-1).total,book.maxDrift,response.headers.get('x-atlas-cache'))
assert.equal(book.agents.length,1000)
assert.deepEqual(book.strategyFreeze.fingerprints,book.agents.map(fingerprint))
const analysis=fetch('/report'+query).then(res=>res.json())
const adaptive=book.agents.findIndex(a=>a.type==='Adaptive')
assert.ok(adaptive>=0)
for(const round of [1,1000]){
  const detail=await (await fetch('/agent/'+adaptive+'/'+round+query)).json()
  assert.deepEqual(detail.profile,book.agents[adaptive])
  assert.equal(detail.fingerprint,fingerprint(detail.profile))
  assert.ok(detail.profile.description.includes(detail.profile.mode))
}
console.log('Adaptive detail verified',adaptive,book.agents[adaptive].mode)
assert.equal(book.rounds.length,1000)
const alive=new Set(book.agents.map((a,i)=>i))
const accounts=book.agents.map(()=>({cash:1000,units:new Map(),fees:0,net:0,gross:0}))
let fills=0,inspected=false
for(const [i,d] of book.rounds.entries()){
  const rows=await (await fetch('/round/'+(i+1)+query)).json()
  assert.equal(rows.length,alive.size)
  assert.equal(new Set(rows.map(x=>x.id)).size,alive.size)
  for(const a of rows){
    assert.ok(alive.has(a.id))
    const state=accounts[a.id]
    for(const t of a.trades){
      const market=book.symbols[t.i]
      assert.ok(book.agents[a.id].symbols.includes(market.sym))
      assert.ok(t.qty!==0&&t.price>0&&t.slip>0&&t.cost>t.slip)
      assert.ok(['target','margin','death'].includes(t.reason))
      const fee=Math.abs(t.qty)*t.price*(market.cls==='crypto'?4:.5)/10000
      state.cash-=t.qty*t.price+fee
      state.fees+=t.cost
      state.units.set(t.i,(state.units.get(t.i)??0)+t.qty)
      fills++
    }
    assert.ok(Math.abs(state.fees-a.cost)<1e-7)
    let net=state.cash-1000-a.finance
    const holdings=new Map(a.positions)
    for(const [j,q] of state.units){
      assert.ok(Math.abs((holdings.get(j)??0)-q)*d.prices[j]<1e-6)
      net+=q*d.prices[j]
    }
    state.net=net
    state.gross=net+a.cost+a.finance
    const inherited=d.death?.id===a.id?0:d.share
    state.gifts=(state.gifts??0)+inherited
    assert.ok(Math.abs(1000+net+state.gifts+a.badDebt-a.equity)<1e-6)
    if(!inspected&&a.positions.length&&a.trades.length===0){
      const detail=await (await fetch('/agent/'+a.id+'/'+(i+1)+query)).json()
      assert.deepEqual(detail.last.positions,a.positions)
      assert.ok(detail.recent.length)
      console.log('Carried position verified',a.id,i+1,a.positions)
      inspected=true
    }
  }
  assert.equal(d.fills,fills)
  if(i){
    assert.ok(alive.delete(d.death.id))
    assert.ok(['bankrupt','idle','worst performer'].includes(d.death.reason))
    const loser=rows.find(a=>a.id===d.death.id)
    assert.equal(loser.positions.length,0)
    assert.equal(loser.equity,d.death.estate)
    assert.ok(Math.abs(loser.trailing-d.death.trailing)<1e-5)
  }
  const sum=rows.reduce((s,a)=>s+(alive.has(a.id)?a.equity:0),0)
  assert.ok(Math.abs(sum-d.total)<1e-7)
  assert.ok(Math.abs(sum-1e6-d.gross+d.cost+d.finance-d.badDebt)<1e-6)
}
assert.ok(inspected)
assert.deepEqual([...alive],[book.champion])
const last=book.rounds.at(-1)
for(const [key,value] of [['gross',last.gross],['net',last.gross-last.cost-last.finance]]){
  assert.ok(Math.abs(accounts.reduce((s,a)=>s+a[key],0)-value)<1e-5)
  assert.equal(accounts.filter(a=>a[key]>1e-7).length,book.positive[key])
}
console.log('HTTP verified all 1,000 rounds and',fills,'fills')

class Element {
  value=''
  dataset={}
  style={setProperty(){}}
  classList={toggle(){},add(){},remove(){}}
  children=[]
  append(child){this.children.push(child)}
  showModal(){this.open=true}
  close(){this.open=false}
}
const elements=Object.fromEntries([...html.matchAll(/\bid="(\w+)"/g)].map(m=>[m[1],new Element()]))
const tabs=[0,1,2].map(tab=>({dataset:{tab},classList:new Element().classList}))
const {grid,seek,feed,content,modal}=elements
seek.value=1
globalThis.document={
  documentElement:new Element(),
  getElementById:id=>elements[id]??=new Element(),
  createElement:()=>new Element(),
  querySelectorAll:s=>s==='[data-tab]'?tabs:[],
  querySelector:()=>tabs[0],
  addEventListener(type,fn){this[type]=fn}
}
globalThis.localStorage={setItem(k,v){this[k]=v}}
globalThis.location={search:'',hash:''}
let route
globalThis.addEventListener=(event,fn)=>{if(event==='hashchange')route=fn}
elements.picker.elements={arena:{value:'all'}}
await import('./public/app.js?picker')
assert.equal(elements.chosen.textContent,'Whole market')
const options=elements.whole.innerHTML+elements.classes.innerHTML+elements.instruments.innerHTML
assert.deepEqual([...options.matchAll(/name="arena" value="(\w+)"/g)].map(m=>m[1]).sort(),[...arenas.keys()].sort())
elements.picker.elements.arena.value=id
elements.picker.onchange()
assert.equal(elements.chosen.textContent,name)
location.search=query
await import('./public/app.js?game')
assert.equal(elements.game.hidden,false)
assert.equal(elements.loading.hidden,true)
assert.equal(elements.arenaName.textContent,name)
assert.match(elements.event.innerHTML,/No elimination/)
seek.value=186
seek.oninput()
for(let n=0;n<100&&elements.number.textContent!=='186';n++)await new Promise(resolve=>setTimeout(resolve,10))
assert.equal(grid.children.length,1000)
assert.equal(grid.children.filter(b=>b.className.includes('fatal')).length,1)
assert.match(feed.innerHTML,/Slippage/)
assert.match(elements.event.innerHTML,/24-round return/)
assert.match(elements.pool.innerHTML,/Bad debt written off/)
tabs[1].onclick()
assert.match(feed.innerHTML,/Estate/)
tabs[2].onclick()
for(const sym of symbols)assert.ok(feed.innerHTML.includes('>'+sym+'<'))
const inspect=async id=>document.click({target:{closest:()=>grid.children[id]}})
await inspect(adaptive)
assert.match(content.innerHTML,/Strategy locked at start/)
assert.match(content.innerHTML,/Open positions/)
assert.match(content.innerHTML,/Review every/)
for(const part of [book.agents[adaptive].mode,book.strategyFreeze.fingerprints[adaptive].slice(0,12)]){
  assert.ok(content.innerHTML.includes(part))
}
modal.close()
await inspect(book.rounds[1].death.id)
assert.match(content.innerHTML,/Out · Round 2/)
modal.close()
await inspect(book.champion)
assert.match(content.innerHTML,/Alive · Rank/)
modal.close()
elements.theme.onclick()
assert.equal(localStorage.theme,'light')
for(const r of [1,1000]){
  seek.value=r
  seek.oninput()
  for(let n=0;n<100&&elements.number.textContent!==r.toLocaleString('en-US');n++){
    await new Promise(resolve=>setTimeout(resolve,10))
  }
  assert.match(elements.event.innerHTML,r===1?/No elimination/:/Tournament champion/)
}
assert.ok(elements.event.innerHTML.includes(book.agents[book.champion].name))
const report=await analysis
assert.equal(report.board.length,1000)
assert.equal(report.pool.total,last.total)
assert.equal(report.champion,book.champion)
for(const row of report.board)assert.ok(Math.abs(accounts[row.id].net-row.net)<1e-6)
const cached=await fetch('/report'+query)
assert.equal(cached.headers.get('x-atlas-cache'),'hit')
assert.deepEqual(await cached.json(),report)
location.hash='#money'
route()
for(let n=0;n<300&&!elements.dots?.innerHTML;n++)await new Promise(resolve=>setTimeout(resolve,10))
assert.ok(elements.money.innerHTML.includes(report.verdict))
assert.equal(elements.dots.innerHTML.match(/<circle /g).length,1000)
assert.equal(elements.traders.innerHTML.match(/<tr /g).length,1000)
elements.traderSearch.value=book.agents[report.board[0].id].name
elements.traderSearch.oninput()
assert.equal(elements.traders.innerHTML.match(/<tr /g).length,1)
await inspect(report.board[0].id)
assert.match(elements.agentResults.innerHTML,/Final trading rank #1 /)
assert.match(elements.agentResults.innerHTML,/Standalone · Jul/)
modal.close()
location.hash='#replay'
route()
assert.equal(elements.playback.hidden,false)
console.log('HTTP report verified',report.verdict,'with',report.groups[0].test.median,'top median')
console.log('Client logic verified with simulated DOM')
