"use client";

import { useCallback, useEffect, useState } from "react";
import { diferenca, somaDe, type CompraConta, type Conta, type Estado } from "@/lib/compras-contas";
import type { ContasDasCompras as Dados } from "@/lib/compras-contas-servidor";
import { marcarConta } from "@/lib/entradas-acoes";

const real = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const dia = (iso: string) => iso.slice(8, 10) + "/" + iso.slice(5, 7);
const ORDEM: Estado[] = ["aberta", "duvida", "sem"];
const FRASE: Record<Estado, string> = { aberta: "Falta pagar no Bling.", duvida: "Qual destas contas é desta compra?", sem: "Ainda sem conta no Bling. Ela aparece quando a nota for lançada.", paga: "Paga no Bling." };

/** Compras aprovadas e a conta a pagar de cada uma, lida no Bling. A Patricia paga e dá baixa só lá. */
export default function ContasDasCompras() {
  const [dados, setDados] = useState<Dados | null>(null), [erro, setErro] = useState(""), [lendo, setLendo] = useState(true), [proibido, setProibido] = useState(false);
  const ler = useCallback(async () => {
    setLendo(true);
    try {
      const r = await fetch("/api/compras-contas", { cache: "no-store" });
      if (r.status === 403) return setProibido(true);
      if (!r.ok) throw new Error();
      setDados(await r.json() as Dados); setErro("");
    } catch { setErro("Não consegui ler as contas agora."); } finally { setLendo(false); }
  }, []);
  useEffect(() => { const t = setTimeout(() => void ler(), 0); return () => clearTimeout(t); }, [ler]);
  const marcar = async (c: CompraConta, k: Conta, sim: boolean) => {
    setLendo(true);
    // Juntar outra nota à conta achada sozinha guarda as duas: a escolha à mão vale por inteiro.
    const ids = sim && !c.amao ? [...c.contas.map((x) => x.id), k.id] : [k.id];
    const r = await marcarConta(c.lote, c.fornecedor, ids, sim).catch(() => ({ erro: "Sem conexão agora. Tente de novo." }));
    if (r.erro) { setErro(r.erro); setLendo(false); } else await ler();
  };
  if (proibido) return null;

  const l = dados?.compras ?? [], pagas = l.filter((c) => c.estado === "paga"), abertas = l.flatMap((c) => c.contas).filter((k) => !k.paga);
  // À vista (gestor, 28/12/2026): a Patricia lança a conta com a nota e já dá baixa. O que ainda vai sair do caixa é o que está sem conta.
  const semConta = l.filter((c) => c.estado === "sem" && c.total != null && !dados!.falhou.includes(c.fornecedor));
  const conta = (k: Conta) => `${real(k.valor)}, ${k.numero ? `nota ${k.numero}, ` : ""}${k.paga ? "paga" : `vence ${dia(k.vencimento)}${k.parcial ? ", paga em parte" : ""}`}`;
  const cartao = (c: CompraConta) => {
    const d = diferenca(c), cega = !c.contas.length && dados!.falhou.includes(c.fornecedor);
    return (
      <section key={`${c.lote}|${c.fornecedor}`} className={cega ? "" : c.estado === "paga" ? "n-feita" : c.estado === "sem" ? "" : "n-entrada"} data-teste={`conta-${c.fornecedor}`} data-estado={cega ? "falhou" : c.estado}>
        <strong>{c.fornecedor}{c.total != null && `, ${real(c.total)}`}</strong>
        <p>{cega ? "Não consegui ler as contas deste fornecedor no Bling agora." : FRASE[c.estado]}</p>
        <small>{[`Aprovada em ${dia(c.dia)}`, c.os.length && `OS ${c.os.join(", ")}`, c.recebidas === c.pecas ? "tudo chegou" : c.recebidas ? `chegaram ${c.recebidas} de ${c.pecas} peças` : "ainda não chegou", c.total == null && "há peça sem preço"].filter(Boolean).join(", ")}</small>
        {c.contas.map((k) => (
          <div key={k.id} className="chv-entrada"><b>{conta(k)}</b>
            {c.amao ? <button type="button" className="secundario" disabled={lendo} onClick={() => void marcar(c, k, false)} data-teste="conta-nao">Não é esta</button> : <small>Encontrada pelo fornecedor e valor.</small>}
          </div>
        ))}
        {d !== 0 && <p className="chv-conta-dif">{d > 0 ? `${real(d)} a mais que o aprovado.` : `${real(-d)} a menos que o aprovado.`}</p>}
        {c.contas.length > 0 && c.outras.length > 0 && c.recebidas > 0 && d < 0
          ? <details><summary>Veio em mais de uma nota?</summary>{c.outras.map((k) => opcao(c, k))}</details>
          : !c.contas.length && c.outras.map((k) => opcao(c, k))}
      </section>
    );
  };
  const opcao = (c: CompraConta, k: Conta) => (
    <div key={k.id} className="chv-entrada"><b>{conta(k)}</b><button type="button" className="secundario" disabled={lendo} onClick={() => void marcar(c, k, true)} data-teste="conta-sim">É esta</button></div>
  );
  return (
    <div className="chv-entradas chv-contas" data-teste="contas-compras" aria-busy={lendo}>
      <h3>Contas das compras</h3>
      <p className="suave pequeno">Compras aprovadas nos últimos 30 dias. Pague e dê baixa no Bling; aqui só mostra.</p>
      {erro && <p className="chv-erro" role="alert">{erro}</p>}
      {lendo ? <p className="suave" role="status">Lendo as contas no Bling…</p> : <button type="button" className="secundario" onClick={() => void ler()} data-teste="contas-reler">Atualizar</button>}
      {dados && !l.length && <p className="suave" data-teste="contas-vazio">Nenhuma compra aprovada neste período.</p>}
      {abertas.length > 0 && <b data-teste="contas-total">Falta pagar {real(somaDe(abertas))}{abertas.some((k) => k.parcial) && " (a conta paga em parte entra com o valor inteiro)"}</b>}
      {semConta.length > 0 && <b data-teste="contas-sem-total">Aprovado e ainda sem conta {real(semConta.reduce((v, c) => v + c.total!, 0))}</b>}
      {ORDEM.flatMap((e) => l.filter((c) => c.estado === e)).map(cartao)}
      {pagas.length > 0 && <details data-teste="contas-pagas"><summary>Pagas ({pagas.length})</summary>{pagas.map(cartao)}</details>}
    </div>
  );
}
