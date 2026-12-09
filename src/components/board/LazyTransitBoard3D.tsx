import React, { Suspense } from 'react';
import type {
  PublicBoardView,
  PublicPosting,
  RailEdge,
} from '../../../games/junction/shared/types.js';
import { TransitBoardCanvas } from './TransitBoardCanvas.js';

export interface LazyTransitBoardProps {
  board: PublicBoardView;
  highlightTrainId?: string | null;
  selectedEdgeId?: string | null;
  draftRouteEdgeIds?: string[];
  buildableEdgeIds?: Set<string>;
  selectedBuildEdgeId?: string | null;
  compact?: boolean;
  animateResolve?: boolean;
  onEdgeClick?: (edge: RailEdge) => void;
  onPostingClick?: (posting: PublicPosting) => void;
}

const TransitBoard3DLazy = React.lazy(() =>
  import('./TransitBoard3D.js').then((mod) => ({ default: mod.TransitBoard3D })),
);

/**
 * U-5: Dynamically loads Three.js 3D board chunk only when 3D view is actually mounted,
 * displaying the crisp 2D TransitBoardCanvas while loading.
 */
export const LazyTransitBoard3D: React.FC<LazyTransitBoardProps> = (props) => {
  return (
    <Suspense fallback={<TransitBoardCanvas {...props} />}>
      <TransitBoard3DLazy {...props} />
    </Suspense>
  );
};
