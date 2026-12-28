"use client";

import { useState } from "react";
import { CATEGORIAS_FOTO, ehPdf } from "@/lib/atendimento";
import type { OsPainel } from "../painel/dados";
import { VistaColorida } from "../revisao-ia/[blingId]/VistaColorida";
import type { OsAberta } from "./acoes";
import { Abas, reais } from "./Partes";

type Aba = "orcamento" | "fotos" | "vista" | "historico";

/** Orçamento, fotos da máquina do cliente, vista explodida e andamento, sem sair da negociação. */
export function MioloDaOs({ o, dados, mostraValor }: { o: OsPainel; dados: OsAberta | null; mostraValor: boolean }) {
  const [aba, setAba] = useState<Aba>("orcamento");
  if (!dados) return <div className="fc-miolo"><p role="status">Abrindo a OS…</p></div>;
  if (!dados.ok) return <div className="fc-miolo"><p className="pn-verm" role="alert">{dados.erro}</p></div>;
  const { resumo: r } = dados, fotos = r.fotos.filter((f) => f.categoria !== CATEGORIAS_FOTO.nota_fiscal), pecas = r.itens.filter((i) => i.tipo === "peca");
  return (
    <>
      <Abas rotulo="Partes da OS" atual={aba} mudar={setAba} abas={[["orcamento", "Orçamento"], ["fotos", "Fotos da máquina", fotos.length], ["vista", "Vista explodida"], ["historico", "Andamento"]]} />
      <div className="fc-miolo" data-teste={`miolo-${aba}`}>
        {aba === "orcamento" && (
          <>
            {!r.itens.length ? <p>Nenhum item lançado no Bling ainda.</p> : (
              <table className="fc-itens">
                <thead><tr><th>Item</th><th>Qtd</th>{mostraValor && <th>Valor</th>}</tr></thead>
                <tbody>{r.itens.map((i, n) => <tr key={n}><td>{i.nome ?? i.codigo ?? "Item sem nome"}{i.tipo === "servico" && <small> mão de obra</small>}</td><td>{i.quantidade.toLocaleString("pt-BR")}</td>{mostraValor && <td>{reais(i.quantidade * i.valor_unitario)}</td>}</tr>)}</tbody>
              </table>
            )}
            {mostraValor && (
              <dl className="fc-total">
                {r.desconto && <><dt>Desconto da OS</dt><dd>{r.desconto}</dd></>}
                <dt>Total</dt><dd>{reais(o.grupo === "recusadas" ? r.dados.total : o.valor)}</dd>
                {o.pago > 0 && o.grupo !== "recusadas" && <><dt>Já pago</dt><dd>{reais(o.pago)}</dd><dt>Falta</dt><dd>{reais(o.falta)}</dd></>}
              </dl>
            )}
            {r.obs.tecnico.trim() && <><h3>O que o técnico encontrou</h3><p className="fc-texto">{r.obs.tecnico.trim()}</p></>}
            {r.entrada.filter((e) => /^(Defeito|Pedidos|Acess|Condi)/.test(e.rotulo)).map((e, n) => <p key={n} className="fc-texto"><strong>{e.rotulo}:</strong> {e.valor}</p>)}
          </>
        )}
        {aba === "fotos" && (fotos.length ? <div className="fc-fotos">{fotos.map((f) => <Foto key={f.url} f={f} />)}</div> : <p>Esta OS não tem foto no sistema. As fotos entram pela recepção.</p>)}
        {aba === "vista" && (!dados.vistas.length ? <p>Não achei esta máquina na Biblioteca técnica.</p> : (
          <>
            {!dados.vistaCerta && <p className="fc-nota">Não achei a versão exata. Esta é a mais parecida: confira antes de mostrar.</p>}
            <VistaColorida soDesenho versoes={dados.vistas} pecas={pecas.map((p) => ({ codigo: p.codigo ?? "", codigoAtual: null, nome: p.nome ?? "" }))} hunter={[]} />
          </>
        ))}
        {aba === "historico" && <ol className="fc-and">{r.andamento.map((a, n) => <li key={n}><small>{a.quando}</small> {a.texto}</li>)}</ol>}
      </div>
    </>
  );
}

/** Um toque copia a foto; na conversa do Kommo é só colar. O envio direto vem na etapa da conversa. */
function Foto({ f }: { f: { url: string; categoria: string } }) {
  const [estado, setEstado] = useState("");
  if (ehPdf(f.url)) return <figure><a href={f.url} target="_blank" rel="noreferrer">Abrir PDF</a><figcaption>{f.categoria}</figcaption></figure>;
  return (
    <figure data-teste="foto">
      {/* eslint-disable-next-line @next/next/no-img-element -- endereço temporário do armazenamento privado */}
      <a href={f.url} target="_blank" rel="noreferrer"><img src={f.url} alt={f.categoria} /></a>
      <figcaption>{f.categoria}</figcaption>
      <button type="button" className="fc-b" onClick={() => { setEstado("Copiando…"); copiarFoto(f.url).then(() => setEstado("Copiada. Cole na conversa."), () => setEstado("Não consegui copiar. Abra a foto e baixe.")); }} data-teste="copiar-foto">Copiar foto</button>
      {estado && <small role="status">{estado}</small>}
    </figure>
  );
}
/** A área de transferência só aceita PNG. A promessa vai dentro do item: o Safari exige que a cópia comece no clique. */
async function copiarFoto(url: string): Promise<void> {
  const png = async () => {
    const img = await createImageBitmap(await (await fetch(url)).blob()), escala = Math.min(1, 1600 / Math.max(img.width, img.height));
    const tela = document.createElement("canvas");
    tela.width = Math.round(img.width * escala); tela.height = Math.round(img.height * escala);
    tela.getContext("2d")!.drawImage(img, 0, 0, tela.width, tela.height);
    return new Promise<Blob>((ok, falha) => tela.toBlob((b) => (b ? ok(b) : falha(new Error("sem imagem"))), "image/png"));
  };
  await navigator.clipboard.write([new ClipboardItem({ "image/png": png() })]);
}
