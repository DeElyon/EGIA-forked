import type { MetadataRoute } from 'next'

function getCanonicalOrigin() {
  const configuredUrl = process.env.NEXT_PUBLIC_SITE_URL || process.env.NEXT_SITE_URL
  if (!configuredUrl) return 'https://el-goodnews-academy.com'

  try {
    const url = new URL(configuredUrl)
    if (url.protocol !== 'https:' && url.protocol !== 'http:') {
      throw new Error('Unsupported site URL protocol.')
    }
    return url.origin
  } catch {
    return 'https://el-goodnews-academy.com'
  }
}

export default function sitemap(): MetadataRoute.Sitemap {
  const origin = getCanonicalOrigin()
  const publicPages: Array<{
    path: string
    changeFrequency: NonNullable<MetadataRoute.Sitemap[number]['changeFrequency']>
    priority: number
  }> = [
    { path: '/', changeFrequency: 'weekly', priority: 1 },
    { path: '/admissions', changeFrequency: 'monthly', priority: 0.9 },
    { path: '/school-registration', changeFrequency: 'monthly', priority: 0.9 },
    { path: '/pricing', changeFrequency: 'monthly', priority: 0.8 },
    { path: '/utility', changeFrequency: 'monthly', priority: 0.7 },
    { path: '/privacy', changeFrequency: 'yearly', priority: 0.5 },
    { path: '/terms', changeFrequency: 'yearly', priority: 0.5 },
    { path: '/refund-policy', changeFrequency: 'yearly', priority: 0.5 },
    { path: '/cookies', changeFrequency: 'yearly', priority: 0.4 },
    { path: '/data-deletion', changeFrequency: 'yearly', priority: 0.4 },
  ]

  return publicPages.map(({ path, ...metadata }) => ({
    url: new URL(path, `${origin}/`).toString(),
    ...metadata,
  }))
}
