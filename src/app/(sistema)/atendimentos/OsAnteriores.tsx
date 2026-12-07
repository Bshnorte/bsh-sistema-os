"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { dataCurta, hojeManaus, reais } from "@/lib/atendimento";
import { desvincularOsAnterior, vincularOsAnterior } from "./acoes";

export type ServicoBling = { id: number; codigo: string; nome: string; preco: number };
type Item = { nome: string; codigo: string; quantidade: number; valor: number | null };
export type OsAnterior = {
  id: number;
  numero: string;
  data: string | null;
  conclusao: string | null;
  situacao: string;
  equipamento: string;
  serie: string;
  problema: string;
  obsServico: string;
  servicos: Item[];
  pecas: Item[];
  total: number | null;
  mesmaMaquina: boolean;
};

/** Dias corridos entre a conclusão e hoje (Manaus). */
export function diasDesde(iso: string): number {
  const [a, m, d] = hojeManaus().split("-").map(Number);
  const [a2, m2, d2] = iso.split("-").map(Number);
  return Math.round((Date.UTC(a, m - 1, d) - Date.UTC(a2, m2 - 1, d2)) / 86400000);
}

function Itens({ titulo, itens }: { titulo: string; itens: Item[] }) {
  if (!itens.length) return <p className="pequeno suave">{titulo}: nenhum.</p>;
  return (
    <div className="pequeno">
      {titulo}:
      <ul>
        {itens.map((i, n) => (
          <li key={n}>{i.quantidade !== 1 && `${i.quantidade} × `}{i.nome}{i.valor !== null && ` · ${reais(i.valor)}`}</li>
        ))}
      </ul>
    </div>
  );
}

export function DetalheOs({ os }: { os: OsAnterior }) {
  return (
    <>
      <p className="pequeno">
        {os.equipamento || "Equipamento não informado"}
        {os.serie && <> · série {os.serie}</>}
      </p>
      {os.problema && <p className="pequeno"><span className="suave">Problema:</span> {os.problema}</p>}
      <Itens titulo="Serviços" itens={os.servicos} />
      <Itens titulo="Peças trocadas" itens={os.pecas} />
      {os.obsServico && <p className="pequeno"><span className="suave">Observação do serviço:</span> {os.obsServico}</p>}
    </>
  );
}

export function PrazoRetorno({ conclusao }: { conclusao: string | null }) {
  if (!conclusao) return <span className="pequeno suave">sem data de conclusão no Bling</span>;
  const dias = diasDesde(conclusao);
  return (
    <span className={dias <= 90 ? "prazo-ok" : "prazo-fora"}>
      concluída em {dataCurta(conclusao)} · {dias} dia(s) · {dias <= 90 ? "dentro dos 90 dias" : "fora dos 90 dias"}
    </span>
  );
}

/** Lista das OS anteriores do cliente no Bling, para escolher a do retorno (CA-12). */
export default function OsAnteriores({
  ordemId,
  lista,
  vinculada,
  editavel,
}: {
  ordemId: string;
  lista: OsAnterior[];
  vinculada: number | null;
  editavel: boolean;
}) {
  const router = useRouter();
  const [pendente, iniciar] = useTransition();
  const [erro, setErro] = useState("");

  const agir = (f: () => Promise<string | null>) =>
    iniciar(async () => {
      const e = await f();
      setErro(e ?? "");
      if (!e) router.refresh();
    });

  const escolhida = lista.find((o) => o.id === vinculada);
  const outras = escolhida ? [] : lista;

  return (
    <div data-teste="os-anteriores">
      {erro && <p className="mensagem erro" role="alert">{erro}</p>}
      {escolhida && (
        <div className="os-anterior escolhida" data-teste="os-escolhida">
          <p>
            <strong>OS nº {escolhida.numero}</strong> <span className="suave pequeno">({escolhida.situacao})</span><br />
            <PrazoRetorno conclusao={escolhida.conclusao} />
          </p>
          <DetalheOs os={escolhida} />
          {editavel && (
            <button type="button" className="secundario" disabled={pendente} onClick={() => agir(() => desvincularOsAnterior(ordemId))}>
              Não é esta OS
            </button>
          )}
        </div>
      )}
      {outras.length > 0 && (
        <>
          <p className="pequeno suave">OS deste cliente no Bling (mais recentes primeiro). Escolha a do serviço que voltou:</p>
          <div className="os-anteriores">
            {outras.map((o) => (
              <details key={o.id} className={`os-anterior${o.mesmaMaquina ? " mesma-maquina" : ""}`} open={o.mesmaMaquina}>
                <summary>
                  <strong>OS nº {o.numero}</strong> <span className="pequeno">· {o.data ? dataCurta(o.data) : "sem data"} · {o.situacao}</span>
                  {o.mesmaMaquina && <span className="etiqueta sim">mesma máquina?</span>}
                  <br />
                  <PrazoRetorno conclusao={o.conclusao} />
                </summary>
                <DetalheOs os={o} />
                {editavel && (
                  <button type="button" disabled={pendente} data-teste={`ligar-os-${o.numero}`} onClick={() => agir(() => vincularOsAnterior(ordemId, o.id))}>
                    É retorno desta OS
                  </button>
                )}
              </details>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
