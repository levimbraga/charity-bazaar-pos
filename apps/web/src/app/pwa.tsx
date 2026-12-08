import { useRegisterSW } from 'virtual:pwa-register/react';
import { leaveOnPurpose } from '../lib/leaving';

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
  return {
    needRefresh,
    update: () => {
      leaveOnPurpose();
      return updateServiceWorker(true);
    },
  };
}
