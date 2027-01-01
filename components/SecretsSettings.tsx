import React, { useState, useEffect } from 'react';
import { getApiUrl } from '../services/apiService';

export const SecretsSettings: React.FC = () => {
  const [secrets, setSecrets] = useState('');
  const [status, setStatus] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    fetchSecrets();
  }, []);

  const fetchSecrets = async () => {
    try {
      setLoading(true);
      const token = localStorage.getItem('am_auth_token');
      const res = await fetch(`${getApiUrl()}/api/secrets`, {
        headers: {
          'Authorization': `Bearer ${token}`
        }
      });
      if (!res.ok) {
        throw new Error('Failed to fetch secrets');
      }
      const data = await res.json();
      if (!data.secrets) {
        setSecrets("JWT_SECRET=your_super_secret_key\nGEMINI_API_KEY=\nNVIDIA_API_KEY=\nTELEGRAM_BOT_TOKEN=\nTELEGRAM_CHAT_ID=\nSQL_HOST=192.168.1.14\nSQL_PORT=5432\nSQL_DB_NAME=am_manager\nSQL_USER=postgres\nSQL_PASSWORD=CHANGE_ME\nVITE_APPWRITE_ENDPOINT=\nVITE_APPWRITE_PROJECT_ID=\nVITE_APPWRITE_DATABASE_ID=");
      } else {
        setSecrets(data.secrets);
      }
    } catch (err: any) {
      setStatus(`Error loading secrets: ${err.message}`);
    } finally {
      setLoading(false);
    }
  };

  const handleSave = async () => {
    try {
      setLoading(true);
      setStatus(null);
      const token = localStorage.getItem('am_auth_token');
      const res = await fetch(`${getApiUrl()}/api/secrets`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({ secrets })
      });
      if (!res.ok) {
        throw new Error('Failed to save secrets');
      }
      setStatus('Secrets saved successfully. Note: You may need to restart the server for these to take effect.');
    } catch (err: any) {
      setStatus(`Error saving secrets: ${err.message}`);
    } finally {
      setLoading(false);
      setTimeout(() => setStatus(null), 5000);
    }
  };

  return (
    <div className="space-y-6">
      <div className="bg-white p-6 rounded-2xl shadow-sm border border-slate-100 relative">
        <h3 className="text-sm font-black text-slate-800 uppercase tracking-widest mb-4">Environment Secrets (.env)</h3>
        <p className="text-xs text-slate-500 mb-4 font-medium">
          Manage system-level secrets such as API keys and database tokens. 
          <br/>
          <span className="text-red-500 font-bold">WARNING:</span> This area is restricted to Super Admins. Modifying these values incorrectly can break the application.
        </p>

        <div className="bg-slate-50 rounded-xl p-4 mb-6 border border-slate-200">
          <h4 className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-3">Available Secrets & Usage Code</h4>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-2 text-xs font-mono text-slate-600 mb-4">
            <div><span className="font-bold text-slate-800">JWT_SECRET</span>: Authentication token signing key</div>
            <div><span className="font-bold text-slate-800">GEMINI_API_KEY</span>: Google Gemini API integration</div>
            <div><span className="font-bold text-slate-800">NVIDIA_API_KEY</span>: Nvidia API integration</div>
            <div><span className="font-bold text-slate-800">TELEGRAM_BOT_TOKEN</span>: Bot token for notifications</div>
            <div><span className="font-bold text-slate-800">TELEGRAM_CHAT_ID</span>: Target chat for notifications</div>
            <div><span className="font-bold text-slate-800">SQL_HOST / DB_NAME</span>: PostgreSQL database connection</div>
            <div><span className="font-bold text-slate-800">SQL_USER / PASSWORD</span>: PostgreSQL credentials</div>
            <div><span className="font-bold text-slate-800">VITE_APPWRITE_*</span>: Cloud backend integration keys</div>
          </div>
          <div className="bg-slate-800 rounded-lg p-3 text-slate-300 font-mono text-[10px] sm:text-xs overflow-x-auto">
            <div className="text-slate-400 mb-1">// Backend Node.js Code Usage (server.ts / api.ts)</div>
            <div><span className="text-pink-400">const</span> apiKey = process.env.<span className="text-emerald-400">GEMINI_API_KEY</span>;</div>
            <div className="text-slate-400 mt-3 mb-1">// Frontend React Code Usage (Must start with VITE_)</div>
            <div><span className="text-pink-400">const</span> endpoint = import.meta.env.<span className="text-emerald-400">VITE_APPWRITE_ENDPOINT</span>;</div>
          </div>
        </div>

        {status && (
          <div className={`mb-6 p-4 rounded-xl text-xs font-bold ${status.includes('Error') ? 'bg-red-50 text-red-600' : 'bg-emerald-50 text-emerald-600'}`}>
            {status}
          </div>
        )}

        <textarea
          value={secrets}
          onChange={(e) => setSecrets(e.target.value)}
          disabled={loading}
          rows={16}
          className="w-full bg-slate-900 text-green-400 font-mono text-sm p-4 rounded-xl border-none focus:ring-2 focus:ring-indigo-500"
          placeholder="JWT_SECRET=your_super_secret_key&#10;GEMINI_API_KEY=&#10;NVIDIA_API_KEY=&#10;TELEGRAM_BOT_TOKEN=&#10;TELEGRAM_CHAT_ID=&#10;SQL_HOST=localhost&#10;SQL_DB_NAME=am_manager&#10;SQL_USER=postgres&#10;SQL_PASSWORD=CHANGE_ME&#10;VITE_APPWRITE_ENDPOINT=&#10;VITE_APPWRITE_PROJECT_ID=&#10;VITE_APPWRITE_DATABASE_ID="
          spellCheck="false"
        />

        <div className="mt-6 flex justify-end">
          <button
            onClick={handleSave}
            disabled={loading}
            className="bg-indigo-600 hover:bg-indigo-700 text-white px-8 py-3 rounded-xl text-xs font-black uppercase tracking-wider transition-all shadow-md active:scale-95 disabled:opacity-50"
          >
            {loading ? 'Saving...' : 'Save Secrets'}
          </button>
        </div>
      </div>
    </div>
  );
};
