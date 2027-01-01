import { eq } from 'drizzle-orm';
import { db } from '../db/index.js';
import * as schema from '../db/schema.js';

export async function getAllowedBrandIdsForUser(user: any): Promise<Set<string> | null> {
  if (!user) return new Set();
  if (user.role === 'super_admin') return null; // null means unrestricted (all brands)
  try {
    const rows = await db
      .select()
      .from(schema.brandUserAccess)
      .where(eq(schema.brandUserAccess.userId, Number(user.id)));
    return new Set(rows.map((r: any) => String(r.brandId || r.brand_id)));
  } catch {
    return new Set();
  }
}

export const accessGuard = (requireAuth: any) => (req: any, res: any, next: any) => {
  const p = req.path.replace(/\/+$/, '').toLowerCase();
  const root = p.split('/')[1] || '';
  const read = req.method === 'GET';

  const guardedRoots = [
    'sync',
    'products',
    'sales',
    'expenses',
    'purchases',
    'settlements',
    'customers',
    'suppliers',
    'future_orders',
    'brands',
    'my-brands',
    'roles',
    'users',
    'upload',
    'print',
    'business-settings',
    'business',
    'print-templates',
    'printers',
    'print-jobs',
    'audit-logs',
    'inventory',
    'checkout',
    'backups',
    'admin',
    'finance',
  ];
  const guarded = guardedRoots.includes(root) || root.startsWith('nandu_');

  if (root === 'print-jobs' && req.method === 'POST' && /\/(claim|complete|failed|requeue-stale)$/.test(p)) {
    return next();
  }
  if (!guarded) return next();

  requireAuth(req, res, async () => {
    try {
      if (req.user.role === 'super_admin') return next();
      const deny = (msg = 'Not permitted for your account') => res.status(403).json({ error: msg });

      if (root.startsWith('nandu_') || root === 'upload' || root === 'backups' || root === 'admin' || root === 'finance') {
        return deny('Super Admin access required');
      }

      if (!read) {
        // Explicit employee operational routes that enforce brand-level checks inside their own handlers.
        if (root === 'checkout' && req.method === 'POST') return next();
        if (root === 'print' && req.method === 'POST') return next();
        if (root === 'print-jobs' && req.method === 'POST') return next();
        if (root === 'inventory' && req.method === 'POST' && (p === '/inventory/adjust' || p === '/inventory/transfer')) {
          return next();
        }
        // Strictly block product master and brand master modifications for non-Super Admins.
        if (root === 'products') return deny('Only Super Admin can manage product master records');
        if (root === 'brands') return deny('Only Super Admin can manage brands');
        if (root === 'roles' || root === 'users' || root === 'business-settings' || root === 'business') {
          return deny('Super Admin access required');
        }
        // Allow creating a brand-new customer with 0 opening pending balance (not editing/deleting existing).
        if (p === '/customers' && req.method === 'POST') {
          const id = String(req.body?.id || '').trim();
          if (id) {
            const existing = await db.select().from(schema.customers).where(eq(schema.customers.id, id));
            if (existing.length > 0) return deny('Only Super Admin can edit existing customers');
          }
          if (req.body) req.body.pendingBalance = 0;
          return next();
        }
        // Allow authorized staff to create brand-scoped purchases/expenses (validated against brand access).
        if ((p === '/purchases' || p === '/expenses') && req.method === 'POST') {
          const brandId = String(req.body?.brandId || 'amfp');
          const allowed = await getAllowedBrandIdsForUser(req.user);
          if (allowed && !allowed.has(brandId)) {
            return deny('You do not have access to this brand');
          }
          return next();
        }
        return deny();
      }

      if (['settlements', 'users', 'print-jobs', 'audit-logs'].includes(root)) {
        return deny('Super Admin access required');
      }

      const allowed = await getAllowedBrandIdsForUser(req.user);
      const ok = allowed || new Set<string>();
      const keepByBrand = (rows: any[]) => rows.filter((r) => ok.has(String(r?.brandId || r?.brand_id || '')));
      const keepBrands = (rows: any[]) => rows.filter((r) => ok.has(String(r?.id || '')));

      const originalJson = res.json.bind(res);
      res.json = (d: any) => {
        if (root === 'brands' && Array.isArray(d)) d = keepBrands(d);
        if (['products', 'sales', 'expenses', 'purchases', 'future_orders'].includes(root) && Array.isArray(d)) {
          d = keepByBrand(d);
        }
        if (root === 'inventory' && Array.isArray(d)) {
          d = keepByBrand(d);
        }
        if (root === 'sync' && d && typeof d === 'object') {
          d = {
            ...d,
            settlements: [],
            auditLogs: [],
            brands: keepBrands(d.brands || []),
            allowedBrandIds: [...ok],
            users: (d.users || []).filter((u: any) => String(u.id) === String(req.user.id)),
          };
          for (const k of ['products', 'sales', 'expenses', 'purchases', 'futureOrders', 'stockMovements']) {
            if (Array.isArray(d[k])) d[k] = keepByBrand(d[k]);
          }
        }
        return originalJson(d);
      };
      next();
    } catch {
      res.status(500).json({ error: 'Permission check failed' });
    }
  });
};
