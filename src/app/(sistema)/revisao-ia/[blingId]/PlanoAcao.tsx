"use client";

import { useState, useTransition } from "react";
import { mudarEstadoAcao } from "../../consultor/acoes";
import { NOME_ESTADO, type EstadoAcao, type ItemPlano } from "@/lib/riscos-revisao";

// Plano de ação (BSH Flow v1.0, seção 5): passos com responsável e estado. Só quem clica muda
// o estado (nada é marcado como feito sozinho); cada mudança fica registrada com nome e hora.
type Estado = { estado: EstadoAcao; por: string | null; em: string; nota: string | null };

export function PlanoAcao({ blingId, revisaoId, itens, estados, faltaSql }: {
  blingId: number; revisaoId: number | null; itens: ItemPlano[]; estados: Record<string, Estado>; faltaSql: boolean;
}) {
  const [erro, setErro] = useState("");
  const [salvando, iniciar] = useTransition();
  const mudar = (it: ItemPlano, estado: EstadoAcao) => iniciar(async () => {
    setErro("");
    const r = await mudarEstadoAcao({ blingId, revisaoId, chave: it.chave, texto: it.texto, responsavel: it.responsavel, estado });
    if (r.erro) setErro(r.erro);
  });
  const feitos = itens.filter((it) => estados[it.chave]?.estado === "feito" || estados[it.chave]?.estado === "nao_se_aplica").length;
  return (
    <div className="plano-acao" data-teste="plano-acao">
      <h3>Plano de ação <span className="suave pequeno">({feitos} de {itens.length} resolvidos)</span></h3>
      {faltaSql && <p className="mensagem aviso pequeno">Falta rodar o SQL do plano de ação no Supabase: dá para ver os passos, mas o estado ainda não é salvo.</p>}
      <ol>
        {itens.map((it) => {
          const e = estados[it.chave];
          const atual: EstadoAcao = e?.estado ?? "pendente";
          return (
            <li key={it.chave} className={`plano-item estado-${atual}`}>
              <span className="plano-texto">{it.texto} <span className="suave">· {it.responsavel}</span></span>
              <select value={atual} disabled={faltaSql || salvando} aria-label={`Estado: ${it.texto}`} onChange={(ev) => mudar(it, ev.target.value as EstadoAcao)}>
                {(Object.keys(NOME_ESTADO) as EstadoAcao[]).map((k) => <option key={k} value={k}>{NOME_ESTADO[k]}</option>)}
              </select>
              {e && <small className="suave bloco">{NOME_ESTADO[e.estado]} por {e.por ?? "?"} em {new Date(e.em).toLocaleString("pt-BR", { timeZone: "America/Manaus", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}</small>}
            </li>
          );
        })}
      </ol>
      {erro && <p className="mensagem erro pequeno">{erro}</p>}
    </div>
  );
}
