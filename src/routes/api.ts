import { Router } from 'express';
import { db, getPostgresStatus, isPostgresConfigured } from '../db/index.js';
import * as schema from '../db/schema.js';
import { eq, and, sql } from 'drizzle-orm';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import net from 'net';

import { accessGuard, getAllowedBrandIdsForUser } from './guard.js';
import { brandDataRoutes, createServerSnapshot, safeBackupPath, sha256Of } from './brandData.js';
import { writeAuditLog } from './audit.js';
import { billTotals } from '../../utils/totals.js';
const router = Router();
const BACKUP_DIR = path.resolve(process.cwd(), 'backups');
const ALLOWED_UPLOAD_EXT = new Set(['.png', '.jpg', '.jpeg', '.webp', '.pdf', '.json', '.csv']);
let checkoutMutex: Promise<any> = Promise.resolve();
const withCheckoutLock = async <T>(fn: () => Promise<T>): Promise<T> => {
  const prev = checkoutMutex;
  let release!: () => void;
  checkoutMutex = new Promise<void>((res) => { release = res; });
  await prev;
  try {
    return await fn();
  } finally {
    release();
  }
};
const cents = (n: any) => Math.round((Number(n) || 0) * 100);
const isNonStockProduct = (p: any): boolean => {
  if (!p) return true;
  if (typeof p.trackStock === 'boolean') return !p.trackStock;
  return p.productType === 'Service' || p.productType === 'Software';
};
const getFinancialYearCode = (dateStr: string, startMonth = 4) => {
  const year = Number(dateStr.slice(0, 4));
  const month = Number(dateStr.slice(5, 7));
  const fyStart = month < startMonth ? year - 1 : year;
  return String(fyStart).slice(-2) + String(fyStart + 1).slice(-2);
};
const envSecret = process.env.JWT_SECRET?.trim();
export const JWT_SECRET =
  envSecret && envSecret.length >= 32
    ? envSecret
    : crypto.randomBytes(32).toString('hex');
if (!envSecret || envSecret.length < 32) {
  process.env.JWT_SECRET = JWT_SECRET;
  console.warn('[AI Studio] JWT_SECRET not configured — using an ephemeral runtime secret. Set JWT_SECRET in production.');
}

// Authenticate against the current server-side account on every request.
export const requireAuth = async (req: any, res: any, next: any) => {
  try {
    const token = req.headers.authorization?.match(/^Bearer (.+)$/)?.[1];
    if (!token) return res.status(401).json({error:'Authentication required'});
    const decoded: any = jwt.verify(token, JWT_SECRET, {algorithms:['HS256']});
    const id = Number(decoded.id);
    if (!Number.isInteger(id)) return res.status(401).json({error:'Invalid account'});
    const [user] = await db.select().from(schema.users).where(eq(schema.users.id,id));
    if (!user || user.isActive === false || user.isLocked) return res.status(403).json({error:'Account disabled'});
    req.user = user; next();
  } catch { return res.status(401).json({error:'Invalid or expired authentication'}); }
};

// Strict authentication for destructive/security-sensitive operations.
// Unlike requireAuth(), this never falls back to a LAN guest identity.
export const requireSuperAdmin = async (req: any, res: any, next: any) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Authentication required' });
  }

  const token = authHeader.slice('Bearer '.length).trim();
  try {
    const decoded: any = jwt.verify(token, JWT_SECRET, {algorithms:['HS256']});
    const userId = Number(decoded?.id);
    if (!Number.isInteger(userId)) return res.status(403).json({ error: 'Super Admin access required' });

    const rows = await db.select().from(schema.users).where(eq(schema.users.id, userId));
    const user = rows[0];
    if (!user || user.role !== 'super_admin' || user.isActive === false || user.isLocked) {
      return res.status(403).json({ error: 'Super Admin access required' });
    }

    req.user = user;
    next();
  } catch {
    return res.status(401).json({ error: 'Invalid or expired authentication token' });
  }
};

router.use(accessGuard(requireAuth));
brandDataRoutes(router,requireSuperAdmin);

// PostgreSQL Live Health & Connection Status Route (Super Admin only)
router.get('/postgres-status', requireSuperAdmin, async (_req, res) => {
  try {
    const status = await getPostgresStatus();
    res.json(status);
  } catch (err: any) {
    res.status(500).json({
      configured: false,
      connected: false,
      error: err.message || 'Error checking PostgreSQL status'
    });
  }
});

router.post('/postgres-test', requireSuperAdmin, async (_req, res) => {
  try {
    const status = await getPostgresStatus();
    res.json(status);
  } catch (err: any) {
    res.status(500).json({
      configured: false,
      connected: false,
      error: err.message || 'Error testing PostgreSQL connection'
    });
  }
});

const ALLOWED_PRINTER_PORTS = new Set([9100, 9101, 9102, 515, 631]);
const isPrivateLanIpv4 = (host: string): boolean => {
  const m = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!m) return false;
  const octets = m.slice(1).map(Number);
  if (octets.some((o) => o < 0 || o > 255)) return false;
  const [a, b] = octets;
  if (a === 10) return true;
  if (a === 192 && b === 168) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  return false;
};

// Centralized Thermal Printing Endpoint (Authenticated + restricted to LAN printers)
router.post('/print', requireAuth, async (req, res) => {
  try {
    const { ip, port, data } = req.body || {};
    if (!ip || !data) {
      return res.status(400).json({ error: 'IP address and base64 print data are required.' });
    }
    const cleanIp = String(ip).trim();
    const allowlist = new Set(
      (process.env.ALLOWED_PRINTER_HOSTS || '')
        .split(',')
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean)
    );
    if (!isPrivateLanIpv4(cleanIp) && !allowlist.has(cleanIp.toLowerCase())) {
      return res.status(400).json({ error: 'Printer host must be a private LAN IPv4 address (or explicitly allowlisted).' });
    }
    const cleanPort = Number(port) || 9100;
    if (!Number.isInteger(cleanPort) || !ALLOWED_PRINTER_PORTS.has(cleanPort)) {
      return res.status(400).json({ error: 'Printer port must be one of: 9100, 9101, 9102, 515, or 631.' });
    }

    const buffer = Buffer.from(String(data), 'base64');
    if (buffer.length > 512_000) {
      return res.status(413).json({ error: 'Print payload too large.' });
    }

    const client = new net.Socket();
    client.setTimeout(5000);
    client.connect(cleanPort, cleanIp, () => {
      client.write(buffer);
      client.end();
    });
    client.on('timeout', () => {
      client.destroy();
    });
    client.on('error', (err) => {
      console.error('LAN Printer Error:', err.message);
      client.destroy();
    });

    res.json({ success: true, message: 'Print job delegated to central server' });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Print job failed' });
  }
});

// Secrets Management Route — disabled over HTTP to protect server credentials.
router.get('/secrets', requireSuperAdmin, (_req: any, res: any) => {
  res.status(403).json({ error: 'Secrets are managed locally on the server' });
});

router.post('/secrets', requireSuperAdmin, (_req: any, res: any) => {
  res.status(403).json({ error: 'Remote modification of server environment files is disabled for security' });
});

// Ensure uploads directory exists
const uploadDir = path.join(process.cwd(), 'uploads');
if (!fs.existsSync(uploadDir)) {
  fs.mkdirSync(uploadDir, { recursive: true });
}


// Authentication routes
const failures=new Map<string,{n:number;until:number}>();
router.use('/login',(req,res,next)=>{
  const now=Date.now();
  if(failures.size>5000){ for(const [k,v] of failures.entries()){ if(v.until<now) failures.delete(k); } }
  const key=req.ip+'|'+String(req.body?.username||'').trim().toLowerCase();
  let f=failures.get(key); if(!f||f.until<now) f={n:0,until:now+15*60_000};
  if(f.n>=5) return res.status(429).json({error:'Too many attempts. Try again in 15 minutes.'});
  f.n++; failures.set(key,f);
  res.on('finish',()=>{if(res.statusCode<400)failures.delete(key);});
  next();
});
router.post('/login', async (req, res) => {
  try {
    const { username: identifier, password } = req.body;
    if (!identifier || !password) return res.status(400).json({ error: 'Username and password are required' });
    const users = await db.select().from(schema.users);
    const needle = String(identifier).trim().toLowerCase();
    const user = users.find(u =>
      u.username.toLowerCase() === needle ||
      (u.phone && u.phone.trim() === String(identifier).trim()) ||
      (u.email && u.email.toLowerCase() === needle)
    );
    if (!user) return res.status(401).json({ error: 'Invalid username or password' });
    if (user.isLocked) return res.status(403).json({ error: 'Account is locked' });
    if (user.isActive === false) return res.status(403).json({ error: 'Account is disabled' });
    if (!(await bcrypt.compare(password, user.passwordHash))) return res.status(401).json({ error: 'Invalid username or password' });
    await db.update(schema.users).set({ lastLogin: new Date().toISOString() }).where(eq(schema.users.id, user.id));
    const safeUser = { ...user, passwordHash: '' };
    const token = jwt.sign({ id: user.id, username: user.username, role: user.role }, JWT_SECRET, { expiresIn: '7d' });
    res.json({ token, user: safeUser });
  } catch (error: any) { res.status(500).json({ error: error.message || 'Login failed' }); }
});

router.post('/register', async (req, res) => {
  try {
    const { username, password, role, phone, email, employeeId, department, customRoleId, allowedSensitiveInfo, isActive, isLocked, profilePhoto } = req.body;
    if (!username || !password) return res.status(400).json({ error: 'Username and password are required' });
    if (String(password).length < 8) return res.status(400).json({ error: 'Password must be at least 8 characters' });
    const existingUsers = await db.select().from(schema.users);
    if (existingUsers.length !== 0) return res.status(403).json({error:'Use Super Admin user management'});
    const userRole = 'super_admin';
    const passwordHash = await bcrypt.hash(password, 12);
    const result = await db.insert(schema.users).values({ username: String(username).trim(), passwordHash, role: userRole, phone, email, employeeId, department, customRoleId, allowedSensitiveInfo: !!allowedSensitiveInfo, isActive: isActive !== false, isLocked: !!isLocked, profilePhoto }).returning();
    const safeUser = { ...result[0], passwordHash: '' };
    const token = jwt.sign({ id: result[0].id, username: result[0].username, role: result[0].role }, JWT_SECRET, { expiresIn: '7d' });
    res.json({ token, user: safeUser });
  } catch (error: any) { res.status(500).json({ error: error.message || 'Registration failed' }); }
});

// Central business profile/configuration. Logo is kept as data URL in PostgreSQL JSONB.
router.get('/business-settings', requireAuth, async (_req, res) => {
  try {
    const row = await db.select().from(schema.businessSettings).where(eq(schema.businessSettings.id, 'default'));
    res.json(row[0]?.data || null);
  } catch (error: any) { res.status(500).json({ error: error.message || 'Failed to read business settings' }); }
});

router.post('/business-settings', requireSuperAdmin, async (req: any, res) => {
  try {
    const data = req.body?.data;
    if (!data || typeof data !== 'object') return res.status(400).json({ error: 'Business settings data is required' });
    const result = await db.insert(schema.businessSettings).values({ id: 'default', data, updatedAt: new Date() }).onConflictDoUpdate({ target: schema.businessSettings.id, set: { data, updatedAt: new Date() } }).returning();
    await writeAuditLog({ req, category: 'Settings', action: 'Business Settings Updated', entityType: 'business_settings', entityId: 'default', afterData: data, details: `Updated business profile: ${data.name || ''}` });
    res.json(result[0]);
  } catch (error: any) { res.status(500).json({ error: error.message || 'Business settings save failed' }); }
});


// ---------------- Central PostgreSQL Print Queue ----------------
const createPrintJobId = () => `print_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;


// Permanent automatic-print templates. Stored in PostgreSQL and optionally
// assigned to a specific printer.
router.get('/print-templates', requireAuth, async (req, res) => {
  try {
    const printerId = typeof req.query.printerId === 'string' ? req.query.printerId : null;
    const rows = printerId
      ? await db.select().from(schema.printTemplates).where(eq(schema.printTemplates.printerId, printerId))
      : await db.select().from(schema.printTemplates);
    res.json(rows);
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to load print templates' });
  }
});

router.post('/print-templates', requireAuth, async (req, res) => {
  try {
    const data = req.body?.data;
    if (!data || typeof data !== 'object') {
      return res.status(400).json({ error: 'Template data is required' });
    }

    const id = String(data.id || crypto.randomUUID());
    const values = {
      id,
      name: String(data.name || 'Print Template'),
      printerId: data.printerId ? String(data.printerId) : null,
      data,
      updatedAt: new Date()
    };

    const result = await db.insert(schema.printTemplates)
      .values(values)
      .onConflictDoUpdate({
        target: schema.printTemplates.id,
        set: {
          name: values.name,
          printerId: values.printerId,
          data: values.data,
          updatedAt: new Date()
        }
      })
      .returning();

    res.json(result[0]);
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to save print template' });
  }
});

router.delete('/print-templates/:id', requireSuperAdmin, async (req, res) => {
  try {
    await db.delete(schema.printTemplates).where(eq(schema.printTemplates.id, req.params.id));
    res.json({ success: true });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to delete print template' });
  }
});

router.get('/printers', requireAuth, async (_req, res) => {
  try { res.json(await db.select().from(schema.printers)); }
  catch (error: any) { res.status(500).json({ error: error.message || 'Failed to list printers' }); }
});

router.post('/printers', requireSuperAdmin, async (req, res) => {
  try {
    const p = req.body || {};
    if (!p.id || !p.name) return res.status(400).json({ error: 'Printer id and name are required' });
    if (p.isDefault) await db.update(schema.printers).set({ isDefault: false });
    const values = { id: String(p.id), name: String(p.name), location: p.location || null, deviceId: p.deviceId || null, agentId: p.agentId || null, driver: p.driver || null, isActive: p.isActive !== false, isDefault: !!p.isDefault, capabilities: p.capabilities || {}, updatedAt: new Date() };
    const result = await db.insert(schema.printers).values(values).onConflictDoUpdate({ target: schema.printers.id, set: values }).returning();
    res.json(result[0]);
  } catch (error: any) { res.status(500).json({ error: error.message || 'Failed to save printer' }); }
});

router.delete('/printers/:id', requireSuperAdmin, async (req, res) => {
  try { await db.delete(schema.printers).where(eq(schema.printers.id, req.params.id)); res.json({ success: true }); }
  catch (error: any) { res.status(500).json({ error: error.message || 'Failed to delete printer' }); }
});

router.post('/print-jobs', requireAuth, async (req: any, res) => {
  try {
    const body = req.body || {};
    if (!body.printerId || !body.payload) return res.status(400).json({ error: 'printerId and payload are required' });
    const printer = await db.select().from(schema.printers).where(eq(schema.printers.id, String(body.printerId)));
    if (!printer[0] || !printer[0].isActive) return res.status(404).json({ error: 'Selected printer is unavailable' });
    const id = body.id || createPrintJobId();
    const result = await db.insert(schema.printJobs).values({ id, printerId: String(body.printerId), sourceDeviceId: body.sourceDeviceId || null, sourceUserId: req.user?.id ? String(req.user.id) : null, documentType: body.documentType || 'invoice', title: body.title || null, payload: body.payload, options: body.options || {}, status: 'pending', attempts: 0 }).returning();
    await db.insert(schema.printJobLogs).values({ jobId: id, event: 'queued', message: 'Job queued' });
    res.status(201).json(result[0]);
  } catch (error: any) { res.status(500).json({ error: error.message || 'Failed to queue print job' }); }
});

router.get('/print-jobs', requireAuth, async (req, res) => {
  try {
    const rows = await db.select().from(schema.printJobs);
    const printerId = req.query.printerId ? String(req.query.printerId) : null;
    res.json(printerId ? rows.filter(j => j.printerId === printerId) : rows);
  } catch (error: any) { res.status(500).json({ error: error.message || 'Failed to list print jobs' }); }
});

// Print agents poll this route. A job is claimed before being returned so two agents cannot print the same job.
const agentAuthorized = (req: any) => {
  const configured = process.env.PRINT_AGENT_KEY?.trim();
  if (!configured) return false;
  const supplied = String(req.headers['x-print-agent-key'] || req.body?.agentKey || '').trim();
  const a = Buffer.from(supplied, 'utf8');
  const b = Buffer.from(configured, 'utf8');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
};

router.post('/print-jobs/claim', async (req, res) => {
  try {
    if (!agentAuthorized(req)) return res.status(401).json({ error: 'Invalid print agent key' });
    const { printerId, agentId } = req.body || {};
    if (!printerId || !agentId) return res.status(400).json({ error: 'printerId and agentId are required' });
    const pending = await db.select().from(schema.printJobs);
    const job = pending.find(j => j.printerId === String(printerId) && j.status === 'pending');
    if (!job) return res.json(null);
    // The status predicate makes the claim safe when multiple agents race for the same job.
    const claimed = await db.update(schema.printJobs)
      .set({ status: 'printing', claimedBy: String(agentId), claimedAt: new Date(), attempts: (job.attempts || 0) + 1, updatedAt: new Date() })
      .where(and(eq(schema.printJobs.id, job.id), eq(schema.printJobs.status, 'pending')))
      .returning();
    if (!claimed[0] || claimed[0].status !== 'printing' || claimed[0].claimedBy !== String(agentId)) return res.json(null);
    await db.insert(schema.printJobLogs).values({ jobId: job.id, event: 'claimed', message: `Claimed by ${agentId}` });
    res.json(claimed[0]);
  } catch (error: any) { res.status(500).json({ error: error.message || 'Failed to claim print job' }); }
});

router.post('/print-jobs/:id/complete', async (req, res) => {
  try {
    if (!agentAuthorized(req)) return res.status(401).json({ error: 'Invalid print agent key' });
    const result = await db.update(schema.printJobs).set({ status: 'completed', completedAt: new Date(), error: null, updatedAt: new Date() }).where(eq(schema.printJobs.id, req.params.id)).returning();
    if (!result[0]) return res.status(404).json({ error: 'Print job not found' });
    await db.insert(schema.printJobLogs).values({ jobId: req.params.id, event: 'completed', message: 'Printed successfully' });
    res.json(result[0]);
  } catch (error: any) { res.status(500).json({ error: error.message || 'Failed to complete print job' }); }
});

router.post('/print-jobs/:id/failed', async (req, res) => {
  try {
    if (!agentAuthorized(req)) return res.status(401).json({ error: 'Invalid print agent key' });
    const message = req.body?.error || 'Printing failed';
    const retry = !!req.body?.retry;
    const result = await db.update(schema.printJobs).set({ status: retry ? 'pending' : 'failed', error: String(message), claimedBy: null, claimedAt: null, updatedAt: new Date() }).where(eq(schema.printJobs.id, req.params.id)).returning();
    if (!result[0]) return res.status(404).json({ error: 'Print job not found' });
    await db.insert(schema.printJobLogs).values({ jobId: req.params.id, event: retry ? 'retry' : 'failed', message: String(message) });
    res.json(result[0]);
  } catch (error: any) { res.status(500).json({ error: error.message || 'Failed to update print job' }); }
});

router.post('/print-jobs/requeue-stale', async (req, res) => {
  try {
    if (!agentAuthorized(req)) return res.status(401).json({ error: 'Invalid print agent key' });
    const maxAgeMs = Math.max(60_000, Math.min(Number(req.body?.maxAgeMs || 10 * 60 * 1000), 24 * 60 * 60 * 1000));
    const cutoff = new Date(Date.now() - maxAgeMs);
    const rows = await db.select().from(schema.printJobs);
    const stale = rows.filter(j => j.status === 'printing' && j.claimedAt && new Date(j.claimedAt).getTime() < cutoff.getTime());
    for (const job of stale) {
      await db.update(schema.printJobs).set({ status: 'pending', claimedBy: null, claimedAt: null, error: 'Requeued after print agent timeout', updatedAt: new Date() }).where(eq(schema.printJobs.id, job.id));
      await db.insert(schema.printJobLogs).values({ jobId: job.id, event: 'requeue', message: 'Requeued after stale print-agent claim' });
    }
    res.json({ success: true, requeued: stale.length });
  } catch (error: any) { res.status(500).json({ error: error.message || 'Failed to requeue stale print jobs' }); }
});

router.get('/print-jobs/:id/logs', requireAuth, async (req, res) => {
  try { res.json((await db.select().from(schema.printJobLogs)).filter(l => l.jobId === req.params.id)); }
  catch (error: any) { res.status(500).json({ error: error.message || 'Failed to read print job logs' }); }
});
// ---------------------------------------------------------------

// File upload endpoint for storing invoices/documents on the LAN Server (Super Admin only, safe path + allowlist)
router.post('/upload', requireSuperAdmin, async (req: any, res) => {
  try {
    const { filename, filedata } = req.body || {};
    if (!filename || !filedata) return res.status(400).json({ error: 'Missing filename or filedata' });
    const base = path.basename(String(filename)).replace(/[^a-zA-Z0-9._-]/g, '_');
    const ext = path.extname(base).toLowerCase();
    if (!ALLOWED_UPLOAD_EXT.has(ext)) {
      return res.status(400).json({ error: 'Unsupported file type' });
    }
    const base64Data = String(filedata).replace(/^data:([A-Za-z0-9-+/]+);base64,/, '');
    const buf = Buffer.from(base64Data, 'base64');
    if (buf.length > 5 * 1024 * 1024) {
      return res.status(413).json({ error: 'File exceeds 5 MB limit' });
    }
    const resolvedUploadDir = path.resolve(uploadDir);
    const filePath = path.resolve(resolvedUploadDir, `${Date.now()}_${base}`);
    if (!filePath.startsWith(resolvedUploadDir + path.sep)) {
      return res.status(400).json({ error: 'Invalid upload path' });
    }
    fs.writeFileSync(filePath, buf);
    const storedName = path.basename(filePath);
    await writeAuditLog({ req, category: 'Settings', action: 'File Uploaded', entityType: 'upload', entityId: storedName, details: `Uploaded ${storedName} (${buf.length} bytes)` });
    res.json({ success: true, path: `/uploads/${storedName}` });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Upload failed' });
  }
});

// Accessible brands for the signed-in user
router.get('/my-brands', requireAuth, async (req: any, res) => {
  try {
    const allBrands = await db.select().from(schema.brands);
    const allowed = await getAllowedBrandIdsForUser(req.user);
    const visible = allowed === null ? allBrands : allBrands.filter((b: any) => allowed.has(b.id));
    res.json(visible);
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to load accessible brands' });
  }
});

// Brand access readout for Super Admin user management
router.get('/users/:id/brands', requireSuperAdmin, async (req, res) => {
  try {
    const userId = Number(req.params.id);
    if (!Number.isInteger(userId)) return res.status(400).json({ error: 'Invalid user id' });
    const rows = await db.select().from(schema.brandUserAccess).where(eq(schema.brandUserAccess.userId, userId));
    res.json({ userId, brandIds: rows.map((r: any) => r.brandId || r.brand_id) });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to read user brand access' });
  }
});

// Server-side append-only audit logs (Super Admin only; PUT/DELETE always blocked)
router.get('/audit-logs', requireSuperAdmin, async (req, res) => {
  try {
    const brandId = typeof req.query.brandId === 'string' && req.query.brandId !== 'all' ? req.query.brandId : null;
    const category = typeof req.query.category === 'string' && req.query.category !== 'all' ? req.query.category : null;
    const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';
    let rows = await db.select().from(schema.auditLogs);
    if (brandId) rows = rows.filter((r: any) => r.brandId === brandId);
    if (category) rows = rows.filter((r: any) => r.category === category);
    if (q) {
      rows = rows.filter((r: any) =>
        `${r.action || ''} ${r.details || ''} ${r.username || ''} ${r.entityId || ''} ${r.category || ''}`
          .toLowerCase()
          .includes(q)
      );
    }
    rows.sort((a: any, b: any) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime());
    res.json(rows.slice(0, 500));
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to read audit logs' });
  }
});
router.put('/audit-logs/:id', requireAuth, (_req, res) => res.status(403).json({ error: 'Audit logs are append-only' }));
router.delete('/audit-logs/:id', requireAuth, (_req, res) => res.status(403).json({ error: 'Audit logs are append-only' }));

// Super Admin-only local server backups (full or per-brand, SHA-256 verified)
router.get('/backups', requireSuperAdmin, async (_req, res) => {
  try {
    if (!fs.existsSync(BACKUP_DIR)) return res.json([]);
    const files = fs.readdirSync(BACKUP_DIR)
      .filter((f) => f.endsWith('.json'))
      .map((filename) => {
        const full = safeBackupPath(filename);
        const stat = fs.statSync(full);
        return { filename, sizeBytes: stat.size, createdAt: stat.mtime.toISOString() };
      })
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    res.json(files);
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to list backups' });
  }
});

router.post('/backups/create', requireSuperAdmin, async (req: any, res) => {
  try {
    const scope = String(req.body?.scope || 'all');
    const info = await createServerSnapshot(scope, String(req.user.username || req.user.id));
    await writeAuditLog({
      req,
      brandId: scope === 'all' ? null : scope,
      category: 'Backup',
      action: 'Server Backup Created',
      entityType: 'backup',
      entityId: info.filename,
      details: `Created ${scope} backup (${info.filename}, sha256:${info.checksum.slice(0, 12)})`,
    });
    res.json(info);
  } catch (error: any) {
    res.status(400).json({ error: error.message || 'Backup creation failed' });
  }
});

router.get('/backups/:filename', requireSuperAdmin, (req, res) => {
  try {
    const filePath = safeBackupPath(req.params.filename);
    if (!fs.existsSync(filePath)) return res.status(404).json({ error: 'Backup not found' });
    res.download(filePath, path.basename(filePath));
  } catch (error: any) {
    res.status(400).json({ error: error.message || 'Invalid backup request' });
  }
});

// Protected Super Admin Reset (mandatory pre-reset backup, password reauth, confirmation phrase, dependency check, audit log)
router.post('/admin/reset', requireSuperAdmin, async (req: any, res) => {
  try {
    const { scope, brandId, modules, password, confirmation } = req.body || {};
    if (!password || !(await bcrypt.compare(String(password), req.user.passwordHash))) {
      return res.status(403).json({ error: 'Password verification failed' });
    }
    const cleanScope = String(scope || '');
    if (!['brand', 'module', 'full'].includes(cleanScope)) {
      return res.status(400).json({ error: 'Invalid reset scope (brand, module, or full)' });
    }
    const expectedPhrase = cleanScope === 'brand' ? `RESET ${brandId}` : cleanScope === 'module' ? 'RESET MODULES' : 'RESET ALL DATA';
    if (String(confirmation || '').trim() !== expectedPhrase) {
      return res.status(400).json({ error: `Confirmation text must be exactly: ${expectedPhrase}` });
    }

    // Always capture a pre-reset snapshot first.
    const backup = await createServerSnapshot(cleanScope === 'brand' ? String(brandId) : 'all', String(req.user.username || req.user.id));

    const summary: Record<string, number> = {};
    if (cleanScope === 'brand') {
      const target = String(brandId || '').trim();
      const [brand] = await db.select().from(schema.brands).where(eq(schema.brands.id, target));
      if (!brand) return res.status(404).json({ error: 'Brand not found' });
      const bSales = await db.select().from(schema.sales).where(eq(schema.sales.brandId, target));
      const bSaleIds = new Set(bSales.map((x: any) => x.id));
      for (const a of await db.select().from(schema.invoiceAdjustments)) {
        if (bSaleIds.has(a.saleId)) await db.delete(schema.invoiceAdjustments).where(eq(schema.invoiceAdjustments.id, a.id));
      }
      summary.paymentAllocations = (await db.delete(schema.paymentAllocations).where(eq(schema.paymentAllocations.brandId, target)).returning()).length;
      summary.sales = (await db.delete(schema.sales).where(eq(schema.sales.brandId, target)).returning()).length;
      summary.expenses = (await db.delete(schema.expenses).where(eq(schema.expenses.brandId, target)).returning()).length;
      summary.purchases = (await db.delete(schema.purchases).where(eq(schema.purchases.brandId, target)).returning()).length;
      summary.futureOrders = (await db.delete(schema.futureOrders).where(eq(schema.futureOrders.brandId, target)).returning()).length;
      summary.stockMovements = (await db.delete(schema.stockMovements).where(eq(schema.stockMovements.brandId, target)).returning()).length;
      if (modules?.products) {
        summary.products = (await db.delete(schema.products).where(eq(schema.products.brandId, target)).returning()).length;
      }
    } else {
      const selected = cleanScope === 'full' ? { sales: true, expenses: true, purchases: true, products: false, futureOrders: true } : (modules || {});
      if (selected.sales) {
        summary.adjustments = (await db.delete(schema.invoiceAdjustments).returning()).length;
        summary.paymentAllocations = (await db.delete(schema.paymentAllocations).returning()).length;
        summary.sales = (await db.delete(schema.sales).returning()).length;
      }
      if (selected.expenses) summary.expenses = (await db.delete(schema.expenses).returning()).length;
      if (selected.purchases) summary.purchases = (await db.delete(schema.purchases).returning()).length;
      if (selected.futureOrders) summary.futureOrders = (await db.delete(schema.futureOrders).returning()).length;
      if (selected.products) summary.products = (await db.delete(schema.products).returning()).length;
    }

    await writeAuditLog({
      req,
      brandId: cleanScope === 'brand' ? String(brandId) : null,
      category: 'Reset',
      action: `Reset (${cleanScope})`,
      entityType: 'system',
      entityId: cleanScope === 'brand' ? String(brandId) : 'all',
      afterData: { summary, backup: backup.filename },
      details: `Executed ${cleanScope} reset after creating backup ${backup.filename}`,
    });

    req.app.get('io')?.to('admin').emit('server_data_reset', { scope: cleanScope, brandId: brandId || null, summary });
    res.json({ success: true, backup, summary });
  } catch (error: any) {
    res.status(400).json({ error: error.message || 'Reset failed' });
  }
});

router.post('/admin/reset-transactional-data', requireSuperAdmin, (_req, res) =>
  res.status(409).json({ error: 'Use POST /api/admin/reset with password reauthentication and pre-reset backup.' })
);

// Full App Data Sync Route (for initial load)
router.get('/sync', requireAuth, async (req: any, res) => {
  try {
    const users = await db.select().from(schema.users).catch(() => []);
    const brands = await db.select().from(schema.brands).catch(() => []);
    const products = await db.select().from(schema.products).catch(() => []);
    const customers = await db.select().from(schema.customers).catch(() => []);
    const sales = await db.select().from(schema.sales).catch(() => []);
    const expenses = await db.select().from(schema.expenses).catch(() => []);
    const suppliers = await db.select().from(schema.suppliers).catch(() => []);
    const purchases = await db.select().from(schema.purchases).catch(() => []);
    const settlements = await db.select().from(schema.settlements).catch(() => []);
    const futureOrders = await db.select().from(schema.futureOrders).catch(() => []);
    const roles = await db.select().from(schema.roles).catch(() => []);
    const stockMovements = await db.select().from(schema.stockMovements).catch(() => []);
    const auditLogs = await db.select().from(schema.auditLogs).catch(() => []);
    const businessRow = await db.select().from(schema.businessSettings).where(eq(schema.businessSettings.id, 'default')).catch(() => []);

    res.json({
      users: users.map((u: any) => ({ ...u, id: String(u.id), passwordHash: '', createdAt: u.createdAt ? new Date(u.createdAt).toISOString() : new Date().toISOString() })),
      roles,
      brands,
      business: businessRow[0]?.data || null,
      products,
      customers,
      sales,
      expenses,
      suppliers,
      purchases,
      settlements,
      futureOrders,
      stockMovements,
      auditLogs: auditLogs.slice(-200),
      pgConnected: isPostgresConfigured,
    });
  } catch (error: any) {
    console.warn('Sync query warning:', error.message);
    res.json({
      users: [],
      brands: [],
      products: [],
      customers: [],
      sales: [],
      expenses: [],
      suppliers: [],
      purchases: [],
      settlements: [],
      futureOrders: [],
      stockMovements: [],
      auditLogs: [],
      roles: [],
      business: null,
      pgConnected: false,
    });
  }
});

router.post('/migrate-local-data', requireSuperAdmin, async (req, res) => {
  try {
    const data = req.body; // Full AppData payload from local storage
    console.log('Migrating local data to PostgreSQL...', Object.keys(data));
    
    // Migrate the server-owned profile/auth configuration first.
    const tx = db;

    if (data.business && typeof data.business === 'object') {
      await tx.insert(schema.businessSettings).values({ id: 'default', data: data.business, updatedAt: new Date() })
        .onConflictDoUpdate({ target: schema.businessSettings.id, set: { data: data.business, updatedAt: new Date() } });
    }

    if (Array.isArray(data.roles)) {
      for (const r of data.roles) {
        if (!r?.id || !r?.name) continue;
        await tx.insert(schema.roles).values({ id: String(r.id), name: String(r.name), description: r.description, permissions: r.permissions || [], isSystem: !!r.isSystem })
          .onConflictDoUpdate({ target: schema.roles.id, set: { name: String(r.name), description: r.description, permissions: r.permissions || [], isSystem: !!r.isSystem, updatedAt: new Date() } });
      }
    }

    if (Array.isArray(data.users)) {
      for (const u of data.users) {
        if (!u?.username) continue;
        const existing = (await tx.select().from(schema.users)).find((x: any) => x.username.toLowerCase() === String(u.username).toLowerCase());
        const suppliedPassword = u.password || (u.passwordHash && !String(u.passwordHash).startsWith('$2')) ? (u.password || u.passwordHash) : null;
        const values: any = { username: String(u.username).trim(), role: u.role || 'employee', phone: u.phone, email: u.email, employeeId: u.employeeId, department: u.department, customRoleId: u.customRoleId, allowedSensitiveInfo: !!u.allowedSensitiveInfo, isActive: u.isActive !== false, isLocked: !!u.isLocked, profilePhoto: u.profilePhoto };
        if (!existing && !suppliedPassword) continue;
        if (suppliedPassword) values.passwordHash = await bcrypt.hash(String(suppliedPassword), 12);
        if (existing) await tx.update(schema.users).set(values).where(eq(schema.users.id, existing.id));
        else await tx.insert(schema.users).values(values);
      }
    }
    
    if (data.products && data.products.length > 0) {
      for (const p of data.products) {
        await tx.insert(schema.products).values(p).onConflictDoNothing().catch((err: any) => console.warn('Product sync skip:', err.message));
      }
    }
    
    if (data.customers && data.customers.length > 0) {
      for (const c of data.customers) {
        await tx.insert(schema.customers).values(c).onConflictDoNothing().catch((err: any) => console.warn('Customer sync skip:', err.message));
      }
    }
    
    if (data.sales && data.sales.length > 0) {
      for (const s of data.sales) {
        await tx.insert(schema.sales).values(s).onConflictDoNothing().catch((err: any) => console.warn('Sale sync skip:', err.message));
      }
    }
    
    if (data.expenses && data.expenses.length > 0) {
      for (const e of data.expenses) {
        await tx.insert(schema.expenses).values(e).onConflictDoNothing().catch((err: any) => console.warn('Expense sync skip:', err.message));
      }
    }
    
    if (data.suppliers && data.suppliers.length > 0) {
      for (const s of data.suppliers) {
        await tx.insert(schema.suppliers).values(s).onConflictDoNothing().catch((err: any) => console.warn('Supplier sync skip:', err.message));
      }
    }
    
    if (data.purchases && data.purchases.length > 0) {
      for (const p of data.purchases) {
        await tx.insert(schema.purchases).values(p).onConflictDoNothing().catch((err: any) => console.warn('Purchase sync skip:', err.message));
      }
    }
    
    if (data.settlements && data.settlements.length > 0) {
      for (const s of data.settlements) {
        await tx.insert(schema.settlements).values(s).onConflictDoNothing().catch((err: any) => console.warn('Settlement sync skip:', err.message));
      }
    }
    
    if (data.futureOrders && data.futureOrders.length > 0) {
      for (const f of data.futureOrders) {
        await tx.insert(schema.futureOrders).values(f).onConflictDoNothing().catch((err: any) => console.warn('Future order sync skip:', err.message));
      }
    }

    req.app.get('io')?.to('admin').emit('server_full_data_sync', data);
    res.json({ success: true, message: 'Data migrated successfully' });
  } catch (error: any) {
    console.error('Migration error:', error);
    res.status(500).json({ error: error.message || 'Migration failed' });
  }
});

// User profile/credential CRUD. Passwords are always hashed server-side and never returned.
router.get('/users', requireAuth, async (_req, res) => {
  try { const rows = await db.select().from(schema.users); res.json(rows.map(u => ({ ...u, id: String(u.id), passwordHash: '' }))); }
  catch (error: any) { res.status(500).json({ error: error.message || 'Failed to read users' }); }
});
router.post('/users', requireSuperAdmin, async (req, res) => {
  try {
    const d = req.body || {};
    const existing = d.username ? (await db.select().from(schema.users)).find(u => u.username.toLowerCase() === String(d.username).toLowerCase()) : null;
    const password = d.password || d.passwordHash;
    if (!password && !existing) return res.status(400).json({ error: 'Password is required for a new user' });
    if (password && String(password).length < 8) return res.status(400).json({ error: 'Password must be at least 8 characters' });
    const base: any = { username: String(d.username).trim(), role: d.role || 'employee', phone: d.phone, email: d.email, employeeId: d.employeeId, department: d.department, customRoleId: d.customRoleId, allowedSensitiveInfo: !!d.allowedSensitiveInfo, isActive: d.isActive !== false, isLocked: !!d.isLocked, profilePhoto: d.profilePhoto };
    if (password) base.passwordHash = await bcrypt.hash(password, 12);
    let row: any[];
    if (existing) row = await db.update(schema.users).set(base).where(eq(schema.users.id, existing.id)).returning();
    else row = await db.insert(schema.users).values({ ...base, passwordHash: base.passwordHash }).returning();
    const safe = { ...row[0], id: String(row[0].id), passwordHash: '' };
    req.app.get('io')?.to('admin').emit('db_change', { entity: 'users', action: 'upsert', data: safe, id: safe.id });
    res.json(safe);
  } catch (error: any) { res.status(500).json({ error: error.message || 'User save failed' }); }
});
router.delete('/users/:id', requireSuperAdmin, async (req, res) => {
  try { const id = Number(req.params.id); if (!Number.isInteger(id)) return res.status(400).json({ error: 'Invalid user id' }); await db.delete(schema.users).where(eq(schema.users.id, id)); res.json({ success: true, id: req.params.id }); }
  catch (error: any) { res.status(500).json({ error: error.message || 'User delete failed' }); }
});

// Super Admin-only Product Bulk Update / Import / Brand Transfer endpoints
router.post('/products/bulk', requireSuperAdmin, async (req: any, res) => {
  try {
    const updates = req.body?.products;
    if (!Array.isArray(updates) || !updates.length) return res.status(400).json({ error: 'No products provided' });
    const allBrands = await db.select().from(schema.brands);
    const validBrands = new Set(allBrands.map((b: any) => b.id));
    const saved: any[] = [];
    for (const raw of updates) {
      if (!raw?.id && !raw?.name) continue;
      const brandId = String(raw.brandId || 'amfp');
      if (!validBrands.has(brandId)) return res.status(400).json({ error: `Unknown brandId: ${brandId}` });
      const id = String(raw.id || crypto.randomUUID());
      const [before] = await db.select().from(schema.products).where(eq(schema.products.id, id));
      const payload: any = { ...raw, id, brandId, updatedAt: new Date().toISOString() };
      const updateSet = { ...payload }; delete updateSet.id;
      const [row] = await db.insert(schema.products).values(payload).onConflictDoUpdate({ target: schema.products.id, set: updateSet }).returning();
      saved.push(row);
      await writeAuditLog({
        req,
        brandId,
        category: 'Product',
        action: before ? 'Bulk Product Update' : 'Bulk Product Create',
        entityType: 'products',
        entityId: id,
        beforeData: before || null,
        afterData: row,
        details: `Bulk operation on product ${row.name}`,
      });
    }
    res.json({ success: true, count: saved.length, products: saved });
  } catch (error: any) {
    res.status(400).json({ error: error.message || 'Bulk product operation failed' });
  }
});
router.post('/products/import', requireSuperAdmin, async (req: any, res) => {
  try {
    const rows = req.body?.products;
    if (!Array.isArray(rows) || !rows.length) return res.status(400).json({ error: 'Provide products array to import' });
    const allBrands = await db.select().from(schema.brands);
    const validBrands = new Set(allBrands.map((b: any) => b.id));
    const imported: any[] = [];
    for (const p of rows) {
      const name = String(p?.name || '').trim();
      if (!name) continue;
      const brandId = String(p.brandId || 'amfp');
      if (!validBrands.has(brandId)) return res.status(400).json({ error: `Invalid brand ${brandId} for product ${name}` });
      const id = String(p.id || crypto.randomUUID());
      const record: any = {
        id,
        brandId,
        name,
        code: p.code || p.sku || null,
        sku: p.sku || p.code || null,
        category: p.category || null,
        productType: p.productType || 'Product',
        description: p.description || null,
        unit: String(p.unit || 'pcs'),
        purchasePrice: p.purchasePrice != null ? Number(p.purchasePrice) : null,
        defaultRate: Number(p.defaultRate ?? p.sellingPrice ?? p.retailPrice ?? 0),
        retailPrice: p.retailPrice != null ? Number(p.retailPrice) : null,
        wholesaleRate: p.wholesaleRate != null ? Number(p.wholesaleRate) : null,
        gstPercent: p.gstPercent != null ? Number(p.gstPercent) : 0,
        hsnCode: p.hsnCode || null,
        currentStock: p.currentStock != null && p.currentStock !== '' ? Number(p.currentStock) : 0,
        minThreshold: Number(p.minThreshold || 0),
        barcodeNumber: p.barcodeNumber || null,
        isActive: p.isActive !== false,
        isArchived: !!p.isArchived,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      const [saved] = await db.insert(schema.products).values(record).onConflictDoNothing().returning();
      if (saved) imported.push(saved);
    }
    await writeAuditLog({
      req,
      category: 'Product',
      action: 'Products Imported',
      entityType: 'products',
      details: `Imported ${imported.length} product(s)`,
    });
    res.json({ success: true, importedCount: imported.length, products: imported });
  } catch (error: any) {
    res.status(400).json({ error: error.message || 'Product import failed' });
  }
});
router.post('/products/:id/transfer-brand', requireSuperAdmin, async (req: any, res) => {
  try {
    const productId = String(req.params.id);
    const targetBrandId = String(req.body?.brandId || '').trim();
    const reason = String(req.body?.reason || '').trim();
    if (!targetBrandId || !reason) return res.status(400).json({ error: 'Target brandId and reason are required' });
    const [targetBrand] = await db.select().from(schema.brands).where(eq(schema.brands.id, targetBrandId));
    if (!targetBrand) return res.status(404).json({ error: 'Target brand not found' });
    const [before] = await db.select().from(schema.products).where(eq(schema.products.id, productId));
    if (!before) return res.status(404).json({ error: 'Product not found' });
    const [updated] = await db.update(schema.products).set({ brandId: targetBrandId, updatedAt: new Date().toISOString() }).where(eq(schema.products.id, productId)).returning();
    await writeAuditLog({
      req,
      brandId: targetBrandId,
      category: 'Product',
      action: 'Product Brand Reassigned',
      entityType: 'products',
      entityId: productId,
      beforeData: { brandId: before.brandId, name: before.name },
      afterData: { brandId: targetBrandId, name: updated.name },
      details: `Transferred product "${before.name}" from brand ${before.brandId} to ${targetBrand.name} — ${reason}`,
    });
    req.app.get('io')?.to('admin').emit('db_change', { entity: 'products', action: 'update', data: updated, id: productId });
    res.json(updated);
  } catch (error: any) {
    res.status(400).json({ error: error.message || 'Product brand transfer failed' });
  }
});

// Inventory Movements, Adjustments & Inter-Brand Stock Transfers (never edits product master brandId/prices)
router.get('/inventory/movements', requireAuth, async (req: any, res) => {
  try {
    const all = await db.select().from(schema.stockMovements);
    const allowed = await getAllowedBrandIdsForUser(req.user);
    const brandFilter = typeof req.query.brandId === 'string' && req.query.brandId !== 'all' ? req.query.brandId : null;
    let rows = allowed === null ? all : all.filter((m: any) => allowed.has(m.brandId));
    if (brandFilter) rows = rows.filter((m: any) => m.brandId === brandFilter);
    rows.sort((a: any, b: any) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime());
    res.json(rows.slice(0, 300));
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to load stock movements' });
  }
});

router.post('/inventory/adjust', requireAuth, async (req: any, res) => {
  try {
    const { productId, quantityDelta, reason, warehouseId } = req.body || {};
    const delta = Number(quantityDelta);
    if (!productId || !Number.isFinite(delta) || delta === 0 || !String(reason || '').trim()) {
      return res.status(400).json({ error: 'productId, non-zero quantityDelta, and reason are required' });
    }
    const [product] = await db.select().from(schema.products).where(eq(schema.products.id, String(productId)));
    if (!product) return res.status(404).json({ error: 'Product not found' });
    const allowed = await getAllowedBrandIdsForUser(req.user);
    if (allowed !== null && !allowed.has(product.brandId)) {
      return res.status(403).json({ error: 'You do not have access to this brand inventory' });
    }
    const allowNegative = req.body?.allowNegative !== false;
    const newStock = Number(product.currentStock || 0) + delta;
    if (!allowNegative && newStock < -0.000001) {
      return res.status(400).json({ error: 'Insufficient stock for negative adjustment' });
    }
    const finalStock = Number(newStock.toFixed(4));
    const [updated] = await db.update(schema.products).set({ currentStock: finalStock }).where(eq(schema.products.id, product.id)).returning();
    const [movement] = await db.insert(schema.stockMovements).values({
      id: `mov_${crypto.randomUUID()}`,
      productId: product.id,
      brandId: product.brandId,
      warehouseId: warehouseId || null,
      movementType: delta > 0 ? 'adjustment_in' : 'adjustment_out',
      quantityDelta: delta,
      stockAfter: finalStock,
      referenceType: 'manual_adjustment',
      notes: String(reason).trim(),
      actor: String(req.user.username || req.user.id),
      createdAt: new Date(),
    }).returning();
    await writeAuditLog({
      req,
      brandId: product.brandId,
      category: 'Inventory',
      action: 'Stock Adjustment',
      entityType: 'products',
      entityId: product.id,
      beforeData: { currentStock: product.currentStock },
      afterData: { currentStock: finalStock },
      details: `${product.name}: ${delta > 0 ? '+' : ''}${delta} ${product.unit} (${reason})`,
    });
    req.app.get('io')?.to('admin').emit('db_change', { entity: 'products', action: 'update', data: updated, id: updated.id });
    res.json({ product: updated, movement });
  } catch (error: any) {
    res.status(400).json({ error: error.message || 'Stock adjustment failed' });
  }
});

router.post('/inventory/transfer', requireAuth, async (req: any, res) => {
  try {
    const { fromProductId, toProductId, quantity, fromWarehouseId, toWarehouseId, reason } = req.body || {};
    const qty = Number(quantity);
    if (!fromProductId || !Number.isFinite(qty) || qty <= 0 || !String(reason || '').trim()) {
      return res.status(400).json({ error: 'fromProductId, positive quantity, and reason are required' });
    }
    const [src] = await db.select().from(schema.products).where(eq(schema.products.id, String(fromProductId)));
    if (!src) return res.status(404).json({ error: 'Source product not found' });
    const allowed = await getAllowedBrandIdsForUser(req.user);
    if (allowed !== null && !allowed.has(src.brandId)) {
      return res.status(403).json({ error: 'Access denied to source brand inventory' });
    }
    let dst: any = null;
    if (toProductId) {
      [dst] = await db.select().from(schema.products).where(eq(schema.products.id, String(toProductId)));
      if (!dst) return res.status(404).json({ error: 'Destination product not found' });
      if (allowed !== null && !allowed.has(dst.brandId)) {
        return res.status(403).json({ error: 'Access denied to destination brand inventory' });
      }
    }
    if (Number(src.currentStock || 0) < qty) return res.status(400).json({ error: `Insufficient stock for ${src.name}` });
    const srcAfter = Number((Number(src.currentStock || 0) - qty).toFixed(4));
    await db.update(schema.products).set({ currentStock: srcAfter }).where(eq(schema.products.id, src.id));
    await db.insert(schema.stockMovements).values({
      id: `mov_${crypto.randomUUID()}`,
      productId: src.id,
      brandId: src.brandId,
      warehouseId: fromWarehouseId || null,
      movementType: 'transfer_out',
      quantityDelta: -qty,
      stockAfter: srcAfter,
      referenceType: 'transfer',
      notes: String(reason).trim(),
      actor: String(req.user.username || req.user.id),
      createdAt: new Date(),
    });
    if (dst) {
      const dstAfter = Number((Number(dst.currentStock || 0) + qty).toFixed(4));
      await db.update(schema.products).set({ currentStock: dstAfter }).where(eq(schema.products.id, dst.id));
      await db.insert(schema.stockMovements).values({
        id: `mov_${crypto.randomUUID()}`,
        productId: dst.id,
        brandId: dst.brandId,
        warehouseId: toWarehouseId || null,
        movementType: 'transfer_in',
        quantityDelta: qty,
        stockAfter: dstAfter,
        referenceType: 'transfer',
        notes: String(reason).trim(),
        actor: String(req.user.username || req.user.id),
        createdAt: new Date(),
      });
    }
    const [transfer] = await db.insert(schema.inventoryTransfers).values({
      id: `trf_${crypto.randomUUID()}`,
      fromBrandId: src.brandId,
      toBrandId: dst ? dst.brandId : src.brandId,
      fromProductId: src.id,
      toProductId: dst ? dst.id : null,
      quantity: qty,
      fromWarehouseId: fromWarehouseId || null,
      toWarehouseId: toWarehouseId || null,
      reason: String(reason).trim(),
      status: 'Completed',
      actor: String(req.user.username || req.user.id),
      createdAt: new Date(),
    }).returning();
    await writeAuditLog({
      req,
      brandId: src.brandId,
      category: 'Inventory',
      action: 'Stock Transfer',
      entityType: 'inventory_transfers',
      entityId: transfer.id,
      afterData: transfer,
      details: `Transferred ${qty} ${src.unit} of ${src.name} (${reason})`,
    });
    res.json({ success: true, transfer });
  } catch (error: any) {
    res.status(400).json({ error: error.message || 'Stock transfer failed' });
  }
});

// CRUD Endpoint generator (with Super Admin enforcement & audit logs for brands/products/roles)
const createCrudEndpoints = (entityName: string, table: any) => {
  const superAdminOnly = ['products', 'brands', 'roles'].includes(entityName);

  router.get(`/${entityName}`, requireAuth, async (_req, res) => {
    try {
      const data = await db.select().from(table);
      res.json(data);
    } catch {
      res.json([]);
    }
  });

  router.post(`/${entityName}`, superAdminOnly ? requireSuperAdmin : requireAuth, async (req: any, res) => {
    try {
      const data = req.body || {};
      const id = String(data.id || crypto.randomUUID());
      const payload = { ...data, id };
      const updateData = { ...payload };
      delete updateData.id;

      let before: any = null;
      if (superAdminOnly || entityName === 'purchases' || entityName === 'expenses') {
        [before] = await db.select().from(table).where(eq(table.id, id));
      }

      let savedRecord = payload;
      const result: any = await (db as any).insert(table).values(payload)
        .onConflictDoUpdate({ target: table.id, set: updateData }).returning();
      if (result && Array.isArray(result) && result[0]) savedRecord = result[0];

      if (entityName === 'brands' || entityName === 'products' || entityName === 'roles') {
        await writeAuditLog({
          req,
          brandId: entityName === 'brands' ? id : (savedRecord.brandId || null),
          category: entityName === 'brands' ? 'Brand' : entityName === 'products' ? 'Product' : 'RoleManagement',
          action: before ? `${entityName.slice(0, -1)} updated` : `${entityName.slice(0, -1)} created`,
          entityType: entityName,
          entityId: id,
          beforeData: before || null,
          afterData: savedRecord,
          details: `${before ? 'Updated' : 'Created'} ${entityName}: ${savedRecord.name || id}`,
        });
      }

      req.app.get('io')?.to('admin').emit('db_change', { entity: entityName, action: 'upsert', data: savedRecord, id });
      res.json(savedRecord);
    } catch (e: any) {
      res.status(500).json({ error: e.message });
    }
  });

  router.put(`/${entityName}/:id`, superAdminOnly ? requireSuperAdmin : requireAuth, async (req: any, res) => {
    try {
      const data = req.body || {};
      const [before] = await db.select().from(table).where(eq(table.id, req.params.id));
      if (!before) return res.status(404).json({ error: `${entityName} record not found` });
      const result: any = await (db as any).update(table).set(data).where(eq(table.id, req.params.id)).returning();
      const updatedRecord = result?.[0] || { ...before, ...data, id: req.params.id };

      if (entityName === 'brands' || entityName === 'products' || entityName === 'roles') {
        await writeAuditLog({
          req,
          brandId: entityName === 'brands' ? req.params.id : (updatedRecord.brandId || null),
          category: entityName === 'brands' ? 'Brand' : entityName === 'products' ? 'Product' : 'RoleManagement',
          action: `${entityName.slice(0, -1)} updated`,
          entityType: entityName,
          entityId: req.params.id,
          beforeData: before,
          afterData: updatedRecord,
          details: `Updated ${entityName}: ${updatedRecord.name || req.params.id}`,
        });
      }

      req.app.get('io')?.to('admin').emit('db_change', { entity: entityName, action: 'update', data: updatedRecord, id: req.params.id });
      res.json(updatedRecord);
    } catch (e: any) {
      res.status(500).json({ error: e.message });
    }
  });

  router.delete(`/${entityName}/:id`, superAdminOnly ? requireSuperAdmin : requireAuth, async (req: any, res) => {
    try {
      const [before] = await db.select().from(table).where(eq(table.id, req.params.id));
      if (!before) return res.status(404).json({ error: `${entityName} record not found` });
      if (entityName === 'brands') {
        // Protect brands that have financial/product history — archive instead of deleting.
        const bProducts = await db.select().from(schema.products).where(eq(schema.products.brandId, req.params.id));
        const bSales = await db.select().from(schema.sales).where(eq(schema.sales.brandId, req.params.id));
        if (bProducts.length > 0 || bSales.length > 0) {
          return res.status(409).json({ error: 'Cannot delete a brand with existing products or invoices. Deactivate or archive it instead.' });
        }
      }
      await db.delete(table).where(eq(table.id, req.params.id)).returning({ id: table.id });
      if (entityName === 'brands' || entityName === 'products' || entityName === 'roles') {
        await writeAuditLog({
          req,
          brandId: entityName === 'brands' ? req.params.id : (before.brandId || null),
          category: entityName === 'brands' ? 'Brand' : entityName === 'products' ? 'Product' : 'RoleManagement',
          action: `${entityName.slice(0, -1)} deleted`,
          entityType: entityName,
          entityId: req.params.id,
          beforeData: before,
          details: `Deleted ${entityName}: ${before.name || req.params.id}`,
        });
      }
      req.app.get('io')?.to('admin').emit('db_change', { entity: entityName, action: 'delete', id: req.params.id });
      res.json({ success: true, id: req.params.id });
    } catch (e: any) {
      res.status(500).json({ error: e.message });
    }
  });
};

// Retrieve a checkout group & all its brand invoices (for Consolidated Payment Summary printing)
router.get('/checkout/:checkoutId', requireAuth, async (req: any, res) => {
  try {
    const cid = String(req.params.checkoutId);
    const allSales = await db.select().from(schema.sales).where(eq(schema.sales.checkoutId, cid));
    if (!allSales.length) return res.status(404).json({ error: 'Checkout group not found' });
    const allowed = await getAllowedBrandIdsForUser(req.user);
    if (allowed !== null && allSales.some((s: any) => !allowed.has(s.brandId))) {
      return res.status(403).json({ error: 'Brand access denied for one or more invoices in this checkout' });
    }
    const [group] = await db.select().from(schema.checkoutGroups).where(eq(schema.checkoutGroups.id, cid));
    const allocations = await db.select().from(schema.paymentAllocations).where(eq(schema.paymentAllocations.checkoutId, cid));
    res.json({
      checkoutId: cid,
      isTaxInvoice: false,
      label: 'CONSOLIDATED PAYMENT SUMMARY — NOT A TAX INVOICE',
      group: group || null,
      invoices: allSales,
      paymentAllocations: allocations,
      combinedTotal: allSales.reduce((n: number, s: any) => n + Number(s.totalAmount || 0), 0),
      combinedPaid: allSales.reduce((n: number, s: any) => n + Number(s.amountPaid || 0), 0),
    });
  } catch (e: any) {
    res.status(400).json({ error: e.message });
  }
});

// Transactional single-brand & mixed-brand automatic billing endpoint
router.post('/checkout', requireAuth, async (req: any, res) => {
  try {
    const draft = req.body || {};
    if (!draft.id || !/^[a-f0-9-]{36}$/i.test(String(draft.id)) || !Array.isArray(draft.items) || !draft.items.length) {
      throw new Error('Invalid checkout payload');
    }

    const executeCheckout = async (tx: any) => {
      if (isPostgresConfigured) {
        await tx.execute(sql`SELECT pg_advisory_xact_lock(728413)`);
        await tx.execute(sql`SELECT id FROM products ORDER BY id FOR UPDATE`);
      }

      const existing = await tx.select().from(schema.sales).where(eq(schema.sales.checkoutId, draft.id));
      if (existing.length) {
        const allowed = await getAllowedBrandIdsForUser(req.user);
        if (allowed !== null && existing.some((s: any) => !allowed.has(s.brandId))) {
          throw new Error('Brand access denied');
        }
        return { sales: existing, products: [], customers: [], checkoutId: draft.id };
      }

      const brands = await tx.select().from(schema.brands);
      const products = await tx.select().from(schema.products);
      const [settings] = await tx.select().from(schema.businessSettings).where(eq(schema.businessSettings.id, 'default'));
      const base: any = settings?.data || {};
      const groups = new Map<string, any[]>();
      const changed = new Map<string, any>();

      const allowInsufficientStock = draft.allowInsufficientStock !== false && base.allowInsufficientStockBilling !== false;
      const defaultFallbackBrand =
        brands.find((b: any) => b.id === draft.brandId && b.status !== 'inactive' && b.status !== 'archived' && (b.config as any)?.active !== false)?.id ||
        brands.find((b: any) => b.id === 'amfp' && b.status !== 'inactive' && b.status !== 'archived')?.id ||
        brands.find((b: any) => b.status !== 'inactive' && b.status !== 'archived' && (b.config as any)?.active !== false)?.id ||
        'amfp';
      let hasStockShortage = false;

      for (const item of draft.items) {
        const q = Number(item.quantity);
        const rate = Number(item.rate);
        if (!Number.isFinite(q) || q <= 0 || !Number.isFinite(rate) || rate < 0) {
          throw new Error('Invalid quantity or rate');
        }

        const matches = products.filter((p: any) =>
          item.productId
            ? p.id === item.productId
            : p.name.trim().toLowerCase() === String(item.productName || '').trim().toLowerCase()
        );

        // Allow ad-hoc / service / unlisted items not yet entered into inventory
        if (matches.length === 0) {
          const itemName = String(item.productName || '').trim();
          if (!itemName) throw new Error('Item name is required');
          const unit = String(item.unit || 'pcs');
          const brandKey = String(item.brandId || draft.brandId || defaultFallbackBrand);
          const subtotal = cents(q * rate * (unit === 'gram' || unit === 'ml' ? 0.001 : 1));
          const list = groups.get(brandKey) || [];
          list.push({
            ...item,
            id: item.id || crypto.randomUUID(),
            brandId: brandKey,
            productId: undefined,
            productName: itemName,
            quantity: q,
            rate,
            unit,
            subtotal,
            stockQuantity: 0,
            gstPercent: Number(item.gstPercent ?? 0),
            hsnCode: item.hsnCode || undefined,
            sku: item.sku || undefined,
            serialOrBatch: item.serialOrBatch || undefined,
            warrantyNote: item.warrantyNote || undefined,
            isServiceOrAdhoc: true,
            isNonStock: true,
            billedWithoutFullStock: false,
            stockShortage: 0,
          });
          groups.set(brandKey, list);
          continue;
        }

        if (matches.length > 1) {
          throw new Error(`Multiple products named "${item.productName}" exist. Please select the exact item from the list.`);
        }

        const p = matches[0];
        if (p.isActive === false || p.isArchived === true) {
          throw new Error(`Product "${p.name}" is inactive or archived`);
        }

        const unit = String(item.unit || p.unit || 'pcs');
        let factor = 1;
        if (unit === p.unit) {
          factor = 1;
        } else if ((unit === 'gram' && p.unit === 'kg') || (unit === 'ml' && p.unit === 'ltr')) {
          factor = 0.001;
        } else if ((unit === 'kg' && p.unit === 'gram') || (unit === 'ltr' && p.unit === 'ml')) {
          factor = 1000;
        } else if (isNonStockProduct(p) || allowInsufficientStock) {
          factor = 1;
        } else {
          throw new Error(`Unsupported unit conversion for ${p.name}`);
        }

        const nonStock = isNonStockProduct(p);
        let stockShortage = 0;
        let billedWithoutFullStock = false;
        let stockDeductQty = 0;

        if (!nonStock) {
          stockDeductQty = q * factor;
          const prevStock = Number(p.currentStock ?? 0);
          const rawNextStock = Number((prevStock - stockDeductQty).toFixed(4));
          if (rawNextStock < -0.000001) {
            if (!allowInsufficientStock) {
              throw new Error('Insufficient stock: ' + p.name);
            }
            billedWithoutFullStock = true;
            hasStockShortage = true;
            stockShortage = Number((stockDeductQty - Math.max(0, prevStock)).toFixed(4));
          }
          // Preserve real stock balance (including negative deficit) so inventory can be reconciled later
          p.currentStock = rawNextStock;
          changed.set(p.id, p);
        }

        const subtotal = cents(q * rate * (unit === 'gram' || unit === 'ml' ? 0.001 : 1));
        const allowedRates = [p.defaultRate, p.wholesaleRate, p.retailPrice].filter((v) => v != null).map(Number);
        if (req.user.role !== 'super_admin' && !allowedRates.some((v) => Math.abs(v - rate) < 0.005)) {
          throw new Error('Only Super Admin can change the price of ' + p.name);
        }
        const brandKey = p.brandId || defaultFallbackBrand;
        const list = groups.get(brandKey) || [];
        list.push({
          ...item,
          id: item.id || crypto.randomUUID(),
          brandId: brandKey,
          productId: p.id,
          productName: p.name,
          quantity: q,
          rate,
          unit,
          subtotal,
          stockQuantity: stockDeductQty,
          gstPercent: Number(p.gstPercent ?? item.gstPercent ?? 0),
          hsnCode: item.hsnCode || p.hsnCode || undefined,
          sku: item.sku || p.sku || p.code || undefined,
          serialOrBatch: item.serialOrBatch || p.serialNumber || p.batchNumber || undefined,
          warrantyNote: item.warrantyNote || p.warrantyPeriod || undefined,
          isServiceOrAdhoc: nonStock,
          isNonStock: nonStock,
          billedWithoutFullStock,
          stockShortage,
        });
        groups.set(brandKey, list);
      }

      // Check brand access for non-Super Admins
      const allowedBrands = await getAllowedBrandIdsForUser(req.user);
      if (allowedBrands !== null && [...groups.keys()].some((id) => !allowedBrands.has(id))) {
        throw new Error('Brand access denied');
      }

      const configs = [...groups.keys()].map((id) => {
        const b = brands.find((x: any) => x.id === id);
        if (!b || b.status === 'inactive' || b.status === 'archived' || (b.config as any)?.active === false) {
          throw new Error(`Brand "${b?.name || id}" is inactive or archived`);
        }
        return b;
      });

      const identityOf = (b: any) => {
        const c: any = b.config || {};
        return JSON.stringify([
          c.legalEntity || c.legalEntityId || base.name || 'default',
          c.gst ?? base.gst ?? '',
          c.upiId ?? base.upiId ?? '',
          c.bankAccount || c.bankDetails?.accountNumber || 'default',
        ]);
      };
      const requiresSeparatePayment = new Set(configs.map(identityOf)).size > 1;
      const allowSeparatePayments = Boolean(draft.allowSeparatePayments && draft.perBrandPayments);

      if (requiresSeparatePayment && !allowSeparatePayments) {
        const err: any = new Error('Selected brands have different legal entities or payment accounts. Use Separate Payments mode to collect each brand independently.');
        err.code = 'SEPARATE_PAYMENT_REQUIRED';
        err.brands = configs.map((b: any) => ({ id: b.id, name: b.name, upiId: b.config?.upiId, bankAccount: b.config?.bankAccount, gst: b.config?.gst }));
        throw err;
      }

      const all = [...groups.values()].flat();
      const gross = all.reduce((n, i) => n + i.subtotal, 0);
      const discount = Math.min(gross, Math.max(0, cents(draft.discountAmount || 0)));
      if (!Number.isFinite(discount)) throw new Error('Invalid discount');
      if (discount && req.user.role !== 'super_admin') throw new Error('Only Super Admin can apply discounts');

      const calc = billTotals(all.map((i) => ({ base: i.subtotal, gst: i.gstPercent })), discount);
      all.forEach((i, n) => {
        const l = calc.lines[n];
        i.discount = l.discount;
        i.taxAmount = l.tax / 100;
        i.total = l.total / 100;
      });

      const grandTotalPaise = all.reduce((n, i) => n + cents(i.total), 0);
      const paymentMethod = String(draft.paymentMethod || 'Cash');
      if (!['Cash', 'UPI', 'Card', 'Bank Transfer', 'Pending', 'Split'].includes(paymentMethod)) {
        throw new Error('Invalid payment method');
      }

      const tenders = paymentMethod === 'Split' ? draft.splitPayments : [{ method: paymentMethod, amount: grandTotalPaise / 100, reference: draft.paymentReference || '' }];
      if (!allowSeparatePayments) {
        if (
          !Array.isArray(tenders) ||
          !tenders.length ||
          tenders.some((t: any) => !['Cash', 'UPI', 'Card', 'Bank Transfer', 'Pending'].includes(t.method) || !Number.isFinite(Number(t.amount)) || Number(t.amount) < 0) ||
          tenders.reduce((n: number, t: any) => n + cents(t.amount), 0) !== grandTotalPaise
        ) {
          throw new Error('Tender amounts must equal total invoice amount');
        }
      }

      const tenderRemaining = (tenders || []).map((t: any) => ({ ...t, left: cents(t.amount) }));
      const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());

      const saved: any[] = [];
      const allAllocations: any[] = [];
      let totalPaidPaise = 0;

      for (const b of configs) {
        const c: any = b.config || {};
        const prefix = String(c.prefix || '').toUpperCase().trim();
        if (!/^[A-Z0-9]{1,8}$/.test(prefix)) throw new Error(`Invalid invoice prefix for ${b.name}`);
        const fy = getFinancialYearCode(today, Number(c.financialYearStartMonth || 4));

        // Atomic FY sequence increment (PostgreSQL ON CONFLICT or in-memory lookup)
        let seqNum = 1;
        if (isPostgresConfigured) {
          const seq: any = await tx.execute(
            sql`INSERT INTO brand_invoice_sequences(brand_id,fy,n) VALUES(${b.id},${fy},1) ON CONFLICT(brand_id,fy) DO UPDATE SET n=brand_invoice_sequences.n+1 RETURNING n`
          );
          seqNum = Number((seq.rows || seq)[0].n);
        } else {
          const existingSeqRows = await tx.select().from(schema.brandInvoiceSequences);
          const match = existingSeqRows.find((r: any) => r.brandId === b.id && r.fy === fy);
          if (match) {
            seqNum = Number(match.n || 0) + 1;
            const filtered = existingSeqRows.filter((r: any) => !(r.brandId === b.id && r.fy === fy));
            await tx.delete(schema.brandInvoiceSequences);
            for (const row of filtered) await tx.insert(schema.brandInvoiceSequences).values(row);
            await tx.insert(schema.brandInvoiceSequences).values({ brandId: b.id, fy, n: seqNum });
          } else {
            seqNum = Math.max(1, Number(c.startingSequence || 1));
            await tx.insert(schema.brandInvoiceSequences).values({ brandId: b.id, fy, n: seqNum });
          }
        }

        const invoiceNumber = `${prefix}/${fy}/${String(seqNum).padStart(5, '0')}`;
        const dup = await tx.select().from(schema.sales).where(eq(schema.sales.invoiceNumber, invoiceNumber));
        if (dup.length) throw new Error(`Invoice number conflict: ${invoiceNumber}`);

        const items = groups.get(b.id)!;
        const brandTotalPaise = items.reduce((n, i) => n + cents(i.total), 0);
        let splits: any[] = [];
        let brandMethod = paymentMethod;

        if (allowSeparatePayments) {
          const bp = draft.perBrandPayments[b.id];
          if (!bp || !['Cash', 'UPI', 'Card', 'Bank Transfer', 'Pending'].includes(bp.method)) {
            throw new Error(`Select payment method for brand ${b.name}`);
          }
          brandMethod = bp.method;
          const paidAmt = bp.method === 'Pending' ? 0 : Math.min(brandTotalPaise, Math.max(0, cents(bp.amount ?? brandTotalPaise / 100)));
          if (paidAmt > 0) splits.push({ method: bp.method, amount: paidAmt / 100, reference: String(bp.reference || '') });
          if (paidAmt < brandTotalPaise) splits.push({ method: 'Pending', amount: (brandTotalPaise - paidAmt) / 100, reference: '' });
        } else {
          let due = brandTotalPaise;
          for (const t of tenderRemaining) {
            const a = Math.min(due, t.left);
            if (a > 0) {
              splits.push({ method: t.method, amount: a / 100, reference: String(t.reference || '') });
              t.left -= a;
              due -= a;
            }
          }
        }

        const invoicePaidPaise = splits.filter((t) => t.method !== 'Pending').reduce((n, t) => n + cents(t.amount), 0);
        if (invoicePaidPaise < brandTotalPaise && !draft.customerId) {
          throw new Error(`Credit/partial payment for ${b.name} requires selecting a customer`);
        }
        totalPaidPaise += invoicePaidPaise;

        const saleId = crypto.randomUUID();
        const [sale] = await tx.insert(schema.sales).values({
          id: saleId,
          checkoutId: draft.id,
          brandId: b.id,
          businessSnapshot: { ...base, ...c, name: b.name, legalEntity: c.legalEntity || base.name, gst: c.gst ?? base.gst },
          invoiceNumber,
          date: today,
          customerId: draft.customerId || null,
          customerName: String(draft.customerName || 'Walk-in Customer'),
          customerContact: draft.customerContact || null,
          items: items.map((i) => ({ ...i, subtotal: i.subtotal / 100, discount: i.discount / 100 })),
          subTotal: items.reduce((n, i) => n + i.subtotal, 0) / 100,
          discountAmount: items.reduce((n, i) => n + i.discount, 0) / 100,
          taxAmount: items.reduce((n, i) => n + cents(i.taxAmount), 0) / 100,
          totalAmount: brandTotalPaise / 100,
          amountPaid: invoicePaidPaise / 100,
          isPaid: invoicePaidPaise === brandTotalPaise,
          status: 'Issued',
          splitPayments: splits,
          paymentAllocations: splits,
          paymentMethod: brandMethod,
          createdBy: String(req.user.id),
          category: 'General',
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        }).returning();
        saved.push(sale);

        // Save payment allocations
        for (const sp of splits) {
          const spPaise = cents(sp.amount);
          if (spPaise > 0) {
            const [alloc] = await tx.insert(schema.paymentAllocations).values({
              id: `pa_${crypto.randomUUID()}`,
              checkoutId: draft.id,
              saleId,
              brandId: b.id,
              method: sp.method,
              amountPaise: spPaise,
              reference: sp.reference || null,
              allocatedBy: String(req.user.username || req.user.id),
              createdAt: new Date(),
            }).returning();
            allAllocations.push(alloc);
          }
        }

        // Auto-post double-entry journal lines when running without PG triggers (in-memory preview)
        if (!isPostgresConfigured) {
          const taxPaise = items.reduce((n, i) => n + cents(i.taxAmount), 0);
          const netPaise = brandTotalPaise - taxPaise;
          if (netPaise > 0) {
            await tx.insert(schema.accountingJournal).values({
              id: `auto:sale:${saleId}:net`, brandId: b.id, postingDate: today, sourceRef: invoiceNumber,
              description: `Sale ${invoiceNumber}`, actor: String(req.user.id), debitAccount: 'receivable', creditAccount: 'sales', amountPaise: netPaise, createdAt: new Date(),
            });
          }
          if (taxPaise > 0) {
            await tx.insert(schema.accountingJournal).values({
              id: `auto:sale:${saleId}:tax`, brandId: b.id, postingDate: today, sourceRef: invoiceNumber,
              description: `Output tax ${invoiceNumber}`, actor: String(req.user.id), debitAccount: 'receivable', creditAccount: 'tax', amountPaise: taxPaise, createdAt: new Date(),
            });
          }
          const cashPaise = splits.filter((t) => t.method === 'Cash').reduce((n, t) => n + cents(t.amount), 0);
          const elecPaise = invoicePaidPaise - cashPaise;
          if (cashPaise > 0) {
            await tx.insert(schema.accountingJournal).values({
              id: `auto:sale:${saleId}:cash`, brandId: b.id, postingDate: today, sourceRef: invoiceNumber,
              description: `Cash receipt ${invoiceNumber}`, actor: String(req.user.id), debitAccount: 'cash', creditAccount: 'receivable', amountPaise: cashPaise, createdAt: new Date(),
            });
          }
          if (elecPaise > 0) {
            await tx.insert(schema.accountingJournal).values({
              id: `auto:sale:${saleId}:electronic`, brandId: b.id, postingDate: today, sourceRef: invoiceNumber,
              description: `Electronic receipt ${invoiceNumber}`, actor: String(req.user.id), debitAccount: 'clearing', creditAccount: 'receivable', amountPaise: elecPaise, createdAt: new Date(),
            });
          }
        }
      }

      // Persist checkout group header
      await tx.insert(schema.checkoutGroups).values({
        id: draft.id,
        customerId: draft.customerId || null,
        customerName: String(draft.customerName || 'Walk-in Customer'),
        brandIds: configs.map((b: any) => b.id),
        totalPaise: grandTotalPaise,
        paidPaise: totalPaidPaise,
        paymentMode: allowSeparatePayments ? 'separate' : 'combined',
        paymentMethod,
        splitPayments: tenders || [],
        createdBy: String(req.user.id),
        createdAt: new Date(),
      });

      // Deduct product stock and write stock movements
      const updatedProducts: any[] = [];
      for (const p of changed.values()) {
        const [row] = await tx.update(schema.products).set({ currentStock: p.currentStock }).where(eq(schema.products.id, p.id)).returning();
        updatedProducts.push(row);
        const soldItems = all.filter((i) => i.productId === p.id && !i.isNonStock);
        const soldQty = soldItems.reduce((n, i) => n + Number(i.stockQuantity || 0), 0);
        const shortageNote = Number(p.currentStock) < 0 ? ' (insufficient stock billed)' : '';
        await tx.insert(schema.stockMovements).values({
          id: `mov_${crypto.randomUUID()}`,
          productId: p.id,
          brandId: p.brandId,
          movementType: 'sale',
          quantityDelta: -soldQty,
          stockAfter: p.currentStock,
          referenceType: 'checkout',
          referenceId: draft.id,
          notes: `Checkout ${draft.id}${shortageNote}`,
          actor: String(req.user.username || req.user.id),
          createdAt: new Date(),
        });
      }

      // Update customer pending balance
      const customers: any[] = [];
      const unpaidPaise = grandTotalPaise - totalPaidPaise;
      if (draft.customerId && unpaidPaise > 0) {
        const [cust] = await tx.select().from(schema.customers).where(eq(schema.customers.id, draft.customerId));
        if (!cust) throw new Error('Customer not found');
        const nextBalance = Number(((Number(cust.pendingBalance || 0) * 100 + unpaidPaise) / 100).toFixed(2));
        const [updatedCust] = await tx.update(schema.customers).set({ pendingBalance: nextBalance }).where(eq(schema.customers.id, draft.customerId)).returning();
        customers.push(updatedCust);
      }

      await writeAuditLog({
        req,
        brandId: configs.length === 1 ? configs[0].id : null,
        category: 'Sales',
        action: configs.length > 1 ? 'Mixed-Brand Checkout' : 'Invoice Issued',
        entityType: 'checkout_groups',
        entityId: draft.id,
        afterData: { invoices: saved.map((s) => ({ id: s.id, brandId: s.brandId, invoiceNumber: s.invoiceNumber, totalAmount: s.totalAmount })), paymentMode: allowSeparatePayments ? 'separate' : 'combined' },
        details: `Created ${saved.length} invoice(s): ${saved.map((s) => s.invoiceNumber).join(', ')}`,
      }, tx);

      return {
        checkoutId: draft.id,
        sales: saved,
        products: updatedProducts,
        customers,
        paymentAllocations: allAllocations,
        paymentMode: allowSeparatePayments ? 'separate' : 'combined',
        hasStockShortage,
      };
    };

    const result = isPostgresConfigured
      ? await db.transaction(executeCheckout)
      : await withCheckoutLock(() => executeCheckout(db));

    for (const entity of ['sales', 'products', 'customers']) {
      for (const row of (result as any)[entity] || []) {
        req.app.get('io')?.to('admin').emit('db_change', { entity, action: 'upsert', data: row, id: row.id });
      }
    }
    res.json(result);
  } catch (e: any) {
    res.status(e?.code === 'SEPARATE_PAYMENT_REQUIRED' ? 409 : 400).json({
      error: e.message,
      ...(e?.code ? { code: e.code, brands: e.brands } : {}),
    });
  }
});

// Non-destructive invoice cancellation (reversal record + stock restore + credit adjustment)
router.post('/sales/:id/cancel', requireSuperAdmin, async (req: any, res) => {
  try {
    const saleId = String(req.params.id);
    const reason = String(req.body?.reason || '').trim();
    if (!reason) return res.status(400).json({ error: 'Cancellation reason is required' });

    const [sale] = await db.select().from(schema.sales).where(eq(schema.sales.id, saleId));
    if (!sale) return res.status(404).json({ error: 'Invoice not found' });
    if (sale.status === 'Cancelled') return res.status(409).json({ error: 'Invoice is already cancelled' });

    const priorAdj = (await db.select().from(schema.invoiceAdjustments)).filter((a: any) => a.saleId === saleId && a.kind === 'return');
    const returnedPaise = priorAdj.reduce((n: number, a: any) => n + Number(a.amountPaise || 0), 0);
    const remainingPaise = Math.max(0, cents(sale.totalAmount) - returnedPaise);
    if (remainingPaise <= 0) return res.status(400).json({ error: 'Invoice has no remaining value to cancel' });

    // Restore stock for remaining stock-tracked items
    for (const item of (sale.items as any[]) || []) {
      if (!item.productId || item.isNonStock) continue;
      const [prod] = await db.select().from(schema.products).where(eq(schema.products.id, item.productId));
      if (prod && !isNonStockProduct(prod)) {
        const restoreQty = Number(item.stockQuantity ?? item.quantity ?? 0);
        if (restoreQty <= 0) continue;
        const nextStock = Number((Number(prod.currentStock || 0) + restoreQty).toFixed(4));
        await db.update(schema.products).set({ currentStock: nextStock }).where(eq(schema.products.id, prod.id));
        await db.insert(schema.stockMovements).values({
          id: `mov_${crypto.randomUUID()}`,
          productId: prod.id,
          brandId: sale.brandId,
          movementType: 'cancellation_return',
          quantityDelta: restoreQty,
          stockAfter: nextStock,
          referenceType: 'sale_cancellation',
          referenceId: saleId,
          notes: `Cancelled ${sale.invoiceNumber}: ${reason}`,
          actor: String(req.user.username || req.user.id),
          createdAt: new Date(),
        });
      }
    }

    const adjId = `cnl_${crypto.randomUUID()}`;
    await db.insert(schema.invoiceAdjustments).values({
      id: adjId,
      saleId,
      kind: 'cancellation',
      amountPaise: remainingPaise,
      details: { reason, invoiceNumber: sale.invoiceNumber },
      actor: String(req.user.id),
      createdAt: new Date(),
    });

    const unpaidPaise = Math.max(0, cents(sale.totalAmount) - cents(sale.amountPaid) - returnedPaise);
    if (sale.customerId && unpaidPaise > 0) {
      const [cust] = await db.select().from(schema.customers).where(eq(schema.customers.id, sale.customerId));
      if (cust) {
        const nextBal = Math.max(0, Number(((Number(cust.pendingBalance || 0) * 100 - Math.min(unpaidPaise, remainingPaise)) / 100).toFixed(2)));
        await db.update(schema.customers).set({ pendingBalance: nextBal }).where(eq(schema.customers.id, sale.customerId));
      }
    }

    const [updated] = await db.update(schema.sales).set({
      status: 'Cancelled',
      isPaid: true,
      cancelledAt: new Date(),
      cancelledReason: reason,
      updatedAt: new Date().toISOString(),
    }).where(eq(schema.sales.id, saleId)).returning();

    await writeAuditLog({
      req,
      brandId: sale.brandId,
      category: 'Sales',
      action: 'Invoice Cancelled (Reversal)',
      entityType: 'sales',
      entityId: saleId,
      afterData: { status: 'Cancelled', reason, reversedAmount: remainingPaise / 100 },
      details: `Cancelled invoice ${sale.invoiceNumber} — ₹${(remainingPaise / 100).toFixed(2)} reversed (${reason})`,
    });

    res.json({ success: true, sale: updated, adjustmentId: adjId });
  } catch (e: any) {
    res.status(400).json({ error: e.message || 'Cancellation failed' });
  }
});

// Brand financial reconciliation (dual PG / memory)
router.get('/finance/reconcile/:id', requireSuperAdmin, async (req, res) => {
  try {
    const id = String(req.params.id);
    const sales = (await db.select().from(schema.sales)).filter((x: any) => id === 'all' || x.brandId === id);
    const adj = await db.select().from(schema.invoiceAdjustments);
    const rows = sales.map((s: any) => {
      const ret = adj.filter((a: any) => a.saleId === s.id && (a.kind === 'return' || a.kind === 'cancellation')).reduce((n: number, a: any) => n + Number(a.amountPaise || 0), 0);
      const ref = adj.filter((a: any) => a.saleId === s.id && a.kind === 'refund').reduce((n: number, a: any) => n + Number(a.amountPaise || 0), 0);
      return {
        id: s.id,
        brand_id: s.brandId,
        invoice_number: s.invoiceNumber,
        status: s.status || 'Issued',
        total_amount: s.totalAmount,
        amount_paid: s.amountPaid,
        returned_paise: ret,
        refunded_paise: ref,
        balance_paise: cents(s.totalAmount) - ret - cents(s.amountPaid) + ref,
      };
    });
    res.json(rows);
  } catch (e: any) {
    res.status(400).json({ error: e.message });
  }
});

router.get('/finance/backup/:id', requireSuperAdmin, async (req: any, res) => {
  try {
    const id = String(req.params.id);
    const info = await createServerSnapshot(id, String(req.user.username || req.user.id));
    const filePath = safeBackupPath(info.filename);
    const content = fs.readFileSync(filePath, 'utf8');
    await writeAuditLog({
      req,
      brandId: id === 'all' ? null : id,
      category: 'Backup',
      action: 'Brand Backup Exported',
      entityType: 'backup',
      entityId: info.filename,
      details: `Exported backup for ${id} (sha256:${info.checksum.slice(0, 12)})`,
    });
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Content-Disposition', `attachment; filename="${info.filename}"`);
    res.send(content);
  } catch (e: any) {
    res.status(400).json({ error: e.message });
  }
});

router.post('/finance/refund', requireSuperAdmin, async (req: any, res) => {
  try {
    const { id, saleId, method, reference } = req.body || {};
    const amount = cents(req.body?.amount);
    if (!id || !saleId || !Number.isSafeInteger(amount) || amount <= 0 || !['Cash', 'UPI', 'Card', 'Bank Transfer'].includes(method) || !reference) {
      throw new Error('Invalid refund details');
    }
    const [s] = await db.select().from(schema.sales).where(eq(schema.sales.id, String(saleId)));
    if (!s) throw new Error('Unknown invoice');
    const adj = (await db.select().from(schema.invoiceAdjustments)).filter((a: any) => a.saleId === saleId);
    const returned = adj.filter((a: any) => a.kind === 'return' || a.kind === 'cancellation').reduce((n: number, a: any) => n + Number(a.amountPaise || 0), 0);
    const refunded = adj.filter((a: any) => a.kind === 'refund').reduce((n: number, a: any) => n + Number(a.amountPaise || 0), 0);
    const limit = Math.max(0, cents(s.amountPaid) - cents(s.totalAmount) + returned - refunded);
    if (amount > limit) throw new Error(`Refund exceeds available credit balance (₹${(limit / 100).toFixed(2)})`);
    await db.insert(schema.invoiceAdjustments).values({
      id: String(id),
      saleId: String(saleId),
      kind: 'refund',
      amountPaise: amount,
      details: { method, reference },
      actor: String(req.user.id),
      createdAt: new Date(),
    });
    await writeAuditLog({
      req,
      brandId: s.brandId,
      category: 'Finance',
      action: 'Refund Recorded',
      entityType: 'sales',
      entityId: s.id,
      details: `Refunded ₹${(amount / 100).toFixed(2)} via ${method} for ${s.invoiceNumber} (${reference})`,
    });
    res.json({ success: true });
  } catch (e: any) {
    res.status(400).json({ error: e.message });
  }
});

router.post('/finance/return', requireSuperAdmin, async (req: any, res) => {
  try {
    const { id, saleId, reason, lines } = req.body || {};
    if (!id || !saleId || !reason) throw new Error('Return ID, invoice and reason required');
    const [s] = await db.select().from(schema.sales).where(eq(schema.sales.id, String(saleId)));
    if (!s) throw new Error('Unknown invoice');
    const prior = (await db.select().from(schema.invoiceAdjustments)).filter((a: any) => a.saleId === saleId && a.kind === 'return');
    const items = (s.items as any[]) || [];
    const used = items.map(() => 0);
    let oldAmount = 0;
    for (const row of prior) {
      oldAmount += Number(row.amountPaise || 0);
      if (Array.isArray((row.details as any)?.lines)) {
        for (const l of (row.details as any).lines) used[l.index] = (used[l.index] || 0) + Number(l.quantity || 0);
      }
    }
    const selected = lines ?? items.map((i, index) => ({ index, quantity: Number(i.quantity) - used[index] })).filter((l) => l.quantity > 0);
    if (!Array.isArray(selected) || !selected.length) throw new Error('Select return quantities');
    const seen = new Set();
    let amount = 0;
    for (const l of selected) {
      const i = items[l.index];
      if (!Number.isInteger(l.index) || !i || seen.has(l.index) || !Number.isFinite(l.quantity) || l.quantity <= 0 || l.quantity > Number(i.quantity) - used[l.index] + 1e-9) {
        throw new Error('Invalid return line');
      }
      seen.add(l.index);
      const lineTotal = cents(i.total);
      amount += Math.round((lineTotal * (used[l.index] + l.quantity)) / Number(i.quantity)) - Math.round((lineTotal * used[l.index]) / Number(i.quantity));
      if (i.productId && !i.isNonStock) {
        const [prod] = await db.select().from(schema.products).where(eq(schema.products.id, i.productId));
        if (prod && !isNonStockProduct(prod)) {
          const stockQty = (Number(i.stockQuantity ?? i.quantity) * l.quantity) / Number(i.quantity);
          if (stockQty <= 0) continue;
          const nextStock = Number((Number(prod.currentStock || 0) + stockQty).toFixed(4));
          await db.update(schema.products).set({ currentStock: nextStock }).where(eq(schema.products.id, prod.id));
          await db.insert(schema.stockMovements).values({
            id: `mov_${crypto.randomUUID()}`,
            productId: prod.id,
            brandId: s.brandId,
            movementType: 'sales_return',
            quantityDelta: stockQty,
            stockAfter: nextStock,
            referenceType: 'return',
            referenceId: String(id),
            notes: `Return on ${s.invoiceNumber}: ${reason}`,
            actor: String(req.user.username || req.user.id),
            createdAt: new Date(),
          });
        }
      }
    }
    if (amount <= 0 || oldAmount + amount > cents(s.totalAmount)) throw new Error('Invalid return value');
    await db.insert(schema.invoiceAdjustments).values({
      id: String(id),
      saleId: String(saleId),
      kind: 'return',
      amountPaise: amount,
      details: { reason, lines: selected },
      actor: String(req.user.id),
      createdAt: new Date(),
    });
    const beforeDue = Math.max(0, cents(s.totalAmount) - cents(s.amountPaid) - oldAmount);
    const reduction = Math.min(beforeDue, amount);
    if (s.customerId && reduction > 0) {
      const [cust] = await db.select().from(schema.customers).where(eq(schema.customers.id, s.customerId));
      if (cust) {
        const nextBal = Math.max(0, Number(((Number(cust.pendingBalance || 0) * 100 - reduction) / 100).toFixed(2)));
        await db.update(schema.customers).set({ pendingBalance: nextBal }).where(eq(schema.customers.id, s.customerId));
      }
    }
    const isFullReturn = oldAmount + amount >= cents(s.totalAmount);
    await db.update(schema.sales).set({ isPaid: beforeDue <= amount, status: isFullReturn ? 'Returned' : 'Partially Returned' }).where(eq(schema.sales.id, String(saleId)));
    await writeAuditLog({
      req,
      brandId: s.brandId,
      category: 'Finance',
      action: isFullReturn ? 'Full Sales Return' : 'Partial Sales Return',
      entityType: 'sales',
      entityId: s.id,
      details: `Returned ₹${(amount / 100).toFixed(2)} on ${s.invoiceNumber} (${reason})`,
    });
    res.json({ success: true, returnedAmount: amount / 100 });
  } catch (e: any) {
    res.status(400).json({ error: e.message });
  }
});

router.get('/finance/brands/:id', requireSuperAdmin, async (req, res) => {
  try {
    const id = String(req.params.id);
    const sales = await db.select().from(schema.sales).where(eq(schema.sales.brandId, id));
    const purchases = await db.select().from(schema.purchases).where(eq(schema.purchases.brandId, id));
    const expenses = await db.select().from(schema.expenses).where(eq(schema.expenses.brandId, id));
    const saleIds = new Set(sales.map((s: any) => s.id));
    const adjustments = (await db.select().from(schema.invoiceAdjustments)).filter((a: any) => saleIds.has(a.saleId));
    res.json({ sales, purchases, expenses, adjustments });
  } catch (e: any) {
    res.status(400).json({ error: e.message });
  }
});

router.put('/finance/access/:id', requireSuperAdmin, async (req: any, res) => {
  try {
    const userId = Number(req.params.id);
    const ids: string[] = req.body?.brandIds;
    if (!Number.isInteger(userId) || !Array.isArray(ids) || ids.some((x) => typeof x !== 'string')) {
      throw new Error('Invalid brand access assignment');
    }
    const existingAll = await db.select().from(schema.brandUserAccess);
    const kept = existingAll.filter((r: any) => Number(r.userId) !== userId);
    if (isPostgresConfigured) {
      await db.transaction(async (tx) => {
        await tx.delete(schema.brandUserAccess).where(eq(schema.brandUserAccess.userId, userId));
        for (const b of new Set(ids)) {
          await tx.insert(schema.brandUserAccess).values({ userId, brandId: b });
        }
      });
    } else {
      await db.delete(schema.brandUserAccess);
      for (const row of kept) await db.insert(schema.brandUserAccess).values(row);
      for (const b of new Set(ids)) await db.insert(schema.brandUserAccess).values({ userId, brandId: b });
    }
    await writeAuditLog({
      req,
      category: 'UserManagement',
      action: 'Brand Access Updated',
      entityType: 'users',
      entityId: String(userId),
      afterData: { brandIds: [...new Set(ids)] },
      details: `Assigned brands [${[...new Set(ids)].join(', ')}] to user #${userId}`,
    });
    res.json({ success: true, userId, brandIds: [...new Set(ids)] });
  } catch (e: any) {
    res.status(400).json({ error: e.message });
  }
});

router.post('/finance/receipt', requireSuperAdmin, async (req: any, res) => {
  try {
    const { id, saleId, method, reference } = req.body || {};
    const amount = cents(req.body?.amount);
    if (!id || !saleId || !Number.isSafeInteger(amount) || amount <= 0 || !['Cash', 'UPI', 'Card', 'Bank Transfer'].includes(method) || (method !== 'Cash' && !reference)) {
      throw new Error('Invalid receipt details');
    }
    const [s] = await db.select().from(schema.sales).where(eq(schema.sales.id, String(saleId)));
    if (!s) throw new Error('Invoice not found');
    const adj = (await db.select().from(schema.invoiceAdjustments)).filter((a: any) => a.saleId === saleId && (a.kind === 'return' || a.kind === 'cancellation'));
    const ret = adj.reduce((n: number, a: any) => n + Number(a.amountPaise || 0), 0);
    const due = Math.max(0, cents(s.totalAmount) - cents(s.amountPaid) - ret);
    if (amount > due) throw new Error(`Receipt exceeds outstanding balance (₹${(due / 100).toFixed(2)})`);
    await db.insert(schema.invoiceAdjustments).values({
      id: String(id),
      saleId: String(saleId),
      kind: 'receipt',
      amountPaise: amount,
      details: { method, reference: reference || '' },
      actor: String(req.user.id),
      createdAt: new Date(),
    });
    await db.insert(schema.paymentAllocations).values({
      id: `pa_${crypto.randomUUID()}`,
      checkoutId: s.checkoutId || null,
      saleId: s.id,
      brandId: s.brandId,
      method,
      amountPaise: amount,
      reference: reference || null,
      allocatedBy: String(req.user.username || req.user.id),
      createdAt: new Date(),
    });
    const [updated] = await db.update(schema.sales).set({
      amountPaid: (cents(s.amountPaid) + amount) / 100,
      isPaid: amount === due,
    }).where(eq(schema.sales.id, String(saleId))).returning();
    if (s.customerId) {
      const [cust] = await db.select().from(schema.customers).where(eq(schema.customers.id, s.customerId));
      if (cust) {
        const nextBal = Math.max(0, Number(((Number(cust.pendingBalance || 0) * 100 - amount) / 100).toFixed(2)));
        await db.update(schema.customers).set({ pendingBalance: nextBal }).where(eq(schema.customers.id, s.customerId));
      }
    }
    await writeAuditLog({
      req,
      brandId: s.brandId,
      category: 'Finance',
      action: 'Receipt Recorded',
      entityType: 'sales',
      entityId: s.id,
      details: `Received ₹${(amount / 100).toFixed(2)} via ${method} against ${s.invoiceNumber}`,
    });
    res.json(updated);
  } catch (e: any) {
    res.status(400).json({ error: e.message });
  }
});

createCrudEndpoints('brands', schema.brands);
createCrudEndpoints('products', schema.products);
createCrudEndpoints('customers', schema.customers);
createCrudEndpoints('sales', schema.sales);
createCrudEndpoints('expenses', schema.expenses);
createCrudEndpoints('suppliers', schema.suppliers);
createCrudEndpoints('purchases', schema.purchases);
createCrudEndpoints('settlements', schema.settlements);
createCrudEndpoints('future_orders', schema.futureOrders);
createCrudEndpoints('roles', schema.roles);


createCrudEndpoints('nandu_users', schema.nanduUsers);
createCrudEndpoints('nandu_tokens', schema.nanduTokens);
createCrudEndpoints('nandu_packages', schema.nanduPackages);
createCrudEndpoints('nandu_versions', schema.nanduVersions);
createCrudEndpoints('nandu_authors', schema.nanduAuthors);
createCrudEndpoints('nandu_dist_tags', schema.nanduDistTags);
createCrudEndpoints('nandu_hooks', schema.nanduHooks);
createCrudEndpoints('nandu_organizations', schema.nanduOrganizations);
createCrudEndpoints('nandu_teams', schema.nanduTeams);
createCrudEndpoints('nandu_tarballs', schema.nanduTarballs);
export default router;


// Dedicated logo endpoints. The logo is persisted in PostgreSQL inside business_settings.data.
router.get('/business/logo', requireAuth, async (_req, res) => {
  try {
    const rows = await db.select().from(schema.businessSettings)
      .where(eq(schema.businessSettings.id, 'default'));
    res.json({ logo: (rows[0]?.data as any)?.logo || null });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to load logo' });
  }
});

router.post('/business/logo', requireSuperAdmin, async (req: any, res) => {
  try {
    const logo = req.body?.logo ?? null;
    if (logo && (String(logo).length > 700_000 || !/^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/.test(String(logo)))) {
      return res.status(400).json({ error: 'Logo must be a PNG, JPEG, or WebP image under 500 KB' });
    }
    const rows = await db.select().from(schema.businessSettings)
      .where(eq(schema.businessSettings.id, 'default'));
    const current = rows[0]?.data || {};
    const data = { ...current, logo };

    const result = await db.insert(schema.businessSettings)
      .values({ id: 'default', data, updatedAt: new Date() })
      .onConflictDoUpdate({
        target: schema.businessSettings.id,
        set: { data, updatedAt: new Date() }
      })
      .returning();

    await writeAuditLog({ req, category: 'Settings', action: 'Business Logo Updated', entityType: 'business_settings', entityId: 'default' });
    res.json({ success: true, business: result[0]?.data, logo });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to save logo' });
  }
});

