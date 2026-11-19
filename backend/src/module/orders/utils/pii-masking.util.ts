/**
 * Utilidades para enmascaramiento de datos personales sensibles (PII)
 * en auditorías, trazabilidad y logs técnicos.
 */

export function maskEmail(email: string | null | undefined): string {
  if (!email || typeof email !== 'string') return '';
  const trimmed = email.trim();
  const atIndex = trimmed.indexOf('@');
  if (atIndex <= 0) return '***';

  const local = trimmed.substring(0, atIndex);
  const domain = trimmed.substring(atIndex + 1);

  if (local.length <= 2) {
    return `${local[0]}***@${domain}`;
  }
  return `${local[0]}***${local[local.length - 1]}@${domain}`;
}

export function maskPhone(phone: string | null | undefined): string {
  if (!phone || typeof phone !== 'string') return '';
  const digits = phone.replace(/\D/g, '');
  if (digits.length <= 4) return '****';
  const lastFour = digits.slice(-4);
  return `****-${lastFour}`;
}

export function maskDocument(doc: string | null | undefined): string {
  if (!doc || typeof doc !== 'string') return '';
  const trimmed = doc.trim();
  if (trimmed.length <= 4) return '****';
  const lastChar = trimmed.slice(-1);
  const prefix = trimmed.slice(0, 2);
  return `${prefix}*****-${lastChar}`;
}

export function maskSensitiveText(text: string | null | undefined): string {
  if (!text || typeof text !== 'string') return '';

  // 1. Enmascarar correos electronicos
  let masked = text.replace(
    /([a-zA-Z0-9._%+-]+)@([a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/g,
    (_match, local, domain) => {
      if (local.length <= 2) {
        return `${local[0]}***@${domain}`;
      }
      return `${local[0]}***${local[local.length - 1]}@${domain}`;
    },
  );

  // 2. Enmascarar numeros de tarjetas de credito / debito (16 digitos)
  masked = masked.replace(
    /\b(?:\d{4}[ -]?){3}(\d{4})\b/g,
    '****-****-****-$1',
  );

  // 3. Enmascarar DUI de El Salvador (8 digitos - 1 digito)
  masked = masked.replace(
    /\b(\d{2})\d{6}-(\d{1})\b/g,
    '$1******-$2',
  );

  // 4. Enmascarar telefonos (+503 1234-5678 o 1234-5678 o 12345678)
  masked = masked.replace(
    /(?:\+?503\s*[-.]?)?\b([267]\d{3})[-.]?(\d{4})\b/g,
    '****-$2',
  );

  return masked;
}

