import type { NextConfig } from "next";

const isStaticExport = process.env.NEXT_PUBLIC_STATIC_EXPORT === "1";
const isLocalExport = process.env.NEXT_PUBLIC_LOCAL_EXPORT === "1";

const nextConfig: NextConfig = {
  ...(isStaticExport || isLocalExport
    ? {
        output: "export",
        ...(isStaticExport ? { basePath: "/volleyrate" } : {}),
        trailingSlash: true,
        images: { unoptimized: true },
      }
    : {
        cacheComponents: true,
        partialPrefetching: true,
      }),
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
