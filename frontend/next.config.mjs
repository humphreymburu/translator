/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  experimental: {
    // LangGraph + Google GenAI SDK run on the Node.js runtime only.
    serverComponentsExternalPackages: [
      "@langchain/langgraph",
      "@langchain/core",
      "@google/genai",
    ],
  },
};
export default nextConfig;
