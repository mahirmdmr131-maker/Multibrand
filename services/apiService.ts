import { io, Socket } from 'socket.io-client';
import { nanduConnector } from './nanduConnector';

export interface PostgresStatus {
  configured: boolean;
  connected: boolean;
  host: string;
  port: number;
  database: string;
  user: string;
  version: string | null;
  serverTime: string | null;
  latencyMs: number;
  tableCounts: Record<string, number>;
  activeConnections?: number;
  error: string | null;
}

// API Client for interacting with the Node/Express LAN Server
// Central LAN API/PWA host.
// The Node/Express server listens on 0.0.0.0:3000, so LAN clients use this host.
const DEFAULT_API_URL = 'http://192.168.1.14:3000';

export const getApiUrl = () => {
  if (typeof window !== 'undefined') {
    const storedUrl = localStorage.getItem('am_server_ip')?.trim();
    if (storedUrl) return storedUrl.replace(/\/+$/, '');

    // When the PWA is served by the LAN server itself, use the current origin.
    // This keeps the PWA/API on the same host and port automatically.
    const origin = window.location.origin;
    if (origin && /^https?:\/\//i.test(origin) && !/^(?:https?:\/\/)?localhost(?::\d+)?$/i.test(origin)) {
      return origin.replace(/\/+$/, '');
    }
  }
  return DEFAULT_API_URL;
};

export const getApiEndpoint = (path: string): string => {
  const base = getApiUrl().replace(/\/+$/, '');
  return `${base}${path.startsWith('/') ? path : `/${path}`}`;
};


const getHeaders = () => {
  const token = typeof window !== 'undefined' ? localStorage.getItem('am_auth_token') : null;
  return {
    'Content-Type': 'application/json',
    ...(token ? { 'Authorization': `Bearer ${token}` } : {})
  };
};


export const loginToServer = async (identifier: string, password: string) => {
  const res = await fetch(`${getApiUrl()}/api/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: identifier, password })
  });
  let payload: any = null;
  try { payload = await res.json(); } catch { payload = null; }
  if (!res.ok) {
    const error: any = new Error(payload?.error || `Login failed (${res.status})`);
    error.status = res.status;
    throw error;
  }
  if (payload?.token && typeof window !== 'undefined') localStorage.setItem('am_auth_token', payload.token);
  return payload;
};

export const registerServerUser = async (user: any) => {
  const res = await fetch(`${getApiUrl()}/api/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(user)
  });
  const payload = await res.json().catch(() => null);
  if (!res.ok) throw new Error(payload?.error || `Registration failed (${res.status})`);
  if (payload?.token && typeof window !== 'undefined') localStorage.setItem('am_auth_token', payload.token);
  return payload;
};

export const syncBusinessSettingsToServer = async (business: any, extra?: any) => {
  const res = await fetch(`${getApiUrl()}/api/business-settings`, {
    method: 'POST', headers: getHeaders(),
    body: JSON.stringify({ data: business, ...(extra || {}) })
  });
  const payload = await res.json().catch(() => null);
  if (!res.ok) throw new Error(payload?.error || `Business settings save failed (${res.status})`);
  return payload;
};


// Permanent automatic-print templates stored in PostgreSQL.
// A template can be global or assigned to an individual printer.
export const fetchPrintTemplatesFromServer = async (printerId?: string) => {
  const suffix = printerId ? `?printerId=${encodeURIComponent(printerId)}` : '';
  const res = await fetch(`${getApiUrl().replace(/\/+$/, '')}/api/print-templates${suffix}`, {
    headers: getHeaders()
  });
  if (!res.ok) throw new Error(`Print template fetch failed (${res.status})`);
  return await res.json();
};

export const syncPrintTemplateToServer = async (template: any) => {
  const res = await fetch(`${getApiUrl().replace(/\/+$/, '')}/api/print-templates`, {
    method: 'POST',
    headers: getHeaders(),
    body: JSON.stringify({ data: template })
  });
  const payload = await res.json().catch(() => null);
  if (!res.ok) throw new Error(payload?.error || `Print template save failed (${res.status})`);
  return payload;
};

export const deletePrintTemplateFromServer = async (id: string) => {
  const res = await fetch(`${getApiUrl().replace(/\/+$/, '')}/api/print-templates/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: getHeaders()
  });
  if (!res.ok) throw new Error(`Print template delete failed (${res.status})`);
  return await res.json().catch(() => ({ success: true }));
};


// Business logo is stored permanently in PostgreSQL as part of business settings.
// `logo` may be a data URL (base64) or a server URL.
export const syncLogoToPostgres = async (business: any, logo: string | null) => {
  const updatedBusiness = { ...(business || {}), logo: logo || null };
  return syncBusinessSettingsToServer(updatedBusiness);
};

export const fetchLogoFromPostgres = async () => {
  const business = await fetchBusinessSettingsFromServer();
  return business?.logo || null;
};

export const fetchInitialData = async () => {
  try {
    const res = await fetch(`${getApiUrl()}/api/sync`, { headers: getHeaders() });
    if (!res.ok) throw new Error(`Failed to fetch from server (${res.status})`);
    return await res.json();
  } catch (error) {
    console.warn('API Fetch Initial Data notice:', error);
    return null;
  }
};

export const fetchPostgresStatus = async (): Promise<PostgresStatus> => {
  try {
    const res = await fetch(`${getApiUrl()}/api/postgres-status`, { headers: getHeaders() });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } catch (error: any) {
    return {
      configured: false,
      connected: false,
      host: 'Unavailable',
      port: 5432,
      database: 'am_manager',
      user: 'postgres',
      version: null,
      serverTime: null,
      latencyMs: 0,
      tableCounts: {},
      error: error.message || 'Failed to reach backend server'
    };
  }
};

export const testPostgresConnection = async (): Promise<PostgresStatus> => {
  try {
    const res = await fetch(`${getApiUrl()}/api/postgres-test`, { 
      method: 'POST',
      headers: getHeaders() 
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } catch (error: any) {
    return {
      configured: false,
      connected: false,
      host: 'Unavailable',
      port: 5432,
      database: 'am_manager',
      user: 'postgres',
      version: null,
      serverTime: null,
      latencyMs: 0,
      tableCounts: {},
      error: error.message || 'Connection test failed'
    };
  }
};

let socket: Socket | null = null;
let currentSocketUrl: string = '';

export const getSocket = (): Socket | null => {
  if (typeof window === 'undefined') return null;
  const targetUrl = getApiUrl();

  if (!socket || currentSocketUrl !== targetUrl) {
    if (socket) {
      socket.disconnect();
    }
    currentSocketUrl = targetUrl;
    socket = io(targetUrl, {
      auth: (cb) => cb({ token: localStorage.getItem('am_auth_token') }),
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 5000,
      timeout: 10000,
      transports: ['websocket', 'polling']
    });

    socket.on('connect', () => {
      console.log('⚡ Connected to Host Real-Time WebSocket at', targetUrl);
    });

    socket.on('connect_error', (err) => {
      console.warn('Real-Time WebSocket connecting notice:', err.message);
    });
  }
  return socket;
};

export const subscribeToLanPeersCount = (cb: (count: number) => void) => {
  const s = getSocket();
  if (!s) return () => {};
  
  const handler = (data: { count: number }) => {
    if (typeof data?.count === 'number') cb(data.count);
  };
  
  s.on('lan_peers_count', handler);
  return () => {
    s.off('lan_peers_count', handler);
  };
};

export const subscribeToServerDataReset = (cb: (data: any) => void) => {
  const s = getSocket();
  if (!s) return () => {};
  s.on('server_data_reset', cb);
  return () => s.off('server_data_reset', cb);
};

export const subscribeToFullSync = (cb: (data: any) => void) => {
  const s = getSocket();
  if (!s) return () => {};
  
  s.on('server_full_data_sync', cb);
  return () => {
    s.off('server_full_data_sync', cb);
  };
};

export const broadcastClientMutation = (entity: string, action: 'upsert' | 'update' | 'delete', data?: any, id?: string) => {
  const s = getSocket();
  if (s && s.connected) {
    s.emit('client_db_mutation', { entity, action, data, id });
  }
};

export const syncEntityToServer = async (endpoint: string, data: any) => {
  // Never report a successful local save when PostgreSQL rejected the write.
  broadcastClientMutation(endpoint, 'upsert', data, data?.id);
  const payload = endpoint === 'users'
    ? { ...data, password: data.passwordHash || undefined }
    : data;
  const res = await fetch(`${getApiUrl()}/api/${endpoint}`, {
    method: 'POST', headers: getHeaders(), body: JSON.stringify(payload)
  });
  const result = await res.json().catch(() => null);
  if (!res.ok) throw new Error(result?.error || `PostgreSQL ${endpoint} write failed (${res.status})`);
  nanduConnector.syncEntity(endpoint, data).catch(err => console.error('Nandu sync err', err));
  return result;
};

export const deleteEntityFromServer = async (endpoint: string, id: string) => {
  broadcastClientMutation(endpoint, 'delete', undefined, id);
  const res = await fetch(`${getApiUrl()}/api/${endpoint}/${id}`, { method: 'DELETE', headers: getHeaders() });
  if (!res.ok) throw new Error(`PostgreSQL ${endpoint} delete failed (${res.status})`);
};

// Aliases matching entity sync methods
export const syncSaleToServer = (data: any) => syncEntityToServer('sales', data);
export const syncProductToServer = (data: any) => syncEntityToServer('products', data);
export const syncExpenseToServer = (data: any) => syncEntityToServer('expenses', data);
export const syncCustomerToServer = (data: any) => syncEntityToServer('customers', data);
export const syncSupplierToServer = (data: any) => syncEntityToServer('suppliers', data);
export const syncPurchaseToServer = (data: any) => syncEntityToServer('purchases', data);
export const syncFutureOrderToServer = (data: any) => syncEntityToServer('future_orders', data);
export const syncSettlementToServer = (data: any) => syncEntityToServer('settlements', data);
export const syncUserToServer = (data: any) => syncEntityToServer('users', data);
export const syncRoleToServer = (data: any) => syncEntityToServer('roles', data);

export const resetTransactionalDataAsSuperAdmin = async (sections: { sales: boolean; expenses: boolean; products: boolean }) => {
  const res = await fetch(`${getApiUrl().replace(/\/+$/, '')}/api/admin/reset-transactional-data`, {
    method: 'POST',
    headers: getHeaders(),
    body: JSON.stringify({ confirmation: 'RESET SELECTED', sections })
  });
  const payload = await res.json().catch(() => null);
  if (!res.ok) throw new Error(payload?.error || `Data reset failed (${res.status})`);
  return payload;
};

export const testServerConnection = async () => {
  try {
    const res = await fetch(`${getApiUrl()}/api/health`);
    return res.ok;
  } catch {
    return false;
  }
};

const createListener = (entityName: string) => (cb: (data: any[]) => void) => {
  const s = getSocket();
  if (!s) return () => {};
  
  const handler = (payload: any) => {
    if (payload.entity === entityName) {
      if (payload.action === 'upsert' || payload.action === 'update') {
        cb([payload.data]);
      } else if (payload.action === 'delete' && payload.id) {
        cb([{ id: payload.id, _deleted: true }]);
      }
    }
  };
  
  s.on('db_change', handler);
  return () => {
    s.off('db_change', handler);
  };
};

export const listenToSales = createListener('sales');
export const listenToProducts = createListener('products');
export const listenToExpenses = createListener('expenses');
export const listenToCustomers = createListener('customers');
export const listenToSuppliers = createListener('suppliers');
export const listenToPurchases = createListener('purchases');
export const listenToFutureOrders = createListener('future_orders');
export const listenToSettlements = createListener('settlements');
export const listenToUsers = createListener('users');
export const listenToRoles = createListener('roles');




// ---------------- Central multi-printer queue ----------------
export interface PrinterConfig {
  id: string; name: string; location?: string; deviceId?: string; agentId?: string;
  driver?: string; isActive?: boolean; isDefault?: boolean; capabilities?: Record<string, any>;
}
export interface PrintJobRequest {
  id?: string; printerId: string; sourceDeviceId?: string; documentType?: string;
  title?: string; payload: any; options?: Record<string, any>;
}
const apiEndpoint = (path: string) => `${getApiUrl().replace(/\/+$/, '')}${path.startsWith('/') ? path : `/${path}`}`;

export const fetchPrintersFromServer = async () => {
  const res = await fetch(apiEndpoint('/api/printers'), { headers: getHeaders() });
  if (!res.ok) throw new Error(`Failed to fetch printers (${res.status})`);
  return await res.json();
};
export const savePrinterToServer = async (printer: PrinterConfig) => {
  const res = await fetch(apiEndpoint('/api/printers'), { method: 'POST', headers: getHeaders(), body: JSON.stringify(printer) });
  const data = await res.json().catch(() => null); if (!res.ok) throw new Error(data?.error || 'Failed to save printer'); return data;
};
export const deletePrinterFromServer = async (id: string) => {
  const res = await fetch(apiEndpoint(`/api/printers/${encodeURIComponent(id)}`), { method: 'DELETE', headers: getHeaders() });
  const data = await res.json().catch(() => null); if (!res.ok) throw new Error(data?.error || 'Failed to delete printer'); return data;
};
export const queuePrintJobToServer = async (job: PrintJobRequest) => {
  const res = await fetch(apiEndpoint('/api/print-jobs'), { method: 'POST', headers: getHeaders(), body: JSON.stringify(job) });
  const data = await res.json().catch(() => null); if (!res.ok) throw new Error(data?.error || 'Failed to queue print job'); return data;
};

export const queueSaleForCentralPrint = async (sale: any, template?: any, business?: any, printerId?: string) => {
  const printers: PrinterConfig[] = await fetchPrintersFromServer();
  const printer = printerId ? printers.find(p => p.id === printerId && p.isActive !== false) : printers.find(p => p.isDefault && p.isActive !== false) || printers.find(p => p.isActive !== false);
  if (!printer) throw new Error('No active central printer is configured. Open Settings → Print Queue and add a printer.');
  const rawText = await import('../utils/printer').then(m => m.formatSaleAsText(sale, template, business));
  const sourceDeviceId = typeof window !== 'undefined' ? (localStorage.getItem('am_device_id') || (() => { const id = `device_${crypto.randomUUID()}`; localStorage.setItem('am_device_id', id); return id; })()) : undefined;
  return queuePrintJobToServer({
    printerId: printer.id, sourceDeviceId, documentType: 'invoice', title: `Invoice ${sale.invoiceNumber || sale.id}`,
    payload: { format: 'text', text: rawText }, options: { paperWidth: template?.paperWidth || '80mm' }
  });
};
export const fetchPrintJobsFromServer = async (printerId?: string) => {
  const suffix = printerId ? `?printerId=${encodeURIComponent(printerId)}` : '';
  const res = await fetch(apiEndpoint(`/api/print-jobs${suffix}`), { headers: getHeaders() });
  if (!res.ok) throw new Error(`Failed to fetch print jobs (${res.status})`); return await res.json();
};
// Print agent functions. The agent can poll every 1-3 seconds.
export const claimNextPrintJob = async (printerId: string, agentId: string, agentKey?: string) => {
  const res = await fetch(apiEndpoint('/api/print-jobs/claim'), { method: 'POST', headers: { 'Content-Type': 'application/json', ...(agentKey ? { 'X-Print-Agent-Key': agentKey } : {}) }, body: JSON.stringify({ printerId, agentId }) });
  const data = await res.json().catch(() => null); if (!res.ok) throw new Error(data?.error || 'Failed to claim print job'); return data;
};
export const completePrintJob = async (id: string, agentKey?: string) => {
  const res = await fetch(apiEndpoint(`/api/print-jobs/${encodeURIComponent(id)}/complete`), { method: 'POST', headers: { 'Content-Type': 'application/json', ...(agentKey ? { 'X-Print-Agent-Key': agentKey } : {}) } });
  const data = await res.json().catch(() => null); if (!res.ok) throw new Error(data?.error || 'Failed to complete print job'); return data;
};
export const failPrintJob = async (id: string, error: string, retry = false, agentKey?: string) => {
  const res = await fetch(apiEndpoint(`/api/print-jobs/${encodeURIComponent(id)}/failed`), { method: 'POST', headers: { 'Content-Type': 'application/json', ...(agentKey ? { 'X-Print-Agent-Key': agentKey } : {}) }, body: JSON.stringify({ error, retry }) });
  const data = await res.json().catch(() => null); if (!res.ok) throw new Error(data?.error || 'Failed to update print job'); return data;
};


export const saveLogoToPostgres = async (logo: string | null) => {
  const res = await fetch(`${getApiUrl().replace(/\/+$/, '')}/api/business/logo`, {
    method: 'POST',
    headers: getHeaders(),
    body: JSON.stringify({ logo })
  });
  const payload = await res.json().catch(() => null);
  if (!res.ok) throw new Error(payload?.error || `Logo save failed (${res.status})`);
  return payload;
};


export const requeueStalePrintJobs = async (maxAgeMs = 10 * 60 * 1000, agentKey?: string) => {
  const res = await fetch(apiEndpoint('/api/print-jobs/requeue-stale'), { method: 'POST', headers: { 'Content-Type': 'application/json', ...(agentKey ? { 'X-Print-Agent-Key': agentKey } : {}) }, body: JSON.stringify({ maxAgeMs }) });
  const data = await res.json().catch(() => null); if (!res.ok) throw new Error(data?.error || 'Failed to requeue stale print jobs'); return data;
};

export const checkoutOnServer = async (sale:any) => {const r=await fetch(getApiEndpoint('/api/checkout'),{method:'POST',headers:getHeaders(),body:JSON.stringify(sale)});const result=await r.json();if(!r.ok)throw new Error(result.error||'Checkout failed');return result;};
export const listBrands = async () => { const r = await fetch(getApiEndpoint('/api/brands'), {headers:getHeaders()}); if (!r.ok) throw new Error('Cannot load brands'); return r.json(); };
export const saveBrand = async (brand: any) => { const r = await fetch(getApiEndpoint('/api/brands'), {method:'POST',headers:getHeaders(),body:JSON.stringify(brand)}); if (!r.ok) throw new Error((await r.json().catch(() => null))?.error || 'Cannot save brand'); return r.json(); };
