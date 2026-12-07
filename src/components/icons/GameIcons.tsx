import React from 'react';
import type { EmblemShape } from '../../../games/junction/shared/themes.js';

interface IconProps {
  size?: number;
  color?: string;
  className?: string;
}

export const TrainIcon: React.FC<IconProps> = ({ size = 20, color = 'currentColor', className }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <rect x="4" y="4" width="16" height="12" rx="3" stroke={color} strokeWidth="2" />
    <path d="M4 11H20" stroke={color} strokeWidth="2" />
    <circle cx="8.5" cy="13.5" r="1.2" fill={color} />
    <circle cx="15.5" cy="13.5" r="1.2" fill={color} />
    <path d="M8 16L6 20M16 16L18 20M7 18.5H17" stroke={color} strokeWidth="2" strokeLinecap="round" />
  </svg>
);

export const BridgeIcon: React.FC<IconProps> = ({ size = 20, color = 'currentColor', className }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <path d="M2 10H22" stroke={color} strokeWidth="2.2" strokeLinecap="round" />
    <path d="M3 17C5 13 8 13 10 17M14 17C16 13 19 13 21 17" stroke={color} strokeWidth="2" strokeLinecap="round" />
    <path d="M4 10V17M12 10V17M20 10V17" stroke={color} strokeWidth="2" strokeLinecap="round" />
  </svg>
);

export const TicketIcon: React.FC<IconProps> = ({ size = 20, color = 'currentColor', className }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <path
      d="M4 7a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v2.5a2 2 0 0 0 0 5V17a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-2.5a2 2 0 0 0 0-5V7Z"
      stroke={color}
      strokeWidth="2"
    />
    <path d="M13 6v12" stroke={color} strokeWidth="1.8" strokeDasharray="2.5 2.5" />
  </svg>
);

export const CoinIcon: React.FC<IconProps> = ({ size = 20, color = '#B87810', className }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <circle cx="12" cy="12" r="9.2" fill="#FDF2CF" stroke={color} strokeWidth="2" />
    <circle cx="12" cy="12" r="6.5" stroke="#E0A42E" strokeWidth="1" strokeDasharray="2 1.8" />
    <text
      x="12"
      y="15.8"
      textAnchor="middle"
      fontSize="10.5"
      fontWeight="900"
      fill="#7A4C06"
      fontFamily="var(--font-mono)"
    >
      C
    </text>
  </svg>
);

export const WrenchIcon: React.FC<IconProps> = ({ size = 18, color = 'currentColor', className }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <path
      d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76Z"
      stroke={color}
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

export const AnchorIcon: React.FC<IconProps> = ({ size = 18, color = 'currentColor', className }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <circle cx="12" cy="5" r="2.2" stroke={color} strokeWidth="2" />
    <path d="M12 7.5V20M7 11H17M5 14a7 7 0 0 0 14 0" stroke={color} strokeWidth="2" strokeLinecap="round" />
  </svg>
);

export const ClockIcon: React.FC<IconProps> = ({ size = 20, color = 'currentColor', className }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <circle cx="12" cy="12" r="9" stroke={color} strokeWidth="2" />
    <path d="M12 7v5l3.5 2" stroke={color} strokeWidth="2" strokeLinecap="round" />
  </svg>
);

export const FlagIcon: React.FC<IconProps> = ({ size = 20, color = 'currentColor', className }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <path d="M5 4v17M5 5h12l-2.5 4.5L17 14H5" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

export const HandshakeIcon: React.FC<IconProps> = ({ size = 18, color = 'currentColor', className }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <path
      d="M8 11l3 3a2 2 0 0 0 2.8 0L18 9.8M3 10l4-4 4 3 4-3 6 5-5 6a3 3 0 0 1-4.2 0L3 10Z"
      stroke={color}
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

export const DriverCapIcon: React.FC<IconProps> = ({ size = 16, color = 'currentColor', className }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <path d="M4 13a8 8 0 0 1 16 0H4Z" stroke={color} strokeWidth="2" strokeLinejoin="round" />
    <path d="M3 13h18l-2 3H5l-2-3Z" fill={color} />
    <circle cx="12" cy="9.5" r="1.5" fill={color} />
  </svg>
);

export const SoundIcon: React.FC<IconProps & { muted?: boolean }> = ({
  size = 18,
  color = 'currentColor',
  muted = false,
}) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path d="M11 5L6 9H3v6h3l5 4V5Z" stroke={color} strokeWidth="2" strokeLinejoin="round" />
    {muted ? (
      <path d="M16 9l5 6M21 9l-5 6" stroke={color} strokeWidth="2" strokeLinecap="round" />
    ) : (
      <path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 6a8.5 8.5 0 0 1 0 12" stroke={color} strokeWidth="2" strokeLinecap="round" />
    )}
  </svg>
);

export const BookIcon: React.FC<IconProps> = ({ size = 18, color = 'currentColor', className }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v17H6.5A2.5 2.5 0 0 1 4 17.5v-12Z" stroke={color} strokeWidth="2" />
    <path d="M4 16.5A2.5 2.5 0 0 1 6.5 14H20" stroke={color} strokeWidth="2" />
  </svg>
);

export const BoltIcon: React.FC<IconProps> = ({ size = 16, color = 'currentColor', className }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <path
      d="M13 2L4.5 13.5H12L11 22L19.5 10.5H12L13 2Z"
      stroke={color}
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

export const CompassIcon: React.FC<IconProps> = ({ size = 18, color = 'currentColor', className }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <circle cx="12" cy="12" r="9" stroke={color} strokeWidth="2" />
    <polygon points="15.5,8.5 13.4,13.4 8.5,15.5 10.6,10.6" stroke={color} strokeWidth="1.8" strokeLinejoin="round" />
  </svg>
);

export const Cube25dIcon: React.FC<IconProps> = ({ size = 16, color = 'currentColor', className }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <path d="M12 3L20 7.5V16.5L12 21L4 16.5V7.5L12 3Z" stroke={color} strokeWidth="2" strokeLinejoin="round" />
    <path d="M12 12L20 7.5M12 12L4 7.5M12 12V21" stroke={color} strokeWidth="1.8" strokeLinejoin="round" />
  </svg>
);

export const AlertIcon: React.FC<IconProps> = ({ size = 17, color = 'currentColor', className }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <path d="M12 3.5L21 19.5H3L12 3.5Z" stroke={color} strokeWidth="2" strokeLinejoin="round" />
    <path d="M12 9.5V14" stroke={color} strokeWidth="2" strokeLinecap="round" />
    <circle cx="12" cy="16.8" r="1.1" fill={color} />
  </svg>
);

export const TrophyIcon: React.FC<IconProps> = ({ size = 20, color = 'currentColor', className }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <path d="M7 4H17V10C17 12.8 14.8 15 12 15C9.2 15 7 12.8 7 10V4Z" stroke={color} strokeWidth="2" strokeLinejoin="round" />
    <path d="M7 6H4V9C4 10.7 5.3 12 7 12M17 6H20V9C20 10.7 18.7 12 17 12" stroke={color} strokeWidth="2" strokeLinecap="round" />
    <path d="M12 15V19M8 20H16" stroke={color} strokeWidth="2" strokeLinecap="round" />
  </svg>
);

export const SparkIcon: React.FC<IconProps> = ({ size = 16, color = 'currentColor', className }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <path
      d="M12 3L14.2 9.2L20.5 11.5L14.2 13.8L12 20L9.8 13.8L3.5 11.5L9.8 9.2L12 3Z"
      stroke={color}
      strokeWidth="1.9"
      strokeLinejoin="round"
    />
  </svg>
);

export const ArrowRightIcon: React.FC<IconProps> = ({ size = 16, color = 'currentColor', className }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <path d="M5 12H19M13.5 6.5L19 12L13.5 17.5" stroke={color} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

export const EmblemGlyph: React.FC<{
  shape: EmblemShape;
  color: string;
  size?: number;
}> = ({ shape, color, size = 14 }) => {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" style={{ flexShrink: 0 }} aria-hidden="true">
      {shape === 'circle' && <circle cx="8" cy="8" r="6" fill={color} />}
      {shape === 'diamond' && <polygon points="8,1 15,8 8,15 1,8" fill={color} />}
      {shape === 'triangle' && <polygon points="8,2 15,14 1,14" fill={color} />}
      {shape === 'square' && <rect x="2.5" y="2.5" width="11" height="11" rx="2.2" fill={color} />}
      {shape === 'star' && (
        <polygon points="8,1 10.2,5.6 15,6.2 11.4,9.6 12.4,14.5 8,12 3.6,14.5 4.6,9.6 1,6.2 5.8,5.6" fill={color} />
      )}
      {shape === 'hex' && <polygon points="8,1 14.5,4.5 14.5,11.5 8,15 1.5,11.5 1.5,4.5" fill={color} />}
      {shape === 'pentagon' && <polygon points="8,1.5 14.8,6.5 12.2,14.5 3.8,14.5 1.2,6.5" fill={color} />}
      {shape === 'cross' && (
        <path d="M6,2 H10 V6 H14 V10 H10 V14 H6 V10 H2 V6 H6 Z" fill={color} />
      )}
    </svg>
  );
};
