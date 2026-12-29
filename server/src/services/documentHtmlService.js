/**
 * Server-side HTML for quotation/invoice PDF generation (mirrors client letterhead layout).
 */
const SiteSetting = require('../models/SiteSetting');

const APP_URL = (process.env.APP_URL || 'http://localhost:5173').replace(/\/$/, '');
const API_URL = (process.env.API_URL || process.env.SERVER_URL || 'http://localhost:5000').replace(/\/$/, '');

function esc(s) {
  if (s == null) return '';
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function absUploadUrl(path) {
  if (!path) return '';
  const p = String(path).trim();
  if (/^data:/i.test(p)) return p;
  if (/^https?:\/\//i.test(p)) return p;
  const rel = p.startsWith('/') ? p : `/${p}`;
  return `${API_URL}${rel}`;
}

/**
 * Convert a /uploads/... path to a base64 data URI by reading the file from disk.
 * Falls back to absUploadUrl if the file doesn't exist locally.
 * This ensures images always render in Puppeteer PDFs regardless of network/SSL issues.
 */
function localFileToDataUri(uploadPath) {
  if (!uploadPath) return '';
  const p = String(uploadPath).trim();
  if (/^data:/i.test(p)) return p;

  // Try to read from local filesystem
  try {
    const path = require('path');
    const fs = require('fs');
    const { getUploadsRoot } = require('../utils/uploadsPath');

    let relPath = p;
    // Strip leading /uploads/ or uploads/ to get relative path within uploads dir
    if (relPath.startsWith('/uploads/')) relPath = relPath.slice('/uploads/'.length);
    else if (relPath.startsWith('uploads/')) relPath = relPath.slice('uploads/'.length);
    // If it's a full URL, extract the path portion
    else if (/^https?:\/\//i.test(relPath)) {
      try {
        const url = new URL(relPath);
        relPath = url.pathname;
        if (relPath.startsWith('/uploads/')) relPath = relPath.slice('/uploads/'.length);
      } catch { /* ignore */ }
    }

    const cleanRel = relPath.replace(/^\/+/, '');

    const candidatePaths = [
      path.join(getUploadsRoot(), cleanRel),
      path.resolve(__dirname, '../assets', cleanRel),
      path.resolve(__dirname, '../assets/logo.png'),
      path.resolve(process.cwd(), 'client/public', cleanRel),
      path.resolve(process.cwd(), 'client/dist', cleanRel),
      path.resolve(process.cwd(), 'client/public/logo.png'),
      path.resolve(__dirname, '../../../client/public', cleanRel),
      path.resolve(__dirname, '../../../client/public/logo.png'),
    ];

    for (const filePath of candidatePaths) {
      if (fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
        const data = fs.readFileSync(filePath);
        const ext = path.extname(filePath).toLowerCase().replace('.', '');
        const mimeMap = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml' };
        const mime = mimeMap[ext] || 'image/png';
        return `data:${mime};base64,${data.toString('base64')}`;
      }
    }
  } catch { /* fallback to URL */ }

  return absUploadUrl(p);
}

function buildLetterhead(settings) {
  const name = settings.siteName || 'Zora Solutions';
  let logo = settings.logoUrl ? localFileToDataUri(settings.logoUrl) : '';
  if (!logo) logo = localFileToDataUri('logo.png');
  const logoHtml = logo
    ? `<img src="${logo.replace(/"/g, '')}" alt="Logo" style="max-height:72px;max-width:260px;width:auto;height:auto;object-fit:contain;display:block"/>`
    : `<span style="font-weight:900;font-size:26px;color:#032d60">${esc(name)}</span>`;

  const lines = [];
  if (settings.contactAddress) lines.push({ label: 'Address', text: settings.contactAddress });
  if (settings.contactPhone) lines.push({ label: 'Tel', text: settings.contactPhone });
  const email = settings.adminEmail || settings.contactEmail;
  if (email) lines.push({ label: 'Email', text: email });
  if (settings.websiteUrl) lines.push({ label: 'Web', text: settings.websiteUrl });

  const contactHtml = lines.length ? `
    <table style="margin:0 0 0 auto;font-size:9.5pt;color:#475569;line-height:1.5;border-collapse:collapse;text-align:left">
      <tbody>
        ${lines.map((l) => `
          <tr>
            <td style="padding:2px 8px 2px 0;color:#0284c7;font-weight:700;text-align:right;vertical-align:top;white-space:nowrap">${esc(l.label)}:</td>
            <td style="padding:2px 0;vertical-align:top;white-space:pre-wrap;color:#334155">${esc(l.text)}</td>
          </tr>
        `).join('')}
      </tbody>
    </table>
  ` : '';

  return `
    <header style="display:flex;align-items:center;justify-content:space-between;padding-bottom:18px;border-bottom:3px solid #0284c7;margin-bottom:24px">
      <div style="flex-shrink:0">
        ${logoHtml}
      </div>
      <div style="text-align:right;flex-shrink:0;">${contactHtml}</div>
    </header>`;
}

function fmtMoney(amount, currency = 'LKR') {
  const n = Number(amount || 0);
  try {
    return `${currency} ${n.toLocaleString('en-LK', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  } catch {
    return `${currency} ${n.toFixed(2)}`;
  }
}

const PAYMENT_LABELS = {
  cash: 'Cash',
  bank_transfer: 'Bank Transfer',
  cheque: 'Cheque',
  card: 'Card',
  online: 'Online Payment',
  custom: 'Custom',
};

function discountTypeLabel(doc) {
  const type = doc.globalDiscountType || 'fixed';
  const val = Number(doc.globalDiscountValue || 0);
  if (type === 'percentage' && val > 0) return `Percentage (${val}%)`;
  if (type === 'percentage') return 'Percentage';
  return 'Fixed amount';
}

function globalDiscountAmount(doc, grossSubtotal) {
  const type = doc.globalDiscountType || 'fixed';
  const val = Number(doc.globalDiscountValue || 0);
  if (type === 'percentage') return (Number(grossSubtotal || 0) * val) / 100;
  return val;
}

function documentTotalsHtml(doc, currency, { showTransport = false, showAdvance = false, showPaidBalance = false, width = '275px' } = {}) {
  const grossSubtotal = Number(doc.subtotal || 0);
  const discountTotal = Number(doc.discountTotal || 0);
  const globalAmt = globalDiscountAmount(doc, grossSubtotal);
  const lineDiscAmt = Math.max(0, discountTotal - globalAmt);
  const transport = Number(doc.transportCharge || 0);
  const tax = Number(doc.tax || 0);
  const row = (label, value, extra = '') =>
    `<div style="display:flex;justify-content:space-between;align-items:center;gap:12px;padding:6px 0;color:#475569;font-size:9pt;line-height:1.25;border-bottom:1px solid #e2e8f0${extra}"><span>${label}</span><span style="font-weight:600;white-space:nowrap">${value}</span></div>`;

  let body = row('Subtotal', fmtMoney(grossSubtotal, currency));
  if (discountTotal > 0) {
    if (lineDiscAmt > 0 && globalAmt > 0) {
      body += row('Line Discounts', `-${fmtMoney(lineDiscAmt, currency)}`, ';color:#b91c1c');
      body += row(`Discount${doc.globalDiscountType === 'percentage' && Number(doc.globalDiscountValue) > 0 ? ` (${doc.globalDiscountValue}%)` : ''}`, `-${fmtMoney(globalAmt, currency)}`, ';color:#b91c1c');
    } else {
      const pctSuffix = doc.globalDiscountType === 'percentage' && Number(doc.globalDiscountValue) > 0 ? ` (${doc.globalDiscountValue}%)` : '';
      body += row(`Discount${pctSuffix}`, `-${fmtMoney(discountTotal, currency)}`, ';color:#b91c1c');
    }
  }
  if (showTransport && transport > 0) body += row('Transport Charges', fmtMoney(transport, currency));
  if (tax > 0) body += row(`Tax${Number(doc.taxRate) > 0 ? ` (${doc.taxRate}%)` : ''}`, fmtMoney(tax, currency));
  body += `<div style="display:flex;justify-content:space-between;align-items:center;gap:12px;padding:8px 0 4px;margin-top:4px;border-top:2px solid #0284c7;font-size:10.5pt;line-height:1.25;font-weight:800;color:#0f172a"><span>Grand Total</span><span style="white-space:nowrap">${fmtMoney(doc.total, currency)}</span></div>`;
  if (showAdvance && Number(doc.advanceAmount) > 0) body += row('Advance', fmtMoney(doc.advanceAmount, currency));

  let footerStrip = '';
  if (showPaidBalance) {
    const computedPaid = Array.isArray(doc.payments) && doc.payments.length > 0
      ? doc.payments.reduce((s, p) => s + Number(p.amount || 0), 0)
      : Number(doc.totalPaid || 0);
    const computedBalance = Math.max(0, Number(doc.total || 0) - computedPaid);
    body += `<div style="display:flex;justify-content:space-between;align-items:center;gap:12px;padding:6px 0 2px;color:#15803d;font-size:9pt;line-height:1.25;font-weight:600"><span>Total Paid</span><span style="white-space:nowrap">${fmtMoney(computedPaid, currency)}</span></div>`;
    footerStrip = `<div style="display:flex;justify-content:space-between;align-items:center;gap:12px;padding:9px 14px;background:${computedBalance > 0 ? '#fef2f2' : '#f0fdf4'};border-top:1px solid ${computedBalance > 0 ? '#fecaca' : '#bbf7d0'};font-size:10pt;line-height:1.25;font-weight:800;color:${computedBalance > 0 ? '#b91c1c' : '#15803d'}"><span>Balance Due</span><span style="white-space:nowrap">${computedBalance > 0 ? fmtMoney(computedBalance, currency) : `${fmtMoney(0, currency)} (PAID)`}</span></div>`;
  }

  return `<div class="doc-pdf-block" style="width:${width};margin-left:auto;page-break-inside:avoid;border:1px solid #e2e8f0;border-radius:8px;overflow:hidden;background:#f8fafc;flex-shrink:0">
    <div style="padding:8px 14px;background:#0f172a;color:#fff;font-size:8pt;line-height:1.25;font-weight:700;text-transform:uppercase;letter-spacing:0.08em">Totals Summary</div>
    <div style="padding:8px 14px 10px">${body}</div>
    ${footerStrip}
  </div>`;
}

function termsBlockHtml(doc) {
  const text = String(doc.paymentTerms || doc.terms || '').trim();
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
  if (!lines.length) return '';
  const ol = lines.map((l) => `<li style="padding-left:4px;margin-bottom:5px">${esc(l)}</li>`).join('');
  return `
    <div style="margin-bottom:16px;page-break-inside:avoid">
      <div style="border:1px solid #e2e8f0;border-radius:8px;overflow:hidden">
        <div style="padding:10px 18px;background:#0f172a">
          <h4 style="margin:0;font-size:8.5pt;font-weight:700;color:#fff;text-transform:uppercase;letter-spacing:0.08em">Terms &amp; Conditions</h4>
        </div>
        <div style="padding:14px 18px;background:#fafbfc">
          <ol style="margin:0;padding-left:18px;font-size:8.5pt;line-height:1.7;color:#475569">${ol}</ol>
        </div>
      </div>
    </div>`;
}

function itemsTableHtml(items, currency) {
  const thStyle = 'background:#0f172a;color:#ffffff;padding:9px 12px;font-size:7.8pt;line-height:1.2;text-transform:uppercase;letter-spacing:0.06em;font-weight:700;border:none;white-space:nowrap;vertical-align:middle';
  const tdStyle = 'border-bottom:1px solid #e2e8f0;padding:8px 12px;vertical-align:middle;font-size:9pt;line-height:1.35';
  const rows = (items || [])
    .map(
      (item, i, arr) => {
        const rowTd = i === arr.length - 1 ? tdStyle.replace('border-bottom:1px solid #e2e8f0;', 'border-bottom:none;') : tdStyle;
        return `
    <tr style="background:${i % 2 === 1 ? '#f8fafc' : '#ffffff'}">
      <td style="${rowTd};text-align:center;color:#94a3b8;font-weight:600;width:36px">${i + 1}</td>
      <td style="${rowTd};color:#0f172a;font-weight:500">${esc(item.description)}</td>
      <td style="${rowTd};text-align:center;color:#334155;white-space:nowrap">${item.quantity || 1}</td>
      <td style="${rowTd};text-align:right;color:#334155;white-space:nowrap">${fmtMoney(item.unitPrice, currency)}</td>
      <td style="${rowTd};text-align:right;color:${item.discount > 0 ? '#b91c1c' : '#94a3b8'};white-space:nowrap">${item.discount > 0 ? `${item.discount}%` : '—'}</td>
      <td style="${rowTd};text-align:right;font-weight:700;color:#0f172a;white-space:nowrap">${fmtMoney(item.total, currency)}</td>
    </tr>`;
      },
    )
    .join('');
  return `
    <div style="border:1px solid #e2e8f0;border-radius:8px;overflow:hidden;margin:0 0 16px">
      <table style="width:100%;border-collapse:collapse;margin:0;font-size:9pt">
        <thead style="background:#0f172a">
          <tr style="background:#0f172a">
            <th style="${thStyle};text-align:center;width:36px">#</th>
            <th style="${thStyle};text-align:left">Item Description</th>
            <th style="${thStyle};text-align:center;width:48px">Qty</th>
            <th style="${thStyle};text-align:right;width:120px">Unit Price</th>
            <th style="${thStyle};text-align:right;width:56px">Disc.</th>
            <th style="${thStyle};text-align:right;width:126px">Total</th>
          </tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
    </div>`;
}

async function getSettings() {
  const s = await SiteSetting.findOne().lean();
  return s || {};
}

async function buildQuotationDocumentHtml(quotation, { bankLabel, includeSignature = false } = {}) {
  const settings = await getSettings();
  const q = quotation;
  const currency = q.currency || 'LKR';
  const showRefOnDocument = settings.quotationLayoutShowRefOnDocument !== false;
  const payLabel =
    q.paymentMethod === 'custom'
      ? q.paymentMethodCustom || 'Custom'
      : PAYMENT_LABELS[q.paymentMethod] || q.paymentMethod || '';
  const thanks = settings.quotationThankYouMessage || 'We appreciate your business and look forward to the opportunity to work with you. Should you have any questions regarding this quotation, please do not hesitate to contact us.';
  const roleProfile = settings.signatures?.[q.directorRole] || null;
  const signatoryName = settings.authorizedSignatoryName || q.directorName || roleProfile?.label || settings.quotationDirectorName || '';
  const signatoryTitle = settings.authorizedSignatoryTitle || 'Authorized Signatory';
  const signatureUrl = settings.authorizedSignatureUrl || roleProfile?.url || '';
  const sealUrl = q.directorSealUrl || settings.sealUrl || '';
  const prepared = q.preparedBy || q.generatedBy?.name || '';
  const shouldIncludeSignature = Boolean(includeSignature);

  /* Split terms into numbered lines for modern display */
  const termsLines = (q.terms || '').split('\n').map(l => l.trim()).filter(Boolean);
  const termsOlHtml = termsLines.length > 0
    ? termsLines.map(l => `<li style="padding-left:4px;margin-bottom:5px">${esc(l)}</li>`).join('')
    : '';

  const signaturesHtml = (shouldIncludeSignature && (signatoryName || signatureUrl || sealUrl))
    ? `<div style="display:flex;justify-content:flex-end;margin-top:32px;page-break-inside:avoid">
        <div style="min-width:240px;max-width:320px;text-align:center">
          ${signatureUrl ? `<div style="height:65px;display:flex;align-items:flex-end;justify-content:center;margin-bottom:6px"><img src="${localFileToDataUri(signatureUrl).replace(/"/g, '')}" alt="Signature" style="max-height:60px;max-width:220px;object-fit:contain"/></div>` : '<div style="height:45px"></div>'}
          <div style="border-top:1.5px solid #0f172a;padding-top:6px;margin-bottom:6px">
            <p style="margin:0;font-weight:700;font-size:10.5pt;color:#0f172a;letter-spacing:0.02em;text-transform:uppercase">${esc(signatoryName || 'Authorized Signatory')}</p>
            <p style="margin:3px 0 0;font-size:8.5pt;color:#64748b;font-weight:500">${esc(signatoryTitle || 'Authorized Signatory')}</p>
          </div>
          ${sealUrl ? `<div style="margin-top:6px"><img src="${localFileToDataUri(sealUrl).replace(/"/g, '')}" alt="Seal" style="max-height:75px;object-fit:contain;display:inline-block"/></div>` : ''}
        </div>
      </div>`
    : '';

  const body = `
    ${buildLetterhead(settings)}
    <div style="font-family:Arial,'Helvetica Neue',Helvetica,sans-serif;color:#0f172a;font-size:9.5pt;line-height:1.4">
      <!-- Title + Valid Until -->
      <div class="doc-pdf-block" style="display:flex;justify-content:space-between;align-items:flex-end;margin-bottom:14px;padding-bottom:12px;border-bottom:2px solid #e2e8f0;page-break-inside:avoid">
        <div>
          <h2 style="margin:0;font-size:21pt;line-height:1.1;font-weight:900;letter-spacing:0.04em;color:#032d60;text-transform:uppercase">QUOTATION</h2>
          ${(showRefOnDocument && q.quotationNo) ? `<div style="margin-top:6px"><span style="display:inline-block;background:#e0f2fe;color:#0284c7;font-weight:700;font-size:8.5pt;line-height:1.2;padding:4px 9px;border-radius:5px;letter-spacing:0.03em">${esc(q.quotationNo)}</span></div>` : ''}
          ${q.title ? `<p style="margin:6px 0 0;color:#334155;font-weight:600;font-size:9.5pt">${esc(q.title)}</p>` : ''}
        </div>
        <div style="text-align:right;font-size:9pt;color:#475569">
          ${q.validUntil ? `<div><span style="color:#94a3b8;text-transform:uppercase;font-size:7.5pt;font-weight:700;display:block;letter-spacing:0.05em;margin-bottom:2px">Valid Until</span><span style="color:#0f172a;font-weight:600">${new Date(q.validUntil).toLocaleDateString('en-LK', { year: 'numeric', month: 'short', day: 'numeric' })}</span></div>` : ''}
        </div>
      </div>
      <!-- Client + Prepared by info cards -->
      <div class="doc-pdf-block" style="display:grid;grid-template-columns:1fr 1fr;gap:14px;margin-bottom:16px;page-break-inside:avoid">
        <div style="padding:12px 14px;background:#f8fafc;border-radius:8px;border:1px solid #e2e8f0">
          <p style="margin:0 0 6px;font-size:7.5pt;font-weight:800;color:#0284c7;text-transform:uppercase;letter-spacing:0.06em">Quotation For</p>
          <p style="margin:0;font-weight:700;font-size:10pt;color:#0f172a">${esc(q.client?.name || 'Valued Client')}</p>
          ${q.client?.email ? `<p style="margin:3px 0 0;font-size:8.5pt;color:#475569">${esc(q.client.email)}</p>` : ''}
          ${q.client?.phone ? `<p style="margin:2px 0 0;font-size:8.5pt;color:#475569">${esc(q.client.phone)}</p>` : ''}
        </div>
        <div style="padding:12px 14px;background:#f8fafc;border-radius:8px;border:1px solid #e2e8f0">
          <p style="margin:0 0 6px;font-size:7.5pt;font-weight:800;color:#0284c7;text-transform:uppercase;letter-spacing:0.06em">Issuing Details</p>
          <table style="width:100%;border-collapse:collapse;font-size:8.5pt">
            <tbody>
              <tr><td style="padding:1.5px 0;color:#64748b;width:90px">Prepared By:</td><td style="padding:1.5px 0;color:#0f172a;font-weight:600;text-align:right">${esc(prepared || 'Zora Solutions')}</td></tr>
              ${payLabel ? `<tr><td style="padding:1.5px 0;color:#64748b">Method:</td><td style="padding:1.5px 0;color:#334155;font-weight:500;text-align:right">${esc(payLabel)}</td></tr>` : ''}
              ${bankLabel ? `<tr><td style="padding:1.5px 0;color:#64748b">Bank:</td><td style="padding:1.5px 0;color:#0f172a;font-weight:600;text-align:right">${esc(bankLabel)}</td></tr>` : ''}
              ${(q.bankBranch || q.bankAccount?.branchName) ? `<tr><td style="padding:1.5px 0;color:#64748b">Branch:</td><td style="padding:1.5px 0;color:#334155;text-align:right">${esc(q.bankBranch || q.bankAccount?.branchName)}</td></tr>` : ''}
            </tbody>
          </table>
        </div>
      </div>
      ${itemsTableHtml(q.items, currency)}
      <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:16px;margin-bottom:14px">
        <div style="flex:1;min-width:0">
          ${q.notes ? `
          <div class="doc-pdf-block" style="padding:10px 12px;background:#f8fafc;border-radius:8px;border:1px solid #e2e8f0;page-break-inside:avoid">
            <p style="margin:0 0 4px;font-size:7.8pt;font-weight:700;color:#64748b;text-transform:uppercase;letter-spacing:0.06em">Notes / Remarks</p>
            <p style="margin:0;white-space:pre-wrap;color:#334155;font-size:8.5pt;line-height:1.45">${esc(q.notes)}</p>
          </div>` : ''}
        </div>
        ${documentTotalsHtml(q, currency, { showTransport: true, showAdvance: true, width: '268px' })}
      </div>
      ${signaturesHtml}
      <!-- Terms & Conditions — modern card at the very bottom -->
      ${termsOlHtml ? `
      <div class="doc-pdf-block" style="margin-top:16px;page-break-inside:avoid">
        <div style="border:1px solid #e2e8f0;border-radius:8px;overflow:hidden">
          <div style="background:#0f172a;padding:8px 14px">
            <p style="margin:0;font-size:8pt;line-height:1.25;font-weight:700;color:#ffffff;text-transform:uppercase;letter-spacing:0.08em">Terms &amp; Conditions</p>
          </div>
          <div style="padding:12px 16px;background:#fafbfc">
            <ol style="margin:0;padding-left:18px;font-size:8.5pt;line-height:1.65;color:#475569">${termsOlHtml}</ol>
          </div>
        </div>
      </div>` : ''}
      <!-- Thank you — absolute bottom -->
      ${thanks ? `<p class="doc-pdf-block" style="margin:16px 0 0;text-align:center;font-style:italic;color:#64748b;font-size:8pt;border-top:1px solid #e2e8f0;padding-top:10px;page-break-inside:avoid">${esc(thanks)}</p>` : ''}
    </div>`;

  /* Add @page CSS for proper multi-page PDF rendering — consistent fonts, spacing, no clipping */
  const pageCss = `
    <style>
      @page { margin: 10mm; }
      * { box-sizing: border-box; }
      body { font-family: Arial, 'Helvetica Neue', Helvetica, sans-serif; color: #0f172a; font-size: 9.5pt; line-height: 1.4; }
      table { page-break-inside: auto; }
      tr { page-break-inside: avoid; page-break-after: auto; }
      thead { display: table-header-group; }
    </style>`;
  return `<!DOCTYPE html><html><head><meta charset="utf-8"/>${pageCss}</head><body style="margin:0;background:#fff"><div style="padding:10mm 12mm">${body}</div></body></html>`;
}

async function buildInvoiceDocumentHtml(invoice, { bankLabel, includeSignature = false } = {}) {
  const settings = await getSettings();
  const inv = invoice;
  const currency = inv.currency || 'LKR';
  const payLabel =
    inv.paymentMethod === 'custom'
      ? inv.paymentMethodCustom || 'Custom'
      : PAYMENT_LABELS[inv.paymentMethod] || inv.paymentMethod || '';
  const resolvedBankLabel = bankLabel || (inv.bankAccount
    ? `${inv.bankAccount.bankName || ''} · ${inv.bankAccount.accountNumber || ''}`.trim()
    : '');

  const statusStyles = {
    paid: { bg: '#dcfce7', text: '#166534' },
    partial: { bg: '#dbeafe', text: '#1e40af' },
    unpaid: { bg: '#fef9c3', text: '#854d0e' },
    overdue: { bg: '#fee2e2', text: '#991b1b' },
    cancelled: { bg: '#f1f5f9', text: '#475569' },
    draft: { bg: '#f1f5f9', text: '#475569' },
  };
  const sBadge = statusStyles[inv.status] || statusStyles.draft;

  const roleProfile = settings.signatures?.[inv.directorRole] || null;
  const signatoryName = inv.signatures?.authorizer?.name || settings.authorizedSignatoryName || inv.directorName || roleProfile?.label || settings.quotationDirectorName || '';
  const signatoryTitle = inv.signatures?.authorizer?.title || settings.authorizedSignatoryTitle || 'Authorized Signatory';
  const signatureUrl = inv.signatures?.authorizer?.data || settings.authorizedSignatureUrl || roleProfile?.url || '';
  const sealUrl = inv.signatures?.seal?.data || inv.directorSealUrl || settings.sealUrl || '';
  const shouldIncludeSignature = Boolean(includeSignature);

  const signaturesHtml = (shouldIncludeSignature && (signatoryName || signatureUrl || sealUrl))
    ? `<div class="doc-pdf-block" style="display:flex;justify-content:flex-end;margin-top:20px;page-break-inside:avoid">
        <div style="min-width:220px;max-width:300px;text-align:center">
          ${signatureUrl ? `<div style="height:56px;display:flex;align-items:flex-end;justify-content:center;margin-bottom:5px"><img src="${localFileToDataUri(signatureUrl).replace(/"/g, '')}" alt="Signature" style="max-height:54px;max-width:200px;object-fit:contain"/></div>` : '<div style="height:36px"></div>'}
          <div style="border-top:1.5px solid #0f172a;padding-top:5px;margin-bottom:4px">
            <p style="margin:0;font-weight:700;font-size:9.5pt;color:#0f172a;letter-spacing:0.02em;text-transform:uppercase">${esc(signatoryName || 'Authorized Signatory')}</p>
            <p style="margin:2px 0 0;font-size:8pt;color:#64748b;font-weight:500">${esc(signatoryTitle || 'Authorized Signatory')}</p>
          </div>
          ${sealUrl ? `<div style="margin-top:4px"><img src="${localFileToDataUri(sealUrl).replace(/"/g, '')}" alt="Seal" style="max-height:64px;object-fit:contain;display:inline-block"/></div>` : ''}
        </div>
      </div>`
    : '';

  const paymentsHtml = Array.isArray(inv.payments) && inv.payments.length > 0 ? `
    <div class="doc-pdf-block" style="page-break-inside:avoid;border:1px solid #e2e8f0;border-radius:8px;overflow:hidden;background:#ffffff">
      <div style="padding:8px 12px;background:#f1f5f9;border-bottom:1px solid #e2e8f0">
        <p style="margin:0;font-size:8pt;font-weight:700;color:#0f172a;text-transform:uppercase;letter-spacing:0.06em">Payment &amp; Advance History</p>
      </div>
      <table style="width:100%;border-collapse:collapse;font-size:8.2pt">
        <thead>
          <tr style="background:#f8fafc;border-bottom:1px solid #e2e8f0">
            <th style="padding:5px 8px;text-align:left;color:#64748b;font-size:7.5pt;text-transform:uppercase">Date</th>
            <th style="padding:5px 8px;text-align:left;color:#64748b;font-size:7.5pt;text-transform:uppercase">Type / Method</th>
            <th style="padding:5px 8px;text-align:right;color:#64748b;font-size:7.5pt;text-transform:uppercase">Amount</th>
          </tr>
        </thead>
        <tbody>
          ${inv.payments.map((p) => `
            <tr style="border-bottom:1px solid #f1f5f9">
              <td style="padding:5px 8px;color:#334155;white-space:nowrap">${p.date ? new Date(p.date).toLocaleDateString('en-LK', { year: 'numeric', month: 'short', day: 'numeric' }) : '—'}</td>
              <td style="padding:5px 8px;color:#334155">${p.isAdvance ? 'Advance' : 'Payment'} · <span style="text-transform:capitalize">${esc((p.method || 'cash').replace(/_/g, ' '))}</span>${p.reference ? `<div style="font-size:7.5pt;color:#64748b">Ref: ${esc(p.reference)}</div>` : ''}</td>
              <td style="padding:5px 8px;text-align:right;font-weight:700;color:#15803d;white-space:nowrap">${fmtMoney(p.amount, currency)}</td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    </div>
  ` : '';

  const notesHtml = inv.notes ? `
    <div class="doc-pdf-block" style="padding:10px 12px;background:#f8fafc;border-radius:8px;border:1px solid #e2e8f0;page-break-inside:avoid">
      <p style="margin:0 0 4px;font-size:7.8pt;font-weight:700;color:#64748b;text-transform:uppercase;letter-spacing:0.06em">Notes / Instructions</p>
      <p style="margin:0;white-space:pre-wrap;color:#334155;font-size:8.5pt;line-height:1.45">${esc(inv.notes)}</p>
    </div>
  ` : '';

  const leftColContent = [paymentsHtml, notesHtml].filter(Boolean).join('<div style="height:10px"></div>');

  const body = `
    ${buildLetterhead(settings)}
    <div style="font-family:Arial,'Helvetica Neue',Helvetica,sans-serif;color:#0f172a;font-size:9.5pt;line-height:1.4">
      <div class="doc-pdf-block" style="display:flex;justify-content:space-between;align-items:flex-end;margin-bottom:14px;padding-bottom:12px;border-bottom:2px solid #e2e8f0;page-break-inside:avoid">
        <div>
          <h2 style="margin:0;font-size:21pt;line-height:1.1;font-weight:900;letter-spacing:0.04em;color:#032d60;text-transform:uppercase">TAX INVOICE</h2>
          <div style="margin-top:6px;display:flex;align-items:center;gap:8px;flex-wrap:wrap">
            ${inv.invoiceNo ? `<span style="display:inline-block;background:#e0f2fe;color:#0284c7;font-weight:700;font-size:8.5pt;line-height:1.2;padding:4px 9px;border-radius:5px;letter-spacing:0.03em">${esc(inv.invoiceNo)}</span>` : ''}
            ${inv.status ? `<span style="display:inline-block;background:${sBadge.bg};color:${sBadge.text};font-weight:700;font-size:8pt;line-height:1.2;padding:4px 9px;border-radius:5px;text-transform:uppercase;letter-spacing:0.04em">${esc(inv.status)}</span>` : ''}
          </div>
          ${inv.project?.title ? `<p style="margin:6px 0 0;color:#334155;font-weight:600;font-size:9.5pt">Project: ${esc(inv.project.title)}</p>` : ''}
        </div>
        <div style="text-align:right;display:flex;gap:20px;align-items:flex-end">
          <div>
            <span style="color:#94a3b8;text-transform:uppercase;font-size:7.5pt;font-weight:700;display:block;letter-spacing:0.05em;margin-bottom:2px">Invoice Date</span>
            <span style="color:#0f172a;font-weight:600;font-size:9pt">${inv.invoiceDate ? new Date(inv.invoiceDate).toLocaleDateString('en-LK', { year: 'numeric', month: 'short', day: 'numeric' }) : '—'}</span>
          </div>
          ${inv.dueDate ? `
          <div>
            <span style="color:#94a3b8;text-transform:uppercase;font-size:7.5pt;font-weight:700;display:block;letter-spacing:0.05em;margin-bottom:2px">Due Date</span>
            <span style="color:#b91c1c;font-weight:700;font-size:9pt">${new Date(inv.dueDate).toLocaleDateString('en-LK', { year: 'numeric', month: 'short', day: 'numeric' })}</span>
          </div>` : ''}
        </div>
      </div>

      <div class="doc-pdf-block" style="display:grid;grid-template-columns:1fr 1fr;gap:14px;margin-bottom:16px;page-break-inside:avoid">
        <div style="padding:12px 14px;background:#f8fafc;border-radius:8px;border:1px solid #e2e8f0">
          <p style="margin:0 0 6px;font-size:7.5pt;font-weight:800;color:#0284c7;text-transform:uppercase;letter-spacing:0.06em">Billed To</p>
          <p style="margin:0;font-weight:700;font-size:10pt;color:#0f172a">${esc(inv.client?.name || 'Valued Client')}</p>
          ${inv.client?.email ? `<p style="margin:3px 0 0;font-size:8.5pt;color:#475569">${esc(inv.client.email)}</p>` : ''}
          ${inv.client?.phone ? `<p style="margin:2px 0 0;font-size:8.5pt;color:#475569">${esc(inv.client.phone)}</p>` : ''}
        </div>
        <div style="padding:12px 14px;background:#f8fafc;border-radius:8px;border:1px solid #e2e8f0">
          <p style="margin:0 0 6px;font-size:7.5pt;font-weight:800;color:#0284c7;text-transform:uppercase;letter-spacing:0.06em">Payment &amp; Account Details</p>
          <table style="width:100%;border-collapse:collapse;font-size:8.5pt">
            <tbody>
              ${inv.invoiceNo ? `<tr><td style="padding:1.5px 0;color:#64748b;width:90px">Invoice No:</td><td style="padding:1.5px 0;color:#0f172a;font-weight:600;text-align:right">${esc(inv.invoiceNo)}</td></tr>` : ''}
              ${inv.serviceType ? `<tr><td style="padding:1.5px 0;color:#64748b">Service:</td><td style="padding:1.5px 0;color:#334155;font-weight:500;text-align:right">${esc(inv.serviceType)}</td></tr>` : ''}
              ${payLabel ? `<tr><td style="padding:1.5px 0;color:#64748b">Method:</td><td style="padding:1.5px 0;color:#334155;font-weight:500;text-align:right">${esc(payLabel)}</td></tr>` : ''}
              ${resolvedBankLabel ? `<tr><td style="padding:1.5px 0;color:#64748b">Bank:</td><td style="padding:1.5px 0;color:#0f172a;font-weight:600;text-align:right">${esc(resolvedBankLabel)}</td></tr>` : ''}
              ${(inv.bankBranch || inv.bankAccount?.branchName) ? `<tr><td style="padding:1.5px 0;color:#64748b">Branch:</td><td style="padding:1.5px 0;color:#334155;text-align:right">${esc(inv.bankBranch || inv.bankAccount?.branchName)}</td></tr>` : ''}
            </tbody>
          </table>
        </div>
      </div>

      ${itemsTableHtml(inv.items, currency)}

      <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:16px;margin-bottom:14px">
        <div style="flex:1;min-width:0">
          ${leftColContent}
        </div>
        ${documentTotalsHtml(inv, currency, { showTransport: true, showPaidBalance: true, width: '268px' })}
      </div>

      ${signaturesHtml}
      ${termsBlockHtml(inv)}

      <div class="doc-pdf-block" style="margin-top:16px;text-align:center;border-top:1px solid #e2e8f0;padding-top:10px;page-break-inside:avoid">
        <p style="margin:0;color:#64748b;font-size:8pt;font-style:italic">Thank you for choosing ${esc(settings.siteName || 'Zora Solutions')}. Next Level Tech.</p>
        <p style="margin:3px 0 0;color:#94a3b8;font-size:7.2pt">This is a computer-generated tax invoice. For queries, contact ${esc(settings.contactPhone || '0777498608')} or ${esc(settings.adminEmail || settings.contactEmail || 'zorasolutions.official@gmail.com')}.</p>
      </div>
    </div>`;

  const pageCss = `
    <style>
      @page { margin: 10mm; }
      * { box-sizing: border-box; }
      body { font-family: Arial, 'Helvetica Neue', Helvetica, sans-serif; color: #0f172a; font-size: 9.5pt; line-height: 1.4; }
      table { page-break-inside: auto; }
      tr { page-break-inside: avoid; }
      thead { display: table-header-group; }
    </style>`;
  return `<!DOCTYPE html><html><head><meta charset="utf-8"/>${pageCss}</head><body style="margin:0;background:#fff"><div style="padding:10mm 12mm">${body}</div></body></html>`;
}

function bankLabelFromAccount(bank) {
  if (!bank) return '';
  return `${bank.bankName || ''} · ${bank.accountNumber || ''}`.trim();
}

/** Replace img src URLs in HTML with base64 data URIs from local uploads (hosted PDF fix). */
function inlineUploadImagesInHtml(html) {
  if (!html) return html;
  return String(html).replace(
    /(<img[^>]+src=["'])([^"']+)(["'][^>]*>)/gi,
    (match, prefix, src, suffix) => {
      const inlined = localFileToDataUri(src);
      if (!inlined || inlined === src) return match;
      return `${prefix}${inlined.replace(/"/g, '')}${suffix}`;
    },
  );
}

async function buildTabularExportHtml(title, headers, rows, metaLine = '') {
  const settings = (await SiteSetting.findOne().lean()) || {};
  const head = headers.map((h) => `<th>${esc(h)}</th>`).join('');
  const body = rows.map((r) => `<tr>${r.map((c) => `<td>${esc(c ?? '')}</td>`).join('')}</tr>`).join('');
  return `<!doctype html><html><head><meta charset="utf-8"/><style>
    body{font-family:'Segoe UI',system-ui,sans-serif;padding:24px;color:#0f172a;font-size:11pt;line-height:1.55}
    h2{font-size:14pt;font-weight:800;margin:0 0 6px;color:#0f172a}
    .meta{font-size:9pt;color:#64748b;margin-bottom:14px}
    table{width:100%;border-collapse:collapse}
    th,td{border:1px solid #e2e8f0;padding:8px 10px;font-size:10pt;text-align:left}
    th{background:#f1f5f9;font-size:8.5pt;text-transform:uppercase;letter-spacing:0.05em;color:#475569}
  </style></head><body style="margin:0;background:#fff"><div style="padding:14mm">
  ${buildLetterhead(settings)}
  <h2>${esc(title)}</h2>
  ${metaLine ? `<p class="meta">${esc(metaLine)}</p>` : ''}
  <table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>
  </div></body></html>`;
}

module.exports = {
  buildQuotationDocumentHtml,
  buildInvoiceDocumentHtml,
  buildTabularExportHtml,
  buildLetterhead,
  bankLabelFromAccount,
  inlineUploadImagesInHtml,
  localFileToDataUri,
  APP_URL,
};
