// A signed unit balance and a cash account are the source of marked equity.
export function account(id){
  return {id,notional:0,short:0,cash:1000,equity:1000,positions:new Map(),trades:[],gross:0,cost:0,finance:0,
    badDebt:0,bankrupt:0,profit:0,window:[],trailing:0,average:0}
}

export function rebalance(a,profile,orders,idx){
  const targets=new Map()
  let total=0
  for(const [sym,w] of orders){
    if(!Object.hasOwn(idx,sym))throw Error('Order outside arena')
    if(!profile.symbols.includes(sym))throw Error('Order outside locked markets')
    if(targets.has(idx[sym])||!Number.isFinite(w))throw Error('Invalid target')
    total+=Math.abs(w)
    targets.set(idx[sym],w*profile.leverage)
  }
  if(total>1+1e-10)throw Error('Leverage limit exceeded')
  for(const i of a.positions.keys())if(!targets.has(i))targets.set(i,0)
  return targets
}

function mark(a,prices){
  let net=0,notional=0,short=0
  for(const [i,q] of a.positions){
    const value=q*prices[i]
    net+=value
    notional+=Math.abs(value)
    if(value<0)short-=value
  }
  a.equity=a.cash+net
  a.notional=notional
  a.short=short
}

function trade(a,i,target,reason,event,ctx){
  const qty=target-(a.positions.get(i)??0)
  if(!qty)return
  const mid=event.prices[i]
  const f=ctx.fill(ctx.markets[i],mid,qty,event.volumes[i])
  a.cash-=qty*mid+f.cost
  a.cost+=f.cost
  ctx.ledger.cost+=f.cost
  ctx.ledger.fills++
  if(target)a.positions.set(i,target)
  else a.positions.delete(i)
  a.trades.push({i,qty,reason,time:event.time,price:f.price,slip:f.slip,cost:f.cost})
}

export function liquidate(a,reason,event,ctx){
  for(const i of a.positions.keys()){
    // A margin call between sessions is irrevocable. Wait for the next quote
    // on closed legs. At settlement the broker uses the latest closed marks.
    if(reason==='margin'&&!event.final&&!event.updated.has(i))continue
    trade(a,i,0,reason,event,ctx)
  }
  mark(a,event.prices)
  if(!a.positions.size&&a.equity<=0&&!a.bankrupt){
    a.bankrupt=ctx.round
    a.badDebt=-a.equity
    ctx.ledger.badDebt+=a.badDebt
    a.cash=a.equity=0
  }
}

function maintenance(a,event,ctx){
  if(!a.called&&a.positions.size&&a.notional>2.2*a.equity){
    a.called=true
    ctx.ledger.calls++
  }
  if(a.called&&a.positions.size)liquidate(a,'margin',event,ctx)
}

export function financing(a,seconds){
  return (Math.max(0,-a.cash)*.08+a.short*.05)*seconds/(365*86400)
}

// Advance every market event, including updates between tournament decisions.
// Resolve the preceding interval before observing the new price.
export function advance(a,event,ctx){
  if(a.bankrupt)return
  if(a.positions.size){
    const interest=financing(a,event.seconds)
    a.cash-=interest
    a.finance+=interest
    ctx.ledger.finance+=interest
    for(const [i,q] of a.positions){
      const move=q*(event.prices[i]-event.previous[i])
      a.gross+=move
      ctx.ledger.gross+=move
    }
    mark(a,event.prices)
    maintenance(a,event,ctx)
  }
  if(a.called||!event.order||!a.targets)return
  // All legs opening together use the same pre-fill equity.
  const equity=a.equity
  for(const [i,weight] of a.targets){
    if(!event.order.has(i))continue
    const price=event.prices[i]
    const current=(a.positions.get(i)??0)*price/equity
    if(weight!==0&&Math.abs(current-weight)<=ctx.agents[a.id].band)continue
    trade(a,i,weight*equity/price,'target',event,ctx)
  }
  mark(a,event.prices)
  maintenance(a,event,ctx)
}

export function score(a){
  a.pnl=a.equity-a.startEquity
  a.profit=a.gross-a.cost-a.finance
  a.exposure=a.equity>0?a.notional/a.equity:0
  a.window.push([a.startEquity>0?a.equity/a.startEquity:1,a.exposure])
  if(a.window.length>24)a.window.shift()
  let factor=1,exposure=0
  for(const [growth,risk] of a.window){
    factor*=growth
    exposure+=risk
  }
  a.trailing=a.bankrupt?-1:factor-1
  a.average=exposure/a.window.length
  a.idle=a.average<.10
}

export function compareRisk(a,b){
  if(a.bankrupt||b.bankrupt){
    if(!a.bankrupt||!b.bankrupt)return a.bankrupt?-1:1
    if(a.bankrupt!==b.bankrupt)return a.bankrupt-b.bankrupt
  }else{
    if(a.idle!==b.idle)return a.idle?-1:1
    const rank=a.idle?a.average-b.average:a.trailing-b.trailing
    if(rank)return rank
  }
  return a.profit-b.profit||a.id-b.id
}
