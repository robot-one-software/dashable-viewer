
/**
 * Simple sound utility for UI feedback.
 * Uses the Native Bridge if available, otherwise falls back to HTML5 Audio.
 */

import { useAudioStore } from '@/stores/audioStore';

// Short "click" sound (Base64 MP3) - minimal pop/click
const CLICK_SOUND_BASE64 = 'data:audio/mp3;base64,SUQzBAAAAAAAI1RTU0UAAAAPAAADTGF2ZjU4LjI5LjEwMAAAAAAAAAAAAAAA//oeMAAAAAARDQAAAAORhAAAAAAAaQAAAAJoz/7/6NjAAAAAAAAAAAAAAP/oeMAAAAABjQAAAAAAAaQAAAACdGf/f/RsYAAAAAAAAAAAAAD/+h4wAAAAAHNAAAAAAABpAAAAAmjP/v/o2MAAAAAAAAAAAAAA//oeMAAAAAETQAAAAAAAGkAAAAAnRn/3/0bGAAAAAAAAAAAAAA//oeMAAAAABzQAAAAAAAaQAAAAJoz/7/6NjAAAAAAAAAAAAAAP/oeMAAAAAETQAAAAAAAGkAAAAAnRn/3/0bGAAAAAAAAAAAAAA//oeMAAAAABzQAAAAAAAaQAAAAJoz/7/6NjAAAAAAAAAAAAAAP/oeMAAAAAETQAAAAAAAGkAAAAAnRn/3/0bGAAAAAAAAAAAAAA//oeMAAAAABzQAAAAAAAaQAAAAJoz/7/6NjAAAAAAAAAAAAAAP/oeMAAAAAETQAAAAAAAGkAAAAAnRn/3/0bGAAAAAAAAAAAAAA//oeMAAAAABzQAAAAAAAaQAAAAJoz/7/6NjAAAAAAAAAAAAAAP/oeMAAAAAETQAAAAAAAGkAAAAAnRn/3/0bGAAAAAAAAAAAAAA//oeMAAAAABzQAAAAAAAaQAAAAJoz/7/6NjAAAAAAAAAAAAAAP/oeMAAAAAETQAAAAAAAGkAAAAAnRn/3/0bGAAAAAAAAAAAAAA//oeMAAAAABzQAAAAAAAaQAAAAJoz/7/6NjAAAAAAAAAAAAAAP/oeMAAAAAETQAAAAAAAGkAAAAAnRn/3/0bGAAAAAAAAAAAAAA//oeMAAAAABzQAAAAAAAaQAAAAJoz/7/6NjAAAAAAAAAAAAAAP/oeMAAAAAETQAAAAAAAGkAAAAAnRn/3/0bGAAAAAAAAAAAAAA//oeMAAAAABzQAAAAAAAaQAAAAJoz/7/6NjAAAAAAAAAAAAAAP/oeMAAAAAETQAAAAAAAGkAAAAAnRn/3/0bGAAAAAAAAAAAAAA//oeMAAAAABzQAAAAAAAaQAAAAJoz/7/6NjAAAAAAAAAAAAAAP/oeMAAAAAETQAAAAAAAGkAAAAAnRn/3/0bGAAAAAAAAAAAAAA//oeMAAAAABzQAAAAAAAaQAAAAJoz/7/6NjAAAAAAAAAAAAAAP/oeMAAAAAETQAAAAAAAGkAAAAAnRn/3/0bGAAAAAAAAAAAAAA//oeMAAAAABzQAAAAAAAaQAAAAJoz/7/6NjAAAAAAAAAAAAAAP/oeMAAAAAETQAAAAAAAGkAAAAAnRn/3/0bGAAAAAAAAAAAAAA//oeMAAAAABzQAAAAAAAaQAAAAJoz/7/6NjAAAAAAAAAAAAAAP/oeMAAAAAETQAAAAAAAGkAAAAAnRn/3/0bGAAAAAAAAAAAAAA//oeMAAAAABzQAAAAAAAaQAAAAJoz/7/6NjAAAAAAAAAAAAAAP/oeMAAAAAETQAAAAAAAGkAAAAAnRn/3/0bGAAAAAAAAAAAAAA//oeMAAAAABzQAAAAAAAaQAAAAJoz/7/6NjAAAAAAAAAAAAAA';

export const playClickSound = () => {
    // Check mobile settings first (takes priority over web audioStore when in mobile app)
    if (typeof window !== 'undefined' && (window as any).DashableMobileSettings) {
        const mobileSettings = (window as any).DashableMobileSettings;
        // If mobile explicitly disabled click sounds, respect that
        if (mobileSettings.clickSoundsEnabled === false) {
            return;
        }
    }

    // Then check web audioStore settings (for non-mobile or as fallback)
    const { clickSoundsEnabled, isGloballyMuted } = useAudioStore.getState();
    if (!clickSoundsEnabled || isGloballyMuted) {
        return;
    }

    // 1. Native Mobile Bridge - use dedicated playClickSound method
    if (typeof window !== 'undefined' && (window as any).DashableMobile && (window as any).DashableMobile.playClickSound) {
        // Send the Base64 data directly. The Native Bridge logic handles it as a URI.
        (window as any).DashableMobile.playClickSound(CLICK_SOUND_BASE64);
        return;
    }

    // 2. Web Audio Fallback
    if (typeof Audio !== 'undefined') {
        const audio = new Audio(CLICK_SOUND_BASE64);
        audio.volume = 0.2; // Keep it subtle
        audio.play().catch(e => {
            // Ignore auto-play strictness errors (interaction usually covers it, but safely ignore)
        });
    }
};
