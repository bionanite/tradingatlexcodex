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
for(const asset of ['/style.css','/app.js','/start.js','/arenas.js']){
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
let fills=0
for(const [i,d] of book.rounds.entries()){
  const rows=await (await fetch('/round/'+(i+1)+query)).json()
  assert.equal(rows.length,alive.size)
  assert.equal(new Set(rows.map(x=>x.id)).size,alive.size)
  assert.ok(rows.every(a=>alive.has(a.id)&&a.legs.length>0))
  for(const a of rows)for(const [asset,call,qty,entry,exit,inSlip,outSlip] of a.legs){
    assert.ok(book.symbols[asset]&&[0,1].includes(call)&&Number.isFinite(qty)&&qty!==0)
    assert.ok(entry>0&&exit>0&&inSlip>0&&outSlip>0)
    fills+=2
  }
  assert.equal(d.fills,fills)
  if(i){
    assert.ok(alive.delete(d.death.id))
    assert.ok(Math.abs(d.death.pnl-Math.min(...rows.map(a=>a.pnl)))<1e-7)
  }
  const sum=rows.reduce((s,a)=>s+(alive.has(a.id)?a.equity:0),0)
  assert.ok(Math.abs(sum-d.total)<1e-7)
  assert.ok(Math.abs(sum-1e6-d.gross+d.cost+d.finance)<1e-6)
}
assert.deepEqual([...alive],[book.champion])
console.log('HTTP verified all 1,000 rounds and',fills,'fills')

class Element {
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
globalThis.location={search:''}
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
tabs[1].onclick()
assert.match(feed.innerHTML,/Estate/)
tabs[2].onclick()
for(const sym of symbols)assert.ok(feed.innerHTML.includes('>'+sym+'<'))
const inspect=async id=>document.click({target:{closest:()=>grid.children[id]}})
await inspect(adaptive)
assert.match(content.innerHTML,/Strategy locked at start/)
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
console.log('Client logic verified with simulated DOM')
