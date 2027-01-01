import React, { useState, useMemo, useEffect } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { AppData, Customer, Sale, PaymentMethod, Settlement } from '../types';
import { 
  IconAdd, 
  IconPrint, 
  IconEdit, 
  IconTrash, 
  IconSearch, 
  IconPhone, 
  IconMail, 
  IconUser 
} from './Icons';
import { printElement } from '../utils/printer';
import { saveOrDownloadFile } from '../utils/fileSaver';
import { canViewSensitiveFinancials } from '../utils/rbac';

interface CustomersProps {
  data: AppData;
  updateData: (updater: (prev: AppData) => AppData) => void;
  onNavigateToInvoices?: (sale: Sale) => void;
  initialCustomer?: Customer | null;
  onClearInitialCustomer?: () => void;
}

type SummaryPeriod = 'week' | 'month' | 'year';
type IndividualPrintMode = 'full' | 'sales_only' | 'pending_only' | 'summary' | 'settlements' | 'weekly' | 'date_range';
type PrintSize = 'A4' | 'Thermal80' | 'Thermal58';
type CustomerSortKey = 'name' | 'dues' | 'revenue' | 'date' | 'credit_limit';
type SortDirection = 'asc' | 'desc';
type CustomerCategoryFilter = 'All' | 'Retail' | 'Wholesale' | 'Distributor' | 'Restaurant' | 'Regular';
type ViewLayout = 'grid' | 'table';

const formatDate = (dateStr: string) => {
  if (!dateStr) return '';
  if (dateStr.includes('T')) {
    return new Date(dateStr).toLocaleDateString('en-GB');
  }
  return dateStr.split('-').reverse().join('/');
};

const formatCurrency = (val: number | undefined | null) => {
  return `₹${Number(val || 0).toLocaleString('en-IN')}`;
};

const getCategoryColor = (category?: string) => {
  switch (category?.toLowerCase()) {
    case 'wholesale':
      return 'bg-purple-100 text-purple-800 border-purple-200';
    case 'distributor':
      return 'bg-blue-100 text-blue-800 border-blue-200';
    case 'restaurant':
      return 'bg-amber-100 text-amber-800 border-amber-200';
    case 'retail':
      return 'bg-emerald-100 text-emerald-800 border-emerald-200';
    case 'regular':
    default:
      return 'bg-slate-100 text-slate-700 border-slate-200';
  }
};

const Customers: React.FC<CustomersProps> = ({ 
  data, 
  updateData, 
  onNavigateToInvoices, 
  initialCustomer, 
  onClearInitialCustomer 
}) => {
  // Navigation & Modal States
  const [showForm, setShowForm] = useState(false);
  const [editingCustomer, setEditingCustomer] = useState<Customer | null>(null);
  const [viewCustomer, setViewCustomer] = useState<Customer | null>(null);
  const [viewMode, setViewMode] = useState<'list' | 'settlements'>('list');
  const [layoutMode, setLayoutMode] = useState<ViewLayout>('grid');

  // Permission & Sensitive Data Visibility Gates
  const canSeeFinancials = canViewSensitiveFinancials(data.currentUser, data.roles, 'financials');
  const canSeeRevenue = canViewSensitiveFinancials(data.currentUser, data.roles, 'revenue');
  const canSeeDues = canViewSensitiveFinancials(data.currentUser, data.roles, 'dues');

  // Quick Settle Modal State
  const [settleModalCustomer, setSettleModalCustomer] = useState<Customer | null>(null);
  const [quickSettleAmount, setQuickSettleAmount] = useState('');
  const [quickSettleDate, setQuickSettleDate] = useState(new Date().toISOString().split('T')[0]);
  const [quickSettleMethod, setQuickSettleMethod] = useState<PaymentMethod>('Cash');
  const [quickSettleNotes, setQuickSettleNotes] = useState('');

  // Status & Toast Feedback
  const [actionStatus, setActionStatus] = useState<string | null>(null);

  // Search, Filters & Sorting
  const [searchTerm, setSearchTerm] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<CustomerCategoryFilter>('All');
  const [onlyPendingFilter, setOnlyPendingFilter] = useState(false);
  const [overCreditLimitOnly, setOverCreditLimitOnly] = useState(false);
  const [sortKey, setSortKey] = useState<CustomerSortKey>('dues');
  const [sortDirection, setSortDirection] = useState<SortDirection>('desc');

  // Summary and Detail Print States
  const [showSummary, setShowSummary] = useState(false);
  const [summaryPeriod, setSummaryPeriod] = useState<SummaryPeriod>('month');
  const [isPrintingGlobalSummary, setIsPrintingGlobalSummary] = useState(false);
  const [indivPrintMode, setIndivPrintMode] = useState<IndividualPrintMode>('full');
  const [indivIncludeDues, setIndivIncludeDues] = useState(true);
  const [printSize, setPrintSize] = useState<PrintSize>('A4');
  const [selectedSettlementDate, setSelectedSettlementDate] = useState<string | null>(null);
  const [dateRange, setDateRange] = useState({ 
    start: new Date(new Date().setDate(new Date().getDate() - 30)).toISOString().split('T')[0], 
    end: new Date().toISOString().split('T')[0] 
  });
  const [settlementHistoryDate, setSettlementHistoryDate] = useState('');

  // Form State
  const [formData, setFormData] = useState({
    name: '',
    phone: '',
    email: '',
    address: '',
    gst: '',
    category: 'Retail' as 'Retail' | 'Wholesale' | 'Distributor' | 'Restaurant' | 'Regular',
    creditLimit: '',
    notes: ''
  });

  // Global Settlements Manager State
  const [settlementFilter, setSettlementFilter] = useState({ start: '', end: '' });
  const [settlementSearch, setSettlementSearch] = useState('');
  const [newSettlement, setNewSettlement] = useState({
    customerName: '',
    amount: '',
    date: new Date().toISOString().split('T')[0],
    notes: '',
    paymentMethod: 'Cash' as PaymentMethod
  });

  const isAdmin = data.currentUser?.role === 'admin' || data.currentUser?.role === 'super_admin';

  useEffect(() => {
    if (initialCustomer) {
      setViewCustomer(initialCustomer);
      if (onClearInitialCustomer) onClearInitialCustomer();
    }
  }, [initialCustomer, onClearInitialCustomer]);

  const showStatusFeedback = (msg: string) => {
    setActionStatus(msg);
    setTimeout(() => setActionStatus(null), 4000);
  };

  // Helper: Get Lifetime Revenue for a specific customer
  const getCustomerRevenue = (customerId: string) => {
    return (data.sales || [])
      .filter((s: Sale) => s.customerId === customerId && !s.isMistake)
      .reduce((sum: number, s: Sale) => sum + s.totalAmount, 0);
  };

  // Helper: Get Total Invoice Count for a customer
  const getCustomerInvoiceCount = (customerId: string) => {
    return (data.sales || []).filter((s: Sale) => s.customerId === customerId && !s.isMistake).length;
  };

  // Helper: Send WhatsApp Due Reminder
  const sendWhatsAppReminder = (customer: Customer) => {
    const cleanPhone = customer.phone.replace(/[^0-9]/g, '');
    const bizName = data.business?.name || 'A M Food Processing';
    const upiText = data.business?.upiId ? `\n\nDirect UPI ID for payment: *${data.business.upiId}*` : '';
    
    // Find unpaid sales
    const unpaidSales = (data.sales || [])
      .filter(s => s.customerId === customer.id && !s.isMistake && s.paymentMethod === 'Pending')
      .slice(0, 3);
    
    let billsList = '';
    if (unpaidSales.length > 0) {
      billsList = '\n\n*Pending Invoices:*' + unpaidSales.map(s => `\n• #${s.invoiceNumber} (${formatDate(s.date)}): ₹${s.totalAmount.toLocaleString()}`).join('');
    }

    const text = `*Payment Reminder from ${bizName}*\n\nDear ${customer.name},\nThis is a gentle reminder that your current outstanding dues with us stand at *₹${customer.pendingBalance.toLocaleString()}*.${billsList}${upiText}\n\nKindly arrange to settle the balance at your convenience.\n\nThank you for your business!`;
    
    const formattedPhone = cleanPhone.length === 10 ? '91' + cleanPhone : cleanPhone;
    const url = `https://wa.me/${formattedPhone}?text=${encodeURIComponent(text)}`;
    window.open(url, '_blank');
    showStatusFeedback(`WhatsApp reminder opened for ${customer.name}`);
  };

  // Send WhatsApp Statement
  const sendWhatsAppStatement = (customer: Customer) => {
    const cleanPhone = customer.phone.replace(/[^0-9]/g, '');
    const bizName = data.business?.name || 'A M Food Processing';
    const lifetimeRev = getCustomerRevenue(customer.id);
    const invoiceCount = getCustomerInvoiceCount(customer.id);

    const text = `*Account Statement from ${bizName}*\n\nCustomer: *${customer.name}*\nContact: ${customer.phone}\n\n*Summary:*\n• Total Bills: ${invoiceCount}\n• Lifetime Purchases: ₹${lifetimeRev.toLocaleString()}\n• Current Outstanding Dues: *₹${customer.pendingBalance.toLocaleString()}*\n\nStatement Date: ${new Date().toLocaleDateString('en-GB')}\nThank you!`;
    const formattedPhone = cleanPhone.length === 10 ? '91' + cleanPhone : cleanPhone;
    const url = `https://wa.me/${formattedPhone}?text=${encodeURIComponent(text)}`;
    window.open(url, '_blank');
    showStatusFeedback(`Statement sent to WhatsApp for ${customer.name}`);
  };

  // Master KPI Metrics
  const metrics = useMemo(() => {
    const customers = data.customers || [];
    const allSales = (data.sales || []).filter(s => !s.isMistake);
    
    const totalCustomers = customers.length;
    const debtors = customers.filter(c => (c.pendingBalance || 0) > 0);
    const totalDues = debtors.reduce((sum, c) => sum + (c.pendingBalance || 0), 0);
    
    const totalLifetimeRevenue = allSales.reduce((sum, s) => sum + s.totalAmount, 0);
    const avgRevenuePerCustomer = totalCustomers > 0 ? Math.round(totalLifetimeRevenue / totalCustomers) : 0;
    
    const overCreditLimitCount = customers.filter(c => c.creditLimit && c.creditLimit > 0 && (c.pendingBalance || 0) > c.creditLimit).length;

    // Total settlements recorded
    const settledSum = (data.settlements || []).filter(s => s.status === 'Settled').reduce((sum, s) => sum + s.amount, 0);

    return {
      totalCustomers,
      debtorCount: debtors.length,
      totalDues,
      totalLifetimeRevenue,
      avgRevenuePerCustomer,
      overCreditLimitCount,
      settledSum
    };
  }, [data.customers, data.sales, data.settlements]);

  // Sorted and Filtered Customer List
  const sortedAndFilteredCustomers = useMemo<Customer[]>(() => {
    const filteredList = (data.customers || []).filter((c: Customer) => {
      const searchLower = searchTerm.toLowerCase().trim();
      const matchesSearch = !searchTerm || 
        c.name.toLowerCase().includes(searchLower) || 
        c.phone.includes(searchTerm) ||
        (c.email && c.email.toLowerCase().includes(searchLower)) ||
        (c.address && c.address.toLowerCase().includes(searchLower)) ||
        (c.gst && c.gst.toLowerCase().includes(searchLower)) ||
        (c.category && c.category.toLowerCase().includes(searchLower)) ||
        (c.notes && c.notes.toLowerCase().includes(searchLower));

      const matchesPending = onlyPendingFilter ? ((c.pendingBalance || 0) > 0) : true;
      const matchesCategory = categoryFilter === 'All' ? true : (c.category === categoryFilter || (!c.category && categoryFilter === 'Regular'));
      const matchesCreditLimit = overCreditLimitOnly ? (Boolean(c.creditLimit && c.creditLimit > 0 && (c.pendingBalance || 0) > c.creditLimit)) : true;

      return matchesSearch && matchesPending && matchesCategory && matchesCreditLimit;
    });

    return [...filteredList].sort((a, b) => {
      let comparison = 0;
      switch (sortKey) {
        case 'name':
          comparison = a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
          break;
        case 'dues':
          comparison = (a.pendingBalance || 0) - (b.pendingBalance || 0);
          break;
        case 'revenue':
          comparison = getCustomerRevenue(a.id) - getCustomerRevenue(b.id);
          break;
        case 'date':
          comparison = (a.createdAt || '').localeCompare(b.createdAt || '');
          break;
        case 'credit_limit':
          comparison = (a.creditLimit || 0) - (b.creditLimit || 0);
          break;
      }
      return sortDirection === 'asc' ? comparison : -comparison;
    });
  }, [data.customers, data.sales, searchTerm, sortKey, sortDirection, onlyPendingFilter, categoryFilter, overCreditLimitOnly]);

  const toggleSort = (key: CustomerSortKey) => {
    if (sortKey === key) {
      setSortDirection(sortDirection === 'asc' ? 'desc' : 'asc');
    } else {
      setSortKey(key);
      setSortDirection(key === 'name' || key === 'date' ? 'asc' : 'desc');
    }
  };

  const SortButton: React.FC<{ label: string; keyName: CustomerSortKey }> = ({ label, keyName }) => (
    <button 
      onClick={() => toggleSort(keyName)}
      className={`px-3 py-1.5 rounded-lg text-[10px] font-black uppercase tracking-wider transition-all flex items-center space-x-1 border shadow-xs ${
        sortKey === keyName 
          ? 'bg-indigo-600 text-white border-indigo-700' 
          : 'bg-white text-slate-600 border-slate-200 hover:border-indigo-300 hover:text-indigo-600'
      }`}
    >
      <span>{label}</span>
      <span className={`transition-transform duration-200 ${sortKey === keyName && sortDirection === 'desc' ? 'rotate-180' : ''}`}>
        {sortKey === keyName ? (
          <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M5 15l7-7 7 7" /></svg>
        ) : (
          <svg className="w-3 h-3 opacity-30" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M8 9l4-4 4 4m0 6l-4 4-4-4" /></svg>
        )}
      </span>
    </button>
  );

  // Settlement Groups for individual customer view
  const settlementGroups = useMemo((): Record<string, Sale[]> => {
    if (!viewCustomer) return {};
    const settledSales = (data.sales || []).filter(s => 
      s.customerId === viewCustomer.id && 
      !s.isMistake && 
      s.paidDate && 
      s.originalPaymentMethod === 'Pending'
    );
    
    const groups: Record<string, Sale[]> = {};
    settledSales.forEach(s => {
      const d = s.paidDate!;
      if (!groups[d]) groups[d] = [];
      groups[d].push(s);
    });
    return groups;
  }, [data.sales, viewCustomer]);

  // Customer Form Submission (Add / Edit)
  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const customerData = {
      name: formData.name.trim().toUpperCase(),
      phone: formData.phone.trim(),
      email: formData.email.trim() || undefined,
      address: formData.address.trim() || undefined,
      gst: formData.gst.trim().toUpperCase() || undefined,
      category: formData.category,
      creditLimit: formData.creditLimit ? Number(formData.creditLimit) : undefined,
      notes: formData.notes.trim() || undefined
    };

    if (editingCustomer) {
      updateData(prev => ({
        ...prev,
        customers: prev.customers.map(c => c.id === editingCustomer.id ? { ...c, ...customerData, updatedAt: new Date().toISOString() } : c)
      }));
      if (viewCustomer && viewCustomer.id === editingCustomer.id) {
        setViewCustomer(prev => prev ? { ...prev, ...customerData } : null);
      }
      showStatusFeedback(`Customer ${customerData.name} updated successfully.`);
    } else {
      const newCustomer: Customer = {
        id: crypto.randomUUID(),
        ...customerData,
        createdAt: new Date().toISOString(),
        pendingBalance: 0
      };
      updateData(prev => ({
        ...prev,
        customers: [newCustomer, ...prev.customers]
      }));
      showStatusFeedback(`New customer ${customerData.name} enrolled successfully.`);
    }
    closeForm();
  };

  const closeForm = () => {
    setShowForm(false);
    setEditingCustomer(null);
    setFormData({ 
      name: '', 
      phone: '', 
      email: '', 
      address: '', 
      gst: '', 
      category: 'Retail', 
      creditLimit: '', 
      notes: '' 
    });
  };

  const startEdit = (customer: Customer) => {
    setEditingCustomer(customer);
    setFormData({
      name: customer.name,
      phone: customer.phone,
      email: customer.email || '',
      address: customer.address || '',
      gst: customer.gst || '',
      category: (customer.category as any) || 'Retail',
      creditLimit: customer.creditLimit ? customer.creditLimit.toString() : '',
      notes: customer.notes || ''
    });
    setShowForm(true);
  };

  const deleteCustomer = (id: string) => {
    if (!isAdmin) return;
    if (!window.confirm('Are you sure you want to move this customer to the recycle bin?')) return;
    updateData(prev => {
      const customer = prev.customers.find(c => c.id === id);
      if (!customer) return prev;
      return {
        ...prev,
        customers: prev.customers.filter(c => c.id !== id),
        recycleBin: {
          ...prev.recycleBin,
          customers: [...(prev.recycleBin?.customers || []), { ...customer, deletedAt: new Date().toISOString() }]
        }
      };
    });
    if (viewCustomer?.id === id) setViewCustomer(null);
    showStatusFeedback('Customer moved to Recycle Bin.');
  };

  // Process Direct Collection / Payment Settlement
  const executePaymentSettlement = (targetCustomer: Customer, amountToClear: number, date: string, method: PaymentMethod, notes?: string) => {
    if (isNaN(amountToClear) || amountToClear <= 0) return;

    updateData(prev => {
      let remainingPayment = amountToClear;
      const updatedSales = [...prev.sales];
      
      // FIFO Orderly clearance of pending invoices
      const pendingSales = updatedSales
        .filter(s => s.customerId === targetCustomer.id && s.paymentMethod === 'Pending' && !s.isMistake)
        .sort((a, b) => a.date.localeCompare(b.date));

      for (let sale of pendingSales) {
        if (remainingPayment <= 0) break;
        if (remainingPayment >= sale.totalAmount) {
          remainingPayment -= sale.totalAmount;
          const saleIdx = updatedSales.findIndex(s => s.id === sale.id);
          if (saleIdx !== -1) {
            updatedSales[saleIdx] = { 
              ...updatedSales[saleIdx], 
              paymentMethod: method, 
              originalPaymentMethod: 'Pending',
              paidDate: date 
            };
          }
        } else {
          break;
        }
      }

      // Create Settlement Record
      const newSettlementRecord: Settlement = {
        id: crypto.randomUUID(),
        customerId: targetCustomer.id,
        customerName: targetCustomer.name,
        date: date,
        amount: amountToClear,
        status: 'Settled',
        paymentMethod: method as any,
        notes: notes || 'Direct Collection'
      };

      const updatedCustomers = prev.customers.map(c => 
        c.id === targetCustomer.id 
          ? { ...c, pendingBalance: Math.max(0, (c.pendingBalance || 0) - amountToClear) } 
          : c
      );

      return {
        ...prev,
        sales: updatedSales,
        customers: updatedCustomers,
        settlements: [newSettlementRecord, ...(prev.settlements || [])]
      };
    });

    if (viewCustomer && viewCustomer.id === targetCustomer.id) {
      setViewCustomer(prev => prev ? { ...prev, pendingBalance: Math.max(0, (prev.pendingBalance || 0) - amountToClear) } : null);
    }

    showStatusFeedback(`₹${amountToClear.toLocaleString()} collection recorded for ${targetCustomer.name} via ${method}.`);
  };

  const handleOpenQuickSettle = (customer: Customer) => {
    setSettleModalCustomer(customer);
    setQuickSettleAmount((customer.pendingBalance || 0) > 0 ? (customer.pendingBalance || 0).toString() : '');
    setQuickSettleDate(new Date().toISOString().split('T')[0]);
    setQuickSettleMethod('Cash');
    setQuickSettleNotes('Account clearance');
  };

  const handleQuickSettleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!settleModalCustomer) return;
    const amount = Number(quickSettleAmount);
    if (!amount || amount <= 0) return;

    executePaymentSettlement(settleModalCustomer, amount, quickSettleDate, quickSettleMethod, quickSettleNotes);
    setSettleModalCustomer(null);
    setQuickSettleAmount('');
  };

  // Export Customer List to CSV
  const handleExportCustomersCSV = async () => {
    const rows = [
      [`Customer Directory Export - ${data.business?.name || 'A M Food Processing'}`],
      ['Name', 'Category', 'Phone', 'Email', 'Address', 'GSTIN', 'Credit Limit (₹)', 'Pending Dues (₹)', 'Total Lifetime Sales (₹)', 'Total Bills', 'Joined Date', 'Notes']
    ];

    sortedAndFilteredCustomers.forEach(c => {
      rows.push([
        c.name,
        c.category || 'Regular',
        c.phone,
        c.email || 'N/A',
        c.address || 'N/A',
        c.gst || 'N/A',
        (c.creditLimit || 0).toString(),
        (c.pendingBalance || 0).toString(),
        getCustomerRevenue(c.id).toString(),
        getCustomerInvoiceCount(c.id).toString(),
        formatDate(c.createdAt),
        c.notes || ''
      ]);
    });

    const csvString = rows.map(r => r.map(cell => `"${cell.replace(/"/g, '""')}"`).join(",")).join("\n");
    const filename = `AM_Customers_Export_${new Date().toISOString().split('T')[0]}.csv`;
    await saveOrDownloadFile(filename, csvString, 'text/csv');
    showStatusFeedback(`Exported ${sortedAndFilteredCustomers.length} customers to CSV.`);
  };

  // Export Individual Customer Ledger to CSV
  const handleExportLedgerCSV = async (customer: Customer, entries: any[], openBal: number) => {
    const rows = [
      [`Customer Statement - ${customer.name} (${customer.phone})`],
      [`Generated: ${new Date().toLocaleDateString('en-GB')}`],
      [`Opening Balance: ₹${openBal.toLocaleString()}`],
      ['Date', 'Type / Event', 'Reference', 'Debit / Billed (₹)', 'Credit / Paid (₹)', 'Running Balance (₹)']
    ];

    entries.forEach(e => {
      rows.push([
        formatDate(e.date),
        e.type === 'INVOICE' ? 'Sale Invoice' : 'Payment Received',
        e.ref,
        e.debit > 0 ? e.debit.toString() : '0',
        e.credit > 0 ? e.credit.toString() : '0',
        e.balance.toString()
      ]);
    });

    const csvString = rows.map(r => r.map(cell => `"${cell.replace(/"/g, '""')}"`).join(",")).join("\n");
    const filename = `Ledger_${customer.name.replace(/[^a-zA-Z0-9]/g, '_')}_${new Date().toISOString().split('T')[0]}.csv`;
    await saveOrDownloadFile(filename, csvString, 'text/csv');
    showStatusFeedback(`Exported ledger for ${customer.name} to CSV.`);
  };

  // Filtered Sales for Individual Customer Detail
  const customerSales = useMemo(() => {
    if (!viewCustomer) return [];
    let filtered = (data.sales || []).filter(s => s.customerId === viewCustomer.id && !s.isMistake);
    
    if (indivPrintMode === 'pending_only') {
      filtered = filtered.filter(s => s.paymentMethod === 'Pending');
    } else if (indivPrintMode === 'settlements' && selectedSettlementDate) {
      filtered = filtered.filter(s => s.paidDate === selectedSettlementDate && s.originalPaymentMethod === 'Pending');
    } else if (indivPrintMode === 'weekly') {
      const sevenDaysAgo = new Date();
      sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7);
      const sevenDaysAgoStr = sevenDaysAgo.toISOString().split('T')[0];
      filtered = filtered.filter(s => s.date >= sevenDaysAgoStr);
    } else if (indivPrintMode === 'date_range') {
      if (dateRange.start && dateRange.end) {
        filtered = filtered.filter(s => s.date >= dateRange.start && s.date <= dateRange.end);
      }
    }

    return filtered.sort((a, b) => b.date.localeCompare(a.date));
  }, [data.sales, viewCustomer, indivPrintMode, selectedSettlementDate, dateRange]);

  // Ledger calculation with running balance
  const { openingBalance, ledgerEntries } = useMemo(() => {
    if (!viewCustomer || indivPrintMode !== 'date_range') return { openingBalance: 0, ledgerEntries: [] };

    const start = dateRange.start;
    const end = dateRange.end;
    const sales = (data.sales || []).filter(s => s.customerId === viewCustomer.id && !s.isMistake);

    // Calculate Opening Balance (Dues before start date)
    const opening = sales.reduce((sum, s) => {
      if (s.date < start) {
        if (s.originalPaymentMethod === 'Pending' || s.paymentMethod === 'Pending') {
           if (s.paymentMethod === 'Pending' || (s.paidDate && s.paidDate >= start)) {
             return sum + s.totalAmount;
           }
        }
      }
      return sum;
    }, 0);

    // Build Ledger Entries
    const entries: { date: string; type: 'INVOICE' | 'PAYMENT'; ref: string; debit: number; credit: number; original: Sale }[] = [];

    sales.forEach(s => {
      if (s.date >= start && s.date <= end) {
        entries.push({
          date: s.date,
          type: 'INVOICE',
          ref: s.invoiceNumber,
          debit: s.totalAmount,
          credit: 0,
          original: s
        });
      }

      if (s.paymentMethod !== 'Pending') {
        let pDate = s.date;
        let isPaymentEvent = true;

        if (s.originalPaymentMethod === 'Pending') {
           if (s.paidDate) pDate = s.paidDate;
           else isPaymentEvent = false;
        }

        if (isPaymentEvent && pDate >= start && pDate <= end) {
          entries.push({
            date: pDate,
            type: 'PAYMENT',
            ref: s.invoiceNumber,
            debit: 0,
            credit: s.totalAmount,
            original: s
          });
        }
      }
    });

    entries.sort((a, b) => {
      const dateDiff = a.date.localeCompare(b.date);
      if (dateDiff !== 0) return dateDiff;
      return a.type === 'INVOICE' ? -1 : 1;
    });

    let runningBalance = opening;
    const entriesWithBalance = entries.map(e => {
       if (e.type === 'INVOICE') runningBalance += e.debit;
       if (e.type === 'PAYMENT') runningBalance -= e.credit;
       return { ...e, balance: runningBalance };
    });

    return { openingBalance: opening, ledgerEntries: entriesWithBalance };
  }, [data.sales, viewCustomer, indivPrintMode, dateRange]);

  const volumeAnalysis = useMemo(() => {
    if (!viewCustomer) return [];
    const sales = (data.sales || []).filter(s => s.customerId === viewCustomer.id && !s.isMistake);
    const totals: Record<string, number> = {};
    
    sales.forEach(sale => {
        sale.items.forEach(item => {
            let unit = (item.unit || 'Units').toLowerCase().trim();
            if (unit === 'kgs' || unit === 'kilogram' || unit === 'kilograms') unit = 'kg';
            if (unit === 'gm' || unit === 'gms' || unit === 'gram' || unit === 'grams') unit = 'g';
            if (unit === 'ltr' || unit === 'liter' || unit === 'liters') unit = 'l';
            if (unit === 'ml' || unit === 'milli') unit = 'ml';
            if (unit === 'pcs' || unit === 'pieces' || unit === 'nos') unit = 'pcs';

            totals[unit] = (totals[unit] || 0) + Number(item.quantity || 0);
        });
    });
    
    return Object.entries(totals)
        .filter(([_, qty]) => qty > 0)
        .sort((a, b) => b[1] - a[1]);
  }, [data.sales, viewCustomer]);

  const handleQuickPrint = (customer: Customer, mode: IndividualPrintMode) => {
    setViewCustomer(customer);
    setIndivPrintMode(mode);
    setTimeout(() => {
      printElement('customer-print-area', `Customer Ledger - ${customer.name}`);
    }, 400);
  };

  const handleSettlementPrint = (date: string) => {
    setSelectedSettlementDate(date);
    setIndivPrintMode('settlements');
    setTimeout(() => {
      printElement('customer-print-area', `Settlement Receipt - ${date}`);
    }, 400);
  };

  const handleGlobalSummaryPrint = () => {
    setIsPrintingGlobalSummary(true);
    setTimeout(() => {
      printElement('global-summary-print', 'Customer Balances Summary');
      setIsPrintingGlobalSummary(false);
    }, 400);
  };

  const globalCustomerSummary = useMemo<(Customer & { totalSalesRevenue: number })[]>(() => {
    return sortedAndFilteredCustomers.map(c => ({
      ...c,
      totalSalesRevenue: getCustomerRevenue(c.id)
    }));
  }, [sortedAndFilteredCustomers, data.sales]);

  // Settlements Management Log
  const filteredSettlements = useMemo(() => {
    let list = data.settlements || [];
    if (settlementSearch) {
      list = list.filter(s => s.customerName.toLowerCase().includes(settlementSearch.toLowerCase()));
    }
    if (settlementFilter.start) {
      list = list.filter(s => s.date >= settlementFilter.start);
    }
    if (settlementFilter.end) {
      list = list.filter(s => s.date <= settlementFilter.end);
    }
    return list.sort((a, b) => b.date.localeCompare(a.date));
  }, [data.settlements, settlementSearch, settlementFilter]);

  const totalSettledAmount = useMemo(() => filteredSettlements.filter(s => s.status === 'Settled').reduce((sum, s) => sum + s.amount, 0), [filteredSettlements]);
  const totalUnsettledAmount = useMemo(() => filteredSettlements.filter(s => s.status === 'Unsettled').reduce((sum, s) => sum + s.amount, 0), [filteredSettlements]);

  const handleAddGlobalSettlement = (e: React.FormEvent) => {
    e.preventDefault();
    const amount = Number(newSettlement.amount);
    if (!amount || amount <= 0) return;

    const settlement: Settlement = {
      id: crypto.randomUUID(),
      customerId: 'manual',
      customerName: newSettlement.customerName.trim().toUpperCase(),
      date: newSettlement.date,
      amount: amount,
      status: 'Settled',
      paymentMethod: newSettlement.paymentMethod as any,
      notes: newSettlement.notes
    };

    const existingCustomer = data.customers.find(c => c.name.toLowerCase() === newSettlement.customerName.toLowerCase());
    if (existingCustomer) {
      settlement.customerId = existingCustomer.id;
    }

    updateData(prev => {
      let updatedCustomers = [...prev.customers];
      let updatedSales = [...prev.sales];

      if (existingCustomer) {
        updatedCustomers = updatedCustomers.map(c => 
          c.id === existingCustomer.id ? { ...c, pendingBalance: Math.max(0, (c.pendingBalance || 0) - amount) } : c
        );

        let remainingPayment = amount;
        const pendingSales = updatedSales
          .filter(s => s.customerId === existingCustomer.id && s.paymentMethod === 'Pending' && !s.isMistake)
          .sort((a, b) => a.date.localeCompare(b.date));

        for (let sale of pendingSales) {
          if (remainingPayment <= 0) break;
          if (remainingPayment >= sale.totalAmount) {
            remainingPayment -= sale.totalAmount;
            const saleIdx = updatedSales.findIndex(s => s.id === sale.id);
            if (saleIdx !== -1) {
              updatedSales[saleIdx] = { 
                ...updatedSales[saleIdx], 
                paymentMethod: newSettlement.paymentMethod, 
                originalPaymentMethod: 'Pending', 
                paidDate: newSettlement.date 
              };
            }
          }
        }
      }

      return {
        ...prev,
        customers: updatedCustomers,
        sales: updatedSales,
        settlements: [settlement, ...(prev.settlements || [])]
      };
    });

    setNewSettlement({ 
      customerName: '', 
      amount: '', 
      date: new Date().toISOString().split('T')[0], 
      notes: '', 
      paymentMethod: 'Cash' 
    });
    showStatusFeedback(`Settlement of ₹${amount.toLocaleString()} recorded.`);
  };

  const deleteSettlementRecord = (id: string) => {
    if (!isAdmin) return;
    if (!window.confirm('Delete this settlement record?')) return;
    updateData(prev => ({
      ...prev,
      settlements: (prev.settlements || []).filter(s => s.id !== id)
    }));
    showStatusFeedback('Settlement record deleted.');
  };

  // SETTLEMENTS VIEW
  if (viewMode === 'settlements') {
    return (
      <div className="space-y-6 animate-in fade-in duration-300">
        {/* Toast Feedback */}
        {actionStatus && (
          <div className="p-3.5 bg-indigo-900 text-indigo-100 rounded-2xl text-xs font-bold shadow-xl border border-indigo-700 flex items-center justify-between animate-in slide-in-from-top-2">
            <span>{actionStatus}</span>
            <button onClick={() => setActionStatus(null)} className="text-indigo-300 hover:text-white text-xs ml-2">✕</button>
          </div>
        )}

        <div className="bg-white p-5 rounded-3xl border border-slate-200 shadow-xs flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
          <div className="flex items-center gap-3">
            <button 
              onClick={() => setViewMode('list')} 
              className="p-2 hover:bg-slate-100 rounded-xl text-slate-600 transition-colors flex items-center gap-1.5 font-bold text-xs uppercase"
            >
              <svg className="w-5 h-5 text-slate-500" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M10 19l-7-7m0 0l7-7m-7 7h18" /></svg>
              <span>Back to Customers</span>
            </button>
            <h2 className="text-lg font-black text-slate-800 uppercase tracking-tight">Settlements & Collections Register</h2>
          </div>
          
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="flex items-center gap-1.5 px-3.5 py-1.5 bg-emerald-50 border border-emerald-200 rounded-xl">
              <span className="text-[10px] font-black text-emerald-700 uppercase tracking-wider">Settled:</span>
              <span className="text-xs font-black text-emerald-800">₹{totalSettledAmount.toLocaleString()}</span>
            </div>
            <input 
              type="date" 
              value={settlementFilter.start} 
              onChange={e => setSettlementFilter({...settlementFilter, start: e.target.value})} 
              className="px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold outline-none" 
            />
            <span className="text-slate-400 font-bold text-xs">to</span>
            <input 
              type="date" 
              value={settlementFilter.end} 
              onChange={e => setSettlementFilter({...settlementFilter, end: e.target.value})} 
              className="px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold outline-none" 
            />
            <div className="relative">
              <input 
                type="text" 
                placeholder="Search Customer..." 
                value={settlementSearch} 
                onChange={e => setSettlementSearch(e.target.value)} 
                className="pl-8 pr-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium outline-none w-44" 
              />
              <svg className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" /></svg>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Add Settlement Form */}
          <div className="lg:col-span-1">
            <div className="bg-white p-6 rounded-3xl border border-slate-200 shadow-xs sticky top-6">
              <h3 className="text-xs font-black text-slate-800 uppercase tracking-wider mb-4 flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-full bg-emerald-500"></span>
                Record Settlement / Collection
              </h3>
              <form onSubmit={handleAddGlobalSettlement} className="space-y-4">
                <div>
                  <label className="block text-[10px] font-black text-slate-500 uppercase tracking-wider mb-1">Customer</label>
                  <input 
                    type="text" 
                    required 
                    list="customer-names-list" 
                    value={newSettlement.customerName} 
                    onChange={e => setNewSettlement({...newSettlement, customerName: e.target.value})} 
                    className="w-full px-3.5 py-2.5 border border-slate-200 rounded-xl outline-none font-bold text-xs uppercase bg-slate-50 focus:bg-white" 
                    placeholder="Enter or select customer..." 
                  />
                  <datalist id="customer-names-list">
                    {data.customers.map(c => <option key={c.id} value={c.name} />)}
                  </datalist>
                </div>

                <div>
                  <label className="block text-[10px] font-black text-slate-500 uppercase tracking-wider mb-1">Date</label>
                  <input 
                    type="date" 
                    required 
                    value={newSettlement.date} 
                    onChange={e => setNewSettlement({...newSettlement, date: e.target.value})} 
                    className="w-full px-3.5 py-2.5 border border-slate-200 rounded-xl outline-none font-bold text-xs bg-slate-50 focus:bg-white" 
                  />
                </div>

                <div>
                  <label className="block text-[10px] font-black text-slate-500 uppercase tracking-wider mb-1">Amount (₹)</label>
                  <input 
                    type="number" 
                    required 
                    min="1"
                    value={newSettlement.amount} 
                    onChange={e => setNewSettlement({...newSettlement, amount: e.target.value})} 
                    className="w-full px-3.5 py-2.5 border border-emerald-200 rounded-xl outline-none font-black text-base text-emerald-700 bg-emerald-50/50" 
                    placeholder="0.00" 
                  />
                </div>

                <div>
                  <label className="block text-[10px] font-black text-slate-500 uppercase tracking-wider mb-1">Payment Mode</label>
                  <select 
                    value={newSettlement.paymentMethod} 
                    onChange={e => setNewSettlement({...newSettlement, paymentMethod: e.target.value as PaymentMethod})}
                    className="w-full px-3.5 py-2.5 border border-slate-200 rounded-xl outline-none font-bold text-xs bg-slate-50"
                  >
                    <option value="Cash">Cash</option>
                    <option value="UPI">UPI</option>
                    <option value="Bank Transfer">Bank Transfer</option>
                    <option value="Card">Card</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[10px] font-black text-slate-500 uppercase tracking-wider mb-1">Notes / Reference</label>
                  <input 
                    type="text" 
                    value={newSettlement.notes} 
                    onChange={e => setNewSettlement({...newSettlement, notes: e.target.value})} 
                    className="w-full px-3.5 py-2.5 border border-slate-200 rounded-xl outline-none font-medium text-xs bg-slate-50" 
                    placeholder="e.g. Cheque #, UPI Ref..." 
                  />
                </div>

                <button 
                  type="submit" 
                  className="w-full py-3 bg-emerald-600 hover:bg-emerald-700 text-white font-black rounded-xl shadow-xs transition-all active:scale-95 text-xs uppercase tracking-wider"
                >
                  Save & Adjust Dues
                </button>
              </form>
            </div>
          </div>

          {/* Settlement Records List */}
          <div className="lg:col-span-2">
            <div className="bg-white rounded-3xl border border-slate-200 shadow-xs overflow-hidden">
              <table className="w-full text-left border-collapse">
                <thead className="bg-slate-50 border-b border-slate-200 text-[10px] font-black text-slate-500 uppercase tracking-wider">
                  <tr>
                    <th className="px-5 py-3.5">Date</th>
                    <th className="px-5 py-3.5">Customer</th>
                    <th className="px-5 py-3.5">Mode</th>
                    <th className="px-5 py-3.5 text-right">Amount</th>
                    <th className="px-5 py-3.5 text-center">Status</th>
                    {isAdmin && <th className="px-5 py-3.5 text-center">Action</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {filteredSettlements.map((s: any) => (
                    <tr key={s.id} className="hover:bg-slate-50/80 transition-colors">
                      <td className="px-5 py-3.5 font-bold text-slate-600">{formatDate(s.date)}</td>
                      <td className="px-5 py-3.5">
                        <p className="font-black text-slate-900 uppercase">{s.customerName}</p>
                        {s.notes && <p className="text-[10px] text-slate-400 italic truncate max-w-[180px]">{s.notes}</p>}
                      </td>
                      <td className="px-5 py-3.5 font-bold text-slate-600">{s.paymentMethod || 'Cash'}</td>
                      <td className="px-5 py-3.5 text-right font-black text-slate-900">₹{s.amount.toLocaleString()}</td>
                      <td className="px-5 py-3.5 text-center">
                        <span className="px-2.5 py-0.5 rounded-full text-[9px] font-black uppercase tracking-wider bg-emerald-50 text-emerald-700 border border-emerald-200">
                          {s.status || 'Settled'}
                        </span>
                      </td>
                      {isAdmin && (
                        <td className="px-5 py-3.5 text-center">
                          <button 
                            onClick={() => deleteSettlementRecord(s.id)} 
                            className="p-1.5 text-slate-400 hover:text-rose-600 rounded-lg transition-colors"
                            title="Delete Record"
                          >
                            <IconTrash className="w-4 h-4" />
                          </button>
                        </td>
                      )}
                    </tr>
                  ))}
                  {filteredSettlements.length === 0 && (
                    <tr>
                      <td colSpan={6} className="py-12 text-center text-slate-400 font-bold uppercase text-xs">
                        No settlements recorded
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // INDIVIDUAL CUSTOMER LEDGER & DETAIL VIEW
  if (viewCustomer) {
    const isThermal = printSize === 'Thermal80' || printSize === 'Thermal58';
    const isThermal58 = printSize === 'Thermal58';
    const revenue = getCustomerRevenue(viewCustomer.id);
    const invoiceCount = getCustomerInvoiceCount(viewCustomer.id);
    const hasDues = (viewCustomer.pendingBalance || 0) > 0;
    const isOverLimit = Boolean(viewCustomer.creditLimit && viewCustomer.creditLimit > 0 && viewCustomer.pendingBalance > viewCustomer.creditLimit);

    return (
      <div className="space-y-6 animate-in fade-in duration-300">
        {/* Toast Feedback */}
        {actionStatus && (
          <div className="no-print p-3.5 bg-indigo-900 text-indigo-100 rounded-2xl text-xs font-bold shadow-xl border border-indigo-700 flex items-center justify-between animate-in slide-in-from-top-2">
            <span>{actionStatus}</span>
            <button onClick={() => setActionStatus(null)} className="text-indigo-300 hover:text-white text-xs ml-2">✕</button>
          </div>
        )}

        {/* Action Header */}
        <div className="no-print flex flex-col md:flex-row md:items-center justify-between gap-4 bg-white p-5 rounded-3xl border border-slate-200 shadow-xs">
          <div className="flex items-center gap-3">
            <button 
              onClick={() => { setViewCustomer(null); setIndivPrintMode('full'); setSelectedSettlementDate(null); }} 
              className="text-slate-700 hover:text-indigo-600 font-bold flex items-center space-x-1.5 bg-slate-100 hover:bg-slate-200 px-3.5 py-2 rounded-xl transition-colors text-xs uppercase"
            >
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M15 19l-7-7 7-7" /></svg>
              <span>All Customers</span>
            </button>
            <span className="text-xs font-black text-slate-800 uppercase tracking-tight hidden sm:inline">
              {viewCustomer.name}
            </span>
          </div>
          
          <div className="flex flex-wrap items-center gap-2">
            {/* Mode Selector Tabs */}
            <div className="flex bg-slate-100 p-1 rounded-xl border border-slate-200">
              {(['full', 'pending_only', 'weekly', 'date_range', 'summary', 'settlements'] as IndividualPrintMode[]).map(m => (
                <button 
                  key={m}
                  onClick={() => setIndivPrintMode(m)} 
                  className={`px-3 py-1 rounded-lg text-[10px] font-black uppercase tracking-wider transition-all ${
                    indivPrintMode === m ? 'bg-white text-indigo-600 shadow-xs' : 'text-slate-500 hover:text-slate-800'
                  }`}
                >
                  {m === 'full' ? 'Full Ledger' : m === 'pending_only' ? 'Unpaid Dues' : m === 'weekly' ? '7 Days' : m === 'date_range' ? 'Date Range' : m === 'summary' ? 'Overview' : 'Settled'}
                </button>
              ))}
            </div>

            {indivPrintMode === 'date_range' && (
              <div className="flex items-center gap-1.5 p-1 rounded-xl border bg-slate-100 border-slate-200">
                <input 
                  type="date" 
                  value={dateRange.start} 
                  onChange={e => setDateRange(p => ({...p, start: e.target.value}))} 
                  className="px-2 py-1 text-[10px] font-bold rounded-lg border-slate-200 bg-white outline-none" 
                />
                <span className="text-slate-400 text-xs font-bold">to</span>
                <input 
                  type="date" 
                  value={dateRange.end} 
                  onChange={e => setDateRange(p => ({...p, end: e.target.value}))} 
                  className="px-2 py-1 text-[10px] font-bold rounded-lg border-slate-200 bg-white outline-none" 
                />
              </div>
            )}

            <select 
              value={printSize} 
              onChange={(e) => setPrintSize(e.target.value as PrintSize)}
              className="px-3 py-1.5 rounded-xl text-[10px] font-black uppercase border bg-white border-slate-200 text-slate-700 outline-none"
            >
              <option value="A4">A4 Print</option>
              <option value="Thermal80">80mm POS</option>
              <option value="Thermal58">58mm Mobile</option>
            </select>

            {/* WhatsApp Reminder / Statement */}
            {hasDues ? (
              <button 
                onClick={() => sendWhatsAppReminder(viewCustomer)}
                className="bg-emerald-600 hover:bg-emerald-700 text-white px-3.5 py-1.5 rounded-xl font-black text-xs uppercase tracking-wider shadow-xs transition-all active:scale-95 flex items-center gap-1"
                title="Send WhatsApp Due Notice"
              >
                <span>💬 Remind</span>
              </button>
            ) : (
              <button 
                onClick={() => sendWhatsAppStatement(viewCustomer)}
                className="bg-slate-700 hover:bg-slate-800 text-white px-3.5 py-1.5 rounded-xl font-black text-xs uppercase tracking-wider shadow-xs transition-all active:scale-95 flex items-center gap-1"
                title="Share Statement via WhatsApp"
              >
                <span>💬 Statement</span>
              </button>
            )}

            {/* Quick Settle Trigger */}
            <button 
              onClick={() => handleOpenQuickSettle(viewCustomer)}
              className="bg-indigo-600 hover:bg-indigo-700 text-white px-3.5 py-1.5 rounded-xl font-black text-xs uppercase tracking-wider shadow-xs transition-all active:scale-95 flex items-center gap-1"
              title="Record Payment Settlement"
            >
              <span>💰 Settle Payment</span>
            </button>

            {/* CSV Export for Date Range */}
            {indivPrintMode === 'date_range' && (
              <button 
                onClick={() => handleExportLedgerCSV(viewCustomer, ledgerEntries, openingBalance)}
                className="bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-300 px-3 py-1.5 rounded-xl font-black text-xs uppercase tracking-wider transition-all"
                title="Export Ledger to CSV"
              >
                <span>📄 CSV</span>
              </button>
            )}

            {/* Print Button */}
            <button 
              onClick={() => printElement('customer-print-area', `Customer Ledger - ${viewCustomer.name}`)}
              className="flex items-center space-x-1.5 bg-slate-900 text-white px-4 py-1.5 rounded-xl font-black text-xs uppercase tracking-wider hover:bg-black transition-all active:scale-95 shadow-xs"
            >
              <IconPrint className="w-3.5 h-3.5" />
              <span>Print</span>
            </button>
          </div>
        </div>

        {/* CUSTOMER PROFILE HEADER CARD */}
        <div className="no-print bg-white p-6 rounded-3xl border border-slate-200 shadow-xs grid grid-cols-1 md:grid-cols-4 gap-4 items-center">
          <div className="md:col-span-2 flex items-start gap-4">
            <div className="w-14 h-14 rounded-2xl bg-indigo-50 text-indigo-700 flex items-center justify-center font-black text-2xl border border-indigo-100 shrink-0">
              {viewCustomer.name.charAt(0)}
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-xl font-black text-slate-900 uppercase tracking-tight">{viewCustomer.name}</h3>
                <span className={`px-2 py-0.5 rounded-md text-[9px] font-black uppercase tracking-wider border ${getCategoryColor(viewCustomer.category)}`}>
                  {viewCustomer.category || 'Regular'}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500 font-bold mt-1">
                <a href={`tel:${viewCustomer.phone}`} className="hover:text-indigo-600 flex items-center gap-1">
                  📞 {viewCustomer.phone}
                </a>
                {viewCustomer.email && (
                  <span className="text-slate-400">✉️ {viewCustomer.email}</span>
                )}
                {viewCustomer.gst && (
                  <span className="px-1.5 py-0.5 bg-slate-100 rounded text-[10px] font-mono uppercase text-slate-700">
                    GST: {viewCustomer.gst}
                  </span>
                )}
              </div>
              {viewCustomer.address && (
                <p className="text-xs text-slate-400 font-medium mt-1">📍 {viewCustomer.address}</p>
              )}
            </div>
          </div>

          <div className="bg-slate-50 p-4 rounded-2xl border border-slate-100 flex flex-col justify-between">
            <span className="text-[10px] font-black text-slate-400 uppercase tracking-wider">Lifetime Volume</span>
            <div className="mt-1">
              <span className="text-xl font-black text-slate-900">₹{revenue.toLocaleString()}</span>
              <span className="text-[10px] font-bold text-slate-500 block">{invoiceCount} Invoices Total</span>
            </div>
          </div>

          <div className={`p-4 rounded-2xl border flex flex-col justify-between ${
            hasDues 
              ? 'bg-rose-50 border-rose-200' 
              : 'bg-emerald-50 border-emerald-200'
          }`}>
            <div className="flex justify-between items-center">
              <span className={`text-[10px] font-black uppercase tracking-wider ${hasDues ? 'text-rose-700' : 'text-emerald-700'}`}>
                Outstanding Dues
              </span>
              {isOverLimit && (
                <span className="px-1.5 py-0.5 bg-rose-600 text-white rounded text-[8px] font-black uppercase">
                  Over Limit
                </span>
              )}
            </div>
            <div className="mt-1">
              <span className={`text-2xl font-black ${hasDues ? 'text-rose-600' : 'text-emerald-600'}`}>
                ₹{(viewCustomer.pendingBalance || 0).toLocaleString()}
              </span>
              {viewCustomer.creditLimit && (
                <span className="text-[10px] font-bold text-slate-500 block">
                  Limit: ₹{viewCustomer.creditLimit.toLocaleString()} ({Math.round(((viewCustomer.pendingBalance || 0) / viewCustomer.creditLimit) * 100)}% used)
                </span>
              )}
            </div>
          </div>
        </div>

        {/* PRINTABLE SPOOLER AREA */}
        <div id="customer-print-area" className={`print-area-wrapper transition-all duration-300 ${isThermal58 ? 'max-w-[280px]' : printSize === 'Thermal80' ? 'max-w-[360px]' : 'max-w-full'} mx-auto`}>
          <div className="bg-white shadow-xs rounded-3xl p-0 overflow-hidden border border-slate-200 print:border-none print:shadow-none print:rounded-none">
            
            {/* Statement Header */}
            <div className={`bg-slate-900 rounded-3xl p-6 sm:p-8 text-white shadow-md flex flex-col md:flex-row justify-between gap-6 relative overflow-hidden print:bg-white print:text-black print:shadow-none print:border-b-2 print:border-black print:rounded-none ${isThermal ? 'print:p-2' : ''}`}>
              <div className="hidden print:block text-center w-full mb-4">
                {data.business?.logo && <img src={data.business.logo} alt="Logo" className={`${isThermal ? 'w-20' : 'w-28'} mx-auto mb-2 object-contain`} />}
                <h1 className={`${isThermal ? 'text-base' : 'text-2xl'} font-black uppercase`}>{data.business?.name}</h1>
                <p className="text-[10px] opacity-70 italic">{data.business?.tagline}</p>
                <p className="text-[10px] font-bold mt-1">{data.business?.address} | Ph: {data.business?.phone}</p>
                <h2 className={`${isThermal ? 'text-xs' : 'text-base'} font-black mt-3 border-y border-black py-1 uppercase tracking-widest`}>
                  {indivPrintMode === 'pending_only' ? 'Statement of Pending Dues' : 
                   indivPrintMode === 'settlements' ? `Settlement Report - ${formatDate(selectedSettlementDate || '')}` : 
                   indivPrintMode === 'summary' ? 'Customer Account Overview' : 
                   indivPrintMode === 'weekly' ? 'Weekly Statement (Last 7 Days)' : 
                   indivPrintMode === 'date_range' ? `Statement (${formatDate(dateRange.start)} to ${formatDate(dateRange.end)})` : 'Customer Ledger Statement'}
                </h2>
              </div>

              <div className="relative z-10 print:w-full print:text-left">
                <p className="hidden print:block text-[8px] font-black uppercase opacity-50">Customer Details</p>
                <h2 className={`${isThermal ? 'text-lg' : 'text-2xl'} font-black mb-1 uppercase tracking-tight`}>{viewCustomer.name}</h2>
                <div className="flex flex-wrap gap-3 text-xs font-medium opacity-80 print:text-[10px] print:opacity-100">
                  <span>📞 {viewCustomer.phone}</span>
                  {viewCustomer.gst && <span className="px-1.5 py-0.5 bg-white/10 rounded text-[9px] uppercase font-mono">GST: {viewCustomer.gst}</span>}
                  {viewCustomer.category && <span className="px-1.5 py-0.5 bg-white/10 rounded text-[9px] uppercase">{viewCustomer.category}</span>}
                </div>
              </div>
              
              {(indivIncludeDues || !window.matchMedia('print').matches) && (
                <div className="text-right relative z-10 flex flex-col justify-center print:w-full print:text-center print:mt-3">
                  <div className="bg-white/10 p-4 rounded-2xl border border-white/10 backdrop-blur-xs print:bg-slate-50 print:border-black print:text-black">
                    <p className="text-[9px] uppercase font-black opacity-60 tracking-wider mb-0.5 print:opacity-100">Outstanding Balance</p>
                    <p className={`${isThermal ? 'text-2xl' : 'text-4xl'} font-black ${viewCustomer.pendingBalance > 0 ? 'text-rose-400 print:text-black' : 'text-emerald-400 print:text-black'}`}>
                      ₹{(viewCustomer.pendingBalance || 0).toLocaleString()}
                    </p>
                    <p className="hidden print:block text-[8px] font-bold mt-1">Generated: {new Date().toLocaleDateString('en-GB')}</p>
                  </div>
                </div>
              )}
            </div>

            {/* Statement Body */}
            <div className={`grid grid-cols-1 ${isThermal ? '' : 'lg:grid-cols-3'} gap-6 p-6 print:p-2`}>
              
              {/* Left Column: Settlement Tool & Volumes (Hidden during print) */}
              <div className="lg:col-span-1 space-y-4 no-print">
                {/* Record Collection Box */}
                <div className="bg-slate-50 rounded-3xl p-5 border border-slate-200">
                  <h4 className="text-xs font-black text-slate-800 uppercase tracking-wider mb-4 border-b border-slate-200 pb-2">
                    Quick Collection / Settle
                  </h4>
                  <form onSubmit={(e) => {
                    e.preventDefault();
                    const amt = Number(quickSettleAmount);
                    if (amt > 0) {
                      executePaymentSettlement(viewCustomer, amt, quickSettleDate, quickSettleMethod, quickSettleNotes);
                      setQuickSettleAmount('');
                    }
                  }} className="space-y-3">
                    <div>
                      <label className="block text-[10px] font-black text-slate-500 uppercase tracking-wider mb-1">Date</label>
                      <input 
                        type="date" 
                        required 
                        value={quickSettleDate} 
                        onChange={e => setQuickSettleDate(e.target.value)} 
                        className="w-full px-3 py-2 border border-slate-200 rounded-xl outline-none font-bold text-xs bg-white" 
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-black text-slate-500 uppercase tracking-wider mb-1">Mode</label>
                      <div className="grid grid-cols-2 gap-1.5">
                        {(['Cash', 'UPI', 'Bank Transfer', 'Card'] as PaymentMethod[]).map(m => (
                          <button 
                            key={m}
                            type="button"
                            onClick={() => setQuickSettleMethod(m)}
                            className={`py-1.5 rounded-lg text-[10px] font-black uppercase tracking-wider transition-all border ${
                              quickSettleMethod === m ? 'bg-indigo-600 text-white border-indigo-700 shadow-xs' : 'bg-white text-slate-600 border-slate-200'
                            }`}
                          >
                            {m}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div>
                      <label className="block text-[10px] font-black text-slate-500 uppercase tracking-wider mb-1">Amount (₹)</label>
                      <input 
                        type="number" 
                        required 
                        min="1"
                        value={quickSettleAmount} 
                        onChange={e => setQuickSettleAmount(e.target.value)} 
                        className="w-full px-3 py-2 border border-emerald-300 rounded-xl outline-none font-black text-base text-emerald-700 bg-white" 
                        placeholder={viewCustomer.pendingBalance ? viewCustomer.pendingBalance.toString() : '0'} 
                      />
                    </div>
                    <button 
                      type="submit" 
                      className="w-full py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-black rounded-xl shadow-xs transition-all active:scale-95 text-xs uppercase tracking-wider"
                    >
                      Process Collection
                    </button>
                  </form>
                </div>

                {/* Volume Sold Widget */}
                <div className="bg-white rounded-3xl p-5 border border-slate-200">
                  <h4 className="text-[10px] font-black text-slate-400 uppercase tracking-wider mb-3">Total Volume Sold</h4>
                  <div className="grid grid-cols-2 gap-2">
                    {volumeAnalysis.map(([unit, qty]) => (
                      <div key={unit} className="bg-slate-50 p-2.5 rounded-xl border border-slate-100 text-center">
                        <span className="text-base font-black text-slate-800">{qty.toLocaleString()}</span>
                        <span className="text-[8px] font-bold text-slate-400 uppercase block">{unit}</span>
                      </div>
                    ))}
                    {volumeAnalysis.length === 0 && <p className="col-span-2 text-center text-slate-300 text-[10px] font-bold italic py-2">No volume data</p>}
                  </div>
                </div>

                {/* Settlement History List */}
                <div className="bg-white rounded-3xl p-5 border border-slate-200">
                  <div className="flex justify-between items-center mb-3">
                    <h4 className="text-[10px] font-black text-slate-400 uppercase tracking-wider">Settlement History</h4>
                    <input 
                      type="date" 
                      value={settlementHistoryDate} 
                      onChange={e => setSettlementHistoryDate(e.target.value)} 
                      className="px-2 py-0.5 bg-slate-50 border border-slate-200 rounded-lg text-[9px] font-bold outline-none" 
                    />
                  </div>
                  <div className="space-y-2 max-h-[220px] overflow-y-auto pr-1">
                    {(Object.entries(settlementGroups) as [string, Sale[]][])
                      .filter(([date]) => !settlementHistoryDate || date === settlementHistoryDate)
                      .sort(([a], [b]) => b.localeCompare(a)).map(([date, sales]) => {
                      const total = sales.reduce((sum, s) => sum + s.totalAmount, 0);
                      return (
                        <div key={date} className="p-3 bg-slate-50 rounded-xl border border-slate-100 group flex justify-between items-center">
                          <div>
                            <p className="text-[10px] font-black text-slate-800 uppercase">{formatDate(date)}</p>
                            <p className="text-xs font-black text-indigo-600">₹{total.toLocaleString()}</p>
                            <p className="text-[8px] font-bold text-slate-400 uppercase">{sales.length} Bills Cleared</p>
                          </div>
                          <button 
                            onClick={() => handleSettlementPrint(date)} 
                            className="p-1.5 text-indigo-600 hover:bg-indigo-50 rounded-lg transition-colors"
                            title="Print Settlement Receipt"
                          >
                            <IconPrint className="w-3.5 h-3.5"/>
                          </button>
                        </div>
                      );
                    })}
                    {Object.keys(settlementGroups).length === 0 && (
                      <p className="text-center py-6 text-slate-300 font-bold uppercase text-[9px]">No settlements recorded</p>
                    )}
                  </div>
                </div>
              </div>

              {/* Right Column: Ledger / Invoices / Statement Table */}
              <div className={`${isThermal ? 'w-full' : 'lg:col-span-2'} bg-white rounded-3xl border border-slate-200 overflow-hidden print:border-none print:shadow-none print:w-full print:block`}>
                {indivPrintMode !== 'summary' ? (
                  <>
                    <div className="px-6 py-3.5 bg-slate-50 border-b border-slate-200 flex justify-between items-center print:bg-white print:border-black print:px-2">
                      <h4 className="font-black text-slate-800 uppercase text-xs tracking-wider print:text-[10px]">
                        {indivPrintMode === 'pending_only' ? 'Unpaid Invoice Registry' : 
                         indivPrintMode === 'settlements' ? `Bills Settled on ${formatDate(selectedSettlementDate || '')}` : 
                         indivPrintMode === 'date_range' ? `Ledger Statement (${formatDate(dateRange.start)} to ${formatDate(dateRange.end)})` : 'All Transactions & Bills'}
                      </h4>
                    </div>

                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs print:text-[10px] border-collapse">
                        {indivPrintMode === 'date_range' ? (
                          <>
                            <thead className="bg-slate-50/75 border-b border-slate-200 text-[10px] font-black text-slate-400 uppercase tracking-wider print:text-black print:border-black">
                              <tr>
                                <th className="px-5 py-3 print:px-2">Date</th>
                                <th className="px-5 py-3 print:px-2">Description</th>
                                <th className="px-5 py-3 text-right print:px-2">Debit</th>
                                <th className="px-5 py-3 text-right print:px-2">Credit</th>
                                <th className="px-5 py-3 text-right print:px-2">Balance</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100 print:divide-black">
                              <tr className="bg-slate-50 print:bg-white font-bold">
                                <td className="px-5 py-3 print:px-2 text-slate-600 print:text-black" colSpan={4}>OPENING BALANCE</td>
                                <td className="px-5 py-3 text-right print:px-2 font-black">₹{openingBalance.toLocaleString()}</td>
                              </tr>
                              {ledgerEntries.map((e, i) => (
                                <tr key={i} className="hover:bg-slate-50/80 transition-colors">
                                  <td className="px-5 py-3 font-bold text-slate-600 print:text-black print:px-2">{formatDate(e.date)}</td>
                                  <td className="px-5 py-3 font-black tracking-tight print:text-black print:px-2">
                                    {e.type === 'INVOICE' ? (
                                      <span className="text-indigo-600 print:text-black">INV #{e.ref}</span>
                                    ) : (
                                      <span className="text-emerald-600 print:text-black">PAYMENT RECEIVED</span>
                                    )}
                                  </td>
                                  <td className="px-5 py-3 text-right font-black text-slate-800 print:text-black print:px-2">{e.debit > 0 ? `₹${e.debit.toLocaleString()}` : '-'}</td>
                                  <td className="px-5 py-3 text-right font-black text-emerald-700 print:text-black print:px-2">{e.credit > 0 ? `₹${e.credit.toLocaleString()}` : '-'}</td>
                                  <td className="px-5 py-3 text-right font-black text-slate-900 print:text-black print:px-2">₹{e.balance.toLocaleString()}</td>
                                </tr>
                              ))}
                              {ledgerEntries.length === 0 && (
                                <tr>
                                  <td colSpan={5} className="py-12 text-center text-slate-400 font-bold uppercase text-xs tracking-wider italic">No transactions in this period</td>
                                </tr>
                              )}
                            </tbody>
                            <tfoot>
                              <tr className="bg-slate-900 text-white print:bg-white print:text-black print:border-t-2 print:border-black font-black">
                                <td colSpan={4} className="px-5 py-3.5 uppercase text-right tracking-wider print:px-2 print:text-[11px]">Closing Balance</td>
                                <td className="px-5 py-3.5 text-right text-base print:px-2 print:text-[13px]">
                                  ₹{(ledgerEntries.length > 0 ? ledgerEntries[ledgerEntries.length - 1].balance : openingBalance).toLocaleString()}
                                </td>
                              </tr>
                            </tfoot>
                          </>
                        ) : (
                          <>
                            <thead className="bg-slate-50/75 border-b border-slate-200 text-[10px] font-black text-slate-400 uppercase tracking-wider print:text-black print:border-black">
                              <tr>
                                <th className="px-5 py-3 print:px-2">Date</th>
                                <th className="px-5 py-3 print:px-2">Invoice #</th>
                                {!isThermal && <th className="px-5 py-3 print:px-2">Status</th>}
                                <th className="px-5 py-3 text-right print:px-2">Amount</th>
                                <th className="px-5 py-3 text-center no-print">Action</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100 print:divide-black">
                              {customerSales.map(s => (
                                <tr key={s.id} className="hover:bg-slate-50/80 transition-colors">
                                  <td className="px-5 py-3 font-bold text-slate-600 print:text-black print:px-2">
                                    {formatDate(s.date)}
                                  </td>
                                  <td className="px-5 py-3 font-black text-indigo-600 tracking-tight print:text-black print:px-2">#{s.invoiceNumber}</td>
                                  {!isThermal && (
                                    <td className="px-5 py-3">
                                      <span className={`text-[9px] font-black uppercase px-2 py-0.5 rounded-full border ${
                                        s.paymentMethod === 'Pending' 
                                          ? 'bg-rose-50 text-rose-700 border-rose-200' 
                                          : s.paymentMethod === 'Split'
                                          ? 'bg-indigo-50 text-indigo-700 border-indigo-200'
                                          : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                      } print:border-none`}>
                                        {s.originalPaymentMethod === 'Pending' && s.paymentMethod !== 'Pending' 
                                          ? `Settled (${s.paymentMethod})` 
                                          : s.paymentMethod === 'Split' 
                                          ? '⚡ Split' 
                                          : s.paymentMethod}
                                      </span>
                                    </td>
                                  )}
                                  <td className="px-5 py-3 text-right font-black text-slate-900 print:text-black print:px-2">₹{s.totalAmount.toLocaleString()}</td>
                                  <td className="px-5 py-3 text-center no-print">
                                    <button 
                                      onClick={() => onNavigateToInvoices && onNavigateToInvoices(s)} 
                                      className="p-1.5 text-indigo-600 hover:bg-indigo-50 rounded-lg"
                                      title="Open Invoice Spooler"
                                    >
                                      <IconPrint className="w-3.5 h-3.5" />
                                    </button>
                                  </td>
                                </tr>
                              ))}
                              {customerSales.length === 0 && (
                                <tr>
                                  <td colSpan={5} className="py-12 text-center text-slate-400 font-bold uppercase text-xs tracking-wider italic">No matching records</td>
                                </tr>
                              )}
                            </tbody>
                            {(indivIncludeDues || indivPrintMode === 'settlements') && (
                              <tfoot>
                                <tr className="bg-slate-900 text-white print:bg-white print:text-black print:border-t-2 print:border-black font-black">
                                  <td colSpan={isThermal ? 2 : 3} className="px-5 py-3.5 uppercase text-right tracking-wider print:px-2 print:text-[11px]">
                                    {indivPrintMode === 'settlements' ? 'Total Settlement Value' : 'Net Account Dues'}
                                  </td>
                                  <td className="px-5 py-3.5 text-right text-base print:px-2 print:text-[13px]">
                                    ₹{(indivPrintMode === 'settlements' ? customerSales.reduce((sum, s) => sum + s.totalAmount, 0) : (viewCustomer.pendingBalance || 0)).toLocaleString()}
                                  </td>
                                  <td className="no-print"></td>
                                </tr>
                              </tfoot>
                            )}
                          </>
                        )}
                      </table>
                    </div>

                    <div className="hidden print:flex justify-between items-end mt-12 px-4 pb-4">
                      <div className="text-center">
                        <div className="w-28 border-t-2 border-black mb-1"></div>
                        <p className="text-[8px] font-black uppercase">Client Signature</p>
                      </div>
                      <div className="text-center">
                        <div className="w-28 border-t-2 border-black mb-1"></div>
                        <p className="text-[8px] font-black uppercase">Authorized Signatory</p>
                      </div>
                    </div>
                  </>
                ) : (
                  /* Summary Mode */
                  <div className="p-6 print:p-4 space-y-4">
                    <div className="border-b border-slate-200 pb-3">
                      <h4 className="font-black text-slate-900 uppercase text-sm tracking-wider">Client Business Summary</h4>
                      <p className="text-[10px] text-slate-400 font-bold uppercase mt-0.5">Lifetime activity profile</p>
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      <div className="bg-slate-50 p-4 rounded-2xl border border-slate-200">
                        <p className="text-[9px] font-black text-slate-400 uppercase tracking-wider mb-1">Total Invoices</p>
                        <p className="text-xl font-black text-slate-900">{customerSales.length}</p>
                      </div>
                      <div className="bg-slate-50 p-4 rounded-2xl border border-slate-200">
                        <p className="text-[9px] font-black text-slate-400 uppercase tracking-wider mb-1">Lifetime Billing</p>
                        <p className="text-xl font-black text-indigo-600">₹{revenue.toLocaleString()}</p>
                      </div>
                      <div className="bg-slate-50 p-4 rounded-2xl border border-slate-200">
                        <p className="text-[9px] font-black text-slate-400 uppercase tracking-wider mb-1">Pending Invoices</p>
                        <p className="text-xl font-black text-rose-600">{customerSales.filter(s => s.paymentMethod === 'Pending').length}</p>
                      </div>
                      <div className="bg-slate-50 p-4 rounded-2xl border border-slate-200">
                        <p className="text-[9px] font-black text-slate-400 uppercase tracking-wider mb-1">Last Purchase</p>
                        <p className="text-sm font-black text-slate-900">{customerSales[0] ? formatDate(customerSales[0].date) : 'Never'}</p>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>

        <style dangerouslySetInnerHTML={{ __html: `
          @media print {
            body * { visibility: hidden !important; }
            .print-area-wrapper, .print-area-wrapper * { visibility: visible !important; }
            .print-area-wrapper { position: absolute !important; left: 0 !important; top: 0 !important; width: 100% !important; background: white !important; margin: 0 !important; padding: 0 !important; box-shadow: none !important; }
            @page { margin: 0; }
          }
        `}} />
      </div>
    );
  }

  // MASTER CUSTOMER DIRECTORY VIEW
  return (
    <div className="space-y-6">
      {/* Toast Feedback */}
      {actionStatus && (
        <div className="p-3.5 bg-indigo-900 text-indigo-100 rounded-2xl text-xs font-bold shadow-xl border border-indigo-700 flex items-center justify-between animate-in slide-in-from-top-2">
          <span>{actionStatus}</span>
          <button onClick={() => setActionStatus(null)} className="text-indigo-300 hover:text-white text-xs ml-2">✕</button>
        </div>
      )}

      {/* KPI METRIC CARDS */}
      <div className="grid grid-cols-2 sm:grid-cols-2 md:grid-cols-4 gap-4 no-print">
        {/* Total Customers */}
        <div className="bg-white p-5 rounded-3xl border border-slate-200 shadow-xs flex flex-col justify-between">
          <div className="flex justify-between items-start">
            <span className="text-[10px] font-black uppercase tracking-wider text-slate-400">Total Clients</span>
            <span className="px-2 py-0.5 bg-indigo-50 text-indigo-700 rounded-full text-[10px] font-black">{metrics.totalCustomers} Registered</span>
          </div>
          <div className="mt-2">
            <h3 className="text-2xl font-black text-slate-900 tracking-tight">{metrics.totalCustomers}</h3>
            <p className="text-[10px] font-bold text-slate-500 mt-0.5">
              {canSeeRevenue ? `Avg Lifetime: ₹${metrics.avgRevenuePerCustomer.toLocaleString()}` : 'Client Database Active'}
            </p>
          </div>
        </div>

        {/* Total Pending Dues / Debtors */}
        <div 
          onClick={() => setOnlyPendingFilter(!onlyPendingFilter)}
          className={`p-5 rounded-3xl border transition-all cursor-pointer flex flex-col justify-between ${
            onlyPendingFilter 
              ? 'bg-rose-50 border-rose-300 ring-2 ring-rose-400' 
              : 'bg-white border-slate-200 hover:border-rose-300 shadow-xs'
          }`}
        >
          <div className="flex justify-between items-start">
            <span className="text-[10px] font-black uppercase tracking-wider text-rose-600">Pending Receivables</span>
            <span className="px-2 py-0.5 bg-rose-100 text-rose-800 rounded-full text-[10px] font-black">{metrics.debtorCount} Owing</span>
          </div>
          <div className="mt-2">
            <h3 className="text-2xl font-black text-rose-600 tracking-tight">
              {canSeeDues ? `₹${metrics.totalDues.toLocaleString()}` : '••••••••'}
            </h3>
            <p className="text-[10px] font-bold text-rose-500 mt-0.5">
              {canSeeDues ? 'Click to toggle debtors only' : '🔒 Super Admin Restricted'}
            </p>
          </div>
        </div>

        {/* Lifetime Sales Volume */}
        <div className="bg-white p-5 rounded-3xl border border-slate-200 shadow-xs flex flex-col justify-between">
          <div className="flex justify-between items-start">
            <span className="text-[10px] font-black uppercase tracking-wider text-indigo-600">Gross Sales</span>
            <span className="w-2.5 h-2.5 rounded-full bg-indigo-500"></span>
          </div>
          <div className="mt-2">
            <h3 className="text-2xl font-black text-indigo-700 tracking-tight">
              {canSeeRevenue ? `₹${metrics.totalLifetimeRevenue.toLocaleString()}` : '••••••••'}
            </h3>
            <p className="text-[10px] font-bold text-slate-500 mt-0.5">
              {canSeeRevenue ? 'Total customer orders' : '🔒 Super Admin Restricted'}
            </p>
          </div>
        </div>

        {/* Collections / Credit Limits */}
        <div 
          onClick={() => setOverCreditLimitOnly(!overCreditLimitOnly)}
          className={`p-5 rounded-3xl border transition-all cursor-pointer flex flex-col justify-between ${
            overCreditLimitOnly 
              ? 'bg-amber-50 border-amber-300 ring-2 ring-amber-400' 
              : 'bg-white border-slate-200 hover:border-amber-300 shadow-xs'
          }`}
        >
          <div className="flex justify-between items-start">
            <span className="text-[10px] font-black uppercase tracking-wider text-amber-600">Credit Limit Alert</span>
            <span className="px-2 py-0.5 bg-amber-100 text-amber-800 rounded-full text-[10px] font-black">{metrics.overCreditLimitCount} Over Limit</span>
          </div>
          <div className="mt-2">
            <h3 className="text-2xl font-black text-slate-800 tracking-tight">{metrics.overCreditLimitCount} Clients</h3>
            <p className="text-[10px] font-bold text-slate-500 mt-0.5">Exceeding allocated credit</p>
          </div>
        </div>
      </div>

      {/* SEARCH, CATEGORY FILTERS & ACTION TOOLBAR */}
      <div className="bg-white p-5 rounded-3xl border border-slate-200 shadow-xs space-y-4 no-print">
        
        {/* Row 1: Search Bar & Actions */}
        <div className="flex flex-col lg:flex-row justify-between items-stretch lg:items-center gap-3">
          <div className="relative flex-1">
            <svg className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
            </svg>
            <input 
              type="text" 
              placeholder="Search by customer name, phone number, GSTIN, address, or category..." 
              className="w-full pl-11 pr-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl outline-none focus:ring-2 focus:ring-indigo-500 focus:bg-white font-medium text-xs sm:text-sm text-slate-800 transition-all" 
              value={searchTerm} 
              onChange={e => setSearchTerm(e.target.value)} 
            />
            {searchTerm && (
              <button onClick={() => setSearchTerm('')} className="absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 text-xs font-bold">✕</button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* View Mode Toggle */}
            <div className="flex bg-slate-100 p-1 rounded-xl border border-slate-200">
              <button
                onClick={() => setLayoutMode('grid')}
                className={`px-3 py-1 rounded-lg text-xs font-bold transition-all ${layoutMode === 'grid' ? 'bg-white text-indigo-600 shadow-xs' : 'text-slate-500'}`}
                title="Grid Cards View"
              >
                ⊞ Cards
              </button>
              <button
                onClick={() => setLayoutMode('table')}
                className={`px-3 py-1 rounded-lg text-xs font-bold transition-all ${layoutMode === 'table' ? 'bg-white text-indigo-600 shadow-xs' : 'text-slate-500'}`}
                title="Table List View"
              >
                ☰ Table
              </button>
            </div>

            {/* Settlements Register */}
            <button 
              onClick={() => setViewMode('settlements')} 
              className="px-3.5 py-2 bg-amber-500 hover:bg-amber-600 text-white rounded-xl font-black text-xs uppercase tracking-wider shadow-xs transition-all flex items-center gap-1"
            >
              <span>💳 Settlements</span>
            </button>

            {/* Print Consolidated Summary */}
            <button 
              onClick={handleGlobalSummaryPrint} 
              className="px-3.5 py-2 bg-slate-800 hover:bg-slate-900 text-white rounded-xl font-black text-xs uppercase tracking-wider shadow-xs transition-all flex items-center gap-1"
            >
              <IconPrint className="w-3.5 h-3.5" />
              <span>Print Sheet</span>
            </button>

            {/* Export CSV */}
            <button 
              onClick={handleExportCustomersCSV} 
              className="px-3.5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-300 rounded-xl font-black text-xs uppercase tracking-wider transition-all"
            >
              <span>📄 CSV</span>
            </button>

            {/* Add Customer Button */}
            <button 
              onClick={() => setShowForm(true)} 
              className="flex items-center justify-center space-x-1.5 bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2 rounded-xl font-black text-xs uppercase tracking-wider shadow-xs transition-all active:scale-95"
            >
              <IconAdd className="w-4 h-4" />
              <span>New Client</span>
            </button>
          </div>
        </div>

        {/* Row 2: Category Filters and Sorting */}
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 pt-2 border-t border-slate-100">
          <div className="flex flex-wrap items-center gap-1.5 overflow-x-auto">
            <span className="text-[9px] font-black text-slate-400 uppercase tracking-wider mr-1 shrink-0">Category:</span>
            {(['All', 'Retail', 'Wholesale', 'Distributor', 'Restaurant', 'Regular'] as CustomerCategoryFilter[]).map(c => (
              <button
                key={c}
                onClick={() => setCategoryFilter(c)}
                className={`px-3 py-1 rounded-lg text-[10px] font-black uppercase tracking-wider transition-all ${
                  categoryFilter === c 
                    ? 'bg-slate-900 text-white shadow-xs' 
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                {c}
              </button>
            ))}
          </div>

          <div className="flex items-center space-x-1.5">
            <span className="text-[9px] font-black text-slate-400 uppercase tracking-wider mr-1">Sort:</span>
            <SortButton label="Name" keyName="name" />
            <SortButton label="Dues" keyName="dues" />
            <SortButton label="Revenue" keyName="revenue" />
            <SortButton label="Joined" keyName="date" />
          </div>
        </div>
      </div>

      {/* CUSTOMERS GRID / TABLE VIEW */}
      {layoutMode === 'grid' ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5 no-print">
          {sortedAndFilteredCustomers.map(customer => {
            const revenue = getCustomerRevenue(customer.id);
            const invoiceCount = getCustomerInvoiceCount(customer.id);
            const hasDues = (customer.pendingBalance || 0) > 0;
            const isOverLimit = Boolean(customer.creditLimit && customer.creditLimit > 0 && (customer.pendingBalance || 0) > customer.creditLimit);

            return (
              <div 
                key={customer.id} 
                className="bg-white p-5 rounded-3xl shadow-xs border border-slate-200 hover:shadow-md hover:border-indigo-300 transition-all flex flex-col justify-between group relative"
              >
                <div>
                  {/* Card Top */}
                  <div className="flex justify-between items-start mb-3">
                    <div className="flex items-center gap-3">
                      <div className="w-12 h-12 rounded-2xl bg-indigo-50 text-indigo-700 flex items-center justify-center font-black text-xl border border-indigo-100 shrink-0">
                        {customer.name.charAt(0)}
                      </div>
                      <div>
                        <h4 className="text-base font-black text-slate-900 truncate uppercase tracking-tight max-w-[170px]" title={customer.name}>
                          {customer.name}
                        </h4>
                        <div className="flex items-center gap-1.5 mt-0.5">
                          <span className={`px-2 py-0.5 rounded text-[8px] font-black uppercase tracking-wider border ${getCategoryColor(customer.category)}`}>
                            {customer.category || 'Regular'}
                          </span>
                          {customer.gst && (
                            <span className="text-[9px] font-mono text-slate-500 uppercase">
                              GST: {customer.gst}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Action buttons hover */}
                    <div className="flex space-x-1 opacity-0 group-hover:opacity-100 transition-opacity">
                      <button 
                        onClick={() => handleQuickPrint(customer, 'weekly')} 
                        className="p-1.5 text-indigo-600 hover:bg-indigo-50 rounded-lg" 
                        title="Print Weekly Statement"
                      >
                        <IconPrint className="w-4 h-4" />
                      </button>
                      <button 
                        onClick={() => startEdit(customer)} 
                        className="p-1.5 text-slate-500 hover:text-indigo-600 hover:bg-slate-50 rounded-lg" 
                        title="Edit Customer"
                      >
                        <IconEdit className="w-4 h-4" />
                      </button>
                      {isAdmin && (
                        <button 
                          onClick={() => deleteCustomer(customer.id)} 
                          className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg" 
                          title="Delete Customer"
                        >
                          <IconTrash className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Contact Info */}
                  <div className="space-y-1 my-3 text-xs text-slate-600 font-medium">
                    <p className="flex items-center gap-1.5 font-bold text-slate-700">
                      <IconPhone className="w-3.5 h-3.5 text-slate-400" />
                      <a href={`tel:${customer.phone}`} className="hover:text-indigo-600">{customer.phone}</a>
                    </p>
                    {customer.address && (
                      <p className="text-[11px] text-slate-400 truncate">📍 {customer.address}</p>
                    )}
                  </div>

                  {/* Volume & Credit Limit Progress */}
                  <div className="bg-slate-50 p-3 rounded-2xl border border-slate-100 space-y-2 mb-4">
                    <div className="flex justify-between items-center text-[10px] font-bold">
                      <span className="text-slate-400 uppercase">Lifetime Turnover</span>
                      <span className="text-slate-800 font-black">₹{revenue.toLocaleString()} ({invoiceCount} bills)</span>
                    </div>

                    {customer.creditLimit && customer.creditLimit > 0 ? (
                      <div>
                        <div className="flex justify-between items-center text-[9px] font-bold mb-1">
                          <span className="text-slate-400 uppercase">Credit Limit</span>
                          <span className={`${isOverLimit ? 'text-rose-600 font-black' : 'text-slate-600'}`}>
                            ₹{(customer.pendingBalance || 0).toLocaleString()} / ₹{customer.creditLimit.toLocaleString()}
                          </span>
                        </div>
                        <div className="w-full bg-slate-200 h-1.5 rounded-full overflow-hidden">
                          <div 
                            className={`h-full rounded-full ${isOverLimit ? 'bg-rose-500' : 'bg-indigo-600'}`}
                            style={{ width: `${Math.min(100, Math.round(((customer.pendingBalance || 0) / customer.creditLimit) * 100))}%` }}
                          ></div>
                        </div>
                      </div>
                    ) : null}
                  </div>
                </div>

                {/* Card Footer: Dues & Quick Settle */}
                <div className="flex items-center justify-between pt-3 border-t border-slate-100 gap-2">
                  <div>
                    <span className="text-[9px] uppercase font-black text-slate-400 tracking-wider block">Outstanding Dues</span>
                    <span className={`text-lg font-black ${hasDues ? 'text-rose-600' : 'text-emerald-600'}`}>
                      ₹{(customer.pendingBalance || 0).toLocaleString()}
                    </span>
                  </div>

                  <div className="flex items-center gap-1.5">
                    {hasDues && (
                      <button
                        onClick={() => sendWhatsAppReminder(customer)}
                        className="p-2 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 rounded-xl transition-all"
                        title="Send WhatsApp Payment Reminder"
                      >
                        💬
                      </button>
                    )}
                    {hasDues && (
                      <button
                        onClick={() => handleOpenQuickSettle(customer)}
                        className="px-2.5 py-1.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 text-[10px] font-black uppercase rounded-xl transition-all"
                        title="Quick Settle Payment"
                      >
                        Settle
                      </button>
                    )}
                    <button 
                      onClick={() => setViewCustomer(customer)} 
                      className="px-3.5 py-1.5 bg-slate-900 text-white text-[10px] font-black uppercase rounded-xl hover:bg-indigo-600 transition-all shadow-xs"
                    >
                      Ledger
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
          {sortedAndFilteredCustomers.length === 0 && (
            <div className="col-span-full py-16 text-center bg-white rounded-3xl border border-slate-200 p-8">
              <p className="text-slate-400 font-bold uppercase text-xs">No matching customers found</p>
              <button onClick={() => { setSearchTerm(''); setCategoryFilter('All'); setOnlyPendingFilter(false); }} className="mt-3 text-xs font-black text-indigo-600 uppercase">
                Reset Filters
              </button>
            </div>
          )}
        </div>
      ) : (
        /* TABLE LIST VIEW */
        <div className="bg-white rounded-3xl border border-slate-200 shadow-xs overflow-hidden no-print">
          <table className="w-full text-left border-collapse">
            <thead className="bg-slate-50 border-b border-slate-200 text-[10px] font-black text-slate-500 uppercase tracking-wider">
              <tr>
                <th className="px-5 py-3.5">Customer Name</th>
                <th className="px-5 py-3.5">Category</th>
                <th className="px-5 py-3.5">Contact Phone</th>
                <th className="px-5 py-3.5 text-right">Lifetime Sales</th>
                <th className="px-5 py-3.5 text-right">Pending Dues</th>
                <th className="px-5 py-3.5 text-center">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {sortedAndFilteredCustomers.map(customer => {
                const revenue = getCustomerRevenue(customer.id);
                const hasDues = (customer.pendingBalance || 0) > 0;
                return (
                  <tr key={customer.id} className="hover:bg-slate-50/80 transition-colors">
                    <td className="px-5 py-3.5">
                      <div className="flex items-center gap-2.5">
                        <div className="w-8 h-8 rounded-lg bg-indigo-50 text-indigo-700 flex items-center justify-center font-black text-xs shrink-0">
                          {customer.name.charAt(0)}
                        </div>
                        <div>
                          <p className="font-black text-slate-900 uppercase">{customer.name}</p>
                          {customer.gst && <p className="text-[9px] font-mono text-slate-400">GST: {customer.gst}</p>}
                        </div>
                      </div>
                    </td>
                    <td className="px-5 py-3.5">
                      <span className={`px-2 py-0.5 rounded text-[8px] font-black uppercase tracking-wider border ${getCategoryColor(customer.category)}`}>
                        {customer.category || 'Regular'}
                      </span>
                    </td>
                    <td className="px-5 py-3.5 font-bold text-slate-700">{customer.phone}</td>
                    <td className="px-5 py-3.5 text-right font-black text-slate-900">₹{revenue.toLocaleString()}</td>
                    <td className="px-5 py-3.5 text-right font-black">
                      <span className={hasDues ? 'text-rose-600' : 'text-emerald-600'}>
                        ₹{(customer.pendingBalance || 0).toLocaleString()}
                      </span>
                    </td>
                    <td className="px-5 py-3.5 text-center">
                      <div className="flex items-center justify-center gap-1.5">
                        {hasDues && (
                          <button 
                            onClick={() => sendWhatsAppReminder(customer)} 
                            className="p-1.5 text-emerald-600 hover:bg-emerald-50 rounded-lg"
                            title="Send WhatsApp Due Reminder"
                          >
                            💬
                          </button>
                        )}
                        {hasDues && (
                          <button 
                            onClick={() => handleOpenQuickSettle(customer)} 
                            className="px-2 py-1 bg-indigo-50 text-indigo-700 hover:bg-indigo-100 rounded-lg text-[9px] font-black uppercase"
                          >
                            Settle
                          </button>
                        )}
                        <button 
                          onClick={() => setViewCustomer(customer)} 
                          className="px-2.5 py-1 bg-slate-900 hover:bg-black text-white rounded-lg text-[9px] font-black uppercase"
                        >
                          Ledger
                        </button>
                        <button 
                          onClick={() => startEdit(customer)} 
                          className="p-1.5 text-slate-400 hover:text-slate-800 rounded-lg"
                          title="Edit Customer"
                        >
                          <IconEdit className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
              {sortedAndFilteredCustomers.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-12 text-center text-slate-400 font-bold uppercase text-xs">
                    No matching customers found
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* QUICK SETTLEMENT MODAL */}
      {settleModalCustomer && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-200">
          <div className="bg-white w-full max-w-md rounded-3xl shadow-2xl overflow-hidden border border-slate-200">
            <div className="bg-emerald-600 px-6 py-4 text-white flex justify-between items-center">
              <div>
                <h3 className="text-base font-black uppercase tracking-tight">Record Collection</h3>
                <p className="text-[10px] text-emerald-100 font-bold uppercase tracking-wider mt-0.5">
                  {settleModalCustomer.name} (Pending: ₹{(settleModalCustomer.pendingBalance || 0).toLocaleString()})
                </p>
              </div>
              <button onClick={() => setSettleModalCustomer(null)} className="p-1.5 hover:bg-white/10 rounded-full">✕</button>
            </div>
            
            <form onSubmit={handleQuickSettleSubmit} className="p-6 space-y-4">
              <div>
                <label className="block text-[10px] font-black text-slate-500 uppercase tracking-wider mb-1">Collection Date</label>
                <input 
                  type="date" 
                  required 
                  value={quickSettleDate} 
                  onChange={e => setQuickSettleDate(e.target.value)} 
                  className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl outline-none font-bold text-xs" 
                />
              </div>

              <div>
                <label className="block text-[10px] font-black text-slate-500 uppercase tracking-wider mb-1">Amount to Clear (₹)</label>
                <input 
                  type="number" 
                  required 
                  min="1"
                  value={quickSettleAmount} 
                  onChange={e => setQuickSettleAmount(e.target.value)} 
                  className="w-full px-3.5 py-2.5 bg-emerald-50 border border-emerald-300 rounded-xl outline-none font-black text-lg text-emerald-700" 
                  placeholder="0.00" 
                />
              </div>

              <div>
                <label className="block text-[10px] font-black text-slate-500 uppercase tracking-wider mb-1">Payment Method</label>
                <select 
                  value={quickSettleMethod} 
                  onChange={e => setQuickSettleMethod(e.target.value as PaymentMethod)}
                  className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl outline-none font-bold text-xs"
                >
                  <option value="Cash">Cash</option>
                  <option value="UPI">UPI Transfer</option>
                  <option value="Bank Transfer">Bank NEFT / RTGS</option>
                  <option value="Card">Credit / Debit Card</option>
                </select>
              </div>

              <div>
                <label className="block text-[10px] font-black text-slate-500 uppercase tracking-wider mb-1">Notes / Transaction Reference</label>
                <input 
                  type="text" 
                  value={quickSettleNotes} 
                  onChange={e => setQuickSettleNotes(e.target.value)} 
                  className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl outline-none font-medium text-xs" 
                  placeholder="e.g. Received by cashier..." 
                />
              </div>

              <div className="flex gap-3 pt-4 border-t border-slate-100">
                <button 
                  type="button" 
                  onClick={() => setSettleModalCustomer(null)} 
                  className="flex-1 py-2.5 border border-slate-200 text-slate-600 font-black rounded-xl uppercase text-xs tracking-wider hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button 
                  type="submit" 
                  className="flex-1 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-black rounded-xl shadow-xs uppercase text-xs tracking-wider"
                >
                  Confirm Settlement
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ENROLL / EDIT CUSTOMER MODAL */}
      {showForm && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-200">
          <div className="bg-white w-full max-w-lg rounded-3xl shadow-2xl overflow-hidden border border-slate-200">
            <div className="bg-indigo-600 px-6 py-5 text-white flex justify-between items-center">
              <div>
                <h3 className="text-lg font-black uppercase tracking-tight">{editingCustomer ? 'Modify Client Profile' : 'Enroll New Client'}</h3>
                <p className="text-[10px] text-indigo-100 font-bold uppercase tracking-wider mt-0.5">Directory Registry Entry</p>
              </div>
              <button onClick={closeForm} className="p-1.5 hover:bg-white/10 rounded-full">✕</button>
            </div>
            
            <form onSubmit={handleSubmit} className="p-6 space-y-3.5">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div className="col-span-2">
                  <label className="block text-[10px] font-black text-slate-500 uppercase tracking-wider mb-1">Customer / Business Name *</label>
                  <input 
                    type="text" 
                    required 
                    value={formData.name} 
                    onChange={e => setFormData({ ...formData, name: e.target.value })} 
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-indigo-500 outline-none font-bold uppercase text-xs sm:text-sm" 
                    placeholder="e.g. KRISHNA SWEETS & BAKERY" 
                  />
                </div>

                <div>
                  <label className="block text-[10px] font-black text-slate-500 uppercase tracking-wider mb-1">Phone Number *</label>
                  <input 
                    type="tel" 
                    required 
                    value={formData.phone} 
                    onChange={e => setFormData({ ...formData, phone: e.target.value })} 
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-indigo-500 outline-none font-bold text-xs sm:text-sm" 
                    placeholder="e.g. 9876543210" 
                  />
                </div>

                <div>
                  <label className="block text-[10px] font-black text-slate-500 uppercase tracking-wider mb-1">Category / Classification</label>
                  <select 
                    value={formData.category} 
                    onChange={e => setFormData({ ...formData, category: e.target.value as any })} 
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-indigo-500 outline-none font-bold text-xs sm:text-sm"
                  >
                    <option value="Retail">Retail</option>
                    <option value="Wholesale">Wholesale</option>
                    <option value="Distributor">Distributor</option>
                    <option value="Restaurant">Restaurant / Hotel</option>
                    <option value="Regular">Regular Customer</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[10px] font-black text-slate-500 uppercase tracking-wider mb-1">GSTIN Number</label>
                  <input 
                    type="text" 
                    value={formData.gst} 
                    onChange={e => setFormData({ ...formData, gst: e.target.value })} 
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-indigo-500 outline-none font-bold uppercase font-mono text-xs sm:text-sm" 
                    placeholder="e.g. 33AAAAA0000A1Z5" 
                  />
                </div>

                <div>
                  <label className="block text-[10px] font-black text-slate-500 uppercase tracking-wider mb-1">Credit Limit (₹)</label>
                  <input 
                    type="number" 
                    min="0"
                    value={formData.creditLimit} 
                    onChange={e => setFormData({ ...formData, creditLimit: e.target.value })} 
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-indigo-500 outline-none font-bold text-xs sm:text-sm" 
                    placeholder="Optional credit ceiling" 
                  />
                </div>

                <div className="col-span-2">
                  <label className="block text-[10px] font-black text-slate-500 uppercase tracking-wider mb-1">Billing / Delivery Address</label>
                  <textarea 
                    rows={2} 
                    value={formData.address} 
                    onChange={e => setFormData({ ...formData, address: e.target.value })} 
                    className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-indigo-500 outline-none font-medium text-xs resize-none" 
                    placeholder="Street, City, Pin code" 
                  />
                </div>

                <div className="col-span-2">
                  <label className="block text-[10px] font-black text-slate-500 uppercase tracking-wider mb-1">Internal Notes</label>
                  <input 
                    type="text" 
                    value={formData.notes} 
                    onChange={e => setFormData({ ...formData, notes: e.target.value })} 
                    className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-indigo-500 outline-none font-medium text-xs" 
                    placeholder="Special terms, preferred delivery slot..." 
                  />
                </div>
              </div>

              <div className="flex gap-3 pt-4 border-t border-slate-100">
                <button 
                  type="button" 
                  onClick={closeForm} 
                  className="flex-1 py-2.5 border border-slate-200 text-slate-600 font-black rounded-xl uppercase text-xs tracking-wider hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button 
                  type="submit" 
                  className="flex-1 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white font-black rounded-xl shadow-xs uppercase text-xs tracking-wider"
                >
                  Save Profile
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* GLOBAL SUMMARY PRINT SHEET (HIDDEN UNTIL PRINT) */}
      {isPrintingGlobalSummary && (
        <div id="global-summary-print" className="print-only hidden print:block bg-white text-black p-8 font-sans">
          <div className="text-center mb-8 border-b-2 border-black pb-4">
            {data.business?.logo && <img src={data.business.logo} alt="Logo" className="w-24 mx-auto mb-2 object-contain" />}
            <h1 className="text-2xl font-black uppercase">{data.business?.name}</h1>
            <h2 className="text-sm font-bold uppercase tracking-widest mt-1">Customer Sales & Outstanding Balances Summary</h2>
            <p className="text-[9px] mt-1 font-bold">Generated on: {new Date().toLocaleString('en-GB')}</p>
          </div>

          <table className="w-full border-collapse text-xs">
            <thead>
              <tr className="bg-gray-100 border-y-2 border-black">
                <th className="p-2 text-left text-[9px] uppercase font-black">Customer Name</th>
                <th className="p-2 text-left text-[9px] uppercase font-black">Category</th>
                <th className="p-2 text-left text-[9px] uppercase font-black">Phone</th>
                <th className="p-2 text-right text-[9px] uppercase font-black">Total Purchases</th>
                <th className="p-2 text-right text-[9px] uppercase font-black">Outstanding Dues</th>
              </tr>
            </thead>
            <tbody>
              {globalCustomerSummary.map((c, i) => (
                <tr key={i} className="border-b border-gray-200">
                  <td className="p-2 font-bold uppercase">{c.name}</td>
                  <td className="p-2 uppercase text-[9px]">{c.category || 'Regular'}</td>
                  <td className="p-2">{c.phone}</td>
                  <td className="p-2 text-right font-black">₹{c.totalSalesRevenue.toLocaleString()}</td>
                  <td className="p-2 text-right font-black">₹{(c.pendingBalance || 0).toLocaleString()}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="bg-gray-50 border-t-2 border-black font-black">
                <td colSpan={3} className="p-2 text-right uppercase text-[9px]">Grand Consolidated Total</td>
                <td className="p-2 text-right text-xs">₹{globalCustomerSummary.reduce((sum, c) => sum + (c.totalSalesRevenue || 0), 0).toLocaleString()}</td>
                <td className="p-2 text-right text-xs">₹{globalCustomerSummary.reduce((sum, c) => sum + (c.pendingBalance || 0), 0).toLocaleString()}</td>
              </tr>
            </tfoot>
          </table>

          <div className="mt-16 pt-8 border-t border-black flex justify-between px-6">
            <div className="text-center">
              <div className="w-32 border-b border-black mb-1"></div>
              <p className="text-[8px] font-black uppercase">Accounts Verification</p>
            </div>
            <div className="text-center">
              <div className="w-32 border-b border-black mb-1"></div>
              <p className="text-[8px] font-black uppercase">Authorized Signature</p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default Customers;
