import { Network, ConnectionStatus, ConnectionType } from '@capacitor/network';
import { Capacitor } from '@capacitor/core';

export interface NetworkInfo {
  connected: boolean;
  connectionType: ConnectionType | string;
  isInternetReachable: boolean;
  lastChecked: number;
  latencyMs?: number;
}

type NetworkListener = (info: NetworkInfo) => void;

class NetworkService {
  private currentInfo: NetworkInfo = {
    connected: typeof navigator !== 'undefined' ? navigator.onLine : true,
    connectionType: 'unknown',
    isInternetReachable: typeof navigator !== 'undefined' ? navigator.onLine : true,
    lastChecked: Date.now()
  };

  private listeners: Set<NetworkListener> = new Set();
  private checkTimer: any = null;
  private isInitialized = false;

  constructor() {
    this.init();
  }

  public init() {
    if (this.isInitialized || typeof window === 'undefined') return;
    this.isInitialized = true;

    // 1. Initial status check
    if (Capacitor.isNativePlatform()) {
      Network.getStatus().then(status => {
        this.updateStatus(status.connected, status.connectionType);
        this.verifyRealInternet();
      }).catch(err => {
        console.warn('Network getStatus error:', err);
      });

      Network.addListener('networkStatusChange', status => {
        this.updateStatus(status.connected, status.connectionType);
        this.verifyRealInternet();
      });
    } else {
      // Browser / PWA / Electron / Tauri
      this.updateStatus(navigator.onLine, 'wifi');
      this.verifyRealInternet();

      window.addEventListener('online', () => {
        this.updateStatus(true, 'wifi');
        this.verifyRealInternet();
      });

      window.addEventListener('offline', () => {
        this.updateStatus(false, 'none');
      });
    }

    // 2. Periodic reachability check every 30 seconds
    this.checkTimer = setInterval(() => {
      if (this.currentInfo.connected) {
        this.verifyRealInternet();
      }
    }, 30000);
  }

  public async verifyRealInternet(timeoutMs = 4000): Promise<boolean> {
    // If running inside Electron, also query native net.isOnline()
    if (typeof window !== 'undefined' && (window as any).ElectronBridge?.checkNetwork) {
      try {
        const isDesktopOnline = await (window as any).ElectronBridge.checkNetwork();
        if (!isDesktopOnline) {
          this.currentInfo = {
            ...this.currentInfo,
            connected: false,
            isInternetReachable: false,
            lastChecked: Date.now()
          };
          this.notifyListeners();
          return false;
        }
      } catch (err) {
        console.warn('ElectronBridge network check failed:', err);
      }
    }

    const start = Date.now();
    let isReachable = false;
    let latency: number | undefined;

    try {
      // Try lightweight favicon/ping endpoints with cache busting
      const controller = new AbortController();
      const id = setTimeout(() => controller.abort(), timeoutMs);

      const endpoints = [
        `https://www.google.com/favicon.ico?_=${Date.now()}`,
        `https://1.1.1.1/cdn-cgi/trace?_=${Date.now()}`,
        `https://dns.google/resolve?name=example.com&_=${Date.now()}`
      ];

      // Test with no-cors or standard fetch
      const testPromise = fetch(endpoints[0], {
        method: 'HEAD',
        mode: 'no-cors',
        cache: 'no-cache',
        signal: controller.signal
      });

      await testPromise;
      clearTimeout(id);
      latency = Date.now() - start;
      isReachable = true;
    } catch {
      // Fallback to basic navigator check if CORS / network restriction blocks ping
      isReachable = typeof navigator !== 'undefined' ? navigator.onLine : false;
    }

    const prev = this.currentInfo.isInternetReachable;
    this.currentInfo = {
      ...this.currentInfo,
      isInternetReachable: isReachable,
      lastChecked: Date.now(),
      latencyMs: latency
    };

    if (prev !== isReachable) {
      this.notifyListeners();
    }

    return isReachable;
  }

  private updateStatus(connected: boolean, connectionType: ConnectionType | string) {
    this.currentInfo = {
      ...this.currentInfo,
      connected,
      connectionType,
      isInternetReachable: connected ? this.currentInfo.isInternetReachable : false,
      lastChecked: Date.now()
    };
    this.notifyListeners();
  }

  public getNetworkInfo(): NetworkInfo {
    return { ...this.currentInfo };
  }

  public isOnline(): boolean {
    return this.currentInfo.connected && this.currentInfo.isInternetReachable;
  }

  public subscribe(listener: NetworkListener): () => void {
    this.listeners.add(listener);
    listener({ ...this.currentInfo });
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notifyListeners() {
    const info = { ...this.currentInfo };
    this.listeners.forEach(cb => {
      try {
        cb(info);
      } catch (e) {
        console.error('Network listener error:', e);
      }
    });
  }

  public destroy() {
    if (this.checkTimer) clearInterval(this.checkTimer);
    this.listeners.clear();
  }
}

export const networkService = new NetworkService();
