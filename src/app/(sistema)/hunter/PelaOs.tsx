"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { menorCombinacao, ordemDoadora } from "@/lib/hunter";
import { chaveSituacao } from "@/lib/padronizacao";
import type { BuscaOs, Parada, PecaDaOs } from "./dados";
import { procurarOs } from "./acoes";
import BotaoUsei from "./BotaoUsei";
import { dias, Local, Localizacao, Opcao, situacao, situacoesDe } from "./partes";

// Nº da OS de uma máquina que precisa de peças → as doadoras do mesmo modelo (gestor, 22/12/2026).
// O código de cada peça aparece sempre, com o código novo quando a peça foi substituída.
const POR_VEZ = 10;
const rotulo = (t: string) => (t === "127V" ? "110V / 127V" : t);

function Codigo({ p }: { p: PecaDaOs }) {
  return <><strong className="hcod">{p.codigo}</strong>{p.novo && <> <span className="hnovo">novo: <strong>{p.novo}</strong></span></>}</>;
}

/** Peças com o código; com `tem`, marca as que a doadora tem boas prováveis. */
function Pecas({ lista, tem }: { lista: PecaDaOs[]; tem?: string[] }) {
  return (
    <span className="hpecas">
      {lista.map((p) => {
        const sim = !tem || tem.includes(p.codigo);
        return (
          <span key={p.codigo} className={sim ? "" : "nao"} data-codigo={p.codigo}>
            <i aria-hidden="true">{!tem ? "•" : sim ? "✓" : "✗"}</i>
            <span>{tem && !sim && <span className="so-leitor">não tem </span>}<Codigo p={p} /> {p.nome}{p.quantidade > 1 && ` (${p.quantidade} un.)`}</span>
          </span>
        );
      })}
    </span>
  );
}

export default function PelaOs({ porOs, inicio, achada }: { porOs: Map<number, Parada>; inicio: string; achada: BuscaOs | null }) {
  const [texto, setTexto] = useState(inicio);
  const [r, setR] = useState<BuscaOs | null>(achada);
  const [procurada, setProcurada] = useState(inicio);
  const [buscando, setBuscando] = useState(false);
  const [erro, setErro] = useState("");
  const [fora, setFora] = useState<string[]>([]);
  const [qualquerTensao, setQualquer] = useState(false);
  const [sits, setSits] = useState<string[]>([]);
  const [mostrar, setMostrar] = useState(POR_VEZ);
  const [tocada, setTocada] = useState(0);
  const pedido = useRef(0);
  const espera = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(espera.current), []);

  const recomecar = () => { setMostrar(POR_VEZ); setTocada(0); };

  async function procurar(numero: string) {
    const n = ++pedido.current;
    setBuscando(true);
    setErro("");
    try {
      const x = await procurarOs(numero);
      if (n !== pedido.current) return;
      setR(x);
      setProcurada(numero);
      window.history.replaceState(null, "", `/hunter?${new URLSearchParams({ modo: "os", os: numero })}`);
    } catch {
      if (n === pedido.current) setErro("Não consegui procurar agora. Tente de novo.");
    } finally {
      if (n === pedido.current) setBuscando(false);
    }
  }
  function digitar(t: string) {
    const numero = t.replace(/\D/g, "").slice(0, 12);
    setTexto(numero);
    clearTimeout(espera.current);
    pedido.current++;
    setR(null);
    setProcurada("");
    setErro("");
    setFora([]);
    setSits([]);
    recomecar();
    setBuscando(numero.length >= 4);
    if (numero.length >= 4) espera.current = setTimeout(() => procurar(numero), 450);
  }

  const abertas = r?.pecas.filter((p) => !p.tirada) ?? [];
  const tiradas = r?.pecas.filter((p) => p.tirada) ?? [];
  const quer = abertas.filter((p) => !fora.includes(p.codigo));
  const codigos = quer.map((p) => p.codigo);
  const todas = (r?.doadoras ?? []).flatMap((d) => {
    const m = porOs.get(d.os);
    const tem = d.tem.filter((c) => codigos.includes(c));
    return m && tem.length ? [{ ...m, tem }] : [];
  });
  const naTensao = todas.filter((m) => qualquerTensao || !r?.tensao || !m.tensao || m.tensao === r.tensao);
  const situacoes = situacoesDe(todas);
  const escolhidas = sits.filter((s) => situacoes.some((x) => x.chave === s));
  const lista = naTensao.filter((m) => !escolhidas.length || escolhidas.includes(chaveSituacao(m.situacao)))
    .sort((a, b) => b.tem.length - a.tem.length || ordemDoadora(a, b));
  const plano = menorCombinacao(codigos, lista);
  const pecas = (cs: string[]) => quer.filter((p) => cs.includes(p.codigo));
  const escolhida = lista.find((m) => m.os === tocada) ?? plano.doacoes[0]?.doadora ?? lista[0];
  const daEscolhida = escolhida ? pecas(escolhida.tem) : [];
  const semEla = escolhida ? quer.filter((p) => !escolhida.tem.includes(p.codigo)) : [];

  return (
    <>
      <section className="cartao" data-teste="hunter-filtros">
        <div className="hcampo">
          <label htmlFor="hunter-os">Nº da OS</label>
          <input id="hunter-os" value={texto} inputMode="numeric" autoComplete="off" placeholder="Digite o número da OS" onChange={(e) => digitar(e.target.value)} />
          {buscando && <span className="suave" role="status">Procurando…</span>}
        </div>
        {erro && <p className="mensagem erro" role="alert">{erro}</p>}
        {!r && procurada && !buscando && !erro && <p className="mensagem aviso">Não achei a OS {procurada} no sistema. Se ela acabou de ser aberta no Bling, espere uns minutos.</p>}
        {r && (
          <>
            <p className="hmaquina" data-teste="os-maquina">
              <strong>{[r.funcao, r.modelo || "(modelo não reconhecido)", rotulo(r.tensao), r.marca].filter(Boolean).join(" ")}</strong> <span className="selo">{situacao(r.situacao)}</span>
              {r.conferir && <> <span className="selo selo-laranja">na OS está escrito {r.conferir}: confira em Nome padrão</span></>}
            </p>
            {abertas.length > 0 && (
              <div className="hcampo" data-teste="os-pecas">
                <span className="hrotulo">Peças que faltam</span>
                {abertas.map((p) => (
                  <button key={p.codigo} type="button" className="hopcao hpeca" aria-pressed={!fora.includes(p.codigo)} data-codigo={p.codigo}
                    onClick={() => { setFora(fora.includes(p.codigo) ? fora.filter((c) => c !== p.codigo) : [...fora, p.codigo]); recomecar(); }}>
                    <Codigo p={p} /><small>{p.nome}{p.quantidade > 1 && ` (${p.quantidade} un.)`}</small>
                  </button>
                ))}
              </div>
            )}
            {abertas.length > 0 && <p className="suave pequeno">Vêm do orçamento da OS. Toque numa peça para tirar da busca, se você já tem ela.</p>}
            {r.semCodigo.length > 0 && <p className="mensagem aviso">Sem código no orçamento, não dá para procurar: {r.semCodigo.join(", ")}.</p>}
            {!r.pecas.length && !r.semCodigo.length && <p className="mensagem aviso">Esta OS ainda não tem peça orçada no Bling.</p>}
            {todas.length > 0 && (
              <>
                {r.tensao && (
                  <div className="hcampo" data-teste="hunter-tensao">
                    <span className="hrotulo">Tensão</span>
                    <Opcao ativo={!qualquerTensao} teste="mesma" onClick={() => { setQualquer(false); recomecar(); }}>Mesma ({rotulo(r.tensao)})</Opcao>
                    <Opcao ativo={qualquerTensao} teste="qualquer" onClick={() => { setQualquer(true); recomecar(); }}>Qualquer</Opcao>
                  </div>
                )}
                <div className="hcampo" data-teste="hunter-situacao">
                  <span className="hrotulo">Situação</span>
                  <Opcao ativo={!escolhidas.length} qtd={naTensao.length} teste="todas" onClick={() => { setSits([]); recomecar(); }}>Todas</Opcao>
                  {situacoes.map((s) => {
                    const qtd = naTensao.filter((m) => chaveSituacao(m.situacao) === s.chave).length;
                    const ativo = escolhidas.includes(s.chave);
                    return <Opcao key={s.chave} ativo={ativo} qtd={qtd} desligada={!qtd && !ativo} teste={s.chave}
                      onClick={() => { setSits(ativo ? escolhidas.filter((x) => x !== s.chave) : [...escolhidas, s.chave]); recomecar(); }}>{s.nome}</Opcao>;
                  })}
                </div>
              </>
            )}
          </>
        )}
      </section>

      {r && r.pecas.length > 0 && (
        <div className="hresultado">
          <section className="cartao" data-teste="hunter-lista">
            <h2 className="htitulo" aria-live="polite">{lista.length} {lista.length === 1 ? "doadora" : "doadoras"} para a OS {r.numero}</h2>
            <p className="suave pequeno">Boa provável = peça que não foi orçada para troca naquela máquina. Confira na bancada.</p>
            {quer.length > 0 && (
              <div className="hplano" data-teste="melhor-combinacao">
                <strong>{plano.doacoes.length ? `Melhor combinação: ${plano.doacoes.length} ${plano.doacoes.length === 1 ? "máquina" : "máquinas"}` : "Nenhuma doadora com estas peças"}</strong>
                {plano.doacoes.length > 0 && (
                  <ol>
                    {plano.doacoes.map((d) => (
                      <li key={d.doadora.os} data-os={d.doadora.numero}>
                        <strong>OS {d.doadora.numero}</strong> <Local local={d.doadora.local} /> · {situacao(d.doadora.situacao)}
                        <Pecas lista={pecas(d.codigos)} />
                      </li>
                    ))}
                  </ol>
                )}
                {plano.comprar.length > 0 && <div data-teste="comprar"><span className="selo selo-laranja">Comprar</span> nenhuma doadora tem:<Pecas lista={pecas(plano.comprar)} /></div>}
              </div>
            )}
            {tiradas.length > 0 && (
              <div className="ja-usadas" data-teste="ja-tiradas">
                <p className="suave pequeno">Já tiradas para esta OS:</p>
                {tiradas.map((p) => (
                  <div key={p.codigo} className="linha-usada" data-codigo={p.codigo}>
                    <span><Codigo p={p} /> {p.nome} · da OS {p.tirada!.numero}</span>
                    <BotaoUsei os={p.tirada!.os} codigo={p.tirada!.codigo} usada aoMarcar={() => void procurar(r.numero)} />
                  </div>
                ))}
              </div>
            )}
            {lista.length > 0 && <h3>Todas as doadoras, a que tem mais peças primeiro</h3>}
            {todas.length > 0 && lista.length === 0 && <p className="mensagem aviso">Nenhuma doadora com esta escolha. Toque em “Todas”{!qualquerTensao && " ou em “Qualquer” tensão"}.</p>}
            {lista.slice(0, mostrar).map((m) => (
              <button key={m.os} type="button" className="hlinha" aria-pressed={m.os === escolhida?.os} data-os={m.numero} onClick={() => setTocada(m.os)}>
                <span><strong>OS {m.numero}</strong><Local local={m.local} /></span>
                <span>
                  <strong>{situacao(m.situacao)}</strong> {m.tensao ? <span className="selo">{m.tensao}</span> : <span className="selo selo-laranja">tensão?</span>}
                  {m.conferir && <small>na OS está escrito {m.conferir}</small>}
                </span>
                <span className="hdir">{dias(m)}</span>
                <span className="hdir"><strong>{m.tem.length} de {quer.length}</strong></span>
                <Pecas lista={quer} tem={m.tem} />
              </button>
            ))}
            {lista.length > mostrar && <div className="hmais"><button type="button" className="secundario" onClick={() => setMostrar(mostrar + POR_VEZ)}>Ver mais {Math.min(POR_VEZ, lista.length - mostrar)} (faltam {lista.length - mostrar})</button></div>}
          </section>

          {escolhida && (
            <section className="cartao" data-teste="hunter-detalhe">
              <h2 className="htitulo">Doadora OS {escolhida.numero}</h2>
              <p className="suave pequeno">{[`${escolhida.tipo.nome} ${escolhida.modelo} ${escolhida.tensao}`.trim(), situacao(escolhida.situacao), escolhida.dias == null ? "" : `parada há ${dias(escolhida)}`].filter(Boolean).join(" · ")}</p>
              {(escolhida.semPadrao || escolhida.conferir) && <p className="suave pequeno">Modelo a conferir em <Link href="/hunter/padronizar">Nome padrão</Link>.</p>}
              <Localizacao os={escolhida.os} local={escolhida.local} />
              <h3>Serve para a OS {r.numero}</h3>
              {daEscolhida.map((p) => (
                <div key={p.codigo} className="hserve" data-codigo={p.codigo}>
                  <span><Codigo p={p} /><br />{p.nome}</span>
                  <BotaoUsei os={escolhida.os} codigo={p.codigo} usada={false} destino={r.os} aoMarcar={() => void procurar(r.numero)} />
                </div>
              ))}
              {semEla.length > 0 && <><h3>Não tirar desta</h3><p className="suave pequeno">Já pedida para troca, já tirada, reservada para outra OS ou de outra tensão.</p><ul>{semEla.map((p) => <li key={p.codigo}><Codigo p={p} /> {p.nome}</li>)}</ul></>}
            </section>
          )}
        </div>
      )}
    </>
  );
}
