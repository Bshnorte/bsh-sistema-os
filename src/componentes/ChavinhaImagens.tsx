"use client";

// Chavinha: prints e imagens nas mensagens (gestor, 16/12/2026). Cola com Ctrl+V ou anexa.
// Arquivo no armazenamento privado "chavinha-anexos", na pasta de quem enviou; só vê
// quem pode ver a conversa (regra do banco).

import { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import type { clienteNavegador } from "@/lib/supabase/navegador";
import { caminhoImagem, imagensDe, MAX_BYTES, MAX_IMAGENS, precisaReduzir } from "@/lib/chavinha";

type Supa = ReturnType<typeof clienteNavegador>;
const BALDE = "chavinha-anexos";

/** Reduz print grande (ou formato não aceito) para JPEG até 1920 px. */
export async function reduzir(f: File): Promise<Blob> {
  if (!precisaReduzir(f)) return f;
  const img = await createImageBitmap(f);
  const escala = Math.min(1, 1920 / Math.max(img.width, img.height));
  const c = document.createElement("canvas");
  c.width = Math.round(img.width * escala);
  c.height = Math.round(img.height * escala);
  c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
  return await new Promise<Blob>((ok, erro) => c.toBlob((b) => (b ? ok(b) : erro(new Error("imagem"))), "image/jpeg", 0.85));
}

export type Anexo = { caminho: string; previa: string };

/** Lista de imagens que vão junto com a mensagem (colar, anexar, tirar). */
export function useAnexos(supabase: Supa, usuarioId: string, setErro: (e: string | null) => void) {
  const [anexos, setAnexos] = useState<Anexo[]>([]);
  const [enviando, setEnviando] = useState(0);

  const adicionar = useCallback(async (arquivos: File[]) => {
    const imgs = arquivos.slice(0, Math.max(0, MAX_IMAGENS - anexos.length));
    if (arquivos.length && !imgs.length) { setErro(`No máximo ${MAX_IMAGENS} imagens por mensagem.`); return; }
    for (const f of imgs) {
      setEnviando((n) => n + 1);
      try {
        const blob = await reduzir(f);
        if (blob.size > MAX_BYTES) throw new Error("Imagem muito grande (até 5 MB).");
        const caminho = caminhoImagem(usuarioId, blob.type || "image/png");
        const { error } = await supabase.storage.from(BALDE).upload(caminho, blob, { contentType: blob.type || "image/png", upsert: false });
        if (error) throw error;
        setAnexos((a) => [...a, { caminho, previa: URL.createObjectURL(blob) }]);
      } catch (e) {
        setErro(e instanceof Error && e.message.startsWith("Imagem") ? e.message : "Não consegui enviar a imagem. Tente de novo.");
      } finally {
        setEnviando((n) => n - 1);
      }
    }
  }, [anexos.length, supabase, usuarioId, setErro]);

  const aoColar = useCallback((e: React.ClipboardEvent) => {
    const imgs = imagensDe(e.clipboardData?.files);
    if (!imgs.length) return; // texto comum: cola normal
    e.preventDefault();
    void adicionar(imgs);
  }, [adicionar]);

  const tirar = (caminho: string) => setAnexos((a) => a.filter((x) => x.caminho !== caminho));
  const limpar = () => setAnexos([]);
  return { anexos, enviando, adicionar, aoColar, tirar, limpar, caminhos: anexos.map((a) => a.caminho) };
}

/** Botão de clipe + miniaturas do que vai junto. */
export function BarraAnexos({ a, compacto }: { a: ReturnType<typeof useAnexos>; compacto?: boolean }) {
  return (
    <>
      <label className="chv-clipe" title="Anexar imagem (ou cole um print com Ctrl+V)" data-teste="chavinha-anexar">
        📎{!compacto && " Imagem"}
        <input type="file" accept="image/*" multiple hidden onChange={(e) => { void a.adicionar(imagensDe(e.target.files)); e.target.value = ""; }} />
      </label>
      {(a.anexos.length > 0 || a.enviando > 0) && (
        <span className="chv-previas" data-teste="chavinha-previas">
          {a.anexos.map((x) => (
            <span key={x.caminho} className="chv-previa">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={x.previa} alt="Imagem anexada" />
              <button type="button" onClick={() => a.tirar(x.caminho)} aria-label="Tirar imagem">✕</button>
            </span>
          ))}
          {a.enviando > 0 && <span className="suave pequeno">enviando imagem…</span>}
        </span>
      )}
    </>
  );
}

// Endereços temporários (1 h) das imagens, guardados para não pedir de novo.
const enderecos = new Map<string, { url: string; ate: number }>();

/** Miniaturas das imagens de uma mensagem; toque amplia. */
export function Imagens({ caminhos, supabase, grande }: { caminhos?: string[] | null; supabase: Supa; grande?: boolean }) {
  const [urls, setUrls] = useState<Record<string, string>>({});
  const [ampliada, setAmpliada] = useState<string | null>(null);
  const chave = (caminhos ?? []).join("|");

  useEffect(() => {
    const lista = chave ? chave.split("|") : [];
    if (!lista.length) return;
    let vivo = true;
    const agora = Date.now();
    const faltam = lista.filter((c) => !enderecos.has(c) || enderecos.get(c)!.ate < agora);
    (async () => {
      if (faltam.length) {
        const { data } = await supabase.storage.from(BALDE).createSignedUrls(faltam, 3600);
        for (const d of data ?? []) if (d.signedUrl && d.path) enderecos.set(d.path, { url: d.signedUrl, ate: agora + 3000000 });
      }
      if (vivo) setUrls(Object.fromEntries(lista.filter((c) => enderecos.has(c)).map((c) => [c, enderecos.get(c)!.url])));
    })();
    return () => { vivo = false; };
  }, [chave, supabase]);

  if (!caminhos?.length) return null;
  return (
    <div className={`chv-imagens${grande ? " grande" : ""}`} data-teste="chavinha-imagens">
      {caminhos.map((c) => (urls[c]
        ? (
          <button key={c} type="button" className="chv-mini" onClick={() => setAmpliada(urls[c])} title="Ampliar">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={urls[c]} alt="Print da mensagem" />
          </button>
        )
        : <span key={c} className="chv-mini carregando">…</span>))}
      {ampliada && createPortal(
        <div className="chv-ampliada" onClick={() => setAmpliada(null)} role="dialog" aria-label="Imagem ampliada" data-teste="chavinha-ampliada">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={ampliada} alt="Print ampliado" />
          <span>Toque para fechar · <a href={ampliada} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()}>abrir em outra aba</a></span>
        </div>,
        document.body,
      )}
    </div>
  );
}
