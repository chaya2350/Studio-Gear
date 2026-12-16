import { Injectable, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';

@Injectable({ providedIn: 'root' })
export class PushNotificationService {
  private readonly base = 'http://localhost:3000/api/push';
  
  supported = signal(false);
  permission = signal<NotificationPermission>('default');
  subscribed = signal(false);
  preferences = signal<any>(null);

  constructor(private http: HttpClient) {
    this.checkSupport();
  }

  private checkSupport() {
    this.supported.set('serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window);
    if (this.supported()) {
      this.permission.set(Notification.permission);
    }
  }

  async initialize() {
    if (!this.supported()) return;

    try {
      // Register service worker
      const registration = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
      await navigator.serviceWorker.ready;

      // Check if already subscribed
      const existing = await registration.pushManager.getSubscription();
      this.subscribed.set(!!existing);

      // Load preferences
      await this.loadPreferences();
    } catch (error) {
      console.error('Push notification initialization failed:', error);
    }
  }

  async requestPermission(): Promise<boolean> {
    if (!this.supported()) return false;
    
    const permission = await Notification.requestPermission();
    this.permission.set(permission);
    return permission === 'granted';
  }

  async subscribe(): Promise<boolean> {
    if (!this.supported()) return false;

    try {
      // Request permission first
      const granted = await this.requestPermission();
      if (!granted) return false;

      // Get VAPID public key
      const { publicKey } = await firstValueFrom(
        this.http.get<{ publicKey: string }>(`${this.base}/vapid-public-key`)
      );

      // Subscribe to push
      const registration = await navigator.serviceWorker.ready;
      const subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: this.urlBase64ToUint8Array(publicKey).buffer as ArrayBuffer
      });

      // Send subscription to server
      await firstValueFrom(
        this.http.post(`${this.base}/subscribe`, subscription.toJSON())
      );

      this.subscribed.set(true);
      return true;
    } catch (error) {
      console.error('Push subscription failed:', error);
      return false;
    }
  }

  async unsubscribe(): Promise<boolean> {
    if (!this.supported()) return false;

    try {
      const registration = await navigator.serviceWorker.ready;
      const subscription = await registration.pushManager.getSubscription();
      
      if (subscription) {
        await subscription.unsubscribe();
        await firstValueFrom(
          this.http.post(`${this.base}/unsubscribe`, { endpoint: subscription.endpoint })
        );
      }

      this.subscribed.set(false);
      return true;
    } catch (error) {
      console.error('Push unsubscribe failed:', error);
      return false;
    }
  }

  async loadPreferences() {
    try {
      const prefs = await firstValueFrom(this.http.get(`${this.base}/preferences`));
      this.preferences.set(prefs);
    } catch (error) {
      console.error('Failed to load notification preferences:', error);
    }
  }

  async updatePreferences(updates: any) {
    try {
      const prefs = await firstValueFrom(
        this.http.put(`${this.base}/preferences`, updates)
      );
      this.preferences.set(prefs);
      return prefs;
    } catch (error) {
      console.error('Failed to update preferences:', error);
      throw error;
    }
  }

  async getLog(limit = 50) {
    return firstValueFrom(this.http.get<any[]>(`${this.base}/log?limit=${limit}`));
  }

  async markAsRead(id: number) {
    return firstValueFrom(this.http.post(`${this.base}/log/${id}/read`, {}));
  }

  async getUnreadCount() {
    return firstValueFrom(this.http.get<{ count: number }>(`${this.base}/unread-count`));
  }

  async sendTestNotification() {
    return firstValueFrom(this.http.post(`${this.base}/test`, {}));
  }

  private urlBase64ToUint8Array(base64String: string): Uint8Array {
    const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
    const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
    const rawData = window.atob(base64);
    const outputArray = new Uint8Array(rawData.length);
    for (let i = 0; i < rawData.length; ++i) {
      outputArray[i] = rawData.charCodeAt(i);
    }
    return outputArray;
  }
}
