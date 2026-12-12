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

interface CsvRow {
  cells: string[];
  rowNumber: number;
}

function parseCsvRows(text: string, issues: CsvValidationIssue[]): CsvRow[] {
  const rows: CsvRow[] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  let closedQuote = false;
  let line = 1;
  let rowNumber = 1;
  const clean = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');

  const finishRow = () => {
    row.push(field);
    if (row.some((cell) => cell.trim())) rows.push({ cells: row, rowNumber });
    row = [];
    field = '';
    closedQuote = false;
  };

  // A broken quote makes the boundary of subsequent records ambiguous. Do not
  // apply even an otherwise usable prefix of the pack in either game.
  const invalid = (reason: string): CsvRow[] => {
    issues.push({ rowNumber, severity: 'error', message: `${rowNumber}행: ${reason} 파일을 고쳐 다시 올려 주세요.` });
    return [];
  };

  for (let i = 0; i < clean.length; i += 1) {
    const ch = clean[i];
    if (inQuotes) {
      if (ch === '"') {
        if (clean[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
          closedQuote = true;
        }
      } else {
        if (ch === '\n') line += 1;
        field += ch;
      }
    } else if (ch === ',') {
      row.push(field);
      field = '';
      closedQuote = false;
    } else if (ch === '\n') {
      finishRow();
      line += 1;
      rowNumber = line;
    } else if (closedQuote) {
      if (!/\s/.test(ch)) return invalid('닫는 큰따옴표 뒤에는 쉼표나 줄바꿈이 필요해요.');
    } else if (ch === '"' && !field.trim()) {
      // A quote inside ordinary prose is literal, not the start of a multiline field.
      inQuotes = true;
      field = '';
    } else {
      field += ch;
    }
  }
  if (inQuotes) return invalid('닫는 큰따옴표가 없어요.');
  finishRow();
  return rows;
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
  const issues: CsvValidationIssue[] = [];
  const rawRows = parseCsvRows(text, issues);
  const questions: CsvQuestion[] = [];

  if (rawRows.length < 2) {
    if (!issues.length) {
      issues.push({
        rowNumber: rawRows[0]?.rowNumber ?? 1,
        severity: 'error',
        message: '헤더 행과 최소 1개의 문제 행이 필요해요. (필수 열: 문제, 정답)',
      });
    }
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
  rawRows[0].cells.forEach((rawCol, idx) => {
    const key = rawCol.trim().toLowerCase();
    const mapped = HEADER_ALIASES[key] ?? HEADER_ALIASES[rawCol.trim()];
    if (mapped && !headerMap.has(mapped)) {
      headerMap.set(mapped, idx);
    }
  });

  if (!headerMap.has('question') || !headerMap.has('answer')) {
    issues.push({
      rowNumber: rawRows[0].rowNumber,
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
    const { cells: r, rowNumber } = rawRows[i];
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
