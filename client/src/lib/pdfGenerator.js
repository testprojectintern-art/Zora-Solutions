import html2canvas from 'html2canvas';
import { jsPDF } from 'jspdf';
import { inlineImagesToDataUrls } from './media';

const A4_WIDTH_PX = 794;
// 297 / 210 * 794 ≈ 1122.94px per A4 page at 96 DPI
const A4_PAGE_HEIGHT_PX = Math.floor(A4_WIDTH_PX * (297 / 210));

/**
 * Push any atomic block (table rows, totals card, signature block, terms)
 * that straddles an A4 page boundary cleanly onto the next page so nothing is sliced in half.
 */
function applySmartPageBreaks(container) {
  const containerRect = container.getBoundingClientRect();
  const blocks = container.querySelectorAll(
    'tr, .doc-pdf-block, [data-pdf-block="true"], [style*="page-break-inside:avoid"], [style*="page-break-inside: avoid"]'
  );

  for (const el of blocks) {
    // Skip elements that are taller than a full page
    const rect = el.getBoundingClientRect();
    if (rect.height <= 0 || rect.height >= A4_PAGE_HEIGHT_PX - 40) continue;

    const top = rect.top - containerRect.top;
    const bottom = rect.bottom - containerRect.top;
    const startPage = Math.floor(top / A4_PAGE_HEIGHT_PX);
    const endPage = Math.floor((bottom - 1) / A4_PAGE_HEIGHT_PX);

    if (endPage > startPage) {
      const nextPageTop = (startPage + 1) * A4_PAGE_HEIGHT_PX + 24; // 24px top breathing room
      const pushBy = Math.ceil(nextPageTop - top);
      if (pushBy > 0 && pushBy < A4_PAGE_HEIGHT_PX) {
        if (el.tagName === 'TR') {
          // For table rows, add padding-top to each cell to shift row cleanly
          el.querySelectorAll('td, th').forEach((cell) => {
            const curPad = parseFloat(window.getComputedStyle(cell).paddingTop) || 0;
            cell.style.paddingTop = `${curPad + pushBy}px`;
          });
        } else {
          const curMargin = parseFloat(window.getComputedStyle(el).marginTop) || 0;
          el.style.marginTop = `${curMargin + pushBy}px`;
        }
      }
    }
  }
}

/**
 * Common renderer that transforms an HTML string into a high-res jsPDF instance.
 * Automatically inlines all image assets into base64 Data URLs so images (logo, signatures, seals)
 * never fail or cause CORS errors inside html2canvas.
 */
export async function renderHtmlToPdf(htmlString) {
  const preparedHtml = await inlineImagesToDataUrls(htmlString);

  const container = document.createElement('div');
  container.className = 'pdf-render-sandbox';
  container.style.width = `${A4_WIDTH_PX}px`;
  container.style.position = 'absolute';
  container.style.left = '-9999px';
  container.style.top = '0';
  container.style.background = '#ffffff';
  container.innerHTML = `
    <style>
      .pdf-render-sandbox, .pdf-render-sandbox * {
        font-family: Arial, 'Helvetica Neue', Helvetica, sans-serif !important;
        letter-spacing: normal;
      }
      .pdf-render-sandbox table {
        border-collapse: collapse !important;
      }
    </style>
    ${preparedHtml}
  `;
  document.body.appendChild(container);

  try {
    // Wait for DOM to settle
    await new Promise((r) => setTimeout(r, 120));

    // Wait for images to load
    const imgs = container.querySelectorAll('img');
    await Promise.all(
      Array.from(imgs).map((img) => {
        if (img.complete) return Promise.resolve();
        return new Promise((resolve) => {
          img.onload = resolve;
          img.onerror = resolve;
        });
      })
    );

    // Prevent blocks from being sliced across A4 page boundaries
    applySmartPageBreaks(container);
    await new Promise((r) => setTimeout(r, 40));

    const scale = 2;
    const canvas = await html2canvas(container, {
      scale,
      useCORS: true,
      allowTaint: true,
      logging: false,
      backgroundColor: '#ffffff',
    });

    const pdf = new jsPDF('p', 'mm', 'a4');
    const pdfWidth = pdf.internal.pageSize.getWidth();
    const pdfHeight = pdf.internal.pageSize.getHeight();

    const pageCanvasHeight = Math.round(A4_PAGE_HEIGHT_PX * scale);
    const totalPages = Math.max(1, Math.ceil(canvas.height / pageCanvasHeight));

    for (let pageIdx = 0; pageIdx < totalPages; pageIdx++) {
      const sy = pageIdx * pageCanvasHeight;
      const sh = Math.min(pageCanvasHeight, canvas.height - sy);
      if (sh <= 4) break;

      const pageCanvas = document.createElement('canvas');
      pageCanvas.width = canvas.width;
      pageCanvas.height = pageCanvasHeight;
      const ctx = pageCanvas.getContext('2d');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, pageCanvas.width, pageCanvas.height);
      ctx.drawImage(canvas, 0, sy, canvas.width, sh, 0, 0, canvas.width, sh);

      const pageImgData = pageCanvas.toDataURL('image/jpeg', 0.98);
      if (pageIdx > 0) pdf.addPage();
      pdf.addImage(pageImgData, 'JPEG', 0, 0, pdfWidth, pdfHeight);
    }

    return pdf;
  } finally {
    if (container.parentNode) {
      document.body.removeChild(container);
    }
  }
}

/**
 * Downloads the generated PDF directly to the user's browser.
 */
export async function htmlStringToPdfDownload(htmlString, filename) {
  const pdf = await renderHtmlToPdf(htmlString);
  const cleanFilename = filename.endsWith('.pdf') ? filename : `${filename}.pdf`;
  pdf.save(cleanFilename);
  return cleanFilename;
}

/**
 * Generates and returns a Blob of the PDF, ideal for native Web Share API (e.g. WhatsApp on iOS / Safari / Android).
 */
export async function htmlStringToPdfBlob(htmlString) {
  const pdf = await renderHtmlToPdf(htmlString);
  const blob = pdf.output('blob');
  return { blob, pdf };
}
