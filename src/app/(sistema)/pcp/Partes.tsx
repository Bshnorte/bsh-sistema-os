"use client";

import { Fragment, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { MOTIVOS_IMPEDIDA, podeImpedir } from "@/lib/oficina";
import { temPicking, type OsVista } from "@/lib/oficina-visao";
import { juntarColeta, textoEstoque, type TipoPapel } from "@/lib/picking-termica";
import { textoLivre } from "@/lib/reservas";
import { lerLocal, porParada, ROTA } from "@/lib/rota-estoque";
import { useTermica } from "./Termica";
import {
  abrirOs, abrirSeparacao, apagarObs, lerObs, liberarSacola, liberarSemPeca, mandarParaOficina, marcarImpedida, marcarPeca, salvarHoraSaida, salvarObs, usarDeOutra,
  type Detalhe, type FolhaOs, type Obs, type RMandar, type Separacao,
} from "./acoes";
import { useMudar } from "./Efeito";
import { Janela, PecasDaOs, useAcao } from "./ui";

type Acao = ReturnType<typeof useAcao>;
const emHora = (iso: string) => new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Manaus", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

/** Henrique digita o número da OS com a sacola pronta; o sistema confere peças e lavagem. */
export function CampoMandar({ acao, prontas, inicial }: { acao: Acao; prontas?: { n: string; sacola: number | null }[]; inicial?: string }) {
  const [n, setN] = useState(inicial ?? "");
  const [falta, setFalta] = useState<{ n: string; l: NonNullable<RMandar["faltando"]> } | null>(null);
  const mandar = (num: string, liberar = false) => acao.rodar(() => mandarParaOficina(num, liberar), (r: RMandar) => {
    if (r.faltando) setFalta({ n: num, l: r.faltando });
    else { setN(""); setFalta(null); }
  });
  return (
    <section className="of-mandar">
      <form onSubmit={(e) => { e.preventDefault(); if (n.trim()) mandar(n); }}>
        <label htmlFor="of-num">OS pronta para a oficina</label>
        <input id="of-num" inputMode="numeric" autoComplete="off" placeholder="Digite o número" value={n} onChange={(e) => setN(e.target.value)} data-teste="mandar-numero" />
        <button className="of-b ok" disabled={acao.ocupado || !n.trim()} data-teste="mandar">Mandar para a oficina</button>
      </form>
      {prontas && prontas.length > 0 && (
        <p>A IA lembra que já {prontas.length > 1 ? "estão prontas" : "está pronta"}: {prontas.slice(0, 12).map((p) => <button key={p.n} type="button" className="of-ln" onClick={() => setN(p.n)}>{p.n}{p.sacola ? `, S${p.sacola}` : ""}</button>)}</p>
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

/** Tudo da OS para o PCP, sem valores: peças, combinado, relatório, histórico e o que dá para mudar. */
export function JanelaOs({ os, fechar, acao, mudar = true, impedir = false, separar, mud, extra }: {
  os: OsVista; fechar: () => void; acao: Acao; mudar?: boolean; impedir?: boolean; separar?: () => void;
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
      {mudar && (
        <div className="of-acoes">
          {separar && temPicking(os) && <button type="button" className="of-b p" onClick={separar} data-teste="os-picking">{os.sacola == null ? "Separar e imprimir o picking" : `Abrir a sacola S${os.sacola} e o picking`}</button>}
          <form className="of-hora" onSubmit={(e) => { e.preventDefault(); acao.rodar(() => salvarHoraSaida(os.id, hora)); }}>
            <label htmlFor="of-hora">Hora de saída</label><input id="of-hora" placeholder="10:30" value={hora} onChange={(e) => setHora(e.target.value)} />
            <button className="of-b" disabled={acao.ocupado}>Salvar</button>
          </form>
          <button type="button" className="of-b" disabled={acao.ocupado} onClick={() => pedir({ tipo: "frente", id: os.id, sim: !os.prioridade }, fechar)} data-teste="os-frente">{os.prioridade ? "Voltar à ordem normal" : "Passar na frente"}</button>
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

/** Mapa do estoque visto da porta, só na tela: quantas peças faltam pegar em cada estante, na ordem do caminho. */
function MapaColeta({ d }: { d: Separacao }) {
  const l = juntarColeta(d.folhas), paradas = l.map((p) => lerLocal(p.local)?.parada), usadas = [...new Set(paradas)].filter((x) => x !== undefined);
  const fora = paradas.filter((x) => x === undefined).length;
  if (!l.length || !usadas.length) return null;
  const quadro = (id: string) => {
    const i = ROTA.findIndex((r) => r.id === id), n = paradas.filter((x) => x === i).length;
    return <div key={id} className={`of-est${n ? " tem" : ""}${id === "PRAT" ? " fundo" : ""}`}><b>{id === "LOC" ? "Escaninhos" : id}</b><span>{n ? `${usadas.indexOf(i) + 1}ª parada, ${n} ${n > 1 ? "peças" : "peça"}` : "nada"}</span></div>;
  };
  return (
    <details open data-teste="mapa-coleta"><summary>Caminho no estoque</summary>
      <div className="of-mapa">{["PRAT", "A", "C", "B", "D", "H", "E", "G", "LOC"].map(quadro)}<div className="of-porta">Porta</div></div>
      {fora > 0 && <p className="of-s">{fora} {fora > 1 ? "peças sem local que dê para achar no mapa ficam" : "peça sem local que dê para achar no mapa fica"} no fim da folha.</p>}
    </details>
  );
}
function FolhaColeta({ d }: { d: Separacao }) {
  const l = juntarColeta(d.folhas);
  return (
    <div className="of-a4">
      <h3>{d.lote ? `SUPERMERCADO, LOTE ${d.lote}` : `SEPARAR, OS ${d.folhas[0].n}`}</h3>
      <table><thead><tr><th>Local</th><th>Peça</th><th>Código</th><th className="n">Pegar</th><th className="n">Estoque</th></tr></thead>
        <tbody>{porParada(l).map((g) => <Fragment key={g.titulo}><tr className="of-parada"><th colSpan={5}>{g.titulo}</th></tr>{g.itens.map((p) => <tr key={p.codigo + p.nome}><td className="of-local">{p.local || "sem local"}</td><td>{p.nome}</td><td>{p.codigo}</td><td className="n"><b>{p.qtd}</b></td><td className="n">{p.saldo ?? "?"}{p.outras && <small>{p.livre != null && <><br />{textoLivre(p.livre)}</>}<br />{p.outras}</small>}</td></tr>)}</Fragment>)}</tbody>
      </table>
    </div>
  );
}
function Picking({ f, ordem, lote }: { f: FolhaOs; ordem: number; lote: number | null }) {
  return (
    <div className="of-pick">
      <div className="of-pick-s">S{f.sacola}</div><div className="of-pick-os">OS {f.n}</div>
      {lote && <div className="of-pick-lote">{ordem}º / LOTE {lote}</div>}
      <p>{f.maq}<br />{f.saida[0].toUpperCase()}{f.saida.slice(1)}</p>
      {f.pecas.map((p) => <div key={p.chave} className="of-pick-p"><b>{p.local || "–"}</b><span>{p.nome}<br />{p.codigo}, <b>{un(p.qtd)}</b>{textoEstoque(p) && <small><br />{textoEstoque(p)}</small>}</span></div>)}
    </div>
  );
}
function Papelada({ d, o }: { d: Separacao; o: TipoPapel }) {
  return <>{o !== "pickings" && <FolhaColeta d={d} />}{o !== "coleta" && <div className="of-picks">{d.folhas.map((f, i) => <Picking key={f.id} f={f} ordem={i + 1} lote={d.lote} />)}</div>}</>;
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
  const termica = useTermica();
  const chave = ids.join(",");
  useEffect(() => {
    let vivo = true;
    abrirSeparacao(chave.split(",").map(Number)).then((r) => { if (vivo) { if (r.dados) setD(r.dados); else setErro(r.erro ?? "Não consegui abrir."); } }).catch(() => vivo && setErro("Não consegui abrir agora."));
    return () => { vivo = false; };
  }, [chave]);
  const responder = (f: FolhaOs, p: FolhaOs["pecas"][number], r: "tem" | "nao" | "desfazer" | number | { de: number; n: string }) =>
    acao.rodar(() => (typeof r !== "object" ? marcarPeca(f.id, p.chave, r) : usarDeOutra(f.id, p.chave, r.de)), (res) => {
      const parte = typeof r === "number" && r < p.qtd, sit = r === "nao" || parte ? "falta" : r === "desfazer" ? "" : "ok";
      const texto = r === "nao" || parte ? (res.ok ?? "falta, a comprar") : r === "desfazer" ? "a separar" : typeof r !== "object" ? "Estoque, na sacola" : `Veio da OS ${r.n}, na sacola`;
      // Muda na hora, sem ler o Bling de novo.
      setD((x) => x && { ...x, folhas: x.folhas.map((y) => (y.id !== f.id ? y : { ...y, pecas: y.pecas.map((z) => (z.chave === p.chave ? { ...z, sit, texto, tem: r === "nao" || r === "desfazer" ? 0 : typeof r === "number" ? r : z.qtd, outra: sit === "ok" ? null : z.outra } : z)) })) });
    });
  const liberar = (f: FolhaOs) => acao.rodar(() => liberarSacola(f.id), () => {
    if ((d?.folhas.length ?? 0) < 2) return fechar();
    setD((x) => x && { ...x, folhas: x.folhas.filter((y) => y.id !== f.id) });
  });
  const varias = (d?.folhas.length ?? ids.length) > 1, f0 = d?.folhas[0];
  return (
    <Janela titulo={varias ? `Supermercado${d?.lote ? ` do lote ${d.lote}` : ""}` : f0 ? `Sacola S${f0.sacola}, OS ${f0.n}` : "Separar"} fechar={fechar} larga>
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
          <MapaColeta d={d} />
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
                  <span>{p.nome}<small>{p.codigo || "sem código"}, {un(p.qtd)}{textoEstoque(p) && `, ${textoEstoque(p)}`}</small></span>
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
          <details><summary>Ver o papel antes de imprimir</summary><Papelada d={d} o="tudo" /></details>
        </>
      )}
      {d && imprimir && <Impressao key={imprimir} d={d} o={imprimir} fim={() => setImprimir(null)} />}
    </Janela>
  );
}
