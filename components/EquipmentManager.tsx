import React, { useState, useMemo } from 'react';
import { AppData, Equipment, MaintenanceLog } from '../types';

interface EquipmentManagerProps {
  data: AppData;
  updateData: (newData: Partial<AppData> | ((prev: AppData) => AppData)) => void;
}

const EquipmentManager: React.FC<EquipmentManagerProps> = ({ data, updateData }) => {
  const [activeTab, setActiveTab] = useState<'EQUIPMENT' | 'MAINTENANCE'>('EQUIPMENT');
  const [searchTerm, setSearchTerm] = useState('');
  const [isEqModalOpen, setIsEqModalOpen] = useState(false);
  const [editingEq, setEditingEq] = useState<Partial<Equipment> | null>(null);
  const [isLogModalOpen, setIsLogModalOpen] = useState(false);
  const [editingLog, setEditingLog] = useState<Partial<MaintenanceLog> | null>(null);

  const equipments = data.equipments || [];
  const maintenanceLogs = data.maintenanceLogs || [];

  const handleSaveEq = () => {
    if (!editingEq?.name || !editingEq?.model) {
      alert('Name and model are required');
      return;
    }
    const newEq: Equipment = {
      id: editingEq.id || Date.now().toString(),
      name: editingEq.name,
      model: editingEq.model,
      serialNumber: editingEq.serialNumber,
      status: editingEq.status || 'Operational',
      lastMaintenanceDate: editingEq.lastMaintenanceDate,
      nextMaintenanceDate: editingEq.nextMaintenanceDate,
      notes: editingEq.notes
    };
    updateData(prev => {
      const existing = prev.equipments || [];
      const exists = existing.find(e => e.id === newEq.id);
      return {
        ...prev,
        equipments: exists ? existing.map(e => e.id === newEq.id ? newEq : e) : [newEq, ...existing]
      };
    });
    setIsEqModalOpen(false);
  };

  const handleDeleteEq = (id: string) => {
    if (confirm('Delete this equipment?')) {
      updateData(prev => ({
        ...prev,
        equipments: (prev.equipments || []).filter(e => e.id !== id)
      }));
    }
  };

  const handleSaveLog = () => {
    if (!editingLog?.equipmentId || !editingLog?.date || !editingLog?.type || !editingLog?.technician) {
      alert('Please fill required fields');
      return;
    }
    const newLog: MaintenanceLog = {
      id: editingLog.id || Date.now().toString(),
      equipmentId: editingLog.equipmentId,
      date: editingLog.date,
      type: editingLog.type,
      technician: editingLog.technician,
      cost: Number(editingLog.cost) || 0,
      notes: editingLog.notes || ''
    };
    updateData(prev => {
      const existing = prev.maintenanceLogs || [];
      const exists = existing.find(l => l.id === newLog.id);
      return {
        ...prev,
        maintenanceLogs: exists ? existing.map(l => l.id === newLog.id ? newLog : l) : [newLog, ...existing]
      };
    });
    setIsLogModalOpen(false);
  };

  const handleDeleteLog = (id: string) => {
    if (confirm('Delete this maintenance log?')) {
      updateData(prev => ({
        ...prev,
        maintenanceLogs: (prev.maintenanceLogs || []).filter(l => l.id !== id)
      }));
    }
  };

  const filteredEqs = useMemo(() => {
    return equipments.filter(e => e.name.toLowerCase().includes(searchTerm.toLowerCase()) || e.model.toLowerCase().includes(searchTerm.toLowerCase()));
  }, [equipments, searchTerm]);

  return (
    <div className="p-6 max-w-7xl mx-auto space-y-6 animate-in fade-in duration-300">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-white p-6 rounded-3xl border border-slate-200 shadow-sm">
        <div>
          <h2 className="text-2xl font-black text-slate-800 tracking-tight flex items-center gap-3">
            <svg className="w-8 h-8 text-indigo-600" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z" /><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" /></svg>
            Equipment & Maintenance
          </h2>
          <p className="text-slate-500 font-medium text-sm mt-1">Manage processing machines and maintenance schedules.</p>
        </div>
      </div>

      <div className="flex bg-white rounded-2xl border border-slate-200 p-1 w-full md:w-fit shadow-sm">
        <button onClick={() => setActiveTab('EQUIPMENT')} className={`px-6 py-2.5 rounded-xl font-bold text-sm transition-all ${activeTab === 'EQUIPMENT' ? 'bg-indigo-600 text-white shadow-md' : 'text-slate-500 hover:text-slate-700 hover:bg-slate-50'}`}>Machines</button>
        <button onClick={() => setActiveTab('MAINTENANCE')} className={`px-6 py-2.5 rounded-xl font-bold text-sm transition-all ${activeTab === 'MAINTENANCE' ? 'bg-indigo-600 text-white shadow-md' : 'text-slate-500 hover:text-slate-700 hover:bg-slate-50'}`}>Maintenance Logs</button>
      </div>

      {activeTab === 'EQUIPMENT' && (
        <div className="space-y-4">
          <div className="flex flex-col md:flex-row justify-between gap-4">
             <input type="text" placeholder="Search equipment..." value={searchTerm} onChange={e => setSearchTerm(e.target.value)} className="w-full md:w-96 p-3 border border-slate-200 rounded-2xl text-sm font-bold bg-white outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-200" />
             <button onClick={() => { setEditingEq({ status: 'Operational' }); setIsEqModalOpen(true); }} className="px-6 py-3 bg-indigo-600 text-white rounded-2xl font-bold text-sm shadow-md hover:bg-indigo-700 whitespace-nowrap">+ Add Equipment</button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {filteredEqs.length === 0 ? (
              <div className="col-span-full p-8 text-center text-slate-500 bg-white border border-slate-200 rounded-3xl">No equipment found.</div>
            ) : filteredEqs.map(eq => (
              <div key={eq.id} className="bg-white p-6 rounded-3xl border border-slate-200 shadow-sm relative group overflow-hidden">
                <div className={`absolute top-0 left-0 w-full h-1.5 ${eq.status === 'Operational' ? 'bg-emerald-500' : eq.status === 'Under Maintenance' ? 'bg-amber-500' : 'bg-rose-500'}`}></div>
                <div className="flex justify-between items-start mb-4">
                  <div>
                    <h3 className="font-black text-lg text-slate-800">{eq.name}</h3>
                    <p className="text-sm font-bold text-slate-500">{eq.model}</p>
                  </div>
                  <div className="flex gap-1">
                    <button onClick={() => { setEditingEq(eq); setIsEqModalOpen(true); }} className="p-2 text-slate-400 hover:text-indigo-600 bg-slate-50 rounded-lg"><svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" /></svg></button>
                    <button onClick={() => handleDeleteEq(eq.id)} className="p-2 text-slate-400 hover:text-rose-600 bg-slate-50 rounded-lg"><svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" /></svg></button>
                  </div>
                </div>
                <div className="space-y-2 text-sm">
                  <div className="flex justify-between"><span className="text-slate-500">S/N:</span><span className="font-bold text-slate-700">{eq.serialNumber || 'N/A'}</span></div>
                  <div className="flex justify-between"><span className="text-slate-500">Status:</span><span className={`font-bold ${eq.status === 'Operational' ? 'text-emerald-600' : eq.status === 'Under Maintenance' ? 'text-amber-600' : 'text-rose-600'}`}>{eq.status}</span></div>
                  <div className="flex justify-between"><span className="text-slate-500">Next Maint:</span><span className="font-bold text-slate-700">{eq.nextMaintenanceDate ? new Date(eq.nextMaintenanceDate).toLocaleDateString() : 'N/A'}</span></div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {activeTab === 'MAINTENANCE' && (
        <div className="space-y-4">
           <div className="flex justify-end">
             <button onClick={() => { setEditingLog({ date: new Date().toISOString().split('T')[0], type: 'Routine' }); setIsLogModalOpen(true); }} className="px-6 py-3 bg-indigo-600 text-white rounded-2xl font-bold text-sm shadow-md hover:bg-indigo-700">+ New Log</button>
           </div>
           <div className="bg-white rounded-3xl border border-slate-200 shadow-sm overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50/80 border-b border-slate-200 text-[10px] uppercase tracking-widest text-slate-400 font-black">
                    <th className="p-4">Date</th>
                    <th className="p-4">Equipment</th>
                    <th className="p-4">Type</th>
                    <th className="p-4">Technician</th>
                    <th className="p-4 text-right">Cost</th>
                    <th className="p-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="text-sm font-medium text-slate-700 divide-y divide-slate-100">
                  {maintenanceLogs.length === 0 ? <tr><td colSpan={6} className="p-8 text-center text-slate-500">No logs found.</td></tr> : maintenanceLogs.map(log => {
                    const eq = equipments.find(e => e.id === log.equipmentId);
                    return (
                      <tr key={log.id} className="hover:bg-slate-50/50">
                        <td className="p-4">{new Date(log.date).toLocaleDateString()}</td>
                        <td className="p-4 font-bold text-slate-800">{eq ? eq.name : 'Unknown'}</td>
                        <td className="p-4"><span className="px-2.5 py-1 rounded-full text-[10px] font-bold uppercase bg-slate-100 text-slate-600">{log.type}</span></td>
                        <td className="p-4">{log.technician}</td>
                        <td className="p-4 text-right text-indigo-600 font-bold">₹{log.cost.toLocaleString()}</td>
                        <td className="p-4 text-right">
                          <button onClick={() => handleDeleteLog(log.id)} className="p-2 text-slate-400 hover:text-rose-600 bg-slate-50 rounded-lg"><svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" /></svg></button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
           </div>
        </div>
      )}

      {isEqModalOpen && editingEq && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-sm">
          <div className="bg-white rounded-3xl w-full max-w-md shadow-2xl overflow-hidden flex flex-col">
            <div className="p-6 border-b border-slate-100 bg-slate-50 flex justify-between items-center">
              <h3 className="text-xl font-black text-slate-800">{editingEq.id ? 'Edit Equipment' : 'Add Equipment'}</h3>
              <button onClick={() => setIsEqModalOpen(false)} className="p-2 hover:bg-slate-200 rounded-full text-slate-400"><svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" /></svg></button>
            </div>
            <div className="p-6 space-y-4">
              <div>
                <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1">Name <span className="text-rose-500">*</span></label>
                <input type="text" value={editingEq.name || ''} onChange={e => setEditingEq({...editingEq, name: e.target.value})} className="w-full p-3 border border-slate-200 rounded-xl text-sm font-bold bg-slate-50 outline-none" />
              </div>
              <div>
                <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1">Model <span className="text-rose-500">*</span></label>
                <input type="text" value={editingEq.model || ''} onChange={e => setEditingEq({...editingEq, model: e.target.value})} className="w-full p-3 border border-slate-200 rounded-xl text-sm font-bold bg-slate-50 outline-none" />
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1">S/N</label>
                  <input type="text" value={editingEq.serialNumber || ''} onChange={e => setEditingEq({...editingEq, serialNumber: e.target.value})} className="w-full p-3 border border-slate-200 rounded-xl text-sm font-bold bg-slate-50 outline-none" />
                </div>
                <div>
                  <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1">Status</label>
                  <select value={editingEq.status} onChange={e => setEditingEq({...editingEq, status: e.target.value as any})} className="w-full p-3 border border-slate-200 rounded-xl text-sm font-bold bg-slate-50 outline-none">
                    <option value="Operational">Operational</option>
                    <option value="Under Maintenance">Under Maintenance</option>
                    <option value="Broken">Broken</option>
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1">Last Maint.</label>
                  <input type="date" value={editingEq.lastMaintenanceDate || ''} onChange={e => setEditingEq({...editingEq, lastMaintenanceDate: e.target.value})} className="w-full p-3 border border-slate-200 rounded-xl text-sm font-bold bg-slate-50 outline-none" />
                </div>
                <div>
                  <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1">Next Maint.</label>
                  <input type="date" value={editingEq.nextMaintenanceDate || ''} onChange={e => setEditingEq({...editingEq, nextMaintenanceDate: e.target.value})} className="w-full p-3 border border-slate-200 rounded-xl text-sm font-bold bg-slate-50 outline-none" />
                </div>
              </div>
            </div>
            <div className="p-6 border-t border-slate-100 bg-slate-50 flex gap-3">
              <button onClick={() => setIsEqModalOpen(false)} className="flex-1 px-4 py-3 rounded-xl font-bold text-sm text-slate-600 bg-white border border-slate-200 hover:bg-slate-100">Cancel</button>
              <button onClick={handleSaveEq} className="flex-1 px-4 py-3 rounded-xl font-bold text-sm text-white bg-indigo-600 hover:bg-indigo-700">Save</button>
            </div>
          </div>
        </div>
      )}

      {isLogModalOpen && editingLog && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-sm">
          <div className="bg-white rounded-3xl w-full max-w-md shadow-2xl overflow-hidden flex flex-col">
            <div className="p-6 border-b border-slate-100 bg-slate-50 flex justify-between items-center">
              <h3 className="text-xl font-black text-slate-800">Maintenance Log</h3>
              <button onClick={() => setIsLogModalOpen(false)} className="p-2 hover:bg-slate-200 rounded-full text-slate-400"><svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" /></svg></button>
            </div>
            <div className="p-6 space-y-4">
              <div>
                <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1">Equipment <span className="text-rose-500">*</span></label>
                <select value={editingLog.equipmentId || ''} onChange={e => setEditingLog({...editingLog, equipmentId: e.target.value})} className="w-full p-3 border border-slate-200 rounded-xl text-sm font-bold bg-slate-50 outline-none">
                  <option value="">Select...</option>
                  {equipments.map(e => <option key={e.id} value={e.id}>{e.name} ({e.model})</option>)}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-4">
                 <div>
                    <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1">Date <span className="text-rose-500">*</span></label>
                    <input type="date" value={editingLog.date || ''} onChange={e => setEditingLog({...editingLog, date: e.target.value})} className="w-full p-3 border border-slate-200 rounded-xl text-sm font-bold bg-slate-50 outline-none" />
                 </div>
                 <div>
                    <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1">Type <span className="text-rose-500">*</span></label>
                    <select value={editingLog.type || 'Routine'} onChange={e => setEditingLog({...editingLog, type: e.target.value as any})} className="w-full p-3 border border-slate-200 rounded-xl text-sm font-bold bg-slate-50 outline-none">
                      <option value="Routine">Routine</option>
                      <option value="Repair">Repair</option>
                      <option value="Inspection">Inspection</option>
                    </select>
                 </div>
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1">Technician <span className="text-rose-500">*</span></label>
                  <input type="text" value={editingLog.technician || ''} onChange={e => setEditingLog({...editingLog, technician: e.target.value})} className="w-full p-3 border border-slate-200 rounded-xl text-sm font-bold bg-slate-50 outline-none" />
                </div>
                <div>
                  <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1">Cost (₹)</label>
                  <input type="number" value={editingLog.cost || ''} onChange={e => setEditingLog({...editingLog, cost: Number(e.target.value)})} className="w-full p-3 border border-slate-200 rounded-xl text-sm font-bold bg-slate-50 outline-none" />
                </div>
              </div>
              <div>
                <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1">Notes</label>
                <textarea rows={2} value={editingLog.notes || ''} onChange={e => setEditingLog({...editingLog, notes: e.target.value})} className="w-full p-3 border border-slate-200 rounded-xl text-sm font-bold bg-slate-50 outline-none"></textarea>
              </div>
            </div>
            <div className="p-6 border-t border-slate-100 bg-slate-50 flex gap-3">
              <button onClick={() => setIsLogModalOpen(false)} className="flex-1 px-4 py-3 rounded-xl font-bold text-sm text-slate-600 bg-white border border-slate-200 hover:bg-slate-100">Cancel</button>
              <button onClick={handleSaveLog} className="flex-1 px-4 py-3 rounded-xl font-bold text-sm text-white bg-indigo-600 hover:bg-indigo-700">Save Log</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default EquipmentManager;
