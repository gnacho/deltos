/** Tamaño de archivo legible (formato según idioma). */
export function fmtSize(bytes: number, lang: string): string {
  const locale = `${lang}-u-nu-latn`;
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) {
    const kb = bytes / 1024;
    return `${new Intl.NumberFormat(locale, { maximumFractionDigits: 0 }).format(kb)} KB`;
  }
  const mb = bytes / (1024 * 1024);
  return `${new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(mb)} MB`;
}

/** Importe en céntimos → moneda local (EUR). */
export function fmtMoney(cents: number, locale = 'es'): string {
  return new Intl.NumberFormat(`${locale}-u-nu-latn`, { style: 'currency', currency: 'EUR' }).format(cents / 100);
}
