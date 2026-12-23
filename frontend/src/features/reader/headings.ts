/** A PDF with no bookmarks is split by page and each part is named "Page N", which is not a heading to print in the text. */
export function showsHeading(label: string): boolean {
  return !/^Page \d+$/.test(label);
}
