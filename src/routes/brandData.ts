import { weighted } from '../finance/weighted.mjs';
import { percentageAllocation } from '../finance/percentage.js';
import { eq, sql } from 'drizzle-orm';
import { db } from '../db/index.js';
import * as s from '../db/schema.js';
import bcrypt from 'bcrypt';
import fs from 'fs';
// Saved on the server, outside the public uploads folder, before anything is replaced.
async function snapshot(tx:any,id:string){
 const data:any={version:1};
 [data.brand]=await tx.select().from(s.brands).where(eq(s.brands.id,id));
 if(!data.brand)throw new Error('Unknown brand');
 for(const [k,t] of Object.entries<any>({products:s.products,sales:s.sales,expenses:s.expenses,purchases:s.purchases}))data[k]=await tx.select().from(t).where(eq(t.brandId,id));
 data.adjustments=(await tx.execute(sql`SELECT a.* FROM invoice_adjustments a JOIN sales s ON s.id=a.sale_id WHERE s.brand_id=${id}`)).rows;
 data.sequences=(await tx.execute(sql`SELECT * FROM brand_invoice_sequences WHERE brand_id=${id}`)).rows;
 fs.mkdirSync('backups',{recursive:true});
 fs.writeFileSync(`backups/${encodeURIComponent(id)}-${Date.now()}.json`,JSON.stringify(data),{flag:'wx',mode:0o600});
}
const tables:any={products:s.products,sales:s.sales,expenses:s.expenses,purchases:s.purchases};
async function dues(tx:any,brand:string){const r=await tx.execute(sql`SELECT s.customer_id c, sum(greatest(0, round(s.total_amount::numeric*100)-round(coalesce(s.amount_paid,0)::numeric*100)-coalesce(a.r,0))) d FROM sales s LEFT JOIN (SELECT sale_id,sum(amount_paise) r FROM invoice_adjustments WHERE kind='return' GROUP BY sale_id) a ON a.sale_id=s.id WHERE s.brand_id=${brand} AND s.customer_id IS NOT NULL GROUP BY s.customer_id`);return new Map<string,number>(r.rows.map((x:any)=>[x.c,Number(x.d)]));}
export function brandDataRoutes(router:any,requireSuperAdmin:any){
 const run=(fn:(req:any,tx:any)=>Promise<any>)=>async(req:any,res:any)=>{try{res.json(await db.transaction(async tx=>{await tx.execute(sql`SELECT pg_advisory_xact_lock(728413)`);return fn(req,tx);}));}catch(e:any){res.status(400).json({error:e.message});}};
 async function replace(tx:any,id:string,data:any,withProducts:boolean){
  await snapshot(tx,id);
  const before=await dues(tx,id);
  await tx.execute(sql`DELETE FROM invoice_adjustments WHERE sale_id IN (SELECT id FROM sales WHERE brand_id=${id})`);
  for(const k of Object.keys(tables)){if(k==='products'&&!withProducts)continue;await tx.delete(tables[k]).where(eq(tables[k].brandId,id));
   for(const row of data[k]||[]){if(row.brandId!==id)throw new Error('Backup contains another brand');await tx.insert(tables[k]).values(row);}}
  for(const a of data.adjustments||[]){const r=await tx.execute(sql`INSERT INTO invoice_adjustments(id,sale_id,kind,amount_paise,details,actor,created_at) SELECT ${a.id},id,${a.kind},${a.amount_paise},${JSON.stringify(a.details)}::jsonb,${a.actor},${a.created_at} FROM sales WHERE id=${a.sale_id} AND brand_id=${id} RETURNING id`);if(!r.rows.length)throw new Error('Adjustment has no invoice');}
  // Invoice numbers are never reused, so sequences only move up.
  for(const q of data.sequences||[])await tx.execute(sql`INSERT INTO brand_invoice_sequences(brand_id,fy,n) VALUES(${id},${q.fy},${q.n}) ON CONFLICT(brand_id,fy) DO UPDATE SET n=greatest(brand_invoice_sequences.n,excluded.n)`);
  const after=await dues(tx,id);
  for(const c of new Set([...before.keys(),...after.keys()])){const d=((after.get(c)||0)-(before.get(c)||0))/100;if(d)await tx.execute(sql`UPDATE customers SET pending_balance=coalesce(pending_balance,0)+${d} WHERE id=${c}`);}
  return {success:true};
 }
 // Logos are printed into HTML, so only plain image data is accepted.
 const validBrand=async(req:any,res:any,next:any)=>{try{const {id,name,config}=req.body||{};const target=String(req.params.id||id||'');
  if(!String(name||'').trim()||!/^[A-Z]{1,5}$/.test(config?.prefix))return res.status(400).json({error:'Brand needs a name and a prefix of 1–5 capital letters'});
  if(config.logo&&(config.logo.length>700000||!/^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+$/.test(config.logo)))return res.status(400).json({error:'Logo must be a PNG or JPEG under 500 KB'});
  const all=await db.select().from(s.brands);if(all.some((b:any)=>b.id!==target&&b.config?.prefix===config.prefix))return res.status(409).json({error:'Another brand already uses this invoice prefix'});next();}catch{res.status(500).json({error:'Could not check brand'});}};
 router.post('/brands',requireSuperAdmin,validBrand);router.put('/brands/:id',requireSuperAdmin,validBrand);
 const reauth=async(req:any,res:any,next:any)=>{if(await bcrypt.compare(String(req.body?.password||''),req.user.passwordHash))return next();res.status(403).json({error:'Password is incorrect'});};
 // Issued invoices are corrected by return or refund, never edited or deleted.
 const locked=async(req:any,res:any,next:any)=>{try{const id=String(req.params.id||req.body?.id||'');const [row]=await db.select().from(s.sales).where(eq(s.sales.id,id));if(row)return res.status(409).json({error:'This invoice is locked. Record a return or refund.'});next();}catch{res.status(500).json({error:'Could not check invoice'});}};
 router.post('/sales',locked);router.put('/sales/:id',locked);router.delete('/sales/:id',locked);
 for(const action of ['restore','reset']) router.post('/finance/'+action+'/:id',requireSuperAdmin,reauth,(_req:any,res:any)=>res.status(409).json({error:'Destructive replacement disabled until complete dependency-safe recovery is implemented'}));
 router.put('/finance/assign/:table/:row',requireSuperAdmin,run(async(req,tx)=>{const t=['expenses','purchases'].includes(req.params.table)&&tables[req.params.table];if(!t)throw new Error('Only expenses or purchases');const r=await tx.update(t).set({brandId:req.body.brandId}).where(eq(t.id,req.params.row)).returning();if(!r.length)throw new Error('Not found');return r[0];}));
 router.post('/finance/journal',requireSuperAdmin,run(async(req,tx)=>{
 const {id,brandId,date,source,description,debit,credit,amount,supplierId}=req.body;
 const p=Math.round(Number(amount)*100);
 if(!Number.isSafeInteger(p)||p<=0||![id,brandId,date,source,description,debit,credit].every(x=>typeof x==='string'&&x.trim())||!/^\d{4}-\d{2}-\d{2}$/.test(date))throw Error('Invalid journal entry');
 const r=await tx.execute(sql`INSERT INTO accounting_journal(id,brand_id,posting_date,source_ref,description,actor,debit_account,credit_account,amount_paise,supplier_id) VALUES(${id},${brandId},${date}::date,${source},${description},${String(req.user.id)},${debit},${credit},${p},${supplierId||null}) RETURNING id`);return r.rows[0];
 }));
 router.get('/finance/ledger/:id',requireSuperAdmin,run(async(req,tx)=>{
 const id=req.params.id;
 const rows=(await tx.execute(sql`SELECT account,sum(debit)/100.0 debit,sum(credit)/100.0 credit FROM accounting_lines WHERE brand_id=${id} OR ${id}='all' GROUP BY account ORDER BY account`)).rows;
 const suppliers=(await tx.execute(sql`SELECT supplier_id,sum(credit-debit)/100.0 payable FROM accounting_lines WHERE account='payable' AND (brand_id=${id} OR ${id}='all') GROUP BY supplier_id`)).rows;
 const entries=(await tx.execute(sql`SELECT * FROM accounting_journal WHERE brand_id=${id} OR ${id}='all' ORDER BY posting_date,created_at,id`)).rows;
 const net=(a:string)=>rows.filter((r:any)=>r.account===a).reduce((n:number,r:any)=>n+Number(r.credit)-Number(r.debit),0);
 return {basis:'Manual and supported automatic postings only; not a complete business statement',trialBalance:rows,suppliers,entries,sales:net('sales'),cogs:-net('cogs'),grossProfit:net('sales')+net('cogs'),netProfit:net('sales')+net('cogs')+net('other_income')+net('expense')};
 }));
 router.get('/finance/bank-pending',requireSuperAdmin,run(async(_req,tx)=>(await tx.execute(sql`SELECT j.* FROM accounting_journal j LEFT JOIN bank_matches m ON m.journal_id=j.id WHERE m.journal_id IS NULL AND (j.debit_account='clearing' OR j.credit_account='clearing') AND j.id LIKE 'auto:%' ORDER BY j.created_at`)).rows));
 router.post('/finance/bank-match',requireSuperAdmin,run(async(req,tx)=>{
 const {journalId,accountRef,statementRef,date,amount}=req.body;const p=Math.round(Number(amount)*100);
 if(![journalId,accountRef,statementRef,date].every(x=>typeof x==='string'&&x.trim())||!Number.isSafeInteger(p)||p<=0)throw Error('Invalid statement match');
 const j:any=(await tx.execute(sql`SELECT * FROM accounting_journal WHERE id=${journalId} AND id LIKE 'auto:%' AND (debit_account='clearing' OR credit_account='clearing') FOR UPDATE`)).rows[0];
 if(!j||Number(j.amount_paise)!==p)throw Error('Statement amount must match journal exactly');
 await tx.execute(sql`INSERT INTO bank_matches(journal_id,account_ref,statement_ref,statement_date,amount_paise,actor) VALUES(${journalId},${accountRef},${statementRef},${date}::date,${p},${String(req.user.id)})`);
 const incoming=j.debit_account==='clearing';await tx.execute(sql`SELECT auto_post(${'bank-match:'+journalId},${j.brand_id},${date}::date,${String(req.user.id)},${incoming?'bank':'clearing'},${incoming?'clearing':'bank'},${p}::bigint)`);return {success:true};
 }));
 router.get('/finance/tax-register',requireSuperAdmin,run(async(req,tx)=>{
 const {from,to}=req.query;if(typeof from!=='string'||typeof to!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(from)||!/^\d{4}-\d{2}-\d{2}$/.test(to)||from>to)throw Error('Invalid period');
 return {basis:'Draft outward invoice register only; verify GST registration, credit notes and tax classification before filing',invoices:(await tx.execute(sql`SELECT brand_id,invoice_number,date,business_snapshot->>'gst' gstin,customer_id,total_amount,tax_amount,total_amount-coalesce(tax_amount,0) taxable_value FROM sales WHERE left(date,10) BETWEEN ${from} AND ${to} ORDER BY gstin,date,invoice_number`)).rows,adjustments:(await tx.execute(sql`SELECT a.*,s.brand_id,s.invoice_number,s.business_snapshot->>'gst' gstin FROM invoice_adjustments a JOIN sales s ON s.id=a.sale_id WHERE a.kind='return' AND a.created_at::date BETWEEN ${from}::date AND ${to}::date`)).rows};
 }));
 router.get('/finance/allocation-brands',requireSuperAdmin,run(async(_req,tx)=>tx.select({id:s.brands.id,name:s.brands.name}).from(s.brands)));
 router.post('/finance/shared-expense',requireSuperAdmin,run(async(req,tx)=>{
 const {id,description,amount,method,allocations}=req.body;
 const total=Math.round(Number(amount)*100);
 if(typeof id!=='string'||!id||typeof description!=='string'||!description.trim()||!Number.isSafeInteger(total)||total<=0||!['equal','percentage','sales','custom'].includes(method)||!Array.isArray(allocations)||!allocations.length)throw new Error('Invalid shared expense');
 let salesRows:any[]=[];
 if(method==='sales'){
 const {from,to}=req.body;if(!/^\d{4}-\d{2}-\d{2}$/.test(from)||!/^\d{4}-\d{2}-\d{2}$/.test(to)||from>to)throw Error('Invalid sales period');
 const ids=allocations.map((a:any)=>a.brandId);if(new Set(ids).size!==ids.length||ids.some((x:any)=>typeof x!=='string'))throw Error('Invalid brands');
 const r=await tx.execute(sql`SELECT b.id, greatest(0,coalesce(sum(round(s.total_amount::numeric*100)-coalesce((SELECT sum(a.amount_paise) FROM invoice_adjustments a WHERE a.sale_id=s.id AND a.kind='return'),0)),0)) weight FROM brands b LEFT JOIN sales s ON s.brand_id=b.id AND left(s.date,10) BETWEEN ${from} AND ${to} GROUP BY b.id`);
 const selected=r.rows.filter((x:any)=>ids.includes(x.id));if(selected.length!==ids.length)throw Error('Unknown brand');
 salesRows=weighted(total,selected.map((x:any)=>({brandId:x.id,weight:x.weight})));
 }
 const seen=new Set();const rows=method==='sales'?salesRows:method==='percentage'?percentageAllocation(total,allocations):allocations.map((a:any)=>{const p=Math.round(Number(a.amount)*100);if(typeof a.brandId!=='string'||seen.has(a.brandId)||!Number.isSafeInteger(p)||p<=0)throw new Error('Invalid allocation');seen.add(a.brandId);return {...a,p};});
 if(rows.reduce((n:number,a:any)=>n+a.p,0)!==total)throw new Error('Allocations must equal total');
 await tx.execute(sql`INSERT INTO shared_expense_groups(id,description,amount_paise,method,actor) VALUES(${id},${description},${total},${method},${String(req.user.id)})`);
 for(const a of rows)await tx.execute(sql`INSERT INTO shared_expense_allocations(group_id,brand_id,amount_paise) VALUES(${id},${a.brandId},${a.p})`);
 return {success:true,id,allocations:rows.map((a:any)=>({brandId:a.brandId,amount:a.p/100}))};
 }));
 router.get('/finance/accounting',requireSuperAdmin,run(async(req,tx)=>{
 const result=await tx.execute(sql`WITH adj AS (SELECT sale_id,coalesce(sum(amount_paise) FILTER(WHERE kind='return'),0) r,coalesce(sum(amount_paise) FILTER(WHERE kind='refund'),0) f FROM invoice_adjustments GROUP BY sale_id), v AS (SELECT s.brand_id,round(s.total_amount::numeric*100) t,round(coalesce(s.amount_paid,0)::numeric*100) p,coalesce(a.r,0) r,coalesce(a.f,0) f FROM sales s LEFT JOIN adj a ON a.sale_id=s.id), totals AS (SELECT brand_id,sum(t) gross_sales,sum(r) returns,sum(t-r) net_sales,sum(p-f) net_receipts,sum(f) refunds,sum(greatest(0,t-r-p+f)) receivable,sum(greatest(0,p-f-t+r)) customer_credit FROM v GROUP BY brand_id) SELECT b.id,b.name,coalesce(t.gross_sales,0)/100 gross_sales,coalesce(t.returns,0)/100 returns,coalesce(t.net_sales,0)/100 net_sales,coalesce(t.net_receipts,0)/100 net_receipts,coalesce(t.refunds,0)/100 refunds,coalesce(t.receivable,0)/100 receivable,coalesce(t.customer_credit,0)/100 customer_credit,(SELECT coalesce(sum(round(amount::numeric*100)),0)/100 FROM expenses WHERE brand_id=b.id) direct_expenses,(SELECT coalesce(sum(amount_paise),0)/100.0 FROM shared_expense_allocations WHERE brand_id=b.id) shared_expenses,(SELECT coalesce(sum(round(total_amount::numeric*100)),0)/100 FROM purchases WHERE brand_id=b.id) purchases FROM brands b LEFT JOIN totals t ON t.brand_id=b.id ORDER BY b.name`);
 return result.rows;
 }));
 router.get('/finance/summary/:id',requireSuperAdmin,run(async(req,tx)=>{const id=req.params.id;const r=await tx.execute(sql`WITH v AS (SELECT round(s.total_amount::numeric*100) t, round(coalesce(s.amount_paid,0)::numeric*100) p, coalesce(sum(a.amount_paise) FILTER(WHERE a.kind='return'),0) r, coalesce(sum(a.amount_paise) FILTER(WHERE a.kind='refund'),0) f FROM sales s LEFT JOIN invoice_adjustments a ON a.sale_id=s.id WHERE s.brand_id=${id} GROUP BY s.id) SELECT coalesce(sum(t),0)/100 AS gross_sales, coalesce(sum(r),0)/100 AS returns, coalesce(sum(t-r),0)/100 AS net_sales, coalesce(sum(p),0)/100 AS collected, coalesce(sum(f),0)/100 AS refunded, coalesce(sum(greatest(0,t-r-p+f)),0)/100 AS receivable, coalesce(sum(greatest(0,p-f-t+r)),0)/100 AS credit_owed, (SELECT coalesce(sum(amount::numeric),0) FROM expenses WHERE brand_id=${id}) AS expenses, (SELECT coalesce(sum(total_amount::numeric),0) FROM purchases WHERE brand_id=${id}) AS purchases FROM v`);return r.rows[0];}));
}
