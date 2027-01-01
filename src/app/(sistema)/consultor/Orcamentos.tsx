import { linkBling } from "@/lib/revisao-ia";
import { lerConfigOrc, type Pendente } from "@/lib/orcamento-tecnico-servidor";
import { podeLiberarOrc } from "@/lib/autorizacao-orcamento";
import { clienteAdmin } from "@/lib/supabase/admin";
import type { UsuarioAtual } from "@/lib/usuario";
import { Configurar, FicarComOBling, GravarDeNovo, Resolver } from "./OrcamentosBotoes";

// Orçamentos feitos pelo técnico no BSH Flow que esperam o consultor (gestor, 01/01/2027): peça sem cadastro ou sem
// preço, e o que não entrou no Bling como devia. Antes do SQL 20270111010000 esta parte não aparece.
type Linha = { bling_id: number; numero: string; envio: string; conferido_em: string | null; pendentes: Pendente[]; pendencias: number; concluido_em: string | null; os_bling: { equipamento: string | null } | null };

export async function Orcamentos({ usuario }: { usuario: UsuarioAtual }) {
  const admin = clienteAdmin();
  const { data, error } = await admin.from("orcamentos_tecnicos").select("bling_id, numero, envio, conferido_em, pendentes, pendencias, concluido_em, os_bling(equipamento)").eq("estado", "concluido").or("pendencias.gt.0,envio.neq.confirmado").order("concluido_em").limit(100);
  if (error) return null;
  const c = await lerConfigOrc(admin), l = data as unknown as Linha[], gestor = usuario.perfil === "gestor", decide = podeLiberarOrc({ ...c, protecao: true }, usuario);
  const erros = new Map<number, string>();
  if (l.length) for (const f of (await admin.from("os_fila").select("bling_id, erro").eq("tipo", "orcamento").in("estado", ["pendente", "divergente"]).in("bling_id", l.map((x) => x.bling_id)).order("id")).data ?? []) if (f.erro) erros.set(Number(f.bling_id), String(f.erro));
  const { data: pessoas } = gestor ? await admin.from("usuarios").select("id, nome").eq("ativo", true).eq("perfil", "vendedor").not("nome", "ilike", "robo%").order("nome") : { data: [] };
  if (!l.length && !gestor) return null;
  return (
    <section className="cartao" data-teste="orcamentos-tecnicos">
      <h2>Orçamentos do técnico para resolver ({l.length})</h2>
      {!l.length && <p className="suave">Nenhuma pendência.</p>}
      {l.map((o) => (
        <div key={o.bling_id} className="cartao" data-teste={`orc-pend-${o.numero}`}>
          <p><strong>OS {o.numero}</strong> · {(o.os_bling?.equipamento ?? "").split(/\r?\n/)[0]} · <a href={linkBling(o.bling_id)} target="bling-os">Abrir no Bling</a></p>
          {o.envio === "fila" && <p className="mensagem aviso">Guardado, ainda entrando no Bling. {erros.get(o.bling_id)}</p>}
          {o.envio === "divergente" && <><p className="mensagem erro">O orçamento do técnico e o Bling estão diferentes. {erros.get(o.bling_id)}</p>{decide && o.conferido_em && <GravarDeNovo id={o.bling_id} />}{decide && <FicarComOBling id={o.bling_id} />}</>}
          {o.pendentes.filter((p) => !p.resolvida).map((p) => <div key={p.uid}><p>{p.texto}</p>{decide && o.envio === "confirmado" && <Resolver id={o.bling_id} uid={p.uid} />}</div>)}
          {o.pendencias > 0 && <p className="suave pequeno">Ponha a peça na OS pelo Bling, com preço: a pendência sai sozinha em poucos minutos. Se entrou com outro código, ou não é mais necessária, resolva aqui. Se uma peça do técnico foi tirada, escreva o nome do técnico que confirmou.</p>}
        </div>
      ))}
      {gestor && <Configurar c={c} pessoas={(pessoas ?? []) as { id: string; nome: string }[]} temChave={(process.env.ORCAMENTO_AUTORIZACAO_CHAVE ?? "").trim().length >= 24} />}
    </section>
  );
}
