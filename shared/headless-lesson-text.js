/**
 * @param {string} text
 * @param {'text' | 'structured'} format
 * @returns {Array<{type: 'paragraph' | 'heading', text: string} | {type: 'list' | 'ordered-list', items: string[]}>}
 */
export function lessonTextBlocks(text, format) {
  const blocks = [];
  for (const line of text.replace(/\r\n?/g, '\n').split('\n')) {
    const heading = format === 'structured' && line.match(/^##[ \t]+(\S.*)$/);
    if (heading) {
      blocks.push({ type: 'heading', text: heading[1].trimEnd() });
      continue;
    }
    const item = format === 'structured' && line.match(/^(-|\d+\.)[ \t]+(\S.*)$/);
    if (!item) {
      blocks.push({ type: 'paragraph', text: line });
      continue;
    }
    const type = item[1] === '-' ? 'list' : 'ordered-list';
    const last = blocks.at(-1);
    if (last?.type === type) last.items.push(item[2].trimEnd());
    else blocks.push({ type, items: [item[2].trimEnd()] });
  }
  return blocks;
}
