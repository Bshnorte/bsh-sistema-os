"use client";

import { useRef, useState } from "react";
import { lerQuantidade, SEM_LOCAL, textoQtd, type Item, type Painel, type Posicao } from "@/lib/inventario";
import { Janela } from "../pcp/ui";
import { mandar, novaOperacao, SEM_REDE } from "./ajuda";
import type { Avisar } from "./Inventario";

/** Peça fora do lugar: volta para a casa dela (e a contagem de lá é acertada) ou é contada aqui mesmo. */
export function Devolver({ item: x, pos, painel, fechar, feito, avisar }: { item: Item; pos: Posicao; painel: Painel; fechar: () => void; feito: () => Promise<void>; avisar: Avisar }) {
  const casa = painel.posicoes.find((p) => p.id === x.pos && p.t !== "sem_local" && p.id !== pos.id);
  const [modo, setModo] = useState<"devolver" | "aqui">(casa || x.pos === pos.id || x.cont.qtd != null ? "devolver" : "aqui");
  const [qtd, setQtd] = useState(""), [destino, setDestino] = useState(casa ? String(casa.id) : ""), [motivo, setMotivo] = useState("Encontrado fora do lugar");
  const [contada, setContada] = useState<"" | "sim" | "nao">(""), [ocupado, setOcupado] = useState(false);
  const op = useRef<{ chave: string; id: string } | null>(null);
  const q = lerQuantidade(qtd), d = painel.posicoes.find((p) => p.id === Number(destino)), jaTem = x.cont.qtd ?? 0;
  const falta = !q ? "Diga a quantidade." : modo === "aqui" ? "" : !d ? "Escolha o lugar certo." : jaTem > 0 && !contada ? "Diga se já estavam contadas." : contada === "sim" && q > jaTem ? `Só há ${textoQtd(jaTem)} contadas em ${pos.l}.` : "";
  const enviar = async () => {
    if (falta || !q) return;
    const corpo = modo === "aqui" ? { acao: "contar", pos: pos.id, produto: x.id, qtd: q + jaTem, versao: x.cont.versao }
      : { acao: "devolver", pos: pos.id, produto: x.id, destino: d!.id, qtd: q, contada: jaTem > 0 && contada === "sim", motivo };
    // Tentar de novo o mesmo pedido leva o mesmo id: o banco não registra duas vezes.
    const chave = JSON.stringify(corpo);
    if (op.current?.chave !== chave) op.current = { chave, id: novaOperacao() };
    setOcupado(true);
    try {
      const r = await mandar({ ...corpo, op: op.current.id });
      if (r.erro) { avisar(r.erro, true); setOcupado(false); return; }
      avisar(modo === "aqui" ? `${x.sku}: ${textoQtd(q + jaTem)} contadas em ${pos.l}.` : r.status === "pendente" ? `${textoQtd(q)} de ${x.sku} para ${d!.l}. ${d!.l} ainda não foi contada: elas entram na contagem de lá.` : `${textoQtd(q)} de ${x.sku} somadas em ${d!.l}.`);
      await feito();
    } catch { avisar(`${SEM_REDE} Pode tocar de novo, não grava duas vezes.`, true); setOcupado(false); }
  };
  return (
    <Janela titulo={`${x.sku || "Sem código"} em ${pos.l}`} fechar={fechar}>
      <p>{x.nome}</p>
      <p className="of-s">{x.casa && x.casa !== SEM_LOCAL ? `Endereço no Bling: ${x.casa}.` : "Sem endereço válido no Bling."}</p>
      <div className="inv-form">
        <label>Quantas unidades<input inputMode="decimal" autoFocus autoComplete="off" value={qtd} onChange={(e) => setQtd(e.target.value)} data-teste="dev-qtd" /></label>
        <fieldset><legend>O que você fez com elas</legend>
          <label className="inv-caixa"><input type="radio" name="modo" checked={modo === "devolver"} onChange={() => setModo("devolver")} data-teste="dev-devolver" /> Levei para o lugar certo</label>
          <label className="inv-caixa"><input type="radio" name="modo" checked={modo === "aqui"} onChange={() => setModo("aqui")} data-teste="dev-aqui" /> Ficam aqui em {pos.l}{jaTem > 0 && ` (somar às ${textoQtd(jaTem)} já contadas)`}</label>
        </fieldset>
        {modo === "devolver" && <>
          <label>Lugar certo<select value={destino} onChange={(e) => setDestino(e.target.value)} data-teste="dev-destino"><option value="">Escolha</option>{painel.posicoes.filter((p) => p.id !== pos.id && p.t !== "sem_local").map((p) => <option key={p.id} value={p.id}>{p.l}{p.id === casa?.id ? " (endereço no Bling)" : ""}</option>)}</select></label>
          {d && <p className="of-s" data-teste="dev-explica">{d.s === "concluida" ? `${d.l} já foi concluída: a contagem de lá sobe sozinha e ela continua concluída.` : `${d.l} ainda não foi fechada. Se este produto ainda não foi contado lá, as peças entram na contagem de lá, sem somar duas vezes.`}</p>}
          {jaTem > 0 && <fieldset><legend>{pos.l} tem {textoQtd(jaTem)} contadas deste produto. Estas já estavam nessa conta?</legend>
            <label className="inv-caixa"><input type="radio" name="contada" checked={contada === "sim"} onChange={() => setContada("sim")} data-teste="dev-contada-sim" /> Sim, desconte daqui</label>
            <label className="inv-caixa"><input type="radio" name="contada" checked={contada === "nao"} onChange={() => setContada("nao")} data-teste="dev-contada-nao" /> Não, eu achei depois</label></fieldset>}
          <label>Motivo<input value={motivo} maxLength={300} onChange={(e) => setMotivo(e.target.value)} /></label>
        </>}
      </div>
      <div className="of-acoes"><button type="button" className="of-b p" disabled={ocupado || Boolean(falta)} onClick={() => void enviar()} data-teste="dev-gravar">{ocupado ? "Gravando…" : "Gravar"}</button><button type="button" className="of-b" onClick={fechar}>Voltar</button>{falta && qtd && <span className="of-s">{falta}</span>}</div>
    </Janela>
  );
}
