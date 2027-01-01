"use client";
import { useState } from "react";

type R = { ok: boolean; id?: number | null; erro?: string; difs?: { campo: string; enviado: string; noBling: string }[] } & Record<string, unknown>;

/** Teste 1 de gravação: roda passo a passo e para no primeiro problema. */
export function Teste({ nomes, pronto }: { nomes: string[]; pronto: boolean }) {
  const passos: [string, string][] = [["preparar", "Conferir caminhos e saldos (só leitura)"], ["criar", "Criar a OS TESTE BSH"], ...nomes.map((n, i) => [String(i), n] as [string, string]), ["orcada", "Mudar para Orçada"], ["sucata", "Encerrar em Sucata e conferir o estoque"]];
  const [feitos, setFeitos] = useState<Record<string, R>>({});
  const [id, setId] = useState<number | null>(null);
  const [agora, setAgora] = useState("");
  async function um(passo: string, os: number | null): Promise<R> {
    setAgora(passo);
    let r: R;
    try {
      r = (await (await fetch("/api/teste-gravacao", { method: "POST", headers: { "Content-Type": "application/json", "x-teste-gravacao": "1" }, body: JSON.stringify({ passo, id: os }) })).json()) as R;
    } catch { r = { ok: false, erro: "Sem resposta. Confira no Bling antes de repetir." }; }
    setFeitos((f) => ({ ...f, [passo]: r }));
    setAgora("");
    return r;
  }
  async function rodar(lista: string[]) {
    let os = id;
    for (const p of lista) { const r = await um(p, os); if (r.id) { os = Number(r.id); setId(os); } if (!r.ok || r.difs?.length) return; }
  }
  return (
    <div className="cartao">
      <h1>Teste 1 de gravação no Bling</h1>
      <p>Só mexe em uma OS do cliente TESTE BSH, criada aqui. Termina em Sucata.</p>
      {!pronto && <p><strong>Este endereço de teste não tem a ligação com o Bling.</strong></p>}
      <p>
        <button className="botao secundario" disabled={!pronto || !!agora} onClick={() => rodar(["preparar"])}>1. Só conferir</button>{" "}
        <button className="botao" disabled={!!agora || !feitos.preparar?.ok} onClick={() => rodar(passos.slice(1).map((p) => p[0]))}>2. Fazer o teste</button>
      </p>
      <ol>
        {passos.map(([p, nome]) => (
          <li key={p}>
            {nome}: <strong>{agora === p ? "fazendo..." : !feitos[p] ? "não feito" : feitos[p].ok && !feitos[p].difs?.length ? "certo" : "PAROU"}</strong>{" "}
            <button className="botao secundario" disabled={!!agora || !feitos.preparar?.ok || (p !== "criar" && p !== "preparar" && !id)} onClick={() => rodar([p])}>só este</button>
            {feitos[p] && <pre style={{ whiteSpace: "pre-wrap", fontSize: 11 }}>{JSON.stringify(feitos[p])}</pre>}
          </li>
        ))}
      </ol>
    </div>
  );
}
