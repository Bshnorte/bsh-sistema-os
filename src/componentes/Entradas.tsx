"use client";

import { useCallback, useEffect, useState } from "react";
import { type Entradas as Dados, type Estado, type ItemEntrada, totalDe } from "@/lib/entradas";
import { lerEntradas, marcarEntrada } from "@/lib/entradas-acoes";
import { numero } from "@/lib/oficina";

const VAZIO: Dados = { ve: null, itens: [] };

export function useEntradas(ligado: boolean, versao: unknown = null) {
  const [dados, setDados] = useState<Dados>(VAZIO), [falhou, setFalhou] = useState(false);
  const reler = useCallback(async (conferir = false) => {
    try { setDados(await lerEntradas(conferir)); setFalhou(false); } catch { setFalhou(true); }
  }, []);
  useEffect(() => {
    if (!ligado) return;
    const t = setTimeout(() => void reler(), 0);
    return () => clearTimeout(t);
  }, [ligado, versao, reler]);
  return { dados, falhou, reler };
}

const ORDEM: Estado[] = ["entrada", "saida", "nota", "feita"];
const real = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

/** Peças compradas que esperam nota, entrada ou saída no Bling. `aviso`: só as daquela mensagem. */
export default function Entradas({ dados, reler, aviso }: { dados: Dados; reler: (conferir?: boolean) => Promise<void>; aviso?: string }) {
  const [ocupado, setOcupado] = useState(false), [erro, setErro] = useState(""), [copiado, setCopiado] = useState(0);
  const itens = aviso ? dados.itens.filter((i) => i.avisos.includes(aviso)) : dados.itens;
  const marcar = async (l: ItemEntrada[], o: Parameters<typeof marcarEntrada>[1]) => {
    setOcupado(true);
    const r = await marcarEntrada(l.map((i) => i.id), o).catch(() => ({ erro: "Sem conexão agora. Tente de novo." }));
    setErro(r.erro ?? "");
    await reler();
    setOcupado(false);
  };
  const botao = (texto: string, l: ItemEntrada[], o: Parameters<typeof marcarEntrada>[1], forte = false) => (
    <button type="button" className={forte ? "" : "secundario"} disabled={ocupado} onClick={() => void marcar(l, o)} data-teste={`entrada-${o}`}>{texto}</button>
  );
  const grupos = ORDEM.flatMap((e) => [...new Set(itens.filter((i) => i.estado === e).map((i) => i.fornecedor))].map((f) => ({ e, f, l: itens.filter((i) => i.estado === e && i.fornecedor === f) })));
  if (!grupos.length && !erro) return aviso ? null : <p className="suave" data-teste="entradas-vazio">Nenhuma peça esperando nota ou entrada.</p>;
  return (
    <div className="chv-entradas" data-teste="entradas">
      {erro && <p className="chv-erro" role="alert">{erro}</p>}
      {grupos.map(({ e, f, l }) => {
        const dias = Math.max(...l.map((i) => i.dias)), tudo = dados.ve === "tudo";
        return (
          <section key={`${e}|${f}`} className={`n-${e}`} data-teste={`entradas-${e}`}>
            <strong>{f}</strong>
            <p>{e === "nota" ? `Esperando a nota ${dias ? `há ${dias} ${dias === 1 ? "dia" : "dias"}` : "desde hoje"}. O PCP cobra.` : e === "entrada" ? "Nota na loja, falta a entrada no Bling." : e === "saida" ? "A máquina entrou em conserto antes da nota. Confira a saída no Bling e lance, se faltar." : "Entrada feita hoje."}</p>
            {l.map((i) => (
              <div key={i.id} className="chv-entrada">
                <b>{i.nome}, {numero(i.qtd)} un.</b>
                <small>{[i.preco != null && `${real(i.preco)} cada`, i.n && `OS ${i.n}`, i.onde, i.semCadastro && e !== "feita" && "cadastrar primeiro no Bling"].filter(Boolean).join(", ")}</small>
                {e === "feita" ? tudo && botao("Ainda não entrou", [i], "voltar")
                  : <button type="button" className="secundario" onClick={() => { void navigator.clipboard?.writeText(i.codigo).then(() => setCopiado(i.id)).catch(() => {}); }} title="Copiar o código">{copiado === i.id ? `Copiado ${i.codigo}` : `Copiar ${i.codigo}`}</button>}
              </div>
            ))}
            {tudo && e === "entrada" && l.some((i) => i.preco != null) && <b>Total {totalDe(l)}</b>}
            {e !== "feita" && <div className="chv-fala-botoes">{e === "nota" && botao("Nota chegou", l, "nota", true)}{tudo && e !== "saida" && botao("Já dei entrada", l, "entrada")}{tudo && e === "saida" && botao("Já saiu no Bling", l, "saida")}</div>}
          </section>
        );
      })}
    </div>
  );
}

/** Dentro da mensagem do sistema: as peças daquele aviso, com os botões. */
export function EntradasDoAviso({ aviso, versao }: { aviso: string; versao: unknown }) {
  const { dados, reler } = useEntradas(true, versao);
  return <Entradas dados={dados} reler={reler} aviso={aviso} />;
}

/** Na Lista de compra: o que o PCP precisa cobrar. Some quando não há nada. */
export function NotasACobrar() {
  const { dados, reler } = useEntradas(true), l = dados.itens.filter((i) => i.estado === "nota");
  return l.length ? <section className="of-cx" data-teste="notas-a-cobrar"><h2>Falta a nota</h2><p className="of-s">Quando a nota chegar, toque em “Nota chegou”: a Patricia recebe o aviso para dar a entrada.</p><Entradas dados={{ ve: "nota", itens: l }} reler={reler} /></section> : null;
}
