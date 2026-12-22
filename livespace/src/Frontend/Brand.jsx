// The Livespace figures, redrawn as vectors from the app logo.
import React from "react";

/** The two hugging figures from the logo. */
export function Mark({ className = "", title }) {
  return (
    <svg
      className={`mark ${className}`}
      viewBox="150 212 726 644"
      role={title ? "img" : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
    >
      <g fill="#2cc9c0">
        <circle cx="370" cy="335" r="113" />
        <path d="M318 424C205 440 162 536 162 612c0 112 126 198 262 222-6-92-6-160 2-224 8-66 30-116 72-150-30-26-60-34-90-38z" />
      </g>
      <g fill="#45e3da">
        <circle cx="655" cy="335" r="112" />
        <path d="M604 424C486 446 440 560 438 680c0 60 2 110 6 156 200 24 402-94 402-226 0-26-4-46-11-62-52 8-92-26-92-68 0-10 1-18 4-26-14-12-30-22-46-30z" />
        <circle cx="812" cy="480" r="54" />
      </g>
      <g fill="none" stroke="#062a2c" strokeWidth="19" strokeLinecap="round">
        <path d="M346 373q40 44 80 0" />
        <path d="M594 373q40 44 80 0" />
      </g>
    </svg>
  );
}

function Figure({ x, y, s = 1, fill, ink = "#062a2c", tilt = 0, delay = 0, hand }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${s}) rotate(${tilt})`}>
      <g className="figure" style={{ animationDelay: `${delay}s` }}>
        <path
          fill={fill}
          d="M-128 330C-150 120-96-42-34-62 L34-62C96-42 150 120 128 330Z"
        />
        <circle cx="0" cy="-112" r="72" fill={fill} />
        <path d="M-10-90q26 28 52 0" fill="none" stroke={ink} strokeWidth="11" strokeLinecap="round" />
        {hand && <circle cx={hand[0]} cy={hand[1]} r="31" fill={fill} stroke={hand[2]} strokeWidth="9" />}
      </g>
    </g>
  );
}

/** A crowd of friends leaning on each other. Bodies run off the bottom edge. */
export function Huddle({ className = "", align = "xMidYMax" }) {
  return (
    <svg className={className} viewBox="0 0 900 420" preserveAspectRatio={`${align} slice`} aria-hidden="true">
      <Figure x={90} y={250} s={0.86} fill="#14575a" tilt={4} delay={-1.2} />
      <Figure x={330} y={210} s={0.9} fill="#1a6a6b" tilt={-3} delay={-2.6} />
      <Figure x={585} y={215} s={0.88} fill="#14575a" tilt={3} delay={-0.4} />
      <Figure x={820} y={235} s={0.9} fill="#1a6a6b" tilt={-5} delay={-3.1} />
      <Figure x={205} y={310} s={0.95} fill="#f7c65b" tilt={5} delay={-2} />
      <Figure x={690} y={300} s={1} fill="#ff8a6b" tilt={-5} delay={-1.6} />
      <Figure x={385} y={300} s={1.02} fill="#2cc9c0" tilt={4} delay={-0.8} />
      <Figure x={535} y={318} s={1.02} fill="#45e3da" tilt={-3} delay={-2.3} hand={[132, 26, "#ff8a6b"]} />
    </svg>
  );
}
