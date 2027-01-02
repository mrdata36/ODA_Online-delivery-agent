import { syncServerClockFromResponse } from './clock';

const baseUrl = (import.meta.env.VITE_API_URL?.trim() || 'http://localhost:3000').replace(/\/+$/, '');
const tokenKey = `oda-mgmt-token:${baseUrl}`;
const sessionExpiredKey = 'oda-mgmt-session-expired';
const returnToKey = 'oda-mgmt-return-to';
const SESSION_EXPIRED_MSG = 'Kikao chako kimeisha. Tafadhali ingia tena.';

const AUTH_EXEMPT_PREFIXES = ['/api/auth/login', '/api/auth/otp/', '/api/auth/google', '/api/auth/pin/reset/'];
let isRedirecting = false;

type AuthHandlers = {
  onUnauthorized?: () => void;
  onForbidden?: (message: string) => void;
  onAccountSuspended?: (message: string) => void;
  getCurrentTab?: () => string;
};
let authHandlers: AuthHandlers = {};

export function registerApiAuthHandlers(handlers: AuthHandlers) {
  authHandlers = handlers;
}

export function consumeSessionExpiredNotice(): string {
  try {
    const msg = sessionStorage.getItem(sessionExpiredKey) ?? '';
    if (msg) sessionStorage.removeItem(sessionExpiredKey);
    return msg;
  } catch {
    return '';
  }
}

export function consumeReturnTo(): { pathname: string; tab?: string } | null {
  try {
    const raw = sessionStorage.getItem(returnToKey);
    if (!raw) return null;
    sessionStorage.removeItem(returnToKey);
    const parsed = JSON.parse(raw) as { pathname?: unknown; tab?: unknown };
    if (typeof parsed.pathname === 'string' && parsed.pathname.startsWith('/')) {
      return {
        pathname: parsed.pathname === '/login' ? '/' : parsed.pathname,
        tab: typeof parsed.tab === 'string' ? parsed.tab : undefined,
      };
    }
  } catch {
    /* ignore malformed return path */
  }
  return null;
}

function isAuthExempt(path: string): boolean {
  return AUTH_EXEMPT_PREFIXES.some(prefix => path.startsWith(prefix));
}

function handleAuthStatus(path: string, status: number, serverMessage?: string, code?: string) {
  if (status === 401) {
    if (isAuthExempt(path)) return;
    if (typeof window !== 'undefined' && window.location.pathname === '/login') return;
    if (isRedirecting) return;
    isRedirecting = true;
    try {
      const currentTab = authHandlers.getCurrentTab?.();
      sessionStorage.setItem(returnToKey, JSON.stringify({
        pathname: typeof window !== 'undefined' ? window.location.pathname : '/',
        ...(currentTab ? { tab: currentTab } : {}),
      }));
      sessionStorage.setItem(sessionExpiredKey, SESSION_EXPIRED_MSG);
    } catch {
      /* ignore storage errors */
    }
    clearToken();
    authHandlers.onUnauthorized?.();
    return;
  }
  if (status === 403 && !isAuthExempt(path)) {
    if (code === 'ACCOUNT_INACTIVE') {
      const msg = serverMessage || 'Akaunti yako imesitishwa kwa sasa.';
      clearToken();
      authHandlers.onAccountSuspended?.(msg);
      return;
    }
    const msg = serverMessage ? `Huna ruhusa: ${serverMessage}` : 'Huna ruhusa ya kufanya hatua hii.';
    authHandlers.onForbidden?.(msg);
  }
}

export type UserRole = 'SUPER_ADMIN' | 'ADMIN' | 'VENDOR' | 'DELIVERY_AGENT' | 'REFERRAL_AGENT' | 'CUSTOMER';
export type User = {
  id: string;
  fullName: string;
  phone: string;
  email: string | null;
  role: UserRole;
  avatarUrl?: string | null;
  hasPin?: boolean;
  hasPayoutPin?: boolean;
  authMethod?: 'password' | 'otp' | 'google' | null;
};
export type OrderStatus =
  | 'PENDING' | 'ACCEPTED' | 'REJECTED' | 'CANCELLED'
  | 'PREPARING' | 'READY' | 'ASSIGNED' | 'PICKED_UP'
  | 'OUT_FOR_DELIVERY' | 'DELIVERED';
export type PayoutStatus = 'REQUESTED' | 'APPROVED' | 'PAID' | 'REJECTED';

export type SeriesPoint = { label: string; orders: number; revenue: number };

export type AdminOverview = {
  kpis: {
    totalOrders: number;
    deliveredOrders: number;
    revenueTzs: number;
    activeCustomers: number;
    activeVendors: number;
    activeDeliveryAgents: number;
    activeReferralAgents: number;
    cancelRatePct: number;
    avgDeliveryMin: number;
    totalCommissionsTzs: number;
  };
  series: SeriesPoint[];
  topVendors: { id: string; name: string; isOpen: boolean; orders: number; revenueTzs: number }[];
  recentActivities: { id: string; title: string; subtitle: string; createdAt: string }[];
};

export type AdminOrder = {
  id: string; orderRef: string; status: OrderStatus;
  foodSubtotalTzs: number; deliveryFeeTzs: number; totalTzs: number;
  paymentMethod: string; paymentStatus: string; deliveryLandmark: string;
  deliveryAgentId: string | null;
  deliveryAgent?: { id: string; fullName: string } | null;
  createdAt: string; deliveredAt: string | null;
  customer: { id: string; fullName: string; phone: string };
  vendor: { id: string; name: string };
  zone: { id: string; name: string };
  items: { id: string; nameSnapshot: string; quantity: number; lineTotalTzs: number }[];
  commission: { id: string; amountTzs: number; status: string; maturesAt: string } | null;
  allowedNextStatuses: OrderStatus[];
};

export type AdminUserRow = {
  id: string; fullName: string; phone: string; email: string | null;
  role: UserRole; isActive: boolean; createdAt: string;
  vendors?: { id: string; name: string; zoneId: string; isOpen: boolean }[];
  deliveryAgentProfile?: { isAvailable: boolean; vehicleType: string } | null;
  referralProfile?: { id: string; code: string; isApproved: boolean } | null;
  _count: { customerOrders: number; deliveries: number };
  hasActiveDelivery?: boolean;
};

export type AdminPaymentRow = {
  id: string; orderRef: string; status: OrderStatus;
  paymentMethod: string; paymentStatus: string; paymentRef: string | null; codConfirmed: boolean;
  totalTzs: number; foodSubtotalTzs: number; deliveryFeeTzs: number;
  customer: { fullName: string; phone: string };
  vendor: { name: string };
  createdAt: string;
};

export type AdminCommissionRow = {
  id: string; orderRef: string; agentName: string; agentCode: string;
  baseAmountTzs: number; ratePercent: number; amountTzs: number;
  status: string; voidReason: string | null; maturesAt: string; createdAt: string;
};

export type CampusZone = { id: string; name: string; deliveryFeeTzs: number; isActive: boolean };
export type PublicZone = { id: string; name: string; deliveryFeeTzs: number };
export type AdminAnnouncement = {
  id: string;
  title: string;
  message: string;
  targetRole: 'ALL' | UserRole;
  status: 'ACTIVE' | 'ARCHIVED' | string;
  recipientCount?: number;
  createdAt: string;
  updatedAt: string;
};
export type SupportTicket = {
  id: string; reporterId: string; reporterRole: string; orderId: string | null;
  category: string; message: string; status: string; resolutionNote: string | null; createdAt: string;
};
export type SystemSettings = {
  firstOrderCommissionPct: number; repeatOrderCommissionPct: number;
  commissionMaturityDays: number; repeatWindowDays: number; orderAcceptTimeoutSec: number;
  updatedAt: string;
};
export type AuditLogRow = {
  id: string; actorId: string; actorRole: string; action: string;
  targetType: string; targetId: string | null; details: string | null; createdAt: string;
};

export type AdminAlerts = {
  delayedPending: { id: string; orderRef: string; status: string; minutesOld: number; vendor: { name: string } }[];
  delayedReady: { id: string; orderRef: string; status: string; minutesOld: number; vendor: { name: string } }[];
  delayedTransit: { id: string; orderRef: string; status: string; minutesOld: number; vendor: { name: string } }[];
  leakageAlerts: {
    id: string; actorId: string; actorRole: string; source: string;
    targetId: string | null; snippet: string; matchedPattern: string; createdAt: string;
  }[];
};

export type AdminAgentsResponse = {
  summary: {
    totalAgents: number; approvedAgents: number; pendingAgents: number;
    totalPendingTzs: number; totalAvailableTzs: number; totalPaidTzs: number;
  };
  agents: {
    id: string; code: string; link: string | null; isApproved: boolean;
    referredCount: number; pendingTzs: number; availableTzs: number; paidTzs: number;
    createdAt: string; user: { id: string; fullName: string; phone: string; email: string | null; role: string };
  }[];
};

export type AdminPayout = {
  id: string; amountTzs: number; paymentNetwork: string | null; paymentPhone: string | null;
  referenceNote: string | null; status: PayoutStatus; agentCode: string;
  agent: { id: string; fullName: string; phone: string };
  createdAt: string; updatedAt: string;
};

export type VendorOrder = {
  id: string; orderRef: string; status: OrderStatus; customerFirstName: string;
  zoneName: string; deliveryLandmark: string; customerNote: string | null;
  foodSubtotalTzs: number; prepTimeMinutes: number | null;
  items: { id: string; nameSnapshot: string; quantity: number; lineTotalTzs: number }[];
  createdAt: string;
};

export type VendorSummary = {
  vendor: { id: string; name: string; isOpen: boolean; description: string | null };
  kpis: {
    pendingToday: number; activeToday: number; deliveredToday: number; cancelledCount: number;
    todayRevenueTzs: number; totalRevenueTzs: number; avgPrepMin: number; rating: number;
    returningCustomers: number; returningPct: number;
  };
  topItems: { name: string; qty: number; revenueTzs: number }[];
  series: SeriesPoint[];
  policyWarnings: { id: string; source: string; snippet: string; matchedPattern: string; createdAt: string }[];
};

export type VendorMenuItem = {
  id: string; name: string; description: string | null; priceTzs: number;
  discountPercent: number; imageUrl: string | null; category: string; isAvailable: boolean;
};

export type DeliveryOrder = {
  id: string; orderRef: string; status: OrderStatus; vendorName: string; zoneName: string;
  customerFirstName: string; deliveryLandmark: string; paymentMethod: 'CASH_ON_DELIVERY' | 'MOBILE_MONEY';
  totalTzs: number; deliveryFeeTzs: number; pickupCode?: string; createdAt: string;
  lat?: number | null; lng?: number | null; pickupLat?: number | null; pickupLng?: number | null;
};

export type DeliverySummary = {
  todayDeliveries: number; todayEarningsTzs: number; totalDeliveries: number;
  totalEarningsTzs: number; rating: number; ratingCount?: number; lateRatePct: number; series: SeriesPoint[];
};

export type ReferralMeResponse = {
  applied: boolean;
  profile: { id: string; code: string; isApproved: boolean; link: string | null; createdAt: string } | null;
  stats: {
    referredCount: number; activeCustomers?: number; completedOrders?: number;
    pendingTzs: number; availableTzs: number; paidTzs: number;
  };
  referrals?: {
    id: string; customerFirstName: string; signupDate: string; orderCount: number;
    status: 'PENDING' | 'ACTIVE' | 'CONVERTED'; commissionEarnedTzs: number;
  }[];
  commissions: {
    id: string; orderRef: string; foodSubtotalTzs: number; ratePercent: number;
    amountTzs: number; status: string; voidReason?: string | null; maturesAt: string; createdAt: string;
  }[];
  payouts: {
    id: string; amountTzs: number; paymentNetwork: string | null; paymentPhone: string | null;
    referenceNote: string | null; status: PayoutStatus; createdAt: string; updatedAt: string;
  }[];
};

export type LandingPerformer = {
  id: string;
  name: string;
  role: 'VENDOR' | 'DELIVERY_AGENT' | 'REFERRAL_AGENT';
  roleLabel: string;
  zoneName: string;
  avatarUrl?: string | null;
  rating: number;
  ratingCount?: number;
  metricCount: number;
  metricLabel: string;
};

export type LandingStats = {
  restaurantsCount: number;
  weeklyOrdersCount: number;
  zonesCount: number;
  topPerformers: LandingPerformer[];
};

type Envelope<T> = { success: true; data: T } | { success: false; error: { code: string; message?: string } };

export class ApiError extends Error {
  constructor(message: string, readonly status: number, readonly code?: string) { super(message); }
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
export function clearToken() {
  try { localStorage.removeItem(tokenKey); } catch { /* ignore */ }
  try { sessionStorage.removeItem(tokenKey); } catch { /* ignore */ }
}
function persistToken(accessToken: string) {
  try { localStorage.setItem(tokenKey, accessToken); } catch { /* ignore */ }
  try { sessionStorage.removeItem(tokenKey); } catch { /* ignore */ }
}

async function request<T>(path: string, options: { method?: 'GET' | 'POST' | 'PATCH' | 'DELETE'; body?: unknown } = {}): Promise<T> {
  const { method = options.body !== undefined ? 'POST' : 'GET', body } = options;
  const headers = new Headers({ Accept: 'application/json' });
  const token = getToken();
  if (token) headers.set('Authorization', `Bearer ${token}`);
  if (body !== undefined) headers.set('Content-Type', 'application/json');
  let response: Response;
  try {
    response = await fetch(`${baseUrl}${path}`, {
      method, headers, body: body !== undefined ? JSON.stringify(body) : undefined, cache: 'no-store',
    });
  } catch {
    throw new ApiError('Imeshindikana kuwasiliana na API (http://localhost:3000).', 0, 'NETWORK_ERROR');
  }
  syncServerClockFromResponse(response);
  const result = await response.json().catch(() => null) as Envelope<T> | null;
  if (!response.ok || !result?.success) {
    const code = result && !result.success ? result.error.code : undefined;
    const message = result && !result.success ? result.error.message : undefined;
    handleAuthStatus(path, response.status, message, code);
    throw new ApiError(message ?? 'Ombi limeshindikana.', response.status, code);
  }
  return result.data;
}

export const api = {
  apiUrl: baseUrl,
  publicLandingStats: () => request<LandingStats>('/api/public/landing-stats'),
  publicZones: () => request<PublicZone[]>('/api/public/zones'),
  submitRoleRequest: (body: {
    fullName: string;
    phone: string;
    email?: string;
    password: string;
    requestedRole: 'VENDOR' | 'DELIVERY_AGENT' | 'REFERRAL_AGENT';
    restaurantName?: string;
    zoneId?: string;
    vehicleType?: 'BODA_BODA' | 'BICYCLE' | 'ON_FOOT';
  }) => request<{ id: string; fullName: string; role: UserRole; status: 'PENDING_APPROVAL' }>(
    '/api/public/role-requests', { method: 'POST', body },
  ),
  async login(identifier: string, password: string) {
    const data = await request<{ user: User; accessToken: string }>('/api/auth/login', { method: 'POST', body: { identifier, password } });
    persistToken(data.accessToken);
    isRedirecting = false;
    return data.user;
  },
  async googleLogin(idToken: string) {
    const data = await request<{ user: User; accessToken: string }>('/api/auth/google', { method: 'POST', body: { idToken } });
    persistToken(data.accessToken);
    isRedirecting = false;
    return data.user;
  },
  me: () => request<User>('/api/auth/me'),

  // Admin & Super Admin
  overview: (params?: { range?: string; zoneId?: string }) => {
    const qs = new URLSearchParams();
    if (params?.range) qs.set('range', params.range);
    if (params?.zoneId) qs.set('zoneId', params.zoneId);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request<AdminOverview>(`/api/admin/overview${suffix}`);
  },
  orders: () => request<AdminOrder[]>('/api/admin/orders'),
  updateOrderStatus: (id: string, status: OrderStatus, note?: string) =>
    request<{ order: { id: string; status: OrderStatus }; commission: { amountTzs: number; status: string } | null }>(
      `/api/admin/orders/${id}/status`, { method: 'PATCH', body: { status, ...(note ? { note } : {}) } },
    ),
  assignOrder: (id: string, deliveryAgentId: string) =>
    request(`/api/admin/orders/${id}/assign`, { method: 'PATCH', body: { deliveryAgentId } }),
  alerts: () => request<AdminAlerts>('/api/admin/alerts'),
  leakageAction: (id: string, action: 'WARN' | 'DOWNRANK' | 'SUSPEND', note?: string) =>
    request(`/api/admin/leakage/${id}/action`, { method: 'POST', body: { action, ...(note ? { note } : {}) } }),
  payments: () => request<AdminPaymentRow[]>('/api/admin/payments'),
  updatePayment: (orderId: string, body: { paymentStatus: 'UNPAID' | 'PENDING_CONFIRMATION' | 'PAID' | 'REFUNDED'; paymentRef?: string; codConfirmed?: boolean }) =>
    request(`/api/admin/payments/${orderId}`, { method: 'PATCH', body }),
  updateVendor: (vendorId: string, body: { zoneId?: string; isOpen?: boolean }) =>
    request(`/api/admin/vendors/${vendorId}`, { method: 'PATCH', body }),
  users: (role?: UserRole) => request<AdminUserRow[]>(`/api/admin/users${role ? `?role=${role}` : ''}`),
  createUser: (body: {
    fullName: string;
    phone: string;
    email?: string | null;
    password: string;
    role: UserRole;
    isActive?: boolean;
    restaurantName?: string;
    zoneId?: string;
    vehicleType?: 'BODA_BODA' | 'BICYCLE' | 'ON_FOOT';
  }) => request<AdminUserRow>('/api/admin/users', { method: 'POST', body }),
  updateUser: (id: string, body: {
    fullName?: string;
    phone?: string;
    email?: string | null;
    password?: string;
    role?: UserRole;
    isActive?: boolean;
  }) => request<AdminUserRow>(`/api/admin/users/${id}`, { method: 'PATCH', body }),
  deleteUser: (id: string) =>
    request<{ id: string; deleted: boolean; deactivated?: boolean }>(`/api/admin/users/${id}`, { method: 'DELETE' }),
  setUserStatus: (id: string, isActive: boolean) =>
    request(`/api/admin/users/${id}/status`, { method: 'PATCH', body: { isActive } }),
  commissions: () => request<AdminCommissionRow[]>('/api/admin/commissions'),
  voidCommission: (id: string, voidReason: string) =>
    request(`/api/admin/commissions/${id}/void`, { method: 'PATCH', body: { voidReason } }),
  zones: () => request<CampusZone[]>('/api/admin/zones'),
  createZone: (body: { name: string; deliveryFeeTzs: number }) =>
    request<CampusZone>('/api/admin/zones', { method: 'POST', body }),
  updateZone: (id: string, body: Partial<Pick<CampusZone, 'name' | 'deliveryFeeTzs' | 'isActive'>>) =>
    request<CampusZone>(`/api/admin/zones/${id}`, { method: 'PATCH', body }),
  deleteZone: (id: string) =>
    request<{ id: string; deleted: boolean }>(`/api/admin/zones/${id}`, { method: 'DELETE' }),
  announcements: () => request<AdminAnnouncement[]>('/api/admin/announcements'),
  createAnnouncement: (body: { title: string; message: string; targetRole: 'ALL' | UserRole }) =>
    request<AdminAnnouncement>('/api/admin/announcements', { method: 'POST', body }),
  updateAnnouncement: (id: string, body: { title?: string; message?: string; status?: 'ACTIVE' | 'ARCHIVED' }) =>
    request<AdminAnnouncement>(`/api/admin/announcements/${id}`, { method: 'PATCH', body }),
  deleteAnnouncement: (id: string) =>
    request<{ id: string; deleted: boolean }>(`/api/admin/announcements/${id}`, { method: 'DELETE' }),
  tickets: () => request<SupportTicket[]>('/api/admin/tickets'),
  resolveTicket: (id: string, status: 'RESOLVED' | 'OPEN', resolutionNote?: string) =>
    request(`/api/admin/tickets/${id}/resolve`, { method: 'PATCH', body: { status, ...(resolutionNote ? { resolutionNote } : {}) } }),
  agents: () => request<AdminAgentsResponse>('/api/admin/referrals/agents'),
  setAgentApproval: (id: string, isApproved: boolean) =>
    request<{ id: string; code: string; isApproved: boolean }>(`/api/admin/referrals/agents/${id}/approve`, { method: 'PATCH', body: { isApproved } }),
  payouts: () => request<AdminPayout[]>('/api/admin/referrals/payouts'),
  updatePayout: (id: string, status: 'APPROVED' | 'PAID' | 'REJECTED', referenceNote?: string) =>
    request<AdminPayout>(`/api/admin/referrals/payouts/${id}`, { method: 'PATCH', body: { status, ...(referenceNote ? { referenceNote } : {}) } }),
  matureCommissions: () => request<{ maturedCount: number }>('/api/admin/referrals/mature', { method: 'POST' }),
  createAdmin: (body: { fullName: string; phone: string; email: string; password: string; role: 'ADMIN' | 'SUPER_ADMIN' }) =>
    request('/api/admin/admins', { method: 'POST', body }),
  changeRole: (id: string, role: UserRole) =>
    request(`/api/admin/admins/${id}/role`, { method: 'PATCH', body: { role } }),
  removeAdmin: (id: string) =>
    request(`/api/admin/admins/${id}`, { method: 'DELETE' }),
  settings: () => request<SystemSettings>('/api/admin/settings'),
  updateSettings: (body: Partial<Omit<SystemSettings, 'updatedAt'>>) =>
    request<SystemSettings>('/api/admin/settings', { method: 'PATCH', body }),
  auditLogs: () => request<AuditLogRow[]>('/api/admin/audit-logs'),

  // Vendor
  vendorSummary: () => request<VendorSummary>('/api/vendor/summary'),
  vendorOrders: () => request<{ vendor: { id: string; name: string; isOpen: boolean; description: string | null }; orders: VendorOrder[] }>('/api/vendor/orders'),
  vendorProfile: (body: { isOpen?: boolean; description?: string | null }) =>
    request('/api/vendor/profile', { method: 'PATCH', body }),
  vendorAccept: (id: string, prepTimeMinutes: number) =>
    request(`/api/vendor/orders/${id}/accept`, { method: 'PATCH', body: { prepTimeMinutes } }),
  vendorReject: (id: string, note?: string) =>
    request(`/api/vendor/orders/${id}/reject`, { method: 'PATCH', body: { ...(note ? { note } : {}) } }),
  vendorReady: (id: string) => request(`/api/vendor/orders/${id}/ready`, { method: 'PATCH' }),
  vendorHandoff: (id: string, pickupCode: string) =>
    request(`/api/vendor/orders/${id}/handoff`, { method: 'POST', body: { pickupCode } }),
  vendorMenu: () => request<VendorMenuItem[]>('/api/vendor/menu'),
  vendorCreateMenu: (body: { name: string; description?: string; priceTzs: number; discountPercent?: number; imageUrl?: string | null; category: string }) =>
    request<VendorMenuItem>('/api/vendor/menu', { method: 'POST', body }),
  vendorUpdateMenuItem: (itemId: string, body: Partial<Pick<VendorMenuItem, 'isAvailable' | 'priceTzs' | 'discountPercent' | 'imageUrl' | 'name' | 'description'>>) =>
    request<VendorMenuItem>(`/api/vendor/menu/${itemId}`, { method: 'PATCH', body }),
  vendorDeleteMenuItem: (itemId: string) =>
    request(`/api/vendor/menu/${itemId}`, { method: 'DELETE' }),

  // Account (all roles)
  getProfile: () => request<User>('/api/account/profile'),
  updateProfile: (body: { fullName?: string; email?: string | null; avatarUrl?: string | null }) =>
    request<User>('/api/account/profile', { method: 'PATCH', body }),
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
    syncServerClockFromResponse(response);
    const result = await response.json().catch(() => null) as Envelope<{ avatarUrl: string }> | null;
    if (!response.ok || !result?.success) {
      const message = result && !result.success ? result.error.message : undefined;
      handleAuthStatus('/api/account/avatar', response.status, message);
      throw new ApiError(message ?? 'Imeshindikana kupakia picha.', response.status);
    }
    return result.data;
  },
  async vendorUploadMenuImage(file: Blob): Promise<{ imageUrl: string }> {
    const headers = new Headers({ Accept: 'application/json', 'Content-Type': file.type || 'image/jpeg' });
    const token = getToken();
    if (token) headers.set('Authorization', `Bearer ${token}`);
    let response: Response;
    try {
      response = await fetch(`${baseUrl}/api/vendor/menu/image`, { method: 'POST', headers, body: file, cache: 'no-store' });
    } catch {
      throw new ApiError('Imeshindikana kuwasiliana na seva. Hakikisha mtandao unafanya kazi.', 0, 'NETWORK_ERROR');
    }
    syncServerClockFromResponse(response);
    const result = await response.json().catch(() => null) as Envelope<{ imageUrl: string }> | null;
    if (!response.ok || !result?.success) {
      const message = result && !result.success ? result.error.message : undefined;
      handleAuthStatus('/api/vendor/menu/image', response.status, message);
      throw new ApiError(message ?? 'Imeshindikana kupakia picha.', response.status);
    }
    return result.data;
  },
  accountNotifications: () => request<{ id: string; title: string; message: string; category: string; readAt: string | null; createdAt: string }[]>('/api/account/notifications'),
  async changePassword(body: { currentPassword?: string; newPassword: string }) {
    const data = await request<{ updated: boolean; authMethod: 'password'; accessToken: string }>(
      '/api/account/password',
      { method: 'POST', body },
    );
    if (data.accessToken) persistToken(data.accessToken);
    return data;
  },
  setPayoutPin: (body: { pin: string; currentPin?: string }) =>
    request<{ saved: boolean; hasPin: boolean; hasPayoutPin: boolean }>('/api/account/payout-pin', { method: 'POST', body }),
  verifyPayoutPin: (pin: string) =>
    request<{ verified: boolean }>('/api/account/payout-pin/verify', { method: 'POST', body: { pin } }),
  requestPinReset: () =>
    request<{ expiresInSeconds: number; resendInSeconds: number; maskedPhone: string }>('/api/auth/pin/reset/request', { method: 'POST' }),
  async confirmPinReset(body: { otp: string; newPin: string }) {
    const data = await request<{ ok: boolean; hasPin: boolean; hasPayoutPin: boolean; payoutBlockedUntil?: string; accessToken?: string }>('/api/auth/pin/reset/confirm', { method: 'POST', body });
    if (data.accessToken) persistToken(data.accessToken);
    return data;
  },
  verifySecret: (secret: string) =>
    request<{ ok: boolean; method: 'PIN' | 'PASSWORD' }>('/api/account/verify-secret', { method: 'POST', body: { secret } }),
  submitFeedback: (body: { category: string; message: string }) =>
    request('/api/account/feedback', { method: 'POST', body }),

  // Delivery Agent
  deliverySummary: () => request<DeliverySummary>('/api/delivery/summary'),
  deliveryOrders: () => request<{ isAvailable: boolean; hasActiveOrder?: boolean; available: DeliveryOrder[]; active: DeliveryOrder[] }>('/api/delivery/orders/available'),
  deliveryAvailability: (isAvailable: boolean) =>
    request<{ isAvailable: boolean }>('/api/delivery/availability', { method: 'PATCH', body: { isAvailable } }),
  deliveryClaim: (id: string) =>
    request<{ id: string; orderRef: string; status: OrderStatus; pickupCode: string | null }>(`/api/delivery/orders/${id}/claim`, { method: 'POST' }),
  deliveryReject: (id: string) =>
    request<{ id: string; orderRef: string; status: OrderStatus }>(`/api/delivery/orders/${id}/reject`, { method: 'POST' }),
  deliveryStart: (id: string) => request(`/api/delivery/orders/${id}/out-for-delivery`, { method: 'POST' }),
  deliveryComplete: (id: string, deliveryCode: string, codConfirmed: boolean) =>
    request<{ id: string; orderRef: string; status: OrderStatus; commissionAwardedTzs: number }>(
      `/api/delivery/orders/${id}/deliver`, { method: 'POST', body: { deliveryCode, codConfirmed } },
    ),
  deliveryIssue: (body: { orderId?: string; category: string; message: string }) =>
    request('/api/delivery/issues', { method: 'POST', body }),

  // Referral Agent
  referralMe: () => request<ReferralMeResponse>('/api/referrals/me'),
  referralApply: () => request('/api/referrals/apply', { method: 'POST' }),
  referralPayout: (body: { amountTzs: number; paymentNetwork: string; paymentPhone: string }) =>
    request('/api/referrals/payouts', { method: 'POST', body }),
};
