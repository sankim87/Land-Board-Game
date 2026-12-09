import React from 'react';
import type { ClassAward } from '../../../games/color-atlas/engine/atlasGame.js';
import {
  BombIcon,
  BulbIcon,
  CompassIcon,
  HandshakeIcon,
  ShieldIcon,
  TargetIcon,
  TrapIcon,
} from '../icons/GameIcons.js';

interface AwardIconProps {
  id: ClassAward['id'];
  size?: number;
  colored?: boolean;
}

/** 학급 명장면 어워드 7종 공용 벡터 아이콘 (Host · Student 공용, id 누락 시 컴파일 에러). */
export const AwardIcon: React.FC<AwardIconProps> = ({ id, size = 20, colored = false }) => {
  switch (id) {
    case 'reversal':
      return <BombIcon size={size} color={colored ? '#E11D48' : 'currentColor'} />;
    case 'trap':
      return <TrapIcon size={size} color={colored ? '#475569' : 'currentColor'} />;
    case 'quiz':
      return <BulbIcon size={size} color={colored ? '#D97706' : 'currentColor'} />;
    case 'partner':
      return <HandshakeIcon size={size} color={colored ? '#059669' : 'currentColor'} />;
    case 'diplomat':
      return <TargetIcon size={size} color={colored ? '#0284C7' : 'currentColor'} />;
    case 'guardian':
      return <ShieldIcon size={size} color={colored ? '#4F46E5' : 'currentColor'} />;
    case 'explorer':
      return <CompassIcon size={size} color={colored ? '#B45309' : 'currentColor'} />;
  }
};
