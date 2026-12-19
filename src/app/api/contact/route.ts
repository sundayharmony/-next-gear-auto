import { NextResponse } from "next/server";
import { getTransporter } from "@/lib/email/mailer";
import { contactLimiter, getClientIp, rateLimitResponse } from "@/lib/security/rate-limit";
import { logger } from "@/lib/utils/logger";
import { contactAutoReplyHtml, contactNotificationHtml, parseContactSubmission } from "@/lib/email/contact-emails";
import { isValidEmailFormat } from "@/lib/utils/validation";

const SMTP_USER = process.env.SMTP_USER || "contact@rentnextgearauto.com";
const ADMIN_EMAIL = process.env.ADMIN_EMAIL || "contact@rentnextgearauto.com";

export async function POST(request: Request) {
  try {
    // Rate limit contact form submissions
    const ip = getClientIp(request);
    const rateCheck = await contactLimiter.check(ip);
    if (!rateCheck.allowed) {
      return rateLimitResponse(rateCheck.resetAt);
    }

    const body = await request.json().catch(() => null);
    const parsed = parseContactSubmission(body);
    if (!parsed.ok) {
      return NextResponse.json({ success: false, message: parsed.error }, { status: 400 });
    }
    const submission = parsed.value;
    const email = submission.email.toLowerCase().trim();

    if (!isValidEmailFormat(email)) {
      return NextResponse.json(
        { success: false, message: "Invalid email address." },
        { status: 400 }
      );
    }

    const transporter = getTransporter();

    // Send to admin
    await transporter.sendMail({
      from: `"NextGearAuto Website" <${SMTP_USER}>`,
      to: ADMIN_EMAIL,
      replyTo: email,
      subject: `Website Inquiry from ${submission.name.replace(/[\r\n]+/g, " ").trim()}`,
      html: contactNotificationHtml(submission),
    });

    // Send auto-reply to customer (fire-and-forget — don't block the response)
    transporter.sendMail({
      from: `"NextGearAuto" <${SMTP_USER}>`,
      to: email,
      subject: "We received your message — NextGearAuto",
      html: contactAutoReplyHtml(submission),
    }).catch((err: unknown) => logger.error("Auto-reply email failed:", err));

    return NextResponse.json({ success: true, message: "Message sent successfully." });
  } catch (error) {
    logger.error("Contact form error:", error);
    return NextResponse.json(
      { success: false, message: "Failed to send message. Please try again." },
      { status: 500 }
    );
  }
}
