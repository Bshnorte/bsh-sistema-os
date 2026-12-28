"use client";

import { useEffect, useState } from "react";
import { MAX_ANEXOS, type AnexoDele } from "@/lib/resposta-fornecedor";

// Fotos e áudios da resposta do fornecedor (gestor, 28/12/2026): os do Kommo já vêm na janela; outros entram com Ctrl+V ou pelo botão.
// A pessoa vê o arquivo ao lado dos preços e confere antes de salvar.

export type Arquivo = { rotulo: string; tipo: AnexoDele["tipo"]; ver: string; /** Mensagem do Kommo. */ id?: string; quando?: number; /** Colado ou escolhido aqui. */ arquivo?: Blob; ouvido?: string };
/** O pedido inteiro ao servidor passa de 4 MB? Então não vai. */
export const TETO_ENVIO = 3_800_000;
const HORA = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Manaus", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

/** O rótulo não muda depois de criado: é por ele que a IA diz de onde saiu o preço. */
export function juntarArquivos(l: Arquivo[], novos: Omit<Arquivo, "rotulo">[]): Arquivo[] {
  const saida = [...l];
  for (const n of novos) {
    if (saida.length >= MAX_ANEXOS || (n.id && saida.some((x) => x.id === n.id))) continue;
    const nome = n.tipo === "foto" ? "Foto" : "Áudio", ultimo = Math.max(0, ...saida.filter((x) => x.tipo === n.tipo).map((x) => Number(x.rotulo.split(" ")[1])));
    saida.push({ ...n, rotulo: `${nome} ${ultimo + 1}` });
  }
  return saida;
}
/** Foto vira JPEG de até 1800 px: dá para ler e cabe no envio. */
async function reduzir(f: File): Promise<Blob> {
  const img = await createImageBitmap(f), k = Math.min(1, 1800 / Math.max(img.width, img.height)), c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(img.width * k)); c.height = Math.max(1, Math.round(img.height * k));
  const x = c.getContext("2d")!;
  x.fillStyle = "#fff"; x.fillRect(0, 0, c.width, c.height); x.drawImage(img, 0, 0, c.width, c.height);
  return new Promise((ok, erro) => c.toBlob((b) => (b ? ok(b) : erro(new Error("foto"))), "image/jpeg", 0.85));
}
export async function preparar(fs: File[]): Promise<Omit<Arquivo, "rotulo">[]> {
  const l = await Promise.all(fs.map(async (f) => {
    try {
      const tipo = f.type.startsWith("image/") ? "foto" as const : f.type.startsWith("audio/") || /\.(ogg|opus|m4a|mp3|wav|webm)$/i.test(f.name) ? "audio" as const : null;
      if (!tipo) return null;
      const arquivo = tipo === "foto" ? await reduzir(f) : f;
      return { tipo, arquivo, ver: URL.createObjectURL(arquivo) };
    } catch { return null; }
  }));
  return l.flatMap((x) => (x ? [x] : []));
}

export function Anexos({ l, aberta, abrir, tirar, escolher, travado }: { l: Arquivo[]; aberta: string | null; abrir: (r: string | null) => void; tirar: (r: string) => void; escolher: (f: File[]) => void; travado: boolean }) {
  const grande = l.find((x) => x.rotulo === aberta && x.tipo === "foto");
  const [falhou, setFalhou] = useState<string[]>([]);
  useEffect(() => { if (grande) document.getElementById("cp-grande")?.scrollIntoView({ block: "nearest" }); }, [grande]);
  return (
    <div className="cp-anexos" data-teste="anexos">
      {l.length > 0 && <ul>{l.map((x) => (
        <li key={x.rotulo} data-teste={`anexo-${x.rotulo}`}>
          <span><b>{x.rotulo}</b>{x.quando ? <small>{HORA.format(x.quando)}</small> : <small>colado aqui</small>}<button type="button" className="of-ln" disabled={travado} onClick={() => tirar(x.rotulo)} aria-label={`Tirar ${x.rotulo}`}>tirar</button></span>
          {x.tipo === "audio" ? <audio src={x.ver} controls preload="none" aria-label={x.rotulo} />
            : falhou.includes(x.rotulo) ? <a href={x.ver} target="_blank" rel="noreferrer">Abrir a foto</a>
            // eslint-disable-next-line @next/next/no-img-element -- arquivo da conversa ou colado aqui, sem passar pelo Next
            : <button type="button" className="cp-mini" aria-pressed={aberta === x.rotulo} onClick={() => abrir(aberta === x.rotulo ? null : x.rotulo)}><img src={x.ver} alt={`${x.rotulo}, tocar para ampliar`} onError={() => setFalhou((y) => [...y, x.rotulo])} /></button>}
          {x.ouvido && <p data-teste={`ouvido-${x.rotulo}`}>“{x.ouvido}”</p>}
        </li>
      ))}</ul>}
      {/* eslint-disable-next-line @next/next/no-img-element -- idem */}
      {grande && <img id="cp-grande" src={grande.ver} alt={grande.rotulo} data-teste="foto-grande" />}
      <label className="of-b cp-escolher">Escolher foto ou áudio<input type="file" accept="image/*,audio/*,.ogg,.opus" multiple disabled={travado || l.length >= MAX_ANEXOS} onChange={(e) => { escolher([...(e.target.files ?? [])]); e.target.value = ""; }} data-teste="escolher-anexo" /></label>
    </div>
  );
}
