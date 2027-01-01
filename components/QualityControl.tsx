import React, { useState, useMemo } from 'react';
import { AppData, QualityLog, Product, InventoryBatch } from '../types';

interface QualityControlProps {
  data: AppData;
  updateData: (newData: Partial<AppData> | ((prev: AppData) => AppData)) => void;
}

export const QualityControl: React.FC<QualityControlProps> = ({ data, updateData }) => {
  const [activeTab, setActiveTab] = useState<'LOGS' | 'TRACEABILITY'>('LOGS');
  const [searchTerm, setSearchTerm] = useState('');
  
  // Log Modal state
  const [isLogModalOpen, setIsLogModalOpen] = useState(false);
  const [editingLog, setEditingLog] = useState<Partial<QualityLog> | null>(null);

  const logs = data.qualityLogs || [];

  const handleSaveLog = () => {
    if (!editingLog || !editingLog.productId || !editingLog.batchNumber) {
      alert('Please fill all required fields');
      return;
    }

    const product = data.products.find(p => p.id === editingLog.productId);
    
    const newLog: QualityLog = {
      id: editingLog.id || Date.now().toString(),
      date: editingLog.date || new Date().toISOString().split('T')[0],
      batchNumber: editingLog.batchNumber,
      productId: editingLog.productId,
      productName: product ? product.name : editingLog.productName || 'Unknown',
      temperature: editingLog.temperature,
      hygieneRating: editingLog.hygieneRating,
      inspector: editingLog.inspector || data.currentUser?.username || 'Admin',
      notes: editingLog.notes,
      status: editingLog.status || 'Pending'
    };

    updateData(prev => {
      const prevLogs = prev.qualityLogs || [];
      const isExisting = prevLogs.some(l => l.id === newLog.id);
      return {
        ...prev,
        qualityLogs: isExisting
          ? prevLogs.map(l => l.id === newLog.id ? newLog : l)
          : [newLog, ...prevLogs]
      };
    });

    setIsLogModalOpen(false);
    setEditingLog(null);
  };

  const handleDeleteLog = (id: string) => {
    if (confirm('Are you sure you want to delete this log?')) {
      updateData(prev => ({
        ...prev,
        qualityLogs: (prev.qualityLogs || []).filter(l => l.id !== id)
      }));
    }
  };

  // 1. Expiry Alerts logic
  const expiryAlerts = useMemo(() => {
    const alerts: { product: Product, batch: InventoryBatch, daysLeft: number }[] = [];
    const today = new Date();
    data.products.forEach(p => {
      if (p.batches) {
        p.batches.forEach(b => {
          if (b.expiryDate && b.quantity > 0) {
            const exp = new Date(b.expiryDate);
            const diffTime = exp.getTime() - today.getTime();
            const daysLeft = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
            if (daysLeft <= 30) { // Alert if expiring in 30 days or less
              alerts.push({ product: p, batch: b, daysLeft });
            }
          }
        });
      }
    });
    return alerts.sort((a, b) => a.daysLeft - b.daysLeft);
  }, [data.products]);

  // Filtering logs
  const filteredLogs = useMemo(() => {
    return logs.filter(l => 
      l.productName.toLowerCase().includes(searchTerm.toLowerCase()) ||
      l.batchNumber.toLowerCase().includes(searchTerm.toLowerCase()) ||
      l.inspector.toLowerCase().includes(searchTerm.toLowerCase())
    );
  }, [logs, searchTerm]);

  // Traceability Logic
  const [traceSearch, setTraceSearch] = useState('');
  const [traceResult, setTraceResult] = useState<{product: Product | null, batch: InventoryBatch | null}>({ product: null, batch: null });

  const handleTrace = () => {
    const q = traceSearch.trim().toLowerCase();
    if (!q) return;

    let foundProduct = null;
    let foundBatch = null;

    for (const p of data.products) {
      if (p.batches) {
        const batch = p.batches.find(b => b.batchNumber.toLowerCase() === q);
        if (batch) {
          foundProduct = p;
          foundBatch = batch;
          break;
        }
      }
    }

    setTraceResult({ product: foundProduct, batch: foundBatch });
  };


  return (
    <div className="p-6 max-w-7xl mx-auto space-y-6 animate-in fade-in duration-300">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-white p-6 rounded-3xl border border-slate-200 shadow-sm">
        <div>
          <h2 className="text-2xl font-black text-slate-800 tracking-tight flex items-center gap-3">
            <svg className="w-8 h-8 text-indigo-600" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
            </svg>
            Quality Control & Compliance
          </h2>
          <p className="text-slate-500 font-medium text-sm mt-1">Manage batch traceability, expiry alerts, and QC logs.</p>
        </div>
      </div>

      {expiryAlerts.length > 0 && (
        <div className="bg-amber-50 border border-amber-200 p-4 rounded-2xl flex items-start gap-3">
          <svg className="w-6 h-6 text-amber-500 shrink-0 mt-0.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
          </svg>
          <div>
            <h3 className="font-bold text-amber-800 text-sm">Expiry Alerts ({expiryAlerts.length} items nearing expiration)</h3>
            <div className="mt-2 space-y-2">
              {expiryAlerts.slice(0, 5).map((alert, idx) => (
                <div key={idx} className="text-xs text-amber-700 bg-amber-100/50 p-2 rounded-xl flex justify-between">
                  <span><span className="font-bold">{alert.product.name}</span> (Batch: {alert.batch.batchNumber})</span>
                  <span className="font-bold">{alert.daysLeft < 0 ? 'Expired' : `Expires in ${alert.daysLeft} days`}</span>
                </div>
              ))}
              {expiryAlerts.length > 5 && <p className="text-xs font-bold text-amber-600">+{expiryAlerts.length - 5} more items</p>}
            </div>
          </div>
        </div>
      )}

      <div className="flex bg-white rounded-2xl border border-slate-200 p-1 w-full md:w-fit shadow-sm">
        <button
          onClick={() => setActiveTab('LOGS')}
          className={`px-6 py-2.5 rounded-xl font-bold text-sm transition-all ${activeTab === 'LOGS' ? 'bg-indigo-600 text-white shadow-md' : 'text-slate-500 hover:text-slate-700 hover:bg-slate-50'}`}
        >
          Quality Logs
        </button>
        <button
          onClick={() => setActiveTab('TRACEABILITY')}
          className={`px-6 py-2.5 rounded-xl font-bold text-sm transition-all ${activeTab === 'TRACEABILITY' ? 'bg-indigo-600 text-white shadow-md' : 'text-slate-500 hover:text-slate-700 hover:bg-slate-50'}`}
        >
          Batch Traceability
        </button>
      </div>

      {activeTab === 'LOGS' ? (
        <div className="space-y-4">
          <div className="flex flex-col md:flex-row justify-between gap-4">
            <input
              type="text"
              placeholder="Search logs by batch, product, or inspector..."
              value={searchTerm}
              onChange={e => setSearchTerm(e.target.value)}
              className="w-full md:w-96 p-3 border border-slate-200 rounded-2xl text-sm font-bold bg-white outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-200 transition-all"
            />
            <button
              onClick={() => {
                setEditingLog({
                  date: new Date().toISOString().split('T')[0],
                  inspector: data.currentUser?.username || '',
                  status: 'Pending'
                });
                setIsLogModalOpen(true);
              }}
              className="px-6 py-3 bg-indigo-600 text-white rounded-2xl font-bold text-sm shadow-md hover:bg-indigo-700 transition-colors whitespace-nowrap"
            >
              + New QC Log
            </button>
          </div>

          <div className="bg-white rounded-3xl border border-slate-200 shadow-sm overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50/80 border-b border-slate-200 text-[10px] uppercase tracking-widest text-slate-400 font-black">
                    <th className="p-4">Date</th>
                    <th className="p-4">Batch No.</th>
                    <th className="p-4">Product</th>
                    <th className="p-4">Inspector</th>
                    <th className="p-4 text-center">Temp (°C)</th>
                    <th className="p-4 text-center">Hygiene</th>
                    <th className="p-4">Status</th>
                    <th className="p-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="text-sm font-medium text-slate-700 divide-y divide-slate-100">
                  {filteredLogs.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="p-8 text-center text-slate-500">
                        No quality logs found.
                      </td>
                    </tr>
                  ) : (
                    filteredLogs.map(log => (
                      <tr key={log.id} className="hover:bg-slate-50/50 transition-colors">
                        <td className="p-4">{new Date(log.date).toLocaleDateString()}</td>
                        <td className="p-4 font-mono text-xs">{log.batchNumber}</td>
                        <td className="p-4 font-bold text-slate-800">{log.productName}</td>
                        <td className="p-4">{log.inspector}</td>
                        <td className="p-4 text-center">{log.temperature ?? '-'}</td>
                        <td className="p-4 text-center">
                          {log.hygieneRating ? (
                            <div className="flex items-center justify-center gap-1 text-amber-400">
                              {log.hygieneRating} <svg className="w-3 h-3 fill-current" viewBox="0 0 20 20"><path d="M9.049 2.927c.3-.921 1.603-.921 1.902 0l1.07 3.292a1 1 0 00.95.69h3.462c.969 0 1.371 1.24.588 1.81l-2.8 2.034a1 1 0 00-.364 1.118l1.07 3.292c.3.921-.755 1.688-1.54 1.118l-2.8-2.034a1 1 0 00-1.175 0l-2.8 2.034c-.784.57-1.838-.197-1.539-1.118l1.07-3.292a1 1 0 00-.364-1.118L2.98 8.72c-.783-.57-.38-1.81.588-1.81h3.461a1 1 0 00.951-.69l1.07-3.292z" /></svg>
                            </div>
                          ) : '-'}
                        </td>
                        <td className="p-4">
                          <span className={`px-2.5 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider ${
                            log.status === 'Pass' ? 'bg-emerald-100 text-emerald-700' :
                            log.status === 'Fail' ? 'bg-rose-100 text-rose-700' :
                            'bg-amber-100 text-amber-700'
                          }`}>
                            {log.status}
                          </span>
                        </td>
                        <td className="p-4 text-right">
                          <div className="flex justify-end gap-2">
                            <button onClick={() => { setEditingLog(log); setIsLogModalOpen(true); }} className="p-2 text-slate-400 hover:text-indigo-600 transition-colors bg-slate-50 hover:bg-indigo-50 rounded-lg">
                              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" /></svg>
                            </button>
                            <button onClick={() => handleDeleteLog(log.id)} className="p-2 text-slate-400 hover:text-rose-600 transition-colors bg-slate-50 hover:bg-rose-50 rounded-lg">
                              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" /></svg>
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ) : (
        <div className="space-y-6">
          <div className="bg-white p-6 rounded-3xl border border-slate-200 shadow-sm flex flex-col md:flex-row gap-4 items-end">
            <div className="flex-1 w-full">
              <label className="block text-xs font-black text-slate-400 uppercase tracking-widest mb-2">Search Batch Number</label>
              <input
                type="text"
                placeholder="Enter batch number (e.g., BATCH-123)..."
                value={traceSearch}
                onChange={e => setTraceSearch(e.target.value)}
                onKeyDown={e => e.key === 'Enter' && handleTrace()}
                className="w-full p-3 border border-slate-200 rounded-2xl text-sm font-bold bg-slate-50 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-200 transition-all uppercase"
              />
            </div>
            <button
              onClick={handleTrace}
              className="px-8 py-3 bg-indigo-600 text-white rounded-2xl font-bold text-sm shadow-md hover:bg-indigo-700 transition-colors"
            >
              Trace
            </button>
          </div>

          {traceResult.product && traceResult.batch && (
            <div className="bg-white p-8 rounded-3xl border border-slate-200 shadow-sm animate-in fade-in slide-in-from-bottom-4">
              <h3 className="text-xl font-black text-slate-800 mb-6 flex items-center gap-2">
                <svg className="w-6 h-6 text-indigo-600" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" /></svg>
                Traceability Report
              </h3>
              
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
                <div className="p-4 bg-slate-50 rounded-2xl border border-slate-100">
                  <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1">Batch Number</p>
                  <p className="font-mono font-bold text-slate-800 text-lg">{traceResult.batch.batchNumber}</p>
                </div>
                <div className="p-4 bg-slate-50 rounded-2xl border border-slate-100">
                  <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1">Product</p>
                  <p className="font-bold text-slate-800 text-lg truncate" title={traceResult.product.name}>{traceResult.product.name}</p>
                  <p className="text-xs text-slate-500 font-bold mt-1">SKU: {traceResult.product.code || 'N/A'}</p>
                </div>
                <div className="p-4 bg-slate-50 rounded-2xl border border-slate-100">
                  <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1">Manufacturing Date</p>
                  <p className="font-bold text-slate-800 text-lg">{traceResult.batch.manufacturingDate ? new Date(traceResult.batch.manufacturingDate).toLocaleDateString() : 'N/A'}</p>
                </div>
                <div className="p-4 bg-slate-50 rounded-2xl border border-slate-100">
                  <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1">Expiry Date</p>
                  <p className="font-bold text-slate-800 text-lg">{traceResult.batch.expiryDate ? new Date(traceResult.batch.expiryDate).toLocaleDateString() : 'N/A'}</p>
                </div>
              </div>

              <div className="mt-8">
                <h4 className="text-sm font-black text-slate-800 mb-4 uppercase tracking-widest">QC Logs for this Batch</h4>
                {logs.filter(l => l.batchNumber === traceResult.batch!.batchNumber).length > 0 ? (
                  <div className="space-y-3">
                    {logs.filter(l => l.batchNumber === traceResult.batch!.batchNumber).map(log => (
                       <div key={log.id} className="flex items-center justify-between p-4 bg-white border border-slate-200 rounded-2xl">
                         <div>
                           <p className="font-bold text-slate-800">{new Date(log.date).toLocaleString()}</p>
                           <p className="text-xs text-slate-500 mt-1">Inspector: {log.inspector}</p>
                         </div>
                         <div className="flex gap-4">
                            {log.temperature && <span className="text-xs font-bold text-slate-600 bg-slate-100 px-3 py-1.5 rounded-lg">{log.temperature}°C</span>}
                            <span className={`text-xs font-bold px-3 py-1.5 rounded-lg ${
                                log.status === 'Pass' ? 'bg-emerald-100 text-emerald-700' :
                                log.status === 'Fail' ? 'bg-rose-100 text-rose-700' :
                                'bg-amber-100 text-amber-700'
                              }`}>
                                {log.status}
                            </span>
                         </div>
                       </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-sm text-slate-500 italic">No QC logs found for this batch.</p>
                )}
              </div>
            </div>
          )}

          {traceSearch && !traceResult.product && (
            <div className="p-8 text-center text-slate-500 bg-white border border-slate-200 rounded-3xl">
              No batch found matching "{traceSearch}"
            </div>
          )}
        </div>
      )}

      {/* QC Log Modal */}
      {isLogModalOpen && editingLog && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-sm animate-in fade-in duration-200">
          <div className="bg-white rounded-3xl w-full max-w-lg shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
            <div className="p-6 border-b border-slate-100 bg-slate-50 shrink-0 flex justify-between items-center">
              <h3 className="text-xl font-black text-slate-800">
                {editingLog.id ? 'Edit QC Log' : 'New QC Log'}
              </h3>
              <button onClick={() => setIsLogModalOpen(false)} className="p-2 text-slate-400 hover:text-slate-600 hover:bg-slate-200 rounded-full transition-colors">
                <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" /></svg>
              </button>
            </div>
            
            <div className="p-6 overflow-y-auto flex-1 space-y-4">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1">Date</label>
                  <input
                    type="date"
                    value={editingLog.date}
                    onChange={e => setEditingLog({...editingLog, date: e.target.value})}
                    className="w-full p-3 border border-slate-200 rounded-xl text-sm font-bold bg-slate-50 outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1">Inspector</label>
                  <input
                    type="text"
                    value={editingLog.inspector}
                    onChange={e => setEditingLog({...editingLog, inspector: e.target.value})}
                    className="w-full p-3 border border-slate-200 rounded-xl text-sm font-bold bg-slate-50 outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1">Product <span className="text-rose-500">*</span></label>
                <select
                  value={editingLog.productId || ''}
                  onChange={e => setEditingLog({...editingLog, productId: e.target.value, batchNumber: ''})}
                  className="w-full p-3 border border-slate-200 rounded-xl text-sm font-bold bg-slate-50 outline-none"
                >
                  <option value="">Select Product...</option>
                  {data.products.map(p => (
                    <option key={p.id} value={p.id}>{p.name}</option>
                  ))}
                </select>
              </div>

              {editingLog.productId && (
                <div>
                  <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1">Batch Number <span className="text-rose-500">*</span></label>
                  <select
                    value={editingLog.batchNumber || ''}
                    onChange={e => setEditingLog({...editingLog, batchNumber: e.target.value})}
                    className="w-full p-3 border border-slate-200 rounded-xl text-sm font-bold bg-slate-50 outline-none"
                  >
                    <option value="">Select Batch...</option>
                    {(data.products.find(p => p.id === editingLog.productId)?.batches || []).map(b => (
                      <option key={b.batchNumber} value={b.batchNumber}>{b.batchNumber} ({b.quantity} remaining)</option>
                    ))}
                  </select>
                </div>
              )}

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1">Temp (°C)</label>
                  <input
                    type="number"
                    step="0.1"
                    value={editingLog.temperature || ''}
                    onChange={e => setEditingLog({...editingLog, temperature: parseFloat(e.target.value) || undefined})}
                    className="w-full p-3 border border-slate-200 rounded-xl text-sm font-bold bg-slate-50 outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1">Hygiene (1-5)</label>
                  <input
                    type="number"
                    min="1" max="5"
                    value={editingLog.hygieneRating || ''}
                    onChange={e => setEditingLog({...editingLog, hygieneRating: parseInt(e.target.value) || undefined})}
                    className="w-full p-3 border border-slate-200 rounded-xl text-sm font-bold bg-slate-50 outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1">Status</label>
                <select
                  value={editingLog.status || 'Pending'}
                  onChange={e => setEditingLog({...editingLog, status: e.target.value as any})}
                  className="w-full p-3 border border-slate-200 rounded-xl text-sm font-bold bg-slate-50 outline-none"
                >
                  <option value="Pending">Pending</option>
                  <option value="Pass">Pass</option>
                  <option value="Fail">Fail</option>
                </select>
              </div>

              <div>
                <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1">Notes</label>
                <textarea
                  value={editingLog.notes || ''}
                  onChange={e => setEditingLog({...editingLog, notes: e.target.value})}
                  className="w-full p-3 border border-slate-200 rounded-xl text-sm font-bold bg-slate-50 outline-none resize-none"
                  rows={3}
                ></textarea>
              </div>
            </div>

            <div className="p-6 border-t border-slate-100 bg-slate-50 flex gap-3 shrink-0">
              <button
                onClick={() => setIsLogModalOpen(false)}
                className="flex-1 px-4 py-3 rounded-xl font-bold text-sm text-slate-600 bg-white border border-slate-200 hover:bg-slate-100 transition-colors"
              >
                Cancel
              </button>
              <button
                onClick={handleSaveLog}
                className="flex-1 px-4 py-3 rounded-xl font-bold text-sm text-white bg-indigo-600 shadow-md hover:bg-indigo-700 transition-colors"
              >
                Save Log
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default QualityControl;
