// Shared by screen and server so both always bill the same paise.
export function billTotals(lines:{base:number;gst:number}[], discountPaise:number){
  let weight=lines.reduce((n,l)=>n+l.base,0), left=Math.min(weight,Math.max(0,discountPaise));
  const out=lines.map(l=>{const discount=weight?Math.round(left*l.base/weight):0;left-=discount;weight-=l.base;const tax=Math.round((l.base-discount)*l.gst/100);return {discount,tax,total:l.base-discount+tax};});
  return {lines:out,total:out.reduce((n,l)=>n+l.total,0),tax:out.reduce((n,l)=>n+l.tax,0)};
}
