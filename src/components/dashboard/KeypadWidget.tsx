'use client';

// Keypad: a code-entry block with two personalities.
// - Unlock mode: checks the entered code against locally configured code(s)
//   and runs the widget's success action sequence — the building block for
//   gating panels ("enter a code, then show/flip/navigate"). Kiosk-grade
//   convenience, deliberately not high security (the code lives in config).
// - Alarm mode: drives an alarm_control_panel entity — Disarm / Arm Home /
//   Arm Away with the entered code, with a colored state line.

import React, { useEffect, useRef, useState } from 'react';
import type { WidgetConfig } from '@/types/dashboard';
import type { HACallServiceMessage } from '@/types/home-assistant';
import { cn } from '@/lib/utils';
import { GripVertical, AlertTriangle, Delete, Check, Shield, ShieldCheck, Home } from 'lucide-react';
import { useEntityStore } from '@/stores/entityStore';
import { useHomeAssistant } from '@/hooks/useHomeAssistant';
import { runActionSequence } from '@/lib/widgetActions';

interface KeypadWidgetProps {
  widget: WidgetConfig;
  isEditing: boolean;
  isDimmed?: boolean;
  entities: Record<string, any>;
  onMouseDown: (event: React.MouseEvent<HTMLDivElement>) => void;
  callService: (connectionId: string | null, domain: string, service: string, serviceData?: Record<string, any>, target?: HACallServiceMessage['target']) => Promise<any>;
  onInitiateNavigation?: (href: string) => void;
}

const ALARM_STATE_META: Record<string, { label: string; color: string }> = {
  disarmed: { label: 'Disarmed', color: '#22c55e' },
  armed_home: { label: 'Armed Home', color: '#f59e0b' },
  armed_away: { label: 'Armed Away', color: '#ef4444' },
  armed_night: { label: 'Armed Night', color: '#f59e0b' },
  armed_vacation: { label: 'Armed Vacation', color: '#ef4444' },
  arming: { label: 'Arming…', color: '#f59e0b' },
  pending: { label: 'Pending…', color: '#f59e0b' },
  triggered: { label: 'TRIGGERED', color: '#ef4444' },
  unavailable: { label: 'Unavailable', color: 'rgba(148,163,184,0.7)' },
};

export const KeypadWidget: React.FC<KeypadWidgetProps> = ({
  widget,
  isEditing,
  isDimmed,
  onMouseDown,
  callService,
  onInitiateNavigation,
}) => {
  const { activeConnectionDetails } = useHomeAssistant();
  const [entered, setEntered] = useState('');
  // Ref mirror of the entry buffer: pointerdown handlers read/write this
  // synchronously so rapid taps (double-digits on slow tablet WebViews) can
  // never race a re-render and drop or duplicate a digit.
  const enteredRef = useRef('');
  const updateEntered = (v: string) => { enteredRef.current = v; setEntered(v); };
  const [feedback, setFeedback] = useState<'idle' | 'error' | 'success'>('idle');
  // Lockout after too many wrong attempts (session-local, kiosk-grade).
  const [attempts, setAttempts] = useState(0);
  const [lockedUntil, setLockedUntil] = useState<number | null>(null);
  const [, setLockTick] = useState(0);
  const locked = lockedUntil !== null && Date.now() < lockedUntil;
  useEffect(() => {
    if (!locked) return;
    const iv = setInterval(() => {
      setLockTick(t => t + 1);
      if (lockedUntil !== null && Date.now() >= lockedUntil) {
        setLockedUntil(null);
        setAttempts(0);
      }
    }, 500);
    return () => clearInterval(iv);
  }, [locked, lockedUntil]);

  const connId = widget.haConnectionId || activeConnectionDetails?.id;
  const mode = widget.keypadMode === 'alarm' ? 'alarm' : 'unlock';
  // Subscribe ONLY to the alarm entity (and to nothing in unlock mode) — a
  // whole-map subscription re-rendered the keypad on every entity update in
  // the house, which could interrupt taps mid-press.
  const alarmEntity = useEntityStore(state => {
    if (mode !== 'alarm' || !widget.entityId || !connId) return null;
    const ents = state.entitiesByConnection.get(connId);
    return ents ? ents[widget.entityId] ?? null : null;
  });

  // Strip ALL whitespace inside each code, not just the ends — the editor's
  // input allows spaces, and "2 215" must still match a typed 2215.
  const codes = (widget.keypadCode || '').split(',').map(c => c.replace(/\s+/g, '')).filter(Boolean);
  const maxCodeLen = codes.length ? Math.max(...codes.map(c => c.length)) : 8;
  const submitMode = widget.keypadSubmitMode === 'enter' ? 'enter' : 'auto';

  const flash = (kind: 'error' | 'success') => {
    setFeedback(kind);
    setTimeout(() => setFeedback('idle'), kind === 'error' ? 700 : 500);
  };

  const fail = () => {
    flash('error');
    updateEntered('');
    const next = attempts + 1;
    setAttempts(next);
    const maxAttempts = widget.keypadMaxAttempts ?? 0;
    if (maxAttempts > 0 && next >= maxAttempts) {
      setLockedUntil(Date.now() + Math.max(5, widget.keypadLockoutSeconds ?? 30) * 1000);
    }
  };

  const succeed = () => {
    flash('success');
    updateEntered('');
    setAttempts(0);
    runActionSequence(`${widget.id}:keypad`, widget.keypadSuccessActions, {
      callService,
      defaultConnectionId: widget.haConnectionId || null,
      onInitiateNavigation,
    });
  };

  const pressDigit = (d: string) => {
    if (isEditing || feedback === 'success' || locked) return;
    // Typing during the error flash starts a fresh entry immediately —
    // swallowing those taps garbled every quick retry after one miss.
    if (feedback === 'error') setFeedback('idle');
    const next = (enteredRef.current + d).slice(0, 24);
    updateEntered(next);
    // Auto mode: unlock the instant a code matches; fail once the entry
    // exceeds the longest code. Enter mode: just collect — ✓ evaluates.
    if (mode === 'unlock' && codes.length && submitMode === 'auto') {
      if (codes.includes(next)) { succeed(); return; }
      if (next.length >= maxCodeLen) fail();
    }
  };

  const submitUnlock = () => {
    if (isEditing || !enteredRef.current || locked) return;
    if (codes.includes(enteredRef.current)) succeed();
    else fail();
  };

  // A stray tap must not poison later attempts: an unfinished entry quietly
  // clears after a few idle seconds (leftover leading digits shifted every
  // subsequent code and made it "always wrong").
  useEffect(() => {
    if (!entered || feedback !== 'idle') return;
    const t = setTimeout(() => updateEntered(''), 8000);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entered, feedback]);

  const alarmCall = (service: 'alarm_disarm' | 'alarm_arm_home' | 'alarm_arm_away') => {
    if (isEditing || !widget.entityId) return;
    const code = enteredRef.current;
    const data: Record<string, any> = code ? { code } : {};
    callService(widget.haConnectionId || null, 'alarm_control_panel', service, data, { entity_id: widget.entityId })
      .then(() => { flash('success'); updateEntered(''); })
      .catch(err => { console.error('[Keypad] alarm call failed:', err); flash('error'); updateEntered(''); });
  };

  // --- styling ---
  const shape = widget.keypadButtonShape || 'circle';
  const lifted = (widget.keypadButtonStyle || 'lifted') === 'lifted';
  const btnColor = widget.keypadButtonColor || 'rgba(255,255,255,0.08)';
  const btnText = widget.keypadButtonTextColor || widget.textColor || 'hsl(var(--foreground))';
  const accent = widget.keypadAccentColor || 'hsl(var(--primary))';
  const fontFamily = widget.fontFamily || 'Inter';

  // Deterministic layout: compute the key size from the widget dimensions and
  // the space reserved for the state line / dots / action row, so keys never
  // overflow the frame or collide with the alarm buttons at any size.
  const pad = Math.max(6, Math.min(widget.width, widget.height) * 0.05);
  const showStateLine = mode === 'alarm' && widget.keypadShowState !== false;
  const stateH = showStateLine ? Math.max(16, Math.min(26, widget.height * 0.07)) : 0;
  const dotsH = Math.max(18, Math.min(28, widget.height * 0.08));
  const actionH = mode === 'alarm' ? Math.max(30, Math.min(46, widget.height * 0.12)) : 0;
  const availW = widget.width - pad * 2;
  const availH = widget.height - pad * 2 - stateH - dotsH - actionH - 6;
  const GAP_RATIO = 0.16;
  const keySize = Math.max(18, Math.min(availW / (3 + 2 * GAP_RATIO), availH / (4 + 3 * GAP_RATIO)));
  const gap = keySize * GAP_RATIO;
  const gridW = keySize * 3 + gap * 2;
  const digitFontSize = Math.max(11, keySize * 0.4);

  const keyStyle = (bg: string, fg: string): React.CSSProperties => ({
    backgroundColor: bg,
    color: fg,
    borderRadius: shape === 'circle' ? '50%' : '22%',
    fontFamily,
    fontSize: `${digitFontSize}px`,
    fontWeight: widget.fontWeight || '500',
    width: `${keySize}px`,
    height: `${keySize}px`,
    boxShadow: lifted
      ? '0 2px 5px rgba(0,0,0,0.35), inset 0 1px 0 rgba(255,255,255,0.12), inset 0 -1px 0 rgba(0,0,0,0.2)'
      : undefined,
    border: lifted ? '1px solid rgba(255,255,255,0.06)' : '1px solid rgba(255,255,255,0.08)',
    transition: 'transform 90ms ease, filter 90ms ease',
  });

  const stateMeta = alarmEntity ? (ALARM_STATE_META[String(alarmEntity.state)] || { label: String(alarmEntity.state), color: 'rgba(148,163,184,0.7)' }) : null;
  const isArmedish = alarmEntity && String(alarmEntity.state) !== 'disarmed' && String(alarmEntity.state) !== 'unavailable';
  const dotCount = Math.max(entered.length, 0);

  // Plain helper (NOT a nested component — a component type recreated per
  // render remounts the DOM buttons and eats in-flight taps). Fires on
  // pointerdown for kiosk snappiness; touch-action kills WebView tap delays.
  const renderKey = (id: string, onPress: () => void, style: React.CSSProperties, content: React.ReactNode, label?: string) => (
    <button
      key={id}
      type="button"
      aria-label={label}
      className="flex items-center justify-center select-none active:scale-95 active:brightness-125"
      style={{ ...style, touchAction: 'manipulation' }}
      onPointerDown={(e) => { e.preventDefault(); if (!isEditing && !locked) onPress(); }}
      disabled={isEditing || locked}
    >
      {content}
    </button>
  );

  const misconfigured = mode === 'alarm' ? !widget.entityId : codes.length === 0;

  return (
    <div
      onMouseDown={isEditing ? onMouseDown : undefined}
      className={cn(
        'absolute group/widget overflow-hidden flex flex-col',
        // Editor draws what the live view / HA panel draw (WYSIWYG).
        widget.noBorder ? 'border-transparent' : 'border border-border',
        !widget.noBorder && !widget.transparentBackground && 'shadow-sm',
      )}
      style={{
        left: `${widget.x}px`,
        top: `${widget.y}px`,
        width: `${widget.width}px`,
        height: `${widget.height}px`,
        transform: `rotate(${widget.rotation || 0}deg)`,
        backgroundColor: widget.transparentBackground ? 'transparent' : (widget.backgroundColor || 'hsl(var(--card))'),
        borderRadius: `${widget.borderRadiusTopLeft ?? 14}px ${widget.borderRadiusTopRight ?? 14}px ${widget.borderRadiusBottomRight ?? 14}px ${widget.borderRadiusBottomLeft ?? 14}px`,
        padding: `${pad}px`,
        alignItems: 'center',
      }}
    >
      {/* State line (alarm) */}
      {showStateLine && stateMeta && (
        <div className="flex shrink-0 items-center justify-center gap-1.5" style={{ height: stateH, fontFamily, fontSize: `${Math.max(10, digitFontSize * 0.55)}px`, color: stateMeta.color, fontWeight: 600 }}>
          {isArmedish ? <Shield size={Math.max(11, digitFontSize * 0.55)} /> : <ShieldCheck size={Math.max(11, digitFontSize * 0.55)} />}
          {stateMeta.label}
        </div>
      )}

      {/* Entry dots */}
      <div className="flex shrink-0 items-center justify-center gap-2" style={{ height: dotsH }}>
        {misconfigured ? (
          <span className="flex items-center text-xs text-destructive"><AlertTriangle size={12} className="mr-1" />{mode === 'alarm' ? 'Select an alarm entity' : 'Set an unlock code'}</span>
        ) : locked ? (
          <span style={{ fontFamily, fontSize: widget.keypadMessageSize ?? 11, color: '#ef4444', fontWeight: 600 }}>
            Locked · try again in {Math.max(0, Math.ceil(((lockedUntil ?? 0) - Date.now()) / 1000))}s
          </span>
        ) : dotCount === 0 ? (
          <span style={{ fontFamily, fontSize: widget.keypadMessageSize ?? 11, color: feedback === 'error' ? '#ef4444' : btnText, opacity: feedback === 'error' ? 1 : 0.4 }}>
            {feedback === 'error' ? (widget.keypadErrorText || 'Wrong code') : (widget.keypadPromptText || 'Enter code')}
          </span>
        ) : (
          Array.from({ length: dotCount }, (_, i) => (
            <span
              key={i}
              className="rounded-full"
              style={{
                width: Math.max(7, digitFontSize * 0.34),
                height: Math.max(7, digitFontSize * 0.34),
                backgroundColor: feedback === 'error' ? '#ef4444' : feedback === 'success' ? '#22c55e' : accent,
              }}
            />
          ))
        )}
      </div>

      {/* Digit grid — explicit pixel sizes, centered */}
      <div className="grid" style={{ gridTemplateColumns: `repeat(3, ${keySize}px)`, gap: `${gap}px`, width: gridW, marginTop: gap * 0.5, opacity: locked ? 0.35 : 1, transition: 'opacity 200ms' }}>
        {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map(d =>
          renderKey(d, () => pressDigit(d), keyStyle(btnColor, btnText), d, d)
        )}
        {mode === 'unlock'
          ? renderKey('submit', submitUnlock, keyStyle(accent, 'hsl(var(--background))'), <Check size={digitFontSize} strokeWidth={2.6} />, 'Submit')
          : <span key="spacer" />}
        {renderKey('0', () => pressDigit('0'), keyStyle(btnColor, btnText), '0', '0')}
        {renderKey('back', () => updateEntered(enteredRef.current.slice(0, -1)), keyStyle(btnColor, btnText), <Delete size={digitFontSize * 0.8} />, 'Backspace')}
      </div>

      {/* Alarm actions */}
      {mode === 'alarm' && (
        <div className="grid shrink-0 grid-cols-3" style={{ width: gridW, gap: `${gap}px`, height: actionH, marginTop: gap * 0.6 }}>
          {renderKey('disarm', () => alarmCall('alarm_disarm'), { ...keyStyle('rgba(34,197,94,0.18)', '#22c55e'), width: '100%', height: '100%', borderRadius: 10, fontSize: `${Math.max(10, digitFontSize * 0.5)}px` }, 'Disarm', 'Disarm')}
          {renderKey('armhome', () => alarmCall('alarm_arm_home'), { ...keyStyle('rgba(245,158,11,0.18)', '#f59e0b'), width: '100%', height: '100%', borderRadius: 10, fontSize: `${Math.max(10, digitFontSize * 0.5)}px` }, <><Home size={Math.max(11, digitFontSize * 0.5)} className="mr-1" />Home</>, 'Arm Home')}
          {renderKey('armaway', () => alarmCall('alarm_arm_away'), { ...keyStyle('rgba(239,68,68,0.18)', '#ef4444'), width: '100%', height: '100%', borderRadius: 10, fontSize: `${Math.max(10, digitFontSize * 0.5)}px` }, <><Shield size={Math.max(11, digitFontSize * 0.5)} className="mr-1" />Away</>, 'Arm Away')}
        </div>
      )}

      {isEditing && !isDimmed && (
        <div className="absolute top-1 right-1 p-0.5 text-primary opacity-0 group-hover/widget:opacity-100 z-30 cursor-grab transition-opacity duration-150" title="Drag widget">
          <GripVertical size={14} />
        </div>
      )}
    </div>
  );
};
