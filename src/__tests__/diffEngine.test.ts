import { describe, expect, it } from 'vitest';
import {
  comparePdfPagesText,
  computeInlineWordDiff,
  formatDiffReportText,
} from '../services/diffEngine';

describe('diffEngine page alignment & inline word diff', () => {
  it('computes inline word-level additions and deletions with similarity score', () => {
    const wd = computeInlineWordDiff(
      'Payment is due within 30 business days.',
      'Payment is due within 15 calendar days.'
    );
    expect(wd.similarity).toBeGreaterThan(0.35);
    expect(wd.tokensA.some((t) => t.type === 'deleted' && t.text.includes('30'))).toBe(true);
    expect(wd.tokensB.some((t) => t.type === 'added' && t.text.includes('15'))).toBe(true);
  });

  it('aligns shifted pages cleanly when a cover/middle page is inserted', () => {
    const docA = [
      { pageNumber: 1, text: 'Executive Summary\nQuarterly Revenue Growth 2026' },
      { pageNumber: 2, text: 'Balance Sheet\nTotal Assets $4.2M\nNet Income $1.1M' },
    ];
    const docB = [
      { pageNumber: 1, text: 'Executive Summary\nQuarterly Revenue Growth 2026' },
      { pageNumber: 2, text: 'Appendix Notice\nNewly Inserted Disclosure Page' },
      { pageNumber: 3, text: 'Balance Sheet\nTotal Assets $4.2M\nNet Income $1.1M' },
    ];

    const res = comparePdfPagesText(docA, docB, { enablePageShiftAlignment: true });
    expect(res.pages.length).toBe(3);
    expect(res.pages[0].alignmentKind).toBe('matched');
    expect(res.pages[1].alignmentKind).toBe('inserted');
    expect(res.pages[2].alignmentKind).toBe('matched');
    expect(res.pages[2].pageA).toBe(2);
    expect(res.pages[2].pageB).toBe(3);
    expect(res.pages[2].deletedCount).toBe(0);
    expect(res.pages[2].addedCount).toBe(0);

    const report = formatDiffReportText('DraftA.pdf', 'DraftB.pdf', res);
    expect(report).toContain('DraftA.pdf');
    expect(report).toContain('DraftB.pdf');
  });
});
