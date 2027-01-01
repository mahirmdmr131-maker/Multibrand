import React, { useState, useMemo, useEffect } from 'react';
import { AppData, Product } from '../types';
import { IconAdd, IconProducts, IconPrint } from './Icons';
import {
  listBrands,
  importProductsToServer,
  transferProductBrandOnServer,
  syncProductToServer,
  deleteEntityFromServer,
} from '../services/apiService';
import BrandSettings from './BrandSettings';
import Barcode from 'react-barcode';
import { QRCodeSVG } from 'qrcode.react';
import { generateProductCodes, isBarcodeUnique, generateUniqueBarcodeNumber } from '../utils/codeGenerator';
import { useBrands } from '../src/context/BrandContext';
import { printElement } from '../utils/printer';
import {
  ALL_SUGGESTED_CATEGORIES,
  INDUSTRY_PRESETS,
  ITEM_TYPES,
  UNIVERSAL_UNITS,
  getItemTypeMeta,
  shouldTrackStock,
} from '../utils/industryCatalog';
import { ProductType } from '../types';

interface ProductsProps {
  data: AppData;
  updateData: (updater: (prev: AppData) => AppData) => void;
  initialSearchTerm?: string;
}

const formatDate = (dateStr: string) => {
  if (!dateStr) return '';
  if (dateStr.includes('T')) {
    return new Date(dateStr).toLocaleDateString('en-GB');
  }
  return dateStr.split('-').reverse().join('/');
};

const resizeImage = (file: File, maxDim = 400): Promise<string> =>
  new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const k = Math.min(1, maxDim / Math.max(img.width, img.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(img.width * k));
      canvas.height = Math.max(1, Math.round(img.height * k));
      canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(url);
      resolve(canvas.toDataURL('image/png'));
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Could not read the selected image file'));
    };
    img.src = url;
  });

const emptyForm = () => ({
  name: '',
  productType: 'Product' as ProductType,
  trackStock: true,
  unit: 'pcs',
  purchasePrice: '',
  defaultRate: '',
  retailPrice: '',
  wholesaleRate: '',
  currentStock: '',
  minThreshold: '',
  rateDate: new Date().toISOString().split('T')[0],
  code: '',
  sku: '',
  partNumber: '',
  manufacturer: '',
  serialNumber: '',
  batchNumber: '',
  expiryDate: '',
  warrantyPeriod: '',
  category: '',
  description: '',
  image: '',
  hsnCode: '',
  gstPercent: '',
  barcodeNumber: '',
  barcodeType: 'Code 128',
  isActive: true,
  isArchived: false,
});

const Products: React.FC<ProductsProps> = ({ data, updateData, initialSearchTerm }) => {
  const { selectedBrandId, brands: contextBrands, refreshBrands: refreshContextBrands } = useBrands();
  const isSuperAdmin = data.currentUser?.role === 'super_admin';

  const [showForm, setShowForm] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [searchTerm, setSearchTerm] = useState(initialSearchTerm || '');
  const [brandFilter, setBrandFilter] = useState<string>('global');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive' | 'archived'>('active');
  const [viewingHistoryId, setViewingHistoryId] = useState<string | null>(null);
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);
  const [printBarcodeProduct, setPrintBarcodeProduct] = useState<Product | null>(null);
  const [transferProduct, setTransferProduct] = useState<Product | null>(null);
  const [transferTargetBrandId, setTransferTargetBrandId] = useState('');
  const [showImportModal, setShowImportModal] = useState(false);
  const [importText, setImportText] = useState('');
  const [importDefaultBrandId, setImportDefaultBrandId] = useState('amfp');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  const [brands, setBrands] = useState<any[]>(contextBrands || []);
  const [brandId, setBrandId] = useState('amfp');
  const [typeFilter, setTypeFilter] = useState<string>('all');
  const [formData, setFormData] = useState(emptyForm());
  const [formBarcodeError, setFormBarcodeError] = useState<string | null>(null);

  const UNITS = UNIVERSAL_UNITS;

  const refreshBrands = async () => {
    try {
      const list = await listBrands();
      if (Array.isArray(list)) {
        setBrands(list);
        await refreshContextBrands();
      }
    } catch (e: any) {
      setError(e.message || 'Could not load brands');
    }
  };

  useEffect(() => {
    refreshBrands();
  }, []);

  useEffect(() => {
    if (contextBrands.length > 0 && brands.length === 0) {
      setBrands(contextBrands);
    }
  }, [contextBrands]);

  useEffect(() => {
    if (initialSearchTerm) setSearchTerm(initialSearchTerm);
  }, [initialSearchTerm]);

  const effectiveBrandFilter = brandFilter === 'global' ? selectedBrandId : brandFilter;

  const getBrandObj = (id?: string) => brands.find((b) => b.id === (id || 'amfp'));

  const filteredProducts = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return (data.products || []).filter((p) => {
      const pBrand = p.brandId || 'amfp';
      if (effectiveBrandFilter !== 'all' && pBrand !== effectiveBrandFilter) return false;
      const archived = !!p.isArchived;
      const active = p.isActive !== false && !archived;
      if (statusFilter === 'active' && !active) return false;
      if (statusFilter === 'inactive' && (active || archived)) return false;
      if (statusFilter === 'archived' && !archived) return false;
      if (typeFilter !== 'all' && (p.productType || 'Product') !== typeFilter) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        (p.code && p.code.toLowerCase().includes(q)) ||
        (p.sku && p.sku.toLowerCase().includes(q)) ||
        (p.partNumber && p.partNumber.toLowerCase().includes(q)) ||
        (p.manufacturer && p.manufacturer.toLowerCase().includes(q)) ||
        (p.category && p.category.toLowerCase().includes(q)) ||
        (p.barcodeNumber && p.barcodeNumber.toLowerCase().includes(q)) ||
        (p.hsnCode && p.hsnCode.toLowerCase().includes(q)) ||
        (getBrandObj(pBrand)?.name || '').toLowerCase().includes(q)
      );
    });
  }, [data.products, searchTerm, effectiveBrandFilter, statusFilter, typeFilter, brands]);

  const productToDelete = useMemo(
    () => (deleteConfirmId ? data.products.find((p) => p.id === deleteConfirmId) : null),
    [deleteConfirmId, data.products]
  );

  const handleAutoGenerateBarcode = () => {
    const uniqueNum = generateUniqueBarcodeNumber(data.products, formData.barcodeType);
    setFormData((prev) => ({ ...prev, barcodeNumber: uniqueNum }));
    setFormBarcodeError(null);
  };

  const handleImageUpload = async (file?: File) => {
    if (!file) return;
    try {
      const dataUrl = await resizeImage(file, 400);
      setFormData((prev) => ({ ...prev, image: dataUrl }));
    } catch (e: any) {
      setFormBarcodeError(e.message || 'Could not process image');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isSuperAdmin) return;
    setFormBarcodeError(null);
    setError('');
    setNotice('');

    const currentId = editingProduct ? editingProduct.id : crypto.randomUUID();

    if (formData.barcodeNumber.trim()) {
      if (!isBarcodeUnique(formData.barcodeNumber, data.products, currentId)) {
        setFormBarcodeError('This barcode number is already assigned to another product.');
        return;
      }
    }

    const newRate = Number(formData.defaultRate) || 0;
    const newWholesale = Number(formData.wholesaleRate) || newRate;
    const newRetail = formData.retailPrice === '' ? newRate : Number(formData.retailPrice);
    const newPurchase = formData.purchasePrice === '' ? undefined : Number(formData.purchasePrice);
    const rateDate = formData.rateDate || new Date().toISOString().split('T')[0];

    const productForCode = {
      id: currentId,
      name: formData.name,
      code: formData.code,
      defaultRate: newRate,
      unit: formData.unit,
      barcodeNumber: formData.barcodeNumber.trim(),
      barcodeType: formData.barcodeType,
    } as Product;

    const { barcodeNumber, barcodeType, barcodeData, qrCodeData } = await generateProductCodes(
      productForCode,
      data.products
    );

    const history = [...(editingProduct?.priceHistory || [])];
    if (!editingProduct) {
      history.unshift({ rate: newRate, date: rateDate });
    } else if (editingProduct.defaultRate !== newRate) {
      history.unshift({ rate: newRate, date: rateDate });
    } else if (history.length > 0 && history[0].rate === newRate) {
      history[0] = { ...history[0], date: rateDate };
    } else {
      history.unshift({ rate: newRate, date: rateDate });
    }

    const savedProduct: Product = {
      ...(editingProduct || {}),
      id: currentId,
      brandId,
      name: formData.name.trim(),
      code: formData.code.trim() || undefined,
      sku: formData.sku.trim() || undefined,
      partNumber: formData.partNumber.trim() || undefined,
      manufacturer: formData.manufacturer.trim() || undefined,
      serialNumber: formData.serialNumber.trim() || undefined,
      batchNumber: formData.batchNumber.trim() || undefined,
      expiryDate: formData.expiryDate || undefined,
      warrantyPeriod: formData.warrantyPeriod.trim() || undefined,
      category: formData.category.trim() || undefined,
      description: formData.description.trim() || undefined,
      photoUrl: formData.image || undefined,
      unit: formData.unit,
      purchasePrice: newPurchase,
      defaultRate: newRate,
      retailPrice: newRetail,
      wholesaleRate: newWholesale,
      currentStock: formData.trackStock ? (formData.currentStock === '' ? 0 : Number(formData.currentStock)) : undefined,
      minThreshold: formData.trackStock ? (formData.minThreshold === '' ? undefined : Number(formData.minThreshold)) : undefined,
      hsnCode: formData.hsnCode.trim() || undefined,
      gstPercent: formData.gstPercent === '' ? undefined : Number(formData.gstPercent),
      priceHistory: history,
      productType: formData.productType,
      trackStock: formData.trackStock,
      barcodeNumber,
      barcodeType,
      barcodeData,
      qrCodeData,
      isActive: formData.isActive,
      isArchived: formData.isArchived,
      createdAt: editingProduct?.createdAt || new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    setBusy(true);
    try {
      await syncProductToServer(savedProduct);
      updateData((prev) => {
        const exists = prev.products.some((p) => p.id === savedProduct.id);
        return {
          ...prev,
          products: exists
            ? prev.products.map((p) => (p.id === savedProduct.id ? savedProduct : p))
            : [savedProduct, ...prev.products],
        };
      });
      setNotice(editingProduct ? `Updated "${savedProduct.name}".` : `Created "${savedProduct.name}".`);
      closeForm();
    } catch (err: any) {
      setFormBarcodeError(err.message || 'Server rejected product save');
    } finally {
      setBusy(false);
    }
  };

  const startEdit = (product: Product) => {
    if (!isSuperAdmin) return;
    setBrandId(product.brandId || 'amfp');
    setEditingProduct(product);
    setFormData({
      name: product.name,
      productType: (product.productType || 'Product') as ProductType,
      trackStock: shouldTrackStock(product),
      code: product.code || '',
      sku: product.sku || '',
      partNumber: product.partNumber || '',
      manufacturer: product.manufacturer || '',
      serialNumber: product.serialNumber || '',
      batchNumber: product.batchNumber || '',
      expiryDate: product.expiryDate || '',
      warrantyPeriod: product.warrantyPeriod || '',
      category: product.category || '',
      description: product.description || '',
      image: product.photoUrl || '',
      unit: product.unit,
      purchasePrice: product.purchasePrice !== undefined ? String(product.purchasePrice) : '',
      defaultRate: product.defaultRate.toString(),
      retailPrice: product.retailPrice !== undefined ? String(product.retailPrice) : '',
      wholesaleRate: product.wholesaleRate?.toString() || '',
      currentStock: product.currentStock !== undefined ? product.currentStock.toString() : '',
      minThreshold: product.minThreshold !== undefined ? product.minThreshold.toString() : '',
      rateDate: new Date().toISOString().split('T')[0],
      hsnCode: product.hsnCode || '',
      gstPercent: product.gstPercent?.toString() || '',
      barcodeNumber: product.barcodeNumber || '',
      barcodeType: product.barcodeType || 'Code 128',
      isActive: product.isActive !== false,
      isArchived: !!product.isArchived,
    });
    setFormBarcodeError(null);
    setShowForm(true);
  };

  const closeForm = () => {
    setBrandId(selectedBrandId !== 'all' ? selectedBrandId : brands[0]?.id || 'amfp');
    setShowForm(false);
    setEditingProduct(null);
    setFormBarcodeError(null);
    setFormData(emptyForm());
  };

  const toggleProductStatus = async (product: Product, field: 'isActive' | 'isArchived') => {
    if (!isSuperAdmin) return;
    setError('');
    setNotice('');
    const updated: Product = {
      ...product,
      ...(field === 'isArchived'
        ? { isArchived: !product.isArchived, isActive: product.isArchived ? true : false }
        : { isActive: product.isActive === false ? true : false }),
      updatedAt: new Date().toISOString(),
    };
    try {
      await syncProductToServer(updated);
      updateData((prev) => ({
        ...prev,
        products: prev.products.map((p) => (p.id === updated.id ? updated : p)),
      }));
      setNotice(`Updated status for "${updated.name}".`);
    } catch (e: any) {
      setError(e.message || 'Status update failed');
    }
  };

  const confirmDelete = async () => {
    if (!isSuperAdmin || !deleteConfirmId || !productToDelete) return;
    setError('');
    try {
      await deleteEntityFromServer('products', deleteConfirmId);
      updateData((prev) => ({
        ...prev,
        products: prev.products.filter((p) => p.id !== deleteConfirmId),
        recycleBin: {
          ...prev.recycleBin,
          products: [
            ...(prev.recycleBin?.products || []),
            { ...productToDelete, deletedAt: new Date().toISOString() },
          ],
        },
      }));
      setNotice(`Removed "${productToDelete.name}".`);
      setDeleteConfirmId(null);
    } catch (e: any) {
      setError(e.message || 'Could not delete product');
      setDeleteConfirmId(null);
    }
  };

  const handleTransferBrand = async () => {
    if (!isSuperAdmin || !transferProduct || !transferTargetBrandId) return;
    setError('');
    setNotice('');
    setBusy(true);
    try {
      const updated = await transferProductBrandOnServer(transferProduct.id, transferTargetBrandId, 'Brand transfer by Super Admin');
      updateData((prev) => ({
        ...prev,
        products: prev.products.map((p) =>
          p.id === transferProduct.id ? { ...p, ...updated, brandId: transferTargetBrandId } : p
        ),
      }));
      const targetName = getBrandObj(transferTargetBrandId)?.name || transferTargetBrandId;
      setNotice(`Transferred "${transferProduct.name}" to ${targetName}.`);
      setTransferProduct(null);
      setTransferTargetBrandId('');
    } catch (e: any) {
      setError(e.message || 'Brand transfer failed');
    } finally {
      setBusy(false);
    }
  };

  const handleBulkImport = async () => {
    if (!isSuperAdmin || !importText.trim()) return;
    setError('');
    setNotice('');
    setBusy(true);
    try {
      let rows: any[] = [];
      const trimmed = importText.trim();
      if (trimmed.startsWith('[')) {
        rows = JSON.parse(trimmed);
      } else {
        const lines = trimmed.split(/\r?\n/).filter((l) => l.trim());
        if (lines.length < 2) throw new Error('Provide JSON array or CSV with header row.');
        const headers = lines[0].split(',').map((h) => h.trim());
        rows = lines.slice(1).map((line) => {
          const vals = line.split(',').map((v) => v.trim());
          const obj: any = {};
          headers.forEach((h, i) => {
            obj[h] = vals[i];
          });
          return obj;
        });
      }
      const res = await importProductsToServer(
        rows.map((r) => ({ ...r, brandId: r.brandId || importDefaultBrandId }))
      );
      const imported = Array.isArray(res?.products) ? res.products : [];
      if (imported.length > 0) {
        updateData((prev) => {
          const next = [...prev.products];
          imported.forEach((item: Product) => {
            const idx = next.findIndex((p) => p.id === item.id);
            if (idx === -1) next.unshift(item);
            else next[idx] = { ...next[idx], ...item };
          });
          return { ...prev, products: next };
        });
      }
      setNotice(`Imported ${res?.count ?? imported.length} products.`);
      setShowImportModal(false);
      setImportText('');
    } catch (e: any) {
      setError(e.message || 'Bulk import failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      {error && (
        <div role="alert" className="bg-rose-50 border border-rose-200 text-rose-700 px-4 py-3 rounded-2xl text-sm font-semibold">
          {error}
        </div>
      )}
      {notice && (
        <div role="status" className="bg-emerald-50 border border-emerald-200 text-emerald-700 px-4 py-3 rounded-2xl text-sm font-semibold">
          {notice}
        </div>
      )}

      {isSuperAdmin ? (
        <BrandSettings compact onSaved={refreshBrands} />
      ) : (
        <div className="bg-amber-50 border border-amber-200 text-amber-800 px-4 py-3 rounded-2xl text-xs font-bold">
          Read-only product catalog — Product master creation, pricing, brand mapping, and imports are restricted to the Super Admin.
        </div>
      )}

      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 flex-1">
          <div className="relative flex-1 min-w-[220px] max-w-md">
            <svg className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
            </svg>
            <input
              type="text"
              placeholder="Search name, SKU, code, barcode, brand..."
              className="w-full pl-10 pr-4 py-2.5 bg-white border border-slate-200 rounded-2xl outline-none focus:ring-2 focus:ring-indigo-500 font-medium text-sm shadow-sm"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
            />
          </div>
          <select
            aria-label="Filter products by brand"
            value={brandFilter}
            onChange={(e) => setBrandFilter(e.target.value)}
            className="px-3 py-2.5 bg-white border border-slate-200 rounded-2xl text-xs font-bold text-slate-700 shadow-sm"
          >
            <option value="global">Global Selector ({selectedBrandId === 'all' ? 'All Brands' : getBrandObj(selectedBrandId)?.name || selectedBrandId})</option>
            <option value="all">All Brands</option>
            {brands.map((b) => (
              <option key={b.id} value={b.id}>{b.name}</option>
            ))}
          </select>
          <select
            aria-label="Filter products by item type"
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            className="px-3 py-2.5 bg-white border border-slate-200 rounded-2xl text-xs font-bold text-slate-700 shadow-sm"
          >
            <option value="all">All Types</option>
            {ITEM_TYPES.map((t) => (
              <option key={t.value} value={t.value}>{t.label}</option>
            ))}
          </select>
          <select
            aria-label="Filter products by status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as any)}
            className="px-3 py-2.5 bg-white border border-slate-200 rounded-2xl text-xs font-bold text-slate-700 shadow-sm"
          >
            <option value="active">Active</option>
            <option value="inactive">Inactive</option>
            <option value="archived">Archived</option>
            <option value="all">All Status</option>
          </select>
        </div>

        {isSuperAdmin && (
          <div className="flex flex-wrap gap-2">
            <button
              onClick={() => {
                setImportDefaultBrandId(selectedBrandId !== 'all' ? selectedBrandId : brands[0]?.id || 'amfp');
                setShowImportModal(true);
              }}
              className="px-4 py-2.5 bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 rounded-2xl text-xs font-bold shadow-sm transition"
            >
              Bulk Import
            </button>
            <button
              onClick={() => {
                setBrandId(selectedBrandId !== 'all' ? selectedBrandId : brands[0]?.id || 'amfp');
                setFormData(emptyForm());
                setEditingProduct(null);
                setShowForm(true);
              }}
              className="flex items-center justify-center space-x-2 bg-indigo-600 hover:bg-indigo-700 text-white px-5 py-2.5 rounded-2xl text-xs font-bold shadow-lg transition-all active:scale-95"
            >
              <IconAdd />
              <span>Add Product</span>
            </button>
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
        {filteredProducts.map((product) => {
          const tracksStock = shouldTrackStock(product);
          const isNegativeStock = tracksStock && (product.currentStock ?? 0) < 0;
          const isLowStock =
            tracksStock &&
            product.currentStock !== undefined &&
            product.minThreshold !== undefined &&
            product.currentStock <= product.minThreshold;
          const typeMeta = getItemTypeMeta(product.productType);
          const brand = getBrandObj(product.brandId);
          const archived = !!product.isArchived;
          const inactive = product.isActive === false && !archived;

          return (
            <div
              key={product.id}
              className={`bg-white p-5 rounded-[28px] shadow-sm border transition-all group relative overflow-hidden ${
                archived
                  ? 'border-slate-200 opacity-70'
                  : isLowStock
                  ? 'border-rose-200 bg-rose-50/20'
                  : 'border-slate-200 hover:shadow-xl hover:border-indigo-200'
              }`}
            >
              <div className="flex justify-between items-start gap-2 mb-4">
                <div
                  className={`w-14 h-14 rounded-2xl flex items-center justify-center border overflow-hidden shrink-0 ${
                    isLowStock ? 'bg-rose-50 border-rose-100 text-rose-500' : 'bg-slate-50 text-slate-400 border-slate-100'
                  }`}
                >
                  {product.photoUrl ? (
                    <img src={product.photoUrl} alt={product.name} className="w-full h-full object-cover" />
                  ) : (
                    <IconProducts className="w-7 h-7" />
                  )}
                </div>

                <div className="flex flex-wrap justify-end gap-1">
                  <button
                    onClick={() => setPrintBarcodeProduct(product)}
                    className="p-2 text-slate-400 hover:text-indigo-600 bg-slate-50 rounded-xl"
                    title="Print Barcode"
                  >
                    <IconPrint className="w-4 h-4" />
                  </button>
                  <button
                    onClick={() => setViewingHistoryId(viewingHistoryId === product.id ? null : product.id)}
                    className={`p-2 rounded-xl transition-all ${
                      viewingHistoryId === product.id ? 'bg-indigo-600 text-white' : 'bg-slate-50 text-slate-400 hover:text-indigo-600'
                    }`}
                    title="View Price History"
                  >
                    <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
                    </svg>
                  </button>
                  {isSuperAdmin && (
                    <>
                      <button
                        onClick={() => startEdit(product)}
                        className="p-2 text-slate-400 hover:text-indigo-600 bg-slate-50 rounded-xl"
                        title="Edit Product Master"
                      >
                        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z" />
                        </svg>
                      </button>
                      <button
                        onClick={() => {
                          setTransferProduct(product);
                          setTransferTargetBrandId(
                            brands.find((b) => b.id !== (product.brandId || 'amfp'))?.id || ''
                          );
                        }}
                        className="p-2 text-slate-400 hover:text-indigo-600 bg-slate-50 rounded-xl"
                        title="Transfer Brand"
                      >
                        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 7h12m0 0l-4-4m4 4l-4 4m0 6H4m0 0l4 4m-4-4l4-4" />
                        </svg>
                      </button>
                      <button
                        onClick={() => setDeleteConfirmId(product.id)}
                        className="p-2 text-slate-400 hover:text-rose-600 bg-slate-50 rounded-xl"
                        title="Remove Product"
                      >
                        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                        </svg>
                      </button>
                    </>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 mb-2">
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-indigo-50 border border-indigo-100 text-indigo-700 text-[10px] font-black uppercase">
                  {brand?.config?.logo && (
                    <img src={brand.config.logo} alt="" className="w-3.5 h-3.5 rounded object-contain bg-white" />
                  )}
                  {brand?.name || product.brandId || 'Unassigned Brand'}
                </span>
                <span className={`px-2 py-0.5 rounded-lg border text-[10px] font-black uppercase ${typeMeta.badgeClass}`}>
                  {typeMeta.shortLabel}
                </span>
                {product.category && (
                  <span className="px-2 py-0.5 rounded-lg bg-slate-100 text-slate-600 text-[10px] font-bold">
                    {product.category}
                  </span>
                )}
                {!tracksStock && (
                  <span className="px-2 py-0.5 rounded-lg bg-sky-50 border border-sky-200 text-sky-700 text-[10px] font-bold">
                    No Stock Track
                  </span>
                )}
                {(archived || inactive) && (
                  <span className={`px-2 py-0.5 rounded-lg text-[10px] font-black uppercase ${archived ? 'bg-slate-200 text-slate-600' : 'bg-amber-100 text-amber-700'}`}>
                    {archived ? 'Archived' : 'Inactive'}
                  </span>
                )}
              </div>

              <h4 className="text-lg font-black text-slate-800 truncate uppercase tracking-tight">{product.name}</h4>
              <p className="text-[11px] text-slate-400 font-semibold mb-3 truncate">
                {[product.code && `Code: ${product.code}`, product.sku && `SKU: ${product.sku}`, product.hsnCode && `HSN: ${product.hsnCode}`]
                  .filter(Boolean)
                  .join(' • ') || 'No code/SKU'}
              </p>

              <div className="grid grid-cols-3 gap-2 mb-3">
                <div className="bg-slate-50 p-2.5 rounded-xl border border-slate-100">
                  <p className="text-[9px] font-black text-slate-400 uppercase">Retail</p>
                  <p className="font-black text-indigo-600 text-xs">₹{product.retailPrice ?? product.defaultRate}/{product.unit}</p>
                </div>
                <div className="bg-slate-50 p-2.5 rounded-xl border border-slate-100">
                  <p className="text-[9px] font-black text-slate-400 uppercase">Wholesale</p>
                  <p className="font-black text-emerald-600 text-xs">₹{product.wholesaleRate || product.defaultRate}/{product.unit}</p>
                </div>
                <div className="bg-slate-50 p-2.5 rounded-xl border border-slate-100">
                  <p className="text-[9px] font-black text-slate-400 uppercase">Tax</p>
                  <p className="font-black text-slate-700 text-xs">{product.gstPercent ?? 0}%</p>
                </div>
              </div>

              <div className="flex justify-between items-center text-xs px-1">
                <span className="text-slate-400 font-bold uppercase text-[10px]">
                  {tracksStock ? 'Stock' : 'Type'}
                </span>
                <span className={`font-black ${!tracksStock ? 'text-sky-700' : isNegativeStock ? 'text-amber-700' : isLowStock ? 'text-rose-600' : 'text-slate-800'}`}>
                  {!tracksStock
                    ? 'Service / Untracked'
                    : isNegativeStock
                    ? `${product.currentStock} ${product.unit} (Shortage)`
                    : product.currentStock !== undefined
                    ? `${product.currentStock} ${product.unit}`
                    : '0 ' + product.unit}
                </span>
              </div>

              {isSuperAdmin && (
                <div className="flex gap-2 mt-3 pt-3 border-t border-slate-100">
                  <button
                    onClick={() => toggleProductStatus(product, 'isActive')}
                    className="flex-1 py-1.5 rounded-xl bg-slate-50 hover:bg-slate-100 text-slate-600 text-[10px] font-bold uppercase"
                  >
                    {product.isActive === false ? 'Activate' : 'Deactivate'}
                  </button>
                  <button
                    onClick={() => toggleProductStatus(product, 'isArchived')}
                    className="flex-1 py-1.5 rounded-xl bg-slate-50 hover:bg-slate-100 text-slate-600 text-[10px] font-bold uppercase"
                  >
                    {archived ? 'Restore' : 'Archive'}
                  </button>
                </div>
              )}

              {viewingHistoryId === product.id && (
                <div className="mt-3 pt-3 border-t border-slate-100">
                  <p className="text-[9px] font-black text-slate-400 uppercase tracking-[0.2em] mb-2">Rate Timeline</p>
                  <div className="space-y-1.5 max-h-28 overflow-y-auto pr-1">
                    <div className="flex justify-between items-center bg-indigo-50 p-2 rounded-lg border border-indigo-100">
                      <span className="text-[10px] font-black text-indigo-600 uppercase">
                        Current {product.priceHistory?.[0]?.rate === product.defaultRate ? `(${formatDate(product.priceHistory?.[0]?.date)})` : ''}
                      </span>
                      <span className="text-[10px] font-black text-indigo-700">₹{product.defaultRate}</span>
                    </div>
                    {product.priceHistory
                      ?.filter((h, i) => !(i === 0 && h.rate === product.defaultRate))
                      .map((h, i) => (
                        <div key={i} className="flex justify-between items-center bg-slate-50 p-2 rounded-lg border border-slate-100 opacity-70">
                          <span className="text-[10px] font-bold text-slate-400 uppercase">{formatDate(h.date)}</span>
                          <span className="text-[10px] font-black text-slate-600">₹{h.rate}</span>
                        </div>
                      ))}
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {filteredProducts.length === 0 && (
        <div className="bg-white border border-slate-200 rounded-3xl p-10 text-center text-sm text-slate-500 font-semibold">
          No products match the current brand, status, and search filters.
        </div>
      )}

      {/* Product Master Modal (Super Admin Only) */}
      {showForm && isSuperAdmin && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm">
          <div className="bg-white w-full max-w-2xl rounded-[32px] shadow-2xl overflow-hidden">
            <div className="bg-indigo-600 px-6 py-5 text-white flex justify-between items-center">
              <div>
                <h3 className="text-xl font-black uppercase tracking-tight">{editingProduct ? 'Edit Product Master' : 'New Product'}</h3>
                <p className="text-[10px] text-indigo-100 font-bold uppercase tracking-widest mt-0.5">Super Admin Product Configuration</p>
              </div>
              <button onClick={closeForm} className="p-2 hover:bg-white/10 rounded-full">✕</button>
            </div>
            <form onSubmit={handleSubmit} className="p-6 space-y-4 max-h-[82vh] overflow-y-auto">
              {formBarcodeError && (
                <div className="p-3 bg-rose-50 border border-rose-200 text-rose-600 rounded-2xl text-xs font-bold">
                  {formBarcodeError}
                </div>
              )}
              {/* Quick Industry Presets */}
              <div className="bg-slate-50 border border-slate-200/80 rounded-2xl p-3">
                <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-2">Quick Industry Preset (Optional)</p>
                <div className="flex flex-wrap gap-1.5">
                  {INDUSTRY_PRESETS.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => {
                        const meta = getItemTypeMeta(preset.defaultItemType);
                        setFormData((prev) => ({
                          ...prev,
                          productType: preset.defaultItemType,
                          trackStock: meta.defaultTrackStock,
                          unit: preset.defaultUnit,
                          category: prev.category || preset.categories[0] || '',
                          gstPercent: prev.gstPercent === '' ? String(preset.defaultGst) : prev.gstPercent,
                          hsnCode: prev.hsnCode || preset.sampleHsn,
                        }));
                      }}
                      className={`px-2.5 py-1 rounded-lg text-[10px] font-bold border transition ${
                        formData.productType === preset.defaultItemType
                          ? 'bg-indigo-600 text-white border-indigo-600'
                          : 'bg-white text-slate-600 border-slate-200 hover:border-indigo-300'
                      }`}
                    >
                      {preset.label.split(' ')[0] === 'Amplifiers,' ? 'Amplifiers & Audio' : preset.label.split('&')[0].trim()}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="block">
                  <span className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Brand *</span>
                  <select
                    aria-label="Brand"
                    required
                    value={brandId}
                    onChange={(e) => setBrandId(e.target.value)}
                    className="mt-1 w-full px-3 py-2.5 border border-slate-200 rounded-xl font-bold text-sm"
                  >
                    {brands.map((b) => (
                      <option key={b.id} value={b.id}>{b.name} ({b.config?.prefix || 'PFX'})</option>
                    ))}
                  </select>
                </label>
                <label className="block">
                  <span className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Item / Service Type *</span>
                  <select
                    aria-label="Item Type"
                    value={formData.productType}
                    onChange={(e) => {
                      const nextType = e.target.value as ProductType;
                      const meta = getItemTypeMeta(nextType);
                      setFormData((prev) => ({
                        ...prev,
                        productType: nextType,
                        trackStock: meta.defaultTrackStock,
                        unit: prev.unit === 'pcs' || prev.unit === 'service' || prev.unit === 'license' ? meta.defaultUnit : prev.unit,
                      }));
                    }}
                    className="mt-1 w-full px-3 py-2.5 border border-slate-200 rounded-xl font-bold text-sm"
                  >
                    {ITEM_TYPES.map((t) => (
                      <option key={t.value} value={t.value}>{t.label}</option>
                    ))}
                  </select>
                </label>
              </div>

              <label className="block">
                <span className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Item / Service Name *</span>
                <input
                  type="text"
                  required
                  value={formData.name}
                  onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                  className="mt-1 w-full px-3 py-2.5 border border-slate-200 rounded-xl font-bold text-sm"
                  placeholder="e.g. Brake Pad Set, Laptop RAM 8GB, Amplifier Repair, Paracetamol 500mg"
                />
              </label>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <label className="block">
                  <span className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Product Code</span>
                  <input
                    type="text"
                    value={formData.code}
                    onChange={(e) => setFormData({ ...formData, code: e.target.value })}
                    className="mt-1 w-full px-3 py-2 border border-slate-200 rounded-xl text-sm font-semibold"
                    placeholder="PRD-001"
                  />
                </label>
                <label className="block">
                  <span className="text-[10px] font-black text-slate-400 uppercase tracking-widest">SKU / Model</span>
                  <input
                    type="text"
                    value={formData.sku}
                    onChange={(e) => setFormData({ ...formData, sku: e.target.value })}
                    className="mt-1 w-full px-3 py-2 border border-slate-200 rounded-xl text-sm font-semibold"
                    placeholder="SKU-1001"
                  />
                </label>
                <label className="block">
                  <span className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Category</span>
                  <input
                    type="text"
                    list="universal-category-options"
                    value={formData.category}
                    onChange={(e) => setFormData({ ...formData, category: e.target.value })}
                    className="mt-1 w-full px-3 py-2 border border-slate-200 rounded-xl text-sm font-semibold"
                    placeholder="Spare Parts / Audio / Pharma"
                  />
                  <datalist id="universal-category-options">
                    {ALL_SUGGESTED_CATEGORIES.map((cat) => (
                      <option key={cat} value={cat} />
                    ))}
                  </datalist>
                </label>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <label className="block">
                  <span className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Purchase (₹)</span>
                  <input
                    type="number"
                    step="any"
                    value={formData.purchasePrice}
                    onChange={(e) => setFormData({ ...formData, purchasePrice: e.target.value })}
                    className="mt-1 w-full px-3 py-2 border border-slate-200 rounded-xl text-sm font-bold"
                  />
                </label>
                <label className="block">
                  <span className="text-[10px] font-black text-indigo-600 uppercase tracking-widest">Selling Rate (₹) *</span>
                  <input
                    type="number"
                    step="any"
                    required
                    value={formData.defaultRate}
                    onChange={(e) => setFormData({ ...formData, defaultRate: e.target.value })}
                    className="mt-1 w-full px-3 py-2 border border-indigo-200 rounded-xl text-sm font-black text-indigo-700"
                  />
                </label>
                <label className="block">
                  <span className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Retail Price (₹)</span>
                  <input
                    type="number"
                    step="any"
                    value={formData.retailPrice}
                    onChange={(e) => setFormData({ ...formData, retailPrice: e.target.value })}
                    className="mt-1 w-full px-3 py-2 border border-slate-200 rounded-xl text-sm font-bold"
                    placeholder="= Selling"
                  />
                </label>
                <label className="block">
                  <span className="text-[10px] font-black text-emerald-600 uppercase tracking-widest">Wholesale (₹)</span>
                  <input
                    type="number"
                    step="any"
                    value={formData.wholesaleRate}
                    onChange={(e) => setFormData({ ...formData, wholesaleRate: e.target.value })}
                    className="mt-1 w-full px-3 py-2 border border-emerald-200 rounded-xl text-sm font-bold text-emerald-700"
                  />
                </label>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 bg-indigo-50/60 border border-indigo-100 rounded-2xl px-4 py-2.5">
                <label className="flex items-center gap-2 text-xs font-bold text-slate-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={formData.trackStock}
                    onChange={(e) => setFormData({ ...formData, trackStock: e.target.checked })}
                  />
                  Track Inventory Stock
                </label>
                <span className="text-[10px] text-slate-600 font-medium">
                  {formData.trackStock
                    ? 'Bills are still allowed even if stock is 0 or insufficient.'
                    : 'Non-stock item (ideal for services, repairs, labour, software).'}
                </span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <label className="block">
                  <span className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Unit</span>
                  <select
                    value={formData.unit}
                    onChange={(e) => setFormData({ ...formData, unit: e.target.value })}
                    className="mt-1 w-full px-3 py-2 border border-slate-200 rounded-xl text-sm font-bold"
                  >
                    {UNITS.map((u) => (
                      <option key={u} value={u}>{u}</option>
                    ))}
                  </select>
                </label>
                <label className="block">
                  <span className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Stock Qty</span>
                  <input
                    type="number"
                    step="any"
                    disabled={!formData.trackStock}
                    value={formData.currentStock}
                    onChange={(e) => setFormData({ ...formData, currentStock: e.target.value })}
                    placeholder={formData.trackStock ? '0' : 'N/A'}
                    className="mt-1 w-full px-3 py-2 border border-slate-200 rounded-xl text-sm font-bold disabled:bg-slate-100 disabled:text-slate-400"
                  />
                </label>
                <label className="block">
                  <span className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Alert Qty</span>
                  <input
                    type="number"
                    step="any"
                    disabled={!formData.trackStock}
                    value={formData.minThreshold}
                    onChange={(e) => setFormData({ ...formData, minThreshold: e.target.value })}
                    placeholder={formData.trackStock ? '5' : 'N/A'}
                    className="mt-1 w-full px-3 py-2 border border-slate-200 rounded-xl text-sm font-bold disabled:bg-slate-100 disabled:text-slate-400"
                  />
                </label>
                <label className="block">
                  <span className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Tax / GST %</span>
                  <input
                    type="number"
                    step="any"
                    value={formData.gstPercent}
                    onChange={(e) => setFormData({ ...formData, gstPercent: e.target.value })}
                    className="mt-1 w-full px-3 py-2 border border-slate-200 rounded-xl text-sm font-bold"
                  />
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="block">
                  <span className="text-[10px] font-black text-slate-400 uppercase tracking-widest">HSN / SAC Code</span>
                  <input
                    type="text"
                    value={formData.hsnCode}
                    onChange={(e) => setFormData({ ...formData, hsnCode: e.target.value })}
                    className="mt-1 w-full px-3 py-2 border border-slate-200 rounded-xl text-sm font-semibold"
                    placeholder="e.g. 8708, 8473, 8518, 3004, 9987"
                  />
                </label>
                <label className="block">
                  <span className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Effective Date</span>
                  <input
                    type="date"
                    value={formData.rateDate}
                    onChange={(e) => setFormData({ ...formData, rateDate: e.target.value })}
                    className="mt-1 w-full px-3 py-2 border border-slate-200 rounded-xl text-sm font-semibold"
                  />
                </label>
              </div>

              {/* Optional universal industry details */}
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 p-3 bg-slate-50 rounded-2xl border border-slate-100">
                <label className="block">
                  <span className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Part / OEM No.</span>
                  <input
                    type="text"
                    value={formData.partNumber}
                    onChange={(e) => setFormData({ ...formData, partNumber: e.target.value })}
                    className="mt-1 w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-xs font-semibold"
                    placeholder="Auto / Elec / PC"
                  />
                </label>
                <label className="block">
                  <span className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Make / Brand</span>
                  <input
                    type="text"
                    value={formData.manufacturer}
                    onChange={(e) => setFormData({ ...formData, manufacturer: e.target.value })}
                    className="mt-1 w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-xs font-semibold"
                    placeholder="Manufacturer"
                  />
                </label>
                <label className="block">
                  <span className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Warranty</span>
                  <input
                    type="text"
                    value={formData.warrantyPeriod}
                    onChange={(e) => setFormData({ ...formData, warrantyPeriod: e.target.value })}
                    className="mt-1 w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-xs font-semibold"
                    placeholder="e.g. 6 Months / 1 Year"
                  />
                </label>
                <label className="block">
                  <span className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Serial No.</span>
                  <input
                    type="text"
                    value={formData.serialNumber}
                    onChange={(e) => setFormData({ ...formData, serialNumber: e.target.value })}
                    className="mt-1 w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-xs font-semibold"
                    placeholder="Electronics / Amp"
                  />
                </label>
                <label className="block">
                  <span className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Batch No.</span>
                  <input
                    type="text"
                    value={formData.batchNumber}
                    onChange={(e) => setFormData({ ...formData, batchNumber: e.target.value })}
                    className="mt-1 w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-xs font-semibold"
                    placeholder="Pharma / Surgical"
                  />
                </label>
                <label className="block">
                  <span className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Expiry Date</span>
                  <input
                    type="date"
                    value={formData.expiryDate}
                    onChange={(e) => setFormData({ ...formData, expiryDate: e.target.value })}
                    className="mt-1 w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-xs font-semibold"
                  />
                </label>
              </div>

              <div className="p-4 bg-slate-50 rounded-2xl border border-slate-100 space-y-2">
                <div className="flex justify-between items-center">
                  <span className="text-[10px] font-black text-slate-500 uppercase tracking-widest">Barcode & QR</span>
                  <button
                    type="button"
                    onClick={handleAutoGenerateBarcode}
                    className="text-[10px] font-black text-indigo-600 hover:underline uppercase"
                  >
                    + Auto-Generate Unique
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <select
                    value={formData.barcodeType}
                    onChange={(e) => setFormData({ ...formData, barcodeType: e.target.value })}
                    className="px-3 py-2 bg-white border border-slate-200 rounded-xl font-bold text-xs"
                  >
                    <option value="Code 128">Code 128</option>
                    <option value="EAN-13">EAN-13</option>
                    <option value="UPC">UPC-A</option>
                    <option value="QR Code">QR Code Only</option>
                  </select>
                  <input
                    type="text"
                    value={formData.barcodeNumber}
                    onChange={(e) => setFormData({ ...formData, barcodeNumber: e.target.value })}
                    className="px-3 py-2 bg-white border border-slate-200 rounded-xl font-mono font-bold text-xs"
                    placeholder="Barcode number"
                  />
                </div>
              </div>

              <label className="block">
                <span className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Description</span>
                <textarea
                  rows={2}
                  value={formData.description}
                  onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                  className="mt-1 w-full px-3 py-2 border border-slate-200 rounded-xl text-sm"
                />
              </label>

              <div className="flex flex-wrap items-center justify-between gap-3 bg-slate-50 rounded-2xl p-3 border border-slate-100">
                <div className="flex items-center gap-3">
                  <input type="file" accept="image/png,image/jpeg,image/webp" className="text-xs" onChange={(e) => handleImageUpload(e.target.files?.[0])} />
                  {formData.image && (
                    <img src={formData.image} alt="Preview" className="h-10 w-10 rounded-lg object-cover border bg-white" />
                  )}
                </div>
                <label className="flex items-center gap-2 text-xs font-bold text-slate-700">
                  <input
                    type="checkbox"
                    checked={formData.isActive}
                    onChange={(e) => setFormData({ ...formData, isActive: e.target.checked })}
                  />
                  Active
                </label>
              </div>

              <div className="flex gap-3 pt-3 border-t border-slate-100">
                <button type="button" onClick={closeForm} className="flex-1 py-3 border border-slate-200 text-slate-600 font-bold rounded-2xl text-xs uppercase">
                  Cancel
                </button>
                <button type="submit" disabled={busy} className="flex-1 py-3 bg-indigo-600 text-white font-bold rounded-2xl shadow-lg text-xs uppercase disabled:opacity-60">
                  {busy ? 'Saving...' : 'Save Product'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Brand Transfer Modal */}
      {transferProduct && isSuperAdmin && (
        <div className="fixed inset-0 z-[120] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm">
          <div className="bg-white rounded-3xl p-6 max-w-md w-full shadow-2xl space-y-4">
            <h3 className="text-lg font-black text-slate-800">Transfer Product Brand</h3>
            <p className="text-sm text-slate-600">
              Move <strong>{transferProduct.name}</strong> from{' '}
              <strong>{getBrandObj(transferProduct.brandId)?.name || transferProduct.brandId}</strong> to another brand. This action is recorded in the audit log.
            </p>
            <select
              value={transferTargetBrandId}
              onChange={(e) => setTransferTargetBrandId(e.target.value)}
              className="w-full px-3 py-2.5 border border-slate-200 rounded-xl text-sm font-bold"
            >
              <option value="">Select target brand...</option>
              {brands
                .filter((b) => b.id !== (transferProduct.brandId || 'amfp'))
                .map((b) => (
                  <option key={b.id} value={b.id}>{b.name}</option>
                ))}
            </select>
            <div className="flex justify-end gap-2">
              <button onClick={() => setTransferProduct(null)} className="px-4 py-2 rounded-xl bg-slate-100 text-slate-700 text-xs font-bold">
                Cancel
              </button>
              <button
                onClick={handleTransferBrand}
                disabled={busy || !transferTargetBrandId}
                className="px-4 py-2 rounded-xl bg-indigo-600 text-white text-xs font-bold disabled:opacity-50"
              >
                {busy ? 'Transferring...' : 'Transfer Brand'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Bulk Import Modal */}
      {showImportModal && isSuperAdmin && (
        <div className="fixed inset-0 z-[120] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm">
          <div className="bg-white rounded-3xl p-6 max-w-xl w-full shadow-2xl space-y-4">
            <h3 className="text-lg font-black text-slate-800">Bulk Import Products (Super Admin)</h3>
            <p className="text-xs text-slate-500">
              Paste CSV (with header row: <code>name,productType,unit,defaultRate,wholesaleRate,gstPercent,hsnCode,sku,category,currentStock,brandId</code>) or a JSON array.
            </p>
            <label className="block">
              <span className="text-xs font-bold text-slate-600">Default Brand (when row omits brandId)</span>
              <select
                value={importDefaultBrandId}
                onChange={(e) => setImportDefaultBrandId(e.target.value)}
                className="mt-1 w-full px-3 py-2 border border-slate-200 rounded-xl text-sm font-bold"
              >
                {brands.map((b) => (
                  <option key={b.id} value={b.id}>{b.name}</option>
                ))}
              </select>
            </label>
            <textarea
              rows={8}
              value={importText}
              onChange={(e) => setImportText(e.target.value)}
              placeholder={'name,productType,unit,defaultRate,wholesaleRate,gstPercent,hsnCode,category,currentStock\nBrake Pad Set,Automobile,set,850,720,18,8708,Brake & Clutch,5\nAmplifier Repair Service,Service,service,600,600,18,9987,Amplifier Repair,0\n8GB DDR4 Laptop RAM,Computer,pcs,1650,1450,18,8473,RAM & Storage,3\nParacetamol 500mg,Medicine,strip,30,22,12,3004,Tablets & Capsules,20'}
              className="w-full p-3 border border-slate-200 rounded-2xl font-mono text-xs"
            />
            <div className="flex justify-end gap-2">
              <button onClick={() => setShowImportModal(false)} className="px-4 py-2 rounded-xl bg-slate-100 text-slate-700 text-xs font-bold">
                Cancel
              </button>
              <button onClick={handleBulkImport} disabled={busy || !importText.trim()} className="px-5 py-2 rounded-xl bg-indigo-600 text-white text-xs font-bold disabled:opacity-50">
                {busy ? 'Importing...' : 'Import Products'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Barcode Print Modal */}
      {printBarcodeProduct && (
        <div className="fixed inset-0 z-[120] flex items-center justify-center p-4 bg-slate-900/80 backdrop-blur-md">
          <div className="bg-white w-full max-w-md rounded-[32px] shadow-2xl border border-slate-200 p-8 flex flex-col items-center">
            <h3 className="text-xl font-bold mb-4">Print Label</h3>
            <div className="bg-white p-4 border-2 border-dashed border-slate-300 rounded-xl mb-6 flex flex-col items-center space-y-3 w-full" id="barcode-print-area">
              <span className="text-[10px] font-black uppercase text-indigo-600">
                {getBrandObj(printBarcodeProduct.brandId)?.name || ''}
              </span>
              <h4 className="font-bold text-lg text-center">{printBarcodeProduct.name}</h4>
              <p className="text-xl font-black text-indigo-600">₹{printBarcodeProduct.defaultRate}</p>
              {printBarcodeProduct.barcodeNumber || printBarcodeProduct.code ? (
                <Barcode value={printBarcodeProduct.barcodeNumber || printBarcodeProduct.code || ''} width={2} height={60} fontSize={14} />
              ) : (
                <QRCodeSVG value={`PROD:${printBarcodeProduct.id}`} size={120} />
              )}
            </div>
            <div className="flex gap-4 w-full">
              <button onClick={() => setPrintBarcodeProduct(null)} className="flex-1 py-3 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-xl">
                Close
              </button>
              <button
                onClick={() => printElement('barcode-print-area', `Label ${printBarcodeProduct.name}`)}
                className="flex-1 py-3 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-xl shadow-lg"
              >
                Print Label
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Confirm Modal */}
      {deleteConfirmId && productToDelete && isSuperAdmin && (
        <div className="fixed inset-0 z-[110] flex items-center justify-center p-4 bg-slate-900/80 backdrop-blur-md">
          <div className="bg-white w-full max-w-md rounded-[32px] shadow-2xl overflow-hidden border border-rose-100">
            <div className="bg-rose-50 px-8 py-8 text-center">
              <h3 className="text-2xl font-black text-slate-800 uppercase tracking-tight mb-2">Remove Product?</h3>
              <p className="text-sm text-slate-500 font-medium">
                Remove <span className="font-black text-rose-600 uppercase">"{productToDelete.name}"</span> from the active catalog?
              </p>
            </div>
            <div className="p-6 flex flex-col gap-2">
              <button onClick={confirmDelete} className="w-full py-3.5 bg-rose-600 hover:bg-rose-700 text-white font-black rounded-2xl uppercase text-xs">
                Yes, Remove Product
              </button>
              <button onClick={() => setDeleteConfirmId(null)} className="w-full py-3.5 bg-slate-50 hover:bg-slate-100 text-slate-600 font-black rounded-2xl uppercase text-xs">
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default Products;
