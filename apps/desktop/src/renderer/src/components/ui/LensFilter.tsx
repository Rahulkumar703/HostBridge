/**
 * Hidden SVG filter for the `glass-lens` class (refraction on the call bar only; GPU-heavy, so
 * mount it once and use the class on one element). Remove the class to drop the effect.
 */
export function LensFilter() {
  return (
    <svg aria-hidden="true" focusable="false" width="0" height="0" className="absolute">
      <filter
        id="hb-lens"
        x="-20px"
        y="-20px"
        width="calc(100% + 40px)"
        height="calc(100% + 40px)"
        colorInterpolationFilters="sRGB"
      >
        <feTurbulence type="fractalNoise" baseFrequency="0.012" numOctaves="2" seed="3" />
        <feDisplacementMap
          in="SourceGraphic"
          scale="12"
          xChannelSelector="R"
          yChannelSelector="G"
        />
      </filter>
    </svg>
  );
}
