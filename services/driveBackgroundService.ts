import { uploadToDrive, hasAccessToken, initGoogleAuth, getBackupInfo } from '../utils/googleDrive';
import { networkService, NetworkInfo } from './networkService';
import { AppData } from '../types';

export interface DriveBackgroundSyncState {
  isDriveConnected: boolean;
  isSyncing: boolean;
  lastSyncTime: number | null;
  lastError: string | null;
  autoSyncEnabled: boolean;
  syncIntervalMinutes: number;
  syncIntervalMs: number;
  totalSyncedCount: number;
}

type DriveSyncListener = (state: DriveBackgroundSyncState) => void;

class DriveBackgroundService {
  private state: DriveBackgroundSyncState = {
    isDriveConnected: false,
    isSyncing: false,
    lastSyncTime: null,
    lastError: null,
    autoSyncEnabled: true,
    syncIntervalMinutes: 5,
    syncIntervalMs: 5 * 60 * 1000,
    totalSyncedCount: 0
  };

  private listeners: Set<DriveSyncListener> = new Set();
  private intervalTimer: any = null;
  private debounceTimer: any = null;
  private currentAppDataGetter: (() => AppData) | null = null;
  private isInitialized = false;

  constructor() {
    // Read persisted state from localStorage if available
    if (typeof localStorage !== 'undefined') {
      const savedLastSync = localStorage.getItem('am_drive_last_sync');
      if (savedLastSync) {
        this.state.lastSyncTime = parseInt(savedLastSync, 10);
      }
    }
  }

  public init(appDataGetter: () => AppData) {
    if (this.isInitialized) return;
    this.isInitialized = true;
    this.currentAppDataGetter = appDataGetter;

    this.checkDriveConnection();

    // 1. Listen for network changes to auto-sync when back online
    networkService.subscribe((info: NetworkInfo) => {
      if (info.isInternetReachable && this.state.autoSyncEnabled && this.state.isDriveConnected) {
        console.log('[Drive Background Service] Internet access restored, triggering background sync...');
        this.triggerBackgroundSync('network_reconnected');
      }
    });

    // 2. Start background interval timer
    this.restartInterval();

    // 3. Listen to page visibility / resume events
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible' && this.state.isDriveConnected) {
          const now = Date.now();
          const lastSync = this.state.lastSyncTime || 0;
          // If more than configured interval since last sync, run background sync
          if (now - lastSync > this.state.syncIntervalMs) {
            this.triggerBackgroundSync('app_resumed');
          }
        }
      });
    }
  }

  public checkDriveConnection(): boolean {
    const connected = hasAccessToken();
    if (this.state.isDriveConnected !== connected) {
      this.state.isDriveConnected = connected;
      this.notify();
    }
    return connected;
  }

  public notifyDataChanged() {
    if (!this.state.autoSyncEnabled || !this.checkDriveConnection()) return;

    // Debounce background auto-sync on rapid edits (10s debounce)
    if (this.debounceTimer) clearTimeout(this.debounceTimer);
    this.debounceTimer = setTimeout(() => {
      this.triggerBackgroundSync('data_modified');
    }, 10000);
  }

  public async triggerBackgroundSync(reason: string = 'manual'): Promise<boolean> {
    if (this.state.isSyncing) return false;
    if (!networkService.isOnline()) {
      this.state.lastError = 'Offline: Cannot sync Drive in background';
      this.notify();
      return false;
    }

    if (!this.currentAppDataGetter) return false;
    const currentData = this.currentAppDataGetter();
    if (!currentData.isDriveConnected && !hasAccessToken()) {
      return false;
    }

    this.state.isSyncing = true;
    this.state.lastError = null;
    this.notify();

    try {
      const folderName = currentData.backupFolderName || 'A M Food Processing - Cloud Backups';
      const success = await uploadToDrive(currentData, folderName);

      if (success) {
        const now = Date.now();
        this.state.lastSyncTime = now;
        this.state.totalSyncedCount += 1;
        this.state.lastError = null;
        this.state.isDriveConnected = true;
        if (typeof localStorage !== 'undefined') {
          localStorage.setItem('am_drive_last_sync', now.toString());
        }
        console.log(`[Drive Background Service] Sync succeeded (Reason: ${reason})`);
      } else {
        this.state.lastError = 'Drive upload failed. Token may be expired.';
        this.state.isDriveConnected = hasAccessToken();
      }
    } catch (err: any) {
      this.state.lastError = err?.message || 'Background Drive sync error';
      console.warn('[Drive Background Service] Sync failed:', err);
    } finally {
      this.state.isSyncing = false;
      this.notify();
    }

    return !this.state.lastError;
  }

  public setAutoSyncEnabled(enabled: boolean) {
    this.state.autoSyncEnabled = enabled;
    if (enabled) {
      this.restartInterval();
    } else if (this.intervalTimer) {
      clearInterval(this.intervalTimer);
    }
    this.notify();
  }

  public setSyncInterval(ms: number) {
    this.state.syncIntervalMs = Math.max(60000, ms);
    this.state.syncIntervalMinutes = Math.round(this.state.syncIntervalMs / 60000);
    this.restartInterval();
    this.notify();
  }

  public setSyncIntervalMinutes(minutes: number) {
    this.setSyncInterval(Math.max(1, minutes) * 60 * 1000);
  }

  private restartInterval() {
    if (this.intervalTimer) clearInterval(this.intervalTimer);
    this.intervalTimer = setInterval(() => {
      if (this.state.autoSyncEnabled && this.checkDriveConnection() && networkService.isOnline()) {
        this.triggerBackgroundSync('interval_timer');
      }
    }, this.state.syncIntervalMs);
  }

  public getState(): DriveBackgroundSyncState {
    return { ...this.state };
  }

  public subscribe(listener: DriveSyncListener): () => void {
    this.listeners.add(listener);
    listener({ ...this.state });
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify() {
    const s = { ...this.state };
    this.listeners.forEach(cb => cb(s));
  }
}

export const driveBackgroundService = new DriveBackgroundService();
