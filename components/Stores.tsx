import React, { useMemo, useState } from 'react';
import { AppData, Store, StoreStatus } from '../types';
import { useBrands } from '../src/context/BrandContext';
import { IconAdd, IconClose, IconEdit, IconSearch, IconTrash } from './Icons';

interface StoresProps {
  data: AppData;
  updateData: (updater: (prev: AppData) => AppData) => void;
}

const PRESET_STORE_TYPES = [
  'Departmental Store',
  'Electronics Store',
  'Supermarket',
  'Grocery / Kirana Store',
  'Spices & Food Outlet',
  'Hardware Store',
  'Pharmacy / Medical Store',
  'Apparel & Fashion Store',
  'Wholesale Depot',
  'Mobile & Accessories',
  'Home Appliances Store',
  'Stationery & Books',
  'Bakery & Confectionery',
  'Kiosk / Express Outlet',
];

const STATUS_BADGES: Record<StoreStatus, string> = {
  active: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  inactive: 'bg-amber-50 text-amber-800 border-amber-200',
  archived: 'bg-slate-100 text-slate-600 border-slate-200',
};

const TYPE_ACCENTS: Record<string, string> = {
  'Departmental Store': 'bg-indigo-50 text-indigo-700 border-indigo-200',
  'Electronics Store': 'bg-sky-50 text-sky-700 border-sky-200',
  Supermarket: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  'Grocery / Kirana Store': 'bg-lime-50 text-lime-700 border-lime-200',
  'Spices & Food Outlet': 'bg-amber-50 text-amber-700 border-amber-200',
  'Hardware Store': 'bg-orange-50 text-orange-700 border-orange-200',
  'Pharmacy / Medical Store': 'bg-rose-50 text-rose-700 border-rose-200',
  'Apparel & Fashion Store': 'bg-fuchsia-50 text-fuchsia-700 border-fuchsia-200',
  'Wholesale Depot': 'bg-purple-50 text-purple-700 border-purple-200',
};

interface StoreFormState {
  id: string | null;
  code: string;
  name: string;
  type: string;
  customType: string;
  brandId: string;
  status: StoreStatus;
  manager: string;
  phone: string;
  email: string;
  address: string;
  city: string;
  pincode: string;
  gstin: string;
  licenseNumber: string;
  openingHours: string;
  notes: string;
}

const Stores: React.FC<StoresProps> = ({ data, updateData }) => {
  const { brands, selectedBrandId, getBrand } = useBrands();
  const stores = data.stores || [];

  const canManage =
    data.currentUser?.role === 'super_admin' ||
    data.currentUser?.role === 'admin' ||
    data.currentUser?.role === 'manager';

  const [searchTerm, setSearchTerm] = useState('');
  const [typeFilter, setTypeFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | StoreStatus>('all');
  const [brandFilter, setBrandFilter] = useState<'global' | 'all' | string>('global');
  const [layoutMode, setLayoutMode] = useState<'grid' | 'table'>('grid');

  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [formModal, setFormModal] = useState<StoreFormState | null>(null);
  const [viewStore, setViewStore] = useState<Store | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<Store | null>(null);

  const showNotice = (type: 'ok' | 'err', text: string) => {
    setNotice({ type, text });
    setTimeout(() => setNotice(null), 4000);
  };

  const nextStoreCode = () => {
    const nums = stores
      .map((s) => {
        const m = /^STR-(\d+)$/i.exec(s.code || '');
        return m ? parseInt(m[1], 10) : 0;
      })
      .filter((n) => n > 0);
    const next = (nums.length ? Math.max(...nums) : 0) + 1;
    return `STR-${String(next).padStart(3, '0')}`;
  };

  const allStoreTypes = useMemo(() => {
    const unique = new Set<string>([...PRESET_STORE_TYPES]);
    stores.forEach((s) => {
      if (s.type?.trim()) unique.add(s.type.trim());
    });
    return Array.from(unique).sort((a, b) => a.localeCompare(b));
  }, [stores]);

  const usedStoreTypes = useMemo(() => {
    const unique = new Set<string>();
    stores.forEach((s) => {
      if (s.type?.trim()) unique.add(s.type.trim());
    });
    return Array.from(unique).sort((a, b) => a.localeCompare(b));
  }, [stores]);

  const filteredStores = useMemo(() => {
    const activeBrand = brandFilter === 'global' ? selectedBrandId : brandFilter;
    return stores
      .filter((s) => {
        if (activeBrand !== 'all' && s.brandId && s.brandId !== activeBrand) return false;
        if (activeBrand !== 'all' && !s.brandId && brandFilter !== 'global') return false;
        if (typeFilter !== 'all' && s.type !== typeFilter) return false;
        if (statusFilter !== 'all' && s.status !== statusFilter) return false;
        if (searchTerm.trim()) {
          const q = searchTerm.toLowerCase().trim();
          return (
            s.name.toLowerCase().includes(q) ||
            s.code.toLowerCase().includes(q) ||
            s.type.toLowerCase().includes(q) ||
            (s.city || '').toLowerCase().includes(q) ||
            (s.manager || '').toLowerCase().includes(q) ||
            (s.phone || '').includes(q)
          );
        }
        return true;
      })
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [stores, brandFilter, selectedBrandId, typeFilter, statusFilter, searchTerm]);

  const kpis = useMemo(() => {
    const active = stores.filter((s) => s.status === 'active').length;
    const inactive = stores.filter((s) => s.status !== 'active').length;
    return {
      total: stores.length,
      active,
      inactive,
      types: usedStoreTypes.length,
    };
  }, [stores, usedStoreTypes]);

  const openCreate = (presetType?: string) => {
    setFormError(null);
    setFormModal({
      id: null,
      code: nextStoreCode(),
      name: '',
      type: presetType || 'Departmental Store',
      customType: '',
      brandId: selectedBrandId !== 'all' ? selectedBrandId : '',
      status: 'active',
      manager: '',
      phone: '',
      email: '',
      address: '',
      city: '',
      pincode: '',
      gstin: '',
      licenseNumber: '',
      openingHours: '09:00 AM - 09:00 PM',
      notes: '',
    });
  };

  const openEdit = (store: Store) => {
    setFormError(null);
    const isPreset = PRESET_STORE_TYPES.includes(store.type);
    setFormModal({
      id: store.id,
      code: store.code,
      name: store.name,
      type: isPreset ? store.type : '__custom__',
      customType: isPreset ? '' : store.type,
      brandId: store.brandId || '',
      status: store.status,
      manager: store.manager || '',
      phone: store.phone || '',
      email: store.email || '',
      address: store.address || '',
      city: store.city || '',
      pincode: store.pincode || '',
      gstin: store.gstin || '',
      licenseNumber: store.licenseNumber || '',
      openingHours: store.openingHours || '',
      notes: store.notes || '',
    });
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!formModal) return;

    const cleanName = formModal.name.trim();
    const cleanCode = formModal.code.trim().toUpperCase();
    const resolvedType = (
      formModal.type === '__custom__' ? formModal.customType : formModal.type
    ).trim();

    if (!cleanName) {
      setFormError('Store name is required.');
      return;
    }
    if (!cleanCode) {
      setFormError('Store code is required.');
      return;
    }
    if (!resolvedType) {
      setFormError('Select a store type or enter a custom type.');
      return;
    }
    const duplicateCode = stores.some(
      (s) => s.id !== formModal.id && s.code.trim().toUpperCase() === cleanCode
    );
    if (duplicateCode) {
      setFormError(`Store code "${cleanCode}" is already in use.`);
      return;
    }
    setFormError(null);

    const existing = formModal.id ? stores.find((s) => s.id === formModal.id) : undefined;
    const record: Store = {
      id: existing?.id || crypto.randomUUID(),
      code: cleanCode,
      name: cleanName,
      type: resolvedType,
      brandId: formModal.brandId || undefined,
      status: formModal.status,
      manager: formModal.manager.trim() || undefined,
      phone: formModal.phone.trim() || undefined,
      email: formModal.email.trim() || undefined,
      address: formModal.address.trim() || undefined,
      city: formModal.city.trim() || undefined,
      pincode: formModal.pincode.trim() || undefined,
      gstin: formModal.gstin.trim().toUpperCase() || undefined,
      licenseNumber: formModal.licenseNumber.trim() || undefined,
      openingHours: formModal.openingHours.trim() || undefined,
      notes: formModal.notes.trim() || undefined,
      createdAt: existing?.createdAt || new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    updateData((prev) => {
      const current = prev.stores || [];
      const next = existing
        ? current.map((s) => (s.id === existing.id ? record : s))
        : [record, ...current];
      return { ...prev, stores: next };
    });

    if (viewStore?.id === record.id) setViewStore(record);
    setFormModal(null);
    showNotice('ok', existing ? `Updated store "${record.name}".` : `Added store "${record.name}".`);
  };

  const handleStatusChange = (store: Store, status: StoreStatus) => {
    const updated: Store = { ...store, status, updatedAt: new Date().toISOString() };
    updateData((prev) => ({
      ...prev,
      stores: (prev.stores || []).map((s) => (s.id === store.id ? updated : s)),
    }));
    if (viewStore?.id === store.id) setViewStore(updated);
    showNotice('ok', `${store.name} marked as ${status}.`);
  };

  const handleDelete = (store: Store) => {
    updateData((prev) => ({
      ...prev,
      stores: (prev.stores || []).filter((s) => s.id !== store.id),
    }));
    setConfirmDelete(null);
    if (viewStore?.id === store.id) setViewStore(null);
    showNotice('ok', `Deleted store "${store.name}".`);
  };

  const typeBadgeClass = (type: string) =>
    TYPE_ACCENTS[type] || 'bg-slate-100 text-slate-700 border-slate-200';

  return (
    <div className="space-y-5 animate-in fade-in duration-300">
      {notice && (
        <div
          className={`p-3 rounded-2xl text-xs font-bold flex items-center justify-between ${
            notice.type === 'ok'
              ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
              : 'bg-rose-50 text-rose-800 border border-rose-200'
          }`}
        >
          <span>{notice.text}</span>
          <button onClick={() => setNotice(null)} className="font-black ml-2">
            ✕
          </button>
        </div>
      )}

      {/* Header */}
      <div className="bg-white p-5 rounded-3xl border border-slate-200 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-black text-slate-900 tracking-tight">Stores</h2>
          <p className="text-xs text-slate-500">
            Manage different store formats such as departmental stores, electronics stores, supermarkets, and custom outlets.
          </p>
        </div>
        {canManage && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => openCreate('Departmental Store')}
              className="px-3 py-2 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 text-xs font-black uppercase tracking-wider"
            >
              + Departmental
            </button>
            <button
              onClick={() => openCreate('Electronics Store')}
              className="px-3 py-2 rounded-xl bg-sky-50 hover:bg-sky-100 text-sky-700 border border-sky-200 text-xs font-black uppercase tracking-wider"
            >
              + Electronics
            </button>
            <button
              onClick={() => openCreate()}
              className="px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-black uppercase tracking-wider shadow-sm flex items-center gap-1.5"
            >
              <IconAdd className="w-4 h-4" />
              <span>Add Store</span>
            </button>
          </div>
        )}
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white p-4 rounded-2xl border border-slate-200">
          <p className="text-[10px] font-black uppercase text-slate-400">Total Stores</p>
          <p className="text-2xl font-black text-slate-900 mt-1">{kpis.total}</p>
        </div>
        <div className="bg-white p-4 rounded-2xl border border-slate-200">
          <p className="text-[10px] font-black uppercase text-emerald-600">Active Stores</p>
          <p className="text-2xl font-black text-emerald-700 mt-1">{kpis.active}</p>
        </div>
        <div className="bg-white p-4 rounded-2xl border border-slate-200">
          <p className="text-[10px] font-black uppercase text-indigo-500">Store Types</p>
          <p className="text-2xl font-black text-indigo-700 mt-1">{kpis.types}</p>
        </div>
        <div className="bg-white p-4 rounded-2xl border border-slate-200">
          <p className="text-[10px] font-black uppercase text-amber-600">Inactive / Archived</p>
          <p className="text-2xl font-black text-amber-700 mt-1">{kpis.inactive}</p>
        </div>
      </div>

      {/* Filters & Layout Switcher */}
      <div className="bg-white p-4 rounded-3xl border border-slate-200 shadow-xs flex flex-col lg:flex-row gap-3">
        <div className="relative flex-1">
          <IconSearch className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Search by store name, code, type, city, manager, or phone..."
            className="w-full pl-10 pr-4 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium outline-none focus:ring-2 focus:ring-indigo-500"
          />
        </div>
        <select
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value)}
          className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold"
        >
          <option value="all">All Store Types</option>
          {allStoreTypes.map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </select>
        <select
          value={brandFilter}
          onChange={(e) => setBrandFilter(e.target.value)}
          className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold"
        >
          <option value="global">
            Global Brand ({selectedBrandId === 'all' ? 'All' : getBrand(selectedBrandId)?.name})
          </option>
          <option value="all">All Brands</option>
          {brands.map((b) => (
            <option key={b.id} value={b.id}>
              {b.name}
            </option>
          ))}
        </select>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as any)}
          className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold"
        >
          <option value="all">All Statuses</option>
          <option value="active">Active</option>
          <option value="inactive">Inactive</option>
          <option value="archived">Archived</option>
        </select>
        <div className="flex bg-slate-100 p-1 rounded-xl border border-slate-200 shrink-0">
          <button
            onClick={() => setLayoutMode('grid')}
            className={`px-3 py-1 rounded-lg text-[10px] font-black uppercase ${
              layoutMode === 'grid' ? 'bg-white text-indigo-600 shadow-xs' : 'text-slate-500'
            }`}
          >
            Cards
          </button>
          <button
            onClick={() => setLayoutMode('table')}
            className={`px-3 py-1 rounded-lg text-[10px] font-black uppercase ${
              layoutMode === 'table' ? 'bg-white text-indigo-600 shadow-xs' : 'text-slate-500'
            }`}
          >
            Table
          </button>
        </div>
      </div>

      {/* Store List / Grid */}
      {filteredStores.length === 0 ? (
        <div className="bg-white rounded-3xl border border-slate-200 p-12 text-center space-y-3">
          <p className="text-sm font-black text-slate-700">No stores added yet</p>
          <p className="text-xs text-slate-400">
            Add your departmental stores, electronics stores, or any custom store type to organize locations and contacts.
          </p>
          {canManage && (
            <div className="flex flex-wrap justify-center gap-2 pt-2">
              <button
                onClick={() => openCreate('Departmental Store')}
                className="px-4 py-2 rounded-xl bg-indigo-600 text-white text-xs font-black uppercase"
              >
                Add Departmental Store
              </button>
              <button
                onClick={() => openCreate('Electronics Store')}
                className="px-4 py-2 rounded-xl bg-sky-600 text-white text-xs font-black uppercase"
              >
                Add Electronics Store
              </button>
            </div>
          )}
        </div>
      ) : layoutMode === 'grid' ? (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {filteredStores.map((store) => {
            const linkedBrand = store.brandId ? getBrand(store.brandId) : undefined;
            return (
              <div
                key={store.id}
                className="bg-white rounded-3xl border border-slate-200 p-5 shadow-xs hover:border-indigo-300 transition-all flex flex-col gap-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-mono text-[10px] font-black text-slate-400 uppercase">
                        {store.code}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-lg border text-[10px] font-black uppercase ${STATUS_BADGES[store.status]}`}
                      >
                        {store.status}
                      </span>
                    </div>
                    <h3 className="text-base font-black text-slate-900 mt-1 truncate">
                      {store.name}
                    </h3>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <span
                    className={`px-2.5 py-1 rounded-lg border text-[10px] font-black uppercase ${typeBadgeClass(store.type)}`}
                  >
                    {store.type}
                  </span>
                  {linkedBrand && (
                    <span className="px-2 py-1 rounded-lg bg-slate-100 text-slate-700 text-[10px] font-bold">
                      {linkedBrand.name}
                    </span>
                  )}
                </div>

                <div className="space-y-1 text-xs text-slate-600 flex-1">
                  {store.manager && (
                    <p>
                      <span className="font-bold text-slate-400 uppercase text-[10px]">Manager: </span>
                      <span className="font-semibold text-slate-800">{store.manager}</span>
                    </p>
                  )}
                  {store.phone && (
                    <p>
                      <span className="font-bold text-slate-400 uppercase text-[10px]">Phone: </span>
                      <span className="font-mono font-bold text-slate-800">{store.phone}</span>
                    </p>
                  )}
                  {(store.address || store.city) && (
                    <p className="truncate">
                      <span className="font-bold text-slate-400 uppercase text-[10px]">Location: </span>
                      {[store.address, store.city, store.pincode].filter(Boolean).join(', ')}
                    </p>
                  )}
                  {store.openingHours && (
                    <p>
                      <span className="font-bold text-slate-400 uppercase text-[10px]">Hours: </span>
                      {store.openingHours}
                    </p>
                  )}
                </div>

                <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-2">
                  <button
                    onClick={() => setViewStore(store)}
                    className="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-black uppercase"
                  >
                    Details
                  </button>
                  {canManage && (
                    <div className="flex items-center gap-1">
                      <button
                        onClick={() => openEdit(store)}
                        className="p-1.5 rounded-lg bg-indigo-50 text-indigo-700 hover:bg-indigo-100"
                        title="Edit store"
                      >
                        <IconEdit className="w-4 h-4" />
                      </button>
                      <button
                        onClick={() => setConfirmDelete(store)}
                        className="p-1.5 rounded-lg bg-rose-50 text-rose-600 hover:bg-rose-100"
                        title="Delete store"
                      >
                        <IconTrash className="w-4 h-4" />
                      </button>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="bg-white rounded-3xl border border-slate-200 shadow-xs overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-[10px] font-black uppercase text-slate-500">
                <tr>
                  <th className="py-3 px-4 text-left">Code</th>
                  <th className="py-3 px-3 text-left">Store Name</th>
                  <th className="py-3 px-3 text-left">Type</th>
                  <th className="py-3 px-3 text-left">Brand</th>
                  <th className="py-3 px-3 text-left">Manager / Phone</th>
                  <th className="py-3 px-3 text-left">City</th>
                  <th className="py-3 px-3 text-center">Status</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredStores.map((store) => (
                  <tr key={store.id} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4 font-mono font-bold text-slate-500 whitespace-nowrap">
                      {store.code}
                    </td>
                    <td className="py-3 px-3 font-black text-slate-900">{store.name}</td>
                    <td className="py-3 px-3 whitespace-nowrap">
                      <span
                        className={`px-2 py-0.5 rounded-lg border text-[10px] font-black uppercase ${typeBadgeClass(store.type)}`}
                      >
                        {store.type}
                      </span>
                    </td>
                    <td className="py-3 px-3 text-slate-600">
                      {store.brandId ? getBrand(store.brandId)?.name || store.brandId : 'All Brands'}
                    </td>
                    <td className="py-3 px-3">
                      <div className="font-semibold text-slate-800">{store.manager || '—'}</div>
                      {store.phone && (
                        <div className="text-[10px] text-slate-400 font-mono">{store.phone}</div>
                      )}
                    </td>
                    <td className="py-3 px-3 text-slate-600">{store.city || '—'}</td>
                    <td className="py-3 px-3 text-center">
                      {canManage ? (
                        <select
                          value={store.status}
                          onChange={(e) => handleStatusChange(store, e.target.value as StoreStatus)}
                          className={`px-2 py-0.5 rounded-lg border text-[10px] font-black uppercase outline-none ${STATUS_BADGES[store.status]}`}
                        >
                          <option value="active">Active</option>
                          <option value="inactive">Inactive</option>
                          <option value="archived">Archived</option>
                        </select>
                      ) : (
                        <span
                          className={`px-2 py-0.5 rounded-lg border text-[10px] font-black uppercase ${STATUS_BADGES[store.status]}`}
                        >
                          {store.status}
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-4">
                      <div className="flex items-center justify-end gap-1">
                        <button
                          onClick={() => setViewStore(store)}
                          className="px-2 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[10px] font-black uppercase"
                        >
                          View
                        </button>
                        {canManage && (
                          <>
                            <button
                              onClick={() => openEdit(store)}
                              className="p-1.5 rounded-lg bg-indigo-50 text-indigo-700 hover:bg-indigo-100"
                              title="Edit"
                            >
                              <IconEdit className="w-4 h-4" />
                            </button>
                            <button
                              onClick={() => setConfirmDelete(store)}
                              className="p-1.5 rounded-lg bg-rose-50 text-rose-600 hover:bg-rose-100"
                              title="Delete"
                            >
                              <IconTrash className="w-4 h-4" />
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Create / Edit Store Modal */}
      {formModal && (
        <div className="fixed inset-0 z-[200] bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
          <form
            onSubmit={handleSave}
            className="bg-white rounded-3xl p-6 max-w-2xl w-full shadow-2xl space-y-4 my-auto"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-base font-black text-slate-900">
                  {formModal.id ? 'Edit Store' : 'Add New Store'}
                </h3>
                <p className="text-xs text-slate-500">
                  Add a departmental store, electronics store, or any custom retail/wholesale outlet.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setFormModal(null)}
                className="p-1.5 rounded-xl hover:bg-slate-100 text-slate-500"
              >
                <IconClose className="w-5 h-5" />
              </button>
            </div>

            {formError && (
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-bold">
                {formError}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">
                  Store Name *
                </label>
                <input
                  type="text"
                  required
                  value={formModal.name}
                  onChange={(e) => setFormModal({ ...formModal, name: e.target.value })}
                  placeholder="e.g. City Central Electronics"
                  className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm font-bold outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
              <div>
                <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">
                  Store Code *
                </label>
                <input
                  type="text"
                  required
                  value={formModal.code}
                  onChange={(e) => setFormModal({ ...formModal, code: e.target.value.toUpperCase() })}
                  placeholder="STR-001"
                  className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm font-mono font-bold uppercase outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div>
                <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">
                  Store Type *
                </label>
                <select
                  value={formModal.type}
                  onChange={(e) => setFormModal({ ...formModal, type: e.target.value })}
                  className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm font-bold outline-none focus:ring-2 focus:ring-indigo-500"
                >
                  {PRESET_STORE_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                  <option value="__custom__">Other / Custom Type...</option>
                </select>
              </div>

              {formModal.type === '__custom__' ? (
                <div>
                  <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">
                    Custom Store Type *
                  </label>
                  <input
                    type="text"
                    required
                    value={formModal.customType}
                    onChange={(e) => setFormModal({ ...formModal, customType: e.target.value })}
                    placeholder="e.g. Sports Goods Store"
                    className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm font-bold outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
              ) : (
                <div>
                  <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">
                    Linked Brand (Optional)
                  </label>
                  <select
                    value={formModal.brandId}
                    onChange={(e) => setFormModal({ ...formModal, brandId: e.target.value })}
                    className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm font-bold outline-none focus:ring-2 focus:ring-indigo-500"
                  >
                    <option value="">All Brands / Multi-Brand Store</option>
                    {brands.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {formModal.type === '__custom__' && (
                <div>
                  <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">
                    Linked Brand (Optional)
                  </label>
                  <select
                    value={formModal.brandId}
                    onChange={(e) => setFormModal({ ...formModal, brandId: e.target.value })}
                    className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm font-bold"
                  >
                    <option value="">All Brands / Multi-Brand Store</option>
                    {brands.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">
                  Status
                </label>
                <select
                  value={formModal.status}
                  onChange={(e) => setFormModal({ ...formModal, status: e.target.value as StoreStatus })}
                  className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm font-bold"
                >
                  <option value="active">Active</option>
                  <option value="inactive">Inactive</option>
                  <option value="archived">Archived</option>
                </select>
              </div>

              <div>
                <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">
                  Store Manager
                </label>
                <input
                  type="text"
                  value={formModal.manager}
                  onChange={(e) => setFormModal({ ...formModal, manager: e.target.value })}
                  placeholder="In-charge name"
                  className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm font-medium"
                />
              </div>

              <div>
                <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">
                  Phone / WhatsApp
                </label>
                <input
                  type="tel"
                  value={formModal.phone}
                  onChange={(e) => setFormModal({ ...formModal, phone: e.target.value })}
                  placeholder="Contact number"
                  className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm font-medium"
                />
              </div>

              <div>
                <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">
                  Email
                </label>
                <input
                  type="email"
                  value={formModal.email}
                  onChange={(e) => setFormModal({ ...formModal, email: e.target.value })}
                  placeholder="store@example.com"
                  className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm font-medium"
                />
              </div>

              <div>
                <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">
                  Opening Hours
                </label>
                <input
                  type="text"
                  value={formModal.openingHours}
                  onChange={(e) => setFormModal({ ...formModal, openingHours: e.target.value })}
                  placeholder="09:00 AM - 09:00 PM"
                  className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm font-medium"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">
                  Street Address
                </label>
                <input
                  type="text"
                  value={formModal.address}
                  onChange={(e) => setFormModal({ ...formModal, address: e.target.value })}
                  placeholder="Shop / Floor / Street / Landmark"
                  className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm font-medium"
                />
              </div>

              <div>
                <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">
                  City
                </label>
                <input
                  type="text"
                  value={formModal.city}
                  onChange={(e) => setFormModal({ ...formModal, city: e.target.value })}
                  placeholder="City"
                  className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm font-medium"
                />
              </div>

              <div>
                <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">
                  PIN Code
                </label>
                <input
                  type="text"
                  value={formModal.pincode}
                  onChange={(e) => setFormModal({ ...formModal, pincode: e.target.value })}
                  placeholder="e.g. 600001"
                  className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm font-mono"
                />
              </div>

              <div>
                <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">
                  GSTIN (Optional)
                </label>
                <input
                  type="text"
                  value={formModal.gstin}
                  onChange={(e) => setFormModal({ ...formModal, gstin: e.target.value.toUpperCase() })}
                  placeholder="If separately registered"
                  className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm font-mono uppercase"
                />
              </div>

              <div>
                <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">
                  License / Registration #
                </label>
                <input
                  type="text"
                  value={formModal.licenseNumber}
                  onChange={(e) => setFormModal({ ...formModal, licenseNumber: e.target.value })}
                  placeholder="Shop Act / Trade / FSSAI #"
                  className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm font-medium"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">
                  Notes
                </label>
                <textarea
                  rows={2}
                  value={formModal.notes}
                  onChange={(e) => setFormModal({ ...formModal, notes: e.target.value })}
                  placeholder="Counter count, delivery area, or special notes..."
                  className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setFormModal(null)}
                className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-black uppercase"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-black uppercase"
              >
                {formModal.id ? 'Save Changes' : 'Create Store'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Store Details Modal */}
      {viewStore && (
        <div className="fixed inset-0 z-[200] bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl p-6 max-w-lg w-full shadow-2xl space-y-4">
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
              <div>
                <div className="flex items-center gap-2">
                  <span className="font-mono text-xs font-bold text-slate-400">{viewStore.code}</span>
                  <span
                    className={`px-2 py-0.5 rounded-lg border text-[10px] font-black uppercase ${STATUS_BADGES[viewStore.status]}`}
                  >
                    {viewStore.status}
                  </span>
                </div>
                <h3 className="text-xl font-black text-slate-900 mt-1">{viewStore.name}</h3>
                <span
                  className={`inline-block mt-1 px-2.5 py-0.5 rounded-lg border text-[10px] font-black uppercase ${typeBadgeClass(viewStore.type)}`}
                >
                  {viewStore.type}
                </span>
              </div>
              <button
                onClick={() => setViewStore(null)}
                className="p-1.5 rounded-xl hover:bg-slate-100 text-slate-500"
              >
                <IconClose className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs">
              <div>
                <p className="text-[10px] font-black uppercase text-slate-400">Brand</p>
                <p className="font-bold text-slate-800">
                  {viewStore.brandId ? getBrand(viewStore.brandId)?.name || viewStore.brandId : 'All Brands'}
                </p>
              </div>
              <div>
                <p className="text-[10px] font-black uppercase text-slate-400">Manager</p>
                <p className="font-bold text-slate-800">{viewStore.manager || '—'}</p>
              </div>
              <div>
                <p className="text-[10px] font-black uppercase text-slate-400">Phone</p>
                <p className="font-mono font-bold text-slate-800">{viewStore.phone || '—'}</p>
              </div>
              <div>
                <p className="text-[10px] font-black uppercase text-slate-400">Email</p>
                <p className="font-medium text-slate-800 break-all">{viewStore.email || '—'}</p>
              </div>
              <div className="col-span-2">
                <p className="text-[10px] font-black uppercase text-slate-400">Address</p>
                <p className="font-medium text-slate-800">
                  {[viewStore.address, viewStore.city, viewStore.pincode].filter(Boolean).join(', ') || '—'}
                </p>
              </div>
              <div>
                <p className="text-[10px] font-black uppercase text-slate-400">GSTIN</p>
                <p className="font-mono font-bold text-slate-800">{viewStore.gstin || '—'}</p>
              </div>
              <div>
                <p className="text-[10px] font-black uppercase text-slate-400">License #</p>
                <p className="font-medium text-slate-800">{viewStore.licenseNumber || '—'}</p>
              </div>
              <div className="col-span-2">
                <p className="text-[10px] font-black uppercase text-slate-400">Opening Hours</p>
                <p className="font-medium text-slate-800">{viewStore.openingHours || '—'}</p>
              </div>
              {viewStore.notes && (
                <div className="col-span-2 bg-slate-50 p-3 rounded-xl border border-slate-100">
                  <p className="text-[10px] font-black uppercase text-slate-400 mb-0.5">Notes</p>
                  <p className="text-slate-700">{viewStore.notes}</p>
                </div>
              )}
            </div>

            {canManage && (
              <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-100">
                <div className="flex gap-1.5">
                  {(['active', 'inactive', 'archived'] as StoreStatus[]).map((st) => (
                    <button
                      key={st}
                      disabled={viewStore.status === st}
                      onClick={() => handleStatusChange(viewStore, st)}
                      className={`px-2.5 py-1 rounded-lg text-[10px] font-black uppercase border transition-all disabled:opacity-40 ${STATUS_BADGES[st]}`}
                    >
                      {st}
                    </button>
                  ))}
                </div>
                <button
                  onClick={() => {
                    const target = viewStore;
                    setViewStore(null);
                    openEdit(target);
                  }}
                  className="px-4 py-2 rounded-xl bg-indigo-600 text-white text-xs font-black uppercase"
                >
                  Edit Store
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {confirmDelete && (
        <div className="fixed inset-0 z-[210] bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl p-6 max-w-sm w-full shadow-2xl space-y-4">
            <h3 className="text-base font-black text-slate-900">Delete Store?</h3>
            <p className="text-xs text-slate-600">
              Remove <span className="font-bold">{confirmDelete.name}</span> ({confirmDelete.code})? This cannot be undone.
            </p>
            <div className="flex justify-end gap-2">
              <button
                onClick={() => setConfirmDelete(null)}
                className="px-4 py-2 rounded-xl bg-slate-100 text-slate-700 text-xs font-bold"
              >
                Cancel
              </button>
              <button
                onClick={() => handleDelete(confirmDelete)}
                className="px-4 py-2 rounded-xl bg-rose-600 text-white text-xs font-black"
              >
                Delete
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default Stores;
