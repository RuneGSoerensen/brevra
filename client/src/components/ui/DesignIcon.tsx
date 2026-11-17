const assets = {
  logo: ['BrevraV4IconBrandB', 33, 24],
  inbox: ['BrevraV4IconNavInbox', 19, 24],
  clock: ['BrevraV4IconNavClock', 19, 24],
  sparkles: ['BrevraV4IconNavSparkles', 19, 24],
  check: ['BrevraV4IconNavCheck', 19, 24],
  settings: ['BrevraV4IconNavSettings', 19, 24],
  email: ['BrevraV4BrandEmail', 20, 24],
  linkedin: ['linkedin', 20, 20],
  instagram: ['instagram', 20, 20],
  messenger: ['BrevraV4BrandMessenger', 20, 24],
  whatsapp: ['BrevraV4BrandWhatsapp', 20, 24],
  sms: ['BrevraV4BrandSms', 20, 24],
} as const

export type IconName = keyof typeof assets

export function DesignIcon({ name }: { name: IconName }) {
  const [file, size, nativeSize] = assets[name]
  return (
    <span aria-hidden="true" className="inline-flex shrink-0 items-center justify-center" style={{ width: size, height: size }}>
      <img src={`/assets/figma/${file}.svg`} alt="" className="block max-w-none shrink-0" style={{ transform: `scale(${size / nativeSize})` }} />
    </span>
  )
}
