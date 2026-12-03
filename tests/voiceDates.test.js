// Voice entry date phrases at month ends.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { extractDateWithMatch } from '../lib/parseVoiceTransaction.js';

const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const at = (text, y, m, d) => ymd(extractDateWithMatch(text, new Date(y, m - 1, d, 15, 0)).date);

describe('voice dates at month ends', () => {
  it('"last month" on 31 March is the end of February', () => {
    assert.equal(at('spent 200 last month', 2026, 3, 31), '2026-02-28');
    assert.equal(at('spent 200 last month', 2028, 3, 31), '2028-02-29');
  });

  it('"a month ago" on 31 May is 30 April', () => {
    assert.equal(at('spent 200 a month ago', 2026, 5, 31), '2026-04-30');
  });

  it('"on the 31st" in a 30-day month means the last month that had a 31st', () => {
    assert.equal(at('spent 200 on the 31st', 2026, 11, 21), '2026-10-31');
    assert.equal(at('spent 200 on the 30th', 2026, 3, 15), '2026-01-30');
  });

  it('ordinary cases are unchanged', () => {
    assert.equal(at('spent 200 last month', 2026, 11, 21), '2026-10-21');
    assert.equal(at('spent 200 on the 5th', 2026, 11, 21), '2026-11-05');
    assert.equal(at('spent 200 on the 25th', 2026, 11, 21), '2026-10-25');
    assert.equal(at('spent 200 on the 31st', 2026, 1, 10), '2025-12-31');
  });
});
