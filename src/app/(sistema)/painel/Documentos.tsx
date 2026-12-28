"use client";

import { useEffect, useState, useTransition } from "react";
import { lerDocumento, type Documento } from "./documentos";
import BotaoEtiqueta from "../etiqueta/BotaoEtiqueta";
import { BotaoResumo } from "../resumo/ResumoOS";
import OrcamentoPdf from "./OrcamentoPdf";
import { ehPdf } from "@/lib/atendimento";

const reais = (v: number | null | undefined) =>
  v == null ? "—" : v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const dataBr = (d: string | null) => (d ? d.slice(0, 10).split("-").reverse().join("/") : "—");

type Props = {
  blingId: number;
  numero: string;
  docs: { obs: boolean; tecnico: boolean; nf: boolean; ia?: "verde" | "amarelo" | "vermelho" | null; sacola?: { n: number | null } };
  pago: number;
  falta: number | null;
  conferir: boolean;
  grupo: string[];
};

/** Coluna Documentos: cada ícone abre o documento por cima do painel, sem sair da página. */
export default function Documentos({ blingId, numero, docs, pago, falta, conferir, grupo }: Props) {
  const [aberto, setAberto] = useState<string | null>(null);
  const [doc, setDoc] = useState<Documento | null>(null);
  const [carregando, iniciar] = useTransition();

  const abrir = (tipo: string) => {
    setAberto(tipo);
    setDoc(null);
    iniciar(async () => setDoc(await lerDocumento(blingId, tipo)));
  };
  const fechar = () => setAberto(null);
  useEffect(() => {
    if (!aberto) return;
    const tecla = (e: KeyboardEvent) => e.key === "Escape" && setAberto(null);
    window.addEventListener("keydown", tecla);
    return () => window.removeEventListener("keydown", tecla);
  }, [aberto]);

  return (
    <span className="documentos" data-teste="documentos">
      <BotaoResumo blingId={blingId} numero={numero} />
      <button type="button" title="Orçamento" onClick={() => abrir("orcamento")} data-teste="doc-orcamento">📄</button>
      {docs.obs && <button type="button" title="Observações internas" onClick={() => abrir("obs")} data-teste="doc-obs">📝</button>}
      {docs.tecnico && <button type="button" title="Observação do técnico" onClick={() => abrir("tecnico")} data-teste="doc-tecnico">🔧</button>}
      {docs.nf && <button type="button" title="Nota fiscal da máquina e garantia" onClick={() => abrir("nf")} data-teste="doc-nf">🧾</button>}
      {/* Sacola de peças (gestor, 27/12/2026): só consulta; quem põe e tira peça é o PCP. */}
      {docs.sacola && (
        <button type="button" className="doc-sacola" onClick={() => abrir("sacola")} data-teste="doc-sacola"
          title={docs.sacola.n != null ? `Sacola S${docs.sacola.n}: peças separadas` : "Peças separadas (já foram para a oficina)"}>
          <span aria-hidden="true">🛍️</span>{docs.sacola.n != null && <b>S{docs.sacola.n}</b>}
        </button>
      )}
      {/* Revisão da IA (17/12/2026): abre o relatório da OS (cor da última revisão no título). */}
      <a href={`/revisao-ia/${blingId}`} className={docs.ia ? `ia-${docs.ia}` : "apagado"} title={docs.ia ? `Relatório IA (${docs.ia})` : "Relatório IA (ainda sem revisão: abre para revisar)"} data-teste="doc-ia">🤖</a>
      <BotaoEtiqueta blingId={blingId} numero={numero} compacto />
      <OrcamentoPdf blingId={blingId} numero={numero} />

      {aberto && (
        <div className="sobreposto" role="dialog" aria-modal="true" aria-label={`Documento da OS ${numero}`} onClick={fechar}>
          <div className="janela" onClick={(e) => e.stopPropagation()} data-teste="janela-documento">
            <button type="button" className="fechar" onClick={fechar} aria-label="Fechar">✕</button>
            {carregando || !doc ? (
              <p className="suave">Atualizando do Bling…</p>
            ) : doc.tipo === "erro" ? (
              <p className="mensagem aviso">{doc.mensagem}</p>
            ) : doc.tipo === "orcamento" ? (
              <Orcamento doc={doc} pago={pago} falta={falta} conferir={conferir} grupo={grupo} />
            ) : doc.tipo === "sacola" ? (
              <Sacola doc={doc} />
            ) : doc.tipo === "nf" ? (
              <>
                <h2>OS {doc.numero} · Nota fiscal e garantia</h2>
                <p>Atendimento {doc.atendimento} · NF {doc.nota || "não informada"}</p>
                <p>
                  Garantia de fábrica: {doc.garantia ? `${doc.garantia === "bosch" ? "Bosch" : "Makita"}${doc.linha ? ` (${doc.linha})` : ""}` : "não"}
                  {doc.compra ? ` · compra em ${dataBr(doc.compra)}` : ""}
                </p>
                <div className="fotos-doc">
                  {doc.fotos.length === 0 && <p className="suave">Sem foto da nota fiscal.</p>}
                  {doc.fotos.map((u) => ehPdf(u)
                    ? <a key={u} href={u} target="_blank" rel="noreferrer" className="botao secundario">📄 Abrir nota em PDF</a>
                    // eslint-disable-next-line @next/next/no-img-element
                    : <img key={u} src={u} alt="Foto da nota fiscal" />)}
                </div>
              </>
            ) : (
              <>
                <h2>OS {doc.numero} · {doc.tipo === "obs" ? "Observações internas" : "Observação do técnico"}</h2>
                {doc.aviso && <p className="suave pequeno texto-atencao" data-teste="aviso-releitura">{doc.aviso}</p>}
                <pre className="texto-doc">{doc.texto || "(vazio)"}</pre>
              </>
            )}
          </div>
        </div>
      )}
    </span>
  );
}

function Sacola({ doc }: { doc: Extract<Documento, { tipo: "sacola" }> }) {
  const { sacola, dentro, faltam } = doc.dados;
  const lista = (l: typeof dentro, teste: string) => (
    <table className="tabela-orcamento" data-teste={teste}>
      <thead><tr><th>Peça</th><th className="num">Qtd</th><th>{l === dentro ? "De onde veio" : "Situação"}</th></tr></thead>
      <tbody>
        {l.map((p) => (
          <tr key={p.chave}><td><span className="suave pequeno">{p.codigo || "sem código"}</span><br />{p.nome}</td><td className="num">{p.qtd}</td><td>{p.detalhe}</td></tr>
        ))}
      </tbody>
    </table>
  );
  return (
    <>
      <h2>OS {doc.numero} · {sacola != null ? `Sacola S${sacola}` : "Peças separadas"}</h2>
      {doc.aviso && <p className="suave pequeno texto-atencao" data-teste="aviso-releitura">{doc.aviso}</p>}
      {sacola == null && dentro.length > 0 && <p className="suave pequeno">As peças já foram para a oficina e o número da sacola ficou livre.</p>}
      <h3>{sacola != null ? "Na sacola" : "Separadas para esta OS"}</h3>
      {dentro.length ? lista(dentro, "sacola-dentro") : <p className="suave">Nenhuma peça na sacola agora.</p>}
      {faltam.length > 0 && <><h3>Faltam</h3>{lista(faltam, "sacola-faltam")}</>}
      <p className="suave pequeno">Só consulta. Quem põe e tira peça da sacola é o PCP.</p>
    </>
  );
}

function Orcamento({ doc, pago, falta, conferir, grupo }: { doc: Extract<Documento, { tipo: "orcamento" }> } & Omit<Props, "blingId" | "numero" | "docs">) {
  const desc = doc.desconto as { valor?: number; unidade?: string } | null;
  const linhas = doc.itens;
  return (
    <>
      <h2>OS {doc.numero} · Orçamento</h2>
      {doc.aviso && <p className="suave pequeno texto-atencao" data-teste="aviso-releitura">{doc.aviso}</p>}
      <p className="suave pequeno">
        Entrada {dataBr(doc.data)} · {doc.situacao ?? "—"} · montado pelo painel com os dados do Bling
      </p>
      {doc.equipamento && <p><strong>Máquina:</strong> {doc.equipamento.split(/\r?\n/)[0]}</p>}
      {doc.problema && <p><strong>Defeito:</strong> {doc.problema}</p>}
      {linhas.length === 0 ? (
        <p className="suave">Sem peças ou serviços lançados na OS.</p>
      ) : (
        <table className="tabela-orcamento">
          <thead>
            <tr><th>Item</th><th className="num">Qtd</th><th className="num">Unitário</th><th className="num">Total</th></tr>
          </thead>
          <tbody>
            {linhas.map((i, k) => (
              <tr key={k}>
                <td>
                  <span className="suave pequeno">{i.tipo === "servico" ? "Serviço" : "Peça"}{i.codigo ? ` · ${i.codigo}` : ""}</span>
                  <br />
                  {i.nome}
                  {i.desconto > 0 && <span className="suave pequeno"> · desconto {i.desconto}</span>}
                </td>
                <td className="num">{i.quantidade.toLocaleString("pt-BR")}</td>
                <td className="num">{reais(i.valor_unitario)}</td>
                <td className="num">{reais(i.quantidade * i.valor_unitario)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <dl className="totais-orcamento">
        {desc?.valor ? <><dt>Desconto</dt><dd>{desc.unidade === "PERCENTUAL" || desc.unidade === "%" ? `${desc.valor}%` : reais(Number(desc.valor))}</dd></> : null}
        <dt>Total da OS</dt><dd><strong>{reais(doc.total)}</strong></dd>
        <dt>Pago (Observações internas)</dt><dd>{reais(pago)}{grupo.length > 1 ? ` · rateado entre ${grupo.map((g) => `OS ${g}`).join(", ")}` : ""}</dd>
        <dt>Falta receber</dt><dd><strong>{reais(falta)}</strong></dd>
      </dl>
      {conferir && <p className="mensagem aviso pequeno">Conferir pagamento: as observações falam em pagamento sem um valor &quot;PG R$&quot; ou &quot;PAGOU R$&quot; claro.</p>}
    </>
  );
}
