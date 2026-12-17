const API_BASE = 'http://localhost:5000/api/customer';

function getCustomerToken() {
  try {
    const raw = localStorage.getItem('swm_customer_session');
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed?.token || null;
  } catch {
    return null;
  }
}

async function request(endpoint, options = {}) {
  const url = `${API_BASE}${endpoint}`;
  const token = getCustomerToken();
  const headers = {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(options.headers || {})
  };

  try {
    const res = await fetch(url, { ...options, headers });
    if (res.status === 401 && !endpoint.startsWith('/login') && !endpoint.startsWith('/register')) {
      window.dispatchEvent(new CustomEvent('customer:unauthorized'));
    }
    const data = await res.json().catch(() => null);
    if (res.status === 401 && (data?.message?.includes('token') || data?.message?.includes('expired') || data?.message?.includes('Authentication'))) {
      window.dispatchEvent(new CustomEvent('swm_auth_expired', { detail: data }));
    }
    if (!data) {
      return {
        success: false,
        message: `Server returned HTTP ${res.status}.`
      };
    }
    return data;
  } catch (error) {
    console.error(`API Error on ${endpoint}:`, error);
    return {
      success: false,
      message: 'Network connection failed. Please ensure the backend server is running.'
    };
  }
}

export const customerApi = {
  register: (payload) => request('/register', {
    method: 'POST',
    body: JSON.stringify(payload)
  }),

  login: (payload) => request('/login', {
    method: 'POST',
    body: JSON.stringify(payload)
  }),

  listCustomers: () => request('/list'),

  getProfile: (customerId) => request(`/profile?customer_id=${encodeURIComponent(customerId)}`),

  updateProfile: (payload) => request('/profile', {
    method: 'PUT',
    body: JSON.stringify(payload)
  }),

  getCategories: () => request('/categories'),

  getAvailableOwners: (params) => {
    const q = new URLSearchParams();
    if (params.category) q.append('category', params.category);
    if (params.service_name) q.append('service_name', params.service_name);
    if (params.date) q.append('date', params.date);
    if (params.slot) q.append('slot', params.slot);
    return request(`/available-owners?${q.toString()}`);
  },

  createBooking: (payload) => request('/bookings', {
    method: 'POST',
    body: JSON.stringify(payload)
  }),

  getBookings: (customerId) => request(`/bookings?customer_id=${encodeURIComponent(customerId)}`),

  cancelBooking: (bookingId) => request(`/bookings/${encodeURIComponent(bookingId)}/cancel`, {
    method: 'POST'
  }),

  processPayment: (bookingId, payload) => request(`/bookings/${encodeURIComponent(bookingId)}/payment`, {
    method: 'POST',
    body: JSON.stringify(payload)
  }),

  getPayment: (bookingId) => request(`/bookings/${encodeURIComponent(bookingId)}/payment`),

  getReviews: (customerId) => request(`/reviews?customer_id=${encodeURIComponent(customerId)}`),

  submitReview: (payload) => request('/reviews', {
    method: 'POST',
    body: JSON.stringify(payload)
  }),

  // Live Worker Tracking (shared worker location endpoint, customer-scoped by JWT)
  getToken: () => getCustomerToken(),

  getBookingLocation: async (bookingId) => {
    const token = getCustomerToken();
    try {
      const res = await fetch(`http://localhost:5000/api/worker/assignments/${encodeURIComponent(bookingId)}/location`, {
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {})
        }
      });
      if (res.status === 401) {
        window.dispatchEvent(new CustomEvent('customer:unauthorized'));
      }
      return await res.json();
    } catch (error) {
      console.error('Error fetching worker location:', error);
      return { success: false, message: 'Unable to retrieve live worker location.' };
    }
  }
};
