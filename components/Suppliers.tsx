import React, { useState, useMemo } from 'react';
import { Supplier, AppData, PaymentMethod } from '../types';
import { IconTrash, IconEdit, IconPhone, IconMail, IconUser } from './Icons';

interface SuppliersProps {
  data: AppData;
  updateData: (newData: Partial<AppData>) => void;
}

export const Suppliers: React.FC<SuppliersProps> = ({ data, updateData }) => {
  const [showAddForm, setShowAddForm] = useState(false);
  const [editingSupplier, setEditingSupplier] = useState<Supplier | null>(null);
  const [paySupplier, setPaySupplier] = useState<Supplier | null>(null);
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState<PaymentMethod>('Cash');
  const [payNotes, setPayNotes] = useState('');
  
  const [searchTerm, setSearchTerm] = useState('');
  const [onlyPendingFilter, setOnlyPendingFilter] = useState(false);
  
  const [formData, setFormData] = useState<Partial<Supplier>>({
    name: '',
    phone: '',
    email: '',
    address: '',
    gst: '',
    pendingBalance: 0
  });

  const suppliers = data.suppliers || [];

  const totalPendingPayables = useMemo(() => {
    return suppliers.reduce((sum, s) => sum + (s.pendingBalance || 0), 0);
  }, [suppliers]);

  const filteredSuppliers = useMemo(() => {
    return suppliers.filter(s => {
      const searchLower = searchTerm.toLowerCase();
      const matchesSearch = s.name.toLowerCase().includes(searchLower) ||
        s.phone.includes(searchTerm) ||
        (s.gst && s.gst.toLowerCase().includes(searchLower)) ||
        (s.email && s.email.toLowerCase().includes(searchLower));
      
      const matchesPending = onlyPendingFilter ? (s.pendingBalance > 0) : true;
      return matchesSearch && matchesPending;
    });
  }, [suppliers, searchTerm, onlyPendingFilter]);

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.name || !formData.phone) return;

    if (editingSupplier) {
      const updated = suppliers.map(s => 
        s.id === editingSupplier.id ? { ...s, ...formData } as Supplier : s
      );
      updateData({ suppliers: updated });
    } else {
      const newSupplier: Supplier = {
        id: 'supp_' + Date.now().toString(),
        name: formData.name,
        phone: formData.phone,
        email: formData.email,
        address: formData.address,
        gst: formData.gst,
        pendingBalance: Number(formData.pendingBalance) || 0,
        createdAt: new Date().toISOString()
      };
      updateData({ suppliers: [newSupplier, ...suppliers] });
    }

    setFormData({ name: '', phone: '', email: '', address: '', gst: '', pendingBalance: 0 });
    setShowAddForm(false);
    setEditingSupplier(null);
  };

  const handleRecordPayout = (e: React.FormEvent) => {
    e.preventDefault();
    if (!paySupplier) return;
    const amount = Number(payAmount);
    if (!amount || amount <= 0) return;

    const updatedSuppliers = suppliers.map(s => {
      if (s.id === paySupplier.id) {
        return {
          ...s,
          pendingBalance: Math.max(0, (s.pendingBalance || 0) - amount)
        };
      }
      return s;
    });

    updateData({ suppliers: updatedSuppliers });
    alert(`Payment payout of ₹${amount.toLocaleString()} recorded for ${paySupplier.name}.`);
    setPaySupplier(null);
    setPayAmount('');
    setPayNotes('');
  };

  const handleDelete = (id: string) => {
    if (confirm('Are you sure you want to delete this supplier?')) {
      updateData({ suppliers: suppliers.filter(s => s.id !== id) });
    }
  };

  const startEdit = (supplier: Supplier) => {
    setEditingSupplier(supplier);
    setFormData(supplier);
    setShowAddForm(true);
  };

  return (
    <div className="space-y-6">
      {/* Top Header & Metrics */}
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 bg-white dark:bg-slate-800 p-6 rounded-3xl border border-slate-200 dark:border-slate-700 shadow-sm">
        <div>
          <h2 className="text-2xl font-black text-slate-800 dark:text-white uppercase tracking-tight">Suppliers & Accounts Payable</h2>
          <p className="text-xs font-bold text-slate-500 dark:text-slate-400 mt-0.5">Manage vendor directory, purchasing balances, and payout clearances</p>
        </div>
        <div className="flex items-center gap-3">
          <div className="px-4 py-2 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/50 rounded-2xl flex flex-col items-end">
            <span className="text-[9px] font-black uppercase tracking-widest text-rose-600 dark:text-rose-400">Total Pending Payables</span>
            <span className="text-lg font-black text-rose-700 dark:text-rose-300">₹{totalPendingPayables.toLocaleString()}</span>
          </div>
          <button
            onClick={() => {
              setEditingSupplier(null);
              setFormData({ name: '', phone: '', email: '', address: '', gst: '', pendingBalance: 0 });
              setShowAddForm(!showAddForm);
            }}
            className="bg-indigo-600 hover:bg-indigo-700 text-white px-5 py-2.5 rounded-2xl text-xs font-black uppercase tracking-wider transition-colors shadow-md"
          >
            {showAddForm ? 'Cancel' : '+ Add Supplier'}
          </button>
        </div>
      </div>

      {/* Filter & Search Bar */}
      <div className="flex flex-col sm:flex-row items-center justify-between gap-4 bg-white dark:bg-slate-800 p-4 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-sm">
        <div className="relative w-full sm:w-80">
          <svg className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" /></svg>
          <input
            type="text"
            placeholder="Search suppliers by name, phone, GST..."
            value={searchTerm}
            onChange={e => setSearchTerm(e.target.value)}
            className="w-full pl-9 pr-4 py-2 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-bold outline-none focus:ring-2 focus:ring-indigo-500"
          />
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={() => setOnlyPendingFilter(!onlyPendingFilter)}
            className={`px-4 py-2 rounded-xl text-[10px] font-black uppercase tracking-widest transition-all ${
              onlyPendingFilter 
                ? 'bg-rose-600 text-white shadow-md' 
                : 'bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-200'
            }`}
          >
            {onlyPendingFilter ? 'Showing Pending Dues Only (Active)' : 'Filter: Show Pending Dues Only'}
          </button>
        </div>
      </div>

      {showAddForm && (
        <div className="bg-white dark:bg-slate-800 p-6 rounded-2xl shadow-sm border border-slate-200 dark:border-slate-700">
          <h3 className="text-lg font-bold mb-4">{editingSupplier ? 'Edit Supplier' : 'New Supplier'}</h3>
          <form onSubmit={handleSave} className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">Name *</label>
              <input required type="text" value={formData.name} onChange={e => setFormData({...formData, name: e.target.value})} className="w-full p-2 border rounded-xl dark:bg-slate-900 dark:border-slate-700 dark:text-white" />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">Phone *</label>
              <input required type="tel" value={formData.phone} onChange={e => setFormData({...formData, phone: e.target.value})} className="w-full p-2 border rounded-xl dark:bg-slate-900 dark:border-slate-700 dark:text-white" />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">Email</label>
              <input type="email" value={formData.email || ''} onChange={e => setFormData({...formData, email: e.target.value})} className="w-full p-2 border rounded-xl dark:bg-slate-900 dark:border-slate-700 dark:text-white" />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">GSTIN</label>
              <input type="text" value={formData.gst || ''} onChange={e => setFormData({...formData, gst: e.target.value})} className="w-full p-2 border rounded-xl dark:bg-slate-900 dark:border-slate-700 dark:text-white" />
            </div>
            <div className="md:col-span-2">
              <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">Address</label>
              <textarea value={formData.address || ''} onChange={e => setFormData({...formData, address: e.target.value})} className="w-full p-2 border rounded-xl dark:bg-slate-900 dark:border-slate-700 dark:text-white" rows={2}></textarea>
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">Opening Pending Balance (₹)</label>
              <input type="number" value={formData.pendingBalance} onChange={e => setFormData({...formData, pendingBalance: Number(e.target.value)})} className="w-full p-2 border rounded-xl dark:bg-slate-900 dark:border-slate-700 dark:text-white" />
            </div>
            <div className="md:col-span-2 flex justify-end">
              <button type="submit" className="bg-indigo-600 text-white px-6 py-2 rounded-xl font-bold hover:bg-indigo-700">
                {editingSupplier ? 'Update Supplier' : 'Save Supplier'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Pay / Clear Dues Modal */}
      {paySupplier && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-800 rounded-3xl p-6 w-full max-w-md shadow-2xl border border-slate-200 dark:border-slate-700 animate-in zoom-in-95">
            <div className="flex justify-between items-center mb-4 pb-3 border-b border-slate-100 dark:border-slate-700">
              <div>
                <h3 className="text-lg font-black text-slate-800 dark:text-white uppercase tracking-tight">Record Payment to Supplier</h3>
                <p className="text-xs font-bold text-indigo-600">{paySupplier.name}</p>
              </div>
              <button onClick={() => setPaySupplier(null)} className="text-slate-400 hover:text-slate-600 font-bold text-lg">✕</button>
            </div>

            <form onSubmit={handleRecordPayout} className="space-y-4">
              <div className="bg-rose-50 dark:bg-rose-950/40 p-3 rounded-2xl border border-rose-100 dark:border-rose-900/50 flex justify-between items-center">
                <span className="text-xs font-bold text-rose-700 dark:text-rose-300 uppercase tracking-wider">Current Pending Due:</span>
                <span className="text-base font-black text-rose-700 dark:text-rose-300">₹{paySupplier.pendingBalance?.toLocaleString() || 0}</span>
              </div>

              <div>
                <label className="block text-[10px] font-black uppercase text-slate-400 tracking-widest mb-1">Amount Paid (₹) *</label>
                <input
                  type="number"
                  required
                  min="1"
                  max={paySupplier.pendingBalance || 99999999}
                  value={payAmount}
                  onChange={e => setPayAmount(e.target.value)}
                  placeholder="e.g. 5000"
                  className="w-full p-3 border border-slate-200 dark:border-slate-700 rounded-xl font-black text-lg text-emerald-600 dark:bg-slate-900 outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              <div>
                <label className="block text-[10px] font-black uppercase text-slate-400 tracking-widest mb-1">Payment Method</label>
                <select
                  value={payMethod}
                  onChange={e => setPayMethod(e.target.value as PaymentMethod)}
                  className="w-full p-3 border border-slate-200 dark:border-slate-700 rounded-xl font-bold text-sm dark:bg-slate-900 outline-none"
                >
                  <option value="Cash">Cash</option>
                  <option value="UPI">UPI</option>
                  <option value="Cheque">Cheque / Bank Transfer</option>
                  <option value="Other">Other</option>
                </select>
              </div>

              <div>
                <label className="block text-[10px] font-black uppercase text-slate-400 tracking-widest mb-1">Notes / Ref #</label>
                <input
                  type="text"
                  value={payNotes}
                  onChange={e => setPayNotes(e.target.value)}
                  placeholder="Optional reference number or notes..."
                  className="w-full p-3 border border-slate-200 dark:border-slate-700 rounded-xl font-medium text-xs dark:bg-slate-900 outline-none"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setPaySupplier(null)}
                  className="px-4 py-2.5 bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300 rounded-xl text-xs font-bold hover:bg-slate-200"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-6 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-black uppercase tracking-wider shadow-lg transition-all"
                >
                  Confirm Payout
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Grid of Suppliers */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {filteredSuppliers.map(supplier => (
          <div key={supplier.id} className="bg-white dark:bg-slate-800 p-5 rounded-2xl shadow-sm border border-slate-200 dark:border-slate-700 flex flex-col justify-between hover:shadow-md transition-shadow">
            <div>
              <div className="flex justify-between items-start mb-2">
                <h3 className="font-bold text-lg text-slate-800 dark:text-white uppercase tracking-tight">{supplier.name}</h3>
                <span className={`px-2.5 py-1 rounded-xl text-xs font-black ${supplier.pendingBalance > 0 ? 'bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-400' : 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-400'}`}>
                  ₹{supplier.pendingBalance.toLocaleString()}
                </span>
              </div>
              <div className="space-y-1 text-sm text-slate-600 dark:text-slate-400">
                <p className="flex items-center gap-2"><IconPhone /> {supplier.phone}</p>
                {supplier.email && <p className="flex items-center gap-2"><IconMail /> {supplier.email}</p>}
                {supplier.gst && <p className="text-xs mt-2"><span className="font-semibold">GST:</span> {supplier.gst}</p>}
              </div>
            </div>
            
            <div className="mt-4 pt-4 border-t border-slate-100 dark:border-slate-700 flex items-center justify-between gap-2">
              {supplier.pendingBalance > 0 ? (
                <button
                  onClick={() => {
                    setPaySupplier(supplier);
                    setPayAmount(String(supplier.pendingBalance));
                  }}
                  className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-[10px] font-black uppercase tracking-wider transition-colors shadow-sm"
                >
                  Settle Payment
                </button>
              ) : (
                <span className="text-[10px] font-black text-emerald-600 dark:text-emerald-400 uppercase tracking-wider">No Dues Outstanding</span>
              )}

              <div className="flex items-center gap-1">
                <button onClick={() => startEdit(supplier)} className="p-2 text-indigo-600 bg-indigo-50 hover:bg-indigo-100 rounded-lg dark:bg-indigo-900/30 dark:hover:bg-indigo-900/50" title="Edit Supplier">
                  <IconEdit />
                </button>
                <button onClick={() => handleDelete(supplier.id)} className="p-2 text-rose-600 bg-rose-50 hover:bg-rose-100 rounded-lg dark:bg-rose-900/30 dark:hover:bg-rose-900/50" title="Delete Supplier">
                  <IconTrash />
                </button>
              </div>
            </div>
          </div>
        ))}
        {filteredSuppliers.length === 0 && !showAddForm && (
          <div className="col-span-full py-12 text-center text-slate-500 font-bold uppercase text-xs">
            No matching suppliers found.
          </div>
        )}
      </div>
    </div>
  );
};
