import { sql } from 'drizzle-orm';
import { db } from '../db/index.js';
export const accessGuard=(requireAuth:any)=>(req:any,res:any,next:any)=>{
 const p=req.path.replace(/\/+$/,'').toLowerCase(), root=p.split('/')[1]||'', read=req.method==='GET';
 const guarded=['sync','products','sales','expenses','purchases','settlements','customers','suppliers','future_orders','brands','roles','users','upload','print','business-settings','business','print-templates','printers','print-jobs'].includes(root)||root.startsWith('nandu_');
 if(root==='print-jobs' && req.method==='POST' && /\/(claim|complete|failed|requeue-stale)$/.test(p))return next();
 if(!guarded)return next();
 requireAuth(req,res,async()=>{try{
  if(req.user.role==='super_admin')return next();
  const deny=()=>res.status(403).json({error:'Not permitted for your account'});
  if(root.startsWith('nandu_')||root==='upload')return deny();
  if(!read){
   const newCustomer=p==='/customers'&&req.method==='POST';
   if(newCustomer){const r=await db.execute(sql`SELECT 1 FROM customers WHERE id=${String(req.body?.id)}`);if(r.rows.length)return deny();req.body.pendingBalance=0;return next();}
   return deny();
  }
  if(['settlements','future_orders','users','print-jobs'].includes(root))return deny();
  const a=await db.execute(sql`SELECT brand_id FROM brand_user_access WHERE user_id=${req.user.id}`);
  const ok=new Set(a.rows.map((r:any)=>r.brand_id)), keep=(x:any[])=>x.filter(r=>ok.has(r.brandId || r.id));
  const send=res.json.bind(res);
  res.json=(d:any)=>{
   if(['brands','products','sales','expenses','purchases'].includes(root)&&Array.isArray(d))d=keep(d);
   if(root==='sync'){d={...d,settlements:[],futureOrders:[],users:(d.users||[]).filter((u:any)=>String(u.id)===String(req.user.id))};for(const k of ['products','sales','expenses','purchases'])d[k]=keep(d[k]||[]);}
   return send(d);
  };
  next();
 }catch{res.status(500).json({error:'Permission check failed'});}});
};
