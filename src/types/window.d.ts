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
        };
    }
}
