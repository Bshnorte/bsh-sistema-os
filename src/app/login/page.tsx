import { redirect } from "next/navigation";
import FormLogin from "./FormLogin";
import { supabaseConfigurado } from "@/lib/config";
import { clienteDaSessao } from "@/lib/supabase/servidor";

const AVISOS: Record<string, string> = {
  inativo: "Seu acesso está desativado. Fale com o gestor.",
  "sem-cadastro": "Seu login existe, mas não tem cadastro no sistema. Fale com o gestor.",
  "senha-trocada": "Senha trocada. Entre de novo com a senha nova.",
};

export default async function PaginaLogin({
  searchParams,
}: {
  searchParams: Promise<{ aviso?: string; volta?: string }>;
}) {
  const { aviso, volta } = await searchParams;
  const voltaOk = volta && /^\/revisao-ia\/\d+$/.test(volta) ? volta : undefined;
  const configurado = supabaseConfigurado();

  if (configurado) {
    const supabase = await clienteDaSessao();
    const { data } = await supabase.auth.getClaims();
    if (data?.claims?.sub && !aviso) redirect(voltaOk ?? "/");
  }

  return (
    <div className="tela-login">
      <div className="cartao">
        <div className="logo-login">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo-bshnorte.png" alt="BSH Norte" width={355} height={79} />
        </div>
        <h1>Sistema de OS</h1>
        <p className="suave">BSH Norte · acesso da equipe</p>
        {aviso && AVISOS[aviso] && <p className="mensagem aviso">{AVISOS[aviso]}</p>}
        {configurado ? (
          <FormLogin volta={voltaOk} />
        ) : (
          <p className="mensagem erro">
            O sistema ainda não está ligado ao banco de dados (faltam as variáveis do Supabase na Vercel).
          </p>
        )}
        <p className="suave pequeno" style={{ marginTop: "1rem" }}>
          Não há cadastro aberto: quem cria acessos é o gestor. Esqueceu a senha? Peça ao gestor uma senha nova.
        </p>
      </div>
    </div>
  );
}
