import PDFDocument from 'pdfkit';

/**
 * Generates crisp vector architectural blueprint PDF buffers for realistic demo previews.
 */
export function generateArchitecturalPdfBuffer({
  sheetNumber = 'A-101',
  title = 'GROUND FLOOR ARCHITECTURAL PLAN',
  projectName = 'Architectural Villa Project',
  clientName = 'Studio Client',
  location = 'Project Site Location',
  scale = '1 : 100',
  architect = 'Studio Principal',
  studioTitle = 'ARCHITECTURAL STUDIO',
  sections = []
}) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      layout: 'landscape',
      margin: 28
    });
    const chunks = [];
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const w = doc.page.width;
    const h = doc.page.height;

    // Dark graphite drafting sheet background
    doc.rect(0, 0, w, h).fill('#101216');

    // Outer architectural border
    doc.lineWidth(1.5).strokeColor('#C9A96E').rect(20, 20, w - 40, h - 40).stroke();
    doc.lineWidth(0.5).strokeColor('#343944').rect(26, 26, w - 52, h - 52).stroke();

    // Subtle structural grid
    doc.save();
    doc.strokeColor('#1D2129').lineWidth(0.4);
    for (let x = 60; x < w - 210; x += 28) {
      doc.moveTo(x, 36).lineTo(x, h - 40).stroke();
    }
    for (let y = 36; y < h - 40; y += 28) {
      doc.moveTo(36, y).lineTo(w - 210, y).stroke();
    }
    doc.restore();

    // Schematic architectural plan geometry
    doc.save();
    const px = 72;
    const py = 72;
    doc.lineWidth(2.2).strokeColor('#F2EFE9').rect(px, py, 500, 340).stroke();
    // Interior partitions
    doc.lineWidth(1.2).strokeColor('#C9A96E');
    doc.moveTo(px + 180, py).lineTo(px + 180, py + 210).stroke();
    doc.moveTo(px + 180, py + 120).lineTo(px + 500, py + 120).stroke();
    doc.moveTo(px, py + 210).lineTo(px + 340, py + 210).stroke();
    doc.moveTo(px + 340, py + 120).lineTo(px + 340, py + 340).stroke();

    // Courtyard reflection pool accent
    doc.fillColor('#18242E').rect(px + 356, py + 225, 128, 95).fill();
    doc.lineWidth(1).strokeColor('#5FA8D3').rect(px + 356, py + 225, 128, 95).stroke();

    // Room labels
    doc.fillColor('#E6DFD3').fontSize(9).font('Helvetica-Bold');
    doc.text('DOUBLE-HEIGHT FOYER', px + 24, py + 50);
    doc.text('FORMAL LIVING PAVILION', px + 210, py + 50);
    doc.text('DINING & SHOW KITCHEN', px + 210, py + 158);
    doc.text('MASTER SUITE 01', px + 28, py + 265);
    doc.text('REFLECTION POOL DECK', px + 364, py + 268);

    // Dimension lines
    doc.fillColor('#C9A96E').fontSize(8).font('Helvetica');
    doc.text('18,400 mm OVERALL SPAN', px + 185, py - 16);
    doc.text('12,200 mm DEPTH', px - 5, py + 350);
    doc.restore();

    // Right-hand Architectural Title Block
    const tbX = w - 200;
    doc.lineWidth(1).strokeColor('#C9A96E').rect(tbX, 26, 174, h - 52).stroke();

    doc.fillColor('#C9A96E').font('Helvetica-Bold').fontSize(11);
    doc.text(String(studioTitle || 'ARCHITECTURAL STUDIO').toUpperCase(), tbX + 12, 42, { width: 150 });
    doc.fillColor('#9EA4B0').font('Helvetica').fontSize(7.5);
    doc.text('ARCHITECTURE · INTERIORS · PLANNING', tbX + 12, 58, { width: 150 });

    doc.moveTo(tbX, 82).lineTo(tbX + 174, 82).strokeColor('#343944').stroke();

    const metaRows = [
      ['PROJECT', projectName],
      ['CLIENT', clientName],
      ['LOCATION', location],
      ['DRAWING', title],
      ['SHEET NO.', sheetNumber],
      ['SCALE', scale],
      ['LEAD ARCHITECT', architect],
      ['ISSUE STATUS', 'FOR CLIENT REVIEW']
    ];

    let cursorY = 98;
    for (const [label, value] of metaRows) {
      doc.fillColor('#7D8492').font('Helvetica-Bold').fontSize(7).text(label, tbX + 12, cursorY);
      doc
        .fillColor('#F5F5F7')
        .font('Helvetica')
        .fontSize(8.5)
        .text(String(value || '-'), tbX + 12, cursorY + 10, { width: 150 });
      cursorY += 40;
      doc.moveTo(tbX + 12, cursorY - 6).lineTo(tbX + 162, cursorY - 6).strokeColor('#232730').stroke();
    }

    if (sections.length) {
      doc.fillColor('#C9A96E').font('Helvetica-Bold').fontSize(7.5).text('KEY NOTES', tbX + 12, cursorY + 4);
      doc.fillColor('#AEB4C0').font('Helvetica').fontSize(7.2);
      sections.forEach((line, idx) => {
        doc.text(`• ${line}`, tbX + 12, cursorY + 18 + idx * 14, { width: 150 });
      });
    }

    doc.end();
  });
}
