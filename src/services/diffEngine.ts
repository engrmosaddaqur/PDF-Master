export type DiffOpType = 'equal' | 'added' | 'deleted';

export interface WordDiffToken {
  type: DiffOpType;
  text: string;
}

export interface DiffLine {
  type: DiffOpType;
  text: string;
  pageA?: number;
  pageB?: number;
  wordTokens?: WordDiffToken[];
}

export interface PageComparisonResult {
  pageNumber: number;
  pageA?: number;
  pageB?: number;
  alignmentKind?: 'matched' | 'inserted' | 'deleted';
  lines: DiffLine[];
  addedCount: number;
  deletedCount: number;
  unchangedCount: number;
}

function lcsDiffTokens<T>(
  arrA: T[],
  arrB: T[],
  eq: (a: T, b: T) => boolean
): Array<{ type: DiffOpType; item: T }> {
  const m = arrA.length;
  const n = arrB.length;
  if (m * n > 250000) {
    const out: Array<{ type: DiffOpType; item: T }> = [];
    const setA = new Set(arrA);
    const setB = new Set(arrB);
    for (const a of arrA) {
      out.push({ type: setB.has(a) ? 'equal' : 'deleted', item: a });
    }
    for (const b of arrB) {
      if (!setA.has(b)) out.push({ type: 'added', item: b });
    }
    return out;
  }

  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      dp[i][j] = eq(arrA[i], arrB[j])
        ? 1 + dp[i + 1][j + 1]
        : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }

  const result: Array<{ type: DiffOpType; item: T }> = [];
  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    if (eq(arrA[i], arrB[j])) {
      result.push({ type: 'equal', item: arrA[i] });
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      result.push({ type: 'deleted', item: arrA[i] });
      i++;
    } else {
      result.push({ type: 'added', item: arrB[j] });
      j++;
    }
  }
  while (i < m) result.push({ type: 'deleted', item: arrA[i++] });
  while (j < n) result.push({ type: 'added', item: arrB[j++] });
  return result;
}

export function computeInlineWordDiff(
  lineA: string,
  lineB: string
): { tokensA: WordDiffToken[]; tokensB: WordDiffToken[]; similarity: number } {
  const wordsA = lineA.trim().split(/\s+/).filter(Boolean);
  const wordsB = lineB.trim().split(/\s+/).filter(Boolean);
  if (wordsA.length === 0 || wordsB.length === 0) {
    return {
      tokensA: [{ type: 'deleted', text: lineA }],
      tokensB: [{ type: 'added', text: lineB }],
      similarity: 0,
    };
  }
  const diff = lcsDiffTokens(wordsA, wordsB, (a, b) => a === b);
  let equalCount = 0;
  const tokensA: WordDiffToken[] = [];
  const tokensB: WordDiffToken[] = [];

  for (const d of diff) {
    if (d.type === 'equal') {
      equalCount++;
      tokensA.push({ type: 'equal', text: d.item });
      tokensB.push({ type: 'equal', text: d.item });
    } else if (d.type === 'deleted') {
      tokensA.push({ type: 'deleted', text: d.item });
    } else {
      tokensB.push({ type: 'added', text: d.item });
    }
  }
  const similarity = (2 * equalCount) / Math.max(1, wordsA.length + wordsB.length);
  return { tokensA, tokensB, similarity };
}

function pageWordSet(text: string): Set<string> {
  return new Set(
    text
      .toLowerCase()
      .split(/\s+/)
      .map((w) => w.trim())
      .filter((w) => w.length >= 2)
  );
}

function pageSimilarity(setA: Set<string>, setB: Set<string>): number {
  if (setA.size === 0 && setB.size === 0) return 1;
  if (setA.size === 0 || setB.size === 0) return 0;
  let inter = 0;
  for (const w of setA) {
    if (setB.has(w)) inter++;
  }
  return (2 * inter) / (setA.size + setB.size);
}

function alignPagesSequence(
  pagesA: Array<{ pageNumber: number; text: string }>,
  pagesB: Array<{ pageNumber: number; text: string }>
): Array<{
  a?: { pageNumber: number; text: string };
  b?: { pageNumber: number; text: string };
  kind: 'matched' | 'inserted' | 'deleted';
}> {
  const m = pagesA.length;
  const n = pagesB.length;
  if (m === 0 && n === 0) return [];
  if (m === n && m <= 1) {
    return m === 1 ? [{ a: pagesA[0], b: pagesB[0], kind: 'matched' }] : [];
  }

  // If page counts are huge (> 80) skip O(m*n) DP and do direct index alignment
  if (m * n > 6400) {
    const out: Array<{
      a?: { pageNumber: number; text: string };
      b?: { pageNumber: number; text: string };
      kind: 'matched' | 'inserted' | 'deleted';
    }> = [];
    const max = Math.max(m, n);
    for (let i = 0; i < max; i++) {
      if (pagesA[i] && pagesB[i]) out.push({ a: pagesA[i], b: pagesB[i], kind: 'matched' });
      else if (pagesA[i]) out.push({ a: pagesA[i], kind: 'deleted' });
      else out.push({ b: pagesB[i], kind: 'inserted' });
    }
    return out;
  }

  const setsA = pagesA.map((p) => pageWordSet(p.text));
  const setsB = pagesB.map((p) => pageWordSet(p.text));

  // Sequence alignment (Needleman-Wunsch style): gap penalty vs similarity score
  const gapPenalty = 0.25;
  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
  for (let i = m - 1; i >= 0; i--) dp[i][n] = dp[i + 1][n] - gapPenalty;
  for (let j = n - 1; j >= 0; j--) dp[m][j] = dp[m][j + 1] - gapPenalty;

  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      const sim = pageSimilarity(setsA[i], setsB[j]);
      // Slight tie-breaker bonus when relative indices align (keeps empty/scanned pages paired in order)
      const sameRelOrderBonus = i === j ? 0.08 : 0;
      const matchScore = sim + sameRelOrderBonus + dp[i + 1][j + 1];
      const delScore = -gapPenalty + dp[i + 1][j];
      const insScore = -gapPenalty + dp[i][j + 1];
      dp[i][j] = Math.max(matchScore, delScore, insScore);
    }
  }

  const aligned: Array<{
    a?: { pageNumber: number; text: string };
    b?: { pageNumber: number; text: string };
    kind: 'matched' | 'inserted' | 'deleted';
  }> = [];
  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    const sim = pageSimilarity(setsA[i], setsB[j]) + (i === j ? 0.08 : 0);
    const matchScore = sim + dp[i + 1][j + 1];
    const delScore = -gapPenalty + dp[i + 1][j];
    const insScore = -gapPenalty + dp[i][j + 1];
    if (matchScore >= delScore && matchScore >= insScore) {
      aligned.push({ a: pagesA[i], b: pagesB[j], kind: 'matched' });
      i++;
      j++;
    } else if (delScore >= insScore) {
      aligned.push({ a: pagesA[i], kind: 'deleted' });
      i++;
    } else {
      aligned.push({ b: pagesB[j], kind: 'inserted' });
      j++;
    }
  }
  while (i < m) aligned.push({ a: pagesA[i++], kind: 'deleted' });
  while (j < n) aligned.push({ b: pagesB[j++], kind: 'inserted' });
  return aligned;
}

export function comparePdfPagesText(
  pagesA: Array<{ pageNumber: number; text: string }>,
  pagesB: Array<{ pageNumber: number; text: string }>,
  options?: { enablePageShiftAlignment?: boolean }
): {
  pages: PageComparisonResult[];
  totalAdded: number;
  totalDeleted: number;
  totalUnchanged: number;
} {
  const useAlignment = options?.enablePageShiftAlignment ?? true;
  const slots = useAlignment
    ? alignPagesSequence(pagesA, pagesB)
    : Array.from({ length: Math.max(pagesA.length, pagesB.length) }, (_, idx) => ({
        a: pagesA[idx],
        b: pagesB[idx],
        kind: (pagesA[idx] && pagesB[idx]
          ? 'matched'
          : pagesA[idx]
          ? 'deleted'
          : 'inserted') as 'matched' | 'inserted' | 'deleted',
      }));

  const results: PageComparisonResult[] = [];
  let totalAdded = 0;
  let totalDeleted = 0;
  let totalUnchanged = 0;

  slots.forEach((slot, idx) => {
    const seqNum = idx + 1;
    const textA = slot.a?.text || '';
    const textB = slot.b?.text || '';
    const linesA = textA
      .split('\n')
      .map((l) => l.replace(/\s+/g, ' ').trim())
      .filter(Boolean);
    const linesB = textB
      .split('\n')
      .map((l) => l.replace(/\s+/g, ' ').trim())
      .filter(Boolean);

    const diff = lcsDiffTokens(linesA, linesB, (x, y) => x === y);
    let addedCount = 0;
    let deletedCount = 0;
    let unchangedCount = 0;

    const mapped: DiffLine[] = diff.map((d) => {
      if (d.type === 'added') addedCount++;
      else if (d.type === 'deleted') deletedCount++;
      else unchangedCount++;
      return {
        type: d.type,
        text: d.item,
        pageA: d.type !== 'added' ? slot.a?.pageNumber : undefined,
        pageB: d.type !== 'deleted' ? slot.b?.pageNumber : undefined,
      };
    });

    // Attach inline word-level tokens when adjacent deleted+added lines represent an inline edit
    for (let k = 0; k < mapped.length - 1; k++) {
      if (mapped[k].type === 'deleted' && mapped[k + 1].type === 'added') {
        const wd = computeInlineWordDiff(mapped[k].text, mapped[k + 1].text);
        if (wd.similarity >= 0.35) {
          mapped[k].wordTokens = wd.tokensA;
          mapped[k + 1].wordTokens = wd.tokensB;
        }
      }
    }

    totalAdded += addedCount;
    totalDeleted += deletedCount;
    totalUnchanged += unchangedCount;

    results.push({
      pageNumber: seqNum,
      pageA: slot.a?.pageNumber,
      pageB: slot.b?.pageNumber,
      alignmentKind: slot.kind,
      lines: mapped,
      addedCount,
      deletedCount,
      unchangedCount,
    });
  });

  return {
    pages: results,
    totalAdded,
    totalDeleted,
    totalUnchanged,
  };
}

export function formatDiffReportText(
  nameA: string,
  nameB: string,
  summary: {
    pages: PageComparisonResult[];
    totalAdded: number;
    totalDeleted: number;
    totalUnchanged: number;
  }
): string {
  const header = [
    'PDF MASTER - Document Comparison Report',
    `Generated: ${new Date().toISOString()}`,
    `Document A: ${nameA}`,
    `Document B: ${nameB}`,
    `Summary: +${summary.totalAdded} added, -${summary.totalDeleted} deleted, ${summary.totalUnchanged} unchanged`,
    '============================================================',
  ].join('\n');

  const body = summary.pages
    .map((pg) => {
      const changed = pg.addedCount > 0 || pg.deletedCount > 0;
      const alignTag =
        pg.alignmentKind === 'inserted'
          ? ` [Inserted Page B #${pg.pageB}]`
          : pg.alignmentKind === 'deleted'
          ? ` [Deleted Page A #${pg.pageA}]`
          : pg.pageA && pg.pageB && pg.pageA !== pg.pageB
          ? ` [A p.${pg.pageA} ↔ B p.${pg.pageB}]`
          : '';
      const lines = pg.lines
        .map((l) => {
          const prefix = l.type === 'added' ? '+ ' : l.type === 'deleted' ? '- ' : '  ';
          return `${prefix}${l.text}`;
        })
        .join('\n');
      return [
        `--- Block ${pg.pageNumber}${alignTag} (+${pg.addedCount} / -${pg.deletedCount}${changed ? '' : ' · identical'}) ---`,
        lines || '(no selectable text on this page)',
      ].join('\n');
    })
    .join('\n\n');

  return `${header}\n\n${body}\n`;
}

