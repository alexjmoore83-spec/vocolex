import { useId } from "react";

interface Props {
  seed: number;
  title: string;
  size?: number | string;
  className?: string;
  rounded?: number | string;
}

function initials(title: string): string {
  const words = title.replace(/[^\p{L}\p{N}\s]/gu, "").trim().split(/\s+/).filter(Boolean);
  if (!words.length) return "♪";
  if (words.length === 1) return words[0].slice(0, 1).toUpperCase();
  return (words[0][0] + words[1][0]).toUpperCase();
}

function Star({ x, y, s = 1, fill = "#fff", opacity = 0.9 }: { x: number; y: number; s?: number; fill?: string; opacity?: number }) {
  return (
    <path
      d={`M${x} ${y - 9 * s} C${x + 1.6 * s} ${y - 3 * s} ${x + 3 * s} ${y - 1.6 * s} ${x + 9 * s} ${y} C${x + 3 * s} ${y + 1.6 * s} ${x + 1.6 * s} ${y + 3 * s} ${x} ${y + 9 * s} C${x - 1.6 * s} ${y + 3 * s} ${x - 3 * s} ${y + 1.6 * s} ${x - 9 * s} ${y} C${x - 3 * s} ${y - 1.6 * s} ${x - 1.6 * s} ${y - 3 * s} ${x} ${y - 9 * s}Z`}
      fill={fill}
      opacity={opacity}
    />
  );
}

export default function CoverArt({ seed, title, size = 160, className = "", rounded = 28 }: Props) {
  const uid = useId().replace(/[^a-zA-Z0-9]/g, "");
  const v = ((seed % 6) + 6) % 6;
  const letters = initials(title);
  const showText = typeof size === "number" ? size >= 78 : true;

  const backgrounds: Record<number, [string, string, string]> = {
    0: ["#FF7AB8", "#A574FF", "#5B3BD8"],
    1: ["#FFC26B", "#FF8B9E", "#FF6F91"],
    2: ["#FF5CA8", "#FF8FD6", "#76D8FF"],
    3: ["#5FE3D0", "#58B7FF", "#9D8CFF"],
    4: ["#C084FF", "#8755F0", "#FF6FB5"],
    5: ["#5D8DF5", "#8C6DFF", "#FF7EC6"],
  };
  const [c1, c2, c3] = backgrounds[v];

  return (
    <div
      className={`cover-art ${className}`}
      style={{ width: size, height: size, borderRadius: rounded, flexBasis: typeof size === "number" ? size : undefined }}
      aria-label={`${title} cover art`}
    >
      <svg viewBox="0 0 240 240" width="100%" height="100%" role="img" aria-hidden="true">
        <defs>
          <linearGradient id={`bg${uid}`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor={c1} />
            <stop offset="52%" stopColor={c2} />
            <stop offset="100%" stopColor={c3} />
          </linearGradient>
          <radialGradient id={`glow${uid}`} cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#fff" stopOpacity="0.85" />
            <stop offset="100%" stopColor="#fff" stopOpacity="0" />
          </radialGradient>
          <linearGradient id={`shine${uid}`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#fff" stopOpacity="0.28" />
            <stop offset="45%" stopColor="#fff" stopOpacity="0" />
          </linearGradient>
          <filter id={`blur${uid}`} x="-40%" y="-40%" width="180%" height="180%">
            <feGaussianBlur stdDeviation="10" />
          </filter>
          <clipPath id={`clip${uid}`}>
            <rect width="240" height="240" rx="0" />
          </clipPath>
        </defs>
        <g clipPath={`url(#clip${uid})`}>
          <rect width="240" height="240" fill={`url(#bg${uid})`} />

          {v === 0 && (
            <>
              <circle cx="172" cy="82" r="74" fill={`url(#glow${uid})`} opacity="0.6" />
              <circle cx="172" cy="84" r="42" fill="#FFE8A9" opacity="0.96" />
              <circle cx="158" cy="76" r="38" fill={c1} opacity="0.34" />
              <g transform="translate(72 168)" opacity="0.92">
                {[0, 72, 144, 216, 288].map((ang) => (
                  <ellipse key={ang} cx="0" cy="-32" rx="17" ry="32" fill={ang % 144 === 0 ? "#FFD0E7" : "#FFE3C2"} opacity="0.9" transform={`rotate(${ang}) translate(0 -8)`} />
                ))}
                <circle r="13" fill="#FF8A5C" />
              </g>
              <path d="M0 194 C48 168 92 214 140 190 C182 168 208 184 240 166 L240 240 L0 240Z" fill="#3D2498" opacity="0.45" />
              <path d="M0 212 C56 190 104 228 156 204 C190 190 216 202 240 190 L240 240 L0 240Z" fill="#2A176F" opacity="0.5" />
              <Star x={48} y={52} s={0.8} fill="#FFF3B0" />
              <Star x={210} y={138} s={0.6} fill="#fff" opacity={0.85} />
              <Star x={126} y={36} s={0.45} fill="#fff" opacity={0.8} />
              <circle cx="34" cy="112" r="3" fill="#fff" opacity="0.7" />
              <circle cx="196" cy="30" r="2.5" fill="#FFF3B0" opacity="0.9" />
            </>
          )}

          {v === 1 && (
            <>
              <circle cx="120" cy="122" r="92" fill={`url(#glow${uid})`} opacity="0.5" />
              <circle cx="120" cy="122" r="62" fill="#FFF0B5" opacity="0.97" />
              <circle cx="120" cy="122" r="50" fill="none" stroke="#FF8A6B" strokeWidth="2" opacity="0.4" strokeDasharray="4 9" />
              <path d="M0 160 C40 140 80 150 120 162 C160 174 198 146 240 156 L240 240 L0 240Z" fill="#D94F7C" opacity="0.65" />
              <path d="M0 184 C46 164 92 190 138 178 C178 168 210 180 240 170 L240 240 L0 240Z" fill="#8E2F6A" opacity="0.72" />
              <path d="M0 208 C52 196 98 214 150 202 C192 192 218 204 240 198 L240 240 L0 240Z" fill="#4B1D57" opacity="0.8" />
              <path d="M60 68 q10 -12 20 0 q10 12 20 0" stroke="#8E2F6A" strokeWidth="3" fill="none" strokeLinecap="round" opacity="0.75" />
              <path d="M148 56 q8 -10 16 0 q8 10 16 0" stroke="#8E2F6A" strokeWidth="2.5" fill="none" strokeLinecap="round" opacity="0.65" />
              <Star x={200} y={48} s={0.7} fill="#fff" opacity={0.85} />
              <Star x={38} y={96} s={0.55} fill="#FFF7D6" />
              <circle cx="190" cy="104" r="4" fill="#fff" opacity="0.65" />
            </>
          )}

          {v === 2 && (
            <>
              <g opacity="0.28" fill="#fff">
                {Array.from({ length: 8 }).map((_, i) =>
                  Array.from({ length: 8 }).map((__, j) =>
                    (i + j) % 2 === 0 ? <rect key={`${i}-${j}`} x={j * 30 - 10} y={i * 30 + 60} width="30" height="30" /> : null,
                  ),
                )}
              </g>
              <g transform="translate(120 98)">
                {Array.from({ length: 12 }).map((_, i) => (
                  <path key={i} d="M0 -12 L6 -70 L-6 -70 Z" fill={i % 2 === 0 ? "#FFF3A6" : "#fff"} opacity={i % 2 === 0 ? 0.96 : 0.82} transform={`rotate(${i * 30})`} />
                ))}
                <circle r="30" fill="#fff" opacity="0.95" />
                <circle r="21" fill="#FF6AAE" />
                <circle r="10" fill="#FFF3A6" />
              </g>
              <path d="M0 184 C48 158 92 204 140 180 C182 160 210 176 240 162 L240 240 L0 240Z" fill="#5A3BD6" opacity="0.55" />
              <path d="M0 208 C56 188 100 222 152 200 C190 186 218 198 240 188 L240 240 L0 240Z" fill="#3A249B" opacity="0.62" />
              <g transform="translate(186 174)">
                <circle cx="-14" cy="8" r="13" fill="#FF3D7F" />
                <circle cx="14" cy="8" r="13" fill="#FF3D7F" />
                <path d="M-14 8 C-12 -20 12 -20 14 8" stroke="#3D8B5B" strokeWidth="3.5" fill="none" strokeLinecap="round" />
                <path d="M12 -12 C26 -24 34 -16 32 -6" stroke="#3D8B5B" strokeWidth="3.5" fill="none" strokeLinecap="round" />
              </g>
              <Star x={38} y={56} s={0.75} fill="#fff" />
              <Star x={204} y={44} s={0.55} fill="#FFF3A6" />
              <Star x={36} y={146} s={0.5} fill="#FFF3A6" />
            </>
          )}

          {v === 3 && (
            <>
              <circle cx="70" cy="70" r="60" fill={`url(#glow${uid})`} opacity="0.55" />
              <circle cx="70" cy="72" r="36" fill="#fff" opacity="0.3" />
              <circle cx="64" cy="64" r="12" fill="#fff" opacity="0.55" />
              <circle cx="170" cy="58" r="24" fill="#fff" opacity="0.28" />
              <circle cx="165" cy="52" r="8" fill="#fff" opacity="0.55" />
              <circle cx="196" cy="116" r="14" fill="#fff" opacity="0.34" />
              <circle cx="118" cy="108" r="10" fill="#FFF2A9" opacity="0.75" />
              <circle cx="42" cy="134" r="7" fill="#fff" opacity="0.4" />
              <path d="M0 170 C40 140 80 200 120 172 C160 144 200 188 240 160 L240 240 L0 240Z" fill="#3E6FE0" opacity="0.55" />
              <path d="M0 194 C44 168 84 218 128 192 C168 170 204 204 240 184 L240 240 L0 240Z" fill="#5B3DD6" opacity="0.68" />
              <path d="M0 216 C46 200 94 228 142 210 C184 194 214 216 240 204 L240 240 L0 240Z" fill="#3A238F" opacity="0.78" />
              <Star x={160} y={116} s={0.7} fill="#fff" />
              <Star x={36} y={100} s={0.5} fill="#FFF5B8" />
              <Star x={208} y={76} s={0.4} fill="#fff" opacity={0.8} />
            </>
          )}

          {v === 4 && (
            <>
              <circle cx="170" cy="70" r="66" fill={`url(#glow${uid})`} opacity="0.55" />
              <path d="M170 78 C150 56 120 64 126 94 C131 118 170 140 170 150 C170 140 209 118 214 94 C220 64 190 56 170 78Z" fill="#FFD1E8" opacity="0.95" />
              <path d="M170 78 C150 56 120 64 126 94 C131 118 170 140 170 150 C170 140 209 118 214 94 C220 64 190 56 170 78Z" fill="none" stroke="#fff" strokeWidth="3" opacity="0.55" />
              <path d="M0 176 C44 148 86 196 134 172 C176 152 212 174 240 158 L240 240 L0 240Z" fill="#54289E" opacity="0.55" />
              <path d="M0 204 C52 180 98 222 152 196 C192 180 220 198 240 186 L240 240 L0 240Z" fill="#391A7A" opacity="0.65" />
              <Star x={48} y={58} s={0.8} fill="#FFF2A9" />
              <Star x={92} y={100} s={0.48} fill="#fff" opacity={0.85} />
              <Star x={208} y={154} s={0.6} fill="#fff" opacity={0.85} />
              <Star x={42} y={132} s={0.4} fill="#fff" opacity={0.7} />
              <path d="M196 34 l4 8 8 4 -8 4 -4 8 -4 -8 -8 -4 8 -4z" fill="#fff" opacity="0.75" />
            </>
          )}

          {v === 5 && (
            <>
              <circle cx="126" cy="112" r="86" fill="#291457" opacity="0.82" />
              <circle cx="126" cy="112" r="76" fill="none" stroke="#fff" strokeWidth="1.5" opacity="0.22" />
              <circle cx="126" cy="112" r="64" fill="none" stroke="#fff" strokeWidth="1.5" opacity="0.18" />
              <circle cx="126" cy="112" r="52" fill="none" stroke="#fff" strokeWidth="1.5" opacity="0.16" />
              <circle cx="126" cy="112" r="38" fill={`url(#bg${uid})`} transform="rotate(30 126 112)" />
              <circle cx="126" cy="112" r="32" fill="none" stroke="#fff" strokeWidth="1.5" opacity="0.45" />
              <circle cx="126" cy="112" r="7" fill="#fff" opacity="0.92" />
              <path d="M70 82 A72 72 0 0 1 156 46" stroke="#fff" strokeWidth="5" fill="none" strokeLinecap="round" opacity="0.32" />
              <path d="M0 196 C44 172 86 208 132 188 C176 168 212 186 240 172 L240 240 L0 240Z" fill="#2A176F" opacity="0.55" />
              <path d="M0 216 C50 198 94 226 146 208 C188 194 216 208 240 198 L240 240 L0 240Z" fill="#1D0E54" opacity="0.62" />
              <Star x={44} y={56} s={0.8} fill="#FFF2A9" />
              <Star x={208} y={50} s={0.55} fill="#fff" opacity={0.85} />
              <Star x={208} y={164} s={0.5} fill="#FFE0F0" />
              <circle cx="34" cy="146" r="4" fill="#fff" opacity="0.6" />
            </>
          )}

          {/* top gloss */}
          <rect width="240" height="240" fill={`url(#shine${uid})`} />
          <rect x="0" y="0" width="240" height="240" fill="none" stroke="#fff" strokeOpacity="0.28" strokeWidth="2" />
        </g>
        {showText && (
          <>
            <text x="20" y="30" fontFamily="Plus Jakarta Sans, sans-serif" fontSize="8.5" fontWeight="700" letterSpacing="2.2" fill="#fff" opacity="0.82">
              VOCOLEX
            </text>
            <text x="20" y="216" fontFamily="Fraunces, Georgia, serif" fontSize={letters.length > 1 ? 48 : 56} fontWeight="700" fontStyle="italic" fill="#fff" opacity="0.96" letterSpacing="-2">
              {letters}
            </text>
            <text x="218" y="31" textAnchor="end" fontFamily="Plus Jakarta Sans, sans-serif" fontSize="7.5" fontWeight="700" letterSpacing="1.8" fill="#fff" opacity="0.78">
              ORIGINAL
            </text>
          </>
        )}
      </svg>
      <span className="cover-grain" aria-hidden="true" />
    </div>
  );
}
