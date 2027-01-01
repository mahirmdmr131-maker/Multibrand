import React, { useState, useEffect } from 'react';
import { 
  fetchPostgresStatus, 
  testPostgresConnection, 
  fetchInitialData, 
  subscribeToLanPeersCount, 
  getSocket, 
  getApiUrl, 
  PostgresStatus 
} from '../services/apiService';
import { AppData } from '../types';

interface PostgresSyncSettingsProps {
  appData: AppData;
  onUpdateAppData: (updater: ((prev: AppData) => AppData) | Partial<AppData>) => void;
}

export const PostgresSyncSettings: React.FC<PostgresSyncSettingsProps> = ({ appData, onUpdateAppData }) => {
  const [pgStatus, setPgStatus] = useState<PostgresStatus | null>(null);
  const [loadingStatus, setLoadingStatus] = useState<boolean>(true);
  const [testingConnection, setTestingConnection] = useState<boolean>(false);
  const [syncingWithHost, setSyncingWithHost] = useState<boolean>(false);
  const [migratingData, setMigratingData] = useState<boolean>(false);
  const [peerCount, setPeerCount] = useState<number>(1);
  const [socketConnected, setSocketConnected] = useState<boolean>(false);
  const [serverIpInput, setServerIpInput] = useState<string>(
    typeof window !== 'undefined' ? localStorage.getItem('am_server_ip') || '' : ''
  );
  const [feedbackMsg, setFeedbackMsg] = useState<{ text: string; type: 'success' | 'error' | 'info' } | null>(null);
  const [showConfigGuide, setShowConfigGuide] = useState<boolean>(false);

  const loadStatus = async () => {
    setLoadingStatus(true);
    try {
      const res = await fetchPostgresStatus();
      setPgStatus(res);
    } catch (err: any) {
      console.error('Error fetching PostgreSQL status:', err);
    } finally {
      setLoadingStatus(false);
    }
  };

  useEffect(() => {
    loadStatus();

    // Track Socket.IO connection & peers
    const socket = getSocket();
    if (socket) {
      setSocketConnected(socket.connected);
      const onConnect = () => setSocketConnected(true);
      const onDisconnect = () => setSocketConnected(false);
      socket.on('connect', onConnect);
      socket.on('disconnect', onDisconnect);

      const unsubPeers = subscribeToLanPeersCount((count) => {
        setPeerCount(count);
      });

      // Periodic check every 15 seconds
      const interval = setInterval(loadStatus, 15000);

      return () => {
        socket.off('connect', onConnect);
        socket.off('disconnect', onDisconnect);
        unsubPeers();
        clearInterval(interval);
      };
    }
  }, []);

  const handleTestPostgres = async () => {
    setTestingConnection(true);
    setFeedbackMsg(null);
    try {
      const res = await testPostgresConnection();
      setPgStatus(res);
      if (res.connected) {
        setFeedbackMsg({
          text: `✓ PostgreSQL is connected! Latency: ${res.latencyMs}ms (${res.version || 'PostgreSQL'})`,
          type: 'success'
        });
      } else {
        setFeedbackMsg({
          text: `Connection failed: ${res.error || 'Check if PostgreSQL is running and credentials in .env are correct.'}`,
          type: 'error'
        });
      }
    } catch (err: any) {
      setFeedbackMsg({
        text: `Test failed: ${err.message}`,
        type: 'error'
      });
    } finally {
      setTestingConnection(false);
    }
  };

  const handleForceSyncWithHost = async () => {
    setSyncingWithHost(true);
    setFeedbackMsg(null);
    try {
      const serverData = await fetchInitialData();
      if (serverData) {
        onUpdateAppData(prev => {
          const updated = { ...prev };
          let mergedCount = 0;

          const mergeArray = (key: keyof AppData, serverItems: any[]) => {
            if (!serverItems || !Array.isArray(serverItems) || serverItems.length === 0) return;
            const currentList = [...((prev[key] as any[]) || [])];
            serverItems.forEach(serverItem => {
              if (!serverItem || !serverItem.id) return;
              const idx = currentList.findIndex(i => i.id === serverItem.id);
              if (idx === -1) {
                currentList.push(serverItem);
                mergedCount++;
              } else {
                if (JSON.stringify(currentList[idx]) !== JSON.stringify(serverItem)) {
                  currentList[idx] = { ...currentList[idx], ...serverItem };
                  mergedCount++;
                }
              }
            });
            (updated as any)[key] = currentList;
          };

          mergeArray('products', serverData.products);
          mergeArray('customers', serverData.customers);
          mergeArray('sales', serverData.sales);
          mergeArray('expenses', serverData.expenses);
          mergeArray('suppliers', serverData.suppliers);
          mergeArray('purchases', serverData.purchases);
          mergeArray('settlements', serverData.settlements);
          mergeArray('futureOrders', serverData.futureOrders);

          return updated;
        });

        await loadStatus();
        setFeedbackMsg({
          text: '✓ Successfully synchronized all data in real-time with the host system!',
          type: 'success'
        });
      } else {
        setFeedbackMsg({
          text: 'No data returned from host server. Ensure host server is online.',
          type: 'info'
        });
      }
    } catch (err: any) {
      setFeedbackMsg({
        text: `Sync failed: ${err.message}`,
        type: 'error'
      });
    } finally {
      setSyncingWithHost(false);
    }
  };

  const handleMigrateToPostgres = async () => {
    setMigratingData(true);
    setFeedbackMsg(null);
    try {
      const res = await fetch(`${getApiUrl()}/api/migrate-local-data`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(appData)
      });
      if (res.ok) {
        await loadStatus();
        setFeedbackMsg({
          text: '✓ All local records successfully migrated to PostgreSQL server and broadcast to all devices!',
          type: 'success'
        });
      } else {
        const err = await res.json();
        setFeedbackMsg({
          text: `Migration failed: ${err.error || 'Check server logs'}`,
          type: 'error'
        });
      }
    } catch (err: any) {
      setFeedbackMsg({
        text: `Migration error: ${err.message}`,
        type: 'error'
      });
    } finally {
      setMigratingData(false);
    }
  };

  const handleSaveServerIp = (val: string) => {
    setServerIpInput(val);
    if (typeof window !== 'undefined') {
      if (val.trim()) {
        localStorage.setItem('am_server_ip', val.trim());
      } else {
        localStorage.removeItem('am_server_ip');
      }
    }
  };

  const currentOrigin = typeof window !== 'undefined' ? window.location.origin : 'http://localhost:3000';
  const effectiveServerUrl = getApiUrl();

  return (
    <div className="bg-white rounded-3xl shadow-sm border border-slate-200 overflow-hidden animate-in fade-in duration-300">
      {/* Header Banner */}
      <div className="bg-gradient-to-r from-slate-900 via-indigo-950 to-blue-900 px-8 py-6 text-white flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <span className="text-xl">🐘</span>
            <h3 className="text-xl font-black uppercase tracking-tight">PostgreSQL Database & Real-Time Sync</h3>
          </div>
          <p className="text-xs text-indigo-200 font-medium">
            Centralized database status & real-time multi-device local network synchronization
          </p>
        </div>

        <div className="flex items-center gap-3">
          <button
            onClick={loadStatus}
            disabled={loadingStatus}
            className="px-4 py-2 bg-white/10 hover:bg-white/20 active:scale-95 text-white rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 border border-white/10"
            title="Refresh database status"
          >
            <span className={loadingStatus ? 'animate-spin' : ''}>🔄</span>
            <span>Refresh</span>
          </button>

          <button
            onClick={handleTestPostgres}
            disabled={testingConnection}
            className="px-4 py-2 bg-indigo-500 hover:bg-indigo-400 active:scale-95 text-white rounded-xl text-xs font-black uppercase tracking-wider transition-all shadow-md flex items-center gap-1.5"
          >
            {testingConnection ? (
              <>
                <span className="animate-spin">⏳</span>
                <span>Testing...</span>
              </>
            ) : (
              <>
                <span>⚡</span>
                <span>Ping Database</span>
              </>
            )}
          </button>
        </div>
      </div>

      <div className="p-8 space-y-8">
        {/* Feedback Alert */}
        {feedbackMsg && (
          <div className={`p-4 rounded-2xl text-xs font-bold flex items-center justify-between animate-in slide-in-from-top-2 duration-200 ${
            feedbackMsg.type === 'success' ? 'bg-emerald-50 text-emerald-900 border border-emerald-200' :
            feedbackMsg.type === 'error' ? 'bg-rose-50 text-rose-900 border border-rose-200' :
            'bg-blue-50 text-blue-900 border border-blue-200'
          }`}>
            <span>{feedbackMsg.text}</span>
            <button onClick={() => setFeedbackMsg(null)} className="text-slate-400 hover:text-slate-600 font-bold ml-2">✕</button>
          </div>
        )}

        {/* Live Status Cards Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {/* Card 1: PostgreSQL Health & Status */}
          <div className="bg-slate-50 rounded-2xl p-6 border border-slate-200 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200/80 pb-3">
              <div className="flex items-center gap-2">
                <span className="text-base">🐘</span>
                <span className="text-xs font-black uppercase tracking-wider text-slate-700">PostgreSQL Engine</span>
              </div>
              <span className={`px-3 py-1 rounded-full text-[10px] font-black uppercase tracking-wider flex items-center gap-1.5 ${
                pgStatus?.connected 
                  ? 'bg-emerald-100 text-emerald-800 border border-emerald-300' 
                  : pgStatus?.configured 
                    ? 'bg-rose-100 text-rose-800 border border-rose-300 animate-pulse'
                    : 'bg-amber-100 text-amber-800 border border-amber-300'
              }`}>
                <span className={`w-2 h-2 rounded-full ${pgStatus?.connected ? 'bg-emerald-500' : pgStatus?.configured ? 'bg-rose-500' : 'bg-amber-500'}`} />
                {pgStatus?.connected ? 'Online & Healthy' : pgStatus?.configured ? 'Offline / Unreachable' : 'Config Required'}
              </span>
            </div>

            <div className="space-y-2.5 text-xs">
              <div className="flex justify-between items-center text-slate-600">
                <span className="font-bold text-slate-400">Database Name:</span>
                <span className="font-mono font-bold text-slate-900 bg-white px-2 py-0.5 rounded border border-slate-200">
                  {pgStatus?.database || 'am_manager'}
                </span>
              </div>

              <div className="flex justify-between items-center text-slate-600">
                <span className="font-bold text-slate-400">Host & Port:</span>
                <span className="font-mono font-bold text-slate-800">
                  {pgStatus?.host || 'localhost'}:{pgStatus?.port || 5432}
                </span>
              </div>

              <div className="flex justify-between items-center text-slate-600">
                <span className="font-bold text-slate-400">Response Latency:</span>
                <span className={`font-bold ${pgStatus?.connected ? 'text-emerald-600' : 'text-slate-400'}`}>
                  {pgStatus?.connected ? `⚡ ${pgStatus.latencyMs} ms` : 'N/A'}
                </span>
              </div>

              {pgStatus?.version && (
                <div className="flex justify-between items-center text-slate-600">
                  <span className="font-bold text-slate-400">Engine Version:</span>
                  <span className="font-medium text-slate-700 truncate max-w-[200px]" title={pgStatus.version}>
                    {pgStatus.version}
                  </span>
                </div>
              )}

              {pgStatus?.error && (
                <div className="mt-2 p-2.5 bg-rose-50 border border-rose-200 text-rose-800 rounded-xl text-[11px] font-medium leading-relaxed">
                  <span className="font-bold block mb-0.5">⚠️ Connection Notice:</span>
                  {pgStatus.error}
                </div>
              )}
            </div>
          </div>

          {/* Card 2: Real-time Host Synchronization & Wi-Fi LAN Status */}
          <div className="bg-slate-50 rounded-2xl p-6 border border-slate-200 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200/80 pb-3">
              <div className="flex items-center gap-2">
                <span className="text-base">📡</span>
                <span className="text-xs font-black uppercase tracking-wider text-slate-700">Real-Time Network Sync</span>
              </div>
              <span className={`px-3 py-1 rounded-full text-[10px] font-black uppercase tracking-wider flex items-center gap-1.5 ${
                socketConnected 
                  ? 'bg-blue-100 text-blue-800 border border-blue-300' 
                  : 'bg-amber-100 text-amber-800 border border-amber-300 animate-pulse'
              }`}>
                <span className={`w-2 h-2 rounded-full ${socketConnected ? 'bg-blue-500' : 'bg-amber-500'}`} />
                {socketConnected ? 'Live Socket Active' : 'Connecting to Host...'}
              </span>
            </div>

            <div className="space-y-2.5 text-xs">
              <div className="flex justify-between items-center text-slate-600">
                <span className="font-bold text-slate-400">Connected Wi-Fi Peers:</span>
                <span className="font-bold text-indigo-600 bg-indigo-50 px-2 py-0.5 rounded-full border border-indigo-100 flex items-center gap-1">
                  <span>👥</span> {peerCount} {peerCount === 1 ? 'Device' : 'Devices'} Connected
                </span>
              </div>

              <div className="flex justify-between items-center text-slate-600">
                <span className="font-bold text-slate-400">Active Host Server:</span>
                <span className="font-mono text-slate-800 font-bold truncate max-w-[200px]" title={effectiveServerUrl}>
                  {effectiveServerUrl}
                </span>
              </div>

              <div className="flex justify-between items-center text-slate-600">
                <span className="font-bold text-slate-400">Current App Origin:</span>
                <span className="font-mono text-slate-500 text-[11px] truncate max-w-[200px]" title={currentOrigin}>
                  {currentOrigin}
                </span>
              </div>

              <div className="flex justify-between items-center text-slate-600">
                <span className="font-bold text-slate-400">Sync Mechanism:</span>
                <span className="font-medium text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200 text-[10px] font-bold">
                  Zero-Latency WebSocket + PostgreSQL
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Live Table Records Counter Grid */}
        {pgStatus?.connected && pgStatus.tableCounts && (
          <div className="bg-slate-50/70 p-6 rounded-2xl border border-slate-200">
            <h4 className="font-black uppercase text-[10px] text-slate-400 mb-4 tracking-[0.2em] flex items-center gap-2">
              <span>📊</span> Live PostgreSQL Synced Records by Table
            </h4>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {[
                { label: 'Products', count: pgStatus.tableCounts.products || 0, icon: '📦' },
                { label: 'Customers', count: pgStatus.tableCounts.customers || 0, icon: '👥' },
                { label: 'Sales / Invoices', count: pgStatus.tableCounts.sales || 0, icon: '🧾' },
                { label: 'Expenses', count: pgStatus.tableCounts.expenses || 0, icon: '💸' },
                { label: 'Suppliers', count: pgStatus.tableCounts.suppliers || 0, icon: '🏭' },
                { label: 'Purchases', count: pgStatus.tableCounts.purchases || 0, icon: '🛍️' },
                { label: 'Settlements', count: pgStatus.tableCounts.settlements || 0, icon: '💳' },
                { label: 'Users', count: pgStatus.tableCounts.users || 0, icon: '👤' },
              ].map(t => (
                <div key={t.label} className="bg-white p-3.5 rounded-xl border border-slate-200/80 shadow-xs flex items-center justify-between">
                  <div>
                    <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">{t.label}</span>
                    <span className="text-lg font-black text-slate-800">{t.count}</span>
                  </div>
                  <span className="text-xl opacity-80">{t.icon}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Network Host IP Configuration & Actions */}
        <div className="pt-6 border-t border-slate-100 space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 items-end">
            <div>
              <label className="block text-[10px] font-black uppercase tracking-wider text-slate-500 mb-2">
                Central Host Server IP / Address (Optional Override)
              </label>
              <input 
                type="text" 
                className="w-full bg-slate-50 border border-slate-200 rounded-2xl px-5 py-3 text-xs font-mono font-bold focus:ring-2 focus:ring-indigo-500 outline-none" 
                placeholder={`e.g. http://192.168.1.100:3000 (Default: ${currentOrigin})`}
                value={serverIpInput}
                onChange={(e) => handleSaveServerIp(e.target.value)}
              />
              <p className="text-[10px] text-slate-400 mt-1.5 font-medium">
                When accessing from another mobile or PC on the same Wi-Fi, enter the Host Computer's IP address.
              </p>
            </div>

            <div className="flex flex-wrap gap-3">
              <button
                onClick={handleForceSyncWithHost}
                disabled={syncingWithHost}
                className="flex-1 py-3.5 px-4 bg-indigo-600 hover:bg-indigo-700 active:scale-95 text-white font-black uppercase text-[10px] tracking-wider rounded-2xl transition-all shadow-md flex items-center justify-center gap-2"
              >
                <span className={syncingWithHost ? 'animate-spin' : ''}>🔄</span>
                <span>{syncingWithHost ? 'Syncing...' : 'Force Real-time Sync with Host'}</span>
              </button>

              <button
                onClick={handleMigrateToPostgres}
                disabled={migratingData}
                className="flex-1 py-3.5 px-4 bg-emerald-600 hover:bg-emerald-700 active:scale-95 text-white font-black uppercase text-[10px] tracking-wider rounded-2xl transition-all shadow-md flex items-center justify-center gap-2"
              >
                <span className={migratingData ? 'animate-spin' : ''}>🚀</span>
                <span>{migratingData ? 'Pushing Data...' : 'Migrate Local Data to PostgreSQL'}</span>
              </button>
            </div>
          </div>
        </div>

        {/* PostgreSQL & LAN Sync Troubleshooting / Guide */}
        <div className="pt-4 border-t border-slate-100">
          <button
            onClick={() => setShowConfigGuide(!showConfigGuide)}
            className="text-xs font-black uppercase tracking-wider text-indigo-600 hover:text-indigo-800 flex items-center gap-1.5"
          >
            <span>{showConfigGuide ? '▼ Hide' : '▶ Show'} PostgreSQL & Local Wi-Fi Setup Guide</span>
          </button>

          {showConfigGuide && (
            <div className="mt-4 p-6 bg-slate-50 rounded-2xl border border-slate-200 text-xs space-y-4 animate-in fade-in duration-200">
              <div>
                <h5 className="font-bold text-slate-900 mb-1">1. Creating Local PostgreSQL Database</h5>
                <p className="text-slate-600 leading-relaxed">
                  Open your PostgreSQL prompt (pgAdmin or psql) and run:
                </p>
                <pre className="bg-slate-900 text-emerald-400 p-3 rounded-xl font-mono text-[11px] mt-2 overflow-x-auto">
{`CREATE DATABASE am_manager;
-- The tables will automatically be synchronized on startup or migration.`}
                </pre>
              </div>

              <div>
                <h5 className="font-bold text-slate-900 mb-1">2. Environment Configuration (.env)</h5>
                <p className="text-slate-600 leading-relaxed">
                  Configure your database credentials in the project's root <code>.env</code> file:
                </p>
                <pre className="bg-slate-900 text-indigo-200 p-3 rounded-xl font-mono text-[11px] mt-2 overflow-x-auto">
{`SQL_HOST=localhost
SQL_PORT=5432
SQL_DB_NAME=am_manager
SQL_USER=postgres
SQL_PASSWORD=your_postgres_password`}
                </pre>
              </div>

              <div>
                <h5 className="font-bold text-slate-900 mb-1">3. Accessing from other devices over Wi-Fi</h5>
                <ul className="list-disc list-inside text-slate-600 space-y-1 mt-1">
                  <li>Find the host PC IP by running <code>ipconfig</code> in Windows Command Prompt (e.g. <code>192.168.1.15</code>).</li>
                  <li>On other phones or laptops connected to the same Wi-Fi, open <code>http://192.168.1.15:3000</code> in the browser.</li>
                  <li>Allow Port 3000 in Windows Defender Firewall if connections are blocked.</li>
                  <li>All changes made on any connected device will sync immediately with 0-latency across all screens!</li>
                </ul>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
