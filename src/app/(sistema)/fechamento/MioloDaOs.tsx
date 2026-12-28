"use client";

import { useState } from "react";
import { CATEGORIAS_FOTO, ehPdf } from "@/lib/atendimento";
import { lerServico } from "@/lib/catalogo-maquinas";
import { semTensao } from "@/lib/exemplos-problemas";
import { momentoDa } from "@/lib/fechamento";
import type { OsPainel } from "../painel/dados";
import { VistaColorida, type DesenhoAberto } from "../revisao-ia/[blingId]/VistaColorida";
import type { OsAberta } from "./acoes";
import { Exemplos } from "./Exemplos";
import { Mandar } from "./Conversa";
import { Desconto, OCombinado } from "./Desconto";
import { CobrarPix } from "./Pix";
import { copiarImagem, imagemParaMandar } from "./imagem";
import { MostrarDesenho } from "./MostrarDesenho";
import { Abas, reais } from "./Partes";

type Aba = "orcamento" | "fotos" | "exemplos" | "vista" | "historico";

/** Orçamento, fotos da máquina do cliente, vista explodida e andamento, sem sair da negociação. */
export function MioloDaOs({ o, dados, mostraValor, gestor, reler, contatos }: { o: OsPainel; dados: OsAberta | null; mostraValor: boolean; gestor: boolean; reler: () => void; /** Os contatos registrados desta OS, no alto do andamento. */ contatos: React.ReactNode }) {
  const [aba, setAba] = useState<Aba>("orcamento"), [desenho, setDesenho] = useState<DesenhoAberto | null>(null), [janela, setJanela] = useState<"" | "pix" | "desconto">("");
  if (!dados) return <div className="fc-miolo"><p role="status">Abrindo a OS…</p></div>;
  if (!dados.ok) return <div className="fc-miolo"><p className="pn-verm" role="alert">{dados.erro}</p></div>;
  const { resumo: r } = dados, fotos = r.fotos.filter((f) => f.categoria !== CATEGORIAS_FOTO.nota_fiscal), pecas = r.itens.filter((i) => i.tipo === "peca");
  return (
    <>
      <Abas rotulo="Partes da OS" atual={aba} mudar={setAba} abas={[["orcamento", "Orçamento"], ["fotos", "Fotos da máquina", fotos.length], ["exemplos", "Exemplos de problemas"], ["vista", "Vista explodida"], ["historico", "Andamento"]]} />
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
            {momentoDa(o) === "negociar" && r.itens.length > 0 && <div className="pn-l fc-cobrar"><button type="button" className="fc-b" onClick={() => setJanela("desconto")} data-teste="desconto">Desconto ou brinde</button><button type="button" className="fc-b" onClick={() => setJanela("pix")} data-teste="cobrar-pix">Cobrar por Pix</button><Mandar rotulo="Mandar o orçamento em PDF" previa={{ arquivo: `Orçamento da OS ${o.numero} em PDF`, ver: `/api/orcamento-pdf/${o.bling_id}` }} preparar={async () => ({ anexo: { pdf: true } })} /></div>}
            {momentoDa(o) === "negociar" && dados.combinado && <OCombinado o={o} x={dados.combinado} mudou={reler} />}
            {janela === "pix" && <CobrarPix o={o} gestor={gestor} onFechar={() => setJanela("")} />}
            {janela === "desconto" && <Desconto o={o} gestor={gestor} salvou={() => { setJanela(""); reler(); }} onFechar={() => setJanela("")} />}
            {r.obs.tecnico.trim() && <><h3>O que o técnico encontrou</h3><p className="fc-texto">{r.obs.tecnico.trim()}</p></>}
            {r.entrada.filter((e) => /^(Defeito|Pedidos|Acess|Condi)/.test(e.rotulo)).map((e, n) => <p key={n} className="fc-texto"><strong>{e.rotulo}:</strong> {e.valor}</p>)}
          </>
        )}
        {aba === "fotos" && (fotos.length ? <div className="fc-fotos">{fotos.map((f) => <Foto key={f.url} f={f} />)}</div> : <p>Esta OS não tem foto no sistema. As fotos entram pela recepção.</p>)}
        {aba === "exemplos" && <Exemplos maquina={r.maquina} modelo={semTensao(lerServico(r.maquina)?.modelo)} gestor={gestor} />}
        {aba === "vista" && (!dados.vistas.length ? <p>Não achei esta máquina na Biblioteca técnica.</p> : (
          <>
            {!dados.vistaCerta && <p className="fc-nota">Não achei a versão exata. Esta é a mais parecida: confira antes de mostrar.</p>}
            <VistaColorida soDesenho versoes={dados.vistas} pecas={pecas.map((p) => ({ codigo: p.codigo ?? "", codigoAtual: null, nome: p.nome ?? "" }))} hunter={[]} onMostrar={setDesenho} />
            {desenho && <MostrarDesenho d={desenho} onFechar={() => setDesenho(null)} />}
          </>
        ))}
        {aba === "historico" && contatos}
        {aba === "historico" && <ol className="fc-and">{r.andamento.map((a, n) => <li key={n}><small>{a.quando}</small> {a.texto}</li>)}</ol>}
      </div>
    </>
  );
}

/** Um toque manda a foto ao cliente; copiar serve para colar em outro lugar. */
function Foto({ f }: { f: { url: string; categoria: string } }) {
  const [estado, setEstado] = useState("");
  if (ehPdf(f.url)) return <figure><a href={f.url} target="_blank" rel="noreferrer">Abrir PDF</a><figcaption>{f.categoria}</figcaption></figure>;
  return (
    <figure data-teste="foto">
      {/* eslint-disable-next-line @next/next/no-img-element -- endereço temporário do armazenamento privado */}
      <a href={f.url} target="_blank" rel="noreferrer"><img src={f.url} alt={f.categoria} /></a>
      <figcaption>{f.categoria}</figcaption>
      <Mandar preparar={async () => ({ anexo: { foto: await imagemParaMandar(f.url), oque: `Foto da máquina: ${f.categoria}` } })} />
      <button type="button" className="fc-b" onClick={() => { setEstado("Copiando…"); copiarImagem(f.url).then(() => setEstado("Copiada. Cole na conversa."), () => setEstado("Não consegui copiar. Abra a foto e baixe.")); }} data-teste="copiar-foto">Copiar foto</button>
      {estado && <small role="status">{estado}</small>}
    </figure>
  );
}
