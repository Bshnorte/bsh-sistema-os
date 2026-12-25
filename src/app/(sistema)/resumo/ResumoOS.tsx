"use client";

import { useEffect, useState, useTransition } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { atualizarResumoAoAbrir, lerResumo, liberarRemontagem, relerResumo, type Resumo } from "./acoes";
import { PassagemBsh } from "./PassagemBsh";
import BotaoEtiqueta from "../etiqueta/BotaoEtiqueta";
import { classeSituacao, ehPdf } from "@/lib/atendimento";
import { avisarOsAberta } from "@/lib/chavinha";

const reais = (v: number | null | undefined) =>
  v == null ? "—" : v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const dataBr = (d: string | null) => (d ? d.slice(0, 10).split("-").reverse().join("/") : "—");

/** Botão (ou nº da OS clicável) que abre o Resumo da OS por cima da tela. */
export function BotaoResumo({ blingId, numero, comoNumero }: { blingId: number; numero: string; comoNumero?: boolean }) {
  const [aberto, setAberto] = useState(false);
  return (
    <>
      {comoNumero ? (
        <button type="button" className="link-os" onClick={() => setAberto(true)} title="Abrir o resumo da OS" data-teste="numero-resumo">
          <strong>{numero}</strong>
        </button>
      ) : (
        <button type="button" title="Resumo da OS" onClick={() => setAberto(true)} data-teste="doc-resumo">📋</button>
      )}
      {aberto && <JanelaResumo blingId={blingId} onFechar={() => setAberto(false)} />}
    </>
  );
}

/** Resumo da OS: ênfase na OS (todos os dados dela); do cliente só nome e celular. */
export function JanelaResumo({ blingId, onFechar, voltar }: { blingId: number; onFechar: () => void; voltar?: string }) {
  const [r, setR] = useState<Resumo | null>(null);
  const [, iniciar] = useTransition();
  const [foto, setFoto] = useState<string | null>(null);
  const [relendo, setRelendo] = useState(false);
  const [erroReler, setErroReler] = useState<string | null>(null);

  // Ao abrir: mostra a cópia na hora e, se ela tem mais de 1 minuto, relê do Bling sozinho.
  useEffect(() => {
    let vivo = true;
    iniciar(async () => {
      const copia = await lerResumo(blingId);
      if (!vivo) return;
      setR(copia);
      if (copia.tipo !== "ok" || (copia.lido && copia.lido.segundos < 60)) return;
      setRelendo(true);
      try {
        const { resumo, aviso } = await atualizarResumoAoAbrir(blingId);
        if (!vivo) return;
        if (resumo.tipo === "ok") setR(resumo);
        setErroReler(aviso);
      } catch {
        if (vivo) setErroReler("Não consegui atualizar do Bling agora. Mostrando a última cópia.");
      } finally {
        if (vivo) setRelendo(false);
      }
    });
    return () => { vivo = false; };
  }, [blingId]);

  // A Chavinha fica sabendo qual OS está aberta (mensagem sai já ligada a ela).
  const numeroAberto = r?.tipo === "ok" ? r.numero : null;
  useEffect(() => {
    if (!numeroAberto) return;
    avisarOsAberta(numeroAberto);
    return () => avisarOsAberta(null);
  }, [numeroAberto]);

  // "Reler do Bling": traz a OS de novo na hora; se falhar, mantém o que já estava na tela.
  const reler = async () => {
    setRelendo(true);
    setErroReler(null);
    try {
      const novo = await relerResumo(blingId);
      if (novo.tipo === "ok") setR(novo);
      else setErroReler(novo.mensagem);
    } catch {
      setErroReler("Não consegui reler do Bling agora.");
    } finally {
      setRelendo(false);
    }
  };
  useEffect(() => {
    const tecla = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (foto) setFoto(null);
      else onFechar();
    };
    window.addEventListener("keydown", tecla);
    return () => window.removeEventListener("keydown", tecla);
  }, [onFechar, foto]);

  return createPortal(
    <div className="sobreposto" role="dialog" aria-modal="true" aria-label="Resumo da OS" onClick={onFechar}>
      <div className="janela janela-resumo" onClick={(e) => e.stopPropagation()} data-teste="resumo-os">
        <button type="button" className="fechar" onClick={onFechar} aria-label="Fechar" data-teste="fechar-resumo">✕</button>
        {voltar && <p className="resumo-voltar"><button type="button" onClick={onFechar} data-teste="resumo-voltar">← {voltar}</button></p>}
        {!r ? (
          <p className="suave">Carregando o resumo…</p>
        ) : r.tipo === "erro" ? (
          <p className="mensagem aviso">{r.mensagem}</p>
        ) : (
          <Conteudo r={r} abrirFoto={setFoto} reler={reler} relendo={relendo} erroReler={erroReler} trocar={setR} />
        )}
      </div>
      {foto && (
        <div className="foto-grande" onClick={(e) => { e.stopPropagation(); setFoto(null); }} data-teste="foto-grande">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={foto} alt="Foto da entrada ampliada" />
        </div>
      )}
    </div>,
    document.body,
  );
}

/** "Atualizada do Bling às 20:35 (há 3 min)": quando o sistema leu a OS do Bling pela última vez. */
function LidoEm({ lido }: { lido: Extract<Resumo, { tipo: "ok" }>["lido"] }) {
  if (!lido) return <span className="suave pequeno">sem horário de leitura</span>;
  return (
    <span className={`pequeno ${lido.antiga ? "texto-atencao" : "suave"}`} title="Última vez que o sistema leu esta OS do Bling" data-teste="lido-em">
      {lido.texto}
    </span>
  );
}

/** Recusada sem a taxa paga: o vendedor pode liberar a remontagem, com o nome dele na OS do Bling. */
function LiberarRemontagem({ blingId, trocar }: { blingId: number; trocar: (r: Resumo) => void }) {
  const [naRetirada, setNaRetirada] = useState(true);
  const [copiar, setCopiar] = useState("");
  const [erro, setErro] = useState("");
  const [enviando, iniciar] = useTransition();
  return (
    <section className="resumo-bloco" data-teste="liberar-remontagem">
      <h3>Remontagem sem a taxa paga</h3>
      <p className="pequeno">A taxa de análise não está nas observações internas do Bling, então a oficina não remonta esta máquina.</p>
      {copiar ? (
        <p className="mensagem aviso pequeno" role="status">Escreva nas observações internas desta OS, no Bling, e depois toque em Reler do Bling: <strong>{copiar}</strong></p>
      ) : (
        <p className="resumo-botoes">
          <label className="pequeno"><input type="checkbox" checked={naRetirada} onChange={(e) => setNaRetirada(e.target.checked)} /> Vai pagar na retirada</label>
          <button type="button" className="pequeno" disabled={enviando} onClick={() => iniciar(async () => {
            setErro("");
            const x = await liberarRemontagem(blingId, naRetirada).catch(() => ({ erro: "Não consegui liberar agora. Tente de novo." }) as Awaited<ReturnType<typeof liberarRemontagem>>);
            if (x.erro) setErro(x.erro);
            else if (x.copiar) setCopiar(x.copiar);
            else if (x.resumo) trocar(x.resumo);
          })}>{enviando ? "Liberando…" : "Liberar sem pagamento"}</button>
        </p>
      )}
      {erro && <p className="mensagem erro pequeno" role="alert">{erro}</p>}
    </section>
  );
}

function Conteudo({ r, abrirFoto, reler, relendo, erroReler, trocar }: {
  r: Extract<Resumo, { tipo: "ok" }>; abrirFoto: (u: string) => void; reler: () => void; relendo: boolean; erroReler: string | null; trocar: (r: Resumo) => void;
}) {
  const d = r.dados;
  const pecas = r.itens.filter((i) => i.tipo === "peca");
  const servicos = r.itens.filter((i) => i.tipo === "servico");
  return (
    <>
      <div className="resumo-topo">
        <h2>
          OS {r.numero} <span className={`sit ${classeSituacao(r.situacao)}`}>{r.situacao}</span>
        </h2>
        <p className="resumo-maquina"><strong>{r.maquina}</strong></p>
        <p className="suave">
          {r.cliente.nome}{r.cliente.celular ? ` · ${r.cliente.celular}` : ""}
        </p>
        <p className="resumo-botoes">
          <BotaoEtiqueta blingId={r.blingId} numero={r.numero} />
          {r.cliente.id && <Link href={`/?cliente=${r.cliente.id}`} className="botao secundario pequeno">Abrir no Atendimento</Link>}
          <button type="button" className="secundario pequeno" onClick={reler} disabled={relendo} title="Trazer agora tudo desta OS do Bling (peças, valores, situação e observações)" data-teste="reler-bling">
            {relendo ? "Relendo…" : "↻ Reler do Bling"}
          </button>
          {relendo ? <span className="suave pequeno" data-teste="atualizando">atualizando do Bling…</span> : <LidoEm lido={r.lido} />}
        </p>
        {erroReler && <p className="suave pequeno texto-atencao" data-teste="erro-reler">{erroReler}</p>}
      </div>

      {!r.sistema && (
        <p className="mensagem aviso pequeno" data-teste="aviso-so-bling">
          OS aberta direto no Bling: não tem fotos nem a lista de entrada (acessórios, condição) do sistema novo.
        </p>
      )}

      {r.liberarRemontagem && <LiberarRemontagem blingId={r.blingId} trocar={trocar} />}
      <PassagemBsh blingId={r.blingId} abrirFoto={abrirFoto} />

      <section className="resumo-bloco">
        <h3>Dados da OS</h3>
        <dl className="resumo-dados" data-teste="resumo-dados">
          <dt>Entrada</dt><dd>{dataBr(d.entrada)}</dd>
          {r.aberta && (
            <>
              <dt>Tempo na situação</dt>
              <dd className={`faixa-${d.faixa}`}>
                {d.dias == null ? "—" : `${d.estimado ? "≥ " : ""}${d.dias} ${d.uteis ? "dias úteis" : "dias"}`}
              </dd>
            </>
          )}
          <dt>Data prevista</dt><dd>{dataBr(d.prevista)}</dd>
          {d.conclusao && <><dt>Conclusão</dt><dd>{dataBr(d.conclusao)}</dd></>}
          <dt>Vendedor</dt><dd>{d.vendedor ?? "—"}</dd>
          <dt>Total</dt><dd><strong>{reais(d.total)}</strong></dd>
          {r.aberta && (
            <>
              <dt>Pago</dt><dd>{reais(d.pago)}{d.grupo.length > 1 ? ` · rateado entre ${d.grupo.map((g) => `OS ${g}`).join(", ")}` : ""}</dd>
              <dt>Falta receber</dt><dd><strong>{reais(d.falta)}</strong></dd>
            </>
          )}
          {d.chance && <><dt>Chance de fechar</dt><dd>{d.chance.rotulo} ({d.chance.pct}%)</dd></>}
        </dl>
        {r.aberta && d.conferir && <p className="mensagem aviso pequeno">Conferir pagamento: as observações falam em pagamento sem um valor &quot;PG R$&quot; ou &quot;PAGOU R$&quot; claro.</p>}
      </section>

      <section className="resumo-bloco">
        <h3>Entrada da máquina{r.sistema ? ` · ${r.sistema.codigo}` : ""}</h3>
        <table className="resumo-entrada" data-teste="resumo-entrada">
          <tbody>
            {r.entrada.map((l, i) => (
              <tr key={i}>
                <th>{l.rotulo}</th>
                <td>{l.valor}</td>
                <td><span className={`fonte fonte-${l.fonte === "Bling" ? "bling" : "sistema"}`}>{l.fonte}</span></td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      {r.itens.length > 0 && (
        <section className="resumo-bloco" data-teste="resumo-itens">
          <h3>Peças e serviço</h3>
          <table className="tabela-orcamento">
            <thead>
              <tr><th>Item</th><th className="num">Qtd</th><th className="num">Unitário</th><th className="num">Total</th></tr>
            </thead>
            <tbody>
              {[...servicos, ...pecas].map((i, k) => (
                <tr key={k}>
                  <td>
                    <span className="suave pequeno">{i.tipo === "servico" ? "Serviço" : "Peça"}{i.codigo ? ` · ${i.codigo}` : ""}</span>
                    <br />
                    {i.nome}
                    {i.desconto > 0 && <span className="suave pequeno"> · desconto {i.desconto}</span>}
                  </td>
                  <td className="num">{i.quantidade.toLocaleString("pt-BR")}</td>
                  <td className="num">{reais(i.valor_unitario)}</td>
                  <td className="num">{reais(i.quantidade * i.valor_unitario)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {r.desconto && <p className="pequeno">Desconto da OS: {r.desconto}</p>}
        </section>
      )}

      <section className="resumo-bloco">
        <h3>Observações</h3>
        {[["Da OS", r.obs.os], ["Internas", r.obs.internas], ["Do técnico", r.obs.tecnico]].map(([t, v]) => (
          <div key={t} className="resumo-obs">
            <span className="suave pequeno">{t}</span>
            <pre className="texto-doc">{v || "(vazio)"}</pre>
          </div>
        ))}
      </section>

      {r.sistema && (
        <section className="resumo-bloco" data-teste="resumo-fotos">
          <h3>Fotos da entrada</h3>
          {r.fotos.length === 0 ? (
            <p className="suave pequeno">Nenhuma foto.</p>
          ) : (
            <div className="resumo-galeria">
              {r.fotos.map((f) => ehPdf(f.url) ? (
                <a key={f.url} href={f.url} target="_blank" rel="noreferrer" className="resumo-pdf" title={f.categoria} data-teste="resumo-pdf">
                  📄 <span className="pequeno">{f.categoria} (PDF)</span>
                </a>
              ) : (
                <button type="button" key={f.url} onClick={() => abrirFoto(f.url)} title={f.categoria}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={f.url} alt={f.categoria} />
                  <span className="pequeno">{f.categoria}</span>
                </button>
              ))}
            </div>
          )}
        </section>
      )}

      <section className="resumo-bloco">
        <h3>Andamento da OS</h3>
        {r.andamento.length === 0 ? (
          <p className="suave pequeno">Nada registrado ainda.</p>
        ) : (
          <ol className="resumo-andamento" data-teste="resumo-andamento">
            {r.andamento.map((a, i) => (
              <li key={i}>
                <span className="suave pequeno">{a.quando}</span> {a.texto}{" "}
                <span className={`fonte fonte-${a.fonte === "Bling" ? "bling" : "sistema"}`}>{a.fonte}</span>
              </li>
            ))}
          </ol>
        )}
        <p className="suave pequeno">Mudanças de situação aparecem como o sistema viu na leitura do Bling (a cada 5 minutos; a cada 20 das 17:30 às 21:00).</p>
      </section>
    </>
  );
}
