import { describe, expect, it } from 'vitest';
import { friendlyError } from './friendlyError.js';

describe('friendlyError', () => {
  it('keeps Korean engine notices as they are', () => {
    expect(friendlyError('지금은 출격 시간이 아니에요.')).toBe('지금은 출격 시간이 아니에요.');
    expect(friendlyError('이름 또는 4자리 PIN이 일치하지 않아요.')).toBe('이름 또는 4자리 PIN이 일치하지 않아요.');
  });
  it('hides Firebase and network internals', () => {
    expect(friendlyError(new Error('PERMISSION_DENIED: Permission denied'))).not.toMatch(/PERMISSION|Firebase/);
    expect(friendlyError(new TypeError('Failed to fetch'))).toMatch(/인터넷/);
    expect(friendlyError('Firebase: Error (auth/network-request-failed).')).not.toMatch(/Firebase|auth/);
    expect(friendlyError('Unexpected token < in JSON at position 0')).not.toMatch(/JSON/);
  });
  it('falls back when empty', () => {
    expect(friendlyError(null)).toMatch(/다시 시도/);
  });
});
