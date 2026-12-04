/**
 * Reads a CSV file (as saved from Excel or Google Sheets) into rows of cells. Handles quoted cells
 * with commas, quotes and line breaks inside, Windows line endings, a leading BOM, and files that
 * use semicolons or tabs instead of commas (Excel does that in some regions).
 */
export function parseCsv(text: string): string[][] {
  const source = text.replace(/^﻿/, '')
  const firstLine = source.split(/\r?\n/, 1)[0] ?? ''
  const counts = { ',': 0, ';': 0, '\t': 0 } as Record<string, number>
  let quoted = false
  for (const ch of firstLine) {
    if (ch === '"') quoted = !quoted
    else if (!quoted && ch in counts) counts[ch]++
  }
  const best = Object.entries(counts).sort((a, b) => b[1] - a[1])[0]
  const delimiter = best && best[1] > 0 ? best[0] : ','

  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let inQuotes = false
  for (let i = 0; i < source.length; i++) {
    const ch = source[i]
    if (inQuotes) {
      if (ch === '"') {
        if (source[i + 1] === '"') {
          cell += '"'
          i++
        } else inQuotes = false
      } else cell += ch
      continue
    }
    if (ch === '"' && cell === '') inQuotes = true
    else if (ch === delimiter) {
      row.push(cell)
      cell = ''
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && source[i + 1] === '\n') i++
      row.push(cell)
      rows.push(row)
      row = []
      cell = ''
    } else cell += ch
  }
  if (cell !== '' || row.length > 0) {
    row.push(cell)
    rows.push(row)
  }
  // Blank lines (all cells empty) are dropped
  return rows.map((r) => r.map((c) => c.trim())).filter((r) => r.some((c) => c !== ''))
}

/**
 * A date as a spreadsheet writes it, as "yyyy-MM-dd": 2026-03-14, 14/03/1980 (day first, as in
 * Nigeria), 14-03-1980, 14 Mar 1980, or an Excel day number. Null when it can't be read.
 */
export function spreadsheetDate(value: string): string | null {
  const text = value.trim()
  if (!text) return null
  const pad = (n: number) => String(n).padStart(2, '0')
  const valid = (y: number, m: number, d: number) => {
    const date = new Date(Date.UTC(y, m - 1, d))
    return y > 1900 && y <= new Date().getFullYear() && date.getUTCMonth() === m - 1 && date.getUTCDate() === d ? `${y}-${pad(m)}-${pad(d)}` : null
  }
  let m = text.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/)
  if (m) return valid(+m[1], +m[2], +m[3])
  m = text.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2}|\d{4})$/)
  if (m) {
    let year = +m[3]
    if (m[3].length === 2) year += year > new Date().getFullYear() % 100 ? 1900 : 2000
    // Day first, unless that can't be a date and month first can (03/14/1980)
    return valid(year, +m[2], +m[1]) ?? valid(year, +m[1], +m[2])
  }
  const months = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
  m = text.match(/^(\d{1,2})\s+([A-Za-z]{3,})\.?\s+(\d{4})$/)
  if (m) {
    const month = months.indexOf(m[2].slice(0, 3).toLowerCase()) + 1
    return month ? valid(+m[3], month, +m[1]) : null
  }
  // Excel stores dates as days since 1899-12-30
  if (/^\d{4,5}$/.test(text)) {
    const date = new Date(Date.UTC(1899, 11, 30) + Number(text) * 86400000)
    return valid(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate())
  }
  return null
}
