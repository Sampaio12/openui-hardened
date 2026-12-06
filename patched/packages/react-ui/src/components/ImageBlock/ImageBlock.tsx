import clsx from "clsx";
import React, { forwardRef, useRef, useState } from "react";
import { useResponsiveContainer } from "../../hooks/useResponsiveContainer";
import { mediaUrl, toCssUrl } from "../../_shared/utils/safeUrl";

export interface ImageBlockProps extends React.HTMLAttributes<HTMLDivElement> {
  src: string;
  alt?: string;
  imageLoading?: boolean;
}

export const ImageBlock = forwardRef<HTMLDivElement, ImageBlockProps>(
  ({ src, alt, className, imageLoading, ...rest }, ref) => {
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
        className={clsx(
          "openui-image-block-wrapper",
          {
            "openui-image-block-wrapper--mobile": isMobile,
            "openui-image-block-wrapper--error": hasError,
          },
          className,
        )}
        style={
          bgImage && !hasError
            ? ({ "--bg-image": bgImage } as React.CSSProperties)
            : undefined
        }
        {...rest}
      >
        <img
          src={safeSrc}
          alt={alt}
          className={clsx("openui-image-block-image", {
            "openui-image-block-image--mobile": isMobile,
            "openui-image-block-image--error": hasError,
          })}
          onLoad={() => {
            setIsImageLoading(false);
            setHasError(false);
          }}
          onError={() => {
            setIsImageLoading(false);
            setHasError(true);
          }}
        />
        {isImageLoading && <div className="openui-image-block-loader" />}
      </div>
    );
  },
);

ImageBlock.displayName = "ImageBlock";
