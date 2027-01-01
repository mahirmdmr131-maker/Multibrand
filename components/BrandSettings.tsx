import React, { useEffect, useState } from 'react';
import { listBrands, saveBrand } from '../services/apiService';

const FIELDS: [string, string][] = [['prefix','Invoice prefix (1–5 letters)'],['tagline','Tagline'],['legalEntity','Legal entity'],['gst','GSTIN'],['address','Address'],['phone','Phone'],['upiId','UPI ID'],['bankAccount','Bank account']];

// Scales any picture to at most 400px so invoices and backups stay small.
const readLogo = (file: File) => new Promise<string>((resolve, reject) => {
  const url = URL.createObjectURL(file), img = new Image();
  img.onload = () => {
    const k = Math.min(1, 400 / Math.max(img.width, img.height)), c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(img.width * k)); c.height = Math.max(1, Math.round(img.height * k));
    c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
    URL.revokeObjectURL(url); resolve(c.toDataURL('image/png'));
  };
  img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Could not read that image')); };
  img.src = url;
});

export default function BrandSettings({ onSaved }: { onSaved: () => void }) {
  const [brands, setBrands] = useState<any[]>([]), [draft, setDraft] = useState<any>(null), [message, setMessage] = useState(''), [accounts, setAccounts] = useState<any[]>([]);
  const load = () => listBrands().then(setBrands).catch(e => setMessage(e.message));
  useEffect(() => { load(); }, []);
  const set = (key: string, value: any) => setDraft((d: any) => ({ ...d, config: { ...d.config, [key]: value } }));
  const save = async () => {
    // Blank fields are dropped so the main business details apply instead.
    const config = Object.fromEntries(Object.entries(draft.config).filter(([, v]) => v !== ''));
    try { await saveBrand({ ...draft, name: draft.name.trim(), config }); setDraft(null); setMessage('Brand saved'); load(); onSaved(); }
    catch (e: any) { setMessage(e.message); }
  };
  const loadAccounts = async () => {
    const r = await fetch('/api/finance/accounting', { headers: { Authorization: 'Bearer ' + localStorage.getItem('am_auth_token') } });
    if (!r.ok) return setMessage('Could not load accounts');
    setAccounts(await r.json());
  };
  const money = ['net_sales','net_receipts','receivable','direct_expenses','shared_expenses','purchases'];
  return <section className="border rounded-xl p-3 space-y-2">
    <div className="flex flex-wrap gap-2">
      {brands.map(b => <button key={b.id} className="border rounded-lg p-2" onClick={() => setDraft({ ...b, config: { ...b.config } })}>{b.config?.logo && <img src={b.config.logo} alt="" className="h-6 inline mr-1" />}{b.name}</button>)}
      <button className="border rounded-lg p-2 font-bold" onClick={() => setDraft({ id: crypto.randomUUID(), name: '', config: { prefix: '', active: true } })}>+ New brand</button>
      <button className="border rounded-lg p-2" onClick={loadAccounts}>Brand accounts</button>
    </div>
    {draft && <div className="space-y-2">
      <label className="block">Brand name <input className="border rounded p-1" value={draft.name} onChange={e => setDraft({ ...draft, name: e.target.value })} /></label>
      {FIELDS.map(([k, label]) => <label key={k} className="block">{label} <input className="border rounded p-1" value={draft.config[k] || ''} onChange={e => set(k, k === 'prefix' ? e.target.value.toUpperCase() : e.target.value)} /></label>)}
      <label className="block">Logo <input type="file" accept="image/png,image/jpeg,image/webp" onChange={e => { const f = e.target.files?.[0]; if (f) readLogo(f).then(v => set('logo', v)).catch(x => setMessage(x.message)); }} /></label>
      {draft.config.logo && <div><img src={draft.config.logo} alt="Logo preview" className="h-16" /><button onClick={() => set('logo', '')}>Remove logo</button></div>}
      <label className="block"><input type="checkbox" checked={draft.config.active !== false} onChange={e => set('active', e.target.checked)} /> Active</label>
      <button className="border rounded-lg p-2 font-bold" disabled={!draft.name.trim() || !draft.config.prefix} onClick={save}>Save brand</button> <button onClick={() => setDraft(null)}>Cancel</button>
    </div>}
    {message && <p role="status">{message}</p>}
    {accounts.length > 0 && <div className="overflow-x-auto"><table className="text-sm"><thead><tr><th>Brand</th>{money.map(k => <th key={k} className="px-2 capitalize">{k.replace('_', ' ')}</th>)}</tr></thead>
      <tbody>{accounts.map(a => <tr key={a.id}><td>{a.name}</td>{money.map(k => <td key={k} className="px-2 text-right">₹{Number(a[k]).toFixed(2)}</td>)}</tr>)}</tbody></table></div>}
  </section>;
}
