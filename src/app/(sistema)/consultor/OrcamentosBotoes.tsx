"use client";

import { useActionState } from "react";
import type { ConfigOrc } from "@/lib/orcamento-tecnico-servidor";
import { configurarOrcamento, ficarComBling, gravarDeNovoNoBling, resolver, type RetornoOrc } from "./orcamento-acoes";

const Recado = ({ r }: { r: RetornoOrc }) => (r.erro ? <p className="mensagem erro" role="alert">{r.erro}</p> : r.ok ? <p className="mensagem ok" role="status">{r.ok}</p> : null);

export function Resolver({ id, uid }: { id: number; uid: string }) {
  const [r, acao, indo] = useActionState<RetornoOrc, FormData>(resolver, {});
  return <form action={acao} className="linha-botoes"><input type="hidden" name="bling_id" value={id} /><input type="hidden" name="uid" value={uid} /><input name="como" aria-label="O que foi feito com esta peça" placeholder="Ex.: entrou com o código 1607000ABC" maxLength={300} required minLength={5} style={{ flex: "1 1 16rem" }} /><button className="secundario" disabled={indo} data-teste="resolver">Resolvida</button><Recado r={r} /></form>;
}
export function GravarDeNovo({ id }: { id: number }) {
  const [r, acao, indo] = useActionState<RetornoOrc, FormData>(gravarDeNovoNoBling, {});
  return <form action={acao}><input type="hidden" name="bling_id" value={id} /><p className="suave pequeno">O orçamento continua guardado aqui. Antes, feche a aba antiga desta OS no Bling.</p><button disabled={indo} data-teste="gravar-de-novo">Gravar de novo no Bling</button><Recado r={r} /></form>;
}
export function FicarComOBling({ id }: { id: number }) {
  const [r, acao, indo] = useActionState<RetornoOrc, FormData>(ficarComBling, {});
  return <form action={acao}><input type="hidden" name="bling_id" value={id} /><p className="suave pequeno">Confira as duas. Se o técnico precisa corrigir, ele toca em Corrigir na tela dele. Se vale o que está no Bling:</p><button className="secundario" disabled={indo} data-teste="ficar-bling">Ficar com o que está no Bling</button><Recado r={r} /></form>;
}
export function Configurar({ c, pessoas, temChave }: { c: ConfigOrc; pessoas: { id: string; nome: string }[]; temChave: boolean }) {
  const [r, acao, indo] = useActionState<RetornoOrc, FormData>(configurarOrcamento, {});
  return (
    <details data-teste="orc-config"><summary>Configurar o orçamento pelo BSH Flow (só o gestor)</summary>
      <form action={acao}>
        {/* Depois de salvar, os campos nascem de novo com o que ficou guardado. */}
        <div key={JSON.stringify(c)}>
        <label htmlFor="orc-modo">Onde o técnico lança o orçamento</label>
        <select id="orc-modo" name="modo" defaultValue={c.modo}><option value="desligado">Desligado: no Bling, como antes</option><option value="escolhidas">Só nas OS desta lista</option><option value="todas">Em todas as OS</option></select>
        <label htmlFor="orc-os">OS da lista, separadas por espaço</label><input id="orc-os" name="so_os" defaultValue={c.so_os.join(" ")} />
        <fieldset><legend>Quem libera para negociação, além do gestor</legend>{pessoas.map((p) => <label key={p.id}><input type="checkbox" name="consultor" value={p.id} defaultChecked={c.consultores.includes(p.id)} /> {p.nome}</label>)}</fieldset>
        <label><input type="checkbox" name="protecao" defaultChecked={c.protecao} /> Proteção ligada: nenhum orçamento sai por PDF, Pix ou pelo Make sem liberação feita aqui</label>
        </div>
        {!temChave && <p className="suave pequeno">O Make ainda não consegue perguntar: falta a chave ORCAMENTO_AUTORIZACAO_CHAVE na Vercel.</p>}
        <button disabled={indo} data-teste="orc-config-salvar">Salvar</button><Recado r={r} />
      </form></details>
  );
}
