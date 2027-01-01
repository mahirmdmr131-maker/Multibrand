export function percentageAllocation(total:number, allocations:{brandId:string,percentage:unknown}[]) {
 if(!Number.isSafeInteger(total)||total<=0||!Array.isArray(allocations)||!allocations.length) throw new Error('Invalid total or allocation');
 const seen=new Set<string>();
 const rows=allocations.map(a=>{
  const value=String(a.percentage);
  if(typeof a.brandId!=='string'||!a.brandId.trim()||seen.has(a.brandId)||!/^\d{1,3}(\.\d{1,2})?$/.test(value)) throw new Error('Invalid brand or percentage');
  seen.add(a.brandId);
  const [whole,fraction='']=value.split('.'); const bp=Number(whole)*100+Number(fraction.padEnd(2,'0'));
  if(bp<=0||bp>10000)throw new Error('Percentage must be greater than zero and at most 100');
  const numerator=BigInt(total)*BigInt(bp);
  return {brandId:a.brandId,bp,p:Number(numerator/10000n),remainder:Number(numerator%10000n)};
 });
 if(rows.reduce((n,a)=>n+a.bp,0)!==10000)throw new Error('Percentages must total exactly 100%');
 const ranked=[...rows].sort((a,b)=>b.remainder-a.remainder||(a.brandId<b.brandId?-1:a.brandId>b.brandId?1:0));
 const remaining=total-rows.reduce((n,a)=>n+a.p,0);
 for(let i=0;i<remaining;i++)ranked[i].p++;
 if(rows.some(a=>a.p<=0))throw new Error('Expense is too small to allocate at least one paisa to each brand');
 return rows.map(({brandId,bp,p})=>({brandId,bp,p}));
}
