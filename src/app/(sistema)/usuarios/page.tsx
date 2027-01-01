import { randomInt } from "node:crypto";
import { exigirGestor, NOME_PERFIL, type Perfil } from "@/lib/usuario";
import { clienteDaSessao } from "@/lib/supabase/servidor";
import { chaveSecretaPresente } from "@/lib/supabase/admin";
import { pessoasDoFinanceiro } from "@/lib/financeiro-acesso";
import { pessoasDoHunter } from "@/lib/hunter-acesso";
import { ETAPAS } from "@/lib/lista-comercial";
import { etapaDaLista } from "@/lib/lista-comercial-servidor";
import { alternarAtivo, alternarFinanceiro, alternarHunter, mudarListaDiaria, mudarPerfil } from "./acoes";
import { FormNovoUsuario, FormSenhaNova } from "./Formularios";
import { ChavinhaAjustes } from "./ChavinhaAjustes";
import type { Parametros } from "@/lib/chavinha";
import { lerFeriados } from "@/lib/agenda-orcamento";
import { hojeManaus } from "@/lib/atendimento";

// Senha provisória fácil de ditar: Bsh- + 4 números + 2 letras (sem letras confusas).
function senhaSugerida(): string {
  const n = randomInt(1000, 10000);
  const letras = "abcdefghjkmnpqrstuvwxyz";
  return `Bsh-${n}${letras[randomInt(letras.length)]}${letras[randomInt(letras.length)]}`;
}

type Linha = { id: string; nome: string; email: string; perfil: Perfil; ativo: boolean; criado_em: string };

export default async function PaginaUsuarios({
  searchParams,
}: {
  searchParams: Promise<{ ok?: string; erro?: string }>;
}) {
  const eu = await exigirGestor();
  const { ok, erro } = await searchParams;

  // Lido em nome do gestor: o RLS do banco é quem libera ver todos.
  const supabase = await clienteDaSessao();
  const { data, error } = await supabase
    .from("usuarios")
    .select("id, nome, email, perfil, ativo, criado_em")
    .order("ativo", { ascending: false })
    .order("nome");
  const lista = (data ?? []) as Linha[];
  // Chavinha: setores, membros e minutos dos avisos (se a migração já foi aplicada).
  const [setoresR, membrosR, parR, feriadosR] = await Promise.all([
    supabase.from("setores").select("id, nome, ativo").order("ordem").order("nome"),
    supabase.from("setor_membros").select("setor_id, usuario_id"),
    supabase.rpc("chavinha_parametros"),
    supabase.from("parametros_loja").select("valor").eq("chave", "feriados").maybeSingle(),
  ]);
  const chavinhaPronta = !setoresR.error;
  const membros = (membrosR.data ?? []) as { setor_id: number; usuario_id: string }[];
  const podeAlterar = chaveSecretaPresente();
  const etapa = podeAlterar ? await etapaDaLista().catch(() => null) : null;
  const financeiro = new Set(podeAlterar ? await pessoasDoFinanceiro().catch(() => []) : []);

  const hunter = new Set(podeAlterar ? await pessoasDoHunter().catch(() => []) : []);

  return (
    <>
      <h1>Usuários</h1>
      <p className="suave">Só o gestor vê esta tela. Não existe cadastro aberto: todo acesso nasce aqui.</p>
      {ok && <p className="mensagem ok" role="status">{ok}</p>}
      {erro && <p className="mensagem erro" role="alert">{erro}</p>}
      {error && <p className="mensagem erro">Não foi possível ler a lista de usuários.</p>}
      {!podeAlterar && (
        <p className="mensagem aviso">
          Falta a chave secreta do Supabase na Vercel (SUPABASE_SECRET_KEY). Sem ela, dá para ver a lista, mas não criar nem alterar acessos.
        </p>
      )}

      {podeAlterar && (
        <div className="cartao">
          <h2><span className="n">1</span>Novo acesso (vendedor, PCP ou gestor)</h2>
          <FormNovoUsuario senhaSugerida={senhaSugerida()} />
        </div>
      )}

      <div className="cartao">
        <h2>Equipe ({lista.length})</h2>
        <p className="suave pequeno">&quot;Vê o financeiro&quot; libera, na Chavinha, contas a pagar, contas a receber, vendas e caixa. Todo gestor vê. &quot;Usa o Hunter&quot; libera a busca de peças nas máquinas paradas para um vendedor, sem mostrar custo nem margem.</p>
        <div className="tabela-rolagem">
          <table>
            <thead>
              <tr><th>Nome</th><th>E-mail</th><th>Perfil</th><th>Situação</th><th>Ações</th></tr>
            </thead>
            <tbody>
              {lista.map((u) => {
                const souEu = u.id === eu.id;
                return (
                  <tr key={u.id}>
                    <td>{u.nome}{souEu && <span className="suave pequeno"> (você)</span>}</td>
                    <td className="pequeno">{u.email}</td>
                    <td><span className="etiqueta">{NOME_PERFIL[u.perfil]}</span>{(u.perfil === "gestor" || financeiro.has(u.id)) && <> <span className="etiqueta sim">Vê o financeiro</span></>}{u.perfil === "vendedor" && hunter.has(u.id) && <> <span className="etiqueta sim">Usa o Hunter</span></>}</td>
                    <td>
                      <span className={`etiqueta ${u.ativo ? "sim" : "inativo"}`}>{u.ativo ? "Ativo" : "Desativado"}</span>
                    </td>
                    <td>
                      {souEu || !podeAlterar ? (
                        <span className="suave pequeno">—</span>
                      ) : (
                        <div style={{ display: "flex", flexWrap: "wrap", gap: "0.4rem", alignItems: "flex-start" }}>
                          {(["vendedor", "pcp", "gestor"] as Perfil[]).filter((p) => p !== u.perfil).map((p) => (
                            <form key={p} action={mudarPerfil}>
                              <input type="hidden" name="id" value={u.id} />
                              <input type="hidden" name="perfil" value={p} />
                              <button type="submit" className="secundario pequeno">Tornar {NOME_PERFIL[p]}</button>
                            </form>
                          ))}
                          {u.perfil !== "gestor" && (
                            <form action={alternarFinanceiro}>
                              <input type="hidden" name="id" value={u.id} />
                              <input type="hidden" name="liberar" value={financeiro.has(u.id) ? "nao" : "sim"} />
                              <button type="submit" className="secundario pequeno" data-teste="alternar-financeiro">{financeiro.has(u.id) ? "Fechar financeiro" : "Liberar financeiro"}</button>
                            </form>
                          )}
                          {u.perfil === "vendedor" && (
                            <form action={alternarHunter}>
                              <input type="hidden" name="id" value={u.id} />
                              <input type="hidden" name="liberar" value={hunter.has(u.id) ? "nao" : "sim"} />
                              <button type="submit" className="secundario pequeno" data-teste="alternar-hunter">{hunter.has(u.id) ? "Fechar Hunter" : "Liberar Hunter"}</button>
                            </form>
                          )}
                          <form action={alternarAtivo}>
                            <input type="hidden" name="id" value={u.id} />
                            <input type="hidden" name="ativar" value={u.ativo ? "nao" : "sim"} />
                            <button type="submit" className={`${u.ativo ? "perigo" : "secundario"} pequeno`}>
                              {u.ativo ? "Desativar" : "Reativar"}
                            </button>
                          </form>
                          <FormSenhaNova id={u.id} />
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {etapa != null && (
        <div className="cartao" id="lista-diaria">
          <h2>Lista diária do Neto</h2>
          <p className="suave pequeno">Sai pela Chavinha às 7h30, com lembrete às 14h e fechamento às 17h (sábado, 12h, sem lembrete). O seu resumo do dia sai no fechamento, menos em &quot;Desligada&quot;. Nada vai ao cliente nem ao Bling.</p>
          <div style={{ display: "flex", flexWrap: "wrap", gap: "0.4rem" }}>
            {([1, 2, 3, 0] as const).map((n) => (
              <form key={n} action={mudarListaDiaria}>
                <input type="hidden" name="etapa" value={n} />
                <button type="submit" className={etapa === n ? "pequeno" : "secundario pequeno"} aria-pressed={etapa === n} data-teste={`lista-${n}`}>{etapa === n ? "✓ " : ""}{ETAPAS[n]}</button>
              </form>
            ))}
          </div>
        </div>
      )}

      {chavinhaPronta ? (
        <ChavinhaAjustes
          setores={(setoresR.data ?? []) as { id: number; nome: string; ativo: boolean }[]}
          pessoas={lista.map((u) => ({ id: u.id, nome: u.nome, ativo: u.ativo, setores: membros.filter((m) => m.usuario_id === u.id).map((m) => m.setor_id) }))}
          parametros={(parR.data as Parametros) ?? { critico_minutos: 5, lembrete_minutos: 10, pendente_gestor_minutos: 60 }}
          feriados={(parR.data as Parametros | null)?.aberto === undefined ? null : lerFeriados(feriadosR.data?.valor)}
          hoje={hojeManaus()}
        />
      ) : (
        <p className="mensagem aviso">Chavinha: falta aplicar a migração do banco (setores e mensagens).</p>
      )}
    </>
  );
}
