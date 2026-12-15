"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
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

/** Pega a imagem da área de transferência (recorte de tela, "Copiar imagem" do navegador). */
function imagemColada(dados: DataTransfer | null): File | null {
  if (!dados) return null;
  for (const item of Array.from(dados.items ?? [])) {
    if (item.kind === "file" && item.type.startsWith("image/")) {
      const f = item.getAsFile();
      if (f) return new File([f], f.name && f.name !== "image.png" ? f.name : `imagem-colada.${f.type.split("/")[1] || "png"}`, { type: f.type });
    }
  }
  const f = Array.from(dados.files ?? []).find((x) => x.type.startsWith("image/"));
  return f ?? null;
}

/**
 * Foto de referência da versão (gestor): colar a imagem (Ctrl+V em qualquer
 * lugar com o quadro aberto, ou na área tracejada), escolher arquivo ou colar
 * o endereço da foto na internet. Guarda uma cópia com a origem anotada.
 */
export function FotoReferencia({ versaoId, url, origem }: { versaoId: string; url: string | null; origem: string | null }) {
  const [aberto, setAberto] = useState(false);
  const [colada, setColada] = useState<File | null>(null);
  const [endereco, setEndereco] = useState("");
  const [aviso, setAviso] = useState("");
  const [gravando, iniciar] = useTransition();
  const arquivo = useRef<HTMLInputElement>(null);
  const zona = useRef<HTMLDivElement>(null);

  // Prévia da imagem colada.
  const previa = useMemo(() => (colada ? URL.createObjectURL(colada) : null), [colada]);
  useEffect(() => () => { if (previa) URL.revokeObjectURL(previa); }, [previa]);

  // Com o quadro aberto, Ctrl+V em qualquer lugar da página cola a imagem aqui.
  useEffect(() => {
    if (!aberto) return;
    zona.current?.focus();
    const aoColar = (e: ClipboardEvent) => {
      const img = imagemColada(e.clipboardData);
      if (!img) return;
      e.preventDefault();
      setColada(img);
      setEndereco("");
      if (arquivo.current) arquivo.current.value = "";
      setAviso("Imagem colada: clique em Guardar.");
    };
    document.addEventListener("paste", aoColar);
    return () => document.removeEventListener("paste", aoColar);
  }, [aberto]);

  const fechar = () => { setAberto(false); setColada(null); setEndereco(""); setAviso(""); };

  const enviar = () => {
    const fd = new FormData();
    fd.set("versao_id", versaoId);
    const escolhido = arquivo.current?.files?.[0] ?? colada;
    if (escolhido) fd.set("arquivo", escolhido);
    else if (endereco.trim()) fd.set("endereco", endereco.trim());
    else { setAviso("Cole uma imagem (Ctrl+V), escolha um arquivo ou cole o endereço."); return; }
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
        <div className="biblio-foto-quadro">
          <div className="biblio-colar" tabIndex={0} role="button" aria-label="Colar a imagem aqui" data-teste="colar-foto"
            ref={zona}>
            {previa ? (
              // eslint-disable-next-line @next/next/no-img-element -- prévia local da imagem colada
              <img src={previa} alt="Imagem colada" />
            ) : (
              <span><b>Ctrl+V</b> para colar a imagem aqui<br /><small>(recorte de tela ou &quot;Copiar imagem&quot;)</small></span>
            )}
          </div>
          <input type="url" placeholder="ou cole o endereço da foto (https://…)" value={endereco} aria-label="Endereço da foto"
            onChange={(e) => { setEndereco(e.target.value); if (e.target.value) setColada(null); }} />
          <input type="file" accept="image/jpeg,image/png,image/webp,image/gif" ref={arquivo} aria-label="Arquivo da foto"
            onChange={() => { setColada(null); setAviso(""); }} />
          <span>
            <button type="button" onClick={enviar} disabled={gravando}>{gravando ? "Guardando…" : "Guardar"}</button>{" "}
            <button type="button" className="secundario" onClick={fechar}>Cancelar</button>
          </span>
        </div>
      )}
      {aviso && <span className="pequeno suave">{aviso}</span>}
    </div>
  );
}
