// ============================================================================
// 화면에 보여 줄 오류 문장 다듬기 (두 게임 공통).
// 엔진이 만든 한국어 안내(예: "지금은 출격 시간이 아니에요.")는 그대로 둔다.
// Firebase·네트워크·HTTP 같은 내부 오류 문구는 학생·교사가 할 일을 알려 주는 문장으로 바꾼다.
// 원래 문구는 개발자 도구 콘솔에만 남긴다.
// ============================================================================

const TECH_PATTERNS: Array<[RegExp, string]> = [
  [/permission[_ ]denied|unauthori[sz]ed|forbidden|\b40[13]\b/i, '이 방에 들어갈 권한이 없어요. 선생님께 방 코드를 다시 확인해 주세요.'],
  [/not[_ ]?found|\b404\b/i, '방을 찾지 못했어요. 방 코드를 다시 확인해 주세요.'],
  [/timeout|timed out|시간 초과/i, '연결이 늦어지고 있어요. 잠시 뒤 다시 시도해 주세요.'],
  [/rate|too many|\b429\b/i, '요청이 너무 많아요. 1분 뒤 다시 시도해 주세요.'],
  [/failed to fetch|network|offline|websocket|ws:|econn|socket|disconnected|load failed/i, '인터넷 연결이 잠깐 끊겼어요. 와이파이를 확인하고 다시 시도해 주세요.'],
  [/firebase|firestore|database|auth\/|app\/|transport|server|http|json|undefined|null|exception|error:/i, '연결에 문제가 생겼어요. 잠시 뒤 다시 시도해 주세요.'],
];

/** 영어 알파벳 비율이 높으면 내부 오류로 본다. */
function looksTechnical(msg: string): boolean {
  const letters = msg.replace(/[^A-Za-z가-힣]/g, '');
  if (!letters) return false;
  const latin = letters.replace(/[가-힣]/g, '').length;
  return latin / letters.length > 0.5;
}

export function friendlyError(raw: unknown, fallback = '연결에 문제가 생겼어요. 잠시 뒤 다시 시도해 주세요.'): string {
  const msg = raw instanceof Error ? raw.message : typeof raw === 'string' ? raw : '';
  if (!msg.trim()) return fallback;
  for (const [re, text] of TECH_PATTERNS) {
    if (re.test(msg)) {
      if (typeof console !== 'undefined') console.warn('[land-board-game]', msg);
      return text;
    }
  }
  if (looksTechnical(msg)) {
    if (typeof console !== 'undefined') console.warn('[land-board-game]', msg);
    return fallback;
  }
  return msg;
}
