import React from 'react';
import ReactDOM from 'react-dom/client';
import './index.css';
import App from './App';

// Global polyfill for crypto.randomUUID in non-secure or older WebView contexts
if (typeof window !== 'undefined') {
  if (!(window as any).crypto) {
    (window as any).crypto = {};
  }
  if (typeof (window as any).crypto.randomUUID !== 'function') {
    (window as any).crypto.randomUUID = function() {
      return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function(c) {
        const r = Math.random() * 16 | 0;
        const v = c === 'x' ? r : (r & 0x3 | 0x8);
        return v.toString(16);
      });
    };
  }
}


const originalConsoleError = console.error;
const originalConsoleLog = console.log;
const originalConsoleWarn = console.warn;
const originalConsoleInfo = console.info;

const shouldFilter = (args: any[]) => {
  if (typeof args[0] === 'string' && args[0].includes('Realtime got disconnected')) return true;
  if (typeof args[0] === 'string' && args[0].includes('WebSocket connection to')) return true;
  return false;
};

console.error = (...args) => { if (!shouldFilter(args)) originalConsoleError(...args); };
console.log = (...args) => { if (!shouldFilter(args)) originalConsoleLog(...args); };
console.warn = (...args) => { if (!shouldFilter(args)) originalConsoleWarn(...args); };
console.info = (...args) => { if (!shouldFilter(args)) originalConsoleInfo(...args); };



/**
 * Entry point for A M Food Processing Manager.
 * Loads the modular App component which handles routing and state.
 */
const rootElement = document.getElementById('root');
if (!rootElement) throw new Error('Failed to find the root element');

const root = ReactDOM.createRoot(rootElement);
root.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').then((registration) => {
      console.log('ServiceWorker registration successful with scope: ', registration.scope);
    }).catch((err) => {
      console.log('ServiceWorker registration failed: ', err);
    });
  });
}
