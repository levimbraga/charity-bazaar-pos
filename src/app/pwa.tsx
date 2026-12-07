import { useRegisterSW } from 'virtual:pwa-register/react';

/**
 * Service worker registration with registerType 'prompt': a new version only
 * takes over when the operator clicks "Atualizar agora" (never mid-sale).
 */
export function usePwaUpdate() {
  const {
    needRefresh: [needRefresh],
    updateServiceWorker,
  } = useRegisterSW({
    onRegisterError(error) {
      console.error('Service worker registration failed', error);
    },
  });
  return { needRefresh, update: () => updateServiceWorker(true) };
}
