const { getPhase } = require('../src/services/election.service');
const { validateBallot } = require('../src/services/vote.service');
const { csvCell } = require('../src/services/results.service');
const { pool } = require('../src/db');

afterAll(() => pool.end());

describe('getPhase', () => {
  const now = new Date('2026-06-15T12:00:00Z');
  const base = { starts_at: '2026-06-15T10:00:00Z', ends_at: '2026-06-15T14:00:00Z' };

  test('draft and cancelled ignore dates', () => {
    expect(getPhase({ ...base, status: 'draft' }, now)).toBe('draft');
    expect(getPhase({ ...base, status: 'cancelled' }, now)).toBe('cancelled');
  });
  test('published election moves scheduled -> open -> closed', () => {
    const e = { ...base, status: 'published' };
    expect(getPhase(e, new Date('2026-06-15T09:59:59Z'))).toBe('scheduled');
    expect(getPhase(e, new Date('2026-06-15T10:00:00Z'))).toBe('open');
    expect(getPhase(e, now)).toBe('open');
    expect(getPhase(e, new Date('2026-06-15T14:00:00Z'))).toBe('closed');
  });
});

describe('validateBallot', () => {
  const positions = [
    { id: 1, title: 'President', candidates: [{ id: 10 }, { id: 11 }] },
    { id: 2, title: 'Secretary', candidates: [{ id: 20 }, { id: 21 }] },
  ];

  test('accepts one valid candidate per position (string or number ids)', () => {
    expect(validateBallot(positions, { 1: 10, 2: '21' })).toEqual([
      { positionId: 1, candidateId: 10 },
      { positionId: 2, candidateId: 21 },
    ]);
  });
  test('rejects an incomplete ballot', () => {
    expect(() => validateBallot(positions, { 1: 10 })).toThrow(/Secretary/);
  });
  test('rejects a candidate from another position', () => {
    expect(() => validateBallot(positions, { 1: 20, 2: 21 })).toThrow(/Invalid candidate/);
  });
  test('rejects unknown positions and malformed payloads', () => {
    expect(() => validateBallot(positions, { 1: 10, 2: 20, 99: 1 })).toThrow(/unknown position/);
    expect(() => validateBallot(positions, null)).toThrow();
    expect(() => validateBallot(positions, [10, 20])).toThrow();
  });
});

describe('csvCell', () => {
  test('quotes values and escapes quotes', () => {
    expect(csvCell('He said "hi"')).toBe('"He said ""hi"""');
  });
  test('neutralises spreadsheet formula injection', () => {
    expect(csvCell('=HYPERLINK("x")')).toBe('"\'=HYPERLINK(""x"")"');
  });
});
