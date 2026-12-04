import PDFDocument from 'pdfkit';

const FONT_DIR = new URL('../../../assets/fonts/', import.meta.url).pathname;

export type PdfWriter = {
  title(text: string): void;
  heading(text: string): void;
  paragraph(text: string): void;
  muted(text: string): void;
  keyValues(rows: Array<[string, string]>): void;
  table(headers: string[], rows: string[][], widths: number[]): void;
};

/** Builds a PDF in memory. Inter is embedded because the built-in fonts cannot draw Vietnamese. */
export async function renderPdf(meta: { title: string; subject: string }, draw: (w: PdfWriter) => void): Promise<Buffer> {
  const doc = new PDFDocument({ size: 'A4', margin: 48, info: { Title: meta.title, Subject: meta.subject, Author: 'ThumbDesk', Creator: 'ThumbDesk' } });
  doc.registerFont('regular', `${FONT_DIR}Inter-Regular.otf`);
  doc.registerFont('bold', `${FONT_DIR}Inter-SemiBold.otf`);
  const chunks: Buffer[] = [];
  doc.on('data', (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });
  const width = doc.page.width - 96;
  const writer: PdfWriter = {
    title: (text) => doc.font('bold').fontSize(18).fillColor('#111').text(text, { width }).moveDown(0.6),
    heading: (text) => doc.font('bold').fontSize(12).fillColor('#111').moveDown(0.6).text(text, { width }).moveDown(0.3),
    paragraph: (text) => doc.font('regular').fontSize(10).fillColor('#222').text(text, { width, lineGap: 2 }).moveDown(0.4),
    muted: (text) => doc.font('regular').fontSize(8.5).fillColor('#666').text(text, { width, lineGap: 1 }).moveDown(0.3),
    keyValues: (rows) => {
      for (const [k, v] of rows) {
        const y = doc.y;
        doc.font('regular').fontSize(10).fillColor('#666').text(k, 48, y, { width: 140 });
        doc.font('regular').fontSize(10).fillColor('#111').text(v, 196, y, { width: width - 148 });
        doc.moveDown(0.25);
      }
      doc.x = 48;
    },
    table: (headers, rows, widths) => {
      const drawRow = (cells: string[], isHeader: boolean) => {
        const font = isHeader ? 'bold' : 'regular';
        doc.font(font).fontSize(8.5);
        const heights = cells.map((c, i) => doc.heightOfString(c, { width: (widths[i] ?? 80) - 6 }));
        const h = Math.max(...heights, 10) + 4;
        if (doc.y + h > doc.page.height - 56) doc.addPage();
        const y = doc.y;
        let x = 48;
        cells.forEach((c, i) => {
          doc.font(font).fontSize(8.5).fillColor(isHeader ? '#111' : '#222').text(c, x + 3, y + 2, { width: (widths[i] ?? 80) - 6 });
          x += widths[i] ?? 80;
        });
        doc.moveTo(48, y + h).lineTo(48 + widths.reduce((a, b) => a + b, 0), y + h).strokeColor('#ddd').lineWidth(0.5).stroke();
        doc.y = y + h;
      };
      drawRow(headers, true);
      for (const r of rows) drawRow(r, false);
      doc.x = 48;
      doc.moveDown(0.5);
    },
  };
  draw(writer);
  doc.end();
  return done;
}
