

'use client';

import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import type { WidgetConfig } from '@/types/dashboard';
import { useHomeAssistant } from '@/hooks/useHomeAssistant';
import { useEntityStore } from '@/stores/entityStore';
import { getNestedValueFromPath, DEFAULT_ANIMATION_TYPE, DEFAULT_ANIMATION_DURATION, DEFAULT_ROTATION_SPEED } from './widget-properties/properties-constants';
import { cn } from '@/lib/utils';
import { GripVertical } from 'lucide-react';
import './SplitFlapDisplayWidget.css';

// --- Character Sets ---
const CHAR_SETS = {
  full: ' ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789',
  alpha: ' ABCDEFGHIJKLMNOPQRSTUVWXYZ',
  numeric: ' 0123456789',
};

// --- SplitFlapLetter Component ---
interface SplitFlapLetterProps {
  targetChar: string;
  charSet: string[];
  flipSpeed: number;
  width: number;
  height: number;
  fontSize: number;
}

const SplitFlapLetter: React.FC<SplitFlapLetterProps> = React.memo(({ targetChar, charSet, flipSpeed, width, height, fontSize }) => {
  const [currentCharIndex, setCurrentCharIndex] = useState(0);
  const [nextCharIndex, setNextCharIndex] = useState(0);
  const [angle, setAngle] = useState(0);
  const animationFrameId = useRef<number>();
  const lastUpdateTime = useRef<number>(Date.now());
  const isMounted = useRef(true);

  useEffect(() => {
    isMounted.current = true;
    return () => { isMounted.current = false; };
  }, []);

  useEffect(() => {
    const targetIndex = charSet.indexOf(targetChar);
    setNextCharIndex(targetIndex === -1 ? 0 : targetIndex);
  }, [targetChar, charSet]);

  const animate = useCallback(() => {
    if (!isMounted.current) return;

    if (currentCharIndex !== nextCharIndex) {
      const now = Date.now();
      const delta = now - lastUpdateTime.current;
      lastUpdateTime.current = now; // Update time for next frame
      const speed = 0.25 + flipSpeed;

      setAngle(prevAngle => {
        let newAngle = prevAngle + (speed * delta);
        if (newAngle >= 180) {
          setCurrentCharIndex(prevIndex => (prevIndex + 1) % charSet.length);
          newAngle %= 180;
        }
        return newAngle;
      });
    } else {
      // When target is reached, ensure angle is reset to 0 to stop animation.
      // Calling setAngle(0) is idempotent and won't cause re-renders if already 0.
      setAngle(0);
    }
    animationFrameId.current = requestAnimationFrame(animate);
  }, [currentCharIndex, nextCharIndex, flipSpeed, charSet.length]);

  useEffect(() => {
    animationFrameId.current = requestAnimationFrame(animate);
    return () => {
      if (animationFrameId.current) {
        cancelAnimationFrame(animationFrameId.current);
      }
    };
  }, [animate]);

  const currentChar = charSet[currentCharIndex];
  const nextChar = charSet[(currentCharIndex + 1) % charSet.length];

  return (
    <li className="split-flap-segment" style={{ width, height, fontSize }}>
      {/* Static top half, shows the next character. */}
      <div className="front" style={{ lineHeight: `${height}px` }}>
        {nextChar}
      </div>

      {/* Static bottom half, shows the current character. */}
      <div className="back" style={{ lineHeight: 0 }}>
        {currentChar}
      </div>

      {/* The bottom of the NEXT character. This is on the back of the flipping panel */}
      <div
        className="flip-front"
        style={{
          transform: `rotateX(${180 - angle}deg)`,
          lineHeight: 0
        }}
      >
        {nextChar}
      </div>

      {/* The top of the CURRENT character. This is the part that actually flips. */}
      <div
        className="flip-back"
        style={{
          transform: `rotateX(-${angle}deg)`,
          lineHeight: `${height}px`
        }}
      >
        {currentChar}
      </div>
    </li>
  );
});
SplitFlapLetter.displayName = "SplitFlapLetter";

// --- SplitFlapDisplayWidget Component ---
interface SplitFlapDisplayWidgetProps {
  widget: WidgetConfig;
  isEditing: boolean;
  onMouseDown: (event: React.MouseEvent<HTMLDivElement>) => void;
}

export const SplitFlapDisplayWidget: React.FC<SplitFlapDisplayWidgetProps> = ({ widget, isEditing, onMouseDown }) => {
  const { entitiesByConnection } = useEntityStore();
  const { activeConnectionDetails } = useHomeAssistant();

  const entity = useMemo(() => {
    const connId = widget.haConnectionId || activeConnectionDetails?.id;
    return connId && widget.entityId ? (entitiesByConnection.get(connId) || {})[widget.entityId] : null;
  }, [widget.haConnectionId, widget.entityId, activeConnectionDetails, entitiesByConnection]);

  const textToDisplay = useMemo(() => {
    if (isEditing) return "SPLIT FLAP DISPLAY";
    const rawValue = getNestedValueFromPath(entity, widget.valueAttributePath || 'state');
    return String(rawValue ?? '');
  }, [isEditing, entity, widget.valueAttributePath]);

  const {
    splitFlapCharsPerLine = 10,
    splitFlapNumLines = 1,
    splitFlapFlipSpeed = 0.25,
    splitFlapCharSet = 'full',
    textAlign = 'center',
    splitFlapTextColor = '#CCCCCC', // Lighter default
    splitFlapBackgroundColor = '#222222',
    splitFlapBorderColor = '#000000',
    splitFlapBorderWidth = 5,
  } = widget;

  const charSetArray = useMemo(() => CHAR_SETS[splitFlapCharSet].split(''), [splitFlapCharSet]);

  const processedText = useMemo(() => {
    const totalChars = splitFlapCharsPerLine * splitFlapNumLines;
    let processed = textToDisplay.toUpperCase();
    if (processed.length > totalChars) {
      processed = processed.substring(0, totalChars - 3) + '...';
    }

    const lines = [];
    for (let i = 0; i < splitFlapNumLines; i++) {
      let line = processed.substring(i * splitFlapCharsPerLine, (i + 1) * splitFlapCharsPerLine);
      if (line.length < splitFlapCharsPerLine) {
        if (textAlign === 'left') {
          line = line.padEnd(splitFlapCharsPerLine, ' ');
        } else if (textAlign === 'right') {
          line = line.padStart(splitFlapCharsPerLine, ' ');
        } else { // center
          const padding = splitFlapCharsPerLine - line.length;
          const leftPad = Math.floor(padding / 2);
          line = ' '.repeat(leftPad) + line + ' '.repeat(padding - leftPad);
        }
      }
      lines.push(line);
    }
    return lines;
  }, [textToDisplay, splitFlapCharsPerLine, splitFlapNumLines, textAlign]);

  const widgetContainerStyles: React.CSSProperties = {
    left: `${widget.x}px`,
    top: `${widget.y}px`,
    width: `${widget.width}px`,
    height: `${widget.height}px`,
    zIndex: widget.zIndex,
    transform: `rotate(${widget.rotation || 0}deg) scaleX(${widget.flipHorizontal ? -1 : 1}) scaleY(${widget.flipVertical ? -1 : 1})`,
  };

  const letterHeight = (widget.height - (splitFlapNumLines - 1) * 4 - 20) / splitFlapNumLines;
  const letterWidth = (widget.width - (splitFlapCharsPerLine - 1) * 4 - 20) / splitFlapCharsPerLine;
  const fontSize = Math.min(letterWidth, letterHeight) * 0.9;

  // Animation Logic
  const animationType = widget.animationType ?? DEFAULT_ANIMATION_TYPE;
  const animationDuration = widget.animationDuration ?? DEFAULT_ANIMATION_DURATION;
  const animationRotationSpeed = widget.animationRotationSpeed ?? DEFAULT_ROTATION_SPEED;

  const animationClasses = cn(
    animationType === 'fade' && 'animate-fade-in-out',
    animationType === 'rotate' && 'animate-spin-continuous',
    animationType === 'rotate-reverse' && 'animate-spin-continuous-reverse',
    animationType === 'shimmer' && 'animate-shimmer',
    animationType === 'glitch' && 'animate-glitch',
    animationType === 'bass' && 'animate-bass',
    (animationType as string) === 'pulse' && 'animate-pulse',
    (animationType as string) === 'bounce' && 'animate-bounce',
  );

  const animationStyles: React.CSSProperties = {
    '--animation-duration': `${animationDuration}s`,
    '--animation-rotation-speed': `${animationRotationSpeed}s`,
  } as React.CSSProperties & Record<string, string>;

  return (
    <div
      onMouseDown={isEditing ? onMouseDown : undefined}
      className={cn("absolute group/widget overflow-hidden", isEditing ? "border-dashed border-primary" : "border-transparent")}
      style={widgetContainerStyles}
    >
      <div className={cn("split-flap-container w-full h-full", animationClasses)} style={animationStyles}>
        <div className="split-flap-widget" style={{
          borderColor: splitFlapBorderColor,
          borderWidth: `${splitFlapBorderWidth}px`,
          '--text-color': splitFlapTextColor,
          '--bg-color': splitFlapBackgroundColor
        } as React.CSSProperties}>
          {processedText.map((line, lineIndex) => (
            <ul key={lineIndex} className="split-flap-line">
              {line.split('').map((char, charIndex) => (
                <SplitFlapLetter
                  key={`${lineIndex}-${charIndex}`}
                  targetChar={char}
                  charSet={charSetArray}
                  flipSpeed={splitFlapFlipSpeed}
                  width={letterWidth}
                  height={letterHeight}
                  fontSize={fontSize}
                />
              ))}
            </ul>
          ))}
        </div>
      </div>
      {isEditing && (
        <div className="absolute top-1 right-1 p-0.5 text-primary opacity-0 group-hover/widget:opacity-100 z-30 cursor-grab transition-opacity duration-150" title="Drag widget">
          <GripVertical size={14} />
        </div>
      )}
    </div>
  );
};

export default SplitFlapDisplayWidget;
