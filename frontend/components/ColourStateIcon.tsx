import { useId } from "react";

/**
 * The Colour button on the rail: Illustrator's Fill / Stroke ("Stroke updated.svg").
 * The rounded square is the fill, the thick ring behind it the stroke, the curved arrow swaps them.
 * Each shows its real colour; None is white with a red slash. The active box is drawn in front.
 * Parts carry data-fs="fill" | "stroke" | "swap" so a click knows what it hit.
 */
const RING = "M945 648H1286A170 170 0 0 1 1456 818V1160A170 170 0 0 1 1286 1330H945A170 170 0 0 1 775 1160V818A170 170 0 0 1 945 648Z"
  + "M963 748H1266A90 90 0 0 1 1356 838V1140A90 90 0 0 1 1266 1230H963A90 90 0 0 1 873 1140V838A90 90 0 0 1 963 748Z";

/** Black outline on light colours, white outline on dark ones (a black stroke ring stays visible on the dark rail). */
const outlineFor = (hex: string) => {
  const value = hex.replace("#", "");
  const full = value.length === 3 ? value.split("").map((c) => c + c).join("") : value.slice(0, 6);
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16) / 255);
  return 0.299 * r + 0.587 * g + 0.114 * b > 0.55 ? "#000" : "#fff";
};

export default function ColourStateIcon({ fill, stroke, front = "fill" }: { fill: string | null; stroke: string | null; front?: "fill" | "stroke" }) {
  const uid = useId().replace(/:/g, "");
  const fillColour = fill || "#ffffff", strokeColour = stroke || "#ffffff";
  const ring = (
    <g data-fs="stroke">
      <path d={RING} fillRule="evenodd" fill={strokeColour} stroke={outlineFor(strokeColour)} strokeWidth="18" />
      {!stroke && <g clipPath={`url(#${uid}r)`}><line x1="815" y1="1295" x2="1425" y2="690" stroke="#d60505" strokeWidth="36" /></g>}
    </g>
  );
  const square = (
    <g data-fs="fill">
      <rect x="410" y="332" width="718" height="720" rx="130" fill={fillColour} stroke={outlineFor(fillColour)} strokeWidth="18" />
      {!fill && <g clipPath={`url(#${uid}f)`}><line x1="440" y1="1030" x2="1100" y2="360" stroke="#d60505" strokeWidth="36" /></g>}
    </g>
  );
  return (
    <svg className="cb-colour-state" viewBox="395 318 1135 1028" aria-hidden="true">
      <defs>
        <clipPath id={`${uid}f`}><rect x="410" y="332" width="718" height="720" rx="130" /></clipPath>
        <clipPath id={`${uid}r`}><path d={RING} clipRule="evenodd" /></clipPath>
      </defs>
      {front === "fill" ? <>{ring}{square}</> : <>{square}{ring}</>}
      <g data-fs="swap">
        <rect x="1250" y="318" width="290" height="280" fill="transparent" />
        <path d="M1338 374A140 140 0 0 1 1478 512" fill="none" stroke="#fff" strokeWidth="20" />
        <polygon points="1272,374 1338,336 1338,412" fill="#fff" />
        <polygon points="1441,512 1517,512 1479,577" fill="#fff" />
      </g>
    </svg>
  );
}
