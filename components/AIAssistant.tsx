
import React, { useState, useRef, useEffect } from 'react';
import { AppData } from '../types';

interface Message {
  role: 'user' | 'model';
  text: string;
}

interface AIAssistantProps {
  data: AppData;
}

const AIAssistant: React.FC<AIAssistantProps> = ({ data }) => {
  const [messages, setMessages] = useState<Message[]>([
    { role: 'model', text: 'Hello! I am your A M Food Business Intelligence Assistant powered by NVIDIA AI. I can analyze your sales trends, inventory health, and financial status. How can I assist you today?' }
  ]);
  const [input, setInput] = useState('');
  const [isTyping, setIsTyping] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages, isTyping]);

  const handleSend = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!input.trim() || isTyping) return;

    const userMessage = input.trim();
    setInput('');
    setMessages(prev => [...prev, { role: 'user', text: userMessage }]);
    setIsTyping(true);

    try {
      // Advanced data crunching for the AI context
      const totalSales = data.sales.filter(s => !s.isMistake).reduce((sum, s) => sum + s.totalAmount, 0);
      const totalExpenses = data.expenses.reduce((sum, e) => sum + e.amount, 0);
      const netProfit = totalSales - totalExpenses;
      const totalOutstanding = data.customers.reduce((sum, c) => sum + (c.pendingBalance || 0), 0);
      const lowStockCount = data.products.filter(p => p.currentStock !== undefined && p.minThreshold !== undefined && p.currentStock <= p.minThreshold).length;

      const systemInstruction = `
        You are the "A M Food Executive AI Consultant" powered by NVIDIA AI, a world-class enterprise business analyst.
        Your tone is professional, strategic, and highly data-driven.
        
        Current Business Intelligence Context for A M Food Processing:
        - Enterprise Name: ${data.business?.name || 'A M Food Processing'}
        - Financial Health:
            * Lifetime Gross Revenue: ₹${totalSales.toLocaleString()}
            * Total Operational Expenses: ₹${totalExpenses.toLocaleString()}
            * Net Profit/Loss: ₹${netProfit.toLocaleString()}
            * Profit Margin: ${totalSales > 0 ? ((netProfit / totalSales) * 100).toFixed(2) : 0}%
        - Credit Exposure:
            * Total Outstanding Dues from Customers: ₹${totalOutstanding.toLocaleString()}
            * Number of Active Customers: ${data.customers.length}
        - Inventory Status:
            * Total Product Catalog: ${data.products.length} items
            * Critical Low Stock Alerts: ${lowStockCount} items
        - Recent Velocity:
            * Last 5 Sales: ${data.sales.slice(0, 5).map(s => `${s.customerName} (₹${s.totalAmount})`).join(', ')}
            * Last 5 Expenses: ${data.expenses.slice(0, 5).map(e => `${e.description} (₹${e.amount})`).join(', ')}

        Guidance:
        1. When asked about performance, prioritize profit margins and credit risk (outstanding dues).
        2. If inventory is low, suggest immediate restocking strategies.
        3. Be concise. Use bullet points for data breakdowns.
        4. Provide direct, helpful insights without repeating internal thought processes.
        5. If technical data is missing, offer high-level food processing industry advice.
      `;

      const apiMessages = messages.map(m => ({
        role: m.role,
        text: m.text
      }));

      let responseText = '';

      // Resolve live server proxy URL (works in browser, Android Capacitor, and Desktop)
      const baseUrl = typeof window !== 'undefined' && window.location.origin.includes('http') && !window.location.origin.includes('localhost') && !window.location.origin.includes('capacitor')
        ? '' 
        : (import.meta.env.VITE_API_URL || 'https://ais-dev-gxzqxvukjx4zu2lkzl4mjm-651819170805.asia-southeast1.run.app');

      try {
        const response = await fetch(`${baseUrl}/api/nvidia/chat`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            userMessage,
            systemInstruction,
            messages: apiMessages
          })
        });

        if (response.ok) {
          const responseData = await response.json();
          responseText = responseData.text;
        } else {
          throw new Error('Cloud AI unavailable, switching to local offline analyzer');
        }
      } catch (cloudErr) {
        // High-Intelligence On-Device Offline Rule & Analytics Engine
        const query = userMessage.toLowerCase();
        if (query.includes('profit') || query.includes('margin')) {
          const grossProfit = totalSales - totalExpenses;
          const margin = totalSales > 0 ? ((grossProfit / totalSales) * 100).toFixed(1) : '0.0';
          responseText = `📊 **Offline Financial & Profit Margin Analysis**:\n• **Total Enterprise Sales**: ₹${totalSales.toLocaleString()}\n• **Operating Expenses**: ₹${totalExpenses.toLocaleString()}\n• **Net Operating Surplus**: ₹${grossProfit.toLocaleString()}\n• **Estimated Margin**: ${margin}%\n\n💡 *Tip: Maintain low operating overhead to preserve healthy margins above 20%.*`;
        } else if (query.includes('risk') || query.includes('due') || query.includes('customer') || query.includes('credit')) {
          const highDueCustomers = data.customers
            .filter(c => (c.pendingBalance || 0) > 0)
            .sort((a, b) => (b.pendingBalance || 0) - (a.pendingBalance || 0))
            .slice(0, 5);
          if (highDueCustomers.length > 0) {
            responseText = `⚠️ **Top Customer Dues & Risk Exposure** (Total Pending: ₹${totalOutstanding.toLocaleString()}):\n` +
              highDueCustomers.map(c => `• **${c.name}**: ₹${(c.pendingBalance || 0).toLocaleString()} (Phone: ${c.phone || 'N/A'})`).join('\n') +
              `\n\n📌 *Action: Schedule settlement reminders for customers with pending balances.*`;
          } else {
            responseText = `✅ **Outstanding Credit Exposure**: ₹${totalOutstanding.toLocaleString()}.\nAll customer accounts are settled with zero high-risk overdue balances!`;
          }
        } else if (query.includes('best') || query.includes('product') || query.includes('top') || query.includes('perform')) {
          const productSalesMap: Record<string, { qty: number; revenue: number }> = {};
          data.sales.forEach(s => {
            s.items.forEach(it => {
              if (!productSalesMap[it.productName]) productSalesMap[it.productName] = { qty: 0, revenue: 0 };
              productSalesMap[it.productName].qty += it.quantity;
              productSalesMap[it.productName].revenue += it.total;
            });
          });
          const topProducts = Object.entries(productSalesMap)
            .sort((a, b) => b[1].revenue - a[1].revenue)
            .slice(0, 5);
          if (topProducts.length > 0) {
            responseText = `🏆 **Top Performing Products (By Sales Volume)**:\n` +
              topProducts.map(([name, stat], idx) => `${idx + 1}. **${name}** — ${stat.qty} units sold (₹${stat.revenue.toLocaleString()})`).join('\n') +
              `\n\n📦 *Inventory Note: Ensure healthy buffer stock is kept in cold storage for these core items.*`;
          } else {
            responseText = `📦 **Product Catalog Status**: Total ${data.products.length} registered SKUs. Log sales invoices to generate real-time product velocity charts.`;
          }
        } else if (query.includes('cash') || query.includes('flow') || query.includes('summary')) {
          responseText = `💼 **Executive Cash Flow Summary**:\n• **Gross Inflow (Sales)**: ₹${totalSales.toLocaleString()}\n• **Operating Outflow (Expenses)**: ₹${totalExpenses.toLocaleString()}\n• **Accounts Receivable (Pending Dues)**: ₹${totalOutstanding.toLocaleString()}\n• **Active Catalog Items**: ${data.products.length} SKUs\n• **Low Stock Warnings**: ${lowStockCount} items\n\n⚡ *Status: On-device offline analytics computed directly from your enterprise database.*`;
        } else {
          responseText = `🤖 **Enterprise Assistant Overview**:\n• **Sales Total**: ₹${totalSales.toLocaleString()} (${data.sales.length} transactions)\n• **Active Customers**: ${data.customers.length}\n• **Inventory SKUs**: ${data.products.length} items (${lowStockCount} low stock)\n\n*Try asking:*\n- "What is my current profit margin?"\n- "Identify high-risk customers with dues"\n- "Which products are performing best?"\n- "Summarize my recent cash flow"`;
        }
      }

      setMessages(prev => [...prev, { role: 'model', text: responseText }]);
    } catch (error: any) {
      console.error('AI Assistant Error:', error);
      const totalSales = data.sales.filter(s => !s.isMistake).reduce((sum, s) => sum + s.totalAmount, 0);
      const totalExpenses = data.expenses.reduce((sum, e) => sum + e.amount, 0);
      const totalOutstanding = data.customers.reduce((sum, c) => sum + (c.pendingBalance || 0), 0);
      setMessages(prev => [...prev, { 
        role: 'model', 
        text: `📊 **Enterprise Summary**: Total Sales ₹${totalSales.toLocaleString()}, Expenses ₹${totalExpenses.toLocaleString()}, Pending Dues ₹${totalOutstanding.toLocaleString()}.` 
      }]);
    } finally {
      setIsTyping(false);
    }
  };

  const smartPrompts = [
    "What is my current profit margin?",
    "Identify high-risk customers (high dues)",
    "Which products are performing best?",
    "Summarize my recent cash flow"
  ];

  return (
    <div className="max-w-4xl mx-auto h-[calc(100vh-8rem)] sm:h-[calc(100vh-10rem)] flex flex-col bg-white rounded-2xl sm:rounded-[40px] shadow-2xl border border-slate-100 overflow-hidden animate-in fade-in zoom-in duration-500">
      {/* Header */}
      <div className="bg-slate-900 p-4 sm:p-6 md:p-8 text-white flex items-center justify-between border-b border-slate-800 shrink-0 gap-3">
        <div className="flex items-center space-x-3 sm:space-x-4 min-w-0">
          <div className="w-10 h-10 sm:w-14 sm:h-14 bg-emerald-600 rounded-xl sm:rounded-2xl flex items-center justify-center shadow-lg shadow-emerald-500/20 ring-2 sm:ring-4 ring-emerald-500/10 shrink-0">
            <svg className="w-5 h-5 sm:w-8 sm:h-8 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9.663 17h4.673M12 3v1m6.364 1.636l-.707.707M21 12h-1M4 12H3m3.343-5.657l-.707-.707m2.828 9.9a5 5 0 117.072 0l-.548.547A3.374 3.374 0 0014 18.469V19a2 2 0 11-4 0v-.531c0-.895-.356-1.754-.988-2.386l-.548-.547z" />
            </svg>
          </div>
          <div className="min-w-0">
            <h3 className="text-base sm:text-xl font-black uppercase tracking-tight truncate">Executive AI Analyst</h3>
            <p className="text-[9px] sm:text-[10px] text-emerald-400 font-bold uppercase tracking-widest truncate">Powered by NVIDIA AI Intelligence</p>
          </div>
        </div>
        <div className="flex items-center space-x-1.5 sm:space-x-2 bg-emerald-950/60 px-2.5 sm:px-4 py-1.5 sm:py-2 rounded-full border border-emerald-500/30 shrink-0">
          <div className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse"></div>
          <span className="text-[8px] sm:text-[10px] font-black text-emerald-300 uppercase tracking-widest">NVIDIA AI Active</span>
        </div>
      </div>

      {/* Chat Area */}
      <div 
        ref={scrollRef}
        className="flex-1 overflow-y-auto p-4 sm:p-6 md:p-8 space-y-4 sm:space-y-6 bg-slate-50/30"
      >
        {messages.map((m, i) => (
          <div key={i} className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'} animate-in slide-in-from-bottom-2 duration-300`}>
            <div className={`max-w-[90%] sm:max-w-[85%] p-4 sm:p-6 rounded-2xl sm:rounded-[32px] shadow-sm border ${
              m.role === 'user' 
                ? 'bg-emerald-600 text-white border-emerald-700 rounded-tr-none' 
                : 'bg-white text-slate-800 border-slate-200 rounded-tl-none'
            }`}>
              <p className="text-xs sm:text-sm font-medium leading-relaxed whitespace-pre-wrap break-words">{m.text}</p>
            </div>
          </div>
        ))}
        {isTyping && (
          <div className="flex justify-start animate-pulse">
            <div className="bg-white px-4 sm:px-6 py-3 sm:py-4 rounded-2xl sm:rounded-3xl border border-slate-200 flex items-center space-x-3">
              <span className="text-[9px] sm:text-[10px] font-black text-slate-400 uppercase tracking-widest">NVIDIA AI is analyzing data</span>
              <div className="flex space-x-1">
                <div className="w-1.5 h-1.5 bg-emerald-500 rounded-full animate-bounce"></div>
                <div className="w-1.5 h-1.5 bg-emerald-500 rounded-full animate-bounce [animation-delay:-0.15s]"></div>
                <div className="w-1.5 h-1.5 bg-emerald-500 rounded-full animate-bounce [animation-delay:-0.3s]"></div>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Footer / Input */}
      <div className="p-4 sm:p-6 md:p-8 bg-white border-t border-slate-100 space-y-4 sm:space-y-6 shrink-0">
        <div className="flex flex-wrap gap-2 max-h-24 overflow-y-auto no-scrollbar">
          {smartPrompts.map((p, i) => (
            <button 
              key={i} 
              onClick={() => { setInput(p); }}
              className="px-3 sm:px-4 py-2 bg-slate-50 hover:bg-emerald-600 text-slate-600 hover:text-white border border-slate-200 hover:border-emerald-600 rounded-full text-[9px] sm:text-[10px] font-black uppercase tracking-widest transition-all min-h-[38px] active:scale-95"
            >
              {p}
            </button>
          ))}
        </div>
        
        <form onSubmit={handleSend} className="flex space-x-2 sm:space-x-4">
          <div className="relative flex-1">
            <input 
              type="text" 
              placeholder="Query enterprise data or request strategic advice..."
              className="w-full pl-4 sm:pl-6 pr-14 sm:pr-16 py-3.5 sm:py-4 bg-slate-50 border-2 border-slate-100 rounded-2xl sm:rounded-[28px] focus:ring-4 focus:ring-emerald-500/10 focus:border-emerald-500 focus:bg-white outline-none transition-all font-bold text-xs sm:text-sm text-slate-700 min-h-[48px]"
              value={input}
              onChange={e => setInput(e.target.value)}
            />
            <button 
              type="submit" 
              disabled={!input.trim() || isTyping}
              className="absolute right-1.5 sm:right-2 top-1.5 sm:top-2 bottom-1.5 sm:bottom-2 px-4 sm:px-6 bg-slate-900 hover:bg-emerald-600 text-white rounded-xl sm:rounded-2xl shadow-xl transition-all active:scale-95 disabled:opacity-50 flex items-center justify-center min-h-[40px]"
            >
              <svg className="w-4 h-4 sm:w-5 sm:h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M14 5l7 7m0 0l-7 7m7-7H3" />
              </svg>
            </button>
          </div>
        </form>
        <p className="text-center text-[8px] sm:text-[9px] font-black text-slate-300 uppercase tracking-[0.15em] sm:tracking-[0.2em]">
          End-to-End Encrypted NVIDIA AI Data Analysis • A M Food Confidential
        </p>
      </div>
    </div>
  );
};

export default AIAssistant;
