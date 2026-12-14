import {groups,arenas,arenaFor} from './arenas.js'

const $=id=>document.getElementById(id)
const marks={
  all:'M22 12A10 10 0 1 1 2 12a10 10 0 1 1 20 0M2 12h20M12 2q-10 10 0 20 10-10 0-20',
  crypto:'M12 2 21 7v10l-9 5-9-5V7ZM3 7l9 5 9-5M12 12v10',
  stocks:'M5 4v16m7-13v15m7-20v15M3 7h4v8H3zM10 10h4v8h-4zM17 5h4v8h-4z',
  commodities:'M3 14h7l2 6H1Zm11 0h7l2 6H12ZM9 5h6l3 6H6Z',
  indices:'M2 9l10-6 10 6ZM5 12v6m5-6v6m4-6v6m5-6v6M2 21h20'
}
function choice(id,detail){
  const arena=arenaFor(id)
  const icon=marks[id]?`<svg viewBox="0 0 24 24" width="26" height="26" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round" fill="none"><path d="${marks[id]}"/></svg>`:''
  return `<label class="choice ${marks[id]?'category':'ticker'}" data-kind="${id}">
    <input type="radio" name="arena" value="${id}" ${id==='all'?'checked':''}>
    ${icon}<span><strong>${marks[id]?arena.name:id}</strong><small>${detail}</small></span></label>`
}

export function picker(){
  $('whole').innerHTML=choice('all','All 32 instruments across four asset classes')
  $('classes').innerHTML=groups.map(g=>choice(g.id,Object.keys(g.instruments).length+' instruments')).join('')
  $('instruments').innerHTML=groups.map(g=>`<section><h3>${g.name}</h3><div class="tickers">${Object.entries(g.instruments).map(([id,name])=>choice(id,name)).join('')}</div></section>`).join('')
  function update(){
    const a=arenaFor($('picker').elements.arena.value)
    $('chosen').textContent=a.name
    $('scope').textContent=a.symbols.length===1?'1 instrument':a.symbols.length+' instruments'
    $('clock').textContent=a.clock
    $('families').textContent=a.symbols.length===1?'7 directional families':'13 strategy families'
  }
  $('picker').onchange=update
  $('picker').hidden=false
  update()
}

export async function launch(replay){
  const id=new URLSearchParams(location.search).get('arena')
  if(id===null)return picker()
  const a=arenas.get(id)
  $('loading').hidden=false
  try{
    if(!a)throw Error('Invalid arena')
    $('loadingTitle').textContent='Preparing '+a.name
    $('arenaName').textContent=a.name
    $('arenaClock').textContent=a.clock
    document.title=a.name+' · Trading Atlas'
    await replay(id)
    $('loading').hidden=true
    $('game').hidden=false
  }catch(error){
    console.error(error)
    $('loading').classList.add('failed')
    $('loadingTitle').textContent='Could not load this tournament'
    $('loadingText').textContent='Choose another arena or reload to retry.'
  }
}
