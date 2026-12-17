"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { reais } from "@/lib/atendimento";
import { chaveCodigo } from "@/lib/makita";
import { mudarQuantidade, textoCodigoNovo, textoLista, totaisLista, totalLinha, type ItemLista } from "@/lib/preco-pecas";
import type { BibliotecaAberta, PecaTela } from "@/app/(sistema)/biblioteca/acoes";

/** Chave da peça na lista: o código que vale hoje (o novo, quando a Bosch trocou). */
export const chavePeca = (p: Pick<PecaTela, "codigoFormatado" | "substitutoFormatado">) => chaveCodigo(p.substitutoFormatado ?? p.codigoFormatado);

const tensaoTela = (t: string) => t.replace(/V$/, " V");

/**
 * Lista rápida de preço (Marcus, 16/12/2026): só consulta na hora.
 * Não cria OS, não grava no Bling, não manda mensagem.
 * Quantidade 1 por padrão (− / + num toque), unitário, total da linha e total geral.
 * "Copiar" gera texto para o WhatsApp; "Imprimir" leva o desenho com as peças
 * escolhidas marcadas (só os desenhos que têm peça escolhida) e a lista embaixo.
 */
export default function ListaRapida({
  itens, setItens, comPreco, versao, paginas, pecas,
}: {
  itens: ItemLista[];
  setItens: (f: (l: ItemLista[]) => ItemLista[]) => void;
  comPreco: boolean;
  versao: BibliotecaAberta["versao"];
  paginas: BibliotecaAberta["paginas"];
  pecas: PecaTela[];
}) {
  const [copiado, setCopiado] = useState("");
  const [imprimindo, setImprimindo] = useState<Date | null>(null);
  const titulo = `${versao.modelo} ${tensaoTela(versao.tensao)} (${versao.codigo_formatado || versao.codigo_produto})`;
  const t = totaisLista(itens);

  if (!itens.length) {
    return <p className="lista-rapida vazia pequeno suave" data-teste="lista-rapida-vazia">🧾 Lista rápida: toque nas peças para somar o preço.</p>;
  }

  const copiar = async () => {
    const texto = textoLista(titulo, itens, new Date(), comPreco);
    try {
      await navigator.clipboard.writeText(texto);
      setCopiado("Copiado! Cole no WhatsApp.");
    } catch {
      setCopiado("Não consegui copiar: o navegador bloqueou.");
    }
    setTimeout(() => setCopiado(""), 3000);
  };

  return (
    <div className="lista-rapida" data-teste="lista-rapida">
      <div className="lista-rapida-cabeca">
        <strong>🧾 Lista rápida ({itens.length})</strong>
        <span className="pequeno suave">só consulta</span>
        <span className="lista-rapida-botoes">
          <button type="button" className="secundario" onClick={copiar} data-teste="copiar-lista">Copiar</button>
          <button type="button" className="secundario" onClick={() => setImprimindo(new Date())} data-teste="imprimir-lista">Imprimir</button>
          <button type="button" className="secundario" onClick={() => setItens(() => [])} title="Tirar todas as peças da lista">Limpar</button>
        </span>
      </div>
      {copiado && <p className="pequeno ok-texto">{copiado}</p>}
      <table className="lista-rapida-tabela">
        <tbody>
          {itens.map((i) => (
            <tr key={i.chave} data-teste="item-lista">
              <td>
                {i.nome}
                <br />
                <span className="pequeno suave">{i.codigo} · pos. {i.posicao}</span>
                {i.preco?.codigoNovo && <><br /><span className="pequeno suave">{textoCodigoNovo(i.preco.codigoNovo)}</span></>}
              </td>
              <td className="nowrap qtd">
                <button type="button" className="mini" aria-label="Menos um" onClick={() => setItens((l) => mudarQuantidade(l, i.chave, -1))} disabled={i.quantidade <= 1}>−</button>
                <span className="qtd-num">{i.quantidade}</span>
                <button type="button" className="mini" aria-label="Mais um" onClick={() => setItens((l) => mudarQuantidade(l, i.chave, 1))}>+</button>
              </td>
              {comPreco && (
                <td className="nowrap num">
                  {i.preco?.valor == null ? (
                    <span className="suave pequeno">{i.preco ? "sem preço" : "…"}</span>
                  ) : (
                    <>
                      <strong>{reais(totalLinha(i))}</strong>
                      {i.preco.selo === "estimado" && <span className="selo-preco estimado">estimado</span>}
                      {i.quantidade > 1 && <><br /><span className="pequeno suave">{reais(i.preco.valor)} cada</span></>}
                    </>
                  )}
                </td>
              )}
              <td>
                <button type="button" className="mini" aria-label="Tirar da lista" title="Tirar da lista" onClick={() => setItens((l) => l.filter((x) => x.chave !== i.chave))}>✕</button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {comPreco && (
        <p className="lista-rapida-total" data-teste="total-lista">
          Total <strong>{reais(t.total)}</strong>
          {(t.estimados > 0 || t.semPreco > 0) && (
            <span className="pequeno suave">
              {t.estimados > 0 && ` · inclui ${t.estimados} estimado(s)`}
              {t.semPreco > 0 && ` · ${t.semPreco} sem preço fora do total`}
            </span>
          )}
        </p>
      )}
      {imprimindo && (
        <Impressao quando={imprimindo} titulo={titulo} itens={itens} comPreco={comPreco} paginas={paginas} pecas={pecas} versao={versao} fechar={() => setImprimindo(null)} />
      )}
    </div>
  );
}

/** Folha de impressão: desenho(s) com as peças escolhidas marcadas e a lista embaixo. */
function Impressao({ quando, titulo, itens, comPreco, paginas, pecas, versao, fechar }: {
  quando: Date; titulo: string; itens: ItemLista[]; comPreco: boolean;
  paginas: BibliotecaAberta["paginas"]; pecas: PecaTela[]; versao: BibliotecaAberta["versao"]; fechar: () => void;
}) {
  const folha = useRef<HTMLDivElement>(null);
  const chaves = new Set(itens.map((i) => i.chave));
  const marcadas = pecas.filter((p) => p.caixa && chaves.has(chavePeca(p)));
  const comPeca = paginas.filter((pg) => pg.url && marcadas.some((p) => p.pagina === pg.pagina));
  const t = totaisLista(itens);
  const aoFechar = useRef(fechar);
  useEffect(() => { aoFechar.current = fechar; });

  // Uma vez só: espera os desenhos e abre a janela de impressão do navegador.
  useEffect(() => {
    let vivo = true;
    const depois = () => aoFechar.current();
    window.addEventListener("afterprint", depois, { once: true });
    // Espera os desenhos carregarem antes de abrir a janela de impressão.
    const imgs = [...(folha.current?.querySelectorAll("img") ?? [])];
    Promise.all(imgs.map((im) => (im.complete ? null : new Promise((ok) => { im.onload = ok; im.onerror = ok; })))).then(() => {
      if (vivo) setTimeout(() => window.print(), 50);
    });
    return () => { vivo = false; window.removeEventListener("afterprint", depois); };
  }, []);

  const data = quando.toLocaleString("pt-BR", { timeZone: "America/Manaus", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
  return createPortal(
    <div className="folha-impressao" ref={folha}>
      <div className="folha-cabeca">
        <strong>Lista de peças · {titulo}</strong>
        <span>{versao.fabricante} · {data} · só consulta, não é orçamento</span>
      </div>
      {comPeca.map((pg) => (
        <div key={pg.pagina} className="folha-desenho" style={{ maxWidth: `${(22 * pg.largura) / pg.altura}cm` }}>
          {/* eslint-disable-next-line @next/next/no-img-element -- endereço temporário do armazenamento privado */}
          <img src={pg.url!} alt={`Vista explodida, desenho ${pg.pagina}`} />
          {marcadas.filter((p) => p.pagina === pg.pagina).map((p, n) => {
            const [x1, y1, x2, y2] = p.caixa!;
            return (
              <span key={`${p.pagina}-${p.ordem}-${n}`} className="folha-marca" style={{
                left: `${(x1 / pg.largura) * 100}%`, top: `${(y1 / pg.altura) * 100}%`,
                width: `${(Math.max(x2 - x1, 8) / pg.largura) * 100}%`, height: `${(Math.max(y2 - y1, 8) / pg.altura) * 100}%`,
              }} />
            );
          })}
          {comPeca.length > 1 && <span className="folha-pagina">Desenho {pg.pagina}</span>}
        </div>
      ))}
      <table className="folha-tabela">
        <thead>
          <tr><th>Pos.</th><th>Código</th><th>Peça</th><th>Qtd</th>{comPreco && <><th>Unitário</th><th>Total</th></>}</tr>
        </thead>
        <tbody>
          {itens.map((i) => (
            <tr key={i.chave}>
              <td>{i.posicao}</td>
              <td>{i.codigo}{i.preco?.codigoNovo && <><br /><small>{textoCodigoNovo(i.preco.codigoNovo)}</small></>}</td>
              <td>{i.nome}</td>
              <td>{i.quantidade}</td>
              {comPreco && (
                <>
                  <td>{i.preco?.valor == null ? "sem preço" : `${reais(i.preco.valor)}${i.preco.selo === "estimado" ? " *" : ""}`}</td>
                  <td>{totalLinha(i) === null ? "" : reais(totalLinha(i))}</td>
                </>
              )}
            </tr>
          ))}
        </tbody>
        {comPreco && (
          <tfoot>
            <tr><td colSpan={5}>Total</td><td>{reais(t.total)}</td></tr>
          </tfoot>
        )}
      </table>
      {comPreco && t.estimados > 0 && <p className="folha-nota">* valor estimado, a confirmar.</p>}
      {comPreco && t.semPreco > 0 && <p className="folha-nota">{t.semPreco} peça(s) sem preço, fora do total.</p>}
    </div>,
    document.body,
  );
}
