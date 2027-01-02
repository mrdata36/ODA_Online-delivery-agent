const baseUrl = (import.meta.env.VITE_API_URL?.trim() || 'http://localhost:3000').replace(/\/+$/, '');
const tokenKey = `oda-access-token:${baseUrl}`;

export type User = {
  id: string;
  fullName: string;
  phone: string;
  email: string | null;
  role: string;
  avatarUrl?: string | null;
  hasPin?: boolean;
  hasPayoutPin?: boolean;
  authMethod?: 'password' | 'otp' | 'google' | null;
};
type Login = { identifier: string; password: string };
type Register = { fullName: string; phone: string; email?: string; password: string; referralCode?: string };
type OtpVerify = { phone: string; code: string; referralCode?: string };
type GoogleAuth = { idToken: string; referralCode?: string };
type UpdateMe = { fullName?: string; email?: string | null };
type AuthData = { user: User; accessToken: string };
type OtpVerifyData = AuthData & { isNewUser: boolean };
export type OtpRequestData = { expiresInSeconds: number; resendInSeconds: number; isNewUser: boolean };
export type ReferralPayoutStatus = 'REQUESTED' | 'APPROVED' | 'PAID' | 'REJECTED';
export type ReferralPayout = {
  id: string;
  amountTzs: number;
  paymentNetwork: string | null;
  paymentPhone: string | null;
  referenceNote: string | null;
  status: ReferralPayoutStatus;
  createdAt: string;
  updatedAt: string;
};
export type ReferralMeData = {
  applied: boolean;
  profile: { id: string; code: string; isApproved: boolean; link: string | null; createdAt: string } | null;
  stats: { referredCount: number; pendingTzs: number; availableTzs: number; paidTzs: number };
  commissions: {
    id: string;
    orderRef: string;
    foodSubtotalTzs: number;
    ratePercent: number;
    amountTzs: number;
    status: string;
    maturesAt: string;
    createdAt: string;
  }[];
  payouts: ReferralPayout[];
};
export type OrderStatus =
  | 'PENDING' | 'ACCEPTED' | 'REJECTED' | 'CANCELLED'
  | 'PREPARING' | 'READY' | 'ASSIGNED' | 'PICKED_UP'
  | 'OUT_FOR_DELIVERY' | 'DELIVERED';
export type PaymentStatus = 'UNPAID' | 'PENDING_CONFIRMATION' | 'PAID' | 'REFUNDED';
export type PublicMenuItem = {
  id: string;
  name: string;
  description: string | null;
  priceTzs: number;
  discountPercent: number;
  category: string;
  isAvailable: boolean;
  imageUrl: string | null;
};
export type PublicVendor = {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  isOpen: boolean;
  avatarUrl: string | null;
  ratingAvg: number;
  ratingCount: number;
  zone: { id: string; name: string; deliveryFeeTzs: number };
  menuItems: PublicMenuItem[];
};
export type OrderReview = { id: string; rating: number; comment: string | null; createdAt: string };
export type CustomerOrder = {
  id: string;
  orderRef: string;
  status: OrderStatus;
  foodSubtotalTzs: number;
  deliveryFeeTzs: number;
  totalTzs: number;
  paymentMethod: 'CASH_ON_DELIVERY' | 'MOBILE_MONEY';
  paymentStatus: PaymentStatus;
  deliveryLandmark: string;
  customerNote: string | null;
  deliveryCode: string | null;
  systemNotice?: string | null;
  isFirstDeliveredOrder?: boolean;
  review?: OrderReview | null;
  vendor: { id: string; name: string; slug: string; avatarUrl?: string | null; ratingAvg?: number; ratingCount?: number };
  zone: { id: string; name: string };
  items: { id: string; menuItemId: string; nameSnapshot: string; unitPriceTzs: number; quantity: number; lineTotalTzs: number }[];
  history?: { id: string; fromStatus: OrderStatus | null; toStatus: OrderStatus; note: string | null; createdAt: string }[];
  createdAt: string;
  updatedAt: string;
  deliveredAt: string | null;
};
type Envelope<T> = { success: true; data: T } | { success: false; error: { code: string; message?: string } };

export class ApiError extends Error {
  constructor(message: string, readonly status: number, readonly code?: string) { super(message); }
}

type CustomerAuthHandlers = {
  onAccountSuspended?: (message: string) => void;
};
let customerAuthHandlers: CustomerAuthHandlers = {};

export function registerCustomerAuthHandlers(handlers: CustomerAuthHandlers) {
  customerAuthHandlers = handlers;
}

export function getToken() {
  try {
    const stored = localStorage.getItem(tokenKey);
    if (stored) return stored;
    const legacy = sessionStorage.getItem(tokenKey);
    if (legacy) {
      localStorage.setItem(tokenKey, legacy);
      sessionStorage.removeItem(tokenKey);
      return legacy;
    }
    return null;
  } catch {
    return null;
  }
}
export function clearAuth() {
  try { localStorage.removeItem(tokenKey); } catch { /* ignore */ }
  try { sessionStorage.removeItem(tokenKey); } catch { /* ignore */ }
}
function persistToken(accessToken: string) {
  try { localStorage.setItem(tokenKey, accessToken); } catch { /* ignore */ }
  try { sessionStorage.removeItem(tokenKey); } catch { /* ignore */ }
}

const authErrors: Record<string, string> = {
  INVALID_CREDENTIALS: 'Taarifa za kuingia si sahihi.',
  ACCOUNT_INACTIVE: 'Akaunti yako haitumiki kwa sasa.',
  ACCOUNT_EXISTS: 'Namba ya simu au barua pepe hii tayari inatumika.',
  INVALID_REFERRAL: 'Msimbo huu wa rufaa hautumiki.',
  SELF_REFERRAL: 'Huwezi kutumia msimbo wako wa rufaa.',
  VALIDATION_ERROR: 'Kagua taarifa ulizoweka na ujaribu tena.',
  RATE_LIMITED: 'Umejaribu mara nyingi. Subiri kabla ya kujaribu tena.',
  UNAUTHORIZED: 'Tafadhali ingia tena.',
  OTP_INVALID: 'Namba ya uthibitisho si sahihi au imeisha muda.',
  OTP_TOO_SOON: 'Subiri kidogo kabla ya kuomba namba nyingine.',
  OTP_LOCKED: 'Umejaribu namba zisizo sahihi mara nyingi. Omba mpya.',
  OTP_PROVIDER_NOT_CONFIGURED: 'Huduma ya WhatsApp OTP haijasanidiwa bado.',
  OTP_DELIVERY_FAILED: 'Imeshindikana kutuma namba ya WhatsApp kwa sasa. Jaribu tena au tumia Google / nenosiri.',
  GOOGLE_NOT_CONFIGURED: 'Kuingia kwa Google hakujasanidiwa bado.',
  GOOGLE_TOKEN_INVALID: 'Uthibitisho wa Google si sahihi. Jaribu tena.',
  INSUFFICIENT_BALANCE: 'Kiasi kilichoombwa kinazidi salio lako la AVAILABLE.',
  AGENT_NOT_APPROVED: 'Akaunti yako ya uwakala haijaidhinishwa bado.',
  INVALID_TRANSITION: 'Hatua hii hairuhusiwi kwa sasa.',
  ROLE_NOT_ELIGIBLE: 'Akaunti hii haiwezi kuomba kuwa wakala.',
  VENDOR_NOT_FOUND: 'Mgahawa haupatikani kwa sasa.',
  ZONE_NOT_FOUND: 'Eneo la kufikishia halipatikani kwa sasa.',
  ITEM_UNAVAILABLE: 'Baadhi ya vyakula havipatikani kwa sasa.',
  ORDER_NOT_FOUND: 'Oda haipatikani.',
  INVALID_SECRET: 'PIN au nenosiri si sahihi. Jaribu tena.',
};

async function requestUrl<T>(fullPath: string, options: { method?: 'GET' | 'POST' | 'PATCH'; body?: unknown } = {}): Promise<T> {
  const { method = options.body !== undefined ? 'POST' : 'GET', body } = options;
  const headers = new Headers({ Accept: 'application/json' });
  const token = getToken();
  if (token) headers.set('Authorization', `Bearer ${token}`);
  if (body !== undefined) headers.set('Content-Type', 'application/json');
  let response: Response;
  try {
    response = await fetch(`${baseUrl}${fullPath}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      cache: 'no-store',
    });
  } catch {
    throw new ApiError('Imeshindikana kuwasiliana na seva. Hakikisha API inafanya kazi.', 0, 'NETWORK_ERROR');
  }
  const result = await response.json().catch(() => null) as Envelope<T> | null;
  if (!response.ok || !result?.success) {
    const code = result && !result.success ? result.error.code : undefined;
    const fallbackMessage = result && !result.success && result.error.message ? result.error.message : undefined;
    const message = (code ? authErrors[code] : undefined) ?? fallbackMessage;
    if (response.status === 403 && code === 'ACCOUNT_INACTIVE' && !fullPath.startsWith('/api/auth/login')) {
      clearAuth();
      customerAuthHandlers.onAccountSuspended?.(message ?? 'Akaunti yako imesitishwa kwa sasa.');
    }
    throw new ApiError(message ?? 'Huduma haipatikani kwa sasa. Jaribu tena.', response.status, code);
  }
  return result.data;
}

function request<T>(path: string, options: { method?: 'GET' | 'POST' | 'PATCH'; body?: unknown } = {}): Promise<T> {
  return requestUrl<T>(`/api/auth/${path}`, options);
}

async function saveAuth<T extends AuthData>(result: Promise<T>): Promise<T> {
  const data = await result;
  persistToken(data.accessToken);
  return data;
}

export const api = {
  apiUrl: baseUrl,
  requestOtp(phone: string) {
    return request<OtpRequestData>('otp/request', { method: 'POST', body: { phone } });
  },
  verifyOtp(input: OtpVerify) {
    return saveAuth(request<OtpVerifyData>('otp/verify', { method: 'POST', body: input }));
  },
  googleAuth(input: GoogleAuth) {
    return saveAuth(request<OtpVerifyData>('google', { method: 'POST', body: input }));
  },
  async login(input: Login) {
    return (await saveAuth(request<AuthData>('login', { method: 'POST', body: input }))).user;
  },
  async register(input: Register) {
    return (await saveAuth(request<AuthData>('register', { method: 'POST', body: input }))).user;
  },
  me() {
    return request<User>('me', { method: 'GET' });
  },
  updateMe(input: UpdateMe) {
    return request<User>('me', { method: 'PATCH', body: input });
  },
  referralsMe() {
    return requestUrl<ReferralMeData>('/api/referrals/me', { method: 'GET' });
  },
  referralsApply() {
    return requestUrl<{ applied: boolean; profile: NonNullable<ReferralMeData['profile']> }>('/api/referrals/apply', { method: 'POST' });
  },
  referralsRequestPayout(input: { amountTzs: number; paymentNetwork: string; paymentPhone: string }) {
    return requestUrl<ReferralPayout>('/api/referrals/payouts', { method: 'POST', body: input });
  },
  createOrder(input: {
    vendorId: string;
    vendorSlug?: string;
    zoneId?: string;
    zoneName?: string;
    deliveryLandmark: string;
    customerNote?: string;
    paymentMethod: 'CASH_ON_DELIVERY' | 'MOBILE_MONEY';
    items: { menuItemId: string; name: string; unitPriceTzs: number; quantity: number }[];
  }) {
    return requestUrl<CustomerOrder>('/api/orders', { method: 'POST', body: input });
  },
  myOrders() {
    return requestUrl<CustomerOrder[]>('/api/orders/me', { method: 'GET' });
  },
  getOrder(refOrId: string) {
    return requestUrl<CustomerOrder>(`/api/orders/${encodeURIComponent(refOrId)}`, { method: 'GET' });
  },
  cancelOrder(refOrId: string) {
    return requestUrl<CustomerOrder>(`/api/orders/${encodeURIComponent(refOrId)}/cancel`, { method: 'POST' });
  },
  submitReview(refOrId: string, input: { rating: number; comment?: string }) {
    return requestUrl<{ review: OrderReview; vendorRatingAvg: number; vendorRatingCount: number }>(
      `/api/orders/${encodeURIComponent(refOrId)}/review`,
      { method: 'POST', body: input },
    );
  },
  publicVendors() {
    return requestUrl<PublicVendor[]>('/api/public/vendors', { method: 'GET' });
  },
  verifySecret(secret: string) {
    return requestUrl<{ ok: boolean; method: 'PIN' | 'PASSWORD' }>('/api/account/verify-secret', {
      method: 'POST',
      body: { secret },
    });
  },
  getProfile() {
    return requestUrl<User>('/api/account/profile', { method: 'GET' });
  },
  accountNotifications() {
    return requestUrl<{ id: string; title: string; message: string; category: string; readAt: string | null; createdAt: string }[]>(
      '/api/account/notifications',
      { method: 'GET' },
    );
  },
  setPayoutPin(body: { pin: string; currentPin?: string }) {
    return requestUrl<{ saved: boolean; hasPin: boolean; hasPayoutPin: boolean }>('/api/account/payout-pin', {
      method: 'POST',
      body,
    });
  },
  verifyPayoutPin(pin: string) {
    return requestUrl<{ verified: boolean }>('/api/account/payout-pin/verify', {
      method: 'POST',
      body: { pin },
    });
  },
  requestPinReset() {
    return requestUrl<{ expiresInSeconds: number; resendInSeconds: number; maskedPhone: string }>(
      '/api/auth/pin/reset/request',
      { method: 'POST' },
    );
  },
  async confirmPinReset(body: { otp: string; newPin: string }) {
    const data = await requestUrl<{ ok: boolean; hasPin: boolean; hasPayoutPin: boolean; payoutBlockedUntil?: string; accessToken?: string }>(
      '/api/auth/pin/reset/confirm',
      { method: 'POST', body },
    );
    if (data.accessToken) persistToken(data.accessToken);
    return data;
  },
  async setPassword(body: { currentPassword?: string; newPassword: string }) {
    const data = await requestUrl<{ updated: boolean; authMethod: 'password'; accessToken: string }>(
      '/api/account/password',
      { method: 'POST', body },
    );
    if (data.accessToken) persistToken(data.accessToken);
    return data;
  },
  async uploadAvatar(blob: Blob): Promise<{ avatarUrl: string }> {
    const headers = new Headers({ Accept: 'application/json', 'Content-Type': blob.type || 'image/jpeg' });
    const token = getToken();
    if (token) headers.set('Authorization', `Bearer ${token}`);
    let response: Response;
    try {
      response = await fetch(`${baseUrl}/api/account/avatar`, {
        method: 'POST',
        headers,
        body: blob,
        cache: 'no-store',
      });
    } catch {
      throw new ApiError('Imeshindikana kuwasiliana na seva. Hakikisha mtandao unafanya kazi.', 0, 'NETWORK_ERROR');
    }
    const result = await response.json().catch(() => null) as Envelope<{ avatarUrl: string }> | null;
    if (!response.ok || !result?.success) {
      const message = result && !result.success ? result.error.message : undefined;
      throw new ApiError(message ?? 'Imeshindikana kupakia picha.', response.status);
    }
    return result.data;
  },
};
