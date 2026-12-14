import {renderReport,agentMetrics} from './money.js'
import {launch} from './start.js'
const $=id=>document.getElementById(id)
const paths={
  lock:'M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0v3M12 14v3',
  info:'M12 11v5m0-9v.1 M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0',
  sun:'M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5',
  moon:'M20 15A9 9 0 0 1 9 4a9 9 0 1 0 11 11Z',
  reset:'M5 5v14M19 5 9 12l10 7Z',end:'M19 5v14M5 5l10 7-10 7Z',prev:'M15 6l-6 6 6 6',next:'M9 6l6 6-6 6',
  play:'M7 4v16l13-8Z',pause:'M6 5h4v14H6zM14 5h4v14h-4z',close:'M6 6l12 12M6 18 18 6',
  arrow:'M4 12h16m-6-6 6 6-6 6',pulse:'M2 12h5l3-8 4 16 3-8h5',
  field:'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
  cup:'M7 3h10v7a5 5 0 0 1-10 0zM7 5H3q0 7 5 7m9-7h4q0 7-5 7M12 15v5m-4 1h8',
  calendar:'M4 5h16v16H4zM4 10h16M8 3v4m8-4v4'
}
const icon=(key,size=18)=>`<svg width="${size}" height="${size}" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.8" fill="${['play','pause'].includes(key)?'currentColor':'none'}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${paths[key]}"/></svg>`
for(const el of document.querySelectorAll('[data-icon]'))el.innerHTML=icon(el.dataset.icon)
function theme(light){
  document.documentElement.classList.toggle('light',light)
  $('theme').innerHTML=icon(light?'moon':'sun')
  localStorage.setItem('theme',light?'light':'dark')
}
theme(localStorage.theme==='light')
$('theme').onclick=()=>theme(localStorage.theme!=='light')
const modal=$('modal')
$('close').onclick=()=>modal.close()
$('help').onclick=()=>{
  $('content').innerHTML=$('rules').innerHTML
  modal.showModal()
}
await launch(async arena=>{
const load=async path=>{
  const res=await fetch(path+'?arena='+encodeURIComponent(arena))
  if(!res.ok)throw Error('Replay unavailable')
  return res.json()
}
const {rounds,agents,symbols}=await load('/replay')
let reportPromise,rendered=false
function getReport(){
  reportPromise??=load('/report').catch(error=>{reportPromise=null;throw error})
  return reportPromise
}
function route(){
  const analysis=location.hash==='#money'
  $('money').hidden=!analysis
  $('playback').hidden=analysis
  $('moneyLink').ariaCurrent=analysis?'page':'false'
  $('replayLink').ariaCurrent=analysis?'false':'page'
  if(!analysis)return
  pause()
  if(rendered)return
  $('money').innerHTML='<div class="reportLoading" role="status"><div class="spinner"></div><h2>Testing 1,000 strategies</h2><p>Replaying January through December with no eliminations. You can return to the replay while this runs.</p></div>'
  getReport().then(report=>{
    if(!rendered){renderReport(report,agents);rendered=true}
  }).catch(()=>{
    $('money').innerHTML='<div class="reportLoading" role="alert">Report unavailable. <button id="retryReport">Retry</button></div>'
    $('retryReport').onclick=route
  })
}
const N=rounds.length, deaths=[],inherited=[0]
rounds.forEach(({death,share},i)=>{
  if(death)deaths[death.id]=i+1
  inherited.push(inherited.at(-1)+share)
})
const date=(t,year=true)=>new Date(t*1000).toLocaleDateString('en-GB',{day:'2-digit',month:'short',year:year?'numeric':undefined,timeZone:'UTC'})
const clock=t=>new Date(t*1000).toISOString().slice(11,16)
document.querySelectorAll('.ticks span').forEach((el,i)=>el.textContent=date(rounds[Math.round((N-1)*i/5)].time,false))
const fmt=new Intl.NumberFormat('en-US',{minimumFractionDigits:2,maximumFractionDigits:2})
const money=x=>(x<0?'−':'')+'$'+fmt.format(Math.abs(x))
const price=x=>x<10?x.toFixed(6):x<1000?x.toFixed(4):fmt.format(x)
const pct=x=>(100*x).toFixed(2)+'%'
const cause=d=>({idle:'Idle',bankrupt:'Bankrupt','worst performer':'Worst performer'})[d.reason]
const action=reason=>({target:'Rebalance',margin:'Margin call',death:'Liquidation'})[reason]
const side=q=>`<b class="${q>0?'up':'down'}">${q>0?'Buy':'Sell'}</b>`
const signed=x=>`<span class="${x<0?'down':'up'}">${x>0?'+':''}${money(x)}</span>`
const stat=(k,v)=>`<div class="stat"><span>${k}</span><b>${v}</b></div>`
const agentButton=id=>`<button data-id="${id}">${agents[id].name}</button>`
const palette=['var(--red)','color-mix(in srgb,var(--red) 58%,var(--loss1))','var(--loss1)','var(--gain1)','color-mix(in srgb,var(--green) 58%,var(--gain1))','var(--green)']
$('scale').innerHTML=palette.map(c=>`<b style="background:${c}"></b>`).join('')
const cells=agents.map(({name},id)=>{
  const b=document.createElement('button')
  b.className='cell';b.dataset.id=id;b.ariaLabel=name
  b.tabIndex=id===0?0:-1
  $('grid').append(b)
  return b
})
let round=0,rows=[],ranked=[],playing=false,timer,tab=0,request=0
const seek=$('seek')
function tooltip(e){
  const id=e.target.dataset.id
  if(id==null||!round)return
  const row=rows.find(x=>x.id===+id)
  $('tip').innerHTML='<b>'+agents[id].name+'</b> · '+agents[id].type+'<br>'+(deaths[id]<=round?'Out in round '+deaths[id]:money(row.equity)+' · '+money(row.pnl)+' this round')
  $('tip').style.left=Math.max(4,Math.min(e.clientX+12,innerWidth-246))+'px'
  $('tip').style.top=(e.clientY-76)+'px'
  $('tip').hidden=false
}
$('grid').onpointermove=tooltip
$('grid').onpointerout=()=>$('tip').hidden=true
$('grid').onkeydown=e=>{
  const cols=getComputedStyle($('grid')).gridTemplateColumns.split(' ').length
  const step={ArrowLeft:-1,ArrowRight:1,ArrowUp:-cols,ArrowDown:cols}[e.key]
  if(!step)return
  e.preventDefault()
  const next=cells[+e.target.dataset.id+step]
  if(next){e.target.tabIndex=-1;next.tabIndex=0;next.focus()}
}
function chart(values){
  const lo=Math.min(...values),hi=Math.max(...values)
  const pts=values.map((x,i)=>`${i*400/(values.length-1)},${86-82*(x-lo)/(hi-lo||1)}`).join(' ')
  return `<svg class="chart accent" viewBox="0 0 400 92" preserveAspectRatio="none" role="img" aria-label="From ${money(values[0])} to ${money(values.at(-1))}"><path d="M0 92L${pts}L400 92Z" fill="currentColor" fill-opacity=".1"/><polyline points="${pts}" fill="none" stroke="currentColor" stroke-width="2" vector-effect="non-scaling-stroke"/></svg>`
}
function lead({id,equity},i){
  const name=agents[id].name
  return `<button class="lead" data-id="${id}"><span class="rank">${i+1}</span><span class="avatar" style="color:var(--${['accent','green','red'][id%3]})">${name.split(' ').map(s=>s[0]).join('')}</span>${name}<b>${money(equity)}</b></button>`
}
const skull=`<svg width="48" height="48" viewBox="0 0 16 16" class="down" fill="currentColor"><path fill-rule="evenodd" d="M4 1h8v1h2v2h1v7h-3v3h-2v-2H9v2H7v-2H6v2H4v-3H1V4h1V2h2ZM3 6v3h3V6zm7 0v3h3V6zm-3 4v1h2v-1z"/></svg>`
function eventCard(d){
  const won=round===N,id=won||!d.death?ranked[0].id:d.death.id
  const fatal=!won&&d.death
  $('event').className='card'+(fatal?'':' win')
  $('event').innerHTML=`<div class="label ${fatal?'down':'accent'}">${won?'Tournament champion':fatal?'Eliminated · Round '+round:'Opening round · No elimination'}</div>
    <div class="who">${fatal?skull:icon('cup',42)}<button data-id="${id}"><strong>${agents[id].name}</strong><small>${fatal?cause(d.death)+' · '+pct(d.death.average)+' avg exposure':agents[id].type+' · '+(won?'Last trader standing':'First leader')}</small></button></div>
    <div class="eventStats">${fatal?`<div><small>${Math.min(round,24)}-round return</small><b class="${d.death.trailing<0?'down':'up'}">${pct(d.death.trailing)}</b></div><div><small>Each survivor inherits</small><b class="up">+${money(d.share)}</b></div>`:`<div><small>Equity</small><b>${money(ranked[0].equity)}</b></div><div><small>Inherited</small><b>${money(inherited[round])}</b></div>`}</div>`
  if(won)$('event').innerHTML+=`<div class="runnerUp">Final elimination · ${agentButton(d.death.id)} · ${cause(d.death)} · ${pct(d.death.trailing)} over 24 rounds</div>`
}
function render(){
  const d=rounds[round-1]
  $('tip').hidden=true
  $('number').textContent=round.toLocaleString('en-US')
  $('date').innerHTML=icon('calendar',16)+date(d.time)+' <span>'+clock(d.time)+' UTC</span>'
  seek.value=round
  seek.style.setProperty('--progress',(round-1)/(N-1)*100+'%')
  $('reset').disabled=$('prev').disabled=round===1
  $('end').disabled=$('next').disabled=round===N
  $('counts').innerHTML=`<i></i>${ranked.length} alive <i></i>${N-ranked.length} out`
  for(const b of cells){b.className='cell';b.style.backgroundColor=''}
  for(const a of rows){
    const b=cells[a.id]
    if(a.id===d.death?.id){b.className='cell fatal';continue}
    if(round===N)b.className='cell champion'
    const ret=a.pnl/(a.equity-a.pnl-d.share||1)
    b.style.backgroundColor=palette[ret<=-.01?0:ret<-.002?1:ret<0?2:ret<.002?3:ret<.01?4:5]
  }
  eventCard(d)
  $('leaders').innerHTML=ranked.slice(0,5).map(lead).join('')
  $('pool').innerHTML=`<strong>${money(d.total)}</strong><small>Across ${ranked.length} surviving agent${ranked.length===1?'':'s'}</small>`+
    chart([1e6,...rounds.slice(0,round).map(x=>x.total)])+stat('Starting pool','$1,000,000.00')+stat('Market P&L',signed(d.gross))+stat('Execution costs',money(-d.cost))+stat('Financing',money(-d.finance))+stat('Bad debt written off',money(d.badDebt))+stat('Margin calls',d.calls)+stat('Ledger drift',d.drift.toExponential(2)+' USDT')
  feed()
}
function table(head,items){
  return '<table><thead><tr>'+head.map(h=>'<th>'+h+'</th>').join('')+'</tr></thead><tbody>'+items.map(a=>'<tr>'+a.map(v=>'<td>'+v+'</td>').join('')+'</tr>').join('')+'</tbody></table>'
}
function feed(limit=100){
  const d=rounds[round-1]
  let html,amount,total=0
  if(tab===0){
    const fills=rows.flatMap(a=>a.trades.map(t=>({...t,id:a.id})))
    fills.sort((a,b)=>b.time-a.time||Math.abs(b.qty*b.price)-Math.abs(a.qty*a.price))
    total=fills.length
    amount=total+' fills'
    html=table(['Agent','Side','Asset','Size','Fill','Slippage','Reason','UTC'],fills.slice(0,limit).map(t=>[
      agentButton(t.id),side(t.qty),symbols[t.i].sym,Math.abs(t.qty).toPrecision(5),price(t.price),'$'+t.slip.toFixed(4),action(t.reason),date(t.time,false)+' '+clock(t.time)]))
    if(!total)html+='<p class="noFills">No fills this round. Existing positions carry forward.</p>'
  }else if(tab===1){
    total=round-1
    amount=(round-1)+' out'
    html=table(['Agent','Round','Reason','Trailing return','Avg exposure','Round P&L','Estate','Per heir'],rounds.slice(Math.max(1,round-limit),round).reverse().map(({death:d,share},i)=>[agentButton(d.id),round-i,cause(d),pct(d.trailing),pct(d.average),signed(d.pnl),money(d.estate),money(share)]))
    if(round===1)html='<p style="padding:20px">Eliminations begin in round 2.</p>'
  }else{
    amount=symbols.length+(symbols.length===1?' market':' markets')
    html=table(['Symbol','Market','Bar open · UTC','Close','Source'],symbols.map(({sym,cls,src},i)=>[sym,cls.toUpperCase(),date(d.open[i],false)+' '+clock(d.open[i]),price(d.prices[i]),src]))
  }
  $('amount').textContent=amount
  $('feed').innerHTML=html+(total>limit?'<button id="more">Show more</button>':'')
  if(total>limit)$('more').onclick=()=>{pause();feed(limit+100)}
}
document.querySelectorAll('[data-tab]').forEach(el=>el.onclick=()=>{
  tab=+el.dataset.tab
  document.querySelector('.active').classList.remove('active')
  el.classList.add('active')
  $('feed').scrollTop=0;feed()
})
function pause(){
  playing=false;clearTimeout(timer)
  $('play').innerHTML=icon('play',20);$('play').ariaLabel='Play'
}
async function go(r){
  clearTimeout(timer)
  const ticket=++request
  const data=await load('/round/'+r)
  if(ticket!==request)return
  rows=data;round=r
  const d=rounds[r-1]
  ranked=rows.filter(a=>a.id!==d.death?.id).sort((a,b)=>b.equity-a.equity)
  $('feed').scrollTop=0
  render()
  if(r===N)pause()
  if(playing)timer=setTimeout(()=>go(r+1),1000/+$('speed').value)
}
$('play').onclick=()=>{
  if(playing)return pause()
  playing=true
  $('play').innerHTML=icon('pause',20);$('play').ariaLabel='Pause'
  go(round===N?1:round+1)
}
for(const [key,fn] of Object.entries({reset:()=>1,prev:()=>round-1,next:()=>round+1,end:()=>N})){
  $(key).onclick=()=>{pause();go(fn())}
}
seek.oninput=()=>{pause();go(+seek.value)}
function show(html){
  if(!round)return
  pause()
  ++request
  $('content').innerHTML=html
  if(!modal.open)modal.showModal()
  modal.scrollTop=0
}
$('close').onclick=()=>modal.close()
modal.onclick=e=>{
  if(e.target!==modal)return
  const b=modal.getBoundingClientRect()
  if(e.clientX<b.left||e.clientX>b.right||e.clientY<b.top||e.clientY>b.bottom)modal.close()
}
$('help').onclick=()=>show($('rules').innerHTML)
$('all').onclick=()=>{
  if(!round)return
  show('<h1>Survivors</h1><input id="search" type="search" placeholder="Find by name or strategy" aria-label="Find survivor"><div id="list"></div>')
  const entries=ranked.map(lead)
  $('search').oninput=()=>$('list').innerHTML=entries.filter((_,i)=>{
    const a=agents[ranked[i].id]
    return (a.name+' '+a.type).toLowerCase().includes($('search').value.toLowerCase())
  }).join('')||'<p>No matching survivors</p>'
  $('search').oninput();$('search').focus()
}
document.addEventListener('click',async e=>{
  const target=e.target.closest('[data-id]')
  if(!target||!round)return
  const id=+target.dataset.id,a=agents[id]
  show('<p>Loading history…</p>')
  const at=location.hash==='#money'?N:round
  const {curve,recent,last,fingerprint}=await load('/agent/'+id+'/'+at)
  if(!modal.open)return
  const dead=deaths[id]<=at,stop=curve.length,d=rounds[stop-1]
  const gifts=inherited[stop-Number(dead)]
  const trades=recent.map(t=>[t.round,symbols[t.i].sym,side(t.qty),Math.abs(t.qty).toPrecision(5),price(t.price),action(t.reason)])
  const holdings=last.positions.map(([i,q])=>[symbols[i].sym,q>0?'Long':'Short',Math.abs(q).toPrecision(5),price(d.prices[i]),money(q*d.prices[i])])
  const cash=last.equity-last.positions.reduce((sum,[i,q])=>sum+q*d.prices[i],0)
  show(`<h1>${a.name}</h1><p>Agent #${id}</p><b class="${dead?'down':'up'}">${dead?'Out · Round '+stop+' · '+cause(d.death)+' · '+pct(d.death.trailing)+' trailing':at===N?'Champion':'Alive · Rank '+(ranked.findIndex(r=>r.id===id)+1)}</b>
    <section id="agentResults" class="agentResults" aria-live="polite">Calculating final trading rank and standalone returns…</section>
    <section class="locked">
      <div class="lockNote">${icon('lock',16)}Strategy locked at start</div>
      <h3>${a.type}${a.mode?' · '+a.mode:''}</h3>
      <div>${a.period}-day lookback · ${a.leverage.toFixed(2)}× limit${a.mode?' · '+a.threshold+' efficiency threshold':''}</div>
      <div>Review every ${a.cadence} rounds · ${Math.round(a.band*100)}% band</div>
      <p>${a.symbols.join(' · ')}</p>
      <small title="${fingerprint}">Verified fingerprint · ${fingerprint.slice(0,12)}</small>
    </section>
    <p>${a.description}</p>
    <h3>Equity · Rounds 1–${stop}</h3>${chart([1000,...curve])}
    ${stat(dead?'Estate transferred':'Current equity',money(last.equity))}
    ${stat('Inherited',money(gifts))}${stat('Trading P&L after costs',signed(last.equity-1000-gifts-last.badDebt))}
    ${stat('Execution costs',money(last.cost))}${stat('Financing',money(last.finance))}
    ${last.badDebt?stat('Bad debt written off',money(last.badDebt)):''}
    ${stat(Math.min(24,stop)+'-round return',pct(last.trailing))}${stat('Average exposure',pct(last.average))}
    <h3>Open positions</h3>
    ${holdings.length?`<div class="tradeTable">${table(['Asset','Side','Size','Mark','Value'],holdings)}</div>`:dead?'<p>Flat after liquidation</p>':'<p>No open positions</p>'}
    ${!dead?stat('Cash balance',money(cash)):''}
    <h3>Recent trades</h3><div class="tradeTable">${trades.length?table(['Rd','Asset','Side','Size','Fill','Reason'],trades):'<p>No fills yet</p>'}</div>`)
  const results=$('agentResults')
  getReport().then(r=>{
    results.innerHTML=agentMetrics(r.board.find(a=>a.id===id))
  }).catch(()=>{results.textContent='Report unavailable. Open the money view to retry.'})
})
pause()
await go(1)
globalThis.addEventListener?.('hashchange',route)
route()
})
