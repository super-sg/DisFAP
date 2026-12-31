export const formats = {
  md: {
    label: 'Document (.md)',
    placeholder: 'Describe the document you want…',
    instruction: 'Return only the finished Markdown document. Do not wrap it in a code block.',
    mime: 'text/markdown',
  },
  csv: {
    label: 'Table (.csv)',
    placeholder: 'Describe the rows and columns you want…',
    instruction:
      'Return only a JSON array of equal-length arrays of strings or numbers. The first row must contain column names. The app will convert this to CSV.',
    mime: 'text/csv',
  },
  json: {
    label: 'Data (.json)',
    placeholder: 'Describe the JSON structure and data…',
    instruction: 'Return only valid JSON, with no explanation or code fences.',
    mime: 'application/json',
  },
};
export type FileFormat = keyof typeof formats;

function csvCell(value: unknown) {
  if (typeof value !== 'string' && typeof value !== 'number') throw Error();
  // Prevent spreadsheet applications from interpreting generated text as formulas.
  const prefix = typeof value === 'string' && /^\s*[=+@-]/.test(value) ? "'" : '';
  return '"' + prefix + String(value).replaceAll('"', '""') + '"';
}

export function formatFile(format: FileFormat, reply: string) {
  const text = reply.trim().replace(/^```(?:markdown|md|json)?\s*\n([\s\S]*?)\n```$/i, '$1');
  if (!text.trim()) throw Error();
  if (format === 'md') return text;
  const data = JSON.parse(text);
  if (format === 'json') return JSON.stringify(data, null, 2);
  if (!Array.isArray(data) || !Array.isArray(data[0]) || !data[0].length) throw Error();
  return data
    .map((row) => {
      if (!Array.isArray(row) || row.length !== data[0].length) throw Error();
      return row.map(csvCell).join(',');
    })
    .join('\r\n');
}
