export function mediaKind(path: string) {
  return /\.(png|jpe?g|webp|gif)$/i.test(path)
    ? 'image'
    : /\.pdf$/i.test(path)
      ? 'pdf'
      : /\.docx$/i.test(path)
        ? 'docx'
        : '';
}
export function tableRows(text: string, tsv: boolean, truncated = false) {
  const delimiter = tsv ? '\t' : text.split('\n', 1)[0].includes(',') ? ',' : ';';
  const out: string[][] = [];
  let row: string[] = [],
    cell = '',
    quoted = false;
  function field() {
    if (row.length < 48) row.push(cell);
    cell = '';
  }
  function end() {
    field();
    if (row.some(Boolean)) out.push(row);
    row = [];
  }
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"' && (quoted || !cell)) {
      if (quoted && text[i + 1] === '"') {
        if (cell.length < 2048) cell += '"';
        i++;
      } else quoted = !quoted;
    } else if (!quoted && c === delimiter) field();
    else if (!quoted && (c === '\n' || c === '\r')) {
      if (c === '\r' && text[i + 1] === '\n') i++;
      end();
      if (out.length === 501) break;
    } else if (cell.length < 2048) cell += c;
  }
  if (!truncated && out.length < 501 && (cell || row.length)) end();
  return out;
}
export function downloadBlob(blob: Blob, name: string) {
  const u = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = u;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(u), 20000);
}
