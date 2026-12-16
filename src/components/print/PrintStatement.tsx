/**
 * PrintStatement — renders a clean A4 ledger statement.
 * Drop this inside any ledger detail page, hidden on screen,
 * visible only when printing.
 *
 * Usage:
 *   <PrintStatement
 *     title="সাপ্লায়ার স্টেটমেন্ট"
 *     partyName="Anowar Metal"
 *     partyPhone="01756347748"
 *     partyAddress="ঢাকা"
 *     summaryItems={[
 *       { label: 'মোট ক্রয়', value: '৳1,30,313' },
 *       ...
 *     ]}
 *     columns={['তারিখ','TXN নং','ধরন','পণ্য','পরিমাণ KG','রেট','মোট','ছাড়','নিট','নগদ/ব্যাংক','রেফারেন্স','বিবরণ','ব্যালেন্স','অবস্থা']}
 *     rows={[...]}
 *     footerCells={[...]}
 *   />
 */

export interface PrintColumn {
  label: string
  align?: 'left' | 'right' | 'center'
  width?: string   // e.g. '10%'
}

export interface PrintRow {
  cells: (string | null | undefined)[]
  bold?: boolean
  shade?: boolean   // alternate row shading
  divider?: boolean // month-separator row
}

export interface SummaryItem {
  label: string
  value: string
  highlight?: boolean
}

interface Props {
  title: string
  partyName: string
  partyPhone?: string | null
  partyAddress?: string | null
  printedBy?: string
  summaryItems: SummaryItem[]
  columns: PrintColumn[]
  rows: PrintRow[]
  footerCells?: (string | null | undefined)[]
}

export default function PrintStatement({
  title, partyName, partyPhone, partyAddress, printedBy,
  summaryItems, columns, rows, footerCells,
}: Props) {
  const today = new Date().toLocaleDateString('bn-BD', { day: 'numeric', month: 'long', year: 'numeric' })

  return (
    <div id="print-area" className="hidden print:block">
      {/* ── Page header ── */}
      <div className="print-header">
        <div className="print-header-top">
          <div>
            <div className="print-company">AMA METAL — GI Wire Factory</div>
            <div className="print-subtitle">{title}</div>
          </div>
          <div className="print-meta-right">
            <div>মুদ্রণ তারিখ: {today}</div>
            {printedBy && <div>প্রস্তুতকারী: {printedBy}</div>}
          </div>
        </div>
        <div className="print-party-block">
          <span className="print-party-name">{partyName}</span>
          {partyPhone   && <span className="print-party-detail">📞 {partyPhone}</span>}
          {partyAddress && <span className="print-party-detail">📍 {partyAddress}</span>}
        </div>
      </div>

      {/* ── Summary box ── */}
      <div className="print-summary">
        {summaryItems.map((s, i) => (
          <div key={i} className={`print-summary-row${s.highlight ? ' print-summary-highlight' : ''}`}>
            <span className="print-summary-label">{s.label}</span>
            <span className="print-summary-value">{s.value}</span>
          </div>
        ))}
      </div>

      {/* ── Ledger table ── */}
      <table className="print-table">
        <thead>
          <tr>
            {columns.map((col, i) => (
              <th
                key={i}
                className="print-th"
                style={{ width: col.width, textAlign: col.align ?? 'left' }}
              >
                {col.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, ri) => {
            if (row.divider) {
              return (
                <tr key={ri} className="print-month-row">
                  <td colSpan={columns.length} className="print-month-cell">
                    {row.cells[0]}
                  </td>
                </tr>
              )
            }
            return (
              <tr key={ri} className={row.shade ? 'print-row-shade' : ''}>
                {row.cells.map((cell, ci) => (
                  <td
                    key={ci}
                    className={`print-td${row.bold ? ' print-td-bold' : ''}`}
                    style={{ textAlign: columns[ci]?.align ?? 'left' }}
                  >
                    {cell ?? '—'}
                  </td>
                ))}
              </tr>
            )
          })}
        </tbody>
        {footerCells && (
          <tfoot>
            <tr className="print-footer-row">
              {footerCells.map((cell, i) => (
                <td
                  key={i}
                  className="print-td-footer"
                  style={{ textAlign: columns[i]?.align ?? 'left' }}
                >
                  {cell ?? ''}
                </td>
              ))}
            </tr>
          </tfoot>
        )}
      </table>

      {/* ── Signature block ── */}
      <div className="print-sig-block">
        <div className="print-sig-line">
          <div className="print-sig-box">প্রস্তুতকারীর স্বাক্ষর</div>
          <div className="print-sig-box">অনুমোদনকারীর স্বাক্ষর</div>
          <div className="print-sig-box">প্রাপকের স্বাক্ষর</div>
        </div>
      </div>

      <div className="print-footer-note">
        এই স্টেটমেন্ট AMA METAL GI Wire Factory সিস্টেম থেকে স্বয়ংক্রিয়ভাবে তৈরি করা হয়েছে।
      </div>
    </div>
  )
}
