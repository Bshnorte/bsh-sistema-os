"use client";

import { useRef, useState, useTransition } from "react";
import { definirEtiqueta, gravarFotoReferencia } from "./acoes";

/** Etiqueta da versão (gestor): grava ao escolher. */
export function EtiquetaVersao({ versaoId, valor }: { versaoId: string; valor: string | null }) {
  const [atual, setAtual] = useState(valor ?? "");
  const [aviso, setAviso] = useState("");
  const [gravando, iniciar] = useTransition();
  return (
    <span>
      <select value={atual} disabled={gravando} aria-label="Etiqueta da versão" data-teste="etiqueta-versao"
        onChange={(e) => {
          const novo = e.target.value;
          setAtual(novo);
          iniciar(async () => {
            const r = await definirEtiqueta(versaoId, novo);
            setAviso(r.erro ?? "");
            if (r.erro) setAtual(valor ?? "");
          });
        }}>
        <option value="">sem etiqueta</option>
        <option value="mais_recente">Mais recente</option>
        <option value="mais_antiga">Mais antiga</option>
      </select>
      {aviso && <span className="pequeno aviso-texto"> {aviso}</span>}
    </span>
  );
}

/**
 * Foto de referência da versão (gestor): escolher arquivo, colar a imagem
 * (Ctrl+V no campo) ou colar o endereço da foto na internet. Guarda uma cópia
 * com a origem anotada.
 */
export function FotoReferencia({ versaoId, url, origem }: { versaoId: string; url: string | null; origem: string | null }) {
  const [aberto, setAberto] = useState(false);
  const [colada, setColada] = useState<File | null>(null);
  const [endereco, setEndereco] = useState("");
  const [aviso, setAviso] = useState("");
  const [gravando, iniciar] = useTransition();
  const arquivo = useRef<HTMLInputElement>(null);

  const enviar = () => {
    const fd = new FormData();
    fd.set("versao_id", versaoId);
    const escolhido = arquivo.current?.files?.[0] ?? colada;
    if (escolhido) fd.set("arquivo", escolhido);
    else fd.set("endereco", endereco);
    iniciar(async () => {
      const r = await gravarFotoReferencia(fd);
      setAviso(r.erro ?? r.ok ?? "");
      if (r.ok) { setAberto(false); setColada(null); setEndereco(""); }
    });
  };

  return (
    <div className="biblio-foto-editor">
      {url ? (
        <a href={url} target="_blank" rel="noreferrer" title={origem ? `Origem: ${origem}` : undefined}>
          {/* eslint-disable-next-line @next/next/no-img-element -- endereço temporário do armazenamento privado */}
          <img src={url} alt="Foto de referência" className="biblio-foto" />
        </a>
      ) : (
        <span className="biblio-foto vazia">sem foto</span>
      )}
      {!aberto ? (
        <button type="button" className="secundario" onClick={() => setAberto(true)} data-teste="trocar-foto">{url ? "Trocar foto" : "Pôr foto"}</button>
      ) : (
        <>
          <input type="url" placeholder="Cole aqui o endereço ou a imagem" value={endereco} aria-label="Endereço da foto"
            onChange={(e) => setEndereco(e.target.value)}
            onPaste={(e) => {
              const img = [...e.clipboardData.files].find((f) => f.type.startsWith("image/"));
              if (img) { e.preventDefault(); setColada(img); setEndereco(""); setAviso("Imagem colada: clique em Guardar."); }
            }} />
          <input type="file" accept="image/jpeg,image/png,image/webp,image/gif" ref={arquivo} aria-label="Arquivo da foto"
            onChange={() => setAviso("")} />
          <button type="button" onClick={enviar} disabled={gravando}>{gravando ? "Guardando…" : "Guardar"}</button>
          <button type="button" className="secundario" onClick={() => { setAberto(false); setColada(null); setAviso(""); }}>Cancelar</button>
        </>
      )}
      {aviso && <span className="pequeno suave">{aviso}</span>}
    </div>
  );
}
