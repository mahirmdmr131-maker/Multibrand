import React, { useState, useMemo } from 'react';
import { AppData, Warehouse } from '../types';

interface WarehouseManagerProps {
  data: AppData;
  updateData: (newData: Partial<AppData> | ((prev: AppData) => AppData)) => void;
}

const WarehouseManager: React.FC<WarehouseManagerProps> = ({ data, updateData }) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingWh, setEditingWh] = useState<Partial<Warehouse> | null>(null);

  const warehouses = data.warehouses || [];

  const handleSave = () => {
    if (!editingWh?.name || !editingWh?.type) {
      alert('Name and type are required');
      return;
    }
    const newWh: Warehouse = {
      id: editingWh.id || Date.now().toString(),
      name: editingWh.name,
      type: editingWh.type as any,
      capacity: editingWh.capacity,
      location: editingWh.location,
      manager: editingWh.manager
    };
    updateData(prev => {
      const existing = prev.warehouses || [];
      const exists = existing.find(w => w.id === newWh.id);
      return {
        ...prev,
        warehouses: exists ? existing.map(w => w.id === newWh.id ? newWh : w) : [newWh, ...existing]
      };
    });
    setIsModalOpen(false);
  };

  const handleDelete = (id: string) => {
    // Check if in use
    let inUse = false;
    data.products.forEach(p => {
      p.batches?.forEach(b => {
        if (b.warehouseId === id) inUse = true;
      });
    });
    if (inUse) {
      alert('Cannot delete this warehouse because it is assigned to inventory batches.');
      return;
    }
    if (confirm('Delete this warehouse?')) {
      updateData(prev => ({
        ...prev,
        warehouses: (prev.warehouses || []).filter(w => w.id !== id)
      }));
    }
  };

  const filtered = useMemo(() => {
    return warehouses.filter(w => w.name.toLowerCase().includes(searchTerm.toLowerCase()));
  }, [warehouses, searchTerm]);

  return (
    <div className="p-6 max-w-7xl mx-auto space-y-6 animate-in fade-in duration-300">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-white p-6 rounded-3xl border border-slate-200 shadow-sm">
        <div>
          <h2 className="text-2xl font-black text-slate-800 tracking-tight flex items-center gap-3">
            <svg className="w-8 h-8 text-indigo-600" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 11H5m14 0a2 2 0 012 2v6a2 2 0 01-2 2H5a2 2 0 01-2-2v-6a2 2 0 012-2m14 0V9a2 2 0 00-2-2M5 11V9a2 2 0 012-2m0 0V5a2 2 0 012-2h6a2 2 0 012 2v2M7 7h10" /></svg>
            Storage Zones (Warehouses)
          </h2>
          <p className="text-slate-500 font-medium text-sm mt-1">Manage physical storage locations and capacities.</p>
        </div>
        <button onClick={() => { setEditingWh({ type: 'Ambient' }); setIsModalOpen(true); }} className="px-6 py-3 bg-indigo-600 text-white rounded-2xl font-bold text-sm shadow-md hover:bg-indigo-700 whitespace-nowrap">+ Add Zone</button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 lg:grid-cols-4 gap-6">
        {filtered.length === 0 ? (
           <div className="col-span-full p-8 text-center text-slate-500 bg-white border border-slate-200 rounded-3xl">No storage zones found. Add one to start organizing inventory.</div>
        ) : filtered.map(wh => {
           // Calculate batches in this warehouse
           let batchCount = 0;
           data.products.forEach(p => {
             p.batches?.forEach(b => {
               if (b.warehouseId === wh.id) batchCount++;
             });
           });

           return (
            <div key={wh.id} className="bg-white p-6 rounded-3xl border border-slate-200 shadow-sm relative group hover:border-indigo-200 transition-colors">
              <div className="flex justify-between items-start mb-4">
                <div className="w-10 h-10 rounded-xl bg-slate-50 flex items-center justify-center text-xl">
                  {wh.type === 'Cold Storage' ? '❄️' : wh.type === 'Hazardous' ? '☢️' : wh.type === 'Dry Storage' ? '📦' : '🏢'}
                </div>
                <div className="flex gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                  <button onClick={() => { setEditingWh(wh); setIsModalOpen(true); }} className="p-1.5 text-slate-400 hover:text-indigo-600 bg-slate-50 rounded-lg"><svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" /></svg></button>
                  <button onClick={() => handleDelete(wh.id)} className="p-1.5 text-slate-400 hover:text-rose-600 bg-slate-50 rounded-lg"><svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" /></svg></button>
                </div>
              </div>
              <h3 className="font-black text-lg text-slate-800 mb-1">{wh.name}</h3>
              <p className="text-xs font-bold text-slate-500 uppercase tracking-wider mb-4">{wh.type}</p>
              
              <div className="space-y-2 text-sm mt-4 pt-4 border-t border-slate-100">
                <div className="flex justify-between"><span className="text-slate-400">Batches</span><span className="font-bold text-slate-700">{batchCount}</span></div>
                <div className="flex justify-between"><span className="text-slate-400">Capacity</span><span className="font-bold text-slate-700">{wh.capacity || '-'}</span></div>
                <div className="flex justify-between"><span className="text-slate-400">Manager</span><span className="font-bold text-slate-700">{wh.manager || '-'}</span></div>
              </div>
            </div>
          );
        })}
      </div>

      {isModalOpen && editingWh && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-sm">
          <div className="bg-white rounded-3xl w-full max-w-md shadow-2xl overflow-hidden flex flex-col">
            <div className="p-6 border-b border-slate-100 bg-slate-50 flex justify-between items-center">
              <h3 className="text-xl font-black text-slate-800">{editingWh.id ? 'Edit Storage Zone' : 'Add Storage Zone'}</h3>
              <button onClick={() => setIsModalOpen(false)} className="p-2 hover:bg-slate-200 rounded-full text-slate-400"><svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" /></svg></button>
            </div>
            <div className="p-6 space-y-4">
              <div>
                <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1">Zone Name <span className="text-rose-500">*</span></label>
                <input type="text" value={editingWh.name || ''} onChange={e => setEditingWh({...editingWh, name: e.target.value})} className="w-full p-3 border border-slate-200 rounded-xl text-sm font-bold bg-slate-50 outline-none" />
              </div>
              <div>
                <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1">Type <span className="text-rose-500">*</span></label>
                <select value={editingWh.type} onChange={e => setEditingWh({...editingWh, type: e.target.value as any})} className="w-full p-3 border border-slate-200 rounded-xl text-sm font-bold bg-slate-50 outline-none">
                  <option value="Ambient">Ambient / Standard</option>
                  <option value="Cold Storage">Cold Storage</option>
                  <option value="Dry Storage">Dry Storage</option>
                  <option value="Hazardous">Hazardous</option>
                  <option value="Other">Other</option>
                </select>
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1">Capacity</label>
                  <input type="text" placeholder="e.g. 5000 kg" value={editingWh.capacity || ''} onChange={e => setEditingWh({...editingWh, capacity: e.target.value})} className="w-full p-3 border border-slate-200 rounded-xl text-sm font-bold bg-slate-50 outline-none" />
                </div>
                <div>
                  <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1">Location</label>
                  <input type="text" placeholder="e.g. Aisle 4" value={editingWh.location || ''} onChange={e => setEditingWh({...editingWh, location: e.target.value})} className="w-full p-3 border border-slate-200 rounded-xl text-sm font-bold bg-slate-50 outline-none" />
                </div>
              </div>
              <div>
                <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1">Manager / In-charge</label>
                <input type="text" value={editingWh.manager || ''} onChange={e => setEditingWh({...editingWh, manager: e.target.value})} className="w-full p-3 border border-slate-200 rounded-xl text-sm font-bold bg-slate-50 outline-none" />
              </div>
            </div>
            <div className="p-6 border-t border-slate-100 bg-slate-50 flex gap-3">
              <button onClick={() => setIsModalOpen(false)} className="flex-1 px-4 py-3 rounded-xl font-bold text-sm text-slate-600 bg-white border border-slate-200 hover:bg-slate-100">Cancel</button>
              <button onClick={handleSave} className="flex-1 px-4 py-3 rounded-xl font-bold text-sm text-white bg-indigo-600 hover:bg-indigo-700">Save</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default WarehouseManager;
