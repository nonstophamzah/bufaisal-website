import { describe, expect, it } from 'vitest';
import { toCsv } from '@/lib/csv';

describe('toCsv', () => {
  it('BOM, quoting, arrays, JSON, Arabic, formula guard', () => {
    const out = toCsv([{ a: 'x, "y"', b: ['Fiction', 'Young Adult'], c: { k: 1 }, d: 'الخيميائي', e: '=SUM(A1)', f: -5, g: null }]);
    expect(out.startsWith('﻿a,b,c,d,e,f,g\r\n')).toBe(true);
    expect(out).toContain('"x, ""y"""');
    expect(out).toContain('Fiction; Young Adult');
    expect(out).toContain('"{""k"":1}"');
    expect(out).toContain('الخيميائي');
    expect(out).toContain("'=SUM(A1)");
    expect(out).toContain(',-5,');
  });
});
