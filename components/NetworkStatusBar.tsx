import React, { useEffect, useState } from 'react';
import { networkService, NetworkInfo } from '../services/networkService';
import { driveBackgroundService, DriveBackgroundSyncState } from '../services/driveBackgroundService';
import { appwriteManager, AppwriteHealthState, testAppwriteConnection } from '../services/appwriteService';
import { fetchPostgresStatus, subscribeToLanPeersCount, getSocket, PostgresStatus } from '../services/apiService';

export const NetworkStatusBar: React.FC<{ onManualSync?: () => void }> = ({ onManualSync }) => {
  const [networkInfo, setNetworkInfo] = useState<NetworkInfo>(networkService.getNetworkInfo());
  const [driveState, setDriveState] = useState<DriveBackgroundSyncState>(driveBackgroundService.getState());
  const [appwriteHealth, setAppwriteHealth] = useState<AppwriteHealthState>(appwriteManager.getHealthState());
  const [pgStatus, setPgStatus] = useState<PostgresStatus | null>(null);
  const [lanPeers, setLanPeers] = useState<number>(1);
  const [socketConnected, setSocketConnected] = useState<boolean>(false);
  const [showToast, setShowToast] = useState(false);
  const [toastMessage, setToastMessage] = useState('');
  const [showSyncDetails, setShowSyncDetails] = useState(false);
  const [copiedText, setCopiedText] = useState<string | null>(null);

  const checkHealth = async () => {
    testAppwriteConnection().catch(() => {});
    fetchPostgresStatus().then(st => setPgStatus(st)).catch(() => {});
  };

  useEffect(() => {
    // 1. Subscribe to network service changes
    const unsubNet = networkService.subscribe(info => {
      setNetworkInfo(info);
      if (info.isInternetReachable) {
        setToastMessage(`Internet connected (${info.connectionType}) • Cloud Sync Active`);
        setShowToast(true);
        setTimeout(() => setShowToast(false), 3000);
        checkHealth();
      } else {
        setToastMessage('Internet disconnected: Offline Mode active (Local cache preserved)');
        setShowToast(true);
        setTimeout(() => setShowToast(false), 3500);
      }
    });

    // 2. Subscribe to Drive background service changes
    const unsubDrive = driveBackgroundService.subscribe(state => {
      setDriveState(state);
    });

    // 3. Subscribe to Appwrite health changes
    const unsubAppwrite = appwriteManager.subscribeHealth(health => {
      setAppwriteHealth(health);
    });

    // 4. Track Socket.IO connection & peers
    const socket = getSocket();
    if (socket) {
      setSocketConnected(socket.connected);
      const onConn = () => setSocketConnected(true);
      const onDisc = () => setSocketConnected(false);
      socket.on('connect', onConn);
      socket.on('disconnect', onDisc);
    }

    const unsubPeers = subscribeToLanPeersCount((cnt) => {
      setLanPeers(cnt);
    });

    // Initial check
    checkHealth();
    const interval = setInterval(checkHealth, 20000);

    return () => {
      unsubNet();
      unsubDrive();
      unsubAppwrite();
      unsubPeers();
      clearInterval(interval);
    };
  }, []);

  const formatLastSync = (ts: number | null) => {
    if (!ts) return 'Never';
    const diffMin = Math.floor((Date.now() - ts) / 60000);
    if (diffMin < 1) return 'Just now';
    if (diffMin < 60) return `${diffMin}m ago`;
    return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  };

  const handleCopy = (text: string, label: string) => {
    navigator.clipboard.writeText(text);
    setCopiedText(label);
    setTimeout(() => setCopiedText(null), 2000);
  };

  const currentHost = typeof window !== 'undefined' ? window.location.hostname : '';

  return (
    <>
      {/* Offline Alert Ribbon */}
      {!networkInfo.isInternetReachable && (
        <div className="bg-amber-600 text-white px-4 py-1.5 text-xs font-bold flex items-center justify-between shadow-sm">
          <div className="flex items-center gap-2">
            <span className="relative flex h-2 w-2">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-white opacity-75"></span>
              <span className="relative inline-flex rounded-full h-2 w-2 bg-white"></span>
            </span>
            <span>Offline Mode: Working from local storage. Backend cloud data & Drive sync will auto-resume upon reconnecting.</span>
          </div>
          <button 
            onClick={() => networkService.verifyRealInternet()} 
            className="px-2.5 py-0.5 bg-white/20 hover:bg-white/30 rounded text-[10px] font-black uppercase tracking-wider transition-colors"
          >
            Check Access
          </button>
        </div>
      )}

      {/* Origin Setup Banner if invalid origin is detected */}
      {appwriteHealth.status === 'invalid_origin' && (
        <div className="bg-gradient-to-r from-amber-500 to-rose-500 text-white px-4 py-2 text-xs font-bold flex flex-wrap items-center justify-between gap-2 shadow-md">
          <div className="flex items-center gap-2">
            <span className="p-1 bg-white/20 rounded-lg">⚙️</span>
            <span>
              Appwrite Origin Setup: Register <code className="bg-black/30 px-1.5 py-0.5 rounded text-[11px] font-mono">{currentHost}</code> (or wildcard <code className="bg-black/30 px-1.5 py-0.5 rounded text-[11px] font-mono">*</code>) in Appwrite Console &rarr; Web Platforms.
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              onClick={() => handleCopy(currentHost, 'host')}
              className="px-2.5 py-1 bg-white/20 hover:bg-white/30 rounded text-[10px] font-black uppercase tracking-wider transition-colors"
            >
              {copiedText === 'host' ? '✓ Copied' : 'Copy Hostname'}
            </button>
            <button
              onClick={() => handleCopy('*', 'star')}
              className="px-2.5 py-1 bg-white/20 hover:bg-white/30 rounded text-[10px] font-black uppercase tracking-wider transition-colors"
            >
              {copiedText === 'star' ? '✓ Copied "*"' : 'Copy "*"'}
            </button>
            <button
              onClick={checkHealth}
              className="px-2.5 py-1 bg-white text-slate-900 hover:bg-slate-100 rounded text-[10px] font-black uppercase tracking-wider transition-colors"
            >
              Retry
            </button>
          </div>
        </div>
      )}

      {/* Subtle Bottom-Right Floating Sync Bar on Desktop & Mobile */}
      <div className="fixed bottom-4 right-4 z-40 flex items-center gap-2">
        <button
          onClick={() => setShowSyncDetails(!showSyncDetails)}
          className={`flex items-center gap-2 px-3 py-1.5 rounded-full text-xs font-bold backdrop-blur-md shadow-md border transition-all ${
            networkInfo.isInternetReachable 
              ? 'bg-white/90 dark:bg-slate-800/90 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:border-pink-400' 
              : 'bg-amber-50 text-amber-800 border-amber-300'
          }`}
          title="Click to view Appwrite & Drive background sync status"
        >
          {/* Status Dot */}
          <span className={`w-2 h-2 rounded-full ${
            driveState.isSyncing 
              ? 'bg-blue-500 animate-spin' 
              : appwriteHealth.status === 'connected' 
                ? 'bg-emerald-500' 
                : appwriteHealth.status === 'invalid_origin'
                  ? 'bg-amber-500 animate-pulse'
                  : networkInfo.isInternetReachable 
                    ? 'bg-amber-500' 
                    : 'bg-rose-500 animate-pulse'
          }`} />

          <span className="hidden sm:inline">
            {driveState.isSyncing 
              ? 'Syncing Background...' 
              : appwriteHealth.status === 'connected' 
                ? `Appwrite Online (${networkInfo.connectionType})` 
                : appwriteHealth.status === 'invalid_origin'
                  ? 'Appwrite (Origin Setup)'
                  : networkInfo.isInternetReachable 
                    ? 'Appwrite Local Buffer' 
                    : 'Offline Cache'}
          </span>

          {driveState.lastSyncTime && (
            <span className="text-[10px] text-slate-400 font-medium">
              • {formatLastSync(driveState.lastSyncTime)}
            </span>
          )}
        </button>

        {/* Sync Details Popup Modal / Card */}
        {showSyncDetails && (
          <div className="absolute bottom-10 right-0 w-84 max-w-[90vw] bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-700 p-4 text-xs z-50 animate-in fade-in zoom-in-95 duration-150">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
              <span className="font-bold text-slate-900 dark:text-white uppercase tracking-wider text-[11px] flex items-center gap-1.5">
                <svg className="w-4 h-4 text-pink-500" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 12h14M5 12a2 2 0 01-2-2V6a2 2 0 012-2h14a2 2 0 012 2v4a2 2 0 01-2 2M5 12a2 2 0 00-2 2v4a2 2 0 002 2h14a2 2 0 002-2v-4a2 2 0 00-2-2" />
                </svg>
                Cloud Sync & Resilience Center
              </span>
              <button onClick={() => setShowSyncDetails(false)} className="text-slate-400 hover:text-slate-600 font-bold">✕</button>
            </div>

            <div className="py-3 space-y-2.5">
              {/* Internet Connectivity */}
              <div className="flex items-center justify-between">
                <span className="text-slate-500">Internet Access:</span>
                <span className={`font-bold px-2 py-0.5 rounded text-[10px] ${
                  networkInfo.isInternetReachable 
                    ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300' 
                    : 'bg-amber-100 text-amber-800'
                }`}>
                  {networkInfo.isInternetReachable ? `Active (${networkInfo.connectionType})` : 'Disconnected'}
                </span>
              </div>

              {/* Backend Appwrite Database */}
              <div className="flex items-center justify-between">
                <span className="text-slate-500">Appwrite Cloud DB:</span>
                <span className={`font-bold px-2 py-0.5 rounded text-[10px] ${
                  appwriteHealth.status === 'connected' 
                    ? 'bg-pink-100 text-pink-800 dark:bg-pink-900/40 dark:text-pink-300' 
                    : appwriteHealth.status === 'invalid_origin'
                      ? 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300'
                      : appwriteHealth.status === 'checking' 
                        ? 'bg-slate-100 text-slate-700' 
                        : 'bg-amber-100 text-amber-800'
                }`}>
                  {appwriteHealth.status === 'connected' 
                    ? `Live (${appwriteHealth.latencyMs}ms)` 
                    : appwriteHealth.status === 'invalid_origin' 
                      ? 'Origin Setup Needed' 
                      : appwriteHealth.status === 'checking' 
                        ? 'Testing...' 
                        : 'Local Cache Active'}
                </span>
              </div>

              {/* Origin Help Box if invalid origin */}
              {appwriteHealth.status === 'invalid_origin' && (
                <div className="p-2.5 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 rounded-xl space-y-2 text-[11px] text-amber-900 dark:text-amber-200">
                  <div className="font-bold flex items-center gap-1">
                    <span>⚠️</span> Register Origin on Appwrite:
                  </div>
                  <p className="text-[10px] leading-tight text-amber-800 dark:text-amber-300">
                    Add this domain to Appwrite Console &rarr; Overview &rarr; Platforms &rarr; Add Web Platform:
                  </p>
                  <div className="flex items-center gap-1">
                    <input 
                      readOnly 
                      value={currentHost} 
                      className="w-full bg-white dark:bg-slate-800 border border-amber-300 rounded px-1.5 py-0.5 font-mono text-[10px]"
                    />
                    <button 
                      onClick={() => handleCopy(currentHost, 'popup_host')}
                      className="px-2 py-0.5 bg-amber-600 hover:bg-amber-700 text-white rounded text-[10px] font-bold shrink-0"
                    >
                      {copiedText === 'popup_host' ? 'Copied' : 'Copy'}
                    </button>
                  </div>
                </div>
              )}

              {/* PostgreSQL Central Database */}
              <div className="flex items-center justify-between">
                <span className="text-slate-500">PostgreSQL Database:</span>
                <span className={`font-bold px-2 py-0.5 rounded text-[10px] ${
                  pgStatus?.connected 
                    ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300' 
                    : 'bg-amber-100 text-amber-800'
                }`}>
                  {pgStatus?.connected ? `Live (${pgStatus.latencyMs}ms)` : pgStatus?.configured ? 'Offline' : 'Local Cache'}
                </span>
              </div>

              {/* Real-time LAN Host Sync */}
              <div className="flex items-center justify-between">
                <span className="text-slate-500">Wi-Fi Real-Time Sync:</span>
                <span className={`font-bold px-2 py-0.5 rounded text-[10px] ${
                  socketConnected 
                    ? 'bg-indigo-100 text-indigo-800 dark:bg-indigo-900/40 dark:text-indigo-300' 
                    : 'bg-slate-100 text-slate-600'
                }`}>
                  {socketConnected ? `Active (${lanPeers} ${lanPeers === 1 ? 'Peer' : 'Peers'})` : 'Connecting...'}
                </span>
              </div>

              {/* Google Drive Background Sync */}
              <div className="flex items-center justify-between">
                <span className="text-slate-500">Drive Background Sync:</span>
                <span className={`font-bold px-2 py-0.5 rounded text-[10px] ${
                  driveState.isDriveConnected 
                    ? 'bg-blue-100 text-blue-800 dark:bg-blue-900/40 dark:text-blue-300' 
                    : 'bg-slate-100 text-slate-600'
                }`}>
                  {driveState.isDriveConnected ? (driveState.autoSyncEnabled ? 'Auto-Sync Active' : 'Connected') : 'Not Bound'}
                </span>
              </div>

              {/* Last Sync Timestamp */}
              <div className="flex items-center justify-between">
                <span className="text-slate-500">Last Drive Backup:</span>
                <span className="font-medium text-slate-700 dark:text-slate-300">
                  {formatLastSync(driveState.lastSyncTime)}
                </span>
              </div>

              {driveState.lastError && (
                <div className="p-2 bg-red-50 text-red-600 rounded-lg text-[10px] leading-tight font-medium">
                  {driveState.lastError}
                </div>
              )}
            </div>

            <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex gap-2">
              <button
                onClick={() => {
                  networkService.verifyRealInternet();
                  checkHealth();
                  driveBackgroundService.triggerBackgroundSync('manual_popup');
                  if (onManualSync) onManualSync();
                }}
                disabled={driveState.isSyncing}
                className="w-full py-1.5 bg-pink-600 hover:bg-pink-500 text-white rounded-xl font-bold text-center disabled:opacity-50 transition-colors"
              >
                {driveState.isSyncing ? 'Syncing...' : 'Test Appwrite & Sync Drive'}
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Floating Status Notification Toast */}
      {showToast && (
        <div
          className={`fixed top-4 right-4 z-[60] px-4 py-3 rounded-2xl shadow-xl border text-xs font-bold flex items-center gap-2 animate-in fade-in slide-in-from-top-2 duration-300
            ${networkInfo.isInternetReachable 
              ? 'bg-emerald-50 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-200 border-emerald-200 dark:border-emerald-800' 
              : 'bg-amber-50 dark:bg-amber-950 text-amber-800 dark:text-amber-200 border-amber-200 dark:border-amber-800'}`}
        >
          {networkInfo.isInternetReachable ? (
             <svg className="w-4 h-4 text-emerald-500 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
               <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
             </svg>
          ) : (
             <svg className="w-4 h-4 text-amber-500 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
               <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
             </svg>
          )}
          {toastMessage}
        </div>
      )}
    </>
  );
};
