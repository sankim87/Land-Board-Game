// ============================================================================
// 보드 보기 전환: 떠 있는 섬 3D(기본) ↔ 평면 2D.
// - 3D 코드(three.js)는 처음 열 때만 따로 불러온다. 불러오는 동안은 평면 보드를 보여 준다.
// - WebGL을 쓸 수 없는 기기는 자동으로 평면 보드를 쓴다.
// - 고른 보기는 이 브라우저에 기억한다 (localStorage 'atlas.boardView').
// ============================================================================
import React, { Suspense, useCallback, useState } from 'react';
import { AtlasBoard, type AtlasBoardProps } from './AtlasBoard.js';

const AtlasIsland3DLazy = React.lazy(() => import('./AtlasIsland3D.js'));

type View = '3d' | '2d';
const STORE_KEY = 'atlas.boardView';

function readView(fallback: View): View {
  try {
    const v = window.localStorage.getItem(STORE_KEY);
    return v === '2d' || v === '3d' ? v : fallback;
  } catch {
    return fallback;
  }
}

function hasWebGL() {
  try {
    const c = document.createElement('canvas');
    const gl = (c.getContext('webgl2') || c.getContext('webgl')) as WebGLRenderingContext | null;
    // 검사용 컨텍스트는 바로 돌려준다 (브라우저의 컨텍스트 수 한도를 아끼기 위해)
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
    return !!gl;
  } catch {
    return false;
  }
}

const COORD_KEY = 'atlas.coords';

/**
 * 좌표 라벨(D3, D4…) 켜기/끄기. 기본은 꺼짐 (이슈 #15 1장: 색으로 판세를 먼저 읽게).
 * 기기마다 따로 기억한다 (전광판과 학생 폰이 서로 영향을 주지 않는다).
 */
export function useCoordToggle(storeKey = COORD_KEY): [boolean, () => void] {
  const [on, setOn] = useState(() => {
    try {
      return window.localStorage.getItem(storeKey) === 'on';
    } catch {
      return false;
    }
  });
  const toggle = useCallback(() => {
    setOn((v) => {
      try {
        window.localStorage.setItem(storeKey, v ? 'off' : 'on');
      } catch {
        /* 저장 못 해도 전환은 된다 */
      }
      return !v;
    });
  }, [storeKey]);
  return [on, toggle];
}

export const AtlasBoardView: React.FC<AtlasBoardProps & { defaultView?: View }> = ({ defaultView = '3d', ...rest }) => {
  const [coords, toggleCoords] = useCoordToggle();
  const props: AtlasBoardProps = { ...rest, showLabels: rest.showLabels ?? coords, onToggleLabels: rest.onToggleLabels ?? toggleCoords };
  const [webgl, setWebgl] = useState(() => hasWebGL());
  const [view, setViewState] = useState<View>(() => readView(defaultView));
  const setView = (v: View) => {
    setViewState(v);
    try {
      window.localStorage.setItem(STORE_KEY, v);
    } catch {
      /* 저장 못 해도 화면 전환은 된다 */
    }
  };

  if (view === '2d' || !webgl) {
    return <AtlasBoard {...props} onSwitchTo3D={webgl ? () => setView('3d') : undefined} />;
  }
  return (
    <Suspense fallback={<AtlasBoard {...props} />}>
      <AtlasIsland3DLazy {...props} onSwitchTo2D={() => setView('2d')} onWebGLError={() => setWebgl(false)} />
    </Suspense>
  );
};
