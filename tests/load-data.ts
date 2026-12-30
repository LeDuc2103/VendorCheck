import assert from 'node:assert/strict'
import {fields,extraFields,suggest,entries,compare,summarize} from '../frontend/check.ts'
import {read,workbook} from '../frontend/excel.ts'
import {compactRows,encodeUploadBody} from '../frontend/preflight.ts'

export const rates={regularRate:30000,otRate:45000,holidayRate:90000,nightRate:10000}

// Only synthetic rows, with a known discrepancy on 20% of the vendor statement.
export async function makeWorkbook(n:number,vendor:boolean){
  const table=Array.from({length:n},(_,i)=>{
    const hours=160+i%5*8,ot=i%9,holiday=i%2*8,night=i%16
    const total=hours*30000+ot*45000+holiday*90000+night*10000
    const delta=i%10===0?5000:i%10===1?-3000:0
    return ['NV'+String(i+1).padStart(5,'0'),hours,ot,total+(vendor?delta:0),holiday,night,
      ...(vendor?Object.values(rates):[])]
  })
  return workbook('Load',[...fields,...extraFields.slice(0,vendor?6:2)],table).xlsx.writeBuffer()
}

export async function prepare(n:number){
  const factoryFile=await makeWorkbook(n,false)
  const vendorFile=await makeWorkbook(n,true)
  const start=performance.now()
  const a=await read('factory.xlsx',factoryFile)
  const b=await read('vendor.xlsx',vendorFile)
  const factory=entries(a,suggest(a,'factory')),vendor=entries(b,suggest(b,'vendor'))
  const mapped=performance.now()
  const result=summarize(compare(factory,vendor))
  const total=factory.reduce((sum,r)=>sum+r.amount!,0)
  assert.equal(result.paired,n)
  assert.equal(result.counts[0],n*0.8)
  assert.equal(result.higher,BigInt(n/10*5000))
  assert.equal(result.lower,BigInt(n/10*3000))
  const compared=performance.now()
  const encoded=await encodeUploadBody({factory:compactRows(factory),vendor:compactRows(vendor)},true)
  console.log('FILES',JSON.stringify({rows:n,factoryBytes:factoryFile.byteLength,vendorBytes:vendorFile.byteLength,
    readMapMs:Math.round(mapped-start),compareMs:Math.round(compared-mapped),encodeMs:Math.round(performance.now()-compared),
    rawBytes:encoded.rawBytes,wireBytes:encoded.wireBytes,gzip:encoded.compressed}))
  return {n,total,higher:Number(result.higher),lower:Number(result.lower),encoded}
}
