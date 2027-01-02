"use client";

import { ChaveGelo, DadosGelo } from "./Gelo";
import { Fragment, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { MOTIVOS_IMPEDIDA, podeImpedir } from "@/lib/oficina";
import { temPicking, type OsVista } from "@/lib/oficina-visao";
import { juntarColeta, SEM_SACOLAS, textoEstoque, type TipoPapel } from "@/lib/picking-termica";
import { passarDeSacola, porNaSacola, type Reserva, sacolasDaPeca, textoLivres, textoSacolas } from "@/lib/reservas";
import { porParada } from "@/lib/rota-estoque";
import { useTermica } from "./Termica";
import {
  abrirOs, abrirSeparacao, apagarObs, conferirFechamento, fecharSacola, lerObs, liberarSacola, liberarSemPeca, mandarParaOficina, marcarImpedida, marcarNaLoja, marcarPeca, salvarHoraSaida, salvarObs, usarDeOutra, voltarParaOrcada,
  type Detalhe, type Divergente, type FolhaOs, type Obs, type RMandar, type Separacao,
} from "./acoes";
import { useMudar } from "./Efeito";
import { Janela, PecasDaOs, useAcao } from "./ui";

type Acao = ReturnType<typeof useAcao>;
const emHora = (iso: string) => new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Manaus", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

/** Entregar à oficina, com o que a pessoa precisa decidir antes: máquina fora da vez ou com peça faltando. */
export function useMandar(acao: Acao, depois?: () => void) {
  const [falta, setFalta] = useState<{ n: string; l: NonNullable<RMandar["faltando"]> } | null>(null), [fora, setFora] = useState<{ n: string; texto: string } | null>(null);
  const mandar = (num: string, liberar = false, mesmoFora = liberar) => acao.rodar(() => mandarParaOficina(num, liberar, mesmoFora), (r: RMandar) => {
    setFora(r.foraDaVez ? { n: num, texto: r.foraDaVez } : null); setFalta(r.faltando ? { n: num, l: r.faltando } : null);
    if (!r.foraDaVez && !r.faltando) depois?.();
  });
  const janela = (
    <>
      {fora && (
        <Janela titulo={`OS ${fora.n}: não é a vez dela`} fechar={() => setFora(null)}>
          <p data-teste="fora-da-vez">{fora.texto}</p>
          <div className="of-acoes">
            <button type="button" className="of-b p" onClick={() => setFora(null)}>Entregar a outra primeiro</button>
            <button type="button" className="of-b" disabled={acao.ocupado} onClick={() => mandar(fora.n, false, true)} data-teste="entregar-fora">Entregar assim mesmo</button>
          </div>
        </Janela>
      )}
      {falta && (
        <Janela titulo={`OS ${falta.n}: ainda falta peça`} fechar={() => setFalta(null)}>
          <ul className="of-lista">{falta.l.map((p) => <li key={p.nome}><b>{p.nome}</b><span>{p.texto}</span></li>)}</ul>
          <p className="of-s">Liberar sem a peça é decisão sua: o técnico vê o que falta e só termina quando ela chegar.</p>
          <div className="of-acoes">
            <button type="button" className="of-b" onClick={() => setFalta(null)}>Esperar a peça</button>
            <button type="button" className="of-b p" disabled={acao.ocupado} onClick={() => mandar(falta.n, true)} data-teste="liberar">Liberar assim mesmo</button>
          </div>
        </Janela>
      )}
    </>
  );
  return { mandar, janela };
}
/** Henrique digita o número da OS com a sacola pronta; o sistema confere peças, lavagem e a vez na programação. */
export function CampoMandar({ acao, prontas, inicial }: { acao: Acao; prontas?: { n: string; sacola: number | null }[]; inicial?: string }) {
  const [n, setN] = useState(inicial ?? ""), { mandar, janela } = useMandar(acao, () => setN(""));
  return (
    <section className="of-mandar">
      <form onSubmit={(e) => { e.preventDefault(); if (n.trim()) mandar(n); }}>
        <label htmlFor="of-num">OS pronta para a oficina</label>
        <input id="of-num" inputMode="numeric" autoComplete="off" placeholder="Digite o número" value={n} onChange={(e) => setN(e.target.value)} data-teste="mandar-numero" />
        <button className="of-b ok" disabled={acao.ocupado || !n.trim()} data-teste="mandar">Entregar à oficina</button>
      </form>
      {prontas && prontas.length > 0 && (
        <p>A IA lembra que já {prontas.length > 1 ? "estão prontas" : "está pronta"}: {prontas.slice(0, 12).map((p) => <button key={p.n} type="button" className="of-ln" onClick={() => setN(p.n)}>{p.n}{p.sacola ? `, S${p.sacola}` : ""}</button>)}</p>
      )}
      {janela}
    </section>
  );
}

/** Observação do PCP: só o PCP e o gestor veem. */
export function JanelaObs({ os, fechar, acao }: { os: { id: number; n: string }; fechar: () => void; acao: Acao }) {
  const [l, setL] = useState<Obs[] | null>(null);
  const [t, setT] = useState("");
  const ler = () => lerObs(os.id).then(setL).catch(() => setL([]));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { ler(); }, [os.id]);
  return (
    <Janela titulo={`Observações da OS ${os.n}`} fechar={fechar}>
      <p className="of-s">Só o PCP vê. O técnico e o consultor não veem.</p>
      <textarea aria-label={`Observação da OS ${os.n}`} placeholder="Escreva o que precisa lembrar" value={t} maxLength={1000} onChange={(e) => setT(e.target.value)} data-teste="obs-texto" />
      <div className="of-acoes"><button type="button" className="of-b p" disabled={acao.ocupado || !t.trim()} onClick={() => acao.rodar(() => salvarObs(os.id, t), () => { setT(""); ler(); })}>Salvar</button></div>
      <ul className="of-lista">
        {l?.map((o) => <li key={o.id}><span>{o.texto}<small>{o.autor}, {emHora(o.em)}</small></span><button type="button" className="of-b" disabled={acao.ocupado} onClick={() => acao.rodar(() => apagarObs(o.id), ler)}>Apagar</button></li>)}
      </ul>
    </Janela>
  );
}

/** As peças voltaram da oficina: conferidas na mão, uma por uma, e só então o pedido de devolução no Bling. */
function VoltarParaOrcada({ id, pecas, acao, fechar }: { id: number; pecas: NonNullable<Detalhe["baixa"]>; acao: Acao; fechar: () => void }) {
  const [volta, setVolta] = useState<Set<number>>(new Set()), [motivo, setMotivo] = useState("");
  const marcar = (k: number) => setVolta((v) => { const n = new Set(v); if (!n.delete(k)) n.add(k); return n; });
  return (
    <details data-teste="voltar-orcada"><summary>Devolver as peças e voltar para Orçada</summary>
      <p className="of-s">Confira cada peça na mão. O Bling devolve a lista inteira de uma vez, e o gestor autoriza antes.</p>
      <ul className="of-lista">{pecas.map((p) => <li key={p.produto}><label className="of-volta"><input type="checkbox" checked={volta.has(p.produto)} onChange={() => marcar(p.produto)} /><b>{p.codigo}</b><span>{p.nome}</span><span>{un(p.qtd)}</span></label></li>)}</ul>
      <form className="of-acoes" onSubmit={(e) => { e.preventDefault(); acao.rodar(() => voltarParaOrcada(id, [...volta], motivo), fechar); }}>
        <input aria-label="Por que volta para Orçada" placeholder="Por que volta para Orçada?" maxLength={300} value={motivo} onChange={(e) => setMotivo(e.target.value)} />
        <button className="of-b v" disabled={acao.ocupado || volta.size < pecas.length || !motivo.trim()} data-teste="pedir-volta">Conferi todas, pedir a devolução</button>
      </form>
    </details>
  );
}

/** Tudo da OS para o PCP, sem valores: peças, combinado, relatório, histórico e o que dá para mudar. */
export function JanelaOs({ os, fechar, acao, mudar = true, impedir = false, separar, congelar, mud, extra }: {
  os: OsVista; fechar: () => void; acao: Acao; mudar?: boolean; impedir?: boolean; separar?: () => void; /** Abre a janela da chave Congelada. */ congelar?: () => void;
  /** Na Programação: a mesma janela do efeito da tela, e o horário com cadeado. */
  mud?: ReturnType<typeof useMudar>; extra?: React.ReactNode;
}) {
  const [d, setD] = useState<Detalhe | null>(null);
  const [erro, setErro] = useState("");
  const [hora, setHora] = useState(os.hora);
  const [motivo, setMotivo] = useState(""), [conta, setConta] = useState("");
  useEffect(() => {
    let vivo = true;
    abrirOs(os.id).then((r) => { if (vivo) { if (r.detalhe) setD(r.detalhe); else setErro(r.erro ?? ""); } }).catch(() => vivo && setErro("Não consegui abrir agora."));
    return () => { vivo = false; };
  }, [os.id]);
  const meu = useMudar(acao), { pedir, janela } = mud ?? meu;
  if (janela) return <>{janela}</>;
  // Na oficina (mudar = false) o histórico sai sem as linhas de preço.
  const eventos = (d?.eventos ?? []).filter((e) => mudar || !e.texto.includes("R$"));
  return (
    <Janela titulo={`OS ${os.n}, ${os.maq}`} fechar={fechar}>
      <p>{os.cli}. <b>{os.saida[0].toUpperCase()}{os.saida.slice(1)}</b>{os.critica && <span className="of-r"> · {os.critica}</span>}</p>
      <p className="of-s">{os.sit.texto}. Lavagem: {os.lavagem}. {os.trabalho.rotulo}: {os.trabalho.texto}.</p>
      {congelar && (os.gelo || os.congela) && <div className="of-acoes of-gelada"><ChaveGelo os={os} congela={os.congela} acao={acao} abrir={congelar} />{os.gelo ? <><DadosGelo gelo={os.gelo} /><button type="button" className="of-b" onClick={congelar}>Mudar o prazo</button></> : <span>Congelada</span>}</div>}
      {os.st === "orcar" && congelar && <div className="of-acoes">{os.porque && <span className="of-s">{os.porque}.</span>}<button type="button" className={`of-b${os.naLoja ? " on" : ""}`} aria-pressed={os.naLoja} disabled={acao.ocupado} onClick={() => acao.rodar(() => marcarNaLoja(os.id, !os.naLoja), fechar)} data-teste="na-loja">Cliente esperando na loja</button></div>}
      {mudar && (
        <div className="of-acoes">
          {separar && temPicking(os) && <button type="button" className="of-b p" onClick={separar} data-teste="os-picking">{os.sacola == null ? "Separar e imprimir o picking" : `Abrir a sacola S${os.sacola} e o picking`}</button>}
          <form className="of-hora" onSubmit={(e) => { e.preventDefault(); acao.rodar(() => salvarHoraSaida(os.id, hora)); }}>
            <label htmlFor="of-hora">Hora de saída</label><input id="of-hora" placeholder="10:30" value={hora} onChange={(e) => setHora(e.target.value)} />
            <button className="of-b" disabled={acao.ocupado}>Salvar</button>
          </form>
          {!os.gelo && <button type="button" className="of-b" disabled={acao.ocupado} onClick={() => pedir({ tipo: "frente", id: os.id, sim: !os.prioridade }, fechar)} data-teste="os-frente">{os.prioridade ? "Voltar à ordem normal" : "Passar na frente"}</button>}
          {os.sacolaVazia && <button type="button" className="of-b" disabled={acao.ocupado} onClick={() => acao.rodar(() => liberarSacola(os.id), fechar)} data-teste="os-liberar">Liberar a sacola S{os.sacola}</button>}
          {os.st === "separar" && !os.esperaLavar && !os.completa && <button type="button" className="of-b" disabled={acao.ocupado} onClick={() => acao.rodar(() => liberarSemPeca(os.id), fechar)}>Liberar sem a peça</button>}
        </div>
      )}
      {extra}
      {(mudar || impedir) && podeImpedir(os.st) && (
        <details data-teste="impedida"><summary>Não dá para executar este conserto</summary>
          <form className="of-acoes" onSubmit={(e) => { e.preventDefault(); acao.rodar(() => marcarImpedida(os.id, motivo, conta), fechar); }}>
            <select aria-label="Motivo" value={motivo} onChange={(e) => setMotivo(e.target.value)}><option value="">Escolha o motivo</option>{MOTIVOS_IMPEDIDA.map((m) => <option key={m}>{m}</option>)}</select>
            <input aria-label="O que aconteceu" placeholder="Conte em uma frase para o comercial" maxLength={500} value={conta} onChange={(e) => setConta(e.target.value)} />
            <button className="of-b v" disabled={acao.ocupado || !motivo || !conta.trim()}>Marcar como Impedida</button>
          </form>
          <p className="of-s">A sacola vai para <b>Sacolas a desfazer</b>, até alguém confirmar a volta das peças ao estoque. O comercial é avisado na Chavinha.</p>
        </details>
      )}
      {mudar && d?.baixa && (os.st === "oficina" || os.st === "parada") && <VoltarParaOrcada id={os.id} pecas={d.baixa} acao={acao} fechar={fechar} />}
      {erro && <p className="of-r">{erro}</p>}
      {!d && !erro && <p className="of-s">Abrindo…</p>}
      {d?.aviso && <p className="of-s">{d.aviso}</p>}
      {d?.combinado && <div className="of-comb"><b>Combinado com o cliente (comercial)</b><p>{d.combinado}</p></div>}
      <h3>Peças</h3>
      <PecasDaOs pecas={os.pecas} />
      {d?.relatorio && <><h3>Relatório do orçamento</h3><p className="of-texto">{d.relatorio}</p></>}
      {eventos.length > 0 && <><h3>O que já foi feito</h3><ul className="of-hist">{eventos.map((e, i) => <li key={i}><b>{emHora(e.em)}</b> {e.texto} <small>{e.autor}</small></li>)}</ul></>}
    </Janela>
  );
}

// ───────────── separar e imprimir ─────────────

const un = (q: number) => `${String(q).replace(".", ",")} un.`;

function FolhaColeta({ d }: { d: Separacao }) {
  const l = juntarColeta(d.folhas);
  return (
    <div className="of-a4">
      <h3>{d.lote ? `SUPERMERCADO, LOTE ${d.lote}` : `SEPARAR, OS ${d.folhas[0].n}`}</h3>
      {!d.sacolas && <p><b>{SEM_SACOLAS}</b></p>}
      <table><thead><tr><th>Local</th><th>Peça</th><th>Código</th><th className="n">Pegar</th><th className="n">Estoque</th></tr></thead>
        <tbody>{porParada(l).map((g) => <Fragment key={g.titulo}><tr className="of-parada"><th colSpan={5}>{g.titulo}</th></tr>{g.itens.map((p) => <tr key={p.codigo + p.nome}><td className="of-local">{p.local || "sem local"}</td><td>{p.nome}</td><td>{p.codigo}</td><td className="n"><b>{p.qtd}</b></td><td className="n">{p.saldo == null ? "?" : String(p.saldo).replace(".", ",")}<small>{[textoLivres(p.saldo, sacolasDaPeca(d.sacolas, p.chave)), textoSacolas(sacolasDaPeca(d.sacolas, p.chave))].filter(Boolean).map((t) => <Fragment key={t}><br />{t}</Fragment>)}</small></td></tr>)}</Fragment>)}</tbody>
      </table>
    </div>
  );
}
function Picking({ f, ordem, d: { lote, sacolas } }: { f: FolhaOs; ordem: number; d: Separacao }) {
  return (
    <div className="of-pick">
      <div className="of-pick-s">S{f.sacola}</div><div className="of-pick-os">OS {f.n}</div>
      {lote && <div className="of-pick-lote">{ordem}º / LOTE {lote}</div>}
      <p>{f.maq}<br />{f.saida[0].toUpperCase()}{f.saida.slice(1)}</p>
      {!sacolas && <p><b>{SEM_SACOLAS}</b></p>}
      {f.pecas.map((p) => <div key={p.chave} className="of-pick-p"><b>{p.local || "–"}</b><span>{p.nome}<br />{p.codigo}, <b>{un(p.qtd)}</b><small><br />{textoEstoque(p, sacolas)}</small></span></div>)}
    </div>
  );
}
function Papelada({ d, o }: { d: Separacao; o: TipoPapel }) {
  return <>{o !== "pickings" && <FolhaColeta d={d} />}{o !== "coleta" && <div className="of-picks">{d.folhas.map((f, i) => <Picking key={f.id} f={f} ordem={i + 1} d={d} />)}</div>}</>;
}
/** Imprime só o que foi pedido: a tela some no papel. */
function Impressao({ d, o, fim }: { d: Separacao; o: TipoPapel; fim: () => void }) {
  useEffect(() => {
    const t = setTimeout(() => window.print(), 50);
    window.addEventListener("afterprint", fim);
    return () => { clearTimeout(t); window.removeEventListener("afterprint", fim); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return createPortal(<div className="folha-impressao of of-papel"><Papelada d={d} o={o} /></div>, document.body);
}

/** A OS pede mais de uma: diz quantas há; o resto vai para a compra (gestor, 26/12). */
function QuantasSeparar({ qtd, ocupado, separar }: { qtd: number; ocupado: boolean; separar: (q: number) => void }) {
  const [v, setV] = useState(String(qtd).replace(".", ","));
  const q = Number(v.replace(",", ".")), vale = v.trim() !== "" && q > 0 && q <= qtd, br = (x: number) => String(Math.round(x * 1000) / 1000).replace(".", ",");
  const mudar = (x: number) => setV(br(Math.min(qtd, Math.max(1, x))));
  return (
    <form className="of-acoes" onSubmit={(e) => { e.preventDefault(); if (vale) separar(q); }}>
      <span className="of-qt">
        <button type="button" className="of-b" aria-label="Menos uma" disabled={ocupado || !(q > 1)} onClick={() => mudar(q - 1)}>−</button>
        <input className="of-quantas" aria-label={`Quantidade a separar, de ${br(qtd)}`} inputMode="decimal" value={v} onChange={(e) => setV(e.target.value)} data-teste="quantas" />
        <button type="button" className="of-b" aria-label="Mais uma" disabled={ocupado || !(q < qtd)} onClick={() => mudar(q + 1)}>+</button>
        <span>de {br(qtd)}</span>
      </span>
      <button className="of-b ok" disabled={ocupado || !vale} data-teste="separar-qtd">{vale && q < qtd ? `Separar ${br(q)}, comprar ${br(qtd - q)}` : `Separar ${vale ? br(q) : ""}`}</button>
    </form>
  );
}

export function JanelaSeparar({ ids, fechar, acao }: { ids: number[]; fechar: () => void; acao: Acao }) {
  const [d, setD] = useState<Separacao | null>(null);
  const [erro, setErro] = useState("");
  const [imprimir, setImprimir] = useState<TipoPapel | null>(null);
  // Falta marcada só vira aviso para a Patricia no "Fechar a sacola". `aFechar`: há marca esperando isso.
  const [aFechar, setAFechar] = useState(false), [naoBate, setNaoBate] = useState<Divergente[] | null>(null);
  const termica = useTermica();
  const chave = ids.join(",");
  useEffect(() => {
    let vivo = true;
    abrirSeparacao(chave.split(",").map(Number)).then((r) => { if (vivo) { if (r.dados) { setD(r.dados); setAFechar(r.dados.aFechar); } else setErro(r.erro ?? "Não consegui abrir."); } }).catch(() => vivo && setErro("Não consegui abrir agora."));
    return () => { vivo = false; };
  }, [chave]);
  const responder = (f: FolhaOs, p: FolhaOs["pecas"][number], r: "tem" | "nao" | "desfazer" | number | { de: number; n: string }) =>
    acao.rodar(() => (typeof r !== "object" ? marcarPeca(f.id, p.chave, r) : usarDeOutra(f.id, p.chave, r.de)), (res) => {
      const parte = typeof r === "number" && r < p.qtd, sit = r === "nao" || parte ? "falta" : r === "desfazer" ? "" : "ok";
      const texto = r === "nao" || parte ? (res.ok ?? "falta, a comprar") : r === "desfazer" ? "a separar" : typeof r !== "object" ? "Estoque, na sacola" : `Veio da OS ${r.n}, na sacola`;
      if (sit === "falta") setAFechar(true);
      // Muda na hora, sem ler o Bling de novo.
      const dona = { n: f.n, maq: f.maq, sacola: f.sacola, saida: f.dia }, naSacola = r === "tem" ? p.qtd : typeof r === "number" ? r : 0;
      const sacolas = (l: Reserva[]) => (typeof r === "object" ? passarDeSacola(l, r.n, dona, p.qtd - p.tem) : porNaSacola(l, dona, naSacola));
      setD((x) => x && { ...x, sacolas: x.sacolas && { ...x.sacolas, [p.chave]: sacolas(x.sacolas[p.chave] ?? []) }, folhas: x.folhas.map((y) => (y.id !== f.id ? y : { ...y, pecas: y.pecas.map((z) => (z.chave === p.chave ? { ...z, sit, texto, tem: r === "nao" || r === "desfazer" ? 0 : typeof r === "number" ? r : z.qtd, outra: sit === "ok" ? null : z.outra } : z)) })) });
    });
  const liberar = (f: FolhaOs) => acao.rodar(() => liberarSacola(f.id), () => {
    // Sacola vazia também pode ter divergência: passa pela conferência antes de sair.
    if ((d?.folhas.length ?? 0) < 2) return sair();
    setD((x) => x && { ...x, folhas: x.folhas.filter((y) => y.id !== f.id) });
  });
  const varias = (d?.folhas.length ?? ids.length) > 1, f0 = d?.folhas[0];
  const fecharMesmo = () => acao.rodar(() => fecharSacola(ids), fechar);
  const conferir = () => acao.rodar(async () => {
    const r = await conferirFechamento(ids);
    // O Bling fora do ar não prende ninguém na janela: a marca fica anotada para a próxima vez.
    if (r.erro) setAFechar(false);
    return r;
  }, (r) => { if (r.itens?.length) setNaoBate(r.itens); else fecharMesmo(); });
  // Sair pelo "Fechar", pelo Esc ou por fora, com falta marcada, passa pela mesma conferência.
  const sair = () => { if (aFechar && !naoBate) { if (!acao.ocupado) conferir(); } else fechar(); };
  const nomeSacola = varias ? `as ${d?.folhas.length ?? ids.length} sacolas` : `a sacola S${f0?.sacola}`;
  if (naoBate) return (
    <Janela titulo={`Fechar ${nomeSacola}?`} fechar={fechar}>
      <div data-teste="confirmar-fechar">
        <p>O Bling mostra peça que você não achou. Ao confirmar, a Patricia recebe:</p>
        <ul className="of-lista">{naoBate.map((x) => <li key={`${x.os}|${x.codigo}`}><span><b>{x.nome}</b><small>{x.codigo}, OS {x.os}{x.sacola != null && `, S${x.sacola}`}</small></span><span className="of-am">Bling {String(x.saldo).replace(".", ",")}, você achou {String(x.achou).replace(".", ",")}</span></li>)}</ul>
        <p className="of-s">Se marcou errado, volte e toque em “Desfazer”. Nada foi avisado ainda.</p>
        <div className="of-acoes">
          <button type="button" className="of-b" disabled={acao.ocupado} onClick={() => setNaoBate(null)} data-teste="voltar-corrigir">Voltar e corrigir</button>
          <button type="button" className="of-b" disabled={acao.ocupado} onClick={fechar} data-teste="sair-sem-fechar">Sair sem fechar</button>
          <button type="button" className="of-b p" disabled={acao.ocupado} onClick={fecharMesmo} data-teste="confirmar-divergencia">Confirmar e avisar a Patricia</button>
        </div>
      </div>
    </Janela>
  );
  return (
    <Janela titulo={varias ? `Supermercado${d?.lote ? ` do lote ${d.lote}` : ""}` : f0 ? `Sacola S${f0.sacola}, OS ${f0.n}` : "Separar"} fechar={sair} larga>
      {erro && <p className="of-r">{erro}</p>}
      {!d && !erro && <p className="of-s">Lendo o saldo e o local no Bling…</p>}
      {d && (
        <>
          <div className="of-acoes">
            <button type="button" className="of-b p" disabled={termica.ocupado} onClick={() => termica.imprimir(d, varias ? "tudo" : "pickings")} data-teste="imprimir-tudo">{varias ? "Imprimir tudo" : "Imprimir o picking"}</button>
            <button type="button" className="of-b" disabled={termica.ocupado} onClick={() => termica.imprimir(d, "coleta")} data-teste="imprimir-coleta">Só a folha de coleta</button>
            {varias && <button type="button" className="of-b" disabled={termica.ocupado} onClick={() => termica.imprimir(d, "pickings")}>Só os pickings</button>}
            <button type="button" className="of-ln" onClick={() => setImprimir(varias ? "tudo" : "pickings")} data-teste="imprimir-outra">Usar outra impressora</button>
          </div>
          {termica.aviso}
          {varias && <p className="of-s">A folha de coleta sai primeiro, depois um picking para grampear em cada sacola.</p>}
          {d.semBling && <p className="of-r">O Bling não respondeu: o papel sai sem o local e sem o saldo. Feche e abra de novo para tentar.</p>}
          {!d.sacolas && <p className="of-r" data-teste="sem-sacolas">Não consegui ler as sacolas: o estoque pode incluir peça já separada para outra OS. O papel também avisa. Feche e abra de novo para tentar.</p>}
          <h3>{varias ? "Depois de coletar, marque as peças de cada OS" : "Marque cada peça"}</h3>
          {d.folhas.map((f) => (
            <div key={f.id} className="of-sep" data-teste={`separar-${f.n}`}>
              <p><b>S{f.sacola} · OS {f.n}</b> {f.maq} <span className="of-s">{f.saida}</span></p>
              {f.pecas.every((p) => p.sit !== "ok" && !p.tem)
                ? <button type="button" className="of-b" disabled={acao.ocupado} onClick={() => liberar(f)} data-teste="liberar-sacola">Liberar a sacola S{f.sacola}</button>
                : <p className="of-s">Com peça dentro, a sacola não pode ser liberada.</p>}
              {!f.pecas.length && <p className="of-s">Sem peça para trocar.</p>}
              {f.pecas.map((p) => (
                <div key={p.chave} className="of-sep-p">
                  <b className="of-local">{p.local || "–"}</b>
                  <span>{p.nome}<small>{p.codigo || "sem código"}, {un(p.qtd)}{`, ${textoEstoque(p, d.sacolas)}`}</small></span>
                  {p.sit === "" ? (
                    <span className="of-acoes">
                      {p.qtd > 1 ? <QuantasSeparar qtd={p.qtd} ocupado={acao.ocupado} separar={(q) => responder(f, p, q)} />
                        : <button type="button" className="of-b ok" disabled={acao.ocupado} onClick={() => responder(f, p, "tem")} data-teste="tem">Na sacola</button>}
                      <button type="button" className="of-b v" disabled={acao.ocupado} onClick={() => responder(f, p, "nao")} data-teste="nao-tem">Não tem</button>
                    </span>
                  ) : (
                    <span className="of-acoes"><span className={p.sit === "ok" ? "of-o" : "of-am"}>{p.texto}</span>
                      {p.sit !== "marcus" && p.sit !== "comprada" && <button type="button" className="of-ln" disabled={acao.ocupado} onClick={() => responder(f, p, "desfazer")}>Desfazer</button>}</span>
                  )}
                  {p.outra && p.sit !== "ok" && p.sit !== "marcus" && p.sit !== "comprada" && (
                    <button type="button" className="of-b of-outra" disabled={acao.ocupado} onClick={() => responder(f, p, { de: p.outra!.id, n: p.outra!.n })}>
                      Usar a da {p.outra.sacola ? `sacola S${p.outra.sacola}, ` : ""}OS {p.outra.n}, que {p.outra.saida}
                    </button>
                  )}
                </div>
              ))}
            </div>
          ))}
          {d.folhas.length > 0 && <div className="of-acoes"><button type="button" className="of-b ok" disabled={acao.ocupado || d.folhas.some((f) => f.pecas.some((p) => p.sit === ""))} onClick={conferir} data-teste="fechar-sacola">Fechar {nomeSacola}</button>
            {d.folhas.some((f) => f.pecas.some((p) => p.sit === "")) && <span className="of-s">Marque todas as peças para fechar.</span>}</div>}
          <details><summary>Ver o papel antes de imprimir</summary><Papelada d={d} o="tudo" /></details>
        </>
      )}
      {d && imprimir && <Impressao key={imprimir} d={d} o={imprimir} fim={() => setImprimir(null)} />}
    </Janela>
  );
}
