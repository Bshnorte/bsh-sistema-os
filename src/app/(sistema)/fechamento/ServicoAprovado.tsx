"use client";

import { useEffect, useRef, useState } from "react";
import { CONDICOES, conferirAprovacao, type PedidoAprovacao } from "@/lib/decisao";
import type { Falha, ParaAprovar } from "@/lib/decisao-servidor";
import { mensagemAprovacao } from "@/lib/fechamento";
import { diaBr, somarDias } from "@/lib/painel-filtros";
import { Janela } from "../painel/Contatos";
import type { OsPainel } from "../painel/dados";
import type { AprovacaoFeita } from "./dados";
import { abrirJanelaAprovar, aprovarServico } from "./decisao-acoes";
import { Copiar, reais } from "./Partes";

const ESTADO = { cabe: "", aperta: "aperta a oficina", nao: "a oficina não dá conta" };
const numero = (t: string) => (t.trim() ? Number(t.replace(/[R$\s.]/g, "").replace(",", ".")) : 0);

/** Serviço aprovado: valor, pagamento e data numa janela só, lidos do Bling e da programação na hora. Grava no Bling sozinho. */
export function ServicoAprovado({ o, hoje, feriados, salvou, onFechar }: { o: OsPainel; hoje: string; feriados: ReadonlySet<string>; salvou: (a: AprovacaoFeita) => void; onFechar: () => void }) {
  const [j, setJ] = useState<ParaAprovar | Falha | null>(null);
  const [opcao, setOpcao] = useState(""), [condicao, setCondicao] = useState(""), [entrou, setEntrou] = useState<"" | "nada" | "tudo" | "parte">(""), [parte, setParte] = useState(""), [receberEm, setReceberEm] = useState("");
  const [dia, setDia] = useState(""), [obs, setObs] = useState(""), [erro, setErro] = useState(""), [salvando, setSalvando] = useState(false);
  const enviando = useRef(false);
  useEffect(() => {
    let vale = true;
    abrirJanelaAprovar(o.bling_id).catch((): Falha => ({ ok: false, erro: "Sem conexão. Feche e abra de novo." })).then((r) => {
      if (!vale) return;
      setJ(r);
      if (r.ok) { setOpcao(r.opcoes[0]?.id ?? ""); setDia(r.sugerida ?? ""); }
    });
    return () => { vale = false; };
  }, [o.bling_id]);

  const valor = j?.ok ? j.opcoes.find((x) => x.id === opcao)?.valor ?? 0 : 0, resta = j?.ok ? Math.max(0, valor - j.jaPago) : 0;
  const depois = condicao === "Na retirada" || condicao === "Faturado", quanto = depois ? "nada" : entrou;
  const recebido = quanto === "tudo" ? resta : quanto === "parte" ? numero(parte) : 0, aReceber = Math.round((resta - recebido) * 100) / 100;
  const escolhido = j?.ok ? j.dias?.find((d) => d.iso === dia) : undefined;
  const gravar = async () => {
    if (enviando.current || !j?.ok) return;
    if (condicao && !quanto) return setErro("Diga se o dinheiro já entrou.");
    if (quanto === "parte" && !(recebido > 0)) return setErro("Escreva quanto já entrou.");
    const p: PedidoAprovacao = { impressao: j.impressao, opcao, condicao, recebido, receberEm: receberEm || null, dia, obs };
    const c = conferirAprovacao(p, j.opcoes, j.jaPago, hoje, feriados);
    if (!c.ok) return setErro(c.erro);
    enviando.current = true; setSalvando(true); setErro("");
    try {
      const r = await aprovarServico(o.bling_id, p);
      if (r.ok) return salvou(r.a);
      setErro(r.erro);
    } catch { setErro("Sem conexão: não sei se salvou. Atualize a tela antes de tentar de novo."); }
    enviando.current = false; setSalvando(false);
  };
  const botao = (on: boolean, clicar: () => void, texto: React.ReactNode, val: string) => <button type="button" key={val} className={on ? "on" : ""} aria-pressed={on} onClick={() => { setErro(""); clicar(); }} data-val={val}>{texto}</button>;

  return (
    <Janela titulo="Serviço aprovado" sobre={`OS ${o.numero} · ${o.cliente}`} onFechar={onFechar}>
      {!j ? <p role="status">Lendo a OS no Bling e a programação da oficina…</p> : !j.ok ? <p className="pn-verm" role="alert">{j.erro}</p>
        : j.pendencias.length ? (
          <div data-teste="pendencias"><p><strong>Ainda não dá para aprovar. Falta resolver:</strong></p><ul>{j.pendencias.map((p) => <li key={p}>{p}</li>)}</ul><p className="pn-sv">Depois de corrigir, feche e abra esta janela de novo.</p></div>
        ) : (
          <>
            <h3>Por quanto fechou</h3>
            <div className="pn-ops fc-tres" role="group" aria-label="Valor final">{j.opcoes.map((x) => botao(opcao === x.id, () => setOpcao(x.id), <><strong>{reais(x.valor)}</strong><small>{x.titulo}{x.desconto > 0 ? `, ${reais(x.desconto)} a menos` : ""}</small></>, x.id))}</div>
            <p className="pn-sv">{j.jaPago > 0 ? `Já estava pago: ${reais(j.jaPago)}. ` : ""}{j.pagamentoDuvidoso ? "Há uma anotação de pagamento que o sistema não entende: confira no Bling antes de receber. " : ""}Outro valor? Feche e use Desconto ou brinde.</p>
            <h3>Como paga</h3>
            <div className="pn-l fc-op" role="group" aria-label="Como paga">{CONDICOES.map((c) => botao(condicao === c, () => setCondicao(c), c, c))}</div>
            {condicao && !depois && (
              <>
                <h3>O dinheiro já entrou?</h3>
                <div className="pn-l fc-op" role="group" aria-label="O dinheiro já entrou?">{botao(entrou === "tudo", () => setEntrou("tudo"), `Sim, ${reais(resta)}`, "tudo")}{botao(entrou === "parte", () => setEntrou("parte"), "Uma parte", "parte")}{botao(entrou === "nada", () => setEntrou("nada"), "Ainda não", "nada")}
                  {entrou === "parte" && <label>Quanto entrou <input type="text" inputMode="decimal" value={parte} onChange={(e) => { setErro(""); setParte(e.target.value); }} placeholder="0,00" data-teste="parte" /></label>}</div>
                <p className="pn-sv">Só marque que entrou depois de conferir no banco, no caixa ou na maquininha.</p>
              </>
            )}
            {quanto && aReceber > 0 && <p className="fc-op" data-teste="a-receber">Falta receber <strong>{reais(aReceber)}</strong> <label>em <input type="date" value={receberEm || (condicao === "Faturado" ? "" : dia)} min={hoje} max={somarDias(hoje, 365)} onChange={(e) => setReceberEm(e.target.value)} data-teste="receber-em" /></label></p>}
            <h3>Dia da retirada</h3>
            <div className="pn-l fc-op" role="group" aria-label="Dia da retirada">
              {j.dias?.map((d) => botao(dia === d.iso, () => setDia(d.iso), <>{diaBr(d.iso, hoje)}{d.iso === j.sugerida ? <small>sugerido</small> : ESTADO[d.estado] && <small>{ESTADO[d.estado]}</small>}</>, d.iso))}
              <label>Outro dia <input type="date" value={j.dias?.some((d) => d.iso === dia) ? "" : dia} min={somarDias(hoje, 1)} max={somarDias(hoje, 180)} onChange={(e) => setDia(e.target.value)} data-teste="outro-dia" /></label>
            </div>
            {!j.dias && <p className="pn-sv">Sem a programação da oficina agora: confirme o dia com o PCP.</p>}
            {j.faltam == null ? <p className="pn-sv">Não consegui conferir as peças na loja. Confirme com o PCP.</p> : j.faltam.length > 0 && <p className="fc-aviso-data" data-teste="faltam">Sem saldo na loja: {j.faltam.join(", ")}. Combine o dia contando a chegada da peça.</p>}
            {escolhido && escolhido.estado !== "cabe" && <p className="fc-aviso-data" data-teste="aviso-data">{escolhido.estado === "nao" ? "Pela programação de hoje, a máquina não fica pronta até esse dia." : `Com esse dia, ${escolhido.atrasa} ${escolhido.atrasa === 1 ? "outro cliente espera" : "outros clientes esperam"} mais.`} Combine antes com o PCP.</p>}
            <input type="text" className="fc-campo" value={obs} onChange={(e) => setObs(e.target.value)} maxLength={200} placeholder="Observação, se precisar (fica só no sistema)" aria-label="Observação" />
            {dia && <Copiar texto={mensagemAprovacao({ numero: o.numero, maquina: o.maquina, dia, hoje })} rotulo="Copiar mensagem ao cliente" />}
            {erro && <p className="pn-verm" role="alert">{erro}</p>}
            <div className="fc-pe"><small>Grava no Bling o valor, a data e a situação Aprovada, e libera a separação das peças. O estoque não muda.</small><button type="button" className="fc-b ok" disabled={salvando} onClick={gravar} data-teste="confirmar-aprovacao">{salvando ? "Registrando…" : "Confirmar aprovação"}</button></div>
          </>
        )}
    </Janela>
  );
}
