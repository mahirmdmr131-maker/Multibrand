import React, { useEffect, useState } from 'react';
import { Brand, BrandConfig } from '../types';
import { listBrands, saveBrand, deleteBrandFromServer, getApiEndpoint } from '../services/apiService';

const resizeImage = (file: File, maxDim = 400): Promise<string> =>
  new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const k = Math.min(1, maxDim / Math.max(img.width, img.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(img.width * k));
      canvas.height = Math.max(1, Math.round(img.height * k));
      canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(url);
      resolve(canvas.toDataURL('image/png'));
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Could not read the selected image file'));
    };
    img.src = url;
  });

const emptyBrand = (): Brand => ({
  id: crypto.randomUUID(),
  name: '',
  status: 'active',
  config: {
    prefix: '',
    active: true,
    tagline: '',
    legalEntity: '',
    address: '',
    phone: '',
    email: '',
    gst: '',
    fssai: '',
    otherRegistrations: '',
    bankAccount: '',
    bankDetails: { bankName: '', accountHolder: '', accountNumber: '', ifsc: '', branch: '' },
    upiId: '',
    invoiceTemplate: 'standard',
    invoiceFooter: 'Thank you for your business!',
    invoiceTerms: 'Goods once sold will not be taken back without prior approval.',
    financialYearStartMonth: 4,
    defaultTaxRate: 0,
    currency: 'INR',
    currencySymbol: '₹',
    startingSequence: 1,
  },
});

const getCurrentFY = (startMonth = 4) => {
  const now = new Date();
  const y = now.getFullYear();
  const m = now.getMonth() + 1;
  const start = m < startMonth ? y - 1 : y;
  return `${String(start).slice(-2)}${String(start + 1).slice(-2)}`;
};

export default function BrandSettings({ onSaved, compact = false }: { onSaved?: () => void; compact?: boolean }) {
  const [brands, setBrands] = useState<Brand[]>([]);
  const [draft, setDraft] = useState<Brand | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [filterStatus, setFilterStatus] = useState<'all' | 'active' | 'inactive' | 'archived'>('all');
  const [confirmDelete, setConfirmDelete] = useState<Brand | null>(null);
  const [accounts, setAccounts] = useState<any[]>([]);

  const load = async () => {
    try {
      const list = await listBrands();
      setBrands(Array.isArray(list) ? list : []);
    } catch (e: any) {
      setError(e.message || 'Unable to load brands');
    }
  };

  useEffect(() => {
    load();
  }, []);

  const setCfg = (key: keyof BrandConfig, value: any) => {
    setDraft((prev) => (prev ? { ...prev, config: { ...prev.config, [key]: value } } : prev));
  };

  const setBank = (key: string, value: string) => {
    setDraft((prev) =>
      prev
        ? {
            ...prev,
            config: {
              ...prev.config,
              bankDetails: { ...(prev.config.bankDetails || {}), [key]: value },
              ...(key === 'accountNumber' ? { bankAccount: value } : {}),
            },
          }
        : prev
    );
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft) return;
    setError('');
    setNotice('');
    if (!draft.name.trim()) {
      setError('Brand name is required.');
      return;
    }
    const prefix = String(draft.config.prefix || '').toUpperCase().trim();
    if (!/^[A-Z0-9]{1,8}$/.test(prefix)) {
      setError('Invoice prefix must be 1–8 uppercase letters or digits.');
      return;
    }
    setSaving(true);
    try {
      const cleanedConfig: Record<string, any> = {};
      for (const [k, v] of Object.entries(draft.config)) {
        if (v !== '' && v !== undefined && v !== null) cleanedConfig[k] = v;
      }
      cleanedConfig.prefix = prefix;
      cleanedConfig.active = draft.status !== 'inactive' && draft.status !== 'archived';
      await saveBrand({
        id: draft.id,
        name: draft.name.trim(),
        status: draft.status || 'active',
        config: cleanedConfig,
      });
      setNotice(`Saved brand "${draft.name.trim()}".`);
      setDraft(null);
      await load();
      onSaved?.();
    } catch (e: any) {
      setError(e.message || 'Could not save brand');
    } finally {
      setSaving(false);
    }
  };

  const quickStatus = async (brand: Brand, status: 'active' | 'inactive' | 'archived') => {
    setError('');
    setNotice('');
    try {
      await saveBrand({
        ...brand,
        status,
        config: { ...brand.config, active: status === 'active' },
      });
      setNotice(`Brand "${brand.name}" set to ${status}.`);
      await load();
      onSaved?.();
    } catch (e: any) {
      setError(e.message || 'Status update failed');
    }
  };

  const confirmDeleteBrand = async () => {
    if (!confirmDelete) return;
    setError('');
    setNotice('');
    try {
      await deleteBrandFromServer(confirmDelete.id);
      setNotice(`Deleted brand "${confirmDelete.name}".`);
      setConfirmDelete(null);
      await load();
      onSaved?.();
    } catch (e: any) {
      setError(e.message || 'Could not delete brand');
      setConfirmDelete(null);
    }
  };

  const loadAccounts = async () => {
    setError('');
    try {
      const r = await fetch(getApiEndpoint('/api/finance/accounting'), {
        headers: { Authorization: 'Bearer ' + localStorage.getItem('am_auth_token') },
      });
      const data = await r.json();
      if (!r.ok) throw new Error(data?.error || 'Could not load brand accounts');
      setAccounts(Array.isArray(data) ? data : []);
    } catch (e: any) {
      setError(e.message);
    }
  };

  const handleImageUpload = async (field: 'logo' | 'upiQrImage' | 'authorizedSignature', file?: File, maxDim = 400) => {
    if (!file) return;
    try {
      const dataUrl = await resizeImage(file, maxDim);
      setCfg(field, dataUrl);
    } catch (e: any) {
      setError(e.message);
    }
  };

  const visibleBrands = brands.filter((b) => {
    const status = b.status || (b.config?.active === false ? 'inactive' : 'active');
    return filterStatus === 'all' || status === filterStatus;
  });

  if (compact) {
    return (
      <div className="bg-white border border-slate-200 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-black uppercase tracking-wider text-slate-500 mr-1">Brands ({brands.length}):</span>
          {brands.map((b) => {
            const st = b.status || (b.config?.active === false ? 'inactive' : 'active');
            return (
              <span
                key={b.id}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-bold border ${
                  st === 'active'
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                    : st === 'archived'
                    ? 'bg-slate-100 border-slate-200 text-slate-500'
                    : 'bg-amber-50 border-amber-200 text-amber-800'
                }`}
              >
                {b.config?.logo && <img src={b.config.logo} alt="" className="w-4 h-4 rounded object-contain bg-white" />}
                <span>{b.name}</span>
                <span className="text-[10px] opacity-70">{b.config?.prefix}</span>
              </span>
            );
          })}
        </div>
        <button
          onClick={() => setDraft(emptyBrand())}
          className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold transition"
        >
          + Quick Brand
        </button>
        {draft && (
          <div className="w-full pt-3 border-t border-slate-100">
            <form onSubmit={handleSave} className="grid grid-cols-1 sm:grid-cols-4 gap-2">
              <input
                className="border border-slate-200 rounded-xl px-3 py-2 text-sm"
                placeholder="Brand name"
                value={draft.name}
                onChange={(e) => setDraft({ ...draft, name: e.target.value })}
              />
              <input
                className="border border-slate-200 rounded-xl px-3 py-2 text-sm uppercase"
                placeholder="Prefix (e.g. AMS)"
                value={draft.config.prefix || ''}
                onChange={(e) => setCfg('prefix', e.target.value.toUpperCase())}
              />
              <input
                className="border border-slate-200 rounded-xl px-3 py-2 text-sm"
                placeholder="Legal entity (optional)"
                value={draft.config.legalEntity || ''}
                onChange={(e) => setCfg('legalEntity', e.target.value)}
              />
              <div className="flex gap-2">
                <button type="submit" disabled={saving} className="flex-1 bg-indigo-600 text-white rounded-xl text-xs font-bold px-3 py-2">
                  {saving ? 'Saving...' : 'Save'}
                </button>
                <button type="button" onClick={() => setDraft(null)} className="px-3 py-2 bg-slate-100 text-slate-600 rounded-xl text-xs font-bold">
                  Cancel
                </button>
              </div>
            </form>
            {error && <p className="text-xs text-rose-600 font-semibold mt-2">{error}</p>}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="bg-white rounded-3xl border border-slate-200 p-6 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-black text-slate-800 tracking-tight">Brand Management</h2>
          <p className="text-sm text-slate-500 mt-1">
            Configure unlimited brands, independent invoice sequences, logos, legal entities, tax numbers, and bank/UPI payment profiles. Super Admin access only.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            onClick={loadAccounts}
            className="px-4 py-2.5 rounded-2xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 text-xs font-bold transition"
          >
            Brand Accounts Snapshot
          </button>
          <button
            onClick={() => {
              setError('');
              setNotice('');
              setDraft(emptyBrand());
            }}
            className="px-5 py-2.5 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold shadow-md transition"
          >
            + Create Brand
          </button>
        </div>
      </div>

      {error && (
        <div role="alert" className="bg-rose-50 border border-rose-200 text-rose-700 px-4 py-3 rounded-2xl text-sm font-semibold">
          {error}
        </div>
      )}
      {notice && (
        <div role="status" className="bg-emerald-50 border border-emerald-200 text-emerald-700 px-4 py-3 rounded-2xl text-sm font-semibold">
          {notice}
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        {(['all', 'active', 'inactive', 'archived'] as const).map((st) => (
          <button
            key={st}
            onClick={() => setFilterStatus(st)}
            className={`px-3.5 py-1.5 rounded-xl text-xs font-bold capitalize border transition ${
              filterStatus === st
                ? 'bg-indigo-600 text-white border-indigo-600'
                : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
            }`}
          >
            {st}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
        {visibleBrands.map((b) => {
          const st = (b.status || (b.config?.active === false ? 'inactive' : 'active')) as 'active' | 'inactive' | 'archived';
          const fy = getCurrentFY(Number(b.config?.financialYearStartMonth || 4));
          return (
            <div key={b.id} className="bg-white border border-slate-200 rounded-3xl p-5 shadow-sm flex flex-col gap-4">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  {b.config?.logo ? (
                    <img src={b.config.logo} alt={b.name} className="w-12 h-12 rounded-2xl object-contain border border-slate-100 bg-slate-50 p-1 shrink-0" />
                  ) : (
                    <div className="w-12 h-12 rounded-2xl bg-indigo-50 text-indigo-700 font-black flex items-center justify-center shrink-0">
                      {(b.config?.prefix || b.name.slice(0, 2)).slice(0, 3).toUpperCase()}
                    </div>
                  )}
                  <div className="min-w-0">
                    <h3 className="font-black text-slate-800 truncate">{b.name}</h3>
                    <p className="text-xs text-slate-500 truncate">{b.config?.tagline || b.config?.legalEntity || 'No tagline set'}</p>
                  </div>
                </div>
                <span
                  className={`px-2.5 py-1 rounded-lg text-[10px] font-black uppercase tracking-wider ${
                    st === 'active'
                      ? 'bg-emerald-100 text-emerald-700'
                      : st === 'archived'
                      ? 'bg-slate-200 text-slate-600'
                      : 'bg-amber-100 text-amber-700'
                  }`}
                >
                  {st}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2 text-xs bg-slate-50 rounded-2xl p-3 border border-slate-100">
                <div>
                  <span className="text-slate-400 block text-[10px] font-bold uppercase">Invoice Format</span>
                  <span className="font-mono font-bold text-slate-700">
                    {b.config?.prefix || '---'}/{fy}/00001
                  </span>
                </div>
                <div>
                  <span className="text-slate-400 block text-[10px] font-bold uppercase">GSTIN</span>
                  <span className="font-bold text-slate-700">{b.config?.gst || 'Unregistered / Common'}</span>
                </div>
                <div>
                  <span className="text-slate-400 block text-[10px] font-bold uppercase">Legal Entity</span>
                  <span className="font-semibold text-slate-700 truncate block">{b.config?.legalEntity || 'Default Business'}</span>
                </div>
                <div>
                  <span className="text-slate-400 block text-[10px] font-bold uppercase">UPI / Currency</span>
                  <span className="font-semibold text-slate-700 truncate block">
                    {b.config?.upiId || 'Default'} ({b.config?.currencySymbol || '₹'})
                  </span>
                </div>
              </div>

              <div className="flex flex-wrap gap-2 mt-auto">
                <button
                  onClick={() => {
                    setError('');
                    setNotice('');
                    setDraft({
                      ...b,
                      status: st,
                      config: {
                        ...emptyBrand().config,
                        ...(b.config || {}),
                        bankDetails: { ...(b.config?.bankDetails || {}) },
                      },
                    });
                  }}
                  className="px-3 py-1.5 rounded-xl bg-indigo-50 text-indigo-700 hover:bg-indigo-100 text-xs font-bold transition"
                >
                  Edit
                </button>
                {st !== 'active' && (
                  <button
                    onClick={() => quickStatus(b, 'active')}
                    className="px-3 py-1.5 rounded-xl bg-emerald-50 text-emerald-700 hover:bg-emerald-100 text-xs font-bold transition"
                  >
                    Activate
                  </button>
                )}
                {st === 'active' && (
                  <button
                    onClick={() => quickStatus(b, 'inactive')}
                    className="px-3 py-1.5 rounded-xl bg-amber-50 text-amber-700 hover:bg-amber-100 text-xs font-bold transition"
                  >
                    Deactivate
                  </button>
                )}
                {st !== 'archived' && (
                  <button
                    onClick={() => quickStatus(b, 'archived')}
                    className="px-3 py-1.5 rounded-xl bg-slate-100 text-slate-600 hover:bg-slate-200 text-xs font-bold transition"
                  >
                    Archive
                  </button>
                )}
                {b.id !== 'amfp' && (
                  <button
                    onClick={() => setConfirmDelete(b)}
                    className="px-3 py-1.5 rounded-xl bg-rose-50 text-rose-600 hover:bg-rose-100 text-xs font-bold transition ml-auto"
                  >
                    Delete
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {accounts.length > 0 && (
        <div className="bg-white rounded-3xl border border-slate-200 p-6 shadow-sm overflow-x-auto">
          <h3 className="font-black text-slate-800 mb-3">Brand Financial Overview</h3>
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs uppercase text-slate-400 border-b border-slate-100">
                <th className="py-2 pr-3">Brand</th>
                <th className="py-2 px-3 text-right">Net Sales</th>
                <th className="py-2 px-3 text-right">Net Receipts</th>
                <th className="py-2 px-3 text-right">Receivable</th>
                <th className="py-2 px-3 text-right">Direct Exp.</th>
                <th className="py-2 px-3 text-right">Shared Exp.</th>
                <th className="py-2 px-3 text-right">Purchases</th>
              </tr>
            </thead>
            <tbody>
              {accounts.map((a) => (
                <tr key={a.id} className="border-b border-slate-50">
                  <td className="py-2.5 pr-3 font-bold text-slate-800">{a.name}</td>
                  <td className="py-2.5 px-3 text-right">₹{Number(a.net_sales || 0).toFixed(2)}</td>
                  <td className="py-2.5 px-3 text-right">₹{Number(a.net_receipts || 0).toFixed(2)}</td>
                  <td className="py-2.5 px-3 text-right text-amber-700 font-semibold">₹{Number(a.receivable || 0).toFixed(2)}</td>
                  <td className="py-2.5 px-3 text-right">₹{Number(a.direct_expenses || 0).toFixed(2)}</td>
                  <td className="py-2.5 px-3 text-right">₹{Number(a.shared_expenses || 0).toFixed(2)}</td>
                  <td className="py-2.5 px-3 text-right">₹{Number(a.purchases || 0).toFixed(2)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Brand Editor Modal */}
      {draft && (
        <div className="fixed inset-0 z-[120] flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-4">
          <div className="bg-white rounded-3xl shadow-2xl w-full max-w-4xl max-h-[90vh] overflow-y-auto p-6">
            <div className="flex items-center justify-between mb-5">
              <h3 className="text-xl font-black text-slate-800">
                {brands.some((b) => b.id === draft.id) ? `Edit Brand: ${draft.name}` : 'Create New Brand'}
              </h3>
              <button onClick={() => setDraft(null)} className="px-3 py-1.5 rounded-xl bg-slate-100 text-slate-600 text-xs font-bold">
                Close
              </button>
            </div>

            <form onSubmit={handleSave} className="space-y-5">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <label className="block">
                  <span className="text-xs font-bold text-slate-500 uppercase">Brand Name *</span>
                  <input
                    className="mt-1 w-full border border-slate-200 rounded-xl px-3 py-2 text-sm"
                    value={draft.name}
                    onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                    required
                  />
                </label>
                <label className="block">
                  <span className="text-xs font-bold text-slate-500 uppercase">Invoice Prefix (1–8 chars) *</span>
                  <input
                    className="mt-1 w-full border border-slate-200 rounded-xl px-3 py-2 text-sm font-mono uppercase"
                    value={draft.config.prefix || ''}
                    onChange={(e) => setCfg('prefix', e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8))}
                    placeholder="e.g. AMS"
                    required
                  />
                  <span className="text-[11px] text-slate-400">
                    Preview: {draft.config.prefix || 'PFX'}/{getCurrentFY(Number(draft.config.financialYearStartMonth || 4))}/{String(draft.config.startingSequence || 1).padStart(5, '0')}
                  </span>
                </label>
                <label className="block">
                  <span className="text-xs font-bold text-slate-500 uppercase">Status</span>
                  <select
                    className="mt-1 w-full border border-slate-200 rounded-xl px-3 py-2 text-sm"
                    value={draft.status || 'active'}
                    onChange={(e) => setDraft({ ...draft, status: e.target.value as any })}
                  >
                    <option value="active">Active</option>
                    <option value="inactive">Inactive</option>
                    <option value="archived">Archived</option>
                  </select>
                </label>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <label className="block">
                  <span className="text-xs font-bold text-slate-500 uppercase">Tagline</span>
                  <input
                    className="mt-1 w-full border border-slate-200 rounded-xl px-3 py-2 text-sm"
                    value={draft.config.tagline || ''}
                    onChange={(e) => setCfg('tagline', e.target.value)}
                  />
                </label>
                <label className="block">
                  <span className="text-xs font-bold text-slate-500 uppercase">Legal Business Name / Entity</span>
                  <input
                    className="mt-1 w-full border border-slate-200 rounded-xl px-3 py-2 text-sm"
                    placeholder="Leave blank if using common parent entity"
                    value={draft.config.legalEntity || ''}
                    onChange={(e) => setCfg('legalEntity', e.target.value)}
                  />
                </label>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <label className="block">
                  <span className="text-xs font-bold text-slate-500 uppercase">Phone</span>
                  <input className="mt-1 w-full border border-slate-200 rounded-xl px-3 py-2 text-sm" value={draft.config.phone || ''} onChange={(e) => setCfg('phone', e.target.value)} />
                </label>
                <label className="block">
                  <span className="text-xs font-bold text-slate-500 uppercase">Email</span>
                  <input type="email" className="mt-1 w-full border border-slate-200 rounded-xl px-3 py-2 text-sm" value={draft.config.email || ''} onChange={(e) => setCfg('email', e.target.value)} />
                </label>
                <label className="block">
                  <span className="text-xs font-bold text-slate-500 uppercase">GSTIN (Optional)</span>
                  <input className="mt-1 w-full border border-slate-200 rounded-xl px-3 py-2 text-sm uppercase" value={draft.config.gst || ''} onChange={(e) => setCfg('gst', e.target.value.toUpperCase())} />
                </label>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <label className="block">
                  <span className="text-xs font-bold text-slate-500 uppercase">FSSAI Registration (Optional)</span>
                  <input className="mt-1 w-full border border-slate-200 rounded-xl px-3 py-2 text-sm" value={draft.config.fssai || ''} onChange={(e) => setCfg('fssai', e.target.value)} />
                </label>
                <label className="block">
                  <span className="text-xs font-bold text-slate-500 uppercase">Other Registrations (Udyam/PAN/Trade)</span>
                  <input className="mt-1 w-full border border-slate-200 rounded-xl px-3 py-2 text-sm" value={draft.config.otherRegistrations || ''} onChange={(e) => setCfg('otherRegistrations', e.target.value)} />
                </label>
              </div>

              <label className="block">
                <span className="text-xs font-bold text-slate-500 uppercase">Business Address</span>
                <textarea rows={2} className="mt-1 w-full border border-slate-200 rounded-xl px-3 py-2 text-sm" value={draft.config.address || ''} onChange={(e) => setCfg('address', e.target.value)} />
              </label>

              <div className="bg-slate-50 rounded-2xl p-4 border border-slate-100 space-y-3">
                <h4 className="text-xs font-black uppercase text-slate-600">Bank Account & UPI Payment Details</h4>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  <input className="border border-slate-200 bg-white rounded-xl px-3 py-2 text-sm" placeholder="Bank Name" value={draft.config.bankDetails?.bankName || ''} onChange={(e) => setBank('bankName', e.target.value)} />
                  <input className="border border-slate-200 bg-white rounded-xl px-3 py-2 text-sm" placeholder="Account Holder" value={draft.config.bankDetails?.accountHolder || ''} onChange={(e) => setBank('accountHolder', e.target.value)} />
                  <input className="border border-slate-200 bg-white rounded-xl px-3 py-2 text-sm" placeholder="Account Number" value={draft.config.bankDetails?.accountNumber || draft.config.bankAccount || ''} onChange={(e) => setBank('accountNumber', e.target.value)} />
                  <input className="border border-slate-200 bg-white rounded-xl px-3 py-2 text-sm uppercase" placeholder="IFSC Code" value={draft.config.bankDetails?.ifsc || ''} onChange={(e) => setBank('ifsc', e.target.value.toUpperCase())} />
                  <input className="border border-slate-200 bg-white rounded-xl px-3 py-2 text-sm" placeholder="Branch" value={draft.config.bankDetails?.branch || ''} onChange={(e) => setBank('branch', e.target.value)} />
                  <input className="border border-slate-200 bg-white rounded-xl px-3 py-2 text-sm" placeholder="UPI ID (e.g. brand@upi)" value={draft.config.upiId || ''} onChange={(e) => setCfg('upiId', e.target.value)} />
                </div>
              </div>

              <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
                <label className="block">
                  <span className="text-xs font-bold text-slate-500 uppercase">Invoice Template</span>
                  <select className="mt-1 w-full border border-slate-200 rounded-xl px-3 py-2 text-sm" value={draft.config.invoiceTemplate || 'standard'} onChange={(e) => setCfg('invoiceTemplate', e.target.value)}>
                    <option value="standard">Standard</option>
                    <option value="thermal">Thermal</option>
                    <option value="gst_detailed">GST Detailed</option>
                    <option value="compact">Compact</option>
                    <option value="modern">Modern</option>
                  </select>
                </label>
                <label className="block">
                  <span className="text-xs font-bold text-slate-500 uppercase">FY Start Month</span>
                  <select className="mt-1 w-full border border-slate-200 rounded-xl px-3 py-2 text-sm" value={draft.config.financialYearStartMonth || 4} onChange={(e) => setCfg('financialYearStartMonth', Number(e.target.value))}>
                    <option value={4}>April (India FY)</option>
                    <option value={1}>January (Calendar)</option>
                  </select>
                </label>
                <label className="block">
                  <span className="text-xs font-bold text-slate-500 uppercase">Default Tax %</span>
                  <input type="number" min="0" max="100" step="0.5" className="mt-1 w-full border border-slate-200 rounded-xl px-3 py-2 text-sm" value={draft.config.defaultTaxRate ?? 0} onChange={(e) => setCfg('defaultTaxRate', Number(e.target.value))} />
                </label>
                <label className="block">
                  <span className="text-xs font-bold text-slate-500 uppercase">Currency</span>
                  <input className="mt-1 w-full border border-slate-200 rounded-xl px-3 py-2 text-sm uppercase" value={draft.config.currency || 'INR'} onChange={(e) => setCfg('currency', e.target.value.toUpperCase())} />
                </label>
                <label className="block">
                  <span className="text-xs font-bold text-slate-500 uppercase">Start Sequence</span>
                  <input type="number" min="1" className="mt-1 w-full border border-slate-200 rounded-xl px-3 py-2 text-sm" value={draft.config.startingSequence || 1} onChange={(e) => setCfg('startingSequence', Number(e.target.value))} />
                </label>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <label className="block">
                  <span className="text-xs font-bold text-slate-500 uppercase">Invoice Footer</span>
                  <textarea rows={2} className="mt-1 w-full border border-slate-200 rounded-xl px-3 py-2 text-sm" value={draft.config.invoiceFooter || ''} onChange={(e) => setCfg('invoiceFooter', e.target.value)} />
                </label>
                <label className="block">
                  <span className="text-xs font-bold text-slate-500 uppercase">Terms & Conditions</span>
                  <textarea rows={2} className="mt-1 w-full border border-slate-200 rounded-xl px-3 py-2 text-sm" value={draft.config.invoiceTerms || ''} onChange={(e) => setCfg('invoiceTerms', e.target.value)} />
                </label>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="border border-dashed border-slate-300 rounded-2xl p-3 space-y-2">
                  <span className="text-xs font-bold text-slate-600 block">Brand Logo (PNG/JPEG/WebP)</span>
                  <input type="file" accept="image/png,image/jpeg,image/webp" className="text-xs w-full" onChange={(e) => handleImageUpload('logo', e.target.files?.[0], 400)} />
                  {draft.config.logo && (
                    <div className="flex items-center gap-2">
                      <img src={draft.config.logo} alt="Brand logo" className="h-12 rounded border bg-white p-0.5" />
                      <button type="button" onClick={() => setCfg('logo', '')} className="text-xs text-rose-600 font-bold">Remove</button>
                    </div>
                  )}
                </div>
                <div className="border border-dashed border-slate-300 rounded-2xl p-3 space-y-2">
                  <span className="text-xs font-bold text-slate-600 block">UPI Payment QR Image</span>
                  <input type="file" accept="image/png,image/jpeg,image/webp" className="text-xs w-full" onChange={(e) => handleImageUpload('upiQrImage', e.target.files?.[0], 400)} />
                  {draft.config.upiQrImage && (
                    <div className="flex items-center gap-2">
                      <img src={draft.config.upiQrImage} alt="UPI QR" className="h-12 rounded border bg-white p-0.5" />
                      <button type="button" onClick={() => setCfg('upiQrImage', '')} className="text-xs text-rose-600 font-bold">Remove</button>
                    </div>
                  )}
                </div>
                <div className="border border-dashed border-slate-300 rounded-2xl p-3 space-y-2">
                  <span className="text-xs font-bold text-slate-600 block">Authorized Signature</span>
                  <input type="file" accept="image/png,image/jpeg,image/webp" className="text-xs w-full" onChange={(e) => handleImageUpload('authorizedSignature', e.target.files?.[0], 320)} />
                  {draft.config.authorizedSignature && (
                    <div className="flex items-center gap-2">
                      <img src={draft.config.authorizedSignature} alt="Signature" className="h-12 rounded border bg-white p-0.5" />
                      <button type="button" onClick={() => setCfg('authorizedSignature', '')} className="text-xs text-rose-600 font-bold">Remove</button>
                    </div>
                  )}
                </div>
              </div>

              {error && <p className="text-sm text-rose-600 font-semibold">{error}</p>}

              <div className="flex justify-end gap-3 pt-3 border-t border-slate-100">
                <button type="button" onClick={() => setDraft(null)} className="px-5 py-2.5 rounded-2xl bg-slate-100 text-slate-700 text-xs font-bold">
                  Cancel
                </button>
                <button type="submit" disabled={saving} className="px-6 py-2.5 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold shadow-md disabled:opacity-60">
                  {saving ? 'Saving...' : 'Save Brand Configuration'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Brand Confirmation Modal */}
      {confirmDelete && (
        <div className="fixed inset-0 z-[130] flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-4">
          <div className="bg-white rounded-3xl p-6 max-w-md w-full shadow-2xl space-y-4">
            <h4 className="text-lg font-black text-slate-800">Delete Brand?</h4>
            <p className="text-sm text-slate-600">
              Only brands without products or invoices can be deleted. Otherwise, deactivate or archive <strong>{confirmDelete.name}</strong> instead.
            </p>
            <div className="flex justify-end gap-2">
              <button onClick={() => setConfirmDelete(null)} className="px-4 py-2 rounded-xl bg-slate-100 text-slate-700 text-xs font-bold">
                Cancel
              </button>
              <button onClick={confirmDeleteBrand} className="px-4 py-2 rounded-xl bg-rose-600 text-white text-xs font-bold">
                Delete Brand
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
