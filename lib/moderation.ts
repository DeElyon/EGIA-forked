export type ModerationCategory = 'CONTACT_SHARING' | 'ROMANTIC_CHAT' | 'ABUSIVE_LANGUAGE' | 'MONEY_SOLICITATION' | 'UNSAFE_LINK'
export type ModerationResult = { allowed: true } | { allowed: false; category: ModerationCategory; reason: string }

const rules: Array<{ category: ModerationCategory; reason: string; test: (text: string) => boolean }> = [
  {
    category: 'CONTACT_SHARING',
    reason: 'Sharing or requesting personal phone numbers and WhatsApp contact details is not allowed in school messages.',
    test: (text) => {
      const normalized = text.replace(/[\s().-]/g, '')
      const phone = /(?:\+?234|0)[789][01]\d{8}/.test(normalized)
      const whatsappLink = /(?:https?:\/\/)?(?:www\.)?(?:wa\.me|api\.whatsapp\.com)\//i.test(text)
      const askingForContact = /\b(whats\s?app|phone|mobile|contact)\b.{0,45}\b(number|digits|dm|message|text|send|share|give)\b|\b(send|share|give|drop)\b.{0,35}\b(your|my|his|her)?\s*(whats\s?app|phone|mobile|number)\b/i.test(text)
      return phone || whatsappLink || askingForContact
    },
  },
  {
    category: 'ROMANTIC_CHAT',
    reason: 'Romantic or sexual messages are not allowed in school messaging.',
    test: (text) => /\b(i\s+love\s+you|love\s+you|love\s+u|date\s+me|go\s+out\s+with\s+me|be\s+my\s+(?:boyfriend|girlfriend)|my\s+(?:boyfriend|girlfriend)|babe|baby|sweetheart|sexy|send\s+nudes?)\b/i.test(text),
  },
  {
    category: 'MONEY_SOLICITATION',
    reason: 'Requests to send, collect, or transfer money through school messages are not allowed.',
    test: (text) => {
      const solicitation = /\b(send|transfer|pay|lend|loan|borrow|collect|donate|contribute|fund|cashapp|opay|palm\s?pay|bank\s+transfer)\b/i.test(text)
      const financialTarget = /\b(money|cash|funds?|naira|account|₦|wallet|tuition|bill|fee|airtime|crypto|bitcoin)\b/i.test(text)
      const paymentDetails = /\b(account\s+(?:name|number)|bank\s+details|payment\s+link|crypto\s+wallet)\b/i.test(text)
      const directAsk = /\b(i\s+need|i\s+want|help\s+me\s+with|who\s+can\s+send|can\s+anyone\s+(?:send|lend))\b.{0,50}\b(money|cash|funds?|naira|₦|airtime)\b/i.test(text)
      return (solicitation && financialTarget) || paymentDetails || directAsk
    },
  },
  {
    category: 'UNSAFE_LINK',
    reason: 'This link is unsafe or unverifiable for school messaging and cannot be sent.',
    test: (text) => {
      const urls = text.match(/(?:https?:\/\/|www\.)[^\s<>]+/gi) ?? []
      return urls.some((rawUrl) => {
        try {
          const url = new URL(rawUrl.startsWith('www.') ? `https://${rawUrl}` : rawUrl)
          const destination = `${url.hostname}${url.pathname}${url.search}`.toLowerCase()
          return /\b(porn|xxx|xvideos|xnxx|redtube|onlyfans|hentai|sexcam|adultvideo|nudes?|gofundme|fundly|givebutter|donorbox|paypal\.me|buymeacoffee|ko-fi|cash\.app|venmo)\b/.test(destination) ||
            /(^|\.)(bit\.ly|tinyurl\.com|t\.co|goo\.gl|is\.gd|cutt\.ly|shorturl\.at)$/.test(url.hostname)
        } catch {
          return true
        }
      })
    },
  },
  {
    category: 'ABUSIVE_LANGUAGE',
    reason: 'Abusive or threatening language is not allowed in school messages.',
    test: (text) => /\b(idiot|stupid|bastard|fool|shut\s+up|fuck|bitch|asshole|kill\s+you|i\s+will\s+hurt)\b/i.test(text),
  },
]

export function moderateMessage(content: string): ModerationResult {
  for (const rule of rules) {
    if (rule.test(content)) return { allowed: false, category: rule.category, reason: rule.reason }
  }
  return { allowed: true }
}
