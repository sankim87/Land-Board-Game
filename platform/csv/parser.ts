import type {
  CsvParseResult,
  CsvQuestion,
  CsvValidationIssue,
  DifficultyLevel,
  QuestionType,
} from '../plugin.js';

const HEADER_ALIASES: Record<string, string> = {
  question: 'question',
  '문제': 'question',
  '질문': 'question',
  answer: 'answer',
  '정답': 'answer',
  '답': 'answer',
  accepted: 'accepted',
  '허용답안': 'accepted',
  '허용 답안': 'accepted',
  choice1: 'choice1',
  '보기1': 'choice1',
  choice2: 'choice2',
  '보기2': 'choice2',
  choice3: 'choice3',
  '보기3': 'choice3',
  choice4: 'choice4',
  '보기4': 'choice4',
  difficulty: 'difficulty',
  '난이도': 'difficulty',
  category: 'category',
  '주제': 'category',
  '영역': 'category',
  '단원': 'category',
  hint: 'hint',
  '힌트': 'hint',
  explanation: 'explanation',
  '해설': 'explanation',
  '풀이': 'explanation',
  bonus: 'bonus',
  '특수': 'bonus',
};

const PUNCTUATION_RE = /[.,!?;:'"()[\]{}·•。，！？`~]/g;

export function normalizeAnswerText(
  input: string,
  options?: { ignoreSpaces?: boolean },
): string {
  const cleaned = input
    .normalize('NFC')
    .replace(PUNCTUATION_RE, ' ')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();
  if (options?.ignoreSpaces) {
    return cleaned.replace(/\s+/g, '');
  }
  return cleaned;
}

export function decodeCsvBytes(bytes: Uint8Array): { text: string; encoding: 'UTF-8' | 'EUC-KR' } {
  // Strip UTF-8 BOM if present
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    const text = new TextDecoder('utf-8').decode(bytes.subarray(3));
    return { text, encoding: 'UTF-8' };
  }
  try {
    const utf8 = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    return { text: utf8, encoding: 'UTF-8' };
  } catch {
    const euckr = new TextDecoder('euc-kr').decode(bytes);
    return { text: euckr, encoding: 'EUC-KR' };
  }
}

function parseCsvRows(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  const clean = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n');

  for (let i = 0; i < clean.length; i += 1) {
    const ch = clean[i];
    if (inQuotes) {
      if (ch === '"') {
        if (clean[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => r.some((cell) => cell.trim().length > 0));
}

function parseDifficulty(raw: string | undefined): DifficultyLevel {
  const v = (raw ?? '').trim().toLowerCase();
  if (v === '하' || v === '1' || v === 'easy' || v === '쉬움') return 'easy';
  if (v === '상' || v === '3' || v === 'hard' || v === '어려움') return 'hard';
  return 'medium';
}

export function parseCsvText(
  text: string,
  encoding: 'UTF-8' | 'EUC-KR' = 'UTF-8',
): CsvParseResult {
  const rawRows = parseCsvRows(text);
  const issues: CsvValidationIssue[] = [];
  const questions: CsvQuestion[] = [];

  if (rawRows.length < 2) {
    issues.push({
      rowNumber: 1,
      severity: 'error',
      message: '헤더 행과 최소 1개의 문제 행이 필요해요. (필수 열: 문제, 정답)',
    });
    return {
      questions: [],
      issues,
      encoding,
      stats: {
        totalRows: 0,
        validCount: 0,
        byType: { choice: 0, ox: 0, short: 0 },
        byDifficulty: { easy: 0, medium: 0, hard: 0 },
        categories: [],
      },
    };
  }

  const headerMap = new Map<string, number>();
  rawRows[0].forEach((rawCol, idx) => {
    const key = rawCol.trim().toLowerCase();
    const mapped = HEADER_ALIASES[key] ?? HEADER_ALIASES[rawCol.trim()];
    if (mapped && !headerMap.has(mapped)) {
      headerMap.set(mapped, idx);
    }
  });

  if (!headerMap.has('question') || !headerMap.has('answer')) {
    issues.push({
      rowNumber: 1,
      severity: 'error',
      message: '필수 헤더 열 `문제`(question)와 `정답`(answer)을 찾을 수 없어요.',
    });
    return {
      questions: [],
      issues,
      encoding,
      stats: {
        totalRows: rawRows.length - 1,
        validCount: 0,
        byType: { choice: 0, ox: 0, short: 0 },
        byDifficulty: { easy: 0, medium: 0, hard: 0 },
        categories: [],
      },
    };
  }

  const getCell = (r: string[], name: string): string => {
    const idx = headerMap.get(name);
    return idx !== undefined ? (r[idx] ?? '').trim() : '';
  };

  const categorySet = new Set<string>();
  const byType: Record<QuestionType, number> = { choice: 0, ox: 0, short: 0 };
  const byDifficulty: Record<DifficultyLevel, number> = { easy: 0, medium: 0, hard: 0 };

  for (let i = 1; i < rawRows.length; i += 1) {
    const r = rawRows[i];
    const rowNumber = i + 1;
    const questionText = getCell(r, 'question');
    const rawAnswer = getCell(r, 'answer');

    if (!questionText) {
      issues.push({ rowNumber, severity: 'error', message: `${rowNumber}행: 문제 내용이 비어 있어요.` });
      continue;
    }
    if (!rawAnswer) {
      issues.push({ rowNumber, severity: 'error', message: `${rowNumber}행: 정답이 비어 있어요.` });
      continue;
    }

    const rawChoices = [
      getCell(r, 'choice1'),
      getCell(r, 'choice2'),
      getCell(r, 'choice3'),
      getCell(r, 'choice4'),
    ].filter((c) => c.length > 0);

    // Duplicate choice detection
    const normalizedChoiceSet = new Set<string>();
    let hasDuplicateChoice = false;
    for (const c of rawChoices) {
      const nc = normalizeAnswerText(c);
      if (normalizedChoiceSet.has(nc)) {
        hasDuplicateChoice = true;
      }
      normalizedChoiceSet.add(nc);
    }
    if (hasDuplicateChoice) {
      issues.push({
        rowNumber,
        severity: 'error',
        message: `${rowNumber}행: 중복된 보기가 있어요. 보기를 서로 다르게 수정해 주세요.`,
      });
      continue;
    }

    if (rawChoices.length === 1) {
      issues.push({
        rowNumber,
        severity: 'error',
        message: `${rowNumber}행: 선택형 보기는 2~4개를 입력하거나, 단답형이면 보기 열을 모두 비워 주세요.`,
      });
      continue;
    }

    let type: QuestionType = 'short';
    let resolvedAnswer = rawAnswer;
    const acceptedList = new Set<string>();

    if (rawChoices.length >= 2) {
      const isOX =
        rawChoices.length === 2 &&
        rawChoices.every((c) => ['o', 'x', '○', '×'].includes(c.trim().toLowerCase()));
      type = isOX ? 'ox' : 'choice';

      // Support numeric index answer (1..4) or exact choice text
      const numIdx = Number(rawAnswer);
      if (Number.isInteger(numIdx) && numIdx >= 1 && numIdx <= rawChoices.length) {
        resolvedAnswer = rawChoices[numIdx - 1];
      } else {
        const matched = rawChoices.find(
          (c) => normalizeAnswerText(c) === normalizeAnswerText(rawAnswer),
        );
        if (!matched) {
          issues.push({
            rowNumber,
            severity: 'error',
            message: `${rowNumber}행: 정답("${rawAnswer}")이 보기 목록(${rawChoices.join(', ')})과 일치하지 않아요.`,
          });
          continue;
        }
        resolvedAnswer = matched;
      }
      acceptedList.add(normalizeAnswerText(resolvedAnswer));
    } else {
      const splitAnswers = rawAnswer
        .split('/')
        .map((s) => s.trim())
        .filter(Boolean);
      resolvedAnswer = splitAnswers[0] ?? rawAnswer;
      splitAnswers.forEach((a) => acceptedList.add(normalizeAnswerText(a)));

      const extraAccepted = getCell(r, 'accepted');
      if (extraAccepted) {
        extraAccepted
          .split(/[/|;]/)
          .map((s) => s.trim())
          .filter(Boolean)
          .forEach((a) => acceptedList.add(normalizeAnswerText(a)));
      }
    }

    const difficulty = parseDifficulty(getCell(r, 'difficulty'));
    const category = getCell(r, 'category') || undefined;
    const hint = getCell(r, 'hint') || undefined;
    const explanation = getCell(r, 'explanation') || undefined;
    const bonusRaw = getCell(r, 'bonus').toUpperCase();
    const bonus = bonusRaw === 'GOLD' || bonusRaw === '황금' ? 'GOLD' : undefined;

    if (category) categorySet.add(category);
    byType[type] += 1;
    byDifficulty[difficulty] += 1;

    questions.push({
      id: `q_${rowNumber}_${questions.length + 1}`,
      rowNumber,
      question: questionText,
      answer: resolvedAnswer,
      acceptedAnswers: Array.from(acceptedList),
      choices: rawChoices,
      type,
      difficulty,
      category,
      hint,
      explanation,
      bonus,
    });
  }

  return {
    questions,
    issues,
    encoding,
    stats: {
      totalRows: rawRows.length - 1,
      validCount: questions.length,
      byType,
      byDifficulty,
      categories: Array.from(categorySet),
    },
  };
}

export function gradeAnswer(
  question: CsvQuestion,
  submitted: string,
  options?: { ignoreSpaces?: boolean },
): boolean {
  const norm = normalizeAnswerText(submitted);
  if (!norm) return false;
  if (question.acceptedAnswers.some((a) => normalizeAnswerText(a) === norm)) {
    return true;
  }
  const shouldIgnoreSpaces = options?.ignoreSpaces ?? question.type === 'short';
  if (shouldIgnoreSpaces) {
    const compactSub = normalizeAnswerText(submitted, { ignoreSpaces: true });
    if (!compactSub) return false;
    return question.acceptedAnswers.some(
      (a) => normalizeAnswerText(a, { ignoreSpaces: true }) === compactSub,
    );
  }
  return false;
}
