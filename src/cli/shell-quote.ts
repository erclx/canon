/** Quotes a value as one shell word, for a command a person or a script runs as printed. */
export function shellQuote(value: string): string {
  return `'${value.replaceAll("'", `'\\''`)}'`
}
