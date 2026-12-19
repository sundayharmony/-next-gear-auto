import { CONTACT_INFO } from "@/lib/constants";
import { cleanInput, escapeHtml } from "@/lib/utils/validation";

export interface ContactSubmission {
  name: string;
  email: string;
  phone?: string;
  message: string;
}

/** Validate the raw JSON body of the contact form. Returns an error message or the clean submission. */
export function parseContactSubmission(body: unknown): { ok: true; value: ContactSubmission } | { ok: false; error: string } {
  const b = (body ?? {}) as Record<string, unknown>;
  const { name, email, phone, message } = b;
  if (typeof name !== "string" || typeof email !== "string" || typeof message !== "string" || !name.trim() || !email.trim() || !message.trim()) {
    return { ok: false, error: "Name, email, and message are required." };
  }
  if (phone !== undefined && phone !== null && typeof phone !== "string") {
    return { ok: false, error: "Invalid phone number." };
  }
  if (name.length > 100 || email.length > 200 || message.length > 5000 || (typeof phone === "string" && phone.length > 40)) {
    return { ok: false, error: "Input exceeds maximum length." };
  }
  return { ok: true, value: { name, email, phone: typeof phone === "string" ? phone : undefined, message } };
}

/** Staff notification body. The message keeps its line breaks (escaped, shown with pre-wrap). */
export function contactNotificationHtml(s: ContactSubmission): string {
  const safeName = cleanInput(s.name);
  const safeEmail = cleanInput(s.email);
  const safePhone = cleanInput(s.phone?.trim() || "Not provided");
  const safeMessage = escapeHtml(s.message.trim().replace(/\r\n?/g, "\n"));
  return `
        <div style="font-family: sans-serif; max-width: 600px; margin: 0 auto;">
          <div style="background: #7C3AED; padding: 24px; border-radius: 12px 12px 0 0;">
            <h2 style="color: #fff; margin: 0;">New Contact Form Submission</h2>
          </div>
          <div style="padding: 24px; background: #fff; border: 1px solid #e5e7eb; border-top: none; border-radius: 0 0 12px 12px;">
            <table style="width: 100%; border-collapse: collapse;">
              <tr><td style="padding: 8px 0; color: #6b7280; font-size: 14px;">Name</td><td style="padding: 8px 0; font-weight: 600;">${safeName}</td></tr>
              <tr><td style="padding: 8px 0; color: #6b7280; font-size: 14px;">Email</td><td style="padding: 8px 0;"><a href="mailto:${safeEmail}">${safeEmail}</a></td></tr>
              <tr><td style="padding: 8px 0; color: #6b7280; font-size: 14px;">Phone</td><td style="padding: 8px 0;">${safePhone}</td></tr>
            </table>
            <div style="margin-top: 16px; padding: 16px; background: #f3f0ff; border-radius: 8px;">
              <p style="margin: 0 0 4px; color: #6b7280; font-size: 12px; text-transform: uppercase;">Message</p>
              <p style="margin: 0; color: #1f2937; white-space: pre-wrap;">${safeMessage}</p>
            </div>
            <p style="margin-top: 16px; color: #6b7280; font-size: 12px;">
              You can reply directly to this email to respond to ${safeName}.
            </p>
          </div>
        </div>
      `;
}

/** Auto-reply to the visitor. Contact details and hours come from CONTACT_INFO so they never drift. */
export function contactAutoReplyHtml(s: ContactSubmission): string {
  const safeName = cleanInput(s.name);
  const { phone, address, city, state, zip, hours } = CONTACT_INFO;
  return `
        <div style="font-family: sans-serif; max-width: 600px; margin: 0 auto;">
          <div style="background: #7C3AED; padding: 24px; border-radius: 12px 12px 0 0; text-align: center;">
            <h2 style="color: #fff; margin: 0;">Thank You, ${safeName}!</h2>
            <p style="color: #EDE9FE; margin: 8px 0 0; font-size: 14px;">We've received your message</p>
          </div>
          <div style="padding: 24px; background: #fff; border: 1px solid #e5e7eb; border-top: none; border-radius: 0 0 12px 12px;">
            <p style="color: #374151;">We'll get back to you within 24 hours. If you need immediate assistance, please call us at <strong>${escapeHtml(phone)}</strong>.</p>
            <p style="color: #6b7280; font-size: 14px;">Business hours: Mon-Fri ${escapeHtml(hours.weekday)}, Sat ${escapeHtml(hours.saturday)}, Sun ${escapeHtml(hours.sunday)}</p>
            <hr style="border: none; border-top: 1px solid #e5e7eb; margin: 16px 0;">
            <p style="color: #6b7280; font-size: 12px; text-align: center;">NextGearAuto | ${escapeHtml(`${address}, ${city}, ${state} ${zip}`)}</p>
          </div>
        </div>
      `;
}
