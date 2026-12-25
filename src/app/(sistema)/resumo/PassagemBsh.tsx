"use client";

import { useEffect, useState, useTransition } from "react";
import { reduzir } from "@/componentes/ChavinhaImagens";
import { desfazerPassagem, lerPassagem, passarParaBsh } from "./passagem";

type Lida = Awaited<ReturnType<typeof lerPassagem>>;

/** Máquina que passa para a PP Olympio: só conclui com justificativa e foto da conversa. */
export function PassagemBsh({ blingId, abrirFoto }: { blingId: number; abrirFoto: (u: string) => void }) {
  const [lida, setLida] = useState<Lida>(null);
  const [aberto, setAberto] = useState(false);
  const [texto, setTexto] = useState("");
  const [fotos, setFotos] = useState<File[]>([]);
  const [erro, setErro] = useState("");
  const [aviso, setAviso] = useState("");
  const [enviando, iniciar] = useTransition();

  useEffect(() => {
    let vivo = true;
    lerPassagem(blingId).then((x) => { if (vivo) setLida(x); }).catch(() => {});
    return () => { vivo = false; };
  }, [blingId]);

  if (!lida) return null;
  const f = lida.feita;
  const passar = () => iniciar(async () => {
    setErro("");
    try {
      const fd = new FormData();
      fd.set("os", String(blingId));
      fd.set("justificativa", texto);
      let total = 0;
      for (const [i, foto] of fotos.entries()) {
        const b = await reduzir(foto);
        total += b.size;
        fd.append("foto", new File([b], `conversa-${i + 1}`, { type: b.type }));
      }
      if (total > 3.5 * 1024 * 1024) return setErro("As fotos juntas estão grandes demais. Mande menos fotos.");
      const x = await passarParaBsh(fd);
      if (x.erro) return setErro(x.erro);
      setAviso(x.copiar ? `Registrado. No Bling, troque o cliente da OS para PP Olympio e escreva nas observações internas: ${x.copiar}` : "Registrado e anotado no Bling. Falta trocar o cliente da OS para PP Olympio no Bling.");
      setAberto(false);
      setLida(await lerPassagem(blingId));
    } catch {
      setErro("Não consegui registrar agora. Atualize a tela e confira antes de tentar de novo.");
    }
  });
  const desfazer = () => iniciar(async () => {
    const x = await desfazerPassagem(blingId).catch(() => ({ erro: "Não consegui desfazer." }) as { erro?: string; copiar?: string });
    if (x.erro) return setErro(x.erro);
    setAviso(`Desfeito. No Bling, volte o cliente da OS e, nas observações internas, ${x.copiar}.`);
    setLida(await lerPassagem(blingId).catch(() => null));
  });

  return (
    <section className="resumo-bloco" data-teste="passagem-bsh">
      <h3>{f ? "Máquina da PP Olympio" : "Passar a máquina para a PP Olympio"}</h3>
      {aviso && <p className="mensagem aviso pequeno" role="status">{aviso}</p>}
      {f ? (
        <>
          <p className="pequeno">Era de <strong>{f.dono}</strong>. Passada por {f.quem} em {f.quando}.</p>
          <p className="pequeno">{f.justificativa}</p>
          <div className="resumo-galeria">
            {f.fotos.map((u, i) => (
              <button type="button" key={u} onClick={() => abrirFoto(u)} title="Conversa">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={u} alt={`Foto ${i + 1} da conversa`} />
              </button>
            ))}
          </div>
          {f.podeDesfazer && <button type="button" className="secundario pequeno" disabled={enviando} onClick={desfazer}>Desfazer</button>}
        </>
      ) : aberto ? (
        <>
          <label className="pequeno">Justificativa
            <textarea rows={3} maxLength={1000} value={texto} onChange={(e) => setTexto(e.target.value)} placeholder="O que foi combinado com o cliente" />
          </label>
          <label className="pequeno">Foto da conversa que confirma
            <input type="file" accept="image/*" multiple onChange={(e) => setFotos([...(e.target.files ?? [])].slice(0, 5))} />
          </label>
          <p className="resumo-botoes">
            <button type="button" className="pequeno" disabled={enviando || texto.trim().length < 10 || !fotos.length} onClick={passar}>{enviando ? "Guardando…" : "Confirmar a passagem"}</button>
            <button type="button" className="secundario pequeno" disabled={enviando} onClick={() => setAberto(false)}>Cancelar</button>
          </p>
        </>
      ) : (
        <button type="button" className="secundario pequeno" onClick={() => { setAviso(""); setAberto(true); }}>Passar para a PP Olympio</button>
      )}
      {erro && <p className="mensagem erro pequeno" role="alert">{erro}</p>}
    </section>
  );
}
