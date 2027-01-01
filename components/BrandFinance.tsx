import React, { useEffect, useState } from 'react';
import {
  listBrands,
  getApiEndpoint,
  listServerBackups,
  createServerBackup,
  downloadServerBackup,
  protectedAdminReset,
  recordFinanceAdjustment,
} from '../services/apiService';
import { Brand } from '../types';

type FinanceTab = 'overview' | 'shared' | 'ledger' | 'adjustments' | 'tax' | 'bank' | 'backups';

const ACCOUNTS = ['cash', 'bank', 'receivable', 'inventory', 'payable', 'tax', 'equity', 'sales', 'other_income', 'cogs', 'expense', 'clearing', 'accrued_expense'];

export default function BrandFinance() {
  const [tab, setTab] = useState<FinanceTab>('overview');
  const [brands, setBrands] = useState<Brand[]>([]);
  const [selectedBrand, setSelectedBrand] = useState<string>('all');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);

  const [accountingRows, setAccountingRows] = useState<any[]>([]);
  const [sharedHistory, setSharedHistory] = useState<any[]>([]);
  const [ledger, setLedger] = useState<any>(null);
  const [taxRegister, setTaxRegister] = useState<any>(null);
  const [bankPending, setBankPending] = useState<any[]>([]);
  const [backups, setBackups] = useState<any[]>([]);

  // Shared Expense Form
  const [seDesc, setSeDesc] = useState('');
  const [seAmount, setSeAmount] = useState('');
  const [seMethod, setSeMethod] = useState<'equal' | 'percentage' | 'sales' | 'custom'>('equal');
  const [seFrom, setSeFrom] = useState(() => new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10));
  const [seTo, setSeTo] = useState(() => new Date().toISOString().slice(0, 10));
  const [seValues, setSeValues] = useState<Record<string, { included: boolean; value: string }>>({});

  // Journal Form
  const [jBrand, setJBrand] = useState('amfp');
  const [jDate, setJDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [jSource, setJSource] = useState('');
  const [jDesc, setJDesc] = useState('');
  const [jDebit, setJDebit] = useState('expense');
  const [jCredit, setJCredit] = useState('cash');
  const [jAmount, setJAmount] = useState('');
  const [jSupplier, setJSupplier] = useState('');

  // Adjustments Form
  const [adjKind, setAdjKind] = useState<'receipt' | 'refund' | 'return'>('receipt');
  const [adjSaleId, setAdjSaleId] = useState('');
  const [adjAmount, setAdjAmount] = useState('');
  const [adjMethod, setAdjMethod] = useState('Cash');
  const [adjRef, setAdjRef] = useState('');

  // Tax Period
  const [taxFrom, setTaxFrom] = useState(() => new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10));
  const [taxTo, setTaxTo] = useState(() => new Date().toISOString().slice(0, 10));

  // Bank Match Form
  const [bmJournalId, setBmJournalId] = useState('');
  const [bmAccount, setBmAccount] = useState('');
  const [bmStmtRef, setBmStmtRef] = useState('');
  const [bmDate, setBmDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [bmAmount, setBmAmount] = useState('');

  // Reset Form
  const [resetScope, setResetScope] = useState<'brand' | 'module' | 'full'>('brand');
  const [resetBrand, setResetBrand] = useState('amfp');
  const [resetConfirm, setResetConfirm] = useState('');
  const [resetPassword, setResetPassword] = useState('');
  const [resetModules, setResetModules] = useState({ sales: true, expenses: true, purchases: true, products: false, futureOrders: true });

  const authHeaders = () => ({
    Authorization: 'Bearer ' + localStorage.getItem('am_auth_token'),
    'Content-Type': 'application/json',
  });

  const apiCall = async (path: string, body?: any, method?: string) => {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const r = await fetch(getApiEndpoint(`/api/finance/${path}`), {
        method: method || (body ? 'POST' : 'GET'),
        headers: authHeaders(),
        body: body ? JSON.stringify(body) : undefined,
      });
      const data = await r.json().catch(() => null);
      if (!r.ok) throw new Error(data?.error || 'Request failed');
      return data;
    } catch (e: any) {
      setError(e.message || 'Operation failed');
      return null;
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    listBrands()
      .then((list: Brand[]) => {
        setBrands(list || []);
        const init: Record<string, { included: boolean; value: string }> = {};
        (list || []).forEach((b) => {
          init[b.id] = { included: true, value: '' };
        });
        setSeValues(init);
        if (list?.[0]?.id) {
          setJBrand(list[0].id);
          setResetBrand(list[0].id);
        }
      })
      .catch(() => {});
  }, []);

  const refreshOverview = async () => {
    const data = await apiCall('accounting');
    if (Array.isArray(data)) setAccountingRows(data);
    const hist = await apiCall('shared-expenses');
    if (Array.isArray(hist)) setSharedHistory(hist);
  };

  const refreshLedger = async () => {
    const data = await apiCall(`ledger/${encodeURIComponent(selectedBrand)}`);
    if (data) setLedger(data);
  };

  const refreshTax = async () => {
    const data = await apiCall(`tax-register?from=${encodeURIComponent(taxFrom)}&to=${encodeURIComponent(taxTo)}`);
    if (data) setTaxRegister(data);
  };

  const refreshBank = async () => {
    const data = await apiCall('bank-pending');
    if (Array.isArray(data)) setBankPending(data);
  };

  const refreshBackups = async () => {
    try {
      const list = await listServerBackups();
      setBackups(Array.isArray(list) ? list : []);
    } catch (e: any) {
      setError(e.message);
    }
  };

  useEffect(() => {
    if (tab === 'overview') refreshOverview();
    if (tab === 'shared') refreshOverview();
    if (tab === 'ledger') refreshLedger();
    if (tab === 'tax') refreshTax();
    if (tab === 'bank') refreshBank();
    if (tab === 'backups') refreshBackups();
  }, [tab, selectedBrand]);

  const submitSharedExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    const included = brands.filter((b) => seValues[b.id]?.included !== false);
    if (!included.length) {
      setError('Select at least one brand for allocation.');
      return;
    }
    const allocations = included.map((b) => {
      if (seMethod === 'percentage') return { brandId: b.id, percentage: seValues[b.id]?.value };
      if (seMethod === 'custom') return { brandId: b.id, amount: Number(seValues[b.id]?.value) };
      return { brandId: b.id };
    });
    const res = await apiCall('shared-expense', {
      id: crypto.randomUUID(),
      description: seDesc,
      amount: Number(seAmount),
      method: seMethod,
      from: seFrom,
      to: seTo,
      allocations,
    });
    if (res) {
      setNotice(`Shared expense allocated via ${seMethod} across ${res.allocations.length} brand(s).`);
      setSeDesc('');
      setSeAmount('');
      refreshOverview();
    }
  };

  const submitJournal = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await apiCall('journal', {
      id: crypto.randomUUID(),
      brandId: jBrand,
      date: jDate,
      source: jSource,
      description: jDesc,
      debit: jDebit,
      credit: jCredit,
      amount: Number(jAmount),
      supplierId: jDebit === 'payable' || jCredit === 'payable' ? jSupplier : null,
    });
    if (res) {
      setNotice('Balanced journal entry posted permanently.');
      setJSource('');
      setJDesc('');
      setJAmount('');
      refreshLedger();
    }
  };

  const submitAdjustment = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await recordFinanceAdjustment(adjKind, {
        saleId: adjSaleId.trim(),
        amount: Number(adjAmount),
        method: adjMethod,
        reference: adjRef.trim(),
        reason: adjRef.trim(),
      });
      setNotice(`${adjKind.charAt(0).toUpperCase() + adjKind.slice(1)} recorded successfully.`);
      setAdjAmount('');
      setAdjRef('');
      refreshOverview();
    } catch (e: any) {
      setError(e.message || 'Adjustment failed');
    } finally {
      setBusy(false);
    }
  };

  const submitBankMatch = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await apiCall('bank-match', {
      journalId: bmJournalId,
      accountRef: bmAccount,
      statementRef: bmStmtRef,
      date: bmDate,
      amount: Number(bmAmount),
    });
    if (res) {
      setNotice('Bank statement matched and clearing entry moved to bank ledger.');
      setBmJournalId('');
      setBmStmtRef('');
      setBmAmount('');
      refreshBank();
    }
  };

  const handleCreateBackup = async (scope: string) => {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const info = await createServerBackup(scope);
      setNotice(`Backup created: ${info.filename} (SHA-256: ${String(info.checksum).slice(0, 12)}…)`);
      refreshBackups();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  const handleReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const res = await protectedAdminReset({
        scope: resetScope,
        brandId: resetScope === 'brand' ? resetBrand : undefined,
        modules: resetModules,
        password: resetPassword,
        confirmation: resetConfirm,
      });
      setNotice(`Reset completed safely after backup ${res.backup?.filename}.`);
      setResetPassword('');
      setResetConfirm('');
      refreshBackups();
      refreshOverview();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  const expectedPhrase =
    resetScope === 'brand' ? `RESET ${resetBrand}` : resetScope === 'module' ? 'RESET MODULES' : 'RESET ALL DATA';

  return (
    <section className="space-y-5 mt-6">
      <div className="bg-white border border-slate-200 rounded-3xl p-6 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-black text-slate-800">Multi-Brand Finance & Accounting</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Consolidated and per-brand management accounts, shared expense allocation, statutory GST register, bank matching, backups, and protected resets.
          </p>
        </div>
        <select
          value={selectedBrand}
          onChange={(e) => setSelectedBrand(e.target.value)}
          className="border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold bg-slate-50"
        >
          <option value="all">All Brands (Consolidated)</option>
          {brands.map((b) => (
            <option key={b.id} value={b.id}>{b.name}</option>
          ))}
        </select>
      </div>

      <div className="flex flex-wrap gap-2">
        {([
          ['overview', 'Brand Accounts'],
          ['shared', 'Shared Expenses'],
          ['ledger', 'Journal & Trial Balance'],
          ['adjustments', 'Receipts / Returns / Refunds'],
          ['tax', 'GST Tax Register'],
          ['bank', 'Bank Matching'],
          ['backups', 'Backups & Reset'],
        ] as [FinanceTab, string][]).map(([key, label]) => (
          <button
            key={key}
            onClick={() => setTab(key)}
            className={`px-4 py-2 rounded-xl text-xs font-bold border transition ${
              tab === key
                ? 'bg-indigo-600 text-white border-indigo-600'
                : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {error && <div role="alert" className="bg-rose-50 border border-rose-200 text-rose-700 px-4 py-3 rounded-2xl text-sm font-semibold">{error}</div>}
      {notice && <div role="status" className="bg-emerald-50 border border-emerald-200 text-emerald-700 px-4 py-3 rounded-2xl text-sm font-semibold">{notice}</div>}

      {tab === 'overview' && (
        <div className="bg-white border border-slate-200 rounded-3xl p-5 shadow-sm overflow-x-auto">
          <div className="flex justify-between items-center mb-3">
            <h3 className="font-black text-slate-800">Brand-Wise P&L and Balances</h3>
            <button onClick={refreshOverview} disabled={busy} className="text-xs font-bold text-indigo-600 hover:underline">Refresh</button>
          </div>
          <table className="w-full text-xs">
            <thead>
              <tr className="text-left uppercase text-slate-400 border-b border-slate-100">
                <th className="py-2 pr-3">Brand</th>
                <th className="py-2 px-2 text-right">Gross Sales</th>
                <th className="py-2 px-2 text-right">Returns</th>
                <th className="py-2 px-2 text-right">Net Sales</th>
                <th className="py-2 px-2 text-right">Tax</th>
                <th className="py-2 px-2 text-right">Receipts</th>
                <th className="py-2 px-2 text-right">Receivable</th>
                <th className="py-2 px-2 text-right">Direct Exp</th>
                <th className="py-2 px-2 text-right">Shared Exp</th>
                <th className="py-2 px-2 text-right">Purchases</th>
                <th className="py-2 pl-2 text-right">Est. Net Profit</th>
              </tr>
            </thead>
            <tbody>
              {accountingRows
                .filter((r) => selectedBrand === 'all' || r.id === selectedBrand)
                .map((r) => (
                  <tr key={r.id} className="border-b border-slate-50">
                    <td className="py-2.5 pr-3 font-bold text-slate-800">{r.name}</td>
                    <td className="py-2.5 px-2 text-right">₹{Number(r.gross_sales || 0).toFixed(2)}</td>
                    <td className="py-2.5 px-2 text-right text-rose-600">₹{Number(r.returns || 0).toFixed(2)}</td>
                    <td className="py-2.5 px-2 text-right font-semibold">₹{Number(r.net_sales || 0).toFixed(2)}</td>
                    <td className="py-2.5 px-2 text-right">₹{Number(r.tax_collected || 0).toFixed(2)}</td>
                    <td className="py-2.5 px-2 text-right text-emerald-700">₹{Number(r.net_receipts || 0).toFixed(2)}</td>
                    <td className="py-2.5 px-2 text-right text-amber-700">₹{Number(r.receivable || 0).toFixed(2)}</td>
                    <td className="py-2.5 px-2 text-right">₹{Number(r.direct_expenses || 0).toFixed(2)}</td>
                    <td className="py-2.5 px-2 text-right">₹{Number(r.shared_expenses || 0).toFixed(2)}</td>
                    <td className="py-2.5 px-2 text-right">₹{Number(r.purchases || 0).toFixed(2)}</td>
                    <td className={`py-2.5 pl-2 text-right font-black ${Number(r.net_profit_estimate) >= 0 ? 'text-emerald-700' : 'text-rose-600'}`}>
                      ₹{Number(r.net_profit_estimate || 0).toFixed(2)}
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'shared' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <form onSubmit={submitSharedExpense} className="bg-white border border-slate-200 rounded-3xl p-5 shadow-sm space-y-3">
            <h3 className="font-black text-slate-800">Allocate Shared Expense</h3>
            <input className="w-full border border-slate-200 rounded-xl px-3 py-2 text-sm" placeholder="Expense description (e.g. Warehouse Rent, Electricity)" value={seDesc} onChange={(e) => setSeDesc(e.target.value)} required />
            <div className="grid grid-cols-2 gap-3">
              <input type="number" step="0.01" min="0.01" className="border border-slate-200 rounded-xl px-3 py-2 text-sm" placeholder="Total amount ₹" value={seAmount} onChange={(e) => setSeAmount(e.target.value)} required />
              <select className="border border-slate-200 rounded-xl px-3 py-2 text-sm" value={seMethod} onChange={(e) => setSeMethod(e.target.value as any)}>
                <option value="equal">Equal Split</option>
                <option value="percentage">Percentage Split</option>
                <option value="sales">Sales-Based Split</option>
                <option value="custom">Custom Amounts</option>
              </select>
            </div>
            {seMethod === 'sales' && (
              <div className="grid grid-cols-2 gap-3">
                <input type="date" className="border border-slate-200 rounded-xl px-3 py-2 text-xs" value={seFrom} onChange={(e) => setSeFrom(e.target.value)} />
                <input type="date" className="border border-slate-200 rounded-xl px-3 py-2 text-xs" value={seTo} onChange={(e) => setSeTo(e.target.value)} />
              </div>
            )}
            <div className="space-y-2 pt-2 border-t border-slate-100">
              {brands.map((b) => (
                <div key={b.id} className="flex items-center gap-3">
                  <input
                    type="checkbox"
                    checked={seValues[b.id]?.included !== false}
                    onChange={(e) =>
                      setSeValues((p) => ({ ...p, [b.id]: { value: p[b.id]?.value || '', included: e.target.checked } }))
                    }
                  />
                  <span className="text-xs font-bold text-slate-700 flex-1">{b.name}</span>
                  {(seMethod === 'percentage' || seMethod === 'custom') && (
                    <input
                      type="number"
                      step="0.01"
                      className="w-28 border border-slate-200 rounded-lg px-2 py-1 text-xs"
                      placeholder={seMethod === 'percentage' ? '%' : '₹'}
                      value={seValues[b.id]?.value || ''}
                      onChange={(e) =>
                        setSeValues((p) => ({ ...p, [b.id]: { included: p[b.id]?.included !== false, value: e.target.value } }))
                      }
                    />
                  )}
                </div>
              ))}
            </div>
            <button type="submit" disabled={busy} className="w-full py-2.5 bg-indigo-600 text-white rounded-xl text-xs font-bold">
              Post Shared Expense Allocation
            </button>
          </form>

          <div className="bg-white border border-slate-200 rounded-3xl p-5 shadow-sm space-y-3">
            <h3 className="font-black text-slate-800">Allocation History</h3>
            {sharedHistory.length === 0 ? (
              <p className="text-xs text-slate-400">No shared expense allocations recorded yet.</p>
            ) : (
              <div className="space-y-2 max-h-80 overflow-y-auto">
                {sharedHistory.map((h) => (
                  <div key={h.id} className="p-3 bg-slate-50 rounded-2xl border border-slate-100 text-xs">
                    <div className="flex justify-between font-bold text-slate-800">
                      <span>{h.description}</span>
                      <span>₹{Number(h.amount).toFixed(2)}</span>
                    </div>
                    <p className="text-slate-500 capitalize mt-0.5">Method: {h.method}</p>
                    <div className="flex flex-wrap gap-1.5 mt-1.5">
                      {(h.allocations || []).map((a: any) => (
                        <span key={a.brandId} className="px-2 py-0.5 bg-white border border-slate-200 rounded text-[11px]">
                          {brands.find((b) => b.id === a.brandId)?.name || a.brandId}: ₹{Number(a.amount).toFixed(2)}
                        </span>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {tab === 'ledger' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <form onSubmit={submitJournal} className="bg-white border border-slate-200 rounded-3xl p-5 shadow-sm space-y-3">
            <h3 className="font-black text-slate-800">Post Balanced Journal Entry</h3>
            <div className="grid grid-cols-2 gap-3">
              <select className="border border-slate-200 rounded-xl px-3 py-2 text-xs" value={jBrand} onChange={(e) => setJBrand(e.target.value)}>
                {brands.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </select>
              <input type="date" className="border border-slate-200 rounded-xl px-3 py-2 text-xs" value={jDate} onChange={(e) => setJDate(e.target.value)} required />
            </div>
            <input className="w-full border border-slate-200 rounded-xl px-3 py-2 text-xs" placeholder="Source Reference (e.g. VCH-001)" value={jSource} onChange={(e) => setJSource(e.target.value)} required />
            <input className="w-full border border-slate-200 rounded-xl px-3 py-2 text-xs" placeholder="Description" value={jDesc} onChange={(e) => setJDesc(e.target.value)} required />
            <div className="grid grid-cols-3 gap-2">
              <select className="border border-slate-200 rounded-xl px-2 py-2 text-xs" value={jDebit} onChange={(e) => setJDebit(e.target.value)}>
                {ACCOUNTS.map((a) => <option key={a} value={a}>DR: {a}</option>)}
              </select>
              <select className="border border-slate-200 rounded-xl px-2 py-2 text-xs" value={jCredit} onChange={(e) => setJCredit(e.target.value)}>
                {ACCOUNTS.map((a) => <option key={a} value={a}>CR: {a}</option>)}
              </select>
              <input type="number" step="0.01" min="0.01" className="border border-slate-200 rounded-xl px-3 py-2 text-xs" placeholder="₹ Amount" value={jAmount} onChange={(e) => setJAmount(e.target.value)} required />
            </div>
            {(jDebit === 'payable' || jCredit === 'payable') && (
              <input className="w-full border border-slate-200 rounded-xl px-3 py-2 text-xs" placeholder="Supplier ID (required for payable)" value={jSupplier} onChange={(e) => setJSupplier(e.target.value)} required />
            )}
            <button type="submit" disabled={busy} className="w-full py-2.5 bg-indigo-600 text-white rounded-xl text-xs font-bold">
              Post Permanent Journal Entry
            </button>
          </form>

          <div className="bg-white border border-slate-200 rounded-3xl p-5 shadow-sm space-y-3">
            <h3 className="font-black text-slate-800">Trial Balance ({selectedBrand})</h3>
            {!ledger ? (
              <p className="text-xs text-slate-400">Loading ledger…</p>
            ) : (
              <>
                <div className="grid grid-cols-3 gap-2 text-xs">
                  <div className="p-2.5 bg-slate-50 rounded-xl"><span className="text-slate-400 block">Sales</span><strong>₹{Number(ledger.sales || 0).toFixed(2)}</strong></div>
                  <div className="p-2.5 bg-slate-50 rounded-xl"><span className="text-slate-400 block">Gross Profit</span><strong>₹{Number(ledger.grossProfit || 0).toFixed(2)}</strong></div>
                  <div className="p-2.5 bg-slate-50 rounded-xl"><span className="text-slate-400 block">Net Profit</span><strong>₹{Number(ledger.netProfit || 0).toFixed(2)}</strong></div>
                </div>
                <table className="w-full text-xs">
                  <thead><tr className="text-left text-slate-400 border-b"><th className="py-1.5">Account</th><th className="text-right">Debit</th><th className="text-right">Credit</th></tr></thead>
                  <tbody>
                    {(ledger.trialBalance || []).map((t: any) => (
                      <tr key={t.account} className="border-b border-slate-50">
                        <td className="py-1.5 font-semibold capitalize">{t.account.replace('_', ' ')}</td>
                        <td className="text-right">₹{Number(t.debit || 0).toFixed(2)}</td>
                        <td className="text-right">₹{Number(t.credit || 0).toFixed(2)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </>
            )}
          </div>
        </div>
      )}

      {tab === 'adjustments' && (
        <form onSubmit={submitAdjustment} className="bg-white border border-slate-200 rounded-3xl p-5 shadow-sm max-w-xl space-y-3">
          <h3 className="font-black text-slate-800">Record Receipt, Return, or Refund</h3>
          <div className="flex gap-2">
            {(['receipt', 'refund', 'return'] as const).map((k) => (
              <button type="button" key={k} onClick={() => setAdjKind(k)} className={`px-3 py-1.5 rounded-xl text-xs font-bold capitalize border ${adjKind === k ? 'bg-indigo-600 text-white border-indigo-600' : 'bg-slate-50 border-slate-200'}`}>
                {k}
              </button>
            ))}
          </div>
          <input className="w-full border border-slate-200 rounded-xl px-3 py-2 text-sm" placeholder="Invoice ID" value={adjSaleId} onChange={(e) => setAdjSaleId(e.target.value)} required />
          {adjKind !== 'return' && (
            <div className="grid grid-cols-2 gap-3">
              <input type="number" step="0.01" min="0.01" className="border border-slate-200 rounded-xl px-3 py-2 text-sm" placeholder="Amount ₹" value={adjAmount} onChange={(e) => setAdjAmount(e.target.value)} required />
              <select className="border border-slate-200 rounded-xl px-3 py-2 text-sm" value={adjMethod} onChange={(e) => setAdjMethod(e.target.value)}>
                <option>Cash</option><option>UPI</option><option>Card</option><option>Bank Transfer</option>
              </select>
            </div>
          )}
          <input className="w-full border border-slate-200 rounded-xl px-3 py-2 text-sm" placeholder={adjKind === 'return' ? 'Return reason' : 'Payment reference / note'} value={adjRef} onChange={(e) => setAdjRef(e.target.value)} required />
          <button type="submit" disabled={busy} className="w-full py-2.5 bg-indigo-600 text-white rounded-xl text-xs font-bold capitalize">
            Record {adjKind}
          </button>
        </form>
      )}

      {tab === 'tax' && (
        <div className="bg-white border border-slate-200 rounded-3xl p-5 shadow-sm space-y-4">
          <div className="flex flex-wrap items-center gap-3">
            <h3 className="font-black text-slate-800 mr-auto">Draft GST Outward Register by Legal Entity</h3>
            <input type="date" className="border border-slate-200 rounded-xl px-3 py-1.5 text-xs" value={taxFrom} onChange={(e) => setTaxFrom(e.target.value)} />
            <input type="date" className="border border-slate-200 rounded-xl px-3 py-1.5 text-xs" value={taxTo} onChange={(e) => setTaxTo(e.target.value)} />
            <button onClick={refreshTax} className="px-4 py-1.5 bg-indigo-600 text-white rounded-xl text-xs font-bold">Load</button>
          </div>
          {taxRegister && (
            <>
              <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-xl p-2.5">{taxRegister.basis}</p>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                {(taxRegister.summaryByEntity || []).map((g: any) => (
                  <div key={`${g.legalEntity}-${g.gstin}`} className="p-3 bg-slate-50 rounded-2xl border border-slate-100 text-xs">
                    <div className="font-black text-slate-800">{g.legalEntity}</div>
                    <div className="text-slate-500">GSTIN: {g.gstin}</div>
                    <div className="mt-2 flex justify-between"><span>Taxable:</span><strong>₹{Number(g.taxableValue || 0).toFixed(2)}</strong></div>
                    <div className="flex justify-between"><span>Tax:</span><strong>₹{Number(g.taxAmount || 0).toFixed(2)}</strong></div>
                    <div className="flex justify-between"><span>Total ({g.invoiceCount} inv):</span><strong>₹{Number(g.totalAmount || 0).toFixed(2)}</strong></div>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      )}

      {tab === 'bank' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <div className="bg-white border border-slate-200 rounded-3xl p-5 shadow-sm space-y-2">
            <h3 className="font-black text-slate-800">Unreconciled Electronic Payments</h3>
            {bankPending.length === 0 ? (
              <p className="text-xs text-slate-400">All posted electronic clearing entries are reconciled.</p>
            ) : (
              bankPending.map((j) => (
                <button
                  key={j.id}
                  type="button"
                  onClick={() => {
                    setBmJournalId(j.id);
                    setBmAmount((Number(j.amountPaise || 0) / 100).toFixed(2));
                  }}
                  className="w-full text-left p-3 bg-slate-50 hover:bg-indigo-50 rounded-xl border border-slate-100 text-xs"
                >
                  <div className="flex justify-between font-bold">
                    <span>{j.sourceRef}</span>
                    <span>₹{(Number(j.amountPaise || 0) / 100).toFixed(2)}</span>
                  </div>
                  <div className="text-slate-500">{j.postingDate} — {j.description}</div>
                </button>
              ))
            )}
          </div>
          <form onSubmit={submitBankMatch} className="bg-white border border-slate-200 rounded-3xl p-5 shadow-sm space-y-3">
            <h3 className="font-black text-slate-800">Match Statement Entry</h3>
            <input className="w-full border border-slate-200 rounded-xl px-3 py-2 text-xs" placeholder="Journal ID" value={bmJournalId} onChange={(e) => setBmJournalId(e.target.value)} required />
            <input className="w-full border border-slate-200 rounded-xl px-3 py-2 text-xs" placeholder="Bank Account Reference" value={bmAccount} onChange={(e) => setBmAccount(e.target.value)} required />
            <input className="w-full border border-slate-200 rounded-xl px-3 py-2 text-xs" placeholder="Unique Statement Line Ref" value={bmStmtRef} onChange={(e) => setBmStmtRef(e.target.value)} required />
            <div className="grid grid-cols-2 gap-3">
              <input type="date" className="border border-slate-200 rounded-xl px-3 py-2 text-xs" value={bmDate} onChange={(e) => setBmDate(e.target.value)} required />
              <input type="number" step="0.01" className="border border-slate-200 rounded-xl px-3 py-2 text-xs" placeholder="Exact amount ₹" value={bmAmount} onChange={(e) => setBmAmount(e.target.value)} required />
            </div>
            <button type="submit" disabled={busy} className="w-full py-2.5 bg-indigo-600 text-white rounded-xl text-xs font-bold">
              Confirm Statement Match
            </button>
          </form>
        </div>
      )}

      {tab === 'backups' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <div className="bg-white border border-slate-200 rounded-3xl p-5 shadow-sm space-y-3">
            <h3 className="font-black text-slate-800">Local Server Backups (SHA-256)</h3>
            <div className="flex flex-wrap gap-2">
              <button disabled={busy} onClick={() => handleCreateBackup('all')} className="px-4 py-2 bg-indigo-600 text-white rounded-xl text-xs font-bold">
                Backup All Brands
              </button>
              {selectedBrand !== 'all' && (
                <button disabled={busy} onClick={() => handleCreateBackup(selectedBrand)} className="px-4 py-2 bg-emerald-600 text-white rounded-xl text-xs font-bold">
                  Backup Selected Brand
                </button>
              )}
            </div>
            <div className="space-y-2 max-h-64 overflow-y-auto pt-2 border-t border-slate-100">
              {backups.length === 0 ? (
                <p className="text-xs text-slate-400">No server backups created yet.</p>
              ) : (
                backups.map((b) => (
                  <div key={b.filename} className="flex items-center justify-between p-2.5 bg-slate-50 rounded-xl text-xs">
                    <div className="min-w-0">
                      <div className="font-mono font-bold truncate">{b.filename}</div>
                      <div className="text-slate-400">{(b.sizeBytes / 1024).toFixed(1)} KB • {new Date(b.createdAt).toLocaleString()}</div>
                    </div>
                    <button onClick={() => downloadServerBackup(b.filename)} className="px-3 py-1 rounded-lg bg-white border border-slate-200 font-bold text-indigo-600 shrink-0 ml-2">
                      Download
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>

          <form onSubmit={handleReset} className="bg-white border border-rose-200 rounded-3xl p-5 shadow-sm space-y-3">
            <h3 className="font-black text-rose-700">Protected Reset (Pre-Reset Backup Enforced)</h3>
            <p className="text-xs text-slate-500">
              A verified server snapshot is saved automatically before any reset runs. Super Admin password reauthentication is required.
            </p>
            <select className="w-full border border-slate-200 rounded-xl px-3 py-2 text-xs" value={resetScope} onChange={(e) => setResetScope(e.target.value as any)}>
              <option value="brand">Reset Single Brand Data</option>
              <option value="module">Reset Selected Modules</option>
              <option value="full">Reset All Transactional Data</option>
            </select>
            {resetScope === 'brand' && (
              <select className="w-full border border-slate-200 rounded-xl px-3 py-2 text-xs" value={resetBrand} onChange={(e) => setResetBrand(e.target.value)}>
                {brands.map((b) => <option key={b.id} value={b.id}>{b.name} ({b.id})</option>)}
              </select>
            )}
            {(resetScope === 'module' || resetScope === 'brand') && (
              <div className="flex flex-wrap gap-3 text-xs">
                {(['sales', 'expenses', 'purchases', 'futureOrders', 'products'] as const).map((m) => (
                  <label key={m} className="flex items-center gap-1.5 capitalize">
                    <input
                      type="checkbox"
                      checked={resetModules[m]}
                      onChange={(e) => setResetModules((p) => ({ ...p, [m]: e.target.checked }))}
                    />
                    {m}
                  </label>
                ))}
              </div>
            )}
            <input
              className="w-full border border-slate-200 rounded-xl px-3 py-2 text-xs font-mono"
              placeholder={`Type exactly: ${expectedPhrase}`}
              value={resetConfirm}
              onChange={(e) => setResetConfirm(e.target.value)}
              required
            />
            <input
              type="password"
              className="w-full border border-slate-200 rounded-xl px-3 py-2 text-xs"
              placeholder="Confirm Super Admin password"
              value={resetPassword}
              onChange={(e) => setResetPassword(e.target.value)}
              required
            />
            <button type="submit" disabled={busy || resetConfirm.trim() !== expectedPhrase} className="w-full py-2.5 bg-rose-600 text-white rounded-xl text-xs font-bold disabled:opacity-50">
              Create Backup & Execute Reset
            </button>
          </form>
        </div>
      )}
    </section>
  );
}
