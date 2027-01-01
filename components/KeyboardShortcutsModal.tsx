import React from 'react';
import { NavigationTab } from '../types';

export interface ShortcutDefinition {
  keyCombo: string[];
  label: string;
  tab?: NavigationTab;
  category: 'Navigation' | 'Actions & Tools' | 'General';
  description?: string;
}

export const SHORTCUT_LIST: ShortcutDefinition[] = [
  { keyCombo: ['Ctrl', '1'], label: 'Dashboard', tab: NavigationTab.Dashboard, category: 'Navigation' },
  { keyCombo: ['Ctrl', '2'], label: 'Customers', tab: NavigationTab.Customers, category: 'Navigation' },
  { keyCombo: ['Ctrl', '3'], label: 'Suppliers', tab: NavigationTab.Suppliers, category: 'Navigation' },
  { keyCombo: ['Ctrl', '4'], label: 'Products', tab: NavigationTab.Products, category: 'Navigation' },
  { keyCombo: ['Ctrl', '5'], label: 'Inventory', tab: NavigationTab.Inventory, category: 'Navigation' },
  { keyCombo: ['Ctrl', '6'], label: 'Purchases', tab: NavigationTab.Purchases, category: 'Navigation' },
  { keyCombo: ['Ctrl', '7'], label: 'Billing / Sales', tab: NavigationTab.Sales, category: 'Navigation' },
  { keyCombo: ['Ctrl', '8'], label: 'Invoices', tab: NavigationTab.Invoices, category: 'Navigation' },
  { keyCombo: ['Ctrl', '9'], label: 'Reports', tab: NavigationTab.Reports, category: 'Navigation' },
  { keyCombo: ['Ctrl', '0'], label: 'Settings', tab: NavigationTab.Settings, category: 'Navigation' },
  
  { keyCombo: ['Ctrl', 'Shift', 'E'], label: 'Expenses', tab: NavigationTab.Expenses, category: 'Navigation' },
  { keyCombo: ['Ctrl', 'Shift', 'F'], label: 'Future Orders', tab: NavigationTab.FutureOrders, category: 'Navigation' },
  { keyCombo: ['Ctrl', 'Shift', 'M'], label: 'Manufacturing', tab: NavigationTab.Manufacturing, category: 'Navigation' },
  { keyCombo: ['Ctrl', 'Shift', 'B'], label: 'Barcode Manager', tab: NavigationTab.BarcodeManager, category: 'Navigation' },
  { keyCombo: ['Ctrl', 'Shift', 'L'], label: 'Employees', tab: NavigationTab.Employees, category: 'Navigation' },
  { keyCombo: ['Ctrl', 'Shift', 'A'], label: 'AI Analyst', tab: NavigationTab.AIAssistant, category: 'Navigation' },
  { keyCombo: ['Ctrl', 'Shift', 'U'], label: 'Audit Logs', tab: NavigationTab.AuditLogs, category: 'Navigation' },

  { keyCombo: ['Ctrl', 'K'], label: 'Global Quick Search', category: 'Actions & Tools', description: 'Search invoices, clients, products & expenses instantly' },
  { keyCombo: ['Ctrl', '/'], label: 'Toggle Shortcuts Help', category: 'General', description: 'Show or hide this keyboard shortcuts guide' },
  { keyCombo: ['Esc'], label: 'Close Modals & Drawers', category: 'General', description: 'Close active popups or reset quick menus' }
];

interface KeyboardShortcutsModalProps {
  isOpen: boolean;
  onClose: () => void;
  onNavigate?: (tab: NavigationTab) => void;
  activeTab?: NavigationTab;
}

export const KeyboardShortcutsModal: React.FC<KeyboardShortcutsModalProps> = ({
  isOpen,
  onClose,
  onNavigate,
  activeTab
}) => {
  const [filter, setFilter] = React.useState('');

  if (!isOpen) return null;

  const categories = ['Navigation', 'Actions & Tools', 'General'] as const;

  const filteredShortcuts = SHORTCUT_LIST.filter(s =>
    s.label.toLowerCase().includes(filter.toLowerCase()) ||
    s.keyCombo.join('+').toLowerCase().includes(filter.toLowerCase()) ||
    (s.description && s.description.toLowerCase().includes(filter.toLowerCase()))
  );

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-in fade-in duration-200">
      <div className="bg-white w-full max-w-2xl rounded-3xl shadow-2xl overflow-hidden border border-slate-100 flex flex-col max-h-[85vh] animate-in zoom-in-95 duration-200">
        
        {/* Header */}
        <div className="bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 px-8 py-6 text-white flex justify-between items-center border-b border-white/10">
          <div className="flex items-center space-x-3">
            <div className="w-10 h-10 rounded-2xl bg-indigo-500/20 border border-indigo-400/30 flex items-center justify-center text-indigo-300">
              <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 6V4m0 2a2 2 0 100 4m0-4a2 2 0 110 4m-6 8a2 2 0 100-4m0 4a2 2 0 110-4m0 4v2m0-6V4m6 6v10m6-2a2 2 0 100-4m0 4a2 2 0 110-4m0 4v2m0-6V4" />
              </svg>
            </div>
            <div>
              <h3 className="text-xl font-bold tracking-tight">Keyboard Shortcuts</h3>
              <p className="text-xs text-slate-400 font-medium">Quick navigation & power user hotkeys</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 hover:bg-white/10 rounded-full transition-colors text-slate-300 hover:text-white"
          >
            <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        {/* Search bar */}
        <div className="p-4 bg-slate-50 border-b border-slate-200">
          <input
            type="text"
            placeholder="Filter shortcuts (e.g., 'Customers', 'Ctrl+1')..."
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            className="w-full px-4 py-2.5 bg-white border border-slate-200 rounded-2xl text-sm font-medium text-slate-800 placeholder-slate-400 focus:outline-none focus:border-indigo-500 focus:ring-4 focus:ring-indigo-500/10 transition-all"
            autoFocus
          />
        </div>

        {/* Body list */}
        <div className="p-6 overflow-y-auto space-y-6 flex-1">
          {categories.map((cat) => {
            const list = filteredShortcuts.filter(s => s.category === cat);
            if (list.length === 0) return null;

            return (
              <div key={cat}>
                <h4 className="text-[11px] font-black uppercase text-indigo-600 tracking-wider mb-3 flex items-center space-x-2">
                  <span>{cat}</span>
                  <span className="text-slate-300">•</span>
                  <span className="text-slate-400 font-normal">{list.length} shortcuts</span>
                </h4>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                  {list.map((s, idx) => {
                    const isActive = s.tab && activeTab === s.tab;
                    return (
                      <div
                        key={idx}
                        onClick={() => {
                          if (s.tab && onNavigate) {
                            onNavigate(s.tab);
                            onClose();
                          }
                        }}
                        className={`flex items-center justify-between p-3 rounded-2xl border transition-all ${
                          s.tab ? 'cursor-pointer hover:border-indigo-300 hover:bg-indigo-50/50' : 'bg-slate-50/50 border-slate-100'
                        } ${isActive ? 'bg-indigo-50 border-indigo-200 ring-2 ring-indigo-500/20' : 'bg-white border-slate-100'}`}
                      >
                        <div>
                          <p className="text-xs font-bold text-slate-800 flex items-center space-x-1.5">
                            <span>{s.label}</span>
                            {isActive && (
                              <span className="w-2 h-2 rounded-full bg-indigo-600" title="Active Tab" />
                            )}
                          </p>
                          {s.description && (
                            <p className="text-[11px] text-slate-400 mt-0.5">{s.description}</p>
                          )}
                        </div>

                        <div className="flex items-center space-x-1 shrink-0 ml-3">
                          {s.keyCombo.map((k, kIdx) => (
                            <kbd
                              key={kIdx}
                              className="px-2 py-1 bg-slate-100 border border-slate-200 rounded-lg text-[11px] font-mono font-bold text-slate-700 shadow-xs uppercase"
                            >
                              {k}
                            </kbd>
                          ))}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}

          {filteredShortcuts.length === 0 && (
            <div className="text-center py-12 text-slate-400 font-medium">
              No matching shortcuts found.
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="bg-slate-50 px-8 py-4 border-t border-slate-200 flex justify-between items-center text-xs text-slate-500">
          <p>Tip: You can use <kbd className="px-1.5 py-0.5 bg-slate-200 rounded font-mono font-bold text-slate-700">Alt</kbd> instead of <kbd className="px-1.5 py-0.5 bg-slate-200 rounded font-mono font-bold text-slate-700">Ctrl</kbd> if preferred.</p>
          <button
            onClick={onClose}
            className="px-5 py-2 bg-slate-800 hover:bg-slate-900 text-white font-bold rounded-xl transition-all"
          >
            Got it
          </button>
        </div>

      </div>
    </div>
  );
};
