// Per account: id, equity/cost/finance/debt (float64), two display ratios
// (float32), position and fill counts. Variable records follow, no padding.
const header=44,positionBytes=9,tradeBytes=38
const reasons=['target','margin','death']
export function nextRow(buf,p){
  return p+header+positionBytes*buf[p+42]+tradeBytes*buf[p+43]
}

export function encode(rows){
  const size=rows.reduce((sum,a)=>sum+header+positionBytes*a.positions.size+tradeBytes*a.trades.length,0)
  const buf=Buffer.allocUnsafe(size)
  let p=0
  for(const a of rows){
    p=buf.writeUInt16LE(a.id,p)
    for(const v of [a.equity,a.cost,a.finance,a.badDebt])p=buf.writeDoubleLE(v,p)
    p=buf.writeFloatLE(a.trailing,p)
    p=buf.writeFloatLE(a.average,p)
    p=buf.writeUInt8(a.positions.size,p)
    p=buf.writeUInt8(a.trades.length,p)
    for(const [i,qty] of a.positions){
      p=buf.writeUInt8(i,p)
      p=buf.writeDoubleLE(qty,p)
    }
    for(const {i,reason,time,qty,price,slip,cost} of a.trades){
      p=buf.writeUInt8(i,p)
      p=buf.writeUInt8(reasons.indexOf(reason),p)
      p=buf.writeUInt32LE(time,p)
      for(const v of [qty,price,slip,cost])p=buf.writeDoubleLE(v,p)
    }
  }
  if(p!==size)throw Error('Unexpected book size')
  return buf
}

export function decode(buf,p){
  const id=buf.readUInt16LE(p),equity=buf.readDoubleLE(p+2),cost=buf.readDoubleLE(p+10)
  const finance=buf.readDoubleLE(p+18),badDebt=buf.readDoubleLE(p+26)
  const trailing=buf.readFloatLE(p+34),average=buf.readFloatLE(p+38)
  const positions=[],trades=[]
  let q=p+header
  for(let j=0;j<buf[p+42];j++,q+=positionBytes){
    positions.push([buf[q],buf.readDoubleLE(q+1)])
  }
  for(let j=0;j<buf[p+43];j++,q+=tradeBytes){
    trades.push({i:buf[q],reason:reasons[buf[q+1]],time:buf.readUInt32LE(q+2),
      qty:buf.readDoubleLE(q+6),price:buf.readDoubleLE(q+14),slip:buf.readDoubleLE(q+22),cost:buf.readDoubleLE(q+30)})
  }
  return {id,equity,cost,finance,badDebt,trailing,average,positions,trades}
}
