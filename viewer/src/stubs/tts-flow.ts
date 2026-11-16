// Viewer stub for '@/ai/flows/tts-flow' — Dashable-server TTS is unavailable
// in the HA panel; announcements fall back to silence. The signature mirrors
// the real flow (speakText(input) → { audioDataUri }) so callers typecheck.
export type SpeakTextInput = { text: string };
export type SpeakTextOutput = { audioDataUri: string };

export const speakText = async (_input: SpeakTextInput): Promise<SpeakTextOutput | null> => {
  console.warn('[dashable-viewer] Text-to-speech is not available in the HA viewer.');
  return null;
};
