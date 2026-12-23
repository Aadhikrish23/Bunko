/** The ISBN-13 in a scanned barcode, or null: books are EAN-13 codes starting 978 or 979. */
export function isbnFrom(scanned: string): string | null {
  const digits = scanned.replace(/[\s-]/g, '');
  if (!/^97[89]\d{10}$/.test(digits)) return null;
  const sum = [...digits].reduce((total, d, i) => total + Number(d) * (i % 2 ? 3 : 1), 0);
  return sum % 10 === 0 ? digits : null;
}
