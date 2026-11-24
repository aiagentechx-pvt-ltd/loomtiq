import type { SVGProps } from 'react';

function Svg(props: SVGProps<SVGSVGElement>) {
  return (
    <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="none" {...props}>
      {props.children}
    </svg>
  );
}

export function IconMenu() {
  return (
    <Svg>
      <path d="M2 4h12M2 8h12M2 12h12" stroke="currentColor" strokeWidth="1.5" />
    </Svg>
  );
}

export function IconBell() {
  return (
    <Svg>
      <path
        d="M8 2.5a3.5 3.5 0 0 0-3.5 3.5v2.2L3 10.5h10l-1.5-2.3V6A3.5 3.5 0 0 0 8 2.5Z"
        stroke="currentColor"
        strokeWidth="1.5"
      />
      <path d="M6.5 12.5a1.5 1.5 0 0 0 3 0" stroke="currentColor" strokeWidth="1.5" />
    </Svg>
  );
}

export function IconPanel() {
  return (
    <Svg>
      <rect x="2" y="3" width="12" height="10" rx="1.5" stroke="currentColor" strokeWidth="1.5" />
      <path d="M10 3v10" stroke="currentColor" strokeWidth="1.5" />
    </Svg>
  );
}

export function IconClose() {
  return (
    <Svg>
      <path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="1.5" />
    </Svg>
  );
}

export function IconEye() {
  return (
    <Svg>
      <path
        d="M1.5 8S4 3.5 8 3.5 14.5 8 14.5 8 12 12.5 8 12.5 1.5 8 1.5 8Z"
        stroke="currentColor"
        strokeWidth="1.5"
      />
      <circle cx="8" cy="8" r="2" stroke="currentColor" strokeWidth="1.5" />
    </Svg>
  );
}

export function IconEyeOff() {
  return (
    <Svg>
      <path
        d="M1.5 8S4 3.5 8 3.5 14.5 8 14.5 8 12 12.5 8 12.5 1.5 8 1.5 8Z"
        stroke="currentColor"
        strokeWidth="1.5"
      />
      <path d="M2.5 13.5l11-11" stroke="currentColor" strokeWidth="1.5" />
    </Svg>
  );
}
