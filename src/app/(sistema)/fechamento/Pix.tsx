"use client";

import { useEffect, useState } from "react";
import type { PixDaOs } from "@/lib/cobranca-servidor";
import { Janela } from "../painel/Contatos";
import type { OsPainel } from "../painel/dados";
import { prepararPix, salvarChavePix } from "./cobranca-acoes";
import { Mandar } from "./Conversa";
import { Copiar, reais } from "./Partes";

/** Pix copia e cola com o valor da OS: mostra antes, e sai em duas mensagens, para o cliente copiar só o código (gestor, 11/12). */
export function CobrarPix({ o, gestor, onFechar }: { o: OsPainel; gestor: boolean; onFechar: () => void }) {
  const [p, setP] = useState<PixDaOs | null>(null), [vez, setVez] = useState(0), [trocar, setTrocar] = useState(false);
  useEffect(() => {
    let vale = true;
    prepararPix(o.bling_id).catch((): PixDaOs => ({ ok: false, erro: "Sem conexão. Feche e abra de novo." })).then((r) => { if (vale) setP(r); });
    return () => { vale = false; };
  }, [o.bling_id, vez]);
  const pronto = () => { setTrocar(false); setP(null); setVez((v) => v + 1); };
  return (
    <Janela titulo="Cobrar por Pix" sobre={`OS ${o.numero} · ${o.cliente}`} onFechar={onFechar}>
      {!p ? <p role="status">Lendo a OS no Bling…</p> : trocar || (!p.ok && p.semChave && gestor) ? <Chave atual={p.ok ? p.recebe : null} pronto={pronto} />
        : !p.ok ? <p className="pn-verm" role="alert">{p.erro}</p> : (
        <>
          <p className="fc-pix" data-teste="pix-valor"><strong>{reais(p.valor)}</strong>{p.brinde && !p.pago ? `, com brinde: ${p.brinde}.` : p.cheio != null && p.cheio > p.valor ? ` por 24 horas. Na retirada, ${reais(p.cheio)}.` : p.pago > 0 ? `, o que falta. Já pago: ${reais(p.pago)}.` : ""}</p>
          <p>Vai para {p.recebe.nome}, chave {p.recebe.chave}. {gestor && <button type="button" className="fc-link" onClick={() => setTrocar(true)} data-teste="trocar-chave">Trocar a chave</button>}</p>
          <Copiar texto={p.texto} rotulo="Copiar texto" />
          <Copiar texto={p.codigo} rotulo="Copiar código" />
          <div className="fc-pe"><small>O sistema não sabe quando o Pix cai: confira no banco antes de aprovar.</small><Mandar rotulo="Mandar o texto e o código" previa={{ textos: [p.texto, p.codigo] }} preparar={async () => ({ anexo: { pix: p.valor } })} /></div>
        </>
      )}
    </Janela>
  );
}

function Chave({ atual, pronto }: { atual: { chave: string; nome: string; cidade: string } | null; pronto: () => void }) {
  const [c, setC] = useState(atual ?? { chave: "", nome: "", cidade: "Manaus" }), [erro, setErro] = useState(""), [salvando, setSalvando] = useState(false);
  const salvar = async (e: React.FormEvent) => {
    e.preventDefault();
    setSalvando(true); setErro("");
    const r = await salvarChavePix(c).catch(() => ({ ok: false as const, erro: "Sem conexão. Tente de novo." }));
    setSalvando(false);
    if (r.ok) pronto(); else setErro(r.erro);
  };
  return (
    <form onSubmit={salvar} data-teste="chave-pix">
      <p>Coloque a chave Pix da loja uma vez. Todo Pix desta tela vai para ela, e só o gestor muda.</p>
      {([["chave", "Chave Pix (celular com +55)"], ["nome", "Nome de quem recebe"], ["cidade", "Cidade"]] as const).map(([k, t]) => <label key={k}>{t}<input type="text" className="fc-campo" value={c[k]} onChange={(e) => setC({ ...c, [k]: e.target.value })} autoComplete="off" name={k} /></label>)}
      {erro && <p className="pn-verm" role="alert">{erro}</p>}
      <div className="fc-pe"><button type="submit" className="fc-b ok" disabled={salvando}>{salvando ? "Salvando…" : "Salvar a chave"}</button></div>
    </form>
  );
}
