import { 
  collection, 
  doc, 
  setDoc, 
  getDoc, 
  getDocs, 
  deleteDoc, 
  onSnapshot, 
  query, 
  orderBy, 
  getDocFromServer,
  writeBatch
} from 'firebase/firestore';
import { db, auth } from '../firebase';
import { AppData, Sale, Product, Expense, Customer, Supplier, Purchase, User, Role } from '../types';

export enum OperationType {
  CREATE = 'create',
  READ = 'read',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write'
}

export interface FirestoreErrorContext {
  operation: OperationType;
  path: string;
  authUid?: string | null;
  authEmail?: string | null;
}

export function handleFirestoreError(error: any, operation: OperationType, path: string): never {
  const user = auth.currentUser;
  const context: FirestoreErrorContext = {
    operation,
    path,
    authUid: user?.uid || null,
    authEmail: user?.email || null
  };
  console.error(`Firestore Error [${operation.toUpperCase()}] at ${path}:`, {
    code: error?.code,
    message: error?.message,
    context
  });
  throw new Error(`Firestore Error: ${error?.message || 'Access denied or network failure'}`);
}

/**
 * Tests active connection to Cloud Firestore with round-trip latency
 */
export async function testFirestoreConnection(): Promise<{ success: boolean; latencyMs?: number; region?: string; error?: string }> {
  const start = Date.now();
  try {
    const testDocRef = doc(db, '_connection_test', 'ping');
    await setDoc(testDocRef, { timestamp: Date.now(), ping: true });
    const snap = await getDocFromServer(testDocRef);
    const latencyMs = Date.now() - start;
    return { success: snap.exists(), latencyMs, region: 'us-central1' };
  } catch (err: any) {
    console.warn('Firestore test connection notice:', err);
    return { success: false, error: err?.message || 'Offline or firestore unavailable' };
  }
}

/**
 * Generic document synchronizer to Firestore
 */
export async function syncEntityToFirestore<T extends { id: string }>(
  collectionName: string, 
  item: T
): Promise<void> {
  if (!item || !item.id) return;
  const path = `${collectionName}/${item.id}`;
  try {
    const cleanItem = JSON.parse(JSON.stringify(item));
    await setDoc(doc(db, collectionName, item.id), cleanItem, { merge: true });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

/**
 * Generic document deletion from Firestore
 */
export async function deleteEntityFromFirestore(
  collectionName: string, 
  id: string
): Promise<void> {
  if (!id) return;
  const path = `${collectionName}/${id}`;
  try {
    await deleteDoc(doc(db, collectionName, id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

/**
 * Generic real-time collection listener
 */
export function listenToFirestoreCollection<T extends { id: string }>(
  collectionName: string,
  callback: (items: T[]) => void
): () => void {
  const colRef = collection(db, collectionName);
  return onSnapshot(
    colRef,
    (snapshot) => {
      const items: T[] = [];
      snapshot.forEach((docSnap) => {
        if (docSnap.exists()) {
          items.push({ id: docSnap.id, ...docSnap.data() } as unknown as T);
        }
      });
      callback(items);
    },
    (error) => {
      handleFirestoreError(error, OperationType.GET, collectionName);
    }
  );
}

// Specialized Typed Sync Helpers
export const syncSaleToFirestore = (sale: Sale) => syncEntityToFirestore('sales', sale);
export const listenToFirestoreSales = (cb: (sales: Sale[]) => void) => listenToFirestoreCollection<Sale>('sales', cb);

export const syncProductToFirestore = (product: Product) => syncEntityToFirestore('products', product);
export const listenToFirestoreProducts = (cb: (products: Product[]) => void) => listenToFirestoreCollection<Product>('products', cb);

export const syncExpenseToFirestore = (expense: Expense) => syncEntityToFirestore('expenses', expense);
export const listenToFirestoreExpenses = (cb: (expenses: Expense[]) => void) => listenToFirestoreCollection<Expense>('expenses', cb);

export const syncCustomerToFirestore = (customer: Customer) => syncEntityToFirestore('customers', customer);
export const listenToFirestoreCustomers = (cb: (customers: Customer[]) => void) => listenToFirestoreCollection<Customer>('customers', cb);

export const syncSupplierToFirestore = (supplier: Supplier) => syncEntityToFirestore('suppliers', supplier);
export const listenToFirestoreSuppliers = (cb: (suppliers: Supplier[]) => void) => listenToFirestoreCollection<Supplier>('suppliers', cb);

export const syncPurchaseToFirestore = (purchase: Purchase) => syncEntityToFirestore('purchases', purchase);
export const listenToFirestorePurchases = (cb: (purchases: Purchase[]) => void) => listenToFirestoreCollection<Purchase>('purchases', cb);

export const syncFutureOrderToFirestore = (order: any) => syncEntityToFirestore('futureOrders', order);
export const listenToFirestoreFutureOrders = (cb: (orders: any[]) => void) => listenToFirestoreCollection<any>('futureOrders', cb);

export const syncSettlementToFirestore = (settlement: any) => syncEntityToFirestore('settlements', settlement);
export const listenToFirestoreSettlements = (cb: (settlements: any[]) => void) => listenToFirestoreCollection<any>('settlements', cb);

export const syncUserToFirestore = (user: User) => syncEntityToFirestore('users', user);
export const listenToFirestoreUsers = (cb: (users: User[]) => void) => listenToFirestoreCollection<User>('users', cb);

export const syncRoleToFirestore = (role: Role) => syncEntityToFirestore('roles', role);
export const listenToFirestoreRoles = (cb: (roles: Role[]) => void) => listenToFirestoreCollection<Role>('roles', cb);

export const syncAuditLogToFirestore = (log: any) => syncEntityToFirestore('auditLogs', log);
export const listenToFirestoreAuditLogs = (cb: (logs: any[]) => void) => listenToFirestoreCollection<any>('auditLogs', cb);

/**
 * Save Full Application Cloud Backup snapshot to Firestore
 */
export async function saveFirestoreBackup(data: AppData, createdBy: string) {
  const backupId = `backup_${Date.now()}`;
  const path = `backups/${backupId}`;
  try {
    const backupRecord = {
      id: backupId,
      timestamp: Date.now(),
      createdBy,
      payload: JSON.stringify(data)
    };
    await setDoc(doc(db, 'backups', backupId), backupRecord);
    return backupRecord;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
    throw error;
  }
}

/**
 * Retrieve all Firestore Cloud backups
 */
export async function getFirestoreBackups(): Promise<any[]> {
  try {
    const snap = await getDocs(collection(db, 'backups'));
    const list: any[] = [];
    snap.forEach(d => {
      const data = d.data();
      list.push({ id: d.id, timestamp: data.timestamp, createdBy: data.createdBy });
    });
    return list.sort((a, b) => b.timestamp - a.timestamp);
  } catch (e) {
    console.warn('Could not list firestore backups:', e);
    return [];
  }
}

/**
 * Restore application state from Firestore Backup
 */
export async function restoreFirestoreBackup(backupId: string): Promise<AppData | null> {
  const path = `backups/${backupId}`;
  try {
    const snap = await getDoc(doc(db, 'backups', backupId));
    if (!snap.exists()) return null;
    const data = snap.data();
    if (!data.payload) return null;
    return JSON.parse(data.payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
    return null;
  }
}
