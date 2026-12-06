"use client";

import clsx from "clsx";
import React, { forwardRef, useRef, useState } from "react";
import { useResponsiveContainer } from "../../hooks/useResponsiveContainer";
import { mediaUrl, toCssUrl } from "../_shared/utils/safeUrl";
import { imageBlockStyles, names } from "./imageBlock.styles";

export interface ImageBlockProps extends React.HTMLAttributes<HTMLDivElement> {
  src: string;
  alt?: string;
  imageLoading?: boolean;
}

export const ImageBlock = forwardRef<HTMLDivElement, ImageBlockProps>(
  ({ src, alt, className, imageLoading, ...rest }, ref) => {
    const styles = imageBlockStyles;
    const [isImageLoading, setIsImageLoading] = useState<boolean>(imageLoading ?? true);
    const [hasError, setHasError] = useState<boolean>(false);
    const containerRef = useRef<HTMLDivElement>(null);
    const { breakpoint } = useResponsiveContainer(containerRef);
    const isMobile = breakpoint === "mobile";

    if (!src) return null;

    // Hardened fork (AUDIT.md L1): `src` comes from model output. Validate
    // it as media (http(s) or raster data: only) and never interpolate it
    // raw into a CSS url() — toCssUrl quotes and escapes it. Unsafe src
    // renders nothing instead of a live request.
    const safeSrc = mediaUrl(src);
    if (!safeSrc) return null;
    const bgImage = toCssUrl(safeSrc);

    return (
      <div
        ref={(node) => {
          (containerRef as React.MutableRefObject<HTMLDivElement | null>).current = node;
          if (typeof ref === "function") ref(node);
          else if (ref) (ref as React.MutableRefObject<HTMLDivElement | null>).current = node;
        }}
        className={clsx(styles.root, names.root, className)}
        data-breakpoint={isMobile ? "mobile" : breakpoint}
        data-error={hasError || undefined}
        data-loading={isImageLoading || undefined}
        style={
          bgImage && !hasError
            ? ({ "--_openui-image-block-background": bgImage } as React.CSSProperties)
            : undefined
        }
        {...rest}
      >
        <img
          src={safeSrc}
          alt={alt}
          className={clsx(styles.image, names.image)}
          data-breakpoint={isMobile ? "mobile" : breakpoint}
          data-error={hasError || undefined}
          onLoad={() => {
            setIsImageLoading(false);
            setHasError(false);
          }}
          onError={() => {
            setIsImageLoading(false);
            setHasError(true);
          }}
        />
        {isImageLoading && <div className={clsx(styles.loader, names.loader)} />}
      </div>
    );
  },
);

ImageBlock.displayName = "ImageBlock";
