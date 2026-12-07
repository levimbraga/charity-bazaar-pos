// Beeps generated with the Web Audio API: no audio files, nothing to download.

type Tone = { frequency: number; durationMs: number; delayMs: number };

const SUCCESS: Tone[] = [{ frequency: 1000, durationMs: 80, delayMs: 0 }];
const ERROR: Tone[] = [
  { frequency: 300, durationMs: 200, delayMs: 0 },
  { frequency: 300, durationMs: 200, delayMs: 260 },
];
const SALE_DONE: Tone[] = [
  { frequency: 880, durationMs: 110, delayMs: 0 },
  { frequency: 1320, durationMs: 160, delayMs: 120 },
];

let context: AudioContext | null = null;
let enabled = true;

/**
 * Browsers only allow audio after a user gesture. Call from the first
 * pointer/key event; it is cheap to call again.
 */
export function unlockAudio(): void {
  if (typeof AudioContext === 'undefined') return;
  try {
    context ??= new AudioContext();
    if (context.state === 'suspended') void context.resume();
  } catch (error) {
    console.error('Audio unavailable', error);
  }
}

export function setAudioEnabled(value: boolean): void {
  enabled = value;
}

function play(tones: Tone[]): void {
  if (!enabled || !context || context.state !== 'running') return;
  const start = context.currentTime;
  for (const tone of tones) {
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    const from = start + tone.delayMs / 1000;
    const to = from + tone.durationMs / 1000;
    oscillator.type = 'square';
    oscillator.frequency.value = tone.frequency;
    gain.gain.setValueAtTime(0.0001, from);
    gain.gain.exponentialRampToValueAtTime(0.2, from + 0.005);
    gain.gain.exponentialRampToValueAtTime(0.0001, to);
    oscillator.connect(gain).connect(context.destination);
    oscillator.start(from);
    oscillator.stop(to + 0.01);
  }
}

/** Item added: one short high beep. */
export const beepSuccess = () => play(SUCCESS);
/** Label not recognised: two low beeps. */
export const beepError = () => play(ERROR);
/** Sale recorded: two rising notes. */
export const beepSaleDone = () => play(SALE_DONE);
