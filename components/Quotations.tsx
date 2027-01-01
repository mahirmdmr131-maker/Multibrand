import React, { useMemo, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { AppData, Brand, Product, Quotation, QuotationStatus, SaleItem } from '../types';
import { useBrands } from '../src/context/BrandContext';
import { IconAdd, IconTrash, IconDuplicate, IconEdit, IconPrint, IconSearch } from './Icons';
import { printElement, shareOrSaveQuotation } from '../utils/printer';
import { UNIVERSAL_UNITS } from '../utils/industryCatalog';

interface QuotationsProps {
  data: AppData;
  updateData: (updater: (prev: AppData) => AppData) => void;
  onConvertToBill?: (quotation: Quotation) => void;
}

type PrintSize = 'A4' | 'Thermal80' | 'Thermal58';
type PriceTier = 'Retail' | 'Wholesale';

const UNITS = UNIVERSAL_UNITS;
const STATUS_OPTIONS: QuotationStatus[] = ['Draft', 'Sent', 'Accepted', 'Expired', 'Converted'];

const STATUS_BADGE: Record<QuotationStatus, string> = {
  Draft: 'bg-slate-100 text-slate-700 border-slate-200',
  Sent: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  Accepted: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  Expired: 'bg-amber-50 text-amber-800 border-amber-200',
  Converted: 'bg-purple-50 text-purple-700 border-purple-200',
};

const formatDate = (dateStr?: string) => {
  if (!dateStr) return '';
  return dateStr.split('T')[0].split('-').reverse().join('/');
};

const addDays = (dateStr: string, days: number) => {
  const d = new Date(dateStr || Date.now());
  d.setDate(d.getDate() + days);
  return d.toISOString().split('T')[0];
};

const getFinancialYearCode = (dateStr: string, startMonth = 4) => {
  const d = new Date(dateStr || Date.now());
  const m = d.getMonth() + 1;
  const y = d.getFullYear();
  const fyStart = m >= startMonth ? y : y - 1;
  return `${String(fyStart).slice(-2)}${String(fyStart + 1).slice(-2)}`;
};

const calcLineSubtotal = (qty: number, rate: number, unit: string) => {
  const q = Number(qty) || 0;
  const r = Number(rate) || 0;
  if (unit === 'gram' || unit === 'ml') return (q / 1000) * r;
  return q * r;
};

interface DraftItem {
  id: string;
  productId?: string;
  brandId?: string;
  productName: string;
  sku?: string;
  hsnCode?: string;
  quantity: number;
  unit: string;
  rate: number;
  gstPercent: number;
}

const makeBlankItem = (): DraftItem => ({
  id: crypto.randomUUID(),
  productName: '',
  quantity: 1,
  unit: 'pcs',
  rate: 0,
  gstPercent: 0,
});

const Quotations: React.FC<QuotationsProps> = ({ data, updateData, onConvertToBill }) => {
  const { brands, selectedBrandId, getBrand } = useBrands();
  const today = new Date().toISOString().split('T')[0];

  const [viewMode, setViewMode] = useState<'list' | 'form' | 'preview'>('list');
  const [selectedQuotation, setSelectedQuotation] = useState<Quotation | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);

  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<'All' | QuotationStatus>('All');
  const [brandFilter, setBrandFilter] = useState<'global' | 'all' | string>('global');
  const [printSize, setPrintSize] = useState<PrintSize>('A4');

  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<Quotation | null>(null);
  const [exporting, setExporting] = useState(false);

  // Form state
  const [selectedBrandForQuote, setSelectedBrandForQuote] = useState<string>(
    selectedBrandId !== 'all' ? selectedBrandId : (brands[0]?.id || 'amfp')
  );
  const [priceTier, setPriceTier] = useState<PriceTier>('Retail');
  const [formDate, setFormDate] = useState(today);
  const [formValidUntil, setFormValidUntil] = useState(addDays(today, 15));
  const [formStatus, setFormStatus] = useState<QuotationStatus>('Draft');
  const [customerId, setCustomerId] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [customerContact, setCustomerContact] = useState('');
  const [customerAddress, setCustomerAddress] = useState('');
  const [customerGst, setCustomerGst] = useState('');
  const [showCustomerDropdown, setShowCustomerDropdown] = useState(false);
  const [discountType, setDiscountType] = useState<'flat' | 'percent'>('flat');
  const [discountValue, setDiscountValue] = useState<number>(0);
  const [notes, setNotes] = useState('');
  const [terms, setTerms] = useState('');
  const [items, setItems] = useState<DraftItem[]>([makeBlankItem()]);
  const [activeProductRow, setActiveProductRow] = useState<number | null>(null);
  const [productQuery, setProductQuery] = useState('');

  const showNotice = (type: 'ok' | 'err', text: string) => {
    setNotice({ type, text });
    setTimeout(() => setNotice(null), 4500);
  };

  const quotations: Quotation[] = useMemo(() => {
    const raw = data.quotations || [];
    return raw.map((q) => {
      if (q.status !== 'Converted' && q.status !== 'Accepted' && q.validUntil && q.validUntil < today && q.status !== 'Expired') {
        return { ...q, status: 'Expired' as QuotationStatus };
      }
      return q;
    });
  }, [data.quotations, today]);

  const activeProducts = useMemo(
    () => (data.products || []).filter((p) => p.isActive !== false && p.isArchived !== true),
    [data.products]
  );

  // Auto-detect brand from items when present
  const detectedBrandId = useMemo(() => {
    const firstWithBrand = items.find((i) => i.brandId);
    return firstWithBrand?.brandId || selectedBrandForQuote || brands[0]?.id || 'amfp';
  }, [items, selectedBrandForQuote, brands]);

  const activeBrand: Brand | undefined = getBrand(detectedBrandId) || brands[0];

  const getBrandSnapshot = (brandId?: string) => {
    const b = getBrand(brandId || detectedBrandId) || activeBrand;
    const base = data.business || { name: 'Business', phone: '', address: '', tagline: '' };
    const cfg = b?.config || ({} as any);
    return {
      ...base,
      ...cfg,
      name: b?.name || base.name,
      tagline: cfg.tagline || base.tagline || '',
      address: cfg.address || base.address || '',
      phone: cfg.phone || base.phone || '',
      email: cfg.email || (base as any).email || '',
      gst: cfg.gst ?? base.gst ?? '',
      logo: cfg.logo || base.logo || '',
      upiId: cfg.upiId ?? base.upiId ?? '',
    };
  };

  const generateQuotationNumber = (brandId: string, dateStr: string) => {
    const b = getBrand(brandId);
    const prefix = String(b?.config?.prefix || 'QT').toUpperCase().replace(/[^A-Z0-9]/g, '') || 'QT';
    const fy = getFinancialYearCode(dateStr, Number(b?.config?.financialYearStartMonth || 4));
    const head = `${prefix}/QTN/${fy}/`;
    const existingNums = (data.quotations || [])
      .filter((q) => q.quotationNumber?.startsWith(head))
      .map((q) => parseInt(q.quotationNumber.slice(head.length), 10))
      .filter((n) => Number.isFinite(n));
    const next = (existingNums.length ? Math.max(...existingNums) : 0) + 1;
    return `${head}${String(next).padStart(5, '0')}`;
  };

  const totals = useMemo(() => {
    const lineSubs = items.map((it) => calcLineSubtotal(it.quantity, it.rate, it.unit));
    const subTotal = lineSubs.reduce((a, b) => a + b, 0);
    const discountAmount = Math.min(
      subTotal,
      Math.max(0, discountType === 'percent' ? (subTotal * (Number(discountValue) || 0)) / 100 : Number(discountValue) || 0)
    );
    const discountRatio = subTotal > 0 ? (subTotal - discountAmount) / subTotal : 1;
    const taxAmount = items.reduce((sum, it, idx) => {
      const taxable = lineSubs[idx] * discountRatio;
      return sum + (taxable * (Number(it.gstPercent) || 0)) / 100;
    }, 0);
    const totalAmount = Number((subTotal - discountAmount + taxAmount).toFixed(2));
    return {
      lineSubs,
      subTotal: Number(subTotal.toFixed(2)),
      discountAmount: Number(discountAmount.toFixed(2)),
      taxAmount: Number(taxAmount.toFixed(2)),
      totalAmount,
    };
  }, [items, discountType, discountValue]);

  const resetForm = () => {
    const defaultBrand = selectedBrandId !== 'all' ? selectedBrandId : (brands[0]?.id || 'amfp');
    const b = getBrand(defaultBrand);
    setEditingId(null);
    setSelectedBrandForQuote(defaultBrand);
    setPriceTier('Retail');
    setFormDate(today);
    setFormValidUntil(addDays(today, 15));
    setFormStatus('Draft');
    setCustomerId('');
    setCustomerName('');
    setCustomerContact('');
    setCustomerAddress('');
    setCustomerGst('');
    setDiscountType('flat');
    setDiscountValue(0);
    setNotes('');
    setTerms(b?.config?.invoiceTerms || data.templateSettings?.termsText || 'Prices are valid until the date stated above. Goods once sold will be governed by standard terms.');
    setItems([makeBlankItem()]);
    setActiveProductRow(null);
    setProductQuery('');
  };

  const openCreate = () => {
    resetForm();
    setViewMode('form');
  };

  const openEdit = (q: Quotation) => {
    setEditingId(q.id);
    setSelectedBrandForQuote(q.brandId || brands[0]?.id || 'amfp');
    setFormDate(q.date || today);
    setFormValidUntil(q.validUntil || addDays(today, 15));
    setFormStatus(q.status);
    setCustomerId(q.customerId || '');
    setCustomerName(q.customerName);
    setCustomerContact(q.customerContact || '');
    setCustomerAddress(q.customerAddress || '');
    setCustomerGst(q.customerGst || '');
    setDiscountType(q.discountType || 'flat');
    setDiscountValue(Number(q.discountValue ?? q.discountAmount ?? 0));
    setNotes(q.notes || '');
    setTerms(q.terms || '');
    setItems(
      q.items.map((it) => ({
        id: it.id || crypto.randomUUID(),
        productId: it.productId,
        brandId: it.brandId || q.brandId,
        productName: it.productName,
        sku: it.sku,
        hsnCode: it.hsnCode,
        quantity: it.quantity,
        unit: it.unit,
        rate: it.rate,
        gstPercent: Number(it.gstPercent || 0),
      }))
    );
    setViewMode('form');
  };

  const openDuplicate = (q: Quotation) => {
    openEdit(q);
    setEditingId(null);
    setFormDate(today);
    setFormValidUntil(addDays(today, 15));
    setFormStatus('Draft');
    showNotice('ok', `Duplicated ${q.quotationNumber} as a new draft quotation.`);
  };

  const selectCustomer = (cust: any) => {
    setCustomerId(cust.id);
    setCustomerName(cust.name || '');
    setCustomerContact(cust.phone || '');
    setCustomerAddress(cust.address || '');
    setCustomerGst(cust.gst || '');
    setShowCustomerDropdown(false);
  };

  const selectProductForRow = (rowIdx: number, product: Product) => {
    const rate =
      priceTier === 'Wholesale'
        ? Number(product.wholesaleRate ?? product.defaultRate ?? 0)
        : Number(product.retailPrice ?? product.defaultRate ?? 0);
    setItems((prev) =>
      prev.map((row, i) =>
        i === rowIdx
          ? {
              ...row,
              productId: product.id,
              brandId: product.brandId || selectedBrandForQuote,
              productName: product.name,
              sku: product.sku,
              hsnCode: product.hsnCode,
              unit: product.unit || 'pcs',
              rate,
              gstPercent: Number(product.gstPercent ?? 0),
            }
          : row
      )
    );
    setActiveProductRow(null);
    setProductQuery('');
  };

  const updateRow = (rowIdx: number, patch: Partial<DraftItem>) => {
    setItems((prev) => prev.map((row, i) => (i === rowIdx ? { ...row, ...patch } : row)));
  };

  const handleSave = (e: React.FormEvent, openPreviewAfter = false) => {
    e.preventDefault();
    const validRows = items.filter((it) => it.productName.trim() && Number(it.quantity) > 0);
    if (!validRows.length) {
      showNotice('err', 'Add at least one item with a valid name and quantity.');
      return;
    }

    const brandId = validRows.find((r) => r.brandId)?.brandId || selectedBrandForQuote || 'amfp';
    const existing = editingId ? (data.quotations || []).find((q) => q.id === editingId) : undefined;
    const discountRatio = totals.subTotal > 0 ? (totals.subTotal - totals.discountAmount) / totals.subTotal : 1;

    const finalItems: SaleItem[] = validRows.map((it) => {
      const sub = calcLineSubtotal(it.quantity, it.rate, it.unit);
      const taxable = sub * discountRatio;
      const tax = (taxable * (Number(it.gstPercent) || 0)) / 100;
      return {
        id: it.id || crypto.randomUUID(),
        productId: it.productId,
        brandId: it.brandId || brandId,
        productName: it.productName.trim(),
        sku: it.sku,
        hsnCode: it.hsnCode,
        quantity: Number(it.quantity),
        unit: it.unit || 'pcs',
        rate: Number(it.rate) || 0,
        gstPercent: Number(it.gstPercent) || 0,
        taxAmount: Number(tax.toFixed(2)),
        total: Number((taxable + tax).toFixed(2)),
      };
    });

    const record: Quotation = {
      id: existing?.id || crypto.randomUUID(),
      brandId,
      businessSnapshot: getBrandSnapshot(brandId),
      quotationNumber: existing?.quotationNumber || generateQuotationNumber(brandId, formDate),
      date: formDate,
      validUntil: formValidUntil || addDays(formDate, 15),
      customerId: customerId || undefined,
      customerName: customerName.trim() || 'Prospective Customer',
      customerContact: customerContact.trim() || undefined,
      customerAddress: customerAddress.trim() || undefined,
      customerGst: customerGst.trim() || undefined,
      items: finalItems,
      subTotal: totals.subTotal,
      discountType,
      discountValue: Number(discountValue) || 0,
      discountAmount: totals.discountAmount,
      taxAmount: totals.taxAmount,
      totalAmount: totals.totalAmount,
      notes: notes.trim() || undefined,
      terms: terms.trim() || undefined,
      status: formStatus,
      convertedSaleId: existing?.convertedSaleId,
      convertedAt: existing?.convertedAt,
      createdBy: existing?.createdBy || data.currentUser?.username || data.currentUser?.id || 'System',
      createdAt: existing?.createdAt || new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    updateData((prev) => {
      const current = prev.quotations || [];
      const next = existing
        ? current.map((q) => (q.id === existing.id ? record : q))
        : [record, ...current];
      return { ...prev, quotations: next };
    });

    showNotice('ok', existing ? `Updated ${record.quotationNumber}` : `Created ${record.quotationNumber}`);
    if (openPreviewAfter) {
      setSelectedQuotation(record);
      setViewMode('preview');
    } else {
      setViewMode('list');
    }
  };

  const handleStatusChange = (q: Quotation, status: QuotationStatus) => {
    updateData((prev) => ({
      ...prev,
      quotations: (prev.quotations || []).map((row) =>
        row.id === q.id ? { ...row, status, updatedAt: new Date().toISOString() } : row
      ),
    }));
    if (selectedQuotation?.id === q.id) {
      setSelectedQuotation({ ...q, status });
    }
    showNotice('ok', `${q.quotationNumber} marked as ${status}.`);
  };

  const handleDelete = (q: Quotation) => {
    updateData((prev) => ({
      ...prev,
      quotations: (prev.quotations || []).filter((row) => row.id !== q.id),
    }));
    setConfirmDelete(null);
    if (selectedQuotation?.id === q.id) {
      setSelectedQuotation(null);
      setViewMode('list');
    }
    showNotice('ok', `Deleted ${q.quotationNumber}.`);
  };

  const handleConvertToBill = (q: Quotation) => {
    if (!onConvertToBill) return;
    handleStatusChange(q, 'Converted');
    onConvertToBill(q);
  };

  const filteredQuotations = useMemo(() => {
    const activeFilter = brandFilter === 'global' ? selectedBrandId : brandFilter;
    return quotations
      .filter((q) => activeFilter === 'all' || (q.brandId || 'amfp') === activeFilter)
      .filter((q) => statusFilter === 'All' || q.status === statusFilter)
      .filter((q) => {
        if (!searchTerm.trim()) return true;
        const s = searchTerm.toLowerCase().trim();
        return (
          q.quotationNumber.toLowerCase().includes(s) ||
          q.customerName.toLowerCase().includes(s) ||
          (q.customerContact || '').includes(s) ||
          q.items.some((it) => it.productName.toLowerCase().includes(s))
        );
      })
      .sort((a, b) => String(b.createdAt || b.date).localeCompare(String(a.createdAt || a.date)));
  }, [quotations, brandFilter, selectedBrandId, statusFilter, searchTerm]);

  const kpis = useMemo(() => {
    const active = filteredQuotations.filter((q) => q.status === 'Draft' || q.status === 'Sent' || q.status === 'Accepted');
    return {
      count: filteredQuotations.length,
      activeCount: active.length,
      activeValue: active.reduce((s, q) => s + Number(q.totalAmount || 0), 0),
      convertedCount: filteredQuotations.filter((q) => q.status === 'Converted').length,
    };
  }, [filteredQuotations]);

  const matchingCustomers = useMemo(() => {
    const q = customerName.toLowerCase().trim();
    const list = data.customers || [];
    if (!q) return list.slice(0, 8);
    return list.filter((c) => c.name.toLowerCase().includes(q) || (c.phone || '').includes(q)).slice(0, 8);
  }, [data.customers, customerName]);

  const matchingProducts = useMemo(() => {
    const q = productQuery.toLowerCase().trim();
    if (!q) return activeProducts.slice(0, 20);
    return activeProducts
      .filter(
        (p) =>
          p.name.toLowerCase().includes(q) ||
          (p.sku || '').toLowerCase().includes(q) ||
          (p.barcodeNumber || '').toLowerCase().includes(q)
      )
      .slice(0, 20);
  }, [activeProducts, productQuery]);

  // ========== PRINT PREVIEW MODE ==========
  if (viewMode === 'preview' && selectedQuotation) {
    const q = selectedQuotation;
    const isThermal = printSize === 'Thermal80' || printSize === 'Thermal58';
    const paperWidth = printSize === 'Thermal58' ? '58mm' : printSize === 'Thermal80' ? '80mm' : '210mm';
    const biz: any = q.businessSnapshot || getBrandSnapshot(q.brandId);
    const brandColor = data.templateSettings?.brandColor || '#312e81';
    const fontSize = printSize === 'Thermal58' ? 10 : printSize === 'Thermal80' ? 11.5 : 13;
    const upiUrl = biz?.upiId
      ? `upi://pay?pa=${encodeURIComponent(biz.upiId)}&pn=${encodeURIComponent(biz.name || 'Business')}&am=${Number(q.totalAmount || 0).toFixed(2)}&tr=${encodeURIComponent(q.quotationNumber)}&cu=INR&tn=${encodeURIComponent('Quote ' + q.quotationNumber)}`
      : '';

    return (
      <div className="space-y-5 animate-in fade-in duration-300">
        {notice && (
          <div className={`no-print p-3 rounded-2xl text-xs font-bold flex items-center justify-between ${notice.type === 'ok' ? 'bg-emerald-50 text-emerald-800 border border-emerald-200' : 'bg-rose-50 text-rose-800 border border-rose-200'}`}>
            <span>{notice.text}</span>
            <button onClick={() => setNotice(null)} className="font-black ml-2">✕</button>
          </div>
        )}

        {/* Toolbar */}
        <div className="no-print bg-white p-4 rounded-3xl border border-slate-200 shadow-xs flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <button
              onClick={() => setViewMode('list')}
              className="px-3.5 py-2 rounded-xl text-xs font-black uppercase tracking-wider bg-slate-100 hover:bg-slate-200 text-slate-700"
            >
              ← Back
            </button>
            <div>
              <h3 className="text-sm font-black text-slate-900">{q.quotationNumber}</h3>
              <span className={`inline-block mt-0.5 px-2 py-0.5 rounded-lg border text-[10px] font-black uppercase ${STATUS_BADGE[q.status]}`}>
                {q.status}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex bg-slate-100 p-1 rounded-xl border border-slate-200">
              {(['A4', 'Thermal80', 'Thermal58'] as PrintSize[]).map((mode) => (
                <button
                  key={mode}
                  onClick={() => setPrintSize(mode)}
                  className={`px-3 py-1 rounded-lg text-[10px] font-black uppercase ${
                    printSize === mode ? 'bg-white text-indigo-600 shadow-xs' : 'text-slate-500 hover:text-slate-900'
                  }`}
                >
                  {mode === 'A4' ? 'A4 Size' : mode === 'Thermal80' ? '80mm POS' : '58mm'}
                </button>
              ))}
            </div>

            <button
              onClick={() => printElement('quotation-print-engine', `Quotation ${q.quotationNumber}`)}
              className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-black uppercase tracking-wider flex items-center gap-1.5"
            >
              <IconPrint className="w-4 h-4" />
              <span>Print</span>
            </button>

            <button
              disabled={exporting}
              onClick={async () => {
                setExporting(true);
                const res = await shareOrSaveQuotation(q, biz, 'pdf');
                showNotice(res.success ? 'ok' : 'err', res.message);
                setExporting(false);
              }}
              className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-white text-xs font-black uppercase tracking-wider disabled:opacity-50"
            >
              📄 PDF
            </button>

            <button
              disabled={exporting}
              onClick={async () => {
                setExporting(true);
                const res = await shareOrSaveQuotation(q, biz, 'whatsapp');
                showNotice(res.success ? 'ok' : 'err', res.message);
                setExporting(false);
              }}
              className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black uppercase tracking-wider disabled:opacity-50"
            >
              💬 WhatsApp
            </button>

            {onConvertToBill && (
              <button
                onClick={() => handleConvertToBill(q)}
                className="px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-xs font-black uppercase tracking-wider"
              >
                → Convert to Bill
              </button>
            )}

            <button
              onClick={() => openEdit(q)}
              className="px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-300 text-xs font-black uppercase"
            >
              Edit
            </button>
          </div>
        </div>

        {/* Printable Document */}
        <div className="bg-slate-900/5 p-4 md:p-10 rounded-3xl border border-slate-200 flex justify-center overflow-auto">
          <div
            id="quotation-print-engine"
            className="bg-white shadow-2xl text-black shrink-0 max-w-full"
            style={{
              width: paperWidth,
              minHeight: printSize === 'A4' ? '297mm' : 'auto',
              fontSize: `${fontSize}px`,
              lineHeight: 1.35,
              fontFamily: isThermal ? 'monospace' : 'Inter, system-ui, sans-serif',
              overflow: 'visible',
              wordBreak: 'break-word',
            }}
          >
            <div className={isThermal ? 'p-2.5' : 'p-8'} style={{ border: `2px solid ${brandColor}` }}>
              {/* Brand Header */}
              <div className="text-center mb-4">
                {biz?.logo && (
                  <img
                    src={biz.logo}
                    alt="Brand Logo"
                    className="mx-auto mb-2 object-contain"
                    style={{ maxHeight: isThermal ? '42px' : '68px' }}
                  />
                )}
                <h1 className="font-black uppercase tracking-tight" style={{ fontSize: isThermal ? '1.35em' : '1.75em', color: brandColor }}>
                  {biz?.name || 'Business Name'}
                </h1>
                {biz?.legalEntity && biz.legalEntity !== biz.name && (
                  <p className="font-bold opacity-65" style={{ fontSize: '0.7em' }}>{biz.legalEntity}</p>
                )}
                {biz?.tagline && (
                  <p className="font-semibold uppercase tracking-widest opacity-75" style={{ fontSize: '0.68em' }}>{biz.tagline}</p>
                )}
                <div className="mt-1 opacity-85" style={{ fontSize: '0.72em' }}>
                  {biz?.address && <p>{biz.address}</p>}
                  <p>
                    {biz?.phone ? `Ph: ${biz.phone}` : ''}
                    {biz?.email ? ` | ${biz.email}` : ''}
                    {biz?.gst ? ` | GSTIN: ${biz.gst}` : ''}
                    {biz?.fssai ? ` | FSSAI: ${biz.fssai}` : ''}
                  </p>
                  {biz?.otherRegistrations && <p className="opacity-70">{biz.otherRegistrations}</p>}
                </div>

                <div
                  className="mt-3 py-1.5 px-3 text-white font-black uppercase tracking-[0.18em]"
                  style={{ backgroundColor: brandColor, fontSize: '0.85em' }}
                >
                  Quotation / Estimate
                </div>
                <p className="mt-1 font-black uppercase tracking-widest text-rose-700" style={{ fontSize: '0.62em' }}>
                  NOT A TAX INVOICE
                </p>
              </div>

              {/* Meta Grid */}
              <div className={`mb-5 pb-3 border-b border-slate-300 ${isThermal ? 'space-y-2' : 'flex justify-between gap-6'}`} style={{ fontSize: '0.82em' }}>
                <div className="flex-1">
                  <p className="uppercase font-black opacity-45" style={{ fontSize: '0.75em' }}>Prepared For</p>
                  <p className="font-black text-[1.15em]">{q.customerName}</p>
                  {q.customerContact && <p>Ph: {q.customerContact}</p>}
                  {q.customerAddress && <p className="opacity-80">{q.customerAddress}</p>}
                  {q.customerGst && <p className="font-mono font-bold">GSTIN: {q.customerGst}</p>}
                </div>
                <div className={isThermal ? 'text-left' : 'text-right'}>
                  <p className="uppercase font-black opacity-45" style={{ fontSize: '0.75em' }}>Quotation Details</p>
                  <p className="font-mono font-black">#{q.quotationNumber}</p>
                  <p>Date: <span className="font-bold">{formatDate(q.date)}</span></p>
                  <p>Valid Until: <span className="font-black text-indigo-900">{formatDate(q.validUntil)}</span></p>
                  <p className="opacity-75">Status: {q.status}</p>
                </div>
              </div>

              {/* Line Items Table */}
              <table className="w-full mb-5 border-collapse">
                <thead>
                  <tr
                    className="uppercase"
                    style={{
                      borderTop: `2px solid ${brandColor}`,
                      borderBottom: `2px solid ${brandColor}`,
                      fontSize: '0.72em',
                    }}
                  >
                    <th className="py-2 text-left">{isThermal ? 'Item' : '#  Item Description'}</th>
                    {!isThermal && <th className="py-2 text-center">HSN / GST</th>}
                    <th className="py-2 text-center">Qty</th>
                    <th className="py-2 text-right">Rate</th>
                    <th className="py-2 text-right">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 font-semibold" style={{ fontSize: '0.85em' }}>
                  {q.items.map((it, idx) => (
                    <tr key={it.id || idx}>
                      <td className="py-2 pr-2">
                        {!isThermal && <span className="opacity-45 mr-1.5">{idx + 1}.</span>}
                        <span className="uppercase font-bold">{it.productName}</span>
                        {!isThermal && it.sku && <div className="text-[0.72em] opacity-50">SKU: {it.sku}</div>}
                        {isThermal && it.gstPercent ? <div className="text-[0.72em] opacity-60">GST {it.gstPercent}%</div> : null}
                      </td>
                      {!isThermal && (
                        <td className="py-2 text-center text-[0.8em] opacity-75 whitespace-nowrap">
                          {it.hsnCode || '-'} {it.gstPercent ? `/ ${it.gstPercent}%` : ''}
                        </td>
                      )}
                      <td className="py-2 text-center whitespace-nowrap">
                        {it.quantity} {it.unit}
                      </td>
                      <td className="py-2 text-right whitespace-nowrap">₹{Number(it.rate).toLocaleString()}</td>
                      <td className="py-2 text-right whitespace-nowrap font-bold">
                        ₹{Number(it.total || calcLineSubtotal(it.quantity, it.rate, it.unit)).toLocaleString()}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>

              {/* Totals & Optional Payment Info */}
              <div className={`pt-3 border-t-2 ${isThermal ? 'space-y-3' : 'flex justify-between items-start gap-6'}`} style={{ borderColor: brandColor }}>
                {!isThermal ? (
                  <div className="flex-1 max-w-[290px] space-y-2.5 text-[0.74em]">
                    {(biz?.bankDetails?.accountNumber || biz?.bankAccount) && (
                      <div className="p-2.5 bg-slate-50 border border-slate-200 rounded-xl">
                        <p className="font-black uppercase text-slate-700 mb-1">Bank Details (For Confirmation)</p>
                        {biz?.bankDetails?.bankName && <p>{biz.bankDetails.bankName}</p>}
                        {biz?.bankDetails?.accountHolder && <p>Holder: {biz.bankDetails.accountHolder}</p>}
                        <p className="font-mono font-bold">A/C: {biz?.bankDetails?.accountNumber || biz?.bankAccount}</p>
                        {biz?.bankDetails?.ifsc && <p className="font-mono">IFSC: {biz.bankDetails.ifsc}</p>}
                      </div>
                    )}
                    {upiUrl ? (
                      <div className="inline-flex items-center gap-3 p-2.5 bg-slate-50 border border-slate-200 rounded-xl">
                        <QRCodeSVG value={upiUrl} size={64} level="M" />
                        <div>
                          <p className="font-black uppercase text-slate-800">Advance / Order UPI</p>
                          <p className="font-mono font-bold text-[0.9em]">{biz.upiId}</p>
                          <p className="opacity-60 text-[0.85em]">Optional order confirmation</p>
                        </div>
                      </div>
                    ) : biz?.upiQrImage ? (
                      <img src={biz.upiQrImage} alt="UPI QR" className="w-20 h-20 object-contain border border-slate-200 rounded-lg p-1 bg-white" />
                    ) : null}
                  </div>
                ) : null}

                <div className={isThermal ? 'w-full space-y-1' : 'w-64 space-y-1.5'} style={{ fontSize: '0.88em' }}>
                  <div className="flex justify-between">
                    <span className="opacity-65 uppercase font-bold">Subtotal</span>
                    <span className="font-bold">₹{q.subTotal.toLocaleString()}</span>
                  </div>
                  {q.discountAmount > 0 && (
                    <div className="flex justify-between text-emerald-700">
                      <span className="uppercase font-bold">
                        Discount {q.discountType === 'percent' && q.discountValue ? `(${q.discountValue}%)` : ''}
                      </span>
                      <span className="font-bold">-₹{q.discountAmount.toLocaleString()}</span>
                    </div>
                  )}
                  {q.taxAmount > 0 && (
                    <div className="flex justify-between">
                      <span className="opacity-65 uppercase font-bold">Est. GST / Tax</span>
                      <span className="font-bold">₹{q.taxAmount.toLocaleString()}</span>
                    </div>
                  )}
                  <div className="flex justify-between pt-2 border-t-2 border-black font-black" style={{ fontSize: '1.2em' }}>
                    <span>Est. Total</span>
                    <span>₹{q.totalAmount.toLocaleString()}</span>
                  </div>
                </div>
              </div>

              {/* Notes & Terms */}
              {(q.notes || q.terms) && (
                <div className="mt-5 pt-3 border-t border-dashed border-slate-300 space-y-2" style={{ fontSize: '0.75em' }}>
                  {q.notes && (
                    <div>
                      <span className="font-black uppercase opacity-60">Notes: </span>
                      <span>{q.notes}</span>
                    </div>
                  )}
                  {q.terms && (
                    <div className="opacity-75">
                      <span className="font-black uppercase">Terms & Conditions: </span>
                      <span>{q.terms}</span>
                    </div>
                  )}
                </div>
              )}

              {/* Signatures */}
              <div className="mt-10 flex justify-between items-end" style={{ fontSize: '0.72em' }}>
                <div className="text-center">
                  <div className="w-28 border-t border-slate-700 mb-1"></div>
                  <p className="font-black uppercase opacity-60">Customer Acceptance</p>
                </div>
                <div className="text-center">
                  {biz?.authorizedSignature && (
                    <img src={biz.authorizedSignature} alt="Authorized Signature" className="h-11 mx-auto mb-1 object-contain" />
                  )}
                  <div className="w-32 border-t border-slate-700 mb-1"></div>
                  <p className="font-black uppercase opacity-60">For {biz?.name || 'Company'}</p>
                </div>
              </div>

              {/* Footer */}
              <div className="mt-5 pt-2.5 border-t border-dotted border-slate-400 text-center opacity-60" style={{ fontSize: '0.68em' }}>
                <p className="font-bold">
                  {biz?.invoiceFooter || 'Thank you for your inquiry! We look forward to serving you.'}
                </p>
                <p className="mt-0.5 uppercase tracking-wider font-black">
                  This is a quotation / estimate only and NOT A TAX INVOICE.
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // ========== CREATE / EDIT FORM MODE ==========
  if (viewMode === 'form') {
    return (
      <form onSubmit={(e) => handleSave(e, false)} className="space-y-5 animate-in fade-in duration-300">
        {notice && (
          <div className={`p-3 rounded-2xl text-xs font-bold flex items-center justify-between ${notice.type === 'ok' ? 'bg-emerald-50 text-emerald-800 border border-emerald-200' : 'bg-rose-50 text-rose-800 border border-rose-200'}`}>
            <span>{notice.text}</span>
            <button type="button" onClick={() => setNotice(null)} className="font-black ml-2">✕</button>
          </div>
        )}

        <div className="bg-white rounded-3xl border border-slate-200 p-5 shadow-xs flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-black text-slate-900">
              {editingId ? 'Edit Quotation' : 'New Quotation / Estimate'}
            </h2>
            <p className="text-xs text-slate-500">
              Active Brand Header:{' '}
              <span className="font-black text-indigo-700">{activeBrand?.name || 'Default Business'}</span>{' '}
              {activeBrand?.config?.prefix ? `(${activeBrand.config.prefix}/QTN/...)` : ''}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setViewMode('list')}
              className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-black uppercase"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-white text-xs font-black uppercase"
            >
              Save Draft
            </button>
            <button
              type="button"
              onClick={(e) => handleSave(e, true)}
              className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-black uppercase"
            >
              Save & Print Preview
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          {/* Customer & Brand Card */}
          <div className="lg:col-span-2 bg-white rounded-3xl border border-slate-200 p-5 shadow-xs space-y-4">
            <h3 className="text-xs font-black uppercase tracking-widest text-slate-500">Customer & Brand Details</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="relative">
                <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">Customer / Prospect Name *</label>
                <input
                  type="text"
                  required
                  value={customerName}
                  onFocus={() => setShowCustomerDropdown(true)}
                  onChange={(e) => {
                    setCustomerName(e.target.value);
                    setCustomerId('');
                    setShowCustomerDropdown(true);
                  }}
                  placeholder="Search or enter customer name"
                  className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-bold outline-none focus:ring-2 focus:ring-indigo-500"
                />
                {showCustomerDropdown && matchingCustomers.length > 0 && (
                  <div className="absolute z-30 left-0 right-0 mt-1 bg-white border border-slate-200 rounded-xl shadow-xl max-h-48 overflow-auto">
                    {matchingCustomers.map((c) => (
                      <button
                        type="button"
                        key={c.id}
                        onClick={() => selectCustomer(c)}
                        className="w-full text-left px-3.5 py-2 hover:bg-indigo-50 text-xs flex justify-between items-center border-b border-slate-100 last:border-none"
                      >
                        <span className="font-bold text-slate-800">{c.name}</span>
                        <span className="text-slate-400 font-mono">{c.phone}</span>
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() => setShowCustomerDropdown(false)}
                      className="w-full text-center py-1.5 text-[10px] font-black text-slate-400 hover:text-slate-600 uppercase"
                    >
                      Close
                    </button>
                  </div>
                )}
              </div>

              <div>
                <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">Phone / WhatsApp</label>
                <input
                  type="tel"
                  value={customerContact}
                  onChange={(e) => setCustomerContact(e.target.value)}
                  placeholder="10-digit mobile number"
                  className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-bold outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div>
                <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">Customer Address</label>
                <input
                  type="text"
                  value={customerAddress}
                  onChange={(e) => setCustomerAddress(e.target.value)}
                  placeholder="City, State, Address"
                  className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-medium outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div>
                <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">Customer GSTIN (Optional)</label>
                <input
                  type="text"
                  value={customerGst}
                  onChange={(e) => setCustomerGst(e.target.value.toUpperCase())}
                  placeholder="27XXXXX0000X1Z5"
                  className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-mono font-bold uppercase outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
            </div>
          </div>

          {/* Quote Metadata */}
          <div className="bg-white rounded-3xl border border-slate-200 p-5 shadow-xs space-y-3">
            <h3 className="text-xs font-black uppercase tracking-widest text-slate-500">Quotation Settings</h3>
            <div>
              <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">Brand Header</label>
              <select
                value={selectedBrandForQuote}
                onChange={(e) => {
                  setSelectedBrandForQuote(e.target.value);
                  const b = getBrand(e.target.value);
                  if (b?.config?.invoiceTerms && !editingId) setTerms(b.config.invoiceTerms);
                }}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold"
              >
                {brands.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name} ({b.config?.prefix || 'QT'})
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">Quote Date</label>
                <input type="date" value={formDate} onChange={(e) => setFormDate(e.target.value)} className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold" />
              </div>
              <div>
                <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">Valid Until</label>
                <input type="date" value={formValidUntil} onChange={(e) => setFormValidUntil(e.target.value)} className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold" />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">Price Tier</label>
                <select value={priceTier} onChange={(e) => setPriceTier(e.target.value as PriceTier)} className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold">
                  <option value="Retail">Retail</option>
                  <option value="Wholesale">Wholesale</option>
                </select>
              </div>
              <div>
                <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">Status</label>
                <select value={formStatus} onChange={(e) => setFormStatus(e.target.value as QuotationStatus)} className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold">
                  {STATUS_OPTIONS.map((st) => (
                    <option key={st} value={st}>{st}</option>
                  ))}
                </select>
              </div>
            </div>
          </div>
        </div>

        {/* Items Table */}
        <div className="bg-white rounded-3xl border border-slate-200 p-5 shadow-xs space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-black uppercase tracking-widest text-slate-500">Quoted Items</h3>
            <button
              type="button"
              onClick={() => setItems((prev) => [...prev, makeBlankItem()])}
              className="px-3.5 py-2 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 text-xs font-black uppercase flex items-center gap-1"
            >
              <IconAdd className="w-4 h-4" /> Add Item
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-[10px] font-black uppercase text-slate-400">
                  <th className="py-2 text-left min-w-[220px]">Product / Description</th>
                  <th className="py-2 px-2 text-center w-20">Qty</th>
                  <th className="py-2 px-2 text-center w-24">Unit</th>
                  <th className="py-2 px-2 text-right w-28">Rate (₹)</th>
                  <th className="py-2 px-2 text-right w-20">GST %</th>
                  <th className="py-2 px-2 text-right w-28">Subtotal</th>
                  <th className="py-2 w-10"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {items.map((row, idx) => (
                  <tr key={row.id}>
                    <td className="py-2.5 pr-2 relative">
                      <input
                        type="text"
                        value={row.productName}
                        onFocus={() => {
                          setActiveProductRow(idx);
                          setProductQuery(row.productName);
                        }}
                        onChange={(e) => {
                          updateRow(idx, { productName: e.target.value, productId: undefined });
                          setActiveProductRow(idx);
                          setProductQuery(e.target.value);
                        }}
                        placeholder="Search catalog or type item name"
                        className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl font-bold outline-none focus:ring-2 focus:ring-indigo-500"
                      />
                      {row.brandId && (
                        <span className="inline-block mt-1 px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 text-[9px] font-black uppercase">
                          {getBrand(row.brandId)?.name || row.brandId}
                        </span>
                      )}
                      {activeProductRow === idx && matchingProducts.length > 0 && (
                        <div className="absolute z-40 left-0 right-2 mt-1 bg-white border border-slate-200 rounded-xl shadow-2xl max-h-52 overflow-auto">
                          {matchingProducts.map((p) => (
                            <button
                              type="button"
                              key={p.id}
                              onClick={() => selectProductForRow(idx, p)}
                              className="w-full text-left px-3 py-2 hover:bg-indigo-50 flex justify-between items-center border-b border-slate-100 last:border-none"
                            >
                              <div>
                                <div className="font-bold text-slate-800">{p.name}</div>
                                <div className="text-[10px] text-slate-400">
                                  {getBrand(p.brandId || 'amfp')?.name || 'Brand'} • Stock: {p.currentStock ?? 0} {p.unit}
                                </div>
                              </div>
                              <span className="font-mono font-black text-indigo-700">
                                ₹{priceTier === 'Wholesale' ? (p.wholesaleRate ?? p.defaultRate) : (p.retailPrice ?? p.defaultRate)}
                              </span>
                            </button>
                          ))}
                          <button
                            type="button"
                            onClick={() => setActiveProductRow(null)}
                            className="w-full py-1.5 text-[10px] font-black text-slate-400 uppercase"
                          >
                            Close
                          </button>
                        </div>
                      )}
                    </td>
                    <td className="py-2.5 px-2">
                      <input
                        type="number"
                        step="any"
                        min="0"
                        value={row.quantity}
                        onChange={(e) => updateRow(idx, { quantity: Number(e.target.value) })}
                        className="w-full px-2 py-2 bg-slate-50 border border-slate-200 rounded-xl text-center font-bold"
                      />
                    </td>
                    <td className="py-2.5 px-2">
                      <select
                        value={row.unit}
                        onChange={(e) => updateRow(idx, { unit: e.target.value })}
                        className="w-full px-2 py-2 bg-slate-50 border border-slate-200 rounded-xl font-bold"
                      >
                        {UNITS.map((u) => (
                          <option key={u} value={u}>{u}</option>
                        ))}
                      </select>
                    </td>
                    <td className="py-2.5 px-2">
                      <input
                        type="number"
                        step="any"
                        min="0"
                        value={row.rate}
                        onChange={(e) => updateRow(idx, { rate: Number(e.target.value) })}
                        className="w-full px-2 py-2 bg-slate-50 border border-slate-200 rounded-xl text-right font-mono font-bold"
                      />
                    </td>
                    <td className="py-2.5 px-2">
                      <input
                        type="number"
                        step="any"
                        min="0"
                        max="100"
                        value={row.gstPercent}
                        onChange={(e) => updateRow(idx, { gstPercent: Number(e.target.value) })}
                        className="w-full px-2 py-2 bg-slate-50 border border-slate-200 rounded-xl text-right font-mono font-bold"
                      />
                    </td>
                    <td className="py-2.5 px-2 text-right font-mono font-black text-slate-800 whitespace-nowrap">
                      ₹{totals.lineSubs[idx].toFixed(2)}
                    </td>
                    <td className="py-2.5 text-center">
                      {items.length > 1 && (
                        <button
                          type="button"
                          onClick={() => setItems((prev) => prev.filter((_, i) => i !== idx))}
                          className="p-1.5 text-rose-500 hover:bg-rose-50 rounded-lg"
                          title="Remove item"
                        >
                          <IconTrash className="w-4 h-4" />
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Notes, Terms & Summary */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          <div className="lg:col-span-2 bg-white rounded-3xl border border-slate-200 p-5 shadow-xs space-y-3">
            <div>
              <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">Notes / Delivery Timeline</label>
              <textarea
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="e.g. Delivery within 3 business days after order confirmation."
                className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
            <div>
              <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">Terms & Conditions</label>
              <textarea
                rows={2}
                value={terms}
                onChange={(e) => setTerms(e.target.value)}
                className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
          </div>

          <div className="bg-white rounded-3xl border border-slate-200 p-5 shadow-xs space-y-3">
            <h3 className="text-xs font-black uppercase tracking-widest text-slate-500">Estimate Summary</h3>
            <div className="flex items-center gap-2">
              <select
                value={discountType}
                onChange={(e) => setDiscountType(e.target.value as 'flat' | 'percent')}
                className="px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-bold"
              >
                <option value="flat">Discount ₹</option>
                <option value="percent">Discount %</option>
              </select>
              <input
                type="number"
                step="any"
                min="0"
                value={discountValue}
                onChange={(e) => setDiscountValue(Number(e.target.value))}
                className="flex-1 px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-right text-xs font-mono font-bold"
              />
            </div>
            <div className="space-y-1.5 text-xs pt-2 border-t border-slate-100">
              <div className="flex justify-between">
                <span className="text-slate-500 font-bold">Subtotal</span>
                <span className="font-mono font-bold">₹{totals.subTotal.toLocaleString()}</span>
              </div>
              {totals.discountAmount > 0 && (
                <div className="flex justify-between text-emerald-700">
                  <span className="font-bold">Discount</span>
                  <span className="font-mono font-bold">-₹{totals.discountAmount.toLocaleString()}</span>
                </div>
              )}
              <div className="flex justify-between">
                <span className="text-slate-500 font-bold">Est. GST / Tax</span>
                <span className="font-mono font-bold">₹{totals.taxAmount.toLocaleString()}</span>
              </div>
              <div className="flex justify-between pt-2 border-t-2 border-slate-900 text-base font-black text-slate-900">
                <span>Est. Total</span>
                <span className="font-mono">₹{totals.totalAmount.toLocaleString()}</span>
              </div>
            </div>
          </div>
        </div>
      </form>
    );
  }

  // ========== LIST MODE ==========
  return (
    <div className="space-y-5 animate-in fade-in duration-300">
      {notice && (
        <div className={`p-3 rounded-2xl text-xs font-bold flex items-center justify-between ${notice.type === 'ok' ? 'bg-emerald-50 text-emerald-800 border border-emerald-200' : 'bg-rose-50 text-rose-800 border border-rose-200'}`}>
          <span>{notice.text}</span>
          <button onClick={() => setNotice(null)} className="font-black ml-2">✕</button>
        </div>
      )}

      {/* Header */}
      <div className="bg-white p-5 rounded-3xl border border-slate-200 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-black text-slate-900 tracking-tight">Quotations & Estimates</h2>
          <p className="text-xs text-slate-500">Create multi-brand price quotes, print/PDF/WhatsApp share, and convert straight to billing.</p>
        </div>
        <button
          onClick={openCreate}
          className="px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-black uppercase tracking-wider shadow-sm flex items-center justify-center gap-1.5"
        >
          <IconAdd className="w-4 h-4" /> New Quotation
        </button>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white p-4 rounded-2xl border border-slate-200">
          <p className="text-[10px] font-black uppercase text-slate-400">Total Quotes</p>
          <p className="text-2xl font-black text-slate-900 mt-1">{kpis.count}</p>
        </div>
        <div className="bg-white p-4 rounded-2xl border border-slate-200">
          <p className="text-[10px] font-black uppercase text-indigo-500">Open / Active</p>
          <p className="text-2xl font-black text-indigo-700 mt-1">{kpis.activeCount}</p>
        </div>
        <div className="bg-white p-4 rounded-2xl border border-slate-200">
          <p className="text-[10px] font-black uppercase text-emerald-600">Pipeline Value</p>
          <p className="text-2xl font-black text-emerald-700 mt-1">₹{kpis.activeValue.toLocaleString()}</p>
        </div>
        <div className="bg-white p-4 rounded-2xl border border-slate-200">
          <p className="text-[10px] font-black uppercase text-purple-600">Converted</p>
          <p className="text-2xl font-black text-purple-700 mt-1">{kpis.convertedCount}</p>
        </div>
      </div>

      {/* Filters */}
      <div className="bg-white p-4 rounded-3xl border border-slate-200 shadow-xs flex flex-col md:flex-row gap-3">
        <div className="relative flex-1">
          <IconSearch className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Search by quote #, customer, phone, or item..."
            className="w-full pl-10 pr-4 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium outline-none focus:ring-2 focus:ring-indigo-500"
          />
        </div>
        <select
          value={brandFilter}
          onChange={(e) => setBrandFilter(e.target.value)}
          className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold"
        >
          <option value="global">Global Brand ({selectedBrandId === 'all' ? 'All' : getBrand(selectedBrandId)?.name})</option>
          <option value="all">All Brands</option>
          {brands.map((b) => (
            <option key={b.id} value={b.id}>{b.name}</option>
          ))}
        </select>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as any)}
          className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold"
        >
          <option value="All">All Statuses</option>
          {STATUS_OPTIONS.map((st) => (
            <option key={st} value={st}>{st}</option>
          ))}
        </select>
      </div>

      {/* Table */}
      <div className="bg-white rounded-3xl border border-slate-200 shadow-xs overflow-hidden">
        {filteredQuotations.length === 0 ? (
          <div className="p-12 text-center space-y-2">
            <p className="text-sm font-black text-slate-700">No quotations found</p>
            <p className="text-xs text-slate-400">Create a quotation to send branded estimates and print or share PDFs.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-[10px] font-black uppercase text-slate-500">
                <tr>
                  <th className="py-3 px-4 text-left">Quote #</th>
                  <th className="py-3 px-3 text-left">Brand</th>
                  <th className="py-3 px-3 text-left">Customer</th>
                  <th className="py-3 px-3 text-left">Date / Valid Until</th>
                  <th className="py-3 px-3 text-right">Est. Total</th>
                  <th className="py-3 px-3 text-center">Status</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredQuotations.map((q) => (
                  <tr key={q.id} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4 font-mono font-black text-slate-900 whitespace-nowrap">{q.quotationNumber}</td>
                    <td className="py-3 px-3">
                      <span className="px-2 py-0.5 rounded-lg bg-indigo-50 text-indigo-700 text-[10px] font-black uppercase">
                        {q.businessSnapshot?.name || getBrand(q.brandId || 'amfp')?.name || 'Brand'}
                      </span>
                    </td>
                    <td className="py-3 px-3">
                      <div className="font-bold text-slate-800">{q.customerName}</div>
                      {q.customerContact && <div className="text-[10px] text-slate-400 font-mono">{q.customerContact}</div>}
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap text-slate-600">
                      <div>{formatDate(q.date)}</div>
                      <div className="text-[10px] text-slate-400">Valid: {formatDate(q.validUntil)}</div>
                    </td>
                    <td className="py-3 px-3 text-right font-mono font-black text-slate-900 whitespace-nowrap">
                      ₹{Number(q.totalAmount || 0).toLocaleString()}
                    </td>
                    <td className="py-3 px-3 text-center">
                      <select
                        value={q.status}
                        onChange={(e) => handleStatusChange(q, e.target.value as QuotationStatus)}
                        className={`px-2 py-0.5 rounded-lg border text-[10px] font-black uppercase outline-none ${STATUS_BADGE[q.status]}`}
                      >
                        {STATUS_OPTIONS.map((st) => (
                          <option key={st} value={st}>{st}</option>
                        ))}
                      </select>
                    </td>
                    <td className="py-3 px-4">
                      <div className="flex items-center justify-end gap-1">
                        <button
                          onClick={() => {
                            setSelectedQuotation(q);
                            setViewMode('preview');
                          }}
                          className="p-1.5 rounded-lg bg-indigo-50 text-indigo-700 hover:bg-indigo-100"
                          title="Preview & Print Quotation"
                        >
                          <IconPrint className="w-4 h-4" />
                        </button>
                        {onConvertToBill && (
                          <button
                            onClick={() => handleConvertToBill(q)}
                            className="px-2 py-1 rounded-lg bg-amber-50 text-amber-800 hover:bg-amber-100 text-[10px] font-black uppercase"
                            title="Convert to Billing"
                          >
                            Bill
                          </button>
                        )}
                        <button
                          onClick={() => openEdit(q)}
                          className="p-1.5 rounded-lg bg-slate-100 text-slate-700 hover:bg-slate-200"
                          title="Edit"
                        >
                          <IconEdit className="w-4 h-4" />
                        </button>
                        <button
                          onClick={() => openDuplicate(q)}
                          className="p-1.5 rounded-lg bg-slate-100 text-slate-700 hover:bg-slate-200"
                          title="Duplicate"
                        >
                          <IconDuplicate className="w-4 h-4" />
                        </button>
                        <button
                          onClick={() => setConfirmDelete(q)}
                          className="p-1.5 rounded-lg bg-rose-50 text-rose-600 hover:bg-rose-100"
                          title="Delete"
                        >
                          <IconTrash className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Inline Delete Confirmation Modal */}
      {confirmDelete && (
        <div className="fixed inset-0 z-[200] bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl p-6 max-w-sm w-full shadow-2xl space-y-4">
            <h3 className="text-base font-black text-slate-900">Delete Quotation?</h3>
            <p className="text-xs text-slate-600">
              Remove <span className="font-mono font-bold">{confirmDelete.quotationNumber}</span> for{' '}
              <span className="font-bold">{confirmDelete.customerName}</span>? This cannot be undone.
            </p>
            <div className="flex justify-end gap-2">
              <button onClick={() => setConfirmDelete(null)} className="px-4 py-2 rounded-xl bg-slate-100 text-slate-700 text-xs font-bold">
                Cancel
              </button>
              <button onClick={() => handleDelete(confirmDelete)} className="px-4 py-2 rounded-xl bg-rose-600 text-white text-xs font-black">
                Delete
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default Quotations;
