"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { classeSituacao, dataCurta, hojeManaus, reais } from "@/lib/atendimento";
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

const compacto = (t: string) => t.normalize("NFD").replace(/[^A-Za-z0-9]/g, "").toUpperCase();

/** Mesma máquina: série ou modelo, sem espaço/traço ("HR 2470" = "HR2470"). Igual ao servidor. */
export function ehMesmaMaquina(o: OsAnterior, modelo: string, serie: string): boolean {
  const s = compacto(serie);
  const m = compacto(modelo);
  return (s.length >= 4 && compacto(o.serie).includes(s))
    || (m.length >= 3 && compacto(`${o.equipamento} ${o.servicos.map((x) => x.nome).join(" ")}`).includes(m));
}

/** Lista das OS anteriores do cliente no Bling, para escolher a do retorno (CA-12). */
export default function OsAnteriores({
  ordemId,
  lista,
  vinculada,
  editavel,
  aoEscolher,
}: {
  ordemId: string;
  lista: OsAnterior[];
  vinculada: number | null;
  editavel: boolean;
  /** Entrada nova (sem OS gravada): escolher só marca na tela; grava ao abrir a OS. */
  aoEscolher?: (os: OsAnterior | null) => void;
}) {
  const router = useRouter();
  const [pendente, iniciar] = useTransition();
  const [erro, setErro] = useState("");
  const [verTudo, setVerTudo] = useState(false);

  const agir = (f: () => Promise<string | null>) =>
    iniciar(async () => {
      if (aoEscolher) return;
      const e = await f();
      setErro(e ?? "");
      if (!e) router.refresh();
    });

  const escolhida = lista.find((o) => o.id === vinculada);
  // Retorno é da MESMA máquina: mostra só as OS do mesmo modelo/série (pedido do gestor).
  const daMaquina = lista.filter((o) => o.mesmaMaquina);
  const outras = escolhida ? [] : verTudo ? lista : daMaquina;
  const escondidas = lista.length - daMaquina.length;

  return (
    <div data-teste="os-anteriores">
      {erro && <p className="mensagem erro" role="alert">{erro}</p>}
      {escolhida && (
        <div className="os-anterior escolhida" data-teste="os-escolhida">
          <p>
            <strong>OS nº {escolhida.numero}</strong> <span className={`sit ${classeSituacao(escolhida.situacao)}`}>{escolhida.situacao}</span><br />
            <PrazoRetorno conclusao={escolhida.conclusao} />
          </p>
          <DetalheOs os={escolhida} />
          {editavel && (
            <button type="button" className="secundario" disabled={pendente} onClick={() => (aoEscolher ? aoEscolher(null) : agir(() => desvincularOsAnterior(ordemId)))}>
              Não é esta OS
            </button>
          )}
        </div>
      )}
      {!escolhida && (
        <p className="pequeno suave" data-teste="filtro-os">
          {verTudo
            ? `Todas as OS deste cliente no Bling (${lista.length}). `
            : daMaquina.length > 0
              ? `OS do mesmo modelo ou série no Bling: ${daMaquina.length}. Modelo igual pode ser outra máquina do cliente: confira a OS e a data antes de escolher. `
              : "Nenhuma OS anterior deste modelo ou série no Bling. "}
          {escondidas > 0 && (
            <button type="button" className="link" data-teste="ver-tudo-os" onClick={() => setVerTudo(!verTudo)}>
              {verTudo ? "Mostrar só esta máquina" : `Ver tudo o que o cliente já trouxe (${lista.length})`}
            </button>
          )}
        </p>
      )}
      {outras.length > 0 && (
        <>
          <div className="os-anteriores">
            {outras.map((o) => (
              <details key={o.id} className={`os-anterior${o.mesmaMaquina ? " mesma-maquina" : ""}`} open={o.mesmaMaquina}>
                <summary>
                  <strong>OS nº {o.numero}</strong> <span className={`sit ${classeSituacao(o.situacao)}`}>{o.situacao}</span> <span className="pequeno">· {o.data ? dataCurta(o.data) : "sem data"}{o.equipamento ? ` · ${o.equipamento}` : ""}</span>
                  {o.mesmaMaquina && <span className="etiqueta sim">mesmo modelo ou série</span>}
                  <br />
                  <PrazoRetorno conclusao={o.conclusao} />
                </summary>
                <DetalheOs os={o} />
                {editavel && (
                  <button type="button" disabled={pendente} data-teste={`ligar-os-${o.numero}`} onClick={() => (aoEscolher ? aoEscolher(o) : agir(() => vincularOsAnterior(ordemId, o.id)))}>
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
