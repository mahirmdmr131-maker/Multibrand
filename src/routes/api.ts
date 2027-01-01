import { Router } from 'express';
import { db, getPostgresStatus } from '../db/index.js';
import * as schema from '../db/schema.js';
import { eq, and, sql } from 'drizzle-orm';
import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import fs from 'fs';
import path from 'path';
import net from 'net';

import { accessGuard } from './guard.js';
import { brandDataRoutes } from './brandData.js';
import { billTotals } from '../../utils/totals.js';
const router = Router();
const JWT_SECRET = process.env.JWT_SECRET?.trim();
if (!JWT_SECRET || JWT_SECRET.length < 32) {
  throw new Error('JWT_SECRET is missing or too short. Run npm run setup:lan to generate a strong secret.');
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

// PostgreSQL Live Health & Connection Status Route
router.get('/postgres-status', async (req, res) => {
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

router.post('/postgres-test', async (req, res) => {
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


// Centralized Thermal Printing Endpoint
router.post('/print', async (req, res) => {
  try {
    const { ip, port, data } = req.body;
    if (!ip || !data) {
      return res.status(400).json({ error: 'IP address and base64 print data are required.' });
    }
    
    // Accept raw ESC/POS commands as base64 string
    const buffer = Buffer.from(data, 'base64');
    
    const client = new net.Socket();
    client.connect(port || 9100, ip, () => {
      client.write(buffer);
      client.end();
    });
    
    client.on('error', (err) => {
      console.error('LAN Printer Error:', err);
    });

    res.json({ success: true, message: 'Print job delegated to central server' });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Print job failed' });
  }
});

// Secrets Management Route
router.get('/secrets', requireSuperAdmin, (req: any, res: any) => {
  if (req.user?.role !== 'super_admin') {
    return res.status(403).json({ error: 'Forbidden: Super Admin only' });
  }
  res.status(403).json({error:'Secrets are managed locally on the server'});
});

router.post('/secrets', requireAuth, (req: any, res: any) => {
  if (req.user?.role !== 'super_admin') {
    return res.status(403).json({ error: 'Forbidden: Super Admin only' });
  }
  try {
    const { secrets } = req.body;
    if (typeof secrets !== 'string') {
      return res.status(400).json({ error: 'Invalid payload' });
    }
    const envPath = path.join(process.cwd(), '.env');
    fs.writeFileSync(envPath, secrets, 'utf-8');
    res.json({ success: true, message: 'Secrets updated' });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// Ensure uploads directory exists
const uploadDir = path.join(process.cwd(), 'uploads');
if (!fs.existsSync(uploadDir)) {
  fs.mkdirSync(uploadDir, { recursive: true });
}


// Authentication routes
const failures=new Map<string,{n:number;until:number}>();
router.use('/login',(req,res,next)=>{
  const key=req.ip+'|'+String(req.body?.username||'').trim().toLowerCase(), now=Date.now();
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

router.post('/business-settings', requireAuth, async (req, res) => {
  try {
    const data = req.body?.data;
    if (!data || typeof data !== 'object') return res.status(400).json({ error: 'Business settings data is required' });
    const result = await db.insert(schema.businessSettings).values({ id: 'default', data, updatedAt: new Date() }).onConflictDoUpdate({ target: schema.businessSettings.id, set: { data, updatedAt: new Date() } }).returning();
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

router.delete('/print-templates/:id', requireAuth, async (req, res) => {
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

router.post('/printers', requireAuth, async (req, res) => {
  try {
    const p = req.body || {};
    if (!p.id || !p.name) return res.status(400).json({ error: 'Printer id and name are required' });
    if (p.isDefault) await db.update(schema.printers).set({ isDefault: false });
    const values = { id: String(p.id), name: String(p.name), location: p.location || null, deviceId: p.deviceId || null, agentId: p.agentId || null, driver: p.driver || null, isActive: p.isActive !== false, isDefault: !!p.isDefault, capabilities: p.capabilities || {}, updatedAt: new Date() };
    const result = await db.insert(schema.printers).values(values).onConflictDoUpdate({ target: schema.printers.id, set: values }).returning();
    res.json(result[0]);
  } catch (error: any) { res.status(500).json({ error: error.message || 'Failed to save printer' }); }
});

router.delete('/printers/:id', requireAuth, async (req, res) => {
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
  return supplied === configured;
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

// File upload endpoint for storing invoices/documents on the LAN Server
router.post('/upload', async (req, res) => {
  try {
    const { filename, filedata } = req.body; // Expects base64 filedata
    if (!filename || !filedata) return res.status(400).json({ error: 'Missing filename or filedata' });
    
    const filePath = path.join(uploadDir, path.basename(String(filename)));
    const base64Data = filedata.replace(/^data:([A-Za-z-+/]+);base64,/, '');
    fs.writeFileSync(filePath, base64Data, 'base64');
    
    res.json({ success: true, path: `/uploads/${path.basename(String(filename))}` });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Upload failed' });
  }
});


// -----------------------------------------------------------------------------
// Super Admin data reset. This is intentionally separate from the generic CRUD
// routes and requires a valid Super Admin JWT verified against PostgreSQL.
// Bills and invoices are the same underlying sales table in this application.
// Stock entries are represented by the products table (catalog + stock fields).
// -----------------------------------------------------------------------------
router.post('/admin/reset-transactional-data', requireSuperAdmin, (_req,res)=>res.status(409).json({error:'Destructive reset disabled to preserve financial history'}));

// Full App Data Sync Route (for initial load)
router.get('/sync', requireAuth, async (req, res) => {
  try {
    const users = await db.select().from(schema.users).catch(() => []);
    const products = await db.select().from(schema.products).catch(() => []);
    const customers = await db.select().from(schema.customers).catch(() => []);
    const sales = await db.select().from(schema.sales).catch(() => []);
    const expenses = await db.select().from(schema.expenses).catch(() => []);
    const suppliers = await db.select().from(schema.suppliers).catch(() => []);
    const purchases = await db.select().from(schema.purchases).catch(() => []);
    const settlements = await db.select().from(schema.settlements).catch(() => []);
    const futureOrders = await db.select().from(schema.futureOrders).catch(() => []);
    const roles = await db.select().from(schema.roles).catch(() => []);
    const businessRow = await db.select().from(schema.businessSettings).where(eq(schema.businessSettings.id, 'default')).catch(() => []);
    
    res.json({
      users: users.map(u => ({ ...u, id: String(u.id), passwordHash: '', createdAt: u.createdAt ? new Date(u.createdAt).toISOString() : new Date().toISOString() })),
      roles,
      business: businessRow[0]?.data || null,
      products,
      customers,
      sales,
      expenses,
      suppliers,
      purchases,
      settlements,
      futureOrders,
      pgConnected: true
    });
  } catch (error: any) {
    console.warn('Sync query warning (PostgreSQL offline or table empty):', error.message);
    res.json({
      users: [],
      products: [],
      customers: [],
      sales: [],
      expenses: [],
      suppliers: [],
      purchases: [],
      settlements: [],
      futureOrders: [],
      roles: [],
      business: null,
      pgConnected: false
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

// CRUD Endpoint generator
const createCrudEndpoints = (entityName: string, table: any) => {
  // Get all
  router.get(`/${entityName}`, requireAuth, async (req, res) => {
    try {
      const data = await db.select().from(table);
      res.json(data);
    } catch (e: any) {
      res.json([]);
    }
  });

  // Create or Update (Upsert)
  router.post(`/${entityName}`, ['products','brands','roles'].includes(entityName) ? requireSuperAdmin : requireAuth, async (req, res) => {
    try {
      const data = req.body;
      const updateData = { ...data };
      delete updateData.id;
      
      let savedRecord = data;
      const result: any = await (db as any).insert(table).values(data)
        .onConflictDoUpdate({ target: table.id, set: updateData }).returning();
      if (result && Array.isArray(result) && result[0]) savedRecord = result[0];
      
      req.app.get('io')?.to('admin').emit('db_change', { entity: entityName, action: 'upsert', data: savedRecord, id: data.id });
      res.json(savedRecord);
    } catch (e: any) { 
      res.status(500).json({ error: e.message }); 
    }
  });

  // Update
  router.put(`/${entityName}/:id`, ['products','brands','roles'].includes(entityName) ? requireSuperAdmin : requireAuth, async (req, res) => {
    try {
      const data = req.body;
      let updatedRecord = { ...data, id: req.params.id };
      const result: any = await (db as any).update(table).set(data).where(eq(table.id, req.params.id)).returning();
      if (result && Array.isArray(result) && result[0]) updatedRecord = result[0];
      if (!result?.[0]) return res.status(404).json({ error: `${entityName} record not found` });
      req.app.get('io')?.to('admin').emit('db_change', { entity: entityName, action: 'update', data: updatedRecord, id: req.params.id });
      res.json(updatedRecord);
    } catch (e: any) { 
      res.status(500).json({ error: e.message }); 
    }
  });

  // Delete
  router.delete(`/${entityName}/:id`, ['products','brands','roles'].includes(entityName) ? requireSuperAdmin : requireAuth, async (req, res) => {
    try {
      const deleted = await db.delete(table).where(eq(table.id, req.params.id)).returning({ id: table.id });
      if (!deleted?.length) return res.status(404).json({ error: `${entityName} record not found` });
      req.app.get('io')?.to('admin').emit('db_change', { entity: entityName, action: 'delete', id: req.params.id });
      res.json({ success: true, id: req.params.id });
    } catch (e: any) { 
      res.status(500).json({ error: e.message }); 
    }
  });
};

router.post('/checkout', requireAuth, async (req: any,res) => {
 try {
  const draft = req.body;
  if (!/^[a-f0-9-]{36}$/i.test(draft.id) || !Array.isArray(draft.items) || !draft.items.length) throw new Error('Invalid checkout');
  const result = await db.transaction(async tx => {
   await tx.execute(sql`SELECT pg_advisory_xact_lock(728413)`);
   const existing = await tx.select().from(schema.sales).where(eq(schema.sales.checkoutId,draft.id));
   if(existing.length) { if(req.user.role!=='super_admin'){const access=await tx.execute(sql`SELECT brand_id FROM brand_user_access WHERE user_id=${req.user.id}`);if(existing.some(s=>!access.rows.some((r:any)=>r.brand_id===s.brandId))) throw new Error('Brand access denied');} if(existing.some(s=>s.createdBy!==String(req.user.id))) throw new Error('Checkout belongs to another user'); return {sales:existing,products:[],customers:[]}; }
   await tx.execute(sql`SELECT id FROM products ORDER BY id FOR UPDATE`);
   const brands = await tx.select().from(schema.brands);
   const products = await tx.select().from(schema.products);
   const [settings] = await tx.select().from(schema.businessSettings).where(eq(schema.businessSettings.id,'default'));
   const base:any = settings?.data || {};
   const groups = new Map<string,any[]>();
   const changed = new Map<string,any>();
   const cents = (n:number) => Math.round(n*100);
   for(const item of draft.items){
    const matches = products.filter(p=>item.productId ? p.id===item.productId : p.name.trim().toLowerCase()===String(item.productName).trim().toLowerCase());
    if(matches.length!==1) throw new Error('Select an unambiguous product');
    const p=matches[0], q=Number(item.quantity), rate=Number(item.rate);
    if(!Number.isFinite(q)||q<=0||!Number.isFinite(rate)||rate<0) throw new Error('Invalid quantity or rate');
    const unit=String(item.unit); const factor=(unit==='gram'&&p.unit==='kg'||unit==='ml'&&p.unit==='ltr')?0.001:unit===p.unit?1:0;
    if(!factor) throw new Error('Unsupported unit conversion');
    const stock=Number(p.currentStock||0)-q*factor;
    if(stock < -0.000001) throw new Error('Insufficient stock: '+p.name);
    p.currentStock=Math.max(0,stock); changed.set(p.id,p);
    const subtotal=cents(q*rate*((unit==='gram'||unit==='ml')?0.001:1));
    if(req.user.role!=='super_admin'&&![p.defaultRate,p.wholesaleRate].some(v=>v!=null&&Math.abs(Number(v)-rate)<0.005)) throw new Error('Only Super Admin can change the price of '+p.name);
    const list=groups.get(p.brandId)||[]; list.push({...item,productId:p.id,productName:p.name,quantity:q,rate,unit,subtotal,stockQuantity:q*factor,gstPercent:Number(p.gstPercent||0)}); groups.set(p.brandId,list);
   }
   if(req.user.role!=='super_admin'){const access=await tx.execute(sql`SELECT brand_id FROM brand_user_access WHERE user_id=${req.user.id}`);const allowed=new Set(access.rows.map((r:any)=>r.brand_id));if([...groups.keys()].some(id=>!allowed.has(id)))throw new Error('Brand access denied');}
   const configs=[...groups.keys()].map(id=>{const b=brands.find(x=>x.id===id); if(!b||(b.config as any).active===false) throw new Error('Inactive brand'); return b;});
   const identities=configs.map(b=>{const c:any=b.config; return JSON.stringify([c.legalEntity||'default',c.gst??base.gst??'',c.upiId??base.upiId??'',c.bankAccount||'default']);});
   if(new Set(identities).size>1) throw new Error('Different supplier or payment accounts: checkout separately');
   const all=[...groups.values()].flat(); const gross=all.reduce((n,i)=>n+i.subtotal,0);
   let discount=Math.min(gross,Math.max(0,cents(Number(draft.discountAmount||0))));
   if(!Number.isFinite(discount)) throw new Error('Invalid discount');
   if(discount&&req.user.role!=='super_admin') throw new Error('Only Super Admin can give discounts');
   const calc=billTotals(all.map(i=>({base:i.subtotal,gst:i.gstPercent})),discount);
   all.forEach((i,n)=>{const l=calc.lines[n];i.discount=l.discount;i.taxAmount=l.tax/100;i.total=l.total/100;});
   const total=all.reduce((n,i)=>n+cents(i.total),0);
   const tenders = draft.paymentMethod==='Split' ? draft.splitPayments : [{method:draft.paymentMethod,amount:total/100}];
   if(!Array.isArray(tenders)||!tenders.length||tenders.some(t=>!['Cash','UPI','Card','Bank Transfer','Pending'].includes(t.method)||!Number.isFinite(Number(t.amount))||Number(t.amount)<0)||tenders.reduce((n,t)=>n+cents(Number(t.amount)),0)!==total) throw new Error('Tender amounts must equal server invoice total');
   const tenderRemaining=tenders.map(t=>({...t,left:cents(Number(t.amount))}));
   if(!['Cash','UPI','Card','Bank Transfer','Pending','Split'].includes(draft.paymentMethod)) throw new Error('Invalid payment method');
   if(draft.paymentMethod==='Pending'&&!draft.customerId) throw new Error('Credit requires customer');
   const paid=tenderRemaining.filter(t=>t.method!=='Pending').reduce((n,t)=>n+t.left,0); if(paid<total&&!draft.customerId) throw new Error('Credit requires customer');
   const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata'}).format(new Date()); const year=Number(today.slice(0,4))-(Number(today.slice(5,7))<4?1:0); const fy=String(year).slice(-2)+String(year+1).slice(-2);
   const saved:any[]=[];
   for(const b of configs){const c:any=b.config; const prefix=String(c.prefix||'').toUpperCase(); if(!/^[A-Z]{1,5}$/.test(prefix)) throw new Error('Invalid invoice prefix');
    const seq:any=await tx.execute(sql`INSERT INTO brand_invoice_sequences(brand_id,fy,n) VALUES(${b.id},${fy},1) ON CONFLICT(brand_id,fy) DO UPDATE SET n=brand_invoice_sequences.n+1 RETURNING n`);
    const n=Number((seq.rows||seq)[0].n); const invoiceNumber=prefix+'/'+fy+'/'+String(n).padStart(5,'0'); if(invoiceNumber.length>16) throw new Error('Invoice sequence exhausted');
    if((await tx.select().from(schema.sales).where(eq(schema.sales.invoiceNumber,invoiceNumber))).length) throw new Error('Invoice prefix conflict');
    const items=groups.get(b.id)!; const amount=items.reduce((n,i)=>n+cents(i.total),0)/100;
    let due=cents(amount); const splits=[]; for(const t of tenderRemaining){const a=Math.min(due,t.left); if(a>0){splits.push({method:t.method,amount:a/100,reference:String(t.reference||'')});t.left-=a;due-=a;}} const invoicePaid=splits.filter(t=>t.method!=='Pending').reduce((n,t)=>n+cents(t.amount),0)/100;
    const [sale]=await tx.insert(schema.sales).values({id:crypto.randomUUID(),checkoutId:draft.id,brandId:b.id,businessSnapshot:{...base,...c,name:b.name},invoiceNumber,date:today,customerId:draft.customerId||null,customerName:String(draft.customerName||'Walk-in Customer'),customerContact:draft.customerContact||null,items:items.map(i=>({...i,subtotal:i.subtotal/100,discount:i.discount/100})),subTotal:items.reduce((n,i)=>n+i.subtotal,0)/100,discountAmount:items.reduce((n,i)=>n+i.discount,0)/100,taxAmount:items.reduce((n,i)=>n+cents(i.taxAmount),0)/100,totalAmount:amount,amountPaid:invoicePaid,isPaid:cents(invoicePaid)===cents(amount),splitPayments:splits,paymentMethod:draft.paymentMethod,createdBy:String(req.user.id),category:'General'}).returning(); saved.push(sale);
   }
   const updatedProducts=[]; for(const p of changed.values()){const [row]=await tx.update(schema.products).set({currentStock:p.currentStock}).where(eq(schema.products.id,p.id)).returning();updatedProducts.push(row);}
   const customers=[]; if(draft.customerId&&paid<total){const rows=await tx.update(schema.customers).set({pendingBalance:sql`coalesce(${schema.customers.pendingBalance},0)+${(total-paid)/100}`}).where(eq(schema.customers.id,draft.customerId)).returning();if(!rows.length)throw new Error('Customer not found');customers.push(...rows);}
   return {sales:saved,products:updatedProducts,customers};
  });
  for(const entity of ['sales','products','customers']) for(const row of (result as any)[entity]) req.app.get('io')?.to('admin').emit('db_change',{entity,action:'upsert',data:row,id:row.id});
  res.json(result);
 } catch(e:any){res.status(400).json({error:e.message});}
});
// Finance operations are restricted to Super Admin until all legacy clients are migrated.
// Brand financial reconciliation (integer paise).
router.get('/finance/reconcile/:id', requireSuperAdmin, async(req,res)=>{
 try { const result=await db.execute(sql`SELECT s.id,s.invoice_number,s.total_amount,s.amount_paid,coalesce(a.returns,0) AS returned_paise,coalesce(a.refunds,0) AS refunded_paise,round(s.total_amount::numeric*100)-coalesce(a.returns,0)-round(coalesce(s.amount_paid,0)::numeric*100)+coalesce(a.refunds,0) AS balance_paise FROM sales s LEFT JOIN (SELECT sale_id,sum(amount_paise) FILTER(WHERE kind='return') AS returns,sum(amount_paise) FILTER(WHERE kind='refund') AS refunds FROM invoice_adjustments GROUP BY sale_id) a ON a.sale_id=s.id WHERE s.brand_id=${req.params.id}`);res.json(result.rows); }catch(e:any){res.status(400).json({error:e.message});}
});
router.get('/finance/backup/:id',requireSuperAdmin,async(req,res)=>{
 try {const id=req.params.id; const data=await db.transaction(async tx=>{await tx.execute(sql`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ`);const [brand]=await tx.select().from(schema.brands).where(eq(schema.brands.id,id));if(!brand)throw new Error('Unknown brand');return {version:1,brand,products:await tx.select().from(schema.products).where(eq(schema.products.brandId,id)),sales:await tx.select().from(schema.sales).where(eq(schema.sales.brandId,id)),expenses:await tx.select().from(schema.expenses).where(eq(schema.expenses.brandId,id)),purchases:await tx.select().from(schema.purchases).where(eq(schema.purchases.brandId,id)),adjustments:(await tx.execute(sql`SELECT a.* FROM invoice_adjustments a JOIN sales s ON s.id=a.sale_id WHERE s.brand_id=${id}`)).rows,sequences:(await tx.execute(sql`SELECT * FROM brand_invoice_sequences WHERE brand_id=${id}`)).rows};});res.attachment(`brand-${id}.json`).json(data);}catch(e:any){res.status(400).json({error:e.message});}
});
router.post('/finance/refund',requireSuperAdmin,async(req:any,res)=>{
 try {const {id,saleId,method,reference}=req.body;const amount=Math.round(Number(req.body.amount)*100);if(!id||!saleId||!Number.isSafeInteger(amount)||amount<=0||!['Cash','UPI','Card','Bank Transfer'].includes(method)||!reference)throw new Error('Invalid refund');await db.transaction(async tx=>{await tx.execute(sql`SELECT pg_advisory_xact_lock(728413)`);const [s]=await tx.select().from(schema.sales).where(eq(schema.sales.id,saleId));if(!s)throw new Error('Unknown invoice');const r=await tx.execute(sql`SELECT coalesce(sum(amount_paise) FILTER(WHERE kind='return'),0) AS returned,coalesce(sum(amount_paise) FILTER(WHERE kind='refund'),0) AS refunded FROM invoice_adjustments WHERE sale_id=${saleId}`);const a:any=r.rows[0];const limit=Math.max(0,Math.round(Number(s.amountPaid||0)*100)-Math.round(s.totalAmount*100)+Number(a.returned)-Number(a.refunded));if(amount>limit)throw new Error('Refund exceeds credit balance');await tx.execute(sql`INSERT INTO invoice_adjustments(id,sale_id,kind,amount_paise,details,actor) VALUES(${id},${saleId},'refund',${amount},${JSON.stringify({method,reference})}::jsonb,${String(req.user.id)})`);});res.json({success:true});}catch(e:any){res.status(400).json({error:e.message});}
});
router.post('/finance/return',requireSuperAdmin,async(req:any,res)=>{
 try {const {id,saleId,reason,lines}=req.body;if(!id||!saleId||!reason)throw new Error('Return ID, invoice and reason required');
 await db.transaction(async tx=>{await tx.execute(sql`SELECT pg_advisory_xact_lock(728413)`);const [s]=await tx.select().from(schema.sales).where(eq(schema.sales.id,saleId));if(!s)throw new Error('Unknown invoice');
 const prior=await tx.execute(sql`SELECT details,amount_paise FROM invoice_adjustments WHERE sale_id=${saleId} AND kind='return'`);
 const items=s.items as any[];const used=items.map(()=>0);let oldAmount=0;
 for(const row of prior.rows as any[]){oldAmount+=Number(row.amount_paise);if(!Array.isArray(row.details.lines))throw new Error('Legacy full return already recorded');for(const l of row.details.lines)used[l.index]+=l.quantity;}
 const selected=lines??items.map((i,index)=>({index,quantity:i.quantity-used[index]})).filter(l=>l.quantity>0);
 if(!Array.isArray(selected)||!selected.length)throw new Error('Select return quantities');const seen=new Set();let amount=0;
 for(const l of selected){const i=items[l.index];if(!Number.isInteger(l.index)||!i||seen.has(l.index)||!Number.isFinite(l.quantity)||l.quantity<=0||l.quantity>i.quantity-used[l.index]+1e-9||!Number.isFinite(i.stockQuantity)||i.stockQuantity<=0||!Number.isFinite(i.total))throw new Error('Invalid return line');seen.add(l.index);const total=Math.round(i.total*100);amount+=Math.round(total*(used[l.index]+l.quantity)/i.quantity)-Math.round(total*used[l.index]/i.quantity);const stock=i.stockQuantity*l.quantity/i.quantity;const rows=await tx.update(schema.products).set({currentStock:sql`coalesce(${schema.products.currentStock},0)+${stock}`}).where(and(eq(schema.products.id,i.productId),eq(schema.products.brandId,s.brandId))).returning();if(!rows.length)throw new Error('Product missing');}
 if(amount<=0||oldAmount+amount>Math.round(s.totalAmount*100))throw new Error('Invalid return value');
 await tx.execute(sql`INSERT INTO invoice_adjustments(id,sale_id,kind,amount_paise,details,actor) VALUES(${id},${saleId},'return',${amount},${JSON.stringify({reason,lines:selected})}::jsonb,${String(req.user.id)})`);
 const before=Math.max(0,Math.round((s.totalAmount-Number(s.amountPaid||0))*100)-oldAmount);const reduction=Math.min(before,amount);if(s.customerId)await tx.update(schema.customers).set({pendingBalance:sql`coalesce(${schema.customers.pendingBalance},0)-${reduction/100}`}).where(eq(schema.customers.id,s.customerId));await tx.update(schema.sales).set({isPaid:before<=amount}).where(eq(schema.sales.id,saleId));});res.json({success:true});}catch(e:any){res.status(400).json({error:e.message});}
});
router.get('/finance/brands/:id', requireSuperAdmin, async(req,res)=>{
 try {const id=req.params.id; const sales=await db.select().from(schema.sales).where(eq(schema.sales.brandId,id)); const purchases=await db.select().from(schema.purchases).where(eq(schema.purchases.brandId,id)); const expenses=await db.select().from(schema.expenses).where(eq(schema.expenses.brandId,id)); const adjustments=await db.execute(sql`SELECT a.* FROM invoice_adjustments a JOIN sales s ON s.id=a.sale_id WHERE s.brand_id=${id}`); res.json({sales,purchases,expenses,adjustments:adjustments.rows});}catch(e:any){res.status(400).json({error:e.message});}
});
router.put('/finance/access/:id',requireSuperAdmin,async(req,res)=>{
 try {const id=Number(req.params.id), ids=req.body.brandIds; if(!Number.isInteger(id)||!Array.isArray(ids)||ids.some(x=>typeof x!=='string'))throw new Error('Invalid assignment'); await db.transaction(async tx=>{await tx.execute(sql`DELETE FROM brand_user_access WHERE user_id=${id}`);for(const b of new Set<string>(ids))await tx.execute(sql`INSERT INTO brand_user_access(user_id,brand_id) VALUES(${id},${b})`);});res.json({success:true});}catch(e:any){res.status(400).json({error:e.message});}
});
router.post('/finance/receipt',requireSuperAdmin,async(req:any,res)=>{
 try {const {id,saleId,method,reference}=req.body;const amount=Math.round(Number(req.body.amount)*100);if(!id||!saleId||!Number.isSafeInteger(amount)||amount<=0||!['Cash','UPI','Card','Bank Transfer'].includes(method)||method!=='Cash'&&!reference)throw new Error('Invalid receipt');const result=await db.transaction(async tx=>{await tx.execute(sql`SELECT pg_advisory_xact_lock(728413)`);const [s]=await tx.select().from(schema.sales).where(eq(schema.sales.id,saleId));if(!s)throw new Error('Invoice not found');const returns=await tx.execute(sql`SELECT coalesce(sum(amount_paise),0) AS total FROM invoice_adjustments WHERE sale_id=${saleId} AND kind='return'`);const due=Math.round((s.totalAmount-Number(s.amountPaid||0))*100)-Number(returns.rows[0].total);if(amount>due)throw new Error('Receipt exceeds outstanding');await tx.execute(sql`INSERT INTO invoice_adjustments(id,sale_id,kind,amount_paise,details,actor) VALUES(${id},${saleId},'receipt',${amount},${JSON.stringify({method,reference})}::jsonb,${String(req.user.id)})`);const [updated]=await tx.update(schema.sales).set({amountPaid:(Math.round(Number(s.amountPaid||0)*100)+amount)/100,isPaid:amount===due}).where(eq(schema.sales.id,saleId)).returning();if(s.customerId)await tx.update(schema.customers).set({pendingBalance:sql`coalesce(${schema.customers.pendingBalance},0)-${amount/100}`}).where(eq(schema.customers.id,s.customerId));return updated;});res.json(result);}catch(e:any){res.status(400).json({error:e.message});}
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
    res.json({ logo: rows[0]?.data?.logo || null });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to load logo' });
  }
});

router.post('/business/logo', requireAuth, async (req, res) => {
  try {
    const logo = req.body?.logo ?? null;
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

    res.json({ success: true, business: result[0]?.data, logo });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to save logo' });
  }
});

