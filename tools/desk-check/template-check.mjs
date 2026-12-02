// Local entry point for the same core check run by the trusted CI stage.
import { join } from 'node:path';
import { checkAgainstBase, statsSummary } from './creature.mjs';

export function runTemplateCheck({ text, itemId, root, published = false }) {
  try {
    const { stats } = checkAgainstBase({
      text, itemId, existing: join(root, 'creatures'), specs: join(root, 'desk', 'items'), skipId: itemId, published,
    });
    return { stage: 'creature', accepted: true, item_id: itemId, summary: statsSummary(itemId, stats) };
  } catch (error) {
    return { stage: 'creature', accepted: false, item_id: itemId, reason: error.message };
  }
}
