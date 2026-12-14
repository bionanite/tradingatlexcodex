import {createHash} from 'node:crypto'
import {chooseMode} from './strategies.js'

export const freezeVersion=1

// Hash the full JSON record, including symbol order (it resolves signal ties).
export function fingerprint(profile){
  return createHash('sha256').update(JSON.stringify(profile)).digest('hex')
}

function deepFreeze(value){
  if(value && typeof value==='object'){
    for(const child of Object.values(value))deepFreeze(child)
    Object.freeze(value)
  }
  return value
}

// Unlike strict-mode assignments, non-strict writes and Reflect.set can fail
// silently on frozen objects. Reject those writes explicitly at the policy API.
function rejectWrite(){
  throw new TypeError('Strategy locked at start')
}
const traps={set:rejectWrite,deleteProperty:rejectWrite,defineProperty:rejectWrite,setPrototypeOf:rejectWrite}
export function policyView(value){
  if(!value||typeof value!=='object')return value
  const view=Array.isArray(value)?value.map(policyView):
    Object.fromEntries(Object.entries(value).map(([key,child])=>[key,policyView(child)]))
  return new Proxy(Object.freeze(view),traps)
}

export function lockStrategies(drafts,history){
  const agents=deepFreeze(drafts.map(a=>a.type==='Adaptive'?chooseMode(a,history):a))
  const fingerprints=Object.freeze(agents.map(fingerprint))
  return {agents,fingerprints}
}

export function verifyStrategies(agents,fingerprints){
  if(agents.length!==fingerprints.length)throw Error('Strategy roster changed')
  for(const [id,profile] of agents.entries()){
    if(fingerprint(profile)!==fingerprints[id])throw Error('Strategy changed for agent '+id)
  }
}
