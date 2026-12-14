function random(seed) {
  let x = 2166136261
  for (const c of String(seed)) x = Math.imul(x ^ c.charCodeAt(0), 16777619)
  return () => {
    x = (x + 0x6d2b79f5) | 0
    let y = Math.imul(x ^ x >>> 15, x | 1)
    y ^= y + Math.imul(y ^ y >>> 7, y | 61)
    return ((y ^ y >>> 14) >>> 0) / 4294967296
  }
}

const first = 'Amber Arctic Azure Black Blue Brass Cedar Coral Copper Crimson Delta Ember Frost Golden Gray Indigo Jade Lunar Maple Mist Neon Nova Onyx Opal Polar Quartz Red Royal Solar Silver Wild White'.split(' ')
const last = 'Arc Bay Birch Bolt Brook Canyon Cloud Comet Crane Crest Drift Echo Falcon Finch Fox Gale Hawk Heron Kite Lynx Mesa Orbit Peak Pine Reef Ridge River Star Stone Tide Vale Wolf'.split(' ')
const types = {
  Trend: 'Follows the strongest fast versus slow moving average gap',
  Momentum: 'Rides the largest absolute return',
  Reversion: 'Fades the largest standardized deviation from the mean',
  Breakout: 'Trades the strongest push toward or beyond the prior range',
  Rotation: 'Buys the strongest return and shorts the weakest',
  Volatility: 'Follows the latest move in the most volatile market',
  Session: 'Follows the strongest bias at the upcoming UTC hour, scoring missing hours as zero',
  Pairs: 'Fades the log price ratio of two markets',
  Parity: 'Buys three markets in inverse proportion to volatility',
  Contrarian: 'Fades the most extreme streak of up or down bars',
  Adaptive: 'Chooses a direction rule from December price efficiency',
  Volume: 'Follows the largest volume-weighted price impulse',
  Defensive: 'Follows the trend of the lowest volatility market'
}
const solo = {
  Trend:'Follows the gap between fast and slow moving averages',
  Momentum:'Follows the sign of the trailing return',
  Reversion:'Fades the deviation from the moving average',
  Breakout:'Trades the side of the prior high-low midpoint occupied by the latest close',
  Session:'Follows average returns at the upcoming UTC hour, scoring missing hours as zero',
  Contrarian:'Trades against the majority of up or down bars',
  Adaptive:types.Adaptive
}
export function population(seed, markets, n) {
  const rand = random(seed), pick = a => a[Math.floor(rand()*a.length)]
  const shuffle = a => {
    for (let i=a.length-1;i>0;i--) {
      const j=Math.floor(rand()*(i+1))
      ;[a[i],a[j]]=[a[j],a[i]]
    }
    return a
  }
  const names=shuffle(first.flatMap(a=>last.map(b=>a+' '+b)))
  const single=markets.length===1
  const families=single?solo:types
  const mixed=markets.some(m=>m.cls==='crypto')&&markets.some(m=>m.cls!=='crypto')
  const day=m=>m.cls==='crypto'?24:7
  const roundsPerDay=mixed?5:day(markets[0])
  const seen=new Set(), agents=[]
  while(agents.length<n) {
    const type=pick(Object.keys(families))
    const group=!mixed?'all':type==='Pairs'?pick(['crypto','us']):pick(['crypto','equity','etf','us','all','all'])
    const pool=markets.filter(m=>group==='all'||(group==='us'?m.cls!=='crypto':m.cls===group))
    const symbols=shuffle(pool.map(m=>m.sym)).slice(0,type==='Pairs'?2:type==='Parity'?3:3+Math.floor(rand()*9))
    const period=3+Math.floor(rand()*18), leverage=(65+Math.floor(rand()*136))/100
    const cadence=roundsPerDay+Math.floor(rand()*(2*roundsPerDay+1))
    const band=(3+Math.floor(rand()*8))/100
    const lookbacks=Object.fromEntries(symbols.map(sym=>[sym,period*day(pool.find(m=>m.sym===sym))]))
    const key=JSON.stringify([type,[...symbols].sort(),period,leverage,cadence,band])
    if(seen.has(key))continue
    seen.add(key)
    agents.push({name:names.pop(),type,symbols,period,leverage,cadence,band,lookbacks,
      description:families[type]+' using a '+period+'-day window.'})
  }
  return agents
}

// One choice for the entire watchlist, before any policy sees the first frame.
export function chooseMode(profile,history){
  const {symbols,period,lookbacks}=profile
  const threshold=0.32
  let efficiency=0
  for(const sym of symbols){
    const bars=history[sym],n=lookbacks[sym]
    if(bars.length<=n)continue
    let path=0
    for(let i=1;i<=n;i++)path+=Math.abs(bars.at(-i).c-bars.at(-i-1).c)
    if(path)efficiency+=Math.abs(bars.at(-1).c-bars.at(-n-1).c)/path
  }
  const mode=efficiency/symbols.length>threshold?'trend-following':'mean-reversion'
  const rule=mode==='trend-following'?'Follows the largest absolute return':'Fades the largest standardized deviation from the mean'
  return {...profile,mode,threshold,
    description:'Adaptive locked to '+mode+'. '+rule+' over '+period+' days.'}
}

function stats(bars,n,hour) {
  const p=bars.at(-1).c, prev=bars.at(-2).c, start=bars.at(-n-1).c
  let sum=0,sq=0,fast=0,vol=0,sign=0,session=0,count=0,high=-Infinity,low=Infinity,volume=0
  for(let i=1;i<=n;i++){
    const b=bars.at(-i), prior=bars.at(-i-1), r=b.c/prior.c-1
    sum+=b.c; sq+=b.c*b.c; vol+=r*r; sign+=Math.sign(r)
    if(i<=Math.floor(n/4)) fast+=b.c
    if(Math.floor(b.t/3600)%24===hour){session+=b.c/b.o-1;count++}
    high=Math.max(high,prior.h);low=Math.min(low,prior.l);volume+=prior.v
  }
  const mean=sum/n,trend=fast/Math.floor(n/4)/mean-1,mom=p/start-1
  const z=(p-mean)/Math.sqrt(Math.max(1e-16,sq/n-mean*mean)),risk=Math.sqrt(vol/n)+1e-8
  return {Trend:trend,Momentum:mom,Reversion:-z,Breakout:(2*p-high-low)/(high-low||1),
    Rotation:mom,Volatility:risk,Session:count?session/count:0,Parity:risk,
    Contrarian:-sign,
    Volume:(p/prev-1)*bars.at(-1).v*n/(volume||1),Defensive:1/risk,last:p-prev}
}

// The only inputs are a generated profile and closed history. Output signed gross fractions.
export function decide(a,{history,open}) {
  const s=a.symbols
  if(s.some(sym=>history[sym].length<=a.lookbacks[sym]))return []
  if(a.type==='Pairs'){
    const x=history[s[0]], y=history[s[1]], n=a.lookbacks[s[0]]
    const ratio=i=>Math.log(x.at(-i).c/y.at(-i).c)
    let mean=0
    for(let i=1;i<=n;i++)mean+=ratio(i)/n
    if(ratio(1)===mean)return []
    const w=ratio(1)>mean?-.5:.5
    return [[s[0],w],[s[1],-w]]
  }
  const rows=s.map(sym=>[sym,stats(history[sym],a.lookbacks[sym],Math.floor(open[sym]/3600)%24)])
  if(a.type==='Parity'){
    const weights=rows.slice(0,3).map(([,r])=>1/r.Parity),total=weights.reduce((a,b)=>a+b)
    return weights.map((w,i)=>[s[i],w/total])
  }
  let signal=a.type
  if(signal==='Adaptive'){
    if(a.mode==='trend-following')signal='Momentum'
    else if(a.mode==='mean-reversion')signal='Reversion'
    else throw Error('Adaptive mode must be locked before trading')
  }
  const score=r=>signal==='Rotation'?r[1].Rotation:Math.abs(r[1][signal])
  rows.sort((a,b)=>score(b)-score(a))
  if(a.type==='Rotation')return [[rows[0][0],.5],[rows.at(-1)[0],-.5]]
  const [sym,r]=rows[0]
  const value=a.type==='Volatility'?r.last:a.type==='Defensive'?r.Trend:r[signal]
  return value===0?[]:[[sym,Math.sign(value)]]
}
