import { formatMoney } from '../../lib/currencies'

const CLR = { mid: '#475569', dark: '#0f172a', accent: '#0ea5e9', discount: '#b91c1c', border: '#e2e8f0', bg: '#f8fafc' }

export function discountTypeLabel(doc = {}) {
  const type = doc.globalDiscountType || 'fixed'
  const val = Number(doc.globalDiscountValue || 0)
  if (type === 'percentage' && val > 0) return `Percentage (${val}%)`
  if (type === 'percentage') return 'Percentage'
  return 'Fixed amount'
}

export function globalDiscountAmount(doc = {}, grossSubtotal = 0) {
  const type = doc.globalDiscountType || 'fixed'
  const val = Number(doc.globalDiscountValue || 0)
  if (type === 'percentage') return (Number(grossSubtotal || 0) * val) / 100
  return val
}

function lineDiscountAmount(doc = {}, grossSubtotal = 0, discountTotal = 0) {
  const globalAmt = globalDiscountAmount(doc, grossSubtotal)
  return Math.max(0, discountTotal - globalAmt)
}

/** Shared subtotal / discount / tax / total block for quotations & invoices */
export default function DocumentTotalsSection({
  doc = {},
  currency = 'LKR',
  showTransport = false,
  showAdvance = false,
  showPaidBalance = false,
  width = '280px',
}) {
  const grossSubtotal = Number(doc.subtotal || 0)
  const discountTotal = Number(doc.discountTotal || 0)
  const globalAmt = globalDiscountAmount(doc, grossSubtotal)
  const lineDiscAmt = Math.max(0, discountTotal - globalAmt)
  const transport = Number(doc.transportCharge || 0)
  const tax = Number(doc.tax || 0)
  const total = Number(doc.total || 0)
  const computedPaid = Array.isArray(doc.payments) && doc.payments.length > 0
    ? doc.payments.reduce((s, p) => s + Number(p.amount || 0), 0)
    : Number(doc.totalPaid || 0)
  const computedBalance = Math.max(0, total - computedPaid)

  const row = (label, value, { color = CLR.mid, prefix = '', bold = false } = {}) => (
    <div
      key={label}
      style={{
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        gap: '12px',
        padding: '6px 0',
        color,
        fontWeight: bold ? 700 : 500,
        fontSize: bold ? '10pt' : '9pt',
        lineHeight: 1.25,
        borderBottom: bold ? 'none' : `1px solid ${CLR.border}`,
      }}
    >
      <span>{label}</span>
      <span style={{ fontWeight: 600, whiteSpace: 'nowrap' }}>{prefix}{value}</span>
    </div>
  )

  return (
    <div
      className="doc-pdf-block"
      style={{
        width,
        marginLeft: 'auto',
        pageBreakInside: 'avoid',
        border: `1px solid ${CLR.border}`,
        borderRadius: '8px',
        overflow: 'hidden',
        background: CLR.bg,
        flexShrink: 0,
      }}
    >
      <div
        style={{
          padding: '8px 14px',
          background: CLR.dark,
          color: '#fff',
          fontSize: '8pt',
          lineHeight: 1.25,
          fontWeight: 700,
          textTransform: 'uppercase',
          letterSpacing: '0.08em',
        }}
      >
        Totals Summary
      </div>
      <div style={{ padding: '8px 14px 10px' }}>
        {row('Subtotal', formatMoney(grossSubtotal, currency))}

        {discountTotal > 0 && (
          lineDiscAmt > 0 && globalAmt > 0 ? (
            <>
              {row('Line Discounts', formatMoney(lineDiscAmt, currency), { color: CLR.discount, prefix: '-' })}
              {row(`Discount${doc.globalDiscountType === 'percentage' && Number(doc.globalDiscountValue) > 0 ? ` (${doc.globalDiscountValue}%)` : ''}`, formatMoney(globalAmt, currency), { color: CLR.discount, prefix: '-' })}
            </>
          ) : (
            row(`Discount${doc.globalDiscountType === 'percentage' && Number(doc.globalDiscountValue) > 0 ? ` (${doc.globalDiscountValue}%)` : ''}`, formatMoney(discountTotal, currency), { color: CLR.discount, prefix: '-' })
          )
        )}

        {showTransport && transport > 0 && row('Transport Charges', formatMoney(transport, currency))}

        {tax > 0 && row(`Tax${Number(doc.taxRate) > 0 ? ` (${doc.taxRate}%)` : ''}`, formatMoney(tax, currency))}

        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '12px',
            padding: '8px 0 4px',
            marginTop: '4px',
            borderTop: `2px solid ${CLR.accent}`,
            fontSize: '10.5pt',
            lineHeight: 1.25,
            fontWeight: 800,
            color: CLR.dark,
          }}
        >
          <span>Grand Total</span>
          <span style={{ whiteSpace: 'nowrap' }}>{formatMoney(total, currency)}</span>
        </div>

        {showAdvance && Number(doc.advanceAmount) > 0 && row('Advance', formatMoney(doc.advanceAmount, currency))}

        {showPaidBalance && (
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: '12px',
              padding: '6px 0 2px',
              color: '#15803d',
              fontSize: '9pt',
              lineHeight: 1.25,
              fontWeight: 600,
            }}
          >
            <span>Total Paid</span>
            <span style={{ whiteSpace: 'nowrap' }}>{formatMoney(computedPaid, currency)}</span>
          </div>
        )}
      </div>

      {showPaidBalance && (
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '12px',
            padding: '9px 14px',
            background: computedBalance > 0 ? '#fef2f2' : '#f0fdf4',
            borderTop: `1px solid ${computedBalance > 0 ? '#fecaca' : '#bbf7d0'}`,
            fontSize: '10pt',
            lineHeight: 1.25,
            fontWeight: 800,
            color: computedBalance > 0 ? '#b91c1c' : '#15803d',
          }}
        >
          <span>Balance Due</span>
          <span style={{ whiteSpace: 'nowrap' }}>{computedBalance > 0 ? formatMoney(computedBalance, currency) : `${formatMoney(0, currency)} (PAID)`}</span>
        </div>
      )}
    </div>
  )
}
