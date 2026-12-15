import type { NextConfig } from "next";

// Sistema interno: todas as telas dependem do login, então nada é
// pré-gerado nem guardado em cache entre pessoas.
const nextConfig: NextConfig = {
  poweredByHeader: false,
  // Desenho da Makita (PNG ~0,5 a 1,5 MB) vai junto na gravação da biblioteca.
  experimental: { serverActions: { bodySizeLimit: "4mb" } },
  // O logo entra no PDF do orçamento: garante que o arquivo vá junto para a Vercel.
  outputFileTracingIncludes: { "/api/orcamento-pdf/[blingId]": ["./public/logo-bshnorte.png"] },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "same-origin" },
          { key: "Permissions-Policy", value: "camera=(self), microphone=(), geolocation=()" },
        ],
      },
      {
        // Prévia do orçamento em PDF dentro do quadro do Painel (mesmo site só).
        source: "/api/orcamento-pdf/:path*",
        headers: [{ key: "X-Frame-Options", value: "SAMEORIGIN" }],
      },
    ];
  },
};

export default nextConfig;
