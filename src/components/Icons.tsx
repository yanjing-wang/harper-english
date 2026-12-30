// 统一图标：线性、圆角端点，24×24
interface IconProps {
  size?: number;
  stroke?: number;
}

const base = (size = 24) => ({
  width: size,
  height: size,
  viewBox: '0 0 24 24',
  fill: 'none',
  xmlns: 'http://www.w3.org/2000/svg',
});

const S = {
  stroke: 'currentColor',
  strokeWidth: 1.8,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
};

export function IconBack({ size = 22, stroke = 2 }: IconProps) {
  return (
    <svg {...base(size)}>
      <path d="M15 5 8 12l7 7" {...S} strokeWidth={stroke} />
    </svg>
  );
}

export function IconHome({ size = 22 }: IconProps) {
  return (
    <svg {...base(size)}>
      <path d="M4 10.5 12 4l8 6.5V19a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 19v-8.5Z" {...S} />
      <path d="M9.5 20.5v-6h5v6" {...S} />
    </svg>
  );
}

export function IconMic({ size = 22 }: IconProps) {
  return (
    <svg {...base(size)}>
      <rect x="9" y="3" width="6" height="11" rx="3" {...S} />
      <path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3" {...S} />
    </svg>
  );
}

export function IconChart({ size = 22 }: IconProps) {
  return (
    <svg {...base(size)}>
      <path d="M4 19h16" {...S} />
      <path d="M7 16V9M12 16V5M17 16v-5" {...S} />
    </svg>
  );
}

export function IconGear({ size = 22 }: IconProps) {
  return (
    <svg {...base(size)}>
      <circle cx="12" cy="12" r="3.2" {...S} />
      <path
        d="M12 3.5v2M12 18.5v2M4.9 7.5l1.7 1M17.4 15.5l1.7 1M4.9 16.5l1.7-1M17.4 8.5l1.7-1"
        {...S}
      />
    </svg>
  );
}

export function IconPlay({ size = 22 }: IconProps) {
  return (
    <svg {...base(size)}>
      <path d="M8 5.5v13l10-6.5-10-6.5Z" {...S} />
    </svg>
  );
}

export function IconPause({ size = 22 }: IconProps) {
  return (
    <svg {...base(size)}>
      <path d="M9 5v14M15 5v14" {...S} strokeWidth={2.4} />
    </svg>
  );
}

export function IconStop({ size = 22 }: IconProps) {
  return (
    <svg {...base(size)}>
      <rect x="6.5" y="6.5" width="11" height="11" rx="2.4" fill="currentColor" />
    </svg>
  );
}

export function IconLoop({ size = 22 }: IconProps) {
  return (
    <svg {...base(size)}>
      <path d="M4 9a5 5 0 0 1 5-5h9M20 15a5 5 0 0 1-5 5H6" {...S} />
      <path d="M15.5 1.8 18 4l-2.5 2.2M8.5 22.2 6 20l2.5-2.2" {...S} />
    </svg>
  );
}

export function IconEye({ size = 22 }: IconProps) {
  return (
    <svg {...base(size)}>
      <path d="M2.5 12S6 6.5 12 6.5 21.5 12 21.5 12 18 17.5 12 17.5 2.5 12 2.5 12Z" {...S} />
      <circle cx="12" cy="12" r="2.6" {...S} />
    </svg>
  );
}

export function IconEyeOff({ size = 22 }: IconProps) {
  return (
    <svg {...base(size)}>
      <path d="M4 5l16 14" {...S} />
      <path d="M9.6 7.2A9.9 9.9 0 0 1 12 6.5c6 0 9.5 5.5 9.5 5.5a15 15 0 0 1-3 3.4M6.3 8.6A16 16 0 0 0 2.5 12S6 17.5 12 17.5c1.3 0 2.5-.25 3.5-.66" {...S} />
    </svg>
  );
}

export function IconCheck({ size = 22 }: IconProps) {
  return (
    <svg {...base(size)}>
      <path d="M5 12.5 9.5 17 19 7" {...S} strokeWidth={2.4} />
    </svg>
  );
}

export function IconPlus({ size = 22 }: IconProps) {
  return (
    <svg {...base(size)}>
      <path d="M12 5v14M5 12h14" {...S} strokeWidth={2.2} />
    </svg>
  );
}

export function IconMinus({ size = 22 }: IconProps) {
  return (
    <svg {...base(size)}>
      <path d="M5 12h14" {...S} strokeWidth={2.2} />
    </svg>
  );
}

export function IconChevron({ size = 20 }: IconProps) {
  return (
    <svg {...base(size)}>
      <path d="M9 5l7 7-7 7" {...S} />
    </svg>
  );
}

export function IconDownload({ size = 22 }: IconProps) {
  return (
    <svg {...base(size)}>
      <path d="M12 3v11m0 0 4-4m-4 4-4-4" {...S} />
      <path d="M4 17v2.5a1.5 1.5 0 0 0 1.5 1.5h13a1.5 1.5 0 0 0 1.5-1.5V17" {...S} />
    </svg>
  );
}

export function IconUpload({ size = 22 }: IconProps) {
  return (
    <svg {...base(size)}>
      <path d="M12 16V5m0 0 4 4m-4-4L8 9" {...S} />
      <path d="M4 17v2.5a1.5 1.5 0 0 0 1.5 1.5h13a1.5 1.5 0 0 0 1.5-1.5V17" {...S} />
    </svg>
  );
}

export function IconTrash({ size = 22 }: IconProps) {
  return (
    <svg {...base(size)}>
      <path d="M4 7h16M9 7V4.8A1.8 1.8 0 0 1 10.8 3h2.4A1.8 1.8 0 0 1 15 4.8V7" {...S} />
      <path d="M6.5 7l.8 12.2A1.8 1.8 0 0 0 9.1 21h5.8a1.8 1.8 0 0 0 1.8-1.8L17.5 7" {...S} />
    </svg>
  );
}

export function IconFolder({ size = 22 }: IconProps) {
  return (
    <svg {...base(size)}>
      <path d="M3.5 7.5A1.5 1.5 0 0 1 5 6h4l2 2.5h8A1.5 1.5 0 0 1 20.5 10v7A1.5 1.5 0 0 1 19 18.5H5A1.5 1.5 0 0 1 3.5 17V7.5Z" {...S} />
    </svg>
  );
}

export function IconClock({ size = 22 }: IconProps) {
  return (
    <svg {...base(size)}>
      <circle cx="12" cy="12" r="8.5" {...S} />
      <path d="M12 7.5V12l3 2" {...S} />
    </svg>
  );
}

export function IconCopy({ size = 22 }: IconProps) {
  return (
    <svg {...base(size)}>
      <rect x="8" y="8" width="12" height="12" rx="2.5" {...S} />
      <path d="M16 5.5A1.5 1.5 0 0 0 14.5 4H5.5A1.5 1.5 0 0 0 4 5.5v9A1.5 1.5 0 0 0 5.5 16" {...S} />
    </svg>
  );
}

export function IconSpeaker({ size = 22 }: IconProps) {
  return (
    <svg {...base(size)}>
      <path d="M4 9.5h3L12 5.5v13L7 14.5H4a1 1 0 0 1-1-1v-3a1 1 0 0 1 1-1Z" {...S} />
      <path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11" {...S} />
    </svg>
  );
}

export function IconScissors({ size = 22 }: IconProps) {
  return (
    <svg {...base(size)}>
      <circle cx="6" cy="18" r="2.6" {...S} />
      <circle cx="18" cy="18" r="2.6" {...S} />
      <path d="M7.6 16.1 17 3.5M16.4 16.1 7 3.5" {...S} />
    </svg>
  );
}

export function IconSparkle({ size = 22 }: IconProps) {
  return (
    <svg {...base(size)}>
      <path d="M12 3.5l1.9 4.6 4.6 1.9-4.6 1.9L12 16.5l-1.9-4.6L5.5 10l4.6-1.9L12 3.5Z" {...S} />
      <path d="M18.5 15.5l.9 2.1 2.1.9-2.1.9-.9 2.1-.9-2.1-2.1-.9 2.1-.9.9-2.1Z" {...S} />
    </svg>
  );
}

export function IconCalendar({ size = 22 }: IconProps) {
  return (
    <svg {...base(size)}>
      <rect x="3.5" y="5.5" width="17" height="15" rx="2.5" {...S} />
      <path d="M3.5 10h17M8 3.5v4M16 3.5v4" {...S} />
    </svg>
  );
}

export function IconHeadphones({ size = 22 }: IconProps) {
  return (
    <svg {...base(size)}>
      <path d="M4.5 14.5v-2.2a7.5 7.5 0 0 1 15 0v2.2" {...S} />
      <rect x="3" y="13.5" width="4.2" height="6.8" rx="2.1" {...S} />
      <rect x="16.8" y="13.5" width="4.2" height="6.8" rx="2.1" {...S} />
    </svg>
  );
}

export function IconGrid({ size = 22 }: IconProps) {
  return (
    <svg {...base(size)}>
      <rect x="4" y="4" width="6.6" height="6.6" rx="2.2" {...S} />
      <rect x="13.4" y="4" width="6.6" height="6.6" rx="2.2" {...S} />
      <rect x="4" y="13.4" width="6.6" height="6.6" rx="2.2" {...S} />
      <rect x="13.4" y="13.4" width="6.6" height="6.6" rx="2.2" {...S} />
    </svg>
  );
}

export function IconEdit({ size = 22 }: IconProps) {
  return (
    <svg {...base(size)}>
      <path d="M4 20h4l10-10a2.1 2.1 0 0 0-3-3L5 17v3Z" {...S} />
    </svg>
  );
}

export function IconCrown({ size = 20 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3 18h18" />
      <path d="M4 18 2.6 8.4l5.4 3.3L12 5l4 6.7 5.4-3.3L20 18" />
    </svg>
  );
}

export function IconShield({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 3.2 19 6v6.1c0 4.1-2.9 7.3-7 8.9-4.1-1.6-7-4.8-7-8.9V6l7-2.8Z" />
      <path d="M9.4 12.2l1.9 1.9 3.5-3.7" />
    </svg>
  );
}
