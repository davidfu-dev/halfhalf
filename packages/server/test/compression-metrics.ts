import type { BlockSuggestion } from '../src/types/index.js';
import { mergeEdits } from '../src/engine/document-edits.js';

export function compressionMetrics(src: string, suggestions: BlockSuggestion[]) {
  const eligible = suggestions.filter((s) => !s.skipped);
  const accepted = eligible.filter((s) => s.safety.ok);
  const failedCalls = eligible.filter((s) => s.callFailed).length;
  return {
    merged: mergeEdits(src, accepted),
    failedCalls,
    skippedBlocks: suggestions.length - eligible.length,
    rejectedBlocks: eligible.length - accepted.length - failedCalls,
    okBlocks: accepted.length,
    totalBlocks: eligible.length,
    gateOk: failedCalls === 0 && accepted.length > 0 &&
      eligible.every((s) => s.safety.atomsPreserved && s.safety.formulaClean),
  };
}
