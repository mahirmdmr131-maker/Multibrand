import { BiometricAuth, BiometryType, BiometryError, BiometryErrorType } from '@aparajita/capacitor-biometric-auth';
import { User } from '../types';

export interface BiometricStatus {
  isAvailable: boolean;
  hasEnrolledBiometrics: boolean;
  biometryType: BiometryType;
  biometryName: string;
  isStrongAvailable: boolean;
  deviceSupportsCredentials: boolean;
}

export interface EnrolledBiometricProfile {
  userId: string;
  username: string;
  role: string;
  enrolledAt: string;
  autoPrompt: boolean;
  lastUsedAt?: string;
}

const STORAGE_ENROLLED_USER = 'am_biometric_enrolled_profile';
const STORAGE_AUTO_PROMPT = 'am_biometric_auto_prompt';

/**
 * Get human-readable name of the biometric sensor available on this device
 */
export function getBiometryTitle(type: BiometryType): string {
  switch (type) {
    case BiometryType.fingerprintAuthentication:
      return 'Fingerprint Scanner';
    case BiometryType.faceAuthentication:
    case BiometryType.faceId:
      return 'Face Recognition / Face ID';
    case BiometryType.touchId:
      return 'Touch ID';
    case BiometryType.irisAuthentication:
      return 'Iris Scanner';
    default:
      return 'Biometric Authentication';
  }
}

/**
 * Check if the device has biometric hardware and enrolled biometrics
 */
export async function checkDeviceBiometrics(): Promise<BiometricStatus> {
  try {
    const info = await BiometricAuth.checkBiometry();
    const biometryName = getBiometryTitle(info.biometryType);

    return {
      isAvailable: info.isAvailable,
      hasEnrolledBiometrics: info.isAvailable || info.strongBiometryIsAvailable,
      biometryType: info.biometryType,
      biometryName,
      isStrongAvailable: info.strongBiometryIsAvailable,
      deviceSupportsCredentials: true,
    };
  } catch (error) {
    console.warn('BiometricAuth.checkBiometry failed or not available:', error);
    
    // Fallback: Check if WebAuthn is available in the browser context
    const hasWebAuthn = typeof window !== 'undefined' && 
      !!(window.PublicKeyCredential && (await window.PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable?.().catch(() => false)));

    return {
      isAvailable: !!hasWebAuthn,
      hasEnrolledBiometrics: !!hasWebAuthn,
      biometryType: BiometryType.none,
      biometryName: hasWebAuthn ? 'Device Biometrics / Security Key' : 'Biometric Security',
      isStrongAvailable: false,
      deviceSupportsCredentials: false,
    };
  }
}

/**
 * Authenticate the user using Native Biometrics (Fingerprint / Face ID / PIN Fallback)
 */
export async function authenticateWithBiometrics(reason = 'Verify your identity to unlock AM Manager'): Promise<{ success: boolean; error?: string; code?: string }> {
  try {
    await BiometricAuth.authenticate({
      reason,
      cancelTitle: 'Cancel',
      allowDeviceCredential: true,
      androidTitle: 'AM Manager Biometric Unlock',
      androidSubtitle: 'Use your Fingerprint, Face, or PIN to continue',
      androidConfirmationRequired: false,
      iosFallbackTitle: 'Enter Passcode',
    });

    // Update last used timestamp for enrolled profile
    const profile = getEnrolledBiometricProfile();
    if (profile) {
      profile.lastUsedAt = new Date().toISOString();
      saveEnrolledProfile(profile);
    }

    return { success: true };
  } catch (err: any) {
    console.warn('Biometric authentication failed:', err);

    if (err instanceof BiometryError || err?.code) {
      const code = err.code as BiometryErrorType;
      switch (code) {
        case BiometryErrorType.userCancel:
        case BiometryErrorType.appCancel:
        case BiometryErrorType.systemCancel:
          return { success: false, error: 'Authentication cancelled', code: 'cancelled' };
        case BiometryErrorType.biometryLockout:
          return { success: false, error: 'Too many attempts. Biometrics temporarily locked.', code: 'lockout' };
        case BiometryErrorType.biometryNotAvailable:
          return { success: false, error: 'Biometric authentication is not available on this device.', code: 'not_available' };
        case BiometryErrorType.biometryNotEnrolled:
          return { success: false, error: 'No fingerprint or face data is enrolled on this device settings.', code: 'not_enrolled' };
        case BiometryErrorType.authenticationFailed:
          return { success: false, error: 'Biometric verification failed. Please try again.', code: 'failed' };
        default:
          return { success: false, error: err.message || 'Authentication error', code: 'error' };
      }
    }

    // Generic error fallback
    return { success: false, error: err?.message || 'Biometric authentication failed' };
  }
}

/**
 * Retrieve the currently enrolled biometric profile from localStorage
 */
export function getEnrolledBiometricProfile(): EnrolledBiometricProfile | null {
  try {
    const raw = localStorage.getItem(STORAGE_ENROLLED_USER);
    if (!raw) return null;
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

/**
 * Save an enrolled biometric profile
 */
export function saveEnrolledProfile(profile: EnrolledBiometricProfile): void {
  try {
    localStorage.setItem(STORAGE_ENROLLED_USER, JSON.stringify(profile));
    localStorage.setItem(STORAGE_AUTO_PROMPT, profile.autoPrompt ? 'true' : 'false');
  } catch (e) {
    console.error('Failed to save biometric profile to localStorage:', e);
  }
}

/**
 * Enroll a user for biometric authentication
 */
export function enrollBiometricUser(user: User, autoPrompt = true): EnrolledBiometricProfile {
  const profile: EnrolledBiometricProfile = {
    userId: user.id,
    username: user.username,
    role: user.role,
    enrolledAt: new Date().toISOString(),
    autoPrompt,
  };
  saveEnrolledProfile(profile);
  return profile;
}

/**
 * Remove enrolled biometric credentials
 */
export function removeBiometricEnrollment(): void {
  try {
    localStorage.removeItem(STORAGE_ENROLLED_USER);
    localStorage.removeItem(STORAGE_AUTO_PROMPT);
  } catch (e) {
    console.error('Failed to remove biometric profile:', e);
  }
}

/**
 * Check if auto-prompt on launch is enabled
 */
export function isBiometricAutoPromptEnabled(): boolean {
  try {
    return localStorage.getItem(STORAGE_AUTO_PROMPT) === 'true';
  } catch {
    return false;
  }
}

/**
 * Set auto-prompt preference
 */
export function setBiometricAutoPrompt(enabled: boolean): void {
  try {
    localStorage.setItem(STORAGE_AUTO_PROMPT, enabled ? 'true' : 'false');
    const profile = getEnrolledBiometricProfile();
    if (profile) {
      profile.autoPrompt = enabled;
      saveEnrolledProfile(profile);
    }
  } catch (e) {
    console.error('Failed to update biometric auto prompt:', e);
  }
}
