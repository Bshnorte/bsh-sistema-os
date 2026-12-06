import { exigirGestor } from "@/lib/usuario";
import { clienteDaSessao } from "@/lib/supabase/servidor";
import { chaveSecretaPresente } from "@/lib/supabase/admin";
import { supabaseChavePublica, supabaseUrl, VERSAO_SISTEMA } from "@/lib/config";

// Mostra só SIM/NÃO para cada chave. Nunca mostra o valor.
function Item({ nome, ok, detalhe }: { nome: string; ok: boolean; detalhe?: string }) {
  return (
    <tr>
      <td>{nome}</td>
      <td><span className={`etiqueta ${ok ? "sim" : "nao"}`}>{ok ? "OK" : "Falta"}</span></td>
      <td className="suave pequeno">{detalhe}</td>
    </tr>
  );
}

export default async function Diagnostico() {
  await exigirGestor();

  const supabase = await clienteDaSessao();
  const { count, error } = await supabase.from("usuarios").select("id", { count: "exact", head: true });
  const bancoOk = !error;

  const url = supabaseUrl() ?? "";
  let projeto = "";
  try {
    projeto = url ? new URL(url).hostname.split(".")[0] : "";
  } catch {
    projeto = "endereço inválido";
  }

  const ambiente = process.env.VERCEL_ENV ?? "local";
  const commit = (process.env.VERCEL_GIT_COMMIT_SHA ?? "").slice(0, 7);

  return (
    <>
      <h1>Diagnóstico</h1>
      <p className="suave">Confere se o sistema está ligado ao que precisa. Mostra só se a chave existe, nunca o valor.</p>

      <div className="cartao">
        <h2>Versão</h2>
        <p className="pequeno">
          Sistema {VERSAO_SISTEMA} · ambiente <strong>{ambiente}</strong>
          {commit && <> · versão do código {commit}</>}
        </p>
      </div>

      <div className="cartao tabela-rolagem">
        <h2>Ligações</h2>
        <table>
          <thead><tr><th>Item</th><th>Situação</th><th>Detalhe</th></tr></thead>
          <tbody>
            <Item nome="Endereço do Supabase" ok={Boolean(url)} detalhe={projeto ? `projeto ${projeto}` : undefined} />
            <Item nome="Chave pública do Supabase" ok={Boolean(supabaseChavePublica())} />
            <Item nome="Chave secreta do Supabase (só servidor)" ok={chaveSecretaPresente()} detalhe="necessária para criar e alterar acessos" />
            <Item nome="Tabela de usuários com RLS" ok={bancoOk} detalhe={bancoOk ? `${count ?? 0} usuário(s)` : "rode a migração 0001 no Supabase"} />
            <Item nome="Bling (Client ID e Secret)" ok={Boolean(process.env.BLING_CLIENT_ID && process.env.BLING_CLIENT_SECRET)} detalhe="usado a partir do pedaço 4" />
            <Item nome="PrintNode" ok={Boolean(process.env.PRINTNODE_API_KEY)} detalhe="usado no pedaço 8" />
          </tbody>
        </table>
      </div>
    </>
  );
}
