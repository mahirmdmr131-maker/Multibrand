import React, { useState, useRef, useEffect, useMemo } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { AppData, BusinessInfo, AppTheme, User, Sale, Product, Customer, Expense, UpiQr, TemplateSettings, SaleItem } from '../types';
import { UNIVERSAL_UNITS } from '../utils/industryCatalog';
import { initGoogleAuth, uploadToDrive, getBackupInfo, downloadFromDrive, hasAccessToken } from '../utils/googleDrive';
import { saveOrDownloadFile } from '../utils/fileSaver';
import { initOneDriveAuth, uploadToOneDrive } from '../utils/oneDrive';
import { sendOTP, generateOTP } from '../utils/otp';
import { ALL_PERMISSIONS } from '../utils/rbac';
import { sanitizeBackupData } from '../utils/storage';
import { P2PNetworkSync } from './P2PNetworkSync';
import { PostgresSyncSettings } from './PostgresSyncSettings';
import { CloudBackupManager } from './CloudBackupManager';
import { BiometricAttendance } from './BiometricAttendance';
import { PrinterSpooler } from './PrinterSpooler';
import { PrintQueueSettings } from './PrintQueueSettings';
import PrintTemplateSettings from './PrintTemplateSettings';
import AccessControl from './AccessControl';
import { SecretsSettings } from './SecretsSettings';
import { 
  checkDeviceBiometrics, 
  authenticateWithBiometrics, 
  getEnrolledBiometricProfile, 
  enrollBiometricUser, 
  removeBiometricEnrollment, 
  setBiometricAutoPrompt, 
  BiometricStatus, 
  EnrolledBiometricProfile 
} from '../services/mobileBiometricAuth';

interface SettingsProps {
  data: AppData;
  updateData: (updater: ((prev: AppData) => AppData) | Partial<AppData>) => void;
  onManualSync: () => void;
  onLogout: () => void;
  onSetLocalHandle: (handle: any, slot: 1 | 2) => void;
  onSuperAdminDataReset: (sections: { sales: boolean; expenses: boolean; products: boolean }) => Promise<any>;
}

type PrintSize = 'A4' | 'Thermal80' | 'Thermal58';

const Settings: React.FC<SettingsProps> = ({ data, updateData, onManualSync, onLogout, onSetLocalHandle, onSuperAdminDataReset }) => {
  const isAdmin = data.currentUser?.role === 'admin' || data.currentUser?.role === 'super_admin';
  const isSuperAdmin = data.currentUser?.role === 'super_admin';
  const [settingsTab, setSettingsTab] = useState<'app' | 'upi' | 'template' | 'security' | 'sync' | 'biometric' | 'printer' | 'access' | 'secrets'>('app');
  const [previewSize, setPreviewSize] = useState<PrintSize>('Thermal80');
  const [canvasScale, setCanvasScale] = useState<number>(0.85);

  const [localUpiId, setLocalUpiId] = useState<string>(data.business?.upiId || '');
  const [localTemplate, setLocalTemplate] = useState<TemplateSettings>(data.templateSettings || {
    applyToPrinting: true, showLogo: true, logoSize: 80, showSKU: false, showRatePerUnit: true, showDues: true,
    footerText: "Thank you for your business!", termsText: "Goods once sold will not be returned.",
    brandColor: "#4f46e5", includeSignatures: true, fontSize: 12, lineSpacing: 1.2, compactMode: false, borderWeight: 2,
    customFields: [], showUpiQr: true, upiQrSize: 80, upiQrX: 20, upiQrY: 20, showUpiIdText: true
  });
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [showDangerReset, setShowDangerReset] = useState(false);
  const [resetConfirm, setResetConfirm] = useState('');
  const [resetSelections, setResetSelections] = useState({ sales: false, expenses: false, products: false });
  const [isResetting, setIsResetting] = useState(false);
  const [pendingRestore, setPendingRestore] = useState<{ fileName: string; payload: any } | null>(null);
  const [pendingDisconnectSlot, setPendingDisconnectSlot] = useState<1 | 2 | null>(null);

  // Mobile Biometric Auth State
  const [mobileBioStatus, setMobileBioStatus] = useState<BiometricStatus | null>(null);
  const [enrolledBioProfile, setEnrolledBioProfile] = useState<EnrolledBiometricProfile | null>(null);
  const [isTestingBio, setIsTestingBio] = useState(false);
  const [bioTestMsg, setBioTestMsg] = useState<{ text: string; type: 'success' | 'error' } | null>(null);

  useEffect(() => {
    checkDeviceBiometrics().then(status => {
      setMobileBioStatus(status);
      setEnrolledBioProfile(getEnrolledBiometricProfile());
    });
  }, [settingsTab]);

  const handleTestBiometrics = async () => {
    setIsTestingBio(true);
    setBioTestMsg(null);
    const res = await authenticateWithBiometrics('Test fingerprint or face recognition sensor');
    setIsTestingBio(false);
    if (res.success) {
      setBioTestMsg({ text: '✓ Biometric sensor test passed! Identity verified successfully.', type: 'success' });
    } else {
      setBioTestMsg({ text: `Biometric test failed: ${res.error || res.code}`, type: 'error' });
    }
  };

  const handleEnrollCurrentUser = () => {
    if (!data.currentUser) return;
    enrollBiometricUser(data.currentUser, true);
    setEnrolledBioProfile(getEnrolledBiometricProfile());
    showToast(`✓ Biometrics bound to ${data.currentUser.username}`);
  };

  const handleUnlinkBiometrics = () => {
    removeBiometricEnrollment();
    setEnrolledBioProfile(null);
    showToast('Biometrics unlinked from this device');
  };

  const applyPresetTemplate = (preset: 'standard' | 'thermal' | 'minimal' | 'corporate') => {
    if (preset === 'thermal') {
      setPreviewSize('Thermal80');
      setLocalTemplate({
        applyToPrinting: true, showLogo: true, logoSize: 60, showSKU: false, showRatePerUnit: true, showDues: true,
        footerText: "Thank you! Please visit again.", termsText: "No return without bill.",
        brandColor: "#000000", includeSignatures: false, fontSize: 11, lineSpacing: 1.1, compactMode: true, borderWeight: 1,
        customFields: [], showUpiQr: true, upiQrSize: 70, upiQrX: 10, upiQrY: 10, showUpiIdText: true
      });
      showToast('⚡ Applied Thermal Express Receipt Preset!');
    } else if (preset === 'minimal') {
      setPreviewSize('A4');
      setLocalTemplate({
        applyToPrinting: true, showLogo: false, logoSize: 80, showSKU: false, showRatePerUnit: true, showDues: false,
        footerText: "Thank you for choosing AM.", termsText: "E.&O.E.",
        brandColor: "#0f172a", includeSignatures: true, fontSize: 12, lineSpacing: 1.3, compactMode: false, borderWeight: 1,
        customFields: [], showUpiQr: true, upiQrSize: 80, upiQrX: 20, upiQrY: 20, showUpiIdText: true
      });
      showToast('🎨 Applied Minimalist Invoice Preset!');
    } else if (preset === 'corporate') {
      setPreviewSize('A4');
      setLocalTemplate({
        applyToPrinting: true, showLogo: true, logoSize: 100, showSKU: true, showRatePerUnit: true, showDues: true,
        footerText: "Thank you for your valued partnership!", termsText: "Goods once sold will not be returned. Subject to local jurisdiction.",
        brandColor: "#0284c7", includeSignatures: true, fontSize: 13, lineSpacing: 1.4, compactMode: false, borderWeight: 2,
        customFields: [{ id: '1', label: 'GSTIN / REG', value: '27AAAAA0000A1Z5' }], showUpiQr: true, upiQrSize: 90, upiQrX: 20, upiQrY: 20, showUpiIdText: true
      });
      showToast('🏢 Applied Corporate Enterprise Preset!');
    } else {
      setPreviewSize('A4');
      setLocalTemplate({
        applyToPrinting: true, showLogo: true, logoSize: 80, showSKU: false, showRatePerUnit: true, showDues: true,
        footerText: "Thank you for your business!", termsText: "Goods once sold will not be returned.",
        brandColor: "#4f46e5", includeSignatures: true, fontSize: 12, lineSpacing: 1.2, compactMode: false, borderWeight: 2,
        customFields: [], showUpiQr: true, upiQrSize: 80, upiQrX: 20, upiQrY: 20, showUpiIdText: true
      });
      showToast('✓ Applied Standard Color Preset!');
    }
  };

  useEffect(() => {
    setLocalUpiId(data.business?.upiId || '');
  }, [data.business?.upiId]);

  useEffect(() => {
    if (data.templateSettings) {
      setLocalTemplate(data.templateSettings);
    }
  }, [data.templateSettings]);

  const showToast = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(null), 3500);
  };

  const handleUpdateAdmin = (e: React.FormEvent) => {
    e.preventDefault();
    const adminIndex = data.users.findIndex(u => u.role === 'super_admin');
    if (adminIndex !== -1) {
      const updatedUsers = [...data.users];
      updatedUsers[adminIndex] = { ...updatedUsers[adminIndex], username: adminEdit.username, passwordHash: adminEdit.password };
      updateData({ users: updatedUsers });
      alert("Admin credentials updated successfully!");
    }
  };

  const handleApplyUpi = () => {
    updateData(prev => ({
      ...prev,
      business: prev.business ? { ...prev.business, upiId: localUpiId } : { name: 'AM', phone: '', address: '', tagline: '', upiId: localUpiId },
      templateSettings: {
        ...(prev.templateSettings || localTemplate),
        showUpiQr: true
      }
    }));
    showToast('✓ UPI Configuration & QR Code applied automatically to all bills & invoices!');
  };

  const handleApplyTemplate = () => {
    updateData(prev => ({
      ...prev,
      business: prev.business ? { ...prev.business, upiId: localUpiId } : { name: 'AM', phone: '', address: '', tagline: '', upiId: localUpiId },
      templateSettings: localTemplate
    }));
    showToast('✓ Bill Template & QR Layout applied automatically to all bills!');
  };

  
  // QR Drag State
  const [isDraggingQr, setIsDraggingQr] = useState(false);
  const qrRef = useRef<HTMLDivElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  
  const handlePointerDown = (e: React.PointerEvent) => {
    setIsDraggingQr(true);
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  
  const handlePointerMove = (e: React.PointerEvent) => {
    if (!isDraggingQr || !containerRef.current || !qrRef.current) return;
    const containerRect = containerRef.current.getBoundingClientRect();
    const qrRect = qrRef.current.getBoundingClientRect();
    
    let newX = e.clientX - containerRect.left - (qrRect.width / 2);
    let newY = e.clientY - containerRect.top - (qrRect.height / 2);
    
    newX = Math.max(0, Math.min(newX, containerRect.width - qrRect.width));
    newY = Math.max(0, Math.min(newY, containerRect.height - qrRect.height));
    
    setLocalTemplate(prev => ({ ...prev, upiQrX: newX, upiQrY: newY }));
  };
  
  const handlePointerUp = (e: React.PointerEvent) => {
    setIsDraggingQr(false);
    e.currentTarget.releasePointerCapture(e.pointerId);
  };

  // Admin State
  const [adminEdit, setAdminEdit] = useState({
    username: data.users.find(u => u.role === 'admin')?.username || 'admin',
    password: '',
    phone: data.users.find(u => u.role === 'admin')?.phone || '',
    recoveryCode: data.adminRecoveryCode || ''
  });
  const [showAdminPass, setShowAdminPass] = useState(false);

  // Staff State
  const [newStaff, setNewStaff] = useState({ username: '', password: '', phone: '' });
  const [visiblePasswords, setVisiblePasswords] = useState<Record<string, boolean>>({});
  const [showNewStaffPass, setShowNewStaffPass] = useState(false);
  
  // Cloud State
  const [syncingCloud, setSyncingCloud] = useState<string | null>(null);
  const [driveBackupStatus, setDriveBackupStatus] = useState<{ id: string; modifiedTime: string } | null>(null);

  // OTP State for Admin Change
  const [showOtpModal, setShowOtpModal] = useState(false);
  const [otpCode, setOtpCode] = useState('');
  const [otpInput, setOtpInput] = useState('');
  const [isSendingOtp, setIsSendingOtp] = useState(false);
  const [otpToast, setOtpToast] = useState<{phone: string, code: string} | null>(null);

  useEffect(() => {
    const handleOtpSent = (e: any) => {
      setOtpToast(e.detail);
      setTimeout(() => setOtpToast(null), 10000);
    };
    window.addEventListener('otp-sent', handleOtpSent);
    
  
  return () => window.removeEventListener('otp-sent', handleOtpSent);
  }, []);

  const importFileRef = useRef<HTMLInputElement>(null);
  const logoInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (data.isDriveConnected) checkDriveBackup();
  }, [data.isDriveConnected]);

  const checkDriveBackup = async () => {
    if (!data.isDriveConnected || !hasAccessToken()) return;
    const info = await getBackupInfo(data.backupFolderName);
    setDriveBackupStatus(info);
  };

  const syncDriveNow = async () => {
    if (!hasAccessToken()) {
      alert('Please reconnect Google Account.');
      return;
    }
    setSyncingCloud('drive');
    const ok = await uploadToDrive(data, data.backupFolderName);
    setSyncingCloud(null);
    if (ok) checkDriveBackup();
  };

  const updateTemplate = (field: keyof TemplateSettings, value: any) => {
    setLocalTemplate(prev => ({ ...prev, [field]: value }));
  };

  const handleLogoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      const reader = new FileReader();
      reader.onloadend = () => {
        updateData(prev => ({
          ...prev,
          business: prev.business ? { ...prev.business, logo: reader.result as string } : { 
            name: 'AM', phone: '', address: '', tagline: '', logo: reader.result as string 
          }
        }));
      };
      reader.readAsDataURL(file);
    }
  };

  const performAdminUpdate = () => {
    updateData(prev => {
      const updatedUsers = prev.users.map(u => {
        if (u.role === 'admin') {
          return {
            ...u,
            username: adminEdit.username,
            passwordHash: adminEdit.password || u.passwordHash, // Only update if not empty
            phone: adminEdit.phone
          };
        }
        return u;
      });
      const updatedAdmin = updatedUsers.find(u => u.role === 'admin') || null;
      return {
        ...prev,
        users: updatedUsers,
        adminRecoveryCode: adminEdit.recoveryCode,
        currentUser: prev.currentUser?.role === 'admin' ? updatedAdmin : prev.currentUser
      };
    });
    setAdminEdit(prev => ({ ...prev, password: '' }));
    setShowOtpModal(false);
    setOtpInput('');
    alert('Admin security profile updated successfully.');
  };

  const handleVerifyOtp = (e: React.FormEvent) => {
    e.preventDefault();
    if (otpInput === otpCode) {
      performAdminUpdate();
    } else {
      alert('Invalid OTP code. Please try again.');
    }
  };

  const handleAddStaff = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newStaff.username || !newStaff.password) return;
    const newUser: User = { 
      id: crypto.randomUUID(), 
      username: newStaff.username, 
      passwordHash: newStaff.password, 
      phone: newStaff.phone,
      role: 'employee', 
      createdAt: new Date().toISOString(),
      isActive: true
    };
    updateData(prev => ({ ...prev, users: [...prev.users, newUser] }));
    setNewStaff({ username: '', password: '', phone: '' });
  };

  const handleBrowseFolder = async (slot: 1 | 2) => {
    try {
      if (typeof (window as any).showDirectoryPicker !== 'function') {
        showToast('Folder auto-backup requires Chrome/Edge on desktop (not supported in this browser). Use Export Data File (.MARS) instead.');
        return;
      }
      // @ts-ignore - File System Access API
      const handle = await window.showDirectoryPicker({
        mode: 'readwrite'
      });
      if (handle) {
        onSetLocalHandle(handle, slot);
        showToast(`${slot === 1 ? 'Primary' : 'Secondary'} local backup folder connected: ${handle.name}`);
      }
    } catch (err: any) {
      if (err?.name === 'AbortError') return;
      if (err?.name === 'SecurityError') {
        showToast('Direct folder access is blocked in embedded preview iframes. Open the app in a standalone tab or use Export Data File (.MARS).');
      } else {
        console.error('Folder selection failed:', err);
        showToast('Could not connect folder. Use Export Data File (.MARS) to download a local backup.');
      }
    }
  };

  const disconnectFolder = (slot: 1 | 2) => {
    setPendingDisconnectSlot(slot);
  };

  const confirmDisconnectFolder = () => {
    if (!pendingDisconnectSlot) return;
    onSetLocalHandle(null, pendingDisconnectSlot);
    showToast(`${pendingDisconnectSlot === 1 ? 'Primary' : 'Secondary'} backup folder disconnected.`);
    setPendingDisconnectSlot(null);
  };

  const handleManualExport = async () => {
    try {
      const backupData = sanitizeBackupData(data);
      const jsonString = JSON.stringify(backupData, null, 2);
      const datePart = new Date().toISOString().split('T')[0];
      const filename = `AM_Manual_Backup_${datePart}_${Date.now()}.mars`;
      await saveOrDownloadFile(filename, jsonString, 'application/json');
      const stamp = new Date().toISOString();
      updateData(prev => ({ ...prev, lastBackupDate: stamp }));
      showToast(`Backup downloaded: ${filename}`);
    } catch (err: any) {
      console.error('Manual backup export failed:', err);
      showToast('Could not save backup file. Check browser download permissions.');
    }
  };

  const handleManualImport = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (event) => {
      try {
        const importedData = JSON.parse(event.target?.result as string);
        const isValid = importedData && typeof importedData === 'object' && (
          Array.isArray(importedData.users) ||
          Array.isArray(importedData.products) ||
          Array.isArray(importedData.sales) ||
          Array.isArray(importedData.customers) ||
          importedData.business !== undefined ||
          importedData.version !== undefined
        );

        if (isValid) {
          setPendingRestore({ fileName: file.name, payload: importedData });
        } else {
          showToast('Invalid backup file. Selected file is not a compatible AM Manager backup.');
        }
      } catch {
        showToast('Restore failed: Could not read or parse the selected backup file.');
      }
    };
    reader.onerror = () => {
      showToast('Restore failed: Could not read the selected file.');
    };
    reader.readAsText(file);
    if (importFileRef.current) importFileRef.current.value = '';
  };

  const applyPendingRestore = () => {
    if (!pendingRestore) return;
    try {
      const importedData = pendingRestore.payload;
      const rawUsers = Array.isArray(importedData.users) ? importedData.users : [];
      const backupVersion = String(importedData.version || '1.0.0');
      const isOutdated = backupVersion < '2.0.0';

      let upgradedUsers: User[] = rawUsers.map((u: any) => {
        if (u?.role === 'admin' && isOutdated) {
          return { ...u, role: 'super_admin' };
        }
        return u;
      });

      const currentAdmins = (data.users || []).filter(u => u.role === 'super_admin' || u.role === 'admin');
      currentAdmins.forEach(adminUser => {
        const existingIdx = upgradedUsers.findIndex((u: any) => u?.id === adminUser.id || u?.username === adminUser.username);
        if (existingIdx >= 0) {
          upgradedUsers[existingIdx] = { ...upgradedUsers[existingIdx], role: 'super_admin', isActive: true, isLocked: false };
        } else {
          upgradedUsers.push({ ...adminUser, role: 'super_admin', isActive: true, isLocked: false });
        }
      });

      if (!upgradedUsers.some(u => u.role === 'super_admin') && upgradedUsers.length > 0) {
        upgradedUsers[0].role = 'super_admin';
      }

      const upgradedRoles = Array.isArray(importedData.roles) ? [...importedData.roles] : [...(data.roles || [])];
      const superAdminRoleIdx = upgradedRoles.findIndex((r: any) => r.id === 'super_admin');
      if (superAdminRoleIdx >= 0) {
        upgradedRoles[superAdminRoleIdx] = { ...upgradedRoles[superAdminRoleIdx], permissions: [...ALL_PERMISSIONS] };
      } else {
        upgradedRoles.push({
          id: 'super_admin',
          name: 'Super Admin',
          description: 'Full system ownership, user promotion, & role control',
          permissions: [...ALL_PERMISSIONS],
          isSystem: true
        });
      }

      updateData(prev => ({
        ...prev,
        ...importedData,
        version: '2.0.0',
        business: importedData.business !== undefined ? importedData.business : prev.business,
        products: Array.isArray(importedData.products) ? importedData.products : prev.products,
        customers: Array.isArray(importedData.customers) ? importedData.customers : prev.customers,
        suppliers: Array.isArray(importedData.suppliers) ? importedData.suppliers : (prev.suppliers || []),
        purchases: Array.isArray(importedData.purchases) ? importedData.purchases : (prev.purchases || []),
        sales: Array.isArray(importedData.sales) ? importedData.sales : prev.sales,
        quotations: Array.isArray(importedData.quotations) ? importedData.quotations : (prev.quotations || []),
        stores: Array.isArray(importedData.stores) ? importedData.stores : (prev.stores || []),
        futureOrders: Array.isArray(importedData.futureOrders) ? importedData.futureOrders : prev.futureOrders,
        expenses: Array.isArray(importedData.expenses) ? importedData.expenses : prev.expenses,
        settlements: Array.isArray(importedData.settlements) ? importedData.settlements : prev.settlements,
        upiQrs: Array.isArray(importedData.upiQrs) ? importedData.upiQrs : prev.upiQrs,
        recycleBin: importedData.recycleBin || prev.recycleBin,
        dashboardWidgets: Array.isArray(importedData.dashboardWidgets) ? importedData.dashboardWidgets : prev.dashboardWidgets,
        templateSettings: importedData.templateSettings || prev.templateSettings,
        snapshots: Array.isArray(importedData.snapshots) ? importedData.snapshots : prev.snapshots,
        users: upgradedUsers,
        roles: upgradedRoles,
        isInitialized: true,
        currentUser: upgradedUsers.find(u => u.id === prev.currentUser?.id) || prev.currentUser || upgradedUsers[0] || null
      }));
      showToast(`Backup restored from ${pendingRestore.fileName}.`);
    } catch (err) {
      console.error('Restore failed:', err);
      showToast('Restore failed: Backup file could not be applied.');
    } finally {
      setPendingRestore(null);
    }
  };

  // Mock data for template preview
  const MOCK_SALE = useMemo<Sale>(() => ({
    id: 'mock-id',
    invoiceNumber: 'INV-00786',
    date: new Date().toISOString().split('T')[0],
    customerName: 'VALUED CUSTOMER CORP',
    items: [
      { id: '1', productName: 'BRAKE PAD SET (AUTO SPARE)', quantity: 2, unit: 'set', rate: 850, total: 1700 },
      { id: '2', productName: 'AMPLIFIER SERVICE & TUNING', quantity: 1, unit: 'service', rate: 600, total: 600 },
    ],
    totalAmount: 8475,
    category: 'General',
    createdBy: 'System',
    paymentMethod: 'Cash'
  }), []);

  const formatDate = (dateStr: string) => dateStr.split('-').reverse().join('/');

  const applyTemplate = (text: string, sale: Sale) => {
    if (!text) return '';
    return text
      .replace(/{{inv_number}}/g, sale.invoiceNumber)
      .replace(/{{cust_name}}/g, sale.customerName)
      .replace(/{{total_due}}/g, `₹${sale.totalAmount.toLocaleString()}`)
      .replace(/{{date}}/g, formatDate(sale.date));
  };

  const handleSuperAdminReset = async () => {
    if (resetConfirm.trim().toUpperCase() !== 'RESET SELECTED') {
      setToastMsg('Type RESET ALL exactly to confirm.');
      return;
    }
    if (!resetSelections.sales && !resetSelections.expenses && !resetSelections.products) {
      setToastMsg('Select at least one data category.');
      return;
    }
    setIsResetting(true);
    try {
      const result = await onSuperAdminDataReset(resetSelections);
      const d = result?.deleted || {};
      setShowDangerReset(false);
      setResetConfirm('');
      setToastMsg(`Reset complete: ${d.sales || 0} bills/invoices, ${d.expenses || 0} expenses, ${d.products || 0} stock/product entries deleted.`);
    } catch (error: any) {
      setToastMsg(error?.message || 'Data reset failed.');
    } finally {
      setIsResetting(false);
    }
  };

  const handleRecalculateBalances = () => {
    if (!confirm('Are you sure you want to recalculate all customer balances? This will fix any discrepancies based on transaction history.')) return;
    
    updateData(prev => {
      let hasChanges = false;
      const updatedCustomers = prev.customers.map(c => {
        // Calculate correct balance: Total of all sales that are CURRENTLY 'Pending'
        // minus all settlement payments recorded.
        const totalPendingSales = prev.sales
          .filter(s => s.customerId === c.id && !s.isMistake)
          .reduce((sum, s) => {
            if (s.paymentMethod === 'Pending') return sum + s.totalAmount;
            if (s.paymentMethod === 'Split' && s.splitPayments) {
              const pendingSplit = s.splitPayments.filter(p => p.method === 'Pending').reduce((acc, p) => acc + (Number(p.amount) || 0), 0);
              return sum + pendingSplit;
            }
            return sum;
          }, 0);
        
        const totalSettlements = (prev.settlements || [])
          .filter(s => s.customerId === c.id)
          .reduce((sum, s) => sum + s.amount, 0);
          
        const correctBalance = Math.max(0, totalPendingSales - totalSettlements);
        
        if (c.pendingBalance !== correctBalance) {
          hasChanges = true;
          return { ...c, pendingBalance: correctBalance };
        }
        return c;
      });
      
      if (hasChanges) {
        return { ...prev, customers: updatedCustomers };
      }
      return prev;
    });
    alert('Customer balances recalculated successfully.');
  };

  return (
    <>
      {/* OTP Toast (Demo Only) */}
      {otpToast && (
        <div className="fixed top-6 left-1/2 -translate-x-1/2 z-[200] bg-slate-900 text-white px-8 py-4 rounded-3xl shadow-2xl border border-white/10 animate-in slide-in-from-top-8 duration-500 flex items-center space-x-4">
          <div className="w-10 h-10 bg-indigo-600 rounded-2xl flex items-center justify-center text-xl">📱</div>
          <div>
            <p className="text-[10px] font-black uppercase tracking-widest text-slate-400">OTP Sent to {otpToast.phone}</p>
            <p className="text-xl font-black tracking-[0.2em] text-indigo-400">{otpToast.code}</p>
          </div>
          <button onClick={() => setOtpToast(null)} className="text-slate-500 hover:text-white">
            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" /></svg>
          </button>
        </div>
      )}

      {/* OTP Verification Modal */}
      {showOtpModal && (
        <div className="fixed inset-0 z-[150] flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-sm animate-in fade-in duration-300">
          <div className="bg-white w-full max-w-sm rounded-[40px] shadow-2xl p-10 animate-in zoom-in-95 duration-200">
            <div className="text-center space-y-6">
              <div className="w-16 h-16 bg-indigo-50 text-indigo-500 rounded-full flex items-center justify-center mx-auto">
                <svg className="w-8 h-8" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 11c0 3.517-1.009 6.799-2.753 9.571m-3.44-2.04l.054-.09A10.003 10.003 0 0012 20a10.003 10.003 0 006.239-2.239l.042.048m-4.588-4.41l-.456-.446a3 3 0 010-4.242 3 3 0 014.243 0l.456.446m-9.172 0l.456.446a3 3 0 010 4.242 3 3 0 01-4.243 0l-.456-.446m12.728 0l-.456-.446a3 3 0 010-4.242 3 3 0 014.243 0l.456.446" /></svg>
              </div>
              <h3 className="text-xl font-black uppercase tracking-tight">Security Verification</h3>
              <p className="text-xs text-slate-400 font-bold">A verification code was sent to your registered mobile number.</p>
              <form onSubmit={handleVerifyOtp} className="space-y-4">
                <input 
                  type="text" 
                  required 
                  maxLength={6}
                  placeholder="000000"
                  className="w-full px-6 py-4 bg-slate-50 border rounded-3xl outline-none focus:ring-4 focus:ring-indigo-500/10 font-black text-center text-2xl tracking-[0.5em]"
                  value={otpInput}
                  onChange={e => setOtpInput(e.target.value.replace(/\D/g, ''))}
                />
                <button type="submit" className="w-full py-4 bg-indigo-600 text-white font-black rounded-3xl uppercase text-xs tracking-widest shadow-lg shadow-indigo-100">Verify & Update</button>
                <button 
                  type="button" 
                  onClick={() => setShowOtpModal(false)}
                  className="w-full py-2 text-slate-400 font-black text-[10px] uppercase tracking-widest hover:text-slate-600"
                >
                  Cancel
                </button>
              </form>
            </div>
          </div>
        </div>
      )}

      {showDangerReset && isSuperAdmin && (
        <div className="fixed inset-0 z-[220] flex items-center justify-center p-4 bg-slate-950/90 backdrop-blur-sm">
          <div className="bg-white w-full max-w-lg rounded-[32px] shadow-2xl overflow-hidden">
            <div className="bg-rose-700 px-7 py-6 text-white">
              <div className="flex items-center gap-3"><span className="text-2xl">⚠️</span><div><h3 className="text-lg font-black uppercase">Permanent Data Reset</h3><p className="text-[10px] font-bold uppercase tracking-widest text-rose-100">Super Admin only</p></div></div>
            </div>
            <div className="p-7 space-y-5">
              <p className="text-sm font-bold text-slate-700">Select exactly which data components you want to permanently delete. Unselected components are left untouched.</p>
              <div className="flex items-center justify-between gap-3 bg-slate-50 border border-slate-200 rounded-2xl p-3">
                <span className="text-[10px] font-black uppercase tracking-widest text-slate-500">Selected: {Object.values(resetSelections).filter(Boolean).length} / 3</span>
                <div className="flex gap-2">
                  <button type="button" disabled={isResetting} onClick={() => setResetSelections({ sales: true, expenses: true, products: true })} className="px-3 py-2 rounded-lg bg-slate-800 text-white text-[9px] font-black uppercase">Select All</button>
                  <button type="button" disabled={isResetting} onClick={() => setResetSelections({ sales: false, expenses: false, products: false })} className="px-3 py-2 rounded-lg border border-slate-300 text-slate-600 text-[9px] font-black uppercase">Clear</button>
                </div>
              </div>
              <div className="space-y-2">
                {[['sales','🧾 Bills & Invoices','Deletes all sales/billing invoice records, settlements, and clears customer pending balances.'],['expenses','💸 Expenses','Deletes all expense entries.'],['products','📦 Stock / Products','Deletes the entire product catalog and stock entries.']].map(([key,label,desc]) => (
                  <label key={key} className={`flex items-start gap-3 p-4 rounded-2xl border cursor-pointer transition-all ${(resetSelections as any)[key] ? 'border-rose-300 bg-rose-50/60' : 'border-slate-200 hover:bg-slate-50'}`}>
                    <input type="checkbox" className="mt-1 w-4 h-4" checked={(resetSelections as any)[key]} onChange={e => setResetSelections(prev => ({ ...prev, [key]: e.target.checked }))} />
                    <span><span className="block text-xs font-black uppercase text-slate-800">{label}</span><span className="block text-[10px] font-medium text-slate-500 mt-1">{desc}</span></span>
                  </label>
                ))}
              </div>
              <div className="bg-rose-50 border border-rose-200 rounded-2xl p-4">
                <label className="block text-[10px] font-black uppercase tracking-widest text-rose-800 mb-2">Type RESET SELECTED to continue</label>
                <input value={resetConfirm} onChange={e => setResetConfirm(e.target.value.toUpperCase())} placeholder="RESET SELECTED" className="w-full px-4 py-3 rounded-xl border border-rose-200 outline-none font-black uppercase tracking-widest text-sm" />
              </div>
              <div className="flex gap-3">
                <button type="button" disabled={isResetting} onClick={() => { setShowDangerReset(false); setResetConfirm(''); setResetSelections({ sales: false, expenses: false, products: false }); }} className="flex-1 py-3 border border-slate-200 rounded-xl font-black text-xs uppercase text-slate-600">Cancel</button>
                <button type="button" disabled={isResetting || resetConfirm.trim().toUpperCase() !== 'RESET SELECTED' || !Object.values(resetSelections).some(Boolean)} onClick={handleSuperAdminReset} className="flex-1 py-3 bg-rose-700 disabled:bg-slate-300 text-white rounded-xl font-black text-xs uppercase">{isResetting ? 'Deleting…' : 'Reset Selected'}</button>
              </div>
            </div>
          </div>
        </div>
      )}

      <div className="max-w-6xl mx-auto space-y-8 pb-20">
      <div className="flex bg-white p-2 rounded-2xl shadow-sm border border-slate-100 overflow-x-auto no-print gap-2 snap-x no-scrollbar">
        {(isSuperAdmin ? ['app', 'upi', 'template', 'printer', 'access', 'security', 'sync', 'biometric', 'secrets'] : ['app', 'upi', 'template', 'printer', 'access', 'security', 'sync', 'biometric'] as const).map(t => (
          <button key={t} onClick={() => setSettingsTab(t as any)} className={`px-4 sm:px-5 py-3 rounded-xl text-[10px] sm:text-xs font-black uppercase tracking-wider transition-all shrink-0 snap-start whitespace-nowrap min-h-[44px] active:scale-95 flex items-center justify-center ${settingsTab === t ? 'bg-indigo-600 text-white shadow-lg' : 'text-slate-500 hover:text-slate-700 bg-slate-50/50 hover:bg-slate-100'}`}>
            {t === 'security' ? '🔒 Security' : t === 'access' ? '👥 Access Control' : t === 'biometric' ? '📇 Biometric' : t === 'printer' ? '🖨️ Printer Spooler' : t === 'upi' ? '📱 UPI' : t === 'template' ? '🎨 Template' : t === 'sync' ? '⚡ Database & Sync' : t === 'secrets' ? '🔑 Secrets' : '⚙️ App'}
          </button>
        ))}
      </div>

      {settingsTab === 'app' && (
        <div className="bg-white rounded-3xl shadow-sm border border-slate-200 overflow-hidden animate-in fade-in duration-300">
           <div className="bg-indigo-900 px-8 py-6 text-white"><h3 className="text-xl font-black uppercase tracking-tight">Application Control</h3></div>
           <div className="p-8 space-y-8">
              <div>
                <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest mb-3">Color Scheme</label>
                <div className="flex flex-wrap gap-3">
                  {['indigo', 'emerald', 'rose', 'cyan'].map(t => (
                    <button key={t} onClick={() => updateData(prev => ({ ...prev, theme: t as AppTheme }))} className={`px-6 py-2 rounded-xl text-xs font-black uppercase border-2 transition-all ${data.theme === t ? 'border-indigo-600 bg-indigo-50 text-indigo-600' : 'border-slate-100 text-slate-400'}`}>{t}</button>
                  ))}
                </div>

              <div className="mt-6">
                <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest mb-3">Dark Mode</label>
                <button 
                  onClick={() => updateData(prev => ({ ...prev, darkMode: !prev.darkMode }))} 
                  className={`px-6 py-2 rounded-xl text-xs font-black uppercase border-2 transition-all ${data.darkMode ? 'border-indigo-600 bg-indigo-50 text-indigo-600' : 'border-slate-100 text-slate-400'}`}
                >
                  {data.darkMode ? 'Enabled' : 'Disabled'}
                </button>
              </div>
              </div>
              <div className="bg-slate-50 p-6 rounded-2xl border border-slate-100 flex items-center justify-between">
                 <div>
                   <p className="text-sm font-black text-slate-800 uppercase">Auto-Logout Security</p>
                   <p className="text-[10px] text-slate-500 uppercase font-bold">Terminate session after inactivity</p>
                 </div>
                 <div className="flex items-center gap-3">
                   <input type="number" min="0" className="w-16 p-2 border rounded-xl font-black text-center" value={data.autoLogoutMinutes} onChange={e => updateData(prev => ({...prev, autoLogoutMinutes: parseInt(e.target.value) || 0}))} />
                   <span className="text-[10px] font-black text-slate-400 uppercase">Mins</span>
                 </div>
              </div>

              <div className="bg-indigo-50/60 p-6 rounded-2xl border border-indigo-100 space-y-4">
                <div>
                  <p className="text-sm font-black text-slate-800 uppercase">Universal Billing & Stock Policy</p>
                  <p className="text-[10px] text-slate-600 uppercase font-bold mt-0.5">
                    Works for auto parts, computers, amplifiers, speakers, electronics, electrical, hardware, software, medicine, surgery, and services
                  </p>
                </div>
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-indigo-100">
                  <div>
                    <p className="text-xs font-black text-slate-800">Allow Billing with Insufficient / Unentered Stock</p>
                    <p className="text-[10px] text-slate-500 font-semibold">When ON, bills succeed even if stock is 0, negative, or not entered yet. Deficits are tracked in Inventory.</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => updateData(prev => {
                      const curr = prev.business?.allowInsufficientStockBilling !== false;
                      return {
                        ...prev,
                        business: prev.business
                          ? { ...prev.business, allowInsufficientStockBilling: !curr }
                          : { name: 'AM', phone: '', address: '', tagline: '', allowInsufficientStockBilling: !curr }
                      };
                    })}
                    className={`px-5 py-2 rounded-xl text-xs font-black uppercase border-2 shrink-0 transition-all ${
                      data.business?.allowInsufficientStockBilling !== false
                        ? 'border-emerald-600 bg-emerald-50 text-emerald-700'
                        : 'border-slate-200 bg-white text-slate-500'
                    }`}
                  >
                    {data.business?.allowInsufficientStockBilling !== false ? 'Enabled' : 'Blocked'}
                  </button>
                </div>
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-indigo-100">
                  <div>
                    <p className="text-xs font-black text-slate-800">Default Billing Unit</p>
                    <p className="text-[10px] text-slate-500 font-semibold">Used automatically for new lines in Billing & Quotations.</p>
                  </div>
                  <select
                    value={data.business?.defaultUnit || 'pcs'}
                    onChange={(e) => updateData(prev => ({
                      ...prev,
                      business: prev.business
                        ? { ...prev.business, defaultUnit: e.target.value }
                        : { name: 'AM', phone: '', address: '', tagline: '', defaultUnit: e.target.value }
                    }))}
                    className="px-3 py-2 border border-slate-200 bg-white rounded-xl text-xs font-bold uppercase"
                  >
                    {UNIVERSAL_UNITS.map(u => <option key={u} value={u}>{u}</option>)}
                  </select>
                </div>
              </div>

              <div className="pt-8 border-t border-slate-100">
                <h4 className="font-black uppercase text-[10px] text-slate-400 mb-6 tracking-[0.4em]">Data Management</h4>
                <div className="bg-amber-50 p-6 rounded-2xl border border-amber-100 flex items-center justify-between">
                  <div>
                    <p className="text-sm font-black text-amber-900 uppercase">Recalculate Customer Balances</p>
                    <p className="text-[10px] text-amber-700 uppercase font-bold">Fixes discrepancies in pending dues</p>
                  </div>
                  <button onClick={handleRecalculateBalances} className="px-6 py-2 bg-amber-600 text-white text-[10px] font-black uppercase rounded-xl shadow-sm active:scale-95 transition-all">Recalculate Now</button>
                </div>
              </div>

              {isSuperAdmin && (
                <div className="pt-8 border-t border-rose-100">
                  <h4 className="font-black uppercase text-[10px] text-rose-500 mb-6 tracking-[0.4em]">Super Admin Danger Zone</h4>
                  <div className="bg-rose-50 p-6 rounded-2xl border border-rose-200 flex flex-col md:flex-row md:items-center justify-between gap-4">
                    <div>
                      <p className="text-sm font-black text-rose-900 uppercase">Reset Billing Data</p>
                      <p className="text-[10px] text-rose-700 uppercase font-bold mt-1">Permanently delete bills/invoices, expenses and stock/product entries.</p>
                    </div>
                    <button type="button" onClick={() => setShowDangerReset(true)} className="px-6 py-3 bg-rose-700 hover:bg-rose-800 text-white text-[10px] font-black uppercase rounded-xl shadow-lg active:scale-95 transition-all whitespace-nowrap">⚠️ Reset Data</button>
                  </div>
                </div>
              )}
           </div>
        </div>
      )}

      {/* Floating Notification Toast */}
      {toastMsg && (
        <div className="fixed top-6 right-6 z-[100] bg-emerald-600 text-white px-6 py-4 rounded-2xl shadow-2xl font-black text-xs uppercase tracking-wider animate-in slide-in-from-top-4 duration-300 flex items-center space-x-3">
          <span className="text-lg">✓</span>
          <span>{toastMsg}</span>
        </div>
      )}

      {settingsTab === 'upi' && (
        <div className="bg-white rounded-3xl shadow-sm border border-slate-200 overflow-hidden animate-in fade-in duration-300">
           <div className="bg-indigo-900 px-8 py-6 text-white flex flex-col sm:flex-row sm:items-center justify-between gap-4">
             <div>
               <h3 className="text-xl font-black uppercase tracking-tight">UPI Configuration</h3>
               <p className="text-xs text-indigo-200 mt-1 font-medium">Set your merchant UPI ID & placement to automatically generate payment QR codes on all bills & invoices</p>
             </div>
             <button onClick={handleApplyUpi} className="px-6 py-3 bg-emerald-500 hover:bg-emerald-400 text-white font-black uppercase text-xs tracking-wider rounded-xl shadow-lg active:scale-95 transition-all flex items-center justify-center space-x-2 shrink-0">
               <span>✓</span>
               <span>Apply UPI to All Bills</span>
             </button>
           </div>
           <div className="p-8 space-y-8">
              <div className="bg-slate-50 p-6 rounded-2xl border border-slate-100">
                 <div className="mb-4">
                   <p className="text-sm font-black text-slate-800 uppercase">Merchant UPI ID</p>
                   <p className="text-[10px] text-slate-500 uppercase font-bold">This UPI ID will be used to generate dynamic payment QR codes on bills.</p>
                 </div>
                 <div className="flex flex-col md:flex-row gap-4">
                   <input 
                     type="text" 
                     className="flex-1 p-3.5 border border-slate-300 rounded-xl font-bold focus:ring-2 focus:ring-indigo-500 text-slate-800 outline-none" 
                     placeholder="e.g. merchant@upi or 9876543210@paytm" 
                     value={localUpiId} 
                     onChange={e => setLocalUpiId(e.target.value)} 
                   />
                   <button onClick={handleApplyUpi} className="px-8 py-3.5 bg-indigo-600 text-white font-black uppercase text-xs tracking-widest rounded-xl hover:bg-indigo-700 active:scale-95 transition-all shadow-md">
                     Apply UPI Changes
                   </button>
                 </div>
              </div>

              {/* UPI QR Placement Options in UPI Tab */}
              <div className="bg-slate-50 p-6 rounded-2xl border border-slate-100 space-y-4">
                 <div>
                   <p className="text-sm font-black text-slate-800 uppercase">QR Code Placement on Bill / Invoice</p>
                   <p className="text-[10px] text-slate-500 uppercase font-bold">Choose where the UPI QR payment box appears on all printed and digital invoices.</p>
                 </div>
                 <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                   {[
                     { id: 'payment_section', title: 'Payment Box', desc: 'Bottom total & settlement block (Recommended)', icon: '💳' },
                     { id: 'header_right', title: 'Header Right', desc: 'Top right beside Invoice # & Date', icon: '↗️' },
                     { id: 'footer_center', title: 'Footer Center', desc: 'Prominently centered above terms', icon: '⬇️' },
                     { id: 'custom_drag', title: 'Drag & Drop', desc: 'Freely positioned anywhere on canvas', icon: '✋' }
                   ].map(pos => (
                     <button
                       key={pos.id}
                       type="button"
                       onClick={() => updateTemplate('upiQrPlacement', pos.id as any)}
                       className={`p-4 rounded-xl border text-left transition-all ${
                         (localTemplate.upiQrPlacement || 'payment_section') === pos.id
                           ? 'bg-indigo-50 border-indigo-600 ring-2 ring-indigo-500/20 shadow-sm'
                           : 'bg-white border-slate-200 hover:border-slate-300'
                       }`}
                     >
                       <div className="flex items-center space-x-2">
                         <span className="text-base">{pos.icon}</span>
                         <span className={`text-xs font-black uppercase ${(localTemplate.upiQrPlacement || 'payment_section') === pos.id ? 'text-indigo-950' : 'text-slate-700'}`}>
                           {pos.title}
                         </span>
                       </div>
                       <p className="text-[10px] text-slate-500 font-medium mt-1 leading-snug">{pos.desc}</p>
                     </button>
                   ))}
                 </div>
              </div>

              {/* Dynamic QR Preview in UPI tab */}
              {localUpiId ? (
                <div className="bg-indigo-50/50 p-6 rounded-2xl border border-indigo-100 space-y-4">
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-black text-indigo-900 uppercase tracking-wide">Live UPI Payment QR Preview</p>
                    <span className="px-2.5 py-1 bg-indigo-100 text-indigo-700 rounded-full text-[9px] font-black uppercase">Auto Sync Active</span>
                  </div>
                  <div className="flex flex-col sm:flex-row items-center gap-6">
                    <div className="p-4 bg-white border-2 border-indigo-200 rounded-2xl shadow-md inline-flex flex-col items-center">
                      <QRCodeSVG 
                        value={`upi://pay?pa=${localUpiId}&pn=${encodeURIComponent(data.business?.name || 'AM')}&am=1000&tr=INV-1001&cu=INR`} 
                        size={140} 
                        level="M" 
                      />
                      <p className="text-[11px] font-mono font-black text-center mt-2 text-slate-800 uppercase tracking-tight">{localUpiId}</p>
                    </div>
                    <div className="space-y-3 text-xs text-slate-600 flex-1">
                      <p className="font-bold text-emerald-700 flex items-center gap-1.5 text-sm">
                        <span>✓</span> Ready for Instant Printing & Scanning
                      </p>
                      <p className="text-slate-500 font-medium leading-relaxed">
                        Placement currently set to: <strong className="text-indigo-950 uppercase">{localTemplate.upiQrPlacement ? localTemplate.upiQrPlacement.replace('_', ' ') : 'Payment Section'}</strong>.
                        Customers can scan this QR code using Paytm, PhonePe, Google Pay, BHIM, or any UPI app to pay directly to your account.
                      </p>
                      <button onClick={handleApplyUpi} className="mt-2 px-6 py-3 bg-emerald-600 hover:bg-emerald-500 text-white font-black text-xs uppercase tracking-wider rounded-xl shadow-md transition-all active:scale-95">
                        ✓ Apply & Propagate to All Bills
                      </button>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="p-6 bg-amber-50 border border-amber-200 rounded-2xl text-amber-800 text-xs font-medium">
                  ⚠️ Enter a valid Merchant UPI ID above and click "Apply UPI" to enable QR payment printing on all bills and invoices.
                </div>
              )}
           </div>
        </div>
      )}

      {settingsTab === 'template' && (
        <div className="space-y-4">
           <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center bg-indigo-900 text-white p-4 sm:px-8 sm:py-4 rounded-2xl sm:rounded-3xl shadow-sm gap-3">
             <div>
               <h3 className="text-base sm:text-xl font-black uppercase tracking-tight">Template Settings</h3>
               <p className="text-[9px] sm:text-[10px] text-indigo-300 font-bold uppercase tracking-widest mt-0.5">Design your bills and invoices</p>
             </div>
             <button onClick={handleApplyTemplate} className="w-full sm:w-auto px-6 py-3 sm:px-8 sm:py-4 bg-emerald-500 text-white font-black uppercase text-xs tracking-widest rounded-xl sm:rounded-2xl shadow-lg hover:bg-emerald-400 active:scale-95 transition-all flex items-center justify-center gap-2">
               <span>✓</span>
               <span>Apply Template to All Bills</span>
             </button>
           </div>
        <div className="flex flex-col lg:flex-row gap-6 sm:gap-8 animate-in fade-in duration-500">
           {/* Photoshop-style Editor Sidebar */}
           <div className="w-full lg:w-96 space-y-6 no-print">
              <div className="bg-white rounded-2xl sm:rounded-[32px] shadow-sm border border-slate-200 p-4 sm:p-8 space-y-6 sm:space-y-8 max-h-[85vh] overflow-y-auto no-scrollbar">
                 <div>
                    <h3 className="text-base sm:text-lg font-black text-slate-800 uppercase tracking-tight mb-1">Canvas Editor</h3>
                    <p className="text-[9px] sm:text-[10px] text-slate-400 font-bold uppercase tracking-widest mb-3 sm:mb-4">Branding & Layout Controls</p>
                    
                    {/* Template Presets */}
                    <div className="space-y-2 mb-2 bg-slate-50 p-3 rounded-xl border border-slate-200">
                       <label className="text-[9px] font-black text-indigo-900 uppercase tracking-widest block">⚡ Quick Presets</label>
                       <div className="grid grid-cols-2 gap-2">
                          <button onClick={() => applyPresetTemplate('standard')} className="p-2 sm:p-2.5 bg-indigo-600 text-white border border-indigo-700 rounded-xl text-[9px] font-black uppercase text-center transition-all active:scale-95 shadow-sm">
                             🎨 Standard
                          </button>
                          <button onClick={() => applyPresetTemplate('thermal')} className="p-2 sm:p-2.5 bg-slate-900 text-white border border-slate-800 rounded-xl text-[9px] font-black uppercase text-center transition-all active:scale-95 shadow-sm">
                             ⚡ Thermal 80mm
                          </button>
                          <button onClick={() => applyPresetTemplate('minimal')} className="p-2 sm:p-2.5 bg-white text-slate-800 border border-slate-300 rounded-xl text-[9px] font-black uppercase text-center transition-all active:scale-95 shadow-sm">
                             ✨ Minimal
                          </button>
                          <button onClick={() => applyPresetTemplate('corporate')} className="p-2 sm:p-2.5 bg-sky-700 text-white border border-sky-800 rounded-xl text-[9px] font-black uppercase text-center transition-all active:scale-95 shadow-sm">
                             🏢 Corporate
                          </button>
                       </div>
                    </div>
                 </div>

                 {/* Master Toggle */}
                 <section className="p-1 bg-indigo-50 rounded-2xl border border-indigo-100">
                    <label className="flex items-center justify-between p-4 cursor-pointer">
                       <div>
                          <p className="text-[10px] font-black text-indigo-600 uppercase tracking-widest">Apply to Bills & Invoices</p>
                          <p className="text-[8px] text-indigo-400 font-bold uppercase">Activate your custom design</p>
                       </div>
                       <div className="relative inline-block w-10 h-5">
                          <input type="checkbox" className="sr-only peer" checked={localTemplate.applyToPrinting} onChange={e => updateTemplate('applyToPrinting', e.target.checked)} />
                          <div className="w-full h-full bg-slate-200 rounded-full peer peer-checked:bg-indigo-600 transition-colors after:content-[''] after:absolute after:top-1 after:left-1 after:bg-white after:rounded-full after:h-3 after:w-3 after:transition-all peer-checked:after:translate-x-5"></div>
                       </div>
                    </label>
                 </section>

                 <section className="bg-slate-50 p-4 rounded-2xl border border-slate-100 space-y-4">
                    <label className="text-[9px] font-black text-slate-500 uppercase tracking-widest block">Logo Configuration</label>
                    <div className="flex items-center gap-4">
                       <div className="w-16 h-16 bg-white border border-slate-200 rounded-xl overflow-hidden flex items-center justify-center">
                          {data.business?.logo ? <img src={data.business.logo} alt="Logo" className="w-full h-full object-contain p-1" /> : <span className="text-[8px] font-black text-slate-300">NO LOGO</span>}
                       </div>
                       <div className="flex-1 space-y-2">
                          <input type="file" ref={logoInputRef} onChange={handleLogoUpload} accept="image/*" className="hidden" />
                          <button onClick={() => logoInputRef.current?.click()} className="w-full py-2 bg-indigo-600 text-white font-black text-[9px] uppercase rounded-lg shadow-sm">Browse New Logo</button>
                          {data.business?.logo && <button onClick={() => updateData(prev => ({ ...prev, business: prev.business ? { ...prev.business, logo: undefined } : null }))} className="w-full py-2 border border-rose-200 text-rose-500 font-black text-[9px] uppercase rounded-lg">Remove Logo</button>}
                       </div>
                    </div>
                    <div>
                       <label className="text-[8px] font-black text-slate-400 uppercase tracking-widest block mb-2">Display Size ({localTemplate.logoSize}px)</label>
                       <input type="range" min="40" max="200" step="5" value={localTemplate.logoSize} onChange={e => updateTemplate('logoSize', parseInt(e.target.value))} className="w-full h-1 bg-slate-200 rounded-lg appearance-none cursor-pointer accent-indigo-600" />
                    </div>
                 </section>

                 <section>
                    <label className="text-[9px] font-black text-slate-500 uppercase tracking-widest block mb-3">Target Paper Size</label>
                    <div className="grid grid-cols-3 gap-2">
                       {(['A4', 'Thermal80', 'Thermal58'] as PrintSize[]).map(size => (
                          <button key={size} onClick={() => setPreviewSize(size)} className={`py-2 rounded-xl text-[9px] font-black uppercase border transition-all ${previewSize === size ? 'bg-indigo-600 border-indigo-500 text-white shadow-lg' : 'bg-slate-50 border-slate-200 text-slate-400 hover:bg-slate-100'}`}>{size}</button>
                       ))}
                    </div>
                 </section>

                 <section>
                    <label className="text-[9px] font-black text-slate-500 uppercase tracking-widest block mb-3">Text Scale ({localTemplate.fontSize}px)</label>
                    <input type="range" min="8" max="22" value={localTemplate.fontSize} onChange={e => updateTemplate('fontSize', parseInt(e.target.value))} className="w-full h-1 bg-slate-100 rounded-lg appearance-none cursor-pointer accent-indigo-600" />
                 </section>

                 <section>
                    <label className="text-[9px] font-black text-slate-500 uppercase tracking-widest block mb-3">Line Density ({localTemplate.lineSpacing})</label>
                    <input type="range" min="0.8" max="2.5" step="0.1" value={localTemplate.lineSpacing} onChange={e => updateTemplate('lineSpacing', parseFloat(e.target.value))} className="w-full h-1 bg-slate-100 rounded-lg appearance-none cursor-pointer accent-indigo-600" />
                 </section>

                 <section className="space-y-3">
                    <label className="text-[9px] font-black text-slate-500 uppercase tracking-widest block mb-1">Toggle Components</label>
                    {[
                       { id: 'showLogo', label: 'Company Logo' },
                       { id: 'showRatePerUnit', label: 'Rate Column' },
                       { id: 'showSKU', label: 'SKU Codes' },
                       { id: 'includeSignatures', label: 'Signatures' },
                       { id: 'compactMode', label: 'Compact Layout' },
                       { id: 'showUpiQr', label: 'UPI QR Code' },
                       { id: 'showUpiIdText', label: 'UPI ID Text under QR' }
                    ].map(item => (
                       <label key={item.id} className="flex items-center justify-between p-3 bg-slate-50 rounded-xl border border-slate-100 cursor-pointer hover:bg-white hover:border-indigo-200 transition-all group">
                          <span className="text-[10px] font-black text-slate-600 uppercase tracking-wider group-hover:text-indigo-600">{item.label}</span>
                          <input type="checkbox" checked={!!(localTemplate as any)[item.id]} onChange={e => updateTemplate(item.id as any, e.target.checked)} className="w-4 h-4 text-indigo-600 rounded" />
                       </label>
                    ))}
                 </section>

                 {/* UPI QR Placement Selector in Template Sidebar */}
                 {localTemplate.showUpiQr && (
                   <section className="p-4 bg-indigo-50/70 rounded-2xl border border-indigo-100 space-y-3">
                      <div>
                         <label className="text-[9px] font-black text-indigo-900 uppercase tracking-widest block mb-0.5">UPI QR Placement</label>
                         <p className="text-[8px] text-indigo-500 font-bold uppercase">Position QR on bills & invoices</p>
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                         {[
                            { id: 'payment_section', title: 'Payment Box', icon: '💳' },
                            { id: 'header_right', title: 'Header Right', icon: '↗️' },
                            { id: 'footer_center', title: 'Footer Center', icon: '⬇️' },
                            { id: 'custom_drag', title: 'Drag & Drop', icon: '✋' }
                         ].map(pos => (
                            <button
                               key={pos.id}
                               type="button"
                               onClick={() => updateTemplate('upiQrPlacement', pos.id as any)}
                               className={`p-2.5 rounded-xl border text-left flex items-center space-x-2 transition-all ${
                                  (localTemplate.upiQrPlacement || 'payment_section') === pos.id
                                     ? 'bg-indigo-600 border-indigo-600 text-white shadow-sm'
                                     : 'bg-white border-slate-200 text-slate-700 hover:border-slate-300'
                               }`}
                            >
                               <span className="text-xs">{pos.icon}</span>
                               <span className="text-[9px] font-black uppercase tracking-tight">{pos.title}</span>
                            </button>
                         ))}
                      </div>
                      {localTemplate.upiQrPlacement === 'custom_drag' && (
                         <div className="p-2 bg-white rounded-lg border border-indigo-200 text-[8px] text-indigo-700 font-bold flex items-center space-x-1.5">
                            <span>💡</span>
                            <span>Click & drag the QR code directly on the preview canvas to position it.</span>
                         </div>
                      )}
                   </section>
                 )}

                 <section>
                    <label className="text-[9px] font-black text-slate-500 uppercase tracking-widest block mb-3">UPI QR Code Size ({localTemplate.upiQrSize || 80}px)</label>
                    <input type="range" min="40" max="150" step="5" value={localTemplate.upiQrSize || 80} onChange={e => updateTemplate('upiQrSize', parseInt(e.target.value))} className="w-full h-1 bg-slate-100 rounded-lg appearance-none cursor-pointer accent-indigo-600" />
                 </section>

                 <section>
                    <label className="text-[9px] font-black text-slate-500 uppercase tracking-widest block mb-3">Border Weight</label>
                    <div className="flex gap-2">
                       {[0, 1, 2, 4].map(w => (
                          <button key={w} onClick={() => updateTemplate('borderWeight', w)} className={`flex-1 py-1 rounded-lg border text-[10px] font-black ${localTemplate.borderWeight === w ? 'bg-indigo-600 border-indigo-500 text-white' : 'bg-slate-50 border-slate-200 text-slate-400'}`}>{w}px</button>
                       ))}
                    </div>
                 </section>

                 <div className="space-y-4 pt-4 border-t border-slate-100">
                    <div>
                       <label className="block text-[9px] font-black text-slate-400 uppercase tracking-widest mb-2">Greeting / Footer</label>
                       <textarea rows={2} value={localTemplate.footerText} onChange={e => updateTemplate('footerText', e.target.value)} className="w-full p-3 bg-slate-50 border border-slate-200 rounded-xl text-[10px] font-bold outline-none focus:border-indigo-400" />
                    </div>
                    <div>
                       <label className="block text-[9px] font-black text-slate-400 uppercase tracking-widest mb-2">Terms & Conditions</label>
                       <textarea rows={2} value={localTemplate.termsText} onChange={e => updateTemplate('termsText', e.target.value)} className="w-full p-3 bg-slate-50 border border-slate-200 rounded-xl text-[10px] font-bold outline-none focus:border-indigo-400" />
                    </div>
                 </div>

                 <section className="space-y-4 pt-4 border-t border-slate-100">
                    <div className="flex justify-between items-center">
                       <label className="text-[9px] font-black text-slate-500 uppercase tracking-widest">Custom Fields</label>
                       <button onClick={() => updateTemplate('customFields', [...(localTemplate.customFields || []), { id: crypto.randomUUID(), label: 'New Field', value: '' }])} className="text-[9px] font-black text-indigo-600 uppercase hover:underline">+ Add Field</button>
                    </div>
                    <div className="space-y-3">
                       {localTemplate.customFields?.map((field, index) => (
                          <div key={field.id} className="flex gap-2 items-center">
                             <input type="text" value={field.label} onChange={e => {
                                const newFields = [...(localTemplate.customFields || [])];
                                newFields[index] = { ...field, label: e.target.value };
                                updateTemplate('customFields', newFields);
                             }} className="w-1/3 p-2 bg-slate-50 border border-slate-200 rounded-lg text-[10px] font-bold outline-none focus:border-indigo-400" placeholder="Label" />
                             <input type="text" value={field.value} onChange={e => {
                                const newFields = [...(localTemplate.customFields || [])];
                                newFields[index] = { ...field, value: e.target.value };
                                updateTemplate('customFields', newFields);
                             }} className="flex-1 p-2 bg-slate-50 border border-slate-200 rounded-lg text-[10px] font-bold outline-none focus:border-indigo-400" placeholder="Value (supports {{inv_number}} etc)" />
                             <button onClick={() => {
                                const newFields = (localTemplate.customFields || []).filter(f => f.id !== field.id);
                                updateTemplate('customFields', newFields);
                             }} className="p-2 text-rose-400 hover:text-rose-600"><svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" /></svg></button>
                          </div>
                       ))}
                       {(!localTemplate.customFields || localTemplate.customFields.length === 0) && (
                          <p className="text-[9px] text-slate-300 italic text-center">No custom fields added</p>
                       )}
                    </div>
                 </section>

                 <button onClick={() => updateData(prev => ({...prev, templateSettings: {
                    applyToPrinting: true, showLogo: true, logoSize: 80, showSKU: false, showRatePerUnit: true, showDues: true,
                    footerText: "Thank you for your business!", termsText: "Goods once sold will not be returned.",
                    brandColor: "#4f46e5", includeSignatures: true, fontSize: 12, lineSpacing: 1.2, compactMode: false, borderWeight: 2,
                    customFields: []
                 }}))} className="w-full py-3 text-[9px] font-black text-rose-600 uppercase tracking-widest border border-rose-100 bg-rose-50 rounded-xl hover:bg-rose-100 transition-all">Reset to Factory Default</button>
              </div>
           </div>

           {/* Live Preview Canvas */}
           <div className="flex-1 bg-slate-200 rounded-2xl sm:rounded-[40px] p-4 sm:p-6 lg:p-12 flex flex-col items-center min-h-[600px] sm:min-h-[800px] overflow-auto touch-pan-x touch-pan-y max-w-full">
              {/* Zoom Controls Toolbar */}
              <div className="bg-slate-900/90 text-white px-4 py-2 rounded-full shadow-lg flex items-center space-x-3 mb-4 shrink-0 text-xs font-black uppercase">
                 <span className="text-slate-400 text-[10px]">Canvas Zoom:</span>
                 {[0.5, 0.7, 0.85, 1.0].map(s => (
                    <button 
                       key={s} 
                       onClick={() => setCanvasScale(s)}
                       className={`px-2.5 py-1 rounded-full text-[10px] font-black transition-all ${canvasScale === s ? 'bg-emerald-500 text-white' : 'bg-slate-800 text-slate-300 hover:bg-slate-700'}`}
                    >
                       {Math.round(s * 100)}%
                    </button>
                 ))}
              </div>

              <div 
                className="bg-white shadow-2xl transition-all duration-300 transform origin-top overflow-hidden shrink-0 max-w-full"
                style={{ 
                  width: previewSize === 'Thermal58' ? '58mm' : previewSize === 'Thermal80' ? '80mm' : '210mm',
                  minHeight: previewSize === 'A4' ? '297mm' : 'auto',
                  fontSize: `${localTemplate.fontSize}px`,
                  lineHeight: localTemplate.lineSpacing,
                  fontFamily: previewSize === 'A4' ? 'inherit' : 'monospace',
                  color: 'black',
                  transform: `scale(${canvasScale})`,
                  marginBottom: canvasScale < 1 ? `-${(1 - canvasScale) * 300}px` : '0px'
                }}
              >
                <div 
                   ref={containerRef}
                   className={`h-full relative border-black ${localTemplate.compactMode ? 'p-3' : 'p-8'}`} 
                   style={{ 
                     borderWidth: `${localTemplate.borderWeight}px`,
                     borderColor: localTemplate.applyToPrinting ? localTemplate.brandColor : '#000'
                   }}
                   onPointerMove={handlePointerMove}
                >
                  {localTemplate.showUpiQr && localUpiId && localTemplate.upiQrPlacement === 'custom_drag' && (
                    <div 
                      ref={qrRef}
                      onPointerDown={handlePointerDown}
                      onPointerUp={handlePointerUp}
                      onPointerCancel={handlePointerUp}
                      style={{
                        position: 'absolute',
                        left: `${localTemplate.upiQrX || 20}px`,
                        top: `${localTemplate.upiQrY || 20}px`,
                        cursor: isDraggingQr ? 'grabbing' : 'grab',
                        touchAction: 'none'
                      }}
                      className="inline-flex flex-col items-center justify-center p-2 bg-white border-2 border-dashed border-indigo-400 rounded-lg hover:border-indigo-600 hover:shadow-lg transition-shadow z-20"
                    >
                      <span className="text-[7px] font-black text-indigo-600 uppercase mb-0.5">Drag to Reposition</span>
                      <QRCodeSVG 
                        value={`upi://pay?pa=${localUpiId}&pn=${encodeURIComponent(data.business?.name || '')}&am=${MOCK_SALE.totalAmount}&tr=${MOCK_SALE.invoiceNumber}&cu=INR`} 
                        size={localTemplate.upiQrSize || 80} 
                        level="M" 
                      />
                      {localTemplate.showUpiIdText && (
                        <span className="text-[0.55em] font-black mt-1 uppercase text-black">{localUpiId}</span>
                      )}
                    </div>
                  )}

                  <div className="text-center mb-6">
                    {localTemplate.showLogo && data.business?.logo && (
                      <img src={data.business.logo} alt="Logo" className="mx-auto mb-4 object-contain opacity-90 mix-blend-multiply" style={{ width: `${localTemplate.logoSize}px` }} />
                    )}
                    <h1 className="font-black uppercase tracking-tighter" style={{ fontSize: '1.8em', color: localTemplate.applyToPrinting ? localTemplate.brandColor : '#000' }}>{data.business?.name}</h1>
                    <p className="font-bold opacity-75 uppercase tracking-widest" style={{ fontSize: '0.7em' }}>{data.business?.tagline}</p>
                    <div className="mt-2 font-medium" style={{ fontSize: '0.65em' }}>
                        <p>{data.business?.address}</p>
                        <p>Ph: {data.business?.phone}</p>
                    </div>
                    <h2 className="mt-4 font-black uppercase tracking-[0.2em] py-1 text-white text-center" style={{ backgroundColor: localTemplate.applyToPrinting ? localTemplate.brandColor : '#000', fontSize: '0.8em' }}>Sale Invoice</h2>
                  </div>

                  <div className="flex justify-between items-start mb-6 font-black uppercase" style={{ fontSize: '0.7em' }}>
                      <div className="text-left">
                         <p className="opacity-40">Billed To</p>
                         <p className="text-lg tracking-tight leading-tight">{MOCK_SALE.customerName}</p>
                      </div>
                      <div className="text-right flex flex-col items-end">
                         <p className="opacity-40">Invoice Reference</p>
                         <p>#{MOCK_SALE.invoiceNumber}</p>
                         <p>{formatDate(MOCK_SALE.date)}</p>

                         {localTemplate.showUpiQr && localUpiId && localTemplate.upiQrPlacement === 'header_right' && (
                           <div className="mt-2 p-2 bg-slate-50 border border-slate-200 rounded-xl inline-flex flex-col items-center text-center">
                             <span className="text-[0.55em] font-black text-indigo-600 uppercase mb-0.5">UPI Pay</span>
                             <QRCodeSVG 
                               value={`upi://pay?pa=${localUpiId}&pn=${encodeURIComponent(data.business?.name || '')}&am=${MOCK_SALE.totalAmount}&tr=${MOCK_SALE.invoiceNumber}&cu=INR`} 
                               size={Math.min(localTemplate.upiQrSize || 65, 75)} 
                               level="M" 
                             />
                             {localTemplate.showUpiIdText && (
                               <span className="text-[0.45em] font-mono font-black mt-0.5 uppercase text-slate-800">{localUpiId}</span>
                             )}
                           </div>
                         )}
                      </div>
                  </div>

                  {localTemplate.applyToPrinting && localTemplate.customFields && localTemplate.customFields.length > 0 && (
                    <div className="mb-6 grid grid-cols-2 gap-2" style={{ fontSize: '0.7em' }}>
                      {localTemplate.customFields.map(field => (
                        <div key={field.id} className="flex flex-col">
                          <span className="opacity-40 font-black uppercase">{field.label}</span>
                          <span className="font-bold">{applyTemplate(field.value, MOCK_SALE)}</span>
                        </div>
                      ))}
                    </div>
                  )}

                  <table className="w-full mb-8 border-collapse">
                    <thead className="uppercase" style={{ borderTop: `2px solid ${localTemplate.applyToPrinting ? localTemplate.brandColor : '#000'}`, borderBottom: `2px solid ${localTemplate.applyToPrinting ? localTemplate.brandColor : '#000'}`, fontSize: '0.65em' }}>
                      <tr>
                        <th className="py-2 text-left">Description</th>
                        <th className="py-2 text-center">Qty</th>
                        {localTemplate.showRatePerUnit && <th className="py-2 text-right">Rate</th>}
                        <th className="py-2 text-right">Total</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100 font-bold" style={{ fontSize: '0.85em' }}>
                      {MOCK_SALE.items.map((it, i) => (
                        <tr key={i}>
                          <td className="py-3 uppercase leading-tight">
                             {it.productName}
                             {localTemplate.showSKU && <div className="text-[0.6em] opacity-40">SKU: PROD_{i}</div>}
                          </td>
                          <td className="py-3 text-center">{it.quantity}{it.unit}</td>
                          {localTemplate.showRatePerUnit && <td className="py-3 text-right">₹{it.rate}</td>}
                          <td className="py-3 text-right">₹{it.total.toLocaleString()}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>

                  <div className="flex justify-between items-start pt-4 gap-4" style={{ borderTop: `2px solid ${localTemplate.applyToPrinting ? localTemplate.brandColor : '#000'}` }}>
                     {localTemplate.showUpiQr && localUpiId && (!localTemplate.upiQrPlacement || localTemplate.upiQrPlacement === 'payment_section') ? (
                       <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl inline-flex flex-col items-center text-center max-w-[210px]">
                         <span className="text-[0.6em] font-black text-indigo-900 uppercase tracking-tight mb-1">Scan to Pay via UPI</span>
                         <div className="p-1.5 bg-white border border-slate-200 rounded-lg shadow-sm">
                           <QRCodeSVG 
                             value={`upi://pay?pa=${localUpiId}&pn=${encodeURIComponent(data.business?.name || '')}&am=${MOCK_SALE.totalAmount}&tr=${MOCK_SALE.invoiceNumber}&cu=INR`} 
                             size={localTemplate.upiQrSize || 80} 
                             level="M" 
                           />
                         </div>
                         {localTemplate.showUpiIdText && (
                           <span className="text-[0.55em] font-mono font-black mt-1 uppercase text-slate-900 bg-white px-1.5 py-0.5 rounded border border-slate-200">{localUpiId}</span>
                         )}
                         <span className="text-[0.45em] font-bold text-slate-500 uppercase mt-0.5">GPay • PhonePe • Paytm</span>
                       </div>
                     ) : (
                       <div></div>
                     )}

                     <div className="w-full max-w-[240px] space-y-2">
                        <div className="flex justify-between font-black uppercase" style={{ fontSize: '0.7em' }}>
                           <span className="opacity-50">Sub-Total Value</span>
                           <span>₹{MOCK_SALE.totalAmount.toLocaleString()}</span>
                        </div>
                        <div className="flex justify-between items-baseline pt-2">
                           <span className="font-black uppercase" style={{ fontSize: '0.7em' }}>Net Payable</span>
                           <span className="font-black" style={{ fontSize: '2em', letterSpacing: '-0.05em', color: localTemplate.applyToPrinting ? localTemplate.brandColor : '#000' }}>₹{MOCK_SALE.totalAmount.toLocaleString()}</span>
                        </div>
                     </div>
                  </div>

                  {localTemplate.showUpiQr && localUpiId && localTemplate.upiQrPlacement === 'footer_center' && (
                    <div className="my-6 text-center">
                      <div className="inline-flex flex-col items-center p-3 bg-slate-50 border border-slate-200 rounded-2xl shadow-sm">
                        <span className="text-[0.6em] font-black uppercase text-indigo-900 mb-1">Scan with any UPI App to Pay ₹{MOCK_SALE.totalAmount.toLocaleString()}</span>
                        <div className="p-1.5 bg-white border border-slate-200 rounded-lg shadow-sm">
                          <QRCodeSVG 
                            value={`upi://pay?pa=${localUpiId}&pn=${encodeURIComponent(data.business?.name || '')}&am=${MOCK_SALE.totalAmount}&tr=${MOCK_SALE.invoiceNumber}&cu=INR`} 
                            size={localTemplate.upiQrSize || 80} 
                            level="M" 
                          />
                        </div>
                        {localTemplate.showUpiIdText && (
                          <span className="text-[0.55em] font-mono font-black mt-1 uppercase text-slate-800">{localUpiId}</span>
                        )}
                      </div>
                    </div>
                  )}

                  {localTemplate.footerText && (
                     <p className="mt-8 text-center font-bold italic opacity-60" style={{ fontSize: '0.65em' }}>
                       {applyTemplate(localTemplate.footerText, MOCK_SALE)}
                     </p>
                  )}

                  {localTemplate.includeSignatures && (
                    <div className="mt-16 mb-4 flex justify-between px-2">
                      <div className="text-center">
                         <div className="w-20 mx-auto mb-1" style={{ borderTop: `1px solid ${localTemplate.applyToPrinting ? localTemplate.brandColor : '#000'}` }}></div>
                         <p className="font-black uppercase opacity-60" style={{ fontSize: '0.45em' }}>Receiver</p>
                      </div>
                      <div className="text-center">
                         <div className="w-20 mx-auto mb-1" style={{ borderTop: `1px solid ${localTemplate.applyToPrinting ? localTemplate.brandColor : '#000'}` }}></div>
                         <p className="font-black uppercase opacity-60" style={{ fontSize: '0.45em' }}>Authorized</p>
                      </div>
                    </div>
                  )}

                  <div className="mt-8 text-center border-t border-dotted border-gray-400 pt-4">
                    <p className="font-black uppercase tracking-widest opacity-30" style={{ fontSize: '0.5em' }}>{data.business?.name || 'AM'} Suite</p>
                    {localTemplate.termsText && (
                       <p className="mt-2 font-medium opacity-40 leading-none" style={{ fontSize: '0.45em' }}>{applyTemplate(localTemplate.termsText, MOCK_SALE)}</p>
                    )}
                  </div>
                </div>
              </div>
           </div>
        </div>
        </div>
      )}
      {settingsTab === 'security' && isAdmin && (
        <div className="space-y-8 animate-in fade-in duration-300">
          {/* Admin Master Credentials */}
          <div className="bg-white rounded-3xl shadow-sm border border-slate-200 overflow-hidden">
            <div className="bg-rose-600 px-8 py-6 text-white flex justify-between items-center">
              <div>
                <h3 className="text-xl font-black uppercase tracking-tight">Admin Master Credentials</h3>
                <p className="text-[10px] text-rose-100 font-bold uppercase tracking-widest mt-1">Critical Security Node</p>
              </div>
              <div className="w-10 h-10 bg-white/20 rounded-full flex items-center justify-center">
                <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 15v2m0 0v2m0-2h2m-2 0H8m13 0a9 9 0 11-18 0 9 9 0 0118 0z" /></svg>
              </div>
            </div>
            <div className="p-8">
              <form onSubmit={handleUpdateAdmin} className="grid grid-cols-1 md:grid-cols-3 gap-6">
                <div>
                  <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest mb-2">Admin User ID</label>
                  <input 
                    type="text" 
                    required 
                    value={adminEdit.username} 
                    onChange={e => setAdminEdit({ ...adminEdit, username: e.target.value })} 
                    className="w-full p-4 bg-slate-50 border border-slate-100 rounded-2xl font-bold focus:ring-2 focus:ring-rose-500 outline-none transition-all" 
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest mb-2">New Password (Optional)</label>
                  <div className="relative">
                    <input 
                      type={showAdminPass ? "text" : "password"} 
                      placeholder="Leave blank to keep current"
                      value={adminEdit.password} 
                      onChange={e => setAdminEdit({ ...adminEdit, password: e.target.value })} 
                      className="w-full p-4 bg-slate-50 border border-slate-100 rounded-2xl font-bold focus:ring-2 focus:ring-rose-500 outline-none transition-all pr-12" 
                    />
                    <button 
                      type="button"
                      onClick={() => setShowAdminPass(!showAdminPass)}
                      className="absolute right-4 top-1/2 -translate-y-1/2 text-slate-400 hover:text-rose-600 transition-colors"
                    >
                      {showAdminPass ? (
                        <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13.875 18.825A10.05 10.05 0 0112 19c-4.478 0-8.268-2.943-9.543-7a9.97 9.97 0 011.563-3.029m5.858.908a3 3 0 114.243 4.243M9.878 9.878l4.242 4.242M9.88 9.88l-3.29-3.29m7.532 7.532l3.29 3.29M3 3l18 18" /></svg>
                      ) : (
                        <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" /><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" /></svg>
                      )}
                    </button>
                  </div>
                </div>
                <div>
                  <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest mb-2">Recovery Code</label>
                  <input 
                    type="text" 
                    required 
                    value={adminEdit.recoveryCode} 
                    onChange={e => setAdminEdit({ ...adminEdit, recoveryCode: e.target.value })} 
                    className="w-full p-4 bg-rose-50 border-2 border-rose-100 rounded-2xl font-black text-rose-600 focus:ring-2 focus:ring-rose-500 outline-none transition-all text-center font-mono" 
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest mb-2">Registered Mobile (OTP)</label>
                  <input 
                    type="tel" 
                    value={adminEdit.phone} 
                    onChange={e => setAdminEdit({ ...adminEdit, phone: e.target.value })} 
                    className="w-full p-4 bg-slate-50 border border-slate-100 rounded-2xl font-bold focus:ring-2 focus:ring-rose-500 outline-none transition-all" 
                    placeholder="+91 9876543210"
                  />
                </div>
                <div className="md:col-span-3 pt-2">
                  <button type="submit" className="w-full py-4 bg-rose-600 text-white font-black rounded-2xl text-[10px] uppercase tracking-[0.2em] shadow-xl shadow-rose-100 hover:bg-rose-700 active:scale-95 transition-all">
                    Update Master Security Node
                  </button>
                </div>
              </form>
            </div>
          </div>

          {/* Staff Credentials */}
          <div className="bg-white rounded-3xl shadow-sm border border-slate-200 overflow-hidden">
            <div className="bg-slate-900 px-8 py-6 text-white flex justify-between items-center">
              <div>
                <h3 className="text-xl font-black uppercase tracking-tight">Staff Access Management</h3>
                <p className="text-[10px] text-slate-400 font-bold uppercase tracking-widest mt-1">Secondary User Nodes</p>
              </div>
              <div className="w-10 h-10 bg-white/10 rounded-full flex items-center justify-center">
                <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0zm6 3a2 2 0 11-4 0 2 2 0 014 0zM7 10a2 2 0 11-4 0 2 2 0 014 0z" /></svg>
              </div>
            </div>
            <div className="p-8 grid grid-cols-1 md:grid-cols-2 gap-10">
              <form onSubmit={handleAddStaff} className="space-y-6">
                <h4 className="text-[10px] font-black text-slate-400 uppercase tracking-widest border-b pb-2">Authorize New Staff</h4>
                <div className="space-y-4">
                  <div>
                    <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest mb-2">Username</label>
                    <input type="text" required value={newStaff.username} onChange={e => setNewStaff({...newStaff, username: e.target.value})} className="w-full p-4 bg-slate-50 border border-slate-100 rounded-2xl font-bold focus:ring-2 focus:ring-indigo-500 outline-none transition-all" />
                  </div>
                  <div>
                    <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest mb-2">Access Key (Password)</label>
                    <div className="relative">
                      <input 
                        type={showNewStaffPass ? "text" : "password"} 
                        required 
                        value={newStaff.password} 
                        onChange={e => setNewStaff({...newStaff, password: e.target.value})} 
                        className="w-full p-4 bg-slate-50 border border-slate-100 rounded-2xl font-bold focus:ring-2 focus:ring-indigo-500 outline-none transition-all pr-12" 
                      />
                      <button 
                        type="button"
                        onClick={() => setShowNewStaffPass(!showNewStaffPass)}
                        className="absolute right-4 top-1/2 -translate-y-1/2 text-slate-400 hover:text-indigo-600 transition-colors"
                      >
                        {showNewStaffPass ? (
                          <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13.875 18.825A10.05 10.05 0 0112 19c-4.478 0-8.268-2.943-9.543-7a9.97 9.97 0 011.563-3.029m5.858.908a3 3 0 114.243 4.243M9.878 9.878l4.242 4.242M9.88 9.88l-3.29-3.29m7.532 7.532l3.29 3.29M3 3l18 18" /></svg>
                        ) : (
                          <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" /><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" /></svg>
                        )}
                      </button>
                    </div>
                  </div>
                  <div>
                    <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest mb-2">Registered Mobile (OTP)</label>
                    <input type="tel" value={newStaff.phone} onChange={e => setNewStaff({...newStaff, phone: e.target.value})} className="w-full p-4 bg-slate-50 border border-slate-100 rounded-2xl font-bold focus:ring-2 focus:ring-indigo-500 outline-none transition-all" placeholder="+91 9876543210" />
                  </div>
                </div>
                <button type="submit" className="w-full py-4 bg-indigo-600 text-white font-black rounded-2xl text-[10px] uppercase tracking-widest shadow-lg hover:bg-indigo-700 active:scale-95 transition-all">Authorize Staff Node</button>
              </form>
              <div className="space-y-6">
                <h4 className="text-[10px] font-black text-slate-400 uppercase tracking-widest border-b pb-2">Active Staff Nodes</h4>
                <div className="space-y-3">
                  {data.users.filter(u => u.role !== 'admin').map(u => (
                    <div key={u.id} className="flex justify-between items-center p-4 bg-slate-50 rounded-2xl border border-slate-100 group hover:bg-white hover:border-indigo-200 transition-all">
                      <div className="flex items-center space-x-3">
                        <div className="w-8 h-8 bg-indigo-100 text-indigo-600 rounded-lg flex items-center justify-center font-black text-xs uppercase">
                          {u.username.charAt(0)}
                        </div>
                        <div>
                          <p className="text-xs font-black uppercase text-slate-700">{u.username}</p>
                          <div className="flex items-center space-x-2">
                            <p className="text-[8px] font-bold text-slate-400 uppercase tracking-widest">Created {new Date(u.createdAt).toLocaleDateString()}</p>
                            <span className="text-slate-300">•</span>
                            <div className="flex items-center space-x-1">
                              <p className="text-[8px] font-bold text-slate-400 uppercase tracking-widest">Pass:</p>
                              <p className="text-[9px] font-black text-indigo-600 font-mono">
                                {visiblePasswords[u.id] ? u.passwordHash : '••••••••'}
                              </p>
                              <button 
                                onClick={() => setVisiblePasswords(prev => ({ ...prev, [u.id]: !prev[u.id] }))}
                                className="text-slate-400 hover:text-indigo-600 transition-colors p-1"
                                title={visiblePasswords[u.id] ? "Hide Password" : "Show Password"}
                              >
                                {visiblePasswords[u.id] ? (
                                  <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13.875 18.825A10.05 10.05 0 0112 19c-4.478 0-8.268-2.943-9.543-7a9.97 9.97 0 011.563-3.029m5.858.908a3 3 0 114.243 4.243M9.878 9.878l4.242 4.242M9.88 9.88l-3.29-3.29m7.532 7.532l3.29 3.29M3 3l18 18" /></svg>
                                ) : (
                                  <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" /><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" /></svg>
                                )}
                              </button>
                            </div>
                          </div>
                        </div>
                      </div>
                      <button 
                        onClick={() => {
                          if (confirm(`Revoke access for ${u.username}?`)) {
                            updateData(prev => ({ ...prev, users: prev.users.filter(user => user.id !== u.id) }));
                          }
                        }}
                        className="p-2 text-slate-300 hover:text-rose-600 transition-colors"
                      >
                        <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" /></svg>
                      </button>
                    </div>
                  ))}
                  {data.users.filter(u => u.role !== 'admin').length === 0 && (
                    <div className="py-10 text-center border-2 border-dashed border-slate-100 rounded-[32px]">
                      <p className="text-[10px] font-black text-slate-300 uppercase tracking-widest">No Staff Nodes Authorized</p>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Mobile Biometrics & App Lock Configuration */}
          <div className="bg-white rounded-3xl shadow-sm border border-slate-200 overflow-hidden">
            <div className="bg-indigo-900 px-8 py-6 text-white flex justify-between items-center">
              <div>
                <h3 className="text-xl font-black uppercase tracking-tight">Mobile Biometrics & App Lock</h3>
                <p className="text-[10px] text-indigo-200 font-bold uppercase tracking-widest mt-1">Fingerprint & Face Recognition Authentication</p>
              </div>
              <div className="w-10 h-10 bg-white/10 rounded-full flex items-center justify-center">
                <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 11c0 3.517-1.009 6.799-2.753 9.571m-3.44-2.04l.054-.09A10.003 10.003 0 0012 20a10.003 10.003 0 006.239-2.239l.042.048m-4.588-4.41l-.456-.446a3 3 0 010-4.242 3 3 0 014.243 0l.456.446m-9.172 0l.456.446a3 3 0 010 4.242 3 3 0 01-4.243 0l-.456-.446m12.728 0l-.456-.446a3 3 0 010-4.242 3 3 0 014.243 0l.456.446" />
                </svg>
              </div>
            </div>
            <div className="p-8 space-y-6">
              {/* Hardware Status Indicators */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="p-4 bg-slate-50 border border-slate-100 rounded-2xl">
                  <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Hardware Sensor</p>
                  <p className="text-sm font-black text-slate-800 mt-1 flex items-center gap-1.5">
                    <span>{mobileBioStatus?.biometryName || 'Capacitor Biometrics'}</span>
                  </p>
                </div>
                <div className="p-4 bg-slate-50 border border-slate-100 rounded-2xl">
                  <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Hardware Available</p>
                  <p className={`text-sm font-black mt-1 flex items-center gap-1.5 ${mobileBioStatus?.isAvailable ? 'text-emerald-600' : 'text-slate-500'}`}>
                    <span>{mobileBioStatus?.isAvailable ? '✓ Ready / Active' : 'Native Mobile Only'}</span>
                  </p>
                </div>
                <div className="p-4 bg-slate-50 border border-slate-100 rounded-2xl">
                  <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Enrolled Account</p>
                  <p className="text-sm font-black text-indigo-600 mt-1">
                    {enrolledBioProfile ? enrolledBioProfile.username : 'None (Unbound)'}
                  </p>
                </div>
              </div>

              {/* Status Message / Test Banner */}
              {bioTestMsg && (
                <div className={`p-4 rounded-2xl text-xs font-bold flex items-center justify-between animate-in fade-in ${bioTestMsg.type === 'success' ? 'bg-emerald-50 text-emerald-800 border border-emerald-200' : 'bg-rose-50 text-rose-800 border border-rose-200'}`}>
                  <span>{bioTestMsg.text}</span>
                  <button onClick={() => setBioTestMsg(null)} className="text-slate-400 hover:text-slate-600">✕</button>
                </div>
              )}

              {/* Controls */}
              <div className="bg-slate-50 p-6 rounded-2xl border border-slate-100 space-y-4">
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                  <div>
                    <h4 className="text-sm font-black uppercase text-slate-800">Biometric Unlock Configuration</h4>
                    <p className="text-xs text-slate-500 font-medium">
                      {enrolledBioProfile 
                        ? `Currently linked to account "${enrolledBioProfile.username}" (${enrolledBioProfile.role})` 
                        : 'No account is currently linked for biometric unlock on this device.'}
                    </p>
                  </div>
                  
                  {enrolledBioProfile && (
                    <div className="flex items-center gap-3">
                      <label className="flex items-center space-x-2 cursor-pointer select-none">
                        <input 
                          type="checkbox"
                          checked={enrolledBioProfile.autoPrompt}
                          onChange={e => {
                            setBiometricAutoPrompt(e.target.checked);
                            setEnrolledBioProfile(getEnrolledBiometricProfile());
                          }}
                          className="w-4 h-4 accent-indigo-600 cursor-pointer"
                        />
                        <span className="text-xs font-bold text-slate-700">Auto-prompt on app launch</span>
                      </label>
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap gap-3 pt-2">
                  <button
                    type="button"
                    onClick={handleTestBiometrics}
                    disabled={isTestingBio}
                    className="px-6 py-3 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-black uppercase tracking-wider transition-all active:scale-95 flex items-center gap-2"
                  >
                    <svg className="w-4 h-4 text-emerald-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 11c0 3.517-1.009 6.799-2.753 9.571m-3.44-2.04l.054-.09A10.003 10.003 0 0012 20a10.003 10.003 0 006.239-2.239l.042.048m-4.588-4.41l-.456-.446a3 3 0 010-4.242 3 3 0 014.243 0l.456.446m-9.172 0l.456.446a3 3 0 010 4.242 3 3 0 01-4.243 0l-.456-.446m12.728 0l-.456-.446a3 3 0 010-4.242 3 3 0 014.243 0l.456.446" />
                    </svg>
                    <span>{isTestingBio ? 'Testing Sensor...' : 'Test Biometric Prompt'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleEnrollCurrentUser}
                    className="px-6 py-3 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-black uppercase tracking-wider transition-all active:scale-95 flex items-center gap-2"
                  >
                    <span>👆</span>
                    <span>Link Current User ({data.currentUser?.username || 'Admin'})</span>
                  </button>

                  {enrolledBioProfile && (
                    <button
                      type="button"
                      onClick={handleUnlinkBiometrics}
                      className="px-6 py-3 bg-rose-50 hover:bg-rose-100 text-rose-600 border border-rose-200 rounded-xl text-xs font-black uppercase tracking-wider transition-all active:scale-95"
                    >
                      Unlink Device Biometrics
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {settingsTab === 'sync' && (
        <div className="space-y-8 animate-in fade-in duration-300">
          {/* Central PostgreSQL Database Health & Live LAN WebSocket Sync */}
          <PostgresSyncSettings appData={data} onUpdateAppData={updateData} />

          {/* Cloud Backup Manager */}
          <CloudBackupManager data={data} updateData={updateData} />
        </div>
      )}
      {settingsTab === 'sync' && isAdmin && (
        <div className="space-y-8 animate-in fade-in duration-300">
          {/* Local Network Peer-to-Peer Scanning & Data Sync */}
          <P2PNetworkSync appData={data} onUpdateAppData={(newData) => updateData(() => newData)} />

          <div className="bg-white rounded-3xl shadow-sm border border-slate-200 overflow-hidden">
             <div className="bg-slate-950 px-8 py-6 text-white flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-xl font-black uppercase tracking-tight">Local Backup & File Archive</h3>
                  <p className="text-xs text-slate-400 mt-1">
                    {data.lastBackupDate
                      ? `Last local backup: ${new Date(data.lastBackupDate).toLocaleString()}`
                      : 'No local backup saved yet on this device.'}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  <label className="flex items-center gap-2 text-[11px] font-bold text-slate-200 bg-slate-800 px-3 py-2 rounded-xl cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(data.syncImmediatelyLocal)}
                      onChange={(e) => updateData(prev => ({ ...prev, syncImmediatelyLocal: e.target.checked }))}
                    />
                    <span>Auto-Backup on Changes</span>
                  </label>
                  <button
                    type="button"
                    onClick={() => onManualSync()}
                    className="px-4 py-2 bg-emerald-500 hover:bg-emerald-400 text-slate-950 rounded-xl text-[10px] font-black uppercase tracking-wider transition-all active:scale-95"
                  >
                    Backup Now
                  </button>
                </div>
             </div>
             <div className="p-8 space-y-8">
              {/* Local Folder Management */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
                 {/* Primary Local Folder */}
                 <div className="p-8 bg-slate-50 rounded-[32px] border border-slate-200 flex flex-col items-center text-center">
                    <div className={`w-16 h-16 rounded-2xl flex items-center justify-center mb-6 shadow-inner ${data.isLocalFolderConnected ? 'bg-emerald-100 text-emerald-600' : 'bg-slate-200 text-slate-400'}`}>
                       <svg className="w-8 h-8" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 7v10a2 2 0 002 2h14a2 2 0 002-2V9a2 2 0 00-2-2h-6l-2-2H5a2 2 0 00-2 2z" />
                       </svg>
                    </div>
                    <h4 className="font-black uppercase text-xs mb-2 tracking-widest">Primary Local Archive</h4>
                    <p className="text-[10px] text-slate-500 uppercase font-bold mb-6">
                       {data.isLocalFolderConnected
                         ? `Connected: ${data.localFolderName}`
                         : data.localFolderName
                         ? `Reconnect needed: ${data.localFolderName}`
                         : 'Synchronize with a local directory'}
                    </p>
                    <div className="flex w-full gap-2">
                       <button 
                          onClick={() => handleBrowseFolder(1)} 
                          className={`flex-1 py-3 rounded-xl text-[10px] font-black uppercase transition-all shadow-md active:scale-95 ${data.isLocalFolderConnected ? 'bg-white text-slate-600 border border-slate-200' : 'bg-indigo-600 text-white'}`}
                       >
                          {data.isLocalFolderConnected ? 'Change Folder' : 'Browse Folder'}
                       </button>
                       {data.isLocalFolderConnected && (
                          <button onClick={() => disconnectFolder(1)} className="px-4 py-3 bg-rose-50 text-rose-600 rounded-xl border border-rose-100">
                             <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" /></svg>
                          </button>
                       )}
                    </div>
                 </div>

                 {/* Secondary Local Folder */}
                 <div className="p-8 bg-slate-50 rounded-[32px] border border-slate-200 flex flex-col items-center text-center">
                    <div className={`w-16 h-16 rounded-2xl flex items-center justify-center mb-6 shadow-inner ${data.isLocalFolder2Connected ? 'bg-indigo-100 text-indigo-600' : 'bg-slate-200 text-slate-400'}`}>
                       <svg className="w-8 h-8" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 11H5m14 0a2 2 0 012 2v6a2 2 0 01-2 2H5a2 2 0 01-2-2v-6a2 2 0 012-2m14 0V9a2 2 0 00-2-2M5 11V9a2 2 0 012-2m0 0V5a2 2 0 012-2h6a2 2 0 012 2v2M7 7h10" />
                       </svg>
                    </div>
                    <h4 className="font-black uppercase text-xs mb-2 tracking-widest">Secondary Redundant Archive</h4>
                    <p className="text-[10px] text-slate-500 uppercase font-bold mb-6">
                       {data.isLocalFolder2Connected
                         ? `Connected: ${data.localFolder2Name}`
                         : data.localFolder2Name
                         ? `Reconnect needed: ${data.localFolder2Name}`
                         : 'Parallel backup for safety'}
                    </p>
                    <div className="flex w-full gap-2">
                       <button 
                          onClick={() => handleBrowseFolder(2)} 
                          className={`flex-1 py-3 rounded-xl text-[10px] font-black uppercase transition-all shadow-md active:scale-95 ${data.isLocalFolder2Connected ? 'bg-white text-slate-600 border border-slate-200' : 'bg-indigo-600 text-white'}`}
                       >
                          {data.isLocalFolder2Connected ? 'Change Folder' : 'Browse Folder'}
                       </button>
                       {data.isLocalFolder2Connected && (
                          <button onClick={() => disconnectFolder(2)} className="px-4 py-3 bg-rose-50 text-rose-600 rounded-xl border border-rose-100">
                             <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" /></svg>
                          </button>
                       )}
                    </div>
                 </div>
              </div>

              {/* Portable File Section - New */}
              <div className="pt-8 border-t border-slate-100">
                 <h4 className="font-black uppercase text-[10px] text-slate-400 mb-6 text-center tracking-[0.4em]">Portable File Archives</h4>
                 <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    <div className="p-6 bg-slate-50 rounded-3xl border border-slate-200 flex flex-col items-center text-center">
                       <h4 className="font-black uppercase text-xs mb-2">Export Data File</h4>
                       <p className="text-[10px] text-slate-500 mb-6 font-bold uppercase">Download a local .MARS backup file</p>
                       <button 
                          onClick={handleManualExport}
                          className="w-full py-4 bg-slate-900 text-white font-black rounded-2xl text-[10px] uppercase transition-all shadow-xl hover:bg-black active:scale-95 flex items-center justify-center space-x-2"
                       >
                          <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" /></svg>
                          <span>Generate Backup File</span>
                       </button>
                    </div>
                    <div className="p-6 bg-slate-50 rounded-3xl border border-slate-200 flex flex-col items-center text-center">
                       <h4 className="font-black uppercase text-xs mb-2">Import Data File</h4>
                       <p className="text-[10px] text-slate-500 mb-6 font-bold uppercase">Restore state from a .MARS or .JSON backup</p>
                       <input 
                          type="file" 
                          ref={importFileRef} 
                          onChange={handleManualImport} 
                          accept=".json,.mars" 
                          className="hidden" 
                       />
                       <button 
                          onClick={() => importFileRef.current?.click()}
                          className="w-full py-4 border-2 border-slate-900 text-slate-900 font-black rounded-2xl text-[10px] uppercase transition-all hover:bg-slate-900 hover:text-white active:scale-95 flex items-center justify-center space-x-2"
                       >
                          <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12" /></svg>
                          <span>Restore from File</span>
                       </button>
                    </div>
                 </div>
              </div>

              {/* Cloud Resonance */}
              <div className="pt-8 border-t border-slate-100">
                 <h4 className="font-black uppercase text-[10px] text-slate-400 mb-6 text-center tracking-[0.4em]">Cloud Resonance Nodes</h4>
                 <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    <div className="p-6 bg-slate-50 rounded-2xl border border-slate-200 text-center space-y-3">
                       <h4 className="font-black uppercase text-xs mb-3">Google Drive Node</h4>
                       <button onClick={syncDriveNow} className="w-full py-3 bg-indigo-600 text-white font-black rounded-xl text-[10px] uppercase transition-all active:scale-95 shadow-lg">Manual Cloud Push</button>
                       <button onClick={async () => { await initGoogleAuth(async () => { await checkDriveBackup(); }, false); }} className="w-full py-2 bg-slate-200 text-slate-800 font-black rounded-xl text-[10px] uppercase transition-all active:scale-95">Reconnect Drive</button>
                    </div>
                    <div className="p-6 bg-slate-50 rounded-2xl border border-slate-200 text-center">
                       <h4 className="font-black uppercase text-xs mb-3">Health Check</h4>
                       <button onClick={() => onManualSync()} className="w-full py-3 border-2 border-indigo-600 text-indigo-600 font-black rounded-xl text-[10px] uppercase transition-all active:scale-95">Test Global Resonance</button>
                    </div>
                 </div>
              </div>
           </div>
        </div>
        </div>
      )}

      {settingsTab === 'access' && (
        <AccessControl data={data} updateData={updateData} />
      )}

      {settingsTab === 'printer' && (
        <div className="space-y-6 animate-in fade-in duration-300">
          <div className="bg-white rounded-3xl shadow-sm border border-slate-200 overflow-hidden">
            <div className="bg-slate-900 px-8 py-6 text-white">
              <h3 className="text-xl font-black uppercase tracking-tight">Central Printing & Automatic Templates</h3>
              <p className="text-xs text-slate-300 mt-2">Printers and templates are loaded from and saved permanently to PostgreSQL.</p>
            </div>
            <div className="p-4 md:p-8 space-y-8">
              <PrintQueueSettings />
              <div className="border-t border-slate-200 pt-8">
                <PrintTemplateSettings />
              </div>
            </div>
          </div>

          <div className="bg-white rounded-3xl shadow-sm border border-slate-200 overflow-hidden">
            <div className="px-8 py-5 border-b border-slate-100">
              <h3 className="font-black uppercase text-sm">Local / Direct Printer Spooler</h3>
              <p className="text-xs text-slate-400 mt-1">Use this for device-local Bluetooth, USB, Wi-Fi or system printer configuration.</p>
            </div>
            <PrinterSpooler templateSettings={localTemplate} business={data.business} />
          </div>
        </div>
      )}

      {settingsTab === 'biometric' && (
        <BiometricAttendance />
      )}

      {settingsTab === 'secrets' && isSuperAdmin && (
        <SecretsSettings />
      )}

      {pendingRestore && (
        <div className="fixed inset-0 z-[240] bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 shadow-2xl border border-slate-200 space-y-4">
            <h3 className="text-lg font-black text-slate-900">Restore Local Backup?</h3>
            <p className="text-xs text-slate-600 leading-relaxed">
              This will replace current local business records with the contents of{' '}
              <span className="font-mono font-bold text-slate-900">{pendingRestore.fileName}</span>. Current Super Admin accounts will be preserved.
            </p>
            <div className="bg-slate-50 border border-slate-200 rounded-2xl p-3 text-[11px] text-slate-600 space-y-1">
              <div>Products: <span className="font-bold text-slate-900">{Array.isArray(pendingRestore.payload.products) ? pendingRestore.payload.products.length : 'unchanged'}</span></div>
              <div>Customers: <span className="font-bold text-slate-900">{Array.isArray(pendingRestore.payload.customers) ? pendingRestore.payload.customers.length : 'unchanged'}</span></div>
              <div>Sales / Invoices: <span className="font-bold text-slate-900">{Array.isArray(pendingRestore.payload.sales) ? pendingRestore.payload.sales.length : 'unchanged'}</span></div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setPendingRestore(null)}
                className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={applyPendingRestore}
                className="px-5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-black uppercase tracking-wider"
              >
                Restore Backup
              </button>
            </div>
          </div>
        </div>
      )}

      {pendingDisconnectSlot && (
        <div className="fixed inset-0 z-[240] bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-sm w-full p-6 shadow-2xl border border-slate-200 space-y-4">
            <h3 className="text-base font-black text-slate-900">Disconnect Backup Folder?</h3>
            <p className="text-xs text-slate-600">
              Stop automatic backups to the {pendingDisconnectSlot === 1 ? 'Primary' : 'Secondary'} local folder? Existing backup files in that folder will not be deleted.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setPendingDisconnectSlot(null)}
                className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={confirmDisconnectFolder}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-black uppercase"
              >
                Disconnect
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
    </>
  );
};

export default Settings;