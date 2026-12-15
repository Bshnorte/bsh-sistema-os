"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { compararPosicao, type VersaoResumo } from "@/lib/biblioteca";
import { abrirBiblioteca, type BibliotecaAberta } from "@/app/(sistema)/biblioteca/acoes";
import { reais } from "@/lib/atendimento";

export type Achado = { certas: VersaoResumo[]; parecidas: VersaoResumo[]; porCodigo: boolean };

const tensaoTela = (t: string) => t.replace(/V$/, " V");
const rotuloVersao = (v: VersaoResumo) => `${v.modelo} ${tensaoTela(v.tensao)} (${v.codigo_formatado || v.codigo_produto})`;

/**
 * Botão "Biblioteca técnica" da máquina (gestor, 15/12): ligado à versão
 * certa pelo modelo + tensão (ou pelo código da plaqueta). Abre ali mesmo,
 * sem sair da tela: desenho à esquerda, lista de peças à direita.
 */
export default function BibliotecaTecnica({ achado, buscando = false, mostrarVazio = true }: { achado: Achado | null; buscando?: boolean; mostrarVazio?: boolean }) {
  const [escolhida, setAberta] = useState<string | null>(null);
  const opcoes = achado ? (achado.certas.length ? achado.certas : achado.parecidas) : [];
  const certeza = Boolean(achado && achado.certas.length === 1);
  // Máquina mudou e a versão aberta não serve mais: fica fechada.
  const aberta = escolhida && opcoes.some((o) => o.id === escolhida) ? escolhida : null;

  if (!achado || opcoes.length === 0) {
    if (!mostrarVazio || !achado) return buscando ? <p className="biblio-linha pequeno suave">Biblioteca técnica: procurando…</p> : null;
    return (
      <p className="biblio-linha pequeno suave" data-teste="biblioteca-sem-versao">
        📘 Biblioteca técnica: este modelo ainda não está na biblioteca (piloto com GBH 2-24 D e GWS 850).
      </p>
    );
  }

  return (
    <div className="biblio" data-teste="biblioteca-tecnica">
      <div className="biblio-linha">
        <span className="biblio-titulo">📘 Biblioteca técnica</span>
        {!certeza && (
          <span className="pequeno aviso-texto">
            {achado.certas.length > 1 ? "mais de uma versão: " : "confira a plaqueta: "}
          </span>
        )}
        {opcoes.map((v) => (
          <button key={v.id} type="button" className={`secundario biblio-botao${aberta === v.id ? " ativo" : ""}`}
            onClick={() => setAberta(aberta === v.id ? null : v.id)} data-teste="abrir-biblioteca">
            {aberta === v.id ? "✕ Fechar " : ""}{rotuloVersao(v)}
          </button>
        ))}
        {achado.porCodigo && <span className="pequeno suave">ligada pelo código da plaqueta</span>}
      </div>
      {aberta && <VistaExplodida key={aberta} versaoId={aberta} />}
    </div>
  );
}

function VistaExplodida({ versaoId }: { versaoId: string }) {
  const [dados, setDados] = useState<BibliotecaAberta | null>(null);
  const [erro, setErro] = useState("");
  const [carregando, iniciar] = useTransition();
  const [pagina, setPagina] = useState(1);
  const [marcada, setMarcada] = useState<string | null>(null);
  const [filtro, setFiltro] = useState("");
  // Ampliar (gestor, 15/12): tela cheia com zoom no desenho e lista maior.
  const [grande, setGrande] = useState(false);
  const [zoom, setZoom] = useState(1);
  const ampliar = (v: boolean) => { setGrande(v); setZoom(1); };
  useEffect(() => {
    if (!grande) return;
    const tecla = (e: KeyboardEvent) => { if (e.key === "Escape") ampliar(false); };
    document.addEventListener("keydown", tecla);
    const antes = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.removeEventListener("keydown", tecla); document.body.style.overflow = antes; };
  }, [grande]);
  const lista = useRef<HTMLDivElement>(null);

  useEffect(() => {
    iniciar(async () => {
      const r = await abrirBiblioteca(versaoId);
      if ("pecas" in r) {
        setDados(r);
        setPagina(r.paginas[0]?.pagina ?? 1);
      } else setErro(r.erro);
    });
  }, [versaoId]);

  useEffect(() => {
    if (!marcada || !lista.current) return;
    lista.current.querySelector<HTMLElement>(`[data-chave="${marcada}"]`)?.scrollIntoView({ block: "nearest" });
    // Desenho ampliado: leva o número marcado para o meio da área visível.
    lista.current.closest(".biblio-painel")?.querySelector<HTMLElement>(".biblio-ponto.marcado")?.scrollIntoView({ block: "center", inline: "center" });
  }, [marcada, zoom, pagina]);

  if (erro) return <p className="mensagem erro">{erro}</p>;
  if (!dados) return <p className="pequeno suave">{carregando ? "Abrindo a biblioteca…" : ""}</p>;

  const desenho = dados.paginas.find((p) => p.pagina === pagina) ?? dados.paginas[0];
  const termo = filtro.trim().toLowerCase();
  const pecas = dados.pecas.filter((p) =>
    termo
      ? `${p.posicao} ${p.codigo} ${p.codigoFormatado} ${p.nome} ${p.substitutoFormatado ?? ""}`.toLowerCase().includes(termo)
      : p.pagina === desenho?.pagina,
  ).sort((a, b) => a.pagina - b.pagina || compararPosicao(a.posicao, b.posicao) || a.ordem - b.ordem);
  const chave = (p: { pagina: number; ordem: number }) => `${p.pagina}-${p.ordem}`;
  const marcar = (p: { pagina: number; ordem: number }) => {
    setMarcada(chave(p));
    setPagina(p.pagina);
  };
  const coletado = new Date(dados.versao.coletado_em).toLocaleDateString("pt-BR", { timeZone: "America/Manaus" });

  return (
    <div className={`biblio-painel${grande ? " grande" : ""}`} data-teste="vista-explodida">
      <div className="biblio-cabeca pequeno">
        <strong>{dados.versao.modelo}</strong> · {tensaoTela(dados.versao.tensao)} · código {dados.versao.codigo_formatado} · {dados.versao.pais}
        <span className="suave"> · copiado do site da Bosch em {coletado} (consulta interna)</span>
        <span className="biblio-acoes">
          {grande && (
            <span className="biblio-zoom" role="group" aria-label="Zoom do desenho">
              <button type="button" className="secundario" onClick={() => setZoom((z) => Math.max(1, Math.round((z - 0.5) * 10) / 10))} disabled={zoom <= 1} aria-label="Diminuir">−</button>
              <span className="pequeno">{Math.round(zoom * 100)}%</span>
              <button type="button" className="secundario" onClick={() => setZoom((z) => Math.min(4, z + 0.5))} disabled={zoom >= 4} aria-label="Aumentar">+</button>
              {zoom > 1 && <button type="button" className="secundario" onClick={() => setZoom(1)}>Caber na tela</button>}
            </span>
          )}
          <button type="button" className={grande ? "" : "secundario"} onClick={() => ampliar(!grande)} data-teste="ampliar-biblioteca">
            {grande ? "✕ Fechar tela cheia" : "⛶ Ampliar"}
          </button>
        </span>
        {dados.paginas.length > 1 && (
          <span className="biblio-paginas">
            {dados.paginas.map((p) => (
              <button key={p.pagina} type="button" className={`secundario${p.pagina === desenho?.pagina ? " ativo" : ""}`}
                onClick={() => { setPagina(p.pagina); setFiltro(""); }}>
                Desenho {p.pagina}
              </button>
            ))}
          </span>
        )}
      </div>
      <div className="biblio-corpo">
        <div className="biblio-desenho">
          {desenho?.url ? (
            <div className="biblio-quadro" style={!grande ? undefined : zoom === 1
              // Tela cheia sem zoom: o desenho inteiro cabe na altura da tela.
              ? { width: `min(100%, calc((100vh - 7rem) * ${desenho.largura / desenho.altura}))`, margin: "0 auto" }
              : { width: `${zoom * 100}%` }}>
              {/* eslint-disable-next-line @next/next/no-img-element -- endereço temporário do armazenamento privado */}
              <img src={desenho.url} alt={`Vista explodida ${dados.versao.modelo}, desenho ${desenho.pagina}`} width={desenho.largura} height={desenho.altura} />
              {dados.pecas.filter((p) => p.pagina === desenho.pagina && p.caixa).map((p) => {
                const [x1, y1, x2, y2] = p.caixa!;
                return (
                  <button key={chave(p)} type="button" title={`${p.posicao} · ${p.nome}`}
                    className={`biblio-ponto${marcada === chave(p) ? " marcado" : ""}`}
                    style={{
                      left: `${(x1 / desenho.largura) * 100}%`, top: `${(y1 / desenho.altura) * 100}%`,
                      width: `${(Math.max(x2 - x1, 8) / desenho.largura) * 100}%`, height: `${(Math.max(y2 - y1, 8) / desenho.altura) * 100}%`,
                    }}
                    onClick={() => marcar(p)} aria-label={`Posição ${p.posicao}: ${p.nome}`} />
                );
              })}
            </div>
          ) : (
            <p className="mensagem aviso">Desenho não disponível agora.</p>
          )}
        </div>
        <div className="biblio-lista">
          <input type="search" placeholder="Procurar peça (nome, código ou posição)" value={filtro} aria-label="Procurar peça"
            onChange={(e) => setFiltro(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") e.preventDefault(); }} />
          <div className="biblio-tabela" ref={lista}>
            <table>
              <thead>
                <tr><th>Pos.</th><th>Código</th><th>Peça</th><th>Qtd</th>{dados.verPreco && <th title="Preço sugerido no site da Bosch: só referência">Ref. Bosch</th>}</tr>
              </thead>
              <tbody>
                {pecas.map((p) => (
                  <tr key={chave(p)} data-chave={chave(p)} className={marcada === chave(p) ? "marcada" : undefined} onClick={() => marcar(p)}>
                    <td>{p.posicao}</td>
                    <td className="nowrap">
                      {p.substitutoFormatado ? <><strong>{p.substitutoFormatado}</strong><br /><span className="suave pequeno">era {p.codigoFormatado}</span></> : p.codigoFormatado}
                    </td>
                    <td>{p.nome}{p.observacao && <span className="suave pequeno"> · {p.observacao}</span>}{termo && dados.paginas.length > 1 && <span className="suave pequeno"> · desenho {p.pagina}</span>}</td>
                    <td>{p.quantidade ?? ""}</td>
                    {dados.verPreco && <td className="nowrap suave">{p.precoReferencia === null ? "" : reais(p.precoReferencia)}</td>}
                  </tr>
                ))}
                {pecas.length === 0 && <tr><td colSpan={5} className="suave">Nenhuma peça encontrada.</td></tr>}
              </tbody>
            </table>
          </div>
          <p className="pequeno suave">{dados.pecas.length} peças. Toque num número do desenho ou numa linha para marcar.{dados.verPreco && " Ref. Bosch = preço sugerido no site, só referência (não é o nosso preço)."}</p>
        </div>
      </div>
    </div>
  );
}
