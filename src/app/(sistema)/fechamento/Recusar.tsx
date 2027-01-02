"use client";

import { useEffect, useRef, useState } from "react";
import { conferirRecusa, DESTINOS, MAX_DETALHE, rotuloDepois, VALOR_MOTOBOY, type Destino, type FormaPagamento, type Recusa } from "@/lib/fechamento";
import { diasSugeridos, MOTIVOS } from "@/lib/painel-contatos";
import { diaBr, somarDias } from "@/lib/painel-filtros";
import { Janela } from "../painel/Contatos";
import type { OsPainel } from "../painel/dados";
import { diasDeSaida, recusar, type DiaDeSaida } from "./acoes";
import { reais } from "./Partes";

type Dias = { lista: DiaDeSaida[]; daOficina: boolean };

/** Não aprovado em definitivo: motivo, o que acontece com a máquina, o dia e a taxa, numa janela só. */
export function Recusar({ o, direto, taxa, hoje, feriados, salvou, onFechar }: { o: OsPainel; /** Grava sozinho no Bling. */ direto: boolean; taxa: number; hoje: string; feriados: ReadonlySet<string>; salvou: (r: Recusa, id: number, naFila: boolean) => void; onFechar: () => void }) {
  const [motivo, setMotivo] = useState(""), [detalhe, setDetalhe] = useState(""), [destino, setDestino] = useState<Destino | "">(""), [dia, setDia] = useState("");
  const [isentar, setIsentar] = useState(false), [porque, setPorque] = useState(""), [pagamento, setPagamento] = useState<FormaPagamento | "">("");
  const [dias, setDias] = useState<Dias | null>(null), [erro, setErro] = useState(""), [salvando, setSalvando] = useState(false);
  const enviando = useRef(false);
  useEffect(() => {
    let vale = true;
    const deLoja = (): Dias => ({ daOficina: false, lista: diasSugeridos("aceitou", hoje, feriados).map((iso) => ({ iso, ocupacao: null, cheio: false })) });
    diasDeSaida(o.bling_id).then((l) => vale && setDias(l?.length ? { lista: l, daOficina: true } : deLoja()), () => vale && setDias(deLoja()));
    return () => { vale = false; };
  }, [o.bling_id, hoje, feriados]);

  const cobrada = isentar ? 0 : taxa, motoboy = destino === "motoboy" ? VALOR_MOTOBOY : 0, total = cobrada + motoboy;
  const gravar = async () => {
    if (enviando.current) return;
    const p = { motivo, detalhe, destino, dia, isentar, porqueIsentou: porque, pagamento };
    const c = conferirRecusa(p, taxa, hoje, feriados);
    if (!c.ok) return setErro(c.erro);
    enviando.current = true; setSalvando(true); setErro("");
    try {
      const r = await recusar(o.bling_id, p);
      if (r.ok) return salvou(c.recusa, r.id, r.naFila);
      setErro(r.erro);
    } catch { setErro("Sem conexão: não sei se salvou. Atualize a tela antes de tentar de novo."); }
    enviando.current = false; setSalvando(false);
  };
  const botao = (on: boolean, clicar: () => void, texto: React.ReactNode, val: string, resto: { disabled?: boolean } = {}) => <button type="button" key={val} className={on ? "on" : ""} aria-pressed={on} onClick={() => { setErro(""); clicar(); }} data-val={val} {...resto}>{texto}</button>;

  return (
    <Janela titulo={direto ? "Serviço não aprovado" : "Não aprovado em definitivo"} sobre={`OS ${o.numero} · ${o.cliente}`} onFechar={onFechar}>
      <h3>Por quê?</h3>
      <div className="pn-l fc-op" role="group" aria-label="Motivo">{MOTIVOS.map((m) => botao(motivo === m, () => setMotivo(m), m, m))}</div>
      <input type="text" className="fc-campo" value={detalhe} onChange={(e) => setDetalhe(e.target.value)} maxLength={MAX_DETALHE} placeholder={motivo === "Outro" ? "Escreva o motivo" : "Detalhe, se precisar"} aria-label="Detalhe do motivo" data-teste="detalhe" />
      <h3>E a máquina?</h3>
      <div className="pn-ops fc-tres" role="group" aria-label="O que acontece com a máquina">
        {(Object.keys(DESTINOS) as Destino[]).map((d) => botao(destino === d, () => setDestino(d), <><strong>{DESTINOS[d].titulo}</strong><small>{DESTINOS[d].explica}</small></>, d))}
      </div>
      {destino && destino !== "fica" && (
        <>
          <h3>{destino === "motoboy" ? "Dia da entrega" : "Dia da retirada"}</h3>
          {!dias ? <p role="status">Vendo a agenda da oficina…</p> : (
            <div className="pn-l fc-op" role="group" aria-label="Dia">
              {dias.lista.map((d) => botao(dia === d.iso, () => setDia(d.iso), <>{diaBr(d.iso, hoje)}{d.cheio ? <small>oficina cheia</small> : null}</>, d.iso, { disabled: d.cheio }))}
              {!dias.daOficina && <label>Outro dia <input type="date" min={somarDias(hoje, 1)} max={somarDias(hoje, 180)} onChange={(e) => setDia(e.target.value)} data-teste="outro-dia" /></label>}
            </div>
          )}
          <p className="pn-sv">{dias && !dias.daOficina ? "Sem a agenda da oficina agora: confirme o dia com o PCP." : "Dias em que a oficina consegue remontar antes. A máquina só é remontada com esta data."}</p>
        </>
      )}
      {destino && (
        <>
          <h3>{taxa > 0 ? `Taxa de análise: ${reais(taxa)}` : "Taxa de análise: nada a receber"}</h3>
          {taxa > 0 && <div className="pn-l fc-op" role="group" aria-label="Taxa de análise">{botao(!isentar, () => setIsentar(false), "Cobrar", "cobrar")}{botao(isentar, () => setIsentar(true), "Isentar", "isentar")}</div>}
          {destino === "fica" && taxa > 0 && <p className="pn-sv">Você avalia. Máquina muito danificada: melhor receber a taxa.</p>}
          {isentar && taxa > 0 && <input type="text" className="fc-campo" value={porque} onChange={(e) => setPorque(e.target.value)} maxLength={MAX_DETALHE} placeholder="Por que isentar?" aria-label="Por que isentar a taxa" data-teste="porque" />}
          {total > 0 && (
            <>
              <h3>Cliente paga {reais(total)}{motoboy && cobrada ? ` (taxa ${reais(cobrada)} e motoboy ${reais(motoboy)})` : ""}</h3>
              <div className="pn-l fc-op" role="group" aria-label="Pagamento">{botao(pagamento === "pix", () => setPagamento("pix"), "Já pagou no Pix", "pix")}{botao(pagamento === "dinheiro", () => setPagamento("dinheiro"), "Já pagou em dinheiro", "dinheiro")}{botao(pagamento === "depois", () => setPagamento("depois"), rotuloDepois(destino), "depois")}</div>
            </>
          )}
        </>
      )}
      {erro && <p className="pn-verm" role="alert">{erro}</p>}
      <div className="fc-pe"><small>A máquina continua na fila Recusadas até sair da loja. {direto ? "O Bling muda sozinho, e o PCP recebe a remontagem." : "O Bling você muda em seguida."}</small><button type="button" className="fc-b ok" disabled={salvando} onClick={gravar} data-teste="confirmar-recusa">{salvando ? "Salvando…" : "Registrar recusa"}</button></div>
    </Janela>
  );
}
