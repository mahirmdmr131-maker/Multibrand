export function weighted(total, weights) {
 if (!Number.isSafeInteger(total)||total<=0||!weights.length||new Set(weights.map(x=>x.brandId)).size!==weights.length) throw Error('Invalid allocation');
 const rows=weights.map(x=>({brandId:x.brandId,w:BigInt(x.weight)}));
 if(rows.some(x=>x.w<0n))throw Error('Negative weight');
 const sum=rows.reduce((n,x)=>n+x.w,0n);if(!sum)throw Error('No positive sales in period');
 const out=rows.map(x=>({...x,p:Number(BigInt(total)*x.w/sum),r:BigInt(total)*x.w%sum}));
 out.sort((a,b)=>a.r===b.r?a.brandId.localeCompare(b.brandId):a.r>b.r?-1:1);
 let left=total-out.reduce((n,x)=>n+x.p,0);for(let i=0;i<left;i++)out[i].p++;
 return out.filter(x=>x.p>0).map(({brandId,p})=>({brandId,p}));
}
