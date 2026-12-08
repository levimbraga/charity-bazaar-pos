import { useEffect } from 'react';
import { beepError, beepSaleDone, beepSuccess, setAudioEnabled, unlockAudio } from '../lib/audio';
import { useAppSettings } from './useAppSettings';

/**
 * Keeps the audio module in sync with the "som" setting and unlocks the
 * AudioContext on the first user interaction (browser autoplay policy).
 */
export function useAudioSetup(): void {
  const settings = useAppSettings();
  const enabled = settings?.soundEnabled ?? true;

  useEffect(() => {
    setAudioEnabled(enabled);
  }, [enabled]);

  useEffect(() => {
    const unlock = () => unlockAudio();
    window.addEventListener('pointerdown', unlock);
    window.addEventListener('keydown', unlock);
    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
  }, []);
}

const beeps = { success: beepSuccess, error: beepError, saleDone: beepSaleDone };

export function useBeep() {
  return beeps;
}
