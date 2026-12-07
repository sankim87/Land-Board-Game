/**
 * Teacher Quiz CSV Pipeline (Issue #1):
 * - Auto-detects UTF-8 (with/without BOM) vs EUC-KR / CP949
 * - RFC 4180 compliant quoted fields & embedded commas/newlines
 * - Required columns: question, answer
 * - Optional: choice1..choice4, difficulty, category, hint, explanation, bonus (GOLD = 2x paint)
 */

export function decodeCsvBuffer(uint8Array) {
  // Check UTF-8 BOM
  if (uint8Array.length >= 3 && uint8Array[0] === 0xef && uint8Array[1] === 0xbb && uint8Array[2] === 0xbf) {
    return new TextDecoder('utf-8').decode(uint8Array.subarray(3));
  }
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(uint8Array);
  } catch {
    // Fallback to EUC-KR (Windows Excel Korean CSV)
    return new TextDecoder('euc-kr').decode(uint8Array);
  }
}

export function parseCsvRows(text) {
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;
  const clean = text.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (inQuotes) {
      if (ch === '"' && clean[i + 1] === '"') {
        field += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field.trim());
      field = '';
    } else if (ch === '\n') {
      row.push(field.trim());
      if (row.some((cell) => cell.length > 0)) rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field.trim());
    if (row.some((cell) => cell.length > 0)) rows.push(row);
  }
  return rows;
}

const DIFFICULTY_PAINT = Object.freeze({
  EASY: 10,
  MEDIUM: 15,
  HARD: 25,
});

export function parseQuizCsv(input) {
  const text = input instanceof Uint8Array ? decodeCsvBuffer(input) : String(input || '');
  const rows = parseCsvRows(text);
  if (rows.length < 2) {
    return { ok: false, errors: ['CSV에 헤더와 최소 1개 이상의 문항 행이 필요합니다.'], questions: [] };
  }

  const headers = rows[0].map((h) => h.toLowerCase().trim());
  const idx = (name) => headers.indexOf(name);
  const qIdx = idx('question');
  const aIdx = idx('answer');

  if (qIdx === -1 || aIdx === -1) {
    return { ok: false, errors: ['필수 컬럼(question, answer)이 누락되었습니다.'], questions: [] };
  }

  const questions = [];
  const errors = [];

  for (let r = 1; r < rows.length; r++) {
    const cols = rows[r];
    const question = cols[qIdx] || '';
    const answer = cols[aIdx] || '';
    if (!question || !answer) {
      errors.push(`${r + 1}행: question 또는 answer가 비어 있어 건너뛰었습니다.`);
      continue;
    }
    const choices = ['choice1', 'choice2', 'choice3', 'choice4']
      .map((c) => (idx(c) >= 0 ? cols[idx(c)] || '' : ''))
      .filter(Boolean);

    const rawDiff = (idx('difficulty') >= 0 ? cols[idx('difficulty')] : 'MEDIUM').toUpperCase();
    const difficulty = rawDiff === 'EASY' || rawDiff === '하' ? 'EASY'
      : rawDiff === 'HARD' || rawDiff === '상' ? 'HARD'
      : 'MEDIUM';

    const bonus = (idx('bonus') >= 0 ? cols[idx('bonus')] : '').toUpperCase();
    const isGold = bonus === 'GOLD';
    const basePaint = DIFFICULTY_PAINT[difficulty];

    questions.push({
      id: `q_${r}`,
      question,
      answer,
      type: choices.length >= 2 ? 'MULTIPLE_CHOICE' : 'SHORT_ANSWER',
      choices,
      difficulty,
      category: idx('category') >= 0 ? cols[idx('category')] || '일반' : '일반',
      hint: idx('hint') >= 0 ? cols[idx('hint')] || '' : '',
      explanation: idx('explanation') >= 0 ? cols[idx('explanation')] || '' : '',
      isGold,
      paintReward: isGold ? basePaint * 2 : basePaint,
    });
  }

  return { ok: questions.length > 0, errors, questions };
}
