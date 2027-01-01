import crypto from 'crypto';
import { db } from '../db/index.js';
import * as schema from '../db/schema.js';

export interface AuditEventInput {
  req?: any;
  user?: any;
  brandId?: string | null;
  category:
    | 'Auth'
    | 'Brand'
    | 'Product'
    | 'Inventory'
    | 'Sales'
    | 'Purchase'
    | 'Customer'
    | 'Supplier'
    | 'Expense'
    | 'Finance'
    | 'UserManagement'
    | 'RoleManagement'
    | 'Settings'
    | 'Backup'
    | 'Reset';
  action: string;
  entityType?: string;
  entityId?: string;
  beforeData?: any;
  afterData?: any;
  details?: string;
}

const redactSensitive = (obj: any): any => {
  if (!obj || typeof obj !== 'object') return obj;
  if (Array.isArray(obj)) return obj.map(redactSensitive);
  const copy: Record<string, any> = {};
  for (const [k, v] of Object.entries(obj)) {
    const lower = k.toLowerCase();
    if (lower.includes('password') || lower.includes('secret') || lower.includes('token')) {
      copy[k] = '[REDACTED]';
    } else if (typeof v === 'string' && v.startsWith('data:image/') && v.length > 300) {
      copy[k] = `[IMAGE ${v.length} bytes]`;
    } else {
      copy[k] = redactSensitive(v);
    }
  }
  return copy;
};

export async function writeAuditLog(event: AuditEventInput, txOrDb: any = db): Promise<void> {
  try {
    const u = event.user || event.req?.user || null;
    const ip =
      event.req?.headers?.['x-forwarded-for']?.toString().split(',')[0].trim() ||
      event.req?.ip ||
      null;
    await txOrDb.insert(schema.auditLogs).values({
      id: `aud_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`,
      userId: u?.id != null ? String(u.id) : null,
      username: u?.username || null,
      userRole: u?.role || null,
      brandId: event.brandId ?? null,
      category: event.category,
      action: event.action,
      entityType: event.entityType || null,
      entityId: event.entityId != null ? String(event.entityId) : null,
      beforeData: event.beforeData !== undefined ? redactSensitive(event.beforeData) : null,
      afterData: event.afterData !== undefined ? redactSensitive(event.afterData) : null,
      details: event.details || null,
      ipAddress: ip,
      createdAt: new Date(),
    });
  } catch (err: any) {
    console.warn('[audit] failed to record audit event:', err?.message || err);
  }
}
