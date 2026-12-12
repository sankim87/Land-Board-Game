import { describe, expect, it } from 'vitest';
import { parseCsvText } from './parser.js';

describe('Teacher CSV source locations and quoting', () => {
  it('keeps physical start lines through BOM, blank rows, CRLF and quoted newlines', () => {
    const csv = '\uFEFF\r\n문제,정답\r\n\r\n"첫 줄,\r\n둘째 ""인용""",가\r\n없음,\r\n마지막,답';
    const { questions, issues, stats } = parseCsvText(csv);
    expect(questions.map((q) => q.rowNumber)).toEqual([4, 7]);
    expect(questions[0].question).toBe('첫 줄,\n둘째 "인용"');
    expect(issues.map((i) => i.rowNumber)).toEqual([6]);
    expect(stats).toMatchObject({ totalRows: 3, validCount: 2 });
  });

  it('does not swallow later rows for quotes in unquoted prose', () => {
    const { questions } = parseCsvText('문제,정답\n길이 3"의 뜻은?,인치\n다음,나');
    expect(questions.map((q) => q.question)).toEqual(['길이 3"의 뜻은?', '다음']);
  });

  it.each(['라,"정답\n마,5', '"라"오류,4', '"라","정답""'])(
    'blocks the entire pack for ambiguous quoting: %s', (last) => {
      const parsed = parseCsvText('문제,정답\n가,1\n나,2\n다,3\n' + last);
      expect(parsed.questions).toHaveLength(0);
      expect(parsed.issues).toHaveLength(1);
      expect(parsed.issues[0]).toMatchObject({ rowNumber: 5, severity: 'error' });
      expect(parsed.issues[0].message).toContain('큰따옴표');
    },
  );
});
