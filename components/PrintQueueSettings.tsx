import React, { useEffect, useState } from 'react';
import { fetchPrintersFromServer, savePrinterToServer, deletePrinterFromServer, fetchPrintJobsFromServer, PrinterConfig } from '../services/apiService';

export const PrintQueueSettings: React.FC = () => {
  const [printers, setPrinters] = useState<PrinterConfig[]>([]);
  const [jobs, setJobs] = useState<any[]>([]);
  const [name, setName] = useState('');
  const [location, setLocation] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  const refresh = async () => {
    try {
      const [p, j] = await Promise.all([fetchPrintersFromServer(), fetchPrintJobsFromServer()]);
      setPrinters(p);
      setJobs(j);
    } catch (e: any) { setMessage(e.message || 'Unable to load print queue'); }
  };
  useEffect(() => { refresh(); const t = setInterval(refresh, 5000); return () => clearInterval(t); }, []);

  const add = async () => {
    if (!name.trim() || busy) return;
    setBusy(true);
    try {
      await savePrinterToServer({ id: `printer_${Date.now()}`, name: name.trim(), location: location.trim(), isActive: true, isDefault: printers.length === 0 });
      setName(''); setLocation(''); setMessage('Printer saved. Use the exact Windows printer name for the print agent.'); await refresh();
    } catch (e: any) { setMessage(e.message || 'Unable to save printer'); }
    finally { setBusy(false); }
  };

  const counts = jobs.reduce((a, j) => { a[j.status] = (a[j.status] || 0) + 1; return a; }, {} as Record<string, number>);

  return <div className="p-4 space-y-5">
    <div>
      <h2 className="text-xl font-bold">Central Print Queue</h2>
      <p className="text-sm opacity-70 mt-1">Phones, tablets and PCs queue jobs here. A Windows Print Agent sends them to the physical printer.</p>
    </div>
    {message && <div className="p-3 rounded-xl bg-slate-100 dark:bg-slate-800 text-sm">{message}</div>}

    <div className="grid grid-cols-2 md:grid-cols-4 gap-2 text-sm">
      {['pending','printing','completed','failed'].map(status => <div key={status} className="rounded-xl border p-3"><div className="opacity-60 uppercase text-[10px] font-bold">{status}</div><div className="text-xl font-black">{counts[status] || 0}</div></div>)}
    </div>

    <div className="flex flex-col md:flex-row gap-2">
      <input className="flex-1 px-3 py-2 rounded-xl border bg-transparent" value={name} onChange={e => setName(e.target.value)} placeholder="Exact Windows printer name" />
      <input className="px-3 py-2 rounded-xl border bg-transparent" value={location} onChange={e => setLocation(e.target.value)} placeholder="Location / Counter" />
      <button disabled={busy} onClick={add} className="px-4 py-2 rounded-xl bg-indigo-600 text-white font-bold">Add Printer</button>
    </div>

    <div><h3 className="font-semibold mb-2">Printers</h3>{printers.length === 0 ? <div className="text-sm opacity-60">No printers configured.</div> : printers.map(p => <div key={p.id} className="flex flex-wrap items-center justify-between gap-2 py-2 border-b">
      <div><div className="font-semibold">{p.name}</div><div className="text-xs opacity-60">{p.location || 'No location'} · {p.agentId || 'Agent auto-discovery'}</div></div>
      <div className="flex items-center gap-2"><span className={`text-xs px-2 py-1 rounded-full ${p.isActive !== false ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-200'}`}>{p.isActive !== false ? 'Active' : 'Disabled'}</span><button className="text-xs text-red-600" onClick={async () => { await deletePrinterFromServer(p.id); refresh(); }}>Remove</button></div>
    </div>)}</div>

    <div><h3 className="font-semibold mb-2">Recent jobs</h3>{jobs.slice(-30).reverse().map(j => <div key={j.id} className="flex justify-between gap-3 py-2 border-b text-sm"><span>{j.title || j.documentType}<span className="opacity-50 ml-2">{j.printerId}</span></span><span className="font-semibold uppercase text-xs">{j.status}</span></div>)}</div>
  </div>;
};
export default PrintQueueSettings;
