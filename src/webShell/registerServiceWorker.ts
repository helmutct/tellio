import { Capacitor } from '@capacitor/core';

let registered = false;

export function registerWebServiceWorker() {
  if (registered || __TELLIO_PLATFORM__ !== 'web' || !('serviceWorker' in navigator) || Capacitor.isNativePlatform()) return; // no APK ele serviria a versão anterior
  registered = true;
  const register = () => {
    void navigator.serviceWorker.register('/sw.js').catch((error) => {
      console.warn('service worker registration failed', error);
    });
  };
  if (document.readyState === 'complete') register();
  else window.addEventListener('load', register, { once: true });
}
