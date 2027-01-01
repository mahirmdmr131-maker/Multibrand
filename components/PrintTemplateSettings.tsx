import React, { useEffect, useState } from 'react';
import {
  fetchPrintTemplatesFromServer,
  syncPrintTemplateToServer,
  deletePrintTemplateFromServer,
  fetchPrintersFromServer,
  PrinterConfig
} from '../services/apiService';

type PrintTemplate = {
  id: string;
  name: string;
  printerId?: string | null;
  paperSize: '58mm' | '80mm' | 'A4';
  copies: number;
  marginTop: number;
  marginRight: number;
  marginBottom: number;
  marginLeft: number;
  showLogo: boolean;
  showHeader: boolean;
  showFooter: boolean;
  showUpi: boolean;
  showQr: boolean;
  fontSize: number;
  headerText?: string;
  footerText?: string;
};

const newId = () => globalThis.crypto?.randomUUID?.() || `template_${Date.now()}_${Math.random().toString(36).slice(2)}`;
const emptyTemplate = (): PrintTemplate => ({
  id: newId(), name: 'New Print Template', printerId: null,
  paperSize: '80mm', copies: 1,
  marginTop: 2, marginRight: 2, marginBottom: 2, marginLeft: 2,
  showLogo: true, showHeader: true, showFooter: true, showUpi: true, showQr: true,
  fontSize: 12, headerText: '', footerText: 'Thank you'
});

export default function PrintTemplateSettings() {
  const [templates, setTemplates] = useState<PrintTemplate[]>([]);
  const [printers, setPrinters] = useState<PrinterConfig[]>([]);
  const [selected, setSelected] = useState<PrintTemplate>(emptyTemplate());
  const [status, setStatus] = useState('');
  const [saving, setSaving] = useState(false);

  const load = async () => {
    setStatus('Loading printer templates from PostgreSQL...');
    const [rows, printerRows] = await Promise.all([
      fetchPrintTemplatesFromServer(),
      fetchPrintersFromServer()
    ]);
    setTemplates(Array.isArray(rows) ? rows.map((x: any) => x.data || x) : []);
    setPrinters(Array.isArray(printerRows) ? printerRows : []);
    setStatus('Loaded from PostgreSQL.');
  };

  useEffect(() => { load().catch((e: any) => setStatus(e?.message || 'Unable to load print settings')); }, []);

  const save = async () => {
    setSaving(true); setStatus('Saving permanently to PostgreSQL...');
    try {
      await syncPrintTemplateToServer(selected);
      await load();
      setStatus('Template saved permanently to PostgreSQL. The print agent can use the latest saved version.');
    } catch (e: any) {
      setStatus(e?.message || 'Template save failed');
    } finally { setSaving(false); }
  };

  const remove = async () => {
    if (!confirm(`Delete template "${selected.name}"?`)) return;
    setSaving(true);
    try {
      await deletePrintTemplateFromServer(selected.id);
      setSelected(emptyTemplate());
      await load();
      setStatus('Template deleted from PostgreSQL.');
    } catch (e: any) { setStatus(e?.message || 'Delete failed'); }
    finally { setSaving(false); }
  };

  const update = (key: keyof PrintTemplate, value: any) => setSelected(prev => ({ ...prev, [key]: value }));

  return (
    <div className="space-y-5">
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
        <div>
          <h2 className="text-xl font-black uppercase tracking-tight">Automatic Print Templates</h2>
          <p className="text-xs text-slate-500 mt-1">Per-printer layouts stored in PostgreSQL. Changes are permanent and shared across devices.</p>
        </div>
        <button onClick={() => load().catch((e:any) => setStatus(e.message))} className="px-4 py-2 rounded-xl border text-xs font-black uppercase">↻ Reload from PostgreSQL</button>
      </div>

      <div className="flex gap-2 flex-wrap">
        {templates.map(t => (
          <button key={t.id} onClick={() => setSelected({ ...emptyTemplate(), ...t })}
            className={`border rounded-xl px-3 py-2 text-xs font-bold ${selected.id === t.id ? 'border-indigo-600 bg-indigo-50 text-indigo-700' : 'border-slate-200'}`}>
            {t.name}
          </button>
        ))}
        <button className="border border-dashed rounded-xl px-3 py-2 text-xs font-bold" onClick={() => setSelected(emptyTemplate())}>+ New Template</button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 bg-slate-50 p-4 md:p-6 rounded-2xl border border-slate-200">
        <label className="text-xs font-bold">Template Name<input className="border rounded-xl p-3 w-full mt-1 bg-white" value={selected.name} onChange={e => update('name', e.target.value)} /></label>
        <label className="text-xs font-bold">Assigned Printer<select className="border rounded-xl p-3 w-full mt-1 bg-white" value={selected.printerId || ''} onChange={e => update('printerId', e.target.value || null)}><option value="">Global template (all printers)</option>{printers.map(p => <option key={p.id} value={p.id}>{p.name}{p.location ? ` — ${p.location}` : ''}</option>)}</select></label>
        <label className="text-xs font-bold">Paper Size<select className="border rounded-xl p-3 w-full mt-1 bg-white" value={selected.paperSize} onChange={e => update('paperSize', e.target.value)}><option value="58mm">58 mm Thermal</option><option value="80mm">80 mm Thermal</option><option value="A4">A4</option></select></label>
        <label className="text-xs font-bold">Copies<input type="number" min="1" className="border rounded-xl p-3 w-full mt-1 bg-white" value={selected.copies} onChange={e => update('copies', Math.max(1, Number(e.target.value)))} /></label>
        <label className="text-xs font-bold">Font Size<input type="number" min="6" max="40" className="border rounded-xl p-3 w-full mt-1 bg-white" value={selected.fontSize} onChange={e => update('fontSize', Number(e.target.value))} /></label>
        <div className="grid grid-cols-4 gap-2"><label className="text-xs font-bold">Top<input type="number" className="border rounded-xl p-3 w-full mt-1 bg-white" value={selected.marginTop} onChange={e => update('marginTop', Number(e.target.value))} /></label><label className="text-xs font-bold">Right<input type="number" className="border rounded-xl p-3 w-full mt-1 bg-white" value={selected.marginRight} onChange={e => update('marginRight', Number(e.target.value))} /></label><label className="text-xs font-bold">Bottom<input type="number" className="border rounded-xl p-3 w-full mt-1 bg-white" value={selected.marginBottom} onChange={e => update('marginBottom', Number(e.target.value))} /></label><label className="text-xs font-bold">Left<input type="number" className="border rounded-xl p-3 w-full mt-1 bg-white" value={selected.marginLeft} onChange={e => update('marginLeft', Number(e.target.value))} /></label></div>
        <label className="text-xs font-bold md:col-span-2">Header Text<input className="border rounded-xl p-3 w-full mt-1 bg-white" value={selected.headerText || ''} onChange={e => update('headerText', e.target.value)} /></label>
        <label className="text-xs font-bold md:col-span-2">Footer Text<input className="border rounded-xl p-3 w-full mt-1 bg-white" value={selected.footerText || ''} onChange={e => update('footerText', e.target.value)} /></label>
      </div>

      <div className="flex gap-4 flex-wrap text-xs font-bold">
        {(['showLogo', 'showHeader', 'showFooter', 'showUpi', 'showQr'] as const).map(key => <label key={key} className="flex items-center gap-2"><input type="checkbox" checked={selected[key]} onChange={e => update(key, e.target.checked)} /> {key.replace('show', 'Show ')}</label>)}
      </div>

      <div className="flex gap-3 flex-wrap">
        <button disabled={saving} className="px-5 py-3 bg-indigo-600 text-white rounded-xl text-xs font-black uppercase disabled:opacity-50" onClick={save}>{saving ? 'Saving...' : 'Save Permanently to PostgreSQL'}</button>
        <button disabled={saving} className="px-5 py-3 border border-red-300 text-red-600 rounded-xl text-xs font-black uppercase disabled:opacity-50" onClick={remove}>Delete Template</button>
      </div>
      {status && <p className="text-xs text-slate-500 bg-slate-50 border rounded-xl p-3">{status}</p>}
    </div>
  );
}
