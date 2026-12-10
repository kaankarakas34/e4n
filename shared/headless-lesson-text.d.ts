export function lessonTextBlocks(text: string, format: 'text' | 'structured'): (
  { type: 'paragraph' | 'heading'; text: string }
  | { type: 'list' | 'ordered-list'; items: string[] }
)[];
