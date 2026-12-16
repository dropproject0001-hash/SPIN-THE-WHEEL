import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';

export function downloadCsv(filename: string, headers: string[], rows: Array<Array<string | number>>) {
  const escapeCell = (val: string | number) => {
    const str = String(val ?? '');
    if (str.includes(',') || str.includes('"') || str.includes('\n')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };
  const csvContent = [
    headers.map(escapeCell).join(','),
    ...rows.map((r) => r.map(escapeCell).join(',')),
  ].join('\n');

  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename.endsWith('.csv') ? filename : `${filename}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function downloadPdfReport(options: {
  filename: string;
  title: string;
  subtitle: string;
  headers: string[];
  rows: Array<Array<string | number>>;
  summaryLines?: string[];
}) {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });

  // Brand header bar
  doc.setFillColor(8, 30, 18);
  doc.rect(0, 0, doc.internal.pageSize.getWidth(), 72, 'F');

  doc.setTextColor(212, 175, 55);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.text('MALACAÑANG VICES · BUONG N.E. — TRUSTED PLUG', 36, 30);

  doc.setTextColor(250, 243, 224);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(11);
  doc.text(`${options.title}  |  ${options.subtitle}`, 36, 52);

  let startY = 92;
  if (options.summaryLines && options.summaryLines.length > 0) {
    doc.setTextColor(30, 41, 59);
    doc.setFontSize(9.5);
    options.summaryLines.forEach((line) => {
      doc.text(line, 36, startY);
      startY += 14;
    });
    startY += 6;
  }

  autoTable(doc, {
    startY,
    head: [options.headers],
    body: options.rows.map((r) => r.map((c) => String(c ?? ''))),
    styles: {
      fontSize: 8.5,
      cellPadding: 6,
      textColor: [20, 30, 24],
    },
    headStyles: {
      fillColor: [13, 43, 27],
      textColor: [212, 175, 55],
      fontStyle: 'bold',
    },
    alternateRowStyles: {
      fillColor: [248, 246, 240],
    },
    margin: { left: 36, right: 36 },
  });

  const pageCount = doc.getNumberOfPages();
  for (let i = 1; i <= pageCount; i++) {
    doc.setPage(i);
    doc.setFontSize(8);
    doc.setTextColor(100, 116, 139);
    doc.text(
      `Generated ${new Date().toLocaleString()} · Page ${i} of ${pageCount}`,
      36,
      doc.internal.pageSize.getHeight() - 20
    );
  }

  doc.save(options.filename.endsWith('.pdf') ? options.filename : `${options.filename}.pdf`);
}
