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

export const TargetIcon: React.FC<IconProps> = ({ size = 18, color = 'currentColor', className }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <circle cx="12" cy="12" r="9" stroke={color} strokeWidth="2" />
    <circle cx="12" cy="12" r="5" stroke={color} strokeWidth="2" />
    <circle cx="12" cy="12" r="1.8" fill={color} />
  </svg>
);

export const CrownIcon: React.FC<IconProps> = ({ size = 18, color = 'currentColor', className }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <path d="M3 18h18l-1.5-10-4.5 4-3-6-3 6-4.5-4L3 18Z" stroke={color} strokeWidth="2" strokeLinejoin="round" />
  </svg>
);

export const LockIcon: React.FC<IconProps> = ({ size = 18, color = 'currentColor', className }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <rect x="5" y="11" width="14" height="10" rx="2.5" stroke={color} strokeWidth="2" />
    <path d="M8 11V8a4 4 0 0 1 8 0v3" stroke={color} strokeWidth="2" strokeLinecap="round" />
  </svg>
);

export const GiftIcon: React.FC<IconProps> = ({ size = 18, color = 'currentColor', className }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <rect x="3" y="8" width="18" height="4" rx="1.2" stroke={color} strokeWidth="2" />
    <path d="M5 12v8a1.5 1.5 0 0 0 1.5 1.5h11A1.5 1.5 0 0 0 19 20v-8M12 8v13.5" stroke={color} strokeWidth="2" />
    <path d="M12 8c-1.5-3-5-3.5-5-1.2S9.5 8 12 8Zm0 0c1.5-3 5-3.5 5-1.2S14.5 8 12 8Z" stroke={color} strokeWidth="1.8" strokeLinejoin="round" />
  </svg>
);

export const DroneIcon: React.FC<IconProps> = ({ size = 18, color = 'currentColor', className }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <path d="M3 7h6M15 7h6M6 7v3l3 2h6l3-2V7" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    <rect x="9" y="11" width="6" height="5" rx="1.5" stroke={color} strokeWidth="2" />
    <path d="M8 19h8M10 16l-1 3M14 16l1 3" stroke={color} strokeWidth="1.8" strokeLinecap="round" />
  </svg>
);

export const ShieldIcon: React.FC<IconProps> = ({ size = 18, color = 'currentColor', className }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <path d="M12 3l7.5 3v6c0 4.6-3.2 7.8-7.5 9-4.3-1.2-7.5-4.4-7.5-9V6L12 3Z" stroke={color} strokeWidth="2" strokeLinejoin="round" />
  </svg>
);

export const TrapIcon: React.FC<IconProps> = ({ size = 18, color = 'currentColor', className }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <circle cx="12" cy="12" r="4" stroke={color} strokeWidth="2" />
    <path d="M12 3v5M12 16v5M3 12h5M16 12h5M5.6 5.6l3.5 3.5M14.9 14.9l3.5 3.5M18.4 5.6l-3.5 3.5M9.1 14.9l-3.5 3.5" stroke={color} strokeWidth="1.8" strokeLinecap="round" />
  </svg>
);

export const MapIcon: React.FC<IconProps> = ({ size = 18, color = 'currentColor', className }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <path d="M3 6.5L9 4l6 2.5L21 4v13.5L15 20l-6-2.5L3 20V6.5Z" stroke={color} strokeWidth="2" strokeLinejoin="round" />
    <path d="M9 4v13.5M15 6.5V20" stroke={color} strokeWidth="1.8" />
  </svg>
);

export const UsersIcon: React.FC<IconProps> = ({ size = 18, color = 'currentColor', className }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <circle cx="9" cy="8" r="3.2" stroke={color} strokeWidth="2" />
    <path d="M3 19c0-3 2.7-5 6-5s6 2 6 5" stroke={color} strokeWidth="2" strokeLinecap="round" />
    <circle cx="16.5" cy="9" r="2.5" stroke={color} strokeWidth="1.8" />
    <path d="M16.5 14c2.4 0 4.5 1.5 4.5 4.2" stroke={color} strokeWidth="1.8" strokeLinecap="round" />
  </svg>
);

export const MonitorIcon: React.FC<IconProps> = ({ size = 18, color = 'currentColor', className }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <rect x="3" y="4" width="18" height="12.5" rx="2.2" stroke={color} strokeWidth="2" />
    <path d="M8.5 20h7M12 16.5V20" stroke={color} strokeWidth="2" strokeLinecap="round" />
  </svg>
);

export const PlayIcon: React.FC<IconProps> = ({ size = 16, color = 'currentColor', className }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <polygon points="7,5 19,12 7,19" fill={color} />
  </svg>
);

export const PauseIcon: React.FC<IconProps> = ({ size = 16, color = 'currentColor', className }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <rect x="6" y="5" width="4" height="14" rx="1" fill={color} />
    <rect x="14" y="5" width="4" height="14" rx="1" fill={color} />
  </svg>
);

export const StopGateIcon: React.FC<IconProps> = ({ size = 18, color = 'currentColor', className }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <circle cx="12" cy="12" r="9" stroke={color} strokeWidth="2.2" />
    <path d="M7.5 12h9" stroke={color} strokeWidth="2.4" strokeLinecap="round" />
  </svg>
);

export const FountainIcon: React.FC<IconProps> = ({ size = 18, color = 'currentColor', className }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <path d="M4 17c0 1.7 3.6 3 8 3s8-1.3 8-3H4Z" stroke={color} strokeWidth="2" strokeLinejoin="round" />
    <path d="M12 17V7M12 7c0-2.5-2.5-3.5-4.5-2M12 7c0-2.5 2.5-3.5 4.5-2" stroke={color} strokeWidth="2" strokeLinecap="round" />
    <path d="M7 13h10" stroke={color} strokeWidth="2" strokeLinecap="round" />
  </svg>
);

export const RailIcon: React.FC<IconProps> = ({ size = 18, color = 'currentColor', className }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <path d="M7 4L4 20M17 4l3 16M5.8 9h12.4M5 13.5h14M4.3 18h15.4" stroke={color} strokeWidth="2" strokeLinecap="round" />
  </svg>
);

export const BulbIcon: React.FC<IconProps> = ({ size = 18, color = 'currentColor', className }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <path d="M9 18h6M10 21h4M8.5 14.5C7 13.2 6 11.4 6 9.5a6 6 0 1 1 12 0c0 1.9-1 3.7-2.5 5-.6.5-1 1.2-1 2H9.5c0-.8-.4-1.5-1-2Z" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

export const FlameIcon: React.FC<IconProps> = ({ size = 18, color = 'currentColor', className }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <path d="M12 3c2.8 3.2 6 6.2 6 10.5a6 6 0 1 1-12 0c0-2.6 1.4-4.8 3-6.5.2 1.8 1.2 2.8 2 3 .3-2.5.4-4.8 1-7Z" stroke={color} strokeWidth="2" strokeLinejoin="round" />
  </svg>
);

export const MedalIcon: React.FC<IconProps> = ({ size = 18, color = 'currentColor', className }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <circle cx="12" cy="14.5" r="5.5" stroke={color} strokeWidth="2" />
    <path d="M8.5 9.5L6 4h4.5L12 8.5M15.5 9.5L18 4h-4.5L12 8.5" stroke={color} strokeWidth="2" strokeLinejoin="round" />
  </svg>
);

export const EyeOffIcon: React.FC<IconProps> = ({ size = 18, color = 'currentColor', className }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <path d="M3 3l18 18M10.5 6.2A9.5 9.5 0 0 1 21 12c-1 1.8-2.4 3.3-4.2 4.3M6.6 6.6C4.7 7.8 3.4 9.7 2.5 12c1.7 3.5 5.2 6 9.5 6 1.3 0 2.5-.2 3.6-.7" stroke={color} strokeWidth="2" strokeLinecap="round" />
  </svg>
);

export const ChatIcon: React.FC<IconProps> = ({ size = 18, color = 'currentColor', className }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <path d="M4 6.5A2.5 2.5 0 0 1 6.5 4h11A2.5 2.5 0 0 1 20 6.5v7A2.5 2.5 0 0 1 17.5 16H9l-4.5 3.5V16A2.5 2.5 0 0 1 4 13.5v-7Z" stroke={color} strokeWidth="2" strokeLinejoin="round" />
  </svg>
);

export const MegaphoneIcon: React.FC<IconProps> = ({ size = 18, color = 'currentColor', className }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <path d="M4 11v3a1 1 0 0 0 1 1h2l6 4V5L7 9H5a1 1 0 0 0-1 1v1ZM17 9a4 4 0 0 1 0 6M19.5 6.5a7.5 7.5 0 0 1 0 11" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

export const FlaskIcon: React.FC<IconProps> = ({ size = 18, color = 'currentColor', className }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <path d="M9 3h6M10 3v5.5L5.2 17.6A2 2 0 0 0 7 20.5h10a2 2 0 0 0 1.8-2.9L14 8.5V3" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M7.5 15h9" stroke={color} strokeWidth="1.8" />
  </svg>
);

export const PaletteIcon: React.FC<IconProps> = ({ size = 18, color = 'currentColor', className }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <path d="M12 3a9 9 0 0 0 0 18h1.5a2 2 0 0 0 1.4-3.4c-.5-.5-.4-1.6.4-1.6H17a4 4 0 0 0 4-4c0-4.9-4-9-9-9Z" stroke={color} strokeWidth="2" />
    <circle cx="8" cy="10" r="1.2" fill={color} />
    <circle cx="11.5" cy="7.5" r="1.2" fill={color} />
    <circle cx="15.5" cy="9.5" r="1.2" fill={color} />
  </svg>
);

export const BombIcon: React.FC<IconProps> = ({ size = 18, color = 'currentColor', className }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <circle cx="10" cy="14.5" r="7.5" fill={color} />
    <path d="M13 5.6l3.6 2.4-2 3-3.6-2.4z" fill={color} />
    <path d="M15.6 6.4c.8-2.2 2-3 3.6-2.6" stroke={color} strokeWidth="1.8" strokeLinecap="round" />
    <path d="M20.6 1.4v1.4M22.8 4.4h-1.4M22.2 6.6l-1-.9" stroke="#F59E0B" strokeWidth="1.8" strokeLinecap="round" />
    <path d="M5.8 14c.2-1.8 1.3-3 3-3.5" stroke="#fff" strokeOpacity=".75" strokeWidth="1.7" strokeLinecap="round" />
  </svg>
);

export const DownloadIcon: React.FC<IconProps> = ({ size = 16, color = 'currentColor', className }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <path d="M12 4v11m0 0l-4-4m4 4l4-4M4 19h16" stroke={color} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

export const FileIcon: React.FC<IconProps> = ({ size = 16, color = 'currentColor', className }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <path d="M6 3h8l4 4v14H6V3Z" stroke={color} strokeWidth="2" strokeLinejoin="round" />
    <path d="M14 3v4h4M9 12h6M9 16h4" stroke={color} strokeWidth="1.8" strokeLinecap="round" />
  </svg>
);

export const CheckCircleIcon: React.FC<IconProps> = ({ size = 20, color = 'currentColor', className }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <circle cx="12" cy="12" r="9.5" stroke={color} strokeWidth="2.2" />
    <path d="M8 12.4l2.7 2.7L16.5 9.2" stroke={color} strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

export const XCircleIcon: React.FC<IconProps> = ({ size = 20, color = 'currentColor', className }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <circle cx="12" cy="12" r="9.5" stroke={color} strokeWidth="2.2" />
    <path d="M9 9l6 6M15 9l-6 6" stroke={color} strokeWidth="2.4" strokeLinecap="round" />
  </svg>
);


/** 물음표 상자(분기점 미스터리 박스) */
export const MysteryBoxIcon: React.FC<IconProps> = ({ size = 18, color = 'currentColor', className }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <rect x="3.5" y="3.5" width="17" height="17" rx="3" stroke={color} strokeWidth="2" />
    <path
      d="M9.3 9.4a2.8 2.8 0 0 1 5.4 1c0 1.9-2.7 2.3-2.7 4"
      stroke={color}
      strokeWidth="2"
      strokeLinecap="round"
    />
    <circle cx="12" cy="17.3" r="1.2" fill={color} />
  </svg>
);
