"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { CATEGORIAS_FOTO, CATEGORIAS_FOTO_ESCOLHA, ehPdf } from "@/lib/atendimento";
import { clienteNavegador } from "@/lib/supabase/navegador";
import { publicarFotosDaTela } from "@/lib/fotos-da-tela";
import { registrarFoto } from "./acoes";

export type FotoTela = {
  id: string;
  url: string | null;
  categoria: string;
  origem: string;
  daEntrada: boolean;
  quando: string;
  autor: string;
};

const TIPOS_ACEITOS = ["image/jpeg", "image/png", "image/webp"];
const LIMITE = 10 * 1024 * 1024;

/** Nota fiscal também aceita PDF (Marcus, 17/12/2026: a nota baixada vem em PDF). */
function conferir(blob: Blob, categoria: string) {
  if (blob.type === "application/pdf") {
    if (categoria !== "nota_fiscal") throw new Error("PDF só no tipo \"Nota fiscal\". Marque \"Nota fiscal\" e envie de novo.");
  } else if (!TIPOS_ACEITOS.includes(blob.type)) {
    throw new Error(categoria === "nota_fiscal" ? "Formato não aceito. Use PDF, JPG, PNG ou WEBP." : "Formato não aceito. Use JPG, PNG ou WEBP.");
  }
  if (blob.size > LIMITE) throw new Error("Arquivo maior que 10 MB.");
}

async function subirFoto(ordemId: string, blob: Blob, origem: "camera" | "upload", categoria: string) {
  conferir(blob, categoria);
  const ext = blob.type === "application/pdf" ? "pdf" : blob.type === "image/png" ? "png" : blob.type === "image/webp" ? "webp" : "jpg";
  const caminho = `os/${ordemId}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
  const supabase = clienteNavegador();
  const { error } = await supabase.storage.from("fotos-os").upload(caminho, blob, { contentType: blob.type, upsert: false });
  if (error) throw new Error("Não foi possível enviar a foto.");
  const r = await registrarFoto(ordemId, caminho, origem, categoria);
  if (r && "erro" in r && r.erro) throw new Error(r.erro);
}

// Antes de a OS ser aberta (entrada nova ou rascunho), as fotos esperam aqui,
// no navegador, e só sobem quando o atendente salva (gestor, 07/12).
type Pendente = { blob: Blob; origem: "camera" | "upload"; categoria: string; url: string };
let pendentes: Pendente[] = [];
/** De qual atendimento são as fotos esperando (entrada nova ou id da OS): não misturar atendimentos. */
let donoPendentes = "";

/** Há fotos esperando para subir? */
export function temFotosPendentes(): boolean {
  return pendentes.length > 0;
}

/** Sobe as fotos que esperavam a entrada ser gravada. Devolve um aviso se alguma falhou. */
/** Cancelar a entrada nova: as fotos que ainda não subiram são jogadas fora. */
export function limparFotosPendentes() {
  pendentes.forEach((f) => URL.revokeObjectURL(f.url));
  pendentes = [];
}

/** Há foto esperando desta categoria (ex.: nota fiscal na garantia)? */
export function temFotoPendente(categoria: string): boolean {
  return pendentes.some((p) => p.categoria === categoria);
}

/** manter: as fotos continuam na tela até a OS ser aberta (se a abertura falhar, nada se perde). */
export async function enviarFotosPendentes(ordemId: string, manter = false): Promise<string | null> {
  const fila = pendentes;
  if (!manter) pendentes = [];
  let falhas = 0;
  for (const p of fila) {
    try {
      await subirFoto(ordemId, p.blob, p.origem, p.categoria);
    } catch {
      falhas++;
    }
    if (!manter) URL.revokeObjectURL(p.url);
  }
  return falhas > 0 ? `Atendimento gravado, mas ${falhas} foto(s) não subiram. Tire de novo.` : null;
}

/**
 * Fotos da entrada: câmera do balcão (ou do celular) e envio de arquivo.
 * Sem mínimo de fotos. Uma vez enviada, a foto não se apaga nem se troca.
 * Fica dentro do formulário da tela, então todos os botões são type="button".
 */
export default function Fotos({ ordemId, fotos, aberta, entrada }: {
  ordemId: string | null; fotos: FotoTela[]; aberta: boolean;
  /** Entrada nova: qual atendimento é (cliente + vez). Outro atendimento = fotos esperando descartadas. */
  entrada?: string;
}) {
  // OS já aberta: foto nova sobe na hora (fica marcada como "adicionada depois").
  const sobeNaHora = Boolean(ordemId) && aberta;
  const [esperando, setEsperando] = useState<Pendente[]>(() => {
    const dono = ordemId ?? `novo:${entrada ?? ""}`;
    if (donoPendentes !== dono) { limparFotosPendentes(); donoPendentes = dono; }
    return sobeNaHora ? [] : pendentes;
  });
  const router = useRouter();
  const [categoria, setCategoria] = useState("maquina");
  const [mensagem, setMensagem] = useState<{ tipo: "ok" | "erro"; texto: string } | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [cameraLigada, setCameraLigada] = useState(false);
  const video = useRef<HTMLVideoElement>(null);
  const fluxo = useRef<MediaStream | null>(null);
  const arquivo = useRef<HTMLInputElement>(null);

  useEffect(() => () => fluxo.current?.getTracks().forEach((t) => t.stop()), []);

  // A seção Condição física mostra estas mesmas fotos (sem as da nota fiscal).
  useEffect(() => {
    publicarFotosDaTela([
      ...fotos.filter((f) => f.daEntrada && f.url && f.categoria !== "nota_fiscal" && !ehPdf(f.url)).map((f) => ({ url: f.url!, rotulo: CATEGORIAS_FOTO[f.categoria] ?? "Foto" })),
      ...esperando.filter((f) => f.categoria !== "nota_fiscal").map((f) => ({ url: f.url, rotulo: CATEGORIAS_FOTO[f.categoria] ?? "Foto" })),
    ]);
  }, [fotos, esperando]);
  useEffect(() => () => publicarFotosDaTela([]), []);

  async function enviar(blob: Blob, origem: "camera" | "upload") {
    if (sobeNaHora && ordemId) return subirFoto(ordemId, blob, origem, categoria);
    conferir(blob, categoria);
    pendentes = [...pendentes, { blob, origem, categoria, url: URL.createObjectURL(blob) }];
    setEsperando(pendentes);
  }

  async function aoEscolherArquivos(lista: FileList | null) {
    if (!lista || lista.length === 0) return;
    setEnviando(true);
    setMensagem(null);
    let certas = 0;
    try {
      for (const f of Array.from(lista)) {
        await enviar(f, "upload");
        certas++;
      }
      setMensagem({ tipo: "ok", texto: certas === 1 ? "Arquivo anexado." : `${certas} arquivos anexados.` });
    } catch (e) {
      setMensagem({ tipo: "erro", texto: (e as Error).message });
    } finally {
      setEnviando(false);
      if (arquivo.current) arquivo.current.value = "";
      if (sobeNaHora) router.refresh();
    }
  }

  async function ligarCamera() {
    setMensagem(null);
    try {
      const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment", width: { ideal: 1920 } }, audio: false });
      fluxo.current = s;
      setCameraLigada(true);
      requestAnimationFrame(() => {
        if (video.current) {
          video.current.srcObject = s;
          video.current.play().catch(() => {});
        }
      });
    } catch {
      setMensagem({ tipo: "erro", texto: "Não foi possível abrir a câmera. Confira a permissão do navegador ou use \"Enviar arquivo\"." });
    }
  }

  function desligarCamera() {
    fluxo.current?.getTracks().forEach((t) => t.stop());
    fluxo.current = null;
    setCameraLigada(false);
  }

  async function tirarFoto() {
    const v = video.current;
    if (!v || !v.videoWidth) return;
    const c = document.createElement("canvas");
    c.width = v.videoWidth;
    c.height = v.videoHeight;
    c.getContext("2d")?.drawImage(v, 0, 0);
    setEnviando(true);
    setMensagem(null);
    try {
      const blob = await new Promise<Blob | null>((ok) => c.toBlob(ok, "image/jpeg", 0.88));
      if (!blob) throw new Error("Não foi possível capturar a foto.");
      await enviar(blob, "camera");
      setMensagem({ tipo: "ok", texto: "Foto da câmera anexada." });
    } catch (e) {
      setMensagem({ tipo: "erro", texto: (e as Error).message });
    } finally {
      setEnviando(false);
      if (sobeNaHora) router.refresh();
    }
  }

  const daEntrada = fotos.filter((f) => f.daEntrada);
  const depois = fotos.filter((f) => !f.daEntrada);

  return (
    <div className="cartao">
      <h2>Fotos ({fotos.length + esperando.length})</h2>
      <p className="suave pequeno">
        Sem mínimo. Sugestão: fotos da máquina (com os acessórios, avarias e série) e, se for garantia, da nota fiscal
        (a nota pode ser foto ou PDF). Fotos enviadas não podem ser apagadas nem trocadas: nota nova entra junto com a antiga.
      </p>
      {aberta && <p className="mensagem aviso pequeno">Atendimento encerrado: fotos novas ficam marcadas como &quot;adicionadas depois&quot;.</p>}

      <span className="rotulo">Tipo da próxima foto</span>
      <div className="opcoes" data-teste="categoria-foto">
        {CATEGORIAS_FOTO_ESCOLHA.map((v) => (
          <label key={v}><input type="radio" name="categoria_foto" value={v} checked={categoria === v} onChange={() => setCategoria(v)} /> {CATEGORIAS_FOTO[v]}</label>
        ))}
      </div>

      <div className="acoes">
        {!cameraLigada ? (
          <button type="button" className="secundario" onClick={ligarCamera} disabled={enviando}>Abrir câmera</button>
        ) : (
          <>
            <button type="button" onClick={tirarFoto} disabled={enviando}>Tirar foto</button>
            <button type="button" className="secundario" onClick={desligarCamera}>Fechar câmera</button>
          </>
        )}
        <button type="button" className="secundario" onClick={() => arquivo.current?.click()} disabled={enviando}>Enviar arquivo</button>
        <input
          ref={arquivo}
          type="file"
          accept={categoria === "nota_fiscal" ? "image/jpeg,image/png,image/webp,application/pdf" : "image/jpeg,image/png,image/webp"}
          multiple
          hidden
          data-teste="arquivo-foto"
          onChange={(e) => aoEscolherArquivos(e.target.files)}
        />
      </div>
      {cameraLigada && <video ref={video} className="camera" playsInline muted />}
      {enviando && <p className="pequeno suave">Enviando…</p>}
      {mensagem && <p className={`mensagem ${mensagem.tipo}`} role={mensagem.tipo === "erro" ? "alert" : "status"}>{mensagem.texto}</p>}

      {esperando.length > 0 && (
        <ul className="grade-fotos" data-teste="fotos-esperando">
          {esperando.map((f) => (
            <li key={f.url}>
              {f.blob.type === "application/pdf" ? (
                <a href={f.url} target="_blank" rel="noreferrer" className="foto-vazia">📄 PDF</a>
              ) : (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={f.url} alt={CATEGORIAS_FOTO[f.categoria] ?? "Foto"} />
              )}
              <div className="pequeno"><strong>{CATEGORIAS_FOTO[f.categoria] ?? f.categoria}</strong><br />
                <span className="suave">sobe ao salvar</span></div>
            </li>
          ))}
        </ul>
      )}
      {daEntrada.length > 0 && <Grade fotos={daEntrada} />}
      {depois.length > 0 && (
        <>
          <h3>Adicionadas depois</h3>
          <Grade fotos={depois} depois />
        </>
      )}
    </div>
  );
}

function Grade({ fotos, depois }: { fotos: FotoTela[]; depois?: boolean }) {
  return (
    <ul className="grade-fotos">
      {fotos.map((f) => (
        <li key={f.id}>
          {f.url && ehPdf(f.url) ? (
            <a href={f.url} target="_blank" rel="noreferrer" className="foto-vazia" data-teste="nota-pdf">📄 Abrir PDF</a>
          ) : f.url ? (
            <a href={f.url} target="_blank" rel="noreferrer">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={f.url} alt={CATEGORIAS_FOTO[f.categoria] ?? "Foto"} loading="lazy" />
            </a>
          ) : (
            <div className="foto-vazia">sem prévia</div>
          )}
          <div className="pequeno">
            <strong>{CATEGORIAS_FOTO[f.categoria] ?? f.categoria}</strong>
            <br />
            <span className="suave">
              {depois ? "adicionada em " : ""}{f.quando} · {f.autor} · {f.origem === "camera" ? "câmera" : "arquivo"}
            </span>
          </div>
        </li>
      ))}
    </ul>
  );
}
