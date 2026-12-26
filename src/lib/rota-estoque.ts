// Caminho do picking pelo estoque (gestor, 26/12/2026): um corredor, uma porta. Vai pela esquerda até o
// fundo, passa pela PRAT e volta pela direita. Em cada estante, da prateleira de baixo (1) para a de cima.
// A localização é a que está escrita no cadastro do Bling; aqui só se lê.

export type Lado = "esquerdo" | "fundo" | "direito";
export const ROTA: { id: string; nome: string; lado: Lado; prateleiras: number }[] = [
  { id: "G", nome: "Estante G", lado: "esquerdo", prateleiras: 7 }, { id: "H", nome: "Estante H", lado: "esquerdo", prateleiras: 7 },
  { id: "B", nome: "Estante B", lado: "esquerdo", prateleiras: 7 }, { id: "A", nome: "Estante A", lado: "esquerdo", prateleiras: 7 },
  { id: "PRAT", nome: "PRAT", lado: "fundo", prateleiras: 5 },
  { id: "C", nome: "Estante C", lado: "direito", prateleiras: 7 }, { id: "D", nome: "Estante D", lado: "direito", prateleiras: 7 },
  { id: "E", nome: "Estante E", lado: "direito", prateleiras: 7 }, { id: "LOC", nome: "Escaninhos", lado: "direito", prateleiras: 0 },
];
const ESCANINHOS = 65;

/** parada = posição na ROTA; dentro da prateleira: potes, depois caixas, depois peça solta. */
export type Lugar = { parada: number; prateleira: number; tipo: 0 | 1 | 2; numero: number; texto: string };

const limpo = (t: string) => t.toUpperCase().replace(/\*/g, " ").replace(/\s+/g, " ").trim();

/** Lê as escritas que existem no Bling. Null = vazia ou não dá para saber onde é. O "*" não muda o lugar. */
export function lerLocal(t: string): Lugar | null {
  const l = limpo(t).replace(/^(?:CAIXA|CX) (?=[A-H] ?\d)/, "");
  const lugar = (id: string, prateleira: number, tipo: Lugar["tipo"], numero: number, resto: string): Lugar | null => {
    const parada = ROTA.findIndex((r) => r.id === id);
    return prateleira >= 1 && prateleira <= ROTA[parada].prateleiras ? { parada, prateleira, tipo, numero, texto: `${id}${id === "PRAT" ? " " : ""}${prateleira}${resto}` } : null;
  };
  // GAV61 é o escaninho 61 (gestor, 26/12/2026).
  let m = l.match(/^(?:LOC|GAV) ?0*(\d+)$/);
  if (m) return +m[1] >= 1 && +m[1] <= ESCANINHOS ? { parada: ROTA.length - 1, prateleira: 1, tipo: 0, numero: +m[1], texto: `LOC ${+m[1]}` } : null;
  // H388 é H3 PT88 (gestor, 26/12/2026). Só G e H têm potes.
  m = l.match(/^([GH])([1-7])(\d{2,3})$/);
  if (m) return lugar(m[1], +m[2], 0, +m[3], ` PT${+m[3]}`);
  // F é a PRAT; pote aparece como PT, POTE, POT ou P.
  m = l.match(/^(PRAT|[A-H]) ?-? ?0*(\d+)(?: ?-? ?(PT|POTE|POT|P|CX)[ ´'`]*0*(\d+)| ?-? ?(CX|CARCAÇA)|[ -]+(\d+))?$/);
  if (!m) return null;
  const id = m[1] === "F" ? "PRAT" : m[1];
  if (m[3]) return m[3] === "CX" ? lugar(id, +m[2], 1, +m[4], ` CX${+m[4]}`) : lugar(id, +m[2], 0, +m[4], ` PT${+m[4]}`);
  return lugar(id, +m[2], m[5] === "CX" ? 1 : 2, +(m[6] ?? 0), m[5] || m[6] ? ` ${m[5] ?? +m[6]}` : "");
}

/** Local escrito sempre do mesmo jeito; o que não deu para entender sai como está no Bling. */
export const textoLocal = (t: string): string => lerLocal(t)?.texto ?? t.trim();

/** Ordem de pegar. Local não entendido vai para o fim, e sem local depois dele. */
export function ordemRota(a: { local: string }, b: { local: string }): number {
  const x = lerLocal(a.local), y = lerLocal(b.local);
  if (x && y) return x.parada - y.parada || x.prateleira - y.prateleira || x.tipo - y.tipo || x.numero - y.numero;
  return Number(!x) - Number(!y) || Number(!a.local) - Number(!b.local) || a.local.localeCompare(b.local, "pt-BR", { numeric: true });
}

/** Título de cada trecho da folha: "Estante G, lado esquerdo". */
export function tituloParada(local: string): string {
  const l = lerLocal(local);
  if (!l) return local ? "Conferir o local" : "Sem local no Bling";
  const r = ROTA[l.parada];
  return `${r.nome}, ${r.lado === "fundo" ? "no fundo" : `lado ${r.lado}`}`;
}

/** Junta a lista já em ordem por parada, para pôr um título em cada estante. */
export function porParada<T extends { local: string }>(l: T[]): { titulo: string; itens: T[] }[] {
  const s: { titulo: string; itens: T[] }[] = [];
  for (const x of l) {
    const titulo = tituloParada(x.local), u = s.at(-1);
    if (u?.titulo === titulo) u.itens.push(x); else s.push({ titulo, itens: [x] });
  }
  return s;
}
