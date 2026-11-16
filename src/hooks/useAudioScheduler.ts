
'use client';

import { useEffect, useRef, useCallback } from 'react';
import type { AudioConfig } from '@/types/dashboard';
import { useAudioStore } from '@/stores/audioStore';

const useAudioScheduler = (
  audioConfig: AudioConfig | undefined,
  currentValue: string, // For announce on change
  geminiTtsAllowed: boolean
) => {
  const { playSound, speak } = useAudioStore();
  const lastAnnouncedValueRef = useRef<string | null>(null);
  const intervalTimerRef = useRef<NodeJS.Timeout | null>(null);
  const lastTriggeredTimestampRef = useRef<number>(0);
  const isInitialMountRef = useRef(true); // Ref to track initial mount

  const canAnnounceNow = useCallback((): boolean => {
    const { isAudioEnabled, isGloballyMuted } = useAudioStore.getState();
    if (!audioConfig?.enabled || !isAudioEnabled || isGloballyMuted) {
      return false;
    }

    const now = new Date();
    const activeDays = audioConfig.activeDays;
    if (activeDays && Array.isArray(activeDays) && activeDays.length > 0) {
      const currentDay = now.getDay();
      if (!activeDays.includes(currentDay)) {
        return false;
      }
    }

    if (audioConfig.activeStartTime && audioConfig.activeEndTime) {
      const [startH, startM] = audioConfig.activeStartTime.split(':').map(Number);
      const [endH, endM] = audioConfig.activeEndTime.split(':').map(Number);
      const currentTotalMinutes = now.getHours() * 60 + now.getMinutes();
      const startTotalMinutes = startH * 60 + startM;
      const endTotalMinutes = endH * 60 + endM;

      if (startTotalMinutes <= endTotalMinutes) {
        if (currentTotalMinutes < startTotalMinutes || currentTotalMinutes >= endTotalMinutes) {
          return false;
        }
      } else { // Overnight case
        if (currentTotalMinutes >= endTotalMinutes && currentTotalMinutes < startTotalMinutes) {
          return false;
        }
      }
    }

    return true;
  }, [audioConfig]);
  
  const triggerAnnouncement = useCallback(() => {
    if (!canAnnounceNow()) return;

    if (audioConfig?.mode === 'sound' && audioConfig.soundUrl) {
      playSound(audioConfig.soundUrl, audioConfig);
    } else if (audioConfig?.mode === 'tts' && audioConfig.ttsText) {
      speak(audioConfig.ttsText, geminiTtsAllowed, audioConfig);
    }
  }, [audioConfig, canAnnounceNow, playSound, speak, geminiTtsAllowed]);


  // --- Effect for "Announce on Value Change" ---
  useEffect(() => {
    if (!audioConfig?.enabled || !audioConfig.announceOnValueChange) {
      return;
    }

    // On the very first run, just establish the baseline value and do nothing.
    if (isInitialMountRef.current) {
      isInitialMountRef.current = false;
      lastAnnouncedValueRef.current = currentValue;
      return;
    }

    // On subsequent runs, if the value has changed, make the announcement.
    if (currentValue !== lastAnnouncedValueRef.current) {
      lastAnnouncedValueRef.current = currentValue;
      if (canAnnounceNow()) {
          speak(currentValue, geminiTtsAllowed, audioConfig);
      }
    }
  }, [currentValue, audioConfig, geminiTtsAllowed, speak, canAnnounceNow]);
  
  
  // --- Effect for Scheduled Interval Announcements ---
  useEffect(() => {
    if (intervalTimerRef.current) {
      clearInterval(intervalTimerRef.current);
    }

    if (!audioConfig?.enabled || audioConfig.announceOnValueChange) {
      return;
    }
    
    const { scheduleMode = 'interval', frequencyMinutes, onTheMinuteInterval } = audioConfig;
    const effectiveIntervalMinutes = scheduleMode === 'onThe' ? onTheMinuteInterval : frequencyMinutes;
    
    if (!effectiveIntervalMinutes || effectiveIntervalMinutes <= 0) {
      return;
    }

    const checkAndTrigger = () => {
        if (!canAnnounceNow()) return;

        const now = new Date();
        const currentMinute = now.getMinutes();
        
        // Don't fire multiple times in the same minute.
        const lastTriggerDate = new Date(lastTriggeredTimestampRef.current);
        const hasFiredThisMinute = lastTriggerDate.getHours() === now.getHours() && lastTriggerDate.getMinutes() === now.getMinutes();

        if (scheduleMode === 'onThe') {
            if (currentMinute % effectiveIntervalMinutes === 0 && !hasFiredThisMinute) {
                triggerAnnouncement();
                lastTriggeredTimestampRef.current = now.getTime();
            }
        } else { // 'interval' mode
            if (now.getTime() - lastTriggeredTimestampRef.current >= effectiveIntervalMinutes * 60 * 1000) {
                triggerAnnouncement();
                lastTriggeredTimestampRef.current = now.getTime();
            }
        }
    };
    
    intervalTimerRef.current = setInterval(checkAndTrigger, 20000); 

    return () => {
      if (intervalTimerRef.current) {
        clearInterval(intervalTimerRef.current);
      }
    };

  }, [audioConfig, canAnnounceNow, triggerAnnouncement]);

};

export { useAudioScheduler };
