import { getDocument, GlobalWorkerOptions } from 'pdfjs-dist';
import worker from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

GlobalWorkerOptions.workerSrc = worker;

export async function extractPdf(file: File): Promise<string> {
  if (file.size > 5000000) throw Error('Choose a PDF smaller than 5 MB.');
  const task = getDocument({ data: await file.arrayBuffer(), useWorkerFetch: false });
  try {
    const pdf = await task.promise;
    if (pdf.numPages > 50) throw Error('Choose a PDF with up to 50 pages.');
    let text = '';
    for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber++) {
      const page = await pdf.getPage(pageNumber);
      const { items } = await page.getTextContent();
      for (const item of items) {
        if ('str' in item) text += item.str + (item.hasEOL ? '\n' : ' ');
        if (text.length > 20000) throw Error('Choose a PDF with up to 20,000 characters.');
      }
      text += '\n';
      page.cleanup();
    }
    if (!text.trim()) throw Error('No readable text found. Try a PDF with selectable text.');
    return text.trim();
  } finally {
    await task.destroy();
  }
}
