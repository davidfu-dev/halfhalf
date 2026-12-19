// Pure helpers shared by Studio and the offline evaluator. No server dependencies.
type Revision = { id: string; revision?: number; markdown: string };

export function sameRevision(current: Revision | undefined, expected: Revision): boolean {
  return current?.id === expected.id && current.markdown === expected.markdown &&
    (current.revision ?? 0) === (expected.revision ?? 0);
}

type Edit = { range: { start: number; end: number }; suggested: string };

export function mergeEdits(source: string, edits: readonly Edit[]): string {
  let out = source;
  let boundary = source.length;
  for (const { range: { start, end }, suggested } of [...edits].sort((a, b) => b.range.start - a.range.start)) {
    if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end <= start || end > boundary) {
      throw new RangeError('Invalid or overlapping edit range');
    }
    out = out.slice(0, start) + suggested + '\n\n' + out.slice(end);
    boundary = start;
  }
  return out;
}
