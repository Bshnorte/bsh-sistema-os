"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { COTA_KOMMO, type Mensagem } from "@/lib/conversa-kommo";
import { AumentarConversa } from "./Arranjo";
import { mudarEnvioAClientes } from "./conversa-acoes";
import { imagemParaMandar } from "./imagem";
import type { ConversaAberta, Destino, RespostaEnvio } from "@/lib/conversa-kommo-servidor";

type Anexo = { foto: Blob; oque: string } | { exemplo: number } | { pdf: true } | { /** O valor que o vendedor viu. */ pix: number };
/** O que foi escrito ou colado fica guardado por conversa: trocar de cliente ou mudar as colunas não apaga. Some ao fechar a aba. */
type Rascunho = { texto: string; colada: { arquivo: File; url: string; oque: string } | null };
const VAZIO: Rascunho = { texto: "", colada: null }, rascunhos = new Map<string, Rascunho>(), avisar = new Set<() => void>();
const ouvir = (f: () => void) => { avisar.add(f); return () => { avisar.delete(f); }; };
function rascunhar(chave: string, p: Partial<Rascunho>) {
  const antes = rascunhos.get(chave) ?? VAZIO, novo = { ...antes, ...p };
  if (antes.colada && antes.colada !== novo.colada) URL.revokeObjectURL(antes.colada.url);
  if (novo.texto || novo.colada) rascunhos.set(chave, novo); else rascunhos.delete(chave);
  avisar.forEach((f) => f());
}
/** Conversas com mensagem saindo. Vale mesmo se a pessoa trocar de cliente e voltar no meio do envio. */
const saindo = new Set<string>();

type Contexto = { chave: string; conversa: ConversaAberta | null; pode: boolean; mandar: (texto: string, anexo?: Anexo) => Promise<string | null>; ler: () => Promise<void> };
const Ctx = createContext<Contexto>({ chave: "", conversa: null, pode: false, mandar: async () => "Abra a OS de novo.", ler: async () => {} });
const DE_NOVO_MS = 30_000, ROTA = "/fechamento/conversa";
/** Por rota, e não por ação de tela: o Next faz as ações uma de cada vez, e o Kommo demorado travaria os botões. */
async function pedir<T>(url: string, init: RequestInit, limite: number): Promise<T> {
  const r = await fetch(url, { ...init, signal: AbortSignal.timeout(limite) });
  if (!r.ok || r.redirected) throw new Error("sem resposta");
  return r.json();
}

/** Uma conversa por OS, venda ou cliente. O painel mostra; as fotos, os exemplos e o desenho mandam por aqui com um clique. */
export function ComConversa({ destino, ligada = true, children }: { destino: Destino; ligada?: boolean; children: React.ReactNode }) {
  const [conversa, setConversa] = useState<ConversaAberta | null>(null), vale = useRef(true), lendo = useRef(false);
  const [tipo, id] = Object.entries(destino)[0] as [string, string | number];
  const ler = useCallback(async () => {
    if (lendo.current) return;
    lendo.current = true;
    const r = await pedir<ConversaAberta>(`${ROTA}?${tipo}=${id}`, {}, 40_000).catch((): ConversaAberta => ({ ok: false, erro: "Sem conexão. Vou tentar de novo.", link: null }));
    lendo.current = false;
    // Uma falha passageira não apaga a conversa que já está na tela.
    if (vale.current) setConversa((c) => (!r.ok && c?.ok ? c : r));
  }, [tipo, id]);
  useEffect(() => {
    if (!ligada) return;
    vale.current = true;
    const agora = setTimeout(() => void ler(), 0), t = setInterval(() => { if (!document.hidden) void ler(); }, DE_NOVO_MS);
    return () => { vale.current = false; clearTimeout(agora); clearInterval(t); };
  }, [ler, ligada]);
  const mandar = useCallback(async (texto: string, anexo?: Anexo) => {
    const chave = `${tipo}:${id}`;
    if (saindo.has(chave)) return "Espere a mensagem anterior sair.";
    saindo.add(chave);
    const f = new FormData();
    f.set(tipo, String(id)); f.set("chave", crypto.randomUUID()); f.set("texto", texto);
    if (anexo && "foto" in anexo) { f.set("foto", new File([anexo.foto], "foto.jpg", { type: anexo.foto.type })); f.set("oque", anexo.oque); }
    if (anexo && "exemplo" in anexo) f.set("exemplo", String(anexo.exemplo));
    if (anexo && "pdf" in anexo) f.set("pdf", "1");
    if (anexo && "pix" in anexo) f.set("pix", String(anexo.pix));
    const r = await pedir<RespostaEnvio>(ROTA, { method: "POST", body: f }, 120_000).catch(() => ({ ok: false as const, erro: "Sem conexão: não sei se saiu. Olhe a conversa antes de mandar de novo." }));
    saindo.delete(chave);
    void ler(); setTimeout(() => void ler(), 3000);
    return r.ok ? null : r.erro;
  }, [tipo, id, ler]);
  const valor = useMemo(() => ({ chave: `${tipo}:${id}`, conversa, pode: Boolean(conversa?.ok && !conversa.impede), mandar, ler }), [tipo, id, conversa, mandar, ler]);
  return <Ctx.Provider value={valor}>{children}</Ctx.Provider>;
}

const aVista = (e: HTMLDivElement | null) => e?.scrollIntoView({ block: "nearest" });
/**
 * "Mandar ao cliente". Só aparece quando dá para mandar por aqui. A foto que está na tela sai com um clique (gestor,
 * 27/12). O que leva texto ou arquivo que a pessoa ainda não viu inteiro passa `previa`: mostra tudo antes e pede confirmar.
 */
export function Mandar({ rotulo = "Mandar ao cliente", previa, preparar }: { rotulo?: string; previa?: { arquivo?: string; ver?: string; textos?: string[] }; preparar: () => Promise<{ texto?: string; anexo?: Anexo }> }) {
  const { pode, mandar, conversa } = useContext(Ctx), [estado, setEstado] = useState(""), [vendo, setVendo] = useState(false), ocupado = useRef(false);
  if (!pode) return null;
  const enviando = estado === "Mandando…", para = conversa?.ok ? conversa.para : "";
  const clicar = async () => {
    if (ocupado.current) return;
    ocupado.current = true;
    setEstado("Mandando…");
    const p = await preparar().catch(() => null);
    setEstado(p ? (await mandar(p.texto ?? "", p.anexo)) ?? "Mandado." : "Não consegui preparar o envio.");
    ocupado.current = false;
    setVendo(false);
  };
  if (vendo && previa) return (
    <div className="fc-previa" ref={aVista} role="group" aria-label="Conferir antes de mandar" data-teste="previa">
      <p>Vai para <strong>{para}</strong></p>
      {previa.arquivo && <p>{previa.ver ? <a href={previa.ver} target="_blank" rel="noreferrer">{previa.arquivo}: abrir</a> : previa.arquivo}</p>}
      {previa.textos?.map((x, n) => <blockquote key={n}>{x}</blockquote>)}
      <div className="pn-l"><button type="button" className="fc-b" disabled={enviando} onClick={() => setVendo(false)}>Cancelar</button><button type="button" className="fc-b ok" disabled={enviando} onClick={clicar} data-teste="confirmar-envio">{enviando ? estado : "Confirmar e mandar"}</button></div>
    </div>
  );
  return <><button type="button" className="fc-b ok" disabled={enviando} onClick={previa ? () => { setEstado(""); setVendo(true); } : clicar} title={`Vai para ${para}`} data-teste="mandar">{enviando ? estado : rotulo}</button>{estado && !enviando && <small role="status" data-teste="mandou">{estado}</small>}</>;
}

const HORA = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Manaus", hour: "2-digit", minute: "2-digit" });
const DIA = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Manaus", weekday: "short", day: "2-digit", month: "2-digit" });
const MARCA = { enviada: "enviada", entregue: "entregue", lida: "lida", erro: "não chegou" };
const NOME_TIPO: Record<string, string> = { picture: "Foto", video: "Vídeo", voice: "Áudio", audio: "Áudio", file: "Arquivo", sticker: "Figurinha", location: "Localização", contact: "Contato" };

function Balao({ m }: { m: Mensagem }) {
  const [semFoto, setSemFoto] = useState(false), nome = m.anexo?.nome && m.tipo === "file" ? m.anexo.nome : NOME_TIPO[m.tipo] ?? "Arquivo";
  return (
    <li className={m.doCliente ? "dele" : "nossa"} data-teste="msg">
      {m.anexo ? m.tipo === "picture" && !semFoto
        // eslint-disable-next-line @next/next/no-img-element -- arquivo da conversa, guardado no Kommo
        ? <a href={m.anexo.link} target="_blank" rel="noreferrer"><img src={m.anexo.link} alt="Foto da conversa" loading="lazy" onError={() => setSemFoto(true)} /></a>
        : (m.tipo === "voice" || m.tipo === "audio") ? <audio src={m.anexo.link} controls preload="metadata" aria-label="Áudio da conversa" />
        : <a href={m.anexo.link} target="_blank" rel="noreferrer">{nome}: abrir</a>
        : m.tipo !== "text" && <em>{nome}</em>}
      {m.texto && <p>{m.texto}</p>}
      <small>{m.doCliente ? "" : `${m.quem} · `}{HORA.format(m.quando)}{m.doCliente ? "" : <span className={m.entrega === "erro" ? "pn-verm" : ""}> · {MARCA[m.entrega]}</span>}</small>
    </li>
  );
}

/** O alto da coluna da conversa: com quem é, o telefone e o botão de aumentar. */
export function CabConversa({ fone }: { fone?: string | null }) {
  return <header className="fc-cabc"><h2>Conversa</h2><span>{fone}</span><AumentarConversa /></header>;
}

/** A conversa do Kommo ao lado da negociação. */
export function PainelConversa() {
  const { chave, conversa: c, pode, mandar, ler } = useContext(Ctx), { texto, colada } = useSyncExternalStore(ouvir, () => rascunhos.get(chave) ?? VAZIO, () => VAZIO), [erro, setErro] = useState(""), [mandando, setMandando] = useState(false);
  const lista = useRef<HTMLOListElement>(null), ocupado = useRef(false), arquivo = useRef<HTMLInputElement>(null), ultima = c?.ok ? c.mensagens.at(-1)?.id : undefined;
  useEffect(() => { const l = lista.current; if (l) l.scrollTop = l.scrollHeight; }, [ultima]);
  if (!c) return <p role="status">Abrindo a conversa…</p>;
  // Ctrl+V: a imagem aparece antes de sair. Texto copiado do Excel ou do Word traz uma figura junto: aí vale o texto.
  const colar = (e: React.ClipboardEvent) => {
    const itens = [...e.clipboardData.files];
    if (!itens.length || e.clipboardData.getData("text/plain").trim()) return;
    e.preventDefault();
    const a = itens.find((x) => x.type.startsWith("image/"));
    setErro(a ? "" : "Aqui só dá para colar imagem.");
    if (a) rascunhar(chave, { colada: { arquivo: a, url: URL.createObjectURL(a), oque: "Imagem colada" } });
  };
  const enviar = async () => {
    const arquivo = colada?.arquivo;
    if ((!texto.trim() && !arquivo) || ocupado.current) return;
    ocupado.current = true;
    setMandando(true); setErro("");
    const url = arquivo && URL.createObjectURL(arquivo), foto = url && await imagemParaMandar(url).catch(() => null);
    if (url) URL.revokeObjectURL(url);
    const e = arquivo && !foto ? "Não consegui abrir esta foto. Use JPG ou PNG." : await mandar(texto, foto ? { foto, oque: colada?.oque ?? "Foto" } : undefined);
    ocupado.current = false;
    setMandando(false);
    if (e) return setErro(e);
    // Só limpa o que saiu: o que foi escrito ou colado durante o envio fica.
    const agora = rascunhos.get(chave) ?? VAZIO;
    rascunhar(chave, { ...(agora.texto === texto ? { texto: "" } : {}), ...(agora.colada === colada ? { colada: null } : {}) });
  };
  const abrir = c.link && <a className="fc-link" href={c.link} target="_blank" rel="noreferrer" data-teste="kommo">Abrir no Kommo</a>;
  if (!c.ok) return <><p className="pn-verm" role="alert">{c.erro}</p>{abrir}</>;
  return (
    <div className="fc-conversa" data-teste="conversa">
      {c.contato && <p>Falando com {c.contato}</p>}
      {c.mensagens.length ? (
        <ol ref={lista} tabIndex={0} aria-label="Mensagens">
          {c.mensagens.map((m, n) => { const dia = DIA.format(m.quando); return [n === 0 || dia !== DIA.format(c.mensagens[n - 1].quando) ? <li key={`d${m.id}`} className="dia">{dia}</li> : null, <Balao key={m.id} m={m} />]; })}
        </ol>
      ) : <p>Nenhuma mensagem ainda.</p>}
      {pode ? (
        <>
          <p className="fc-para" data-teste="para">Vai para <strong>{c.para}</strong></p>
          <textarea rows={2} value={texto} maxLength={4000} onChange={(e) => rascunhar(chave, { texto: e.target.value })} onPaste={colar} placeholder="Escreva ou cole uma imagem" aria-label="Mensagem ao cliente" data-teste="escrever"
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void enviar(); } }} />
          {colada && <div className="fc-colada" data-teste="colada">
            {/* eslint-disable-next-line @next/next/no-img-element -- ainda só neste navegador */}
            <img src={colada.url} alt="Imagem ainda não mandada" /><button type="button" className="fc-b" disabled={mandando} onClick={() => rascunhar(chave, { colada: null })} data-teste="tirar-colada">Tirar</button></div>}
          <input ref={arquivo} type="file" accept="image/*" hidden onChange={(e) => { const a = e.target.files?.[0]; e.target.value = ""; if (a) rascunhar(chave, { colada: { arquivo: a, url: URL.createObjectURL(a), oque: "Foto anexada" } }); }} data-teste="arquivo-conversa" />
          <div className="pn-l">{abrir}<button type="button" className="fc-b pn-dir" disabled={mandando || Boolean(colada)} onClick={() => arquivo.current?.click()} title="Escolher uma foto. Ela aparece aqui antes de sair">Foto</button>
            <button type="button" className="fc-b ok" disabled={mandando || (!texto.trim() && !colada)} onClick={() => void enviar()} data-teste="enviar-texto">{mandando ? "Mandando…" : "Mandar"}</button></div>
        </>
      ) : <><p className="fc-nota" data-teste="impede">{c.impede}</p>{abrir}</>}
      {erro && <p className="pn-verm" role="alert">{erro}</p>}
      {c.gestor ? <ChaveDoEnvio ligado={c.ligado} noMes={c.noMes} mudou={ler} /> : c.noMes >= COTA_KOMMO * 0.9 && <p className="fc-nota" data-teste="cota">{c.noMes} de {COTA_KOMMO} envios do mês usados por esta tela. Avise o gestor.</p>}
    </div>
  );
}

/** O gestor liga e desliga o envio a clientes, para a loja toda. Ligar pede confirmação; desligar é na hora. */
function ChaveDoEnvio({ ligado, noMes, mudou }: { ligado: boolean; noMes: number; mudou: () => Promise<void> }) {
  const [confirmando, setConfirmando] = useState(false), [salvando, setSalvando] = useState(false), [erro, setErro] = useState("");
  const mudar = async (x: boolean) => {
    setSalvando(true); setErro("");
    const r = await mudarEnvioAClientes(x).catch(() => ({ ok: false as const, erro: "Sem conexão: não sei se mudou. Atualize a página." }));
    if (r.ok) { setConfirmando(false); await mudou(); } else setErro(r.erro);
    setSalvando(false);
  };
  return (
    <div className="fc-chave" data-teste="chave-envio" data-ligado={ligado}>
      {confirmando && !ligado ? (
        <><p>Todos os vendedores vão poder mandar mensagens a clientes reais por esta tela, pelo WhatsApp da loja. Você pode desligar aqui quando quiser.</p>
          <div className="pn-l"><button type="button" className="fc-b" disabled={salvando} onClick={() => setConfirmando(false)}>Cancelar</button><button type="button" className="fc-b ok" disabled={salvando} onClick={() => void mudar(true)} data-teste="confirmar-ligar">{salvando ? "Ligando…" : "Ligar para clientes"}</button></div></>
      ) : <p>Envio a clientes: <strong>{ligado ? "ligado" : "desligado"}</strong>. {noMes} de {COTA_KOMMO} no mês. <button type="button" className="fc-link" disabled={salvando} onClick={() => ligado ? void mudar(false) : setConfirmando(true)} data-teste="mudar-envio">{ligado ? salvando ? "Desligando…" : "Desligar" : "Ligar"}</button></p>}
      {erro && <p className="pn-verm" role="alert">{erro}</p>}
    </div>
  );
}
