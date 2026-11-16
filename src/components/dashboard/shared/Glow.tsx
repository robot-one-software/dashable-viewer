import React from 'react';
import { cn } from '@/lib/utils';

interface GlowProps {
    color?: string;
    className?: string;
    style?: React.CSSProperties;
}

export const Glow: React.FC<GlowProps> = ({
    color = '#3b82f6',
    className,
    style
}) => {
    return (
        <div
            className={cn("absolute inset-0 animate-glow pointer-events-none rounded-full overflow-visible", className)}
            style={{
                backgroundColor: color,
                ...style
            }}
        />
    );
};
