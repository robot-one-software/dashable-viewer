
/**
 * Triggers haptic feedback if available.
 * Prioritizes the Native Mobile Bridge, then falls back to Web Vibration API.
 */
export const triggerHaptic = (type: 'light' | 'medium' | 'heavy' | 'success' | 'warning' | 'error' = 'light') => {
    // 1. Native Mobile Bridge
    if (typeof window !== 'undefined' && (window as any).DashableMobile && (window as any).DashableMobile.haptic) {
        (window as any).DashableMobile.haptic(type);
        return;
    }

    // 2. Web Vibration API Fallback
    if (typeof navigator !== 'undefined' && navigator.vibrate) {
        switch (type) {
            case 'light': navigator.vibrate(10); break;
            case 'medium': navigator.vibrate(40); break;
            case 'heavy': navigator.vibrate(70); break;
            case 'success': navigator.vibrate([10, 30, 10]); break;
            case 'warning': navigator.vibrate([30, 50, 10]); break;
            case 'error': navigator.vibrate([50, 30, 50, 30, 50]); break;
        }
    }
};
