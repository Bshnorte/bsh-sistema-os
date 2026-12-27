"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import {
  CARACTERISTICAS, DEFEITOS_VISTOS, FAIXAS, NAO_AVALIADO, NAO_SE_APLICA, NOTAS,
  contagemTexto, defeitosDeSeguranca, ehAvaliacaoNova, faixaDaNota, lerCondicao, mediaTexto,
  preencherEmBranco, resumoCondicao, valorDefeito, valorResposta, type Avaliacao, type Resposta,
} from "@/lib/condicao-fisica";
import { fotosDaTela, ouvirFotosDaTela, semFotosDaTela, type FotoNaTela } from "@/lib/fotos-da-tela";

/** Tensão da máquina da entrada, como está na tela agora ("" se ainda não escolhida). */
function tensaoDaTela(): string {
  const maquina = document.querySelector('input[name="maquina_id"]:checked') as HTMLInputElement | null;
  if (maquina && maquina.value !== "nova") return maquina.dataset.tensao ?? "";
  return (document.querySelector('input[name="tensao"]:checked') as HTMLInputElement | null)?.value ?? "";
}

function AlertaSeguranca({ defeitos }: { defeitos: string[] }) {
  const lista = defeitosDeSeguranca(defeitos);
  if (!lista.length) return null;
  return <p className="mensagem erro pequeno" role="status" data-teste="condicao-seguranca"><strong>Atenção, segurança:</strong> {lista.join(", ").toLowerCase()}.</p>;
}

/** As mesmas fotos do bloco Fotos; o toque amplia. */
function FotosDaEntrada() {
  const fotos = useSyncExternalStore(ouvirFotosDaTela, fotosDaTela, semFotosDaTela);
  const [ampliada, setAmpliada] = useState<FotoNaTela | null>(null);
  useEffect(() => {
    if (!ampliada) return;
    const tecla = (e: KeyboardEvent) => { if (e.key === "Escape") setAmpliada(null); };
    document.addEventListener("keydown", tecla);
    return () => document.removeEventListener("keydown", tecla);
  }, [ampliada]);
  return (
    <div data-teste="condicao-fotos">
      <span className="rotulo">Fotos da entrada <span className="suave">(as mesmas do bloco Fotos)</span></span>
      {fotos.length === 0 ? <p className="suave pequeno condicao-sem-foto">Nenhuma foto ainda.</p> : (
        <div className="condicao-fotos">
          {fotos.map((f) => (
            <button key={f.url} type="button" onClick={() => setAmpliada(f)} aria-label={`Ampliar foto: ${f.rotulo}`}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={f.url} alt={f.rotulo} />
            </button>
          ))}
        </div>
      )}
      {ampliada && (
        <div className="condicao-ampliada" role="dialog" aria-label="Foto ampliada" onClick={() => setAmpliada(null)}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={ampliada.url} alt={ampliada.rotulo} />
          <button type="button" className="secundario" autoFocus>Fechar</button>
        </div>
      )}
    </div>
  );
}

/** OS já aberta: só leitura. Avaliação antiga aparece como foi gravada, sem virar nota. */
function CondicaoLida({ a, obs }: { a: Avaliacao; obs: string }) {
  const r = resumoCondicao(a.respostas);
  const nova = ehAvaliacaoNova(a);
  return (
    <div className="cartao" data-teste="condicao-fisica">
      <h2>Condição física na entrada</h2>
      {nova ? (
        <>
          <ul className="condicao-lida">
            {CARACTERISTICAS.map((c) => {
              const v = a.respostas[c.campo];
              return <li key={c.campo}><span>{c.nome}</span><strong>{v === undefined ? "—" : typeof v === "number" ? `${v} · ${faixaDaNota(v)}` : v}</strong></li>;
            })}
          </ul>
          <p className="condicao-conta" data-teste="condicao-resumo">{r.media !== null && <>Média <strong>{mediaTexto(r.media)}</strong> · </>}{contagemTexto(r)}</p>
          {a.defeitos.length > 0 && <p className="condicao-conta" data-teste="condicao-defeitos"><strong>Defeitos vistos:</strong> {a.defeitos.join(", ")}</p>}
          <AlertaSeguranca defeitos={a.defeitos} />
        </>
      ) : a.antigas.length > 0 ? (
        <div data-teste="condicao-antiga">
          <p className="condicao-conta">{a.antigas.join(" · ")}</p>
          <span className="selo">Avaliação antiga, sem nota</span>
        </div>
      ) : <p className="suave pequeno">Sem avaliação registrada.</p>}
      {obs && <p className="condicao-conta"><strong>Observação:</strong> {obs}</p>}
      {nova && <p className="suave pequeno">Avaliação só visual. Não comprova funcionamento nem segurança da máquina.</p>}
    </div>
  );
}

/**
 * Condição física na entrada (visual aprovado pelo gestor em 27/12/2026): 6 características,
 * um toque na nota de 0 a 10, em N/A ou em Não avaliado. Nada vem marcado, menos o cabo de
 * máquina a bateria, que já vem N/A e pode ser mudado. Tocar de novo desmarca.
 */
export default function CondicaoFisica({ inicial, obs, editavel = true }: { inicial: string[]; obs: string; editavel?: boolean }) {
  const [gravada] = useState(() => lerCondicao(inicial));
  if (!editavel) return <CondicaoLida a={lerCondicao(inicial)} obs={obs} />;
  return <CondicaoEditavel gravada={gravada} obs={obs} />;
}

function CondicaoEditavel({ gravada, obs }: { gravada: Avaliacao; obs: string }) {
  const [respostas, setRespostas] = useState<Record<string, Resposta>>(gravada.respostas);
  const [defeitos, setDefeitos] = useState<string[]>(gravada.defeitos);
  const [bateria, setBateria] = useState(false);
  const [perguntando, setPerguntando] = useState(false);
  const [aviso, setAviso] = useState("");
  /** O N/A do cabo foi posto pelo sistema (bateria), não pelo atendente. */
  const [caboSozinho, setCaboSozinho] = useState(false);
  const eraBateria = useRef(false);

  useEffect(() => {
    const ler = () => {
      const agora = tensaoDaTela() === "bateria";
      if (agora === eraBateria.current) return;
      eraBateria.current = agora;
      setBateria(agora);
    };
    ler();
    // A tensão está em outro cartão (máquina): relê a cada mudança na tela.
    const aoMudar = () => setTimeout(ler, 0);
    document.addEventListener("change", aoMudar);
    document.addEventListener("click", aoMudar);
    return () => {
      document.removeEventListener("change", aoMudar);
      document.removeEventListener("click", aoMudar);
    };
  }, []);

  // Mudou para bateria: cabo em branco vira N/A. Voltou para fio: o N/A automático sai.
  const [bateriaVista, setBateriaVista] = useState(false);
  if (bateria !== bateriaVista) {
    setBateriaVista(bateria);
    const cabo = CARACTERISTICAS.find((c) => c.soComFio)!.campo;
    if (bateria && respostas[cabo] === undefined) {
      setRespostas({ ...respostas, [cabo]: NAO_SE_APLICA });
      setCaboSozinho(true);
    } else if (!bateria && caboSozinho) {
      const resto = { ...respostas };
      delete resto[cabo];
      setRespostas(resto);
      setCaboSozinho(false);
    }
  }

  function responder(campo: string, r: Resposta | null) {
    setAviso("");
    if (CARACTERISTICAS.find((c) => c.campo === campo)?.soComFio) setCaboSozinho(false);
    setRespostas((e) => {
      const n = { ...e };
      if (r === null) delete n[campo]; else n[campo] = r;
      return n;
    });
  }

  function preencher(nota: number) {
    const p = preencherEmBranco(respostas, defeitos, nota);
    setRespostas(p.respostas);
    setPerguntando(false);
    const quantos = p.preenchidas.length;
    setAviso([
      quantos ? `${quantos} ${quantos > 1 ? "itens receberam" : "item recebeu"} nota ${nota}.` : "Nenhum item em branco para preencher.",
      p.puladas.length ? `Dê a nota de ${p.puladas.join(" e ").toLowerCase()}: há defeito marcado.` : "",
    ].filter(Boolean).join(" "));
  }

  const r = resumoCondicao(respostas);

  const opcao = (campo: string, nome: string, v: Resposta, extra: { titulo: string; rotulo?: string }) => (
    <label key={String(v)} title={extra.titulo}>
      <input
        type="radio" name={campo} value={valorResposta(nome, v)} aria-label={extra.rotulo}
        checked={respostas[campo] === v}
        onClick={() => { if (respostas[campo] === v) responder(campo, null); }}
        onChange={() => responder(campo, v)}
      />
      {v}
    </label>
  );

  return (
    <div className="cartao condicao-notas" data-teste="condicao-fisica">
      <div className="cartao-titulo-linha">
        <h2>Condição física *</h2>
        <button type="button" className="secundario pequeno" data-teste="condicao-tudo-bom" aria-expanded={perguntando}
          onClick={() => { setAviso(""); setPerguntando((x) => !x); }}>
          ✓ Máquina bem conservada
        </button>
      </div>
      {perguntando && (
        <div className="condicao-rapida" data-teste="condicao-rapida">
          <strong>Que nota dar aos itens em branco?</strong> Um toque confirma.
          {[8, 9, 10].map((n) => <button key={n} type="button" className="secundario pequeno" data-nota={n} onClick={() => preencher(n)}>{n}</button>)}
          <button type="button" className="link" onClick={() => setPerguntando(false)}>Cancelar</button>
          <p className="suave pequeno">Não mexe no que já foi marcado, em N/A, em Não avaliado, nem em item com defeito marcado.</p>
        </div>
      )}
      {aviso && <p className="suave pequeno" role="status" data-teste="condicao-aviso">{aviso}</p>}
      {gravada.antigas.length > 0 && (
        // Avaliação antiga neste atendimento: continua gravada como estava, sem virar nota.
        <p className="suave pequeno" data-teste="condicao-antiga">
          Avaliação antiga, sem nota: {gravada.antigas.join(" · ")}
          {gravada.antigas.map((x) => <input key={x} type="hidden" name="condicao" value={x} />)}
        </p>
      )}
      <p className="condicao-escala pequeno suave">
        {FAIXAS.map((f) => <span key={f.nome}><b>{f.de === f.ate ? f.de : `${f.de}–${f.ate}`}</b> {f.nome}</span>)}
      </p>

      {CARACTERISTICAS.map((c) => (
        <fieldset key={c.campo} className="linha-nota" data-linha={c.campo} aria-label={c.nome}>
          <div className="nome-nota" title={c.descricao}>
            {c.nome}
            {c.soComFio && caboSozinho ? <small className="automatico">Máquina a bateria: N/A automático, pode mudar</small> : <small>{c.descricao}</small>}
          </div>
          <div className="escala-nota">
            <div className="notas">
              {NOTAS.map((n) => opcao(c.campo, c.nome, n, { titulo: faixaDaNota(n), rotulo: `${c.nome}: ${n}, ${faixaDaNota(n)}` }))}
            </div>
            <div className="degrade" aria-hidden="true" />
          </div>
          <div className="fora-da-nota">
            {opcao(c.campo, c.nome, NAO_SE_APLICA, { titulo: "Não se aplica: a máquina não tem esta característica" })}
            {opcao(c.campo, c.nome, NAO_AVALIADO, { titulo: "Existe ou pode existir, mas não deu para avaliar" })}
          </div>
        </fieldset>
      ))}

      <span className="rotulo">Defeitos vistos <span className="suave">(marque só se houver)</span></span>
      <div className="opcoes condicao-defeitos">
        {DEFEITOS_VISTOS.map((d) => (
          <label key={d.nome} className={d.seguranca ? "seguranca" : undefined}>
            <input type="checkbox" name="condicao" value={valorDefeito(d.nome)} checked={defeitos.includes(d.nome)}
              onChange={(e) => {
                const marcado = e.target.checked;
                setAviso("");
                setDefeitos((l) => (marcado ? [...l, d.nome] : l.filter((x) => x !== d.nome)));
              }} /> {d.nome}
          </label>
        ))}
      </div>
      <AlertaSeguranca defeitos={defeitos} />

      <FotosDaEntrada />
      <input name="condicao_obs" className="condicao-obs" aria-label="Observação da condição" defaultValue={obs} maxLength={500} placeholder="Observação da condição (opcional)" />
      <div className="condicao-total" data-teste="condicao-resumo">
        {r.media !== null && <span>Média <strong>{mediaTexto(r.media)}</strong></span>}
        <span>{contagemTexto(r)}</span>
        {r.semResposta.length > 0
          ? <span className="falta">Falta responder: {r.semResposta.map((c) => c.nome.toLowerCase()).join(", ")}</span>
          : <span className="completa">✓ Completa</span>}
      </div>
      <p className="suave pequeno">Avaliação só visual. Não comprova funcionamento nem segurança da máquina.</p>
    </div>
  );
}
