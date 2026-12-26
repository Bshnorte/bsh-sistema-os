"use client";

import { useEffect, useMemo, useRef, useState, useTransition, type ReactNode } from "react";
import ListaRapida, { chavePeca } from "./ListaRapida";
import { alternarItem, type ItemLista, type PrecoPeca } from "@/lib/preco-pecas";
import EstoqueLivre from "./EstoqueLivre";
import VisorDesenho from "./VisorDesenho";
import { AtalhosModelo, BotaoInformativos, PainelInformativos, useInformativos } from "./Informativos";
import { ETIQUETAS, compararPosicao, versaoPadrao, type VersaoResumo } from "@/lib/biblioteca";
import { abrirBiblioteca, escolherVersaoDaMaquina, fotosDasVersoes, precosDaVista, type BibliotecaAberta, type PecaTela } from "@/app/(sistema)/biblioteca/acoes";
import { reais } from "@/lib/atendimento";

export type Achado = { certas: VersaoResumo[]; parecidas: VersaoResumo[]; porCodigo: boolean; maquinaId?: string | null; escolhida?: string | null };

const tensaoTela = (t: string) => t.replace(/V$/, " V");
const rotuloVersao = (v: VersaoResumo) => `${v.modelo} ${tensaoTela(v.tensao)} (${v.codigo_formatado || v.codigo_produto})`;

/**
 * Botão "Biblioteca técnica" da máquina (gestor, 15/12): ligado à versão
 * certa pelo modelo + tensão (ou pelo código da plaqueta). Abre ali mesmo,
 * sem sair da tela: desenho à esquerda, lista de peças à direita.
 * Mais de uma versão (plaqueta apagada): cartões com etiqueta e foto para
 * comparar; a mais recente já vem marcada e a troca é um toque (na máquina
 * gravada fica na linha do tempo, com quem e quando).
 */
export default function BibliotecaTecnica({ achado, buscando = false, mostrarVazio = true }: { achado: Achado | null; buscando?: boolean; mostrarVazio?: boolean }) {
  const [escolhida, setAberta] = useState<string | null>(null);
  const opcoes = useMemo(() => (achado ? (achado.certas.length ? achado.certas : achado.parecidas) : []), [achado]);
  const certeza = Boolean(achado && achado.certas.length === 1);
  // Máquina mudou e a versão aberta não serve mais: fica fechada.
  const aberta = escolhida && opcoes.some((o) => o.id === escolhida) ? escolhida : null;
  const varias = opcoes.length > 1;

  // Versão marcada para esta máquina (escolha da pessoa > gravada > mais recente).
  const [marcadaAgora, setMarcadaAgora] = useState<string | null>(null);
  const marcada = marcadaAgora && opcoes.some((o) => o.id === marcadaAgora) ? marcadaAgora : versaoPadrao(opcoes, achado?.escolhida);
  // Versão dos atalhos: a única, ou a marcada quando há mais de uma.
  const versaoAtalhos = varias ? marcada : opcoes[0]?.id ?? null;
  const [aviso, setAviso] = useState("");
  const [gravando, iniciarGravar] = useTransition();
  const [fotos, setFotos] = useState<Record<string, string>>({});
  const [fotoGrande, setFotoGrande] = useState<string | null>(null);
  const chaveFotos = opcoes.filter((o) => o.foto_caminho).map((o) => o.id).join(",");
  useEffect(() => {
    if (!chaveFotos) return;
    let vivo = true;
    fotosDasVersoes(chaveFotos.split(",")).then((f) => { if (vivo) setFotos(f); }).catch(() => {});
    return () => { vivo = false; };
  }, [chaveFotos]);

  const escolher = (id: string) => {
    if (id === marcada) return;
    setMarcadaAgora(id);
    setAviso("");
    if (achado?.maquinaId) {
      const maquinaId = achado.maquinaId;
      iniciarGravar(async () => {
        const r = await escolherVersaoDaMaquina(maquinaId, id);
        setAviso(r.erro ?? "Versão gravada nesta máquina.");
      });
    }
  };

  if (!achado || opcoes.length === 0) {
    if (!mostrarVazio || !achado) return buscando ? <p className="biblio-linha pequeno suave">Biblioteca técnica: procurando…</p> : null;
    return (
      <p className="biblio-linha pequeno suave" data-teste="biblioteca-sem-versao">
        📘 Biblioteca técnica: este modelo ainda não está na biblioteca.
      </p>
    );
  }

  return (
    <div className="biblio" data-teste="biblioteca-tecnica">
      <div className="biblio-linha">
        <span className="biblio-titulo">📘 Biblioteca técnica</span>
        {!certeza && (
          <span className="pequeno aviso-texto">
            {achado.certas.length > 1 ? "mais de uma versão: compare a etiqueta e a foto" : "confira a plaqueta: "}
          </span>
        )}
        {!varias && opcoes.map((v) => fotos[v.id] && (
          // eslint-disable-next-line @next/next/no-img-element -- endereço temporário do armazenamento privado
          <img key={`foto-${v.id}`} src={fotos[v.id]} alt={`Foto de referência ${rotuloVersao(v)}`} className="biblio-foto mini"
            onClick={() => setFotoGrande(fotos[v.id])} title="Ver a foto maior" data-teste="foto-versao-unica" />
        ))}
        {!varias && opcoes.map((v) => (
          <button key={v.id} type="button" className={`secundario biblio-botao${aberta === v.id ? " ativo" : ""}`}
            onClick={() => setAberta(aberta === v.id ? null : v.id)} data-teste="abrir-biblioteca">
            {aberta === v.id ? "✕ Fechar " : ""}{rotuloVersao(v)}
          </button>
        ))}
        {achado.porCodigo && <span className="pequeno suave">ligada pelo código da plaqueta</span>}
        {/* Informativos e ficha técnica sem abrir a vista (gestor, 17/12); some com a vista aberta (ela tem o seu). */}
        {versaoAtalhos && !aberta && <AtalhosModelo key={versaoAtalhos} versaoId={versaoAtalhos} />}
      </div>
      {varias && (
        <div className="biblio-versoes" role="radiogroup" aria-label="Versão da máquina" data-teste="versoes-biblioteca">
          {opcoes.map((v) => (
            <div key={v.id} role="radio" aria-checked={marcada === v.id} tabIndex={0}
              className={`biblio-versao${marcada === v.id ? " escolhida" : ""}`}
              onClick={() => escolher(v.id)} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); escolher(v.id); } }}
              data-teste="versao-biblioteca">
              {fotos[v.id] ? (
                // eslint-disable-next-line @next/next/no-img-element -- endereço temporário do armazenamento privado
                <img src={fotos[v.id]} alt={`Foto de referência ${rotuloVersao(v)}`} className="biblio-foto"
                  onClick={(e) => { e.stopPropagation(); setFotoGrande(fotos[v.id]); }} title="Ver a foto maior" />
              ) : (
                <span className="biblio-foto vazia">sem foto</span>
              )}
              <span className="biblio-versao-texto">
                {v.etiqueta && ETIQUETAS[v.etiqueta] && <span className={`biblio-etiqueta ${v.etiqueta}`}>{ETIQUETAS[v.etiqueta]}</span>}
                <strong>{v.modelo} {tensaoTela(v.tensao)}</strong>
                <span className="pequeno suave">{v.codigo_formatado || v.codigo_produto}</span>
                {marcada === v.id && <span className="pequeno ok-texto">✓ é esta</span>}
              </span>
              <button type="button" className={`secundario biblio-botao${aberta === v.id ? " ativo" : ""}`} data-teste="abrir-biblioteca"
                onClick={(e) => { e.stopPropagation(); escolher(v.id); setAberta(aberta === v.id ? null : v.id); }}>
                {aberta === v.id ? "✕ Fechar" : "Abrir vista"}
              </button>
            </div>
          ))}
          {(gravando || aviso) && <span className="pequeno suave">{gravando ? "Gravando…" : aviso}</span>}
        </div>
      )}
      {fotoGrande && (
        <div className="biblio-foto-tela" onClick={() => setFotoGrande(null)} role="dialog" aria-label="Foto de referência">
          {/* eslint-disable-next-line @next/next/no-img-element -- endereço temporário do armazenamento privado */}
          <img src={fotoGrande} alt="Foto de referência ampliada" />
          <span className="pequeno">Toque para fechar</span>
        </div>
      )}
      {aberta && <VistaExplodida key={aberta} versaoId={aberta} />}
    </div>
  );
}

/** Rola a caixa para deixar o item no centro dela (só a caixa, nunca a página). */
function centralizar(caixa: HTMLElement, item: HTMLElement) {
  const c = caixa.getBoundingClientRect();
  const i = item.getBoundingClientRect();
  caixa.scrollBy({
    top: i.top + i.height / 2 - (c.top + c.height / 2),
    left: i.left + i.width / 2 - (c.left + c.width / 2),
    behavior: "smooth",
  });
}

/**
 * Controle de fora (cotação rápida, 21/12): quem usa a vista decide o que está
 * escolhido e o preço de cada peça. Sem controle, a vista usa a própria lista rápida.
 */
export type ControleVista = {
  escolhidas: Set<string>;
  alternar: (p: PecaTela, versao: BibliotecaAberta["versao"]) => void;
  precoCelula: (p: PecaTela) => ReactNode;
  /** Texto ao passar o mouse no número do desenho (valor e estoque). */
  dica?: (p: PecaTela) => string;
  aviso?: string;
};

export function VistaExplodida({ versaoId, controle }: { versaoId: string; controle?: ControleVista }) {
  const [dados, setDados] = useState<BibliotecaAberta | null>(null);
  const [erro, setErro] = useState("");
  const [carregando, iniciar] = useTransition();
  const [pagina, setPagina] = useState(1);
  const [marcada, setMarcada] = useState<string | null>(null);
  const [filtro, setFiltro] = useState("");
  // Ampliar (gestor, 15/12): tela cheia com o desenho e a lista maiores.
  // O zoom e o arraste ficam no VisorDesenho (funciona dentro e fora da tela cheia).
  const [grande, setGrande] = useState(false);
  const ampliar = (v: boolean) => setGrande(v);
  useEffect(() => {
    if (!grande) return;
    const tecla = (e: KeyboardEvent) => { if (e.key === "Escape") ampliar(false); };
    document.addEventListener("keydown", tecla);
    const antes = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.removeEventListener("keydown", tecla); document.body.style.overflow = antes; };
  }, [grande]);
  const lista = useRef<HTMLDivElement>(null);
  // Lista rápida de preço (Marcus, 16/12): clicar põe em destaque e na lista; clicar de novo tira.
  const [escolhidas, setEscolhidas] = useState<ItemLista[]>([]);
  const [precos, setPrecos] = useState<Record<string, PrecoPeca> | null>(null);
  const [avisoPreco, setAvisoPreco] = useState("");
  // Informativos (gestor, 16/12): manuais e vídeos do modelo, ao lado da vista.
  const informativos = useInformativos(versaoId);
  const [verInfo, setVerInfo] = useState(false);

  useEffect(() => {
    iniciar(async () => {
      const r = await abrirBiblioteca(versaoId);
      if ("pecas" in r) {
        setDados(r);
        setPagina(r.paginas[0]?.pagina ?? 1);
        // Preço vem depois (Bling ao vivo), para o desenho abrir logo.
        if (r.verPreco && !controle) {
          precosDaVista(versaoId)
            .then((p) => { if ("precos" in p) { setPrecos(p.precos); setAvisoPreco(p.avisoBling ?? ""); } else setAvisoPreco(p.erro); })
            .catch(() => setAvisoPreco("Não consegui calcular os preços agora."));
        }
      } else setErro(r.erro);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- controle só decide na abertura
  }, [versaoId]);

  useEffect(() => {
    if (!marcada || !lista.current) return;
    // Peça marcada no MEIO da lista (gestor, 15/12), rolando só a própria
    // caixa (a página não pula). No desenho, o visor leva até a peça.
    const tabela = lista.current;
    const linha = tabela.querySelector<HTMLElement>(`[data-chave="${marcada}"]`);
    if (linha) centralizar(tabela, linha);
  }, [marcada, pagina]);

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
  const naLista = controle ? controle.escolhidas : new Set(escolhidas.map((i) => i.chave));
  const alternar = (p: PecaTela) => {
    const k = chavePeca(p);
    if (naLista.has(k)) {
      if (marcada && dados.pecas.some((q) => chave(q) === marcada && chavePeca(q) === k)) setMarcada(null);
    } else marcar(p);
    if (controle) { controle.alternar(p, dados.versao); return; }
    setEscolhidas((l) => alternarItem(l, { chave: k, codigo: p.substitutoFormatado ?? p.codigoFormatado, nome: p.substitutoNome || p.nome, posicao: p.posicao, preco: null }));
  };
  const precoDe = (p: PecaTela) => (precos ? precos[chavePeca(p)] ?? null : null);
  // Centro da peça marcada no desenho (para o visor ir até ela se estiver fora da vista).
  const pecaMarcada = marcada ? dados.pecas.find((p) => chave(p) === marcada && p.pagina === desenho?.pagina && p.caixa) : undefined;
  const foco = pecaMarcada?.caixa
    ? { x: (pecaMarcada.caixa[0] + pecaMarcada.caixa[2]) / 2, y: (pecaMarcada.caixa[1] + pecaMarcada.caixa[3]) / 2, chave: marcada! }
    : null;
  // Coluna de preço de referência só quando o site do fabricante traz preço (a Makita não traz).
  const comPreco = dados.verPreco;
  const coletado = new Date(dados.versao.coletado_em).toLocaleDateString("pt-BR", { timeZone: "America/Manaus" });

  return (
    <div className={`biblio-painel${grande ? " grande" : ""}`} data-teste="vista-explodida">
      <div className="biblio-cabeca pequeno">
        <strong>{dados.versao.modelo}</strong> · {tensaoTela(dados.versao.tensao)} · código {dados.versao.codigo_formatado} · {dados.versao.pais}
        <span className="suave"> · copiado do site da {dados.versao.fabricante} em {coletado} (consulta interna)</span>
        <span className="biblio-acoes">
          <BotaoInformativos itens={informativos.itens} aberto={verInfo} alternar={() => setVerInfo(!verInfo)} />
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
      {verInfo && <PainelInformativos itens={informativos.itens} erro={informativos.erro} />}
      <div className="biblio-corpo">
        <div className="biblio-desenho">
          {desenho?.url ? (
            <VisorDesenho key={desenho.pagina} desenho={{ largura: desenho.largura, altura: desenho.altura }} telaCheia={grande} foco={foco}>
              {/* eslint-disable-next-line @next/next/no-img-element -- endereço temporário do armazenamento privado */}
              <img src={desenho.url} alt={`Vista explodida ${dados.versao.modelo}, desenho ${desenho.pagina}`} width={desenho.largura} height={desenho.altura} draggable={false} />
              {dados.pecas.filter((p) => p.pagina === desenho.pagina && p.caixa).map((p) => {
                const [x1, y1, x2, y2] = p.caixa!;
                return (
                  <button key={chave(p)} type="button" title={`${p.posicao} · ${p.nome}${controle?.dica ? ` · ${controle.dica(p)}` : ""}`}
                    className={`biblio-ponto${naLista.has(chavePeca(p)) ? " marcado" : ""}`}
                    style={{
                      left: `${(x1 / desenho.largura) * 100}%`, top: `${(y1 / desenho.altura) * 100}%`,
                      width: `${(Math.max(x2 - x1, 8) / desenho.largura) * 100}%`, height: `${(Math.max(y2 - y1, 8) / desenho.altura) * 100}%`,
                    }}
                    onClick={() => alternar(p)} aria-label={`Posição ${p.posicao}: ${p.nome}`} aria-pressed={naLista.has(chavePeca(p))} />
                );
              })}
            </VisorDesenho>
          ) : (
            <p className="mensagem aviso">Desenho não disponível agora.</p>
          )}
          {/* Comparar com outra máquina/versão (gestor, 15/12): sem IA, sem preço. */}
        </div>
        <div className="biblio-lista">
          <input type="search" placeholder="Procurar peça (nome, código ou posição)" value={filtro} aria-label="Procurar peça"
            onChange={(e) => setFiltro(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") e.preventDefault(); }} />
          <div className="biblio-tabela" ref={lista}>
            <table>
              <thead>
                <tr><th>Pos.</th><th>Código</th><th>Peça</th><th>Qtd</th>{comPreco && <th title="Preço do Bling; sem cadastro, estimado pela regra">Preço</th>}</tr>
              </thead>
              <tbody>
                {pecas.map((p) => (
                  <tr key={chave(p)} data-chave={chave(p)} className={naLista.has(chavePeca(p)) ? "marcada" : undefined} onClick={() => alternar(p)}>
                    <td>{p.posicao}</td>
                    <td className="nowrap">
                      {p.substitutoFormatado ? <><strong>{p.substitutoFormatado}</strong><br /><span className="suave pequeno">era {p.codigoFormatado}</span></> : p.codigoFormatado}
                    </td>
                    <td>{p.nome}{p.observacao && <span className="suave pequeno"> · {p.observacao}</span>}{termo && dados.paginas.length > 1 && <span className="suave pequeno"> · desenho {p.pagina}</span>}</td>
                    <td>{p.quantidade ?? ""}</td>
                    {comPreco && controle && <td className="nowrap">{controle.precoCelula(p)}</td>}
                    {comPreco && !controle && <td className="nowrap"><CelulaPreco codigo={precoDe(p)?.codigoBling || chavePeca(p)} preco={precoDe(p)} carregando={!precos && !avisoPreco} site={p.precoReferencia} fabricante={dados.versao.fabricante} /></td>}
                  </tr>
                ))}
                {pecas.length === 0 && <tr><td colSpan={5} className="suave">Nenhuma peça encontrada.</td></tr>}
              </tbody>
            </table>
          </div>
          <p className="pequeno suave">{dados.pecas.length} peças. Toque num número do desenho ou numa linha para pôr na lista; toque de novo para tirar.{(controle ? controle.aviso : avisoPreco) && <span className="aviso-texto"> {controle ? controle.aviso : avisoPreco}</span>}</p>
          {!controle && <ListaRapida
            itens={escolhidas.map((i) => ({ ...i, preco: precos ? precos[i.chave] ?? null : null }))}
            setItens={setEscolhidas}
            comPreco={comPreco}
            versao={dados.versao}
            paginas={dados.paginas}
            pecas={dados.pecas}
          />}
        </div>
      </div>
    </div>
  );
}

/** Preço da peça na tabela: valor + selo; a conta da regra fica ao lado, discreta. */
function CelulaPreco({ codigo, preco, carregando, site, fabricante }: { codigo: string; preco: PrecoPeca | null; carregando: boolean; site: number | null; fabricante: string }) {
  if (carregando) return <span className="suave pequeno">…</span>;
  const dica = site !== null ? `Preço sugerido no site da ${fabricante}: ${reais(site)} (só referência)` : undefined;
  if (!preco || preco.selo === "sem") return <span className="suave pequeno" title={dica}>sem preço{preco?.saldo != null && <> · <EstoqueLivre codigo={codigo} saldo={preco.saldo} rotulo="saldo" /></>}</span>;
  return (
    <span title={dica}>
      {reais(preco.valor)} <span className={`selo-preco ${preco.selo}`}>{preco.selo === "bling" ? "Bling" : "estimado"}</span>
      {preco.referencia !== null && preco.referencia !== preco.valor && <span className="ref-preco"> calc. {reais(preco.referencia)}</span>}
      {preco.saldo !== null && <span className="ref-preco"> · <EstoqueLivre codigo={codigo} saldo={preco.saldo} rotulo="saldo" /></span>}
    </span>
  );
}
