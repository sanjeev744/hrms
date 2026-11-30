/** @type {import('next').NextConfig} */
const nextConfig = {
  distDir: process.env.NEXT_DIST_DIR || ".next",
  // Lint style errors (no-explicit-any etc.) must not block production builds;
  // TypeScript type checking still runs.
  eslint: { ignoreDuringBuilds: true },
  experimental: {
    instrumentationHook: true,
    serverActions: {
      bodySizeLimit: "12mb",
    },
    optimizePackageImports: ["lucide-react", "recharts", "date-fns"],
    serverComponentsExternalPackages: ["pdf-parse", "mammoth"],
  },
  // Avoid flaky missing vendor-chunks (common on Windows paths with spaces)
  webpack: (config, { isServer }) => {
    if (isServer) {
      config.optimization = {
        ...config.optimization,
        splitChunks: false,
      };
    }
    return config;
  },
};

export default nextConfig;
