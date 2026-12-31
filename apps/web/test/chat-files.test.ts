import { expect, it } from 'vitest';
import { formatFile } from '../src/local/chat-files.js';

it('escapes CSV quotes, commas and formula-like cells while preserving negative numbers', () => {
  const rows = [
    ['Heading', 'Value'],
    ['a,"b"', -10],
    [' =1+1', '@example'],
  ];
  expect(formatFile('csv', JSON.stringify(rows))).toBe(
    '"Heading","Value"\r\n"a,""b""","-10"\r\n"\' =1+1","\'@example"',
  );
  expect(() => formatFile('csv', '[["a"],["b","c"]]')).toThrow();
  expect(() => formatFile('csv', '[["a"],[{}]]')).toThrow();
});

it('removes enclosing fences from generated documents and validates JSON', () => {
  expect(formatFile('md', '```markdown\n# Welcome\n```')).toBe('# Welcome');
  expect(formatFile('json', '```json\n{"ok":true}\n```')).toBe('{\n  "ok": true\n}');
  expect(() => formatFile('json', '{')).toThrow();
});
