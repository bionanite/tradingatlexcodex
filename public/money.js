// Rendering only. All rankings and verdicts come from the read-only report.
const $=id=>document.getElementById(id)
const pct=n=>(100*n).toFixed(2)+'%'
const signed=n=>(n>0?'+':'')+pct(n)
const color=n=>n>0?'up':n<0?'down':'muted'
const fmt=new Intl.NumberFormat('en-US',{minimumFractionDigits:2,maximumFractionDigits:2})
const amount=n=>(n<0?'−':'')+'$'+fmt.format(Math.abs(n))
const value=(n,format=signed)=>`<b class="${color(n)}">${format(n)}</b>`
const metric=(label,v)=>`<div><small>${label}</small><strong>${v}</strong></div>`

export function agentMetrics(row){
  return `<div class="label">Final trading rank #${row.rank} · ${signed(row.return)} compounded</div>
    <div class="metrics">${metric('Standalone · Jan–Jun',value(row.selection))}${metric('Standalone · Jul–Dec',value(row.test))}</div>`
}

function scale(values,size,steps){
  const min=Math.min(...values,0),max=Math.max(...values,0)
  const raw=(max-min||1)/steps
  const pow=10**Math.floor(Math.log10(raw))
  const step=pow*[1,2,2.5,5,10].find(x=>x*pow>=raw)
  const low=Math.floor(min/step),high=Math.ceil(max/step)
  const ticks=Array.from({length:high-low+1},(_,i)=>(i+low)*step)
  return {ticks,at:x=>(x/step-low)*size/(high-low||1)}
}

export function scatter(board,agents,width){
  const W=Math.max(276,width),H=W<500?338:380
  const l=60,r=W-28,t=18,b=H-54
  const x=scale(board.map(a=>a.selection),r-l,W<500?4:7)
  const y=scale(board.map(a=>a.test),b-t,6)
  const label=v=>Math.round(v*100)+'%'
  const gridX=x.ticks.map(v=>`<g transform="translate(${l+x.at(v)} 0)">
    <path class="${v===0?'zero':'gridline'}" d="M0 ${t}V${b}"/><text y="${b+19}">${label(v)}</text></g>`).join('')
  const gridY=y.ticks.map(v=>`<g transform="translate(0 ${b-y.at(v)})">
    <path class="${v===0?'zero':'gridline'}" d="M${l} 0H${r}"/><text x="${l-8}" y="4" text-anchor="end">${label(v)}</text></g>`).join('')
  const dots=board.toSorted((a,b)=>b.selectionRank-a.selectionRank).map(a=>{
    const top=a.selectionRank<=100
    const title=agents[a.id].name+' · Selection '+signed(a.selection)+' · Test '+signed(a.test)
    return `<circle data-id="${a.id}" class="${top?'highlight':'other'}" cx="${l+x.at(a.selection)}" cy="${b-y.at(a.test)}" r="${top?4:2.8}"><title>${title}</title></circle>`
  }).join('')
  return `<svg viewBox="0 0 ${W} ${H}" text-anchor="middle" aria-label="Selection and test returns for 1,000 strategies. Top 100 highlighted.">
    ${gridX}${gridY}<text x="${(l+r)/2}" y="${H-8}">Selection return · Jan–Jun</text>
    <text transform="translate(12 ${(b+t)/2}) rotate(-90)">Test return · Jul–Dec</text>${dots}</svg>`
}

function scoreboard(board,agents){
  const search=$('traderSearch'),order=$('traderOrder'),body=$('traders')
  function draw(){
    const term=search.value.toLowerCase().trim()
    const matches=board.filter(a=>{
      const p=agents[a.id]
      return [p.name,p.type,p.mode,...p.symbols].join(' ').toLowerCase().includes(term)
    })
    if(order.value==='bottom')matches.reverse()
    if(order.value==='returns')matches.sort((a,b)=>b.return-a.return)
    $('matchCount').textContent=matches.length.toLocaleString('en-US')+' agents'
    body.innerHTML=matches.map(a=>`<tr data-id="${a.id}">
      <td>#${a.rank}</td><td><button data-id="${a.id}">${agents[a.id].name}</button><small>${agents[a.id].type}</small></td>
      <td>${value(a.net,amount)}</td><td>${value(a.return)}</td><td>${amount(a.gross)}</td><td>${a.survived}</td></tr>`).join('')||
      '<tr><td colspan="6">No matching agents</td></tr>'
    $('traderScroll').scrollTop=0
  }
  search.oninput=draw
  order.onchange=draw
  draw()
}

function featured(label,a,agents){
  return `<section class="card featured"><div class="label accent">${label}</div>
    <button data-id="${a.id}">${agents[a.id].name} ↗</button>
    <p>${agents[a.id].type} · Trading rank #${a.rank} · ${a.survived} rounds survived</p>
    <div class="metrics">${metric('Net trading profit',value(a.net,amount))}${metric('Compounded return',value(a.return))}</div></section>`
}

export function renderReport(r,agents){
  const {pool:p,board,groups,checks}=r
  const field=groups[3],top=groups[0]
  const gain=p.total-p.start
  const date=new Date(r.end*1000).toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'})
  const outcome=gain===0?'broke even':(gain>0?'gained ':'lost ')+pct(Math.abs(p.change))
  $('money').innerHTML=`
    <section class="reportIntro"><div class="label accent">Tournament results · USDT</div>
    <h1>The pool ${outcome}, and ${p.positive.net} of 1,000 agents made money after costs.</h1></section>
    <section class="card poolSummary"><div class="metrics">
      ${metric('Starting pool',amount(p.start))}${metric('Final pool',amount(p.total))}
      ${metric('Net pool change',value(gain,amount))}${metric('Return',value(p.change))}
      ${metric('Market P&L',value(p.gross,amount))}${metric('Execution costs',amount(p.cost))}
      ${metric('Financing',amount(p.finance))}${metric('Bad debt',amount(p.badDebt))}
    </div><p>Profitable agents &nbsp; <b>${p.positive.gross}</b> before costs &nbsp; → &nbsp; <b>${p.positive.net}</b> after costs</p></section>
    <div class="splitCards">${featured('Best trader',board[0],agents)}${featured('Last trader standing',board.find(a=>a.id===r.champion),agents)}</div>
    <section class="card scorecard">
      <h2>Trading profit <small id="matchCount"></small></h2>
      <p>All agents ranked by net USDT earned through exit or the final mark. Inheritance is excluded. Compounding gives each round’s return the same weight, so the signs can differ.</p>
      <div class="filters"><input id="traderSearch" type="search" aria-label="Find a trader" placeholder="Search name, strategy or symbol">
      <select id="traderOrder" aria-label="Trading board order"><option value="top">Highest profit</option><option value="bottom">Lowest profit</option><option value="returns">Highest return</option></select></div>
      <div id="traderScroll" class="tradeTable"><table><thead><tr><th>Rank</th><th>Agent</th><th>Net P&L</th><th>Return</th><th>Gross P&L</th><th>Survived</th></tr></thead><tbody id="traders"></tbody></table></div>
    </section>
    <section class="reportIntro"><div class="label accent">Out-of-sample test · 1 Jul – ${date}</div>
      <h1>${r.verdict}</h1>
      <p>Each strategy traded 1,000 USDT alone, without deaths or inheritance. We ranked January–June net returns and carried positions into July. The top 100’s median went from ${value(top.selection.median)} to ${value(top.test.median)}. The field’s test median was ${value(field.test.median)}.</p></section>
    <div class="splitCards">
      <section class="card"><h2>Three required checks</h2>
        ${checks.map((c,i)=>{
          const fmt=i===2?n=>n===null?'undefined':n.toFixed(4):pct
          return `<div class="check"><b class="${c.pass?'up':'down'}">${c.pass?'PASS':'FAIL'}</b><span>${c.label}</span><strong>${fmt(c.value)} ${c.operator} ${fmt(c.threshold)}</strong></div>`
        }).join('')}</section>
      <section class="card"><h2>Test benchmarks</h2><div class="metrics bench">${metric('Cash',pct(r.cash))}${metric('Equal weight',value(r.basket))}</div>
        <p>The basket buys every instrument at its first July open, pays entry costs and holds through the last mark.</p></section>
    </div>
    <section class="card cohorts"><h2>Groups by selection return</h2><div class="tradeTable"><table>
      <thead><tr><th>Group</th><th>Jan–Jun mean</th><th>Jan–Jun median</th><th>Test mean</th><th>Test median</th><th>Positive test</th></tr></thead>
      <tbody>${groups.map(g=>`<tr><td>${g.name}</td><td>${signed(g.selection.mean)}</td><td>${signed(g.selection.median)}</td><td>${signed(g.test.mean)}</td><td>${value(g.test.median)}</td><td>${pct(g.positive)}</td></tr>`).join('')}</tbody></table></div></section>
    <section class="card plot"><h2>Selection versus test</h2>
    <p><span class="accent">● Top 100</span> &nbsp; ● Other 900 &nbsp; · &nbsp; Select a point to inspect its agent.</p><div id="dots"></div></section>
    <p class="caution">${r.caveat}</p>`
  scoreboard(board,agents)
  const dots=$('dots')
  function draw(){dots.innerHTML=scatter(board,agents,dots.clientWidth||720)}
  draw()
  if(globalThis.ResizeObserver)new ResizeObserver(()=>{if(dots.clientWidth)draw()}).observe(dots)
}
