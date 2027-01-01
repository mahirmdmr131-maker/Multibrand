import React, { useState, useMemo, useRef } from 'react';
import { AppData, Product } from '../types';
import {
  generateProductCodes,
  generateBarcode,
  generateQRCode,
  isBarcodeUnique,
  generateUniqueBarcodeNumber
} from '../utils/codeGenerator';
import jsPDF from 'jspdf';
import { saveOrDownloadBlob } from '../utils/fileSaver';
import { BarcodeScanner } from './BarcodeScanner';

interface BarcodeManagerProps {
  data: AppData;
  updateData: (updater: ((prev: AppData) => AppData) | Partial<AppData>) => void;
}

type SheetLayoutType = 'A4_24' | 'A4_40' | 'A4_65' | 'SINGLE' | 'CUSTOM';

interface PrintConfig {
  layout: SheetLayoutType;
  cols: number;
  rows: number;
  showName: boolean;
  showBarcode: boolean;
  showQR: boolean;
  showSKU: boolean;
  showPrice: boolean;
  showBatch: boolean;
  batchNumber: string;
  showCompany: boolean;
  showGridLines: boolean;
  customWidthMm: number;
  customHeightMm: number;
  marginTopMm: number;
  marginBottomMm: number;
  paperWidthMm: number;
  paperHeightMm: number;
  marginLeftMm: number;
  marginRightMm: number;
  gapXMm: number;
  gapYMm: number;
}

export const BarcodeManager: React.FC<BarcodeManagerProps> = ({ data, updateData }) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [qrFormat, setQrFormat] = useState<'JSON' | 'URL' | 'BATCH' | 'TEXT'>('JSON');
  const [qrUrlBase, setQrUrlBase] = useState('https://example.com/p/');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [labelQuantities, setLabelQuantities] = useState<Record<string, number>>({});
  const [isPrintModalOpen, setIsPrintModalOpen] = useState(false);
  const [showScanner, setShowScanner] = useState(false);
  const [isBulkScan, setIsBulkScan] = useState(false);

  // Manual editing state
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [editBarcodeNum, setEditBarcodeNum] = useState('');
  const [editBarcodeType, setEditBarcodeType] = useState('Code 128');
  const [editError, setEditError] = useState<string | null>(null);

  // Print Settings
  const [config, setConfig] = useState<PrintConfig>({
    layout: 'A4_24',
    paperWidthMm: 210,
    paperHeightMm: 297,
    cols: 3,
    rows: 8,
    showName: true,
    showBarcode: true,
    showQR: true,
    showSKU: true,
    showPrice: true,
    showBatch: false,
    batchNumber: 'BATCH-001',
    showCompany: true,
    showGridLines: true,
    customWidthMm: 63.5,
    customHeightMm: 33.9,
    marginTopMm: 12.7,
    marginBottomMm: 12.7,
    marginLeftMm: 12.7,
    marginRightMm: 12.7,
    gapXMm: 2.5,
    gapYMm: 2.5,
  });

  const printRef = useRef<HTMLDivElement>(null);

  const filteredProducts = useMemo(() => {
    const q = searchTerm.toLowerCase().trim();
    if (!q) return data.products;
    return data.products.filter(
      p =>
        p.name.toLowerCase().includes(q) ||
        (p.code && p.code.toLowerCase().includes(q)) ||
        (p.barcodeNumber && p.barcodeNumber.toLowerCase().includes(q))
    );
  }, [data.products, searchTerm]);

  const toggleSelect = (id: string) => {
    setSelectedIds(prev =>
      prev.includes(id) ? prev.filter(i => i !== id) : [...prev, id]
    );
  };

  const selectAll = () => {
    setSelectedIds(filteredProducts.map(p => p.id));
  };

  const deselectAll = () => {
    setSelectedIds([]);
  };

  const updateQuantity = (id: string, qty: number) => {
    setLabelQuantities(prev => ({ ...prev, [id]: Math.max(1, qty) }));
  };

  const setQtyFromStock = () => {
    const newQtys: Record<string, number> = {};
    data.products.forEach(p => {
      newQtys[p.id] = Math.max(1, p.currentStock || 1);
    });
    setLabelQuantities(newQtys);
  };

  const handleScanResult = (code: string) => {
    if (!isBulkScan) {
      setShowScanner(false);
    }
    
    let targetCode = code.trim();
    let productIdFromQr = '';

    try {
      if (targetCode.startsWith('{') && targetCode.endsWith('}')) {
        const parsed = JSON.parse(targetCode);
        if (parsed.id) productIdFromQr = parsed.id;
        if (parsed.barcode) targetCode = parsed.barcode;
      }
    } catch (e) {
      // Not JSON, treat as raw code
    }

    const foundProduct = data.products.find(
      p =>
        (productIdFromQr && p.id === productIdFromQr) ||
        (p.barcodeNumber && p.barcodeNumber.trim().toLowerCase() === targetCode.toLowerCase()) ||
        (p.code && p.code.trim().toLowerCase() === targetCode.toLowerCase()) ||
        (false)
    );

    if (foundProduct) {
      if (!selectedIds.includes(foundProduct.id)) {
        setSelectedIds(prev => [...prev, foundProduct.id]);
        setLabelQuantities(prev => ({ ...prev, [foundProduct.id]: 1 }));
      } else if (isBulkScan) {
        setLabelQuantities(prev => ({ ...prev, [foundProduct.id]: (prev[foundProduct.id] || 1) + 1 }));
      }
      
      // Play a tiny beep using Web Audio API for feedback
      try {
        const AudioContext = window.AudioContext || (window as any).webkitAudioContext;
        if (AudioContext) {
          const ctx = new AudioContext();
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.frequency.value = 800;
          gain.gain.setValueAtTime(0.1, ctx.currentTime);
          gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.1);
          osc.start();
          osc.stop(ctx.currentTime + 0.1);
        }
      } catch (e) {
        console.warn("Could not play beep");
      }
    } else if (!isBulkScan) {
      alert(`Product with barcode ${targetCode} not found.`);
    }
  };

  const handleBulkGenerate = async (missingOnly: boolean) => {
    const targets = selectedIds.length > 0
      ? data.products.filter(p => selectedIds.includes(p.id))
      : data.products;

    if (targets.length === 0) {
      alert("No products selected.");
      return;
    }

    const updated = await Promise.all(
      data.products.map(async p => {
        const isTarget = targets.some(t => t.id === p.id);
        if (!isTarget) return p;

        if (missingOnly && p.barcodeData && p.qrCodeData && p.barcodeNumber) {
          return p;
        }

        const codes = await generateProductCodes(p, data.products, qrFormat, qrUrlBase);
        return { ...p, ...codes };
      })
    );

    updateData(prev => ({ ...prev, products: updated }));
    alert(`Successfully generated barcodes & QR codes for ${targets.length} product(s).`);
  };

  const openEditModal = (p: Product) => {
    setEditingProduct(p);
    setEditBarcodeNum(p.barcodeNumber || '');
    setEditBarcodeType(p.barcodeType || 'Code 128');
    setEditError(null);
  };

  const saveManualBarcode = async () => {
    if (!editingProduct) return;
    const cleanNum = editBarcodeNum.trim();

    if (cleanNum && !isBarcodeUnique(cleanNum, data.products, editingProduct.id)) {
      setEditError("This barcode number is already assigned to another product!");
      return;
    }

    const updatedProductForCode = {
      ...editingProduct,
      barcodeNumber: cleanNum,
      barcodeType: editBarcodeType,
    };

    const codes = await generateProductCodes(updatedProductForCode, data.products, qrFormat, qrUrlBase);

    updateData(prev => ({
      ...prev,
      products: prev.products.map(p =>
        p.id === editingProduct.id ? { ...p, ...codes } : p
      ),
    }));

    setEditingProduct(null);
  };

  const handleAutoGenerateSingle = async () => {
    if (!editingProduct) return;
    const uniqueNum = generateUniqueBarcodeNumber(data.products, editBarcodeType);
    setEditBarcodeNum(uniqueNum);
    setEditError(null);
  };

  // Layout helper parameters
  const layoutDetails = useMemo(() => {
    let base;
    switch (config.layout) {
      case 'A4_24':
        base = { cols: 3, rows: 8, perPage: 24, labelWidthMm: 63.5, labelHeightMm: 33.9 };
        break;
      case 'A4_40':
        base = { cols: 4, rows: 10, perPage: 40, labelWidthMm: 48.5, labelHeightMm: 25.4 };
        break;
      case 'A4_65':
        base = { cols: 5, rows: 13, perPage: 65, labelWidthMm: 38.0, labelHeightMm: 21.2 };
        break;
      case 'SINGLE':
        base = { cols: 1, rows: 1, perPage: 1, labelWidthMm: 50.0, labelHeightMm: 25.0 };
        break;
      case 'CUSTOM':
      default:
        base = {
          cols: config.cols,
          rows: config.rows,
          perPage: config.cols * config.rows,
          labelWidthMm: config.customWidthMm,
          labelHeightMm: config.customHeightMm
        };
        break;
    }
    
    // Calculate defaults for non-custom if not strictly CUSTOM, but let's just 
    // compute margins based on the page size and gaps if CUSTOM, 
    // or just use centered for others.
    return { ...base };
  }, [config]);

  // Flatten selected products into array of label items based on print quantities
  const labelItemsToPrint = useMemo(() => {
    const items: Product[] = [];
    const productsToPrint = selectedIds.length > 0
      ? data.products.filter(p => selectedIds.includes(p.id))
      : data.products;

    productsToPrint.forEach(p => {
      const count = labelQuantities[p.id] || 1;
      for (let i = 0; i < count; i++) {
        items.push(p);
      }
    });
    return items;
  }, [data.products, selectedIds, labelQuantities]);

  const handleExportPDF = async () => {
    if (labelItemsToPrint.length === 0) {
      alert("No labels selected for printing.");
      return;
    }

    const doc = new jsPDF({
      orientation: 'portrait',
      unit: 'mm',
      format: config.layout === 'SINGLE' ? [50, 25] : 'a4',
    });

    const pageWidth = doc.internal.pageSize.getWidth();
    const pageHeight = doc.internal.pageSize.getHeight();

    const { cols, rows, perPage, labelWidthMm, labelHeightMm } = layoutDetails;

    // Use custom margins and gaps if CUSTOM layout, otherwise center perfectly without gaps
    const gapX = config.layout === 'CUSTOM' ? config.gapXMm : 0;
    const gapY = config.layout === 'CUSTOM' ? config.gapYMm : 0;
    const marginX = config.layout === 'CUSTOM' ? config.marginLeftMm : (pageWidth - cols * labelWidthMm) / 2;
    const marginY = config.layout === 'CUSTOM' ? config.marginTopMm : (pageHeight - rows * labelHeightMm) / 2;

    let itemIndex = 0;

    while (itemIndex < labelItemsToPrint.length) {
      if (itemIndex > 0) doc.addPage();

      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          if (itemIndex >= labelItemsToPrint.length) break;

          const p = labelItemsToPrint[itemIndex];
          const x = marginX + c * (labelWidthMm + gapX);
          const y = marginY + r * (labelHeightMm + gapY);

          // Label outer box
          doc.setDrawColor(220, 220, 220);
          doc.rect(x, y, labelWidthMm, labelHeightMm);

          let currentY = y + 3;

          // Company Name
          if (config.showCompany && data.business?.name) {
            doc.setFontSize(7);
            doc.setFont('helvetica', 'bold');
            doc.setTextColor(100, 100, 100);
            doc.text(data.business.name.toUpperCase(), x + labelWidthMm / 2, currentY, { align: 'center' });
            currentY += 3;
          }

          // Product Name
          if (config.showName) {
            doc.setFontSize(8);
            doc.setFont('helvetica', 'bold');
            doc.setTextColor(20, 20, 20);
            const truncatedName = p.name.length > 22 ? p.name.substring(0, 22) + '...' : p.name;
            doc.text(truncatedName, x + labelWidthMm / 2, currentY, { align: 'center' });
            currentY += 3.5;
          }

          // Price & SKU
          if (config.showPrice || config.showSKU) {
            doc.setFontSize(7);
            doc.setFont('helvetica', 'bold');
            doc.setTextColor(70, 70, 70);
            const priceText = config.showPrice ? `Rate: Rs.${p.defaultRate}` : '';
            const skuText = config.showSKU ? `SKU: ${p.code || p.id.substring(0, 6)}` : '';
            const line = [skuText, priceText].filter(Boolean).join(' | ');
            doc.text(line, x + labelWidthMm / 2, currentY, { align: 'center' });
            currentY += 3.5;
          }

          // Barcode Image / QR Code Image
          const imgWidth = labelWidthMm - 8;
          const imgHeight = Math.min(12, labelHeightMm - (currentY - y) - 4);

          if (config.showBarcode && p.barcodeData && imgHeight > 4) {
            try {
              doc.addImage(p.barcodeData, 'PNG', x + 4, currentY, imgWidth, imgHeight);
            } catch (e) {
              console.warn("Could not add barcode image to PDF", e);
            }
          } else if (config.showQR && p.qrCodeData && imgHeight > 4) {
            try {
              const qrDim = Math.min(imgHeight, 14);
              doc.addImage(p.qrCodeData, 'PNG', x + (labelWidthMm - qrDim) / 2, currentY, qrDim, qrDim);
            } catch (e) {
              console.warn("Could not add QR image to PDF", e);
            }
          }

          itemIndex++;
        }
      }
    }

    const pdfBlob = doc.output('blob');
    saveOrDownloadBlob(`barcodes_labels_${Date.now()}.pdf`, pdfBlob);
  };

  const handleBrowserPrint = () => {
    import('../utils/printer').then(({ printElement }) => {
      printElement('print-grid', 'Barcodes');
    }).catch(() => {
      window.print();
    });
  };

  const printPages = useMemo(() => {
    const pages = [];
    for (let i = 0; i < labelItemsToPrint.length; i += layoutDetails.perPage) {
      pages.push(labelItemsToPrint.slice(i, i + layoutDetails.perPage));
    }
    return pages.length > 0 ? pages : [[]];
  }, [labelItemsToPrint, layoutDetails.perPage]);

  return (
    <div className="p-6 bg-slate-50 min-h-screen space-y-6">
      {/* Header Bar */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-white p-6 rounded-3xl border border-slate-200 shadow-sm no-print">
        <div>
          <h2 className="text-2xl font-black text-slate-800 tracking-tight flex items-center gap-3">
            <svg className="w-8 h-8 text-indigo-600" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v1m6 11h2m-6 0h-2v4m0-11v3m0 0h3m-3 0H9m-3 0h3m-3 0h3m-6 6h6m-6 6h6" />
            </svg>
            Barcode & QR Code Management
          </h2>
          <p className="text-xs text-slate-500 font-medium mt-1">
            Generate, validate, customize, and print barcode/QR labels for A4 sheets and thermal printers.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <label className="flex items-center gap-2 cursor-pointer bg-slate-100 px-3 py-2 rounded-xl hover:bg-slate-200 transition-colors">
            <input 
              type="checkbox" 
              checked={isBulkScan}
              onChange={(e) => setIsBulkScan(e.target.checked)}
              className="rounded text-indigo-600 focus:ring-indigo-500 w-4 h-4"
            />
            <span className="text-xs font-bold text-slate-700">Bulk Scan</span>
          </label>
          <button
            onClick={() => setShowScanner(true)}
            className="px-4 py-2.5 rounded-2xl font-bold text-xs bg-slate-800 text-white shadow-md hover:bg-slate-700 transition-all flex items-center gap-2"
          >
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 4a1 1 0 011-1h4a1 1 0 011 1v4a1 1 0 01-1 1H4a1 1 0 01-1-1V4zm0 15a1 1 0 011-1h4a1 1 0 011 1v4a1 1 0 01-1 1H4a1 1 0 01-1-1v-4zm15 0a1 1 0 011-1h4a1 1 0 011 1v4a1 1 0 01-1 1h-4a1 1 0 01-1-1v-4zm0-15a1 1 0 011-1h4a1 1 0 011 1v4a1 1 0 01-1 1h-4a1 1 0 01-1-1V4z" />
            </svg>
            Scan Item
          </button>
          <button
            onClick={() => setIsPrintModalOpen(true)}
            className="px-5 py-2.5 rounded-2xl font-bold text-xs bg-indigo-600 text-white shadow-md hover:bg-indigo-700 transition-all flex items-center gap-2"
          >
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 17h2a2 2 0 002-2v-4a2 2 0 00-2-2H5a2 2 0 00-2 2v4a2 2 0 002 2h2m2 4h6a2 2 0 002-2v-4a2 2 0 00-2-2H9a2 2 0 00-2 2v4a2 2 0 002 2zm8-12V5a2 2 0 00-2-2H9a2 2 0 00-2 2v4h10z" />
            </svg>
            Print Preview ({labelItemsToPrint.length} selected)
          </button>
        </div>
      </div>

      {
        <div className="space-y-6 no-print">
          {/* Action Toolbar */}
          <div className="bg-white p-4 rounded-2xl border border-slate-200 flex flex-col md:flex-row md:items-center gap-4">
            <div className="flex-1">
              <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1">
                QR Code Payload Format
              </label>
              <select
                value={qrFormat}
                onChange={e => setQrFormat(e.target.value as any)}
                className="w-full md:w-64 p-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold outline-none"
              >
                <option value="JSON">Standard JSON (Product Details)</option>
                <option value="URL">Product URL Link</option>
                <option value="BATCH">Latest Batch Info</option>
                <option value="TEXT">Simple Text (Name & SKU)</option>
              </select>
            </div>
            {qrFormat === 'URL' && (
              <div className="flex-1">
                <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1">
                  Base URL (e.g. yourstore.com/p/)
                </label>
                <input
                  type="text"
                  value={qrUrlBase}
                  onChange={e => setQrUrlBase(e.target.value)}
                  className="w-full p-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold outline-none"
                />
              </div>
            )}
          </div>
          
          <div className="flex flex-col md:flex-row justify-between items-center gap-4 bg-white p-4 rounded-2xl border border-slate-200">
            <div className="relative w-full md:w-80">
              <input
                type="text"
                placeholder="Search products or barcodes..."
                value={searchTerm}
                onChange={e => setSearchTerm(e.target.value)}
                className="w-full pl-10 pr-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold outline-none focus:ring-2 focus:ring-indigo-500"
              />
              <svg className="w-4 h-4 text-slate-400 absolute left-3 top-3" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
              </svg>
            </div>

            <div className="flex flex-wrap items-center gap-2 w-full md:w-auto">
              <button
                onClick={selectAll}
                className="px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-xl text-xs"
              >
                Select All ({filteredProducts.length})
              </button>
              {selectedIds.length > 0 && (
                <button
                  onClick={deselectAll}
                  className="px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-500 font-bold rounded-xl text-xs"
                >
                  Clear Selection
                </button>
              )}
              <button
                onClick={() => handleBulkGenerate(true)}
                className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-xl text-xs shadow-sm"
              >
                Generate Missing Codes
              </button>
              <button
                onClick={() => handleBulkGenerate(false)}
                className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-xl text-xs shadow-sm"
              >
                Regenerate Selected
              </button>
            </div>
          </div>

          {/* Product Codes Table */}
          <div className="bg-white rounded-3xl border border-slate-200 overflow-hidden shadow-sm">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-100/70 border-b border-slate-200 text-slate-500 font-black uppercase text-[10px] tracking-wider">
                    <th className="p-4 w-12 text-center">
                      <input
                        type="checkbox"
                        checked={selectedIds.length === filteredProducts.length && filteredProducts.length > 0}
                        onChange={selectedIds.length === filteredProducts.length ? deselectAll : selectAll}
                        className="rounded"
                      />
                    </th>
                    <th className="p-4">Product Info</th>
                    <th className="p-4">Barcode Number</th>
                    <th className="p-4">Format</th>
                    <th className="p-4 text-center">Barcode Preview</th>
                    <th className="p-4 text-center">QR Code</th>
                    <th className="p-4 text-center">Print Qty</th>
                    <th className="p-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-medium">
                  {filteredProducts.map(product => {
                    const isSelected = selectedIds.includes(product.id);
                    return (
                      <tr key={product.id} className={`hover:bg-slate-50/80 transition-colors ${isSelected ? 'bg-indigo-50/30' : ''}`}>
                        <td className="p-4 text-center">
                          <input
                            type="checkbox"
                            checked={isSelected}
                            onChange={() => toggleSelect(product.id)}
                            className="rounded"
                          />
                        </td>
                        <td className="p-4">
                          <p className="font-bold text-slate-800 text-sm">{product.name}</p>
                          <p className="text-[10px] text-slate-400 font-bold uppercase">SKU: {product.code || product.id.substring(0, 6)} | Rate: ₹{product.defaultRate}</p>
                        </td>
                        <td className="p-4">
                          <span className="font-mono bg-slate-100 px-2.5 py-1 rounded-lg text-slate-700 font-bold text-xs">
                            {product.barcodeNumber || 'Not Generated'}
                          </span>
                        </td>
                        <td className="p-4">
                          <span className="text-slate-600 font-bold uppercase text-[10px] bg-slate-100 px-2 py-0.5 rounded">
                            {product.barcodeType || 'Code 128'}
                          </span>
                        </td>
                        <td className="p-4 text-center">
                          {product.barcodeData ? (
                            <img src={product.barcodeData} alt="Barcode" className="h-10 mx-auto object-contain" />
                          ) : (
                            <span className="text-rose-500 font-bold text-[10px]">Missing Barcode</span>
                          )}
                        </td>
                        <td className="p-4 text-center">
                          {product.qrCodeData ? (
                            <img src={product.qrCodeData} alt="QR" className="w-10 h-10 mx-auto object-contain" />
                          ) : (
                            <span className="text-rose-500 font-bold text-[10px]">Missing QR</span>
                          )}
                        </td>
                        <td className="p-4 text-center">
                          <input
                            type="number"
                            min="1"
                            value={labelQuantities[product.id] || 1}
                            onChange={e => updateQuantity(product.id, parseInt(e.target.value) || 1)}
                            className="w-16 p-1.5 border border-slate-200 rounded-lg text-center font-bold text-xs"
                          />
                        </td>
                        <td className="p-4 text-right space-x-2">
                          <button
                            onClick={() => openEditModal(product)}
                            className="px-2.5 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg font-bold text-[11px]"
                          >
                            Edit Code
                          </button>
                          <button
                            onClick={() => {
                              setSelectedIds([product.id]);
                              setLabelQuantities({ [product.id]: layoutDetails.perPage });
                              setIsPrintModalOpen(true);
                            }}
                            className="px-2.5 py-1.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 rounded-lg font-bold text-[11px] ml-2"
                          >
                            Fill Sheet
                          </button>

                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      }

      {isPrintModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-sm">
          <div className="bg-white rounded-3xl shadow-2xl w-full max-w-7xl max-h-[95vh] flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-200">
            <div className="flex items-center justify-between p-6 border-b border-slate-100 bg-slate-50 shrink-0">
              <h2 className="text-xl font-black text-slate-800 flex items-center gap-2">
                <svg className="w-6 h-6 text-indigo-600" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 17h2a2 2 0 002-2v-4a2 2 0 00-2-2H5a2 2 0 00-2 2v4a2 2 0 002 2h2m2 4h6a2 2 0 002-2v-4a2 2 0 00-2-2H9a2 2 0 00-2 2v4a2 2 0 002 2zm8-12V5a2 2 0 00-2-2H9a2 2 0 00-2 2v4h10z" />
                </svg>
                Print Preview Studio
              </h2>
              <button onClick={() => setIsPrintModalOpen(false)} className="p-2 hover:bg-slate-200 rounded-full transition-colors text-slate-500">
                <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" /></svg>
              </button>
            </div>
            <div className="p-6 overflow-y-auto flex-1">
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Controls Panel */}
          <div className="bg-white p-6 rounded-3xl border border-slate-200 space-y-6 no-print">
            <h3 className="font-black text-slate-800 text-lg border-b border-slate-100 pb-3">Label Settings</h3>

            {/* Layout Preset */}
            <div>
              <label className="block text-xs font-black text-slate-500 uppercase tracking-wider mb-2">
                Sheet Layout Preset
              </label>
              <select
                value={config.layout}
                onChange={e => setConfig({ ...config, layout: e.target.value as SheetLayoutType })}
                className="w-full p-3 border border-slate-200 rounded-2xl font-bold text-xs text-slate-800 outline-none"
              >
                <option value="A4_24">A4 Sheet - 24 Labels (3 x 8 Grid)</option>
                <option value="A4_40">A4 Sheet - 40 Labels (4 x 10 Grid)</option>
                <option value="A4_65">A4 Sheet - 65 Labels (5 x 13 Grid)</option>
                <option value="SINGLE">Single Sticker / Thermal Label (50mm x 25mm)</option>
                <option value="CUSTOM">Custom Grid Layout</option>
              </select>
            </div>

            {config.layout === 'CUSTOM' && (
              <div className="flex flex-col gap-3 p-4 bg-slate-50 border border-slate-200 rounded-2xl">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[10px] font-bold text-slate-500">Columns</label>
                    <input
                      type="number"
                      min="1"
                      max="20"
                      value={config.cols}
                      onChange={e => setConfig({ ...config, cols: parseInt(e.target.value) || 1 })}
                      className="w-full p-2 border border-slate-200 rounded-xl font-bold text-xs outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-500">Rows</label>
                    <input
                      type="number"
                      min="1"
                      max="30"
                      value={config.rows}
                      onChange={e => setConfig({ ...config, rows: parseInt(e.target.value) || 1 })}
                      className="w-full p-2 border border-slate-200 rounded-xl font-bold text-xs outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-500">Label Width (mm)</label>
                    <input
                      type="number"
                      min="10"
                      max="210"
                      value={config.customWidthMm}
                      onChange={e => setConfig({ ...config, customWidthMm: parseInt(e.target.value) || 50 })}
                      className="w-full p-2 border border-slate-200 rounded-xl font-bold text-xs outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-500">Label Height (mm)</label>
                    <input
                      type="number"
                      min="10"
                      max="297"
                      value={config.customHeightMm}
                      onChange={e => setConfig({ ...config, customHeightMm: parseInt(e.target.value) || 25 })}
                      className="w-full p-2 border border-slate-200 rounded-xl font-bold text-xs outline-none"
                    />
                  </div>
                </div>
                
                                <div className="grid grid-cols-2 gap-3 border-t border-slate-200 pt-3">
                  <div>
                    <label className="block text-[10px] font-bold text-slate-500">Paper Width (mm)</label>
                    <input
                      type="number"
                      min="50"
                      max="1000"
                      value={config.paperWidthMm}
                      onChange={e => setConfig({ ...config, paperWidthMm: parseInt(e.target.value) || 210 })}
                      className="w-full p-2 border border-slate-200 rounded-xl font-bold text-xs outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-500">Paper Height (mm)</label>
                    <input
                      type="number"
                      min="50"
                      max="1000"
                      value={config.paperHeightMm}
                      onChange={e => setConfig({ ...config, paperHeightMm: parseInt(e.target.value) || 297 })}
                      className="w-full p-2 border border-slate-200 rounded-xl font-bold text-xs outline-none"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3 border-t border-slate-200 pt-3">
                  <div>
                    <label className="block text-[10px] font-bold text-slate-500">Margin Top (mm)</label>
                    <input
                      type="number"
                      min="0"
                      step="0.1"
                      value={config.marginTopMm}
                      onChange={e => setConfig({ ...config, marginTopMm: parseFloat(e.target.value) || 0 })}
                      className="w-full p-2 border border-slate-200 rounded-xl font-bold text-xs outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-500">Margin Left (mm)</label>
                    <input
                      type="number"
                      min="0"
                      step="0.1"
                      value={config.marginLeftMm}
                      onChange={e => setConfig({ ...config, marginLeftMm: parseFloat(e.target.value) || 0 })}
                      className="w-full p-2 border border-slate-200 rounded-xl font-bold text-xs outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-500">Gap X (mm)</label>
                    <input
                      type="number"
                      min="0"
                      step="0.1"
                      value={config.gapXMm}
                      onChange={e => setConfig({ ...config, gapXMm: parseFloat(e.target.value) || 0 })}
                      className="w-full p-2 border border-slate-200 rounded-xl font-bold text-xs outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-500">Gap Y (mm)</label>
                    <input
                      type="number"
                      min="0"
                      step="0.1"
                      value={config.gapYMm}
                      onChange={e => setConfig({ ...config, gapYMm: parseFloat(e.target.value) || 0 })}
                      className="w-full p-2 border border-slate-200 rounded-xl font-bold text-xs outline-none"
                    />
                  </div>
                </div>
              </div>
            )}

            {/* Content Toggles */}
            <div className="space-y-3">
              <label className="block text-xs font-black text-slate-500 uppercase tracking-wider">
                Include on Label
              </label>
              <div className="grid grid-cols-2 gap-2 text-xs font-bold text-slate-700">
                <label className="flex items-center gap-2 cursor-pointer bg-slate-50 p-2.5 rounded-xl border border-slate-100">
                  <input
                    type="checkbox"
                    checked={config.showName}
                    onChange={e => setConfig({ ...config, showName: e.target.checked })}
                    className="rounded"
                  />
                  Product Name
                </label>
                <label className="flex items-center gap-2 cursor-pointer bg-slate-50 p-2.5 rounded-xl border border-slate-100">
                  <input
                    type="checkbox"
                    checked={config.showBarcode}
                    onChange={e => setConfig({ ...config, showBarcode: e.target.checked })}
                    className="rounded"
                  />
                  Barcode Image
                </label>
                <label className="flex items-center gap-2 cursor-pointer bg-slate-50 p-2.5 rounded-xl border border-slate-100">
                  <input
                    type="checkbox"
                    checked={config.showQR}
                    onChange={e => setConfig({ ...config, showQR: e.target.checked })}
                    className="rounded"
                  />
                  QR Code Image
                </label>
                <label className="flex items-center gap-2 cursor-pointer bg-slate-50 p-2.5 rounded-xl border border-slate-100">
                  <input
                    type="checkbox"
                    checked={config.showSKU}
                    onChange={e => setConfig({ ...config, showSKU: e.target.checked })}
                    className="rounded"
                  />
                  SKU / Code
                </label>
                <label className="flex items-center gap-2 cursor-pointer bg-slate-50 p-2.5 rounded-xl border border-slate-100">
                  <input
                    type="checkbox"
                    checked={config.showPrice}
                    onChange={e => setConfig({ ...config, showPrice: e.target.checked })}
                    className="rounded"
                  />
                  Retail Price
                </label>
                <label className="flex items-center gap-2 cursor-pointer bg-slate-50 p-2.5 rounded-xl border border-slate-100">
                  <input
                    type="checkbox"
                    checked={config.showCompany}
                    onChange={e => setConfig({ ...config, showCompany: e.target.checked })}
                    className="rounded"
                  />
                  Company Name
                </label>
                <label className="flex items-center gap-2 cursor-pointer bg-slate-50 p-2.5 rounded-xl border border-slate-100">
                  <input
                    type="checkbox"
                    checked={config.showGridLines}
                    onChange={e => setConfig({ ...config, showGridLines: e.target.checked })}
                    className="rounded"
                  />
                  Print Cut Lines
                </label>
              </div>
            </div>

            <div className="pt-4 border-t border-slate-100 flex gap-3">
              <button
                onClick={setQtyFromStock}
                className="flex-1 py-3 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-2xl text-xs"
              >
                Set Qty = Stock
              </button>
              <button
                onClick={handleExportPDF}
                className="flex-1 py-3 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-2xl text-xs shadow-md"
              >
                Export PDF
              </button>
            </div>

            <button
              onClick={handleBrowserPrint}
              className="w-full py-3.5 bg-indigo-600 hover:bg-indigo-700 text-white font-black rounded-2xl text-xs uppercase tracking-wider shadow-lg"
            >
              Print Labels Now
            </button>
          </div>

          {/* Live Printable Preview Canvas */}
          <div className="lg:col-span-2 bg-slate-200 p-6 rounded-3xl border border-slate-300 min-h-[600px] flex flex-col items-center overflow-auto">
            <h4 className="text-xs font-black text-slate-500 uppercase tracking-widest mb-4 no-print">
              Live Sheet Print Preview ({labelItemsToPrint.length} Labels total)
            </h4>

            <div id="print-grid" ref={printRef} className="w-full flex flex-col items-center gap-8 print:gap-0 print:block">
              {printPages.map((pageItems, pageIndex) => (
                <div
                  key={pageIndex}
                  className="bg-white shadow-2xl rounded border border-slate-300 transition-all print:shadow-none print:border-none print:m-0 print:rounded-none"
                  style={{
                    width: config.layout === 'SINGLE' ? '280px' : config.layout === 'CUSTOM' ? `${config.paperWidthMm || 210}mm` : '210mm',
                    minHeight: config.layout === 'SINGLE' ? '140px' : config.layout === 'CUSTOM' ? `${config.paperHeightMm || 297}mm` : '297mm',
                    paddingTop: config.layout === 'CUSTOM' ? `${config.marginTopMm}mm` : '16px',
                    paddingBottom: config.layout === 'CUSTOM' ? `${config.marginBottomMm}mm` : '16px',
                    paddingLeft: config.layout === 'CUSTOM' ? `${config.marginLeftMm}mm` : '16px',
                    paddingRight: config.layout === 'CUSTOM' ? `${config.marginRightMm}mm` : '16px',
                    pageBreakAfter: 'always',
                    breakAfter: 'page',
                    boxSizing: 'border-box'
                  }}
                >
                  <div
                    className="grid"
                    style={{
                      gridTemplateColumns: config.layout === 'CUSTOM' 
                        ? `repeat(${layoutDetails.cols}, ${layoutDetails.labelWidthMm}mm)` 
                        : `repeat(${layoutDetails.cols}, minmax(0, 1fr))`,
                      columnGap: config.layout === 'CUSTOM' ? `${config.gapXMm}mm` : '8px',
                      rowGap: config.layout === 'CUSTOM' ? `${config.gapYMm}mm` : '8px',
                      justifyContent: config.layout === 'CUSTOM' ? 'start' : 'stretch',
                    }}
                  >
                    {pageItems.map((p, idx) => (
                      <div
                        key={idx}
                        className={`border-dashed rounded p-2 flex flex-col items-center justify-between text-center bg-white overflow-hidden print:break-inside-avoid ${config.showGridLines ? "border border-slate-300 print:border-solid print:border-slate-300" : "border-none"}`}
                        style={{ 
                          height: config.layout === 'CUSTOM' ? `${layoutDetails.labelHeightMm}mm` : `${layoutDetails.labelHeightMm * 2.8}px`,
                          width: config.layout === 'CUSTOM' ? `${layoutDetails.labelWidthMm}mm` : 'auto',
                          boxSizing: 'border-box'
                        }}
                      >
                    {config.showCompany && data.business?.name && (
                      <p className="text-[8px] font-black uppercase text-slate-400 tracking-wider">
                        {data.business.name}
                      </p>
                    )}

                    {config.showName && (
                      <p className="font-bold text-[10px] text-slate-900 leading-tight truncate max-w-full">
                        {p.name}
                      </p>
                    )}

                    {(config.showPrice || config.showSKU) && (
                      <p className="text-[9px] font-bold text-slate-600">
                        {config.showSKU && <span>SKU: {p.code || p.id.substring(0, 5)} </span>}
                        {config.showPrice && <span className="text-indigo-600 font-black">₹{p.defaultRate}</span>}
                      </p>
                    )}

                    {config.showBarcode && p.barcodeData && (
                      <img src={p.barcodeData} alt="Barcode" className="max-h-10 object-contain my-1" />
                    )}

                    {config.showQR && p.qrCodeData && (
                      <img src={p.qrCodeData} alt="QR Code" className="w-10 h-10 object-contain my-1" />
                    )}
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
    </div>
    </div>
    </div>
  )}

      {/* Manual Barcode Edit Modal */}
      {editingProduct && (
        <div className="fixed inset-0 z-[200] flex items-center justify-center p-4 bg-slate-900/80 backdrop-blur-sm animate-in fade-in duration-200">
          <div className="bg-white w-full max-w-md rounded-3xl p-6 shadow-2xl border border-slate-200">
            <h3 className="text-lg font-black text-slate-800 mb-1">Edit Product Barcode</h3>
            <p className="text-xs text-slate-500 font-medium mb-4">{editingProduct.name}</p>

            {editError && (
              <div className="mb-4 p-3 bg-rose-50 border border-rose-200 text-rose-600 rounded-xl text-xs font-bold">
                {editError}
              </div>
            )}

            <div className="space-y-4">
              <div>
                <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1">
                  Format
                </label>
                <select
                  value={editBarcodeType}
                  onChange={e => setEditBarcodeType(e.target.value)}
                  className="w-full p-3 border border-slate-200 rounded-xl font-bold text-xs"
                >
                  <option value="Code 128">Code 128</option>
                  <option value="EAN-13">EAN-13 (13 Digits)</option>
                  <option value="UPC">UPC-A (12 Digits)</option>
                  <option value="QR Code">QR Code Only</option>
                </select>
              </div>

              <div>
                <div className="flex justify-between items-center mb-1">
                  <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest">
                    Barcode Number
                  </label>
                  <button
                    onClick={handleAutoGenerateSingle}
                    className="text-[10px] font-bold text-indigo-600 hover:underline"
                  >
                    Auto-Generate
                  </button>
                </div>
                <input
                  type="text"
                  value={editBarcodeNum}
                  onChange={e => {
                    setEditBarcodeNum(e.target.value);
                    setEditError(null);
                  }}
                  placeholder="Enter custom barcode..."
                  className="w-full p-3 border border-slate-200 rounded-xl font-mono text-sm font-bold"
                />
              </div>
              
              <div>
                <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1">
                  Print Quantity (Bulk)
                </label>
                <input
                  type="number"
                  min="1"
                  value={labelQuantities[editingProduct.id] || 1}
                  onChange={e => setLabelQuantities({ ...labelQuantities, [editingProduct.id]: parseInt(e.target.value) || 1 })}
                  className="w-full p-3 border border-slate-200 rounded-xl text-sm font-bold"
                />
                <p className="text-[10px] text-slate-500 mt-1">
                  Set how many labels of this item you want to print on the grid.
                </p>
              </div>
            </div>

            <div className="flex gap-3 pt-6">
              <button
                onClick={() => setEditingProduct(null)}
                className="flex-1 py-3 border border-slate-200 text-slate-600 font-bold rounded-xl text-xs"
              >
                Cancel
              </button>
              <button
                onClick={saveManualBarcode}
                className="flex-1 py-3 bg-indigo-600 text-white font-bold rounded-xl text-xs shadow-md"
              >
                Save & Generate
              </button>
            </div>
          </div>
        </div>
      )}

      {showScanner && (
        <BarcodeScanner
          onResult={handleScanResult}
          onClose={() => setShowScanner(false)}
          continuous={isBulkScan}
        />
      )}
    </div>
  );
};

export default BarcodeManager;
