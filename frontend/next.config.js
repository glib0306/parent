/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  swcMinify: true,
  poweredByHeader: false,
  // Icons are imported per-file (@mui/icons-material/Name) so no import transform is needed.
};

module.exports = nextConfig;
