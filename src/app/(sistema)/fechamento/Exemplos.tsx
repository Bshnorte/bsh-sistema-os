"use client";

import { useEffect, useRef, useState } from "react";
import { conferirArquivo, conferirExemplo, legendaDoExemplo, separarExemplos, type Exemplo } from "@/lib/exemplos-problemas";
import { Janela } from "../painel/Contatos";
import { lerExemplos, liberarExemplo, prepararArquivo, salvarExemplo, tirarExemplo } from "./exemplos-acoes";
import { Mandar } from "./Conversa";
import { copiarImagem } from "./imagem";

/** Fotos e vídeos de problemas comuns, de outras máquinas. Separado das fotos da máquina do cliente (gestor, 27/12). */
export function Exemplos({ maquina, modelo, gestor }: { maquina: string; modelo: string; gestor: boolean }) {
  const [lista, setLista] = useState<Exemplo[] | null | undefined>(undefined), [falhou, setFalhou] = useState(false);
  const [versao, setVersao] = useState(0), [novo, setNovo] = useState(false), [erro, setErro] = useState("");
  useEffect(() => {
    let vale = true;
    lerExemplos().then((l) => vale && setLista(l), () => vale && setFalhou(true));
    return () => { vale = false; };
  }, [versao]);
  if (falhou) return <p className="pn-verm" role="alert">Sem conexão. Abra a aba de novo.</p>;
  if (lista === undefined) return <p role="status">Abrindo os exemplos…</p>;
  if (lista === null) return <p data-teste="exemplos-sem-sql">Os exemplos aparecem depois de rodar no banco o SQL dos exemplos (exemplos_problemas).</p>;
  const { desta, outros } = separarExemplos(lista, maquina);
  const agir = async (acao: () => Promise<{ erro?: string }>) => { setErro(""); const r = await acao().catch(() => ({ erro: "Sem conexão. Tente de novo." })); if (r.erro) setErro(r.erro); setVersao((v) => v + 1); };
  const cartoes = (l: Exemplo[]) => <div className="fc-fotos">{l.map((e) => <Cartao key={e.id} e={e} gestor={gestor} agir={agir} />)}</div>;
  return (
    <div data-teste="exemplos">
      <div className="pn-l"><p className="pn-sv">São de outras máquinas com o mesmo problema.</p><button type="button" className="fc-b pn-dir" onClick={() => setNovo(true)} data-teste="novo-exemplo">Adicionar foto ou vídeo</button></div>
      {erro && <p className="pn-verm" role="alert">{erro}</p>}
      {desta.length ? cartoes(desta) : <p>Ainda não há exemplo para esta máquina.</p>}
      {outros.length > 0 && <details className="fc-mais"><summary>Exemplos de outros modelos ({outros.length})</summary>{cartoes(outros)}</details>}
      {novo && <Novo modelo={modelo} gestor={gestor} onFechar={() => setNovo(false)} salvou={() => { setNovo(false); setVersao((v) => v + 1); }} />}
    </div>
  );
}

function Cartao({ e, gestor, agir }: { e: Exemplo; gestor: boolean; agir: (a: () => Promise<{ erro?: string }>) => void }) {
  const [estado, setEstado] = useState("");
  const copiar = (p: Promise<void>, certo: string) => p.then(() => setEstado(certo), () => setEstado("Não consegui copiar."));
  return (
    <figure data-teste="exemplo">
      {e.tipo === "video" ? <video src={e.url} controls preload="metadata" playsInline aria-label={e.titulo} />
        // eslint-disable-next-line @next/next/no-img-element -- endereço temporário do armazenamento privado
        : <a href={e.url} target="_blank" rel="noreferrer"><img src={e.url} alt={e.titulo} /></a>}
      <figcaption><strong>{e.titulo}</strong><small>{e.modelos || "Qualquer máquina"}</small></figcaption>
      <div className="pn-l">
        {e.liberado && <Mandar previa={{ arquivo: `${e.tipo === "video" ? "Vídeo" : "Foto"}: ${e.titulo}`, textos: [legendaDoExemplo(e)] }} preparar={async () => ({ anexo: { exemplo: e.id } })} />}
        {e.tipo === "foto" ? <button type="button" className="fc-b" onClick={() => copiar(copiarImagem(e.url), "Foto copiada. Cole na conversa.")}>Copiar foto</button>
          : <a className="fc-b" href={`${e.url}&download=${encodeURIComponent(`${e.titulo}.mp4`)}`}>Baixar vídeo</a>}
        <button type="button" className="fc-b" onClick={() => copiar(navigator.clipboard.writeText(legendaDoExemplo(e)), "Texto copiado.")} data-teste="copiar-legenda">Copiar texto</button>
      </div>
      {!e.liberado && <p className="fc-nota">{gestor ? `Posto por ${e.quem}, espera você liberar.` : "Espera o gestor liberar."}{gestor && <button type="button" className="fc-link" onClick={() => agir(() => liberarExemplo(e.id))} data-teste="liberar">Liberar</button>}</p>}
      {(gestor || (e.meu && !e.liberado)) && <button type="button" className="fc-link" onClick={() => agir(() => tirarExemplo(e.id))} data-teste="tirar">Tirar</button>}
      {estado && <small role="status">{estado}</small>}
    </figure>
  );
}

function Novo({ modelo, gestor, onFechar, salvou }: { modelo: string; gestor: boolean; onFechar: () => void; salvou: () => void }) {
  const [arquivo, setArquivo] = useState<File | null>(null), [titulo, setTitulo] = useState(""), [explicacao, setExplicacao] = useState(""), [modelos, setModelos] = useState(modelo);
  const [erro, setErro] = useState(""), [fase, setFase] = useState("");
  const enviando = useRef(false);
  const gravar = async () => {
    if (enviando.current) return;
    if (!arquivo) return setErro("Escolha a foto ou o vídeo.");
    const c = conferirExemplo({ titulo, explicacao, modelos }), ruim = conferirArquivo(arquivo);
    if (ruim) return setErro(ruim);
    if (!c.ok) return setErro(c.erro);
    enviando.current = true; setErro(""); setFase("Enviando o arquivo…");
    try {
      const p = await prepararArquivo({ type: arquivo.type, size: arquivo.size });
      if ("erro" in p) throw new Error(p.erro);
      const r = await fetch(p.endereco, { method: "PUT", headers: { "content-type": arquivo.type }, body: arquivo }).catch(() => null);
      if (!r?.ok) throw new Error("O arquivo não subiu. Confira a internet e tente de novo.");
      const s = await salvarExemplo(p.caminho, c.exemplo);
      if (s.erro) throw new Error(s.erro);
      return salvou();
    } catch (e) { setErro(e instanceof Error && e.message ? e.message : "Não consegui salvar. Tente de novo."); }
    enviando.current = false; setFase("");
  };
  return (
    <Janela titulo="Novo exemplo de problema" sobre="Foto ou vídeo curto, até 16 MB" onFechar={onFechar}>
      <input type="file" accept="image/jpeg,image/png,image/webp,video/mp4" onChange={(e) => { setErro(""); setArquivo(e.target.files?.[0] ?? null); }} aria-label="Foto ou vídeo" data-teste="arquivo" />
      <p className="pn-sv">Sem nome, etiqueta ou rosto de cliente na imagem.</p>
      <h3>Problema</h3><input type="text" className="fc-campo" value={titulo} maxLength={80} onChange={(e) => setTitulo(e.target.value)} placeholder="Induzido queimado" aria-label="Problema" data-teste="titulo" />
      <h3>Explicação que vai ao cliente</h3><textarea className="fc-campo" rows={3} value={explicacao} maxLength={500} onChange={(e) => setExplicacao(e.target.value)} placeholder="O motor queimou porque trabalhou com a escova gasta." aria-label="Explicação" data-teste="explicacao" />
      <h3>Serve para os modelos</h3><input type="text" className="fc-campo" value={modelos} maxLength={200} onChange={(e) => setModelos(e.target.value)} placeholder="4100NH, 4100NH2. Vazio serve para todas" aria-label="Modelos" data-teste="modelos" />
      {erro && <p className="pn-verm" role="alert">{erro}</p>}
      <div className="fc-pe"><small role="status">{fase || (gestor ? "Já aparece para os vendedores." : "Aparece para todos depois que o gestor liberar.")}</small><button type="button" className="fc-b ok" disabled={Boolean(fase)} onClick={gravar} data-teste="salvar-exemplo">Salvar exemplo</button></div>
    </Janela>
  );
}
