// Optional account number on an account (bank account, card, demat ...).

const MAX_LENGTH = 34; // an IBAN is the longest common format

/** Letters and digits only, upper-cased, up to MAX_LENGTH. null when empty. */
export function normalizeAccountNumber(value) {
  if (value == null) return null;
  const cleaned = String(value).replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, MAX_LENGTH);
  return cleaned || null;
}

/** "123456789012" -> "•••• 9012". Short numbers are fully masked. */
export function maskAccountNumber(value) {
  const n = normalizeAccountNumber(value);
  if (!n) return '';
  return n.length > 4 ? `•••• ${n.slice(-4)}` : '••••';
}

/** Groups of four for the edit field: "123456789012" -> "1234 5678 9012". */
export function formatAccountNumberInput(value) {
  const n = normalizeAccountNumber(value);
  return n ? n.replace(/(.{4})/g, '$1 ').trim() : '';
}
