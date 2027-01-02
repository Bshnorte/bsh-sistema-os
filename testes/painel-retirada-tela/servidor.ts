// As ações REAIS da retirada com o banco, o login e o Bling simulados. O índice de "uma ativa por OS" é o do SQL.
import { listaFicticia } from "./dados";
export const estado = { lista: listaFicticia(), blingFora: false, semChavinha: false, usuario: { id: "u1", nome: "Neto", perfil: "vendedor" }, relidas: [] as number[], tabelas: { retiradas: [] as Linha[], retirada_papeis: [] as Linha[], avisos: [] as Linha[], parametros_loja: [{ chave: "feriados", valor: ["2027-01-01"] }], usuarios: [{ id: "u1", perfil: "vendedor", ativo: true }, { id: "g1", perfil: "gestor", ativo: true }, { id: "p1", perfil: "pcp", ativo: true }, { id: "robo", email: "robo-bsh-flow@sistema-os.invalid", perfil: "vendedor", ativo: false }], os_bling: [{ bling_id: 1, servicos: [{ horas: 1, valorUnitario: 100, valorTotal: 100 }], pecas: [{ quantidade: 2, valorUnitario: 25 }] }] as Linha[] } as Record<string, Linha[]> };
type Linha = Record<string, unknown>;
let seq = 0;
class Consulta {
  private filtros: ((l: Linha) => boolean)[] = []; private novas?: Linha[]; private muda?: Linha; private uma = false;
  private tabela: string;
  constructor(tabela: string) { this.tabela = tabela; }
  select() { return this; } order() { return this; } limit() { return this; }
  not(c: string, _op: string, v: unknown) { this.filtros.push((l) => (l[c] ?? null) !== v); return this; }
  gte(c: string, v: string) { this.filtros.push((l) => String(l[c]) >= v); return this; }
  lte(c: string, v: string) { this.filtros.push((l) => String(l[c]) <= v); return this; }
  is(c: string, v: unknown) { this.filtros.push((l) => (l[c] ?? null) === v); return this; }
  eq(c: string, v: unknown) { this.filtros.push((l) => l[c] === v); return this; }
  in(c: string, v: unknown[]) { this.filtros.push((l) => v.includes(l[c])); return this; }
  insert(l: Linha[]) { this.novas = l; return this; } update(m: Linha) { this.muda = m; return this; }
  maybeSingle() { this.uma = true; return this; }
  private rodar() {
    const t = (estado.tabelas[this.tabela] ??= []);
    if (this.novas) {
      if (this.tabela === "retiradas" && this.novas.some((n) => t.some((l) => l.bling_id === n.bling_id && !l.cancelada_em))) return { data: null, error: { code: "23505", message: "duplicada" } };
      const agora = new Date().toISOString(), l = this.novas.map((n) => (this.tabela === "retiradas" ? { id: crypto.randomUUID(), pedida_em: agora, ...n } : { id: ++seq, estado: "enviando", detalhe: null, trabalho_id: null, pedido_em: agora, ...n }));
      t.push(...l);
      return { data: l.map((x) => this.completa(x)), error: null };
    }
    const l = t.filter((x) => this.filtros.every((f) => f(x)));
    if (this.muda) for (const x of l) Object.assign(x, this.muda);
    return { data: this.uma ? l[0] ?? null : l.map((x) => this.completa(x)), error: null };
  }
  private completa(l: Linha) { return this.tabela === "retiradas" ? { ...l, retirada_papeis: estado.tabelas.retirada_papeis.filter((p) => p.retirada_id === l.id).map((p) => ({ ...p })) } : { ...l }; }
  then(ok: (v: unknown) => unknown, erro?: (e: unknown) => unknown) { return new Promise((r) => setTimeout(r, 5)).then(() => this.rodar()).then(ok, erro); }
}
// As duas funções da Chavinha no banco: criar o aviso e encerrar o do próprio sistema.
const rpc = async (nome: string, p: Linha) => {
  if (estado.semChavinha) return { data: null, error: { message: "fora" } };
  if (nome === "chavinha_aviso_sistema") { const id = `m${++seq}`; estado.tabelas.avisos.push({ id, ...p, resolvido: false }); return { data: id, error: null }; }
  for (const a of estado.tabelas.avisos) if ((p.p_ids as string[]).includes(String(a.id))) a.resolvido = true;
  return { data: 1, error: null };
};
export const clienteAdmin = () => ({ from: (t: string) => new Consulta(t), rpc });
export const SITUACOES_FINAIS = [641];
export const after = (f: () => unknown) => void f();
export const exigirComercial = async () => { if (estado.usuario.perfil === "pcp") throw new Error("NEXT_REDIRECT"); return estado.usuario; };
export const relerSeAntiga = async (id: number) => { estado.relidas.push(id); return estado.blingFora ? { relida: false, erro: "O Bling não respondeu agora." } : { relida: true, erro: null }; };
export const carregarPainel = async () => ({ lista: estado.lista, estadia: { valor_dia: 2, a_partir_do_dia: 8 } });
export const lerRecusas = async () => new Map();
export const contasDasRecusadas = async () => ({ 3: { estadia: null } });
