// Shared allowlist for the picker, engine, CLI and HTTP service.
export const groups = [
  {id:'crypto', name:'Crypto', instruments:{
    BTC:'Bitcoin', ETH:'Ethereum', SOL:'Solana', BNB:'BNB', XRP:'XRP', DOGE:'Dogecoin',
    ADA:'Cardano', AVAX:'Avalanche', LINK:'Chainlink', LTC:'Litecoin', TRX:'TRON', SUI:'Sui'
  }},
  {id:'stocks', name:'Stocks', instruments:{
    AAPL:'Apple', MSFT:'Microsoft', NVDA:'NVIDIA', TSLA:'Tesla', AMZN:'Amazon',
    GOOGL:'Alphabet', META:'Meta Platforms', AMD:'AMD', NFLX:'Netflix', COIN:'Coinbase',
    PLTR:'Palantir', JPM:'JPMorgan Chase', XOM:'Exxon Mobil'
  }},
  {id:'commodities', name:'Commodities', instruments:{
    GLD:'Gold', SLV:'Silver', USO:'Crude oil'
  }},
  {id:'indices', name:'Indices and bonds', instruments:{
    SPY:'S&P 500', QQQ:'Nasdaq-100', IWM:'Russell 2000', TLT:'20+ year US Treasuries'
  }}
]
export const arenas = new Map()
const all = groups.flatMap(g=>Object.keys(g.instruments))
arenas.set('all',{id:'all',name:'Whole market',symbols:all,clock:'Staggered US and crypto hours'})
for(const {id,name,instruments} of groups){
  const clock=id==='crypto'?'Hourly, 24/7':'US session bars only'
  arenas.set(id,{id,name,symbols:Object.keys(instruments),clock})
  for(const [sym,label] of Object.entries(instruments)){
    arenas.set(sym,{id:sym,name:label===sym?sym:sym+' · '+label,symbols:[sym],clock})
  }
}
export function arenaFor(id){
  if(!arenas.has(id))throw Error('Invalid arena. Use all, crypto, stocks, commodities, indices or an uppercase ticker.')
  return arenas.get(id)
}
