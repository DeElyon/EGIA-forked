export const EL_LEARNERS_FEATURES = [
  'Online exam prep for WAEC, NECO & JAMB',
  'Dual-stream CBT proctoring',
  'Live parent updates and notifications',
  'Learn AI school assistant',
  'Digital library, notes & video tutorials',
  'Automated report cards and grade calculation',
  'Online payments and financial ledger',
] as const

type FlyerOptions = {
  schoolName: string
  schoolLogoUrl?: string | null
  qrSvg: SVGSVGElement
  title: string
  subtitle: string
  codeLabel: string
  code: string
  detail: string
  filename: string
}

export async function downloadSchoolFlyer(options: FlyerOptions) {
  const canvas = document.createElement('canvas')
  canvas.width = 1200
  canvas.height = 1500
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Your browser could not create the flyer image.')

  const qrMarkup = new XMLSerializer().serializeToString(options.qrSvg)
  const qrUrl = URL.createObjectURL(new Blob([qrMarkup], { type: 'image/svg+xml;charset=utf-8' }))
  let appLogo: HTMLImageElement | null
  let schoolLogo: HTMLImageElement | null
  let qrImage: HTMLImageElement
  try {
    [appLogo, schoolLogo, qrImage] = await Promise.all([
      loadImage('/app-logo.png').catch(() => null),
      options.schoolLogoUrl ? loadImage(options.schoolLogoUrl).catch(() => null) : Promise.resolve(null),
      loadImage(qrUrl),
    ])
  } finally {
    URL.revokeObjectURL(qrUrl)
  }

  context.fillStyle = '#ffffff'
  context.fillRect(0, 0, canvas.width, canvas.height)

  context.fillStyle = '#087a4b'
  context.fillRect(0, 0, canvas.width, 405)
  context.fillStyle = '#f28c28'
  context.fillRect(0, 0, canvas.width, 18)
  context.fillRect(0, 388, canvas.width, 17)

  drawWhiteCard(context, 70, 58, 365, 160)
  if (appLogo) {
    drawContainedImage(context, appLogo, 87, 70, 331, 136)
  } else {
    drawAppLogoFallback(context, 87, 70, 331, 136)
  }

  drawWhiteCard(context, 930, 58, 200, 200)
  if (schoolLogo) {
    drawContainedImage(context, schoolLogo, 950, 78, 160, 160)
  } else {
    drawSchoolInitials(context, options.schoolName, 950, 78, 160)
  }

  context.fillStyle = '#ffffff'
  context.font = 'bold 28px Arial'
  context.fillText(options.schoolName, 70, 275)
  context.font = 'bold 58px Arial'
  wrapText(context, options.title, 70, 332, 790, 62, 2)

  context.fillStyle = '#087a4b'
  context.font = 'bold 36px Arial'
  context.fillText('Everything in one school platform', 70, 470)
  context.fillStyle = '#f28c28'
  context.fillRect(70, 490, 145, 8)

  const featureColumnWidth = 520
  const featureRows = Math.ceil(EL_LEARNERS_FEATURES.length / 2)
  for (let index = 0; index < EL_LEARNERS_FEATURES.length; index += 1) {
    const column = index % 2
    const row = Math.floor(index / 2)
    const x = 70 + column * (featureColumnWidth + 25)
    const y = 548 + row * (featureRows > 4 ? 92 : 110)
    context.fillStyle = '#f28c28'
    context.beginPath()
    context.arc(x + 16, y + 14, 15, 0, Math.PI * 2)
    context.fill()
    context.fillStyle = '#ffffff'
    context.font = 'bold 23px Arial'
    context.fillText('✓', x + 8, y + 22)
    context.fillStyle = '#16372b'
    context.font = 'bold 25px Arial'
    wrapText(context, EL_LEARNERS_FEATURES[index], x + 48, y + 10, featureColumnWidth - 50, 31, 2)
  }

  context.fillStyle = '#087a4b'
  context.fillRect(0, 1030, canvas.width, 470)
  context.fillStyle = '#f28c28'
  context.fillRect(0, 1030, canvas.width, 18)

  drawWhiteCard(context, 70, 1090, 400, 350)
  context.fillStyle = '#ffffff'
  context.fillRect(95, 1115, 350, 300)
  if (qrImage) drawContainedImage(context, qrImage, 105, 1125, 330, 280)

  context.fillStyle = '#ffffff'
  context.font = 'bold 32px Arial'
  context.fillText(options.subtitle, 530, 1135)
  context.font = 'bold 48px Arial'
  wrapText(context, options.title, 530, 1195, 600, 56, 2)
  context.fillStyle = '#f8c27b'
  context.font = 'bold 26px Arial'
  context.fillText(options.codeLabel, 530, 1325)
  context.fillStyle = '#ffffff'
  context.font = 'bold 42px Arial'
  context.fillText(options.code, 530, 1375)
  context.font = '24px Arial'
  wrapText(context, options.detail, 530, 1420, 600, 30, 2)

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((value) => value ? resolve(value) : reject(new Error('The flyer could not be saved.')), 'image/png')
  })
  const downloadUrl = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = downloadUrl
  anchor.download = options.filename
  anchor.click()
  URL.revokeObjectURL(downloadUrl)
}

function loadImage(src: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image()
    image.onload = () => resolve(image)
    image.onerror = () => reject(new Error(`Image could not be loaded: ${src}`))
    if (!src.startsWith('/')) image.crossOrigin = 'anonymous'
    image.src = src
  })
}

function drawWhiteCard(context: CanvasRenderingContext2D, x: number, y: number, width: number, height: number) {
  context.fillStyle = '#ffffff'
  context.beginPath()
  context.roundRect(x, y, width, height, 24)
  context.fill()
}

function drawContainedImage(context: CanvasRenderingContext2D, image: HTMLImageElement, x: number, y: number, width: number, height: number) {
  const scale = Math.min(width / image.width, height / image.height)
  const drawnWidth = image.width * scale
  const drawnHeight = image.height * scale
  context.drawImage(image, x + (width - drawnWidth) / 2, y + (height - drawnHeight) / 2, drawnWidth, drawnHeight)
}

function drawAppLogoFallback(context: CanvasRenderingContext2D, x: number, y: number, width: number, height: number) {
  context.fillStyle = '#f28c28'
  context.beginPath()
  context.arc(x + 52, y + height / 2, 38, 0, Math.PI * 2)
  context.fill()
  context.fillStyle = '#087a4b'
  context.font = 'bold 31px Arial'
  context.fillText('EL LEARNERS', x + 105, y + 65)
  context.font = 'bold 22px Arial'
  context.fillText('APP', x + 105, y + 98)
}

function drawSchoolInitials(context: CanvasRenderingContext2D, schoolName: string, x: number, y: number, size: number) {
  context.fillStyle = '#f28c28'
  context.beginPath()
  context.arc(x + size / 2, y + size / 2, size / 2, 0, Math.PI * 2)
  context.fill()
  context.fillStyle = '#ffffff'
  context.font = 'bold 54px Arial'
  context.textAlign = 'center'
  context.fillText(schoolName.split(/\s+/).map((word) => word[0]).join('').slice(0, 3).toUpperCase(), x + size / 2, y + size / 2 + 18)
  context.textAlign = 'start'
}

function wrapText(context: CanvasRenderingContext2D, text: string, x: number, y: number, maxWidth: number, lineHeight: number, maxLines: number) {
  const words = text.split(/\s+/)
  let line = ''
  let lineNumber = 0
  for (const word of words) {
    const testLine = line ? `${line} ${word}` : word
    if (context.measureText(testLine).width > maxWidth && line) {
      context.fillText(line, x, y + lineNumber * lineHeight)
      lineNumber += 1
      line = word
      if (lineNumber >= maxLines) return
    } else {
      line = testLine
    }
  }
  if (lineNumber < maxLines) context.fillText(line, x, y + lineNumber * lineHeight)
}
