import { formatMoney } from '../../lib/currencies'
import { buildDocumentLetterheadHtml, authorizedSignatureBlockHtml } from '../../lib/documentPrint'
import { termsLinesFromDoc } from '../../lib/documentTerms'
import DocumentTotalsSection from './DocumentTotalsSection'

const FONT = "Arial, 'Helvetica Neue', Helvetica, sans-serif"
const CLR = {
  dark: '#0f172a',
  navy: '#032d60',
  mid: '#334155',
  light: '#64748b',
  muted: '#94a3b8',
  bg: '#f8fafc',
  border: '#e2e8f0',
  accent: '#0284c7',
  accentLight: '#e0f2fe',
}

const thStyle = {
  background: '#0f172a',
  color: '#ffffff',
  padding: '10px 12px',
  fontSize: '8pt',
  textTransform: 'uppercase',
  letterSpacing: '0.06em',
  fontWeight: 700,
  border: 'none',
}
const tdStyle = {
  borderBottom: `1px solid ${CLR.border}`,
  padding: '10px 12px',
  verticalAlign: 'top',
  fontSize: '9.5pt',
}

const PAYMENT_LABELS = {
  cash: 'Cash',
  bank_transfer: 'Bank Transfer',
  cheque: 'Cheque',
  card: 'Card',
  online: 'Online Payment',
  custom: 'Custom',
}

function bankLabel(inv) {
  const b = inv.bankAccount
  if (!b || typeof b === 'string') return ''
  return `${b.bankName || ''} · ${b.accountNumber || ''}`.trim()
}

export default function InvoicePrintBody({
  invoice,
  siteSettings = {},
  showLetterhead = true,
  showRefOnDocument = true,
  includeSignature = false,
  showSeal,
  forPrint = false,
}) {
  const inv = invoice || {}
  const currency = inv.currency || 'LKR'
  const termsLines = termsLinesFromDoc(inv)
  const bank = bankLabel(inv)

  // Authorized signature resolution
  const roleProfile = siteSettings.signatures?.[inv.directorRole] || null
  const signatoryName = inv.signatures?.authorizer?.name || siteSettings.authorizedSignatoryName || inv.directorName || roleProfile?.label || siteSettings.quotationDirectorName || ''
  const signatoryTitle = inv.signatures?.authorizer?.title || siteSettings.authorizedSignatoryTitle || 'Authorized Signatory'
  const signatureUrl = inv.signatures?.authorizer?.data || siteSettings.authorizedSignatureUrl || roleProfile?.url || ''
  const sealUrl = inv.signatures?.seal?.data || inv.directorSealUrl || siteSettings.sealUrl || ''

  // Only include signature if explicitly requested
  const shouldIncludeSignature = includeSignature !== undefined ? includeSignature : (showSeal ?? false)

  const statusColors = {
    paid: { bg: '#dcfce7', text: '#15803d' },
    partial: { bg: '#fef3c7', text: '#b45309' },
    unpaid: { bg: '#fee2e2', text: '#b91c1c' },
    overdue: { bg: '#fef2f2', text: '#dc2626' },
    draft: { bg: '#f1f5f9', text: '#475569' },
  }
  const statusBadge = statusColors[inv.status] || { bg: '#f1f5f9', text: '#475569' }

  return (
    <div
      className="invoice-doc-inner"
      style={{
        fontFamily: FONT,
        color: CLR.dark,
        fontSize: '10pt',
        lineHeight: 1.55,
        WebkitPrintColorAdjust: 'exact',
        printColorAdjust: 'exact',
        background: '#ffffff',
      }}
    >
      {/* ── Letterhead ── */}
      {showLetterhead && (
        <div className="doc-letterhead-wrap" style={{ marginBottom: '22px', pageBreakInside: 'avoid', pageBreakAfter: 'avoid' }}>
          <div
            dangerouslySetInnerHTML={{
              __html: buildDocumentLetterheadHtml(siteSettings, {
                forPrint,
              }),
            }}
          />
        </div>
      )}

      {/* ── Title + Metadata ── */}
      <div style={{
        display: 'flex',
        flexWrap: 'wrap',
        gap: '16px',
        justifyContent: 'space-between',
        alignItems: 'flex-start',
        marginBottom: '22px',
        paddingBottom: '16px',
        borderBottom: `2px solid ${CLR.border}`,
        pageBreakInside: 'avoid'
      }}>
        <div>
          <h2 style={{ margin: 0, fontSize: '21pt', lineHeight: 1.1, fontWeight: 900, letterSpacing: '0.04em', color: CLR.navy, textTransform: 'uppercase' }}>
            TAX INVOICE
          </h2>
          <div style={{ marginTop: '6px', display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            {inv.invoiceNo && (
              <span style={{
                display: 'inline-block',
                background: CLR.accentLight,
                color: CLR.accent,
                fontWeight: 700,
                fontSize: '8.5pt',
                lineHeight: 1.2,
                padding: '4px 9px',
                borderRadius: '5px',
                letterSpacing: '0.03em'
              }}>
                {inv.invoiceNo}
              </span>
            )}
            {inv.status && (
              <span style={{
                display: 'inline-block',
                background: statusBadge.bg,
                color: statusBadge.text,
                fontWeight: 700,
                fontSize: '8pt',
                lineHeight: 1.2,
                padding: '4px 9px',
                borderRadius: '5px',
                textTransform: 'uppercase',
                letterSpacing: '0.04em'
              }}>
                {inv.status}
              </span>
            )}
          </div>
          {inv.project?.title && (
            <p style={{ margin: '6px 0 0', color: CLR.mid, fontWeight: 600, fontSize: '10pt', maxWidth: '480px', lineHeight: 1.4 }}>
              Project: {inv.project.title}
            </p>
          )}
        </div>

        <div style={{ textAlign: 'right', display: 'flex', gap: '20px', alignItems: 'flex-start' }}>
          <div style={{ textAlign: 'right' }}>
            <span style={{ color: CLR.muted, textTransform: 'uppercase', fontSize: '8pt', fontWeight: 700, display: 'block', letterSpacing: '0.05em' }}>Invoice Date</span>
            <span style={{ color: CLR.dark, fontWeight: 600, fontSize: '9.5pt' }}>
              {inv.invoiceDate ? new Date(inv.invoiceDate).toLocaleDateString('en-LK', { year: 'numeric', month: 'short', day: 'numeric' }) : '—'}
            </span>
          </div>
          {inv.dueDate && (
            <div style={{ textAlign: 'right' }}>
              <span style={{ color: CLR.muted, textTransform: 'uppercase', fontSize: '8pt', fontWeight: 700, display: 'block', letterSpacing: '0.05em' }}>Due Date</span>
              <span style={{ color: '#b91c1c', fontWeight: 700, fontSize: '9.5pt' }}>
                {new Date(inv.dueDate).toLocaleDateString('en-LK', { year: 'numeric', month: 'short', day: 'numeric' })}
              </span>
            </div>
          )}
        </div>
      </div>

      {/* ── Client & Invoice Details ── */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '14px', marginBottom: '18px', pageBreakInside: 'avoid' }}>
        <div style={{ padding: '12px 16px', background: CLR.bg, borderRadius: '8px', border: `1px solid ${CLR.border}` }}>
          <p style={{ margin: '0 0 6px', fontSize: '7.5pt', fontWeight: 800, color: CLR.accent, textTransform: 'uppercase', letterSpacing: '0.06em' }}>
            Billed To
          </p>
          <p style={{ margin: 0, fontWeight: 700, fontSize: '10.5pt', color: CLR.dark }}>{inv.client?.name || 'Valued Client'}</p>
          {inv.client?.companyName && <p style={{ margin: '3px 0 0', fontSize: '9pt', color: CLR.mid, fontWeight: 500 }}>{inv.client.companyName}</p>}
          {inv.client?.email && <p style={{ margin: '3px 0 0', fontSize: '8.5pt', color: CLR.light }}>{inv.client.email}</p>}
          {inv.client?.phone && <p style={{ margin: '2px 0 0', fontSize: '8.5pt', color: CLR.light }}>{inv.client.phone}</p>}
        </div>

        <div style={{ padding: '12px 16px', background: CLR.bg, borderRadius: '8px', border: `1px solid ${CLR.border}` }}>
          <p style={{ margin: '0 0 6px', fontSize: '7.5pt', fontWeight: 800, color: CLR.accent, textTransform: 'uppercase', letterSpacing: '0.06em' }}>
            Payment &amp; Account Details
          </p>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '8.5pt' }}>
            <tbody>
              {inv.invoiceNo && (
                <tr>
                  <td style={{ padding: '1.5px 0', color: CLR.light, width: '90px' }}>Invoice No:</td>
                  <td style={{ padding: '1.5px 0', color: CLR.dark, fontWeight: 600, textAlign: 'right' }}>{inv.invoiceNo}</td>
                </tr>
              )}
              {inv.serviceType && (
                <tr>
                  <td style={{ padding: '1.5px 0', color: CLR.light }}>Service:</td>
                  <td style={{ padding: '1.5px 0', color: CLR.mid, fontWeight: 500, textAlign: 'right' }}>{inv.serviceType}</td>
                </tr>
              )}
              {inv.paymentMethod && (
                <tr>
                  <td style={{ padding: '1.5px 0', color: CLR.light }}>Method:</td>
                  <td style={{ padding: '1.5px 0', color: CLR.mid, fontWeight: 500, textAlign: 'right' }}>
                    {inv.paymentMethod === 'custom' ? inv.paymentMethodCustom : PAYMENT_LABELS[inv.paymentMethod] || inv.paymentMethod}
                  </td>
                </tr>
              )}
              {bank && (
                <tr>
                  <td style={{ padding: '1.5px 0', color: CLR.light }}>Bank:</td>
                  <td style={{ padding: '1.5px 0', color: CLR.dark, fontWeight: 600, textAlign: 'right' }}>{bank}</td>
                </tr>
              )}
              {(inv.bankBranch || inv.bankAccount?.branchName) && (
                <tr>
                  <td style={{ padding: '1.5px 0', color: CLR.light }}>Branch:</td>
                  <td style={{ padding: '1.5px 0', color: CLR.mid, textAlign: 'right' }}>{inv.bankBranch || inv.bankAccount?.branchName}</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* ── Items Table ── */}
      <div style={{ border: `1px solid ${CLR.border}`, borderRadius: '8px', overflow: 'hidden', margin: '0 0 18px' }}>
        <table className="doc-table" style={{ width: '100%', borderCollapse: 'collapse', margin: 0, fontSize: '9pt' }}>
          <thead style={{ background: '#0f172a' }}>
            <tr style={{ background: '#0f172a' }}>
              <th style={{ ...thStyle, textAlign: 'center', width: '36px' }}>#</th>
              <th style={{ ...thStyle, textAlign: 'left' }}>Item Description</th>
              <th style={{ ...thStyle, textAlign: 'center', width: '48px', whiteSpace: 'nowrap' }}>Qty</th>
              <th style={{ ...thStyle, textAlign: 'right', width: '120px', whiteSpace: 'nowrap' }}>Unit Price</th>
              <th style={{ ...thStyle, textAlign: 'right', width: '56px', whiteSpace: 'nowrap' }}>Disc.</th>
              <th style={{ ...thStyle, textAlign: 'right', width: '126px', whiteSpace: 'nowrap' }}>Total</th>
            </tr>
          </thead>
          <tbody>
            {(inv.items || []).map((item, i, arr) => {
              const cellStyle = i === arr.length - 1 ? { ...tdStyle, borderBottom: 'none' } : tdStyle
              return (
                <tr key={i} style={{ background: i % 2 === 1 ? '#f8fafc' : '#ffffff' }}>
                  <td style={{ ...cellStyle, textAlign: 'center', color: CLR.muted, fontWeight: 600 }}>{i + 1}</td>
                  <td style={{ ...cellStyle, fontWeight: 500, color: CLR.dark }}>{item.description}</td>
                  <td style={{ ...cellStyle, textAlign: 'center', color: CLR.mid, whiteSpace: 'nowrap' }}>{item.quantity}</td>
                  <td style={{ ...cellStyle, textAlign: 'right', color: CLR.mid, whiteSpace: 'nowrap' }}>{formatMoney(item.unitPrice || 0, currency)}</td>
                  <td style={{ ...cellStyle, textAlign: 'right', color: item.discount > 0 ? '#b91c1c' : CLR.muted, whiteSpace: 'nowrap' }}>
                    {item.discount > 0 ? `${item.discount}%` : '—'}
                  </td>
                  <td style={{ ...cellStyle, textAlign: 'right', fontWeight: 700, color: CLR.dark, whiteSpace: 'nowrap' }}>
                    {formatMoney(item.total || 0, currency)}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>

      {/* ── Side-by-side Payment History / Notes + Totals Summary ── */}
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'flex-start', justifyContent: 'space-between', gap: '16px', marginBottom: '16px' }}>
        <div style={{ flex: '1 1 300px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: '12px' }}>
          {Array.isArray(inv.payments) && inv.payments.length > 0 && (
            <div className="doc-pdf-block" style={{ pageBreakInside: 'avoid', border: `1px solid ${CLR.border}`, borderRadius: '8px', overflow: 'hidden', background: '#ffffff' }}>
              <div style={{ padding: '8px 12px', background: '#f1f5f9', borderBottom: `1px solid ${CLR.border}` }}>
                <h4 style={{ margin: 0, fontSize: '8pt', fontWeight: 700, color: CLR.dark, textTransform: 'uppercase', letterSpacing: '0.06em' }}>
                  Payment &amp; Advance History
                </h4>
              </div>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '8.5pt' }}>
                <thead>
                  <tr style={{ background: '#f8fafc', borderBottom: `1px solid ${CLR.border}` }}>
                    <th style={{ padding: '6px 8px', textAlign: 'left', color: CLR.light, fontSize: '7.5pt', textTransform: 'uppercase' }}>Date</th>
                    <th style={{ padding: '6px 8px', textAlign: 'left', color: CLR.light, fontSize: '7.5pt', textTransform: 'uppercase' }}>Type / Method</th>
                    <th style={{ padding: '6px 8px', textAlign: 'right', color: CLR.light, fontSize: '7.5pt', textTransform: 'uppercase' }}>Amount</th>
                  </tr>
                </thead>
                <tbody>
                  {inv.payments.map((p, idx) => (
                    <tr key={p._id || idx} style={{ borderBottom: `1px solid #f1f5f9` }}>
                      <td style={{ padding: '6px 8px', color: CLR.mid, whiteSpace: 'nowrap' }}>
                        {p.date ? new Date(p.date).toLocaleDateString('en-LK', { year: 'numeric', month: 'short', day: 'numeric' }) : '—'}
                      </td>
                      <td style={{ padding: '6px 8px', color: CLR.mid }}>
                        {p.isAdvance ? 'Advance' : 'Payment'} · <span style={{ textTransform: 'capitalize' }}>{(p.method || 'cash').replace(/_/g, ' ')}</span>
                        {p.reference && <div style={{ fontSize: '7.5pt', color: CLR.light }}>Ref: {p.reference}</div>}
                      </td>
                      <td style={{ padding: '6px 8px', textAlign: 'right', fontWeight: 700, color: '#15803d', whiteSpace: 'nowrap' }}>
                        {formatMoney(p.amount || 0, currency)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {inv.notes && (
            <div className="doc-pdf-block" style={{ padding: '10px 14px', background: CLR.bg, borderRadius: '8px', border: `1px solid ${CLR.border}`, pageBreakInside: 'avoid' }}>
              <h4 style={{ margin: '0 0 4px', fontSize: '8pt', fontWeight: 700, color: CLR.light, textTransform: 'uppercase', letterSpacing: '0.06em' }}>Notes / Instructions</h4>
              <p style={{ margin: 0, fontSize: '8.5pt', lineHeight: 1.5, color: CLR.mid, whiteSpace: 'pre-wrap' }}>{inv.notes}</p>
            </div>
          )}
        </div>

        <DocumentTotalsSection
          doc={inv}
          currency={currency}
          showTransport
          showPaidBalance
          width="275px"
        />
      </div>

      {/* ── Official Authorized Signature Block (Conditional) ── */}
      {shouldIncludeSignature && (signatoryName || signatureUrl || sealUrl) && (
        <div
          style={{ marginTop: '24px', pageBreakInside: 'avoid' }}
          dangerouslySetInnerHTML={{
            __html: authorizedSignatureBlockHtml({
              signatoryName,
              signatoryTitle,
              signatureUrl,
              sealUrl,
              forPrint,
            }),
          }}
        />
      )}

      {/* ── Terms & Conditions ── */}
      {termsLines.length > 0 && (
        <div style={{ marginTop: '24px', pageBreakInside: 'avoid' }}>
          <div style={{ border: `1px solid ${CLR.border}`, borderRadius: '8px', overflow: 'hidden' }}>
            <div style={{ padding: '8px 16px', background: CLR.navy }}>
              <h4 style={{ margin: 0, fontSize: '8.5pt', fontWeight: 700, color: '#fff', textTransform: 'uppercase', letterSpacing: '0.08em' }}>
                Terms &amp; Conditions
              </h4>
            </div>
            <div style={{ padding: '12px 16px', background: '#fafbfc' }}>
              <ol style={{ margin: 0, paddingLeft: '18px', fontSize: '8.5pt', lineHeight: 1.65, color: CLR.mid }}>
                {termsLines.map((line, i) => (
                  <li key={i} style={{ paddingLeft: '4px', marginBottom: i < termsLines.length - 1 ? '4px' : 0 }}>{line}</li>
                ))}
              </ol>
            </div>
          </div>
        </div>
      )}

      {/* ── Document Footer ── */}
      <div style={{ margin: '22px 0 0', textAlign: 'center', borderTop: `1px solid ${CLR.border}`, paddingTop: '12px' }}>
        <p style={{ margin: 0, color: CLR.light, fontSize: '8.5pt', fontStyle: 'italic', maxWidth: '540px', marginLeft: 'auto', marginRight: 'auto' }}>
          Thank you for choosing {siteSettings.siteName || 'Zora Solutions'}. Next Level Tech.
        </p>
        <p style={{ margin: '4px 0 0', color: CLR.muted, fontSize: '7.5pt' }}>
          This is a computer-generated tax invoice. For queries, contact +94 77 749 8608 or zorasolutions.official@gmail.com.
        </p>
      </div>
    </div>
  )
}
