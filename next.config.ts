import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  redirects() {
    // Halaman Putaway sebelumnya beralamat /disposition (Issue #101).
    return [{ source: "/disposition", destination: "/putaway", permanent: true }];
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
