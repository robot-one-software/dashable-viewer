
'use client';

import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import { speakText } from '@/ai/flows/tts-flow';
import { useAppConfigStore } from './appConfigStore';
import type { AudioConfig } from '@/types/dashboard';

export type TtsProvider = 'browser' | 'gemini';

interface AudioState {
  isAudioEnabled: boolean;
  clickSoundsEnabled: boolean; // NEW: Separate control for UI click sounds
  isTTSLoading: boolean;
  ttsError: string | null;
  volume: number; // 0 to 1
  ttsProvider: TtsProvider;
  isGloballyMuted: boolean; // New state to control audio output
  toggleAudioEnabled: () => void;
  toggleClickSoundsEnabled: () => void; // NEW
  setVolume: (volume: number) => void;
  setTtsProvider: (provider: TtsProvider) => void;
  setGloballyMuted: (muted: boolean) => void; // New action
  playSound: (soundUrl: string, audioConfig?: AudioConfig) => void;
  speak: (text: string, geminiAllowed?: boolean, audioConfig?: AudioConfig) => Promise<void>;
  _setTTSLoading: (isLoading: boolean) => void;
  _setTTSError: (error: string | null) => void;
}

const audioContext = typeof window !== 'undefined' ? new (window.AudioContext || (window as any).webkitAudioContext)() : null;

if (typeof window !== 'undefined' && audioContext?.state === 'suspended') {
  const unlockAudio = () => {
    if (audioContext?.state === 'suspended') {
      audioContext.resume();
      const buffer = audioContext.createBuffer(1, 1, 22050);
      const source = audioContext.createBufferSource();
      source.buffer = buffer;
      source.connect(audioContext.destination);
      source.start(0);
      console.log('[AudioStore] AudioContext unlocked by user interaction.');
    }
    document.removeEventListener('click', unlockAudio);
    document.removeEventListener('touchend', unlockAudio);
  };
  document.addEventListener('click', unlockAudio);
  document.addEventListener('touchend', unlockAudio);
}


export const useAudioStore = create<AudioState>()(
  persist(
    (set, get) => ({
      isAudioEnabled: true,
      clickSoundsEnabled: false, // OFF by default
      isTTSLoading: false,
      ttsError: null,
      volume: 0.8,
      ttsProvider: 'browser',
      isGloballyMuted: true, // Start muted by default

      toggleAudioEnabled: () => set(state => ({ isAudioEnabled: !state.isAudioEnabled })),
      toggleClickSoundsEnabled: () => set(state => ({ clickSoundsEnabled: !state.clickSoundsEnabled })),
      setVolume: (newVolume) => {
        if (newVolume >= 0 && newVolume <= 1) {
          set({ volume: newVolume });
        }
      },
      setTtsProvider: (provider) => {
        const synth = typeof window !== 'undefined' ? window.speechSynthesis : null;
        if (synth?.speaking) {
          synth.cancel();
        }
        set({ ttsProvider: provider });
      },
      setGloballyMuted: (muted) => set({ isGloballyMuted: muted }),

      playSound: (soundUrl, audioConfig) => {
        if (!get().isAudioEnabled || get().isGloballyMuted || !audioContext) return;

        // Native Bridge Check
        if (typeof window !== 'undefined' && (window as any).DashableMobile && (window as any).DashableMobile.playSound) {
          (window as any).DashableMobile.playSound(soundUrl);
          return;
        }

        const audio = new Audio(soundUrl);
        const volumeToUse = audioConfig?.volumeMode === 'custom' && audioConfig.customVolume !== undefined
          ? audioConfig.customVolume
          : get().volume;
        audio.volume = volumeToUse;
        audio.play().catch(e => console.error("Error playing sound:", e));
      },

      speak: async (text, geminiAllowed, audioConfig) => {
        const { isAudioEnabled, volume, ttsProvider, isGloballyMuted } = get();
        if (!isAudioEnabled || isGloballyMuted) return;

        // Native Bridge Check (Priority over everything else for TTS)
        if (typeof window !== 'undefined' && (window as any).DashableMobile && (window as any).DashableMobile.speak) {
          (window as any).DashableMobile.speak(text);
          return;
        }

        if (audioContext && audioContext.state === 'suspended') {
          console.warn("[AudioStore] Audio playback is suspended. A user interaction (like a click) is required to enable audio.");
          return;
        }

        const volumeToUse = audioConfig?.volumeMode === 'custom' && audioConfig.customVolume !== undefined
          ? audioConfig.customVolume
          : volume;

        // Determine which provider to use. 'geminiAllowed' is the permission check.
        const useGemini = ttsProvider === 'gemini' && (geminiAllowed ?? useAppConfigStore.getState().userLimits.geminiTtsEnabled);

        if (useGemini) {
          if (!audioContext) return;
          set({ isTTSLoading: true, ttsError: null });
          try {
            const result = await speakText({ text });
            if (result && result.audioDataUri) {
              const audio = new Audio(result.audioDataUri);
              audio.volume = volumeToUse;
              audio.play().catch(e => {
                console.error("Error playing TTS audio:", e);
                get()._setTTSError('Failed to play audio.');
              });
            } else {
              throw new Error('No audio data received from TTS service.');
            }
          } catch (error) {
            console.error("Error with TTS service:", error);
            get()._setTTSError((error as Error).message || 'An unknown TTS error occurred.');
          } finally {
            set({ isTTSLoading: false });
          }
        } else { // Fallback to browser TTS
          const synth = typeof window !== 'undefined' ? window.speechSynthesis : null;
          if (!synth) {
            console.warn("Browser speech synthesis is not available.");
            get()._setTTSError('Browser speech synthesis is not supported.');
            return;
          }
          if (synth.speaking) {
            synth.cancel();
          }
          try {
            const utterance = new SpeechSynthesisUtterance(text);
            utterance.volume = volumeToUse;
            synth.speak(utterance);
          } catch (e) {
            console.error("Browser TTS error:", e);
            get()._setTTSError('Browser speech synthesis failed.');
          }
        }
      },

      _setTTSLoading: (isLoading: boolean) => set({ isTTSLoading: isLoading }),
      _setTTSError: (error: string | null) => set({ ttsError: error }),
    }),
    {
      name: 'dashable-audio-settings',
      storage: createJSONStorage(() => localStorage),
      partialize: (state) => ({
        isAudioEnabled: state.isAudioEnabled,
        clickSoundsEnabled: state.clickSoundsEnabled,
        volume: state.volume,
        ttsProvider: state.ttsProvider,
      }),
    }
  )
);
