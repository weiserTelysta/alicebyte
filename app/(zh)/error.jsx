'use client'

import { ErrorView } from '@/src/site/NotFoundView'

export default function ErrorPage({ reset }) {
  return <ErrorView locale="zh" reset={reset} />
}
