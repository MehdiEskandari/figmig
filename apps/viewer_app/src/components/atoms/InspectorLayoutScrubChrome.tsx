import type { LayoutState } from "../../features/inspector-layout/store";
export function layoutScrubCursorPosition(
  x: number,
  y: number,
  width: number,
  height: number,
) {
  const min = 8,
    maxX = Math.max(width - min, min),
    maxY = Math.max(height - min, min),
    span = Math.max(maxX - min, 1);
  if (x > maxX) x = min + ((x - maxX) % span);
  else if (x < min) x = maxX - ((min - x) % span);
  return {
    x: Math.round(x),
    y: Math.round(Math.max(min, Math.min(y, maxY)) - 8),
  };
}
export function InspectorLayoutScrubChrome({
  scrub,
  fixed,
  width,
  height,
}: {
  scrub: LayoutState["scrub"];
  fixed: boolean;
  width: number;
  height: number;
}) {
  if (!scrub?.active) return null;
  const point = layoutScrubCursorPosition(
      scrub.cursorX,
      scrub.y,
      width,
      height,
    ),
    path =
      "M 15 4.5L 15 2L 11.5 5.5L 15 9L 15 6.5L 31 6.5L 31 9L 34.5 5.5L 31 2L 31 4.5Z";
  return (
    <>
      <div
        className="design-scrub-cursor"
        aria-hidden="true"
        style={{ transform: `translate3d(${point.x}px, ${point.y}px, 0)` }}
      >
        <svg
          width="46"
          height="15"
          viewBox="0 0 46 15"
          className="design-scrub-cursor-svg"
          aria-hidden="true"
          focusable="false"
        >
          <g transform="translate(2 3)">
            <path
              className="design-scrub-cursor-background"
              strokeWidth="2"
              fillRule="evenodd"
              d={path}
            />
            <path
              className="design-scrub-cursor-foreground"
              fillRule="evenodd"
              d={path}
            />
          </g>
        </svg>
      </div>
      {!fixed && (
        <div
          className="design-scrub-speed-toast"
          aria-hidden="true"
          data-scrub-speed-multiplier={scrub.speedMultiplier}
        >
          Scrubbing at {scrub.speedMultiplier}x
        </div>
      )}
    </>
  );
}
