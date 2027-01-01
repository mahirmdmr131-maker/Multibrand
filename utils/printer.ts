import { Sale, Quotation } from '../types';
import { saveOrDownloadFile, saveOrDownloadBlob } from './fileSaver';
import html2canvas from 'html2canvas';
import jsPDF from 'jspdf';
import QRCode from 'qrcode';
import { Capacitor } from '@capacitor/core';
import { Filesystem, Directory } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';

/**
 * Enhanced Printer Utility for Web, Android WebView / Capacitor Apps & Mobile Browsers
 */

const escapeHtml = (value: string): string =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const safeColor = (value: unknown, fallback = '#000000'): string => {
  const s = String(value ?? '').trim();
  return /^#[0-9a-fA-F]{3,8}$/.test(s) ? s : fallback;
};

const safeImageUrl = (value: unknown): string => {
  const s = String(value ?? '').trim();
  if (/^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(s)) return s;
  if (/^https?:\/\//i.test(s)) return escapeHtml(s);
  return '';
};

let activePrintIframe: HTMLIFrameElement | null = null;

export const printElement = async (elementId: string | HTMLElement, title = 'Invoice') => {
  try {
    let targetEl: HTMLElement | null = null;

    if (typeof elementId === 'string') {
      targetEl = document.getElementById(elementId);
    } else if (elementId instanceof HTMLElement) {
      targetEl = elementId;
    }

    if (!targetEl) {
      console.warn('Target print element not found, using window.print()');
      window.print();
      return;
    }

    // Capacitor / Android: window.print() is often not supported in standard WebView
    // Workaround: Generate PDF and open Share Dialog, which has a native "Print" option
    if (Capacitor.isNativePlatform()) {
      try {
        const canvas = await html2canvas(targetEl, { scale: 2, useCORS: true, backgroundColor: '#ffffff' });
        const imgData = canvas.toDataURL('image/png');
        const pdf = new jsPDF({
          orientation: 'portrait',
          unit: 'mm',
          format: 'a4'
        });
        const pdfWidth = pdf.internal.pageSize.getWidth();
        const pdfHeight = (canvas.height * pdfWidth) / canvas.width;
        pdf.addImage(imgData, 'PNG', 0, 0, pdfWidth, pdfHeight);
        const pdfBlob = pdf.output('blob');
        
        await saveOrDownloadBlob(`${title.replace(/[^a-z0-9]/gi, '_')}.pdf`, pdfBlob);
        return;
      } catch (pdfErr) {
        console.error('Capacitor native print PDF generation failed:', pdfErr);
      }
    }

    // Standard Web Flow
    const androidBridge = (window as any).AndroidBridge;
    if (androidBridge && typeof androidBridge.printDocument === 'function') {
      androidBridge.printDocument(title);
      return;
    }

    // Remove any previous sandbox iframe cleanly before creating a new one
    if (activePrintIframe && document.body.contains(activePrintIframe)) {
      document.body.removeChild(activePrintIframe);
      activePrintIframe = null;
    }

    // Create isolated hidden iframe
    const iframe = document.createElement('iframe');
    iframe.id = 'print-iframe-sandbox';
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    iframe.style.opacity = '0';
    iframe.style.pointerEvents = 'none';
    activePrintIframe = iframe;

    document.body.appendChild(iframe);

    const doc = iframe.contentWindow?.document || iframe.contentDocument;
    if (!doc) {
      window.print();
      return;
    }

    // Copy active parent styles (<style> & <link rel="stylesheet">) so printing works
    // identically offline/LAN without waiting on an external Tailwind CDN script.
    const headStyles: string[] = [];
    document.querySelectorAll('style, link[rel="stylesheet"]').forEach((node) => {
      headStyles.push(node.outerHTML);
    });

    const isThermalEl =
      targetEl.style.width === '58mm' ||
      targetEl.style.width === '80mm' ||
      targetEl.style.fontFamily.toLowerCase().includes('monospace');
    const pageSizeRule =
      targetEl.style.width === '58mm'
        ? '58mm auto'
        : targetEl.style.width === '80mm'
          ? '80mm auto'
          : 'A4 portrait';

    const htmlContent = targetEl.outerHTML;
    const safeTitle = escapeHtml(title);

    doc.open();
    doc.write(`
      <!DOCTYPE html>
      <html>
      <head>
        <title>${safeTitle}</title>
        <meta charset="utf-8">
        <meta name="viewport" content="width=device-width, initial-scale=1.0">
        ${headStyles.join('\n')}
        <style>
          @page { margin: ${isThermalEl ? '0' : '6mm'}; size: ${pageSizeRule}; }
          html, body {
            margin: 0 !important;
            padding: 0 !important;
            background: #ffffff !important;
            color: #000000 !important;
            font-family: ${isThermalEl ? 'monospace' : 'Inter, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif'};
            width: 100%;
            height: auto !important;
            overflow: visible !important;
            box-sizing: border-box;
          }
          * {
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
            box-sizing: border-box;
          }
          .no-print, .no-print * { display: none !important; visibility: hidden !important; }
          #print-engine, #quotation-print-engine, #consolidated-summary-print, #invoice-group-summary-print {
            position: static !important;
            margin: 0 auto !important;
            box-shadow: none !important;
            overflow: visible !important;
            visibility: visible !important;
            display: block !important;
            max-width: 100% !important;
          }
          table { width: 100%; border-collapse: collapse; }
          tr { page-break-inside: avoid; break-inside: avoid; }
          img { max-width: 100%; height: auto; }
        </style>
      </head>
      <body>
        <div style="width:100%; margin: 0 auto;">
          ${htmlContent}
        </div>
      </body>
      </html>
    `);
    doc.close();

    // Trigger print exactly once (prevent duplicate browser print dialogs)
    let printed = false;
    const cleanup = () => {
      if (activePrintIframe === iframe) activePrintIframe = null;
      if (document.body.contains(iframe)) {
        document.body.removeChild(iframe);
      }
    };

    const runPrint = () => {
      if (printed) return;
      printed = true;
      try {
        const win = iframe.contentWindow;
        if (win) {
          win.addEventListener('afterprint', () => setTimeout(cleanup, 300), { once: true });
          win.focus();
          win.print();
        } else {
          window.print();
          cleanup();
        }
      } catch (err) {
        console.warn('Iframe print failed, falling back to window.print', err);
        window.print();
        cleanup();
      }
      // Fallback cleanup in case afterprint does not fire in some browsers
      setTimeout(cleanup, 60000);
    };

    // Wait briefly for copied stylesheets & images inside iframe to finish loading
    const imgs = Array.from(doc.images || []).filter((img) => !img.complete);
    const links = Array.from(doc.querySelectorAll('link[rel="stylesheet"]')).filter((lnk: any) => !lnk.sheet);
    const pending: HTMLElement[] = [...imgs, ...links] as HTMLElement[];
    if (pending.length > 0) {
      let settled = 0;
      const onDone = () => {
        settled += 1;
        if (settled >= pending.length) setTimeout(runPrint, 120);
      };
      pending.forEach((el) => {
        el.addEventListener('load', onDone, { once: true });
        el.addEventListener('error', onDone, { once: true });
      });
      setTimeout(runPrint, 1200);
    } else {
      setTimeout(runPrint, 200);
    }
  } catch (e) {
    console.error('Print utility error:', e);
    window.print();
  }
};

/**
 * Format Sale into raw text for Bluetooth thermal printers or sharing
 */
export const formatSaleAsText = (sale: Sale, template?: any, business?: any): string => {
  const storeName = business?.name || template?.businessName || 'AM';
  let header = `================================\n        ${storeName}\n`;
  if (business?.tagline) {
    header += `   ${business.tagline}\n`;
  }
  if (business?.address) {
    header += `${business.address}\n`;
  }
  if (business?.phone) {
    header += `Ph: ${business.phone}\n`;
  }
  if (business?.gst) {
    header += `GSTIN: ${business.gst}\n`;
  }
  header += `================================\n`;

  let invInfo = `Inv #: ${sale.invoiceNumber}\nDate : ${sale.date}\nCust : ${sale.customerName}\nContact: ${sale.customerContact || 'N/A'}\n`;

  if (template?.customFields && Array.isArray(template.customFields) && template.customFields.length > 0) {
    template.customFields.forEach((cf: any) => {
      if (cf.label && cf.value) {
        let val = cf.value
          .replace(/\{\{inv_number\}\}/g, sale.invoiceNumber)
          .replace(/\{\{date\}\}/g, sale.date)
          .replace(/\{\{customer_name\}\}/g, sale.customerName)
          .replace(/\{\{total_amount\}\}/g, `₹${sale.totalAmount}`)
          .replace(/\{\{payment_method\}\}/g, sale.paymentMethod);
        invInfo += `${cf.label}: ${val}\n`;
      }
    });
  }
  invInfo += `--------------------------------\n`;

  const showRate = template?.showRatePerUnit !== false;
  let itemsText = showRate
    ? 'ITEM             QTY   RATE   TOTAL\n--------------------------------\n'
    : 'ITEM             QTY          TOTAL\n--------------------------------\n';

  sale.items.forEach(item => {
    let name = item.productName;
    if (template?.showSKU && item.id) {
      name = `[${item.id.slice(0, 4)}] ${name}`;
    }
    name = name.padEnd(14).substring(0, 14);
    const qty = `${item.quantity}${item.unit || ''}`.padStart(5);
    const total = `₹${item.total}`.padStart(7);

    if (showRate) {
      const rate = `₹${item.rate}`.padStart(6);
      itemsText += `${name} ${qty} ${rate} ${total}\n`;
    } else {
      itemsText += `${name} ${qty}        ${total}\n`;
    }
  });

  const divider = '--------------------------------\n';
  let paymentText = `Pay Mode: ${sale.paymentMethod}\n`;
  if (sale.paymentMethod === 'Split' && sale.splitPayments && sale.splitPayments.length > 0) {
    paymentText = `Pay Mode: Split Tender\n`;
    sale.splitPayments.forEach(p => {
      const refText = p.reference ? ` (${p.reference})` : '';
      paymentText += `  • ${p.method}: ₹${p.amount.toLocaleString()}${refText}\n`;
    });
  }

  let totalLine = `GRAND TOTAL:           ₹${sale.totalAmount.toLocaleString()}\n${paymentText}`;
  if (business?.upiId && template?.showUpiQr !== false) {
    totalLine += `Pay UPI ID: ${business.upiId}\n`;
  }
  if (sale.createdBy) {
    totalLine += `Billed By: ${sale.createdBy}\n`;
  }
  totalLine += `================================\n`;

  let footer = '';
  if (template?.termsText) {
    footer += `Terms: ${template.termsText}\n`;
  }
  if (template?.footerText) {
    footer += `${template.footerText}\n`;
  } else {
    footer += 'Thank you for your business!\n';
  }

  return header + invInfo + itemsText + divider + totalLine + footer;
};

/**
 * Helper to generate ESC/POS command Uint8Array for thermal receipt printers (58mm or 80mm)
 */
export const formatSaleAsEscPosBytes = (
  sale: Sale,
  template?: any,
  business?: any,
  paperWidth: '58mm' | '80mm' = '80mm'
): Uint8Array => {
  const is58 = paperWidth === '58mm';
  const maxCols = is58 ? 32 : 48;
  const storeName = business?.name || template?.businessName || 'AM';

  const encoder = new TextEncoder();
  const chunks: Uint8Array[] = [];

  const add = (bytes: Uint8Array | number[]) => {
    chunks.push(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes));
  };
  const addText = (str: string) => {
    chunks.push(encoder.encode(str));
  };

  // ESC/POS Commands
  const ESC_INIT = [0x1B, 0x40];
  const ESC_ALIGN_CENTER = [0x1B, 0x61, 0x01];
  const ESC_ALIGN_LEFT = [0x1B, 0x61, 0x00];
  const ESC_ALIGN_RIGHT = [0x1B, 0x61, 0x02];
  const ESC_BOLD_ON = [0x1B, 0x45, 0x01];
  const ESC_BOLD_OFF = [0x1B, 0x45, 0x00];
  const ESC_DOUBLE_SIZE = [0x1D, 0x21, 0x11];
  const ESC_NORMAL_SIZE = [0x1D, 0x21, 0x00];
  const ESC_CUT = [0x1D, 0x56, 0x41, 0x00];
  const ESC_DRAWER_KICK = [0x1B, 0x70, 0x00, 0x19, 0xFA];

  add(ESC_INIT);
  
  // Optional Cash Drawer Kick
  const kickDrawer = localStorage.getItem('am_printer_cashdrawer') === 'true';
  if (kickDrawer) {
    add(ESC_DRAWER_KICK);
  }

  // Header (Centered)
  add(ESC_ALIGN_CENTER);
  add(ESC_BOLD_ON);
  add(ESC_DOUBLE_SIZE);
  addText(`${storeName}\n`);
  add(ESC_NORMAL_SIZE);
  add(ESC_BOLD_OFF);

  if (business?.tagline) addText(`${business.tagline}\n`);
  if (business?.address) addText(`${business.address}\n`);
  if (business?.phone) addText(`Ph: ${business.phone}\n`);
  if (business?.gst) addText(`GSTIN: ${business.gst}\n`);

  addText('='.repeat(maxCols) + '\n');

  // Metadata
  add(ESC_ALIGN_LEFT);
  addText(`Inv #: ${sale.invoiceNumber}\nDate : ${sale.date}\nCust : ${sale.customerName}\nContact: ${sale.customerContact || 'N/A'}\n`);
  addText('-'.repeat(maxCols) + '\n');

  // Table Columns Header
  add(ESC_BOLD_ON);
  if (is58) {
    // 32 columns: Item(14) Qty(5) Total(13)
    addText('ITEM          QTY         TOTAL\n');
  } else {
    // 48 columns: Item(20) Qty(6) Rate(10) Total(12)
    addText('ITEM                 QTY     RATE          TOTAL\n');
  }
  add(ESC_BOLD_OFF);
  addText('-'.repeat(maxCols) + '\n');

  // Items
  sale.items.forEach(item => {
    let name = item.productName || 'Item';
    const qtyStr = `${item.quantity}${item.unit || ''}`;
    const totalStr = `Rs.${item.total.toLocaleString()}`;

    if (is58) {
      const pName = name.slice(0, 14).padEnd(14);
      const pQty = qtyStr.padStart(5).slice(0, 5);
      const pTot = totalStr.padStart(13).slice(0, 13);
      addText(`${pName}${pQty}${pTot}\n`);
    } else {
      const pName = name.slice(0, 20).padEnd(20);
      const pQty = qtyStr.padStart(6).slice(0, 6);
      const pRate = `Rs.${item.rate}`.padStart(10).slice(0, 10);
      const pTot = totalStr.padStart(12).slice(0, 12);
      addText(`${pName}${pQty}${pRate}${pTot}\n`);
    }
  });

  addText('-'.repeat(maxCols) + '\n');

  // Total Summary
  add(ESC_ALIGN_RIGHT);
  add(ESC_BOLD_ON);
  addText(`GRAND TOTAL: Rs.${sale.totalAmount.toLocaleString()}\n`);
  add(ESC_BOLD_OFF);

  if (sale.paymentMethod === 'Split' && sale.splitPayments && sale.splitPayments.length > 0) {
    addText(`Payment: SPLIT TENDER\n`);
    sale.splitPayments.forEach(p => {
      const ref = p.reference ? ` (${p.reference})` : '';
      addText(` > ${p.method}: Rs.${p.amount.toLocaleString()}${ref}\n`);
    });
  } else {
    addText(`Payment: ${sale.paymentMethod}\n`);
  }

  if (business?.upiId) addText(`UPI: ${business.upiId}\n`);
  
  add(ESC_ALIGN_CENTER);
  addText('='.repeat(maxCols) + '\n');
  addText('Thank you for your visit!\n\n\n\n');

  // Auto Cut Paper if enabled
  const autoCut = localStorage.getItem('am_printer_autocut') !== 'false';
  if (autoCut) {
    add(ESC_CUT);
  }

  // Combine into single Uint8Array
  const totalLength = chunks.reduce((acc, curr) => acc + curr.length, 0);
  const resultBytes = new Uint8Array(totalLength);
  let offset = 0;
  for (const chunk of chunks) {
    resultBytes.set(chunk, offset);
    offset += chunk.length;
  }

  return resultBytes;
};

/**
 * Web Bluetooth ESC/POS Direct Thermal Printing
 * Supports 58mm / 80mm Bluetooth Thermal Printers on Mobile & Tablet
 */
export const printViaBluetoothThermal = async (
  sale: Sale,
  template?: any,
  business?: any,
  paperWidth?: '58mm' | '80mm'
): Promise<{ success: boolean; message: string }> => {
  const nav = navigator as any;
  if (!nav.bluetooth) {
    return {
      success: false,
      message: 'Web Bluetooth is not supported on this browser. Try Chrome / Edge on Android.'
    };
  }

  const selectedWidth = paperWidth || (localStorage.getItem('am_printer_paper_size') as any) || '80mm';

  try {
    const device = await nav.bluetooth.requestDevice({
      acceptAllDevices: true,
      optionalServices: [
        '000018f0-0000-1000-8000-00805f9b34fb', // Standard POS Printer Service
        '00001101-0000-1000-8000-00805f9b34fb', // SPP Serial Port
        'e7810a71-73ae-499d-8c15-faa9aef0c3f2'
      ]
    });

    if (!device.gatt) {
      return { success: false, message: 'Bluetooth GATT server unavailable.' };
    }

    const server = await device.gatt.connect();
    const services = await server.getPrimaryServices();

    if (services.length === 0) {
      return { success: false, message: 'No print GATT services found on Bluetooth device.' };
    }

    let writeCharacteristic: any = null;
    for (const service of services) {
      const characteristics = await service.getCharacteristics();
      for (const char of characteristics) {
        if (char.properties.write || char.properties.writeWithoutResponse) {
          writeCharacteristic = char;
          break;
        }
      }
      if (writeCharacteristic) break;
    }

    if (!writeCharacteristic) {
      return { success: false, message: 'Could not find a writable Bluetooth print service.' };
    }

    const escPosData = formatSaleAsEscPosBytes(sale, template, business, selectedWidth);

    // Send payload in chunks of 128 bytes
    const chunkSize = 128;
    for (let i = 0; i < escPosData.length; i += chunkSize) {
      const chunk = escPosData.slice(i, i + chunkSize);
      if (writeCharacteristic.properties.writeWithoutResponse) {
        await writeCharacteristic.writeValueWithoutResponse(chunk);
      } else {
        await writeCharacteristic.writeValueWithResponse(chunk);
      }
      await new Promise(r => setTimeout(r, 40));
    }

    server.disconnect();
    return { success: true, message: `⚡ Thermal Receipt Printed via Bluetooth (${selectedWidth})!` };
  } catch (err: any) {
    console.error('Bluetooth Thermal Print Error:', err);
    return { success: false, message: err.message || 'Bluetooth printing cancelled or failed.' };
  }
};

/**
 * WebUSB Direct ESC/POS Thermal Printing for 58mm / 80mm Printers (USB OTG or Direct USB)
 */
export const printViaUSBDirectThermal = async (
  sale: Sale,
  template?: any,
  business?: any,
  paperWidth?: '58mm' | '80mm'
): Promise<{ success: boolean; message: string }> => {
  const nav = navigator as any;
  if (!nav.usb) {
    return {
      success: false,
      message: 'WebUSB API is not supported on this browser environment. Use Chrome on Android with USB OTG.'
    };
  }

  const selectedWidth = paperWidth || (localStorage.getItem('am_printer_paper_size') as any) || '80mm';

  try {
    let device = null;
    const paired = await nav.usb.getDevices();
    if (paired && paired.length > 0) {
      device = paired[0];
    } else {
      device = await nav.usb.requestDevice({ filters: [] });
    }

    if (!device) {
      return { success: false, message: 'No USB Thermal Printer selected.' };
    }

    await device.open();
    if (device.configuration === null) {
      await device.selectConfiguration(1);
    }
    await device.claimInterface(0);

    let outEndpoint: number | null = null;
    const iface = device.configuration.interfaces[0];
    for (const ep of iface.alternate.endpoints) {
      if (ep.direction === 'out') {
        outEndpoint = ep.endpointNumber;
        break;
      }
    }

    if (outEndpoint === null) {
      return { success: false, message: 'Could not find a writable USB printer endpoint.' };
    }

    const escPosData = formatSaleAsEscPosBytes(sale, template, business, selectedWidth);
    await device.transferOut(outEndpoint, escPosData);
    await device.close();

    return { success: true, message: `⚡ Direct USB Thermal Receipt Printed (${selectedWidth})!` };
  } catch (err: any) {
    console.error('WebUSB Direct Print Error:', err);
    return { success: false, message: err.message || 'WebUSB Thermal Printing failed.' };
  }
};

/**
 * WebSerial Direct ESC/POS Thermal Printing
 */
export const printViaSerialDirectThermal = async (
  sale: Sale,
  template?: any,
  business?: any,
  paperWidth?: '58mm' | '80mm',
  baudRate = 9600
): Promise<{ success: boolean; message: string }> => {
  const nav = navigator as any;
  if (!nav.serial) {
    return { success: false, message: 'Web Serial API is not supported on this device.' };
  }

  const selectedWidth = paperWidth || (localStorage.getItem('am_printer_paper_size') as any) || '80mm';

  try {
    const port = await nav.serial.requestPort();
    await port.open({ baudRate });
    const writer = port.writable.getWriter();
    const escPosData = formatSaleAsEscPosBytes(sale, template, business, selectedWidth);
    await writer.write(escPosData);
    writer.releaseLock();
    await port.close();
    return { success: true, message: `⚡ Direct Serial USB Thermal Printed (${selectedWidth})!` };
  } catch (err: any) {
    console.error('Serial Direct Print Error:', err);
    return { success: false, message: err.message || 'Serial Thermal Printing failed.' };
  }
};

/**
 * Helper to build an offscreen printable DOM element if #print-engine is not currently mounted
 */
export const createOffscreenInvoiceElement = (sale: Sale, template?: any, business?: any, qrDataUrl?: string): HTMLElement => {
  const storeName = business?.name || template?.businessName || 'AM';
  const container = document.createElement('div');
  container.style.position = 'fixed';
  container.style.left = '-9999px';
  container.style.top = '0';
  container.style.width = '794px'; // Standard A4 width at 96 DPI
  container.style.backgroundColor = '#ffffff';
  container.style.color = '#000000';
  container.style.padding = '32px';
  container.style.fontFamily = 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
  container.style.boxSizing = 'border-box';
  container.style.zIndex = '-999';

  const brandColor = safeColor(template?.brandColor, '#000000');
  const showRate = template?.showRatePerUnit !== false;
  const safeQrUrl = safeImageUrl(qrDataUrl);
  const safeLogoUrl = safeImageUrl(business?.logo);
  const safeSigUrl = safeImageUrl(business?.authorizedSignature);
  const showUpiQr = (template?.showUpiQr !== false) && !!business?.upiId && !!safeQrUrl;
  const upiPlacement = template?.upiQrPlacement || 'payment_section';

  // Calculate dynamic UPI payment target amount
  let upiPayAmount = sale.totalAmount;
  let upiContextLabel = `₹${sale.totalAmount.toLocaleString()}`;
  if (sale.paymentMethod === 'Split' && sale.splitPayments) {
    const upiSplit = sale.splitPayments.find(p => p.method === 'UPI' && p.amount > 0);
    if (upiSplit) {
      upiPayAmount = upiSplit.amount;
      upiContextLabel = `₹${upiPayAmount.toLocaleString()} (UPI Split)`;
    }
  } else if (sale.paymentMethod === 'Pending' && sale.amountPaid !== undefined && sale.amountPaid < sale.totalAmount) {
    upiPayAmount = Math.max(0, sale.totalAmount - sale.amountPaid);
    upiContextLabel = `₹${upiPayAmount.toLocaleString()} (Due Balance)`;
  }

  let itemsHtml = sale.items.map((it) => `
    <tr style="border-bottom: 1px solid #e5e7eb; font-size: 13px;">
      <td style="padding: 8px 4px; font-weight: 600; text-transform: uppercase;">
        ${escapeHtml(it.productName || 'Item')}
        ${template?.showSKU && it.sku ? `<div style="font-size: 10px; color: #6b7280;">SKU: ${escapeHtml(it.sku)}</div>` : ''}
        ${it.hsnCode ? `<div style="font-size: 10px; color: #6b7280;">HSN: ${escapeHtml(it.hsnCode)}${it.gstPercent ? ` • GST ${it.gstPercent}%` : ''}</div>` : (it.gstPercent ? `<div style="font-size: 10px; color: #6b7280;">GST ${it.gstPercent}%</div>` : '')}
        ${it.serialOrBatch ? `<div style="font-size: 10px; color: #475569;">S/N / Batch: ${escapeHtml(it.serialOrBatch)}</div>` : ''}
        ${it.warrantyNote ? `<div style="font-size: 10px; color: #475569;">Note/Warranty: ${escapeHtml(it.warrantyNote)}</div>` : ''}
      </td>
      <td style="padding: 8px 4px; text-align: center; font-weight: 600;">${it.quantity} ${escapeHtml(it.unit || '')}</td>
      ${showRate ? `<td style="padding: 8px 4px; text-align: right; font-weight: 600;">₹${it.rate}</td>` : ''}
      <td style="padding: 8px 4px; text-align: right; font-weight: 700;">₹${it.total.toLocaleString()}</td>
    </tr>
  `).join('');

  // Split payment breakdown table if multi-tender
  const splitBreakdownHtml = (sale.paymentMethod === 'Split' && sale.splitPayments && sale.splitPayments.length > 0) ? `
    <div style="margin-top: 8px; padding-top: 8px; border-top: 1px dashed #d1d5db; font-size: 11px;">
      <div style="font-weight: 800; text-transform: uppercase; color: #4b5563; margin-bottom: 4px;">Split Tender Breakdown:</div>
      ${sale.splitPayments.map(sp => `
        <div style="display: flex; justify-content: space-between; margin-bottom: 2px; color: #1e293b;">
          <span>• ${escapeHtml(sp.method)} ${sp.reference ? `<span style="color:#64748b; font-size:10px;">(${escapeHtml(sp.reference)})</span>` : ''}</span>
          <span style="font-weight: 700;">₹${Number(sp.amount || 0).toLocaleString()}</span>
        </div>
      `).join('')}
      ${sale.amountPaid !== undefined && sale.amountPaid < sale.totalAmount ? `
        <div style="display: flex; justify-content: space-between; margin-top: 4px; padding-top: 4px; border-top: 1px dotted #e2e8f0; color: #dc2626; font-weight: 800;">
          <span>Outstanding Balance Due:</span>
          <span>₹${(sale.totalAmount - sale.amountPaid).toLocaleString()}</span>
        </div>
      ` : ''}
    </div>
  ` : '';

  const safeUpiText = escapeHtml(business?.upiId || '');
  const qrBoxHtml = showUpiQr ? `
    <div style="flex: 1; max-width: 250px; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 12px; padding: 12px; text-align: center; margin-right: 24px;">
      <div style="font-size: 11px; font-weight: 800; text-transform: uppercase; color: #1e293b; margin-bottom: 6px; letter-spacing: 0.5px;">Scan & Pay ${escapeHtml(upiContextLabel)}</div>
      <img src="${safeQrUrl}" style="width: ${Number(template?.upiQrSize) || 85}px; height: ${Number(template?.upiQrSize) || 85}px; margin: 0 auto; display: block; background: #ffffff; padding: 4px; border-radius: 8px; border: 1px solid #cbd5e1;" />
      ${template?.showUpiIdText !== false ? `<div style="font-size: 10px; font-family: monospace; font-weight: 800; text-transform: uppercase; color: #0f172a; margin-top: 6px; background: #ffffff; padding: 2px 8px; border-radius: 4px; border: 1px solid #e2e8f0; display: inline-block;">${safeUpiText}</div>` : ''}
      <div style="font-size: 9px; font-weight: 700; color: #64748b; text-transform: uppercase; margin-top: 4px;">GPay • PhonePe • Paytm • BHIM</div>
    </div>
  ` : '';

  const headerQrHtml = (showUpiQr && upiPlacement === 'header_right') ? `
    <div style="margin-top: 8px; padding: 6px; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; text-align: center; display: inline-block;">
      <div style="font-size: 8px; font-weight: 800; color: #4338ca; text-transform: uppercase;">UPI Pay ${escapeHtml(upiContextLabel)}</div>
      <img src="${safeQrUrl}" style="width: 60px; height: 60px; display: block; margin: 2px auto;" />
      ${template?.showUpiIdText !== false ? `<div style="font-size: 7px; font-family: monospace; font-weight: 700;">${safeUpiText}</div>` : ''}
    </div>
  ` : '';

  const customDragQrHtml = (showUpiQr && upiPlacement === 'custom_drag') ? `
    <div style="position: absolute; left: ${Number(template?.upiQrX) || 20}px; top: ${Number(template?.upiQrY) || 20}px; background: #ffffff; padding: 6px; border: 1px solid #e2e8f0; border-radius: 8px; text-align: center; z-index: 10;">
      <img src="${safeQrUrl}" style="width: ${Number(template?.upiQrSize) || 80}px; height: ${Number(template?.upiQrSize) || 80}px; display: block;" />
      ${template?.showUpiIdText !== false ? `<div style="font-size: 8px; font-weight: 700; text-transform: uppercase; margin-top: 2px;">${safeUpiText}</div>` : ''}
    </div>
  ` : '';

  const footerQrHtml = (showUpiQr && upiPlacement === 'footer_center') ? `
    <div style="margin: 16px auto; text-align: center;">
      <div style="display: inline-block; padding: 10px; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 12px; text-align: center;">
        <div style="font-size: 10px; font-weight: 800; text-transform: uppercase; color: #1e293b; margin-bottom: 4px;">Scan with Any UPI App to Pay ${escapeHtml(upiContextLabel)}</div>
        <img src="${safeQrUrl}" style="width: ${Number(template?.upiQrSize) || 80}px; height: ${Number(template?.upiQrSize) || 80}px; margin: 0 auto; display: block;" />
        ${template?.showUpiIdText !== false ? `<div style="font-size: 9px; font-family: monospace; font-weight: 800; margin-top: 4px;">${safeUpiText}</div>` : ''}
      </div>
    </div>
  ` : '';

  container.innerHTML = `
    <div style="border: 2px solid ${brandColor}; padding: 24px; box-sizing: border-box; position: relative;">
      ${customDragQrHtml}

      <div style="text-align: center; margin-bottom: 16px;">
        ${safeLogoUrl ? `<img src="${safeLogoUrl}" style="max-height: 60px; margin: 0 auto 8px auto; display: block;" />` : ''}
        <h1 style="margin: 0; font-size: 24px; font-weight: 900; text-transform: uppercase; color: ${brandColor};">${escapeHtml(storeName)}</h1>
        ${business?.legalEntity && business.legalEntity !== storeName ? `<p style="margin: 2px 0 0 0; font-size: 10px; font-weight: 700; color: #6b7280;">${escapeHtml(business.legalEntity)}</p>` : ''}
        ${business?.tagline ? `<p style="margin: 2px 0 0 0; font-size: 12px; font-weight: 700; text-transform: uppercase; color: #4b5563;">${escapeHtml(business.tagline)}</p>` : ''}
        <div style="font-size: 11px; margin-top: 4px; color: #374151;">
          ${business?.address ? `<p style="margin: 2px 0;">${escapeHtml(business.address)}</p>` : ''}
          ${(business?.phone || business?.gst || business?.fssai) ? `<p style="margin: 2px 0;">${business?.phone ? `Ph: ${escapeHtml(business.phone)}` : ''}${business?.email ? ` | ${escapeHtml(business.email)}` : ''}${business?.gst ? ` | GSTIN: ${escapeHtml(business.gst)}` : ''}${business?.fssai ? ` | FSSAI: ${escapeHtml(business.fssai)}` : ''}</p>` : ''}
          ${business?.otherRegistrations ? `<p style="margin: 2px 0; font-size: 10px; color: #6b7280;">${escapeHtml(business.otherRegistrations)}</p>` : ''}
        </div>
        <div style="background-color: ${sale.status === 'Cancelled' ? '#b91c1c' : brandColor}; color: #ffffff; font-weight: 900; text-transform: uppercase; letter-spacing: 2px; padding: 4px 0; margin-top: 10px; font-size: 13px;">
          ${sale.status === 'Cancelled' ? 'CANCELLED INVOICE' : (business?.gst ? 'TAX INVOICE' : 'SALE INVOICE')}
        </div>
      </div>

      <div style="display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 16px; font-size: 12px; text-transform: uppercase;">
        <div>
          <span style="color: #6b7280; font-weight: 700;">BILLED TO:</span>
          <div style="font-size: 15px; font-weight: 800; color: #111827;">${escapeHtml(sale.customerName)}</div>
          ${sale.customerContact ? `<div style="font-size: 12px; font-weight: 600; color: #4b5563;">Ph: ${escapeHtml(sale.customerContact)}</div>` : ''}
        </div>
        <div style="text-align: right;">
          <div style="font-weight: 800;">INV #: ${escapeHtml(sale.invoiceNumber)}</div>
          <div style="color: #4b5563; font-weight: 600;">DATE: ${escapeHtml(sale.date)}</div>
          <div style="color: #6b7280; font-size: 10px;">MODE: ${escapeHtml(sale.paymentMethod)}</div>
          ${headerQrHtml}
        </div>
      </div>

      <table style="width: 100%; border-collapse: collapse; margin-bottom: 16px;">
        <thead>
          <tr style="border-top: 2px solid ${brandColor}; border-bottom: 2px solid ${brandColor}; font-size: 11px; text-transform: uppercase; background: #f9fafb;">
            <th style="padding: 6px 4px; text-align: left;">Item Description</th>
            <th style="padding: 6px 4px; text-align: center;">Qty</th>
            ${showRate ? '<th style="padding: 6px 4px; text-align: right;">Rate</th>' : ''}
            <th style="padding: 6px 4px; text-align: right;">Amount</th>
          </tr>
        </thead>
        <tbody>
          ${itemsHtml}
        </tbody>
      </table>

      <div style="display: flex; justify-content: space-between; align-items: flex-start; border-top: 2px solid ${brandColor}; padding-top: 12px;">
        ${(showUpiQr && (!upiPlacement || upiPlacement === 'payment_section')) ? qrBoxHtml : '<div></div>'}

        <div style="width: 280px; font-size: 13px;">
          ${sale.taxAmount ? `
            <div style="display: flex; justify-content: space-between; margin-bottom: 4px; color: #4b5563;">
              <span>Subtotal:</span>
              <span>₹${(sale.subTotal || sale.totalAmount).toLocaleString()}</span>
            </div>
            <div style="display: flex; justify-content: space-between; margin-bottom: 4px; color: #4b5563;">
              <span>GST / Tax:</span>
              <span>₹${sale.taxAmount.toLocaleString()}</span>
            </div>
          ` : ''}
          ${sale.discountAmount ? `
            <div style="display: flex; justify-content: space-between; margin-bottom: 4px; color: #059669; font-weight: 700;">
              <span>Discount:</span>
              <span>-₹${sale.discountAmount.toLocaleString()}</span>
            </div>
          ` : ''}
          <div style="display: flex; justify-content: space-between; font-size: 18px; font-weight: 900; border-top: 1px dashed #d1d5db; padding-top: 6px;">
            <span>GRAND TOTAL:</span>
            <span>₹${sale.totalAmount.toLocaleString()}</span>
          </div>
          <div style="font-size: 11px; color: #6b7280; text-align: right; margin-top: 4px;">
            Status: ${sale.isPaid ? 'PAID' : 'PENDING'} (${escapeHtml(sale.paymentMethod)})
          </div>
          ${splitBreakdownHtml}
        </div>
      </div>

      ${footerQrHtml}

      ${(business?.bankDetails?.accountNumber || business?.bankAccount) ? `
        <div style="margin-top: 14px; padding: 8px 12px; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; font-size: 10px; color: #334155;">
          <strong>Bank Details:</strong>
          ${business?.bankDetails?.bankName ? escapeHtml(business.bankDetails.bankName) + ' • ' : ''}
          A/C: ${escapeHtml(business?.bankDetails?.accountNumber || business?.bankAccount)}
          ${business?.bankDetails?.ifsc ? ' • IFSC: ' + escapeHtml(business.bankDetails.ifsc) : ''}
          ${business?.bankDetails?.accountHolder ? ' • ' + escapeHtml(business.bankDetails.accountHolder) : ''}
        </div>
      ` : ''}

      <div style="margin-top: 24px; display: flex; justify-content: space-between; align-items: flex-end; font-size: 10px; color: #4b5563;">
        <div>Receiver Signature</div>
        <div style="text-align: center;">
          ${safeSigUrl ? `<img src="${safeSigUrl}" style="max-height: 44px; margin: 0 auto 4px auto; display: block;" />` : ''}
          <div style="border-top: 1px solid ${brandColor}; padding-top: 3px; min-width: 130px; font-weight: 700;">Authorized Signatory</div>
        </div>
      </div>

      <div style="margin-top: 16px; text-align: center; border-top: 1px dotted #9ca3af; padding-top: 12px; font-size: 11px; color: #4b5563;">
        <p style="margin: 0; font-weight: 700;">${escapeHtml(business?.invoiceFooter || template?.footerText || 'Thank you for your business!')}</p>
        ${(business?.invoiceTerms || template?.termsText) ? `<p style="margin: 4px 0 0 0; font-size: 9px; color: #6b7280;">${escapeHtml(business?.invoiceTerms || template?.termsText)}</p>` : ''}
      </div>
    </div>
  `;

  return container;
};

/**
 * Generate PDF and Share via 1-Click WhatsApp & Native Android/Web Share
 */
export const shareOrSaveInvoice = async (
  sale: Sale,
  template?: any,
  business?: any,
  mode: 'pdf' | 'whatsapp' | 'html' = 'pdf'
): Promise<{ success: boolean; message?: string }> => {
  let targetElement = document.getElementById('print-engine');
  let createdTemporaryElement = false;
  let tempEl: HTMLElement | null = null;

  // Calculate dynamic UPI target amount
  let upiPayAmount = sale.totalAmount;
  if (sale.paymentMethod === 'Split' && sale.splitPayments) {
    const upiSplit = sale.splitPayments.find(p => p.method === 'UPI' && p.amount > 0);
    if (upiSplit) {
      upiPayAmount = upiSplit.amount;
    }
  } else if (sale.paymentMethod === 'Pending' && sale.amountPaid !== undefined && sale.amountPaid < sale.totalAmount) {
    upiPayAmount = Math.max(0, sale.totalAmount - sale.amountPaid);
  }

  if (mode === 'html') {
    const textContent = formatSaleAsText(sale, template, business);
    const htmlContent = targetElement ? targetElement.outerHTML : `<pre>${escapeHtml(textContent)}</pre>`;
    
    const invoiceHtml = `<!DOCTYPE html>
  <html>
  <head>
    <title>Invoice #${escapeHtml(sale.invoiceNumber)}</title>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <style>
      body { font-family: monospace, sans-serif; padding: 20px; background: #fff; color: #000; }
      @media print { body { padding: 0; } }
    </style>
  </head>
  <body>
    ${htmlContent}
    <button onclick="window.print()" style="margin-top:20px; padding:10px 20px; background:#4f46e5; color:#fff; border:none; border-radius:8px; font-weight:bold;">Print Document</button>
  </body>
  </html>`;
    
    await saveOrDownloadFile(`Invoice_${sale.invoiceNumber}.html`, invoiceHtml, 'text/html');
    return { success: true, message: 'HTML Invoice saved' };
  }

  // If #print-engine is not found or not rendered, construct an offscreen element
  if (!targetElement) {
    let qrDataUrl = '';
    if (business?.upiId && (template?.showUpiQr !== false)) {
      try {
        const upiValue = `upi://pay?pa=${encodeURIComponent(business.upiId)}&pn=${encodeURIComponent(business.name || 'AM')}&am=${upiPayAmount}&tr=${encodeURIComponent(sale.invoiceNumber)}&cu=INR&tn=${encodeURIComponent('Bill #' + sale.invoiceNumber)}`;
        qrDataUrl = await QRCode.toDataURL(upiValue, { margin: 1, width: (template?.upiQrSize || 85) * 2 });
      } catch (err) {
        console.warn('Failed to generate offscreen UPI QR data URL', err);
      }
    }
    tempEl = createOffscreenInvoiceElement(sale, template, business, qrDataUrl);
    document.body.appendChild(tempEl);
    targetElement = tempEl;
    createdTemporaryElement = true;
  }

  try {
    // Generate High-Res Canvas PDF
    const canvas = await html2canvas(targetElement, {
      scale: 2.5,
      useCORS: true,
      logging: false,
      backgroundColor: '#ffffff'
    });
    const imgData = canvas.toDataURL('image/png');
    
    const pdf = new jsPDF({
      orientation: 'portrait',
      unit: 'mm',
      format: 'a4'
    });

    const pdfWidth = pdf.internal.pageSize.getWidth();
    const pdfHeight = (canvas.height * pdfWidth) / canvas.width;
    
    pdf.addImage(imgData, 'PNG', 0, 0, pdfWidth, pdfHeight);
    const pdfBlob = pdf.output('blob');
    const filename = `Invoice_${sale.invoiceNumber.replace(/[^a-zA-Z0-9_-]/g, '_')}.pdf`;
    
    if (mode === 'whatsapp') {
      const storeName = business?.name || 'AM';
      const itemsList = sale.items
        .map(it => `• ${it.productName}: ${it.quantity}${it.unit || ''} @ ₹${it.rate} = ₹${it.total.toLocaleString()}`)
        .join('\n');
      
      let paymentSummaryText = `💳 *Payment Mode*: ${sale.paymentMethod}`;
      if (sale.paymentMethod === 'Split' && sale.splitPayments && sale.splitPayments.length > 0) {
        paymentSummaryText = `💳 *Split Payment Breakdown*:\n` +
          sale.splitPayments.map(sp => `  ▫️ ${sp.method}: ₹${sp.amount.toLocaleString()}${sp.reference ? ` (${sp.reference})` : ''}`).join('\n');
      }

      let upiText = '';
      if (business?.upiId) {
        const upiLink = `upi://pay?pa=${encodeURIComponent(business.upiId)}&pn=${encodeURIComponent(storeName)}&am=${upiPayAmount}&cu=INR&tr=${encodeURIComponent(sale.invoiceNumber)}&tn=${encodeURIComponent('Bill ' + sale.invoiceNumber)}`;
        upiText = `\n\n📲 *Scan/Tap to Pay via UPI (₹${upiPayAmount.toLocaleString()})*:\nUPI ID: \`${business.upiId}\`\nPay Link: ${upiLink}`;
      }

      const whatsappText = `🧾 *INVOICE: #${sale.invoiceNumber}*\n🏢 *${storeName}*\n📅 *Date*: ${sale.date}\n👤 *Customer*: ${sale.customerName}\n\n*Items Purchased*:\n${itemsList}\n\n💰 *Total Amount*: ₹${sale.totalAmount.toLocaleString()}\n${paymentSummaryText}${upiText}\n\n📄 _PDF Invoice attached._\n_Thank you for choosing ${storeName}!_`;

      // 1. Android Capacitor Native Sharing (Shares PDF directly to WhatsApp / Apps)
      if (Capacitor.isNativePlatform()) {
        try {
          const base64Data = await new Promise<string>((resolve) => {
            const reader = new FileReader();
            reader.onloadend = () => resolve(reader.result as string);
            reader.readAsDataURL(pdfBlob);
          });
          const base64String = base64Data.split(',')[1];
          
          const cacheResult = await Filesystem.writeFile({
            path: filename,
            data: base64String,
            directory: Directory.Cache
          });

          await Share.share({
            title: `Invoice #${sale.invoiceNumber}`,
            text: whatsappText,
            url: cacheResult.uri,
            dialogTitle: 'Send Invoice PDF via WhatsApp'
          });
          return { success: true, message: 'Opened WhatsApp Share dialog' };
        } catch (nativeErr) {
          console.warn('Capacitor native share fallback to Web Share:', nativeErr);
        }
      }

      // 2. Web / Desktop Navigator Share with Attached PDF File
      const pdfFile = new File([pdfBlob], filename, { type: 'application/pdf' });
      if (navigator.share && navigator.canShare && navigator.canShare({ files: [pdfFile] })) {
        try {
          await navigator.share({
            title: `Invoice #${sale.invoiceNumber}`,
            text: whatsappText,
            files: [pdfFile]
          });
          return { success: true, message: 'Invoice PDF shared via system dialog' };
        } catch (e: any) {
          if (e.name !== 'AbortError') {
            console.log('Navigator share error:', e);
          }
        }
      }

      // 3. Fallback for Desktop Web / Browsers where file attachment via Web Share is blocked:
      // Download the PDF directly so the user has the file immediately available, and open WhatsApp with pre-filled message
      await saveOrDownloadBlob(filename, pdfBlob);
      let rawPhone = (sale.customerContact || '').replace(/\D/g, '');
      if (rawPhone.length === 10) rawPhone = `91${rawPhone}`;
      
      const whatsappNoticeText = `🧾 *INVOICE: #${sale.invoiceNumber}*\n🏢 *${storeName}*\n📅 *Date*: ${sale.date}\n👤 *Customer*: ${sale.customerName}\n\n*Items Purchased*:\n${itemsList}\n\n💰 *Total Amount*: ₹${sale.totalAmount.toLocaleString()}\n${paymentSummaryText}${upiText}\n\n📄 _(Official PDF invoice generated & downloaded as ${filename})_\n_Thank you for choosing ${storeName}!_`;
      const encodedMsg = encodeURIComponent(whatsappNoticeText);
      const waUrl = rawPhone 
        ? `https://api.whatsapp.com/send?phone=${rawPhone}&text=${encodedMsg}`
        : `https://api.whatsapp.com/send?text=${encodedMsg}`;
      
      const link = document.createElement('a');
      link.href = waUrl;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.click();
      return { success: true, message: 'PDF Invoice downloaded & WhatsApp opened' };
    } else {
      await saveOrDownloadBlob(filename, pdfBlob);
      return { success: true, message: 'PDF Invoice downloaded successfully' };
    }
  } catch (err) {
    console.error('PDF Generation or WhatsApp share failed', err);
    return { success: false, message: 'Could not generate PDF invoice. Please try printing directly.' };
  } finally {
    if (createdTemporaryElement && tempEl && document.body.contains(tempEl)) {
      document.body.removeChild(tempEl);
    }
  }
};

/**
 * Generate PDF or share a Quotation via WhatsApp / Native Share
 */
export const shareOrSaveQuotation = async (
  quotation: Quotation,
  business?: any,
  mode: 'pdf' | 'whatsapp' = 'pdf'
): Promise<{ success: boolean; message: string }> => {
  const targetElement = document.getElementById('quotation-print-engine');
  if (!targetElement) {
    return { success: false, message: 'Open the quotation preview first before exporting PDF.' };
  }

  try {
    const canvas = await html2canvas(targetElement, {
      scale: 2.2,
      useCORS: true,
      logging: false,
      backgroundColor: '#ffffff',
    });
    const imgData = canvas.toDataURL('image/png');
    const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    const pdfWidth = pdf.internal.pageSize.getWidth();
    const pdfHeight = (canvas.height * pdfWidth) / canvas.width;
    const pageHeight = pdf.internal.pageSize.getHeight();

    let heightLeft = pdfHeight;
    let position = 0;
    pdf.addImage(imgData, 'PNG', 0, position, pdfWidth, pdfHeight);
    heightLeft -= pageHeight;
    while (heightLeft > 0) {
      position -= pageHeight;
      pdf.addPage();
      pdf.addImage(imgData, 'PNG', 0, position, pdfWidth, pdfHeight);
      heightLeft -= pageHeight;
    }

    const pdfBlob = pdf.output('blob');
    const filename = `Quotation_${quotation.quotationNumber.replace(/[^a-zA-Z0-9_-]/g, '_')}.pdf`;

    if (mode === 'whatsapp') {
      const storeName = business?.name || quotation.businessSnapshot?.name || 'Business';
      const itemsList = quotation.items
        .map((it) => `• ${it.productName}: ${it.quantity} ${it.unit || ''} @ ₹${it.rate} = ₹${Number(it.total || 0).toLocaleString()}`)
        .join('\n');
      const msg =
        `📄 *QUOTATION #${quotation.quotationNumber}* _(Not a Tax Invoice)_\n` +
        `🏢 *${storeName}*\n` +
        `📅 *Date*: ${quotation.date} | *Valid Until*: ${quotation.validUntil}\n` +
        `👤 *Customer*: ${quotation.customerName}\n\n` +
        `*Quoted Items*:\n${itemsList}\n\n` +
        `💰 *Estimated Total*: ₹${Number(quotation.totalAmount || 0).toLocaleString()}\n` +
        (quotation.notes ? `📝 ${quotation.notes}\n` : '') +
        `\n_PDF Quotation generated as ${filename}._`;

      if (Capacitor.isNativePlatform()) {
        try {
          const base64Data = await new Promise<string>((resolve) => {
            const reader = new FileReader();
            reader.onloadend = () => resolve(reader.result as string);
            reader.readAsDataURL(pdfBlob);
          });
          const cacheResult = await Filesystem.writeFile({
            path: filename,
            data: base64Data.split(',')[1],
            directory: Directory.Cache,
          });
          await Share.share({
            title: `Quotation #${quotation.quotationNumber}`,
            text: msg,
            url: cacheResult.uri,
            dialogTitle: 'Share Quotation PDF',
          });
          return { success: true, message: 'Opened share dialog with Quotation PDF.' };
        } catch (nativeErr) {
          console.warn('Capacitor quotation share fallback:', nativeErr);
        }
      }

      const pdfFile = new File([pdfBlob], filename, { type: 'application/pdf' });
      if (navigator.share && navigator.canShare && navigator.canShare({ files: [pdfFile] })) {
        try {
          await navigator.share({
            title: `Quotation #${quotation.quotationNumber}`,
            text: msg,
            files: [pdfFile],
          });
          return { success: true, message: 'Quotation PDF shared.' };
        } catch (e: any) {
          if (e?.name === 'AbortError') return { success: false, message: 'Share cancelled.' };
        }
      }

      await saveOrDownloadBlob(filename, pdfBlob);
      let rawPhone = (quotation.customerContact || '').replace(/\D/g, '');
      if (rawPhone.length === 10) rawPhone = `91${rawPhone}`;
      const encoded = encodeURIComponent(msg);
      const waUrl = rawPhone
        ? `https://api.whatsapp.com/send?phone=${rawPhone}&text=${encoded}`
        : `https://api.whatsapp.com/send?text=${encoded}`;
      const link = document.createElement('a');
      link.href = waUrl;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.click();
      return { success: true, message: 'Quotation PDF downloaded & WhatsApp prepared.' };
    }

    await saveOrDownloadBlob(filename, pdfBlob);
    return { success: true, message: `Saved ${filename}` };
  } catch (err) {
    console.error('Quotation PDF generation failed:', err);
    return { success: false, message: 'Failed to export Quotation PDF. Use Print instead.' };
  }
};

