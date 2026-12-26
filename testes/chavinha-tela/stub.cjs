/* eslint-disable @typescript-eslint/no-require-imports */
// Banco FALSO da Chavinha, no navegador (localStorage), só para o teste de tela.
// Imita as funções chavinha_* do banco (regras principais) sem Supabase.
const React = require("react");
const eu = () => new URLSearchParams(location.search).get("eu") || "G";
const USU = { G: "Marcus Teste", N: "Neto Teste", P: "Patricia Teste", J: "Janderson Teste", R: "robo-revisao-ia" };
const SET = [{ id: 1, nome: "Gestor", m: ["G"] }, { id: 2, nome: "Vendas", m: ["N", "P"] }, { id: 3, nome: "Oficina", m: ["J"] }, { id: 4, nome: "Peças", m: [] }, { id: 5, nome: "Entrega", m: [] }];
const ler = () => JSON.parse(localStorage.getItem("chv_falso") || '{"msgs":[],"lidas":[],"par":{"critico_minutos":5,"lembrete_minutos":10,"pendente_gestor_minutos":60}}');
const gravar = (s) => localStorage.setItem("chv_falso", JSON.stringify(s));
let seq = 0;
const ouvintes = [];
const avisar = () => ouvintes.forEach((f) => setTimeout(f, 10));
window.addEventListener("storage", avisar);
const meusSetores = (u) => SET.filter((s) => s.m.includes(u)).map((s) => s.id);
const paraMim = (r, u) => r.para_usuario_id === u || meusSetores(u).includes(r.para_setor_id);
const prazo = (s, r) => (r.nivel === "critico" ? s.par.critico_minutos : s.par.pendente_gestor_minutos) * 60000;
const escalado = (s, r) => !r.recebido_em && !r.resolvido_em && Date.now() - new Date(r.criado_em).getTime() > prazo(s, r);
const lida = (s, m, u) => m.autor_id === u || s.lidas.includes(m.id + "|" + u);
const rpc = async (nome, a = {}) => {
  const s = ler(); const u = eu(); const g = u === "G";
  const raiz = (id) => { const m = s.msgs.find((x) => x.id === id); return m && (m.fio_id ? s.msgs.find((x) => x.id === m.fio_id) : m); };
  const vejo = (r) => g || r.autor_id === u || paraMim(r, u);
  if (nome === "chavinha_contatos") return { data: { setores: SET.map((x) => ({ id: x.id, nome: x.nome, ativo: true, pessoas: x.m.length, meu: x.m.includes(u) })), pessoas: Object.keys(USU).filter((k) => k !== u).map((k) => ({ id: k, nome: USU[k], setores: meusSetores(k) })) }, error: null };
  if (nome === "chavinha_enviar") {
    const p = a.p; const id = "m" + Date.now() + "-" + (seq++);
    if (!String(p.texto || "").trim() && !(p.anexos || []).length) return { data: null, error: { message: "Escreva a mensagem." } };
    if (p.fio_id) {
      const r = raiz(p.fio_id);
      s.msgs.push({ id, fio_id: r.id, autor_id: u, anexos: p.anexos || [], texto: p.texto || "📷 Imagem", nivel: "normal", criado_em: new Date().toISOString() });
      if (r.autor_id !== u && !r.recebido_em) { r.recebido_em = new Date().toISOString(); r.recebido_por = u; }
      r.resolvido_em = null;
    } else {
      if (!p.para_usuario && !p.para_setor) return { data: null, error: { message: "Escolha para quem vai: uma pessoa ou um setor." } };
      s.msgs.push({ id, fio_id: null, autor_id: u, para_usuario_id: p.para_usuario || null, para_setor_id: p.para_setor || null, nivel: p.nivel, pergunta: !!p.pergunta,
        opcoes: p.opcoes && p.opcoes.length ? p.opcoes : null, anexos: p.anexos || [], texto: String(p.texto || "").trim() || "📷 Imagem", os_numero: p.os_numero || null, criado_em: new Date().toISOString(), recebido_em: null, resolvido_em: null });
    }
    s.lidas.push(id + "|" + u); gravar(s); avisar(); return { data: id, error: null };
  }
  if (nome === "chavinha_marcar_lidas") { for (const id of a.p_ids || []) if (!s.lidas.includes(id + "|" + u)) s.lidas.push(id + "|" + u); gravar(s); return { data: 1, error: null }; }
  if (nome === "chavinha_resolvido") { const r = raiz(a.p_id); r.resolvido_em = new Date().toISOString(); r.resolvido_por = u; r.recebido_em ||= r.resolvido_em; r.recebido_por ||= u; gravar(s); avisar(); return { data: null, error: null }; }
  if (nome === "chavinha_reabrir") { const r = raiz(a.p_id); const id = "m" + Date.now() + "-" + (seq++); s.msgs.push({ id, fio_id: r.id, autor_id: u, texto: "↩ Reabriu o assunto. Tinha sido resolvido por " + USU[r.resolvido_por] + ".", nivel: "normal", anexos: [], criado_em: new Date().toISOString() }); r.resolvido_em = null; r.resolvido_por = null; gravar(s); avisar(); return { data: null, error: null }; }
  if (nome === "chavinha_caixa") {
    const nomeDe = (k) => USU[k] || null; const setor = (id) => (SET.find((x) => x.id === id) || {}).nome || null;
    const roots = s.msgs.filter((m) => !m.fio_id && vejo(m)).map((r) => {
      const resp = s.msgs.filter((f) => f.fio_id === r.id);
      return { ...r, autor: nomeDe(r.autor_id), para_usuario: nomeDe(r.para_usuario_id), para_setor: setor(r.para_setor_id), os_bling_id: r.os_numero ? 1 : null,
        recebido_por: nomeDe(r.recebido_por), resolvido_por: nomeDe(r.resolvido_por), para_mim: paraMim(r, u), escalado: escalado(s, r), lida: lida(s, r, u),
        atividade: [r, ...resp].map((x) => x.criado_em).sort().pop(),
        respostas: resp.map((f) => ({ ...f, autor: nomeDe(f.autor_id), lida: lida(s, f, u) })) };
    }).filter((x) => {
      const f = a.p_filtro || "para_mim";
      const participo = x.para_mim || x.autor_id === u || x.respostas.some((r) => r.autor_id === u);
      if (f === "abertas") return !x.resolvido_em && (participo || (g && x.escalado));
      if (f === "historico") return !!x.resolvido_em && participo;
      if (f === "todas") return true;
      throw new Error("filtro desconhecido: " + f);
    }).filter((x) => !a.p_pessoa || x.autor_id === a.p_pessoa || x.para_usuario_id === a.p_pessoa || x.respostas.some((r) => r.autor_id === a.p_pessoa)).filter((x) => !a.p_busca || JSON.stringify(x).toLowerCase().includes(String(a.p_busca).toLowerCase()))
      .sort((p, q) => q.atividade.localeCompare(p.atividade)).slice(0, a.p_limite || 60);
    const totalAbertas = s.msgs.filter((m) => !m.fio_id && !m.resolvido_em && (m.autor_id === u || paraMim(m, u) || s.msgs.some((f) => f.fio_id === m.id && f.autor_id === u) || (g && escalado(s, m)))).length;
    const pendentes = s.msgs.filter((r) => !r.fio_id && !r.recebido_em && !r.resolvido_em && r.autor_id !== u && (paraMim(r, u) || (g && escalado(s, r))))
      .map((r) => ({ ...r, autor: nomeDe(r.autor_id), para_usuario: nomeDe(r.para_usuario_id), para_setor: setor(r.para_setor_id), para_mim: paraMim(r, u), escalado: escalado(s, r) }))
      .sort((p, q) => (q.nivel === "critico") - (p.nivel === "critico"));
    const naoLidas = s.msgs.filter((m) => { const r = raiz(m.id); return m.autor_id !== u && (r.autor_id === u || paraMim(r, u)) && !lida(s, m, u); }).length;
    return { data: { conversas: roots, parametros: s.par, gestor: g, total_abertas: totalAbertas, nao_lidas: naoLidas, pendentes }, error: null };
  }
  return { data: null, error: null };
};
const canal = { on(_a, _b, f) { ouvintes.push(f); return canal; }, subscribe() { return canal; } };
// Armazenamento falso: guarda a imagem como data URL no localStorage.
const storage = { from: () => ({
  upload: async (caminho, blob) => {
    const url = await new Promise((ok) => { const r = new FileReader(); r.onload = () => ok(r.result); r.readAsDataURL(blob); });
    localStorage.setItem("chv_img_" + caminho, url); return { data: { path: caminho }, error: null };
  },
  createSignedUrls: async (caminhos) => ({ data: caminhos.map((c) => ({ path: c, signedUrl: localStorage.getItem("chv_img_" + c) })), error: null }),
}) };
const supabase = { rpc, channel: () => canal, removeChannel: async () => {}, storage };
function Link(p) { const { href, children, ...r } = p; return React.createElement("a", { href: String(href), ...r }, children); }
function JanelaResumo(p) { return React.createElement("div", { "data-teste": "resumo-falso", style: { position: "fixed", inset: "20% 30%", background: "#fff", border: "2px solid #000", zIndex: 3000 } }, "Resumo da OS (falso) ", p.voltar || "", React.createElement("button", { onClick: p.onFechar }, "Fechar")); }
// OS falsas: só a 95078 existe.
const consultarOs = async (numeros) => {
  await new Promise((ok) => setTimeout(ok, 250));
  const tem = numeros.filter((n) => n === "95078");
  return { naoAchei: numeros.filter((n) => n !== "95078"), falhou: [], os: tem.map((numero) => ({ numero, blingId: 7, frase: `A ${numero} está em Aguardando componentes há 2 dias.`, avisos: [],
    linhas: [{ rotulo: "Máquina", valor: "GA7020 220V MAKITA" }, { rotulo: "Cliente", valor: "Cliente Exemplo" }, { rotulo: "Técnico", valor: "Induzido queimado e rolamento com folga" }, { rotulo: "Peças", valor: "Rotor, 2 Rolamento, Escova de carvão" }, { rotulo: "Falta receber", valor: "R$ 412,00" }] })) };
};
const consultarCliente = async (nome, chave) => {
  if (nome === "jonatham" && !chave) return { tipo: "escolher", parecido: true, total: 1, clientes: [{ chave: "a", nome: "Jonathan Teste Souza", quantas: 2, numeros: ["95079", "95078"] }] };
  await new Promise((ok) => setTimeout(ok, 250));
  const n = nome.toLowerCase();
  const os = (q) => Array.from({ length: q }, (_, i) => ({ numero: String(95078 + i), blingId: 7 + i, maquina: i ? "FURADEIRA GSB 13 RE 220V BOSCH" : "GA7020 220V MAKITA", situacao: "Aguardando aprovação", tempo: i ? "entrou em 02/12/2026" : "há 3 dias", falta: "Falta receber R$ 412,00" }));
  if (n === "bertolini") return { tipo: "lista", cliente: "Bertolini Teste LTDA", os: os(13) };
  if (n !== "jonathan") return { tipo: "nada" };
  if (chave) return { tipo: "lista", cliente: chave === "a" ? "Jonathan Teste Souza" : "Jhonatan Teste Lima", os: os(chave === "a" ? 2 : 1) };
  return { tipo: "escolher", total: 2, clientes: [{ chave: "b", nome: "Jhonatan Teste Lima", quantas: 1, numeros: ["95078"] }, { chave: "a", nome: "Jonathan Teste Souza", quantas: 2, numeros: ["95079", "95078"] }] };
};
const linha = (i, x) => ({ numero: String(95078 + i), blingId: 7 + i, maquina: "GA7020 220V MAKITA", situacao: "Aprovada", tempo: "há 3 dias úteis", falta: null, cliente: "Cliente Exemplo", saida: "sai amanhã", ...x });
const consultarLista = async (c) => {
  window.ultimaConsulta = c; await new Promise((ok) => setTimeout(ok, 150));
  if (c.quem && c.quem.nome === "Gabriel" && !c.quem.papel) return { tipo: "escolher", texto: "Gabriel da oficina ou um cliente com esse nome?", opcoes: [{ texto: "Gabriel, da oficina", consulta: { ...c, quem: { nome: "Gabriel", papel: "oficina" } } }] };
  if (c.quem && c.quem.papel !== "oficina") return { tipo: "sem_nome", texto: `Não reconheci "${c.quem.nome}".`, opcoes: [] };
  if (c.situacoes.includes("impedidas")) return { tipo: "lista", texto: "Nenhuma OS em Impedida agora.", os: [] };
  return { tipo: "lista", texto: "São 12 OS em Aprovada:", os: Array.from({ length: 12 }, (_, i) => linha(i)) };
};
// IA falsa: ligada com window.iaFalsa = resposta; sem ela, faz de conta que está fora do ar.
// Só o gestor (G) e a Patricia (P), como o servidor faz.
const consultarFinanceiro = async (c) => {
  window.finChamadas = [...(window.finChamadas || []), c];
  if (!["G", "P"].includes(eu())) return { ok: false, texto: "Informação de financeiro só aparece para o gestor e para quem ele liberou." };
  return { ok: true, resumo: "Mostrei contas a pagar em aberto.", texto: "Contas a pagar em aberto, com vencimento de 21/12/2026 a 27/12/2026: 2 contas atrasadas, R$ 1.234,56; 10 contas ainda no prazo, R$ 5.000,00. Total de R$ 6.234,56.",
    linhas: Array.from({ length: 12 }, (_, i) => ({ titulo: "FORNECEDOR EXEMPLO " + (i + 1), detalhe: "Peças · vence " + (21 + (i % 7)) + "/12/2026", valor: "R$ " + (i + 1) + "00,00", atrasada: i < 2 })) };
};
const interpretar = async (t, h) => { window.iaChamadas = [...(window.iaChamadas || []), { t, h }]; return window.iaFalsa || null; };
const perguntarSobreOs = async (t, n) => ({ ...(await consultarOs(n)), frase: window.iaFalsa ? "Ainda está esperando o rotor." : null });
module.exports = {
  consultarLista, consultarFinanceiro, consultarEstoque: async () => ({ texto: "", pecas: [] }), lerReservas: async () => ({}), lerEntradas: async () => ({ ve: null, itens: [] }), marcarEntrada: async () => ({}), interpretar, perguntarSobreOs,
  __esModule: true, AprovarCompra: () => null, consultarOs, consultarCliente, default: Link, clienteNavegador: () => supabase, JanelaResumo,
  useRouter: () => ({ push() {}, replace() {}, refresh() {} }), usePathname: () => "/painel", useSearchParams: () => new URLSearchParams(),
};
