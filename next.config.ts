import { createHmac } from "node:crypto";
import type { NextConfig } from "next";

// O nome interno de cada ação (salvar, imprimir…) nasce desta chave. Sem uma chave fixa, cada
// publicação troca os nomes e a tela que já estava aberta para de funcionar até o F5
// (OS 95117, 28/12/2026). Sai da chave do servidor por HMAC: não há segredo novo para guardar.
const segredo = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!process.env.NEXT_SERVER_ACTIONS_ENCRYPTION_KEY && segredo) {
  process.env.NEXT_SERVER_ACTIONS_ENCRYPTION_KEY = createHmac("sha256", segredo).update("bsh-acoes-do-servidor-v1").digest("base64");
}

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
