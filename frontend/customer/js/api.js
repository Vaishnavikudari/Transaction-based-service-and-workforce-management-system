const API_BASE = 'http://localhost:5000/api/customer';

async function request(endpoint, options = {}) {
  const url = `${API_BASE}${endpoint}`;

  let token = null;
  try {
    const raw = localStorage.getItem('swm_customer_session');
    if (raw) {
      const parsed = JSON.parse(raw);
      token = parsed.token;
    }
  } catch (e) {}

  const headers = {
    'Content-Type': 'application/json',
    ...(token ? { 'Authorization': `Bearer ${token}` } : {}),
    ...(options.headers || {})
  };

  try {
    const res = await fetch(url, { ...options, headers });
    const data = await res.json();
    if (res.status === 401 && (data?.message?.includes('token') || data?.message?.includes('expired') || data?.message?.includes('Authentication'))) {
      window.dispatchEvent(new CustomEvent('swm_auth_expired', { detail: data }));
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

  getReviews: (customerId) => request(`/reviews?customer_id=${encodeURIComponent(customerId)}`),

  submitReview: (payload) => request('/reviews', {
    method: 'POST',
    body: JSON.stringify(payload)
  })
};
