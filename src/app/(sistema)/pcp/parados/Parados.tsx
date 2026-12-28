"use client";

import { useRouter } from "next/navigation";
import type { OsVista } from "@/lib/oficina-visao";
import { resolverParada } from "../acoes";
import { BotaoSacola } from "../BotaoSacola";
import { Maquina, useAcao, Vivo } from "../ui";

export function Parados({ lista }: { lista: OsVista[] }) {
  const acao = useAcao(), router = useRouter(), { rodar, ocupado } = acao;
  return (
    <>
      <Vivo />
      {!lista.length && <section className="of-cx"><p>Nenhum conserto parado.</p></section>}
      {lista.map((o) => {
        const peca = o.pecas.find((p) => p.chave === o.parou?.peca);
        return (
          <section key={o.id} className="of-cx r" data-teste={`parada-${o.n}`}>
            <div className="of-entre"><h2>OS {o.n}, {o.maq}</h2><span className="of-acoes">{(o.sacola != null || o.naSacola > 0) && <BotaoSacola id={o.id} os={o.n} n={o.sacola} cheia={o.completa} />}<Maquina maq={o.maq} marca={o.marca} /></span></div>
            <p>{o.cli}. <b>{o.saida[0].toUpperCase()}{o.saida.slice(1)}</b></p>
            <p><span className="of-r">{o.parou?.motivo}</span>{peca && <>: {peca.nome}, {peca.codigo} <span className="of-s">({peca.texto})</span></>}</p>
            <p>“{o.parou?.texto}” <span className="of-s">{o.parou?.quem}</span></p>
            <div className="of-acoes">
              {peca && <button type="button" className="of-b p" disabled={ocupado} onClick={() => rodar(() => resolverParada(o.id, "comprar"), (r: { lote?: number }) => r.lote && router.push(`/pcp/compra?lote=${r.lote}`))}>Comprar outra ou usar do Hunter</button>}
              <button type="button" className="of-b" disabled={ocupado} onClick={() => rodar(() => resolverParada(o.id, "data"))}>Mudar a data com o cliente</button>
              <button type="button" className="of-b ok" disabled={ocupado} onClick={() => rodar(() => resolverParada(o.id, "voltar"))}>Resolvido, voltar para a montagem</button>
            </div>
          </section>
        );
      })}
      {acao.balao}
    </>
  );
}
