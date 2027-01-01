/**
 * Client-side OTP API. The OTP is generated and verified on the LAN server;
 * the browser never receives the OTP value.
 */

export const requestOTP = async (phone: string): Promise<boolean> => {
  const response = await fetch('/api/otp/request', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ phone })
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data.success) {
    throw new Error(data.error || 'Unable to send OTP');
  }
  return true;
};

export const verifyOTP = async (phone: string, code: string): Promise<boolean> => {
  const response = await fetch('/api/otp/verify', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ phone, code })
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data.success) {
    return false;
  }
  return true;
};

// Kept for compatibility with any other imports. OTP generation is now server-side.
export const generateOTP = (): string => {
  throw new Error('OTP generation is handled securely by the server');
};

export const sendOTP = requestOTP;
