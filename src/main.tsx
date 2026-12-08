import './services/pdfPolyfills';
import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import { AppErrorBoundary } from './components/AppErrorBoundary.tsx';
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

if (typeof window !== 'undefined') {
  window.addEventListener('unhandledrejection', (event) => {
    const reason = event.reason;
    const msg = reason instanceof Error ? reason.message : String(reason || '');
    if (/RenderingCancelledException/i.test(msg)) {
      event.preventDefault();
      return;
    }
    console.error('Unhandled async rejection:', reason);
  });
}

const rootEl = document.getElementById('root');
if (rootEl) {
  createRoot(rootEl).render(
    <AppErrorBoundary>
      <App />
    </AppErrorBoundary>
  );
}
