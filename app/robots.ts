import { MetadataRoute } from 'next'

export default function robots(): MetadataRoute.Robots {
  let baseUrl = 'https://el-goodnews-academy.com'
  const configuredUrl = process.env.NEXT_PUBLIC_SITE_URL || process.env.NEXT_SITE_URL
  if (configuredUrl) {
    try {
      const url = new URL(configuredUrl)
      if (url.protocol === 'https:' || url.protocol === 'http:') baseUrl = url.origin
    } catch {
      // Keep the production canonical origin when an optional local URL is malformed.
    }
  }
  return {
    rules: {
      userAgent: '*',
      allow: ['/llms.txt', '/llms-full.txt'],
      disallow: ['/admin/', '/api/', '/auth/', '/dashboard', '/invite/', '/payment/'],
    },
    sitemap: `${baseUrl}/sitemap.xml`,
  }
}
