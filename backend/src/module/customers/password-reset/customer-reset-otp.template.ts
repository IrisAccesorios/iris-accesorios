/** Only the OTP and TTL are variable; nothing from the request is injected as HTML. */
export function renderCustomerResetOtpEmail(
  otp: string,
  ttlMinutes = 15,
): { subject: string; html: string; text: string } {
  if (!/^[0-9]{6}$/.test(otp) || ttlMinutes !== 15)
    throw new Error('Invalid OTP template arguments');
  const subject = 'Código para restablecer tu contraseña · Iris Accesorios';
  const text = `Iris Accesorios · Recuperación de contraseña\n\nTu código de confirmación es: ${otp}\n\nEl código vence en ${ttlMinutes} minutos. No compartas este código. Nuestro equipo de soporte nunca te lo pedirá.\n\nSi no solicitaste este código, puedes ignorar el mensaje.`;
  const html = `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body style="margin:0;background:#f4f5f7;font-family:Arial,sans-serif;color:#243243"><table role="presentation" cellspacing="0" cellpadding="0" width="100%" style="padding:28px 12px"><tr><td align="center"><table role="presentation" cellspacing="0" cellpadding="0" width="100%" style="max-width:520px;background:#fff;border-radius:14px"><tr><td style="padding:32px"><p style="color:#0c7775;font-size:15px;font-weight:bold">IRIS ACCESORIOS</p><h1 style="font-size:24px;line-height:1.3">Recupera tu contraseña</h1><p style="font-size:16px">Usa el siguiente código para confirmar tu solicitud:</p><p style="font-family:monospace;letter-spacing:7px;font-size:34px;font-weight:bold;text-align:center;padding:22px;background:#eff9f8;border-radius:10px">${otp}</p><p style="font-size:15px">Vence en <strong>${ttlMinutes} minutos</strong>. No lo compartas: soporte nunca lo solicitará.</p><p style="font-size:14px;color:#667084">Si no solicitaste este código, ignora el mensaje.</p></td></tr></table></td></tr></table></body></html>`;
  return { subject, html, text };
}
