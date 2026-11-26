/** @type {import('next').NextConfig} */
const nextConfig = {
  // The Docker VPS uses standalone output; Vercel's Next 16.3 adapter does not.
  // Keep Vercel on the default output to avoid its onBuildComplete ENOENT.
  output: process.env.VERCEL === '1' ? undefined : 'standalone',
  images: {
    unoptimized: true,
  },
  // The preview is served from a per-workspace host, so dev assets have to be
  // allowed from any workspace domain.
  allowedDevOrigins: ['*.e2b.app', '*.e2b.dev'],
}

export default nextConfig
