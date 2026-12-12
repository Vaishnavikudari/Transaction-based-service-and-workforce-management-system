/**
 * Browser Geolocation Live Tracking Manager
 * Strictly handles real device GPS coordinate streaming and guaranteed tracking termination.
 * Never generates or sends fabricated/random coordinates when GPS is denied or unavailable.
 */

import { workerApiSendLocation } from './api.js';
import { workerStore } from './store.js';
import { showToast } from './toast.js';

class LocationTracker {
  constructor() {
    this.watchId = null;
    this.pollInterval = null;
    this.activeBookingId = null;
    this.lastPushedTime = 0;
    this.minPushIntervalMs = 5000; // Push coordinates every 5 seconds maximum to save battery/bandwidth
  }

  isTracking() {
    return this.watchId !== null;
  }

  // Start Live GPS Tracking for a specific booking
  startTracking(bookingId, onUpdateCallback = null, onErrorCallback = null) {
    if (this.isTracking()) {
      this.stopTracking();
    }

    if (!('geolocation' in navigator)) {
      const msg = 'Geolocation is not supported by this browser/device. Enable location services to use live tracking.';
      showToast(msg, 'warning', 'Location Unavailable');
      if (onErrorCallback) onErrorCallback(new Error(msg), msg);
      return false;
    }

    this.activeBookingId = bookingId;

    const geoOptions = {
      enableHighAccuracy: false,
      maximumAge: 3000,
      timeout: 10000
    };

    const handlePosition = async (pos) => {
      const lat = Number(pos.coords.latitude);
      const lng = Number(pos.coords.longitude);
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;

      const now = Date.now();
      workerStore.setTrackingState(true, { lat, lng });

      if (onUpdateCallback) {
        onUpdateCallback({ lat, lng, timestamp: pos.timestamp });
      }

      // Throttle API pushes to avoid excessive requests
      if (now - this.lastPushedTime >= this.minPushIntervalMs) {
        this.lastPushedTime = now;
        await workerApiSendLocation(this.activeBookingId, lat, lng);
      }
    };

    const handleError = (err) => {
      let userMsg = 'Location unavailable. Enable location permission to use live tracking.';
      if (err.code === err.PERMISSION_DENIED) {
        userMsg = 'Location permission denied. Please allow location access in browser settings to share live location.';
      } else if (err.code === err.POSITION_UNAVAILABLE) {
        userMsg = 'Location unavailable. GPS signal or location sensors are disabled.';
      } else if (err.code === err.TIMEOUT) {
        userMsg = 'Location request timed out. Enable location permission to use live tracking.';
      }

      // Halt tracking immediately on permission denied; never send fabricated coordinates
      if (err.code === err.PERMISSION_DENIED) {
        this.stopTracking();
        showToast(userMsg, 'warning', 'Location Unavailable');
      }
      if (onErrorCallback) onErrorCallback(err, userMsg);
    };

    // Initial position fetch
    navigator.geolocation.getCurrentPosition(handlePosition, handleError, geoOptions);

    // Continuous watch + periodic refresh while tracking is active
    this.watchId = navigator.geolocation.watchPosition(handlePosition, handleError, geoOptions);
    this.pollInterval = setInterval(() => {
      if (this.isTracking() && this.activeBookingId) {
        navigator.geolocation.getCurrentPosition(handlePosition, () => {}, geoOptions);
      }
    }, this.minPushIntervalMs + 250);

    workerStore.setTrackingState(true);
    return true;
  }

  // CRITICAL REQUIREMENT: Complete and definitive tracking halt
  stopTracking() {
    if (this.pollInterval !== null) {
      clearInterval(this.pollInterval);
      this.pollInterval = null;
    }
    if (this.watchId !== null) {
      navigator.geolocation.clearWatch(this.watchId);
      this.watchId = null;
    }

    this.activeBookingId = null;
    this.lastPushedTime = 0;

    workerStore.setTrackingState(false, null);
  }
}

export const locationTracker = new LocationTracker();
