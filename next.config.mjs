/** @type {import('next').NextConfig} */
const nextConfig = {
  typescript: {
    ignoreBuildErrors: true,
  },
  images: {
    unoptimized: true,
  },
  // The preview is served from a per-workspace host, so dev assets have to be
  // allowed from any workspace domain.
  allowedDevOrigins: ['*.e2b.app', '*.e2b.dev'],
}

export default nextConfig
