import React, { useState, useEffect } from 'react';
import { NavigationTab } from '../types';

interface SidebarEditorModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentOrder: NavigationTab[];
  defaultOrder: NavigationTab[];
  onSave: (newOrder: NavigationTab[]) => void;
  availableItems: { id: NavigationTab; label: string; icon: React.ReactNode }[];
}

export const SidebarEditorModal: React.FC<SidebarEditorModalProps> = ({ isOpen, onClose, currentOrder, defaultOrder, onSave, availableItems }) => {
  const [order, setOrder] = useState<NavigationTab[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [draggedIdx, setDraggedIdx] = useState<number | null>(null);

  useEffect(() => {
    if (isOpen) {
      setOrder(currentOrder.length > 0 ? currentOrder : defaultOrder);
      setSearchQuery('');
      setDraggedIdx(null);
    }
  }, [isOpen, currentOrder, defaultOrder]);

  if (!isOpen) return null;

  const moveItem = (index: number, direction: 'up' | 'down') => {
    if ((direction === 'up' && index === 0) || (direction === 'down' && index === order.length - 1)) return;
    const newOrder = [...order];
    const swapIndex = direction === 'up' ? index - 1 : index + 1;
    [newOrder[index], newOrder[swapIndex]] = [newOrder[swapIndex], newOrder[index]];
    setOrder(newOrder);
  };

  const moveItemToExtremity = (index: number, position: 'top' | 'bottom') => {
    const newOrder = [...order];
    const [item] = newOrder.splice(index, 1);
    if (position === 'top') {
      newOrder.unshift(item);
    } else {
      newOrder.push(item);
    }
    setOrder(newOrder);
  };

  const handleDragStart = (e: React.DragEvent, index: number) => {
    setDraggedIdx(index);
    e.dataTransfer.effectAllowed = 'move';
  };

  const handleDragOver = (e: React.DragEvent, index: number) => {
    e.preventDefault();
    if (draggedIdx === null || draggedIdx === index) return;
    const newOrder = [...order];
    const [draggedItem] = newOrder.splice(draggedIdx, 1);
    newOrder.splice(index, 0, draggedItem);
    setDraggedIdx(index);
    setOrder(newOrder);
  };

  const handleDragEnd = () => {
    setDraggedIdx(null);
  };

  const handleApplyPreset = (preset: 'default' | 'billing' | 'inventory' | 'manufacturing') => {
    if (preset === 'billing') {
      const billingPriority: NavigationTab[] = [
        NavigationTab.Dashboard, NavigationTab.Sales, NavigationTab.Invoices, NavigationTab.Customers, NavigationTab.AIAssistant, NavigationTab.Expenses, NavigationTab.FutureOrders, NavigationTab.Reports
      ];
      const remaining = defaultOrder.filter(id => !billingPriority.includes(id));
      setOrder([...billingPriority, ...remaining]);
    } else if (preset === 'inventory') {
      const inventoryPriority: NavigationTab[] = [
        NavigationTab.Dashboard, NavigationTab.Inventory, NavigationTab.Products, NavigationTab.BarcodeManager, NavigationTab.Warehouses, NavigationTab.Suppliers, NavigationTab.Purchases, NavigationTab.QualityControl
      ];
      const remaining = defaultOrder.filter(id => !inventoryPriority.includes(id));
      setOrder([...inventoryPriority, ...remaining]);
    } else if (preset === 'manufacturing') {
      const manufacturingPriority: NavigationTab[] = [
        NavigationTab.Dashboard, NavigationTab.Manufacturing, NavigationTab.QualityControl, NavigationTab.Equipment, NavigationTab.Inventory, NavigationTab.Products, NavigationTab.Warehouses, NavigationTab.Reports
      ];
      const remaining = defaultOrder.filter(id => !manufacturingPriority.includes(id));
      setOrder([...manufacturingPriority, ...remaining]);
    } else {
      setOrder(defaultOrder);
    }
  };

  const handleSave = () => {
    onSave(order);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-3 sm:p-4 bg-slate-900/60 backdrop-blur-sm animate-in fade-in duration-200">
      <div className="bg-white w-full max-w-lg rounded-2xl sm:rounded-3xl shadow-2xl overflow-hidden animate-in zoom-in-95 duration-200 flex flex-col max-h-[90vh]">
        
        {/* Modal Header */}
        <div className="bg-indigo-600 px-5 sm:px-6 py-4 text-white flex justify-between items-center shrink-0">
          <div>
            <h3 className="text-base sm:text-lg font-black uppercase tracking-tight">Arrange Side Menu</h3>
            <p className="text-[9px] sm:text-[10px] text-indigo-100 uppercase tracking-widest font-bold mt-0.5">Drag, tap preset, or move items to customize</p>
          </div>
          <button onClick={onClose} className="p-2 hover:bg-white/10 rounded-xl transition-colors active:scale-95">
            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M6 18L18 6M6 6l12 12" /></svg>
          </button>
        </div>

        {/* Preset Layout Quick Selector & Search */}
        <div className="p-3 sm:p-4 bg-slate-100 border-b border-slate-200 space-y-3 shrink-0">
          <div>
            <span className="text-[9px] font-black text-slate-500 uppercase tracking-widest block mb-1.5">⚡ Smart Layout Presets</span>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
              <button onClick={() => handleApplyPreset('default')} className="px-2.5 py-2 bg-white hover:bg-indigo-50 border border-slate-200 hover:border-indigo-300 rounded-xl text-[9px] font-black uppercase tracking-wider text-slate-700 transition-all text-center active:scale-95">
                ⚡ Default
              </button>
              <button onClick={() => handleApplyPreset('billing')} className="px-2.5 py-2 bg-white hover:bg-emerald-50 border border-slate-200 hover:border-emerald-300 rounded-xl text-[9px] font-black uppercase tracking-wider text-slate-700 transition-all text-center active:scale-95">
                💰 Billing
              </button>
              <button onClick={() => handleApplyPreset('inventory')} className="px-2.5 py-2 bg-white hover:bg-amber-50 border border-slate-200 hover:border-amber-300 rounded-xl text-[9px] font-black uppercase tracking-wider text-slate-700 transition-all text-center active:scale-95">
                📦 Stock
              </button>
              <button onClick={() => handleApplyPreset('manufacturing')} className="px-2.5 py-2 bg-white hover:bg-purple-50 border border-slate-200 hover:border-purple-300 rounded-xl text-[9px] font-black uppercase tracking-wider text-slate-700 transition-all text-center active:scale-95">
                🏭 Factory
              </button>
            </div>
          </div>

          {/* Quick Filter Search */}
          <div className="relative">
            <input 
              type="text"
              placeholder="Search menu items..."
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              className="w-full pl-9 pr-4 py-2 bg-white border border-slate-200 rounded-xl text-xs font-semibold text-slate-700 outline-none focus:ring-2 focus:ring-indigo-500"
            />
            <svg className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
            </svg>
            {searchQuery && (
              <button onClick={() => setSearchQuery('')} className="absolute right-3 top-2.5 text-xs text-slate-400 hover:text-slate-600 font-bold">
                ✕
              </button>
            )}
          </div>
        </div>
        
        {/* Reorderable List */}
        <div className="p-3 sm:p-4 overflow-y-auto flex-1 bg-slate-50 space-y-2 no-scrollbar">
          {order.map((tabId, index) => {
            const item = availableItems.find(i => i.id === tabId);
            if (!item) return null;
            if (searchQuery && !item.label.toLowerCase().includes(searchQuery.toLowerCase())) return null;

            const isDragging = draggedIdx === index;

            return (
              <div 
                key={tabId} 
                draggable
                onDragStart={(e) => handleDragStart(e, index)}
                onDragOver={(e) => handleDragOver(e, index)}
                onDragEnd={handleDragEnd}
                className={`flex items-center justify-between bg-white p-2.5 sm:p-3 rounded-2xl border transition-all ${
                  isDragging ? 'border-indigo-500 bg-indigo-50/50 shadow-md scale-[0.99]' : 'border-slate-200/80 shadow-xs hover:border-slate-300'
                }`}
              >
                <div className="flex items-center space-x-2.5 sm:space-x-3 text-slate-700 min-w-0 flex-1">
                  {/* Drag Grip Handle */}
                  <div className="cursor-grab active:cursor-grabbing text-slate-300 hover:text-slate-500 p-1 shrink-0">
                    <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 24 24">
                      <path d="M9 3a2 2 0 1 1-4 0 2 2 0 0 1 4 0zm0 6a2 2 0 1 1-4 0 2 2 0 0 1 4 0zm0 6a2 2 0 1 1-4 0 2 2 0 0 1 4 0zm0 6a2 2 0 1 1-4 0 2 2 0 0 1 4 0zm10-18a2 2 0 1 1-4 0 2 2 0 0 1 4 0zm0 6a2 2 0 1 1-4 0 2 2 0 0 1 4 0zm0 6a2 2 0 1 1-4 0 2 2 0 0 1 4 0zm0 6a2 2 0 1 1-4 0 2 2 0 0 1 4 0z" />
                    </svg>
                  </div>

                  {/* Index Pill */}
                  <span className="w-5 h-5 rounded-full bg-slate-100 text-slate-500 text-[10px] font-black flex items-center justify-center shrink-0">
                    {index + 1}
                  </span>

                  <span className="text-slate-500 shrink-0">{item.icon}</span>
                  <span className="font-bold text-xs sm:text-sm text-slate-800 truncate">{item.label}</span>
                </div>

                {/* Direct Action Controls */}
                <div className="flex items-center space-x-1 shrink-0 ml-2">
                  <button 
                    onClick={() => moveItemToExtremity(index, 'top')}
                    disabled={index === 0}
                    title="Send to Top"
                    className="px-2 py-1.5 rounded-lg text-[10px] font-black text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 disabled:opacity-20 disabled:hover:bg-transparent transition-all active:scale-95"
                  >
                    Top
                  </button>

                  <button 
                    onClick={() => moveItem(index, 'up')}
                    disabled={index === 0}
                    title="Move Up"
                    className="p-1.5 rounded-lg text-slate-500 hover:text-indigo-600 hover:bg-indigo-50 disabled:opacity-20 disabled:hover:bg-transparent transition-all active:scale-95"
                  >
                    <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M5 15l7-7 7 7" /></svg>
                  </button>

                  <button 
                    onClick={() => moveItem(index, 'down')}
                    disabled={index === order.length - 1}
                    title="Move Down"
                    className="p-1.5 rounded-lg text-slate-500 hover:text-indigo-600 hover:bg-indigo-50 disabled:opacity-20 disabled:hover:bg-transparent transition-all active:scale-95"
                  >
                    <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M19 9l-7 7-7-7" /></svg>
                  </button>

                  <button 
                    onClick={() => moveItemToExtremity(index, 'bottom')}
                    disabled={index === order.length - 1}
                    title="Send to Bottom"
                    className="px-2 py-1.5 rounded-lg text-[10px] font-black text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 disabled:opacity-20 disabled:hover:bg-transparent transition-all active:scale-95"
                  >
                    Bottom
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        {/* Footer buttons */}
        <div className="p-3 sm:p-4 bg-white border-t border-slate-200 flex gap-2 sm:gap-3 shrink-0">
          <button 
            type="button" 
            onClick={() => setOrder(defaultOrder)} 
            className="px-3 sm:px-4 py-2.5 border border-slate-200 text-slate-600 text-xs font-bold rounded-xl hover:bg-slate-50 transition-colors active:scale-95"
          >
            Reset
          </button>
          <button 
            type="button" 
            onClick={onClose} 
            className="flex-1 px-3 sm:px-4 py-2.5 border border-slate-200 text-slate-600 text-xs font-bold rounded-xl hover:bg-slate-50 transition-colors active:scale-95"
          >
            Cancel
          </button>
          <button 
            type="button" 
            onClick={handleSave} 
            className="flex-1 px-4 py-2.5 bg-indigo-600 text-white text-xs font-bold rounded-xl shadow-md hover:bg-indigo-700 transition-colors active:scale-95"
          >
            Save Order
          </button>
        </div>
      </div>
    </div>
  );
};

