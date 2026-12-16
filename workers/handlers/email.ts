import { JobHandler } from '../registry'

export const emailHandler: JobHandler = async (payload) => {
  const { to, subject, html, text, otp } = payload
  if (!to) {
    throw new Error('Malformed email payload: missing to recipient')
  }

  try {
    const { emailShell, getTransporter, sendOtpEmail } = await import('@/lib/mailer')
    if (otp) {
      return await sendOtpEmail(to, otp)
    }

    const transporter = getTransporter()
    const user = process.env.GMAIL_USER
    const brandedHtml = html
      ? (/<(?:!doctype|html|body)\b/i.test(html) ? html : emailShell(subject || 'EL Learners Notification', html))
      : emailShell('EL Learners Notification', '<p style="font-size:15px;line-height:1.6;color:#334155">You have a new update from EL Learners. Sign in to your account to review the latest information.</p>')
    return await transporter.sendMail({
      from: `"EL Learners" <${user}>`,
      to,
      subject: subject || 'EL Learners Notification',
      text: text || 'You have a new update from EL Learners.',
      html: brandedHtml,
    })
  } catch (err: any) {
    console.warn(`[Worker:Email] Email dispatch deferred/failed for ${to}:`, err.message)
    throw err
  }
}
