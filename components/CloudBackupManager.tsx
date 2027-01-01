import { P2PSyncService } from '../services/p2pSyncService';
import React, { useState, useEffect } from 'react';
import { AppData } from '../types';
import { 
  saveCloudBackup, 
  getCloudBackups, 
  restoreCloudBackup, 
  deleteCloudBackup, 
  testAppwriteConnection, 
  setAppwriteRuntimeConfig,
  appwriteManager,
  AppwriteHealthState
} from '../services/appwriteService';
import { currentEndpoint, currentProjectId, DATABASE_ID } from '../appwrite';
import { driveBackgroundService, DriveBackgroundSyncState } from '../services/driveBackgroundService';
import { networkService, NetworkInfo } from '../services/networkService';
import { initGoogleAuth } from '../utils/googleDrive';
import { IconClose } from './Icons';

export const CloudBackupManager: React.FC<{ data: AppData; updateData: any }> = ({ data, updateData }) => {
  const [backups, setBackups] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [message, setMessage] = useState('');
  const [networkInfo, setNetworkInfo] = useState<NetworkInfo>(networkService.getNetworkInfo());
  const [driveState, setDriveState] = useState<DriveBackgroundSyncState>(driveBackgroundService.getState());
  const [appwriteHealth, setAppwriteHealth] = useState<AppwriteHealthState>(appwriteManager.getHealthState());
  const [isDbTesting, setIsDbTesting] = useState(false);
  const [copiedText, setCopiedText] = useState<string | null>(null);

  // Appwrite Config state
  const [customEndpoint, setCustomEndpoint] = useState(currentEndpoint);
  const [customProjectId, setCustomProjectId] = useState(currentProjectId);
  const [customDatabaseId, setCustomDatabaseId] = useState(DATABASE_ID);
  const [isConfigOpen, setIsConfigOpen] = useState(false);

  const isSuperAdmin = data.currentUser?.role === 'super_admin';
  const isAdmin = isSuperAdmin || data.currentUser?.role === 'admin';
  const currentHost = typeof window !== 'undefined' ? window.location.hostname : '';

  const loadAllBackups = async () => {
    if (!isAdmin) return;
    setIsLoading(true);
    try {
      const list = await getCloudBackups();
      setBackups(list || []);
    } catch (err) {
      console.warn(err);
      setMessage('Failed to load Appwrite cloud backups');
    }
    setIsLoading(false);
  };

  useEffect(() => {
    loadAllBackups();
    const unsubNet = networkService.subscribe(setNetworkInfo);
    const unsubDrive = driveBackgroundService.subscribe(setDriveState);
    const unsubAppwrite = appwriteManager.subscribeHealth(setAppwriteHealth);
    return () => {
      unsubNet();
      unsubDrive();
      unsubAppwrite();
    };
  }, [isAdmin]);

  const handleSaveBackup = async () => {
    if (!window.confirm('Save current state to Appwrite Cloud Backups?')) return;
    setIsLoading(true);
    setMessage('');
    try {
      const username = data.currentUser?.username || 'Admin';
      await saveCloudBackup(data, username);
      setMessage('Cloud backup saved successfully to Appwrite!');
      if (isAdmin) loadAllBackups();
    } catch (err: any) {
      console.error(err);
      setMessage(`Backup Notice: ${err.message || 'Appwrite error'}`);
    }
    setIsLoading(false);
  };

  const handleRestoreBackup = async (backupId: string) => {
    if (!isSuperAdmin) {
      alert('Only Super Admin can restore backups.');
      return;
    }
    if (!window.confirm('WARNING: Restoring will merge/update current application data. Are you sure?')) return;
    
    setIsLoading(true);
    setMessage('');
    try {
      const backupData = await restoreCloudBackup(backupId);
      if (!backupData) throw new Error('Backup data could not be retrieved from Appwrite.');

      // CRDT Merge instead of raw overwrite
      updateData((prev: any) => {
        const result = P2PSyncService.mergeAppData(prev, backupData);
        setTimeout(() => setMessage(`Appwrite backup restored & merged ${result.itemsMergedCount} items safely!`), 100);
        return {
          ...result.mergedData,
          currentUser: prev.currentUser,
          _skipTimestampUpdate: true
        };
      });
    } catch (err: any) {
      console.error(err);
      setMessage(`Failed to restore backup: ${err.message}`);
    }
    setIsLoading(false);
  };

  const handleDeleteBackup = async (backupId: string) => {
    if (!isSuperAdmin) {
      alert('Only Super Admin can delete backups.');
      return;
    }
    if (!window.confirm('Are you sure you want to delete this backup from Appwrite?')) return;
    
    setIsLoading(true);
    setMessage('');
    try {
      await deleteCloudBackup(backupId);
      setMessage('Backup deleted successfully from Appwrite!');
      loadAllBackups();
    } catch (err: any) {
      console.error(err);
      setMessage(`Failed to delete backup: ${err.message}`);
    }
    setIsLoading(false);
  };

  const handleTestAppwrite = async () => {
    setIsDbTesting(true);
    await testAppwriteConnection();
    setIsDbTesting(false);
    loadAllBackups();
  };

  const handleSaveAppwriteConfig = () => {
    setAppwriteRuntimeConfig(customEndpoint, customProjectId, customDatabaseId);
    setMessage('Appwrite connection settings updated! Re-testing connection...');
    setIsConfigOpen(false);
    handleTestAppwrite();
  };

  const handleConnectDrive = async () => {
    await initGoogleAuth((token, email) => {
      setMessage(`Google Drive connected for ${email}`);
      driveBackgroundService.triggerBackgroundSync('user_connect');
    }, false);
  };

  const handleCopy = (text: string, label: string) => {
    navigator.clipboard.writeText(text);
    setCopiedText(label);
    setTimeout(() => setCopiedText(null), 2000);
  };

  return (
    <div className="space-y-6 mb-8">
      {/* 1. Appwrite & Background Services Health Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {/* Appwrite Cloud Sync Status */}
        <div className="bg-white rounded-3xl p-6 border border-slate-200 shadow-sm space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className={`w-10 h-10 rounded-2xl flex items-center justify-center font-bold ${
                appwriteHealth.status === 'connected' ? 'bg-pink-100 text-pink-600' : 'bg-amber-100 text-amber-600'
              }`}>
                <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 12h14M5 12a2 2 0 01-2-2V6a2 2 0 012-2h14a2 2 0 012 2v4a2 2 0 01-2 2M5 12a2 2 0 00-2 2v4a2 2 0 002 2h14a2 2 0 002-2v-4a2 2 0 00-2-2" />
                </svg>
              </div>
              <div>
                <h4 className="text-sm font-black uppercase text-slate-800">Appwrite Cloud Database</h4>
                <p className="text-xs text-slate-500 font-medium">
                  {appwriteHealth.status === 'connected' 
                    ? `Live Synchronized • Latency ${appwriteHealth.latencyMs}ms` 
                    : appwriteHealth.status === 'invalid_origin'
                      ? 'Origin Platform Setup Needed'
                      : 'Local Cache Active'}
                </p>
              </div>
            </div>
            <button
              onClick={() => setIsConfigOpen(!isConfigOpen)}
              className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-[10px] font-black uppercase"
            >
              {isConfigOpen ? 'Hide Config' : 'Configure'}
            </button>
          </div>

          {/* Config Drawer if open */}
          {isConfigOpen && (
            <div className="p-4 bg-slate-50 border border-pink-200 rounded-2xl space-y-3 text-xs">
              <h5 className="font-bold text-slate-800 uppercase text-[11px]">Appwrite Connection Settings</h5>
              <div>
                <label className="text-[10px] font-bold text-slate-500 uppercase">Endpoint URL</label>
                <input
                  type="text"
                  value={customEndpoint}
                  onChange={e => setCustomEndpoint(e.target.value)}
                  placeholder="https://fra.cloud.appwrite.io/v1"
                  className="w-full mt-1 p-2 text-xs font-mono bg-white border border-slate-200 rounded-xl outline-none"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-[10px] font-bold text-slate-500 uppercase">Project ID</label>
                  <input
                    type="text"
                    value={customProjectId}
                    onChange={e => setCustomProjectId(e.target.value)}
                    placeholder="6a71750b0038dd925240"
                    className="w-full mt-1 p-2 text-xs font-mono bg-white border border-slate-200 rounded-xl outline-none"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold text-slate-500 uppercase">Database ID</label>
                  <input
                    type="text"
                    value={customDatabaseId}
                    onChange={e => setCustomDatabaseId(e.target.value)}
                    placeholder="default"
                    className="w-full mt-1 p-2 text-xs font-mono bg-white border border-slate-200 rounded-xl outline-none"
                  />
                </div>
              </div>
              <button
                onClick={handleSaveAppwriteConfig}
                className="w-full py-2 bg-pink-600 hover:bg-pink-700 text-white rounded-xl font-bold uppercase text-[10px]"
              >
                Apply & Test Appwrite Settings
              </button>
            </div>
          )}

          {/* Invalid Origin Guide Card */}
          {appwriteHealth.status === 'invalid_origin' && (
            <div className="p-4 bg-amber-50 border border-amber-200 rounded-2xl space-y-2 text-xs text-amber-900">
              <div className="flex items-center gap-2 font-bold text-amber-950">
                <span className="p-1 bg-amber-200 rounded-md">⚠️</span>
                <span>Register Web Platform in Appwrite</span>
              </div>
              <p className="text-[11px] leading-relaxed text-amber-800">
                Appwrite requires verifying the client hostname. Open your <strong>Appwrite Console &rarr; Overview &rarr; Platforms &rarr; Add Web App</strong> and enter:
              </p>
              <div className="flex flex-col sm:flex-row gap-2 pt-1">
                <div className="flex-1 flex items-center bg-white border border-amber-300 rounded-xl px-2 py-1">
                  <span className="text-[10px] text-slate-400 font-mono select-none mr-1.5">Hostname:</span>
                  <span className="font-mono text-[11px] font-bold truncate text-slate-800">{currentHost}</span>
                </div>
                <button
                  onClick={() => handleCopy(currentHost, 'host_btn')}
                  className="px-3 py-1.5 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-[10px] font-bold uppercase tracking-wider shrink-0 transition-colors"
                >
                  {copiedText === 'host_btn' ? '✓ Copied Domain' : 'Copy Domain'}
                </button>
                <button
                  onClick={() => handleCopy('*', 'star_btn')}
                  className="px-3 py-1.5 bg-slate-900 hover:bg-black text-white rounded-xl text-[10px] font-bold uppercase tracking-wider shrink-0 transition-colors"
                >
                  {copiedText === 'star_btn' ? '✓ Copied "*"' : 'Copy Wildcard (*)'}
                </button>
              </div>
            </div>
          )}

          <div className="p-3 bg-slate-50 rounded-2xl border border-slate-100 space-y-2 text-xs">
            <div className="flex justify-between items-center">
              <span className="text-slate-500">Project ID:</span>
              <span className="font-mono text-slate-800 font-bold truncate max-w-[180px]">{currentProjectId}</span>
            </div>
            <div className="flex justify-between items-center">
              <span className="text-slate-500">Database:</span>
              <span className="font-mono text-slate-800 font-bold">{DATABASE_ID}</span>
            </div>
            <div className="flex justify-between items-center">
              <span className="text-slate-500">Status:</span>
              <span className={`font-bold ${
                appwriteHealth.status === 'connected' 
                  ? 'text-emerald-600' 
                  : appwriteHealth.status === 'invalid_origin'
                    ? 'text-amber-600'
                    : 'text-slate-600'
              }`}>
                {appwriteHealth.status === 'connected' 
                  ? 'Live Connected' 
                  : appwriteHealth.status === 'invalid_origin'
                    ? 'Origin Setup Needed (Local Fallback Active)'
                    : 'Local Buffer Active'}
              </span>
            </div>
            {appwriteHealth.errorMessage && appwriteHealth.status !== 'invalid_origin' && (
              <div className="p-2.5 rounded-xl text-[11px] font-bold bg-amber-50 text-amber-900 border border-amber-200">
                {appwriteHealth.errorMessage}
              </div>
            )}
          </div>

          <button
            onClick={handleTestAppwrite}
            disabled={isDbTesting}
            className="w-full py-2.5 bg-pink-600 hover:bg-pink-700 text-white rounded-xl font-bold text-xs uppercase tracking-wider transition-colors disabled:opacity-50"
          >
            {isDbTesting ? 'Testing Appwrite Connection...' : 'Test Appwrite Cloud Connection'}
          </button>
        </div>

        {/* Google Drive Background Sync Card */}
        <div className="bg-white rounded-3xl p-6 border border-slate-200 shadow-sm space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className={`w-10 h-10 rounded-2xl flex items-center justify-center font-bold ${
                driveState.isDriveConnected ? 'bg-blue-100 text-blue-600' : 'bg-slate-100 text-slate-400'
              }`}>
                <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12" />
                </svg>
              </div>
              <div>
                <h4 className="text-sm font-black uppercase text-slate-800">Drive Background Sync</h4>
                <p className="text-xs text-slate-500 font-medium">
                  {driveState.isDriveConnected ? (driveState.isSyncing ? 'Sync in progress...' : 'Background Service Active') : 'Drive not linked'}
                </p>
              </div>
            </div>

            {!driveState.isDriveConnected ? (
              <button
                onClick={handleConnectDrive}
                className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-[10px] font-black uppercase tracking-wider"
              >
                Connect Drive
              </button>
            ) : (
              <button
                onClick={() => driveBackgroundService.triggerBackgroundSync('user_manual')}
                disabled={driveState.isSyncing}
                className="px-3 py-1.5 bg-slate-900 hover:bg-black text-white rounded-xl text-[10px] font-black uppercase tracking-wider disabled:opacity-50"
              >
                {driveState.isSyncing ? 'Syncing...' : 'Sync Now'}
              </button>
            )}
          </div>

          <div className="p-3 bg-slate-50 rounded-2xl border border-slate-100 space-y-2 text-xs">
            <div className="flex justify-between items-center">
              <span className="text-slate-500">Auto Background Backup:</span>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={driveState.autoSyncEnabled}
                  onChange={e => driveBackgroundService.setAutoSyncEnabled(e.target.checked)}
                  className="w-4 h-4 accent-blue-600"
                />
                <span className="font-bold text-slate-800 text-[11px]">Enabled</span>
              </label>
            </div>
            <div className="flex justify-between items-center">
              <span className="text-slate-500">Last Background Backup:</span>
              <span className="font-bold text-slate-800">
                {driveState.lastSyncTime ? new Date(driveState.lastSyncTime).toLocaleTimeString() : 'Never'}
              </span>
            </div>
            {driveState.lastError && (
              <div className="p-2 bg-red-50 text-red-600 rounded-lg text-[10px] font-bold">
                {driveState.lastError}
              </div>
            )}
          </div>

          <div className="flex items-center justify-between text-xs text-slate-500 px-1">
            <span>Sync Frequency:</span>
            <select
              value={driveState.syncIntervalMs}
              onChange={e => driveBackgroundService.setSyncInterval(parseInt(e.target.value, 10))}
              className="bg-slate-50 border border-slate-200 rounded-lg px-2 py-1 text-xs font-bold outline-none"
            >
              <option value={180000}>Every 3 Minutes</option>
              <option value={300000}>Every 5 Minutes</option>
              <option value={900000}>Every 15 Minutes</option>
              <option value={1800000}>Every 30 Minutes</option>
            </select>
          </div>
        </div>
      </div>

      {/* 2. Appwrite Cloud Snapshot Archives */}
      <div className="bg-white rounded-3xl shadow-sm border border-slate-200 overflow-hidden">
        <div className="bg-slate-900 px-8 py-6 text-white flex justify-between items-center">
          <h3 className="text-xl font-black uppercase tracking-tight flex items-center gap-2">
            <svg className="w-6 h-6 text-pink-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 12h14M5 12a2 2 0 01-2-2V6a2 2 0 012-2h14a2 2 0 012 2v4a2 2 0 01-2 2M5 12a2 2 0 00-2 2v4a2 2 0 002 2h14a2 2 0 002-2v-4a2 2 0 00-2-2" />
            </svg>
            Appwrite Cloud Backups
          </h3>
          <button 
            onClick={handleSaveBackup}
            disabled={isLoading}
            className="px-6 py-2 bg-pink-600 hover:bg-pink-500 text-white rounded-full font-black text-[10px] uppercase tracking-wider transition-colors disabled:opacity-50"
          >
            {isLoading ? 'Processing...' : 'Save New Backup'}
          </button>
        </div>

        <div className="p-8 space-y-6">
          {message && (
            <div className="p-4 bg-pink-50 text-pink-700 rounded-xl text-sm font-bold border border-pink-100 flex items-center justify-between">
              {message}
              <button onClick={() => setMessage('')} className="p-1 hover:bg-pink-100 rounded-lg transition-colors"><IconClose className="w-4 h-4" /></button>
            </div>
          )}

          {!isAdmin && (
            <div className="p-8 text-center border-2 border-dashed border-slate-200 rounded-2xl bg-slate-50">
              <p className="text-slate-500 text-sm font-bold">Only administrators can view and restore backups.</p>
            </div>
          )}

          {isAdmin && backups.length === 0 && !isLoading && (
            <div className="text-center p-12 border-2 border-dashed border-slate-200 rounded-2xl bg-slate-50">
              <p className="text-slate-500 font-medium">No Appwrite cloud backups found.</p>
            </div>
          )}

          {isAdmin && backups.length > 0 && (
            <div className="space-y-3">
              {backups.map(backup => (
                <div key={backup.id} className="flex flex-col sm:flex-row justify-between items-start sm:items-center p-5 bg-white border border-slate-200 rounded-2xl hover:border-pink-300 hover:shadow-md transition-all gap-4 group">
                  <div className="flex items-center gap-4">
                    <div className="w-10 h-10 rounded-xl bg-pink-50 flex items-center justify-center text-pink-600 shrink-0">
                      <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 8h14M5 8a2 2 0 110-4h14a2 2 0 110 4M5 8v10a2 2 0 002 2h10a2 2 0 002-2V8m-9 4h4" />
                      </svg>
                    </div>
                    <div>
                      <h4 className="font-bold text-slate-900">{new Date(backup.timestamp).toLocaleString()}</h4>
                      <p className="text-xs text-slate-500 mt-1 font-medium flex items-center gap-2">
                        Saved by {backup.createdBy}
                      </p>
                    </div>
                  </div>
                  
                  <div className="flex gap-2 w-full sm:w-auto">
                    <button 
                      onClick={() => handleRestoreBackup(backup.id)}
                      disabled={!isSuperAdmin || isLoading}
                      className="flex-1 sm:flex-none px-4 py-2 bg-slate-100 hover:bg-pink-50 text-slate-700 hover:text-pink-700 font-bold text-xs rounded-xl transition-colors disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-1.5"
                    >
                      Restore
                    </button>
                    <button 
                      onClick={() => handleDeleteBackup(backup.id)}
                      disabled={!isSuperAdmin || isLoading}
                      className="p-2 bg-slate-100 hover:bg-rose-50 text-slate-400 hover:text-rose-600 rounded-xl transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      <IconClose className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
