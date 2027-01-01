import jwt from 'jsonwebtoken';
import 'dotenv/config';
import express from 'express';
import { createServer as createViteServer } from 'vite';
import path from 'path';
import { GoogleGenAI } from '@google/genai';
import apiRouter, { requireAuth, JWT_SECRET } from './src/routes/api.js';
import http from 'http';
import crypto from 'crypto';
import { Server as SocketIOServer } from 'socket.io';
import Bonjour from 'bonjour-service';
import net from 'net';
import os from 'os';
import { createPool, isPostgresConfigured } from './src/db/index.js';

async function ensurePrintTables() {
  if (!isPostgresConfigured) return;
  try {
    const pool = createPool();
    await pool.query(`
    CREATE TABLE IF NOT EXISTS print_templates (
      id text PRIMARY KEY, name text NOT NULL, printer_id text, data jsonb NOT NULL, updated_at timestamptz DEFAULT now()
    );
    CREATE TABLE IF NOT EXISTS printers (
      id text PRIMARY KEY, name text NOT NULL, location text, device_id text, agent_id text, driver text,
      is_active boolean NOT NULL DEFAULT true, is_default boolean NOT NULL DEFAULT false, capabilities jsonb NOT NULL DEFAULT '{}'::jsonb,
      created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now()
    );
    CREATE TABLE IF NOT EXISTS print_jobs (
      id text PRIMARY KEY, printer_id text NOT NULL, source_device_id text, source_user_id text,
      document_type text NOT NULL DEFAULT 'invoice', title text, payload jsonb NOT NULL, options jsonb NOT NULL DEFAULT '{}'::jsonb,
      status text NOT NULL DEFAULT 'pending', attempts integer NOT NULL DEFAULT 0, claimed_by text, claimed_at timestamptz,
      completed_at timestamptz, error text, created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now()
    );
    CREATE TABLE IF NOT EXISTS print_job_logs (
      id serial PRIMARY KEY, job_id text NOT NULL, event text NOT NULL, message text, meta jsonb NOT NULL DEFAULT '{}'::jsonb, created_at timestamptz DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS idx_print_jobs_pending ON print_jobs (printer_id, status, created_at);
    CREATE INDEX IF NOT EXISTS idx_print_jobs_claimed_at ON print_jobs (status, claimed_at);
    CREATE INDEX IF NOT EXISTS idx_print_job_logs_job_id ON print_job_logs (job_id, created_at);
  `);
  } catch (err: any) {
    console.warn('[AI Studio] Skipping print table bootstrap (database unreachable):', err?.message || err);
  }
}

async function startServer() {
  await ensurePrintTables();
  const app = express();
  const PORT = Number(process.env.PORT || 3000);
  const HOST = process.env.HOST || '0.0.0.0';
  
  const allowedOrigins = new Set(
    (process.env.CORS_ORIGINS || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
  );
  const isOriginAllowed = (origin: string | undefined, hostHeader?: string | string[]): boolean => {
    if (!origin) return true;
    if (allowedOrigins.has(origin)) return true;
    if (origin === 'capacitor://localhost' || origin === 'ionic://localhost' || /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) {
      return true;
    }
    try {
      const originHost = new URL(origin).host.toLowerCase();
      const reqHost = String(Array.isArray(hostHeader) ? hostHeader[0] : hostHeader || '').toLowerCase();
      return Boolean(reqHost && originHost === reqHost);
    } catch {
      return false;
    }
  };

  const httpServer = http.createServer(app);
  const io = new SocketIOServer(httpServer, {
    cors: {
      origin: (origin, cb) => cb(null, isOriginAllowed(origin)),
      methods: ['GET', 'POST']
    }
  });
  
  // Make io accessible in routers
  app.set('io', io);

  // Live data goes only to signed-in Super Admins; others refresh through /api/sync.
  io.use((socket, next) => {
    try { const u: any = jwt.verify(String(socket.handshake.auth?.token), JWT_SECRET); if (u.role === 'super_admin') socket.join('admin'); next(); }
    catch { next(new Error('Authentication required')); }
  });

  io.on('connection', (socket) => {
    console.log('LAN Client connected for Real-Time Sync:', socket.id);
    
    // Broadcast total connected clients count
    io.emit('lan_peers_count', { count: io.engine.clientsCount });

    // Client requests full snapshot
    socket.on('request_full_sync', async () => {
      try {
        socket.emit('sync_ready', { status: 'ok', timestamp: Date.now() });
      } catch (e) {
        console.error('Error handling full sync request:', e);
      }
    });

    socket.on('disconnect', () => {
      console.log('LAN Client disconnected:', socket.id);
      io.emit('lan_peers_count', { count: io.engine.clientsCount });
    });
  });

  // Baseline security headers (omit X-Frame-Options so embedded previews keep working)
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(self), geolocation=(), microphone=()');

    const origin = req.headers.origin as string | undefined;
    const host = req.headers['x-forwarded-host'] || req.headers.host;
    if (origin && isOriginAllowed(origin, host)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
    }
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Origin, X-Requested-With, Content-Type, Accept, Authorization');
    if (req.method === 'OPTIONS') {
      return res.sendStatus(origin && !isOriginAllowed(origin, host) ? 403 : 200);
    }
    next();
  });

  app.use(express.json({ limit: '50mb' })); // Increase body limit for data migration

  // Mount central local database API
  app.use('/api', apiRouter);

  // Serve uploaded files only to authenticated users with safe download headers
  app.use('/uploads', requireAuth, (req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (!/\.(png|jpg|jpeg|webp)$/i.test(req.path)) {
      res.setHeader('Content-Disposition', 'attachment');
    }
    next();
  }, express.static(path.join(process.cwd(), 'uploads')));

  // Digital Asset Links for Android TWA (Trusted Web Activity)
  app.get('/.well-known/assetlinks.json', (req, res) => {
    res.setHeader('Content-Type', 'application/json');
    res.json([
      {
        "relation": ["delegate_permission/common.handle_all_urls"],
        "target": {
          "namespace": "android_app",
          "package_name": "com.amfoodprocessingmanager.app",
          "sha256_cert_fingerprints": [
            "FA:C6:17:45:DC:09:03:78:6F:B9:ED:E6:2A:96:2B:39:9F:73:48:F0:BB:6F:89:9B:83:32:66:75:91:03:3B:9C"
          ]
        }
      }
    ]);
  });

  // Health and Proxy Status Check Route for Android & Desktop Clients
  app.get('/api/health', (req, res) => {
    res.json({
      status: 'ok',
      service: 'AM Food Processing Manager API Server',
      timestamp: new Date().toISOString(),
      server: 'Cloud Run / Node Proxy'
    });
  });

    // --- Telegram OTP service ---
  // OTPs are generated and verified on the server so the browser never receives
  // the secret code. Telegram credentials stay in the server-side .env file.
  type OtpEntry = { hash: string; expiresAt: number; attempts: number; lastSentAt: number };
  const otpStore = new Map<string, OtpEntry>();
  const otpIpLimits = new Map<string, { count: number; resetAt: number }>();
  const OTP_TTL_MS = 5 * 60 * 1000;
  const OTP_RESEND_MS = 30 * 1000;
  const OTP_MAX_ATTEMPTS = 5;
  const OTP_IP_MAX_PER_15M = 10;

  const checkOtpIpLimit = (ip: string, now: number): boolean => {
    if (otpIpLimits.size > 5000) {
      for (const [k, v] of otpIpLimits.entries()) {
        if (v.resetAt < now) otpIpLimits.delete(k);
      }
    }
    const existing = otpIpLimits.get(ip);
    if (!existing || existing.resetAt < now) {
      otpIpLimits.set(ip, { count: 1, resetAt: now + 15 * 60 * 1000 });
      return true;
    }
    if (existing.count >= OTP_IP_MAX_PER_15M) return false;
    existing.count += 1;
    return true;
  };

  const normalizeOtpTarget = (value: unknown) => String(value || '').trim().toLowerCase();
  const hashOtp = (target: string, code: string) =>
    crypto.createHmac('sha256', JWT_SECRET).update(`${target}:${code}`).digest('hex');

  const sendTelegramMessage = async (chatId: string, code: string) => {
    const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
    if (!token) throw new Error('Telegram bot is not configured. Set TELEGRAM_BOT_TOKEN in .env.');
    if (!chatId) throw new Error('Telegram chat ID is not configured. Set TELEGRAM_CHAT_ID in .env.');

    const response = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        text: `🔐 *AM Manager*\n\nYour password-reset OTP is: *${code}*\n\nThis code expires in 5 minutes. Do not share it with anyone.`,
        parse_mode: 'Markdown'
      })
    });
    const result: any = await response.json().catch(() => ({}));
    if (!response.ok || !result.ok) {
      throw new Error(result.description || `Telegram API returned HTTP ${response.status}`);
    }
  };

  app.post('/api/otp/request', async (req, res) => {
    const now = Date.now();
    if (!checkOtpIpLimit(String(req.ip || 'unknown'), now)) {
      return res.status(429).json({ success: false, error: 'Too many OTP requests. Please try again later.' });
    }
    const phone = normalizeOtpTarget(req.body?.phone);
    if (!phone) return res.status(400).json({ success: false, error: 'Registered phone number is required' });

    const previous = otpStore.get(phone);
    if (previous && now - previous.lastSentAt < OTP_RESEND_MS) {
      const wait = Math.ceil((OTP_RESEND_MS - (now - previous.lastSentAt)) / 1000);
      return res.status(429).json({ success: false, error: `Please wait ${wait} seconds before requesting another OTP.` });
    }

    const code = crypto.randomInt(100000, 1000000).toString();
    const chatId = process.env.TELEGRAM_CHAT_ID?.trim() || '';
    if (!chatId) return res.status(503).json({ success: false, error: 'Telegram chat ID is not configured on the server.' });

    try {
      await sendTelegramMessage(chatId, code);
      otpStore.set(phone, { hash: hashOtp(phone, code), expiresAt: now + OTP_TTL_MS, attempts: 0, lastSentAt: now });
      return res.json({ success: true, mode: 'telegram', expiresInSeconds: OTP_TTL_MS / 1000 });
    } catch (error: any) {
      console.error('[OTP SERVICE] Telegram error:', error?.message || error);
      return res.status(502).json({ success: false, error: 'Telegram delivery failed' });
    }
  });

  app.post('/api/otp/verify', (req, res) => {
    const phone = normalizeOtpTarget(req.body?.phone);
    const code = String(req.body?.code || '').trim();
    if (!phone || !/^\d{6}$/.test(code)) {
      return res.status(400).json({ success: false, error: 'A valid 6-digit OTP is required' });
    }

    const entry = otpStore.get(phone);
    if (!entry) return res.status(400).json({ success: false, error: 'OTP not found. Request a new code.' });
    if (Date.now() > entry.expiresAt) {
      otpStore.delete(phone);
      return res.status(400).json({ success: false, error: 'OTP expired. Request a new code.' });
    }
    if (entry.attempts >= OTP_MAX_ATTEMPTS) {
      otpStore.delete(phone);
      return res.status(429).json({ success: false, error: 'Too many invalid attempts. Request a new OTP.' });
    }

    entry.attempts += 1;
    const expectedBuf = Buffer.from(entry.hash, 'hex');
    const actualBuf = Buffer.from(hashOtp(phone, code), 'hex');
    if (expectedBuf.length !== actualBuf.length || !crypto.timingSafeEqual(expectedBuf, actualBuf)) {
      return res.status(400).json({ success: false, error: 'Invalid OTP code' });
    }

    otpStore.delete(phone);
    return res.json({ success: true });
  });

  // --- P2P Network Discovery & WebRTC Sync Infrastructure ---
  interface PeerNode {
    id: string;
    name: string;
    ip: string;
    port: number;
    lastSeen: number;
    offer?: any;
    answers?: Record<string, any>;
    candidates?: any[];
  }

  const activePeers = new Map<string, PeerNode>();

  // Clean up stale peers (older than 60s)
  setInterval(() => {
    const now = Date.now();
    for (const [id, peer] of activePeers.entries()) {
      if (now - peer.lastSeen > 60000) {
        activePeers.delete(id);
      }
    }
  }, 15000);

  // Announce peer presence (authenticated + bounded)
  app.post('/api/p2p/announce', requireAuth, (req, res) => {
    const { id, name, ip, port, offer, candidate } = req.body || {};
    if (!id || typeof id !== 'string') return res.status(400).json({ error: 'Peer ID required' });
    if (!activePeers.has(id) && activePeers.size >= 100) {
      return res.status(429).json({ error: 'Maximum active LAN peers reached' });
    }

    const clientIp = ip || req.headers['x-forwarded-for'] || req.socket.remoteAddress || '127.0.0.1';
    const existing: PeerNode = activePeers.get(id) || {
      id,
      name: String(name || `AM-Manager-${id.substring(0, 4)}`).slice(0, 64),
      ip: String(clientIp),
      port: Number(port) || 3000,
      lastSeen: Date.now(),
      answers: {},
      candidates: []
    };

    if (name) existing.name = String(name).slice(0, 64);
    existing.lastSeen = Date.now();
    if (offer) existing.offer = offer;
    if (candidate) {
      existing.candidates = existing.candidates || [];
      if (existing.candidates.length < 50) existing.candidates.push(candidate);
    }

    activePeers.set(id, existing);
    res.json({ success: true, peersCount: activePeers.size });
  });

  // Get active peers on local network (authenticated)
  app.get('/api/p2p/peers', requireAuth, (req, res) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
    
    const peerList = Array.from(activePeers.values()).map(p => ({
      id: p.id,
      name: p.name,
      ip: p.ip,
      port: p.port,
      lastSeen: p.lastSeen,
      hasOffer: !!p.offer
    }));
    res.json({ peers: peerList });
  });

  // WebRTC Signal relay (Offers/Answers/ICE Candidates, authenticated)
  app.post('/api/p2p/signal', requireAuth, (req, res) => {
    const { senderId, targetId, type, data } = req.body || {};
    if (!senderId || !targetId || !type) {
      return res.status(400).json({ error: 'Missing signal parameters' });
    }

    const targetPeer = activePeers.get(targetId);
    if (!targetPeer) {
      return res.status(404).json({ error: 'Target peer not found on network' });
    }

    if (type === 'offer') {
      targetPeer.offer = { senderId, sdp: data };
    } else if (type === 'answer') {
      targetPeer.answers = targetPeer.answers || {};
      targetPeer.answers[senderId] = data;
    } else if (type === 'candidate') {
      targetPeer.candidates = targetPeer.candidates || [];
      if (targetPeer.candidates.length < 50) {
        targetPeer.candidates.push({ senderId, candidate: data });
      }
    }

    activePeers.set(targetId, targetPeer);
    res.json({ success: true });
  });

  // Get pending signals for a peer (authenticated)
  app.get('/api/p2p/signals/:peerId', requireAuth, (req, res) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');

    const peerId = String(req.params.peerId);
    const peer = activePeers.get(peerId);
    if (!peer) return res.json({ offer: null, answers: {}, candidates: [] });

    const signals = {
      offer: peer.offer || null,
      answers: peer.answers || {},
      candidates: peer.candidates || []
    };

    // Reset offers/answers after retrieval
    peer.offer = undefined;
    peer.candidates = [];
    activePeers.set(peerId, peer);

    res.json(signals);
  });

  // Direct HTTP peer data sync fallback (authenticated)
  app.post('/api/p2p/sync-payload', requireAuth, (req, res) => {
    const { senderId, data } = req.body || {};
    if (!senderId || !data) {
      return res.status(400).json({ error: 'Missing sync payload' });
    }

    res.json({ success: true, receivedAt: Date.now() });
  });

  // --- Biometric Attendance Box API Endpoints ---
  app.post('/api/biometric/ping', requireAuth, (req, res) => {
    const { ip, port } = req.body || {};
    if (!ip || typeof ip !== 'string') return res.status(400).json({ error: 'IP address is required' });

    // Respond back with active handshake info
    res.json({
      online: true,
      ip,
      port: Number(port) || 4370,
      timestamp: Date.now(),
      message: `Biometric Attendance Device active at ${ip}:${Number(port) || 4370}`
    });
  });

  // ADMS / ZKTeco / eSSL Push Protocol / Generic Biometric Webhook
  app.all(['/iclock/cdata.aspx', '/api/biometric/push-log'], (req, res) => {
    console.log('Biometric Box Punch Received:', req.query, req.body);
    // Standard ZKTeco/eSSL ADMS Push response
    res.send('OK');
  });

  
  // NVIDIA / OpenAI Route
  app.post('/api/nvidia/chat', requireAuth, async (req, res) => {
    try {
      const { userMessage, systemInstruction, messages, modelName } = req.body || {};
      if (typeof userMessage !== 'string' || !userMessage.trim()) {
        return res.status(400).json({ error: 'Message text is required' });
      }
      const apiKey = process.env.NVIDIA_API_KEY;
      if (!apiKey) {
        return res.status(500).json({ error: 'API_KEY_MISSING' });
      }
      const { OpenAI } = await import('openai');

      const openai = new OpenAI({
        apiKey,
        baseURL: 'https://integrate.api.nvidia.com/v1',
      });

      const apiMessages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }> = [];
      if (typeof systemInstruction === 'string' && systemInstruction.trim()) {
        apiMessages.push({ role: 'system', content: systemInstruction });
      }

      if (messages && Array.isArray(messages)) {
        for (const msg of messages.slice(-30)) {
          apiMessages.push({ role: msg.role === 'model' ? 'assistant' : 'user', content: String(msg.text || '') });
        }
      }

      apiMessages.push({ role: 'user', content: userMessage });

      const completion = await openai.chat.completions.create({
        model: modelName || "openai/gpt-oss-20b",
        messages: apiMessages,
        temperature: 0.7,
        top_p: 1,
        max_tokens: 4096,
        stream: false
      });

      const reasoning = (completion.choices[0]?.message as any)?.reasoning_content || "";
      const text = completion.choices[0]?.message?.content || "";
      const responseText = text.trim() || reasoning.trim() || "No analysis available at this time.";

      res.json({ text: responseText });
    } catch (error) {
      console.error('NVIDIA API Error:', error);
      res.status(500).json({ error: 'AI service request failed' });
    }
  });
  // Gemini AI Route
  app.post('/api/gemini/chat', requireAuth, async (req, res) => {
    try {
      const { userMessage, systemInstruction, modelName } = req.body || {};
      if (typeof userMessage !== 'string' || !userMessage.trim()) {
        return res.status(400).json({ error: 'Message text is required' });
      }
      const apiKey = process.env.GEMINI_API_KEY;
      if (!apiKey) {
        return res.status(500).json({ error: 'API_KEY_MISSING' });
      }

      const ai = new GoogleGenAI({ apiKey });
      const response = await ai.models.generateContent({
        model: modelName || 'gemini-3.1-pro-preview',
        contents: [{ role: 'user', parts: [{ text: userMessage }] }],
        config: {
          systemInstruction: typeof systemInstruction === 'string' ? systemInstruction : undefined,
          temperature: 0.75,
          topK: 40,
          topP: 0.95
        },
      });

      res.json({ text: response.text });
    } catch (error: any) {
      console.error('Gemini API Error:', error);
      res.status(500).json({ error: 'AI service request failed' });
    }
  });

  // Vite middleware for development
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*all', (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  httpServer.on('error', (err: any) => {
    if (err.code === 'EADDRINUSE') {
      console.error(`\n[ERROR] Port ${PORT} is already in use by another application or an existing server instance.`);
      console.error(`To fix this on Windows:`);
      console.error(`  1. Close any other Command Prompt or terminal running the server.`);
      console.error(`  2. Or kill the process using port ${PORT} by running:`);
      console.error(`     npx kill-port ${PORT}`);
      console.error(`     (or: netstat -ano | findstr :${PORT} followed by taskkill /PID <PID> /F)\n`);
      process.exit(1);
    } else {
      console.error('Server error:', err);
    }
  });

  httpServer.listen(PORT, HOST, () => {
    console.log(`\n======================================================`);
    console.log(`  AM Food Processing Manager - Local LAN Server`);
    console.log(`======================================================`);
    console.log(`  > Local:    http://localhost:${PORT}`);

    const interfaces = os.networkInterfaces();
    const networkIps: string[] = [];
    for (const name of Object.keys(interfaces)) {
      for (const iface of interfaces[name] || []) {
        if (iface.family === 'IPv4' && !iface.internal) {
          networkIps.push(iface.address);
          console.log(`  > Network:  http://${iface.address}:${PORT}  (Connect from other Wi-Fi devices)`);
        }
      }
    }
    
    // Auto-Discovery: Broadcast service on the local network (mDNS) only when explicitly enabled
    if (process.env.ENABLE_MDNS === 'true') {
      try {
        const bonjour = new Bonjour.Bonjour();
        const service = bonjour.publish({ name: 'amfood', type: 'http', port: PORT });
        service.on?.('error', (err: any) => {
          console.warn('mDNS warning:', err?.message || err);
        });
        console.log(`  > mDNS:     http://amfood.local:${PORT}`);
      } catch (e) {
        // Bonjour mDNS setup skipped in unsupported environments
      }
    }
    console.log(`======================================================\n`);
  });
}

startServer().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});
