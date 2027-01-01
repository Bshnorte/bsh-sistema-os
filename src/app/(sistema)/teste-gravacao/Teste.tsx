"use client";
import { useState } from "react";

type R = { ok: boolean; id?: number | null; erro?: string; difs?: { campo: string; enviado: string; noBling: string }[] } & Record<string, unknown>;

/** Teste de gravação: roda passo a passo e para no primeiro problema. */
export function Teste({ titulo, rota, passos, pronto, parar = {} }: { titulo: string; rota: string; passos: [string, string][]; pronto: boolean; /** Antes destes passos o teste para e espera a pessoa fazer o que está escrito. */ parar?: Record<string, string> }) {
  const [feitos, setFeitos] = useState<Record<string, R>>({});
  const [id, setId] = useState<number | null>(null);
  const [agora, setAgora] = useState("");
  async function um(passo: string, os: number | null): Promise<R> {
    setAgora(passo);
    let r: R;
    try {
      r = (await (await fetch(rota, { method: "POST", headers: { "Content-Type": "application/json", "x-teste-gravacao": "1" }, body: JSON.stringify({ passo, id: os }) })).json()) as R;
    } catch { r = { ok: false, erro: "Sem resposta. Confira no Bling antes de repetir." }; }
    setFeitos((f) => ({ ...f, [passo]: r }));
    setAgora("");
    return r;
  }
  async function rodar(lista: string[]) {
    let os = id;
    for (const p of lista) { const r = await um(p, os); if (r.id) { os = Number(r.id); setId(os); } if (!r.ok || r.difs?.length) return; }
  }
  const certo = (p: string) => Boolean(feitos[p]?.ok && !feitos[p].difs?.length);
  /** Do primeiro passo que falta até a próxima parada. Sem paradas, é o teste inteiro. */
  function trecho(): string[] {
    const faltam = passos.slice(1).map((p) => p[0]).filter((p) => !certo(p));
    const fim = faltam.findIndex((p, i) => i > 0 && parar[p]);
    return fim < 0 ? faltam : faltam.slice(0, fim);
  }
  const temParada = Object.keys(parar).length > 0;
  return (
    <div className="cartao">
      <h1>{titulo}</h1>
      <p>Só mexe em uma OS do cliente TESTE BSH, criada aqui. Termina em Sucata.</p>
      {!pronto && <p><strong>Este endereço de teste não tem a ligação com o Bling.</strong></p>}
      <p>
        <button className="botao secundario" disabled={!pronto || !!agora} onClick={() => rodar(["preparar"])}>1. Só conferir</button>{" "}
        <button className="botao" disabled={!!agora || !feitos.preparar?.ok} onClick={() => rodar(temParada ? trecho() : passos.slice(1).map((p) => p[0]))}>{temParada ? "2. Seguir até a próxima parada" : "2. Fazer o teste"}</button>
      </p>
      <ol>
        {passos.map(([p, nome]) => (
          <li key={p}>
            {parar[p] && <p><strong>PARE AQUI. {parar[p]}</strong></p>}
            {nome}: <strong>{agora === p ? "fazendo..." : !feitos[p] ? "não feito" : feitos[p].ok && !feitos[p].difs?.length ? "certo" : "PAROU"}</strong>{" "}
            <button className="botao secundario" disabled={!!agora || !feitos.preparar?.ok || (p !== "criar" && p !== "preparar" && !id)} onClick={() => rodar([p])}>só este</button>
            {feitos[p] && <pre style={{ whiteSpace: "pre-wrap", fontSize: 11 }}>{JSON.stringify(feitos[p])}</pre>}
          </li>
        ))}
      </ol>
    </div>
  );
}
