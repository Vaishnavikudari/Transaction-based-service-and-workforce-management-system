// Central Reactive State Store for Customer Portal
export const store = {
  state: {
    currentCustomer: null,
    activeTab: 'services', // 'services', 'bookings', 'reviews', 'profile'
    categories: [],
    selectedCategory: null,
    selectedService: null,
    customDescription: '',
    selectedDate: new Date(Date.now() + 86400000).toISOString().split('T')[0], // default tomorrow
    selectedSlot: '09:00 AM – 11:00 AM',
    availableOwners: [],
    bookings: [],
    reviewsData: {
      pending: [],
      submitted: []
    },
    loading: false
  },

  listeners: [],

  subscribe(listener) {
    this.listeners.push(listener);
    return () => {
      this.listeners = this.listeners.filter(l => l !== listener);
    };
  },

  notify() {
    this.listeners.forEach(listener => listener(this.state));
  },

  init() {
    try {
      const saved = localStorage.getItem('swm_customer_session');
      if (saved) {
        this.state.currentCustomer = JSON.parse(saved);
      }
    } catch (e) {
      console.error('Failed to parse customer session', e);
    }
  },

  setCustomer(customer) {
    this.state.currentCustomer = customer;
    if (customer) {
      localStorage.setItem('swm_customer_session', JSON.stringify(customer));
    } else {
      localStorage.removeItem('swm_customer_session');
    }
    this.notify();
  },

  setActiveTab(tab) {
    this.state.activeTab = tab;
    this.notify();
  },

  setCategory(category) {
    this.state.selectedCategory = category;
    this.state.selectedService = null;
    this.notify();
  },

  setService(service) {
    this.state.selectedService = service;
    this.notify();
  },

  setSchedule(date, slot) {
    this.state.selectedDate = date;
    this.state.selectedSlot = slot;
    this.notify();
  },

  setAvailableOwners(owners) {
    this.state.availableOwners = owners;
    this.notify();
  },

  setBookings(bookings) {
    this.state.bookings = bookings;
    this.notify();
  },

  setReviewsData(data) {
    this.state.reviewsData = data;
    this.notify();
  },

  setLoading(val) {
    this.state.loading = val;
    this.notify();
  },

  logout() {
    this.state.currentCustomer = null;
    this.state.activeTab = 'services';
    this.state.selectedCategory = null;
    this.state.selectedService = null;
    this.state.customDescription = '';
    this.state.availableOwners = [];
    this.state.bookings = [];
    localStorage.removeItem('swm_customer_session');
    this.notify();
  }
};
