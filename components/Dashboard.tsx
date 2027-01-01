import React, { useState, useMemo } from 'react';
import { AppData, DashboardWidget, DashboardWidgetType } from '../types';
import { AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, PieChart, Pie, Cell, Legend, BarChart, Bar } from 'recharts';
import { canViewSensitiveFinancials, hasPermission } from '../utils/rbac';
import { useBrands } from '../src/context/BrandContext';

interface DashboardProps {
  data: AppData;
  updateData?: (updater: (prev: AppData) => AppData) => void;
}

const formatDate = (dateStr: string) => {
  if (!dateStr) return '';
  return dateStr.split('-').reverse().join('/');
};

const Dashboard: React.FC<DashboardProps> = ({ data, updateData }) => {
  const [isEditing, setIsEditing] = useState(false);
  const isSuperAdmin = data.currentUser?.role === 'super_admin';
  const isAdmin = isSuperAdmin || data.currentUser?.role === 'admin';

  // Granular Sensitive Permission Checks
  const canSeeFinancials = canViewSensitiveFinancials(data.currentUser, data.roles, 'financials');
  const canSeeRevenue = canViewSensitiveFinancials(data.currentUser, data.roles, 'revenue');
  const canSeeDues = canViewSensitiveFinancials(data.currentUser, data.roles, 'dues');
  const canSeeProfit = canViewSensitiveFinancials(data.currentUser, data.roles, 'profit');

  // Aesthetic Greeting
  const greeting = useMemo(() => {
    const hours = new Date().getHours();
    if (hours < 12) return 'Good Morning';
    if (hours < 17) return 'Good Afternoon';
    return 'Good Evening';
  }, []);

  // Temporal Logic
  const today = new Date();
  const todayStr = today.toISOString().split('T')[0];

  const { brands, selectedBrandId, activeBrand, matchesSelectedBrand } = useBrands();

  // Brand-scoped views
  const brandSales = useMemo(() => (data.sales || []).filter(s => !s.isMistake && s.status !== 'Cancelled' && matchesSelectedBrand(s.brandId)), [data.sales, matchesSelectedBrand]);
  const brandExpenses = useMemo(() => (data.expenses || []).filter(e => matchesSelectedBrand(e.brandId)), [data.expenses, matchesSelectedBrand]);
  const brandProducts = useMemo(() => (data.products || []).filter(p => !p.isArchived && matchesSelectedBrand(p.brandId)), [data.products, matchesSelectedBrand]);

  const brandComparison = useMemo(() => {
    if (selectedBrandId !== 'all' || brands.length <= 1) return [];
    return brands.map((b) => {
      const sales = (data.sales || []).filter(s => !s.isMistake && s.status !== 'Cancelled' && (s.brandId || 'amfp') === b.id);
      const exps = (data.expenses || []).filter(e => (e.brandId || 'amfp') === b.id);
      const revenue = sales.reduce((sum, s) => sum + Number(s.totalAmount || 0), 0);
      const expenses = exps.reduce((sum, e) => sum + Number(e.amount || 0), 0);
      return { id: b.id, name: b.name, prefix: b.config?.prefix || '', logo: b.config?.logo, revenue, expenses, net: revenue - expenses, count: sales.length };
    });
  }, [brands, selectedBrandId, data.sales, data.expenses]);

  const totalSales = useMemo(() => brandSales.reduce((sum, s) => sum + s.totalAmount, 0), [brandSales]);
  const todaySales = useMemo(() => brandSales.filter(s => s.date === todayStr).reduce((sum, s) => sum + s.totalAmount, 0), [brandSales, todayStr]);
  const totalExpenses = brandExpenses.reduce((sum, e) => sum + e.amount, 0);
  const profit = totalSales - totalExpenses;
  const totalCustomers = data.customers.length;
  const totalDues = data.customers.reduce((sum, c) => sum + (c.pendingBalance || 0), 0);

  const lowStockProducts = brandProducts.filter(p => 
    p.currentStock !== undefined && p.minThreshold !== undefined && p.currentStock <= p.minThreshold
  );

  // Pie Chart Data (Inventory)
  const inventoryDist = useMemo(() => {
    const counts = { goods: 0, electronics: 0, medical: 0, raw: 0 };
    data.products.forEach(p => {
      if (p.productType === 'Service' || p.productType === 'Software' || p.trackStock === false) return;
      const qty = Math.max(0, p.currentStock || 0);
      if (['Computer', 'Audio', 'Electronics', 'Electrical'].includes(p.productType || '')) counts.electronics += qty;
      else if (['Medicine', 'Surgical'].includes(p.productType || '')) counts.medical += qty;
      else if (['RawMaterial', 'Consumable'].includes(p.productType || '')) counts.raw += qty;
      else counts.goods += qty;
    });
    return [
      { name: 'Products & Parts', value: counts.goods, color: '#6366f1' },
      { name: 'Elec & Audio', value: counts.electronics, color: '#8b5cf6' },
      { name: 'Medical & Pharma', value: counts.medical, color: '#10b981' },
      { name: 'Raw / Consumables', value: counts.raw, color: '#f59e0b' }
    ].filter(d => d.value > 0);
  }, [data.products]);

  // Mfg Efficiency
  const mfgEfficiency = useMemo(() => {
    // Group by month
    const grouped = data.productionRecords?.reduce((acc, rec) => {
      const month = rec.date.substring(0, 7); // YYYY-MM
      if (!acc[month]) acc[month] = { planned: 0, actual: 0 };
      
      const recipe = data.recipes?.find(r => r.id === rec.recipeId);
      const plannedCost = (recipe?.estimatedCost || 0) * rec.quantityProduced;
      const actualCost = rec.costPerUnit * rec.quantityProduced;
      
      acc[month].planned += plannedCost;
      acc[month].actual += actualCost;
      return acc;
    }, {} as Record<string, {planned: number, actual: number}>);
    
    if (!grouped) return [];
    return Object.keys(grouped).sort().slice(-6).map(month => ({
      name: month,
      planned: grouped[month].planned,
      actual: grouped[month].actual
    }));
  }, [data.productionRecords, data.recipes]);

  const chartData = Array.from({ length: 7 }).map((_, i) => {
    const d = new Date();
    d.setDate(d.getDate() - (6 - i));
    const dateStr = d.toISOString().split('T')[0];
    const daySales = brandSales.filter(s => s.date === dateStr).reduce((sum, s) => sum + s.totalAmount, 0);
    const dayExpenses = brandExpenses.filter(e => e.date === dateStr).reduce((sum, e) => sum + e.amount, 0);
    return { name: d.toLocaleDateString(undefined, { weekday: 'short' }), sales: daySales, expenses: dayExpenses };
  });

  const recentActivities = [
    ...brandSales.map(s => ({ type: 'sale' as const, date: s.date, label: `Sale: ${s.customerName}`, amount: s.totalAmount, id: s.id, isMistake: s.isMistake })),
    ...brandExpenses.map(e => ({ type: 'expense' as const, date: e.date, label: e.description, amount: e.amount, id: e.id, isMistake: false }))
  ].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 6);

  const removeWidget = (id: string) => {
    if (!updateData) return;
    updateData(prev => ({ ...prev, dashboardWidgets: prev.dashboardWidgets.filter(w => w.id !== id) }));
  };

  const addWidget = (type: DashboardWidgetType) => {
    if (!updateData) return;
    const titles: Record<DashboardWidgetType, string> = {
      kpi_sales: 'Lifetime Revenue', kpi_sales_today: "Today's Collection", kpi_sales_week: 'Weekly Turnover', kpi_sales_month: 'Monthly Revenue',
      kpi_expenses: 'Expense Tracker', kpi_profit: 'Profit Margin', kpi_customers: 'Customer Base', kpi_dues: 'Outstanding Dues', 
      chart_performance: 'Growth Analytics', list_activity: 'Recent Log', list_low_stock: 'Critical Stock', list_expiry_alerts: 'Expiry Alerts', chart_inventory_dist: 'Inventory Dist.', chart_manufacturing_eff: 'Mfg Efficiency'
    };
    const widths: Record<DashboardWidgetType, 'full' | 'half' | 'third' | 'two-thirds'> = {
      kpi_sales: 'third', kpi_sales_today: 'third', kpi_sales_week: 'third', kpi_sales_month: 'third',
      kpi_expenses: 'third', kpi_profit: 'third', kpi_customers: 'third', kpi_dues: 'third', 
      chart_performance: 'two-thirds', list_activity: 'third', list_low_stock: 'third', list_expiry_alerts: 'third', chart_inventory_dist: 'third', chart_manufacturing_eff: 'two-thirds'
    };
    const colors: Record<string, string> = { kpi_sales: 'indigo', kpi_expenses: 'rose', kpi_profit: 'emerald', kpi_customers: 'sky', kpi_dues: 'amber' };

    updateData(prev => ({
      ...prev,
      dashboardWidgets: [...prev.dashboardWidgets, { id: crypto.randomUUID(), type, title: titles[type], width: widths[type], color: colors[type] || 'indigo' }]
    }));
  };

  const renderWidget = (widget: DashboardWidget) => {
    const widthClass = { 'full': 'col-span-1 md:col-span-3', 'half': 'col-span-1 md:col-span-1.5', 'third': 'col-span-1', 'two-thirds': 'col-span-1 md:col-span-2' }[widget.width];

    const content = (() => {
      switch (widget.type) {
        case 'kpi_sales': 
          return <KpiCard title={widget.title} value={totalSales} color="indigo" gradient="from-indigo-600 to-indigo-800" icon="💰" isRestricted={!canSeeRevenue} />;
        case 'kpi_sales_today': 
          return <KpiCard title={widget.title} value={todaySales} color="emerald" gradient="from-emerald-600 to-teal-700" icon="☀️" isRestricted={!canSeeRevenue} />;
        case 'kpi_expenses': 
          return <KpiCard title={widget.title} value={totalExpenses} color="rose" gradient="from-rose-500 to-rose-700" icon="📉" isRestricted={!canSeeProfit} />;
        case 'kpi_profit': 
          return <KpiCard title={widget.title} value={profit} color="emerald" gradient="from-emerald-500 to-emerald-700" icon="📈" isRestricted={!canSeeProfit} />;
        case 'kpi_customers': 
          return <KpiCard title={widget.title} value={totalCustomers} color="sky" isCurrency={false} gradient="from-sky-500 to-sky-700" icon="👥" />;
        case 'kpi_dues': 
          return <KpiCard title={widget.title} value={totalDues} color="amber" gradient="from-amber-500 to-amber-700" icon="⏳" isRestricted={!canSeeDues} />;
        case 'chart_performance': 
          if (!canSeeFinancials) {
            return (
              <div className="bg-white p-8 rounded-[40px] shadow-sm border border-slate-100 h-full flex flex-col justify-center items-center text-center p-10">
                <div className="w-14 h-14 rounded-2xl bg-amber-50 text-amber-600 flex items-center justify-center text-2xl mb-4 border border-amber-200">
                  🔒
                </div>
                <h4 className="text-sm font-black text-slate-800 uppercase tracking-wider mb-1">Financial Analytics Restricted</h4>
                <p className="text-xs text-slate-400 max-w-xs font-medium">
                  Sales vs Expenses trend charts require Super Admin financial visibility authorization.
                </p>
              </div>
            );
          }
          return (
          <div className="bg-white p-8 rounded-[40px] shadow-2xl border border-slate-100 h-full relative overflow-hidden group">
            <h3 className="text-sm font-black text-slate-400 uppercase tracking-[0.2em] mb-8 flex items-center gap-2">
               <div className="w-2 h-2 rounded-full bg-indigo-500 animate-pulse"></div>
               {widget.title} (Sales vs Expenses)
            </h3>
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={chartData}>
                  <defs>
                    <linearGradient id="gSales" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#6366f1" stopOpacity={0.3}/>
                      <stop offset="95%" stopColor="#6366f1" stopOpacity={0}/>
                    </linearGradient>
                    <linearGradient id="gExp" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#f43f5e" stopOpacity={0.3}/>
                      <stop offset="95%" stopColor="#f43f5e" stopOpacity={0}/>
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                  <XAxis dataKey="name" axisLine={false} tickLine={false} tick={{fill: '#94a3b8', fontSize: 10, fontWeight: 700}} />
                  <YAxis axisLine={false} tickLine={false} tick={{fill: '#94a3b8', fontSize: 10, fontWeight: 700}} />
                  <Tooltip contentStyle={{borderRadius: '24px', border: 'none', boxShadow: '0 20px 50px rgba(0,0,0,0.1)'}} />
                  <Legend iconType="circle" wrapperStyle={{ fontSize: '12px', fontWeight: 700 }} />
                  <Area type="monotone" name="Sales" dataKey="sales" stroke="#6366f1" strokeWidth={5} fillOpacity={1} fill="url(#gSales)" />
                  <Area type="monotone" name="Expenses" dataKey="expenses" stroke="#f43f5e" strokeWidth={5} fillOpacity={1} fill="url(#gExp)" />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </div>
        );
        
        case 'chart_inventory_dist': return (
          <div className="bg-white p-8 rounded-[40px] shadow-2xl border border-slate-100 h-full relative overflow-hidden group">
            <h3 className="text-sm font-black text-slate-400 uppercase tracking-[0.2em] mb-4 flex items-center gap-2">
               <div className="w-2 h-2 rounded-full bg-emerald-500"></div>
               {widget.title}
            </h3>
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie data={inventoryDist} innerRadius={60} outerRadius={90} paddingAngle={5} dataKey="value">
                    {inventoryDist.map((entry, index) => (
                      <Cell key={`cell-${index}`} fill={entry.color} />
                    ))}
                  </Pie>
                  <Tooltip contentStyle={{borderRadius: '16px', border: 'none', boxShadow: '0 10px 30px rgba(0,0,0,0.1)'}} />
                  <Legend iconType="circle" verticalAlign="bottom" wrapperStyle={{ fontSize: '10px', fontWeight: 700 }} />
                </PieChart>
              </ResponsiveContainer>
            </div>
          </div>
        );

        case 'chart_manufacturing_eff': return (
          <div className="bg-white p-8 rounded-[40px] shadow-2xl border border-slate-100 h-full relative overflow-hidden group">
            <h3 className="text-sm font-black text-slate-400 uppercase tracking-[0.2em] mb-8 flex items-center gap-2">
               <div className="w-2 h-2 rounded-full bg-sky-500"></div>
               {widget.title} (Planned vs Actual Cost)
            </h3>
            <div className="h-64">
              {mfgEfficiency.length > 0 ? (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={mfgEfficiency} barGap={8}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                    <XAxis dataKey="name" axisLine={false} tickLine={false} tick={{fill: '#94a3b8', fontSize: 10, fontWeight: 700}} />
                    <YAxis axisLine={false} tickLine={false} tick={{fill: '#94a3b8', fontSize: 10, fontWeight: 700}} />
                    <Tooltip cursor={{fill: 'transparent'}} contentStyle={{borderRadius: '16px', border: 'none', boxShadow: '0 10px 30px rgba(0,0,0,0.1)'}} />
                    <Legend iconType="circle" wrapperStyle={{ fontSize: '12px', fontWeight: 700 }} />
                    <Bar dataKey="planned" name="Planned Cost" fill="#cbd5e1" radius={[4, 4, 0, 0]} barSize={20} />
                    <Bar dataKey="actual" name="Actual Cost" fill="#0ea5e9" radius={[4, 4, 0, 0]} barSize={20} />
                  </BarChart>
                </ResponsiveContainer>
              ) : (
                <div className="h-full flex items-center justify-center text-slate-400 font-bold">No production data</div>
              )}
            </div>
          </div>
        );

        case 'list_activity': return (
          <div className="bg-white p-8 rounded-[40px] shadow-2xl border border-slate-100 h-full">
            <h3 className="text-sm font-black text-slate-400 uppercase tracking-[0.2em] mb-8">{widget.title}</h3>
            <div className="space-y-4">
              {recentActivities.map((act) => (
                <div key={act.id + act.type} className={`flex items-center justify-between p-4 rounded-2xl border-2 transition-all ${act.isMistake ? 'bg-red-50 border-red-100' : 'bg-slate-50 border-transparent hover:border-indigo-100'}`}>
                  <div className="flex items-center space-x-4">
                    <div className={`w-10 h-10 rounded-xl flex items-center justify-center font-black text-sm shadow-sm ${act.type === 'sale' ? 'bg-indigo-600 text-white' : 'bg-rose-500 text-white'}`}>
                      {act.type === 'sale' ? 'S' : 'E'}
                    </div>
                    <div>
                      <p className="font-black text-sm text-slate-800 truncate max-w-[120px]">{act.label}</p>
                      <p className="text-[10px] text-slate-400 font-bold uppercase">{formatDate(act.date)}</p>
                    </div>
                  </div>
                  <div className={`font-black text-sm ${act.type === 'sale' ? 'text-indigo-600' : 'text-rose-600'}`}>₹{act.amount.toLocaleString()}</div>
                </div>
              ))}
            </div>
          </div>
        );
        
        case 'list_expiry_alerts':
          const alerts = data.products.flatMap(p => 
            (p.batches || []).filter(b => b.expiryDate && b.quantity > 0).map(b => {
              const diffTime = new Date(b.expiryDate!).getTime() - new Date().getTime();
              const daysLeft = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
              return { product: p.name, batch: b.batchNumber, daysLeft };
            })
          ).filter(a => a.daysLeft <= 30).sort((a, b) => a.daysLeft - b.daysLeft).slice(0, 5);

          return (
            <div className="bg-white p-8 rounded-[40px] shadow-sm border border-slate-100 flex flex-col h-full hover:shadow-xl transition-shadow relative overflow-hidden group">
              <div className="absolute top-0 right-0 w-48 h-48 bg-amber-50 rounded-full blur-3xl -mr-20 -mt-20 opacity-50 group-hover:opacity-80 transition-opacity"></div>
              <h3 className="text-xl font-black text-slate-800 mb-8 tracking-tight relative z-10 flex items-center gap-3">
                <span className="w-10 h-10 rounded-2xl bg-amber-100 text-amber-600 flex items-center justify-center text-lg">⚠️</span>
                {widget.title}
              </h3>
              <div className="space-y-4 relative z-10 flex-1">
                {alerts.length === 0 ? (
                  <div className="h-32 flex items-center justify-center text-slate-400 font-medium bg-slate-50 rounded-3xl border border-dashed border-slate-200">All stock is safe.</div>
                ) : alerts.map((a, i) => (
                  <div key={i} className="flex items-center justify-between p-4 bg-amber-50/50 hover:bg-amber-50 rounded-2xl transition-colors border border-amber-100/50">
                    <div>
                      <p className="font-bold text-slate-800 text-sm truncate w-40">{a.product}</p>
                      <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest mt-1">Batch {a.batch}</p>
                    </div>
                    <div className={`px-3 py-1.5 rounded-xl text-xs font-black ${a.daysLeft < 0 ? 'bg-rose-100 text-rose-700' : a.daysLeft < 7 ? 'bg-amber-100 text-amber-700' : 'bg-slate-100 text-slate-600'}`}>
                      {a.daysLeft < 0 ? 'Expired' : `${a.daysLeft}d left`}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          );

        case 'list_low_stock': return (
          <div className="bg-white p-8 rounded-[40px] shadow-2xl border border-slate-100 h-full">
            <h3 className="text-sm font-black text-rose-400 uppercase tracking-[0.2em] mb-8 flex items-center gap-2">
               ⚠️ {widget.title}
            </h3>
            <div className="space-y-4">
              {lowStockProducts.slice(0, 5).map(p => (
                <div key={p.id} className="flex items-center justify-between p-4 rounded-2xl bg-rose-50 border border-rose-100">
                  <span className="font-black text-xs text-slate-800 uppercase">{p.name}</span>
                  <span className="font-black text-xs text-rose-600">{p.currentStock || 0} {p.unit}</span>
                </div>
              ))}
              {lowStockProducts.length === 0 && <p className="text-center py-10 text-slate-400 font-bold uppercase text-[10px] tracking-widest">Inventory Secure</p>}
            </div>
          </div>
        );
        default: return null;
      }
    })();

    return (
      <div key={widget.id} className={`${widthClass} relative group animate-in fade-in zoom-in duration-500`}>
        {isEditing && isAdmin && (
          <button onClick={() => removeWidget(widget.id)} className="absolute -top-3 -right-3 z-10 bg-rose-500 text-white p-2 rounded-full shadow-2xl hover:scale-110 transition-transform">
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M6 18L18 6M6 6l12 12" /></svg>
          </button>
        )}
        {content}
      </div>
    );
  };

  return (
    <div className="space-y-12">
      {/* Visual Header */}
      <div className="relative overflow-hidden bg-indigo-900 rounded-[50px] p-12 text-white shadow-[0_30px_60px_rgba(49,46,129,0.4)] flex flex-col items-start gap-8">
        <div className="absolute top-0 right-0 w-[600px] h-[600px] bg-indigo-400 rounded-full blur-[150px] opacity-20 -mr-[250px] -mt-[250px]"></div>
        
        <div className="relative z-10 w-full flex flex-col md:flex-row md:items-end justify-between gap-6">
          <div className="space-y-2">
            <p className="text-indigo-300 font-black uppercase text-[10px] tracking-[0.5em] mb-1">{greeting}, {data.currentUser?.username}</p>
            <h1 className="text-5xl font-black tracking-tight leading-none">Control <span className="text-indigo-400">Center.</span></h1>
          </div>
          {isAdmin && (
            <button 
              onClick={() => setIsEditing(!isEditing)} 
              className={`px-8 py-4 rounded-2xl font-black text-[10px] uppercase tracking-widest transition-all shadow-2xl hover:scale-105 active:scale-95 ${isEditing ? 'bg-emerald-500 text-white' : 'bg-white text-indigo-900'}`}
            >
              {isEditing ? '✓ Finish Setup' : '🎨 Personalize UI'}
            </button>
          )}
        </div>
      </div>

      {isEditing && isAdmin && (
        <div className="bg-white p-12 rounded-[50px] border border-slate-100 shadow-2xl animate-in slide-in-from-top-12 duration-500">
          <h4 className="text-xs font-black text-slate-400 uppercase tracking-[0.4em] mb-10 text-center">Intelligent Insights Library</h4>
          <div className="flex flex-wrap justify-center gap-4">
            {[
              { type: 'kpi_sales_today', label: "Today's Sale" },
              { type: 'kpi_sales', label: 'Total Sale' },
              { type: 'kpi_expenses', label: 'Expenses' },
              { type: 'kpi_profit', label: 'Net Profit' },
              { type: 'kpi_customers', label: 'Customers' },
              { type: 'kpi_dues', label: 'Outstanding' },
              { type: 'chart_performance', label: 'Growth Graph' },
              { type: 'list_activity', label: 'Recent Logs' },
              { type: 'list_low_stock', label: 'Inventory Alerts' }, { type: 'chart_inventory_dist', label: 'Inventory Chart' }, { type: 'chart_manufacturing_eff', label: 'Mfg Chart' }
            ].map(widget => (
              <button 
                key={widget.type} 
                onClick={() => addWidget(widget.type as DashboardWidgetType)} 
                className="px-6 py-3 bg-slate-50 border-2 border-slate-100 rounded-3xl text-[10px] font-black uppercase tracking-widest text-slate-600 hover:border-indigo-600 hover:text-indigo-600 transition-all hover:bg-white shadow-sm"
              >
                + {widget.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {activeBrand && (
        <div className="bg-indigo-50 border border-indigo-200 rounded-2xl px-4 py-3 flex items-center gap-3">
          {activeBrand.config?.logo && <img src={activeBrand.config.logo} alt={activeBrand.name} className="w-8 h-8 rounded-lg object-contain bg-white border border-indigo-100 p-0.5" />}
          <div>
            <p className="text-[10px] font-black uppercase text-indigo-500 tracking-wider">Viewing Brand</p>
            <p className="text-sm font-black text-indigo-950">{activeBrand.name}</p>
          </div>
        </div>
      )}

      {brandComparison.length > 0 && (canSeeRevenue || isAdmin) && (
        <div className="bg-white rounded-3xl border border-slate-200 p-6 shadow-sm space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-black uppercase tracking-wider text-slate-800">Brand-Wise Performance</h3>
            <span className="text-xs text-slate-400 font-semibold">{brandComparison.length} Brands</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {brandComparison.map((bc) => (
              <div key={bc.id} className="p-4 rounded-2xl border border-slate-100 bg-slate-50 space-y-2">
                <div className="flex items-center gap-2.5">
                  {bc.logo ? (
                    <img src={bc.logo} alt={bc.name} className="w-8 h-8 rounded-lg object-contain bg-white border border-slate-200 p-0.5" />
                  ) : (
                    <div className="w-8 h-8 rounded-lg bg-indigo-100 text-indigo-700 text-xs font-black flex items-center justify-center">
                      {(bc.prefix || bc.name.slice(0, 2)).slice(0, 2)}
                    </div>
                  )}
                  <div className="min-w-0">
                    <p className="font-black text-sm text-slate-800 truncate">{bc.name}</p>
                    <p className="text-[10px] text-slate-400 font-bold">{bc.count} invoices</p>
                  </div>
                </div>
                <div className="grid grid-cols-3 gap-2 pt-2 border-t border-slate-200/70 text-xs">
                  <div>
                    <span className="text-[9px] uppercase font-bold text-slate-400 block">Sales</span>
                    <span className="font-black text-emerald-700">₹{bc.revenue.toLocaleString()}</span>
                  </div>
                  <div>
                    <span className="text-[9px] uppercase font-bold text-slate-400 block">Exp</span>
                    <span className="font-black text-rose-600">₹{bc.expenses.toLocaleString()}</span>
                  </div>
                  <div>
                    <span className="text-[9px] uppercase font-bold text-slate-400 block">Net</span>
                    <span className="font-black text-indigo-700">₹{bc.net.toLocaleString()}</span>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Main Grid */}
      <div className="grid grid-cols-1 md:grid-cols-3 lg:grid-cols-3 gap-10">
        {data.dashboardWidgets.map(renderWidget)}
      </div>

      {/* Aesthetic Footer Summary */}
      {(canSeeRevenue || canSeeDues) && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-8 pb-12">
          {canSeeRevenue && (
            <div className="bg-white p-8 rounded-[32px] border border-slate-100 shadow-sm flex flex-col items-center justify-center text-center hover:shadow-lg transition-shadow">
              <p className="text-[10px] font-black uppercase text-slate-400 tracking-[0.3em] mb-4">Today Turnover</p>
              <div className="text-4xl font-black text-indigo-500">₹{todaySales.toLocaleString()}</div>
            </div>
          )}
          {canSeeDues && (
            <div className="bg-white p-8 rounded-[32px] border border-slate-100 shadow-sm flex flex-col items-center justify-center text-center hover:shadow-lg transition-shadow">
              <p className="text-[10px] font-black uppercase text-slate-400 tracking-[0.3em] mb-4">Due Ratio</p>
              <div className="text-4xl font-black text-amber-500">
                {totalSales > 0 ? ((totalDues / totalSales) * 100).toFixed(1) + '%' : '0%'}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

const KpiCard: React.FC<{ 
  title: string; 
  value: number; 
  color: string; 
  gradient: string; 
  icon: string; 
  isCurrency?: boolean;
  isRestricted?: boolean;
}> = ({ title, value, gradient, icon, isCurrency = true, isRestricted = false }) => {
  if (isRestricted) {
    return (
      <div className="bg-slate-900/90 p-10 rounded-[40px] text-white shadow-xl h-full flex flex-col justify-between group hover:translate-y-[-5px] transition-all duration-300 border border-slate-800 relative overflow-hidden">
        <div className="absolute top-[-10px] right-[-10px] text-7xl opacity-10">🔒</div>
        <div className="flex items-center justify-between relative z-10">
          <h4 className="text-[11px] font-black text-slate-400 uppercase tracking-[0.3em]">{title}</h4>
          <span className="px-2 py-0.5 bg-amber-500/20 text-amber-300 border border-amber-500/30 rounded-full text-[9px] font-black uppercase tracking-wider">
            Protected
          </span>
        </div>
        <div className="mt-12 relative z-10">
          <p className="text-3xl font-mono font-black tracking-widest text-slate-500 select-none">••••••••</p>
          <p className="text-[10px] font-bold text-slate-400 mt-3 flex items-center gap-1.5">
            <span>🔒</span>
            <span>Super Admin Permission Required</span>
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className={`bg-gradient-to-br ${gradient} p-10 rounded-[40px] text-white shadow-[0_20px_40px_rgba(0,0,0,0.15)] h-full flex flex-col justify-between group hover:translate-y-[-10px] transition-all duration-500 cursor-default relative overflow-hidden`}>
      <div className="absolute top-[-20px] right-[-20px] text-8xl opacity-10 group-hover:rotate-12 transition-transform">{icon}</div>
      <h4 className="text-[11px] font-black opacity-60 uppercase tracking-[0.4em] relative z-10">{title}</h4>
      <div className="mt-12 relative z-10">
        <p className="text-5xl font-black tracking-tight">{isCurrency ? '₹' : ''}{value.toLocaleString()}</p>
        <div className="h-1.5 w-12 bg-white/30 rounded-full mt-6 group-hover:w-full transition-all duration-700"></div>
      </div>
    </div>
  );
};

export default Dashboard;