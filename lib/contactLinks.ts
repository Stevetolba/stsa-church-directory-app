// Call, text, email and map links for contact details, used wherever they're shown.

// Digits and a leading "+" only; anything from an extension marker on is dropped.
export function dialNumber(phone: string): string {
  const main = phone.split(/(?:ext\.?|x|#|,|;)/i)[0].trim();
  const digits = main.replace(/\D/g, "");
  return main.startsWith("+") && digits ? `+${digits}` : digits;
}

export function telHref(phone: string): string | undefined {
  const number = dialNumber(phone);
  return number ? `tel:${number}` : undefined;
}

export function smsHref(phone: string): string | undefined {
  const number = dialNumber(phone);
  return number ? `sms:${number}` : undefined;
}

// Encoded so an odd address can't add a subject, body or extra recipients.
export function mailHref(email: string): string {
  return `mailto:${encodeURIComponent(email.trim()).replace(/%40/g, "@")}`;
}

export function mapsHref(address: string): string {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`;
}
