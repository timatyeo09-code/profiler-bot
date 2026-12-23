import type {CaseRow,FileRecord} from './profiles'

declare global {
  interface Window {
    BILAuth: {
      init(options:{requireAuth:true}):Promise<{profile?:{id?:string}}>
      authHeaders():Promise<{Authorization:string}>
      signOut():Promise<void>
    }
  }
}
export type Overview = {cases:CaseRow[], configured:boolean, canAnalyse:boolean, remaining:number, limit:number}
export type AccessInfo = {
  status:'none'|'pending'|'declined'|'revoked'
  email:string
  name:string
  confirmed:boolean
}
export class NeedsActivation extends Error {
  constructor(readonly info:AccessInfo) {
    super('Suite membership approval is required.')
  }
}
type Result = {file:FileRecord, warning?:string}
export async function caseApi():Promise<Overview>
export async function caseApi(id:string):Promise<Result>
export async function caseApi(id:undefined,body:{op:'request'}):Promise<{ok:boolean}>
export async function caseApi(id:undefined,body:object):Promise<Result>
export async function caseApi(id?:string,body?:object):Promise<Result|Overview|{ok:boolean}>{
  const headers=await window.BILAuth.authHeaders()
  if (!headers.Authorization) throw Error('Sign in to the Suite to open your cases.')
  const response=await fetch('/api/command-cases'+(id?'?id='+encodeURIComponent(id):''), {
    method:body?'POST':'GET',
    headers:{...headers,'Content-Type':'application/json','x-bil':'1'},
    credentials:'same-origin',cache:'no-store',redirect:'error',
    body:body?JSON.stringify(body):undefined
  })
  const data=await response.json().catch(()=>null)
  if(response.ok && data?.activationRequired===true) {
    if(!['none','pending','declined','revoked'].includes(data.status) || typeof data.email!=='string'){
      throw Error('Could not check your Suite account. Refresh this page and try again.')
    }
    throw new NeedsActivation({
      status:data.status, email:data.email.trim(), name:typeof data.name==='string'?data.name.trim():'',
      confirmed:data.confirmed===true
    })
  }
  if (!data || !response.ok || data.error || (!body&&!id&&!Array.isArray(data.cases))) {
    throw Error(typeof data?.error==='string'?data.error:'Could not open the case library. Check your connection and try again.')
  }
  return data
}
