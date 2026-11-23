import './services/pdfPolyfills';
import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import './index.css';

const winRef = window as unknown as {
  desktopPdfBridge?: unknown;
  Capacitor?: { isNativePlatform?: () => boolean };
};

const isElectronEnv =
  Boolean(winRef.desktopPdfBridge) ||
  (typeof navigator !== 'undefined' && /Electron\//i.test(navigator.userAgent));
const isCapacitorNative = Boolean(winRef.Capacitor?.isNativePlatform?.());

if (isElectronEnv || isCapacitorNative) {
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker
      .getRegistrations()
      .then((regs) => Promise.all(regs.map((r) => r.unregister())))
      .catch(() => {});
  }
} else {
  registerSW({ immediate: true });
}

createRoot(document.getElementById('root')!).render(<App />);
