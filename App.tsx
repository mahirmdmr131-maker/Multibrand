import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { AppData, NavigationTab, BusinessInfo, AppTheme, User, Sale } from './types';
import { loadData, saveData, loadDirectoryHandle, saveDirectoryHandle, clearDirectoryHandle, sanitizeBackupData } from './utils/storage';
import SplashScreen from './components/SplashScreen';
import SetupScreen from './components/SetupScreen';
import Login from './components/Login';
import Dashboard from './components/Dashboard';
import Customers from './components/Customers';
import { Suppliers } from './components/Suppliers';
import Products from './components/Products';
import { Inventory } from './components/Inventory';
import { Purchases } from './components/Purchases';
import { Manufacturing } from './components/Manufacturing';
import Sales from './components/Sales';
import Quotations from './components/Quotations';
import FutureOrders from './components/FutureOrders'; 
import Expenses from './components/Expenses';
import Invoices from './components/Invoices';
import Reports from './components/Reports';
import BrandFinance from './components/BrandFinance';
import BrandSettings from './components/BrandSettings';
import Employees from './components/Employees';
import AuditLogViewer from './components/AuditLogViewer';
import { NetworkStatusBar } from './components/NetworkStatusBar';
import Settings from './components/Settings';
import BarcodeManager from './components/BarcodeManager';
import QualityControl from './components/QualityControl';
import EquipmentManager from './components/EquipmentManager';
import WarehouseManager from './components/WarehouseManager';
import Stores from './components/Stores';
import About from './components/About';
import AIAssistant from './components/AIAssistant';
import { IconDashboard, IconCustomers, IconProducts, IconSales, IconFutureOrders, IconExpenses, IconInvoices, IconReports, IconSettings, IconInfo, IconMenu, IconClose, IconEdit, IconSupplier, IconInventory, IconTruck, IconUser } from './components/Icons';
import { GlobalSearch } from './components/GlobalSearch';
import { KeyboardShortcutsModal } from './components/KeyboardShortcutsModal';
import { uploadToDrive, hasAccessToken, initGoogleAuth, getBackupInfo } from './utils/googleDrive';
import { uploadToOneDrive } from './utils/oneDrive';
import { driveBackgroundService } from './services/driveBackgroundService';
import { networkService } from './services/networkService';
import { 
  listenToSales, syncSaleToServer, 
  listenToProducts, syncProductToServer,
  listenToExpenses, syncExpenseToServer,
  listenToCustomers, syncCustomerToServer,
  listenToSuppliers, syncSupplierToServer,
  listenToPurchases, syncPurchaseToServer,
  listenToFutureOrders, syncFutureOrderToServer,
  listenToSettlements, syncSettlementToServer,
  listenToUsers, syncUserToServer,
  listenToRoles, syncRoleToServer,
  deleteEntityFromServer,
  testServerConnection,
  fetchInitialData,
  subscribeToFullSync, subscribeToServerDataReset, resetTransactionalDataAsSuperAdmin, syncBusinessSettingsToServer, registerServerUser, hasAuthToken
} from './services/apiService';
import { account, isAppwriteEnabled } from './appwrite';
import { hasPermission, hasModuleAccess, createAuditLog } from './utils/rbac';
import { PermissionProvider } from './src/context/PermissionContext';
import { BrandProvider, useBrands } from './src/context/BrandContext';

let directoryHandle1: any = null;
let directoryHandle2: any = null;

const AccessRestricted = () => (
  <div className="flex flex-col items-center justify-center py-20 bg-white rounded-3xl border border-slate-200 shadow-sm p-8 text-center max-w-lg mx-auto my-12">
    <div className="w-20 h-20 bg-red-50 text-red-500 rounded-3xl flex items-center justify-center mb-6 shadow-inner">
      <svg className="w-10 h-10" fill="none" viewBox="0 0 24 24" stroke="currentColor">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 15v2m0 0v2m0-2h2m-2 0H8m13 0a9 9 0 11-18 0 9 9 0 0118 0z" />
      </svg>
    </div>
    <h3 className="text-2xl font-black text-slate-800 tracking-tight">Access Restricted</h3>
    <p className="text-slate-500 text-sm mt-2 leading-relaxed">You do not have permission to access this feature.</p>
    <div className="mt-6 px-4 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-400 uppercase tracking-wider">
      Contact your Super Admin or Manager to assign access permissions
    </div>
  </div>
);


import { SidebarEditorModal } from './components/SidebarEditorModal';

const ALL_SIDEBAR_ITEMS = [
  { id: NavigationTab.Dashboard, label: 'Dashboard', icon: <IconDashboard />, permission: 'dashboard.view', shortcutHint: 'Ctrl+1' },
  { id: NavigationTab.Customers, label: 'Customers', icon: <IconCustomers />, permission: 'customers.view', shortcutHint: 'Ctrl+2' },
  { id: NavigationTab.Suppliers, label: 'Suppliers', icon: <IconSupplier />, permission: 'suppliers.view', shortcutHint: 'Ctrl+3' },
  { id: NavigationTab.Products, label: 'Products', icon: <IconProducts />, permission: 'products.view', shortcutHint: 'Ctrl+4' },
  { id: NavigationTab.BarcodeManager, label: 'Barcode Manager', icon: <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v1m6 11h2m-6 0h-2v4m0-11v3m0 0h3m-3 0H9m-3 0h3m-3 0h3m-6 6h6m-6 6h6" /></svg>, permission: 'products.view', shortcutHint: 'Ctrl+Shift+B' },
  { id: NavigationTab.Inventory, label: 'Inventory', icon: <IconInventory />, permission: 'inventory.view', shortcutHint: 'Ctrl+5' },
    { id: NavigationTab.QualityControl, label: 'Quality Control', icon: <IconReports />, permission: 'manufacturing.view', shortcutHint: 'Ctrl+Shift+Q' },
  { id: NavigationTab.Equipment, label: 'Equipment', icon: <IconSettings />, permission: 'manufacturing.view', shortcutHint: 'Ctrl+Shift+T' },
  { id: NavigationTab.Warehouses, label: 'Storage Zones', icon: <IconInventory />, permission: 'inventory.view', shortcutHint: 'Ctrl+Shift+W' },
  { id: NavigationTab.Stores, label: 'Stores', icon: <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 9l1-5h16l1 5M4 9v10a1 1 0 001 1h14a1 1 0 001-1V9M9 20v-6h6v6M3 9a3 3 0 006 0 3 3 0 006 0 3 3 0 006 0" /></svg>, permission: 'inventory.view' },
  { id: NavigationTab.Manufacturing, label: 'Manufacturing', icon: <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19.428 15.428a2 2 0 00-1.022-.547l-2.387-.477a6 6 0 00-3.86.517l-.318.158a6 6 0 01-3.86.517L6.05 15.21a2 2 0 00-1.806.547M8 4h8l-1 1v5.172a2 2 0 00.586 1.414l5 5c1.26 1.26.367 3.414-1.415 3.414H4.828c-1.782 0-2.674-2.154-1.414-3.414l5-5A2 2 0 009 10.172V5L8 4z" /></svg>, permission: 'manufacturing.view', shortcutHint: 'Ctrl+Shift+M' },
  { id: NavigationTab.Purchases, label: 'Purchases', icon: <IconTruck />, permission: 'purchases.view', shortcutHint: 'Ctrl+6' },
  { id: NavigationTab.Sales, label: 'Billing', icon: <IconSales />, permission: 'sales.view', shortcutHint: 'Ctrl+7' },
  { id: NavigationTab.Quotations, label: 'Quotations', icon: <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" /></svg>, permission: 'sales.view' },
  { id: NavigationTab.FutureOrders, label: 'Future Orders', icon: <IconFutureOrders />, permission: 'sales.view', shortcutHint: 'Ctrl+Shift+F' },
  { id: NavigationTab.Expenses, label: 'Expenses', icon: <IconExpenses />, permission: 'expenses.view', shortcutHint: 'Ctrl+Shift+E' },
  { id: NavigationTab.Invoices, label: 'Invoices', icon: <IconInvoices />, permission: 'sales.view', shortcutHint: 'Ctrl+8' },
  { id: NavigationTab.Employees, label: 'Employees', icon: <IconUser className="w-5 h-5" />, permission: 'employees.view', shortcutHint: 'Ctrl+Shift+L' },
  { id: NavigationTab.AuditLogs, label: 'Audit Logs', icon: <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-3 7h3m-3 4h3m-6-4h.01M9 16h.01" /></svg>, permission: 'audit.view', shortcutHint: 'Ctrl+Shift+U', adminOnly: true },
  { id: NavigationTab.Reports, label: 'Reports', icon: <IconReports />, permission: 'reports', shortcutHint: 'Ctrl+9', module: true },
  { id: NavigationTab.Brands, label: 'Brands', icon: <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 21V5a2 2 0 00-2-2H7a2 2 0 00-2 2v16m14 0h2m-2 0h-5m-9 0H3m2 0h5M9 7h1m-1 4h1m4-4h1m-1 4h1m-5 10v-5a1 1 0 011-1h2a1 1 0 011 1v5m-4 0h4" /></svg>, permission: 'brands.manage', adminOnly: true, superAdminOnly: true },
  { id: NavigationTab.BrandFinance, label: 'Brand Finance', icon: <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8c-1.657 0-3 .895-3 2s1.343 2 3 2 3 .895 3 2-1.343 2-3 2m0-8c1.11 0 2.08.402 2.599 1M12 8V7m0 1v8m0 0v1m0-1c-1.11 0-2.08-.402-2.599-1M21 12a9 9 0 11-18 0 9 9 0 0118 0z" /></svg>, permission: 'finance.view', adminOnly: true, superAdminOnly: true },
  { id: NavigationTab.AIAssistant, label: 'AI Analyst', icon: <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 3v4M3 5h4M6 17v4m-2-2h4m5-16l2.286 6.857L21 12l-5.714 2.143L13 21l-2.286-6.857L5 12l5.714-2.143L13 3z" /></svg>, permission: 'ai.allow', shortcutHint: 'Ctrl+Shift+A' }
];

const GlobalBrandSelector: React.FC = () => {
  const { brands, selectedBrandId, activeBrand, setSelectedBrandId } = useBrands();
  if (!brands || brands.length === 0) return null;
  return (
    <div className="hidden sm:flex items-center gap-2 px-2.5 py-1.5 rounded-xl bg-slate-50 border border-slate-200/80 shadow-2xs shrink-0">
      {activeBrand?.config?.logo ? (
        <img src={activeBrand.config.logo} alt={activeBrand.name} className="w-5 h-5 rounded object-contain bg-white border border-slate-200" />
      ) : (
        <span className="w-5 h-5 rounded bg-indigo-100 text-indigo-700 flex items-center justify-center text-[10px] font-black">
          {activeBrand ? (activeBrand.config?.prefix || activeBrand.name.slice(0, 2)).slice(0, 2) : 'ALL'}
        </span>
      )}
      <select
        aria-label="Global brand selector"
        value={selectedBrandId}
        onChange={(e) => setSelectedBrandId(e.target.value)}
        className="bg-transparent text-xs font-bold text-slate-700 outline-none cursor-pointer max-w-[160px]"
      >
        <option value="all">All Brands ({brands.length})</option>
        {brands.map((b) => (
          <option key={b.id} value={b.id}>
            {b.name}
          </option>
        ))}
      </select>
    </div>
  );
};

const DEFAULT_SIDEBAR_ORDER = ALL_SIDEBAR_ITEMS.map(i => i.id);

const BusinessEditModal: React.FC<{
  business: BusinessInfo;
  isOpen: boolean;
  onClose: () => void;
  onSave: (info: BusinessInfo) => void;
}> = ({ business, isOpen, onClose, onSave }) => {
  const [formData, setFormData] = useState<BusinessInfo>(business);
  if (!isOpen) return null;
  const handleLogoChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      const reader = new FileReader();
      reader.onloadend = () => setFormData(prev => ({ ...prev, logo: reader.result as string }));
      reader.readAsDataURL(file);
    }
  };
  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-in fade-in duration-200">
      <div className="bg-white w-full max-w-lg rounded-3xl shadow-2xl overflow-hidden animate-in zoom-in-95 duration-200">
        <div className="bg-indigo-600 px-8 py-6 text-white flex justify-between items-center">
          <div>
            <h3 className="text-xl font-bold">Edit Business Profile</h3>
            <p className="text-xs text-indigo-100 opacity-80 uppercase tracking-widest font-bold">Update your branding & details</p>
          </div>
          <button onClick={onClose} className="p-2 hover:bg-white/10 rounded-full transition-colors">
            <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" /></svg>
          </button>
        </div>
        <form className="p-8 space-y-4" onSubmit={(e) => { e.preventDefault(); onSave(formData); }}>
          <div className="flex justify-center mb-6">
            <label className="cursor-pointer group relative">
              <div className="w-24 h-24 rounded-2xl bg-slate-50 border-2 border-dashed border-slate-200 flex items-center justify-center overflow-hidden group-hover:border-indigo-500 transition-all">
                {formData.logo ? (
                  <img src={formData.logo} alt="Logo" className="w-full h-full object-contain p-2" />
                ) : (
                  <div className="text-slate-400 group-hover:text-indigo-500 font-bold text-xs">LOGO</div>
                )}
              </div>
              <input type="file" accept="image/*" className="hidden" onChange={handleLogoChange} />
            </label>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="col-span-2">
              <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1">Business Name</label>
              <input type="text" required value={formData.name} onChange={e => setFormData({ ...formData, name: e.target.value })} className="w-full px-4 py-2 border border-slate-200 rounded-xl outline-none font-medium" />
            </div>
            <div>
              <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1">Phone</label>
              <input type="tel" required value={formData.phone} onChange={e => setFormData({ ...formData, phone: e.target.value })} className="w-full px-4 py-2 border border-slate-200 rounded-xl outline-none font-medium" />
            </div>
          </div>
          <div className="flex gap-4 pt-4">
            <button type="button" onClick={onClose} className="flex-1 px-6 py-3 border border-slate-200 text-slate-600 font-bold rounded-xl">Cancel</button>
            <button type="submit" className="flex-1 px-6 py-3 bg-indigo-600 text-white font-bold rounded-xl shadow-lg">Save Profile</button>
          </div>
        </form>
      </div>
    </div>
  );
};

const App: React.FC = () => {
  const [data, setData] = useState<AppData>(loadData());
  const [showSplash, setShowSplash] = useState(true);
  const [activeTab, setActiveTab] = useState<NavigationTab>(NavigationTab.Dashboard);
  const [tabHistory, setTabHistory] = useState<NavigationTab[]>([]);
  
  const handleSetTab = (newTab: NavigationTab) => {
    if (newTab !== activeTab) {
      setTabHistory(prev => [...prev, activeTab]);
      setActiveTab(newTab);
    }
  };
  const [selectedInvoicingSale, setSelectedInvoicingSale] = useState<Sale | null>(null);
  const [selectedCustomer, setSelectedCustomer] = useState<any | null>(null);
  const [selectedProductSearch, setSelectedProductSearch] = useState('');
  const [saleToDuplicate, setSaleToDuplicate] = useState<Sale | null>(null);
  const [showUserDropdown, setShowUserDropdown] = useState(false);
  const [isBusinessModalOpen, setIsBusinessModalOpen] = useState(false);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);
  const [isSidebarEditorOpen, setIsSidebarEditorOpen] = useState(false);
  const [secretSetup, setSecretSetup] = useState(false);
  const [isAuthReady, setIsAuthReady] = useState(false);
  const [isShortcutsModalOpen, setIsShortcutsModalOpen] = useState(false);
  const [appNotice, setAppNotice] = useState<{ type: 'info' | 'error'; message: string } | null>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);

  const showNotice = useCallback((message: string, type: 'info' | 'error' = 'info') => {
    setAppNotice({ message, type });
    window.setTimeout(() => {
      setAppNotice((cur) => (cur?.message === message ? null : cur));
    }, 5000);
  }, []);
  
  const [installPrompt, setInstallPrompt] = useState<any>(null);

  useEffect(() => {
    const handleBeforeInstallPrompt = (e: any) => {
      e.preventDefault();
      setInstallPrompt(e);
    };
    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    };
  }, []);

  const handleInstallClick = async () => {
    if (!installPrompt) return;
    installPrompt.prompt();
    const { outcome } = await installPrompt.userChoice;
    if (outcome === 'accepted') {
      setInstallPrompt(null);
    }
  };


  // Apply Dark Mode dynamically based on data.darkMode
  useEffect(() => {
    if (data?.darkMode) {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
  }, [data?.darkMode]);

  // Global Keyboard Shortcuts (F11 Fullscreen, Esc Back, and others)
  useEffect(() => {
    const handleKeyDown = async (e: KeyboardEvent) => {
      // Handle F11 for full screen toggle
      if (e.key === 'F11') {
        e.preventDefault();
        try {
          // Check for Tauri
          if ((window as any).__TAURI__) {
            const { getCurrentWindow } = await import('@tauri-apps/api/window');
            const appWindow = getCurrentWindow();
            const isFullscreen = await appWindow.isFullscreen();
            await appWindow.setFullscreen(!isFullscreen);
          } else {
            // Standard Web / Electron
            if (!document.fullscreenElement) {
              document.documentElement.requestFullscreen().catch(err => {
                console.warn("Fullscreen request failed:", err);
              });
            } else {
              if (document.exitFullscreen) {
                document.exitFullscreen();
              }
            }
          }
        } catch (err) {
          console.error("F11 error:", err);
        }
      }

      // Handle Escape for back navigation
      if (e.key === 'Escape') {
        // Only navigate back if we aren't currently focusing an input/textarea
        // or a modal that stops propagation (which normally modals do)
        const activeTag = document.activeElement?.tagName.toLowerCase();
        if (activeTag !== 'input' && activeTag !== 'textarea') {
          // Custom navigation logic: if we have history we can go back
          // For now, we will simply log or go back if we are using a router
          // Since we use activeTab state, let's keep a tiny history or use browser history
          // The simplest way to go back in standard HTML5 is window.history.back()
          // if it fails or there's no history, we can't do much without a custom stack.
          // Let's call window.history.back() which works in Electron/Tauri well.
          // Custom tab history back
          setTabHistory(prev => {
            if (prev.length > 0) {
              const previousTab = prev[prev.length - 1];
              setActiveTab(previousTab);
              return prev.slice(0, -1);
            }
            return prev;
          });
        }
      }

      const target = e.target as HTMLElement;
      const isInput = target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable);

      const hasModifier = e.ctrlKey || e.altKey || e.metaKey;

      // 1. Global Search (Ctrl + K or Cmd + K)
      if (hasModifier && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        const searchInput = document.getElementById('global-search-input');
        if (searchInput) searchInput.focus();
        return;
      }

      // 2. Toggle Shortcuts Help (Ctrl + / or Alt + / or ? when not typing)
      if ((hasModifier && e.key === '/') || (!isInput && e.key === '?')) {
        e.preventDefault();
        setIsShortcutsModalOpen(prev => !prev);
        return;
      }

      // 3. Close Shortcuts Modal on Escape
      if (e.key === 'Escape' && isShortcutsModalOpen) {
        setIsShortcutsModalOpen(false);
        return;
      }

      // 4. Tab Navigation Shortcuts
      if (hasModifier) {
        // Ctrl + Shift combinations
        if (e.shiftKey) {
          const key = e.key.toUpperCase();
          let targetTab: NavigationTab | null = null;
          switch (key) {
            case 'E': targetTab = NavigationTab.Expenses; break;
            case 'F': targetTab = NavigationTab.FutureOrders; break;
            case 'M': targetTab = NavigationTab.Manufacturing; break;
            case 'B': targetTab = NavigationTab.BarcodeManager; break;
            case 'L': targetTab = NavigationTab.Employees; break;
            case 'A': targetTab = NavigationTab.AIAssistant; break;
            case 'U': targetTab = NavigationTab.AuditLogs; break;
          }
          if (targetTab) {
            e.preventDefault();
            navigateTo(targetTab);
            return;
          }
        }

        // Ctrl / Alt + Digits 1-9, 0
        if (e.key >= '0' && e.key <= '9') {
          e.preventDefault();
          switch (e.key) {
            case '1': navigateTo(NavigationTab.Dashboard); break;
            case '2': navigateTo(NavigationTab.Customers); break;
            case '3': navigateTo(NavigationTab.Suppliers); break;
            case '4': navigateTo(NavigationTab.Products); break;
            case '5': navigateTo(NavigationTab.Inventory); break;
            case '6': navigateTo(NavigationTab.Purchases); break;
            case '7': navigateTo(NavigationTab.Sales); break;
            case '8': navigateTo(NavigationTab.Invoices); break;
            case '9': navigateTo(NavigationTab.Reports); break;
            case '0': navigateTo(NavigationTab.Settings); break;
          }
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isShortcutsModalOpen]);


  const dataRef = useRef<AppData>(data);
  useEffect(() => {
    dataRef.current = data;
  }, [data]);

  // Initialize Drive background synchronization engine with current data provider
  useEffect(() => {
    // External drive background synchronization disabled.
  }, []);

  // Appwrite Authentication & Health Verification
  useEffect(() => {
    if (!isAppwriteEnabled) {
      setIsAuthReady(true);
      return;
    }
    // Test Appwrite connection safely (handles invalid origin & paused project smoothly)
    testServerConnection()
      .catch((e) => console.debug('Appwrite init notice:', e))
      .finally(() => setIsAuthReady(true));
  }, []);



  useEffect(() => {
    if (!isAuthReady) return;
    const unsubscribeUsers = listenToUsers((cloudUsers) => {
      setData(prev => {
        if (!cloudUsers || cloudUsers.length === 0) return prev;
        const newUsers = [...prev.users];
        let hasChanges = false;
        cloudUsers.forEach(fUser => {
          const index = newUsers.findIndex(u => u.id === fUser.id);
          if (index !== -1) {
             if (JSON.stringify(newUsers[index]) !== JSON.stringify(fUser)) {
               newUsers[index] = { ...newUsers[index], ...fUser };
               hasChanges = true;
             }
          } else {
             newUsers.push(fUser);
             hasChanges = true;
          }
        });
        
        // Update currentUser if it was updated
        let newCurrentUser = prev.currentUser;
        if (newCurrentUser) {
           const updatedCurrent = newUsers.find(u => u.id === newCurrentUser!.id);
           if (updatedCurrent && JSON.stringify(newCurrentUser) !== JSON.stringify(updatedCurrent)) {
              newCurrentUser = updatedCurrent;
              hasChanges = true;
           }
        }
        return hasChanges ? { ...prev, users: newUsers, currentUser: newCurrentUser } : prev;
      });
    });

    const unsubscribeRoles = listenToRoles((cloudRoles) => {
      setData(prev => {
        if (!cloudRoles || cloudRoles.length === 0) return prev;
        const newRoles = [...prev.roles];
        let hasChanges = false;
        cloudRoles.forEach(fRole => {
          const index = newRoles.findIndex(r => r.id === fRole.id);
          if (index !== -1) {
             if (JSON.stringify(newRoles[index]) !== JSON.stringify(fRole)) {
               newRoles[index] = { ...newRoles[index], ...fRole };
               hasChanges = true;
             }
          } else {
             newRoles.push(fRole);
             hasChanges = true;
          }
        });
        return hasChanges ? { ...prev, roles: newRoles } : prev;
      });
    });

    return () => {
      unsubscribeUsers();
      unsubscribeRoles();
    };
  }, [isAuthReady]);

  // Fetch initial data from central host server on startup
  useEffect(() => {
    fetchInitialData().then((serverData) => {
      if (!serverData) return;
      setData(prev => {
        let hasChanges = false;
        const updated = { ...prev };
        
        const mergeArray = (key: keyof AppData, serverItems: any[]) => {
          if (!serverItems || !Array.isArray(serverItems) || serverItems.length === 0) return;
          const currentList = [...((prev[key] as any[]) || [])];
          let listModified = false;
          serverItems.forEach(serverItem => {
            if (!serverItem || !serverItem.id) return;
            const idx = currentList.findIndex(i => i.id === serverItem.id);
            if (idx === -1) {
              currentList.push(serverItem);
              listModified = true;
            } else {
              if (JSON.stringify(currentList[idx]) !== JSON.stringify(serverItem)) {
                currentList[idx] = { ...currentList[idx], ...serverItem };
                listModified = true;
              }
            }
          });
          if (listModified) {
            (updated as any)[key] = currentList;
            hasChanges = true;
          }
        };

        mergeArray('products', serverData.products);
        mergeArray('customers', serverData.customers);
        mergeArray('sales', serverData.sales);
        mergeArray('expenses', serverData.expenses);
        mergeArray('suppliers', serverData.suppliers);
        mergeArray('purchases', serverData.purchases);
        mergeArray('settlements', serverData.settlements);
        mergeArray('futureOrders', serverData.futureOrders);
        mergeArray('brands', serverData.brands);
        mergeArray('stockMovements', serverData.stockMovements);
        mergeArray('auditLogs', serverData.auditLogs);

        return hasChanges ? updated : prev;
      });
    }).catch(err => console.warn('Initial server sync notice:', err));
  }, []);

  // Real-time synchronization listeners across connected devices
  useEffect(() => {
    if (!isAuthReady) return;

    const createRealtimeListener = <T extends { id: string }>(
      listenFn: (cb: (items: T[]) => void) => () => void,
      dataKey: keyof AppData
    ) => {
      return listenFn((cloudItems) => {
        if (!cloudItems || cloudItems.length === 0) return;
        setData(prev => {
          const currentList = ((prev[dataKey] as unknown as T[]) || []);
          let updatedList = [...currentList];
          let hasChanges = false;

          cloudItems.forEach(item => {
            if (!item || !item.id) return;
            if ((item as any)._deleted) {
              const index = updatedList.findIndex(i => i.id === item.id);
              if (index !== -1) {
                updatedList.splice(index, 1);
                hasChanges = true;
              }
            } else {
              const index = updatedList.findIndex(i => i.id === item.id);
              if (index !== -1) {
                if (JSON.stringify(updatedList[index]) !== JSON.stringify(item)) {
                  updatedList[index] = { ...updatedList[index], ...item };
                  hasChanges = true;
                }
              } else {
                updatedList.push(item);
                hasChanges = true;
              }
            }
          });

          return hasChanges ? { ...prev, [dataKey]: updatedList } : prev;
        });
      });
    };

    const unsubSales = createRealtimeListener(listenToSales, 'sales');
    const unsubProducts = createRealtimeListener(listenToProducts, 'products');
    const unsubExpenses = createRealtimeListener(listenToExpenses, 'expenses');
    const unsubCustomers = createRealtimeListener(listenToCustomers, 'customers');
    const unsubSuppliers = createRealtimeListener(listenToSuppliers, 'suppliers');
    const unsubPurchases = createRealtimeListener(listenToPurchases, 'purchases');
    const unsubFutureOrders = createRealtimeListener(listenToFutureOrders, 'futureOrders');
    const unsubSettlements = createRealtimeListener(listenToSettlements, 'settlements');
    const unsubFullSync = subscribeToFullSync((syncedData) => {
      if (syncedData) {
        setData(prev => ({
          ...prev,
          products: syncedData.products || prev.products,
          customers: syncedData.customers || prev.customers,
          sales: syncedData.sales || prev.sales,
          expenses: syncedData.expenses || prev.expenses,
          suppliers: syncedData.suppliers || prev.suppliers,
          purchases: syncedData.purchases || prev.purchases,
          settlements: syncedData.settlements || prev.settlements,
          futureOrders: syncedData.futureOrders || prev.futureOrders,
          brands: syncedData.brands || prev.brands,
          stockMovements: syncedData.stockMovements || prev.stockMovements,
          auditLogs: syncedData.auditLogs || prev.auditLogs
        }));
      }
    });

    const unsubServerDataReset = subscribeToServerDataReset((resetInfo) => {
      const sections = resetInfo?.sections || {};
      setData(prev => ({
        ...prev,
        ...(sections.sales ? { sales: [], settlements: [] } : {}),
        ...(sections.expenses ? { expenses: [] } : {}),
        ...(sections.products ? { products: [] } : {}),
        ...(sections.sales ? { customers: (prev.customers || []).map(c => ({ ...c, pendingBalance: 0 })) } : {})
      }));
    });

    return () => {
      unsubSales();
      unsubProducts();
      unsubExpenses();
      unsubCustomers();
      unsubSuppliers();
      unsubPurchases();
      unsubFutureOrders();
      unsubSettlements();
      unsubFullSync();
      unsubServerDataReset();
    };
  }, [isAuthReady]);

  useEffect(() => {
    const timer = setTimeout(() => setShowSplash(false), 2500);
    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
    const styleId = 'dynamic-theme-style';
    let styleTag = document.getElementById(styleId);
    if (data.theme === 'dynamic' && data.logoThemeColor && /^#[0-9a-fA-F]{3,8}$/.test(data.logoThemeColor.trim())) {
      if (!styleTag) {
        styleTag = document.createElement('style');
        styleTag.id = styleId;
        document.head.appendChild(styleTag);
      }
      const primary = data.logoThemeColor.trim();
      styleTag.textContent = `
        :root { --brand-primary: ${primary}; --brand-secondary: ${primary}; --brand-light: ${primary}20; }
        .bg-dynamic-primary { background-color: var(--brand-primary) !important; }
        .bg-dynamic-secondary { background-color: var(--brand-secondary) !important; }
        .bg-dynamic-light { background-color: var(--brand-light) !important; }
        .text-dynamic-primary { color: var(--brand-primary) !important; }
      `;
    } else if (styleTag) styleTag.remove();
  }, [data.theme, data.logoThemeColor]);

  useEffect(() => {
    const restoreHandles = async () => {
      try {
        const handle1 = await loadDirectoryHandle('backup-folder-1');
        const handle2 = await loadDirectoryHandle('backup-folder-2');
        
        const stateUpdates: Partial<AppData> = {};
        
        if (handle1) {
          directoryHandle1 = handle1;
          const h1 = handle1 as any;
          const perm1 = typeof h1.queryPermission === 'function'
            ? await h1.queryPermission({ mode: 'readwrite' }).catch(() => 'prompt')
            : 'granted';
          stateUpdates.isLocalFolderConnected = perm1 === 'granted';
          stateUpdates.localFolderName = handle1.name;
        } else {
          stateUpdates.isLocalFolderConnected = false;
        }

        if (handle2) {
          directoryHandle2 = handle2;
          const h2 = handle2 as any;
          const perm2 = typeof h2.queryPermission === 'function'
            ? await h2.queryPermission({ mode: 'readwrite' }).catch(() => 'prompt')
            : 'granted';
          stateUpdates.isLocalFolder2Connected = perm2 === 'granted';
          stateUpdates.localFolder2Name = handle2.name;
        } else {
          stateUpdates.isLocalFolder2Connected = false;
        }

        setData(prev => ({ ...prev, ...stateUpdates }));
      } catch (e) {
        console.error('Failed to restore file handles:', e);
      }
    };
    restoreHandles();
  }, []);

  // Auto-connect to Google Drive on mount and verify connection
  useEffect(() => {
    if (data.isDriveConnected && !hasAccessToken()) {
      const timer = setTimeout(() => {
        console.log("Attempting Drive Auto-Connect...");
        initGoogleAuth(async (token, email) => {
          console.log('Drive auto-connected successfully for:', email);
          
          // Optional: Verify connection by checking backup folder access
          try {
            const info = await getBackupInfo(data.backupFolderName);
            if (info) {
              console.log('Drive Connection Verified: Backup folder found.', info);
            } else {
              console.log('Drive Connected: No existing backup found or folder empty.');
            }
          } catch (e) {
            console.warn('Drive Connection Warning: Could not verify folder access.', e);
          }
        }, true);
      }, 1500);
      return () => clearTimeout(timer);
    }
  }, [data.isDriveConnected, data.backupFolderName]);

  const handleLogout = useCallback(() => {
    try { localStorage.removeItem('am_auth_token'); } catch {}
    setData(prev => {
      const user = prev.currentUser;
      const log = user ? createAuditLog(user, 'User Logout', 'Auth', `User ${user.username} logged out`) : null;
      return {
        ...prev,
        currentUser: null,
        auditLogs: log ? [log, ...(prev.auditLogs || [])] : (prev.auditLogs || [])
      };
    });
    directoryHandle1 = null;
    directoryHandle2 = null;
    setShowUserDropdown(false);
  }, []);

  // Return cleanly to Login when server rejects a stale/expired JWT token (e.g. after server restart)
  useEffect(() => {
    const onAuthExpired = () => {
      setData(prev => (prev.currentUser ? { ...prev, currentUser: null } : prev));
      showNotice('Session expired. Please sign in again to sync with the server.', 'error');
    };
    window.addEventListener('am:auth-expired', onAuthExpired);
    return () => window.removeEventListener('am:auth-expired', onAuthExpired);
  }, [showNotice]);

  // Session Timeout Logic
  useEffect(() => {
    if (!data.currentUser || !data.autoLogoutMinutes || data.autoLogoutMinutes <= 0) return;

    let timeoutId: ReturnType<typeof setTimeout>;

    const resetTimer = () => {
      clearTimeout(timeoutId);
      timeoutId = setTimeout(() => {
        showNotice("Session timed out due to inactivity.", 'error');
        handleLogout();
      }, data.autoLogoutMinutes! * 60 * 1000);
    };

    // Events to track activity
    window.addEventListener('mousemove', resetTimer);
    window.addEventListener('keydown', resetTimer);
    window.addEventListener('click', resetTimer);
    window.addEventListener('scroll', resetTimer);
    window.addEventListener('touchstart', resetTimer);

    // Initial start
    resetTimer();

    return () => {
      clearTimeout(timeoutId);
      window.removeEventListener('mousemove', resetTimer);
      window.removeEventListener('keydown', resetTimer);
      window.removeEventListener('click', resetTimer);
      window.removeEventListener('scroll', resetTimer);
      window.removeEventListener('touchstart', resetTimer);
    };
  }, [data.currentUser, data.autoLogoutMinutes, handleLogout]);

  const localBackupTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastHistoryWriteRef = useRef<number>(0);

  const handleLocalAutoBackup = useCallback(async (currentData: AppData, options?: { forceHistory?: boolean }) => {
    const handles = [
      { h: directoryHandle1, enabled: currentData.isLocalFolderConnected, name: 'Primary', slot: 1 as const },
      { h: directoryHandle2, enabled: currentData.isLocalFolder2Connected, name: 'Secondary', slot: 2 as const }
    ];
    
    let backedUp = false;
    let permissionLost = false;
    const safeJson = JSON.stringify(sanitizeBackupData(currentData), null, 2);
    const shouldWriteHistory = Boolean(options?.forceHistory) || (Date.now() - lastHistoryWriteRef.current > 5 * 60 * 1000);

    for (const item of handles) {
      if (!item.h || !item.enabled) continue;
      try {
        if (typeof item.h.queryPermission === 'function') {
          const perm = await item.h.queryPermission({ mode: 'readwrite' });
          if (perm !== 'granted') {
            permissionLost = true;
            setData(prev => item.slot === 1
              ? { ...prev, isLocalFolderConnected: false }
              : { ...prev, isLocalFolder2Connected: false }
            );
            continue;
          }
        }

        const now = new Date();
        const dateStr = now.toISOString().split('T')[0];
        const timeStr = now.toTimeString().split(' ')[0].replace(/:/g, '-');

        // 1. Always update Latest Backup (single overwritten snapshot)
        const fileNameLatest = `AM_Backup_LATEST.mars`;
        const fileHandleLatest = await item.h.getFileHandle(fileNameLatest, { create: true });
        const writableLatest = await fileHandleLatest.createWritable();
        await writableLatest.write(safeJson);
        await writableLatest.close();

        // 2. Write timestamped history snapshot on manual backup or at most every 5 minutes
        if (shouldWriteHistory) {
          const fileNameHistory = `AM_Backup_${dateStr}_${timeStr}.mars`;
          const fileHandleHistory = await item.h.getFileHandle(fileNameHistory, { create: true });
          const writableHistory = await fileHandleHistory.createWritable();
          await writableHistory.write(safeJson);
          await writableHistory.close();
        }

        backedUp = true;
      } catch (error: any) { 
        console.error(`Local backup failed for ${item.name} folder:`, error);
        if (error?.name === 'NotAllowedError') {
          permissionLost = true;
          setData(prev => item.slot === 1
            ? { ...prev, isLocalFolderConnected: false }
            : { ...prev, isLocalFolder2Connected: false }
          );
        }
      }
    }

    if (backedUp) {
      if (shouldWriteHistory) lastHistoryWriteRef.current = Date.now();
      const stamp = new Date().toISOString();
      setData(prev => ({ ...prev, lastBackupDate: stamp }));
    }
    return { backedUp, permissionLost };
  }, []);

  // Debounced auto-backup on data changes (keeps UI responsive & avoids file spam)
  useEffect(() => {
    if (!data.isInitialized || !data.syncImmediatelyLocal) return;
    if (!data.isLocalFolderConnected && !data.isLocalFolder2Connected) return;
    if (localBackupTimerRef.current) clearTimeout(localBackupTimerRef.current);
    localBackupTimerRef.current = setTimeout(() => {
      handleLocalAutoBackup(data);
    }, 15000);
    return () => {
      if (localBackupTimerRef.current) clearTimeout(localBackupTimerRef.current);
    };
  }, [data.products, data.customers, data.sales, data.quotations, data.expenses, data.purchases, data.suppliers, data.settlements, data.futureOrders, data.stores, data.business, data.isInitialized, data.syncImmediatelyLocal, data.isLocalFolderConnected, data.isLocalFolder2Connected, handleLocalAutoBackup]);

  useEffect(() => {
    if (!data.isInitialized) return;
    
    // Auto-recalculate customer balances to fix any discrepancies
    setData(prev => {
      let hasChanges = false;
      const updatedCustomers = prev.customers.map(c => {
        const totalPendingSales = prev.sales
          .filter(s => s.customerId === c.id && !s.isMistake)
          .reduce((sum, s) => {
            if (s.paymentMethod === 'Pending') return sum + s.totalAmount;
            if (s.paymentMethod === 'Split' && s.splitPayments) {
              const pendingSplit = s.splitPayments.filter(p => p.method === 'Pending').reduce((acc, p) => acc + (Number(p.amount) || 0), 0);
              return sum + pendingSplit;
            }
            return sum;
          }, 0);
        
        const totalSettlements = (prev.settlements || [])
          .filter(s => s.customerId === c.id)
          .reduce((sum, s) => sum + s.amount, 0);
          
        const correctBalance = Math.max(0, totalPendingSales - totalSettlements);
        
        if (c.pendingBalance !== correctBalance) {
          hasChanges = true;
          return { ...c, pendingBalance: correctBalance };
        }
        return c;
      });
      
      if (hasChanges) {
        return { ...prev, customers: updatedCustomers };
      }
      return prev;
    });
  }, [data.isInitialized]);

  useEffect(() => { saveData(data); }, [data]);

  const handleSetupComplete = async (business: BusinessInfo, admin: User, recoveryCode: string) => {
    const registration = await registerServerUser({ ...admin, password: admin.passwordHash });
    const serverAdmin = { ...(registration.user as User), id: String(registration.user.id) };
    await syncBusinessSettingsToServer(business, { recoveryCode });
    setSecretSetup(false);
    setData(prev => ({ ...prev, business, users: [serverAdmin], currentUser: serverAdmin, adminRecoveryCode: '', roles: prev.roles || [], isInitialized: true }));
  };

  const handleLogin = (user: User) => {
    setData(prev => ({ ...prev, currentUser: user, isInitialized: true }));
    handleSetTab(NavigationTab.Dashboard);
  };

  const handleManualSync = async () => {
    const hasLocal = data.isLocalFolderConnected || data.isLocalFolder2Connected;
    const localRes = hasLocal ? await handleLocalAutoBackup(data, { forceHistory: true }) : { backedUp: false, permissionLost: false };
    let cloudDone = false;
    if (data.isDriveConnected && hasAccessToken()) {
      await uploadToDrive(data, data.backupFolderName);
      cloudDone = true;
    }
    if (data.isOneDriveConnected) {
      await uploadToOneDrive(data, data.backupFolderName);
      cloudDone = true;
    }
    if (localRes.permissionLost) {
      showNotice('Local backup folder permission expired. Please reconnect the folder in Settings.', 'error');
    } else if (localRes.backedUp || cloudDone) {
      showNotice(localRes.backedUp ? 'Local backup saved successfully.' : 'Cloud backup synced successfully.');
    } else {
      showNotice('No backup folder connected. Use Export Data File (.MARS) in Settings → Sync.', 'error');
    }
  };

  const handleUpdateData = (updater: ((prev: AppData) => AppData) | Partial<AppData>) => {
    setData(prev => {
      const next = typeof updater === 'function' ? updater(prev) : { ...prev, ...updater };

      if ((next as any)._serverCheckout) { delete (next as any)._serverCheckout; return next; }
      // Auto-inject updatedAt for CRDT/LWW conflict resolution
      const entitiesWithTimestamps = ['sales', 'products', 'customers', 'expenses', 'purchases', 'futureOrders', 'suppliers'] as const;
      entitiesWithTimestamps.forEach(key => {
        if (next[key] && next[key] !== prev[key]) {
          let hasChanges = false;
          const updatedArray = (next[key] as any[]).map(item => {
            const prevItem = prev[key] ? (prev[key] as any[]).find(p => p.id === item.id) : null;
            // If item is newly added or reference changed (meaning it was updated via spread)
            if (prevItem !== item) {
              hasChanges = true;
              if ((next as any)._skipTimestampUpdate) {
                return item;
              }
              return { ...item, updatedAt: Date.now() };
            }
            return item;
          });
          if (hasChanges) {
            (next as any)[key] = updatedArray;
          }
        }
      });
      
      // Sync all changed entities to Appwrite Cloud in real time
      const syncCollections = [
        { key: 'sales', syncAppwrite: syncSaleToServer },
        { key: 'products', syncAppwrite: syncProductToServer },
        { key: 'expenses', syncAppwrite: syncExpenseToServer },
        { key: 'customers', syncAppwrite: syncCustomerToServer },
        { key: 'suppliers', syncAppwrite: syncSupplierToServer },
        { key: 'purchases', syncAppwrite: syncPurchaseToServer },
        { key: 'futureOrders', syncAppwrite: syncFutureOrderToServer },
        { key: 'settlements', syncAppwrite: syncSettlementToServer },
        { key: 'users', syncAppwrite: syncUserToServer },
        { key: 'roles', syncAppwrite: syncRoleToServer },
      ] as const;

      if (hasAuthToken()) {
        syncCollections.forEach(({ key, syncAppwrite }) => {
          const nextArr = ((next as any)[key] as any[]) || [];
          const prevArr = ((prev as any)[key] as any[]) || [];

          if (nextArr !== prevArr) {
            nextArr.forEach(item => {
              const oldItem = prevArr.find(p => p.id === item.id);
              if (!oldItem || JSON.stringify(oldItem) !== JSON.stringify(item)) {
                syncAppwrite(item).catch((e: any) => {
                  if (!e?.isAuthError) showNotice(`NOT SAVED on server (${key}): ${e.message}`, 'error');
                });
              }
            });
            prevArr.forEach(oldItem => {
              if (!nextArr.find(item => item.id === oldItem.id)) {
                deleteEntityFromServer(key, oldItem.id).catch((e: any) => {
                  if (!e?.isAuthError) showNotice(`NOT DELETED on server (${key}): ${e.message}`, 'error');
                });
              }
            });
          }
        });

        // Central PostgreSQL configuration sync (business profile/logo and roles).
        if (next.business && JSON.stringify(next.business) !== JSON.stringify(prev.business)) {
          syncBusinessSettingsToServer(next.business).catch((err: any) => {
            if (!err?.isAuthError) {
              console.warn('Business settings sync warning:', err?.message || err);
              showNotice(`Business settings could not sync to server: ${err?.message || 'Unknown error'}`, 'error');
            }
          });
        }
      }

      // Notify Drive background sync service about new/updated records
      // External drive background synchronization disabled.

      if (next.syncImmediatelyLocal) {
        if (next.isDriveConnected && hasAccessToken()) uploadToDrive(next, next.backupFolderName);
        if (next.isOneDriveConnected) uploadToOneDrive(next, next.backupFolderName);
      }
      return next;
    });
  };

  const handleSuperAdminDataReset = async (sections: { sales: boolean; expenses: boolean; products: boolean }) => {
    if (data.currentUser?.role !== 'super_admin') {
      throw new Error('Super Admin access required.');
    }
    const result = await resetTransactionalDataAsSuperAdmin(sections);
    setData(prev => ({
      ...prev,
      ...(sections.sales ? { sales: [], settlements: [], customers: (prev.customers || []).map(c => ({ ...c, pendingBalance: 0 })) } : {}),
      ...(sections.expenses ? { expenses: [] } : {}),
      ...(sections.products ? { products: [] } : {})
    }));
    return result;
  };

  const setLocalHandle = async (handle: any, slot: 1 | 2) => {
    if (slot === 1) {
      directoryHandle1 = handle;
      if (handle) await saveDirectoryHandle(handle, 'backup-folder-1');
      else await clearDirectoryHandle('backup-folder-1');
      setData(prev => ({ ...prev, isLocalFolderConnected: !!handle, localFolderName: handle ? handle.name : undefined }));
    } else {
      directoryHandle2 = handle;
      if (handle) await saveDirectoryHandle(handle, 'backup-folder-2');
      else await clearDirectoryHandle('backup-folder-2');
      setData(prev => ({ ...prev, isLocalFolder2Connected: !!handle, localFolder2Name: handle ? handle.name : undefined }));
    }
  };

  const isSuperAdmin = data.currentUser?.role === 'super_admin';
  const isAdmin = isSuperAdmin || data.currentUser?.role === 'admin';
  const rolesList = data.roles || [];

  const themeColors = useMemo(() => {
    const maps: Record<AppTheme, { primary: string; secondary: string; text: string; light: string }> = {
      indigo: { primary: 'bg-indigo-900', secondary: 'bg-indigo-600', text: 'text-indigo-600', light: 'bg-indigo-50' },
      emerald: { primary: 'bg-emerald-900', secondary: 'bg-emerald-600', text: 'text-emerald-600', light: 'bg-emerald-50' },
      rose: { primary: 'bg-rose-900', secondary: 'bg-rose-600', text: 'text-rose-600', light: 'bg-rose-50' },
      amber: { primary: 'bg-amber-900', secondary: 'bg-amber-600', text: 'text-amber-600', light: 'bg-amber-50' },
      slate: { primary: 'bg-slate-900', secondary: 'bg-slate-600', text: 'text-slate-600', light: 'bg-slate-50' },
      cyan: { primary: 'bg-cyan-900', secondary: 'bg-cyan-600', text: 'text-cyan-600', light: 'bg-cyan-50' },
      dynamic: { primary: 'bg-dynamic-primary', secondary: 'bg-dynamic-secondary', text: 'text-dynamic-primary', light: 'bg-dynamic-light' }
    };
    return maps[data.theme || 'indigo'];
  }, [data.theme]);

  const navigateTo = (tab: NavigationTab) => {
    handleSetTab(tab);
    setIsMobileMenuOpen(false);
  };

  const handleGlobalNavigate = (tab: NavigationTab, item?: any) => {
    if (tab === NavigationTab.Invoices && item) {
      setSelectedInvoicingSale(item);
    } else if (tab === NavigationTab.Customers && item) {
      setSelectedCustomer(item);
    } else if (tab === NavigationTab.Products && item) {
      setSelectedProductSearch(item.name);
    }
    handleSetTab(tab);
    setIsMobileMenuOpen(false);
  };

  const handleResetApp = () => {
    setSecretSetup(true);
    setData(prev => ({ ...prev, isInitialized: false, currentUser: null }));
  };

  if (showSplash) return <SplashScreen business={data.business} />;
  if (!data.isInitialized && !secretSetup) return <Login data={data} updateData={handleUpdateData} onLogin={handleLogin} onResetApp={handleResetApp} onSecretSetup={() => setSecretSetup(true)} />;
  if (!data.isInitialized && secretSetup) return <SetupScreen onComplete={handleSetupComplete} onImport={(d) => { setSecretSetup(false); setData(d); }} />;
  if (!data.currentUser) return <Login data={data} updateData={handleUpdateData} onLogin={handleLogin} onResetApp={handleResetApp} onSecretSetup={() => setSecretSetup(true)} />;

  const renderTabContent = () => {
    const user = data.currentUser;
    const roles = rolesList;

    switch (activeTab) {
      case NavigationTab.Dashboard:
        return hasPermission(user, roles, 'dashboard.view') ? <Dashboard data={data} updateData={handleUpdateData} /> : <AccessRestricted />;
      case NavigationTab.Customers:
        return hasPermission(user, roles, 'customers.view') ? <Customers data={data} updateData={handleUpdateData} onNavigateToInvoices={(sale) => { setSelectedInvoicingSale(sale); handleSetTab(NavigationTab.Invoices); }} initialCustomer={selectedCustomer} onClearInitialCustomer={() => setSelectedCustomer(null)} /> : <AccessRestricted />;
      case NavigationTab.Suppliers:
        return hasPermission(user, roles, 'suppliers.view') ? <Suppliers data={data} updateData={handleUpdateData} /> : <AccessRestricted />;
      case NavigationTab.Products:
        return hasPermission(user, roles, 'products.view') ? <Products data={data} updateData={handleUpdateData} initialSearchTerm={selectedProductSearch} /> : <AccessRestricted />;
      case NavigationTab.Inventory:
        return hasPermission(user, roles, 'inventory.view') ? <Inventory data={data} updateData={handleUpdateData} /> : <AccessRestricted />;
      case NavigationTab.Purchases:
        return hasPermission(user, roles, 'purchases.view') ? <Purchases data={data} updateData={handleUpdateData} /> : <AccessRestricted />;
      case NavigationTab.Sales:
        return hasPermission(user, roles, 'sales.view') ? <Sales data={data} updateData={handleUpdateData} onNavigateToInvoices={() => { setSelectedInvoicingSale(null); handleSetTab(NavigationTab.Invoices); }} initialSaleToDuplicate={saleToDuplicate} onClearDuplicate={() => setSaleToDuplicate(null)} /> : <AccessRestricted />;
      case NavigationTab.Quotations:
        return hasPermission(user, roles, 'sales.view') ? (
          <Quotations
            data={data}
            updateData={handleUpdateData}
            onConvertToBill={(q) => {
              const draftSale: Sale = {
                id: crypto.randomUUID(),
                brandId: q.brandId,
                businessSnapshot: q.businessSnapshot,
                invoiceNumber: '',
                date: new Date().toISOString().split('T')[0],
                customerId: q.customerId,
                customerName: q.customerName,
                customerContact: q.customerContact,
                items: q.items.map((it) => ({ ...it })),
                subTotal: q.subTotal,
                discountAmount: q.discountAmount,
                taxAmount: q.taxAmount,
                totalAmount: q.totalAmount,
                category: 'General',
                createdBy: data.currentUser?.id || 'System',
                paymentMethod: 'Cash',
              };
              setSaleToDuplicate(draftSale);
              handleSetTab(NavigationTab.Sales);
            }}
          />
        ) : (
          <AccessRestricted />
        );
      case NavigationTab.FutureOrders:
        return hasPermission(user, roles, 'sales.view') ? <FutureOrders data={data} updateData={handleUpdateData} /> : <AccessRestricted />;
      case NavigationTab.Expenses:
        return hasPermission(user, roles, 'expenses.view') ? <Expenses data={data} updateData={handleUpdateData} /> : <AccessRestricted />;
      case NavigationTab.Invoices:
        return hasPermission(user, roles, 'sales.view') ? <Invoices data={data} updateData={handleUpdateData} initialSale={selectedInvoicingSale} onResetInitialSale={() => setSelectedInvoicingSale(null)} onDuplicate={(sale) => { setSaleToDuplicate(sale); handleSetTab(NavigationTab.Sales); }} /> : <AccessRestricted />;
      case NavigationTab.Reports:
        return hasModuleAccess(user, roles, 'reports') ? <Reports data={data} /> : <AccessRestricted />;
      case NavigationTab.Brands:
        return isSuperAdmin ? (
          <BrandSettings
            onSaved={() => {
              fetchInitialData()
                .then((sd) => {
                  if (sd?.brands) setData((prev) => ({ ...prev, brands: sd.brands }));
                })
                .catch(() => {});
            }}
          />
        ) : (
          <AccessRestricted />
        );
      case NavigationTab.BrandFinance:
        return isSuperAdmin ? <BrandFinance /> : <AccessRestricted />;
      case NavigationTab.Employees:
        return hasPermission(user, roles, 'employees.view') ? <Employees data={data} updateData={handleUpdateData} /> : <AccessRestricted />;
      case NavigationTab.AuditLogs:
        return (hasPermission(user, roles, 'audit.view') || isAdmin) ? <AuditLogViewer data={data} updateData={handleUpdateData} /> : <AccessRestricted />;
      case NavigationTab.Manufacturing:
        return hasPermission(user, roles, 'manufacturing.view') ? <Manufacturing data={data} updateData={handleUpdateData} /> : <AccessRestricted />;
      case NavigationTab.Equipment:
        return hasPermission(user, roles, 'manufacturing.view') ? <EquipmentManager data={data} updateData={handleUpdateData} /> : <AccessRestricted />;
      case NavigationTab.Warehouses:
        return hasPermission(user, roles, 'inventory.view') ? <WarehouseManager data={data} updateData={handleUpdateData} /> : <AccessRestricted />;
      case NavigationTab.Stores:
        return hasPermission(user, roles, 'inventory.view') ? <Stores data={data} updateData={handleUpdateData} /> : <AccessRestricted />;
      case NavigationTab.QualityControl:
        return hasPermission(user, roles, 'manufacturing.view') ? <QualityControl data={data} updateData={handleUpdateData} /> : <AccessRestricted />;
      case NavigationTab.BarcodeManager:
        return hasPermission(user, roles, 'products.view') ? <BarcodeManager data={data} updateData={handleUpdateData} /> : <AccessRestricted />;
      case NavigationTab.AIAssistant:
        return hasPermission(user, roles, 'ai.allow') ? <AIAssistant data={data} /> : <AccessRestricted />;
      case NavigationTab.Settings:
        return hasPermission(user, roles, 'settings.view') ? <Settings data={data} updateData={handleUpdateData} onManualSync={handleManualSync} onLogout={handleLogout} onSetLocalHandle={setLocalHandle} onSuperAdminDataReset={handleSuperAdminDataReset} /> : <AccessRestricted />;
      case NavigationTab.About:
        return <About data={data} />;
      default:
        return <Dashboard data={data} updateData={handleUpdateData} />;
    }
  };

  return (
    <PermissionProvider user={data.currentUser} roles={rolesList}>
      <BrandProvider
        isAuthenticated={!!data.currentUser}
        externalBrands={data.brands}
        onBrandsLoaded={(loadedBrands) =>
          setData((prev) => (JSON.stringify(prev.brands) === JSON.stringify(loadedBrands) ? prev : { ...prev, brands: loadedBrands }))
        }
      >
      <div className={`min-h-screen pb-0 ${isSidebarCollapsed ? 'md:pl-0' : 'md:pl-64'} transition-all duration-300 flex flex-col bg-slate-50 print:min-h-0 print:h-auto`}>
        {/* Main Sidebar (Drawer on Mobile) */}
      <aside className={`fixed inset-y-0 left-0 z-[50] w-64 ${themeColors.primary} text-white flex flex-col p-6 transform transition-transform duration-300 ease-in-out ${isMobileMenuOpen ? 'translate-x-0' : '-translate-x-full'} ${isSidebarCollapsed ? 'md:-translate-x-full' : 'md:translate-x-0'} overflow-y-auto no-print`}>
        <div className="flex items-center justify-between mb-10 group relative">
          <div className="flex items-center space-x-3 min-w-0">
            {data.business?.logo ? <img src={data.business.logo} alt={data.business?.name || 'AM'} className="w-10 h-10 rounded bg-white p-1 shrink-0 object-contain" /> : <div className="w-10 h-10 rounded bg-white/20 flex items-center justify-center font-bold shrink-0">AM</div>}
            <h1 className="text-lg font-bold truncate">{data.business?.name || 'AM'}</h1>
          </div>
          <div className="flex shrink-0">
            <button onClick={() => setIsSidebarEditorOpen(true)} className="p-1.5 hover:bg-white/10 rounded-lg transition-colors text-white/50 hover:text-white md:opacity-0 md:group-hover:opacity-100 focus:opacity-100" title="Edit Sidebar Order">
              <IconEdit className="w-4 h-4" />
            </button>
            <button onClick={() => setIsMobileMenuOpen(false)} className="md:hidden p-1.5 hover:bg-white/10 rounded-lg transition-colors ml-1">
              <IconClose className="w-5 h-5" />
            </button>
          </div>
        </div>
        
        <nav className="flex-1 space-y-2">
                    {(data.sidebarOrder || DEFAULT_SIDEBAR_ORDER)
            .concat(DEFAULT_SIDEBAR_ORDER.filter(id => !(data.sidebarOrder || DEFAULT_SIDEBAR_ORDER).includes(id)))
            .map(tabId => {
            const item = ALL_SIDEBAR_ITEMS.find(i => i.id === tabId);
            if (!item) return null;
            
            // Check permissions
            let hasAccess = false;
            if ((item as any).superAdminOnly) {
              hasAccess = isSuperAdmin;
            } else if (item.adminOnly) {
              hasAccess = hasPermission(data.currentUser, rolesList, item.permission as any) || isAdmin;
            } else if (item.module) {
              hasAccess = hasModuleAccess(data.currentUser, rolesList, item.permission as any);
            } else {
              hasAccess = hasPermission(data.currentUser, rolesList, item.permission as any);
            }
            
            if (!hasAccess) return null;
            
            return (
              <NavItem 
                key={item.id}
                active={activeTab === item.id} 
                onClick={() => {
                  if (item.id === 'invoices') {
                    setSelectedInvoicingSale(null);
                  }
                  navigateTo(item.id);
                }} 
                icon={item.icon} 
                label={item.label} 
                shortcutHint={item.shortcutHint} 
              />
            );
          })}
          
          <div className="pt-4 border-t border-white/10 mt-4">
            {hasPermission(data.currentUser, rolesList, 'settings.view') && (
              <NavItem active={activeTab === 'settings' as any} onClick={() => navigateTo('settings' as any)} icon={<IconSettings />} label="Settings" shortcutHint="Ctrl+0" />
            )}
            <NavItem active={activeTab === 'about' as any} onClick={() => navigateTo('about' as any)} icon={<IconInfo />} label="About Software" />
          </div>
        </nav>
      </aside>


      {/* Mobile Drawer Backdrop */}
      {isMobileMenuOpen && (
        <div 
          className="fixed inset-0 z-[40] bg-slate-900/60 backdrop-blur-sm md:hidden animate-in fade-in duration-300"
          onClick={() => setIsMobileMenuOpen(false)}
        />
      )}

      <NetworkStatusBar />
      <header className="sticky top-0 bg-white border-b border-slate-200 px-6 py-4 flex items-center justify-between z-30 no-print">
        <div className="flex items-center space-x-4">
          <button 
            onClick={() => setIsMobileMenuOpen(true)} 
            className="md:hidden p-2 -ml-2 text-slate-600 hover:bg-slate-100 rounded-xl transition-colors active:scale-95"
          >
            <IconMenu />
          </button>
          <button 
            onClick={() => setIsSidebarCollapsed(!isSidebarCollapsed)} 
            className="hidden md:block p-2 -ml-2 text-slate-600 hover:bg-slate-100 rounded-xl transition-colors active:scale-95 mr-2"
            title={isSidebarCollapsed ? "Show Sidebar" : "Hide Sidebar"}
          >
            <IconMenu />
          </button>
          <div>
            <h2 className={`text-xl font-bold capitalize ${themeColors.text}`}>{activeTab.replace('_', ' ')}</h2>
            {(data.isLocalFolderConnected || data.isLocalFolder2Connected) && (
              <p className="text-[10px] text-emerald-600 font-bold uppercase tracking-widest hidden md:block">
                • Auto-Sync Active
              </p>
            )}
          </div>
        </div>

        <GlobalSearch data={data} onNavigate={handleGlobalNavigate} />

        <div className="flex items-center space-x-2">
          <GlobalBrandSelector />
          {installPrompt && (
            <button 
              onClick={handleInstallClick}
              className="px-3 py-2 text-indigo-700 bg-indigo-50 hover:bg-indigo-100 rounded-xl transition-all hidden sm:flex items-center space-x-1.5 text-xs font-bold border border-indigo-200/80 shadow-2xs"
              title="Install App"
            >
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
              </svg>
              <span className="hidden lg:inline">Install App</span>
            </button>
          )}

          <button 
            onClick={() => setIsShortcutsModalOpen(true)}
            className="px-3 py-2 text-slate-600 hover:text-indigo-600 hover:bg-slate-100 rounded-xl transition-all hidden sm:flex items-center space-x-1.5 text-xs font-bold border border-slate-200/80 shadow-2xs"
            title="Keyboard Shortcuts (Ctrl+/)"
          >
            <svg className="w-4 h-4 text-slate-500" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 6V4m0 2a2 2 0 100 4m0-4a2 2 0 110 4m-6 8a2 2 0 100-4m0 4a2 2 0 110-4m0 4v2m0-6V4m6 6v10m6-2a2 2 0 100-4m0 4a2 2 0 110-4m0 4v2m0-6V4" />
            </svg>
            <span className="hidden lg:inline">Shortcuts</span>
            <kbd className="hidden md:inline-block px-1.5 py-0.5 text-[10px] font-mono font-bold bg-slate-100 text-slate-500 rounded border border-slate-200">
              Ctrl+/
            </kbd>
          </button>

          <div className="relative" ref={dropdownRef}>
            <button onClick={() => setShowUserDropdown(!showUserDropdown)} className="flex items-center space-x-3 p-2 hover:bg-slate-50 rounded-2xl transition-all">
              <div className={`w-10 h-10 rounded-xl ${themeColors.light} ${themeColors.text} flex items-center justify-center font-black`}>
                {data.currentUser?.username.charAt(0).toUpperCase()}
              </div>
            </button>
            
            {showUserDropdown && (
              <div className="absolute top-14 right-0 w-56 bg-white rounded-2xl shadow-xl border border-slate-100 py-2 z-50 animate-in fade-in slide-in-from-top-2">
                <div className="px-5 py-3 border-b border-slate-100">
                  <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1">Signed in as</p>
                  <p className="font-black text-slate-800 truncate">{data.currentUser?.username}</p>
                  <p className="text-xs text-slate-500 capitalize">{data.currentUser?.role}</p>
                </div>
                <div className="p-2 space-y-1">
                  {isAdmin && (
                    <button
                      onClick={() => { setIsBusinessModalOpen(true); setShowUserDropdown(false); }}
                      className="w-full text-left px-4 py-2.5 rounded-xl text-xs font-bold text-slate-600 hover:bg-indigo-50 hover:text-indigo-600 transition-colors flex items-center space-x-2"
                    >
                      <IconEdit className="w-4 h-4" />
                      <span>Edit Business</span>
                    </button>
                  )}
                  <button 
                    onClick={() => { setIsShortcutsModalOpen(true); setShowUserDropdown(false); }} 
                    className="w-full text-left px-4 py-2.5 rounded-xl text-xs font-bold text-slate-600 hover:bg-indigo-50 hover:text-indigo-600 transition-colors flex items-center space-x-2"
                  >
                    <svg className="w-4 h-4 text-slate-500" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 6V4m0 2a2 2 0 100 4m0-4a2 2 0 110 4m-6 8a2 2 0 100-4m0 4a2 2 0 110-4m0 4v2m0-6V4m6 6v10m6-2a2 2 0 100-4m0 4a2 2 0 110-4m0 4v2m0-6V4" />
                    </svg>
                    <span>Shortcuts (Ctrl+/)</span>
                  </button>
                  <button 
                    onClick={handleLogout} 
                    className="w-full text-left px-4 py-2.5 rounded-xl text-xs font-bold text-slate-600 hover:bg-indigo-50 hover:text-indigo-600 transition-colors flex items-center space-x-2"
                  >
                    <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 7h12m0 0l-4-4m4 4l-4 4m0 6H4m0 0l4 4m-4-4l4-4" /></svg>
                    <span>Change User</span>
                  </button>
                  <button 
                    onClick={handleLogout} 
                    className="w-full text-left px-4 py-2.5 rounded-xl text-xs font-bold text-rose-600 hover:bg-rose-50 transition-colors flex items-center space-x-2"
                  >
                    <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1" /></svg>
                    <span>Log Out</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </header>

      {appNotice && (
        <div
          role={appNotice.type === 'error' ? 'alert' : 'status'}
          className={`no-print mx-4 md:mx-8 mt-4 px-4 py-3 rounded-2xl border text-xs font-bold flex items-center justify-between ${
            appNotice.type === 'error'
              ? 'bg-rose-50 border-rose-200 text-rose-700'
              : 'bg-indigo-50 border-indigo-200 text-indigo-800'
          }`}
        >
          <span>{appNotice.message}</span>
          <button onClick={() => setAppNotice(null)} className="ml-3 opacity-70 hover:opacity-100">✕</button>
        </div>
      )}

      <main className="p-4 md:p-8 pb-28 md:pb-8 max-w-7xl mx-auto w-full print:p-0 print:max-w-none">{renderTabContent()}</main>

      {/* Mobile Bottom Navigation with direct 1-tap access to Menu / All Options */}
      <nav className="md:hidden fixed bottom-0 left-0 right-0 bg-white border-t border-slate-200 flex justify-around p-2.5 z-30 shadow-[0_-5px_20px_rgba(0,0,0,0.08)] no-print">
        <MobileNavItem active={activeTab === NavigationTab.Dashboard} onClick={() => navigateTo(NavigationTab.Dashboard)} icon={<IconDashboard />} label="Dash" themeColors={themeColors} />
        <MobileNavItem active={activeTab === NavigationTab.Customers} onClick={() => navigateTo(NavigationTab.Customers)} icon={<IconCustomers />} label="Clients" themeColors={themeColors} />
        <MobileNavItem active={activeTab === NavigationTab.Sales} onClick={() => navigateTo(NavigationTab.Sales)} icon={<IconSales />} label="Bills" themeColors={themeColors} />
        <MobileNavItem active={activeTab === NavigationTab.Invoices} onClick={() => { setSelectedInvoicingSale(null); navigateTo(NavigationTab.Invoices); }} icon={<IconInvoices />} label="Invoices" themeColors={themeColors} />
        <button 
          onClick={() => setIsMobileMenuOpen(true)} 
          className="flex flex-col items-center space-y-1 text-slate-500 hover:text-indigo-600 active:scale-95 transition-all"
        >
          <span className="w-5 h-5 flex items-center justify-center">
            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M4 6h16M4 12h16M4 18h16" />
            </svg>
          </span>
          <span className="text-[9px] font-bold uppercase tracking-tight">All Menu</span>
        </button>
      </nav>
      
      {isBusinessModalOpen && data.business && (
        <BusinessEditModal business={data.business} isOpen={isBusinessModalOpen} onClose={() => setIsBusinessModalOpen(false)} onSave={(info) => { handleUpdateData(prev => ({ ...prev, business: info })); setIsBusinessModalOpen(false); }} />
      )}

      <SidebarEditorModal
        isOpen={isSidebarEditorOpen}
        onClose={() => setIsSidebarEditorOpen(false)}
        currentOrder={(data.sidebarOrder || DEFAULT_SIDEBAR_ORDER).concat(DEFAULT_SIDEBAR_ORDER.filter(id => !(data.sidebarOrder || DEFAULT_SIDEBAR_ORDER).includes(id)))}
        defaultOrder={DEFAULT_SIDEBAR_ORDER}
        onSave={(newOrder) => handleUpdateData({ sidebarOrder: newOrder })}
        availableItems={ALL_SIDEBAR_ITEMS.map(i => ({ id: i.id, label: i.label, icon: i.icon })) as any}
      />

      <KeyboardShortcutsModal
        isOpen={isShortcutsModalOpen}
        onClose={() => setIsShortcutsModalOpen(false)}
        onNavigate={navigateTo}
        activeTab={activeTab}
      />
      </div>
      </BrandProvider>
    </PermissionProvider>
  );
};

const NavItem: React.FC<{ active: boolean; onClick: () => void; icon: React.ReactNode; label: string; shortcutHint?: string }> = ({ active, onClick, icon, label, shortcutHint }) => {
  const [showShortcut, setShowShortcut] = useState(false);
  const hoverTimerRef = useRef<NodeJS.Timeout | null>(null);

  const handleMouseEnter = () => {
    if (hoverTimerRef.current) clearTimeout(hoverTimerRef.current);
    // Show shortcut hint after hovering or placing cursor on menu for 1 second
    hoverTimerRef.current = setTimeout(() => {
      setShowShortcut(true);
    }, 1000);
  };

  const handleMouseLeave = () => {
    if (hoverTimerRef.current) clearTimeout(hoverTimerRef.current);
    setShowShortcut(false);
  };

  const handleTouchStart = () => {
    if (hoverTimerRef.current) clearTimeout(hoverTimerRef.current);
    // Show shortcut hint on long press (~600ms)
    hoverTimerRef.current = setTimeout(() => {
      setShowShortcut(true);
    }, 600);
  };

  const handleTouchEnd = () => {
    if (hoverTimerRef.current) clearTimeout(hoverTimerRef.current);
    setTimeout(() => setShowShortcut(false), 1200);
  };

  return (
    <button 
      onClick={onClick} 
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
      onTouchCancel={handleTouchEnd}
      className={`w-full flex items-center px-4 py-3 rounded-lg transition-all duration-200 group relative overflow-hidden ${active ? 'bg-white/20 text-white font-semibold' : 'text-white/60 hover:bg-white/10 hover:text-white'}`}
    >
      <div className="flex items-center space-x-3 min-w-0">
        <span className="w-6 h-6 shrink-0">{icon}</span>
        <span className="truncate">{label}</span>
      </div>
      {shortcutHint && (
        <span className={`absolute right-4 text-[10px] font-mono font-bold px-1.5 py-0.5 rounded transition-all duration-300 ease-out ${showShortcut ? 'opacity-100 scale-100 translate-x-0' : 'opacity-0 scale-90 translate-x-4 pointer-events-none'} ${active ? 'bg-white/30 text-white' : 'bg-[#1e293b] text-white shadow-md border border-white/10 z-10'}`}>
          {shortcutHint}
        </span>
      )}
    </button>
  );
};

const MobileNavItem: React.FC<{ active: boolean; onClick: () => void; icon: React.ReactNode; label: string; themeColors: any }> = ({ active, onClick, icon, label, themeColors }) => (
  <button onClick={onClick} className={`flex flex-col items-center space-y-1 ${active ? themeColors.text : 'text-slate-400'}`}>
    {icon}
    <span className="text-[10px] font-medium">{label}</span>
  </button>
);

export default App;