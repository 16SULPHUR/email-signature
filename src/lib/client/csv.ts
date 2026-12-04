export function parseTable(text: string) {
  const first = text.split(/\r?\n/, 1)[0] || ''
  const delim = [',', '\t', ';'].reduce((a, b) =>
    first.split(b).length > first.split(a).length ? b : a,
  )
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let quoted = false
  const push = () => {
    row.push(cell.trim())
    cell = ''
  }
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        cell += '"'
        i++
      } else if (c === '"') quoted = false
      else cell += c
    } else if (c === '"' && !cell) quoted = true
    else if (c === delim) push()
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++
      push()
      if (row.some(Boolean)) rows.push(row)
      row = []
    } else cell += c
  }
  push()
  if (row.some(Boolean)) rows.push(row)
  const [head = [], ...body] = rows
  const columns = head.map((h) => h.trim().toLowerCase().replace(/\s+/g, ' '))
  return {
    columns,
    records: body.map((r) => Object.fromEntries(columns.map((c, i) => [c, r[i] || '']))),
  }
}
