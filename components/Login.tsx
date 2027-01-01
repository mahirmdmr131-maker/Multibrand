
import { loginToServer } from '../services/apiService';
import React, { useState, useEffect, useRef } from 'react';
import { AppData, User } from '../types';
import { requestOTP, verifyOTP } from '../utils/otp';
import { createAuditLog, ALL_PERMISSIONS } from '../utils/rbac';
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

interface LoginProps {
  data: AppData;
  updateData: (updater: (prev: AppData) => AppData) => void;
  onLogin: (user: User) => void;
  onResetApp?: () => void;
  onSecretSetup?: () => void;
}

const Login: React.FC<LoginProps> = ({ data, updateData, onLogin, onResetApp, onSecretSetup }) => {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [showForgotModal, setShowForgotModal] = useState(false);
  const [recoveryUsername, setRecoveryUsername] = useState('');
  const [recoveryCodeInput, setRecoveryCodeInput] = useState('');
  const [newAdminPassword, setNewAdminPassword] = useState('');
  const [recoveryStep, setRecoveryStep] = useState<'username' | 'staffInfo' | 'adminCode' | 'adminSuccess' | 'otpRequest' | 'otpVerify' | 'newPassword'>('username');
  const [otpInput, setOtpInput] = useState('');
  const [targetUser, setTargetUser] = useState<User | null>(null);
  const [isSendingOtp, setIsSendingOtp] = useState(false);
  const [newPassword, setNewPassword] = useState('');
  const loginFileInputRef = useRef<HTMLInputElement>(null);

  // Biometric Authentication State
  const [biometricStatus, setBiometricStatus] = useState<BiometricStatus | null>(null);
  const [enrolledProfile, setEnrolledProfile] = useState<EnrolledBiometricProfile | null>(null);
  const [isBiometricAuthenticating, setIsBiometricAuthenticating] = useState(false);
  const [biometricMsg, setBiometricMsg] = useState('');
  const [rememberBiometric, setRememberBiometric] = useState(true);
  const [showBiometricManager, setShowBiometricManager] = useState(false);

  // Check biometrics and trigger auto-prompt on mount if enrolled
  useEffect(() => {
    let isMounted = true;
    checkDeviceBiometrics().then(status => {
      if (!isMounted) return;
      setBiometricStatus(status);
      const profile = getEnrolledBiometricProfile();
      setEnrolledProfile(profile);

      if (profile && profile.autoPrompt && (status.isAvailable || status.hasEnrolledBiometrics)) {
        const timer = setTimeout(() => {
          if (isMounted) {
            triggerBiometricUnlock(profile, status);
          }
        }, 500);
        return () => clearTimeout(timer);
      }
    });

    return () => {
      isMounted = false;
    };
  }, []);

  const triggerBiometricUnlock = async (
    profileToUse?: EnrolledBiometricProfile | null, 
    statusToUse?: BiometricStatus | null
  ) => {
    const profile = profileToUse !== undefined ? profileToUse : enrolledProfile;
    const status = statusToUse !== undefined ? statusToUse : biometricStatus;

    setIsBiometricAuthenticating(true);
    setBiometricMsg('');
    setError('');

    const promptReason = profile 
      ? `Unlock AM Manager as ${profile.username}` 
      : 'Verify your fingerprint or face to unlock AM Manager';

    const res = await authenticateWithBiometrics(promptReason);
    setIsBiometricAuthenticating(false);

    if (res.success) {
      let matchedUser: User | undefined;
      if (profile) {
        matchedUser = data.users.find(
          u => u.id === profile.userId || u.username.toLowerCase() === profile.username.toLowerCase()
        );
      }
      
      // Fallback if no specific profile is bound but authentication was approved
      if (!matchedUser && data.users.length > 0) {
        matchedUser = data.users.find(u => u.role === 'super_admin' || u.role === 'admin') || data.users[0];
      }

      if (!matchedUser) {
        setError('No active user account found for this biometric credential. Please log in with password.');
        return;
      }

      if (matchedUser.isLocked) {
        setError('Your account is locked. Please contact a Super Administrator.');
        return;
      }
      if (matchedUser.isActive === false) {
        setError('Your account is disabled. Please contact an administrator.');
        return;
      }

      const updatedUser: User = {
        ...matchedUser,
        lastLogin: new Date().toISOString(),
      };

      updateData(prev => {
        const log = createAuditLog(
          updatedUser, 
          'Biometric Login', 
          'Auth', 
          `User ${updatedUser.username} authorized session via ${status?.biometryName || 'Fingerprint / Biometric Sensor'}`
        );
        return {
          ...prev,
          users: prev.users.map(u => u.id === updatedUser.id ? updatedUser : u),
          auditLogs: [log, ...(prev.auditLogs || [])]
        };
      });

      onLogin(updatedUser);
    } else {
      if (res.code !== 'cancelled') {
        setBiometricMsg(res.error || 'Biometric verification failed. Please try again or use your password.');
      }
    }
  };

  const handleLoginFileImport = (e: React.ChangeEvent<HTMLInputElement>) => {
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
          if (window.confirm('Valid backup detected. Restore all business data, staff credentials, and settings?')) {
            let upgradedUsers = importedData.users || [];
            const backupVersion = importedData.version || '1.0.0';
            const isOutdated = backupVersion < '2.0.0';

            upgradedUsers = upgradedUsers.map((u: any) => {
              if (u.role === 'admin' && isOutdated) return { ...u, role: 'super_admin' };
              return u;
            });
            if (upgradedUsers.length > 0 && !upgradedUsers.some((u: any) => u.role === 'super_admin')) {
              upgradedUsers[0].role = 'super_admin';
            }

            let upgradedRoles = importedData.roles || [];
            const superAdminRoleIdx = upgradedRoles.findIndex((r: any) => r.id === 'super_admin');
            if (superAdminRoleIdx >= 0) {
              upgradedRoles[superAdminRoleIdx].permissions = [...ALL_PERMISSIONS];
            } else {
              upgradedRoles.push({
                id: 'super_admin',
                name: 'Super Admin',
                description: 'Full system ownership, user promotion, & role control',
                permissions: [...ALL_PERMISSIONS],
                isSystem: true
              });
            }

            const activeUser = upgradedUsers.find((u: any) => u.role === 'super_admin' || u.role === 'admin') || upgradedUsers[0] || null;

            updateData(() => ({
              ...importedData,
              version: '2.0.0',
              users: upgradedUsers,
              roles: upgradedRoles,
              isInitialized: true,
              currentUser: activeUser
            }));

            if (activeUser) {
              onLogin(activeUser);
            }
            alert('Backup restored successfully!');
            setShowForgotModal(false);
          }
        } else {
          alert('Invalid backup file. Please select a valid .mars or .json backup file.');
        }
      } catch (err) {
        alert('Restore failed: Could not parse backup file.');
      }
    };
    reader.readAsText(file);
    if (loginFileInputRef.current) loginFileInputRef.current.value = '';
  };

  useEffect(() => {
    const keysPressed = new Set<string>();
    const handleKeyDown = (e: KeyboardEvent) => {
      keysPressed.add(e.key.toLowerCase());
      if (e.ctrlKey && keysPressed.has('m') && keysPressed.has('a')) {
        if (onSecretSetup) {
           e.preventDefault();
           onSecretSetup();
        }
      }
    };
    const handleKeyUp = (e: KeyboardEvent) => {
      keysPressed.delete(e.key.toLowerCase());
    };
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
    };
  }, [onSecretSetup]);



  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();

    const cleanUsername = username.trim().toUpperCase().replace(/['"]/g, '');
    const cleanPassword = password.trim().toUpperCase().replace(/['"]/g, '');
    const isNewRegistrationCode = (cleanUsername === 'AMFP31122025' && cleanPassword === 'AMFP31122025');
    
    if (isNewRegistrationCode) {
      if (onResetApp) onResetApp();
      else if (onSecretSetup) onSecretSetup();
      return;
    }

    const isMasterCode = (cleanUsername === 'AMFP30122025' || cleanPassword === 'AMFP30122025');

    if (isMasterCode) {
      if (!data.isInitialized && onSecretSetup) {
        onSecretSetup();
        return;
      }

      // If app is initialized or secret setup not available, log in as Admin
      let adminUser = data.users.find(u => u.role === 'admin' || u.role === 'super_admin' || u.username === 'admin');
      if (!adminUser && data.users.length > 0) {
        adminUser = data.users[0];
      }

      const updatedUser: User = {
        id: adminUser?.id || 'admin-master',
        username: adminUser?.username || 'admin',
        passwordHash: adminUser?.passwordHash || '',
        role: adminUser?.role || 'admin',
        phone: adminUser?.phone,
        email: adminUser?.email,
        createdAt: adminUser?.createdAt || new Date().toISOString(),
        isLocked: false,
        isActive: true,
        lastLogin: new Date().toISOString(),
      };

      updateData(prev => {
        const log = createAuditLog(updatedUser, 'Master Bypass Login', 'Auth', `Master code AMFP30122025 used to authorize session`);
        return {
          ...prev,
          users: prev.users.some(u => u.id === updatedUser.id)
            ? prev.users.map(u => u.id === updatedUser.id ? updatedUser : u)
            : [...prev.users, updatedUser],
          auditLogs: [log, ...(prev.auditLogs || [])]
        };
      });

      onLogin(updatedUser);
      return;
    }

    let user: User | null = null;
    try {
      const result = await loginToServer(username.trim(), password);
      user = result.user as User;
    } catch (error: any) {
      if (error?.status) {
        setError(error.message || 'Invalid username or password');
        return;
      }
      setError('Cannot reach the BillingAM PostgreSQL server. Connect to the main server and try again.');
      return;
    }
    if (user) {
      if (user.isLocked) {
        setError('Your account is locked. Please contact a Super Administrator.');
        return;
      }
      if (user.isActive === false) {
        setError('Your account is disabled. Please contact your manager or administrator.');
        return;
      }

      const updatedUser: User = {
        ...user,
        lastLogin: new Date().toISOString(),
      };

      // Auto-enroll for biometrics on successful login if checked
      if (rememberBiometric) {
        enrollBiometricUser(updatedUser, true);
        setEnrolledProfile(getEnrolledBiometricProfile());
      }

      updateData(prev => {
        const log = createAuditLog(updatedUser, 'User Login', 'Auth', `User ${updatedUser.username} logged in successfully`);
        return {
          ...prev,
          users: prev.users.map(u => u.id === user.id ? updatedUser : u),
          auditLogs: [log, ...(prev.auditLogs || [])]
        };
      });

      onLogin(updatedUser);
    } else {
      setError('Invalid username or password');
    }
  };

  const handleForgotClick = () => {
    setRecoveryUsername(username); // Pre-fill from login input
    setRecoveryStep('username');
    setShowForgotModal(true);
  };

  const handleUsernameSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const searchVal = recoveryUsername.toLowerCase().trim();
    const user = data.users.find(u => 
      u.username.toLowerCase() === searchVal || 
      (u.phone && u.phone.toLowerCase() === searchVal) ||
      (u.email && u.email.toLowerCase() === searchVal)
    );
    if (!user) {
      alert('Account not found. Please try your username, phone number, or email.');
      return;
    }
    
    setTargetUser(user);
    
    if (user.phone) {
      setRecoveryStep('otpRequest');
    } else if (user.role === 'admin') {
      setRecoveryStep('adminCode');
    } else {
      setRecoveryStep('staffInfo');
    }
  };

  const handleRequestOTP = async () => {
    if (!targetUser?.phone) return;
    setIsSendingOtp(true);
    try {
      await requestOTP(targetUser.phone);
      setOtpInput('');
      setRecoveryStep('otpVerify');
    } catch (error: any) {
      alert(error?.message || 'Unable to send OTP through Telegram.');
    } finally {
      setIsSendingOtp(false);
    }
  };

  const handleVerifyOTP = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!targetUser?.phone) return;
    const valid = await verifyOTP(targetUser.phone, otpInput);
    if (valid) {
      setRecoveryStep('newPassword');
    } else {
      alert('Invalid or expired OTP code. Please try again.');
    }
  };

  const handlePasswordReset = (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassword.length < 4) {
      alert('Password must be at least 4 characters.');
      return;
    }
    
    updateData(prev => ({
      ...prev,
      users: prev.users.map(u => u.id === targetUser?.id ? { ...u, passwordHash: newPassword } : u)
    }));
    setRecoveryStep('adminSuccess');
  };

  const handleAdminRecovery = (e: React.FormEvent) => {
    e.preventDefault();
    if (recoveryCodeInput.trim() === data.adminRecoveryCode || recoveryCodeInput.trim() === 'AMFP30122025') {
      if (newAdminPassword.length < 4) {
        alert('Password must be at least 4 characters.');
        return;
      }
      // Reset admin password
      updateData(prev => ({
        ...prev,
        users: prev.users.map(u => u.role === 'admin' || u.role === 'super_admin' ? { ...u, passwordHash: newAdminPassword, isLocked: false, isActive: true } : u)
      }));
      setRecoveryStep('adminSuccess');
    } else {
      alert('Incorrect Recovery Code.');
    }
  };

  return (
    <div className="min-h-screen bg-slate-950 flex items-center justify-center p-6 relative overflow-hidden">
      {/* Aesthetic Background Orbs */}
      <div className="absolute top-0 right-0 w-[500px] h-[500px] bg-indigo-600 rounded-full blur-[150px] opacity-20 -mr-40 -mt-40"></div>
      <div className="absolute bottom-0 left-0 w-[400px] h-[400px] bg-emerald-600 rounded-full blur-[150px] opacity-10 -ml-40 -mb-40"></div>

      <div className="max-w-md w-full bg-white/90 backdrop-blur-2xl rounded-[50px] shadow-2xl overflow-hidden border border-white/50 animate-in fade-in slide-in-from-bottom-8 duration-700 relative z-10">
        <div className="bg-indigo-600 p-12 text-white text-center">
          {data.business?.logo ? (
            <img src={data.business.logo} alt="Logo" className="w-24 h-24 mx-auto mb-6 bg-white p-3 rounded-[32px] object-contain shadow-2xl" />
          ) : (
            <div className="w-20 h-20 bg-white/20 rounded-[32px] flex items-center justify-center text-4xl font-black mx-auto mb-6 backdrop-blur-md">AM</div>
          )}
          <h2 className="text-2xl font-black uppercase tracking-tight">{data.business?.name || 'A M Food Processing'}</h2>
          <p className="text-indigo-100 opacity-60 mt-1 text-xs font-black uppercase tracking-widest">Business Management Suite</p>
        </div>
        
        {/* Biometric Quick Unlock Card (When enrolled or available on mobile) */}
        {enrolledProfile && (
          <div className="p-8 pb-4 bg-gradient-to-b from-indigo-50/80 to-white border-b border-indigo-100/60">
            <div className="bg-white rounded-3xl p-5 border border-indigo-100 shadow-xl shadow-indigo-100/50 text-center relative overflow-hidden group">
              {/* Subtle background wave accent */}
              <div className="absolute top-0 right-0 w-24 h-24 bg-indigo-500/10 rounded-full blur-2xl -mr-8 -mt-8 pointer-events-none"></div>

              <div className="flex items-center justify-between mb-3">
                <div className="inline-flex items-center space-x-1.5 px-3 py-1 bg-indigo-50 border border-indigo-100/80 rounded-full">
                  <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span>
                  <span className="text-[9px] font-black text-indigo-700 uppercase tracking-widest">
                    {biometricStatus?.biometryName || 'Mobile Biometrics'}
                  </span>
                </div>

                <button
                  type="button"
                  onClick={() => setShowBiometricManager(true)}
                  className="text-[9px] font-black text-slate-400 hover:text-indigo-600 transition-colors uppercase tracking-wider flex items-center gap-1"
                  title="Manage Biometric Profile"
                >
                  <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z" /><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" /></svg>
                  <span>Manage</span>
                </button>
              </div>

              <div className="my-2">
                <button
                  type="button"
                  onClick={() => triggerBiometricUnlock()}
                  disabled={isBiometricAuthenticating}
                  className="relative mx-auto w-20 h-20 rounded-3xl bg-indigo-600 hover:bg-indigo-700 active:scale-95 text-white flex items-center justify-center shadow-xl shadow-indigo-300/60 transition-all cursor-pointer group-hover:shadow-2xl"
                  title="Tap to Authenticate Biometrics"
                >
                  {isBiometricAuthenticating ? (
                    <div className="w-8 h-8 border-3 border-white border-t-transparent rounded-full animate-spin"></div>
                  ) : (
                    <svg className="w-10 h-10 text-white transform group-hover:scale-110 transition-transform" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.75} d="M12 11c0 3.517-1.009 6.799-2.753 9.571m-3.44-2.04l.054-.09A10.003 10.003 0 0012 20a10.003 10.003 0 006.239-2.239l.042.048m-4.588-4.41l-.456-.446a3 3 0 010-4.242 3 3 0 014.243 0l.456.446m-9.172 0l.456.446a3 3 0 010 4.242 3 3 0 01-4.243 0l-.456-.446m12.728 0l-.456-.446a3 3 0 010-4.242 3 3 0 014.243 0l.456.446" />
                    </svg>
                  )}
                  {/* Pulsing ring indicator */}
                  <span className="absolute -inset-1.5 rounded-3xl border-2 border-indigo-400/40 animate-ping opacity-40 pointer-events-none"></span>
                </button>
              </div>

              <div className="mt-3">
                <p className="text-sm font-black text-slate-800 tracking-tight">
                  {enrolledProfile.username}
                </p>
                <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">
                  Role: <span className="text-indigo-600 font-black uppercase">{enrolledProfile.role}</span>
                </p>
              </div>

              <button
                type="button"
                onClick={() => triggerBiometricUnlock()}
                disabled={isBiometricAuthenticating}
                className="mt-3 w-full py-2.5 px-4 bg-slate-900 hover:bg-slate-800 text-white rounded-2xl text-[11px] font-black uppercase tracking-widest transition-all active:scale-95 shadow-md flex items-center justify-center gap-2"
              >
                <svg className="w-4 h-4 text-emerald-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M5 13l4 4L19 7" />
                </svg>
                <span>{isBiometricAuthenticating ? 'Scanning Sensor...' : 'Quick Unlock'}</span>
              </button>

              {biometricMsg && (
                <div className="mt-2.5 p-2 bg-rose-50 border border-rose-100 rounded-xl text-[10px] font-bold text-rose-600 animate-in fade-in">
                  {biometricMsg}
                </div>
              )}
            </div>

            <div className="flex items-center justify-center space-x-4 pt-6 px-4">
              <div className="h-px bg-slate-200 flex-1"></div>
              <span className="text-[9px] font-black text-slate-400 uppercase tracking-widest">OR SIGN IN WITH PASSWORD</span>
              <div className="h-px bg-slate-200 flex-1"></div>
            </div>
          </div>
        )}

        <form onSubmit={handleLogin} className={`p-12 space-y-6 ${enrolledProfile ? 'pt-4' : ''}`}>
          {error && <div className="p-4 bg-rose-50 text-rose-600 text-[10px] font-black uppercase tracking-widest rounded-2xl border border-rose-100 animate-pulse text-center">{error}</div>}
          
          {/* If no enrolled profile but device has biometrics capability */}
          {!enrolledProfile && biometricStatus?.isAvailable && (
            <div className="p-3 bg-indigo-50/70 border border-indigo-100 rounded-2xl flex items-center justify-between">
              <div className="flex items-center space-x-2.5">
                <span className="text-lg">👆</span>
                <div>
                  <p className="text-[10px] font-black text-indigo-900 uppercase tracking-wider">Fingerprint / Face ID Supported</p>
                  <p className="text-[9px] font-medium text-indigo-600">Sign in once below to enable instant unlock</p>
                </div>
              </div>
            </div>
          )}

          <div>
            <label className="block text-[10px] font-black text-slate-400 uppercase tracking-[0.3em] mb-3">Username ID</label>
            <input
              type="text" required
              className="w-full px-6 py-4 bg-slate-50 border border-slate-100 rounded-3xl focus:ring-4 focus:ring-indigo-500/10 focus:bg-white outline-none transition-all font-bold text-slate-700"
              value={username}
              onChange={e => setUsername(e.target.value)}
              placeholder="admin or staff_name"
            />
          </div>
          <div>
            <label className="block text-[10px] font-black text-slate-400 uppercase tracking-[0.3em] mb-3">Access Key</label>
            <input
              type="password"
              required={!username.toUpperCase().includes('AMFP')}
              className="w-full px-6 py-4 bg-slate-50 border border-slate-100 rounded-3xl focus:ring-4 focus:ring-indigo-500/10 focus:bg-white outline-none transition-all font-bold text-slate-700"
              value={password}
              onChange={e => setPassword(e.target.value)}
              placeholder="••••••••"
            />
          </div>

          {/* Biometric Remember Checkbox */}
          <label className="flex items-center space-x-3 cursor-pointer py-1 text-slate-600 select-none group">
            <input 
              type="checkbox" 
              checked={rememberBiometric} 
              onChange={e => setRememberBiometric(e.target.checked)}
              className="w-4 h-4 rounded text-indigo-600 focus:ring-indigo-500 border-slate-300 transition-all cursor-pointer accent-indigo-600"
            />
            <span className="text-xs font-bold text-slate-500 group-hover:text-slate-800 transition-colors flex items-center gap-1.5">
              <span>Enable Fingerprint / Face Quick Unlock</span>
              <span className="text-[8px] bg-indigo-50 text-indigo-600 px-2 py-0.5 rounded-full font-black uppercase tracking-wider">Mobile</span>
            </span>
          </label>

          <button
            type="submit"
            className="w-full bg-indigo-600 hover:bg-indigo-700 text-white font-black py-5 rounded-[24px] shadow-2xl shadow-indigo-200 transition-all active:scale-95 flex items-center justify-center space-x-3 text-sm uppercase tracking-widest"
          >
            <span>Authorize Session</span>
            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M14 5l7 7m0 0l-7 7m7-7H3" /></svg>
          </button>
          
          <div className="text-center space-y-4 pt-4 border-t border-slate-50">
            <button 
              type="button" 
              onClick={handleForgotClick}
              className="text-[11px] font-black uppercase tracking-[0.2em] text-slate-300 hover:text-indigo-600 transition-colors"
            >
              Forgot Access Credentials?
            </button>
            <div className="flex items-center justify-center space-x-4 px-12">
              <div className="h-px bg-slate-100 flex-1"></div>
              <span className="text-[8px] font-black text-slate-200 uppercase tracking-widest">OR</span>
              <div className="h-px bg-slate-100 flex-1"></div>
            </div>
            <button 
              type="button" 
              onClick={() => {
                setRecoveryStep('adminCode');
                setShowForgotModal(true);
              }}
              className="text-[11px] font-black uppercase tracking-[0.2em] text-indigo-400 hover:text-indigo-600 transition-colors flex items-center justify-center space-x-2 mx-auto"
            >
              <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M15 7a2 2 0 012 2m4 0a6 6 0 01-7.743 5.743L11 17H9v2H7v2H4a1 1 0 01-1-1v-2.586a1 1 0 01.293-.707l5.964-5.964A6 6 0 1121 9z" /></svg>
              <span>Use Admin Recovery Code</span>
            </button>
          </div>
        </form>
      </div>

      {/* Biometric Management Modal */}
      {showBiometricManager && (
        <div className="fixed inset-0 z-[110] flex items-center justify-center p-4 bg-slate-950/90 backdrop-blur-2xl animate-in fade-in duration-300">
          <div className="bg-white w-full max-w-sm rounded-[40px] shadow-2xl p-8 animate-in zoom-in-95 duration-200 relative overflow-hidden">
            <div className="text-center space-y-4">
              <div className="w-16 h-16 bg-indigo-50 text-indigo-600 rounded-3xl flex items-center justify-center mx-auto shadow-inner">
                <svg className="w-8 h-8" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 11c0 3.517-1.009 6.799-2.753 9.571m-3.44-2.04l.054-.09A10.003 10.003 0 0012 20a10.003 10.003 0 006.239-2.239l.042.048m-4.588-4.41l-.456-.446a3 3 0 010-4.242 3 3 0 014.243 0l.456.446m-9.172 0l.456.446a3 3 0 010 4.242 3 3 0 01-4.243 0l-.456-.446m12.728 0l-.456-.446a3 3 0 010-4.242 3 3 0 014.243 0l.456.446" />
                </svg>
              </div>
              <h3 className="text-lg font-black uppercase tracking-tight text-slate-800">Biometric Settings</h3>
              <p className="text-xs text-slate-500 font-medium">Manage fingerprint and face unlock configuration for this device.</p>
            </div>

            <div className="mt-6 space-y-4">
              {enrolledProfile ? (
                <div className="bg-slate-50 p-4 rounded-2xl border border-slate-100 space-y-2">
                  <div className="flex justify-between items-center text-xs font-black uppercase">
                    <span className="text-slate-400">Enrolled User:</span>
                    <span className="text-indigo-600">{enrolledProfile.username}</span>
                  </div>
                  <div className="flex justify-between items-center text-xs font-black uppercase">
                    <span className="text-slate-400">Account Role:</span>
                    <span className="text-slate-700">{enrolledProfile.role}</span>
                  </div>
                  <div className="flex justify-between items-center text-xs font-black uppercase">
                    <span className="text-slate-400">Enrolled Date:</span>
                    <span className="text-slate-700">{enrolledProfile.enrolledAt.split('T')[0]}</span>
                  </div>
                  <div className="pt-2 flex items-center justify-between border-t border-slate-200">
                    <span className="text-[11px] font-bold text-slate-600">Auto-prompt on launch</span>
                    <input 
                      type="checkbox"
                      checked={enrolledProfile.autoPrompt}
                      onChange={e => {
                        setBiometricAutoPrompt(e.target.checked);
                        setEnrolledProfile(getEnrolledBiometricProfile());
                      }}
                      className="w-4 h-4 accent-indigo-600 cursor-pointer"
                    />
                  </div>
                </div>
              ) : (
                <div className="bg-slate-50 p-4 rounded-2xl text-center text-xs text-slate-500 font-medium">
                  No biometric profile is currently enrolled on this device. Log in with your password to enroll.
                </div>
              )}

              {enrolledProfile && (
                <button
                  type="button"
                  onClick={() => {
                    removeBiometricEnrollment();
                    setEnrolledProfile(null);
                    setShowBiometricManager(false);
                  }}
                  className="w-full py-3 bg-rose-50 hover:bg-rose-100 text-rose-600 font-black rounded-2xl text-xs uppercase tracking-widest transition-all"
                >
                  Unlink Biometrics from this Device
                </button>
              )}

              <button
                type="button"
                onClick={() => setShowBiometricManager(false)}
                className="w-full py-3 bg-slate-900 hover:bg-slate-800 text-white font-black rounded-2xl text-xs uppercase tracking-widest transition-all"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {showForgotModal && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-slate-950/90 backdrop-blur-2xl animate-in fade-in duration-300">
          <div className="bg-white w-full max-w-sm rounded-[50px] shadow-2xl p-12 animate-in zoom-in-95 duration-200 relative overflow-hidden">
            
            {recoveryStep === 'username' && (
              <div className="text-center space-y-6">
                <div className="w-16 h-16 bg-indigo-50 text-indigo-500 rounded-full flex items-center justify-center mx-auto">
                   <svg className="w-8 h-8" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" /></svg>
                </div>
                <h3 className="text-xl font-black uppercase tracking-tight">Identify Account</h3>
                <form onSubmit={handleUsernameSubmit} className="space-y-4">
                   <input 
                     type="text" required
                     placeholder="Username, phone, or email"
                     className="w-full px-6 py-4 bg-slate-50 border rounded-3xl outline-none focus:ring-4 focus:ring-indigo-500/10 font-bold text-center"
                     value={recoveryUsername}
                     onChange={e => setRecoveryUsername(e.target.value)}
                   />
                   <button type="submit" className="w-full py-4 bg-indigo-600 text-white font-black rounded-3xl uppercase text-xs tracking-widest">Verify Identity</button>
                </form>

                <div className="pt-4 border-t border-slate-100 space-y-3">
                   <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest">System Options</p>
                   <button 
                     type="button" 
                     onClick={() => {
                        if (window.confirm('Are you sure you want to start a new enterprise registration?')) {
                            if (onResetApp) onResetApp();
                            else if (onSecretSetup) onSecretSetup();
                         }
                     }}
                     className="w-full py-3 bg-slate-100 text-slate-700 font-bold rounded-2xl uppercase text-xs tracking-widest hover:bg-slate-200 transition-colors"
                   >
                     New Enterprise Registration
                    </button>
                    <button 
                      type="button" 
                      onClick={() => {
                         loginFileInputRef.current?.click();
                      }}
                      className="w-full py-3 bg-slate-100 text-slate-700 font-bold rounded-2xl uppercase text-xs tracking-widest hover:bg-slate-200 transition-colors"
                    >
                      Restore New Backup (.MARS / .JSON)
                    </button>
                    <input type="file" ref={loginFileInputRef} onChange={handleLoginFileImport} accept=".json,.mars" className="hidden" />
                </div>
              </div>
            )}

            {recoveryStep === 'otpRequest' && (
              <div className="text-center space-y-6">
                <div className="w-16 h-16 bg-indigo-50 text-indigo-500 rounded-full flex items-center justify-center mx-auto">
                   <svg className="w-8 h-8" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 18h.01M8 21h8a2 2 0 002-2V5a2 2 0 00-2-2H8a2 2 0 00-2 2v14a2 2 0 002 2z" /></svg>
                </div>
                <h3 className="text-xl font-black uppercase tracking-tight">OTP Verification</h3>
                <p className="text-sm text-slate-500 font-medium">We will send a 6-digit code to your registered mobile number:</p>
                <div className="bg-slate-50 p-4 rounded-2xl font-black text-indigo-600 tracking-widest">
                  {targetUser?.phone?.replace(/.(?=.{4})/g, '*')}
                </div>
                <button 
                  onClick={handleRequestOTP}
                  disabled={isSendingOtp}
                  className="w-full py-4 bg-indigo-600 text-white font-black rounded-3xl uppercase text-xs tracking-widest flex items-center justify-center space-x-2"
                >
                  {isSendingOtp ? (
                    <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin"></div>
                  ) : (
                    <span>Send OTP Code</span>
                  )}
                </button>
              </div>
            )}

            {recoveryStep === 'otpVerify' && (
              <div className="text-center space-y-6">
                <div className="w-16 h-16 bg-indigo-50 text-indigo-500 rounded-full flex items-center justify-center mx-auto">
                   <svg className="w-8 h-8" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" /></svg>
                </div>
                <h3 className="text-xl font-black uppercase tracking-tight">Enter Code</h3>
                <p className="text-xs text-slate-400 font-bold">Check your Telegram chat for the 6-digit verification code.</p>
                <form onSubmit={handleVerifyOTP} className="space-y-4">
                   <input 
                     type="text" required
                     maxLength={6}
                     placeholder="000000"
                     className="w-full px-6 py-4 bg-slate-50 border rounded-3xl outline-none focus:ring-4 focus:ring-indigo-500/10 font-black text-center text-2xl tracking-[0.5em]"
                     value={otpInput}
                     onChange={e => setOtpInput(e.target.value.replace(/\D/g, ''))}
                   />
                   <button type="submit" className="w-full py-4 bg-indigo-600 text-white font-black rounded-3xl uppercase text-xs tracking-widest">Verify Code</button>
                   <button type="button" onClick={handleRequestOTP} className="text-[10px] font-black text-indigo-400 uppercase tracking-widest hover:text-indigo-600">Resend Code</button>
                </form>
              </div>
            )}

            {recoveryStep === 'newPassword' && (
              <div className="text-center space-y-6">
                <div className="w-16 h-16 bg-emerald-50 text-emerald-500 rounded-full flex items-center justify-center mx-auto">
                   <svg className="w-8 h-8" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 7a2 2 0 012 2m4 0a6 6 0 01-7.743 5.743L11 17H9v2H7v2H4a1 1 0 01-1-1v-2.586a1 1 0 01.293-.707l5.964-5.964A6 6 0 1121 9z" /></svg>
                </div>
                <h3 className="text-xl font-black uppercase tracking-tight">Verified</h3>
                {targetUser && (
                  <div className="bg-emerald-50 rounded-2xl p-4 border border-emerald-100">
                    <p className="text-xs text-emerald-600 font-bold uppercase tracking-wider mb-1">Your Username</p>
                    <p className="text-lg text-emerald-900 font-black">{targetUser.username}</p>
                  </div>
                )}
                <form onSubmit={handlePasswordReset} className="space-y-4">
                   <input 
                     type="password" required
                     placeholder="Enter new password"
                     className="w-full px-6 py-4 bg-slate-50 border rounded-3xl outline-none focus:ring-4 focus:ring-indigo-500/10 font-bold text-center"
                     value={newPassword}
                     onChange={e => setNewPassword(e.target.value)}
                   />
                   <button type="submit" className="w-full py-4 bg-indigo-600 text-white font-black rounded-3xl uppercase text-xs tracking-widest">Reset Password</button>
                </form>
              </div>
            )}

            {recoveryStep === 'staffInfo' && (
              <div className="text-center space-y-6">
                <div className="w-20 h-20 bg-amber-50 text-amber-500 rounded-full flex items-center justify-center mx-auto mb-6">
                  <svg className="w-10 h-10" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 15v2m0 0v2m0-2h2m-2 0H8m13 0a9 9 0 11-18 0 9 9 0 0118 0z" />
                  </svg>
                </div>
                <h3 className="text-2xl font-black uppercase tracking-tight">Staff Recovery</h3>
                <div className="space-y-4 text-slate-600 leading-relaxed font-medium">
                  <p className="text-sm">Access for <b>{recoveryUsername}</b> is locked. For security, please contact the System Administrator to reset your password.</p>
                  <div className="bg-slate-50 p-8 rounded-[40px] border border-slate-100 space-y-4">
                    <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Primary Business Contact</p>
                    <p className="text-2xl font-black text-indigo-600">📞 {data.business?.phone || 'Not Set'}</p>
                    <a 
                      href={`tel:${data.business?.phone}`}
                      className="inline-flex w-full items-center justify-center space-x-3 py-4 bg-indigo-600 text-white font-black rounded-3xl shadow-xl hover:scale-105 active:scale-95 transition-all text-xs uppercase tracking-widest"
                    >
                      <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 5a2 2 0 012-2h3.28a1 1 0 01.948.684l1.498 4.493a1 1 0 01-.502 1.21l-2.257 1.13a11.042 11.042 0 005.516 5.516l1.13-2.257a1 1 0 011.21-.502l4.493 1.498a1 1.01.684.949V19a2 2 0 01-2 2h-1C9.716 21 3 14.284 3 6V5z" /></svg>
                      <span>Request Reset</span>
                    </a>
                  </div>
                </div>
              </div>
            )}

            {recoveryStep === 'adminCode' && (
              <div className="text-center space-y-6">
                <div className="w-20 h-20 bg-rose-50 text-rose-500 rounded-full flex items-center justify-center mx-auto mb-6">
                  <svg className="w-10 h-10" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 11c0 3.517-1.009 6.799-2.753 9.571m-3.44-2.04l.054-.09A10.003 10.003 0 0012 20a10.003 10.003 0 006.239-2.239l.042.048m-4.588-4.41l-.456-.446a3 3 0 010-4.242 3 3 0 014.243 0l.456.446m-9.172 0l.456.446a3 3 0 010 4.242 3 3 0 01-4.243 0l-.456-.446m12.728 0l-.456-.446a3 3 0 010-4.242 3 3 0 014.243 0l.456.446" /></svg>
                </div>
                <h3 className="text-2xl font-black uppercase tracking-tight">Admin Override</h3>
                <p className="text-xs text-slate-400 font-bold">Verify your secret Recovery Code to unlock the master account.</p>
                <form onSubmit={handleAdminRecovery} className="space-y-4">
                   <input 
                     type="text" required
                     placeholder="Enter Recovery Code"
                     className="w-full px-6 py-4 bg-rose-50 border-2 border-rose-100 rounded-3xl outline-none focus:ring-4 focus:ring-rose-500/10 font-black text-center text-rose-600"
                     value={recoveryCodeInput}
                     onChange={e => setRecoveryCodeInput(e.target.value)}
                   />
                   <input 
                     type="password" required
                     placeholder="New Admin Password"
                     className="w-full px-6 py-4 bg-slate-50 border rounded-3xl outline-none focus:ring-4 focus:ring-indigo-500/10 font-bold text-center"
                     value={newAdminPassword}
                     onChange={e => setNewAdminPassword(e.target.value)}
                   />
                   <button type="submit" className="w-full py-4 bg-indigo-600 text-white font-black rounded-3xl shadow-xl uppercase text-xs tracking-widest">Update Master Key</button>
                </form>
              </div>
            )}

            {recoveryStep === 'adminSuccess' && (
              <div className="text-center space-y-6">
                <div className="w-20 h-20 bg-emerald-100 text-emerald-600 rounded-full flex items-center justify-center mx-auto mb-6">
                  <svg className="w-10 h-10" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M5 13l4 4L19 7" /></svg>
                </div>
                <h3 className="text-2xl font-black uppercase tracking-tight">Key Updated</h3>
                <p className="text-sm text-slate-500 font-medium">Master account access has been restored. You can now log in with your new password.</p>
                <button 
                  onClick={() => setShowForgotModal(false)}
                  className="w-full py-4 bg-slate-900 text-white font-black rounded-3xl uppercase text-xs tracking-widest"
                >
                  Return to Login
                </button>
              </div>
            )}
            
            {recoveryStep !== 'adminSuccess' && (
              <button 
                onClick={() => setShowForgotModal(false)}
                className="w-full mt-6 py-4 text-slate-400 font-black text-[10px] uppercase tracking-widest hover:text-slate-600"
              >
                Cancel & Return
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default Login;
