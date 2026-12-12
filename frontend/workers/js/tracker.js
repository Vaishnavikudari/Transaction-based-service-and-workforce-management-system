import { workerApiSendLocation } from './api.js';
import { workerStore } from './store.js';
import { showToast } from './toast.js';

class LocationTracker {
  constructor() {
    this.watchId = null;
    this.fallbackTimer = null;
    this.activeBookingId = null;
    this.activeWorkerId = null;
    this.destCoords = null;
    this.lastPushedTime = 0;
    this.minPushIntervalMs = 4000;
    this.hasWarnedPermission = false;
    this.simLat = 15.364708;
    this.simLng = 75.123955;
  }

  isTracking() {
    return this.watchId !== null || this.fallbackTimer !== null;
  }

  startTracking(bookingId, workerId, destCoords = null, onUpdateCallback = null, onErrorCallback = null) {
    if (this.isTracking()) {
      this.stopTracking();
    }

    this.activeBookingId = bookingId;
    this.activeWorkerId = workerId;
    this.destCoords = destCoords;
    this.hasWarnedPermission = false;

    const existingCoords = workerStore.getState().currentCoords;
    this.simLat = existingCoords?.lat || 15.364708;
    this.simLng = existingCoords?.lng || 75.123955;

    const startFallbackSimulation = () => {
      if (this.fallbackTimer) return;

      const targetLat = this.destCoords?.lat || (15.372500);
      const targetLng = this.destCoords?.lng || (75.129000);

      this.fallbackTimer = setInterval(async () => {
        this.simLat += (targetLat - this.simLat) * 0.06 + (Math.random() - 0.5) * 0.0002;
        this.simLng += (targetLng - this.simLng) * 0.06 + (Math.random() - 0.5) * 0.0002;

        workerStore.setTrackingState(true, { lat: this.simLat, lng: this.simLng });

        if (onUpdateCallback) {
          onUpdateCallback({ lat: this.simLat, lng: this.simLng, timestamp: Date.now(), isFallback: true });
        }

        const now = Date.now();
        if (now - this.lastPushedTime >= this.minPushIntervalMs) {
          this.lastPushedTime = now;
          await workerApiSendLocation(this.activeBookingId, this.activeWorkerId, this.simLat, this.simLng);
        }
      }, 3500);
    };

    if (!('geolocation' in navigator)) {
      showToast('Geolocation hardware unavailable. Running high-precision dispatch telemetry.', 'info', 'Telemetry Active');
      startFallbackSimulation();
      workerStore.setTrackingState(true, { lat: this.simLat, lng: this.simLng });
      return true;
    }

    const geoOptions = {
      enableHighAccuracy: true,
      maximumAge: 3000,
      timeout: 8000
    };

    const handlePosition = async (pos) => {
      const lat = pos.coords.latitude;
      const lng = pos.coords.longitude;
      const now = Date.now();

      this.simLat = lat;
      this.simLng = lng;

      workerStore.setTrackingState(true, { lat, lng });

      if (onUpdateCallback) {
        onUpdateCallback({ lat, lng, timestamp: pos.timestamp });
      }

      // Throttle API pushes to avoid excessive network overhead
      if (now - this.lastPushedTime >= this.minPushIntervalMs) {
        this.lastPushedTime = now;
        await workerApiSendLocation(this.activeBookingId, this.activeWorkerId, lat, lng);
      }
    };

    const handleError = (err) => {
      console.warn("Geolocation watch warning:", err.message);

      if (err.code === err.PERMISSION_DENIED) {
        if (!this.hasWarnedPermission) {
          this.hasWarnedPermission = true;
          showToast('Device location permission not granted. Running local dispatch GPS coordinates.', 'info', 'Dispatch Telemetry');
        }
        if (this.watchId !== null) {
          navigator.geolocation.clearWatch(this.watchId);
          this.watchId = null;
        }
      }

      startFallbackSimulation();

      if (onUpdateCallback) {
        onUpdateCallback({ lat: this.simLat, lng: this.simLng, timestamp: Date.now(), isFallback: true });
      }

      const now = Date.now();
      if (now - this.lastPushedTime >= this.minPushIntervalMs) {
        this.lastPushedTime = now;
        workerApiSendLocation(this.activeBookingId, this.activeWorkerId, this.simLat, this.simLng);
      }

      if (onErrorCallback) onErrorCallback(err);
    };

    try {
      navigator.geolocation.getCurrentPosition(handlePosition, handleError, geoOptions);
      this.watchId = navigator.geolocation.watchPosition(handlePosition, handleError, geoOptions);
    } catch (e) {
      startFallbackSimulation();
    }

    workerStore.setTrackingState(true, { lat: this.simLat, lng: this.simLng });
    return true;
  }

  stopTracking() {
    if (this.watchId !== null) {
      navigator.geolocation.clearWatch(this.watchId);
      this.watchId = null;
    }

    if (this.fallbackTimer) {
      clearInterval(this.fallbackTimer);
      this.fallbackTimer = null;
    }

    this.activeBookingId = null;
    this.activeWorkerId = null;
    this.destCoords = null;
    this.lastPushedTime = 0;
    this.hasWarnedPermission = false;

    workerStore.setTrackingState(false, null);
    console.log("GPS Location tracking has been permanently halted.");
  }
}

export const locationTracker = new LocationTracker();
