import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import './index.css';
import { applyTheme, loadTheme } from './config/themes';

// Aplica a cor salva antes de desenhar a tela (sem piscar a cor padrão).
applyTheme(loadTheme());

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  let reloading = false;
  const hadController = Boolean(navigator.serviceWorker.controller);

  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController || reloading) return;
    reloading = true;
    window.location.reload();
  });

  registerSW({
    immediate: true,
    onNeedRefresh() {
      // Nova versão publicada: troca o service worker na hora; o
      // 'controllerchange' acima recarrega a página com o código novo.
      navigator.serviceWorker.getRegistration()
        .then((reg) => reg?.waiting?.postMessage({ type: 'SKIP_WAITING' }))
        .catch(() => {});
    },
    onRegisteredSW(_swUrl, registration) {
      if (!registration) return;
      const checkForUpdate = () => registration.update().catch(() => {});
      checkForUpdate();
      // Não deixa o PWA preso numa versão antiga: procura atualização
      // a cada minuto e sempre que o app volta para a tela.
      window.setInterval(checkForUpdate, 60 * 1000);
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') checkForUpdate();
      });
      window.addEventListener('focus', checkForUpdate);
    },
    onRegisterError(err) {
      console.warn('PWA Service Worker registration skipped:', err);
    }
  });
}

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <App />
  </ErrorBoundary>
);


