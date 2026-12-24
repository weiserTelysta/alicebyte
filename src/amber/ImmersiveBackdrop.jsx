'use client'

import { usePathname } from 'next/navigation'
import { normalizePathname, routeFromPathname } from '../site/routes'
import { ParticleBackdrop } from './ParticleBackdrop'

export function ImmersiveBackdrop() {
  const pathname = normalizePathname(usePathname())
  const match = routeFromPathname(pathname)
  const key = match?.route.key
  if (key !== 'cyberAmber' && key !== 'cyberAmberGallery' && key !== 'cyberAmberZones') return null
  return <ParticleBackdrop className="immersive-backdrop" />
}
