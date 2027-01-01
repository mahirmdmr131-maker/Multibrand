import React, { useState, useEffect, useMemo } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { AppData, Sale, PaymentMethod } from '../types';
import { IconPrint, IconEdit, IconTrash, IconDuplicate } from './Icons';
import { printElement, shareOrSaveInvoice, printViaBluetoothThermal, printViaUSBDirectThermal } from '../utils/printer';
import { saveOrDownloadFile } from '../utils/fileSaver';
import { canViewSensitiveFinancials } from '../utils/rbac';
import { queueSaleForCentralPrint, cancelSaleOnServer, recordFinanceAdjustment } from '../services/apiService';
import { useBrands } from '../src/context/BrandContext';

interface InvoicesProps {
  data: AppData;
  updateData: (updater: (prev: AppData) => AppData) => void;
  initialSale?: Sale | null;
  onResetInitialSale?: () => void;
  onDuplicate?: (sale: Sale) => void;
}

type PrintMode = 'A4' | 'Thermal80' | 'Thermal58' | 'Summary';
type StatusFilter = 'All' | 'Paid' | 'Pending' | 'Cash' | 'UPI' | 'Split';
type DatePreset = 'all' | 'today' | 'yesterday' | 'week' | 'month' | 'custom';
type InvoiceSortKey = 'date' | 'amount' | 'customer' | 'invoice';
type SortDirection = 'asc' | 'desc';

const formatDate = (dateStr: string) => {
  if (!dateStr) return '';
  return dateStr.split('-').reverse().join('/');
};

const applyTemplate = (text: string, sale: Sale) => {
  if (!text) return '';
  return text
    .replace(/{{inv_number}}/g, sale.invoiceNumber)
    .replace(/{{cust_name}}/g, sale.customerName)
    .replace(/{{total_due}}/g, `₹${sale.totalAmount.toLocaleString()}`)
    .replace(/{{date}}/g, formatDate(sale.date));
};

const Invoices: React.FC<InvoicesProps> = ({ data, updateData, initialSale, onResetInitialSale, onDuplicate }) => {
  const [selectedInvoice, setSelectedInvoice] = useState<Sale | null>(null);
  const [printMode, setPrintMode] = useState<PrintMode>('Thermal80');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('All');
  const [datePreset, setDatePreset] = useState<DatePreset>('all');
  const [customStartDate, setCustomStartDate] = useState('');
  const [customEndDate, setCustomEndDate] = useState('');
  const [searchTerm, setSearchTerm] = useState('');
  const [sortKey, setSortKey] = useState<InvoiceSortKey>('date');
  const [sortDirection, setSortDirection] = useState<SortDirection>('desc');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [actionStatus, setActionStatus] = useState<string | null>(null);
  const [isPrintingSummary, setIsPrintingSummary] = useState(false);
  
  const [isEditing, setIsEditing] = useState(false);
  const [editFormData, setEditFormData] = useState({
    date: '',
    customerName: '',
    customerContact: '',
    paymentMethod: 'Cash' as PaymentMethod,
    dueDate: ''
  });
  
  const { selectedBrandId, getBrand } = useBrands();
  const [brandFilter, setBrandFilter] = useState<'global' | 'all' | string>('global');
  const [adjustModal, setAdjustModal] = useState<{ type: 'cancel' | 'return' | 'refund' | 'receipt'; sale: Sale } | null>(null);
  const [adjustAmount, setAdjustAmount] = useState('');
  const [adjustReason, setAdjustReason] = useState('');
  const [adjustMethod, setAdjustMethod] = useState('Cash');
  const [adjustRef, setAdjustRef] = useState('');
  const [adjustBusy, setAdjustBusy] = useState(false);
  const [confirmAction, setConfirmAction] = useState<{ text: string; onConfirm: () => void } | null>(null);
  const [groupSummarySales, setGroupSummarySales] = useState<Sale[] | null>(null);

  const isSuperAdmin = data.currentUser?.role === 'super_admin';
  const isAdmin = data.currentUser?.role === 'admin' || isSuperAdmin;
  const canSeeRevenue = canViewSensitiveFinancials(data.currentUser, data.roles, 'revenue');
  const canSeeDues = canViewSensitiveFinancials(data.currentUser, data.roles, 'dues');
  const canSeeFinancials = canViewSensitiveFinancials(data.currentUser, data.roles, 'financials');
  
  const showRevenueMetrics = isAdmin || canSeeRevenue || canSeeFinancials;
  const showDuesMetrics = isAdmin || canSeeDues || canSeeFinancials;

  useEffect(() => {
    if (initialSale) {
      setSelectedInvoice(initialSale);
    }
  }, [initialSale]);

  const showStatusFeedback = (msg: string) => {
    setActionStatus(msg);
    setTimeout(() => setActionStatus(null), 4000);
  };

  // Date Filtering Calculation
  const isDateInPreset = (dateStr: string, preset: DatePreset): boolean => {
    if (preset === 'all') return true;
    const billDate = new Date(dateStr);
    const today = new Date();
    const todayStr = today.toISOString().split('T')[0];

    if (preset === 'today') {
      return dateStr === todayStr;
    }
    if (preset === 'yesterday') {
      const yesterday = new Date(today);
      yesterday.setDate(today.getDate() - 1);
      return dateStr === yesterday.toISOString().split('T')[0];
    }
    if (preset === 'week') {
      const oneWeekAgo = new Date(today);
      oneWeekAgo.setDate(today.getDate() - 7);
      return billDate >= oneWeekAgo && billDate <= today;
    }
    if (preset === 'month') {
      const currentMonth = today.toISOString().slice(0, 7);
      return dateStr.startsWith(currentMonth);
    }
    if (preset === 'custom') {
      if (customStartDate && dateStr < customStartDate) return false;
      if (customEndDate && dateStr > customEndDate) return false;
      return true;
    }
    return true;
  };

  const filteredSales = useMemo(() => {
    const activeBrandFilter = brandFilter === 'global' ? selectedBrandId : brandFilter;
    let sales = (data.sales || []).filter(s => !s.isMistake);

    if (activeBrandFilter !== 'all') {
      sales = sales.filter(s => (s.brandId || 'amfp') === activeBrandFilter);
    }

    // Status Filter
    if (statusFilter === 'Paid') {
      sales = sales.filter(s => s.paymentMethod !== 'Pending');
    } else if (statusFilter === 'Pending') {
      sales = sales.filter(s => s.paymentMethod === 'Pending');
    } else if (statusFilter === 'Cash') {
      sales = sales.filter(s => s.paymentMethod === 'Cash');
    } else if (statusFilter === 'UPI') {
      sales = sales.filter(s => s.paymentMethod === 'UPI');
    } else if (statusFilter === 'Split') {
      sales = sales.filter(s => s.paymentMethod === 'Split');
    }

    // Date Preset Filter
    if (datePreset !== 'all') {
      sales = sales.filter(s => isDateInPreset(s.date, datePreset));
    }
    
    // Search Term Filter
    if (searchTerm) {
      const searchLower = searchTerm.toLowerCase().trim();
      sales = sales.filter(s => 
        s.customerName.toLowerCase().includes(searchLower) ||
        s.invoiceNumber.toLowerCase().includes(searchLower) ||
        (s.customerContact && s.customerContact.includes(searchLower)) ||
        (s.items && s.items.some(it => it.productName.toLowerCase().includes(searchLower)))
      );
    }

    return sales.sort((a, b) => {
      let comparison = 0;
      switch (sortKey) {
        case 'date':
          comparison = a.date.localeCompare(b.date);
          break;
        case 'amount':
          comparison = a.totalAmount - b.totalAmount;
          break;
        case 'customer':
          comparison = a.customerName.localeCompare(b.customerName);
          break;
        case 'invoice':
          comparison = a.invoiceNumber.localeCompare(b.invoiceNumber);
          break;
      }
      return sortDirection === 'asc' ? comparison : -comparison;
    });
  }, [data.sales, brandFilter, selectedBrandId, statusFilter, datePreset, customStartDate, customEndDate, searchTerm, sortKey, sortDirection]);

  // Financial Metrics
  const metrics = useMemo(() => {
    const allValidSales = (data.sales || []).filter(s => !s.isMistake);
    const todayStr = new Date().toISOString().split('T')[0];

    const totalBilled = filteredSales.reduce((sum, s) => sum + s.totalAmount, 0);
    const paidSales = filteredSales.filter(s => s.paymentMethod !== 'Pending');
    const totalCollected = paidSales.reduce((sum, s) => sum + (s.amountPaid !== undefined ? s.amountPaid : s.totalAmount), 0);
    
    const pendingSales = filteredSales.filter(s => s.paymentMethod === 'Pending');
    const totalPending = pendingSales.reduce((sum, s) => sum + s.totalAmount, 0);

    const todaySales = allValidSales.filter(s => s.date === todayStr);
    const todayTotal = todaySales.reduce((sum, s) => sum + s.totalAmount, 0);

    const avgBill = filteredSales.length > 0 ? Math.round(totalBilled / filteredSales.length) : 0;

    return {
      count: filteredSales.length,
      totalBilled,
      totalCollected,
      totalPending,
      pendingCount: pendingSales.length,
      todayCount: todaySales.length,
      todayTotal,
      avgBill
    };
  }, [data.sales, filteredSales]);

  const toggleSort = (key: InvoiceSortKey) => {
    if (sortKey === key) {
      setSortDirection(sortDirection === 'asc' ? 'desc' : 'asc');
    } else {
      setSortKey(key);
      setSortDirection(key === 'date' || key === 'amount' ? 'desc' : 'asc');
    }
  };

  const SortButton: React.FC<{ label: string; keyName: InvoiceSortKey }> = ({ label, keyName }) => (
    <button 
      onClick={() => toggleSort(keyName)}
      className={`px-3 py-1.5 rounded-lg text-[10px] font-black uppercase tracking-wider transition-all flex items-center space-x-1 border shadow-xs ${
        sortKey === keyName 
          ? 'bg-indigo-600 text-white border-indigo-700' 
          : 'bg-white text-slate-500 border-slate-200 hover:border-indigo-300 hover:text-indigo-600'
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

  const volumeAnalysis = useMemo(() => {
    const totals: Record<string, number> = {};
    
    filteredSales.forEach(sale => {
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
  }, [filteredSales]);

  const handlePrint = () => {
    printElement('print-engine', selectedInvoice ? `Invoice ${selectedInvoice.invoiceNumber}` : 'Invoice');
  };

  const handleCentralQueuePrint = async () => {
    if (!selectedInvoice) return;
    try {
      await queueSaleForCentralPrint(selectedInvoice, data.templateSettings, (selectedInvoice?.businessSnapshot || data.business));
      showStatusFeedback(`Invoice ${selectedInvoice.invoiceNumber} added to the central print queue.`);
    } catch (e: any) {
      showStatusFeedback(e.message || 'Could not queue invoice for printing.');
    }
  };

  const handleConfirmAdjust = async () => {
    if (!adjustModal) return;
    setAdjustBusy(true);
    try {
      const { type, sale } = adjustModal;
      if (type === 'cancel') {
        await cancelSaleOnServer(sale.id, adjustReason || 'Cancelled by Super Admin');
        updateData(prev => ({
          ...prev,
          sales: prev.sales.map(s => s.id === sale.id ? { ...s, status: 'Cancelled', cancelledAt: new Date().toISOString() } : s),
        }));
        if (selectedInvoice?.id === sale.id) {
          setSelectedInvoice({ ...sale, status: 'Cancelled' });
        }
        showStatusFeedback(`Invoice ${sale.invoiceNumber} reversed/cancelled (audit record preserved).`);
      } else {
        const amt = Number(adjustAmount);
        if (!amt || amt <= 0) throw new Error('Enter a positive amount');
        await recordFinanceAdjustment(type, {
          brandId: sale.brandId || 'amfp',
          saleId: sale.id,
          amount: amt,
          reason: adjustReason || `${type} for ${sale.invoiceNumber}`,
          paymentMethod: adjustMethod,
          reference: adjustRef || undefined,
        });
        showStatusFeedback(`Recorded ${type} of ₹${amt.toFixed(2)} for ${sale.invoiceNumber}.`);
      }
      setAdjustModal(null);
      setAdjustAmount('');
      setAdjustReason('');
      setAdjustRef('');
    } catch (e: any) {
      showStatusFeedback(e.message || 'Adjustment failed');
    } finally {
      setAdjustBusy(false);
    }
  };

  const handleQuickEdit = (sale: Sale) => {
    setSelectedInvoice(sale);
    setEditFormData({
      date: sale.date,
      customerName: sale.customerName,
      customerContact: sale.customerContact || '',
      paymentMethod: sale.paymentMethod,
      dueDate: sale.dueDate || ''
    });
    setIsEditing(true);
  };

  const saveEdit = () => {
    if (!selectedInvoice) return;
    updateData(prev => {
      const saleIndex = prev.sales.findIndex(s => s.id === selectedInvoice.id);
      if (saleIndex === -1) return prev;
      const oldSale = prev.sales[saleIndex];
      const newMethod = editFormData.paymentMethod;
      const oldMethod = oldSale.paymentMethod;
      let updatedCustomers = [...prev.customers];
      if (oldSale.customerId) {
        if (oldMethod === 'Pending' && newMethod !== 'Pending') {
          updatedCustomers = updatedCustomers.map(c => c.id === oldSale.customerId ? { ...c, pendingBalance: Math.max(0, (c.pendingBalance || 0) - oldSale.totalAmount) } : c);
        } else if (oldMethod !== 'Pending' && newMethod === 'Pending') {
          updatedCustomers = updatedCustomers.map(c => c.id === oldSale.customerId ? { ...c, pendingBalance: (c.pendingBalance || 0) + oldSale.totalAmount } : c);
        }
      }
      const updatedSales = [...prev.sales];
      updatedSales[saleIndex] = { 
        ...oldSale, 
        date: editFormData.date, 
        customerName: editFormData.customerName.trim() || oldSale.customerName,
        customerContact: editFormData.customerContact.trim() || undefined,
        paymentMethod: newMethod, 
        dueDate: editFormData.dueDate || undefined,
        isPaid: newMethod !== 'Pending',
        originalPaymentMethod: oldSale.originalPaymentMethod || (oldMethod === 'Pending' ? 'Pending' : undefined), 
        paidDate: (oldMethod === 'Pending' && newMethod !== 'Pending') ? new Date().toISOString().split('T')[0] : oldSale.paidDate 
      };
      setSelectedInvoice(updatedSales[saleIndex]);
      return { ...prev, sales: updatedSales, customers: updatedCustomers };
    });
    setIsEditing(false);
    showStatusFeedback('✅ Invoice details updated successfully!');
  };

  const updatePaymentMethod = (saleId: string, newMethod: PaymentMethod) => {
    if (!isAdmin) return;
    updateData(prev => {
      const saleIndex = prev.sales.findIndex(s => s.id === saleId);
      if (saleIndex === -1) return prev;
      const oldSale = prev.sales[saleIndex];
      const oldMethod = oldSale.paymentMethod;
      if (oldMethod === newMethod) return prev;

      let updatedCustomers = [...prev.customers];
      if (oldSale.customerId) {
        if (oldMethod === 'Pending' && newMethod !== 'Pending') {
          updatedCustomers = updatedCustomers.map(c => c.id === oldSale.customerId ? { ...c, pendingBalance: Math.max(0, (c.pendingBalance || 0) - oldSale.totalAmount) } : c);
        } else if (oldMethod !== 'Pending' && newMethod === 'Pending') {
          updatedCustomers = updatedCustomers.map(c => c.id === oldSale.customerId ? { ...c, pendingBalance: (c.pendingBalance || 0) + oldSale.totalAmount } : c);
        }
      }
      const updatedSales = [...prev.sales];
      updatedSales[saleIndex] = { 
        ...oldSale, 
        paymentMethod: newMethod, 
        isPaid: newMethod !== 'Pending',
        originalPaymentMethod: oldSale.originalPaymentMethod || (oldMethod === 'Pending' ? 'Pending' : undefined),
        paidDate: (oldMethod === 'Pending' && newMethod !== 'Pending') ? new Date().toISOString().split('T')[0] : oldSale.paidDate 
      };
      return { ...prev, sales: updatedSales, customers: updatedCustomers };
    });
    showStatusFeedback(`Payment mode updated to ${newMethod}`);
  };

  const deleteInvoice = (saleId: string) => {
    if (!isSuperAdmin) return;
    const sale = data.sales.find(s => s.id === saleId);
    if (!sale) return;
    setAdjustModal({ type: 'cancel', sale });
    setAdjustReason('');
  };

  const toggleSelectAll = () => {
    if (selectedIds.length === filteredSales.length) {
      setSelectedIds([]);
    } else {
      setSelectedIds(filteredSales.map(s => s.id));
    }
  };

  const toggleSelectOne = (id: string) => {
    setSelectedIds(prev => prev.includes(id) ? prev.filter(item => item !== id) : [...prev, id]);
  };

  const handleBatchExport = async () => {
    const targetSales = selectedIds.length > 0
      ? filteredSales.filter(s => selectedIds.includes(s.id))
      : filteredSales;

    const rows = [
      [`Invoice Export (${statusFilter}) - ${(selectedInvoice?.businessSnapshot || data.business)?.name || 'AM'}`],
      ['Date', 'Invoice #', 'Customer Name', 'Phone', 'Items Count', 'Payment Mode', 'SubTotal (₹)', 'Tax (₹)', 'Discount (₹)', 'Grand Total (₹)', 'Status']
    ];

    targetSales.forEach(s => {
      rows.push([
        formatDate(s.date),
        s.invoiceNumber,
        s.customerName,
        s.customerContact || 'N/A',
        (s.items?.length || 0).toString(),
        s.paymentMethod,
        (s.subTotal || s.totalAmount).toString(),
        (s.taxAmount || 0).toString(),
        (s.discountAmount || 0).toString(),
        s.totalAmount.toString(),
        s.paymentMethod === 'Pending' ? 'PENDING' : 'PAID'
      ]);
    });

    const csvString = rows.map(r => r.map(c => `"${c.replace(/"/g, '""')}"`).join(",")).join("\n");
    const filename = `AM_Invoices_${statusFilter}_${new Date().toISOString().split('T')[0]}.csv`;
    await saveOrDownloadFile(filename, csvString, 'text/csv');
    showStatusFeedback(`Exported ${targetSales.length} invoices to CSV`);
  };

  const handleBatchMarkPaid = (method: PaymentMethod = 'Cash') => {
    if (!isAdmin || selectedIds.length === 0) return;
    setConfirmAction({
      text: `Mark ${selectedIds.length} selected invoice(s) as Paid via ${method}?`,
      onConfirm: () => {
        updateData(prev => {
          let updatedCustomers = [...prev.customers];
          const updatedSales = prev.sales.map(s => {
            if (selectedIds.includes(s.id) && s.paymentMethod === 'Pending') {
              if (s.customerId) {
                updatedCustomers = updatedCustomers.map(c => c.id === s.customerId ? { ...c, pendingBalance: Math.max(0, (c.pendingBalance || 0) - s.totalAmount) } : c);
              }
              return {
                ...s,
                paymentMethod: method,
                isPaid: true,
                paidDate: new Date().toISOString().split('T')[0]
              };
            }
            return s;
          });
          return { ...prev, sales: updatedSales, customers: updatedCustomers };
        });
        setSelectedIds([]);
        setConfirmAction(null);
        showStatusFeedback(`Marked selected invoices as Paid via ${method}`);
      }
    });
  };

  // Full Screen / Spooler View for Selected Invoice
  if (selectedInvoice) {
    const isThermal = printMode === 'Thermal80' || printMode === 'Thermal58';
    const customer = selectedInvoice.customerId ? data.customers.find(c => c.id === selectedInvoice.customerId) : null;
    const currentTime = new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    
    const paperWidth = printMode === 'Thermal58' ? '58mm' : printMode === 'Thermal80' ? '80mm' : '210mm';
    const template = data.templateSettings;
    const useTemplate = template.applyToPrinting;

    const scalingFactor = printMode === 'Thermal58' ? 0.75 : printMode === 'Thermal80' ? 0.9 : 1.0;
    const baseFontSize = useTemplate ? template.fontSize : 14;
    const effectiveFontSize = baseFontSize * scalingFactor;

    // Calculate dynamic UPI target payment amount (e.g., UPI split part or due balance)
    let upiPayAmount = selectedInvoice.totalAmount;
    let upiLabel = `₹${selectedInvoice.totalAmount.toLocaleString()}`;
    if (selectedInvoice.paymentMethod === 'Split' && selectedInvoice.splitPayments) {
      const upiSplit = selectedInvoice.splitPayments.find(p => p.method === 'UPI' && p.amount > 0);
      if (upiSplit) {
        upiPayAmount = upiSplit.amount;
        upiLabel = `₹${upiPayAmount.toLocaleString()} (UPI Split)`;
      }
    } else if (selectedInvoice.paymentMethod === 'Pending' && selectedInvoice.amountPaid !== undefined && selectedInvoice.amountPaid < selectedInvoice.totalAmount) {
      upiPayAmount = Math.max(0, selectedInvoice.totalAmount - selectedInvoice.amountPaid);
      upiLabel = `₹${upiPayAmount.toLocaleString()} (Due Balance)`;
    }

    const upiUrl = `upi://pay?pa=${encodeURIComponent((selectedInvoice?.businessSnapshot || data.business)?.upiId || '')}&pn=${encodeURIComponent((selectedInvoice?.businessSnapshot || data.business)?.name || 'AM')}&am=${upiPayAmount}&tr=${encodeURIComponent(selectedInvoice.invoiceNumber)}&cu=INR&tn=${encodeURIComponent('Bill #' + selectedInvoice.invoiceNumber)}`;

    return (
      <div className="space-y-6 animate-in fade-in duration-300">
        <style dangerouslySetInnerHTML={{ __html: `
          @media print {
            @page { 
              size: ${paperWidth} auto; 
              margin: 0 !important; 
            }
            body * {
              visibility: hidden;
            }
            #print-engine, #print-engine * {
              visibility: visible;
            }
            #print-engine {
              width: ${paperWidth} !important;
              margin: 0 !important;
              padding: 0 !important;
              position: absolute !important;
              left: 0 !important;
              top: 0 !important;
            }
          }
        `}} />

        {/* STATUS TOAST */}
        {actionStatus && (
          <div className="no-print p-3 bg-indigo-900 text-indigo-100 rounded-2xl text-xs font-bold shadow-xl border border-indigo-700 flex items-center justify-between animate-in slide-in-from-top-2">
            <span>{actionStatus}</span>
            <button onClick={() => setActionStatus(null)} className="text-indigo-300 hover:text-white text-xs ml-2">✕</button>
          </div>
        )}

        {/* ACTION TOOLBAR */}
        <div className="no-print flex flex-wrap items-center justify-between gap-3 p-4 sm:p-5 bg-white rounded-3xl border border-slate-200 shadow-xs">
          <div className="flex items-center gap-2">
            <button
              onClick={() => { setSelectedInvoice(null); onResetInitialSale?.(); setIsEditing(false); }}
              className="text-slate-700 hover:text-indigo-600 font-black hover:bg-slate-100 px-3.5 py-2 rounded-xl transition-all flex items-center space-x-1.5 text-xs uppercase tracking-wider"
            >
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M15 19l-7-7 7-7" /></svg>
              <span>Back to Invoices</span>
            </button>
            <div className="h-6 w-px bg-slate-200 mx-1 hidden sm:block"></div>
            <span className="text-xs font-black text-slate-900 uppercase tracking-tight hidden md:inline">
              Bill #{selectedInvoice.invoiceNumber}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Format Selector */}
            <div className="flex bg-slate-100 p-1 rounded-xl border border-slate-200">
              {(['A4', 'Thermal80', 'Thermal58'] as PrintMode[]).map(mode => (
                <button
                  key={mode}
                  onClick={() => setPrintMode(mode)}
                  className={`px-3 py-1 rounded-lg text-[10px] font-black uppercase tracking-wider transition-all ${
                    printMode === mode
                      ? 'bg-white text-indigo-600 shadow-xs'
                      : 'text-slate-500 hover:text-slate-800'
                  }`}
                >
                  {mode === 'A4' ? 'A4 Size' : mode === 'Thermal80' ? '80mm POS' : '58mm Mobile'}
                </button>
              ))}
            </div>

            {/* WhatsApp PDF Button */}
            <button 
              onClick={async () => {
                showStatusFeedback('Generating PDF and launching WhatsApp...');
                const res = await shareOrSaveInvoice(selectedInvoice, template, (selectedInvoice?.businessSnapshot || data.business), 'whatsapp');
                if (res?.message) showStatusFeedback(res.message);
              }} 
              className="bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2 rounded-xl font-black text-xs uppercase tracking-wider shadow-xs transition-all active:scale-95 flex items-center gap-1.5"
              title="Send PDF Invoice to WhatsApp"
            >
              <span>💬 WhatsApp PDF</span>
            </button>

            {/* PDF Download Button */}
            <button 
              onClick={async () => {
                showStatusFeedback('Downloading PDF invoice...');
                const res = await shareOrSaveInvoice(selectedInvoice, template, (selectedInvoice?.businessSnapshot || data.business), 'pdf');
                if (res?.message) showStatusFeedback(res.message);
              }} 
              className="bg-slate-800 hover:bg-slate-700 text-white px-3.5 py-2 rounded-xl font-black text-xs uppercase tracking-wider shadow-xs transition-all active:scale-95 flex items-center gap-1"
              title="Download PDF Document"
            >
              <span>📄 PDF</span>
            </button>

            {/* Bluetooth Print Button */}
            <button
              onClick={async () => {
                const paperW = printMode === 'Thermal58' ? '58mm' : '80mm';
                showStatusFeedback(`Connecting to Bluetooth Thermal Printer (${paperW})...`);
                const res = await printViaBluetoothThermal(selectedInvoice, template, (selectedInvoice?.businessSnapshot || data.business), paperW);
                showStatusFeedback(res.message);
              }}
              className="bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 px-3 py-2 rounded-xl font-black text-xs uppercase tracking-wider shadow-xs transition-all active:scale-95 flex items-center gap-1"
              title="Direct Bluetooth Thermal Print"
            >
              <span>📱 Bluetooth</span>
            </button>

            {/* USB Direct Thermal Print */}
            <button
              onClick={async () => {
                const paperW = printMode === 'Thermal58' ? '58mm' : '80mm';
                showStatusFeedback(`Connecting to USB Thermal Printer (${paperW})...`);
                const res = await printViaUSBDirectThermal(selectedInvoice, template, (selectedInvoice?.businessSnapshot || data.business), paperW);
                showStatusFeedback(res.message);
              }}
              className="bg-purple-50 hover:bg-purple-100 text-purple-700 border border-purple-200 px-3 py-2 rounded-xl font-black text-xs uppercase tracking-wider shadow-xs transition-all active:scale-95 flex items-center gap-1"
              title="Direct USB ESC/POS Print"
            >
              <span>🔌 USB</span>
            </button>

            {/* Quick Print Button */}
            <button 
              onClick={handlePrint} 
              className="bg-indigo-600 hover:bg-indigo-700 text-white px-4 py-2 rounded-xl font-black text-xs uppercase tracking-wider shadow-sm transition-all active:scale-95 flex items-center gap-1.5"
            >
              <IconPrint className="w-4 h-4" />
              <span>🖨️ Print</span>
            </button>

            {/* Duplicate Bill */}
            {onDuplicate && (
              <button 
                onClick={() => onDuplicate(selectedInvoice)}
                className="bg-amber-500 hover:bg-amber-600 text-white px-3 py-2 rounded-xl font-black text-xs uppercase tracking-wider shadow-xs transition-all active:scale-95 flex items-center gap-1"
                title="Re-order / Duplicate to POS Billing"
              >
                <IconDuplicate className="w-4 h-4" />
                <span>Duplicate</span>
              </button>
            )}

            {/* Edit Button */}
            {isAdmin && !isEditing && (
              <button 
                onClick={() => handleQuickEdit(selectedInvoice)} 
                className="bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-300 px-3 py-2 rounded-xl font-black text-xs uppercase tracking-wider transition-all flex items-center gap-1"
              >
                <IconEdit className="w-4 h-4" />
                <span>Edit</span>
              </button>
            )}
          </div>
        </div>

        {/* QUICK EDIT DRAWER */}
        {isEditing && isAdmin && (
          <div className="no-print bg-indigo-50 border-2 border-indigo-200 p-6 rounded-3xl animate-in slide-in-from-top-4 duration-300 shadow-lg">
            <div className="flex justify-between items-center mb-4">
              <h4 className="text-sm font-black text-indigo-900 uppercase tracking-widest flex items-center gap-2">
                <IconEdit className="w-5 h-5 text-indigo-600" />
                Modify Invoice #{selectedInvoice.invoiceNumber}
              </h4>
              <button onClick={() => setIsEditing(false)} className="text-indigo-400 hover:text-indigo-800 font-bold">✕ Close</button>
            </div>
            
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 items-end">
              <div>
                <label className="block text-[10px] font-black text-slate-500 uppercase tracking-wider mb-1.5">Billing Date</label>
                <input 
                  type="date" 
                  className="w-full px-3.5 py-2.5 bg-white border border-indigo-200 rounded-xl outline-none font-bold text-sm" 
                  value={editFormData.date} 
                  onChange={e => setEditFormData({ ...editFormData, date: e.target.value })} 
                />
              </div>

              <div>
                <label className="block text-[10px] font-black text-slate-500 uppercase tracking-wider mb-1.5">Customer Name</label>
                <input 
                  type="text" 
                  className="w-full px-3.5 py-2.5 bg-white border border-indigo-200 rounded-xl outline-none font-bold text-sm uppercase" 
                  value={editFormData.customerName} 
                  onChange={e => setEditFormData({ ...editFormData, customerName: e.target.value })} 
                />
              </div>

              <div>
                <label className="block text-[10px] font-black text-slate-500 uppercase tracking-wider mb-1.5">Customer Phone</label>
                <input 
                  type="tel" 
                  className="w-full px-3.5 py-2.5 bg-white border border-indigo-200 rounded-xl outline-none font-bold text-sm" 
                  value={editFormData.customerContact} 
                  onChange={e => setEditFormData({ ...editFormData, customerContact: e.target.value })} 
                />
              </div>

              <div>
                <label className="block text-[10px] font-black text-slate-500 uppercase tracking-wider mb-1.5">Payment Method</label>
                <select 
                  className="w-full px-3.5 py-2.5 bg-white border border-indigo-200 rounded-xl outline-none font-bold text-sm" 
                  value={editFormData.paymentMethod} 
                  onChange={e => setEditFormData({ ...editFormData, paymentMethod: e.target.value as PaymentMethod })}
                >
                  <option value="Cash">Cash</option>
                  <option value="UPI">UPI</option>
                  <option value="Card">Card</option>
                  <option value="Bank Transfer">Bank Transfer</option>
                  <option value="Pending">Pending Due</option>
                  <option value="Split">Split Tender</option>
                </select>
              </div>
            </div>

            <div className="flex justify-end gap-3 mt-6 pt-4 border-t border-indigo-200">
              <button onClick={() => setIsEditing(false)} className="px-6 py-2.5 text-slate-600 font-black uppercase text-xs tracking-wider">Cancel</button>
              <button onClick={saveEdit} className="px-8 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white font-black rounded-xl shadow-md transition-all active:scale-95 uppercase text-xs tracking-wider">Save Changes</button>
            </div>
          </div>
        )}

        {/* PRINT ENGINE CONTAINER */}
        <div className="flex-1 bg-slate-900/5 p-4 md:p-12 flex flex-col items-center overflow-auto touch-pan-x touch-pan-y rounded-3xl border border-slate-200 print:static print:block print:p-0 print:bg-white print:border-none">
          <div id="print-engine" className="bg-white shadow-2xl transition-all duration-300 print:shadow-none print:m-0 print:static shrink-0 max-w-full" style={{ 
            width: paperWidth, 
            minHeight: printMode === 'A4' ? '297mm' : 'auto', 
            fontSize: `${effectiveFontSize}px`, 
            lineHeight: useTemplate ? template.lineSpacing : 1.2, 
            fontFamily: isThermal ? 'monospace' : 'inherit', 
            color: 'black', 
            boxSizing: 'border-box',
            overflow: 'visible',
            wordBreak: 'break-word'
          }}>
            {(() => {
              const invBiz: any = selectedInvoice?.businessSnapshot || data.business || {};
              return (
            <div className={`${(useTemplate && template.compactMode) ? 'p-1' : (isThermal ? 'p-2' : 'p-8')} border-black relative`} style={{ 
              borderWidth: useTemplate ? `${template.borderWeight}px` : '2px',
              borderColor: useTemplate ? template.brandColor : '#000',
              paddingLeft: (useTemplate && template.compactMode) ? '1mm' : (isThermal ? '2mm' : '8mm'), 
              paddingRight: (useTemplate && template.compactMode) ? '1mm' : (isThermal ? '2mm' : '8mm')
            }}>
              {/* CUSTOM DRAGGABLE UPI QR (When placement is custom_drag) */}
              {useTemplate && template.showUpiQr && invBiz?.upiId && template.upiQrPlacement === 'custom_drag' && (
                <div 
                  style={{
                    position: 'absolute',
                    left: `${template.upiQrX || 20}px`,
                    top: `${template.upiQrY || 20}px`,
                  }}
                  className="inline-flex flex-col items-center justify-center p-2 bg-white rounded-lg print:border-none z-10"
                >
                  <QRCodeSVG 
                    value={upiUrl} 
                    size={template.upiQrSize || 80} 
                    level="M" 
                  />
                  {template.showUpiIdText && (
                    <span className="text-[0.55em] font-black mt-1 uppercase text-black">{invBiz?.upiId}</span>
                  )}
                </div>
              )}

              <div className="text-center mb-4">
                {((useTemplate ? template.showLogo : true) && invBiz?.logo) && (
                  <img src={invBiz.logo} alt="Logo" className="mx-auto mb-2 object-contain opacity-90 mix-blend-multiply" style={{ width: useTemplate ? `${template.logoSize * scalingFactor}px` : '60px' }} />
                )}
                <h1 className="font-black uppercase tracking-tighter" style={{ fontSize: '1.6em', color: useTemplate ? template.brandColor : '#000' }}>{invBiz?.name}</h1>
                {invBiz?.legalEntity && invBiz.legalEntity !== invBiz.name && (
                  <p className="font-bold opacity-60" style={{ fontSize: '0.58em' }}>{invBiz.legalEntity}</p>
                )}
                {invBiz?.tagline && (
                  <p className="font-bold opacity-75 uppercase tracking-widest" style={{ fontSize: '0.65em' }}>{invBiz.tagline}</p>
                )}
                <div className="mt-1 font-medium" style={{ fontSize: '0.6em' }}>
                  {invBiz?.address && <p>{invBiz.address}</p>}
                  <p>
                    {invBiz?.phone ? `Ph: ${invBiz.phone}` : ''}
                    {invBiz?.email ? ` | ${invBiz.email}` : ''}
                    {invBiz?.gst ? ` | GSTIN: ${invBiz.gst}` : ''}
                    {invBiz?.fssai ? ` | FSSAI: ${invBiz.fssai}` : ''}
                  </p>
                  {invBiz?.otherRegistrations && <p className="opacity-70">{invBiz.otherRegistrations}</p>}
                </div>
                <h2 className="mt-3 font-black uppercase tracking-[0.2em] py-1 text-white text-center" style={{ backgroundColor: selectedInvoice.status === 'Cancelled' ? '#b91c1c' : (useTemplate ? template.brandColor : '#000'), fontSize: '0.75em' }}>
                  {selectedInvoice.status === 'Cancelled' ? 'Cancelled Invoice' : (invBiz?.gst ? 'Tax Invoice' : 'Sale Invoice')}
                </h2>
              </div>

              <div className="flex justify-between items-start mb-4 font-black uppercase" style={{ fontSize: '0.65em' }}>
                <div className="text-left flex-1">
                  <p className="opacity-40">Client</p>
                  <p className="text-base tracking-tight leading-tight">{selectedInvoice.customerName}</p>
                  {selectedInvoice.customerContact && (
                    <p className="opacity-60 text-xs font-bold">Ph: {selectedInvoice.customerContact}</p>
                  )}
                </div>
                <div className="text-right flex-1 flex flex-col items-end">
                  <p className="opacity-40">Ref</p>
                  <p>#{selectedInvoice.invoiceNumber}</p>
                  <p>{formatDate(selectedInvoice.date)}</p>
                  <p className="opacity-60">Time: {currentTime}</p>

                  {/* HEADER CORNER UPI QR (When placement is header_right) */}
                  {useTemplate && template.showUpiQr && (selectedInvoice?.businessSnapshot || data.business)?.upiId && template.upiQrPlacement === 'header_right' && (
                    <div className="mt-2 inline-flex flex-col items-center justify-center p-1.5 bg-slate-50 border border-slate-200 rounded-xl">
                      <span className="text-[0.55em] font-black uppercase text-indigo-700 mb-0.5 tracking-wider">UPI Pay ({upiLabel})</span>
                      <QRCodeSVG 
                        value={upiUrl} 
                        size={isThermal ? 55 : (template.upiQrSize ? Math.min(template.upiQrSize, 70) : 65)} 
                        level="M" 
                      />
                      {template.showUpiIdText && (
                        <span className="text-[0.48em] font-mono font-bold mt-0.5 uppercase text-black">{(selectedInvoice?.businessSnapshot || data.business)?.upiId}</span>
                      )}
                    </div>
                  )}
                </div>
              </div>

              {(useTemplate && template.customFields && template.customFields.length > 0) && (
                <div className="mb-4 grid grid-cols-2 gap-2" style={{ fontSize: '0.65em' }}>
                  {template.customFields.map(field => (
                    <div key={field.id} className="flex flex-col">
                      <span className="opacity-40 font-black uppercase">{field.label}</span>
                      <span className="font-bold">{applyTemplate(field.value, selectedInvoice)}</span>
                    </div>
                  ))}
                </div>
              )}

              <table className="w-full mb-6 border-collapse table-auto">
                <thead className="uppercase" style={{ borderTop: `2px solid ${useTemplate ? template.brandColor : '#000'}`, borderBottom: `2px solid ${useTemplate ? template.brandColor : '#000'}`, fontSize: '0.6em' }}>
                  <tr>
                    <th className="py-1.5 text-left">Item</th>
                    <th className="py-1.5 text-center">Qty</th>
                    {(useTemplate ? template.showRatePerUnit : true) && <th className="py-1.5 text-right">Rate</th>}
                    <th className="py-1.5 text-right">Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 font-bold" style={{ fontSize: '0.8em' }}>
                  {selectedInvoice.items.map((it, i) => (
                    <tr key={i}>
                      <td className="py-2 uppercase leading-tight pr-1">
                        {it.productName}
                        {(useTemplate && template.showSKU && it.sku) && <div className="text-[0.6em] opacity-50">SKU: {it.sku}</div>}
                        {(it.hsnCode || it.gstPercent) ? (
                          <div className="text-[0.6em] opacity-50">
                            {it.hsnCode ? `HSN: ${it.hsnCode}` : ''}{it.hsnCode && it.gstPercent ? ' • ' : ''}{it.gstPercent ? `GST ${it.gstPercent}%` : ''}
                          </div>
                        ) : null}
                        {it.serialOrBatch ? (
                          <div className="text-[0.6em] opacity-60">S/N / Batch: {it.serialOrBatch}</div>
                        ) : null}
                        {it.warrantyNote ? (
                          <div className="text-[0.6em] opacity-60">Note/Warranty: {it.warrantyNote}</div>
                        ) : null}
                      </td>
                      <td className="py-2 text-center whitespace-nowrap">{it.quantity} {it.unit}</td>
                      {(useTemplate ? template.showRatePerUnit : true) && <td className="py-2 text-right whitespace-nowrap">₹{it.rate}</td>}
                      <td className="py-2 text-right whitespace-nowrap">₹{it.total.toLocaleString()}</td>
                    </tr>
                  ))}
                </tbody>
              </table>

              {/* PAYMENT & SUMMARY SECTION */}
              <div className={`pt-3 border-t-2 ${!isThermal ? 'flex justify-between items-start gap-4' : 'flex flex-col items-end'}`} style={{ borderColor: useTemplate ? template.brandColor : '#000' }}>
                {/* A4 FORMAT: Modern Left Column UPI Payment QR Section */}
                {!isThermal && useTemplate && template.showUpiQr && (selectedInvoice?.businessSnapshot || data.business)?.upiId && (!template.upiQrPlacement || template.upiQrPlacement === 'payment_section') && (
                  <div className="flex-1 max-w-[260px] p-3 bg-slate-50 border border-slate-200 rounded-2xl flex flex-col items-center justify-center text-center">
                    <span className="text-[0.65em] font-black uppercase tracking-wider text-slate-800 mb-1.5">Scan & Pay {upiLabel}</span>
                    <div className="p-2 bg-white rounded-xl border border-slate-200 shadow-xs">
                      <QRCodeSVG 
                        value={upiUrl} 
                        size={template.upiQrSize || 85} 
                        level="M" 
                      />
                    </div>
                    {template.showUpiIdText && (
                      <span className="text-[0.55em] font-mono font-black mt-2 uppercase text-slate-900 bg-white px-2.5 py-0.5 rounded-md border border-slate-200">
                        {(selectedInvoice?.businessSnapshot || data.business)?.upiId}
                      </span>
                    )}
                    <p className="mt-1 text-[0.5em] font-bold text-slate-400 uppercase tracking-tight">
                      GPay • PhonePe • Paytm • BHIM
                    </p>
                  </div>
                )}

                <div className={(!isThermal && useTemplate && template.showUpiQr && (selectedInvoice?.businessSnapshot || data.business)?.upiId && (!template.upiQrPlacement || template.upiQrPlacement === 'payment_section')) ? "w-full md:w-1/2 space-y-1.5" : "w-full md:w-2/3 space-y-1.5"}>
                  {selectedInvoice.taxAmount ? (
                    <>
                      <div className="flex justify-between font-bold uppercase" style={{ fontSize: '0.8em' }}>
                        <span className="opacity-50">SubTotal</span>
                        <span>₹{(selectedInvoice.subTotal || selectedInvoice.totalAmount).toLocaleString()}</span>
                      </div>
                      <div className="flex justify-between font-bold uppercase" style={{ fontSize: '0.8em' }}>
                        <span className="opacity-50">GST / Tax</span>
                        <span>₹{selectedInvoice.taxAmount.toLocaleString()}</span>
                      </div>
                    </>
                  ) : null}

                  {selectedInvoice.discountAmount ? (
                    <div className="flex justify-between font-bold uppercase text-emerald-700" style={{ fontSize: '0.8em' }}>
                      <span className="opacity-70">Discount</span>
                      <span>-₹{selectedInvoice.discountAmount.toLocaleString()}</span>
                    </div>
                  ) : null}

                  <div className="flex justify-between font-black uppercase" style={{ fontSize: '1.2em' }}>
                    <span className="opacity-50">Total Amount</span>
                    <span>₹{selectedInvoice.totalAmount.toLocaleString()}</span>
                  </div>

                  {selectedInvoice.paymentMethod === 'Split' && selectedInvoice.splitPayments && (
                    <div className="pt-2 border-t border-dashed border-gray-300 space-y-0.5" style={{ fontSize: '0.7em' }}>
                      <div className="font-black uppercase opacity-60">Payment Tender Breakdown:</div>
                      {selectedInvoice.splitPayments.map((sp, idx) => (
                        <div key={idx} className="flex justify-between font-bold">
                          <span className="opacity-70">• {sp.method} {sp.reference ? `(${sp.reference})` : ''}</span>
                          <span>₹{sp.amount.toLocaleString()}</span>
                        </div>
                      ))}
                    </div>
                  )}

                  <p className="uppercase font-black opacity-40 mt-3 text-right" style={{ fontSize: '0.45em' }}>
                    Pay Mode: {selectedInvoice.paymentMethod} {selectedInvoice.paymentMethod === 'Split' ? '(Multi-Tender)' : ''} | Status: {selectedInvoice.isPaid ? 'PAID' : 'PENDING'} | {currentTime}
                  </p>

                  {/* THERMAL 80mm / 58mm FORMAT: Centered UPI QR below Total */}
                  {isThermal && useTemplate && template.showUpiQr && (selectedInvoice?.businessSnapshot || data.business)?.upiId && (!template.upiQrPlacement || template.upiQrPlacement === 'payment_section') && (
                    <div className="w-full mt-3 pt-2 border-t border-dashed border-gray-400 flex flex-col items-center justify-center text-center">
                      <p className="font-black uppercase tracking-wider mb-1" style={{ fontSize: '0.6em' }}>SCAN & PAY {upiLabel}</p>
                      <div className="p-1 bg-white border border-gray-300 rounded">
                        <QRCodeSVG 
                          value={upiUrl} 
                          size={printMode === 'Thermal58' ? 55 : (template.upiQrSize ? Math.min(template.upiQrSize, 75) : 70)} 
                          level="M" 
                        />
                      </div>
                      {template.showUpiIdText && (
                        <p className="font-mono font-bold mt-1 uppercase" style={{ fontSize: '0.55em' }}>{(selectedInvoice?.businessSnapshot || data.business)?.upiId}</p>
                      )}
                      <p className="opacity-50 uppercase font-bold mt-0.5" style={{ fontSize: '0.45em' }}>GPay • PhonePe • Paytm • UPI</p>
                    </div>
                  )}
                </div>
              </div>

              {/* FOOTER UPI QR (When placement is footer_center) */}
              {useTemplate && template.showUpiQr && (selectedInvoice?.businessSnapshot || data.business)?.upiId && template.upiQrPlacement === 'footer_center' && (
                <div className="mt-6 mb-2 flex flex-col items-center justify-center text-center">
                  <div className="inline-flex flex-col items-center p-2.5 bg-slate-50 border border-slate-200 rounded-2xl shadow-xs">
                    <span className="text-[0.6em] font-black uppercase text-slate-800 mb-1 tracking-wider">Scan with Any UPI App to Pay {upiLabel}</span>
                    <div className="p-1 bg-white rounded-lg border border-slate-200">
                      <QRCodeSVG 
                        value={upiUrl} 
                        size={isThermal ? (printMode === 'Thermal58' ? 55 : 65) : (template.upiQrSize || 80)} 
                        level="M" 
                      />
                    </div>
                    {template.showUpiIdText && (
                      <span className="text-[0.55em] font-mono font-bold mt-1 uppercase text-slate-800">{(selectedInvoice?.businessSnapshot || data.business)?.upiId}</span>
                    )}
                  </div>
                </div>
              )}

              {!isThermal && (invBiz?.bankDetails?.accountNumber || invBiz?.bankAccount) && (
                <div className="mt-4 p-2.5 bg-slate-50 border border-slate-200 rounded-xl text-[0.6em] text-slate-700">
                  <span className="font-black uppercase mr-1">Bank Details:</span>
                  {invBiz?.bankDetails?.bankName ? `${invBiz.bankDetails.bankName} • ` : ''}
                  A/C: <span className="font-mono font-bold">{invBiz?.bankDetails?.accountNumber || invBiz?.bankAccount}</span>
                  {invBiz?.bankDetails?.ifsc ? ` • IFSC: ${invBiz.bankDetails.ifsc}` : ''}
                  {invBiz?.bankDetails?.accountHolder ? ` • ${invBiz.bankDetails.accountHolder}` : ''}
                </div>
              )}

              {!isThermal && !invBiz?.upiId && invBiz?.upiQrImage && (
                <div className="mt-4 flex justify-center">
                  <img src={invBiz.upiQrImage} alt="UPI QR" className="w-24 h-24 object-contain border border-slate-200 rounded-lg p-1 bg-white" />
                </div>
              )}

              {(useTemplate ? template.footerText : true) || invBiz?.invoiceFooter ? (
                <p className="mt-6 text-center font-bold italic opacity-70" style={{ fontSize: '0.6em' }}>
                  {applyTemplate(invBiz?.invoiceFooter || (useTemplate ? (template.footerText || "Thank you for your business!") : "Thank you for your business!"), selectedInvoice)}
                </p>
              ) : null}

              {(useTemplate ? template.includeSignatures : true) && (
                <div className="mt-10 mb-2 flex justify-between items-end px-1">
                  <div className="text-center">
                    <div className="w-24 mx-auto mb-1" style={{ borderTop: `1px solid ${useTemplate ? template.brandColor : '#000'}` }}></div>
                    <p className="font-black uppercase opacity-60" style={{ fontSize: '0.45em' }}>Receiver</p>
                  </div>
                  <div className="text-center">
                    {invBiz?.authorizedSignature && (
                      <img src={invBiz.authorizedSignature} alt="Authorized Signature" className="h-10 mx-auto mb-1 object-contain" />
                    )}
                    <div className="w-28 mx-auto mb-1" style={{ borderTop: `1px solid ${useTemplate ? template.brandColor : '#000'}` }}></div>
                    <p className="font-black uppercase opacity-60" style={{ fontSize: '0.45em' }}>Authorized Signatory</p>
                  </div>
                </div>
              )}

              <div className="mt-5 text-center border-t border-dotted border-gray-400 pt-3">
                <p className="font-black uppercase tracking-widest opacity-40" style={{ fontSize: '0.45em' }}>
                  {invBiz?.legalEntity || invBiz?.name || 'Authorized Computer Generated Invoice'}
                </p>
                {(invBiz?.invoiceTerms || (useTemplate ? template.termsText : '')) && (
                  <p className="mt-1 font-medium opacity-50 leading-tight" style={{ fontSize: '0.42em' }}>
                    {applyTemplate(invBiz?.invoiceTerms || (useTemplate ? (template.termsText || "") : ""), selectedInvoice)}
                  </p>
                )}
              </div>
            </div>
              );
            })()}
          </div>
        </div>
      </div>
    );
  }

  // Master History & Listing View
  return (
    <div className="space-y-6">
      {/* ACTION STATUS TOAST */}
      {actionStatus && (
        <div className="p-3.5 bg-indigo-900 text-indigo-100 rounded-2xl text-xs font-bold shadow-xl border border-indigo-700 flex items-center justify-between animate-in slide-in-from-top-2">
          <span>{actionStatus}</span>
          <button onClick={() => setActionStatus(null)} className="text-indigo-300 hover:text-white text-xs ml-2">✕</button>
        </div>
      )}

      {/* FILTER & SEARCH CONTROLS */}
      <div className="bg-white p-5 rounded-3xl border border-slate-200 shadow-xs space-y-4">
        {/* Row 1: Search and Date Presets */}
        <div className="flex flex-col lg:flex-row justify-between items-stretch lg:items-center gap-3">
          <div className="relative flex-1">
            <svg className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
            </svg>
            <input 
              type="text" 
              placeholder="Search by invoice #, customer name, phone number, or product item..." 
              className="w-full pl-11 pr-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl outline-none focus:ring-2 focus:ring-indigo-500 focus:bg-white font-medium text-xs sm:text-sm text-slate-800 transition-all" 
              value={searchTerm} 
              onChange={e => setSearchTerm(e.target.value)} 
            />
            {searchTerm && (
              <button onClick={() => setSearchTerm('')} className="absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 text-xs font-bold">✕</button>
            )}
          </div>

          {/* Date Presets */}
          <div className="flex items-center gap-1.5 bg-slate-100 p-1 rounded-xl border border-slate-200 overflow-x-auto">
            {(['all', 'today', 'yesterday', 'week', 'month', 'custom'] as DatePreset[]).map(p => (
              <button 
                key={p} 
                onClick={() => setDatePreset(p)} 
                className={`px-3 py-1.5 rounded-lg text-[10px] font-black uppercase tracking-wider whitespace-nowrap transition-all ${
                  datePreset === p 
                    ? 'bg-white text-indigo-700 shadow-xs' 
                    : 'text-slate-500 hover:text-slate-900'
                }`}
              >
                {p === 'all' ? 'All Time' : p === 'today' ? 'Today' : p === 'yesterday' ? 'Yesterday' : p === 'week' ? 'Last 7 Days' : p === 'month' ? 'This Month' : 'Custom'}
              </button>
            ))}
          </div>
        </div>

        {/* Row 2: Custom Date Range Pickers (if custom selected) */}
        {datePreset === 'custom' && (
          <div className="flex flex-wrap items-center gap-3 p-3 bg-indigo-50/50 rounded-2xl border border-indigo-100 animate-in fade-in">
            <span className="text-[10px] font-black uppercase text-indigo-900 tracking-wider">Date Range:</span>
            <div className="flex items-center gap-2">
              <input 
                type="date" 
                value={customStartDate} 
                onChange={e => setCustomStartDate(e.target.value)}
                className="px-3 py-1.5 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-700 outline-none"
              />
              <span className="text-slate-400 text-xs font-bold">to</span>
              <input 
                type="date" 
                value={customEndDate} 
                onChange={e => setCustomEndDate(e.target.value)}
                className="px-3 py-1.5 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-700 outline-none"
              />
            </div>
            {(customStartDate || customEndDate) && (
              <button 
                onClick={() => { setCustomStartDate(''); setCustomEndDate(''); }}
                className="text-[10px] font-black text-rose-600 hover:underline uppercase"
              >
                Reset Dates
              </button>
            )}
          </div>
        )}

        {/* Row 3: Status / Payment Filters and Action Buttons */}
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 pt-2 border-t border-slate-100">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[9px] font-black text-slate-400 uppercase tracking-wider mr-1">Status:</span>
            {(['All', 'Paid', 'Pending', 'Cash', 'UPI', 'Split'] as StatusFilter[]).map(f => (
              <button 
                key={f} 
                onClick={() => setStatusFilter(f)} 
                className={`px-3 py-1 rounded-lg text-[10px] font-black uppercase tracking-wider transition-all border ${
                  statusFilter === f 
                    ? f === 'Pending'
                      ? 'bg-rose-600 text-white border-rose-700 shadow-xs'
                      : 'bg-indigo-600 text-white border-indigo-700 shadow-xs'
                    : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                }`}
              >
                {f}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto justify-start sm:justify-end">
            <div className="flex items-center space-x-1.5 bg-slate-50 p-1 rounded-xl border border-slate-200">
              <span className="text-[9px] font-black text-slate-400 uppercase ml-1.5 mr-0.5">Sort:</span>
              <SortButton label="Date" keyName="date" />
              <SortButton label="Amount" keyName="amount" />
              <SortButton label="Customer" keyName="customer" />
              <SortButton label="Inv #" keyName="invoice" />
            </div>

            <button 
              onClick={handleBatchExport} 
              className="bg-emerald-600 hover:bg-emerald-700 text-white px-3.5 py-1.5 rounded-xl font-black text-[10px] uppercase tracking-wider shadow-xs transition-all flex items-center gap-1"
              title="Export filtered/selected invoices to Excel CSV"
            >
              <span>📊 Export CSV</span>
            </button>

            <button 
              onClick={() => {
                setIsPrintingSummary(true);
                setTimeout(() => {
                  printElement('invoices-summary-print', `Invoices Summary - ${statusFilter}`);
                  setIsPrintingSummary(false);
                }, 500);
              }} 
              className="bg-slate-900 hover:bg-slate-800 text-white px-3.5 py-1.5 rounded-xl font-black text-[10px] uppercase tracking-wider shadow-xs transition-all"
            >
              <span>🖨️ Summary Sheet</span>
            </button>
          </div>
        </div>
      </div>

      {/* VOLUME ANALYSIS BAR */}
      {showRevenueMetrics && volumeAnalysis.length > 0 && (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-3">
          {volumeAnalysis.map(([unit, qty]) => (
            <div key={unit} className="bg-white px-4 py-3 rounded-2xl border border-slate-200 shadow-xs flex flex-col items-center justify-center">
              <span className="text-base font-black text-slate-900">{qty.toLocaleString()}</span>
              <span className="text-[9px] font-bold text-slate-400 uppercase tracking-widest">{unit} Volume</span>
            </div>
          ))}
        </div>
      )}

      {/* BATCH ACTIONS BAR (When items are selected) */}
      {selectedIds.length > 0 && (
        <div className="p-3 bg-indigo-950 text-white rounded-2xl flex flex-wrap items-center justify-between gap-3 shadow-lg animate-in slide-in-from-top-2">
          <div className="flex items-center gap-2 pl-2">
            <span className="w-2 h-2 rounded-full bg-emerald-400"></span>
            <span className="text-xs font-black uppercase tracking-wider">{selectedIds.length} Invoice(s) Selected</span>
          </div>
          <div className="flex items-center gap-2">
            {isAdmin && (
              <>
                <button 
                  onClick={() => handleBatchMarkPaid('Cash')}
                  className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-[10px] font-black uppercase tracking-wider"
                >
                  Mark Paid (Cash)
                </button>
                <button 
                  onClick={() => handleBatchMarkPaid('UPI')}
                  className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-[10px] font-black uppercase tracking-wider"
                >
                  Mark Paid (UPI)
                </button>
              </>
            )}
            <button 
              onClick={handleBatchExport}
              className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-white rounded-xl text-[10px] font-black uppercase tracking-wider"
            >
              Export Selected
            </button>
            <button 
              onClick={() => setSelectedIds([])}
              className="px-2.5 py-1.5 text-slate-400 hover:text-white text-[10px] font-black uppercase"
            >
              Clear
            </button>
          </div>
        </div>
      )}

      {/* MAIN INVOICES TABLE */}
      <div className="bg-white rounded-3xl shadow-xs border border-slate-200 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left">
            <thead className="bg-slate-50 border-b border-slate-200 text-[10px] font-black text-slate-400 uppercase tracking-widest">
              <tr>
                <th className="px-4 py-4 text-center w-10">
                  <input 
                    type="checkbox" 
                    checked={selectedIds.length === filteredSales.length && filteredSales.length > 0} 
                    onChange={toggleSelectAll} 
                    className="w-4 h-4 rounded text-indigo-600 focus:ring-indigo-500 cursor-pointer"
                  />
                </th>
                <th className="px-6 py-4">Invoice # & Date</th>
                <th className="px-6 py-4">Customer</th>
                <th className="px-6 py-4">Items Breakdown</th>
                <th className="px-6 py-4">Status & Method</th>
                <th className="px-6 py-4 text-right">Amount</th>
                <th className="px-6 py-4 text-center">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredSales.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-6 py-12 text-center">
                    <div className="text-slate-400 font-bold text-sm">No invoices found matching your filters.</div>
                    <button 
                      onClick={() => { setSearchTerm(''); setStatusFilter('All'); setDatePreset('all'); }}
                      className="mt-3 text-xs font-black text-indigo-600 hover:underline uppercase tracking-wider"
                    >
                      Clear All Filters
                    </button>
                  </td>
                </tr>
              ) : (
                filteredSales.map((sale) => {
                  const isSelected = selectedIds.includes(sale.id);
                  const isPending = sale.paymentMethod === 'Pending';

                  return (
                    <tr 
                      key={sale.id} 
                      className={`hover:bg-slate-50/80 transition-colors ${isSelected ? 'bg-indigo-50/30' : ''}`}
                    >
                      {/* Checkbox */}
                      <td className="px-4 py-4 text-center">
                        <input 
                          type="checkbox" 
                          checked={isSelected} 
                          onChange={() => toggleSelectOne(sale.id)} 
                          className="w-4 h-4 rounded text-indigo-600 focus:ring-indigo-500 cursor-pointer"
                        />
                      </td>

                      {/* Invoice & Date */}
                      <td className="px-6 py-4">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="font-black text-xs text-slate-900 tracking-tight uppercase">
                            #{sale.invoiceNumber}
                          </span>
                          <span className="px-1.5 py-0.5 rounded bg-indigo-50 border border-indigo-100 text-indigo-700 text-[9px] font-black uppercase">
                            {sale.businessSnapshot?.name || getBrand(sale.brandId)?.name || sale.brandId || 'Default'}
                          </span>
                          {sale.status === 'Cancelled' && (
                            <span className="px-1.5 py-0.5 rounded bg-rose-100 text-rose-700 text-[9px] font-black uppercase">
                              Cancelled
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-2 text-[11px] font-bold text-slate-400 mt-0.5">
                          <span>{formatDate(sale.date)}</span>
                          {sale.checkoutId && (
                            <button
                              type="button"
                              onClick={() => setGroupSummarySales(data.sales.filter(x => x.checkoutId === sale.checkoutId))}
                              className="text-[9px] text-amber-700 bg-amber-50 border border-amber-200 px-1.5 py-0.5 rounded font-black hover:bg-amber-100"
                            >
                              Group Summary
                            </button>
                          )}
                        </div>
                      </td>

                      {/* Customer */}
                      <td className="px-6 py-4">
                        <div className="font-black text-xs text-slate-800 uppercase tracking-tight">
                          {sale.customerName}
                        </div>
                        {sale.customerContact ? (
                          <a 
                            href={`https://wa.me/${sale.customerContact.replace(/\D/g, '').length === 10 ? '91' + sale.customerContact.replace(/\D/g, '') : sale.customerContact.replace(/\D/g, '')}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-600 hover:underline mt-0.5"
                          >
                            <span>📱 {sale.customerContact}</span>
                          </a>
                        ) : (
                          <span className="text-[10px] font-bold text-slate-400">Walk-in</span>
                        )}
                      </td>

                      {/* Items */}
                      <td className="px-6 py-4">
                        <div className="text-xs font-bold text-slate-700">
                          {sale.items?.length || 0} item{(sale.items?.length || 0) !== 1 ? 's' : ''}
                        </div>
                        <div className="text-[10px] text-slate-400 truncate max-w-xs" title={sale.items?.map(it => `${it.productName} (${it.quantity}${it.unit})`).join(', ')}>
                          {sale.items?.map(it => it.productName).join(', ') || 'General Item'}
                        </div>
                      </td>

                      {/* Payment Status */}
                      <td className="px-6 py-4">
                        {isAdmin ? (
                          <select 
                            value={sale.paymentMethod} 
                            onChange={(e) => updatePaymentMethod(sale.id, e.target.value as PaymentMethod)}
                            className={`text-[10px] font-black uppercase px-2.5 py-1 rounded-lg border outline-none cursor-pointer transition-all ${
                              isPending 
                                ? 'bg-rose-50 text-rose-700 border-rose-200 hover:bg-rose-100' 
                                : sale.paymentMethod === 'Split'
                                ? 'bg-purple-50 text-purple-700 border-purple-200 hover:bg-purple-100'
                                : 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100'
                            }`}
                          >
                            <option value="Cash">Cash</option>
                            <option value="UPI">UPI</option>
                            <option value="Card">Card</option>
                            <option value="Bank Transfer">Bank</option>
                            <option value="Pending">⚠️ Pending</option>
                            <option value="Split">⚡ Split</option>
                          </select>
                        ) : (
                          <span className={`text-[10px] font-black uppercase px-2.5 py-1 rounded-lg border ${
                            isPending 
                              ? 'bg-rose-50 text-rose-700 border-rose-200' 
                              : sale.paymentMethod === 'Split'
                              ? 'bg-purple-50 text-purple-700 border-purple-200'
                              : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                          }`}>
                            {sale.paymentMethod}
                          </span>
                        )}
                      </td>

                      {/* Amount */}
                      <td className="px-6 py-4 text-right">
                        <div className={`font-black text-sm ${isPending ? 'text-rose-600' : 'text-slate-900'}`}>
                          ₹{sale.totalAmount.toLocaleString()}
                        </div>
                        {sale.taxAmount ? (
                          <div className="text-[10px] font-bold text-slate-400">
                            Incl. GST ₹{sale.taxAmount.toLocaleString()}
                          </div>
                        ) : null}
                      </td>

                      {/* Row Actions */}
                      <td className="px-6 py-4 text-center">
                        <div className="flex items-center justify-center gap-1">
                          {/* View & Print */}
                          <button 
                            onClick={() => setSelectedInvoice(sale)} 
                            className="p-2 text-indigo-600 hover:bg-indigo-50 rounded-xl transition-all" 
                            title="View, Print & Spool Bill"
                          >
                            <IconPrint className="w-4 h-4" />
                          </button>

                          {/* WhatsApp PDF */}
                          <button 
                            onClick={async () => {
                              showStatusFeedback(`Generating PDF for ${sale.customerName}...`);
                              const res = await shareOrSaveInvoice(sale, data.templateSettings, (sale.businessSnapshot || data.business), 'whatsapp');
                              if (res?.message) showStatusFeedback(res.message);
                            }}
                            className="p-2 text-emerald-600 hover:bg-emerald-50 rounded-xl transition-all" 
                            title="Share Invoice PDF to WhatsApp"
                          >
                            <span className="text-sm">💬</span>
                          </button>

                          {/* Download PDF */}
                          <button 
                            onClick={async () => {
                              showStatusFeedback(`Downloading PDF #${sale.invoiceNumber}...`);
                              const res = await shareOrSaveInvoice(sale, data.templateSettings, (sale.businessSnapshot || data.business), 'pdf');
                              if (res?.message) showStatusFeedback(res.message);
                            }}
                            className="p-2 text-slate-700 hover:bg-slate-100 rounded-xl transition-all" 
                            title="Download PDF Document"
                          >
                            <span className="text-xs">📄</span>
                          </button>

                          {/* Duplicate */}
                          {onDuplicate && (
                            <button 
                              onClick={() => onDuplicate(sale)} 
                              className="p-2 text-amber-600 hover:bg-amber-50 rounded-xl transition-all" 
                              title="Duplicate Bill to POS Billing"
                            >
                              <IconDuplicate className="w-4 h-4" />
                            </button>
                          )}

                          {/* Admin Reversal / Return / Refund / Receipt */}
                          {isSuperAdmin && sale.status !== 'Cancelled' && (
                            <>
                              <button
                                onClick={() => { setAdjustModal({ type: 'receipt', sale }); setAdjustAmount(String(sale.totalAmount)); }}
                                className="p-2 text-emerald-600 hover:bg-emerald-50 rounded-xl transition-all text-xs font-black"
                                title="Record Receipt"
                              >
                                ₹
                              </button>
                              <button
                                onClick={() => { setAdjustModal({ type: 'return', sale }); setAdjustAmount(''); }}
                                className="p-2 text-amber-600 hover:bg-amber-50 rounded-xl transition-all text-xs font-black"
                                title="Record Return"
                              >
                                ↩
                              </button>
                              <button
                                onClick={() => { setAdjustModal({ type: 'refund', sale }); setAdjustAmount(''); }}
                                className="p-2 text-purple-600 hover:bg-purple-50 rounded-xl transition-all text-xs font-black"
                                title="Record Refund"
                              >
                                ↺
                              </button>
                              <button
                                onClick={() => deleteInvoice(sale.id)}
                                className="p-2 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-xl transition-all"
                                title="Cancel Invoice (Reversal)"
                              >
                                <IconTrash className="w-4 h-4" />
                              </button>
                            </>
                          )}
                          {isAdmin && (
                            <button
                              onClick={() => handleQuickEdit(sale)}
                              className="p-2 text-slate-400 hover:text-slate-800 hover:bg-slate-100 rounded-xl transition-all"
                              title="Edit Invoice Info"
                            >
                              <IconEdit className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* HIDDEN PRINTABLE SUMMARY SHEET */}
      <div id="invoices-summary-print" className="hidden print:block p-8 bg-white text-black">
        <div className="text-center border-b-2 border-black pb-4 mb-6">
          {data.business?.logo && <img src={data.business.logo} alt="Logo" className="mx-auto h-16 object-contain" />}
          <h1 className="text-2xl font-black uppercase">{data.business?.name || 'AM'}</h1>
          <p className="text-xs font-bold uppercase">{data.business?.tagline}</p>
          <p className="text-xs">{data.business?.address} | Ph: {data.business?.phone}</p>
          <h2 className="text-base font-black uppercase tracking-wider mt-3 bg-black text-white py-1">INVOICES SUMMARY REPORT</h2>
          <p className="text-xs font-bold mt-1">Generated on: {new Date().toLocaleString()} | Filter: {statusFilter} | Total Records: {filteredSales.length}</p>
        </div>

        <table className="w-full text-xs border-collapse mb-6">
          <thead>
            <tr className="border-y-2 border-black bg-gray-100">
              <th className="py-2 text-left">Date</th>
              <th className="py-2 text-left">Invoice #</th>
              <th className="py-2 text-left">Customer</th>
              <th className="py-2 text-left">Method</th>
              <th className="py-2 text-right">Tax (₹)</th>
              <th className="py-2 text-right">Amount (₹)</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-300">
            {filteredSales.map((s, idx) => (
              <tr key={idx}>
                <td className="py-1.5">{formatDate(s.date)}</td>
                <td className="py-1.5 font-bold">#{s.invoiceNumber}</td>
                <td className="py-1.5">{s.customerName}</td>
                <td className="py-1.5">{s.paymentMethod}</td>
                <td className="py-1.5 text-right">₹{(s.taxAmount || 0).toLocaleString()}</td>
                <td className="py-1.5 text-right font-bold">₹{s.totalAmount.toLocaleString()}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="border-t-2 border-black font-black text-sm">
              <td colSpan={5} className="py-3 text-right">GRAND TOTAL:</td>
              <td className="py-3 text-right">₹{metrics.totalBilled.toLocaleString()}</td>
            </tr>
          </tfoot>
        </table>

        <div className="flex justify-between text-xs mt-12 pt-6 border-t border-gray-400">
          <div>Prepared By: {data.currentUser?.username || 'Staff'}</div>
          <div>Verified & Approved Signature</div>
        </div>
      </div>

      {/* Consolidated Checkout Group Payment Summary Modal (NOT A TAX INVOICE) */}
      {groupSummarySales && groupSummarySales.length > 0 && (
        <div className="fixed inset-0 z-[150] bg-slate-900/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl p-6 max-w-xl w-full shadow-2xl space-y-4">
            <div id="invoice-group-summary-print" className="space-y-3 text-black">
              <div className="text-center border-b-2 border-black pb-3">
                <div className="inline-block px-3 py-1 bg-black text-white text-[10px] font-black uppercase tracking-widest mb-1">
                  NOT A TAX INVOICE
                </div>
                <h3 className="text-lg font-black uppercase">Consolidated Payment Summary</h3>
                <p className="text-xs font-mono">Group: {groupSummarySales[0].checkoutId}</p>
              </div>
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="border-y border-black">
                    <th className="py-1.5 text-left">Brand</th>
                    <th className="py-1.5 text-left">Invoice #</th>
                    <th className="py-1.5 text-left">Method</th>
                    <th className="py-1.5 text-right">Amount</th>
                  </tr>
                </thead>
                <tbody>
                  {groupSummarySales.map((gs) => (
                    <tr key={gs.id} className="border-b border-slate-200">
                      <td className="py-1.5 font-bold">{gs.businessSnapshot?.name || gs.brandId || 'Brand'}</td>
                      <td className="py-1.5 font-mono">{gs.invoiceNumber}</td>
                      <td className="py-1.5">{gs.paymentMethod}</td>
                      <td className="py-1.5 text-right font-bold">₹{Number(gs.totalAmount || 0).toFixed(2)}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="border-t-2 border-black font-black text-sm">
                    <td colSpan={3} className="py-2 text-right">Total Paid / Billed:</td>
                    <td className="py-2 text-right">₹{groupSummarySales.reduce((a, b) => a + Number(b.totalAmount || 0), 0).toFixed(2)}</td>
                  </tr>
                </tfoot>
              </table>
            </div>
            <div className="flex justify-end gap-2">
              <button onClick={() => setGroupSummarySales(null)} className="px-4 py-2 rounded-xl bg-slate-100 text-slate-700 text-xs font-bold">Close</button>
              <button onClick={() => printElement('invoice-group-summary-print', 'Consolidated Payment Summary')} className="px-4 py-2 rounded-xl bg-indigo-600 text-white text-xs font-bold">Print Summary</button>
            </div>
          </div>
        </div>
      )}

      {/* Cancel / Return / Refund / Receipt Modal */}
      {adjustModal && (
        <div className="fixed inset-0 z-[150] bg-slate-900/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl p-6 max-w-md w-full shadow-2xl space-y-4">
            <h3 className="text-lg font-black text-slate-800 capitalize">
              {adjustModal.type === 'cancel' ? 'Cancel Invoice (Reversal)' : `Record ${adjustModal.type}`} — {adjustModal.sale.invoiceNumber}
            </h3>
            {adjustModal.type === 'cancel' ? (
              <p className="text-xs text-slate-600">
                Issued invoices are never hard-deleted. Cancelling creates a reversal entry, restores product stock, adjusts customer dues, and writes an audit log entry.
              </p>
            ) : (
              <input
                type="number"
                step="0.01"
                placeholder="Amount (₹)"
                value={adjustAmount}
                onChange={(e) => setAdjustAmount(e.target.value)}
                className="w-full px-3 py-2 border border-slate-200 rounded-xl text-sm font-bold"
              />
            )}
            <input
              type="text"
              placeholder="Reason / note"
              value={adjustReason}
              onChange={(e) => setAdjustReason(e.target.value)}
              className="w-full px-3 py-2 border border-slate-200 rounded-xl text-sm"
            />
            {adjustModal.type !== 'cancel' && (
              <div className="grid grid-cols-2 gap-2">
                <select value={adjustMethod} onChange={(e) => setAdjustMethod(e.target.value)} className="px-3 py-2 border border-slate-200 rounded-xl text-xs font-bold">
                  <option>Cash</option>
                  <option>UPI</option>
                  <option>Card</option>
                  <option>Bank Transfer</option>
                </select>
                <input
                  type="text"
                  placeholder="Reference / UTR"
                  value={adjustRef}
                  onChange={(e) => setAdjustRef(e.target.value)}
                  className="px-3 py-2 border border-slate-200 rounded-xl text-xs"
                />
              </div>
            )}
            <div className="flex justify-end gap-2">
              <button onClick={() => setAdjustModal(null)} className="px-4 py-2 rounded-xl bg-slate-100 text-slate-700 text-xs font-bold">Cancel</button>
              <button
                onClick={handleConfirmAdjust}
                disabled={adjustBusy}
                className={`px-4 py-2 rounded-xl text-white text-xs font-bold disabled:opacity-60 ${adjustModal.type === 'cancel' ? 'bg-rose-600' : 'bg-indigo-600'}`}
              >
                {adjustBusy ? 'Processing...' : adjustModal.type === 'cancel' ? 'Confirm Reversal' : 'Save Entry'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Generic Inline Confirm Modal */}
      {confirmAction && (
        <div className="fixed inset-0 z-[150] bg-slate-900/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl p-6 max-w-sm w-full shadow-2xl space-y-4">
            <h3 className="text-base font-black text-slate-800">Confirm Action</h3>
            <p className="text-sm text-slate-600">{confirmAction.text}</p>
            <div className="flex justify-end gap-2">
              <button onClick={() => setConfirmAction(null)} className="px-4 py-2 rounded-xl bg-slate-100 text-slate-700 text-xs font-bold">Cancel</button>
              <button onClick={confirmAction.onConfirm} className="px-4 py-2 rounded-xl bg-indigo-600 text-white text-xs font-bold">Confirm</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default Invoices;
