"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import VisorDesenho from "@/componentes/VisorDesenho";
import { VistaExplodida } from "@/componentes/BibliotecaTecnica";
import { abrirBiblioteca, type BibliotecaAberta } from "@/app/(sistema)/biblioteca/acoes";
import { casarVista, marcadasPorPagina, type PecaDaOs } from "@/lib/vista-revisao";

// Vista explodida colorida na revisão (gestor, 20/12/2026, pedaço 1 da seção 6.2 do documento
// mestre): vermelho = peça pedida pelo técnico; contorno verde = Hunter possível. Só leitura,
// sem IA. Peça sem posição confiável no desenho fica na lista como pendência, sem marcar.

/** O desenho que está na tela, com as peças da OS marcadas, para mostrar ao cliente (Central de Fechamento). */
export type DesenhoAberto = { url: string; largura: number; altura: number; nome: string; caixas: [number, number, number, number][] };
type Versao = { id: string; nome: string; etiqueta: string | null };

/** `soDesenho`: tela do técnico, sem a vista completa (que mostra preços). `onMostrar`: põe o botão "Mostrar ao cliente". */
export function VistaColorida({ versoes, pecas, hunter, soDesenho = false, onMostrar }: { versoes: Versao[]; pecas: PecaDaOs[]; hunter: string[]; soDesenho?: boolean; onMostrar?: (d: DesenhoAberto) => void }) {
  const [escolhida, setEscolhida] = useState(versoes[0]?.id ?? "");
  // Escolher peças (gestor, 22/12/2026, OS 95084): a vista colorida só marca as peças da OS; para tocar em
  // qualquer peça do desenho (procurar, ver código, lista rápida com preço) abre a vista completa da Biblioteca.
  const [completa, setCompleta] = useState(false);
  return (
    <>
      {escolhida && !soDesenho && (
        <p className="pequeno">
          <button type="button" className={completa ? "" : "secundario"} onClick={() => setCompleta(!completa)} data-teste="vista-completa">
            {completa ? "↩ Voltar à vista colorida (peças da OS)" : "🔎 Escolher peças no desenho (vista completa)"}
          </button>
        </p>
      )}
      {versoes.length > 1 && (
        <p className="biblio-paginas pequeno" data-teste="vista-versoes">
          Versões possíveis:{" "}
          {versoes.map((v) => (
            <button key={v.id} type="button" className={`secundario${v.id === escolhida ? " ativo" : ""}`} onClick={() => setEscolhida(v.id)}>
              {v.nome}{v.etiqueta === "mais_recente" ? " (mais recente)" : v.etiqueta === "mais_antiga" ? " (mais antiga)" : ""}
            </button>
          ))}
        </p>
      )}
      {escolhida && completa && <VistaExplodida key={`c-${escolhida}`} versaoId={escolhida} />}
      {escolhida && !completa && <VistaDaVersao key={escolhida} versaoId={escolhida} versaoNome={versoes.find((v) => v.id === escolhida)?.nome ?? ""} pecas={pecas} hunter={hunter} onMostrar={onMostrar} />}
    </>
  );
}

function VistaDaVersao({ versaoId, versaoNome, pecas, hunter, onMostrar }: { versaoId: string; versaoNome: string; pecas: PecaDaOs[]; hunter: string[]; onMostrar?: (d: DesenhoAberto) => void }) {
  const [dados, setDados] = useState<BibliotecaAberta | null>(null);
  const [erro, setErro] = useState("");
  const [carregando, iniciar] = useTransition();
  const [pagina, setPagina] = useState<number | null>(null);
  const [foco, setFoco] = useState<{ x: number; y: number; chave: string } | null>(null);
  const [grande, setGrande] = useState(false);

  useEffect(() => {
    iniciar(async () => {
      const r = await abrirBiblioteca(versaoId);
      if ("pecas" in r) setDados(r); else setErro(r.erro);
    });
  }, [versaoId]);

  const casado = useMemo(() => (dados ? casarVista(dados.pecas, pecas, hunter) : null), [dados, pecas, hunter]);
  const porPagina = useMemo(() => (dados && casado ? marcadasPorPagina(dados.pecas, casado.marcas) : new Map<number, number>()), [dados, casado]);

  if (erro) return <p className="mensagem aviso">Vista explodida não abriu: {erro}</p>;
  if (!dados || !casado) return <p className="suave pequeno">{carregando ? "Abrindo a vista explodida…" : ""}</p>;

  // Abre na página com mais peças marcadas.
  const primeira = [...porPagina.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? dados.paginas[0]?.pagina ?? 1;
  const pag = pagina ?? primeira;
  const desenho = dados.paginas.find((p) => p.pagina === pag) ?? dados.paginas[0];
  const irPara = (pg: number, posicao: string) => {
    setPagina(pg);
    const ponto = dados.pecas.find((v) => v.pagina === pg && v.posicao === posicao && v.caixa);
    if (ponto?.caixa) setFoco({ x: (ponto.caixa[0] + ponto.caixa[2]) / 2, y: (ponto.caixa[1] + ponto.caixa[3]) / 2, chave: `${pg}-${ponto.ordem}-${foco?.chave.endsWith("a") ? "b" : "a"}` });
  };
  const mostrar = (d: { pagina: number; url: string; largura: number; altura: number }) => onMostrar?.({
    url: d.url, largura: d.largura, altura: d.altura, nome: versaoNome,
    caixas: dados.pecas.flatMap((v) => (v.pagina === d.pagina && v.caixa && casado.marcas.has(`${v.pagina}-${v.ordem}`) ? [v.caixa] : [])),
  });
  const marcadas = casado.pecas.filter((p) => p.situacao === "marcada").length;

  return (
    <div className={`biblio-painel vista-colorida${grande ? " grande" : ""}`} data-teste="vista-colorida">
      <div className="biblio-cabeca pequeno">
        <strong>{versaoNome}</strong> · {marcadas} de {casado.pecas.length} peças da OS marcadas no desenho
        <span className="biblio-acoes">
          {onMostrar && desenho?.url && !grande && <button type="button" onClick={() => mostrar({ ...desenho, url: desenho.url! })} data-teste="mostrar-desenho">Mostrar ao cliente</button>}
          <button type="button" className={grande ? "" : "secundario"} onClick={() => setGrande(!grande)}>{grande ? "✕ Fechar tela cheia" : "⛶ Ampliar"}</button>
        </span>
        {dados.paginas.length > 1 && (
          <span className="biblio-paginas">
            {dados.paginas.map((p) => (
              <button key={p.pagina} type="button" className={`secundario${p.pagina === desenho?.pagina ? " ativo" : ""}`} onClick={() => setPagina(p.pagina)}>
                Desenho {p.pagina}{porPagina.get(p.pagina) ? ` (${porPagina.get(p.pagina)})` : ""}
              </button>
            ))}
          </span>
        )}
      </div>
      <div className="biblio-corpo">
        <div className="biblio-desenho">
          {desenho?.url ? (
            <VisorDesenho key={desenho.pagina} desenho={{ largura: desenho.largura, altura: desenho.altura }} telaCheia={grande} foco={foco}>
              {/* eslint-disable-next-line @next/next/no-img-element -- endereço temporário do armazenamento privado */}
              <img src={desenho.url} alt={`Vista explodida ${versaoNome}, desenho ${desenho.pagina}`} width={desenho.largura} height={desenho.altura} draggable={false} />
              {dados.pecas.filter((v) => v.pagina === desenho.pagina && v.caixa && casado.marcas.has(`${v.pagina}-${v.ordem}`)).map((v) => {
                const m = casado.marcas.get(`${v.pagina}-${v.ordem}`)!;
                const [x1, y1, x2, y2] = v.caixa!;
                return (
                  <span key={`${v.pagina}-${v.ordem}`} title={`${v.posicao} · ${v.nome}${m.hunter ? " · Hunter possível" : ""}`}
                    className={`vc-marca${m.hunter ? " hunter" : ""}`}
                    style={{
                      left: `${(x1 / desenho.largura) * 100}%`, top: `${(y1 / desenho.altura) * 100}%`,
                      width: `${(Math.max(x2 - x1, 8) / desenho.largura) * 100}%`, height: `${(Math.max(y2 - y1, 8) / desenho.altura) * 100}%`,
                    }} />
                );
              })}
            </VisorDesenho>
          ) : <p className="mensagem aviso">Desenho não disponível agora.</p>}
          <p className="vc-legenda pequeno">
            <span><i className="vc-marca exemplo" /> Pedida pelo técnico</span>
            <span><i className="vc-marca hunter exemplo" /> Pedida e com Hunter possível</span>
          </p>
        </div>
        <div className="biblio-lista">
          <div className="biblio-tabela">
            <table data-teste="vista-colorida-pecas">
              <thead><tr><th>Peça da OS</th><th>No desenho</th></tr></thead>
              <tbody>
                {casado.pecas.map((p, i) => (
                  <tr key={i} className={p.situacao === "marcada" ? undefined : "vc-pendente"}>
                    <td>{p.nome}<br /><span className="suave pequeno">{p.codigo || "(sem código)"}{p.hunter ? " · Hunter possível" : ""}</span></td>
                    <td>
                      {p.situacao === "marcada"
                        ? p.posicoes.map((x) => (
                          <button key={`${x.pagina}-${x.posicao}`} type="button" className="botao-link" onClick={() => irPara(x.pagina, x.posicao)}>
                            {dados.paginas.length > 1 ? `D${x.pagina} · ` : ""}nº {x.posicao}
                          </button>
                        ))
                        : <span className="aviso-texto pequeno">{p.situacao === "sem_posicao" ? "na lista da vista, sem posição no desenho" : "sem correspondência confiável nesta vista"}</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="pequeno suave">Toque no número para ir até a peça. Só marca quando o código bate com a vista desta versão; nada é marcado por aproximação.</p>
        </div>
      </div>
    </div>
  );
}
