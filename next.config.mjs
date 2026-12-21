/** @type {import('next').NextConfig} */
const nextConfig = {
  output: 'export',
  // All exported routes are public static documents. Reuse a recently visited segment.
  experimental: { staleTimes: { dynamic: 60 } },
  trailingSlash: false,
  images: { unoptimized: true },
  reactStrictMode: true,
}

export default nextConfig
