"use client";

// Chavinha: o mascote da BSH Norte, porta de comunicação interna da loja (gestor, 16/12/2026).
// Fica no canto de todas as telas. Mensagens para pessoa ou setor, normal/urgente/crítico,
// ligadas a OS. Toda mensagem precisa de resposta: crítico TRAVA a tela do destinatário até
// responder; normal e urgente ficam pendentes e lembram a cada X minutos. Sem IA, nada vai
// ao Bling, nenhuma mensagem a cliente.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { clienteNavegador } from "@/lib/supabase/navegador";
import { JanelaResumo } from "@/app/(sistema)/resumo/ResumoOS";
import { BarraAnexos, Imagens, useAnexos } from "./ChavinhaImagens";
import {
  agruparPendencias, contextoDaTela, destino, EVENTO_OS, horaDeLembrar, NOME_NIVEL, osNoTexto, pessoaNoComeco, quando, respostasRapidas,
  type Caixa, type Contatos, type Conversa, type Filtro, type Nivel, type Pendente,
} from "@/lib/chavinha";

const CONFERIR_A_CADA_MS = 20000;

// ---------- som ----------
let audio: AudioContext | null = null;
function tocar(nivel: Nivel) {
  try {
    audio ??= new AudioContext();
    if (audio.state === "suspended") void audio.resume();
    const notas = nivel === "critico" ? [880, 660, 880, 660] : nivel === "urgente" ? [740, 990] : [660];
    notas.forEach((f, i) => {
      const o = audio!.createOscillator();
      const g = audio!.createGain();
      o.frequency.value = f;
      o.type = "sine";
      const t = audio!.currentTime + i * 0.22;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.35, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.2);
      o.connect(g).connect(audio!.destination);
      o.start(t);
      o.stop(t + 0.21);
    });
  } catch {
    /* sem som neste navegador */
  }
}

function avisoDoComputador(titulo: string, corpo: string, tag: string) {
  try {
    if (typeof Notification === "undefined" || Notification.permission !== "granted") return;
    if (document.visibilityState === "visible" && document.hasFocus()) return;
    new Notification(titulo, { body: corpo, tag, icon: "/chavinha.png", requireInteraction: true });
  } catch {
    /* sem aviso do Windows neste navegador */
  }
}

const primeiroNome = (n: string | null) => (n ?? "").split(/\s+/)[0] || "—";

type Destino = { tipo: "setor"; id: number } | { tipo: "pessoa"; id: string } | null;

export function Chavinha({ eu, gestor }: { eu: { id: string; nome: string }; gestor: boolean }) {
  const caminho = usePathname();
  const busca = useSearchParams();
  const [aberto, setAberto] = useState(false);
  const [caixa, setCaixa] = useState<Caixa | null>(null);
  const [contatos, setContatos] = useState<Contatos | null>(null);
  const [filtro, setFiltro] = useState<Filtro>("para_mim");
  const [termo, setTermo] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [resumo, setResumo] = useState<number | null>(null);
  const [lembretes, setLembretes] = useState<Pendente[]>([]);
  const [osAberta, setOsAberta] = useState<{ numero: string; caminho: string } | null>(null);

  // ---------- carregar ----------
  const supabase = useMemo(() => clienteNavegador(), []);
  const filtroRef = useRef(filtro);
  const termoRef = useRef(termo);
  useEffect(() => { filtroRef.current = filtro; termoRef.current = termo; }, [filtro, termo]);
  const carregando = useRef(false);

  const carregar = useCallback(async () => {
    if (carregando.current) return;
    carregando.current = true;
    try {
      const { data, error } = await supabase.rpc("chavinha_caixa", { p_filtro: filtroRef.current, p_busca: termoRef.current || null, p_limite: 60 });
      if (error) throw error;
      setCaixa(data as Caixa);
      setErro(null);
    } catch {
      setErro("Sem conexão com a Chavinha agora. Tentando de novo…");
    } finally {
      carregando.current = false;
    }
  }, [supabase]);

  const carregarContatos = useCallback(async () => {
    const { data } = await supabase.rpc("chavinha_contatos");
    if (data) setContatos(data as Contatos);
  }, [supabase]);

  useEffect(() => {
    const t0 = setTimeout(() => { void carregar(); void carregarContatos(); }, 0);
    const t = setInterval(() => void carregar(), CONFERIR_A_CADA_MS);
    const aoVoltar = () => { if (document.visibilityState === "visible") void carregar(); };
    document.addEventListener("visibilitychange", aoVoltar);
    window.addEventListener("focus", aoVoltar);
    // Tempo real: qualquer mudança nas mensagens que eu posso ver recarrega na hora.
    let espera: ReturnType<typeof setTimeout> | null = null;
    const canal = supabase
      .channel("chavinha")
      .on("postgres_changes", { event: "*", schema: "public", table: "chavinha_mensagens" }, () => {
        if (espera) clearTimeout(espera);
        espera = setTimeout(() => void carregar(), 300);
      })
      .subscribe();
    // O navegador só deixa tocar som depois do primeiro clique na página.
    const liberarSom = () => { try { audio ??= new AudioContext(); void audio.resume(); } catch { /* */ } };
    window.addEventListener("pointerdown", liberarSom, { once: true });
    return () => {
      clearTimeout(t0);
      clearInterval(t);
      document.removeEventListener("visibilitychange", aoVoltar);
      window.removeEventListener("focus", aoVoltar);
      window.removeEventListener("pointerdown", liberarSom);
      void supabase.removeChannel(canal);
    };
  }, [carregar, carregarContatos, supabase]);

  useEffect(() => {
    const t = setTimeout(() => void carregar(), termo ? 350 : 0);
    return () => clearTimeout(t);
  }, [filtro, termo, carregar]);

  // OS aberta em outra janela (Resumo da OS)
  useEffect(() => {
    const ao = (e: Event) => {
      const numero = (e as CustomEvent<{ numero: string | null }>).detail?.numero ?? null;
      setOsAberta(numero ? { numero, caminho: window.location.pathname } : null);
    };
    window.addEventListener(EVENTO_OS, ao);
    return () => window.removeEventListener(EVENTO_OS, ao);
  }, []);
  const osDaTela = osAberta && osAberta.caminho === caminho ? osAberta.numero : null;

  // ---------- pendências: trava, lembrete, som ----------
  const pendentes = useMemo(() => caixa?.pendentes ?? [], [caixa]);
  const travas = pendentes.filter((p) => p.nivel === "critico" && p.para_mim);
  const minhasPendentes = pendentes.filter((p) => p.para_mim);
  const avisados = useRef<Record<string, number>>({});

  useEffect(() => {
    try { avisados.current = JSON.parse(sessionStorage.getItem("chavinha_avisos") ?? "{}"); } catch { /* */ }
  }, []);

  // Crítico: toca a cada 8 s enquanto a tela estiver travada; título pisca.
  useEffect(() => {
    if (!travas.length) return;
    const p = travas[0];
    tocar("critico");
    avisoDoComputador("🔴 CRÍTICO na Chavinha", `${primeiroNome(p.autor)}: ${p.texto}`, p.id);
    const original = document.title;
    let pisca = false;
    const t = setInterval(() => {
      tocar("critico");
      pisca = !pisca;
      document.title = pisca ? "🔴 CRÍTICO - responda" : original;
    }, 8000);
    return () => { clearInterval(t); document.title = original; };
  }, [travas.map((p) => p.id).join("|")]); // eslint-disable-line react-hooks/exhaustive-deps

  // Normal e urgente: lembrete a cada X minutos (urgente na metade). Escaladas ao gestor também.
  useEffect(() => {
    const conferir = () => {
      if (!caixa) return;
      const agora = Date.now();
      const novos: Pendente[] = [];
      for (const p of pendentes) {
        if (p.nivel === "critico" && p.para_mim) continue;
        const nivel: Nivel = p.nivel === "critico" ? "urgente" : p.nivel; // crítico escalado ao gestor lembra como urgente
        if (horaDeLembrar(nivel, avisados.current[p.id], caixa.parametros.lembrete_minutos, agora)) {
          avisados.current[p.id] = agora;
          novos.push(p);
        }
      }
      if (novos.length) {
        try { sessionStorage.setItem("chavinha_avisos", JSON.stringify(avisados.current)); } catch { /* */ }
        tocar(novos.some((p) => p.nivel !== "normal") ? "urgente" : "normal");
        avisoDoComputador("Chavinha: mensagem sem resposta", `${primeiroNome(novos[0].autor)}: ${novos[0].texto}`, novos[0].id);
        setLembretes((atuais) => [...novos, ...atuais.filter((a) => !novos.some((n) => n.id === a.id))].slice(0, 3));
      }
      // Some da lista o que já foi respondido.
      setLembretes((atuais) => atuais.filter((a) => pendentes.some((p) => p.id === a.id)));
    };
    conferir();
    const t = setInterval(conferir, 30000);
    return () => clearInterval(t);
  }, [caixa, pendentes]);

  // ---------- ações ----------
  const responder = useCallback(async (id: string, texto: string, anexos: string[] = []) => {
    const t = texto.trim();
    if (!t && !anexos.length) return false;
    const { error } = await supabase.rpc("chavinha_enviar", { p: { fio_id: id, texto: t, anexos, tela: caminho } });
    if (error) { setErro(error.message); return false; }
    await supabase.rpc("chavinha_marcar_lidas", { p_ids: [id] });
    await carregar();
    return true;
  }, [supabase, caminho, carregar]);

  const resolver = useCallback(async (id: string) => {
    const { error } = await supabase.rpc("chavinha_resolvido", { p_id: id });
    if (error) setErro(error.message);
    await carregar();
  }, [supabase, carregar]);

  // Abrindo o painel: o que está na lista conta como lido.
  useEffect(() => {
    if (!aberto || !caixa) return;
    const ids = caixa.conversas.flatMap((c) => [...(c.lida ? [] : [c.id]), ...c.respostas.filter((r) => !r.lida).map((r) => r.id)]);
    if (!ids.length) return;
    const t = setTimeout(async () => {
      await supabase.rpc("chavinha_marcar_lidas", { p_ids: ids });
      void carregar();
    }, 1500);
    return () => clearTimeout(t);
  }, [aberto, caixa, supabase, carregar]);

  const abrir = () => {
    setAberto(true);
    void carregarContatos();
    try { if (typeof Notification !== "undefined" && Notification.permission === "default") void Notification.requestPermission(); } catch { /* */ }
  };

  const contexto = contextoDaTela(caminho, busca.toString());
  const osContexto = osDaTela ?? contexto.os;
  const contador = minhasPendentes.length || caixa?.nao_lidas || 0;

  return (
    <>
      {!aberto && (
        <button type="button" className={`chv-botao${minhasPendentes.length ? " pendente" : ""}`} onClick={abrir}
          title="Chavinha: mensagens da loja" aria-label={`Abrir a Chavinha${contador ? ` (${contador})` : ""}`} data-teste="chavinha-botao">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/chavinha.png" alt="" width={64} height={50} />
          {contador > 0 && <span className={`chv-contador${minhasPendentes.length ? " vermelho" : ""}`} data-teste="chavinha-contador">{contador}</span>}
        </button>
      )}

      {!aberto && lembretes.length > 0 && !travas.length && (
        <div className="chv-lembretes" role="status" data-teste="chavinha-lembretes">
          {lembretes.map((p) => (
            <div key={p.id} className={`chv-lembrete n-${p.nivel}`}>
              <div>
                <strong>{p.para_mim ? "Sem resposta" : "Sem resposta há tempo"}</strong> · {primeiroNome(p.autor)} → {destino(p)}
                <div className="chv-txt">{p.texto}</div>
              </div>
              <div className="chv-acoes">
                <button type="button" onClick={() => { setFiltro(p.para_mim ? "para_mim" : "pendencias"); abrir(); setLembretes((l) => l.filter((x) => x.id !== p.id)); }}>Responder</button>
                <button type="button" className="secundario" onClick={() => setLembretes((l) => l.filter((x) => x.id !== p.id))} title="Esconder (volta a lembrar depois)">✕</button>
              </div>
            </div>
          ))}
        </div>
      )}

      {aberto && (
        <section className="chv-painel" aria-label="Chavinha" data-teste="chavinha-painel">
          <header className="chv-topo">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/chavinha.png" alt="" width={44} height={34} />
            <div><strong>Chavinha</strong><span>comunicação interna da loja</span></div>
            <button type="button" onClick={() => setAberto(false)} aria-label="Fechar" data-teste="chavinha-fechar">✕</button>
          </header>
          {erro && <p className="chv-erro" role="alert">{erro}</p>}
          <Escrever eu={eu} contatos={contatos} osContexto={osContexto} atendimentoId={contexto.atendimentoId} caminho={caminho}
            aoEnviar={async () => { setFiltro("enviadas"); await carregar(); }} setErro={setErro} supabase={supabase} />
          <div className="chv-filtros">
            {([
              ["para_mim", `Para mim${minhasPendentes.length ? ` (${minhasPendentes.length})` : ""}`],
              ["enviadas", "Enviadas"],
              ["pendencias", gestor ? "Pendências" : "Sem resposta"],
              ...(gestor ? [["todas", "Todas"]] : []),
            ] as [Filtro, string][]).map(([f, r]) => (
              <button key={f} type="button" className={filtro === f ? "ativo" : ""} onClick={() => setFiltro(f)} data-teste={`chavinha-filtro-${f}`}>{r}</button>
            ))}
            <input type="search" placeholder="Buscar: texto, nome, OS" value={termo} onChange={(e) => setTermo(e.target.value)} aria-label="Buscar mensagens" />
          </div>
          <div className="chv-lista" data-teste="chavinha-lista">
            {!caixa && <p className="suave pequeno">Carregando…</p>}
            {caixa && caixa.conversas.length === 0 && <p className="suave pequeno">Nada por aqui.</p>}
            {caixa && filtro === "pendencias"
              ? agruparPendencias(caixa.conversas).map((g) => (
                  <div key={g.destino} className="chv-grupo">
                    <h4>{g.destino} <span>({g.itens.length} sem resposta)</span></h4>
                    {g.itens.map((c) => <Cartao key={c.id} c={c} eu={eu} gestor={gestor} responder={responder} resolver={resolver} abrirOs={setResumo} supabase={supabase} setErro={setErro} />)}
                  </div>
                ))
              : caixa?.conversas.map((c) => <Cartao key={c.id} c={c} eu={eu} gestor={gestor} responder={responder} resolver={resolver} abrirOs={setResumo} supabase={supabase} setErro={setErro} />)}
          </div>
        </section>
      )}

      {travas.length > 0 && <Trava p={travas[0]} total={travas.length} responder={responder} supabase={supabase} eu={eu} setErro={setErro} />}
      {resumo != null && <JanelaResumo blingId={resumo} onFechar={() => setResumo(null)} />}
    </>
  );
}

// ---------- escrever ----------
function Escrever({ eu, contatos, osContexto, atendimentoId, caminho, aoEnviar, setErro, supabase }: {
  eu: { id: string; nome: string };
  contatos: Contatos | null;
  osContexto: string | null;
  atendimentoId: string | null;
  caminho: string;
  aoEnviar: () => Promise<void>;
  setErro: (e: string | null) => void;
  supabase: ReturnType<typeof clienteNavegador>;
}) {
  const [para, setPara] = useState<Destino>(null);
  const [paraAuto, setParaAuto] = useState(false);
  const [nivel, setNivel] = useState<Nivel>("normal");
  const [pergunta, setPergunta] = useState(false);
  const [opcoes, setOpcoes] = useState("");
  const [texto, setTexto] = useState("");
  const [os, setOs] = useState<string | null>(null);
  const [osTirada, setOsTirada] = useState(false);
  const [ligarAtd, setLigarAtd] = useState(true);
  const [enviando, setEnviando] = useState(false);
  const [ok, setOk] = useState<string | null>(null);
  const imgs = useAnexos(supabase, eu.id, setErro);

  const osSugerida = osTirada ? null : os ?? osNoTexto(texto) ?? osContexto;
  const setores = (contatos?.setores ?? []).filter((s) => s.ativo);
  const pessoas = contatos?.pessoas ?? [];

  const mudarTexto = (t: string) => {
    setTexto(t);
    setOk(null);
    // "Janderson, ..." escolhe a pessoa sozinho (se ninguém foi escolhido à mão).
    if (!para || paraAuto) {
      const p = pessoaNoComeco(t, pessoas);
      if (p) { setPara({ tipo: "pessoa", id: p.id }); setParaAuto(true); }
      else if (paraAuto) { setPara(null); setParaAuto(false); }
    }
    if (/\?\s*$/.test(t) && !pergunta && !opcoes) setPergunta(true);
  };

  const enviar = async () => {
    if (!para) { setErro("Toque em um setor ou em uma pessoa (Para)."); return; }
    if (!texto.trim() && !imgs.caminhos.length) { setErro("Escreva a mensagem ou cole um print."); return; }
    if (imgs.enviando) { setErro("Espere a imagem terminar de subir."); return; }
    setEnviando(true);
    setErro(null);
    const { error } = await supabase.rpc("chavinha_enviar", {
      p: {
        para_setor: para.tipo === "setor" ? para.id : null,
        para_usuario: para.tipo === "pessoa" ? para.id : null,
        nivel, pergunta, texto: texto.trim(),
        opcoes: pergunta ? opcoes.split(/[;\n]/).map((o) => o.trim()).filter(Boolean).slice(0, 4) : [],
        anexos: imgs.caminhos,
        os_numero: osSugerida, atendimento_id: ligarAtd ? atendimentoId : null, tela: caminho,
      },
    });
    setEnviando(false);
    if (error) { setErro(error.message); return; }
    const nomeDestino = para.tipo === "setor" ? `setor ${setores.find((s) => s.id === para.id)?.nome ?? ""}` : primeiroNome(pessoas.find((p) => p.id === para.id)?.nome ?? "");
    setOk(`Enviada para ${nomeDestino}.`);
    imgs.limpar();
    setTexto(""); setOpcoes(""); setPergunta(false); setNivel("normal"); setOs(null); setOsTirada(false); setPara(null); setParaAuto(false);
    await aoEnviar();
  };

  return (
    <div className="chv-escrever" data-teste="chavinha-escrever">
      <div className="chv-linha">
        <span className="chv-rot">Para</span>
        <div className="chv-chips">
          {setores.map((s) => (
            <button key={`s${s.id}`} type="button" className={para?.tipo === "setor" && para.id === s.id ? "ativo" : ""}
              onClick={() => { setPara({ tipo: "setor", id: s.id }); setParaAuto(false); }} title={`${s.pessoas} pessoa(s) no setor`}>
              {s.nome}
            </button>
          ))}
          {pessoas.map((p) => (
            <button key={p.id} type="button" className={`pessoa${para?.tipo === "pessoa" && para.id === p.id ? " ativo" : ""}`}
              onClick={() => { setPara({ tipo: "pessoa", id: p.id }); setParaAuto(false); }} title={p.nome}>
              {primeiroNome(p.nome)}
            </button>
          ))}
          {!contatos && <span className="suave pequeno">carregando…</span>}
        </div>
      </div>
      <div className="chv-linha">
        <span className="chv-rot">Nível</span>
        <div className="chv-chips">
          {(["normal", "urgente", "critico"] as Nivel[]).map((n) => (
            <button key={n} type="button" className={`nivel n-${n}${nivel === n ? " ativo" : ""}`} onClick={() => setNivel(n)}
              title={n === "critico" ? "Trava a tela de quem recebe até responder" : n === "urgente" ? "Lembra a cada metade do tempo" : "Lembra até responder"}>
              {NOME_NIVEL[n]}
            </button>
          ))}
          <button type="button" className={`pergunta${pergunta ? " ativo" : ""}`} onClick={() => setPergunta(!pergunta)}>Pergunta?</button>
        </div>
      </div>
      <textarea rows={2} value={texto} maxLength={1000} onChange={(e) => mudarTexto(e.target.value)} data-teste="chavinha-texto"
        onPaste={imgs.aoColar}
        placeholder="Ex.: Janderson, por que o porta-escovas da 98767 foi pedido? Está danificado? (Ctrl+V cola um print)"
        onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void enviar(); } }} />
      {pergunta && (
        <input type="text" value={opcoes} onChange={(e) => setOpcoes(e.target.value)} className="chv-opcoes" data-teste="chavinha-opcoes"
          placeholder="Respostas de um toque (opcional), separadas por ; ex.: Danificado; Desgaste normal; Engano" />
      )}
      <div className="chv-linha chv-rodape">
        <div className="chv-chips">
          <BarraAnexos a={imgs} />
          {osSugerida && (
            <span className="chv-ctx" data-teste="chavinha-os">OS {osSugerida}
              <button type="button" onClick={() => { setOs(null); setOsTirada(true); }} aria-label="Tirar a OS">✕</button>
            </span>
          )}
          {!osSugerida && osTirada && <button type="button" className="secundario" onClick={() => setOsTirada(false)}>+ OS</button>}
          {atendimentoId && (
            <span className={`chv-ctx${ligarAtd ? "" : " off"}`}>Atendimento aberto
              <button type="button" onClick={() => setLigarAtd(!ligarAtd)} aria-label={ligarAtd ? "Não ligar ao atendimento" : "Ligar ao atendimento"}>{ligarAtd ? "✕" : "+"}</button>
            </span>
          )}
          {ok && <span className="chv-ok" role="status">{ok}</span>}
        </div>
        <button type="button" onClick={() => void enviar()} disabled={enviando} data-teste="chavinha-enviar">{enviando ? "Enviando…" : "Enviar"}</button>
      </div>
      <span className="chv-eu suave pequeno">Você: {primeiroNome(eu.nome)}</span>
    </div>
  );
}

// ---------- uma conversa ----------
function Cartao({ c, eu, gestor, responder, resolver, abrirOs, supabase, setErro }: {
  c: Conversa;
  eu: { id: string; nome: string };
  gestor: boolean;
  responder: (id: string, texto: string, anexos?: string[]) => Promise<boolean>;
  resolver: (id: string) => Promise<void>;
  abrirOs: (blingId: number) => void;
  supabase: ReturnType<typeof clienteNavegador>;
  setErro: (e: string | null) => void;
}) {
  const [texto, setTexto] = useState("");
  const imgs = useAnexos(supabase, eu.id, setErro);
  const mandar = async () => {
    if (imgs.enviando) return;
    if (await responder(c.id, texto, imgs.caminhos)) { setTexto(""); imgs.limpar(); }
  };
  const temAlgo = Boolean(texto.trim() || imgs.caminhos.length);
  const meu = c.autor_id === eu.id;
  const podeResponder = c.para_mim || meu || gestor;
  const pendente = !c.recebido_em && !c.resolvido_em;
  const naoLida = !c.lida || c.respostas.some((r) => !r.lida);
  return (
    <article className={`chv-cartao n-${c.nivel}${naoLida ? " nao-lida" : ""}${c.resolvido_em ? " resolvida" : ""}`} data-teste="chavinha-cartao">
      <div className="chv-cab">
        {c.nivel !== "normal" && <span className={`chv-nivel n-${c.nivel}`}>{NOME_NIVEL[c.nivel]}</span>}
        {c.pergunta && <span className="chv-nivel pergunta">Pergunta</span>}
        <span title={`De ${c.autor}`}><strong>{meu ? "Você" : primeiroNome(c.autor)}</strong> → {c.para_usuario_id === eu.id ? "você" : destino(c)}</span>
        <span className="chv-hora" title={new Date(c.criado_em).toLocaleString("pt-BR", { timeZone: "America/Manaus" })}>{quando(c.criado_em)}</span>
      </div>
      <p className="chv-txt">{c.texto}</p>
      <Imagens caminhos={c.anexos} supabase={supabase} />
      {(c.os_numero || c.atendimento_id) && (
        <div className="chv-links">
          {c.os_numero && (c.os_bling_id
            ? <button type="button" className="link-os" onClick={() => abrirOs(c.os_bling_id!)} data-teste="chavinha-abrir-os">📋 OS {c.os_numero}</button>
            : <span className="suave pequeno">OS {c.os_numero}</span>)}
          {c.atendimento_id && <Link href={`/atendimentos/${c.atendimento_id}`}>Atendimento {c.atendimento_codigo ?? ""}</Link>}
        </div>
      )}
      {c.respostas.map((r) => (
        <div key={r.id} className={`chv-resp${r.lida ? "" : " nao-lida"}`}>
          <strong>{r.autor_id === eu.id ? "Você" : primeiroNome(r.autor)}:</strong> {r.texto} <span className="chv-hora">{quando(r.criado_em)}</span>
          <Imagens caminhos={r.anexos} supabase={supabase} />
        </div>
      ))}
      <div className="chv-estado">
        {c.resolvido_em ? <span className="ok">✔ Resolvida por {primeiroNome(c.resolvido_por)} · {quando(c.resolvido_em)}</span>
          : pendente ? <span className={c.escalado ? "atrasada" : "espera"}>⏳ Sem resposta{c.escalado ? " (passou do prazo)" : ""}</span>
          : <span className="ok">✓ Respondida por {primeiroNome(c.recebido_por)} · {quando(c.recebido_em!)}</span>}
      </div>
      {podeResponder && !c.resolvido_em && (
        <div className="chv-responder">
          {(c.para_mim || gestor) && !meu && (
            <div className="chv-chips">
              {respostasRapidas(c).map((r) => (
                <button key={r} type="button" onClick={() => void responder(c.id, r)} data-teste="chavinha-resposta-rapida">{r}</button>
              ))}
            </div>
          )}
          <div className="chv-linha">
            <BarraAnexos a={imgs} compacto />
            <input type="text" value={texto} maxLength={1000} placeholder={meu ? "Escrever mais…" : "Responder…"} onChange={(e) => setTexto(e.target.value)}
              onPaste={imgs.aoColar} onKeyDown={(e) => { if (e.key === "Enter" && temAlgo) void mandar(); }} data-teste="chavinha-responder" />
            <button type="button" disabled={!temAlgo || imgs.enviando > 0} onClick={() => void mandar()}>Enviar</button>
            <button type="button" className="secundario" onClick={() => void resolver(c.id)} title="Assunto encerrado" data-teste="chavinha-resolvido">Resolvido</button>
          </div>
        </div>
      )}
    </article>
  );
}

// ---------- trava do crítico ----------
function Trava({ p, total, responder, supabase, eu, setErro }: {
  p: Pendente; total: number;
  responder: (id: string, texto: string, anexos?: string[]) => Promise<boolean>;
  supabase: ReturnType<typeof clienteNavegador>;
  eu: { id: string; nome: string };
  setErro: (e: string | null) => void;
}) {
  const [texto, setTexto] = useState("");
  const [enviando, setEnviando] = useState(false);
  const imgs = useAnexos(supabase, eu.id, setErro);
  const enviar = async (t: string) => {
    if (imgs.enviando) return;
    setEnviando(true);
    const ok = await responder(p.id, t, imgs.caminhos);
    setEnviando(false);
    if (ok) { setTexto(""); imgs.limpar(); }
  };
  return (
    <div className="chv-trava" role="alertdialog" aria-modal="true" aria-labelledby="chv-trava-titulo" data-teste="chavinha-trava">
      <div className="chv-trava-caixa">
        <div className="chv-trava-topo">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/chavinha.png" alt="" width={72} height={56} />
          <div>
            <h2 id="chv-trava-titulo">🔴 MENSAGEM CRÍTICA</h2>
            <span>De <strong>{p.autor}</strong> para {p.para_usuario ? "você" : `o setor ${p.para_setor}`} · {quando(p.criado_em)}{total > 1 ? ` · mais ${total - 1} crítica(s)` : ""}</span>
          </div>
        </div>
        <p className="chv-trava-texto">{p.texto}</p>
        <Imagens caminhos={p.anexos} supabase={supabase} grande />
        {p.os_numero && <p className="suave">OS {p.os_numero}</p>}
        <p className="pequeno suave">A tela fica travada até você responder. Toque em uma resposta ou escreva.</p>
        <div className="chv-chips grandes">
          {respostasRapidas(p).map((r) => (
            <button key={r} type="button" disabled={enviando} onClick={() => void enviar(r)} data-teste="chavinha-trava-resposta">{r}</button>
          ))}
        </div>
        <div className="chv-linha">
          <BarraAnexos a={imgs} compacto />
          <input type="text" autoFocus value={texto} maxLength={1000} placeholder="Ou escreva a resposta… (Ctrl+V cola um print)" onChange={(e) => setTexto(e.target.value)}
            onPaste={imgs.aoColar} onKeyDown={(e) => { if (e.key === "Enter" && (texto.trim() || imgs.caminhos.length)) void enviar(texto); }} />
          <button type="button" disabled={enviando || imgs.enviando > 0 || !(texto.trim() || imgs.caminhos.length)} onClick={() => void enviar(texto)}>Responder</button>
        </div>
      </div>
    </div>
  );
}
