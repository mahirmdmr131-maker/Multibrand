import React, { useState, useEffect } from 'react';
import { AppData, Product, StockMovement } from '../types';
import { useBrands } from '../src/context/BrandContext';
import { adjustInventoryOnServer, transferInventoryOnServer, fetchStockMovements } from '../services/apiService';
import { ITEM_TYPES, getItemTypeMeta, shouldTrackStock } from '../utils/industryCatalog';

interface InventoryProps {
  data: AppData;
  updateData: (newData: Partial<AppData>) => void;
}

export const Inventory: React.FC<InventoryProps> = ({ data, updateData }) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [filterType, setFilterType] = useState<string>('All');
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);

  const [adjustmentQty, setAdjustmentQty] = useState(0);
  const [adjustmentReason, setAdjustmentReason] = useState('Stock Check');

  const { brands, selectedBrandId, getBrand } = useBrands();
  const [viewMode, setViewMode] = useState<'stock' | 'movements'>('stock');
  const [movements, setMovements] = useState<StockMovement[]>(data.stockMovements || []);
  const [transferTargetBrandId, setTransferTargetBrandId] = useState('');
  const [transferQty, setTransferQty] = useState(0);
  const [transferNote, setTransferNote] = useState('');
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const loadMovements = () => {
    fetchStockMovements()
      .then((rows) => { if (Array.isArray(rows)) setMovements(rows); })
      .catch(() => {});
  };

  useEffect(() => {
    loadMovements();
  }, []);

  const products = data.products || [];

  const handleAdjustment = async () => {
    if (!selectedProduct || adjustmentQty === 0) return;
    setBusy(true);
    setNotice(null);
    try {
      const res = await adjustInventoryOnServer({
        productId: selectedProduct.id,
        quantityDelta: adjustmentQty,
        reason: adjustmentReason,
      });
      const newStock = res?.product?.currentStock ?? (selectedProduct.currentStock || 0) + adjustmentQty;
      const updatedProducts = products.map(p =>
        p.id === selectedProduct.id ? { ...p, currentStock: newStock } : p
      );
      updateData({ products: updatedProducts });
      setSelectedProduct({ ...selectedProduct, currentStock: newStock });
      setAdjustmentQty(0);
      setNotice({ type: 'ok', text: 'Stock adjusted and logged on server.' });
      loadMovements();
    } catch (e: any) {
      setNotice({ type: 'err', text: e.message || 'Stock adjustment failed' });
    } finally {
      setBusy(false);
    }
  };

  const handleTransfer = async () => {
    if (!selectedProduct || !transferTargetBrandId || transferQty <= 0) return;
    setBusy(true);
    setNotice(null);
    try {
      const res = await transferInventoryOnServer({
        fromProductId: selectedProduct.id,
        quantity: transferQty,
        reason: `${transferNote || 'Inter-brand stock transfer'} -> target brand ${transferTargetBrandId}`,
      });
      const newStock = res?.sourceProduct?.currentStock ?? Math.max(0, (selectedProduct.currentStock || 0) - transferQty);
      const updatedProducts = products.map(p =>
        p.id === selectedProduct.id ? { ...p, currentStock: newStock } : p
      );
      updateData({ products: updatedProducts });
      setSelectedProduct({ ...selectedProduct, currentStock: newStock });
      setTransferQty(0);
      setTransferNote('');
      setNotice({ type: 'ok', text: `Transferred ${transferQty} ${selectedProduct.unit} (product master brand unchanged).` });
      loadMovements();
    } catch (e: any) {
      setNotice({ type: 'err', text: e.message || 'Stock transfer failed' });
    } finally {
      setBusy(false);
    }
  };

  const filteredProducts = products.filter(p => {
    if (selectedBrandId !== 'all' && (p.brandId || 'amfp') !== selectedBrandId) {
      return false;
    }
    if (filterType === 'NegativeStock') {
      return shouldTrackStock(p) && (p.currentStock ?? 0) < 0;
    }
    if (filterType === 'LowStock') {
      return shouldTrackStock(p) && (p.currentStock || 0) <= (p.minThreshold || 5);
    }
    if (filterType === 'NonStock') {
      return !shouldTrackStock(p);
    }
    if (filterType !== 'All' && (p.productType || 'Product') !== filterType) {
      return false;
    }
    if (searchTerm) {
      const q = searchTerm.toLowerCase();
      return p.name.toLowerCase().includes(q) || 
             (p.code && p.code.toLowerCase().includes(q)) ||
             (p.sku && p.sku.toLowerCase().includes(q)) ||
             (p.partNumber && p.partNumber.toLowerCase().includes(q)) ||
             (p.category && p.category.toLowerCase().includes(q));
    }
    return true;
  });

  return (
    <div className="space-y-6 flex flex-col h-full">
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
        <div>
          <h2 className="text-2xl font-bold text-gray-800 dark:text-white">Inventory Management</h2>
          <p className="text-sm text-gray-500 dark:text-gray-400">Brand-wise stock levels, adjustments, transfers, and movement audit trail</p>
        </div>
        <div className="flex bg-white border border-slate-200 rounded-xl p-1 gap-1">
          <button
            onClick={() => setViewMode('stock')}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold ${viewMode === 'stock' ? 'bg-indigo-600 text-white' : 'text-slate-600'}`}
          >
            Stock Levels
          </button>
          <button
            onClick={() => { setViewMode('movements'); loadMovements(); }}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold ${viewMode === 'movements' ? 'bg-indigo-600 text-white' : 'text-slate-600'}`}
          >
            Movements ({movements.length})
          </button>
        </div>
      </div>

      {notice && (
        <div role={notice.type === 'err' ? 'alert' : 'status'} className={`px-4 py-3 rounded-2xl border text-xs font-bold flex justify-between items-center ${notice.type === 'err' ? 'bg-rose-50 border-rose-200 text-rose-700' : 'bg-emerald-50 border-emerald-200 text-emerald-700'}`}>
          <span>{notice.text}</span>
          <button onClick={() => setNotice(null)}>✕</button>
        </div>
      )}

      {viewMode === 'movements' && (
        <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 shadow-sm overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 border-b text-slate-500 uppercase">
              <tr>
                <th className="p-3">Time</th>
                <th className="p-3">Type</th>
                <th className="p-3">Brand</th>
                <th className="p-3">Product</th>
                <th className="p-3 text-right">Delta</th>
                <th className="p-3">Reason / Note</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {movements.map((m) => (
                <tr key={m.id}>
                  <td className="p-3 text-slate-500">{new Date(m.createdAt).toLocaleString()}</td>
                  <td className="p-3 font-bold uppercase">{m.movementType}</td>
                  <td className="p-3">{getBrand(m.brandId)?.name || m.brandId}</td>
                  <td className="p-3 font-semibold">{products.find(p => p.id === m.productId)?.name || m.productId}</td>
                  <td className={`p-3 text-right font-black ${m.quantityDelta < 0 ? 'text-rose-600' : 'text-emerald-600'}`}>
                    {m.quantityDelta > 0 ? `+${m.quantityDelta}` : m.quantityDelta}
                  </td>
                  <td className="p-3 text-slate-600">{m.notes || m.referenceType || '-'}</td>
                </tr>
              ))}
              {movements.length === 0 && (
                <tr><td colSpan={6} className="p-8 text-center text-slate-400 font-semibold">No stock movements recorded yet.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      <div className="flex flex-col md:flex-row gap-4 bg-white dark:bg-slate-800 p-4 rounded-2xl shadow-sm border border-slate-200 dark:border-slate-700">
        <input 
          type="text"
          placeholder="Search products, SKU..."
          value={searchTerm}
          onChange={(e) => setSearchTerm(e.target.value)}
          className="flex-1 p-2 border rounded-xl dark:bg-slate-900 dark:border-slate-700 dark:text-white"
        />
        <select 
          value={filterType}
          onChange={(e) => setFilterType(e.target.value)}
          className="p-2 border rounded-xl dark:bg-slate-900 dark:border-slate-700 dark:text-white text-xs font-bold"
        >
          <option value="All">All Items</option>
          <option value="NegativeStock">Negative / Deficit (Billed Ahead)</option>
          <option value="LowStock">Low Stock Alerts</option>
          <option value="NonStock">Services / Non-Stock</option>
          {ITEM_TYPES.map((t) => (
            <option key={t.value} value={t.value}>{t.label}</option>
          ))}
        </select>
      </div>

      <div className="flex flex-col lg:flex-row gap-6 flex-1 overflow-hidden">
        {/* Left Side: Product List */}
        <div className="w-full lg:w-2/3 bg-white dark:bg-slate-800 rounded-2xl shadow-sm border border-slate-200 dark:border-slate-700 overflow-hidden flex flex-col">
          <div className="overflow-auto flex-1">
            <table className="w-full text-left">
              <thead className="bg-slate-50 dark:bg-slate-900 border-b dark:border-slate-700 sticky top-0 z-10">
                <tr>
                  <th className="p-4 font-bold text-sm text-slate-600 dark:text-slate-300">Product</th>
                  <th className="p-4 font-bold text-sm text-slate-600 dark:text-slate-300">Type</th>
                  <th className="p-4 font-bold text-sm text-slate-600 dark:text-slate-300 text-right">Stock</th>
                  <th className="p-4 font-bold text-sm text-slate-600 dark:text-slate-300 text-center">Action</th>
                </tr>
              </thead>
              <tbody>
                {filteredProducts.map(p => {
                  const tracks = shouldTrackStock(p);
                  const stock = p.currentStock || 0;
                  const min = p.minThreshold || 5;
                  const isNegative = tracks && stock < 0;
                  const isLow = tracks && stock <= min;
                  const meta = getItemTypeMeta(p.productType);

                  return (
                    <tr key={p.id} className={`border-b last:border-0 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-900/50 ${isNegative ? 'bg-amber-50/40' : ''}`}>
                      <td className="p-4">
                        <div className="font-semibold text-slate-800 dark:text-white">{p.name}</div>
                        <div className="flex flex-wrap items-center gap-2 mt-0.5">
                          <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 border border-indigo-100">
                            {getBrand(p.brandId)?.name || p.brandId || 'Default'}
                          </span>
                          {p.code && <span className="text-xs font-mono text-slate-500">SKU: {p.code}</span>}
                          {isNegative && (
                            <span className="text-[10px] font-black px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 border border-amber-200 uppercase">
                              Billed Ahead of Stock
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="p-4">
                        <span className={`text-xs font-bold px-2 py-1 rounded border ${meta.badgeClass}`}>
                          {meta.shortLabel}
                        </span>
                      </td>
                      <td className="p-4 text-right">
                        {tracks ? (
                          <>
                            <span className={`font-bold text-lg ${isNegative ? 'text-amber-700' : isLow ? 'text-rose-600' : 'text-slate-800 dark:text-white'}`}>
                              {stock}
                            </span>
                            <span className="text-xs text-slate-500 ml-1">{p.unit}</span>
                          </>
                        ) : (
                          <span className="text-xs font-bold text-sky-600">No Stock</span>
                        )}
                      </td>
                      <td className="p-4 text-center">
                        <button 
                          onClick={() => setSelectedProduct(p)}
                          className={`px-3 py-1.5 text-xs font-bold rounded-lg ${
                            selectedProduct?.id === p.id 
                              ? 'bg-indigo-600 text-white' 
                              : 'bg-indigo-50 text-indigo-700 hover:bg-indigo-100 dark:bg-indigo-900/30 dark:text-indigo-300'
                          }`}
                        >
                          Manage
                        </button>
                      </td>
                    </tr>
                  );
                })}
                {filteredProducts.length === 0 && (
                  <tr>
                    <td colSpan={4} className="p-12 text-center text-slate-500">
                      No products found matching criteria.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Right Side: Product Details & Adjustment */}
        <div className="w-full lg:w-1/3 bg-white dark:bg-slate-800 rounded-2xl shadow-sm border border-slate-200 dark:border-slate-700 p-6 flex flex-col">
          {selectedProduct ? (
            <div className="space-y-6">
              <div className="border-b dark:border-slate-700 pb-4">
                <h3 className="text-xl font-bold">{selectedProduct.name}</h3>
                <p className="text-sm text-slate-500 font-mono mt-1">SKU: {selectedProduct.code || 'N/A'}</p>
                <div className="mt-4 flex gap-4">
                  <div className="bg-slate-50 dark:bg-slate-900 p-3 rounded-xl flex-1 text-center">
                    <p className="text-xs text-slate-500 uppercase font-bold tracking-wider">Current Stock</p>
                    <p className="text-2xl font-black mt-1 text-indigo-600">{selectedProduct.currentStock || 0} <span className="text-sm text-slate-500">{selectedProduct.unit}</span></p>
                  </div>
                  <div className="bg-slate-50 dark:bg-slate-900 p-3 rounded-xl flex-1 text-center">
                    <p className="text-xs text-slate-500 uppercase font-bold tracking-wider">Min Threshold</p>
                    <p className="text-xl font-bold mt-1 text-slate-700 dark:text-slate-300">{selectedProduct.minThreshold || 5}</p>
                  </div>
                </div>
              </div>

              <div>
                <h4 className="font-bold text-sm uppercase tracking-wider text-slate-500 mb-4">Stock Adjustment</h4>
                <div className="space-y-4">
                  <div>
                    <label className="block text-sm font-medium mb-1">Adjustment Quantity (Use +/-)</label>
                    <input 
                      type="number" 
                      value={adjustmentQty}
                      onChange={(e) => setAdjustmentQty(Number(e.target.value))}
                      className="w-full p-2 border rounded-xl dark:bg-slate-900 dark:border-slate-700 dark:text-white"
                      placeholder="e.g. 5 or -2"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium mb-1">Reason</label>
                    <select 
                      value={adjustmentReason}
                      onChange={(e) => setAdjustmentReason(e.target.value)}
                      className="w-full p-2 border rounded-xl dark:bg-slate-900 dark:border-slate-700 dark:text-white"
                    >
                      <option value="Stock Check">Physical Stock Check</option>
                      <option value="Damaged">Damaged / Wastage</option>
                      <option value="Return">Customer Return</option>
                      <option value="Internal Use">Internal Consumption</option>
                    </select>
                  </div>
                  <button 
                    onClick={handleAdjustment}
                    disabled={adjustmentQty === 0 || busy}
                    className="w-full bg-indigo-600 text-white px-4 py-2 rounded-xl font-bold hover:bg-indigo-700 disabled:opacity-50"
                  >
                    {busy ? 'Applying...' : 'Apply Adjustment'}
                  </button>
                  {(selectedProduct.currentStock || 0) < 0 && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={async () => {
                        const delta = Math.abs(selectedProduct.currentStock || 0);
                        setBusy(true);
                        setNotice(null);
                        try {
                          const res = await adjustInventoryOnServer({
                            productId: selectedProduct.id,
                            quantityDelta: delta,
                            reason: 'Reconcile negative stock deficit to zero',
                          });
                          const newStock = res?.product?.currentStock ?? 0;
                          updateData({ products: products.map(p => p.id === selectedProduct.id ? { ...p, currentStock: newStock } : p) });
                          setSelectedProduct({ ...selectedProduct, currentStock: newStock });
                          setNotice({ type: 'ok', text: `Reconciled deficit (+${delta} ${selectedProduct.unit}).` });
                          loadMovements();
                        } catch (e: any) {
                          setNotice({ type: 'err', text: e.message || 'Reconcile failed' });
                        } finally {
                          setBusy(false);
                        }
                      }}
                      className="w-full bg-amber-100 text-amber-900 border border-amber-200 px-4 py-2 rounded-xl text-xs font-bold hover:bg-amber-200 disabled:opacity-50"
                    >
                      Reconcile Deficit to 0 (+{Math.abs(selectedProduct.currentStock || 0)} {selectedProduct.unit})
                    </button>
                  )}
                  <p className="text-xs text-slate-500 text-center mt-2">
                    New Stock will be: {(selectedProduct.currentStock || 0) + adjustmentQty} {selectedProduct.unit}
                  </p>
                </div>

                {brands.length > 1 && (
                  <div className="mt-6 pt-5 border-t dark:border-slate-700 space-y-3">
                    <h4 className="font-bold text-xs uppercase tracking-wider text-slate-500">Inter-Brand Stock Transfer</h4>
                    <p className="text-[11px] text-slate-500">Transfers quantity for operations without changing the product master's assigned brand.</p>
                    <select
                      value={transferTargetBrandId}
                      onChange={(e) => setTransferTargetBrandId(e.target.value)}
                      className="w-full p-2 border rounded-xl text-xs font-bold"
                    >
                      <option value="">Target Brand...</option>
                      {brands.filter((b) => b.id !== (selectedProduct.brandId || 'amfp')).map((b) => (
                        <option key={b.id} value={b.id}>{b.name}</option>
                      ))}
                    </select>
                    <input
                      type="number"
                      min="0"
                      step="any"
                      placeholder="Quantity to transfer"
                      value={transferQty || ''}
                      onChange={(e) => setTransferQty(Number(e.target.value))}
                      className="w-full p-2 border rounded-xl text-xs"
                    />
                    <input
                      type="text"
                      placeholder="Transfer note"
                      value={transferNote}
                      onChange={(e) => setTransferNote(e.target.value)}
                      className="w-full p-2 border rounded-xl text-xs"
                    />
                    <button
                      onClick={handleTransfer}
                      disabled={busy || !transferTargetBrandId || transferQty <= 0}
                      className="w-full bg-slate-900 text-white px-4 py-2 rounded-xl text-xs font-bold disabled:opacity-50"
                    >
                      Record Transfer
                    </button>
                  </div>
                )}
              
              <div className="mt-6 border-t dark:border-slate-700 pt-6">
                <h4 className="font-bold text-sm uppercase tracking-wider text-slate-500 mb-4">Batches</h4>
                {selectedProduct.batches && selectedProduct.batches.length > 0 ? (
                  <div className="space-y-2 max-h-40 overflow-y-auto">
                    {selectedProduct.batches.map(b => {
                       const wh = data.warehouses?.find(w => w.id === b.warehouseId);
                       return (
                        <div key={b.batchNumber} className="bg-slate-50 dark:bg-slate-900 p-2 rounded-lg text-xs flex justify-between items-center">
                          <div>
                            <p className="font-bold">{b.batchNumber}</p>
                            <p className="text-slate-500">Exp: {b.expiryDate ? new Date(b.expiryDate).toLocaleDateString() : 'N/A'}</p>
                            {wh && <p className="text-indigo-500 font-bold">Zone: {wh.name}</p>}
                          </div>
                          <div className="text-right">
                            <p className="font-bold text-sm">{b.quantity} {selectedProduct.unit}</p>
                          </div>
                        </div>
                       );
                    })}
                  </div>
                ) : (
                  <p className="text-xs text-slate-500 italic">No batches tracked.</p>
                )}

                <div className="mt-4 p-4 bg-slate-50 dark:bg-slate-900 rounded-xl space-y-3">
                  <h5 className="font-bold text-xs uppercase text-slate-500">Add New Batch</h5>
                  <input type="text" id="newBatchNumber" placeholder="Batch No (e.g. BATCH-01)" className="w-full p-2 border rounded-xl text-xs dark:bg-slate-800 dark:border-slate-700" />
                  <input type="number" id="newBatchQty" placeholder="Quantity" className="w-full p-2 border rounded-xl text-xs dark:bg-slate-800 dark:border-slate-700" />
                  <input type="date" id="newBatchExp" placeholder="Expiry Date" className="w-full p-2 border rounded-xl text-xs dark:bg-slate-800 dark:border-slate-700" />
                  <select id="newBatchWh" className="w-full p-2 border rounded-xl text-xs dark:bg-slate-800 dark:border-slate-700">
                    <option value="">No Storage Zone</option>
                    {(data.warehouses || []).map(w => <option key={w.id} value={w.id}>{w.name}</option>)}
                  </select>
                  <button onClick={() => {
                     const bNo = (document.getElementById('newBatchNumber') as HTMLInputElement).value;
                     const bQty = Number((document.getElementById('newBatchQty') as HTMLInputElement).value);
                     const bExp = (document.getElementById('newBatchExp') as HTMLInputElement).value;
                     const bWh = (document.getElementById('newBatchWh') as HTMLSelectElement).value;
                     
                     if (!bNo || !bQty) {
                       setNotice({ type: 'err', text: 'Batch number and quantity are required.' });
                       return;
                     }
                     
                     updateData({
                       products: data.products.map(p => {
                         if (p.id === selectedProduct.id) {
                           const updatedBatches = [...(p.batches || [])];
                           const existing = updatedBatches.find(b => b.batchNumber === bNo);
                           if (existing) {
                             existing.quantity += bQty;
                           } else {
                             updatedBatches.push({ batchNumber: bNo, quantity: bQty, expiryDate: bExp || undefined, warehouseId: bWh || undefined });
                           }
                           return { ...p, batches: updatedBatches, currentStock: (p.currentStock || 0) + bQty };
                         }
                         return p;
                       })
                     });
                     
                     // Reset fields
                     (document.getElementById('newBatchNumber') as HTMLInputElement).value = '';
                     (document.getElementById('newBatchQty') as HTMLInputElement).value = '';
                     (document.getElementById('newBatchExp') as HTMLInputElement).value = '';
                     (document.getElementById('newBatchWh') as HTMLSelectElement).value = '';
                  }} className="w-full bg-indigo-100 text-indigo-700 font-bold p-2 rounded-xl text-xs hover:bg-indigo-200">
                    Add Batch
                  </button>
                </div>
              </div>

</div>
            </div>
          ) : (
            <div className="flex-1 flex flex-col items-center justify-center text-slate-500">
              <div className="text-4xl mb-4">📦</div>
              <p className="text-center font-medium">Select a product from the list to manage its inventory.</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};