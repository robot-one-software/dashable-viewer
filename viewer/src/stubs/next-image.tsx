'use client';

// Viewer stub for 'next/image': plain <img>, no optimization pipeline.
import React from 'react';

type NextImageProps = Omit<React.ImgHTMLAttributes<HTMLImageElement>, 'src'> & {
  src: string | { src: string } | undefined;
  fill?: boolean;
  priority?: boolean;
  loader?: unknown;
  quality?: number | string;
  unoptimized?: boolean;
};

const NextImage = React.forwardRef<HTMLImageElement, NextImageProps>(function NextImage(
  { src, alt = '', fill, priority, loader, quality, unoptimized, style, ...rest },
  ref,
) {
  const resolved = typeof src === 'object' && src?.src ? src.src : (src as string | undefined);
  const fillStyle = fill ? { position: 'absolute' as const, inset: 0, width: '100%', height: '100%', objectFit: (style?.objectFit || 'cover') } : {};
  return <img ref={ref} src={resolved} alt={alt} style={{ ...style, ...fillStyle }} {...rest} />;
});

export default NextImage;
