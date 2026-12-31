export { };

declare global {
    interface Window {
        __DASHABLE_MOBILE_TOKEN__?: string;
        /** Native bridge exposed by the Dashable mobile shell. */
        dashableNative?: {
            updateStats: (stats: any) => void;
        };
        /** Native device controls exposed by the Dashable mobile shell. */
        DashableMobile?: {
            setVolume: (val: number) => void;
            setBrightness: (val: number) => void;
            /** Player app only: the auto-brightness rules as JSON, or "null" to turn them off. */
            setAutoBrightnessConfig?: (json: string) => void;
            /** Player app only: a JPEG data URL of the screen, or "" if it could not be taken. */
            captureScreenshot?: () => string;
        };
    }
}
