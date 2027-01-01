import { isAppwriteEnabled, databases, DATABASE_ID, appwriteClient, currentEndpoint, currentProjectId, setAppwriteRuntimeConfig, account } from '../appwrite';
import { Query } from 'appwrite';
import { Sale, AppData, User, Role, Product, Expense, Customer, Supplier, Purchase } from '../types';

export interface AppwriteHealthState {
  status: 'checking' | 'connected' | 'invalid_origin' | 'project_paused' | 'offline' | 'error';
  latencyMs?: number;
  errorMessage?: string;
  currentHostname?: string;
  endpoint: string;
  projectId: string;
  databaseId: string;
}

type HealthListener = (state: AppwriteHealthState) => void;

class AppwriteServiceManager {
  private healthState: AppwriteHealthState = {
    status: 'checking',
    endpoint: currentEndpoint,
    projectId: currentProjectId,
    databaseId: DATABASE_ID,
    currentHostname: typeof window !== 'undefined' ? window.location.hostname : ''
  };

  private listeners: Set<HealthListener> = new Set();
  private isTesting = false;
  private realtimeSubscribed = false;
  private realtimeUnsub: (() => void) | null = null;
  private registeredCallbacks: Map<string, Set<(items: any[]) => void>> = new Map();

  constructor() {
    if (typeof window !== 'undefined') {
      this.healthState.currentHostname = window.location.hostname;
    }
  }

  public getHealthState(): AppwriteHealthState {
    return { ...this.healthState };
  }

  public subscribeHealth(listener: HealthListener): () => void {
    this.listeners.add(listener);
    listener({ ...this.healthState });
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notifyHealth() {
    const state = { ...this.healthState };
    this.listeners.forEach(cb => {
      try { cb(state); } catch (e) { console.warn(e); }
    });
  }

  /**
   * Safe connection tester with detailed origin, project, and latency diagnostics
   */
  public async testConnection(): Promise<AppwriteHealthState> {
    if (this.isTesting) return this.healthState;
    this.isTesting = true;
    const start = Date.now();

    this.healthState.status = 'checking';
    this.healthState.endpoint = currentEndpoint;
    this.healthState.projectId = currentProjectId;
    this.healthState.databaseId = DATABASE_ID;
    this.notifyHealth();

    try {
      // 1. Check anonymous session or account
      try {
        await account.get();
      } catch (authErr: any) {
        // If not logged in, try anonymous session (safe if not enabled)
        if (authErr?.code === 401 || authErr?.status === 401) {
          try {
            await account.createAnonymousSession();
          } catch (anonErr: any) {
            // Check if anon auth failed due to origin
            if (this.checkIsOriginError(anonErr)) {
              this.handleOriginError(anonErr);
              this.isTesting = false;
              return this.healthState;
            }
          }
        } else if (this.checkIsOriginError(authErr)) {
          this.handleOriginError(authErr);
          this.isTesting = false;
          return this.healthState;
        }
      }

      // 2. Query documents
      await databases.listDocuments(DATABASE_ID, 'sales', [Query.limit(1)]);
      const latencyMs = Date.now() - start;

      this.healthState.status = 'connected';
      this.healthState.latencyMs = latencyMs;
      this.healthState.errorMessage = undefined;
      this.notifyHealth();

      // Start realtime if not yet active
      this.ensureRealtimeSubscription();
    } catch (err: any) {
      const latencyMs = Date.now() - start;
      this.healthState.latencyMs = latencyMs;

      if (this.checkIsOriginError(err)) {
        this.handleOriginError(err);
      } else if (err?.message?.includes('Project is paused') || err?.code === 403 && err?.message?.includes('paused')) {
        this.healthState.status = 'project_paused';
        this.healthState.errorMessage = 'Appwrite project is currently paused due to inactivity. Resume it in the Appwrite Console.';
        this.notifyHealth();
      } else if (err?.message?.includes('Failed to fetch') || err?.message?.includes('NetworkError') || err?.code === 0) {
        this.healthState.status = 'offline';
        this.healthState.errorMessage = 'Network connection to Appwrite endpoint unreachable. Working offline with local buffer.';
        this.notifyHealth();
      } else if (err?.code === 404 || err?.status === 404) {
        // Connected to Appwrite, but sales collection / database may need bootstrapping
        this.healthState.status = 'connected';
        this.healthState.latencyMs = latencyMs;
        this.healthState.errorMessage = undefined;
        this.notifyHealth();
      } else {
        this.healthState.status = 'error';
        this.healthState.errorMessage = err?.message || 'Appwrite connection error';
        this.notifyHealth();
      }
    } finally {
      this.isTesting = false;
    }

    return this.healthState;
  }

  private checkIsOriginError(err: any): boolean {
    if (!err) return false;
    const msg = String(err.message || err.toString() || '');
    return err.code === 1008 || 
           err.code === '1008' || 
           msg.includes('Invalid Origin') || 
           msg.includes('Register your new client') ||
           msg.includes('Web platform');
  }

  private handleOriginError(err: any) {
    const hostname = typeof window !== 'undefined' ? window.location.hostname : '';
    this.healthState.status = 'invalid_origin';
    this.healthState.currentHostname = hostname;
    this.healthState.errorMessage = `Invalid Origin: Please register "${hostname}" (or "*") as a Web Platform in your Appwrite Console.`;
    this.stopRealtimeSubscription();
    this.notifyHealth();
  }

  public registerCollectionCallback(collectionName: string, cb: (items: any[]) => void) {
    if (!this.registeredCallbacks.has(collectionName)) {
      this.registeredCallbacks.set(collectionName, new Set());
    }
    this.registeredCallbacks.get(collectionName)!.add(cb);

    // Initial fetch if healthy
    this.fetchCollection(collectionName);

    if (this.healthState.status === 'connected') {
      this.ensureRealtimeSubscription();
    }

    return () => {
      const set = this.registeredCallbacks.get(collectionName);
      if (set) {
        set.delete(cb);
        if (set.size === 0) {
          this.registeredCallbacks.delete(collectionName);
        }
      }
    };
  }

  public fetchCollection(collectionName: string) {
    if (this.healthState.status === 'invalid_origin' || this.healthState.status === 'project_paused') {
      return;
    }

    databases.listDocuments(DATABASE_ID, collectionName, [Query.limit(100)])
      .then(res => {
        const items = res.documents.map(parsePayload).filter(Boolean);
        const callbacks = this.registeredCallbacks.get(collectionName);
        if (callbacks) {
          callbacks.forEach(cb => {
            try { cb(items); } catch (e) { console.warn(e); }
          });
        }
      })
      .catch(e => {
        if (this.checkIsOriginError(e)) {
          this.handleOriginError(e);
        } else {
          // Silent local fallback
          console.debug(`Appwrite fetch notice for ${collectionName}:`, e.message || e);
        }
      });
  }

  private ensureRealtimeSubscription() {
    if (this.realtimeSubscribed || this.healthState.status !== 'connected' || !isAppwriteEnabled) {
      return;
    }

    try {
      // Subscribe to all database collections safely with wildcard channel
      this.realtimeUnsub = appwriteClient.subscribe(
        `databases.${DATABASE_ID}.collections`,
        (event) => {
          // Identify which collection changed and re-fetch
          const channels = event.channels || [];
          channels.forEach(ch => {
            const match = ch.match(/collections\.([a-zA-Z0-9_-]+)\.documents/);
            if (match && match[1]) {
              const colName = match[1];
              this.fetchCollection(colName);
            }
          });
        }
      );
      this.realtimeSubscribed = true;
    } catch (e: any) {
      if (this.checkIsOriginError(e)) {
        this.handleOriginError(e);
      }
      this.realtimeSubscribed = false;
    }
  }

  private stopRealtimeSubscription() {
    if (this.realtimeUnsub) {
      try { this.realtimeUnsub(); } catch {}
      this.realtimeUnsub = null;
    }
    this.realtimeSubscribed = false;
  }
}

export const appwriteManager = new AppwriteServiceManager();

const parsePayload = (doc: any) => {
  try {
    if (doc.payload) {
      return JSON.parse(doc.payload);
    }
    return doc;
  } catch (e) {
    return null;
  }
};

/**
 * Tests connection to Appwrite backend service
 */
export const testAppwriteConnection = async () => {
  return await appwriteManager.testConnection();
};

/**
 * Synchronize document entity to Appwrite collection
 */
export const syncEntityToAppwrite = async (collectionName: string, id: string, entity: any) => {
  if (!isAppwriteEnabled) return;
  const health = appwriteManager.getHealthState();
  if (health.status === 'invalid_origin' || health.status === 'project_paused') return;

  try {
    const data = {
      ...entity,
      updatedAt: entity.updatedAt || new Date().toISOString()
    };
    const payloadData = { payload: JSON.stringify(data) };
    try {
      await databases.updateDocument(DATABASE_ID, collectionName, id, payloadData);
    } catch (e: any) {
      if (e.code === 404 || e.status === 404) {
        await databases.createDocument(DATABASE_ID, collectionName, id, payloadData);
      } else if (appwriteManager['checkIsOriginError'](e)) {
        appwriteManager['handleOriginError'](e);
      } else {
        console.debug(`Appwrite sync notice for ${collectionName}/${id}:`, e.message || e);
      }
    }
  } catch (error: any) {
    if (appwriteManager['checkIsOriginError'](error)) {
      appwriteManager['handleOriginError'](error);
    }
  }
};

/**
 * Delete entity from Appwrite collection
 */
export const deleteEntityFromAppwrite = async (collectionName: string, id: string) => {
  if (!isAppwriteEnabled) return;
  const health = appwriteManager.getHealthState();
  if (health.status === 'invalid_origin' || health.status === 'project_paused') return;

  try {
    await databases.deleteDocument(DATABASE_ID, collectionName, id);
  } catch (error: any) {
    if (error.code !== 404 && error.status !== 404) {
      if (appwriteManager['checkIsOriginError'](error)) {
        appwriteManager['handleOriginError'](error);
      } else {
        console.debug(`Appwrite delete notice for ${collectionName}/${id}:`, error.message || error);
      }
    }
  }
};

/**
 * Real-time collection listener for Appwrite
 */
export const listenToCollection = <T>(collectionName: string, callback: (items: T[]) => void) => {
  if (!isAppwriteEnabled) {
    callback([]);
    return () => {};
  }
  return appwriteManager.registerCollectionCallback(collectionName, callback as (items: any[]) => void);
};

// Specialized Helpers for all domain entities
export const syncSaleToAppwrite = (sale: Sale) => syncEntityToAppwrite('sales', sale.id, sale);
export const listenToSales = (callback: (sales: Sale[]) => void) => listenToCollection<Sale>('sales', callback);

export const syncProductToAppwrite = (product: Product) => syncEntityToAppwrite('products', product.id, product);
export const listenToProducts = (callback: (products: Product[]) => void) => listenToCollection<Product>('products', callback);

export const syncExpenseToAppwrite = (expense: Expense) => syncEntityToAppwrite('expenses', expense.id, expense);
export const listenToExpenses = (callback: (expenses: Expense[]) => void) => listenToCollection<Expense>('expenses', callback);

export const syncCustomerToAppwrite = (customer: Customer) => syncEntityToAppwrite('customers', customer.id, customer);
export const listenToCustomers = (callback: (customers: Customer[]) => void) => listenToCollection<Customer>('customers', callback);

export const syncSupplierToAppwrite = (supplier: Supplier) => syncEntityToAppwrite('suppliers', supplier.id, supplier);
export const listenToSuppliers = (callback: (suppliers: Supplier[]) => void) => listenToCollection<Supplier>('suppliers', callback);

export const syncPurchaseToAppwrite = (purchase: Purchase) => syncEntityToAppwrite('purchases', purchase.id, purchase);
export const listenToPurchases = (callback: (purchases: Purchase[]) => void) => listenToCollection<Purchase>('purchases', callback);

export const syncFutureOrderToAppwrite = (order: any) => syncEntityToAppwrite('futureOrders', order.id, order);
export const listenToFutureOrders = (callback: (orders: any[]) => void) => listenToCollection<any>('futureOrders', callback);

export const syncSettlementToAppwrite = (settlement: any) => syncEntityToAppwrite('settlements', settlement.id, settlement);
export const listenToSettlements = (callback: (settlements: any[]) => void) => listenToCollection<any>('settlements', callback);

export const syncUserToAppwrite = (user: User) => syncEntityToAppwrite('users', user.id, user);
export const listenToUsers = (callback: (users: User[]) => void) => listenToCollection<User>('users', callback);

export const syncRoleToAppwrite = (role: Role) => syncEntityToAppwrite('roles', role.id, role);
export const listenToRoles = (callback: (roles: Role[]) => void) => listenToCollection<Role>('roles', callback);

export const syncAuditLogToAppwrite = (log: any) => syncEntityToAppwrite('auditLogs', log.id, log);
export const listenToAuditLogs = (callback: (logs: any[]) => void) => listenToCollection<any>('auditLogs', callback);

export const deleteUserFromAppwrite = (userId: string) => deleteEntityFromAppwrite('users', userId);
export const deleteRoleFromAppwrite = (roleId: string) => deleteEntityFromAppwrite('roles', roleId);

/**
 * Save Full Application Cloud Backup snapshot to Appwrite
 */
export const saveCloudBackup = async (data: AppData, createdBy: string) => {
  if (!isAppwriteEnabled) throw new Error("Appwrite not enabled");
  const health = appwriteManager.getHealthState();
  if (health.status === 'invalid_origin') {
    throw new Error(`Cannot save to Appwrite: Origin "${health.currentHostname}" not registered in Appwrite Console.`);
  }

  try {
    const backupId = `backup_${Date.now()}`;
    const backupData = { ...data, currentUser: undefined };
    const docData = {
      id: backupId,
      timestamp: new Date().toISOString(),
      createdBy,
      data: JSON.stringify(backupData)
    };
    await databases.createDocument(DATABASE_ID, 'backups', backupId, { payload: JSON.stringify(docData) });
    return backupId;
  } catch (error: any) {
    if (appwriteManager['checkIsOriginError'](error)) {
      appwriteManager['handleOriginError'](error);
      throw new Error(`Invalid Origin. Register "${health.currentHostname}" as a Web Platform in Appwrite Console.`);
    }
    throw error;
  }
};

/**
 * Get Cloud Backups from Appwrite
 */
export const getCloudBackups = async () => {
  if (!isAppwriteEnabled) return [];
  const health = appwriteManager.getHealthState();
  if (health.status === 'invalid_origin' || health.status === 'project_paused') return [];

  try {
    const res = await databases.listDocuments(DATABASE_ID, 'backups', [
      Query.limit(20)
    ]);
    const backups = res.documents.map(parsePayload).filter(Boolean);
    return backups.sort((a: any, b: any) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
  } catch (error: any) {
    if (appwriteManager['checkIsOriginError'](error)) {
      appwriteManager['handleOriginError'](error);
    }
    return [];
  }
};

/**
 * Restore Cloud Backup from Appwrite
 */
export const restoreCloudBackup = async (backupId: string) => {
  try {
    const res = await databases.getDocument(DATABASE_ID, 'backups', backupId);
    const parsed = parsePayload(res);
    return JSON.parse(parsed.data);
  } catch (error: any) {
    if (appwriteManager['checkIsOriginError'](error)) {
      appwriteManager['handleOriginError'](error);
    }
    throw error;
  }
};

/**
 * Delete Cloud Backup from Appwrite
 */
export const deleteCloudBackup = async (backupId: string) => {
  try {
    await databases.deleteDocument(DATABASE_ID, 'backups', backupId);
  } catch (error: any) {
    if (appwriteManager['checkIsOriginError'](error)) {
      appwriteManager['handleOriginError'](error);
    }
    throw error;
  }
};

export { setAppwriteRuntimeConfig };
