"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { impedimentos, pendencias, precoFinal, textoDisponivel, totais, type ConteudoOrc, type Disponivel, type PecaOrc, type PerguntaLaudo } from "@/lib/orcamento-tecnico";
import type { PecaAchada } from "@/lib/pecas-base";
import { abrirOs, type Detalhe } from "../../pcp/acoes";
import { abrirOrcamento, concluirOrcamento, laudoDaIA, procurarPecas, reabrirOrcamento, salvarOrcamento, verPecas } from "../orcamento-acoes";
import { EscolherNoDesenho, type PecaDoDesenho } from "./EscolherNoDesenho";

// Orçamento do técnico (gestor, 01/01/2027): toca nas peças do desenho, a IA escreve o laudo, e o Bling recebe sozinho.
// Salva sozinho no sistema e, antes disso, neste computador: internet ou Bling fora do ar não perdem o trabalho.

const reais = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const novoId = () => crypto.randomUUID();
/** Um por aba do navegador: recarregar a página continua a mesma edição. */
function estaAba(): string { const k = "orc-aba"; let v = sessionStorage.getItem(k); if (!v) { v = novoId(); sessionStorage.setItem(k, v); } return v; }
type Copia = { revisao: number; conteudo: ConteudoOrc };
const chaveCopia = (id: number) => `orc-${id}`;
const lerCopia = (id: number): Copia | null => { try { return JSON.parse(localStorage.getItem(chaveCopia(id)) ?? "null"); } catch { return null; } };
const porCopia = (id: number, c: Copia | null) => { try { if (c) localStorage.setItem(chaveCopia(id), JSON.stringify(c)); else localStorage.removeItem(chaveCopia(id)); } catch { /* sem espaço: fica o salvamento no sistema */ } };

type Estado = { tipo: "abrindo" } | { tipo: "erro"; texto: string } | { tipo: "outro"; nome: string; meu: boolean } | { tipo: "concluido" } | { tipo: "edita" };

export function Orcamento({ id, n, pessoa, fechar, pronto }: { id: number; n: string; pessoa: string; fechar: () => void; pronto: (texto: string) => void }) {
  const [estado, setEstado] = useState<Estado>({ tipo: "abrindo" }), [cab, setCab] = useState({ maquina: "", problema: "" });
  const [c, setC] = useState<ConteudoOrc | null>(null), [salvo, setSalvo] = useState<"salvo" | "salvando" | "local">("salvo"), [perdida, setPerdida] = useState<Copia | null>(null);
  const [disp, setDisp] = useState<Record<string, Disponivel | null>>({}), [aviso, setAviso] = useState(""), [revisar, setRevisar] = useState(false), [leu, setLeu] = useState(false), [ocupado, setOcupado] = useState(false);
  const [detalhe, setDetalhe] = useState<Detalhe | null>(null);
  const rev = useRef(0), atual = useRef<ConteudoOrc | null>(null), sujo = useRef(false), emVoo = useRef<Promise<void> | null>(null);

  const receber = useCallback((conteudo: ConteudoOrc, revisao: number, mudou = false) => { rev.current = revisao; atual.current = conteudo; sujo.current = mudou; setC(conteudo); setEstado({ tipo: "edita" }); }, []);
  const abrir = useCallback(async (forcar = false) => {
    const aba = estaAba(), r = await abrirOrcamento(id, aba, pessoa, forcar).catch(() => ({ erro: "Sem resposta do sistema. Confira a internet e abra de novo." }));
    if ("erro" in r) return setEstado({ tipo: "erro", texto: r.erro });
    setCab({ maquina: r.maquina, problema: r.problema });
    if (r.orc.estado === "concluido") return setEstado({ tipo: "concluido" });
    if (r.orc.editor !== aba) return setEstado({ tipo: "outro", nome: r.orc.editor_nome ?? "Outra pessoa", meu: false });
    const copia = lerCopia(id), igual = copia && JSON.stringify(copia.conteudo) === JSON.stringify(r.orc.conteudo);
    // A cópia deste computador continua de onde o sistema parou: vale ela. Se o sistema andou, a pessoa escolhe.
    if (copia && !igual && copia.revisao === r.orc.revisao) return receber(copia.conteudo, r.orc.revisao, true);
    setPerdida(copia && !igual ? copia : null);
    receber(r.orc.conteudo, r.orc.revisao);
  }, [id, pessoa, receber]);
  useEffect(() => { let vivo = true; void Promise.resolve().then(() => { if (vivo) void abrir(); }); void abrirOs(id).then((r) => { if (vivo && r.detalhe) setDetalhe(r.detalhe); }).catch(() => {}); return () => { vivo = false; }; }, [abrir, id]);

  /** Salva o que estiver pendente. Um envio por vez: o seguinte leva tudo o que mudou no meio. */
  const salvar = useCallback(async (): Promise<boolean> => {
    if (emVoo.current) await emVoo.current;
    if (!sujo.current || !atual.current) return true;
    let foi = false;
    emVoo.current = (async () => {
      const enviado = atual.current!; sujo.current = false; setSalvo("salvando");
      const r = await salvarOrcamento(id, estaAba(), rev.current, enviado).catch(() => ({ erro: "sem internet" } as { erro: string; tipo?: string }));
      if ("revisao" in r) { rev.current = r.revisao; foi = true; if (!sujo.current) { porCopia(id, null); setSalvo("salvo"); } else porCopia(id, { revisao: r.revisao, conteudo: atual.current! }); return; }
      sujo.current = true;
      if (r.tipo === "editor" || r.tipo === "velha") setEstado({ tipo: "outro", nome: "Outra pessoa ou outra aba", meu: false });
      else if (r.tipo === "concluido") setEstado({ tipo: "concluido" });
      else setSalvo("local");
    })();
    await emVoo.current; emVoo.current = null;
    return foi;
  }, [id]);
  const mudar = useCallback((f: (x: ConteudoOrc) => ConteudoOrc) => {
    if (!atual.current) return;
    const x = f(atual.current); atual.current = x; sujo.current = true; setC(x); setLeu(false); setSalvo((s) => (s === "local" ? s : "salvando")); porCopia(id, { revisao: rev.current, conteudo: x });
  }, [id]);
  useEffect(() => { if (!c || estado.tipo !== "edita" || !sujo.current) return; const t = setTimeout(() => void salvar(), 1200); return () => clearTimeout(t); }, [c, estado.tipo, salvar]);
  // Sem internet: tenta de novo sozinho até entrar.
  useEffect(() => { const t = setInterval(() => { if (sujo.current && !emVoo.current) void salvar(); }, 15_000); return () => clearInterval(t); }, [salvar]);

  // Fechou a janela no meio: salva o que faltava.
  useEffect(() => () => { if (sujo.current) void salvar(); }, [salvar]);

  // Estoque das peças que já estavam no rascunho.
  const codigos = useMemo(() => (c?.pecas ?? []).filter((p) => p.produtoId && p.codigo && !(p.codigo in disp)).map((p) => p.codigo), [c, disp]);
  useEffect(() => {
    if (!codigos.length) return;
    const t = setTimeout(() => { void verPecas(id, codigos).then((r) => setDisp((d) => ({ ...Object.fromEntries(codigos.map((k) => [k, "pecas" in r ? r.pecas[k]?.disp ?? null : null])), ...d }))).catch(() => {}); }, 300);
    return () => clearTimeout(t);
  }, [codigos, id]);

  const por = useCallback((a: PecaAchada | null, pedido: { codigo: string; nome: string; posicao?: string; desenho?: string }) => {
    if (a) setDisp((d) => ({ ...d, [a.codigo]: a.disp }));
    mudar((x) => {
      const ja = x.pecas.find((p) => (a ? p.produtoId === a.produtoId : p.produtoId == null && p.codigo === pedido.codigo && p.nome === pedido.nome));
      // Já estava pela busca: o toque no desenho só marca, não soma outra.
      if (ja && pedido.desenho && !ja.desenho) return { ...x, pecas: x.pecas.map((p) => (p === ja ? { ...p, posicao: pedido.posicao, desenho: pedido.desenho } : p)) };
      if (ja) return { ...x, pecas: x.pecas.map((p) => (p === ja ? { ...p, qtd: p.qtd + 1 } : p)) };
      const nova: PecaOrc = { uid: novoId(), produtoId: a?.produtoId ?? null, codigo: a?.codigo ?? pedido.codigo, nome: a?.nome || pedido.nome, qtd: 1, lista: a?.preco ?? null, ...(pedido.posicao ? { posicao: pedido.posicao } : {}), ...(pedido.desenho ? { desenho: pedido.desenho } : {}) };
      return { ...x, pecas: [...x.pecas, nova] };
    });
  }, [mudar]);
  const doDesenho = useCallback(async (p: PecaDoDesenho) => {
    const ja = atual.current?.pecas.find((x) => x.desenho === p.codigo);
    if (ja) return mudar((x) => ({ ...x, pecas: x.pecas.filter((y) => y.uid !== ja.uid) }));
    setAviso("");
    const r = await verPecas(id, [p.codigo, ...(p.substituto ? [p.substituto] : [])]).catch(() => null);
    const a = r && "pecas" in r ? r.pecas[p.codigo] ?? (p.substituto ? r.pecas[p.substituto] : undefined) ?? null : null;
    if (!r || "erro" in r) setAviso(`Não consegui ler o cadastro de ${p.nome}. Ela entrou como pendente para o consultor.`);
    por(a, { codigo: p.codigo, nome: p.nome, posicao: p.posicao, desenho: p.codigo });
  }, [id, mudar, por]);

  if (estado.tipo === "abrindo") return <p className="of-s">Abrindo o orçamento…</p>;
  if (estado.tipo === "erro") return <><p className="of-r" data-teste="orc-erro">{estado.texto}</p><button type="button" className="of-b" onClick={() => { setEstado({ tipo: "abrindo" }); void abrir(); }}>Tentar de novo</button></>;
  if (estado.tipo === "concluido") return (
    <div data-teste="orc-concluido"><p>O orçamento da OS {n} já foi concluído.</p>{aviso && <p className="of-r">{aviso}</p>}<div className="of-acoes"><button type="button" className="of-b p" disabled={ocupado} data-teste="orc-corrigir" onClick={async () => {
      setOcupado(true); const r = await reabrirOrcamento(id, estaAba(), pessoa).catch(() => ({ erro: "Sem resposta do sistema. Tente de novo." })); setOcupado(false);
      if ("erro" in r) return setAviso(r.erro); setAviso(""); porCopia(id, null); receber(r.orc.conteudo, r.orc.revisao);
    }}>Corrigir</button><button type="button" className="of-b" onClick={fechar}>Fechar</button></div></div>
  );
  if (estado.tipo === "outro") return (
    <div data-teste="orc-outro"><p><b>{estado.nome}</b> está com este orçamento aberto. Só uma pessoa edita por vez.</p>{c && <p className="of-s">O que você tinha feito está guardado neste computador.</p>}
      <div className="of-acoes"><button type="button" className="of-b" onClick={() => void abrir()}>Ver se já liberou</button><button type="button" className="of-b v" onClick={() => void abrir(true)} data-teste="orc-assumir">Sou eu em outra tela, continuar aqui</button></div></div>
  );
  if (!c) return null;

  const pend = pendencias(c), t = totais(c), erros = impedimentos(c);
  const qtd = (uid: string, d: number) => mudar((x) => ({ ...x, pecas: x.pecas.map((p) => (p.uid === uid ? { ...p, qtd: Math.max(1, p.qtd + d) } : p)) }));
  const concluir = async () => {
    setOcupado(true); setAviso("");
    await salvar();
    const r = sujo.current ? { erro: "Sem ligação com o sistema. O orçamento está guardado neste computador. Conclua quando a internet voltar." } : await concluirOrcamento(id, estaAba(), rev.current, c, pessoa).catch(() => ({ erro: "Não tive a confirmação. Abra a OS de novo para ver se concluiu." }));
    setOcupado(false);
    if ("erro" in r) return setAviso(r.erro);
    porCopia(id, null); pronto(`OS ${n}: ${r.ok}`);
  };
  return (
    <div className="orc" data-teste="orc">
      <div className="of-entre"><p><b>{cab.maquina}</b>{cab.problema && <><br /><span className="of-s">Cliente contou: {cab.problema}</span></>}</p>
        <span className={salvo === "local" ? "of-tg a" : "of-s"} role="status" data-teste="orc-salvo">{salvo === "salvo" ? "Salvo" : salvo === "salvando" ? "Salvando…" : "Guardado neste computador, esperando a internet"}</span></div>
      {perdida && <div className="of-comb"><p>Este computador tem uma cópia antiga deste orçamento que não chegou ao sistema.</p><div className="of-acoes"><button type="button" className="of-b" onClick={() => { const x = perdida.conteudo; setPerdida(null); mudar(() => x); }}>Usar a cópia</button><button type="button" className="of-b" onClick={() => { setPerdida(null); porCopia(id, null); }}>Descartar</button></div></div>}
      <div className="of-duo">
        <div>
          <h3>Toque nas peças que precisam ser trocadas</h3>
          {detalhe ? detalhe.versoes.length ? <EscolherNoDesenho versoes={detalhe.versoes} certeza={detalhe.certeza} marcadas={c.pecas.flatMap((p) => (p.desenho ? [p.desenho] : []))} escolher={doDesenho} /> : <p className="of-s">Ainda não temos o desenho desta máquina. Procure a peça pelo nome ou código.</p> : <p className="of-s">Abrindo o desenho…</p>}
          <Busca id={id} por={por} />
        </div>
        <div>
          <h3>Peças ({c.pecas.length})</h3>
          {!c.pecas.length && <p className="of-s">Nenhuma peça ainda. Se for só mão de obra, pode concluir sem peça.</p>}
          {c.pecas.map((p) => {
            const falta = pend.find((x) => x.uid === p.uid), d = textoDisponivel(disp[p.codigo] ?? null, p.qtd), v = precoFinal(p);
            return (
              <div key={p.uid} className="orc-peca" data-teste="orc-peca">
                <span><b>{p.nome}</b><br /><span className="of-s">{p.codigo || "sem código"}{p.posicao && `, nº ${p.posicao}`}</span><br />
                  {falta ? <span className="of-tg a">{falta.tipo === "sem_cadastro" ? "Sem cadastro, o consultor resolve" : "Sem preço, o consultor resolve"}</span> : <><span className={`of-tg${d.ok ? " o" : " a"}`}>{d.texto}</span> {reais((v ?? 0) * p.qtd)}</>}</span>
                <span className="orc-qtd"><button type="button" className="of-b" aria-label={`Menos uma: ${p.nome}`} onClick={() => (p.qtd > 1 ? qtd(p.uid, -1) : mudar((x) => ({ ...x, pecas: x.pecas.filter((y) => y.uid !== p.uid) })))}>−</button><b>{p.qtd}</b><button type="button" className="of-b" aria-label={`Mais uma: ${p.nome}`} onClick={() => qtd(p.uid, 1)}>+</button></span>
              </div>
            );
          })}
          {c.servicos.map((s, i) => <div key={i} className="orc-peca"><span>{s.nome || "Mão de obra"}<br /><span className="of-s">da entrada</span></span><span>{reais(s.preco * s.horas)}</span></div>)}
          {t.desconto > 0 && <div className="orc-peca"><span>Desconto da OS</span><span>− {reais(t.desconto)}</span></div>}
          <p className="orc-total"><b>Total {reais(t.total)}</b>{pend.length > 0 && <span className="of-am"> parcial, sem {pend.length === 1 ? "a pendência" : `as ${pend.length} pendências`}</span>}</p>
          <Laudo id={id} c={c} mudar={mudar} />
          <label htmlFor="orc-local">Onde a máquina ficou guardada</label><div className="of-acoes"><input id="orc-local" maxLength={20} placeholder="Ex.: B-03" value={c.local} onChange={(e) => mudar((x) => ({ ...x, local: e.target.value.toUpperCase() }))} data-teste="orc-local" /></div>
        </div>
      </div>
      {aviso && <p className="of-r" role="alert" data-teste="orc-aviso">{aviso}</p>}
      {revisar && (
        <div className="of-comb" data-teste="orc-revisar">
          {erros.length > 0 ? <><b>Falta acertar</b>{erros.map((e) => <p key={e}>{e}</p>)}</> : <>
            {pend.length > 0 && <><b>Vai como parcial. O consultor resolve:</b>{pend.map((p) => <p key={p.uid}>{p.texto}</p>)}</>}
            <label className="of-ch lg"><input type="checkbox" checked={leu} onChange={(e) => setLeu(e.target.checked)} data-teste="orc-confirma" />Conferi as peças e o laudo</label>
            <div className="of-acoes"><button type="button" className="of-b ok gd" disabled={!leu || ocupado} onClick={() => void concluir()} data-teste="orc-confirmar">{ocupado ? "Concluindo…" : "Concluir orçamento"}</button></div></>}
        </div>
      )}
      <div className="of-acoes">{(!revisar || erros.length > 0) && <button type="button" className="of-b ok gd" onClick={() => setRevisar(true)} data-teste="orc-concluir">Terminar o orçamento</button>}<button type="button" className="of-b gd" onClick={() => { void salvar(); fechar(); }}>Guardar e fechar</button></div>
    </div>
  );
}

function Busca({ id, por }: { id: number; por: (a: PecaAchada | null, p: { codigo: string; nome: string }) => void }) {
  const [q, setQ] = useState(""), [l, setL] = useState<PecaAchada[] | null>(null), [erro, setErro] = useState(""), [lendo, setLendo] = useState(false), [nome, setNome] = useState(""), [cod, setCod] = useState("");
  const buscar = async () => { setLendo(true); setErro(""); const r = await procurarPecas(id, q).catch(() => ({ erro: "Sem internet. Escreva a peça em “Peça sem cadastro”." })); setLendo(false); if ("erro" in r) { setErro(r.erro); setL(null); } else setL(r.pecas); };
  return (
    <div className="orc-busca">
      <form className="of-form" onSubmit={(e) => { e.preventDefault(); void buscar(); }}><input aria-label="Procurar peça pelo nome ou código" placeholder="Procurar peça pelo nome ou código" value={q} onChange={(e) => setQ(e.target.value)} data-teste="orc-busca" /><button className="of-b" disabled={lendo || q.trim().length < 3}>{lendo ? "Procurando…" : "Procurar"}</button></form>
      {erro && <p className="of-r">{erro}</p>}
      {l && !l.length && <p className="of-s" data-teste="orc-nada">Não achei no cadastro. Use “Peça sem cadastro”.</p>}
      {l?.map((p) => <button key={p.produtoId} type="button" className="of-b orc-achada" onClick={() => { por(p, p); setL(null); setQ(""); }} data-teste="orc-achada"><span><b>{p.nome}</b><br /><span className="of-s">{p.codigo}, {p.preco ? reais(p.preco) : "sem preço"}, {textoDisponivel(p.disp, 1).texto}</span></span><span>Pôr</span></button>)}
      <details><summary>Peça sem cadastro</summary>
        <form className="of-form" onSubmit={(e) => { e.preventDefault(); por(null, { codigo: cod.trim(), nome: nome.trim() }); setNome(""); setCod(""); }}><input aria-label="Nome da peça" placeholder="Nome da peça" value={nome} onChange={(e) => setNome(e.target.value)} data-teste="orc-livre-nome" /><input className="q" aria-label="Código, se souber" placeholder="Código" value={cod} onChange={(e) => setCod(e.target.value)} /><button className="of-b" disabled={nome.trim().length < 3} data-teste="orc-livre">Pôr</button></form></details>
    </div>
  );
}

function Laudo({ id, c, mudar }: { id: number; c: ConteudoOrc; mudar: (f: (x: ConteudoOrc) => ConteudoOrc) => void }) {
  const [perguntas, setPerguntas] = useState<PerguntaLaudo[]>([]), [resp, setResp] = useState<Record<string, string>>({}), [erro, setErro] = useState(""), [lendo, setLendo] = useState(false);
  const pedir = async (conteudo: ConteudoOrc, soEscrever: boolean) => {
    setLendo(true); setErro("");
    const r = await laudoDaIA(id, conteudo, soEscrever).catch(() => ({ erro: "Sem internet. Escreva o laudo à mão ou tente de novo." }));
    setLendo(false);
    if ("erro" in r) return setErro(r.erro);
    setPerguntas(r.perguntas); setResp({});
    if (r.laudo) mudar((x) => ({ ...x, laudo: r.laudo, laudoOrigem: "ia" }));
  };
  const responder = () => {
    const novas = perguntas.map((p) => ({ pergunta: p.pergunta, resposta: resp[p.pergunta] ?? "Não sei informar" })), x = { ...c, respostas: [...c.respostas, ...novas] };
    mudar((y) => ({ ...y, respostas: [...y.respostas, ...novas] })); void pedir(x, true);
  };
  return (
    <div>
      <h3>Laudo</h3>
      <label htmlFor="orc-obs">Conte o que você viu, em poucas palavras (se quiser)</label><input id="orc-obs" className="orc-largo" placeholder="Ex.: induzido queimado, rolamento com folga" value={c.observacao} onChange={(e) => mudar((x) => ({ ...x, observacao: e.target.value }))} data-teste="orc-obs" />
      <div className="of-acoes"><button type="button" className="of-b p" disabled={lendo} onClick={() => void pedir(c, false)} data-teste="orc-ia">{lendo ? "A IA está escrevendo…" : c.laudo ? "Escrever de novo com a IA" : "Escrever o laudo com a IA"}</button></div>
      {erro && <p className="of-am" data-teste="orc-ia-erro">{erro}</p>}
      {perguntas.length > 0 && <div className="of-comb" data-teste="orc-perguntas">{perguntas.map((p) => (
        <div key={p.pergunta}><b>{p.pergunta}</b><div className="of-acoes">{p.opcoes.map((o) => <label key={o} className="of-ch"><input type="radio" name={`lp-${p.pergunta}`} checked={resp[p.pergunta] === o} onChange={() => setResp((r) => ({ ...r, [p.pergunta]: o }))} />{o}</label>)}
          <input aria-label={`Outra resposta: ${p.pergunta}`} placeholder="Outra resposta" value={p.opcoes.includes(resp[p.pergunta] ?? "") ? "" : resp[p.pergunta] ?? ""} onChange={(e) => setResp((r) => ({ ...r, [p.pergunta]: e.target.value }))} /></div></div>))}
        <button type="button" className="of-b p" disabled={lendo || !Object.values(resp).some((v) => v.trim())} onClick={responder} data-teste="orc-responder">Escrever o laudo</button></div>}
      <textarea aria-label="Laudo que vai para a OS" rows={6} maxLength={4000} placeholder="O laudo aparece aqui. Você pode corrigir ou escrever à mão." value={c.laudo} onChange={(e) => mudar((x) => ({ ...x, laudo: e.target.value }))} data-teste="orc-laudo" />
    </div>
  );
}
