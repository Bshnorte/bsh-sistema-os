"use client";

import { useEffect, useState, useTransition } from "react";
import { buscarNosInformativos, fichaTecnicaDaVersao, informativosDaVersao } from "@/app/(sistema)/biblioteca/informativos";
import { ROTULO_LIGACAO, ROTULO_TIPO, linkNaPagina, type FichaTecnica, type Informativo, type TrechoAchado } from "@/lib/informativos";

/** Lê os informativos da versão uma vez (para o número no ícone e para o painel). */
export function useInformativos(versaoId: string) {
  const [itens, setItens] = useState<Informativo[] | null>(null);
  const [erro, setErro] = useState("");
  useEffect(() => {
    let vivo = true;
    informativosDaVersao(versaoId)
      .then((r) => { if (!vivo) return; if ("itens" in r) setItens(r.itens); else { setErro(r.erro); setItens([]); } })
      .catch(() => { if (vivo) { setErro("Não consegui ler os informativos agora."); setItens([]); } });
    return () => { vivo = false; };
  }, [versaoId]);
  return { itens, erro };
}

/** Ícone ao lado de "Ampliar" na vista explodida (gestor, 16/12). */
export function BotaoInformativos({ itens, aberto, alternar }: { itens: Informativo[] | null; aberto: boolean; alternar: () => void }) {
  const n = itens?.length ?? 0;
  return (
    <button type="button" className={aberto ? "" : "secundario"} onClick={alternar} data-teste="abrir-informativos"
      title="Manuais, boletins e vídeos deste modelo">
      {aberto ? "✕ Fechar informativos" : `📄 Informativos${itens === null ? "" : ` (${n})`}`}
    </button>
  );
}

/** Mostra o trecho com as palavras buscadas em destaque ([[palavra]] → <mark>). */
function Trecho({ texto }: { texto: string }) {
  const partes = texto.split(/\[\[|\]\]/);
  return <>{partes.map((p, i) => (i % 2 ? <mark key={i}>{p}</mark> : <span key={i}>{p}</span>))}</>;
}

/**
 * Painel na mesma tela, entre o cabeçalho e o desenho: documentos do modelo
 * (abre o PDF oficial em outra aba), busca no texto de todos eles (leva direto
 * à página) e o lugar dos vídeos.
 */
export function PainelInformativos({ itens, erro }: { itens: Informativo[] | null; erro: string }) {
  const [termo, setTermo] = useState("");
  const [achados, setAchados] = useState<TrechoAchado[] | null>(null);
  const [avisoBusca, setAvisoBusca] = useState("");
  const [buscando, iniciar] = useTransition();
  const documentos = (itens ?? []).filter((d) => d.tipo !== "video");
  const videos = (itens ?? []).filter((d) => d.tipo === "video");
  const porId = new Map(documentos.map((d) => [d.id, d]));

  const procurar = () => {
    const t = termo.trim();
    if (t.length < 3) { setAchados(null); setAvisoBusca("Escreva pelo menos 3 letras."); return; }
    setAvisoBusca("");
    iniciar(async () => {
      const r = await buscarNosInformativos(documentos.map((d) => d.id), t);
      if ("achados" in r) setAchados(r.achados); else { setAchados(null); setAvisoBusca(r.erro); }
    });
  };

  if (itens === null) return <div className="info-painel pequeno suave">Procurando informativos…</div>;

  return (
    <div className="info-painel" data-teste="painel-informativos">
      {erro && <p className="mensagem erro">{erro}</p>}
      <div className="info-colunas">
        <div className="info-docs">
          <strong className="pequeno">Documentos do fabricante</strong>
          {documentos.length === 0 && <p className="pequeno suave">Nenhum manual ou boletim ligado a este modelo ainda.</p>}
          <ul>
            {documentos.map((d) => (
              <li key={d.id} data-teste="informativo">
                <a href={d.url} target="_blank" rel="noopener noreferrer" className="info-link">
                  {ROTULO_TIPO[d.tipo]} {d.fabricante}{d.numero ? ` ${d.numero}` : ""}{d.ano ? ` (${d.ano})` : ""}
                </a>
                {d.tipo !== "manual" && <span className="pequeno"> {d.titulo.replace(/^Boletim \w+: /, "")}</span>}
                {d.uso === "interno" && <span className="info-interno pequeno">só uso interno</span>}
                <span className="pequeno suave"> · {d.paginas ? `${d.paginas} págs · ` : ""}{ROTULO_LIGACAO[d.ligacao]}</span>
                {d.observacao && <span className="pequeno suave"> · {d.observacao}</span>}
              </li>
            ))}
          </ul>
          <strong className="pequeno">Vídeos</strong>
          {videos.length === 0 ? (
            <p className="pequeno suave" data-teste="sem-videos">Nenhum vídeo ainda. Aqui vão entrar vídeos do fabricante e da própria loja.</p>
          ) : (
            <ul>
              {videos.map((v) => (
                <li key={v.id}><a href={v.url} target="_blank" rel="noopener noreferrer" className="info-link">▶ {v.titulo}</a>
                  {v.observacao && <span className="pequeno suave"> · {v.observacao}</span>}</li>
              ))}
            </ul>
          )}
        </div>
        <div className="info-busca">
          <div className="info-busca-linha">
            <input type="search" value={termo} onChange={(e) => setTermo(e.target.value)} disabled={!documentos.length}
              onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); procurar(); } }}
              placeholder="Procurar nos manuais (ex.: escovas, lubrificação, embreagem)" aria-label="Procurar nos manuais" />
            <button type="button" className="secundario" onClick={procurar} disabled={buscando || !documentos.length} data-teste="procurar-informativos">
              {buscando ? "Procurando…" : "Procurar"}
            </button>
          </div>
          {avisoBusca && <p className="pequeno aviso-texto">{avisoBusca}</p>}
          {achados && achados.length === 0 && <p className="pequeno suave">Nada encontrado nos manuais deste modelo.</p>}
          {achados && achados.length > 0 && (
            <ul className="info-achados" data-teste="achados-informativos">
              {achados.map((a) => {
                const d = porId.get(a.documentoId);
                return (
                  <li key={`${a.documentoId}-${a.pagina}`}>
                    <a href={d ? linkNaPagina(d.url, a.pagina) : "#"} target="_blank" rel="noopener noreferrer" className="info-link pequeno">
                      {d ? `${d.fabricante}${d.numero ? ` ${d.numero}` : ""}` : a.documentoId}, página {a.pagina}
                    </a>
                    <div className="pequeno"><Trecho texto={a.trecho} /></div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}

/**
 * Atalhos da máquina direto no Atendimento e na OS (gestor, 17/12): sem abrir
 * a vista explodida, mostra "📄 Informativos (N)" (abre o painel ali mesmo) e
 * "📋 Ficha técnica" (abre o manual na página dos dados técnicos).
 * Nada ligado ao modelo: não mostra nada.
 */
export function AtalhosModelo({ versaoId }: { versaoId: string }) {
  const { itens, erro } = useInformativos(versaoId);
  const [aberto, setAberto] = useState(false);
  const [ficha, setFicha] = useState<FichaTecnica | null>(null);
  useEffect(() => {
    let vivo = true;
    fichaTecnicaDaVersao(versaoId)
      .then((r) => { if (vivo) setFicha("ficha" in r ? r.ficha : null); })
      .catch(() => { if (vivo) setFicha(null); });
    return () => { vivo = false; };
  }, [versaoId]);
  if (!itens?.length && !ficha) return null;
  return (
    <>
      <span className="info-atalhos" data-teste="atalhos-modelo">
        {ficha && (
          <a className="botao secundario" href={ficha.url} target="_blank" rel="noopener noreferrer" data-teste="ficha-tecnica"
            title={`${ficha.titulo}, página ${ficha.pagina}${ficha.fabricante === "Makita" ? " (o PDF da Makita pode baixar em vez de abrir)" : ""}`}>
            📋 Ficha técnica
          </a>
        )}
        {!!itens?.length && <BotaoInformativos itens={itens} aberto={aberto} alternar={() => setAberto(!aberto)} />}
      </span>
      {aberto && <div className="info-atalhos-painel"><PainelInformativos itens={itens} erro={erro} /></div>}
    </>
  );
}
