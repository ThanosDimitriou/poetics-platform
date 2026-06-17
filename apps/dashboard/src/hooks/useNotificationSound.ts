import { useCallback, useRef } from 'react';

export function useNotificationSound() {
  const audioContextRef = useRef<AudioContext | null>(null);

  const playAlertSound = useCallback(() => {
    try {
      // Create or reuse AudioContext
      if (!audioContextRef.current) {
        audioContextRef.current = new AudioContext();
      }
      const ctx = audioContextRef.current;

      // Resume context if suspended (browser autoplay policy)
      if (ctx.state === 'suspended') {
        ctx.resume();
      }

      const now = ctx.currentTime;

      // Create oscillator for alert tone
      const oscillator = ctx.createOscillator();
      const gainNode = ctx.createGain();

      oscillator.connect(gainNode);
      gainNode.connect(ctx.destination);

      // Alert sound: two-tone beep pattern
      oscillator.type = 'sine';
      oscillator.frequency.setValueAtTime(880, now); // A5
      oscillator.frequency.setValueAtTime(660, now + 0.15); // E5
      oscillator.frequency.setValueAtTime(880, now + 0.3); // A5

      // Volume envelope
      gainNode.gain.setValueAtTime(0, now);
      gainNode.gain.linearRampToValueAtTime(0.3, now + 0.02);
      gainNode.gain.setValueAtTime(0.3, now + 0.12);
      gainNode.gain.linearRampToValueAtTime(0, now + 0.15);
      gainNode.gain.setValueAtTime(0, now + 0.15);
      gainNode.gain.linearRampToValueAtTime(0.3, now + 0.17);
      gainNode.gain.setValueAtTime(0.3, now + 0.27);
      gainNode.gain.linearRampToValueAtTime(0, now + 0.3);
      gainNode.gain.setValueAtTime(0, now + 0.3);
      gainNode.gain.linearRampToValueAtTime(0.3, now + 0.32);
      gainNode.gain.setValueAtTime(0.3, now + 0.42);
      gainNode.gain.linearRampToValueAtTime(0, now + 0.45);

      oscillator.start(now);
      oscillator.stop(now + 0.5);
    } catch (error) {
      console.error('Error playing notification sound:', error);
    }
  }, []);

  return { playAlertSound };
}
