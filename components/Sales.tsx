import { billTotals } from '../utils/totals';
import React, { useState, useMemo, useRef, useEffect } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { AppData, Sale, SaleItem, PaymentMethod, Customer, Product, PaymentSplitEntry, SplitTenderMethod } from '../types';
import { IconAdd, IconPrint, IconSearch } from './Icons';
import { printElement, printViaBluetoothThermal, printViaUSBDirectThermal, shareOrSaveInvoice, formatSaleAsText, formatSaleAsEscPosBytes } from '../utils/printer';
import { BarcodeScanner, playScanBeep, playErrorBeep } from './BarcodeScanner';
import { checkoutOnServer, queueSaleForCentralPrint } from '../services/apiService';

interface SalesProps {
  data: AppData;
  updateData: (updater: (prev: AppData) => AppData) => void;
  onNavigateToInvoices: () => void;
  preSelectedCustomerId?: string | null;
  onClearPreSelect?: () => void;
  initialSaleToDuplicate?: Sale | null;
  onClearDuplicate?: () => void;
}

type PrintSize = 'A4' | 'Thermal80' | 'Thermal58';
type PriceTier = 'Retail' | 'Wholesale';
type MobileTab = 'cart' | 'catalog' | 'payment';

const formatDate = (dateStr: string) => {
  if (!dateStr) return '';
  return dateStr.split('-').reverse().join('/');
};

export const playBillSuccessChime = () => {
  try {
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    // Pleasant two-tone rising chime (C6 -> G6)
    const osc1 = ctx.createOscillator();
    const gain1 = ctx.createGain();
    osc1.type = 'sine';
    osc1.frequency.setValueAtTime(1046.5, now); // C6
    gain1.gain.setValueAtTime(0.18, now);
    gain1.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
    osc1.connect(gain1);
    gain1.connect(ctx.destination);
    osc1.start(now);
    osc1.stop(now + 0.15);

    const osc2 = ctx.createOscillator();
    const gain2 = ctx.createGain();
    osc2.type = 'sine';
    osc2.frequency.setValueAtTime(1567.98, now + 0.08); // G6
    gain2.gain.setValueAtTime(0.2, now + 0.08);
    gain2.gain.exponentialRampToValueAtTime(0.001, now + 0.32);
    osc2.connect(gain2);
    gain2.connect(ctx.destination);
    osc2.start(now + 0.08);
    osc2.stop(now + 0.32);
  } catch (e) {
    // Silent fail if audio is not permitted
  }
};

const Sales: React.FC<SalesProps> = ({
  data,
  updateData,
  onNavigateToInvoices,
  preSelectedCustomerId,
  onClearPreSelect,
  initialSaleToDuplicate,
  onClearDuplicate
}) => {
  // Billing mode: 'pos' (Direct POS Terminal) or 'history' (Sales History & Ledger)
  const [billingMode, setBillingMode] = useState<'pos' | 'history'>('pos');
  
  // Mobile Android view tab: 'cart' | 'catalog' | 'payment'
  const [mobileTab, setMobileTab] = useState<MobileTab>('cart');

  const [lastSavedSale, setLastSavedSale] = useState<Sale | null>(null);
  const [copiedUpi, setCopiedUpi] = useState(false);
  const [printSize, setPrintSize] = useState<PrintSize>('Thermal80');
  const [btStatus, setBtStatus] = useState<string | null>(null);
  const [showScanner, setShowScanner] = useState(false);
  const [lastScannedItem, setLastScannedItem] = useState<string | null>(null);

  // Quick product search for POS fast catalog
  const [posCatalogSearch, setPosCatalogSearch] = useState('');
  const [posCategoryFilter, setPosCategoryFilter] = useState<'All' | 'FinishedGood' | 'RawMaterial'>('All');

  // Customer Autocomplete / Selection
  const customerInputRef = useRef<HTMLInputElement>(null);
  const [customerSearch, setCustomerSearch] = useState('');
  const [showCustomerList, setShowCustomerList] = useState(false);
  const [isCustomerForced, setIsCustomerForced] = useState(false);
  const [customerLazyLimit, setCustomerLazyLimit] = useState(50);
  const [isNewCustomerModal, setIsNewCustomerModal] = useState(false);
  const [newCustomerForm, setNewCustomerForm] = useState({ name: '', phone: '', address: '', gst: '' });

  // Inline row product picker (desktop)
  const [activeProductIdx, setActiveProductIdx] = useState<number | null>(null);
  const [productSearch, setProductSearch] = useState('');
  const [isProductForced, setIsProductForced] = useState(false);
  const [productLazyLimit, setProductLazyLimit] = useState(50);

  // Discount & Tender Calculation
  const [discountType, setDiscountType] = useState<'flat' | 'percent'>('flat');
  const [discountValue, setDiscountValue] = useState<number>(0);
  const [cashTendered, setCashTendered] = useState<string>('');

  // History filtering & sorting
  const [historyDateRange, setHistoryDateRange] = useState({ start: '', end: '' });
  const [historyStatus, setHistoryStatus] = useState<'All' | 'Paid' | 'Pending'>('All');
  const [historySearch, setHistorySearch] = useState('');
  const [historySortKey, setHistorySortKey] = useState<'date' | 'invoiceNumber' | 'customerName' | 'totalAmount'>('date');
  const [historySortDir, setHistorySortDir] = useState<'asc' | 'desc'>('desc');

  // Active Draft Bill State
  const [formData, setFormData] = useState({
    customerId: '',
    customerName: '',
    customerContact: '',
    date: new Date().toISOString().split('T')[0],
    dueDate: '',
    paymentMethod: 'Cash' as PaymentMethod,
    splitPayments: [
      { method: 'Cash' as SplitTenderMethod, amount: 0, reference: '' },
      { method: 'UPI' as SplitTenderMethod, amount: 0, reference: '' }
    ] as PaymentSplitEntry[],
    tier: 'Retail' as PriceTier,
    items: [{ productName: '', quantity: 1, unit: 'kg', rate: 0, gstPercent: 0 }] as Partial<SaleItem>[]
  });

  // Handle incoming props (Duplicate or Pre-selected Customer)
  useEffect(() => {
    if (preSelectedCustomerId) {
      const customer = data.customers.find(c => c.id === preSelectedCustomerId);
      if (customer) {
        setFormData(prev => ({
          ...prev,
          customerId: customer.id,
          customerName: customer.name,
          customerContact: customer.phone
        }));
        setCustomerSearch(customer.name);
        setBillingMode('pos');
        onClearPreSelect?.();
      }
    }
  }, [preSelectedCustomerId, data.customers, onClearPreSelect]);

  useEffect(() => {
    if (initialSaleToDuplicate) {
      setFormData({
        customerId: initialSaleToDuplicate.customerId || '',
        customerName: initialSaleToDuplicate.customerName,
        customerContact: initialSaleToDuplicate.customerContact || '',
        date: new Date().toISOString().split('T')[0],
        dueDate: initialSaleToDuplicate.dueDate || '',
        paymentMethod: initialSaleToDuplicate.paymentMethod || 'Cash',
        splitPayments: initialSaleToDuplicate.splitPayments?.map(sp => ({ ...sp })) || [
          { method: 'Cash' as SplitTenderMethod, amount: 0, reference: '' },
          { method: 'UPI' as SplitTenderMethod, amount: 0, reference: '' }
        ],
        tier: 'Retail',
        items: initialSaleToDuplicate.items.map(item => ({
          productName: item.productName,
          quantity: item.quantity,
          unit: item.unit,
          rate: item.rate,
          gstPercent: item.gstPercent || 0
        }))
      });
      if (initialSaleToDuplicate.discountAmount) {
        setDiscountType('flat');
        setDiscountValue(initialSaleToDuplicate.discountAmount);
      }
      setCustomerSearch(initialSaleToDuplicate.customerName);
      setBillingMode('pos');
      onClearDuplicate?.();
    }
  }, [initialSaleToDuplicate, onClearDuplicate]);

  // Key shortcuts for lightning POS operations on desktop / keyboard
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      const isInput = target.tagName === 'INPUT' || target.tagName === 'SELECT' || target.tagName === 'TEXTAREA';

      if (e.key === 'F2') {
        e.preventDefault();
        setShowScanner(prev => !prev);
      } else if (e.key === 'F4') {
        e.preventDefault();
        // Add new item row
        setFormData(prev => ({
          ...prev,
          items: [...prev.items, { productName: '', quantity: 1, unit: 'kg', rate: 0, gstPercent: 0 }]
        }));
      } else if (e.key === 'F9' && !isInput) {
        e.preventDefault();
        // Toggle Price Tier
        setFormData(prev => ({ ...prev, tier: prev.tier === 'Retail' ? 'Wholesale' : 'Retail' }));
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  const UNITS = ['kg', 'gram', 'no.', 'pkt', 'box', 'ltr', 'ml', 'bag', 'tin', 'piece', 'bundle'];

  const calculateItemTotal = (qty: number, rate: number, unit: string) => {
    const q = Number(qty) || 0;
    const r = Number(rate) || 0;
    if (unit === 'gram' || unit === 'ml') return (q / 1000) * r;
    return q * r;
  };

  // Subtotal, GST, Discount and Grand Total Calculations
  const itemCalculations = useMemo(() => {
    let subTotal = 0;
    let totalTax = 0;

    formData.items.forEach(i => {
      if (!i.productName || !i.productName.trim()) return;
      const base = calculateItemTotal(Number(i.quantity || 0), Number(i.rate || 0), i.unit || 'kg');
      const gstP = Number(i.gstPercent || 0);
      const tax = (base * gstP) / 100;
      subTotal += base;
      totalTax += tax;
    });

    const calculatedDiscount = discountType === 'percent'
      ? (subTotal * Math.min(100, Math.max(0, discountValue))) / 100
      : Math.min(subTotal, Math.max(0, discountValue));

    const calc = billTotals(formData.items.filter(i => i.productName?.trim()).map(i => ({ base: Math.round(calculateItemTotal(Number(i.quantity || 0), Number(i.rate || 0), i.unit || 'kg') * 100), gst: Number(i.gstPercent || 0) })), Math.round(calculatedDiscount * 100));
    totalTax = calc.tax / 100;
    const grandTotal = calc.total / 100;

    return {
      subTotal,
      totalTax,
      calculatedDiscount,
      grandTotal
    };
  }, [formData.items, discountType, discountValue]);

  const currentTotal = itemCalculations.grandTotal;

  // Multi-tender allocation check
  const totalAllocated = useMemo(() => {
    if (formData.paymentMethod !== 'Split') return currentTotal;
    return (formData.splitPayments || []).reduce((acc, p) => acc + (Number(p.amount) || 0), 0);
  }, [formData.paymentMethod, formData.splitPayments, currentTotal]);

  // Change Return calculation for Cash payments
  const changeReturnAmount = useMemo(() => {
    if (formData.paymentMethod !== 'Cash' || !cashTendered) return 0;
    const tendered = Number(cashTendered) || 0;
    return Math.max(0, tendered - currentTotal);
  }, [formData.paymentMethod, cashTendered, currentTotal]);

  // Count of valid items currently in cart
  const validCartItemsCount = useMemo(() => {
    return formData.items.filter(i => i.productName && i.productName.trim() !== '').length;
  }, [formData.items]);

  // Today's Real-time Sales Metrics (Productive Snapshot)
  const todayStats = useMemo(() => {
    const todayStr = new Date().toISOString().split('T')[0];
    const todaySales = data.sales.filter(s => s.date === todayStr && !s.isMistake);
    const revenue = todaySales.reduce((acc, s) => acc + (s.totalAmount || 0), 0);
    const cashCount = todaySales.filter(s => s.paymentMethod === 'Cash' || (s.splitPayments && s.splitPayments.some(sp => sp.method === 'Cash'))).length;
    const upiCount = todaySales.filter(s => s.paymentMethod === 'UPI' || (s.splitPayments && s.splitPayments.some(sp => sp.method === 'UPI'))).length;
    const pendingDue = todaySales.filter(s => !s.isPaid || s.paymentMethod === 'Pending').reduce((acc, s) => acc + (s.totalAmount - (s.amountPaid || 0)), 0);

    return {
      count: todaySales.length,
      revenue,
      cashCount,
      upiCount,
      pendingDue
    };
  }, [data.sales]);

  // Filtered Fast Catalog Products for Quick POS Click-to-Add
  const quickCatalogProducts = useMemo(() => {
    let prods = [...data.products];
    if (posCategoryFilter !== 'All') {
      prods = prods.filter(p => p.productType === posCategoryFilter);
    }
    if (posCatalogSearch.trim()) {
      const q = posCatalogSearch.toLowerCase();
      prods = prods.filter(p =>
        p.name.toLowerCase().includes(q) ||
        (p.code && p.code.toLowerCase().includes(q)) ||
        (p.barcodeNumber && p.barcodeNumber.includes(q))
      );
    }
    return prods.slice(0, 40);
  }, [data.products, posCategoryFilter, posCatalogSearch]);

  // Autocomplete Customers
  const filteredCustomers = useMemo(() => {
    const list = [...data.customers].sort((a, b) => a.name.localeCompare(b.name));
    if (isCustomerForced) return list.slice(0, customerLazyLimit);
    if (!customerSearch) return list.slice(0, 8);
    return list.filter(c =>
      c.name.toLowerCase().includes(customerSearch.toLowerCase()) ||
      (c.phone && c.phone.includes(customerSearch))
    ).slice(0, customerLazyLimit);
  }, [data.customers, customerSearch, isCustomerForced, customerLazyLimit]);

  // Autocomplete Products in row
  const filteredProducts = useMemo(() => {
    const list = [...data.products].sort((a, b) => a.name.localeCompare(b.name));
    if (isProductForced) return list.slice(0, productLazyLimit);
    if (!productSearch) return list.slice(0, 8);
    return list.filter(p =>
      p.name.toLowerCase().includes(productSearch.toLowerCase()) ||
      (p.code && p.code.toLowerCase().includes(productSearch.toLowerCase()))
    ).slice(0, productLazyLimit);
  }, [data.products, productSearch, isProductForced, productLazyLimit]);

  // Filtered History
  const filteredHistory = useMemo(() => {
    let list = data.sales.filter(s => !s.isMistake);

    if (historyStatus === 'Paid') {
      list = list.filter(s => s.isPaid !== false && s.paymentMethod !== 'Pending');
    } else if (historyStatus === 'Pending') {
      list = list.filter(s => s.isPaid === false || s.paymentMethod === 'Pending');
    }

    if (historyDateRange.start) {
      list = list.filter(s => s.date >= historyDateRange.start);
    }
    if (historyDateRange.end) {
      list = list.filter(s => s.date <= historyDateRange.end);
    }

    if (historySearch.trim()) {
      const q = historySearch.toLowerCase();
      list = list.filter(s =>
        s.invoiceNumber.toLowerCase().includes(q) ||
        s.customerName.toLowerCase().includes(q) ||
        (s.customerContact && s.customerContact.includes(q))
      );
    }

    return list.sort((a, b) => {
      let comparison = 0;
      switch (historySortKey) {
        case 'date':
          comparison = a.date.localeCompare(b.date);
          break;
        case 'invoiceNumber':
          comparison = a.invoiceNumber.localeCompare(b.invoiceNumber);
          break;
        case 'customerName':
          comparison = a.customerName.localeCompare(b.customerName);
          break;
        case 'totalAmount':
          comparison = a.totalAmount - b.totalAmount;
          break;
      }
      return historySortDir === 'asc' ? comparison : -comparison;
    });
  }, [data.sales, historyStatus, historyDateRange, historySearch, historySortKey, historySortDir]);

  const toggleHistorySort = (key: 'date' | 'invoiceNumber' | 'customerName' | 'totalAmount') => {
    if (historySortKey === key) {
      setHistorySortDir(historySortDir === 'asc' ? 'desc' : 'asc');
    } else {
      setHistorySortKey(key);
      setHistorySortDir(key === 'date' || key === 'totalAmount' ? 'desc' : 'asc');
    }
  };

  const resetForm = () => {
    setFormData({
      customerId: '',
      customerName: '',
      customerContact: '',
      date: new Date().toISOString().split('T')[0],
      dueDate: '',
      paymentMethod: 'Cash',
      splitPayments: [
        { method: 'Cash', amount: 0, reference: '' },
        { method: 'UPI', amount: 0, reference: '' }
      ],
      tier: 'Retail',
      items: [{ productName: '', quantity: 1, unit: 'kg', rate: 0, gstPercent: 0 }]
    });
    setCustomerSearch('');
    setDiscountValue(0);
    setCashTendered('');
    setCustomerLazyLimit(50);
    setMobileTab('cart');
  };

  // Add Product to Cart from Quick Catalog (with audio feedback)
  const addProductToCart = (prod: Product) => {
    const rate = formData.tier === 'Wholesale' ? (prod.wholesaleRate || prod.defaultRate) : prod.defaultRate;
    const currentItems = [...formData.items];

    const existingIdx = currentItems.findIndex(
      i => i.productId === prod.id
    );

    if (existingIdx >= 0) {
      currentItems[existingIdx].quantity = (Number(currentItems[existingIdx].quantity) || 0) + 1;
    } else {
      const lastItem = currentItems[currentItems.length - 1];
      if (lastItem && !lastItem.productName && (lastItem.rate === 0 || !lastItem.rate)) {
        currentItems[currentItems.length - 1] = {
          productId: prod.id,
          productName: prod.name,
          quantity: 1,
          unit: prod.unit || 'kg',
          rate,
          gstPercent: prod.gstPercent || 0
        };
      } else {
        currentItems.push({
          productId: prod.id,
          productName: prod.name,
          quantity: 1,
          unit: prod.unit || 'kg',
          rate,
          gstPercent: prod.gstPercent || 0
        });
      }
    }

    setFormData(prev => ({ ...prev, items: currentItems }));
    playScanBeep();
  };

  // Touch Stepper for Quick Quantity (+ / -)
  const updateItemQuantity = (index: number, delta: number) => {
    const currentItems = [...formData.items];
    const currentQty = Number(currentItems[index].quantity) || 0;
    const newQty = Math.max(0.1, Math.round((currentQty + delta) * 100) / 100);
    currentItems[index].quantity = newQty;
    setFormData(prev => ({ ...prev, items: currentItems }));
  };

  const selectCustomer = (c: Customer) => {
    setFormData(prev => ({
      ...prev,
      customerId: c.id,
      customerName: c.name,
      customerContact: c.phone
    }));
    setCustomerSearch(c.name);
    setShowCustomerList(false);
    setIsCustomerForced(false);
  };

  const selectProductInRow = (p: Product, index: number) => {
    const newItems = [...formData.items];
    const rate = formData.tier === 'Wholesale' ? (p.wholesaleRate || p.defaultRate) : p.defaultRate;
    newItems[index] = {
      ...newItems[index],
      productId: p.id,
      productName: p.name,
      unit: p.unit || 'kg',
      rate,
      gstPercent: p.gstPercent || 0
    };
    setFormData(prev => ({ ...prev, items: newItems }));
    setActiveProductIdx(null);
    setIsProductForced(false);
    setProductSearch('');
  };

  const handleQuickAddCustomer = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCustomerForm.name.trim()) return;

    const newCust: Customer = {
      id: crypto.randomUUID(),
      name: newCustomerForm.name.trim(),
      phone: newCustomerForm.phone.trim(),
      address: newCustomerForm.address.trim() || undefined,
      gst: newCustomerForm.gst.trim() || undefined,
      createdAt: new Date().toISOString(),
      pendingBalance: 0
    };

    updateData(prev => ({
      ...prev,
      customers: [newCust, ...prev.customers]
    }));

    selectCustomer(newCust);
    setIsNewCustomerModal(false);
    setNewCustomerForm({ name: '', phone: '', address: '', gst: '' });
  };

  // Direct update of product name in row
  const handleProductNameChange = (val: string, index: number) => {
    setProductSearch(val);
    setActiveProductIdx(index);
    setIsProductForced(false);

    const it = [...formData.items];
    const matchingProd = data.products.find(p => p.name.trim().toLowerCase() === val.trim().toLowerCase());
    if (matchingProd) {
      const rate = formData.tier === 'Wholesale' ? (matchingProd.wholesaleRate || matchingProd.defaultRate) : matchingProd.defaultRate;
      it[index] = {
        ...it[index],
        productId: matchingProd.id,
        productName: matchingProd.name,
        unit: matchingProd.unit || it[index].unit || 'kg',
        rate: it[index].rate && it[index].rate > 0 ? it[index].rate : rate,
        gstPercent: matchingProd.gstPercent || 0
      };
    } else {
      it[index] = {
        ...it[index],
        productName: val
      };
    }
    setFormData(prev => ({ ...prev, items: it }));
  };

  // CHECK & GENERATE BILL LOGIC
  const checkoutBusy = useRef(false);
  const pendingCheckout = useRef({ sig: '', id: '' });
  const handleSubmit = async (e?: React.FormEvent) => {
    if(checkoutBusy.current) return;
    if (e) e.preventDefault();

    // If a product search text is currently typed in active row, ensure it's flushed to formData
    let currentItems = [...formData.items];
    if (activeProductIdx !== null && activeProductIdx < currentItems.length && productSearch.trim()) {
      if (!currentItems[activeProductIdx].productName || currentItems[activeProductIdx].productName !== productSearch.trim()) {
        currentItems[activeProductIdx] = {
          ...currentItems[activeProductIdx],
          productName: productSearch.trim()
        };
      }
    }

    // 1. Validate at least one valid item
    const validItems = currentItems.filter(i => i.productName && i.productName.trim() !== '');
    if (validItems.length === 0) {
      playErrorBeep();
      alert('Please add at least one item to generate the bill.');
      setMobileTab('cart');
      return;
    }

    // 2. Validate all quantities and rates are positive
    for (const it of validItems) {
      if ((Number(it.quantity) || 0) <= 0) {
        playErrorBeep();
        alert(`Please enter a valid positive quantity for "${it.productName}".`);
        return;
      }
      if ((Number(it.rate) || 0) < 0) {
        playErrorBeep();
        alert(`Rate cannot be negative for "${it.productName}".`);
        return;
      }
    }

    let totalSubTotal = 0;
    let totalTaxAmount = 0;

    const finalItems: SaleItem[] = validItems.map(item => {
      const baseTotal = calculateItemTotal(Number(item.quantity), Number(item.rate), item.unit || 'kg');
      const gstPercent = Number(item.gstPercent) || 0;
      const taxAmount = (baseTotal * gstPercent) / 100;

      totalSubTotal += baseTotal;
      totalTaxAmount += taxAmount;

      return {
        id: crypto.randomUUID(),
        productId: (item as any).productId,
        productName: item.productName?.trim() || 'Item',
        quantity: Number(item.quantity) || 0,
        unit: item.unit || 'kg',
        rate: Number(item.rate) || 0,
        total: baseTotal + taxAmount,
        gstPercent,
        taxAmount
      };
    });

    const calculatedDiscount = discountType === 'percent'
      ? (totalSubTotal * Math.min(100, Math.max(0, discountValue))) / 100
      : Math.min(totalSubTotal, Math.max(0, discountValue));

    const calc = billTotals(finalItems.map(i => ({ base: Math.round(calculateItemTotal(i.quantity, i.rate, i.unit) * 100), gst: i.gstPercent || 0 })), Math.round(calculatedDiscount * 100));
    finalItems.forEach((i, n) => { i.total = calc.lines[n].total / 100; i.taxAmount = calc.lines[n].tax / 100; });
    totalTaxAmount = calc.tax / 100;
    const billGrandTotal = calc.total / 100;

    let finalPaymentMethod: PaymentMethod = formData.paymentMethod;
    let finalSplitPayments: PaymentSplitEntry[] | undefined = undefined;
    let pendingDueAmount = 0;
    let amountPaidUpfront = billGrandTotal;
    let isBillFullyPaid = true;

    if (formData.paymentMethod === 'Split') {
      const validSplits = (formData.splitPayments || [])
        .map(sp => ({
          ...sp,
          amount: Number(sp.amount) || 0,
          reference: sp.reference?.trim() || undefined
        }))
        .filter(sp => sp.amount > 0);

      const splitSum = validSplits.reduce((sum, sp) => sum + sp.amount, 0);

      if (validSplits.length === 0) {
        finalPaymentMethod = 'Cash';
        amountPaidUpfront = billGrandTotal;
        pendingDueAmount = 0;
        isBillFullyPaid = true;
      } else {
        if (splitSum < billGrandTotal) {
          const remainder = Math.round((billGrandTotal - splitSum) * 100) / 100;
          if (formData.customerId) {
            validSplits.push({
              method: 'Pending',
              amount: remainder,
              reference: 'Unallocated Due'
            });
          } else {
            validSplits[0].amount += remainder;
          }
        }

        finalSplitPayments = validSplits;
        const pendingPortion = validSplits
          .filter(sp => sp.method === 'Pending')
          .reduce((sum, sp) => sum + sp.amount, 0);

        pendingDueAmount = pendingPortion;
        amountPaidUpfront = validSplits
          .filter(sp => sp.method !== 'Pending')
          .reduce((sum, sp) => sum + sp.amount, 0);

        isBillFullyPaid = pendingPortion <= 0;
      }
    } else if (formData.paymentMethod === 'Pending') {
      finalPaymentMethod = 'Pending';
      pendingDueAmount = billGrandTotal;
      amountPaidUpfront = 0;
      isBillFullyPaid = false;
    } else {
      finalPaymentMethod = formData.paymentMethod;
      pendingDueAmount = 0;
      amountPaidUpfront = billGrandTotal;
      isBillFullyPaid = true;
    }

    // Generate unique sequential invoice number
    const maxExistingInvNum = (data.sales || []).reduce((max, s) => {
      const match = s.invoiceNumber?.match(/INV-(\d+)/i);
      if (match) {
        const num = parseInt(match[1], 10);
        return Math.max(max, isNaN(num) ? 0 : num);
      }
      return max;
    }, 0);
    const nextInvNumber = Math.max(maxExistingInvNum + 1, (data.sales?.length || 0) + 1);
    const formattedInvoiceNumber = `INV-${String(nextInvNumber).padStart(5, '0')}`;

    const newSale: Sale = {
      id: crypto.randomUUID(),
      invoiceNumber: formattedInvoiceNumber,
      date: formData.date || new Date().toISOString().split('T')[0],
      dueDate: !isBillFullyPaid ? formData.dueDate : undefined,
      customerId: formData.customerId || undefined,
      customerName: (formData.customerName || customerSearch || 'Walk-in Customer').trim(),
      customerContact: formData.customerContact?.trim() || undefined,
      items: finalItems,
      subTotal: totalSubTotal,
      taxAmount: totalTaxAmount,
      discountAmount: calculatedDiscount > 0 ? calculatedDiscount : undefined,
      totalAmount: billGrandTotal,
      category: 'General',
      isMistake: false,
      createdBy: data.currentUser?.id || 'System',
      paymentMethod: finalPaymentMethod,
      splitPayments: finalSplitPayments,
      amountPaid: amountPaidUpfront,
      isPaid: isBillFullyPaid
    };

    checkoutBusy.current = true;
    try {
      // A retry of the same bill keeps its ID, so the server cannot bill it twice.
      const sig = JSON.stringify([validItems.map(i => [i.productName, i.quantity, i.unit, i.rate]), newSale.customerId, newSale.totalAmount, finalSplitPayments, finalPaymentMethod]);
      if (pendingCheckout.current.sig !== sig) pendingCheckout.current = { sig, id: newSale.id };
      const result = await checkoutOnServer({ ...newSale, id: pendingCheckout.current.id });
      pendingCheckout.current = { sig: '', id: '' };
      updateData(prev => { const next:any={...prev}; for(const key of ['sales','products','customers']) {const rows=result[key];next[key]=[...rows,...(prev as any)[key].filter((r:any)=>!rows.some((x:any)=>x.id===r.id))];} next._serverCheckout=true;return next; });
      playBillSuccessChime();
      setLastSavedSale(result.sales[0]);
      if(result.sales.length>1) alert('Created '+result.sales.length+' brand invoices. Open Invoices to view or print each.');
    } catch(err:any){alert(err.message);return;} finally {checkoutBusy.current=false;}
    resetForm();
  };

  const handleCentralQueuePrint = async () => {
    if (!lastSavedSale) return;
    setBtStatus('Queueing invoice on the central LAN print queue...');
    try {
      const job = await queueSaleForCentralPrint(lastSavedSale, template, (lastSavedSale?.businessSnapshot || data.business));
      setBtStatus(`Queued ${lastSavedSale.invoiceNumber} for central printing (${job?.status || 'pending'}).`);
    } catch (e: any) {
      setBtStatus(e.message || 'Could not queue invoice for printing.');
    }
    setTimeout(() => setBtStatus(null), 5000);
  };

  const handleDirectSpoolerPrint = async () => {
    if (!lastSavedSale) return;
    const driver = localStorage.getItem('am_default_printer_driver') || 'system';
    if (driver === 'bluetooth') {
      setBtStatus('Connecting to Bluetooth Thermal Printer...');
      const res = await printViaBluetoothThermal(lastSavedSale, template, (lastSavedSale?.businessSnapshot || data.business));
      setBtStatus(res.message);
      setTimeout(() => setBtStatus(null), 5000);
    } else if (driver === 'network') {
      const ip = localStorage.getItem('am_wifi_printer_ip') || '192.168.1.200';
      const port = localStorage.getItem('am_wifi_printer_port') || '9100';
      // Format as ESC/POS raw bytes instead of text for flawless thermal layout
      const rawBytes = formatSaleAsEscPosBytes(lastSavedSale, template, (lastSavedSale?.businessSnapshot || data.business));
      // Convert to base64 for JSON transmission
      const base64Data = btoa(String.fromCharCode.apply(null, Array.from(rawBytes)));
      
      setBtStatus(`Delegating print job to Central LAN Server for ${ip}:${port}...`);
      try {
        const serverIp = localStorage.getItem('am_server_ip') || window.location.origin;
        const res = await fetch(`${serverIp}/api/print`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ip, port: parseInt(port), data: base64Data })
        });
        if (res && res.ok) {
          setBtStatus('Sent to Network WiFi Printer!');
        } else {
          setBtStatus('WiFi Printer unreachable, falling back to System Print...');
          printElement('print-engine', `Invoice ${lastSavedSale.invoiceNumber}`);
        }
      } catch (e: any) {
        printElement('print-engine', `Invoice ${lastSavedSale.invoiceNumber}`);
      }
      setTimeout(() => setBtStatus(null), 5000);
    } else {
      printElement('print-engine', `Invoice ${lastSavedSale.invoiceNumber}`);
    }
  };

  // Android Native Web Share or WhatsApp Share with PDF Attachment
  const handleAndroidShare = async (sale: Sale) => {
    setBtStatus('Generating PDF invoice for WhatsApp...');
    const res = await shareOrSaveInvoice(sale, template, (sale.businessSnapshot || data.business), 'whatsapp');
    if (res?.message) {
      setBtStatus(res.message);
      setTimeout(() => setBtStatus(null), 5000);
    }
  };

  const handleLazyScroll = (e: React.UIEvent<HTMLDivElement>, type: 'customer' | 'product') => {
    const { scrollTop, scrollHeight, clientHeight } = e.currentTarget;
    if (scrollHeight - scrollTop <= clientHeight + 50) {
      if (type === 'customer') setCustomerLazyLimit(prev => prev + 50);
      else setProductLazyLimit(prev => prev + 50);
    }
  };

  const isThermal = printSize === 'Thermal80' || printSize === 'Thermal58';
  const paperWidth = printSize === 'Thermal58' ? '58mm' : printSize === 'Thermal80' ? '80mm' : '210mm';
  const template = data.templateSettings;
  const scalingFactor = printSize === 'Thermal58' ? 0.75 : printSize === 'Thermal80' ? 0.9 : 1.0;
  const baseFontSize = template?.applyToPrinting ? template.fontSize : 12;
  const effectiveFontSize = (baseFontSize || 12) * scalingFactor;
  const currentTime = new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit' });

  return (
    <div className="space-y-4 pb-20 lg:pb-0">
      {/* Dynamic Page CSS for Hardware Printing */}
      <style dangerouslySetInnerHTML={{ __html: `
        @media print {
          @page { 
            size: ${paperWidth} auto; 
            margin: 0 !important; 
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

      {/* Top Header & Fast Navigation Toolbar */}
      <div className="no-print bg-white rounded-2xl border border-slate-200/80 shadow-xs p-3 sm:p-4 flex flex-col md:flex-row items-start md:items-center justify-between gap-3">
        <div className="flex items-center space-x-3">
          <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-indigo-600 text-white flex items-center justify-center font-black text-lg shadow-sm shrink-0">
            ⚡
          </div>
          <div>
            <h2 className="text-base sm:text-lg font-black text-slate-900 tracking-tight flex items-center gap-2">
              <span>POS Billing</span>
              <span className="px-2 py-0.5 rounded-full text-[9px] sm:text-[10px] font-black bg-emerald-100 text-emerald-800 border border-emerald-200 uppercase">
                Active Ready
              </span>
            </h2>
            <p className="text-[11px] sm:text-xs text-slate-500 font-medium">Fast touch billing, barcode scanner, multi-tender split & thermal invoice</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 w-full md:w-auto">
          {/* Quick Switch View Buttons */}
          <div className="flex bg-slate-100 p-1 rounded-xl border border-slate-200/80 w-full sm:w-auto justify-center">
            <button
              onClick={() => setBillingMode('pos')}
              className={`flex-1 sm:flex-none px-3.5 py-1.5 rounded-lg text-xs font-black uppercase tracking-wider transition-all flex items-center justify-center gap-1.5 ${
                billingMode === 'pos'
                  ? 'bg-white text-indigo-700 shadow-xs'
                  : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              <span>🛒 POS Terminal</span>
            </button>
            <button
              onClick={() => setBillingMode('history')}
              className={`flex-1 sm:flex-none px-3.5 py-1.5 rounded-lg text-xs font-black uppercase tracking-wider transition-all flex items-center justify-center gap-1.5 ${
                billingMode === 'history'
                  ? 'bg-white text-indigo-700 shadow-xs'
                  : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              <span>📋 Sales Log</span>
              <span className="px-1.5 py-0.2 rounded-full bg-slate-200 text-slate-700 text-[10px] font-bold">
                {data.sales.filter(s => !s.isMistake).length}
              </span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => setShowScanner(true)}
            className="flex-1 sm:flex-none px-3.5 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-black uppercase tracking-wider shadow-sm transition-all active:scale-95 flex items-center justify-center gap-1.5"
            title="Scan Barcode (F2)"
          >
            <span>📷 Scan</span>
            <kbd className="hidden sm:inline-block px-1.5 py-0.5 bg-slate-800 border border-slate-700 rounded text-[9px] text-slate-300">F2</kbd>
          </button>

          <button
            type="button"
            onClick={onNavigateToInvoices}
            className="hidden sm:flex px-3.5 py-2 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200/80 rounded-xl text-xs font-black uppercase tracking-wider transition-all"
          >
            Ledger →
          </button>
        </div>
      </div>

      {/* Productive Daily Sales Snapshot Bar */}
      <div className="no-print grid grid-cols-2 sm:grid-cols-4 gap-2.5">
        <div className="bg-white p-3 rounded-2xl border border-slate-200/80 shadow-2xs flex items-center justify-between">
          <div>
            <p className="text-[9px] font-black uppercase text-slate-400 tracking-wider">Today's Bills</p>
            <p className="text-lg sm:text-xl font-black text-slate-900 mt-0.5">{todayStats.count}</p>
          </div>
          <div className="w-8 h-8 rounded-xl bg-indigo-50 text-indigo-600 font-black text-sm flex items-center justify-center">
            🧾
          </div>
        </div>

        <div className="bg-white p-3 rounded-2xl border border-slate-200/80 shadow-2xs flex items-center justify-between">
          <div>
            <p className="text-[9px] font-black uppercase text-slate-400 tracking-wider">Today's Revenue</p>
            <p className="text-lg sm:text-xl font-black text-emerald-600 mt-0.5">₹{todayStats.revenue.toLocaleString()}</p>
          </div>
          <div className="w-8 h-8 rounded-xl bg-emerald-50 text-emerald-600 font-black text-sm flex items-center justify-center">
            ₹
          </div>
        </div>

        <div className="bg-white p-3 rounded-2xl border border-slate-200/80 shadow-2xs flex items-center justify-between">
          <div>
            <p className="text-[9px] font-black uppercase text-slate-400 tracking-wider">Cash / UPI</p>
            <p className="text-xs sm:text-sm font-black text-slate-800 mt-0.5">
              💵 {todayStats.cashCount} <span className="text-slate-300 font-normal">|</span> 📱 {todayStats.upiCount}
            </p>
          </div>
          <div className="w-8 h-8 rounded-xl bg-blue-50 text-blue-600 font-black text-sm flex items-center justify-center">
            💳
          </div>
        </div>

        <div className="bg-white p-3 rounded-2xl border border-slate-200/80 shadow-2xs flex items-center justify-between">
          <div>
            <p className="text-[9px] font-black uppercase text-rose-500 tracking-wider">Pending Due</p>
            <p className="text-lg sm:text-xl font-black text-rose-600 mt-0.5">₹{todayStats.pendingDue.toLocaleString()}</p>
          </div>
          <div className="w-8 h-8 rounded-xl bg-rose-50 text-rose-600 font-black text-sm flex items-center justify-center">
            ⏳
          </div>
        </div>
      </div>

      {/* POS BILLING TERMINAL VIEW */}
      {billingMode === 'pos' && (
        <div>
          {/* ANDROID MOBILE TAB SWITCHER (Visible on Mobile / Small Screens) */}
          <div className="lg:hidden no-print mb-3 bg-white p-1.5 rounded-2xl border border-slate-200 shadow-2xs grid grid-cols-3 gap-1">
            <button
              type="button"
              onClick={() => setMobileTab('cart')}
              className={`py-2 px-1 rounded-xl text-xs font-black uppercase tracking-wider flex items-center justify-center gap-1 transition-all ${
                mobileTab === 'cart'
                  ? 'bg-indigo-600 text-white shadow-xs'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <span>🛒 Cart</span>
              {validCartItemsCount > 0 && (
                <span className={`text-[10px] px-1.5 py-0.2 rounded-full font-black ${
                  mobileTab === 'cart' ? 'bg-white text-indigo-700' : 'bg-indigo-100 text-indigo-700'
                }`}>
                  {validCartItemsCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setMobileTab('catalog')}
              className={`py-2 px-1 rounded-xl text-xs font-black uppercase tracking-wider flex items-center justify-center gap-1 transition-all ${
                mobileTab === 'catalog'
                  ? 'bg-indigo-600 text-white shadow-xs'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <span>⚡ Catalog</span>
            </button>

            <button
              type="button"
              onClick={() => setMobileTab('payment')}
              className={`py-2 px-1 rounded-xl text-xs font-black uppercase tracking-wider flex items-center justify-center gap-1 transition-all ${
                mobileTab === 'payment'
                  ? 'bg-indigo-600 text-white shadow-xs'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <span>💳 Pay</span>
              {currentTotal > 0 && (
                <span className={`text-[9px] px-1.5 py-0.2 rounded-full font-black ${
                  mobileTab === 'payment' ? 'bg-emerald-400 text-slate-950' : 'bg-emerald-100 text-emerald-800'
                }`}>
                  ₹{currentTotal.toLocaleString()}
                </span>
              )}
            </button>
          </div>

          {/* MAIN DUAL-PANE POS GRID (Responsive: Tabbed on Mobile, Split 7/5 on Desktop) */}
          <div className="no-print grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
            
            {/* LEFT PANE: Customer Info & Cart Line Items */}
            <div className={`space-y-4 ${mobileTab === 'cart' ? 'block' : 'hidden lg:block'} lg:col-span-7`}>
              <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm overflow-hidden">
                {/* Customer Details Row */}
                <div className="p-3.5 sm:p-4 bg-slate-50/80 border-b border-slate-200/80 grid grid-cols-1 sm:grid-cols-12 gap-3">
                  {/* Customer Search & Picker */}
                  <div className="sm:col-span-6 relative">
                    <div className="flex justify-between items-center mb-1">
                      <label className="text-[10px] font-black text-slate-500 uppercase tracking-wider">Customer / Party</label>
                      <button
                        type="button"
                        onClick={() => setIsNewCustomerModal(true)}
                        className="text-[10px] font-black text-indigo-600 hover:text-indigo-800 uppercase"
                      >
                        + New Party
                      </button>
                    </div>
                    <div className="flex border border-slate-200 rounded-xl overflow-hidden bg-white focus-within:ring-2 focus-within:ring-indigo-500">
                      <input
                        ref={customerInputRef}
                        type="text"
                        className="flex-1 px-3 py-2 outline-none font-bold uppercase text-xs text-slate-800"
                        placeholder="Walk-in Customer (or search)..."
                        value={customerSearch}
                        onChange={e => {
                          setCustomerSearch(e.target.value);
                          setShowCustomerList(true);
                          setIsCustomerForced(false);
                        }}
                        onFocus={() => setShowCustomerList(true)}
                      />
                      <button
                        type="button"
                        onClick={() => {
                          setShowCustomerList(!showCustomerList);
                          setIsCustomerForced(!isCustomerForced);
                        }}
                        className="px-2.5 border-l border-slate-200 bg-slate-50 text-slate-400 hover:text-slate-700"
                      >
                        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M19 9l-7 7-7-7" />
                        </svg>
                      </button>
                    </div>

                    {showCustomerList && (
                      <div
                        className="absolute z-[100] left-0 right-0 mt-1 bg-white border border-slate-200 rounded-xl shadow-2xl overflow-hidden max-h-56 overflow-y-auto"
                        onScroll={e => handleLazyScroll(e, 'customer')}
                      >
                        <div className="p-2 border-b border-slate-100 flex justify-between items-center bg-slate-50">
                          <span className="text-[9px] font-black uppercase text-slate-400 tracking-wider">Select customer</span>
                          <button
                            type="button"
                            onClick={() => {
                              setFormData(prev => ({ ...prev, customerId: '', customerName: customerSearch, customerContact: '' }));
                              setShowCustomerList(false);
                            }}
                            className="text-[9px] font-bold text-indigo-600 uppercase"
                          >
                            Use "{customerSearch || 'Walk-in'}"
                          </button>
                        </div>
                        {filteredCustomers.map(c => (
                          <button
                            key={c.id}
                            type="button"
                            onClick={() => selectCustomer(c)}
                            className="w-full text-left px-3 py-2 hover:bg-indigo-50 border-b border-slate-50 flex justify-between items-center transition-colors"
                          >
                            <div>
                              <p className="font-black text-slate-800 text-xs uppercase">{c.name}</p>
                              <p className="text-[10px] text-slate-400 font-semibold">{c.phone || 'No phone'}</p>
                            </div>
                            {c.pendingBalance > 0 && (
                              <span className="text-[10px] font-black text-rose-600 bg-rose-50 px-2 py-0.5 rounded-full border border-rose-100">
                                Due: ₹{c.pendingBalance.toLocaleString()}
                              </span>
                            )}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Contact Phone (Android Numeric Keypad) */}
                  <div className="sm:col-span-3">
                    <label className="block text-[10px] font-black text-slate-500 uppercase tracking-wider mb-1">Contact No.</label>
                    <input
                      type="tel"
                      inputMode="tel"
                      className="w-full px-3 py-2 border border-slate-200 rounded-xl outline-none font-bold text-xs bg-white text-slate-800 focus:ring-2 focus:ring-indigo-500"
                      placeholder="Phone for WhatsApp..."
                      value={formData.customerContact}
                      onChange={e => setFormData({ ...formData, customerContact: e.target.value })}
                    />
                  </div>

                  {/* Billing Date */}
                  <div className="sm:col-span-3">
                    <label className="block text-[10px] font-black text-slate-500 uppercase tracking-wider mb-1">Bill Date</label>
                    <input
                      type="date"
                      required
                      className="w-full px-2.5 py-2 border border-slate-200 rounded-xl outline-none font-bold text-xs bg-white text-slate-800 focus:ring-2 focus:ring-indigo-500"
                      value={formData.date}
                      onChange={e => setFormData({ ...formData, date: e.target.value })}
                    />
                  </div>
                </div>

                {/* Price Tier & Quick Cart Toolbar */}
                <div className="px-3.5 py-2.5 bg-slate-100/80 border-b border-slate-200/80 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="text-[10px] font-black uppercase text-slate-500 tracking-wider">Tier:</span>
                    <div className="flex bg-white p-0.5 rounded-lg border border-slate-200">
                      {(['Retail', 'Wholesale'] as PriceTier[]).map(t => (
                        <button
                          key={t}
                          type="button"
                          onClick={() => setFormData({ ...formData, tier: t })}
                          className={`px-3 py-1 rounded-md text-[10px] font-black uppercase transition-all ${
                            formData.tier === t
                              ? 'bg-indigo-600 text-white shadow-2xs'
                              : 'text-slate-500 hover:text-slate-800'
                          }`}
                        >
                          {t}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setFormData(prev => ({
                          ...prev,
                          items: [...prev.items, { productName: '', quantity: 1, unit: 'kg', rate: 0, gstPercent: 0 }]
                        }));
                      }}
                      className="px-3.5 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-xs font-black uppercase tracking-wider flex items-center gap-1.5 shadow-sm active:scale-95 transition-all"
                    >
                      <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                        <path strokeLinecap="round" strokeLinejoin="round" d="M12 4v16m8-8H4" />
                      </svg>
                      <span>+ Add to Cart</span>
                    </button>
                    <button
                      type="button"
                      onClick={resetForm}
                      className="px-2.5 py-1.5 bg-white hover:bg-rose-50 border border-slate-200 text-rose-600 rounded-lg text-xs font-black uppercase tracking-wider shadow-2xs transition-colors"
                    >
                      Clear Cart
                    </button>
                  </div>
                </div>

                {/* Items List (Mobile-Optimized Cards & Desktop Table) */}
                <div className="p-3 sm:p-4 space-y-3 max-h-[420px] overflow-y-auto">
                  {/* Desktop Table Header */}
                  <div className="hidden sm:grid grid-cols-12 gap-2 px-3 mb-1 text-[9px] font-black text-slate-400 uppercase tracking-wider">
                    <div className="col-span-5">Product Description</div>
                    <div className="col-span-2">Unit</div>
                    <div className="col-span-2 text-center">Quantity</div>
                    <div className="col-span-2 text-right">Rate (₹)</div>
                    <div className="col-span-1 text-right">Total</div>
                  </div>

                  {formData.items.map((item, index) => {
                    const itemTotal = calculateItemTotal(Number(item.quantity), Number(item.rate), item.unit || 'kg');
                    return (
                      <div
                        key={index}
                        className="bg-slate-50 hover:bg-indigo-50/30 p-3 sm:p-2 rounded-xl border border-slate-200/80 transition-colors relative group"
                      >
                        {/* ANDROID MOBILE CARD VIEW (Under sm breakpoint) */}
                        <div className="block sm:hidden space-y-2.5">
                          {/* Row 1: Product Search & Delete */}
                          <div className="flex items-center gap-2">
                            <div className="flex-1 relative">
                              <input
                                type="text"
                                placeholder="Tap to select product..."
                                required
                                className="w-full px-3 py-2 border border-slate-200 rounded-lg font-bold text-xs uppercase text-slate-800 bg-white"
                                value={activeProductIdx === index ? productSearch : (item.productName || '')}
                                onChange={e => handleProductNameChange(e.target.value, index)}
                                onFocus={() => {
                                  setProductSearch(item.productName || '');
                                  setActiveProductIdx(index);
                                }}
                              />

                              {activeProductIdx === index && (
                                <div
                                  className="absolute z-[110] left-0 right-0 mt-1 bg-white border border-slate-200 rounded-xl shadow-2xl max-h-48 overflow-y-auto"
                                  onScroll={e => handleLazyScroll(e, 'product')}
                                >
                                  {filteredProducts.map(p => (
                                    <button
                                      key={p.id}
                                      type="button"
                                      onClick={() => selectProductInRow(p, index)}
                                      className="w-full text-left px-3 py-2.5 hover:bg-indigo-50 border-b border-slate-50 flex justify-between items-center"
                                    >
                                      <div>
                                        <p className="font-black text-slate-800 uppercase text-xs">{p.name}</p>
                                        {p.code && <p className="text-[10px] text-slate-400 font-semibold">SKU: {p.code}</p>}
                                      </div>
                                      <span className="text-xs font-black text-indigo-600">
                                        ₹{formData.tier === 'Wholesale' ? (p.wholesaleRate || p.defaultRate) : p.defaultRate}
                                      </span>
                                    </button>
                                  ))}
                                </div>
                              )}
                            </div>

                            {formData.items.length > 1 && (
                              <button
                                type="button"
                                onClick={() => setFormData({ ...formData, items: formData.items.filter((_, i) => i !== index) })}
                                className="w-9 h-9 flex items-center justify-center text-rose-500 hover:bg-rose-50 rounded-lg border border-rose-100 shrink-0 font-bold"
                                title="Remove item"
                              >
                                ✕
                              </button>
                            )}
                          </div>

                          {/* Row 2: Touch Stepper [-] Qty [+], Unit, Rate, Total */}
                          <div className="grid grid-cols-12 gap-2 items-center">
                            {/* Quantity Stepper (6 cols) */}
                            <div className="col-span-6 flex items-center border border-slate-200 rounded-lg bg-white overflow-hidden">
                              <button
                                type="button"
                                onClick={() => updateItemQuantity(index, -1)}
                                className="w-8 h-9 bg-slate-100 text-slate-700 font-black text-sm flex items-center justify-center active:bg-slate-200 shrink-0"
                              >
                                -
                              </button>
                              <input
                                type="number"
                                inputMode="decimal"
                                step="any"
                                min="0.001"
                                required
                                className="flex-1 w-full text-center font-black text-xs text-slate-900 outline-none"
                                value={item.quantity || ''}
                                onChange={e => {
                                  const it = [...formData.items];
                                  it[index].quantity = Number(e.target.value);
                                  setFormData({ ...formData, items: it });
                                }}
                              />
                              <button
                                type="button"
                                onClick={() => updateItemQuantity(index, 1)}
                                className="w-8 h-9 bg-slate-100 text-slate-700 font-black text-sm flex items-center justify-center active:bg-slate-200 shrink-0"
                              >
                                +
                              </button>
                            </div>

                            {/* Unit (3 cols) */}
                            <div className="col-span-3">
                              <select
                                className="w-full h-9 px-1 border border-slate-200 rounded-lg font-bold bg-white text-xs uppercase outline-none"
                                value={item.unit}
                                onChange={e => {
                                  const it = [...formData.items];
                                  it[index].unit = e.target.value;
                                  setFormData({ ...formData, items: it });
                                }}
                              >
                                {UNITS.map(u => (
                                  <option key={u} value={u}>{u}</option>
                                ))}
                              </select>
                            </div>

                            {/* Rate (3 cols) */}
                            <div className="col-span-3">
                              <input
                                type="number"
                                inputMode="decimal"
                                step="any"
                                min="0"
                                required
                                placeholder="Rate"
                                className="w-full h-9 px-2 border border-slate-200 rounded-lg font-bold bg-white text-xs outline-none text-right"
                                value={item.rate || ''}
                                onChange={e => {
                                  const it = [...formData.items];
                                  it[index].rate = Number(e.target.value);
                                  setFormData({ ...formData, items: it });
                                }}
                              />
                            </div>
                          </div>

                          {/* Row 3: Subtotal for line item */}
                          <div className="flex justify-between items-center pt-1 border-t border-slate-200/50">
                            <span className="text-[10px] font-black uppercase text-slate-400">Line Subtotal:</span>
                            <span className="font-black text-indigo-700 text-xs">₹{itemTotal.toLocaleString()}</span>
                          </div>
                        </div>

                        {/* DESKTOP ROW VIEW (sm and above) */}
                        <div className="hidden sm:grid grid-cols-12 gap-2 items-center">
                          {/* Product Name Input with Search Dropdown */}
                          <div className="col-span-5 relative">
                            <div className="flex border border-slate-200 rounded-lg overflow-hidden bg-white focus-within:ring-2 focus-within:ring-indigo-400">
                              <input
                                type="text"
                                placeholder="Search product..."
                                required
                                className="flex-1 px-2.5 py-1.5 outline-none font-bold text-xs uppercase text-slate-800"
                                value={activeProductIdx === index ? productSearch : (item.productName || '')}
                                onChange={e => handleProductNameChange(e.target.value, index)}
                                onFocus={() => {
                                  setProductSearch(item.productName || '');
                                  setActiveProductIdx(index);
                                }}
                              />
                              <button
                                type="button"
                                onClick={() => {
                                  setActiveProductIdx(activeProductIdx === index ? null : index);
                                  setIsProductForced(true);
                                }}
                                className="px-1.5 text-slate-400 hover:text-slate-700 bg-slate-50 border-l border-slate-200"
                              >
                                <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M19 9l-7 7-7-7" />
                                </svg>
                              </button>
                            </div>

                            {activeProductIdx === index && (
                              <div
                                className="absolute z-[110] left-0 right-0 mt-1 bg-white border border-slate-200 rounded-xl shadow-2xl max-h-48 overflow-y-auto"
                                onScroll={e => handleLazyScroll(e, 'product')}
                              >
                                {filteredProducts.map(p => (
                                  <button
                                    key={p.id}
                                    type="button"
                                    onClick={() => selectProductInRow(p, index)}
                                    className="w-full text-left px-3 py-2 hover:bg-indigo-50 border-b border-slate-50 flex justify-between items-center"
                                  >
                                    <div>
                                      <p className="font-black text-slate-800 uppercase text-[11px]">{p.name}</p>
                                      {p.code && <p className="text-[9px] text-slate-400 font-semibold">SKU: {p.code}</p>}
                                    </div>
                                    <span className="text-[10px] font-black text-indigo-600">
                                      ₹{formData.tier === 'Wholesale' ? (p.wholesaleRate || p.defaultRate) : p.defaultRate}
                                    </span>
                                  </button>
                                ))}
                              </div>
                            )}
                          </div>

                          {/* Unit Selector */}
                          <div className="col-span-2">
                            <select
                              className="w-full px-2 py-1.5 border border-slate-200 rounded-lg font-bold bg-white text-xs uppercase outline-none focus:ring-1 focus:ring-indigo-500"
                              value={item.unit}
                              onChange={e => {
                                const it = [...formData.items];
                                it[index].unit = e.target.value;
                                setFormData({ ...formData, items: it });
                              }}
                            >
                              {UNITS.map(u => (
                                <option key={u} value={u}>{u}</option>
                              ))}
                            </select>
                          </div>

                          {/* Quantity with Touch Stepper */}
                          <div className="col-span-2 flex items-center border border-slate-200 rounded-lg bg-white overflow-hidden">
                            <input
                              type="number"
                              inputMode="decimal"
                              step="any"
                              min="0.001"
                              required
                              className="w-full px-1.5 py-1.5 font-bold text-xs outline-none text-center"
                              value={item.quantity || ''}
                              onChange={e => {
                                const it = [...formData.items];
                                it[index].quantity = Number(e.target.value);
                                setFormData({ ...formData, items: it });
                              }}
                            />
                          </div>

                          {/* Rate */}
                          <div className="col-span-2">
                            <input
                              type="number"
                              inputMode="decimal"
                              step="any"
                              min="0"
                              required
                              className="w-full px-2 py-1.5 border border-slate-200 rounded-lg font-bold bg-white text-xs outline-none focus:ring-1 focus:ring-indigo-500 text-right"
                              value={item.rate || ''}
                              onChange={e => {
                                const it = [...formData.items];
                                it[index].rate = Number(e.target.value);
                                setFormData({ ...formData, items: it });
                              }}
                            />
                          </div>

                          {/* Total & Remove */}
                          <div className="col-span-1 flex items-center justify-end gap-1">
                            <span className="font-black text-indigo-700 text-xs">
                              ₹{itemTotal.toLocaleString()}
                            </span>
                            {formData.items.length > 1 && (
                              <button
                                type="button"
                                onClick={() => setFormData({ ...formData, items: formData.items.filter((_, i) => i !== index) })}
                                className="p-1 text-slate-400 hover:text-rose-600 rounded"
                                title="Remove item"
                              >
                                ✕
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Bottom Summary & Generate Action (Desktop & Mobile view) */}
                <div className="p-3.5 sm:p-4 bg-slate-900 text-white rounded-b-2xl flex flex-col sm:flex-row justify-between items-center gap-3">
                  <div className="flex items-center space-x-4 sm:space-x-6 w-full sm:w-auto justify-between sm:justify-start">
                    <div>
                      <p className="text-[9px] uppercase font-black text-slate-400 tracking-widest">Bill Total</p>
                      <p className="text-2xl sm:text-3xl font-black tracking-tight text-emerald-400">₹{currentTotal.toLocaleString()}</p>
                    </div>
                    <div className="h-8 w-px bg-slate-800"></div>
                    <div>
                      <p className="text-[9px] uppercase font-black text-slate-400 tracking-widest">Items</p>
                      <p className="text-base sm:text-lg font-black text-slate-200">{validCartItemsCount}</p>
                    </div>
                    {itemCalculations.calculatedDiscount > 0 && (
                      <>
                        <div className="h-8 w-px bg-slate-800"></div>
                        <div>
                          <p className="text-[9px] uppercase font-black text-emerald-400 tracking-widest">Discount</p>
                          <p className="text-xs sm:text-sm font-black text-emerald-400">-₹{itemCalculations.calculatedDiscount.toLocaleString()}</p>
                        </div>
                      </>
                    )}
                  </div>

                  <div className="flex gap-2 w-full sm:w-auto">
                    <button
                      type="button"
                      onClick={() => {
                        setFormData(prev => ({
                          ...prev,
                          items: [...prev.items, { productName: '', quantity: 1, unit: 'kg', rate: 0, gstPercent: 0 }]
                        }));
                      }}
                      className="px-4 py-3 bg-slate-800 hover:bg-slate-700 text-indigo-300 hover:text-white font-black rounded-xl border border-slate-700 transition-all active:scale-95 uppercase text-xs tracking-wider flex items-center justify-center gap-1.5"
                      title="Add another item row to the bill"
                    >
                      <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                        <path strokeLinecap="round" strokeLinejoin="round" d="M12 4v16m8-8H4" />
                      </svg>
                      <span>+ Add Item</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSubmit()}
                      className="flex-1 sm:flex-none px-6 sm:px-8 py-3 bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black rounded-xl shadow-lg transition-all active:scale-95 uppercase text-xs tracking-wider flex items-center justify-center gap-2"
                    >
                      <span>⚡ Generate & Print Bill</span>
                    </button>
                  </div>
                </div>
              </div>
            </div>

            {/* RIGHT PANE: Payment Tender, Instant Discounts & Fast Catalog Grid */}
            <div className={`space-y-4 ${mobileTab === 'payment' || mobileTab === 'catalog' ? 'block' : 'hidden lg:block'} lg:col-span-5`}>
              
              {/* Payment & Settlement Panel */}
              <div className={`${mobileTab === 'payment' || mobileTab === 'cart' ? 'block' : 'hidden lg:block'} bg-white rounded-2xl border border-slate-200/80 shadow-xs p-4 space-y-4`}>
                <h3 className="text-xs font-black uppercase text-slate-900 tracking-wider flex items-center justify-between">
                  <span>💳 Payment Tender</span>
                  <span className="text-indigo-600 font-bold">Total: ₹{currentTotal.toLocaleString()}</span>
                </h3>

                {/* Payment Mode Selector (Large touch targets for Android) */}
                <div className="grid grid-cols-4 gap-1.5 bg-slate-100 p-1.5 rounded-xl">
                  {(['Cash', 'UPI', 'Pending', 'Split'] as PaymentMethod[]).map(m => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => {
                        if (m === 'Split' && (!formData.splitPayments || formData.splitPayments.length === 0 || formData.splitPayments.every(p => p.amount === 0))) {
                          const half = Math.round(currentTotal / 2);
                          setFormData({
                            ...formData,
                            paymentMethod: m,
                            splitPayments: [
                              { method: 'Cash', amount: half > 0 ? half : 0, reference: '' },
                              { method: 'UPI', amount: (currentTotal - half) > 0 ? (currentTotal - half) : 0, reference: '' }
                            ]
                          });
                        } else {
                          setFormData({ ...formData, paymentMethod: m });
                        }
                      }}
                      className={`py-2.5 rounded-xl text-[11px] sm:text-xs font-black uppercase tracking-wider transition-all flex flex-col items-center justify-center ${
                        formData.paymentMethod === m
                          ? 'bg-indigo-600 text-white shadow-xs'
                          : 'text-slate-600 hover:text-slate-900 bg-white/60'
                      }`}
                    >
                      <span>{m === 'Cash' ? '💵 Cash' : m === 'UPI' ? '📱 UPI' : m === 'Pending' ? '⏳ Due' : '⚡ Split'}</span>
                    </button>
                  ))}
                </div>

                {/* Cash Paid / Change Return Helper for Android */}
                {formData.paymentMethod === 'Cash' && (
                  <div className="p-3 bg-emerald-50/70 border border-emerald-200/80 rounded-xl space-y-2 animate-in fade-in duration-200">
                    <div className="flex justify-between items-center">
                      <label className="text-[10px] font-black uppercase text-emerald-900 tracking-wider">Cash Tendered (Received)</label>
                      <span className="text-[10px] font-bold text-emerald-700">Bill: ₹{currentTotal.toLocaleString()}</span>
                    </div>
                    <div className="flex gap-2">
                      <input
                        type="number"
                        inputMode="decimal"
                        placeholder="e.g. 500, 2000..."
                        className="flex-1 px-3 py-2 border border-emerald-300 rounded-lg font-bold text-xs bg-white text-slate-900 outline-none focus:ring-2 focus:ring-emerald-500"
                        value={cashTendered}
                        onChange={e => setCashTendered(e.target.value)}
                      />
                      <button
                        type="button"
                        onClick={() => setCashTendered(String(currentTotal))}
                        className="px-2.5 py-1 bg-white border border-emerald-300 text-emerald-800 rounded-lg text-[10px] font-black hover:bg-emerald-100 shrink-0"
                      >
                        Exact
                      </button>
                    </div>

                    {/* Quick Tender Chips */}
                    <div className="flex flex-wrap gap-1 pt-1">
                      {[100, 200, 500, 2000].map(val => (
                        <button
                          key={val}
                          type="button"
                          onClick={() => setCashTendered(String(val))}
                          className="px-2.5 py-1 bg-white border border-emerald-200 text-emerald-800 rounded-lg text-[10px] font-black hover:bg-emerald-100 active:scale-95"
                        >
                          +{val}
                        </button>
                      ))}
                    </div>

                    {Number(cashTendered) >= currentTotal && (
                      <div className="pt-2 border-t border-emerald-200 flex justify-between items-center">
                        <span className="text-[10px] font-black uppercase text-emerald-900">Change to Return:</span>
                        <span className="text-sm font-black text-emerald-700">₹{changeReturnAmount.toLocaleString()}</span>
                      </div>
                    )}
                  </div>
                )}

                {/* Multi-tender Split payment box */}
                {formData.paymentMethod === 'Split' && (
                  <div className="p-3 bg-indigo-50/70 border border-indigo-200/80 rounded-xl space-y-3 animate-in fade-in duration-200">
                    <div className="flex justify-between items-center border-b border-indigo-100 pb-1.5">
                      <div>
                        <span className="text-[10px] font-black uppercase text-indigo-950 block">Split Money Tender</span>
                        <span className="text-[9px] text-slate-500 font-bold">Target: ₹{currentTotal.toLocaleString()}</span>
                      </div>
                      <span className={`text-[10px] font-black px-2.5 py-1 rounded-lg ${
                        Math.abs(currentTotal - totalAllocated) < 0.01
                          ? 'bg-emerald-100 text-emerald-800 ring-1 ring-emerald-300'
                          : totalAllocated < currentTotal
                          ? 'bg-amber-100 text-amber-900 ring-1 ring-amber-300'
                          : 'bg-rose-100 text-rose-900 ring-1 ring-rose-300'
                      }`}>
                        {Math.abs(currentTotal - totalAllocated) < 0.01 
                          ? '✓ Fully Balanced' 
                          : totalAllocated < currentTotal 
                          ? `Remaining: ₹${(currentTotal - totalAllocated).toLocaleString()}`
                          : `Overpaid: ₹${(totalAllocated - currentTotal).toLocaleString()}`}
                      </span>
                    </div>

                    {/* Quick Split Presets Bar */}
                    <div className="space-y-1">
                      <span className="text-[8px] font-black uppercase tracking-wider text-slate-400">Quick Split Presets:</span>
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            const half = Math.round(currentTotal / 2);
                            setFormData({
                              ...formData,
                              splitPayments: [
                                { method: 'Cash', amount: half, reference: '' },
                                { method: 'UPI', amount: currentTotal - half, reference: '' }
                              ]
                            });
                          }}
                          className="px-2 py-1 bg-white hover:bg-indigo-100 border border-indigo-200 rounded-lg text-[9px] font-black text-indigo-900 shadow-2xs"
                        >
                          ⚡ 50/50 Cash+UPI
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const part = Math.round(currentTotal * 0.5);
                            setFormData({
                              ...formData,
                              splitPayments: [
                                { method: 'Cash', amount: part, reference: '' },
                                { method: 'Pending', amount: currentTotal - part, reference: 'Balance Due' }
                              ]
                            });
                          }}
                          className="px-2 py-1 bg-white hover:bg-amber-100 border border-amber-200 rounded-lg text-[9px] font-black text-amber-900 shadow-2xs"
                        >
                          ⚡ Cash + Due
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const part = Math.round(currentTotal * 0.5);
                            setFormData({
                              ...formData,
                              splitPayments: [
                                { method: 'UPI', amount: part, reference: '' },
                                { method: 'Pending', amount: currentTotal - part, reference: 'Balance Due' }
                              ]
                            });
                          }}
                          className="px-2 py-1 bg-white hover:bg-indigo-100 border border-indigo-200 rounded-lg text-[9px] font-black text-indigo-900 shadow-2xs"
                        >
                          ⚡ UPI + Due
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const part = Math.floor(currentTotal / 3);
                            setFormData({
                              ...formData,
                              splitPayments: [
                                { method: 'Cash', amount: part, reference: '' },
                                { method: 'UPI', amount: part, reference: '' },
                                { method: 'Card', amount: currentTotal - (2 * part), reference: '' }
                              ]
                            });
                          }}
                          className="px-2 py-1 bg-white hover:bg-purple-100 border border-purple-200 rounded-lg text-[9px] font-black text-purple-900 shadow-2xs"
                        >
                          ⚡ 3-Way Split
                        </button>
                      </div>
                    </div>

                    {/* Progress indicator */}
                    <div className="w-full bg-slate-200 h-1.5 rounded-full overflow-hidden">
                      <div 
                        className={`h-full transition-all duration-300 ${
                          Math.abs(currentTotal - totalAllocated) < 0.01 
                            ? 'bg-emerald-500' 
                            : totalAllocated < currentTotal 
                            ? 'bg-indigo-500' 
                            : 'bg-rose-500'
                        }`}
                        style={{ width: `${Math.min(100, currentTotal > 0 ? (totalAllocated / currentTotal) * 100 : 0)}%` }}
                      />
                    </div>

                    <div className="space-y-2">
                      {formData.splitPayments.map((split, sIdx) => {
                        const remaining = Math.max(0, currentTotal - (totalAllocated - (split.amount || 0)));
                        return (
                          <div key={sIdx} className="bg-white p-2.5 rounded-xl border border-indigo-100 space-y-1.5 shadow-2xs">
                            <div className="grid grid-cols-12 gap-1.5 items-center">
                              <div className="col-span-4">
                                <select
                                  value={split.method}
                                  onChange={e => {
                                    const updated = [...formData.splitPayments];
                                    updated[sIdx].method = e.target.value as SplitTenderMethod;
                                    setFormData({ ...formData, splitPayments: updated });
                                  }}
                                  className="w-full px-2 py-1.5 border border-slate-200 rounded-lg font-black text-[10px] bg-slate-50 uppercase text-slate-800"
                                >
                                  <option value="Cash">💵 Cash</option>
                                  <option value="UPI">📱 UPI</option>
                                  <option value="Card">💳 Card</option>
                                  <option value="Bank Transfer">🏦 Bank</option>
                                  <option value="Pending">⏳ Due</option>
                                </select>
                              </div>
                              <div className="col-span-5">
                                <div className="relative">
                                  <span className="absolute left-2 top-1/2 -translate-y-1/2 text-slate-400 font-bold text-[10px]">₹</span>
                                  <input
                                    type="number"
                                    inputMode="decimal"
                                    placeholder="Amount"
                                    value={split.amount || ''}
                                    onChange={e => {
                                      const updated = [...formData.splitPayments];
                                      updated[sIdx].amount = Number(e.target.value);
                                      setFormData({ ...formData, splitPayments: updated });
                                    }}
                                    className="w-full pl-5 pr-2 py-1.5 border border-slate-200 rounded-lg font-black text-xs bg-slate-50 text-slate-900"
                                  />
                                </div>
                              </div>
                              <div className="col-span-3 flex items-center justify-end gap-1">
                                {remaining > 0 && split.amount !== remaining && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const updated = [...formData.splitPayments];
                                      updated[sIdx].amount = remaining;
                                      setFormData({ ...formData, splitPayments: updated });
                                    }}
                                    title="Auto-fill remaining balance into this tender"
                                    className="px-1.5 py-1 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 text-indigo-700 rounded-lg text-[9px] font-black whitespace-nowrap"
                                  >
                                    Fill ₹{remaining}
                                  </button>
                                )}
                                {formData.splitPayments.length > 1 && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setFormData({ ...formData, splitPayments: formData.splitPayments.filter((_, i) => i !== sIdx) });
                                    }}
                                    className="p-1 text-slate-300 hover:text-rose-600 rounded-md font-bold"
                                    title="Remove this split tender"
                                  >
                                    ✕
                                  </button>
                                )}
                              </div>
                            </div>

                            {/* Reference / UTR Note Input */}
                            <div className="pt-1">
                              <input
                                type="text"
                                placeholder={split.method === 'UPI' ? 'UPI UTR / Ref (Optional)...' : split.method === 'Card' ? 'Card Last 4 / Auth Code...' : 'Ref / Memo / Cheque #...'}
                                value={split.reference || ''}
                                onChange={e => {
                                  const updated = [...formData.splitPayments];
                                  updated[sIdx].reference = e.target.value;
                                  setFormData({ ...formData, splitPayments: updated });
                                }}
                                className="w-full px-2 py-1 bg-slate-50 border border-slate-100 rounded-md text-[9px] text-slate-600 outline-none focus:bg-white focus:border-indigo-200"
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        const remaining = Math.max(0, currentTotal - totalAllocated);
                        setFormData({
                          ...formData,
                          splitPayments: [...formData.splitPayments, { method: 'UPI', amount: remaining, reference: '' }]
                        });
                      }}
                      className="w-full py-2 bg-white hover:bg-indigo-50 border border-indigo-200 text-indigo-700 rounded-lg text-xs font-black uppercase tracking-wider shadow-2xs"
                    >
                      + Add Another Split Tender
                    </button>
                  </div>
                )}

                {/* ON-SCREEN LIVE UPI QR CODE (When UPI is selected or Split contains UPI > 0) */}
                {(lastSavedSale?.businessSnapshot || data.business)?.upiId && (formData.paymentMethod === 'UPI' || (formData.paymentMethod === 'Split' && formData.splitPayments?.some(p => p.method === 'UPI' && p.amount > 0))) && (
                  (() => {
                    const upiAmount = formData.paymentMethod === 'UPI' 
                      ? currentTotal 
                      : (formData.splitPayments.find(p => p.method === 'UPI')?.amount || 0);
                    
                    if (upiAmount <= 0) return null;

                    const upiString = `upi://pay?pa=${encodeURIComponent((lastSavedSale?.businessSnapshot || data.business).upiId)}&pn=${encodeURIComponent((lastSavedSale?.businessSnapshot || data.business).name || 'A M Food Processing')}&am=${upiAmount}&cu=INR&tn=${encodeURIComponent('POS Bill')}`;

                    return (
                      <div className="p-3 bg-gradient-to-br from-indigo-900 to-indigo-950 text-white rounded-2xl border border-indigo-800 shadow-md space-y-2.5 animate-in fade-in duration-200">
                        <div className="flex justify-between items-center">
                          <div className="flex items-center gap-1.5">
                            <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse"></span>
                            <span className="text-[10px] font-black uppercase tracking-wider text-indigo-200">Live UPI QR Code</span>
                          </div>
                          <span className="px-2 py-0.5 bg-emerald-500/20 border border-emerald-500/30 text-emerald-300 text-[10px] font-black rounded-full">
                            ₹{upiAmount.toLocaleString()}
                          </span>
                        </div>

                        <div className="flex items-center gap-3 bg-white/10 p-2.5 rounded-xl backdrop-blur-xs">
                          <div className="p-1.5 bg-white rounded-xl shadow-xs shrink-0">
                            <QRCodeSVG
                              value={upiString}
                              size={80}
                              level="M"
                            />
                          </div>
                          <div className="flex-1 min-w-0 space-y-1">
                            <p className="text-[10px] font-bold text-indigo-200 leading-tight">
                              Customer can scan this directly to pay ₹{upiAmount.toLocaleString()}
                            </p>
                            <div className="text-[9px] font-mono text-indigo-300 truncate bg-black/30 px-1.5 py-0.5 rounded">
                              {(lastSavedSale?.businessSnapshot || data.business).upiId}
                            </div>
                            <div className="flex items-center gap-1 pt-0.5">
                              <button
                                type="button"
                                onClick={() => {
                                  navigator.clipboard.writeText((lastSavedSale?.businessSnapshot || data.business)?.upiId || '');
                                  setCopiedUpi(true);
                                  setTimeout(() => setCopiedUpi(false), 2000);
                                }}
                                className="px-2 py-0.5 bg-indigo-700/60 hover:bg-indigo-600 text-[8px] font-black uppercase rounded text-indigo-100"
                              >
                                {copiedUpi ? '✓ Copied' : 'Copy ID'}
                              </button>
                              <span className="text-[8px] text-indigo-300 font-medium">GPay • PhonePe • Paytm</span>
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })()
                )}

                {/* Due Date when Pending */}
                {(formData.paymentMethod === 'Pending' || formData.splitPayments.some(p => p.method === 'Pending' && p.amount > 0)) && (
                  <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl space-y-1.5">
                    <div className="flex justify-between items-center">
                      <label className="text-[10px] font-black text-amber-900 uppercase">Set Due Date</label>
                      <span className="text-[9px] text-amber-700 font-bold">Ledger Balance Entry</span>
                    </div>
                    <input
                      type="date"
                      className="w-full px-3 py-2 border border-amber-300 rounded-lg bg-white font-bold text-xs text-amber-900 outline-none"
                      value={formData.dueDate}
                      onChange={e => setFormData({ ...formData, dueDate: e.target.value })}
                    />
                  </div>
                )}

                {/* Instant Bill Discount Section */}
                <div className="pt-2 border-t border-slate-100">
                  <div className="flex justify-between items-center mb-1.5">
                    <label className="text-[10px] font-black uppercase text-slate-500 tracking-wider">Instant Bill Discount</label>
                    <div className="flex bg-slate-100 p-0.5 rounded-md">
                      <button
                        type="button"
                        onClick={() => setDiscountType('flat')}
                        className={`px-2 py-0.5 rounded text-[9px] font-black uppercase ${
                          discountType === 'flat' ? 'bg-white text-indigo-600 shadow-2xs' : 'text-slate-400'
                        }`}
                      >
                        ₹ Flat
                      </button>
                      <button
                        type="button"
                        onClick={() => setDiscountType('percent')}
                        className={`px-2 py-0.5 rounded text-[9px] font-black uppercase ${
                          discountType === 'percent' ? 'bg-white text-indigo-600 shadow-2xs' : 'text-slate-400'
                        }`}
                      >
                        % Percent
                      </button>
                    </div>
                  </div>
                  <div className="flex gap-2">
                    <input
                      type="number"
                      inputMode="decimal"
                      min="0"
                      step="any"
                      placeholder={discountType === 'flat' ? '₹ 0.00' : '0%'}
                      className="flex-1 px-3 py-1.5 border border-slate-200 rounded-lg font-bold text-xs bg-slate-50 text-slate-800"
                      value={discountValue || ''}
                      onChange={e => setDiscountValue(Number(e.target.value) || 0)}
                    />
                    {[5, 10, 50, 100].map(d => (
                      <button
                        key={d}
                        type="button"
                        onClick={() => setDiscountValue(d)}
                        className="px-2 py-1 bg-slate-100 hover:bg-slate-200 rounded-md text-[9px] font-black text-slate-600 active:scale-95"
                      >
                        {discountType === 'percent' ? `${d}%` : `₹${d}`}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Quick Touch Catalog Grid (Fast Touch-To-Add Products for Android & Desktop) */}
              <div className={`${mobileTab === 'catalog' || mobileTab === 'cart' ? 'block' : 'hidden lg:block'} bg-white rounded-2xl border border-slate-200/80 shadow-xs p-3.5 sm:p-4 space-y-3`}>
                <div className="flex justify-between items-center">
                  <h3 className="text-xs font-black uppercase text-slate-900 tracking-wider flex items-center gap-1.5">
                    <span>⚡ Quick Touch Catalog</span>
                  </h3>
                  <div className="flex bg-slate-100 p-0.5 rounded-lg border border-slate-200">
                    {(['All', 'FinishedGood', 'RawMaterial'] as const).map(cat => (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => setPosCategoryFilter(cat)}
                        className={`px-2 py-0.5 rounded text-[9px] font-black uppercase ${
                          posCategoryFilter === cat ? 'bg-white text-indigo-600 shadow-2xs' : 'text-slate-400'
                        }`}
                      >
                        {cat === 'FinishedGood' ? 'Finished' : cat === 'RawMaterial' ? 'Raw' : 'All'}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Filter / Search catalog */}
                <div className="relative">
                  <input
                    type="text"
                    placeholder="Search product to tap-add..."
                    className="w-full px-3 py-2 border border-slate-200 rounded-xl font-bold text-xs bg-slate-50 outline-none focus:bg-white focus:ring-1 focus:ring-indigo-500"
                    value={posCatalogSearch}
                    onChange={e => setPosCatalogSearch(e.target.value)}
                  />
                </div>

                {/* Grid of Product Touch Chips */}
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 max-h-64 overflow-y-auto pr-1">
                  {quickCatalogProducts.map(p => {
                    const rate = formData.tier === 'Wholesale' ? (p.wholesaleRate || p.defaultRate) : p.defaultRate;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => addProductToCart(p)}
                        className="p-2.5 bg-slate-50 hover:bg-indigo-50/80 active:bg-indigo-100 border border-slate-200/80 hover:border-indigo-300 rounded-xl text-left transition-all active:scale-95 flex flex-col justify-between group shadow-2xs"
                      >
                        <div className="min-w-0">
                          <p className="font-black text-slate-800 uppercase text-[11px] truncate group-hover:text-indigo-700">
                            {p.name}
                          </p>
                          <p className="text-[9px] text-slate-400 font-semibold truncate">
                            {p.unit} {p.currentStock !== undefined ? `• Stock: ${p.currentStock}` : ''}
                          </p>
                        </div>
                        <div className="mt-2 flex justify-between items-center">
                          <span className="text-[11px] font-black text-indigo-600">₹{rate}</span>
                          <span className="text-[9px] font-black text-indigo-600 bg-white px-2 py-0.5 rounded-md border border-indigo-200 group-hover:bg-indigo-600 group-hover:text-white transition-colors">
                            + Add
                          </span>
                        </div>
                      </button>
                    );
                  })}
                  {quickCatalogProducts.length === 0 && (
                    <div className="col-span-2 sm:col-span-3 py-6 text-center text-slate-400 font-bold text-xs uppercase tracking-wider">
                      No matching items in catalog
                    </div>
                  )}
                </div>
              </div>

            </div>
          </div>

          {/* STICKY BOTTOM CHECKOUT BAR (Especially for Android mobile flow) */}
          <div className="lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-slate-900 text-white p-3 shadow-2xl border-t border-slate-800 flex items-center justify-between gap-3 safe-area-bottom">
            <div className="flex items-center space-x-3">
              <div>
                <p className="text-[9px] uppercase font-bold text-slate-400">Total</p>
                <p className="text-xl font-black text-emerald-400">₹{currentTotal.toLocaleString()}</p>
              </div>
              <div className="h-6 w-px bg-slate-700"></div>
              <p className="text-xs font-bold text-slate-300">{validCartItemsCount} items</p>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setFormData(prev => ({
                    ...prev,
                    items: [...prev.items, { productName: '', quantity: 1, unit: 'kg', rate: 0, gstPercent: 0 }]
                  }));
                  setMobileTab('cart');
                }}
                className="px-2.5 py-2.5 bg-slate-800 hover:bg-slate-700 text-indigo-300 font-black rounded-xl text-xs uppercase tracking-wider flex items-center gap-1"
                title="Add Cart Line"
              >
                <span>+ Item</span>
              </button>
              {mobileTab !== 'payment' && (
                <button
                  type="button"
                  onClick={() => setMobileTab('payment')}
                  className="px-3 py-2.5 bg-slate-800 hover:bg-slate-700 text-slate-200 font-black rounded-xl text-xs uppercase tracking-wider"
                >
                  Pay Mode →
                </button>
              )}
              <button
                type="button"
                onClick={() => handleSubmit()}
                className="px-4 py-2.5 bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black rounded-xl text-xs uppercase tracking-wider shadow-lg active:scale-95 flex items-center gap-1.5"
              >
                <span>⚡ Bill & Print</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* RECENT SALES & AUDIT HISTORY VIEW */}
      {billingMode === 'history' && (
        <div className="bg-white rounded-2xl shadow-sm border border-slate-200/80 overflow-hidden no-print animate-in fade-in duration-200">
          <div className="px-4 sm:px-6 py-4 border-b bg-slate-50/70 flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
            <div className="flex flex-wrap items-center gap-3 w-full md:w-auto">
              <h4 className="text-xs font-black uppercase text-slate-500 tracking-wider">Sales Ledger</h4>
              <div className="flex bg-white p-1 rounded-xl border border-slate-200">
                {(['All', 'Paid', 'Pending'] as const).map(f => (
                  <button
                    key={f}
                    onClick={() => setHistoryStatus(f)}
                    className={`px-3 py-1 rounded-lg text-[10px] font-black uppercase tracking-wider transition-all ${
                      historyStatus === f ? 'bg-indigo-600 text-white shadow-xs' : 'text-slate-400 hover:text-slate-600'
                    }`}
                  >
                    {f}
                  </button>
                ))}
              </div>
              <input
                type="text"
                placeholder="Search invoice or customer..."
                value={historySearch}
                onChange={e => setHistorySearch(e.target.value)}
                className="flex-1 sm:flex-none px-3 py-1.5 bg-white border border-slate-200 rounded-xl text-xs font-bold outline-none"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2 w-full md:w-auto">
              <div className="flex items-center gap-2">
                <input
                  type="date"
                  value={historyDateRange.start}
                  onChange={e => setHistoryDateRange({ ...historyDateRange, start: e.target.value })}
                  className="px-2.5 py-1 bg-white border border-slate-200 rounded-xl text-[10px] font-bold outline-none"
                />
                <span className="text-slate-400 text-xs font-bold">to</span>
                <input
                  type="date"
                  value={historyDateRange.end}
                  onChange={e => setHistoryDateRange({ ...historyDateRange, end: e.target.value })}
                  className="px-2.5 py-1 bg-white border border-slate-200 rounded-xl text-[10px] font-bold outline-none"
                />
              </div>
            </div>
          </div>

          <div className="px-4 sm:px-6 py-2 bg-slate-50 border-b flex items-center gap-2 overflow-x-auto">
            <span className="text-[10px] font-black text-slate-400 uppercase tracking-wider shrink-0">Sort By:</span>
            {[
              { key: 'date', label: 'Date' },
              { key: 'invoiceNumber', label: 'Invoice #' },
              { key: 'customerName', label: 'Customer' },
              { key: 'totalAmount', label: 'Amount' }
            ].map(sort => (
              <button
                key={sort.key}
                onClick={() => toggleHistorySort(sort.key as any)}
                className={`px-3 py-1 rounded-lg text-[9px] font-black uppercase tracking-wider transition-all flex items-center space-x-1 border shrink-0 ${
                  historySortKey === sort.key
                    ? 'bg-indigo-600 text-white border-indigo-700'
                    : 'bg-white text-slate-500 border-slate-200 hover:border-indigo-300'
                }`}
              >
                <span>{sort.label}</span>
                <span className={`transition-transform duration-200 ${historySortKey === sort.key && historySortDir === 'desc' ? 'rotate-180' : ''}`}>
                  {historySortKey === sort.key ? '▲' : '▼'}
                </span>
              </button>
            ))}
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left">
              <tbody className="divide-y divide-slate-100">
                {filteredHistory.slice(0, 30).map(sale => (
                  <tr key={sale.id} className="hover:bg-slate-50 group transition-colors">
                    <td className="px-4 sm:px-6 py-4 text-xs font-bold text-slate-500 whitespace-nowrap">{formatDate(sale.date)}</td>
                    <td className="px-4 sm:px-6 py-4 text-xs font-black text-slate-400 whitespace-nowrap">{sale.invoiceNumber}</td>
                    <td className="px-4 sm:px-6 py-4">
                      <p className="text-sm font-black text-slate-800 uppercase tracking-tight">{sale.customerName}</p>
                      <p className="text-[10px] text-slate-400 font-bold">{sale.items.length} items • {sale.paymentMethod}</p>
                    </td>
                    <td className="px-4 sm:px-6 py-4 text-right whitespace-nowrap">
                      <p className="font-black text-indigo-600 text-sm">₹{sale.totalAmount.toLocaleString()}</p>
                      {sale.isPaid === false && (
                        <span className="text-[9px] font-black text-rose-600 bg-rose-50 px-2 py-0.5 rounded-full border border-rose-100">
                          Pending
                        </span>
                      )}
                    </td>
                    <td className="px-4 sm:px-6 py-4 text-right">
                      <div className="flex justify-end gap-1.5">
                        <button
                          onClick={() => {
                            setLastSavedSale(sale);
                            setPrintSize('Thermal80');
                          }}
                          className="px-3 py-1.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 rounded-lg text-[10px] font-black uppercase flex items-center gap-1"
                          title="Print / View Invoice"
                        >
                          <IconPrint className="w-3.5 h-3.5" />
                          <span>Print</span>
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
                {filteredHistory.length === 0 && (
                  <tr>
                    <td colSpan={5} className="px-6 py-8 text-center text-slate-400 font-bold text-xs uppercase tracking-wider">
                      No sales found for the selected filter
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* QUICK NEW CUSTOMER POPUP MODAL */}
      {isNewCustomerModal && (
        <div className="fixed inset-0 z-[200] bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl p-6 max-w-md w-full shadow-2xl border border-slate-200 animate-in zoom-in duration-200">
            <h3 className="text-base font-black uppercase text-slate-900 mb-4">Add New Customer</h3>
            <form onSubmit={handleQuickAddCustomer} className="space-y-3">
              <div>
                <label className="block text-[10px] font-black text-slate-500 uppercase mb-1">Customer Name *</label>
                <input
                  type="text"
                  required
                  className="w-full px-3 py-2 border border-slate-200 rounded-xl font-bold text-sm uppercase"
                  placeholder="e.g. Royal Bakers..."
                  value={newCustomerForm.name}
                  onChange={e => setNewCustomerForm({ ...newCustomerForm, name: e.target.value })}
                />
              </div>
              <div>
                <label className="block text-[10px] font-black text-slate-500 uppercase mb-1">Phone Number</label>
                <input
                  type="tel"
                  inputMode="tel"
                  className="w-full px-3 py-2 border border-slate-200 rounded-xl font-bold text-sm"
                  placeholder="e.g. 9876543210..."
                  value={newCustomerForm.phone}
                  onChange={e => setNewCustomerForm({ ...newCustomerForm, phone: e.target.value })}
                />
              </div>
              <div>
                <label className="block text-[10px] font-black text-slate-500 uppercase mb-1">Address (Optional)</label>
                <input
                  type="text"
                  className="w-full px-3 py-2 border border-slate-200 rounded-xl font-bold text-sm"
                  placeholder="City / Area..."
                  value={newCustomerForm.address}
                  onChange={e => setNewCustomerForm({ ...newCustomerForm, address: e.target.value })}
                />
              </div>
              <div className="flex gap-2 pt-3">
                <button
                  type="button"
                  onClick={() => setIsNewCustomerModal(false)}
                  className="flex-1 py-2.5 border border-slate-200 text-slate-600 rounded-xl font-bold text-xs uppercase"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="flex-1 py-2.5 bg-indigo-600 text-white rounded-xl font-black text-xs uppercase shadow-md"
                >
                  Save & Select
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* BARCODE SCANNER OVERLAY */}
      {showScanner && (
        <BarcodeScanner
          continuous={true}
          title="POS Camera Quick-Billing"
          lastScannedItemName={lastScannedItem}
          onResult={code => {
            let targetCode = code.trim();
            let productIdFromQr = '';

            try {
              if (targetCode.startsWith('{') && targetCode.endsWith('}')) {
                const parsed = JSON.parse(targetCode);
                if (parsed.id) productIdFromQr = parsed.id;
                if (parsed.barcode) targetCode = parsed.barcode;
              }
            } catch (e) {
              // Not JSON
            }

            const foundProduct = data.products.find(
              p =>
                (productIdFromQr && p.id === productIdFromQr) ||
                (p.barcodeNumber && p.barcodeNumber.trim().toLowerCase() === targetCode.toLowerCase()) ||
                (p.code && p.code.trim().toLowerCase() === targetCode.toLowerCase()) ||
                p.id === targetCode.replace('PROD:', '')
            );

            if (foundProduct) {
              addProductToCart(foundProduct);
              setLastScannedItem(`${foundProduct.name}`);
            } else {
              playErrorBeep();
              alert(`Product with barcode "${code}" not found in catalog.`);
            }
          }}
          onClose={() => {
            setShowScanner(false);
            setLastScannedItem(null);
          }}
        />
      )}

      {/* PRINT PREVIEW / THERMAL SPOOLER MODAL */}
      {lastSavedSale && (
        <div className="fixed inset-0 z-[150] flex flex-col md:flex-row bg-slate-950/95 backdrop-blur-2xl animate-in fade-in duration-300 overflow-y-auto md:overflow-hidden touch-scroll print:static print:bg-white print:backdrop-blur-none">
          <div className="no-print w-full md:w-80 bg-slate-900 border-b md:border-b-0 md:border-r border-slate-800 p-4 sm:p-6 md:p-8 flex flex-col shrink-0 md:overflow-y-auto max-h-none md:max-h-full">
            <div className="mb-4 sm:mb-6 border-b border-slate-800 pb-4 text-center">
              <div className="w-12 h-12 bg-emerald-500/10 text-emerald-500 rounded-full flex items-center justify-center mx-auto mb-2.5 shadow-inner ring-4 ring-emerald-500/5">
                <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M5 13l4 4L19 7" />
                </svg>
              </div>
              <h3 className="text-white font-black uppercase text-base tracking-widest">BILL GENERATED</h3>
              <p className="text-slate-400 text-xs font-bold mt-0.5">{lastSavedSale.invoiceNumber} • ₹{lastSavedSale.totalAmount.toLocaleString()}</p>
            </div>

            <div className="space-y-4">
              <section>
                <label className="text-[9px] font-black text-slate-400 uppercase tracking-widest block mb-2">Paper Format</label>
                <div className="grid grid-cols-3 gap-2">
                  {(['A4', 'Thermal80', 'Thermal58'] as PrintSize[]).map(size => (
                    <button
                      key={size}
                      onClick={() => setPrintSize(size)}
                      className={`py-2.5 rounded-xl text-[9px] font-black uppercase border transition-all ${
                        printSize === size
                          ? 'bg-indigo-600 border-indigo-500 text-white'
                          : 'bg-slate-800 border-slate-700 text-slate-400 hover:bg-slate-700'
                      }`}
                    >
                      {size}
                    </button>
                  ))}
                </div>
              </section>

              {btStatus && (
                <div className="p-3 bg-indigo-950 border border-indigo-700/50 rounded-xl text-[10px] text-indigo-300 font-bold">
                  {btStatus}
                </div>
              )}
            </div>

            <div className="mt-6 md:mt-auto pt-6 border-t border-slate-800 space-y-2.5">
              <button
                onClick={handleCentralQueuePrint}
                className="w-full py-3.5 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white font-black rounded-2xl shadow-xl transition-all active:scale-95 flex items-center justify-center space-x-2 text-xs uppercase tracking-wider ring-2 ring-emerald-400/40"
              >
                <IconPrint className="w-4 h-4" />
                <span>🖨️ Central LAN Queue Print</span>
              </button>

              <button
                onClick={handleDirectSpoolerPrint}
                className="w-full py-3.5 bg-gradient-to-r from-indigo-600 to-purple-600 hover:from-indigo-500 hover:to-purple-500 text-white font-black rounded-2xl shadow-xl transition-all active:scale-95 flex items-center justify-center space-x-2 text-xs uppercase tracking-wider ring-2 ring-indigo-400/50"
              >
                <IconPrint className="w-4 h-4" />
                <span>🖨️ Direct Spooler Print</span>
              </button>

              <button
                onClick={() => {
                  printElement('print-engine', `Invoice ${lastSavedSale.invoiceNumber}`);
                }}
                className="w-full py-3 bg-indigo-600 hover:bg-indigo-700 text-white font-black rounded-xl shadow-md transition-all active:scale-95 flex items-center justify-center space-x-2 text-xs uppercase tracking-wider"
              >
                <span>Quick System Print</span>
              </button>

              <div className="grid grid-cols-2 gap-2">
                <button
                  onClick={async () => {
                    const paperW = printSize === 'Thermal58' ? '58mm' : '80mm';
                    setBtStatus(`Connecting to Bluetooth Thermal Printer (${paperW})...`);
                    const res = await printViaBluetoothThermal(lastSavedSale, template, (lastSavedSale?.businessSnapshot || data.business), paperW);
                    setBtStatus(res.message);
                    setTimeout(() => setBtStatus(null), 5000);
                  }}
                  className="py-2.5 bg-slate-800 hover:bg-slate-700 text-indigo-300 border border-indigo-500/30 font-black rounded-xl text-[10px] uppercase tracking-wider"
                >
                  📱 Bluetooth
                </button>

                <button
                  onClick={async () => {
                    const paperW = printSize === 'Thermal58' ? '58mm' : '80mm';
                    setBtStatus(`Connecting to USB Thermal Printer (${paperW})...`);
                    const res = await printViaUSBDirectThermal(lastSavedSale, template, (lastSavedSale?.businessSnapshot || data.business), paperW);
                    setBtStatus(res.message);
                    setTimeout(() => setBtStatus(null), 5000);
                  }}
                  className="py-2.5 bg-slate-800 hover:bg-slate-700 text-emerald-300 border border-emerald-500/30 font-black rounded-xl text-[10px] uppercase tracking-wider"
                >
                  🔌 Direct USB
                </button>
              </div>

              {/* Android Share Options */}
              <div className="grid grid-cols-2 gap-2">
                <button
                  onClick={() => handleAndroidShare(lastSavedSale)}
                  className="py-2.5 bg-slate-800 hover:bg-slate-700 text-emerald-400 border border-emerald-500/30 font-black rounded-xl text-[10px] uppercase tracking-wider flex items-center justify-center gap-1"
                >
                  <span>💬 WhatsApp PDF</span>
                </button>

                <button
                  onClick={() => shareOrSaveInvoice(lastSavedSale, template, (lastSavedSale?.businessSnapshot || data.business), 'pdf')}
                  className="py-2.5 bg-slate-800 hover:bg-slate-700 text-indigo-400 border border-indigo-500/30 font-black rounded-xl text-[10px] uppercase tracking-wider flex items-center justify-center gap-1"
                >
                  <span>📄 PDF Bill</span>
                </button>
              </div>

              <button
                onClick={() => {
                  setLastSavedSale(null);
                  resetForm();
                  setBillingMode('pos');
                }}
                className="w-full py-3.5 bg-emerald-600 text-white font-black rounded-xl text-xs uppercase tracking-wider shadow-lg hover:bg-emerald-700 transition-all active:scale-95 flex items-center justify-center space-x-2"
              >
                <IconAdd className="w-4 h-4" />
                <span>Start Next Bill</span>
              </button>
              <button
                onClick={() => {
                  setLastSavedSale(null);
                  resetForm();
                }}
                className="w-full py-2 text-slate-500 hover:text-rose-500 font-black text-[10px] uppercase tracking-wider"
              >
                Close View
              </button>
            </div>
          </div>

          {/* Printable Invoice Element */}
          <div className="flex-1 bg-slate-950 overflow-auto p-4 md:p-12 flex flex-col items-center min-h-[400px] md:min-h-0 touch-pan-x touch-pan-y print:static print:block print:p-0 print:bg-white print:overflow-visible">
            <div
              id="print-engine"
              className="bg-white shadow-2xl transition-all duration-300 print:shadow-none print:m-0 print:static shrink-0 max-w-full"
              style={{
                width: paperWidth,
                minHeight: printSize === 'A4' ? '297mm' : 'auto',
                fontSize: `${effectiveFontSize}px`,
                lineHeight: template?.applyToPrinting ? template.lineSpacing : 1.2,
                fontFamily: isThermal ? 'monospace' : 'inherit',
                color: 'black',
                boxSizing: 'border-box',
                overflow: 'hidden',
                wordBreak: 'break-word'
              }}
            >
              <div
                className={`${(template?.applyToPrinting && template?.compactMode) ? 'p-1' : (isThermal ? 'p-2' : 'p-8')} border-black relative`}
                style={{
                  borderWidth: template?.applyToPrinting ? `${template.borderWeight}px` : '2px',
                  borderColor: template?.applyToPrinting ? template.brandColor : '#000',
                  paddingLeft: (template?.applyToPrinting && template?.compactMode) ? '1mm' : (isThermal ? '2mm' : '8mm'),
                  paddingRight: (template?.applyToPrinting && template?.compactMode) ? '1mm' : (isThermal ? '2mm' : '8mm')
                }}
              >
                {/* CUSTOM DRAG UPI QR */}
                {template?.applyToPrinting && template?.showUpiQr && (lastSavedSale?.businessSnapshot || data.business)?.upiId && template.upiQrPlacement === 'custom_drag' && (
                  (() => {
                    let upiTargetAmt = lastSavedSale.totalAmount;
                    if (lastSavedSale.paymentMethod === 'Split' && lastSavedSale.splitPayments) {
                      const upiSp = lastSavedSale.splitPayments.find(p => p.method === 'UPI' && p.amount > 0);
                      if (upiSp) upiTargetAmt = upiSp.amount;
                    } else if (lastSavedSale.paymentMethod === 'Pending' && lastSavedSale.amountPaid !== undefined) {
                      upiTargetAmt = Math.max(0, lastSavedSale.totalAmount - lastSavedSale.amountPaid);
                    }
                    const upiUrl = `upi://pay?pa=${encodeURIComponent((lastSavedSale?.businessSnapshot || data.business).upiId)}&pn=${encodeURIComponent((lastSavedSale?.businessSnapshot || data.business).name || '')}&am=${upiTargetAmt}&tr=${encodeURIComponent(lastSavedSale.invoiceNumber)}&cu=INR&tn=${encodeURIComponent('Bill #' + lastSavedSale.invoiceNumber)}`;

                    return (
                      <div
                        style={{
                          position: 'absolute',
                          left: `${template.upiQrX || 20}px`,
                          top: `${template.upiQrY || 20}px`
                        }}
                        className="inline-flex flex-col items-center justify-center p-2 bg-white rounded-lg print:border-none z-10"
                      >
                        <QRCodeSVG
                          value={upiUrl}
                          size={template.upiQrSize || 80}
                          level="M"
                        />
                        {template.showUpiIdText && (
                          <span className="text-[0.55em] font-black mt-1 uppercase text-black">{(lastSavedSale?.businessSnapshot || data.business).upiId}</span>
                        )}
                      </div>
                    );
                  })()
                )}

                <div className="text-center mb-4">
                  {((template?.applyToPrinting ? template.showLogo : true) && (lastSavedSale?.businessSnapshot || data.business)?.logo) && (
                    <img
                      src={(lastSavedSale?.businessSnapshot || data.business).logo}
                      alt="Logo"
                      className="mx-auto mb-2 object-contain opacity-90 mix-blend-multiply"
                      style={{ width: template?.applyToPrinting ? `${template.logoSize * scalingFactor}px` : '60px' }}
                    />
                  )}
                  <h1 className="font-black uppercase tracking-tighter" style={{ fontSize: '1.6em', color: template?.applyToPrinting ? template.brandColor : '#000' }}>
                    {(lastSavedSale?.businessSnapshot || data.business)?.name}
                  </h1>
                  <p className="font-bold opacity-75 uppercase tracking-widest" style={{ fontSize: '0.65em' }}>
                    {(lastSavedSale?.businessSnapshot || data.business)?.tagline}
                  </p>
                  <div className="mt-1 font-medium" style={{ fontSize: '0.6em' }}>
                    <p>{(lastSavedSale?.businessSnapshot || data.business)?.address}</p>
                    <p>Ph: {(lastSavedSale?.businessSnapshot || data.business)?.phone}</p>
                  </div>
                  <h2
                    className="mt-3 font-black uppercase tracking-[0.2em] py-1 text-white text-center"
                    style={{ backgroundColor: template?.applyToPrinting ? template.brandColor : '#000', fontSize: '0.75em' }}
                  >
                    Sale Invoice
                  </h2>
                </div>

                <div className="flex justify-between items-start mb-4 font-black uppercase" style={{ fontSize: '0.65em' }}>
                  <div className="text-left flex-1">
                    <p className="opacity-40">Client</p>
                    <p className="text-base tracking-tight leading-tight">{lastSavedSale.customerName}</p>
                  </div>
                  <div className="text-right flex-1 flex flex-col items-end">
                    <p className="opacity-40">Ref</p>
                    <p>#{lastSavedSale.invoiceNumber.split('-')[1] || lastSavedSale.invoiceNumber}</p>
                    <p>{formatDate(lastSavedSale.date)}</p>

                    {/* HEADER RIGHT UPI QR */}
                    {template?.applyToPrinting && template?.showUpiQr && (lastSavedSale?.businessSnapshot || data.business)?.upiId && template.upiQrPlacement === 'header_right' && (
                      (() => {
                        let upiTargetAmt = lastSavedSale.totalAmount;
                        if (lastSavedSale.paymentMethod === 'Split' && lastSavedSale.splitPayments) {
                          const upiSp = lastSavedSale.splitPayments.find(p => p.method === 'UPI' && p.amount > 0);
                          if (upiSp) upiTargetAmt = upiSp.amount;
                        } else if (lastSavedSale.paymentMethod === 'Pending' && lastSavedSale.amountPaid !== undefined) {
                          upiTargetAmt = Math.max(0, lastSavedSale.totalAmount - lastSavedSale.amountPaid);
                        }
                        const upiUrl = `upi://pay?pa=${encodeURIComponent((lastSavedSale?.businessSnapshot || data.business).upiId)}&pn=${encodeURIComponent((lastSavedSale?.businessSnapshot || data.business).name || '')}&am=${upiTargetAmt}&tr=${encodeURIComponent(lastSavedSale.invoiceNumber)}&cu=INR&tn=${encodeURIComponent('Bill #' + lastSavedSale.invoiceNumber)}`;

                        return (
                          <div className="mt-2 inline-flex flex-col items-center justify-center p-1.5 bg-slate-50 border border-slate-200 rounded-xl">
                            <span className="text-[0.55em] font-black uppercase text-indigo-700 mb-0.5 tracking-wider">UPI Pay (₹{upiTargetAmt.toLocaleString()})</span>
                            <QRCodeSVG
                              value={upiUrl}
                              size={isThermal ? 55 : (template.upiQrSize ? Math.min(template.upiQrSize, 70) : 65)}
                              level="M"
                            />
                            {template.showUpiIdText && (
                              <span className="text-[0.48em] font-mono font-bold mt-0.5 uppercase text-black">{(lastSavedSale?.businessSnapshot || data.business).upiId}</span>
                            )}
                          </div>
                        );
                      })()
                    )}
                  </div>
                </div>

                <table className="w-full mb-6 border-collapse table-auto">
                  <thead
                    className="uppercase"
                    style={{
                      borderTop: `2px solid ${template?.applyToPrinting ? template.brandColor : '#000'}`,
                      borderBottom: `2px solid ${template?.applyToPrinting ? template.brandColor : '#000'}`,
                      fontSize: '0.6em'
                    }}
                  >
                    <tr>
                      <th className="py-1.5 text-left">Item</th>
                      <th className="py-1.5 text-center">Qty</th>
                      {(template?.applyToPrinting ? template.showRatePerUnit : true) && <th className="py-1.5 text-right">Rate</th>}
                      <th className="py-1.5 text-right">Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100 font-bold" style={{ fontSize: '0.8em' }}>
                    {lastSavedSale.items.map((it, i) => (
                      <tr key={i}>
                        <td className="py-2 uppercase leading-tight pr-1">{it.productName}</td>
                        <td className="py-2 text-center whitespace-nowrap">{it.quantity}{it.unit}</td>
                        {(template?.applyToPrinting ? template.showRatePerUnit : true) && <td className="py-2 text-right whitespace-nowrap">₹{it.rate}</td>}
                        <td className="py-2 text-right whitespace-nowrap">₹{it.total.toLocaleString()}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>

                {/* PAYMENT & SUMMARY SECTION */}
                <div className={`pt-3 border-t-2 ${!isThermal ? 'flex justify-between items-start gap-4' : 'flex flex-col items-end'}`} style={{ borderColor: template?.applyToPrinting ? template.brandColor : '#000' }}>
                  {/* A4 FORMAT: Left Column UPI QR */}
                  {!isThermal && template?.applyToPrinting && template?.showUpiQr && (lastSavedSale?.businessSnapshot || data.business)?.upiId && (!template.upiQrPlacement || template.upiQrPlacement === 'payment_section') && (
                    (() => {
                      let upiTargetAmt = lastSavedSale.totalAmount;
                      let upiLabel = `₹${lastSavedSale.totalAmount.toLocaleString()}`;
                      if (lastSavedSale.paymentMethod === 'Split' && lastSavedSale.splitPayments) {
                        const upiSp = lastSavedSale.splitPayments.find(p => p.method === 'UPI' && p.amount > 0);
                        if (upiSp) {
                          upiTargetAmt = upiSp.amount;
                          upiLabel = `₹${upiTargetAmt.toLocaleString()} (UPI Split)`;
                        }
                      } else if (lastSavedSale.paymentMethod === 'Pending' && lastSavedSale.amountPaid !== undefined) {
                        upiTargetAmt = Math.max(0, lastSavedSale.totalAmount - lastSavedSale.amountPaid);
                        upiLabel = `₹${upiTargetAmt.toLocaleString()} (Due Balance)`;
                      }
                      const upiUrl = `upi://pay?pa=${encodeURIComponent((lastSavedSale?.businessSnapshot || data.business).upiId)}&pn=${encodeURIComponent((lastSavedSale?.businessSnapshot || data.business).name || '')}&am=${upiTargetAmt}&tr=${encodeURIComponent(lastSavedSale.invoiceNumber)}&cu=INR&tn=${encodeURIComponent('Bill #' + lastSavedSale.invoiceNumber)}`;

                      return (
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
                              {(lastSavedSale?.businessSnapshot || data.business).upiId}
                            </span>
                          )}
                          <p className="mt-1 text-[0.5em] font-bold text-slate-400 uppercase tracking-tight">
                            GPay • PhonePe • Paytm • BHIM
                          </p>
                        </div>
                      );
                    })()
                  )}

                  <div className={(!isThermal && template?.applyToPrinting && template?.showUpiQr && (lastSavedSale?.businessSnapshot || data.business)?.upiId && (!template.upiQrPlacement || template.upiQrPlacement === 'payment_section')) ? "w-full md:w-1/2 space-y-1.5" : "w-full md:w-2/3 space-y-1.5"}>
                    {lastSavedSale.taxAmount ? (
                      <>
                        <div className="flex justify-between font-bold uppercase" style={{ fontSize: '0.8em' }}>
                          <span className="opacity-50">SubTotal</span>
                          <span>₹{(lastSavedSale.subTotal || 0).toLocaleString()}</span>
                        </div>
                        <div className="flex justify-between font-bold uppercase" style={{ fontSize: '0.8em' }}>
                          <span className="opacity-50">GST</span>
                          <span>₹{lastSavedSale.taxAmount.toLocaleString()}</span>
                        </div>
                      </>
                    ) : null}
                    {lastSavedSale.discountAmount ? (
                      <div className="flex justify-between font-bold uppercase text-emerald-700" style={{ fontSize: '0.8em' }}>
                        <span className="opacity-70">Discount</span>
                        <span>-₹{lastSavedSale.discountAmount.toLocaleString()}</span>
                      </div>
                    ) : null}
                    <div className="flex justify-between font-black uppercase" style={{ fontSize: '1.2em' }}>
                      <span className="opacity-50">Total Amount</span>
                      <span>₹{lastSavedSale.totalAmount.toLocaleString()}</span>
                    </div>

                    {/* Split Tender Breakdown */}
                    {lastSavedSale.paymentMethod === 'Split' && lastSavedSale.splitPayments && lastSavedSale.splitPayments.length > 0 && (
                      <div className="mt-2 pt-2 border-t border-dashed border-slate-300 space-y-1">
                        <div className="text-[0.6em] font-black uppercase text-slate-500 tracking-wider">Split Tender Breakdown:</div>
                        {lastSavedSale.splitPayments.map((sp, idx) => (
                          <div key={idx} className="flex justify-between text-[0.65em] font-bold text-slate-800">
                            <span>• {sp.method} {sp.reference ? <span className="opacity-60 text-[0.85em]">({sp.reference})</span> : ''}</span>
                            <span className="font-mono font-black">₹{sp.amount.toLocaleString()}</span>
                          </div>
                        ))}
                        {lastSavedSale.amountPaid !== undefined && lastSavedSale.amountPaid < lastSavedSale.totalAmount && (
                          <div className="flex justify-between text-[0.65em] font-black text-rose-600 pt-1 border-t border-dotted border-slate-200">
                            <span>Outstanding Due:</span>
                            <span>₹{(lastSavedSale.totalAmount - lastSavedSale.amountPaid).toLocaleString()}</span>
                          </div>
                        )}
                      </div>
                    )}

                    <p className="uppercase font-black opacity-40 mt-3 text-right" style={{ fontSize: '0.45em' }}>
                      Pay Mode: {lastSavedSale.paymentMethod} | {currentTime}
                    </p>

                    {/* THERMAL FORMAT: Centered QR under Total */}
                    {isThermal && template?.applyToPrinting && template?.showUpiQr && (lastSavedSale?.businessSnapshot || data.business)?.upiId && (!template.upiQrPlacement || template.upiQrPlacement === 'payment_section') && (
                      (() => {
                        let upiTargetAmt = lastSavedSale.totalAmount;
                        let upiLabel = `₹${lastSavedSale.totalAmount.toLocaleString()}`;
                        if (lastSavedSale.paymentMethod === 'Split' && lastSavedSale.splitPayments) {
                          const upiSp = lastSavedSale.splitPayments.find(p => p.method === 'UPI' && p.amount > 0);
                          if (upiSp) {
                            upiTargetAmt = upiSp.amount;
                            upiLabel = `₹${upiTargetAmt.toLocaleString()} (UPI Split)`;
                          }
                        } else if (lastSavedSale.paymentMethod === 'Pending' && lastSavedSale.amountPaid !== undefined) {
                          upiTargetAmt = Math.max(0, lastSavedSale.totalAmount - lastSavedSale.amountPaid);
                          upiLabel = `₹${upiTargetAmt.toLocaleString()} (Due)`;
                        }
                        const upiUrl = `upi://pay?pa=${encodeURIComponent((lastSavedSale?.businessSnapshot || data.business).upiId)}&pn=${encodeURIComponent((lastSavedSale?.businessSnapshot || data.business).name || '')}&am=${upiTargetAmt}&tr=${encodeURIComponent(lastSavedSale.invoiceNumber)}&cu=INR&tn=${encodeURIComponent('Bill #' + lastSavedSale.invoiceNumber)}`;

                        return (
                          <div className="w-full mt-3 pt-2 border-t border-dashed border-gray-400 flex flex-col items-center justify-center text-center">
                            <p className="font-black uppercase tracking-wider mb-1" style={{ fontSize: '0.6em' }}>SCAN & PAY {upiLabel}</p>
                            <div className="p-1 bg-white border border-gray-300 rounded">
                              <QRCodeSVG
                                value={upiUrl}
                                size={printSize === 'Thermal58' ? 55 : (template.upiQrSize ? Math.min(template.upiQrSize, 75) : 70)}
                                level="M"
                              />
                            </div>
                            {template.showUpiIdText && (
                              <p className="font-mono font-bold mt-1 uppercase" style={{ fontSize: '0.55em' }}>{(lastSavedSale?.businessSnapshot || data.business).upiId}</p>
                            )}
                            <p className="opacity-50 uppercase font-bold mt-0.5" style={{ fontSize: '0.45em' }}>GPay • PhonePe • Paytm • UPI</p>
                          </div>
                        );
                      })()
                    )}
                  </div>
                </div>

                {/* FOOTER UPI QR */}
                {template?.applyToPrinting && template?.showUpiQr && (lastSavedSale?.businessSnapshot || data.business)?.upiId && template.upiQrPlacement === 'footer_center' && (
                  (() => {
                    let upiTargetAmt = lastSavedSale.totalAmount;
                    let upiLabel = `₹${lastSavedSale.totalAmount.toLocaleString()}`;
                    if (lastSavedSale.paymentMethod === 'Split' && lastSavedSale.splitPayments) {
                      const upiSp = lastSavedSale.splitPayments.find(p => p.method === 'UPI' && p.amount > 0);
                      if (upiSp) {
                        upiTargetAmt = upiSp.amount;
                        upiLabel = `₹${upiTargetAmt.toLocaleString()} (UPI Split)`;
                      }
                    } else if (lastSavedSale.paymentMethod === 'Pending' && lastSavedSale.amountPaid !== undefined) {
                      upiTargetAmt = Math.max(0, lastSavedSale.totalAmount - lastSavedSale.amountPaid);
                      upiLabel = `₹${upiTargetAmt.toLocaleString()} (Due Balance)`;
                    }
                    const upiUrl = `upi://pay?pa=${encodeURIComponent((lastSavedSale?.businessSnapshot || data.business).upiId)}&pn=${encodeURIComponent((lastSavedSale?.businessSnapshot || data.business).name || '')}&am=${upiTargetAmt}&tr=${encodeURIComponent(lastSavedSale.invoiceNumber)}&cu=INR&tn=${encodeURIComponent('Bill #' + lastSavedSale.invoiceNumber)}`;

                    return (
                      <div className="mt-6 mb-2 flex flex-col items-center justify-center text-center">
                        <div className="inline-flex flex-col items-center p-2.5 bg-slate-50 border border-slate-200 rounded-2xl shadow-xs">
                          <span className="text-[0.6em] font-black uppercase text-slate-800 mb-1 tracking-wider">Scan with Any UPI App to Pay {upiLabel}</span>
                          <div className="p-1 bg-white rounded-lg border border-slate-200">
                            <QRCodeSVG
                              value={upiUrl}
                              size={isThermal ? (printSize === 'Thermal58' ? 55 : 65) : (template.upiQrSize || 80)}
                              level="M"
                            />
                          </div>
                          {template.showUpiIdText && (
                            <span className="text-[0.55em] font-mono font-bold mt-1 uppercase text-slate-800">{(lastSavedSale?.businessSnapshot || data.business).upiId}</span>
                          )}
                        </div>
                      </div>
                    );
                  })()
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default Sales;
