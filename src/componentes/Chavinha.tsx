"use client";

// Chavinha: o mascote da BSH Norte, porta de comunicação interna da loja (gestor, 16/12/2026).
// Fica no canto de todas as telas. Abas (gestor, 24/12/2026): Conversa (pergunta e ela responde
// sobre a OS; recados da equipe na mesma linha do tempo), Em aberto (só sai com "Resolvido") e
// Histórico (resolvidos, com busca e Reabrir). REGRA do gestor: um campo de digitar SÓ, embaixo. Toda mensagem precisa de resposta: crítico TRAVA a tela do destinatário até
// responder; normal e urgente ficam pendentes e lembram a cada X minutos. Sem IA, nada vai
// ao Bling, nenhuma mensagem a cliente.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { clienteNavegador } from "@/lib/supabase/navegador";
import { JanelaResumo } from "@/app/(sistema)/resumo/ResumoOS";
import { consultarCliente, consultarOs } from "@/app/(sistema)/chavinha/acoes";
import { AprovarCompra } from "@/app/(sistema)/pcp/compra/AprovarCompra";
import { BarraAnexos, Imagens, useAnexos } from "./ChavinhaImagens";
import {
  apelido, contextoDaTela, destino, ehRobo, entenderPedido, EVENTO_OS, falasDaEquipe, haQuanto, horaDeLembrar, osNoTexto, pessoaNoComeco, quando,
  respostasRapidas, saudacao, separarAbertas,
  type Caixa, type Contatos, type Conversa, type ClienteParecido, type FalaChavinha, type FalaEquipe, type Filtro, type Nivel, type Pendente, type RespostaOs,
} from "@/lib/chavinha";

const CONFERIR_A_CADA_MS = 20000;
const POR_PAGINA = 60;
const MAX_LISTA = 1000; // teto do banco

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


const chaveBusca = (termo: string, pessoa: string | null) => `${termo.trim()}|${pessoa ?? ""}`;

type Aba = "conversa" | Filtro;
/** Conversa que está sendo respondida no campo de baixo. */
type Respondendo = { id: string; nome: string; texto: string };

// A conversa com a Chavinha fica nesta aba do navegador (some ao fechar a aba). Só da própria pessoa.
const MAX_FALAS = 100;
const chaveFalas = (id: string) => `chavinha_conversa_${id}`;
let seqFala = 0;
const novaFala = (f: Omit<FalaChavinha, "id" | "em">): FalaChavinha => ({ ...f, id: `f${Date.now()}-${seqFala++}`, em: new Date().toISOString() });

export function Chavinha({ eu, gestor }: { eu: { id: string; nome: string }; gestor: boolean }) {
  const caminho = usePathname();
  const busca = useSearchParams();
  const [aberto, setAberto] = useState(false);
  const [caixa, setCaixa] = useState<Caixa | null>(null);
  const [contatos, setContatos] = useState<Contatos | null>(null);
  const [aba, setAba] = useState<Aba>("conversa");
  const filtro: Filtro = aba === "conversa" ? "abertas" : aba;
  const [falas, setFalas] = useState<FalaChavinha[]>([]);
  const [pensando, setPensando] = useState(false);
  const [resolvidasHoje, setResolvidasHoje] = useState<Conversa[]>([]);
  const [respondendo, setRespondendo] = useState<Respondendo | null>(null);
  const fimDaLista = useRef<HTMLDivElement | null>(null);
  const [termo, setTermo] = useState("");
  const [pessoa, setPessoa] = useState<string | null>(null);
  const [recemLidas, setRecemLidas] = useState<ReadonlySet<string>>(new Set());
  const [limite, setLimite] = useState(POR_PAGINA);
  const [erro, setErro] = useState<string | null>(null);
  const [resumo, setResumo] = useState<number | null>(null);
  const [lembretes, setLembretes] = useState<Pendente[]>([]);
  const [osAberta, setOsAberta] = useState<{ numero: string; caminho: string } | null>(null);

  // ---------- carregar ----------
  const supabase = useMemo(() => clienteNavegador(), []);
  const pedido = useRef({ filtro, termo, pessoa, limite });
  useEffect(() => { pedido.current = { filtro, termo, pessoa, limite }; }, [filtro, termo, pessoa, limite]);
  const [listaDe, setListaDe] = useState<Filtro>("abertas"); // de qual aba é a lista que está na tela
  const [buscaDe, setBuscaDe] = useState(chaveBusca("", null)); // de qual busca é a lista que está na tela
  const carregando = useRef(false);
  const denovo = useRef(false);

  const carregar = useCallback(async () => {
    // Pedido novo durante uma leitura (trocou de aba, buscou): lê de novo ao terminar.
    if (carregando.current) { denovo.current = true; return; }
    carregando.current = true;
    try {
      do {
        denovo.current = false;
        const q = pedido.current;
        const { data, error } = await supabase.rpc("chavinha_caixa", {
          p_filtro: q.filtro, p_busca: q.termo.trim() || null, p_limite: q.filtro === "abertas" ? MAX_LISTA : q.limite,
          ...(q.pessoa ? { p_pessoa: q.pessoa } : {}),
        });
        if (error) throw error;
        if (denovo.current) continue; // a aba ou a busca mudou: esta lista já não vale
        setCaixa(data as Caixa);
        setListaDe(q.filtro);
        setBuscaDe(chaveBusca(q.termo, q.pessoa));
        setErro(null);
      } while (denovo.current);
    } catch {
      setErro("Sem conexão com a Chavinha agora. Tentando de novo…");
    } finally {
      carregando.current = false;
      denovo.current = false;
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
  }, [filtro, termo, pessoa, limite, carregar]);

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
    avisoDoComputador("🔴 CRÍTICO na Chavinha", `${apelido(p.autor)}: ${p.texto}`, p.id);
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
        avisoDoComputador("Chavinha: mensagem sem resposta", `${apelido(novos[0].autor)}: ${novos[0].texto}`, novos[0].id);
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

  const irPara = useCallback((f: Aba) => { setAba(f); setTermo(""); setPessoa(null); setLimite(POR_PAGINA); }, []);

  const resolver = useCallback(async (id: string) => {
    const { error } = await supabase.rpc("chavinha_resolvido", { p_id: id });
    if (error) setErro(error.message);
    setRespondendo((r) => (r?.id === id ? null : r));
    await carregar();
  }, [supabase, carregar]);

  const reabrir = useCallback(async (id: string) => {
    const { error } = await supabase.rpc("chavinha_reabrir", { p_id: id });
    if (error) { setErro(error.message); return; }
    irPara("abertas");
    await carregar();
  }, [supabase, carregar, irPara]);

  // Abrindo o painel: o que está na lista conta como lido.
  useEffect(() => {
    if (!aberto || !caixa || resumo != null) return;
    const ids = caixa.conversas.flatMap((c) => {
      // Na Conversa só aparecem os assuntos de que a pessoa participa.
      if (aba === "conversa" && !(c.para_mim || c.autor_id === eu.id || c.respostas.some((r) => r.autor_id === eu.id))) return [];
      return [...(c.lida ? [] : [c.id]), ...c.respostas.filter((r) => !r.lida).map((r) => r.id)];
    });
    if (!ids.length) return;
    const lidasAgora = [...caixa.conversas.filter((c) => ids.includes(c.id) || c.respostas.some((r) => ids.includes(r.id))).map((c) => c.id), ...ids];
    const t = setTimeout(async () => {
      setRecemLidas((s) => new Set([...s, ...lidasAgora]));
      await supabase.rpc("chavinha_marcar_lidas", { p_ids: ids });
      void carregar();
    }, 1500);
    return () => clearTimeout(t);
  }, [aberto, aba, caixa, resumo, eu.id, supabase, carregar]);

  // ---------- conversa com a Chavinha ----------
  useEffect(() => {
    const t = setTimeout(() => {
      try { setFalas(JSON.parse(sessionStorage.getItem(chaveFalas(eu.id)) ?? "[]")); } catch { /* */ }
    }, 0);
    return () => clearTimeout(t);
  }, [eu.id]);
  const falar = useCallback((...novas: FalaChavinha[]) => setFalas((atuais) => {
    const todas = [...atuais, ...novas].slice(-MAX_FALAS);
    try { sessionStorage.setItem(chaveFalas(eu.id), JSON.stringify(todas)); } catch { /* */ }
    return todas;
  }), [eu.id]);

  /** Sem IA: responde sobre OS pelo número; o que ainda não sabe, diz. */
  const procurarCliente = useCallback(async (nome: string, chave?: string) => {
    setPensando(true);
    try {
      const r = await consultarCliente(nome, chave);
      if (r.tipo === "nada") {
        falar(novaFala({ de: "chavinha", texto: `Não achei nenhuma OS não finalizada de um cliente com o nome "${nome}". Confira como o nome está no cadastro, ou pergunte pelo número da OS.` }));
      } else if (r.tipo === "escolher") {
        falar(novaFala({
          de: "chavinha",
          texto: `${r.parecido ? `Não achei "${nome}" com OS não finalizada. ${r.total === 1 ? "Seria este?" : "Seria um destes?"}` : `Achei ${r.total} clientes com esse nome e OS não finalizada. Qual deles?`}${r.total > r.clientes.length ? ` Mostro ${r.clientes.length}. Se não for nenhum destes, escreva também o sobrenome.` : ""}`,
          escolher: { nome, clientes: r.clientes },
        }));
      } else {
        falar(novaFala({ de: "chavinha", texto: `${r.cliente} tem ${r.os.length} OS não ${r.os.length === 1 ? "finalizada" : "finalizadas"}:`, lista: r.os }));
      }
    } catch {
      falar(novaFala({ de: "chavinha", texto: "Não consegui procurar o cliente agora. Tente de novo." }));
    } finally {
      setPensando(false);
    }
  }, [falar]);

  const perguntar = useCallback(async (texto: string) => {
    irPara("conversa");
    falar(novaFala({ de: "eu", texto }));
    const pedido = entenderPedido(texto);
    if (pedido.tipo === "sem_numero") {
      falar(novaFala({ de: "chavinha", texto: "Por enquanto eu respondo sobre uma OS pelo número ou pelo nome do cliente. Escreva, por exemplo: como está a 95078, ou: quais as máquinas do Jonathan. Para falar com alguém da equipe, toque no nome embaixo." }));
      return;
    }
    if (pedido.tipo === "cliente") { await procurarCliente(pedido.nome); return; }
    const antes = pedido.tipo === "ainda_nao" ? `Ainda não sei ${pedido.oQue}.` : "";
    if (!pedido.numeros.length) { falar(novaFala({ de: "chavinha", texto: `${antes} Por enquanto eu respondo sobre uma OS pelo número ou pelo nome do cliente.` })); return; }
    setPensando(true);
    try {
      const r = await consultarOs(pedido.numeros);
      const partes = [antes && `${antes} O que eu posso é mostrar como ${r.os.length === 1 ? "a OS está" : "as OS estão"}:`];
      if (r.naoAchei.length) partes.push(`Não achei a OS ${r.naoAchei.join(", ")}. Confira o número. OS nova aparece aqui em até 20 minutos.`);
      if (r.falhou.length) partes.push(`Não consegui ler a OS ${r.falhou.join(", ")} agora. Tente de novo.`);
      if (pedido.tipo === "os" && pedido.sobraram) partes.push("Mostro até 3 OS por vez. Pergunte as outras em seguida.");
      falar(novaFala({ de: "chavinha", texto: (r.os.length ? partes : partes.map((x, i) => (i === 0 && antes ? antes : x))).filter(Boolean).join(" "), os: r.os }));
    } catch {
      falar(novaFala({ de: "chavinha", texto: "Não consegui ler a OS agora. Tente de novo." }));
    } finally {
      setPensando(false);
    }
  }, [falar, irPara, procurarCliente]);

  // Na Conversa entra também o que foi resolvido hoje, para a linha do tempo não perder pedaços.
  useEffect(() => {
    if (!aberto || aba !== "conversa" || !caixa) return;
    let vivo = true;
    void supabase.rpc("chavinha_caixa", { p_filtro: "historico", p_busca: null, p_limite: 30 }).then(({ data }) => {
      if (vivo && data) setResolvidasHoje((data as Caixa).conversas);
    });
    return () => { vivo = false; };
  }, [aberto, aba, caixa, supabase]);

  const abrir = () => {
    setAberto(true);
    void carregarContatos();
    try { if (typeof Notification !== "undefined" && Notification.permission === "default") void Notification.requestPermission(); } catch { /* */ }
  };

  const contexto = contextoDaTela(caminho, busca.toString());
  const osContexto = osDaTela ?? contexto.os;
  const contador = minhasPendentes.length || caixa?.nao_lidas || 0;

  const conversas = caixa?.conversas ?? [];
  const pronta = Boolean(caixa) && listaDe === filtro;
  const buscando = pronta && buscaDe !== chaveBusca(termo, pessoa); // a lista na tela ainda é da busca anterior
  const grupos = separarAbertas(filtro === "abertas" && pronta ? conversas : [], eu.id, undefined, recemLidas);
  const totalAbertas = caixa?.total_abertas ?? 0;
  const daEquipe = aba === "conversa" && pronta ? falasDaEquipe([...conversas, ...resolvidasHoje.filter((r) => !conversas.some((c) => c.id === r.id))], eu.id, recemLidas) : [];
  const linhaDoTempo = [
    ...daEquipe.map((f) => ({ em: f.em, chave: f.id, equipe: f, chavinha: null as FalaChavinha | null })),
    ...falas.map((f) => ({ em: f.em, chave: f.id, equipe: null as FalaEquipe | null, chavinha: f })),
  ].sort((a, b) => a.em.localeCompare(b.em));
  const ultimaFala = linhaDoTempo.at(-1)?.chave ?? "";
  useEffect(() => {
    if (aberto && aba === "conversa") fimDaLista.current?.scrollIntoView({ block: "end" });
  }, [aberto, aba, ultimaFala, pensando]);
  const comecarResposta = (c: Conversa) => setRespondendo({
    id: c.id, texto: c.texto,
    nome: apelido(c.autor_id !== eu.id ? c.autor : c.para_usuario ?? c.para_setor),
  });
  const cartao = (c: Conversa) => (
    <Cartao key={c.id} c={c} eu={eu} gestor={gestor} respondendo={respondendo?.id === c.id} responder={comecarResposta} resolver={resolver} reabrir={reabrir} abrirOs={setResumo} supabase={supabase} />
  );
  const grupo = (titulo: string, itens: Conversa[], teste: string) => itens.length > 0 && (
    <div className="chv-grupo" data-teste={`chavinha-grupo-${teste}`}>
      <h4>{titulo} ({itens.length})</h4>
      {itens.map(cartao)}
    </div>
  );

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
                <strong>{p.para_mim ? "Sem resposta" : "Sem resposta há tempo"}</strong> · {apelido(p.autor)} → {destino(p)}
                <div className="chv-txt">{p.texto}</div>
              </div>
              <div className="chv-acoes">
                <button type="button" onClick={() => {
                  irPara("abertas"); abrir(); setLembretes((l) => l.filter((x) => x.id !== p.id));
                  setRespondendo({ id: p.id, nome: apelido(p.autor), texto: p.texto });
                }}>Responder</button>
                <button type="button" className="secundario" onClick={() => setLembretes((l) => l.filter((x) => x.id !== p.id))} title="Esconder (volta a lembrar depois)">✕</button>
              </div>
            </div>
          ))}
        </div>
      )}

      {aberto && (
        <section className={`chv-painel${resumo != null ? " atras" : ""}`} aria-label="Chavinha" data-teste="chavinha-painel">
          <header className="chv-topo">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/chavinha.png" alt="" width={44} height={34} />
            <div><strong>Chavinha</strong><span>{apelido(eu.nome)}, comunicação interna da loja</span></div>
            <button type="button" onClick={() => { setAberto(false); setRecemLidas(new Set()); }} aria-label="Fechar" data-teste="chavinha-fechar">✕</button>
            <nav className="chv-abas" aria-label="Assuntos">
              {([
                ["conversa", "Conversa"],
                ["abertas", `Em aberto${totalAbertas ? ` (${totalAbertas})` : ""}`],
                ["historico", "Histórico"],
              ] as [Aba, string][]).map(([f, r]) => (
                <button key={f} type="button" className={aba === f || (f === "historico" && aba === "todas") ? "ativo" : ""} aria-pressed={aba === f} onClick={() => irPara(f)} data-teste={`chavinha-aba-${f}`}>{r}</button>
              ))}
            </nav>
          </header>
          {erro && <p className="chv-erro" role="alert">{erro}</p>}
          <div className="chv-lista" data-teste="chavinha-lista">
            {aba === "conversa" && (
              <div className="chv-conversa" data-teste="chavinha-conversa">
                {pronta && (
                  <div className="chv-fala dela" data-teste="chavinha-saudacao">
                    {saudacao(eu.nome, grupos.comVoce.length)}
                    {grupos.comVoce.length > 0 && <div className="chv-fala-botoes"><button type="button" className="secundario" onClick={() => irPara("abertas")}>Ver em aberto</button></div>}
                  </div>
                )}
                {linhaDoTempo.map((l) => l.chavinha
                  ? <FalaDaChavinha key={l.chave} f={l.chavinha} abrirOs={setResumo} pensando={pensando} escolherCliente={(nome, c) => { falar(novaFala({ de: "eu", texto: c.nome })); void procurarCliente(nome, c.chave); }} />
                  : <FalaDaEquipe key={l.chave} f={l.equipe!} responder={comecarResposta} abrirOs={setResumo} supabase={supabase} />)}
                {pensando && <div className="chv-fala dela suave" role="status" data-teste="chavinha-pensando">Procurando…</div>}
                <div ref={fimDaLista} />
              </div>
            )}
            {aba !== "conversa" && (
              <input type="search" className="chv-busca" placeholder="Buscar: palavra, pessoa, OS, máquina" value={termo}
                onChange={(e) => { setTermo(e.target.value); setLimite(POR_PAGINA); }} aria-label="Buscar assuntos" data-teste="chavinha-busca" />
            )}
            {gestor && aba === "historico" && <button type="button" className="chv-equipe" onClick={() => irPara("todas")} data-teste="chavinha-ver-equipe">Ver as conversas da equipe</button>}
            {aba === "todas" && <button type="button" className="chv-equipe" onClick={() => irPara("historico")} data-teste="chavinha-ver-minhas">← Voltar ao meu histórico</button>}
            {filtro !== "abertas" && (
              <div className="chv-chips chv-pessoas" data-teste="chavinha-pessoas">
                <button type="button" className={pessoa ? "" : "ativo"} onClick={() => setPessoa(null)}>Todos</button>
                {(contatos?.pessoas ?? []).map((p) => (
                  <button key={p.id} type="button" className={pessoa === p.id ? "ativo" : ""} title={p.nome}
                    onClick={() => { setPessoa(pessoa === p.id ? null : p.id); setLimite(POR_PAGINA); }}>{apelido(p.nome)}</button>
                ))}
              </div>
            )}
            {(!caixa || listaDe !== filtro) && !erro && <p className="suave pequeno">Carregando…</p>}
            {buscando && aba !== "conversa" && !erro && <p className="suave pequeno" role="status" data-teste="chavinha-buscando">Buscando…</p>}
            {pronta && aba === "abertas" && (
              <>
                {grupo("Com você", grupos.comVoce, "comvoce")}
                {grupo("Esperando os outros", grupos.esperando, "esperando")}
                {grupo("Sem resposta no prazo", grupos.foraDoPrazo, "foradoprazo")}
                {grupos.faltaEncerrar.length > 0 && (
                  <details className="chv-encerrar" data-teste="chavinha-falta-encerrar" open={Boolean(termo.trim())}>
                    <summary>Respondidas, falta encerrar ({grupos.faltaEncerrar.length})</summary>
                    <p className="suave pequeno">Já tiveram resposta e estão paradas. Se acabou, toque em Resolvido.</p>
                    {grupos.faltaEncerrar.map(cartao)}
                  </details>
                )}
              </>
            )}
            {pronta && filtro !== "abertas" && conversas.map(cartao)}
            {pronta && aba !== "conversa" && !buscando && conversas.length === 0 && (
              <p className="suave" data-teste="chavinha-vazio">
                {termo.trim() || pessoa ? "Nada encontrado com essa busca." : filtro === "abertas" ? "Nada em aberto. Tudo resolvido." : filtro === "historico" ? "Nenhum assunto resolvido ainda." : "Nenhuma conversa ainda."}
              </p>
            )}
            {pronta && filtro !== "abertas" && conversas.length >= limite && limite < MAX_LISTA && (
              <button type="button" className="secundario" onClick={() => setLimite(limite + POR_PAGINA)} data-teste="chavinha-mais">Mostrar mais antigos</button>
            )}
          </div>
          <Escrever eu={eu} contatos={contatos} osContexto={osContexto} atendimentoId={contexto.atendimentoId} caminho={caminho}
            perguntar={perguntar} pensando={pensando} respondendo={respondendo} pararResposta={() => setRespondendo(null)} responder={responder}
            aoEnviar={async () => { irPara("conversa"); await carregar(); }} setErro={setErro} supabase={supabase} />
        </section>
      )}

      {travas.length > 0 && <Trava p={travas[0]} total={travas.length} responder={responder} supabase={supabase} eu={eu} setErro={setErro} />}
      {resumo != null && <JanelaResumo blingId={resumo} onFechar={() => setResumo(null)} voltar={aberto ? "Voltar à Chavinha" : undefined} />}
    </>
  );
}

// ---------- falas da aba Conversa ----------
const OS_NA_LISTA = 10;

function FalaDaChavinha({ f, abrirOs, pensando, escolherCliente }: {
  f: FalaChavinha; abrirOs: (blingId: number) => void; pensando: boolean; escolherCliente: (nome: string, c: ClienteParecido) => void;
}) {
  const [todas, setTodas] = useState(false);
  if (f.de === "eu") return <div className="chv-fala minha" data-teste="chavinha-fala-minha">{f.texto}</div>;
  return (
    <div className="chv-fala dela" data-teste="chavinha-fala-dela">
      {f.texto && <p className="chv-txt">{f.texto}</p>}
      {(f.os ?? []).map((o: RespostaOs) => (
        <div key={o.numero} className="chv-os">
          <strong>{o.frase}</strong>
          <dl>{o.linhas.map((l) => <div key={l.rotulo}><dt>{l.rotulo}</dt><dd>{l.valor}</dd></div>)}</dl>
          {o.avisos.map((a) => <p key={a} className="pequeno suave">{a}</p>)}
          <div className="chv-fala-botoes"><button type="button" className="secundario" onClick={() => abrirOs(o.blingId)} data-teste="chavinha-fala-abrir-os">Abrir a OS {o.numero}</button></div>
        </div>
      ))}
      {f.lista && (
        <div className="chv-lista-os" data-teste="chavinha-lista-cliente">
          {(todas ? f.lista : f.lista.slice(0, OS_NA_LISTA)).map((o) => (
            <button key={o.blingId} type="button" onClick={() => abrirOs(o.blingId)} data-teste="chavinha-lista-os">
              <span><strong className="link-os">OS {o.numero}</strong> {o.maquina}</span>
              <small>{[`${o.situacao}${o.tempo.startsWith("há") ? ` ${o.tempo}` : ""}`, o.tempo.startsWith("há") ? "" : o.tempo, o.falta].filter(Boolean).join(" · ")}</small>
            </button>
          ))}
          {!todas && f.lista.length > OS_NA_LISTA && (
            <div className="chv-fala-botoes"><button type="button" className="secundario" onClick={() => setTodas(true)} data-teste="chavinha-lista-mais">Mostrar mais {f.lista.length - OS_NA_LISTA}</button></div>
          )}
        </div>
      )}
      {f.escolher && (
        <div className="chv-lista-os" data-teste="chavinha-escolher-cliente">
          {f.escolher.clientes.map((c) => (
            <button key={c.chave} type="button" disabled={pensando} onClick={() => escolherCliente(f.escolher!.nome, c)}>
              <strong>{c.nome}</strong>
              <small>{c.quantas === 1 ? "OS" : `${c.quantas} OS:`} {c.numeros.join(", ")}{c.quantas > c.numeros.length ? "…" : ""}</small>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** Mensagem do PCP: aprovar a compra aqui mesmo, com todos os dados, ou abrir a tela do assunto. */
function AcaoDoPcp({ c }: { c: Conversa }) {
  if (!c.para_mim || !c.tela?.startsWith("/pcp")) return null;
  const lote = c.tela.match(/^\/pcp\/compra\?lote=(\d+)&aprovar/);
  if (lote) return <AprovarCompra lote={Number(lote[1])} />;
  return c.resolvido_em ? null : <Link href={c.tela} data-teste="chavinha-abrir-pcp">Abrir no PCP</Link>;
}

function FalaDaEquipe({ f, responder, abrirOs, supabase }: {
  f: FalaEquipe; responder: (c: Conversa) => void; abrirOs: (blingId: number) => void; supabase: ReturnType<typeof clienteNavegador>;
}) {
  const c = f.conversa;
  return (
    <div className={`chv-fala ${f.minha ? "minha" : "equipe"}`} data-teste={f.minha ? "chavinha-fala-minha" : "chavinha-fala-equipe"}>
      {f.minha ? <small>Para {apelido(f.para)}</small> : null}
      {f.sobre && <small className="chv-sobre">Sobre: {f.sobre}</small>}
      <p className="chv-txt">{!f.minha && <strong>{apelido(f.autor)}{f.sobre ? " respondeu" : ""}: </strong>}{f.texto}</p>
      <Imagens caminhos={f.anexos} supabase={supabase} />
      {!f.minha && f.ultima && <AcaoDoPcp c={c} />}
      {!f.minha && f.ultima && (
        <div className="chv-fala-botoes">
          {c.resolvido_em ? <small>Resolvido</small> : <button type="button" className="secundario" onClick={() => responder(c)}>Responder</button>}
          {c.os_numero && c.os_bling_id && <button type="button" className="secundario" onClick={() => abrirOs(c.os_bling_id!)}>Abrir a OS {c.os_numero}</button>}
        </div>
      )}
    </div>
  );
}

// ---------- escrever: o único campo da Chavinha ----------
function Escrever({ eu, contatos, osContexto, atendimentoId, caminho, perguntar, pensando, respondendo, pararResposta, responder, aoEnviar, setErro, supabase }: {
  eu: { id: string; nome: string };
  contatos: Contatos | null;
  osContexto: string | null;
  atendimentoId: string | null;
  caminho: string;
  perguntar: (texto: string) => Promise<void>;
  pensando: boolean;
  respondendo: Respondendo | null;
  pararResposta: () => void;
  responder: (id: string, texto: string, anexos?: string[]) => Promise<boolean>;
  aoEnviar: () => Promise<void>;
  setErro: (e: string | null) => void;
  supabase: ReturnType<typeof clienteNavegador>;
}) {
  const [para, setPara] = useState<string | null>(null); // null = Chavinha
  const [paraAuto, setParaAuto] = useState(false);
  const [nivel, setNivel] = useState<Nivel>("normal");
  const [texto, setTexto] = useState("");
  const [osTirada, setOsTirada] = useState(false);
  const [ligarAtd, setLigarAtd] = useState(true);
  const [enviando, setEnviando] = useState(false);
  const imgs = useAnexos(supabase, eu.id, setErro);
  const campo = useRef<HTMLTextAreaElement | null>(null);

  const osSugerida = osTirada ? null : osNoTexto(texto) ?? osContexto;
  const pessoas = (contatos?.pessoas ?? []).filter((p) => !ehRobo(p));
  const paraPessoa = !respondendo && para !== null;
  const temImagem = imgs.caminhos.length > 0;

  useEffect(() => { if (respondendo) campo.current?.focus(); }, [respondendo]);

  const mudarTexto = (t: string) => {
    setTexto(t);
    setErro(null);
    // "Neto, ..." escolhe a pessoa sozinho (se ninguém foi escolhido à mão).
    if (respondendo || (para && !paraAuto)) return;
    const p = pessoaNoComeco(t, pessoas);
    if (p) { setPara(p.id); setParaAuto(true); }
    else if (paraAuto) { setPara(null); setParaAuto(false); }
  };
  const escolher = (id: string | null) => { pararResposta(); setPara(id); setParaAuto(false); setErro(null); if (!id) setNivel("normal"); campo.current?.focus(); };
  const limpar = () => { imgs.limpar(); setTexto(""); setNivel("normal"); setOsTirada(false); setPara(null); setParaAuto(false); };

  const enviar = async () => {
    if (enviando) return;
    if (imgs.enviando) { setErro("Espere a imagem terminar de subir."); return; }
    if (!texto.trim() && !temImagem) { setErro("Escreva a mensagem primeiro."); return; }
    setErro(null);
    if (respondendo) {
      setEnviando(true);
      const foi = await responder(respondendo.id, texto, imgs.caminhos);
      setEnviando(false);
      if (foi) { limpar(); pararResposta(); }
      return;
    }
    if (!para) {
      if (temImagem) { setErro("Imagem vai para uma pessoa: toque no nome de quem vai receber."); return; }
      if (nivel === "critico") { setErro("Crítico vai para uma pessoa: toque no nome de quem vai receber."); return; }
      if (pensando) return;
      const t = texto.trim();
      limpar();
      await perguntar(t);
      return;
    }
    setEnviando(true);
    const { error } = await supabase.rpc("chavinha_enviar", {
      p: {
        para_setor: null, para_usuario: para,
        // Termina com "?": vira pergunta (respostas de um toque Sim/Não na trava do crítico).
        nivel, pergunta: /\?\s*$/.test(texto), texto: texto.trim(), opcoes: [],
        anexos: imgs.caminhos,
        os_numero: osSugerida, atendimento_id: ligarAtd ? atendimentoId : null, tela: caminho,
      },
    });
    setEnviando(false);
    if (error) { setErro(error.message); return; }
    limpar();
    await aoEnviar();
  };

  const nomeEscolhido = apelido(pessoas.find((p) => p.id === para)?.nome);
  return (
    <div className="chv-escrever" data-teste="chavinha-escrever">
      {respondendo && (
        <div className="chv-respondendo" data-teste="chavinha-respondendo">
          <span>Respondendo a <strong>{respondendo.nome}</strong>: {respondendo.texto}</span>
          <button type="button" onClick={pararResposta} aria-label="Parar de responder">✕</button>
        </div>
      )}
      <div className="chv-linha chv-campo">
        <textarea ref={campo} rows={2} value={texto} maxLength={1000} onChange={(e) => mudarTexto(e.target.value)} data-teste="chavinha-texto"
          onPaste={imgs.aoColar} aria-label="Escrever mensagem"
          placeholder={respondendo ? "Escreva a resposta" : para ? `Mensagem para ${nomeEscolhido}` : "Fale com a Chavinha. Ex.: como está a 95078"}
          onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void enviar(); } }} />
        <button type="button" onClick={() => void enviar()} disabled={enviando || (pensando && !respondendo && !para)} data-teste="chavinha-enviar">{enviando ? "Enviando…" : "Enviar"}</button>
      </div>
      <div className="chv-chips">
        {!respondendo && (
          <>
            <span className="chv-rot">Para</span>
            <button type="button" className={para === null ? "ativo" : ""} aria-pressed={para === null} onClick={() => escolher(null)} data-teste="chavinha-para-ela">Chavinha</button>
            {pessoas.map((p) => (
              <button key={p.id} type="button" className={`pessoa${para === p.id ? " ativo" : ""}`} aria-pressed={para === p.id} onClick={() => escolher(p.id)} title={p.nome}>{apelido(p.nome)}</button>
            ))}
            {!contatos && <span className="suave pequeno">carregando…</span>}
          </>
        )}
        {!respondendo && (
          <button type="button" className={`nivel n-critico${nivel === "critico" ? " ativo" : ""}`} data-teste="chavinha-critico" aria-pressed={nivel === "critico"}
            onClick={() => setNivel(nivel === "critico" ? "normal" : "critico")} title="Trava a tela de quem recebe até responder. Sem marcar, vai normal.">
            {nivel === "critico" ? "🔴 Crítico (trava a tela)" : "Crítico"}
          </button>
        )}
        {(paraPessoa || respondendo || temImagem || imgs.enviando > 0) && <BarraAnexos a={imgs} />}
        {paraPessoa && osSugerida && (
          <span className="chv-ctx" data-teste="chavinha-os">OS {osSugerida}
            <button type="button" onClick={() => setOsTirada(true)} aria-label="Tirar a OS">✕</button>
          </span>
        )}
        {paraPessoa && osTirada && <button type="button" className="secundario" onClick={() => setOsTirada(false)}>+ OS</button>}
        {paraPessoa && atendimentoId && (
          <span className={`chv-ctx${ligarAtd ? "" : " off"}`}>Atendimento aberto
            <button type="button" onClick={() => setLigarAtd(!ligarAtd)} aria-label={ligarAtd ? "Não ligar ao atendimento" : "Ligar ao atendimento"}>{ligarAtd ? "✕" : "+"}</button>
          </span>
        )}
      </div>
    </div>
  );
}

// ---------- um assunto (Em aberto e Histórico): sem campo de digitar ----------
function Cartao({ c, eu, gestor, respondendo, responder, resolver, reabrir, abrirOs, supabase }: {
  c: Conversa;
  eu: { id: string; nome: string };
  gestor: boolean;
  respondendo: boolean;
  responder: (c: Conversa) => void;
  resolver: (id: string) => Promise<void>;
  reabrir: (id: string) => Promise<void>;
  abrirOs: (blingId: number) => void;
  supabase: ReturnType<typeof clienteNavegador>;
}) {
  const meu = c.autor_id === eu.id;
  const podeResponder = c.para_mim || meu || gestor;
  const pendente = !c.recebido_em && !c.resolvido_em;
  const naoLida = !c.lida || c.respostas.some((r) => !r.lida);
  return (
    <article className={`chv-cartao n-${c.nivel}${naoLida ? " nao-lida" : ""}${c.resolvido_em ? " resolvida" : ""}${respondendo ? " respondendo" : ""}`} data-teste="chavinha-cartao">
      <div className="chv-cab">
        {c.resolvido_em ? <span className="chv-selo ok">Resolvido por {apelido(c.resolvido_por)}, {quando(c.resolvido_em)}</span>
          : pendente ? <span className={`chv-selo ${c.nivel === "critico" ? "critico" : "espera"}`}>{c.nivel === "critico" ? "Crítico, sem" : "Sem"} resposta há {haQuanto(c.criado_em)}</span>
          : <span className="chv-selo ok">Respondida por {apelido(c.recebido_por)}</span>}
        <span className="chv-hora" title={new Date(c.criado_em).toLocaleString("pt-BR", { timeZone: "America/Manaus" })}>{quando(c.criado_em)}</span>
      </div>
      <span className="suave pequeno" title={`De ${c.autor}`}>{meu ? "Você" : apelido(c.autor)} para {c.para_usuario_id === eu.id ? "você" : c.para_usuario ? apelido(c.para_usuario) : destino(c)}</span>
      <p className="chv-txt"><strong>{c.texto}</strong></p>
      <Imagens caminhos={c.anexos} supabase={supabase} />
      <AcaoDoPcp c={c} />
      {c.respostas.map((r) => (
        <div key={r.id} className={`chv-resp${r.lida ? "" : " nao-lida"}`}>
          <strong>{r.autor_id === eu.id ? "Você" : apelido(r.autor)}:</strong> {r.texto} <span className="chv-hora">{quando(r.criado_em)}</span>
          <Imagens caminhos={r.anexos} supabase={supabase} />
        </div>
      ))}
      <div className="chv-links">
        {podeResponder && !c.resolvido_em && (
          <>
            <button type="button" className={respondendo ? "" : "secundario"} onClick={() => responder(c)} data-teste="chavinha-responder">Responder</button>
            <button type="button" className="resolver" onClick={() => void resolver(c.id)} title="Encerra o assunto: vai para o Histórico" data-teste="chavinha-resolvido">Resolvido</button>
          </>
        )}
        {podeResponder && c.resolvido_em && (
          <button type="button" className="secundario" onClick={() => void reabrir(c.id)} title="Não resolveu de verdade: volta para Em aberto" data-teste="chavinha-reabrir">Reabrir</button>
        )}
        {c.os_numero && (c.os_bling_id
          ? <button type="button" className="link-os" onClick={() => abrirOs(c.os_bling_id!)} data-teste="chavinha-abrir-os">OS {c.os_numero}</button>
          : <span className="suave pequeno">OS {c.os_numero}</span>)}
        {c.atendimento_id && <Link href={`/atendimentos/${c.atendimento_id}`}>Atendimento {c.atendimento_codigo ?? ""}</Link>}
      </div>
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
