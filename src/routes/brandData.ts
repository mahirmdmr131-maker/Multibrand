import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import bcrypt from 'bcryptjs';
import { eq, sql } from 'drizzle-orm';
import { weighted } from '../finance/weighted.mjs';
import { percentageAllocation } from '../finance/percentage.js';
import { db, isPostgresConfigured } from '../db/index.js';
import * as s from '../db/schema.js';
import { writeAuditLog } from './audit.js';

const BACKUP_DIR = path.resolve(process.cwd(), 'backups');

const ensureBackupDir = () => {
  if (!fs.existsSync(BACKUP_DIR)) {
    fs.mkdirSync(BACKUP_DIR, { recursive: true, mode: 0o700 });
  }
};

export const safeBackupPath = (filename: string): string => {
  const clean = path.basename(String(filename || ''));
  if (!/^[a-zA-Z0-9._-]+\.json$/.test(clean)) {
    throw new Error('Invalid backup filename');
  }
  const resolved = path.resolve(BACKUP_DIR, clean);
  if (!resolved.startsWith(BACKUP_DIR + path.sep)) {
    throw new Error('Invalid backup path');
  }
  return resolved;
};

export const sha256Of = (content: string) =>
  crypto.createHash('sha256').update(content).digest('hex');

const cents = (v: any) => Math.round((Number(v) || 0) * 100);

const VALID_ACCOUNTS = new Set([
  'cash',
  'bank',
  'receivable',
  'inventory',
  'payable',
  'tax',
  'equity',
  'sales',
  'other_income',
  'cogs',
  'expense',
  'clearing',
  'accrued_expense',
]);

const validateImageDataUrl = (value: unknown, label: string, maxLen = 700_000): string | null => {
  if (!value) return null;
  const str = String(value);
  if (str.length > maxLen || !/^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/.test(str)) {
    return `${label} must be a PNG, JPEG, or WebP image under ${Math.round(maxLen / 1400)} KB`;
  }
  return null;
};

export async function createServerSnapshot(brandId: string | 'all', actor: string): Promise<{
  filename: string;
  sizeBytes: number;
  checksum: string;
  createdAt: string;
  scope: string;
}> {
  ensureBackupDir();
  const payload: any = {
    version: 2,
    scope: brandId,
    createdAt: new Date().toISOString(),
    createdBy: actor,
  };

  if (brandId === 'all') {
    payload.brands = await db.select().from(s.brands);
    payload.products = await db.select().from(s.products);
    payload.customers = await db.select().from(s.customers);
    payload.suppliers = await db.select().from(s.suppliers);
    payload.sales = await db.select().from(s.sales);
    payload.expenses = await db.select().from(s.expenses);
    payload.purchases = await db.select().from(s.purchases);
    payload.futureOrders = await db.select().from(s.futureOrders);
    payload.adjustments = await db.select().from(s.invoiceAdjustments);
    payload.sequences = await db.select().from(s.brandInvoiceSequences);
    payload.checkoutGroups = await db.select().from(s.checkoutGroups);
    payload.paymentAllocations = await db.select().from(s.paymentAllocations);
    payload.sharedExpenseGroups = await db.select().from(s.sharedExpenseGroups);
    payload.sharedExpenseAllocations = await db.select().from(s.sharedExpenseAllocations);
    payload.journal = await db.select().from(s.accountingJournal);
    payload.stockMovements = await db.select().from(s.stockMovements);
    payload.inventoryTransfers = await db.select().from(s.inventoryTransfers);
    payload.auditLogs = await db.select().from(s.auditLogs);
  } else {
    const [brand] = await db.select().from(s.brands).where(eq(s.brands.id, brandId));
    if (!brand) throw new Error('Unknown brand');
    payload.brand = brand;
    payload.products = await db.select().from(s.products).where(eq(s.products.brandId, brandId));
    const sales = await db.select().from(s.sales).where(eq(s.sales.brandId, brandId));
    payload.sales = sales;
    const saleIds = new Set(sales.map((x: any) => x.id));
    payload.expenses = await db.select().from(s.expenses).where(eq(s.expenses.brandId, brandId));
    payload.purchases = await db.select().from(s.purchases).where(eq(s.purchases.brandId, brandId));
    payload.futureOrders = await db.select().from(s.futureOrders).where(eq(s.futureOrders.brandId, brandId));
    const allAdj = await db.select().from(s.invoiceAdjustments);
    payload.adjustments = allAdj.filter((a: any) => saleIds.has(a.saleId || a.sale_id));
    payload.sequences = await db.select().from(s.brandInvoiceSequences).where(eq(s.brandInvoiceSequences.brandId, brandId));
    payload.sharedExpenseAllocations = await db.select().from(s.sharedExpenseAllocations).where(eq(s.sharedExpenseAllocations.brandId, brandId));
    payload.journal = await db.select().from(s.accountingJournal).where(eq(s.accountingJournal.brandId, brandId));
    payload.stockMovements = await db.select().from(s.stockMovements).where(eq(s.stockMovements.brandId, brandId));
  }

  const json = JSON.stringify(payload, null, 2);
  const checksum = sha256Of(json);
  const wrapper = JSON.stringify({ checksum, ...payload }, null, 2);
  const safeScope = String(brandId).replace(/[^a-zA-Z0-9_-]/g, '_');
  const filename = `billingam-${safeScope}-${Date.now()}.json`;
  const target = safeBackupPath(filename);
  fs.writeFileSync(target, wrapper, { flag: 'wx', mode: 0o600 });
  return {
    filename,
    sizeBytes: Buffer.byteLength(wrapper, 'utf8'),
    checksum,
    createdAt: payload.createdAt,
    scope: brandId,
  };
}

export function brandDataRoutes(router: any, requireSuperAdmin: any) {
  const run = (fn: (req: any, tx: any) => Promise<any>) => async (req: any, res: any) => {
    try {
      const result = isPostgresConfigured
        ? await db.transaction(async (tx) => {
            await tx.execute(sql`SELECT pg_advisory_xact_lock(728413)`);
            return fn(req, tx);
          })
        : await fn(req, db);
      res.json(result);
    } catch (e: any) {
      res.status(400).json({ error: e.message || 'Operation failed' });
    }
  };

  // Validate brand creation & edits (logo, QR, signature, unique invoice prefix)
  const validBrand = async (req: any, res: any, next: any) => {
    try {
      const { id, name, config, status } = req.body || {};
      const target = String(req.params.id || id || '').trim();
      if (!String(name || '').trim()) {
        return res.status(400).json({ error: 'Brand name is required' });
      }
      const prefix = String(config?.prefix || '').toUpperCase().trim();
      if (!/^[A-Z0-9]{1,8}$/.test(prefix)) {
        return res.status(400).json({ error: 'Invoice prefix must be 1–8 capital letters or digits' });
      }
      if (status && !['active', 'inactive', 'archived'].includes(status)) {
        return res.status(400).json({ error: 'Invalid brand status' });
      }
      const logoErr = validateImageDataUrl(config?.logo, 'Logo');
      if (logoErr) return res.status(400).json({ error: logoErr });
      const qrErr = validateImageDataUrl(config?.upiQrImage, 'UPI QR image');
      if (qrErr) return res.status(400).json({ error: qrErr });
      const sigErr = validateImageDataUrl(config?.authorizedSignature, 'Authorized signature', 400_000);
      if (sigErr) return res.status(400).json({ error: sigErr });

      const all = await db.select().from(s.brands);
      if (all.some((b: any) => b.id !== target && String(b.config?.prefix || '').toUpperCase() === prefix)) {
        return res.status(409).json({ error: 'Another brand already uses this invoice prefix' });
      }

      if (req.body.config) {
        req.body.config = { ...req.body.config, prefix };
      }
      next();
    } catch {
      res.status(500).json({ error: 'Could not validate brand configuration' });
    }
  };

  router.post('/brands', requireSuperAdmin, validBrand);
  router.put('/brands/:id', requireSuperAdmin, validBrand);

  const reauth = async (req: any, res: any, next: any) => {
    const pwd = String(req.body?.password || '');
    if (!pwd || !(await bcrypt.compare(pwd, req.user.passwordHash))) {
      return res.status(403).json({ error: 'Password verification failed' });
    }
    next();
  };

  // Issued invoices are corrected by reversal/return/refund, never edited or hard-deleted.
  const lockedSale = async (req: any, res: any, next: any) => {
    try {
      const id = String(req.params.id || req.body?.id || '');
      if (!id) return next();
      const [row] = await db.select().from(s.sales).where(eq(s.sales.id, id));
      if (row) {
        return res.status(409).json({ error: 'Issued invoices are locked. Record a return, refund, or cancellation reversal.' });
      }
      next();
    } catch {
      res.status(500).json({ error: 'Could not verify invoice lock status' });
    }
  };
  router.post('/sales', lockedSale);
  router.put('/sales/:id', lockedSale);
  router.delete('/sales/:id', lockedSale);

  // Move expense/purchase to another brand (Super Admin only + audited)
  router.put(
    '/finance/assign/:table/:row',
    requireSuperAdmin,
    run(async (req, tx) => {
      const map: Record<string, any> = { expenses: s.expenses, purchases: s.purchases };
      const t = map[req.params.table];
      if (!t) throw new Error('Only expenses or purchases can be reassigned');
      const targetBrandId = String(req.body?.brandId || '').trim();
      const [brand] = await tx.select().from(s.brands).where(eq(s.brands.id, targetBrandId));
      if (!brand) throw new Error('Target brand not found');
      const [before] = await tx.select().from(t).where(eq(t.id, req.params.row));
      if (!before) throw new Error('Record not found');
      const [updated] = await tx.update(t).set({ brandId: targetBrandId }).where(eq(t.id, req.params.row)).returning();
      await writeAuditLog(
        {
          req,
          brandId: targetBrandId,
          category: 'Finance',
          action: 'Reassign Brand',
          entityType: req.params.table,
          entityId: req.params.row,
          beforeData: { brandId: before.brandId },
          afterData: { brandId: targetBrandId },
          details: `Moved ${req.params.table} record ${req.params.row} to brand ${brand.name}`,
        },
        tx
      );
      return updated;
    })
  );

  // Balanced double-entry accounting journal
  router.post(
    '/finance/journal',
    requireSuperAdmin,
    run(async (req, tx) => {
      const { id, brandId, date, source, description, debit, credit, amount, supplierId } = req.body || {};
      const p = cents(amount);
      if (
        !Number.isSafeInteger(p) ||
        p <= 0 ||
        ![id, brandId, date, source, description, debit, credit].every((x) => typeof x === 'string' && x.trim()) ||
        !/^\d{4}-\d{2}-\d{2}$/.test(date)
      ) {
        throw new Error('Invalid journal entry');
      }
      if (!VALID_ACCOUNTS.has(debit) || !VALID_ACCOUNTS.has(credit) || debit === credit) {
        throw new Error('Invalid or identical debit/credit accounts');
      }
      if ((debit === 'payable' || credit === 'payable') && !supplierId) {
        throw new Error('Supplier ID is required for payable entries');
      }
      const [brand] = await tx.select().from(s.brands).where(eq(s.brands.id, brandId));
      if (!brand) throw new Error('Unknown brand');

      const [entry] = await tx
        .insert(s.accountingJournal)
        .values({
          id: String(id),
          brandId: String(brandId),
          postingDate: String(date),
          sourceRef: String(source).trim(),
          description: String(description).trim(),
          actor: String(req.user.id),
          debitAccount: String(debit),
          creditAccount: String(credit),
          amountPaise: p,
          supplierId: supplierId ? String(supplierId) : null,
          createdAt: new Date(),
        })
        .returning();

      await writeAuditLog(
        {
          req,
          brandId: String(brandId),
          category: 'Finance',
          action: 'Journal Entry Posted',
          entityType: 'accounting_journal',
          entityId: entry.id,
          afterData: entry,
          details: `${debit} / ${credit} ₹${(p / 100).toFixed(2)} — ${description}`,
        },
        tx
      );
      return entry;
    })
  );

  // Ledger / Trial balance / P&L / Supplier payables (works in PG & memory)
  router.get(
    '/finance/ledger/:id',
    requireSuperAdmin,
    run(async (req, tx) => {
      const id = String(req.params.id);
      const allEntries = await tx.select().from(s.accountingJournal);
      const entries = id === 'all' ? allEntries : allEntries.filter((e: any) => e.brandId === id);

      const acctMap = new Map<string, { account: string; debit: number; credit: number }>();
      const supplierMap = new Map<string, number>();

      for (const e of entries) {
        const amt = Number(e.amountPaise || 0);
        const dr = acctMap.get(e.debitAccount) || { account: e.debitAccount, debit: 0, credit: 0 };
        dr.debit += amt;
        acctMap.set(e.debitAccount, dr);

        const cr = acctMap.get(e.creditAccount) || { account: e.creditAccount, debit: 0, credit: 0 };
        cr.credit += amt;
        acctMap.set(e.creditAccount, cr);

        if (e.supplierId) {
          if (e.creditAccount === 'payable') supplierMap.set(e.supplierId, (supplierMap.get(e.supplierId) || 0) + amt);
          if (e.debitAccount === 'payable') supplierMap.set(e.supplierId, (supplierMap.get(e.supplierId) || 0) - amt);
        }
      }

      const trialBalance = [...acctMap.values()]
        .sort((a, b) => a.account.localeCompare(b.account))
        .map((r) => ({ account: r.account, debit: r.debit / 100, credit: r.credit / 100 }));
      const suppliers = [...supplierMap.entries()].map(([supplier_id, p]) => ({
        supplier_id,
        payable: p / 100,
      }));
      const net = (a: string) =>
        trialBalance.filter((r) => r.account === a).reduce((n, r) => n + r.credit - r.debit, 0);

      return {
        basis: 'Posted manual and automatic journal entries',
        trialBalance,
        suppliers,
        entries,
        sales: net('sales'),
        cogs: -net('cogs'),
        grossProfit: net('sales') + net('cogs'),
        netProfit: net('sales') + net('cogs') + net('other_income') + net('expense'),
      };
    })
  );

  // Unreconciled electronic payments
  router.get(
    '/finance/bank-pending',
    requireSuperAdmin,
    run(async (_req, tx) => {
      const entries = await tx.select().from(s.accountingJournal);
      const matches = await tx.select().from(s.bankMatches);
      const matched = new Set(matches.map((m: any) => m.journalId));
      return entries.filter(
        (j: any) =>
          !matched.has(j.id) &&
          String(j.id).startsWith('auto:') &&
          (j.debitAccount === 'clearing' || j.creditAccount === 'clearing')
      );
    })
  );

  router.post(
    '/finance/bank-match',
    requireSuperAdmin,
    run(async (req, tx) => {
      const { journalId, accountRef, statementRef, date, amount } = req.body || {};
      const p = cents(amount);
      if (
        ![journalId, accountRef, statementRef, date].every((x) => typeof x === 'string' && x.trim()) ||
        !Number.isSafeInteger(p) ||
        p <= 0
      ) {
        throw new Error('Invalid bank statement match');
      }
      const [j] = await tx.select().from(s.accountingJournal).where(eq(s.accountingJournal.id, String(journalId)));
      if (!j || Number(j.amountPaise) !== p) {
        throw new Error('Statement amount must match journal entry exactly');
      }
      await tx.insert(s.bankMatches).values({
        journalId: String(journalId),
        accountRef: String(accountRef).trim(),
        statementRef: String(statementRef).trim(),
        statementDate: String(date),
        amountPaise: p,
        actor: String(req.user.id),
        createdAt: new Date(),
      });
      const incoming = j.debitAccount === 'clearing';
      await tx.insert(s.accountingJournal).values({
        id: `auto:bank-match:${journalId}`,
        brandId: j.brandId,
        postingDate: String(date),
        sourceRef: String(statementRef).trim(),
        description: `Bank statement match (${accountRef})`,
        actor: String(req.user.id),
        debitAccount: incoming ? 'bank' : 'clearing',
        creditAccount: incoming ? 'clearing' : 'bank',
        amountPaise: p,
        createdAt: new Date(),
      });
      await writeAuditLog(
        {
          req,
          brandId: j.brandId,
          category: 'Finance',
          action: 'Bank Statement Matched',
          entityType: 'bank_matches',
          entityId: String(journalId),
          details: `Matched statement ref ${statementRef} (₹${(p / 100).toFixed(2)})`,
        },
        tx
      );
      return { success: true };
    })
  );

  // Statutory Tax Register organized by Legal Entity / GSTIN
  router.get(
    '/finance/tax-register',
    requireSuperAdmin,
    run(async (req, tx) => {
      const from = String(req.query.from || '');
      const to = String(req.query.to || '');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to) || from > to) {
        throw new Error('Invalid date period (YYYY-MM-DD)');
      }
      const sales = await tx.select().from(s.sales);
      const adj = await tx.select().from(s.invoiceAdjustments);
      const saleById = new Map<string, any>(sales.map((x: any) => [x.id, x]));

      const invoices = sales
        .filter((x: any) => {
          const d = String(x.date || '').slice(0, 10);
          return d >= from && d <= to;
        })
        .map((x: any) => {
          const snap: any = x.businessSnapshot || {};
          const gstin = snap.gst || 'UNREGISTERED';
          const legalEntity = snap.legalEntity || snap.name || x.brandId;
          const total = Number(x.totalAmount || 0);
          const tax = Number(x.taxAmount || 0);
          return {
            brand_id: x.brandId,
            legal_entity: legalEntity,
            gstin,
            invoice_number: x.invoiceNumber,
            date: String(x.date || '').slice(0, 10),
            status: x.status || 'Issued',
            customer_name: x.customerName,
            taxable_value: Number((total - tax).toFixed(2)),
            tax_amount: Number(tax.toFixed(2)),
            total_amount: Number(total.toFixed(2)),
          };
        })
        .sort((a: any, b: any) => a.gstin.localeCompare(b.gstin) || a.date.localeCompare(b.date) || a.invoice_number.localeCompare(b.invoice_number));

      const groupedByGstin: Record<string, any> = {};
      for (const inv of invoices) {
        const key = `${inv.legal_entity}::${inv.gstin}`;
        if (!groupedByGstin[key]) {
          groupedByGstin[key] = {
            legalEntity: inv.legal_entity,
            gstin: inv.gstin,
            invoiceCount: 0,
            taxableValue: 0,
            taxAmount: 0,
            totalAmount: 0,
          };
        }
        groupedByGstin[key].invoiceCount += 1;
        groupedByGstin[key].taxableValue += inv.taxable_value;
        groupedByGstin[key].taxAmount += inv.tax_amount;
        groupedByGstin[key].totalAmount += inv.total_amount;
      }

      const adjustments = adj
        .filter((a: any) => {
          const d = a.createdAt ? new Date(a.createdAt).toISOString().slice(0, 10) : '';
          return (a.kind === 'return' || a.kind === 'cancellation') && d >= from && d <= to;
        })
        .map((a: any) => {
          const sale = saleById.get(a.saleId);
          return {
            ...a,
            brand_id: sale?.brandId,
            invoice_number: sale?.invoiceNumber,
            gstin: sale?.businessSnapshot?.gst || 'UNREGISTERED',
          };
        });

      return {
        basis: 'Draft outward invoice register grouped by legal entity / GSTIN; verify credit notes and tax classification before statutory filing',
        period: { from, to },
        summaryByEntity: Object.values(groupedByGstin),
        invoices,
        adjustments,
      };
    })
  );

  router.get(
    '/finance/allocation-brands',
    requireSuperAdmin,
    run(async (_req, tx) => {
      const rows = await tx.select().from(s.brands);
      return rows.map((b: any) => ({ id: b.id, name: b.name, status: b.status || 'active' }));
    })
  );

  // Shared Expense Allocation: equal | percentage | sales | custom
  router.post(
    '/finance/shared-expense',
    requireSuperAdmin,
    run(async (req, tx) => {
      const { id, description, amount, method, allocations, from, to } = req.body || {};
      const total = cents(amount);
      if (
        typeof id !== 'string' ||
        !id.trim() ||
        typeof description !== 'string' ||
        !description.trim() ||
        !Number.isSafeInteger(total) ||
        total <= 0 ||
        !['equal', 'percentage', 'sales', 'custom'].includes(method) ||
        !Array.isArray(allocations) ||
        !allocations.length
      ) {
        throw new Error('Invalid shared expense parameters');
      }

      const allBrands = await tx.select().from(s.brands);
      const validBrandIds = new Set(allBrands.map((b: any) => b.id));
      const ids = allocations.map((a: any) => String(a?.brandId || ''));
      if (new Set(ids).size !== ids.length || ids.some((x) => !validBrandIds.has(x))) {
        throw new Error('Duplicate or unknown brand in allocations');
      }

      let rows: { brandId: string; p: number }[] = [];
      if (method === 'equal') {
        const count = ids.length;
        const base = Math.floor(total / count);
        let rem = total - base * count;
        rows = ids.map((brandId) => {
          const extra = rem > 0 ? 1 : 0;
          if (rem > 0) rem -= 1;
          return { brandId, p: base + extra };
        });
      } else if (method === 'percentage') {
        rows = percentageAllocation(total, allocations).map((r) => ({ brandId: r.brandId, p: r.p }));
      } else if (method === 'sales') {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(String(from || '')) || !/^\d{4}-\d{2}-\d{2}$/.test(String(to || '')) || from > to) {
          throw new Error('Valid sales period (from/to YYYY-MM-DD) is required');
        }
        const sales = await tx.select().from(s.sales);
        const adj = await tx.select().from(s.invoiceAdjustments);
        const returnsBySale = new Map<string, number>();
        for (const a of adj) {
          if (a.kind === 'return' || a.kind === 'cancellation') {
            returnsBySale.set(a.saleId, (returnsBySale.get(a.saleId) || 0) + Number(a.amountPaise || 0));
          }
        }
        const weightMap = new Map<string, number>(ids.map((bid) => [bid, 0]));
        for (const sale of sales) {
          const d = String(sale.date || '').slice(0, 10);
          if (d >= from && d <= to && weightMap.has(sale.brandId)) {
            const net = Math.max(0, cents(sale.totalAmount) - (returnsBySale.get(sale.id) || 0));
            weightMap.set(sale.brandId, (weightMap.get(sale.brandId) || 0) + net);
          }
        }
        rows = weighted(
          total,
          ids.map((brandId) => ({ brandId, weight: weightMap.get(brandId) || 0 }))
        );
      } else {
        rows = allocations.map((a: any) => {
          const p = cents(a.amount);
          if (!Number.isSafeInteger(p) || p <= 0) throw new Error('Custom allocation amounts must be positive');
          return { brandId: String(a.brandId), p };
        });
      }

      if (rows.reduce((n, r) => n + r.p, 0) !== total) {
        throw new Error('Allocated amounts must equal total shared expense');
      }

      await tx.insert(s.sharedExpenseGroups).values({
        id: String(id),
        description: String(description).trim(),
        amountPaise: total,
        method,
        actor: String(req.user.id),
        createdAt: new Date(),
      });

      const postingDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
      for (const r of rows) {
        await tx.insert(s.sharedExpenseAllocations).values({
          groupId: String(id),
          brandId: r.brandId,
          amountPaise: r.p,
        });
        await tx.insert(s.accountingJournal).values({
          id: `auto:shared:${id}:${r.brandId}`,
          brandId: r.brandId,
          postingDate,
          sourceRef: String(id),
          description: `Shared expense (${method}): ${description.trim()}`,
          actor: String(req.user.id),
          debitAccount: 'expense',
          creditAccount: 'accrued_expense',
          amountPaise: r.p,
          createdAt: new Date(),
        });
      }

      await writeAuditLog(
        {
          req,
          category: 'Finance',
          action: 'Shared Expense Allocated',
          entityType: 'shared_expense_groups',
          entityId: String(id),
          afterData: { description, total: total / 100, method, allocations: rows },
          details: `Allocated ₹${(total / 100).toFixed(2)} via ${method} across ${rows.length} brand(s)`,
        },
        tx
      );

      return {
        success: true,
        id,
        method,
        total: total / 100,
        allocations: rows.map((r) => ({ brandId: r.brandId, amount: r.p / 100 })),
      };
    })
  );

  // List shared expense allocation history
  router.get(
    '/finance/shared-expenses',
    requireSuperAdmin,
    run(async (_req, tx) => {
      const groups = await tx.select().from(s.sharedExpenseGroups);
      const allocs = await tx.select().from(s.sharedExpenseAllocations);
      return groups.map((g: any) => ({
        ...g,
        amount: Number(g.amountPaise || 0) / 100,
        allocations: allocs
          .filter((a: any) => a.groupId === g.id)
          .map((a: any) => ({ brandId: a.brandId, amount: Number(a.amountPaise || 0) / 100 })),
      }));
    })
  );

  // All-brand accounting overview
  router.get(
    '/finance/accounting',
    requireSuperAdmin,
    run(async (_req, tx) => {
      const brands = await tx.select().from(s.brands);
      const sales = await tx.select().from(s.sales);
      const adj = await tx.select().from(s.invoiceAdjustments);
      const expenses = await tx.select().from(s.expenses);
      const shared = await tx.select().from(s.sharedExpenseAllocations);
      const purchases = await tx.select().from(s.purchases);

      const retBySale = new Map<string, number>();
      const refBySale = new Map<string, number>();
      for (const a of adj) {
        if (a.kind === 'return' || a.kind === 'cancellation') {
          retBySale.set(a.saleId, (retBySale.get(a.saleId) || 0) + Number(a.amountPaise || 0));
        }
        if (a.kind === 'refund') {
          refBySale.set(a.saleId, (refBySale.get(a.saleId) || 0) + Number(a.amountPaise || 0));
        }
      }

      return brands
        .map((b: any) => {
          const bSales = sales.filter((x: any) => x.brandId === b.id);
          let gross = 0, returns = 0, paid = 0, refunds = 0, tax = 0, discounts = 0, receivable = 0, credit = 0;
          for (const x of bSales) {
            const t = cents(x.totalAmount);
            const p = cents(x.amountPaid);
            const r = retBySale.get(x.id) || 0;
            const f = refBySale.get(x.id) || 0;
            gross += t;
            returns += r;
            paid += p;
            refunds += f;
            tax += cents(x.taxAmount);
            discounts += cents(x.discountAmount);
            receivable += Math.max(0, t - r - p + f);
            credit += Math.max(0, p - f - t + r);
          }
          const directExp = expenses
            .filter((e: any) => e.brandId === b.id)
            .reduce((n: number, e: any) => n + cents(e.amount), 0);
          const sharedExp = shared
            .filter((sh: any) => sh.brandId === b.id)
            .reduce((n: number, sh: any) => n + Number(sh.amountPaise || 0), 0);
          const purch = purchases
            .filter((pu: any) => pu.brandId === b.id)
            .reduce((n: number, pu: any) => n + cents(pu.totalAmount), 0);
          const netSales = gross - returns;
          const totalExpenses = directExp + sharedExp;
          return {
            id: b.id,
            name: b.name,
            status: b.status || 'active',
            gross_sales: gross / 100,
            returns: returns / 100,
            net_sales: netSales / 100,
            discounts: discounts / 100,
            tax_collected: tax / 100,
            net_receipts: (paid - refunds) / 100,
            refunds: refunds / 100,
            receivable: receivable / 100,
            customer_credit: credit / 100,
            direct_expenses: directExp / 100,
            shared_expenses: sharedExp / 100,
            purchases: purch / 100,
            net_profit_estimate: (netSales - totalExpenses - purch) / 100,
          };
        })
        .sort((a: any, b: any) => a.name.localeCompare(b.name));
    })
  );

  router.get(
    '/finance/summary/:id',
    requireSuperAdmin,
    run(async (req, tx) => {
      const id = String(req.params.id);
      const sales = (await tx.select().from(s.sales)).filter((x: any) => id === 'all' || x.brandId === id);
      const adj = await tx.select().from(s.invoiceAdjustments);
      const expenses = (await tx.select().from(s.expenses)).filter((x: any) => id === 'all' || x.brandId === id);
      const purchases = (await tx.select().from(s.purchases)).filter((x: any) => id === 'all' || x.brandId === id);

      const retBySale = new Map<string, number>();
      const refBySale = new Map<string, number>();
      for (const a of adj) {
        if (a.kind === 'return' || a.kind === 'cancellation') {
          retBySale.set(a.saleId, (retBySale.get(a.saleId) || 0) + Number(a.amountPaise || 0));
        }
        if (a.kind === 'refund') {
          refBySale.set(a.saleId, (refBySale.get(a.saleId) || 0) + Number(a.amountPaise || 0));
        }
      }
      let gross = 0, returns = 0, collected = 0, refunded = 0, receivable = 0, credit = 0;
      for (const x of sales) {
        const t = cents(x.totalAmount);
        const p = cents(x.amountPaid);
        const r = retBySale.get(x.id) || 0;
        const f = refBySale.get(x.id) || 0;
        gross += t;
        returns += r;
        collected += p;
        refunded += f;
        receivable += Math.max(0, t - r - p + f);
        credit += Math.max(0, p - f - t + r);
      }
      return {
        gross_sales: gross / 100,
        returns: returns / 100,
        net_sales: (gross - returns) / 100,
        collected: collected / 100,
        refunded: refunded / 100,
        receivable: receivable / 100,
        credit_owed: credit / 100,
        expenses: expenses.reduce((n: number, e: any) => n + cents(e.amount), 0) / 100,
        purchases: purchases.reduce((n: number, pu: any) => n + cents(pu.totalAmount), 0) / 100,
      };
    })
  );

  // Guarded restore/reset placeholders — real protected reset is at POST /api/admin/reset
  router.post('/finance/restore/:id', requireSuperAdmin, reauth, (_req: any, res: any) =>
    res.status(409).json({
      error: 'Use Server Backups to export verified snapshots. Direct destructive restore requires offline pg_restore verification to prevent cross-brand corruption.',
    })
  );
  router.post('/finance/reset/:id', requireSuperAdmin, reauth, (_req: any, res: any) =>
    res.status(409).json({
      error: 'Use POST /api/admin/reset with scope, pre-reset backup, and confirmation phrase.',
    })
  );
}
