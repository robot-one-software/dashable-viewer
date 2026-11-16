'use client';

// Shared WebRTC camera sessions that outlive React component instances.
//
// A widget remount (stage <-> home canvas swaps, slot re-parenting, flips)
// used to tear down the peer connection and renegotiate from scratch — a
// spinner on every move. Sessions here are keyed by connection+entity,
// refcounted, and PARKED for a grace period after the last subscriber
// detaches, so the live stream survives re-parenting: a remounting widget
// simply re-attaches the already-flowing MediaStream to its new <video>.
// Two widgets showing the same camera share one stream.
//
// The signaling/retry/diagnostic logic is ported from the old in-component
// implementation (native HA camera/webrtc/offer first, legacy AlexxIT
// /api/webrtc/ws fallback, wrong-state answer guards, H.264 codec fallback,
// black-screen diagnosis, capped-backoff auto-retry).

import type { HAConnectionConfig } from '@/types/home-assistant';
import { useHaConnectionStore } from '@/stores/haConnectionStore';

export interface WebRTCSessionState {
  status: 'idle' | 'connecting' | 'connected' | 'error';
  error: string | null;
  aspectRatio: number | null;
  streamWidth: number | null;
  streamHeight: number | null;
}

export interface WebRTCSessionHandle {
  stream: MediaStream;
  getState: () => WebRTCSessionState;
  subscribe: (cb: (s: WebRTCSessionState) => void) => () => void;
  /** Manual retry: resets backoff and reconnects immediately. */
  retry: () => void;
  release: () => void;
}

type SignPathFn = (configId: string, path: string, expires: number) => Promise<string>;

interface Session {
  key: string;
  haConfig: HAConnectionConfig;
  entityId: string;
  signPath: SignPathFn;
  stream: MediaStream;
  state: WebRTCSessionState;
  subscribers: Set<(s: WebRTCSessionState) => void>;
  refCount: number;
  parkTimer: ReturnType<typeof setTimeout> | null;
  closed: boolean;
  intentionalClose: boolean;
  attemptId: number;
  pc: RTCPeerConnection | null;
  ws: WebSocket | null;
  pingInterval: ReturnType<typeof setInterval> | null;
  connectTimeout: ReturnType<typeof setTimeout> | null;
  frameCheckTimer: ReturnType<typeof setTimeout> | null;
  autoRetryTimer: ReturnType<typeof setTimeout> | null;
  autoRetryCount: number;
  preferNonH264: boolean;
  triedCodecFallback: boolean;
  nativeListenerCleanup: (() => void) | null;
  resumeCheckActive?: boolean;
}

// How long a stream keeps flowing after its last widget unmounts. Long enough
// to cover any stage<->canvas transition; short enough not to stream a camera
// nobody is watching.
const PARK_GRACE_MS = 30_000;

const sessions = new Map<string, Session>();

const getHttpBaseUrlFromConfig = (config: HAConnectionConfig): string | null => {
  if (!config.url) return null;
  const { url } = config;
  if (url.startsWith('http://') || url.startsWith('https://')) {
    return url.endsWith('/api/websocket') ? url.substring(0, url.length - '/api/websocket'.length) : url;
  }
  let httpUrl = url.replace(/^ws(s?):\/\//, 'http$1://');
  if (httpUrl.endsWith('/api/websocket')) httpUrl = httpUrl.substring(0, httpUrl.length - '/api/websocket'.length);
  return httpUrl;
};

const setState = (s: Session, patch: Partial<WebRTCSessionState>) => {
  s.state = { ...s.state, ...patch };
  s.subscribers.forEach(cb => { try { cb(s.state); } catch { /* subscriber errors never kill the session */ } });
};

/** Close transport (pc/ws/timers/listeners) but keep the session + stream. */
const closeTransport = (s: Session) => {
  s.intentionalClose = true;
  if (s.pingInterval) { clearInterval(s.pingInterval); s.pingInterval = null; }
  if (s.connectTimeout) { clearTimeout(s.connectTimeout); s.connectTimeout = null; }
  if (s.frameCheckTimer) { clearTimeout(s.frameCheckTimer); s.frameCheckTimer = null; }
  if (s.autoRetryTimer) { clearTimeout(s.autoRetryTimer); s.autoRetryTimer = null; }
  if (s.nativeListenerCleanup) { s.nativeListenerCleanup(); s.nativeListenerCleanup = null; }
  if (s.ws) {
    s.ws.onopen = null; s.ws.onmessage = null; s.ws.onerror = null; s.ws.onclose = null;
    if (s.ws.readyState === WebSocket.OPEN) s.ws.close();
    s.ws = null;
  }
  if (s.pc) { s.pc.close(); s.pc = null; }
};

const destroySession = (s: Session) => {
  if (s.closed) return;
  s.closed = true;
  closeTransport(s);
  s.stream.getTracks().forEach(t => { s.stream.removeTrack(t); t.stop(); });
  sessions.delete(s.key);
  console.log(`[WebRTCSession ${s.key}] Destroyed.`);
};

const scheduleReconnect = (s: Session) => {
  if (s.closed || s.autoRetryTimer) return;
  // Nobody is watching a parked session — don't burn retries on it.
  if (s.refCount === 0) { destroySession(s); return; }
  const attempt = s.autoRetryCount++;
  const delay = Math.min(4000 * Math.pow(1.6, attempt), 30000) + Math.random() * 2000;
  console.log(`[WebRTCSession ${s.key}] Auto-retry scheduled in ${Math.round(delay / 1000)}s (attempt ${attempt + 1}).`);
  s.autoRetryTimer = setTimeout(() => {
    s.autoRetryTimer = null;
    if (s.closed || s.refCount === 0) return;
    if (typeof document !== 'undefined' && document.visibilityState !== 'visible') {
      scheduleReconnect(s); // defer until the tab is visible again
      return;
    }
    startConnection(s).catch(e => {
      if (!s.closed) setState(s, { status: 'error', error: `Reconnect failed: ${(e as Error).message}` });
    });
  }, delay);
};

// --- Native HA WebRTC Signaling (camera/webrtc/offer over main HA WebSocket) ---
const startNativeSignaling = async (s: Session, pc: RTCPeerConnection): Promise<boolean> => {
  if (s.closed) return false;

  const { sendMessageToInstance } = useHaConnectionStore.getState().actions;
  const haState = useHaConnectionStore.getState().activeConnections.get(s.haConfig.id);
  const haWs = haState?.ws;
  if (!haWs || haWs.readyState !== WebSocket.OPEN) {
    throw new Error('HA WebSocket not available for native signaling');
  }

  const offer = await pc.createOffer();
  if (s.closed || s.intentionalClose) return false;
  await pc.setLocalDescription(offer);

  const currentState = useHaConnectionStore.getState().activeConnections.get(s.haConfig.id);
  const expectedMsgId = currentState?.messageIdCounter ?? 1;

  let sessionId: string | undefined;
  const candidateQueue: RTCIceCandidate[] = [];

  const handleNativeMessage = (event: MessageEvent) => {
    try {
      const msg = JSON.parse(event.data as string);
      if (msg.id !== expectedMsgId || msg.type !== 'event') return;
      const evt = msg.event;
      if (!evt) return;

      if (evt.type === 'session') {
        sessionId = evt.session_id;
        console.log(`[WebRTCSession ${s.key}] Native signaling: session ${sessionId}`);
        while (candidateQueue.length > 0) {
          const c = candidateQueue.shift()!;
          sendMessageToInstance(s.haConfig.id, {
            type: 'camera/webrtc/candidate',
            entity_id: s.entityId,
            session_id: sessionId,
            candidate: c.toJSON(),
          } as any).catch(err => console.warn('[WebRTCSession] Failed to send queued candidate:', err));
        }
      } else if (evt.type === 'answer') {
        // The subscription can emit the answer more than once (renegotiation /
        // go2rtc quirks). Applying an answer outside have-local-offer throws
        // "Called in wrong state: stable" — only apply while pending.
        if (pc.signalingState !== 'have-local-offer') {
          console.warn(`[WebRTCSession ${s.key}] Ignoring answer in signaling state '${pc.signalingState}'.`);
          return;
        }
        console.log(`[WebRTCSession ${s.key}] Native signaling: received answer`);
        pc.setRemoteDescription(new RTCSessionDescription({ type: 'answer', sdp: evt.answer }))
          .then(() => { if (!s.closed && pc === s.pc) setState(s, { status: 'connected', error: null }); })
          .catch(err => { if (!s.closed && pc === s.pc) setState(s, { status: 'error', error: `Failed to set remote description: ${err.message}` }); });
      } else if (evt.type === 'candidate' && evt.candidate) {
        const candidate = evt.candidate.sdpMid || evt.candidate.sdpMLineIndex != null
          ? new RTCIceCandidate(evt.candidate)
          : new RTCIceCandidate({ candidate: evt.candidate.candidate, sdpMid: '0' });
        pc.addIceCandidate(candidate).catch(err => console.warn('[WebRTCSession] Failed to add remote candidate:', err));
      } else if (evt.type === 'error') {
        console.error(`[WebRTCSession ${s.key}] Native signaling error:`, evt.message);
        if (!s.closed && !s.intentionalClose && pc === s.pc) {
          // Upstream stream errors (go2rtc/camera RTSP hiccups) are usually
          // transient — tear down and auto-retry.
          setState(s, { status: 'error', error: `Stream error: ${evt.message || 'unknown'}` });
          closeTransport(s);
          scheduleReconnect(s);
        }
      }
    } catch {
      // Parse errors on unrelated messages are expected — ignore.
    }
  };

  haWs.addEventListener('message', handleNativeMessage);
  s.nativeListenerCleanup = () => haWs.removeEventListener('message', handleNativeMessage);

  pc.onicecandidate = (event) => {
    if (!event.candidate?.candidate) return;
    if (sessionId) {
      sendMessageToInstance(s.haConfig.id, {
        type: 'camera/webrtc/candidate',
        entity_id: s.entityId,
        session_id: sessionId,
        candidate: event.candidate.toJSON(),
      } as any).catch(err => console.warn('[WebRTCSession] Failed to send candidate:', err));
    } else {
      candidateQueue.push(event.candidate);
    }
  };

  console.log(`[WebRTCSession ${s.key}] Trying native HA signaling for ${s.haConfig.name} (entity: ${s.entityId})...`);
  const offerResponse = await sendMessageToInstance(s.haConfig.id, {
    type: 'camera/webrtc/offer',
    entity_id: s.entityId,
    offer: offer.sdp,
  } as any);

  if (!offerResponse?.success) {
    haWs.removeEventListener('message', handleNativeMessage);
    s.nativeListenerCleanup = null;
    pc.onicecandidate = null;
    throw new Error(offerResponse?.error?.message || 'camera/webrtc/offer not supported');
  }

  console.log(`[WebRTCSession ${s.key}] Native HA signaling subscription confirmed for ${s.haConfig.name}`);
  return true;
};

const startConnection = async (s: Session): Promise<void> => {
  closeTransport(s);
  if (s.closed) return;
  // A newer attempt supersedes this one — stale async continuations must not
  // touch session state (they used to paint errors over a healthy stream).
  const attemptId = ++s.attemptId;
  const isCurrentAttempt = () => !s.closed && attemptId === s.attemptId;
  s.intentionalClose = false;
  setState(s, { status: 'connecting', error: null });

  const waitForHaConnection = async (maxRetries: number = 5): Promise<void> => {
    for (let attempt = 0; attempt < maxRetries; attempt++) {
      if (s.closed || s.intentionalClose) throw new Error('Session closed');
      const haConnectionState = useHaConnectionStore.getState().activeConnections.get(s.haConfig.id);
      if (haConnectionState?.isConnected && haConnectionState?.ws?.readyState === WebSocket.OPEN) return;
      const waitTime = Math.min(1000 * Math.pow(1.5, attempt), 5000);
      console.log(`[WebRTCSession ${s.key}] HA not connected, waiting ${waitTime}ms before retry ${attempt + 1}/${maxRetries}`);
      await new Promise(resolve => setTimeout(resolve, waitTime));
    }
    throw new Error('HA connection not available after multiple retries.');
  };

  await waitForHaConnection();
  if (!isCurrentAttempt() || s.intentionalClose) return;

  // --- ICE config, PeerConnection, track handlers ---
  let rtcConfig: RTCConfiguration = { iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] };
  let dataChannelName: string | undefined;
  try {
    const { sendMessageToInstance } = useHaConnectionStore.getState().actions;
    const configResponse = await sendMessageToInstance(s.haConfig.id, {
      type: 'camera/webrtc/get_client_config',
      entity_id: s.entityId,
    } as any);
    if (configResponse?.success && configResponse?.result?.configuration) {
      rtcConfig = configResponse.result.configuration;
      dataChannelName = configResponse.result.dataChannel;
    }
  } catch (e) {
    console.warn(`[WebRTCSession ${s.key}] Failed to fetch WebRTC client config, using default STUN:`, (e as Error).message);
  }

  if (!isCurrentAttempt() || s.intentionalClose) return;

  const pc = new RTCPeerConnection(rtcConfig);
  s.pc = pc;
  if (dataChannelName) pc.createDataChannel(dataChannelName);
  const videoTransceiver = pc.addTransceiver('video', { direction: 'recvonly' });
  pc.addTransceiver('audio', { direction: 'recvonly' });

  // When H.264 arrives but 0 frames decode (Android WebView hardware-decoder
  // failures), retry once preferring VP8/VP9 — those always decode in software.
  if (s.preferNonH264 && typeof videoTransceiver.setCodecPreferences === 'function') {
    try {
      const caps = RTCRtpReceiver.getCapabilities('video');
      if (caps?.codecs?.length) {
        const nonH264 = caps.codecs.filter(c => !/h264/i.test(c.mimeType));
        const h264 = caps.codecs.filter(c => /h264/i.test(c.mimeType));
        // Reorder only — H.264 stays available so servers without VP8/VP9 still negotiate.
        videoTransceiver.setCodecPreferences([...nonH264, ...h264]);
        console.log(`[WebRTCSession ${s.key}] Codec fallback active: preferring VP8/VP9/AV1 over H.264.`);
      }
    } catch (e) {
      console.warn(`[WebRTCSession ${s.key}] Failed to set codec preferences:`, e);
    }
  }

  const isPcConnected = () =>
    pc.connectionState === 'connected' || pc.iceConnectionState === 'connected' || pc.iceConnectionState === 'completed';

  // Diagnose the black-screen case: signaling succeeded and ICE connected, yet
  // no frames decode. Stats tell us whether media is arriving-but-undecodable
  // (codec unsupported) or not arriving at all (network path blocked).
  const startFrameCheck = () => {
    if (s.frameCheckTimer) return;
    s.frameCheckTimer = setTimeout(async () => {
      s.frameCheckTimer = null;
      if (s.closed || pc !== s.pc || s.intentionalClose) return;
      try {
        const stats = await pc.getStats();
        let framesDecoded = 0;
        let keyFramesDecoded = 0;
        let bytesReceived = 0;
        let decoderImplementation: string | undefined;
        let codecId: string | undefined;
        stats.forEach((report: any) => {
          if (report.type === 'inbound-rtp' && (report.kind === 'video' || report.mediaType === 'video')) {
            framesDecoded = report.framesDecoded ?? 0;
            keyFramesDecoded = report.keyFramesDecoded ?? 0;
            bytesReceived = report.bytesReceived ?? 0;
            decoderImplementation = report.decoderImplementation;
            codecId = report.codecId;
          }
        });
        if (s.closed || pc !== s.pc || s.intentionalClose) return;
        if (framesDecoded > 0) { s.triedCodecFallback = false; return; } // stream is genuinely rendering

        const codecReport: any = codecId ? stats.get(codecId) : undefined;
        const codecMime: string | undefined = codecReport?.mimeType;
        const codecNote = codecMime ? ` (stream codec: ${codecMime})` : '';
        console.warn(`[WebRTCSession ${s.key}] Black-screen diagnosis:`, {
          framesDecoded, keyFramesDecoded, bytesReceived,
          codec: codecMime || 'unknown',
          codecParams: codecReport?.sdpFmtpLine,
          decoderImplementation: decoderImplementation || 'unknown',
        });

        const isH264 = !!codecMime && /h264/i.test(codecMime);
        if (bytesReceived > 0 && isH264 && !s.triedCodecFallback) {
          s.triedCodecFallback = true;
          s.preferNonH264 = true;
          console.warn(`[WebRTCSession ${s.key}] H.264 arrived but 0 frames decoded — retrying with VP8/VP9 preferred.`);
          closeTransport(s);
          startConnection(s).catch(e => {
            if (!s.closed) setState(s, { status: 'error', error: `Reconnect failed: ${(e as Error).message}` });
          });
          return;
        }

        let msg: string;
        if (bytesReceived === 0) {
          msg = `Connected, but no video data is arriving${codecNote}. A firewall or network on this machine may be blocking the media stream.`;
        } else if (isH264) {
          msg = `This device failed to decode the H.264 stream (even after preferring VP8/VP9). Its hardware decoder may not support this stream's profile or resolution — try updating Android System WebView / the browser, rebooting the device, or lowering the camera stream settings.`;
        } else if (codecMime && /h265|hevc/i.test(codecMime)) {
          msg = `Video is arriving but this browser can't decode it${codecNote}. H.265/HEVC is not supported on this machine — switch the camera or go2rtc to H.264.`;
        } else {
          msg = `Video is arriving but this browser can't decode it${codecNote}.`;
        }
        setState(s, { status: 'error', error: msg });
        closeTransport(s);
      } catch (e) {
        console.warn(`[WebRTCSession ${s.key}] Frame check failed:`, e);
      }
    }, 8000);
  };

  pc.onconnectionstatechange = () => {
    if (s.closed || pc !== s.pc || s.intentionalClose) return;
    if (pc.connectionState === 'connected') {
      if (s.connectTimeout) { clearTimeout(s.connectTimeout); s.connectTimeout = null; }
      s.autoRetryCount = 0; // healthy again — reset backoff
      startFrameCheck();
    } else if (pc.connectionState === 'failed') {
      setState(s, { status: 'error', error: 'WebRTC connection failed. Check camera and network.' });
      closeTransport(s);
      scheduleReconnect(s);
    }
  };

  // Some browsers reach ICE 'connected' without a matching connectionState
  // transition — treat that as connected too.
  pc.oniceconnectionstatechange = () => {
    if (s.closed || pc !== s.pc || s.intentionalClose) return;
    if (pc.iceConnectionState === 'connected' || pc.iceConnectionState === 'completed') {
      if (s.connectTimeout) { clearTimeout(s.connectTimeout); s.connectTimeout = null; }
      s.autoRetryCount = 0;
      startFrameCheck();
    }
  };

  if (s.connectTimeout) clearTimeout(s.connectTimeout);
  s.connectTimeout = setTimeout(() => {
    s.connectTimeout = null;
    if (s.closed || pc !== s.pc || s.intentionalClose) return;
    if (!isPcConnected()) {
      console.warn(`[WebRTCSession ${s.key}] Connection timed out before stream was established.`);
      setState(s, { status: 'error', error: 'Connection timed out. Camera stream did not start.' });
      closeTransport(s);
      scheduleReconnect(s);
    }
  }, 20000);

  pc.ontrack = (event) => {
    if (s.closed) return;
    const existingTrack = s.stream.getTrackById(event.track.id);
    if (existingTrack) return;
    const oldTracks = s.stream.getTracks().filter(t => t.kind === event.track.kind);
    oldTracks.forEach(t => { s.stream.removeTrack(t); t.stop(); });
    s.stream.addTrack(event.track);
    if (event.track.kind === 'video') {
      const settings = event.track.getSettings();
      if (settings.width && settings.height) {
        setState(s, {
          aspectRatio: settings.width / settings.height,
          streamWidth: settings.width,
          streamHeight: settings.height,
        });
      }
    }
  };

  // --- Try Native HA Signaling First ---
  let nativeSuccess = false;
  try {
    nativeSuccess = await startNativeSignaling(s, pc);
  } catch (e) {
    console.warn(`[WebRTCSession ${s.key}] Native HA signaling failed, trying legacy AlexxIT method:`, (e as Error).message);
  }

  if (nativeSuccess || !isCurrentAttempt() || s.intentionalClose) return;

  // --- Fallback: Legacy AlexxIT Signaling (/api/webrtc/ws separate WebSocket) ---
  console.log(`[WebRTCSession ${s.key}] Attempting legacy AlexxIT signaling for ${s.haConfig.name}...`);
  try {
    const objectId = s.entityId.split('.')[1] || '';
    const pathWithQuery = `/api/webrtc/ws?url=${objectId}`;
    // The HA socket may have flapped during native signaling — give it a
    // moment to recover instead of failing the sign request instantly.
    await waitForHaConnection(3);
    if (!isCurrentAttempt() || s.intentionalClose) return;
    let signedPath: string;
    try {
      signedPath = await s.signPath(s.haConfig.id, pathWithQuery, 1800);
    } catch (e) {
      throw new Error(`Error signing auth path: ${(e as Error).message}`);
    }

    if (!isCurrentAttempt() || s.intentionalClose) return;

    const wssBaseUrl = getHttpBaseUrlFromConfig(s.haConfig)!.replace(/^http/, 'ws');
    const ws = new WebSocket(`${wssBaseUrl}${signedPath}`);
    s.ws = ws;

    ws.onopen = async () => {
      if (s.closed || ws !== s.ws || pc !== s.pc) return;
      if (s.pingInterval) clearInterval(s.pingInterval);
      s.pingInterval = setInterval(() => {
        if (s.ws?.readyState === WebSocket.OPEN) s.ws.send(JSON.stringify({ type: 'ping' }));
      }, 15000);
      try {
        const offer = await pc.createOffer();
        if (s.closed || pc !== s.pc) return;
        await pc.setLocalDescription(offer);
        ws.send(JSON.stringify({ type: 'webrtc/offer', value: offer.sdp }));
      } catch (err) {
        console.error('Error negotiating WebRTC offer:', err);
        if (!s.closed) setState(s, { status: 'error', error: `Negotiation error: ${(err as Error).message}` });
      }
    };

    ws.onmessage = async (event) => {
      try {
        if (s.closed || ws !== s.ws || pc !== s.pc) return;
        const message = JSON.parse(event.data as string);
        if (message.type === 'webrtc/answer') {
          // Guard against duplicate/late answers (see native path above) that
          // would throw "Called in wrong state: stable".
          if (pc.signalingState !== 'have-local-offer') {
            console.warn(`[WebRTCSession ${s.key}] Ignoring answer in signaling state '${pc.signalingState}'.`);
            return;
          }
          await pc.setRemoteDescription(new RTCSessionDescription({ type: 'answer', sdp: message.value }));
          if (!s.closed) setState(s, { status: 'connected', error: null });
        } else if (message.type === 'webrtc/candidate' && message.value) {
          try {
            await pc.addIceCandidate(new RTCIceCandidate(JSON.parse(message.value)));
          } catch {
            await pc.addIceCandidate(new RTCIceCandidate({ candidate: message.value, sdpMid: '0', sdpMLineIndex: 0 }));
          }
        }
      } catch (e) {
        if (!s.closed) setState(s, { status: 'error', error: `Error processing message: ${(e as Error).message}` });
        closeTransport(s);
      }
    };

    pc.onicecandidate = (event) => {
      if (event.candidate && s.ws === ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'webrtc/candidate', value: JSON.stringify(event.candidate) }));
      }
    };

    ws.onerror = () => {
      if (!s.closed) {
        setState(s, { status: 'error', error: 'WebSocket connection error. Check HA SSL certificate.' });
        closeTransport(s);
        scheduleReconnect(s);
      }
    };

    ws.onclose = (event) => {
      if (s.intentionalClose) return;
      if (s.pingInterval) { clearInterval(s.pingInterval); s.pingInterval = null; }
      if (event.code === 1006) {
        console.warn(`[WebRTCSession ${s.key}] Abnormal closure (1006). Attempting reconnect...`);
        if (!s.closed) scheduleReconnect(s);
        return;
      }
      if (!s.closed && event.code !== 1000 && event.code !== 1005) {
        setState(s, { status: 'error', error: `Connection to ${s.haConfig.name} closed unexpectedly. Code: ${event.code}, Reason: ${event.reason || 'N/A'}` });
      }
    };
  } catch (err: any) {
    if (isCurrentAttempt() && !s.intentionalClose) {
      setState(s, { status: 'error', error: `Connection setup failed: ${err.message}` });
      closeTransport(s);
    }
  }
};

/** Hard restart: reset backoff, drop transport, reconnect now. */
const restartSession = (s: Session) => {
  if (s.closed || s.refCount === 0) return;
  s.autoRetryCount = 0;
  if (s.autoRetryTimer) { clearTimeout(s.autoRetryTimer); s.autoRetryTimer = null; }
  console.log(`[WebRTCSession ${s.key}] Restarting after app resume.`);
  startConnection(s).catch(e => {
    if (!s.closed) setState(s, { status: 'error', error: `Reconnect failed: ${(e as Error).message}` });
  });
};

const framesDecodedOf = async (pc: RTCPeerConnection): Promise<number> => {
  const stats = await pc.getStats();
  let frames = 0;
  stats.forEach((r: any) => {
    if (r.type === 'inbound-rtp' && (r.kind === 'video' || r.mediaType === 'video')) frames = r.framesDecoded ?? 0;
  });
  return frames;
};

// iOS/WKWebView (HA companion app) suspends WebRTC when the app backgrounds
// and often kills the peer connection WITHOUT firing any failure event — the
// widget shows a frozen/black frame forever. On resume, health-check every
// active session: restart if the connection is dead on paper, or if it claims
// to be connected but frames stopped decoding.
const resumeCheck = async (s: Session) => {
  if (s.closed || s.refCount === 0 || s.resumeCheckActive) return;
  s.resumeCheckActive = true;
  try {
    const pc = s.pc;
    const DEAD = ['failed', 'closed', 'disconnected'];
    if (!pc || DEAD.includes(pc.connectionState) || DEAD.includes(pc.iceConnectionState)) {
      if (s.state.status !== 'connecting') restartSession(s);
      return;
    }
    // Looks connected — verify frames actually flow again after the freeze.
    const before = await framesDecodedOf(pc);
    await new Promise(resolve => setTimeout(resolve, 1500));
    if (s.closed || s.pc !== pc || s.refCount === 0) return;
    const after = await framesDecodedOf(pc);
    if (after <= before) {
      console.warn(`[WebRTCSession ${s.key}] Stream stalled after resume (framesDecoded ${before} -> ${after}).`);
      restartSession(s);
    }
  } catch {
    restartSession(s);
  } finally {
    s.resumeCheckActive = false;
  }
};

if (typeof document !== 'undefined') {
  const onResume = () => {
    if (document.visibilityState !== 'visible') return;
    sessions.forEach(s => { void resumeCheck(s); });
  };
  document.addEventListener('visibilitychange', onResume);
  // bfcache restores (Safari back/forward, some app-switch paths) fire
  // pageshow without a visibilitychange.
  window.addEventListener('pageshow', onResume);
}

export const acquireWebRTCSession = (
  haConfig: HAConnectionConfig,
  entityId: string,
  signPath: SignPathFn,
): WebRTCSessionHandle => {
  const key = `${haConfig.id}::${entityId}`;
  let session = sessions.get(key);

  if (session && !session.closed) {
    if (session.parkTimer) { clearTimeout(session.parkTimer); session.parkTimer = null; }
    session.refCount++;
    session.signPath = signPath;
    session.haConfig = haConfig;
    // A parked session may have died in error while nobody was watching — kick
    // it back to life for the new subscriber.
    if (!session.pc && session.state.status !== 'connecting') {
      startConnection(session).catch(e => {
        if (!session!.closed) setState(session!, { status: 'error', error: `Connection setup failed: ${(e as Error).message}` });
      });
    }
  } else {
    session = {
      key, haConfig, entityId, signPath,
      stream: new MediaStream(),
      state: { status: 'idle', error: null, aspectRatio: null, streamWidth: null, streamHeight: null },
      subscribers: new Set(),
      refCount: 1,
      parkTimer: null,
      closed: false,
      intentionalClose: false,
      attemptId: 0,
      pc: null, ws: null,
      pingInterval: null, connectTimeout: null, frameCheckTimer: null, autoRetryTimer: null,
      autoRetryCount: 0,
      preferNonH264: false,
      triedCodecFallback: false,
      nativeListenerCleanup: null,
    };
    sessions.set(key, session);
    startConnection(session).catch(e => {
      if (!session!.closed) setState(session!, { status: 'error', error: `Connection setup failed: ${(e as Error).message}` });
    });
  }

  const s = session;
  let released = false;
  return {
    stream: s.stream,
    getState: () => s.state,
    subscribe: (cb) => {
      s.subscribers.add(cb);
      return () => s.subscribers.delete(cb);
    },
    retry: () => {
      if (s.closed) return;
      s.autoRetryCount = 0;
      if (s.autoRetryTimer) { clearTimeout(s.autoRetryTimer); s.autoRetryTimer = null; }
      startConnection(s).catch(e => {
        if (!s.closed) setState(s, { status: 'error', error: `Connection setup failed: ${(e as Error).message}` });
      });
    },
    release: () => {
      if (released || s.closed) return;
      released = true;
      s.refCount = Math.max(0, s.refCount - 1);
      if (s.refCount === 0 && !s.parkTimer) {
        // Keep streaming through the grace window so an immediate remount
        // (stage <-> canvas swap) re-attaches without renegotiating.
        s.parkTimer = setTimeout(() => {
          s.parkTimer = null;
          if (s.refCount === 0) destroySession(s);
        }, PARK_GRACE_MS);
      }
    },
  };
};
