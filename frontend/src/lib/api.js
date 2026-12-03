const API_BASE_URL = import.meta.env.VITE_API_URL || 'http://localhost:3000';

async function apiRequest(path, { method = 'GET', body, token } = {}) {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });

  const payload = response.status === 204 ? null : await response.json().catch(() => null);

  if (!response.ok) {
    throw new Error(payload?.error || 'Something went wrong. Please try again.');
  }

  return payload;
}

export const authApi = {
  signUp: (payload) => apiRequest('/api/auth/signup', { method: 'POST', body: payload }),
  login: (payload) => apiRequest('/api/auth/login', { method: 'POST', body: payload }),
  requestPasswordReset: (payload) => apiRequest('/api/auth/password-reset', { method: 'POST', body: payload }),
};

export const notificationsApi = {
  getVapidPublicKey: () => apiRequest('/api/notifications/vapid-public-key'),
  saveSubscription: (token, subscription) =>
    apiRequest('/api/notifications/subscriptions', { method: 'POST', token, body: subscription }),
  removeSubscription: (token, endpoint) =>
    apiRequest('/api/notifications/subscriptions', { method: 'DELETE', token, body: { endpoint } }),
  sendTest: (token) => apiRequest('/api/notifications/test', { method: 'POST', token }),
};
