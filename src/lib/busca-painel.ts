// Busca do Painel de OS (gestor, 31/12/2026, "Retirada e entrega de máquinas" v1.0, seção 2, fase 1):
// a mesma barra de sempre, que agora aceita nome escrito de outro jeito, telefone em qualquer formato e
// parte do número da OS. Só contas: sem banco e sem tela (testes/busca-painel.mts).
// Nunca junta cadastros: cada OS continua com o cliente dela, e o nome só parecido vem depois e marcado.
import { chaveBusca } from "./busca-maquina.ts";

export type OsDaBusca = { numero: string; cliente: string; textoBusca: string; maquina?: string; /** Celular do cadastro, só dígitos. */ telefone?: string; /** Nome do contato no Bling, quando a OS não está ligada a um cliente. */ clienteBling?: string };

/** Nota da busca: menor vem primeiro. A partir de PARECIDO, o nome não é o que foi digitado, só parecido. */
export const FORA = Infinity;
export const PARECIDO = 10;

const LIGACAO = new Set(["DE", "DA", "DO", "DAS", "DOS", "E"]);
/** Palavras do nome, sem acento e sem "de/da/do/e". Só com elas digitadas, ficam. */
function palavras(texto: string): string[] {
  const todas = texto.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().split(/[^A-Z0-9]+/).filter(Boolean);
  const uteis = todas.filter((p) => !LIGACAO.has(p));
  return uteis.length ? uteis : todas;
}

/** Como a palavra soa: Maxwell = Maxwel = Maxuel, Luiz = Luis, Thiago = Tiago, Raphael = Rafael. */
export function som(palavra: string): string {
  return chaveBusca(palavra)
    .replace(/PH/g, "F").replace(/[CS]H/g, "X").replace(/Q(?=U[EI])/g, "K").replace(/KU(?=[EI])/g, "K")
    .replace(/C(?=[EIY])/g, "S").replace(/[CQ]/g, "K").replace(/G(?=[EIY])/g, "J").replace(/([LN])H/g, "$1I").replace(/H/g, "")
    .replace(/W/g, "U").replace(/Y/g, "I").replace(/Z/g, "S").replace(/M(?![AEIOU])/g, "N").replace(/([A-Z])\1+/g, "$1");
}

/** Letras de diferença (troca, falta, sobra ou duas invertidas), até `max`; acima disso, max + 1. */
export function diferenca(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let antes: number[] = [], linha = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const nova = [i];
    for (let j = 1; j <= b.length; j++) {
      nova[j] = Math.min(linha[j] + 1, nova[j - 1] + 1, linha[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) nova[j] = Math.min(nova[j], antes[j - 2] + 1);
    }
    antes = linha; linha = nova;
  }
  return Math.min(linha[b.length], max + 1);
}

type Palavra = { escrita: string; som: string };
const comSom = (p: string): Palavra => ({ escrita: p, som: som(p) });

/** Quanto a palavra do nome se parece com a digitada (0 = soa igual); FORA = outra palavra. */
function parecenca(d: Palavra, n: Palavra): number {
  if (/\d/.test(d.escrita)) return FORA;
  const a = d.som, b = n.som, menor = Math.min(a.length, b.length);
  if (menor < 3) return FORA;
  if (a === b) return 0;
  // Duas letras invertidas ("jaoo"): olha o que foi escrito, porque o som junta as repetidas.
  const [x1, x2] = [d.escrita, n.escrita];
  if (x1.length >= 4 && x1.length === x2.length && [...x1].sort().join() === [...x2].sort().join() && diferenca(x1, x2, 1) === 1) return 1;
  // Nome incompleto e escrito do jeito que soa: "maxue" acha Maxwellington.
  if (a.length >= 4 && b.startsWith(a)) return 0.5;
  // Maria e Mario, Paula e Paulo são nomes diferentes, não erro de digitação.
  if (a.length === b.length && a.slice(0, -1) === b.slice(0, -1) && /[AO]$/.test(a) && /[AO]$/.test(b)) return FORA;
  if (menor === 3) return FORA;
  if (menor === 4) {
    // Curto demais para aceitar troca de letra (Lima, Lira): só uma a mais no fim (Davi, David).
    return (Math.abs(a.length - b.length) === 1 && (a.startsWith(b) || b.startsWith(a))) ? 1 : FORA;
  }
  const max = menor >= 8 ? 2 : 1, x = diferenca(a, b, max);
  if (x <= max) return x;
  // Começo do nome com um erro: "wellimg" acha Wellington.
  return a.length >= 6 && b.length > a.length && [a.length, a.length + 1].some((n) => diferenca(a, b.slice(0, n), 1) <= 1) ? 1.5 : FORA;
}

/** DDD + 8 finais: com ou sem +55, com ou sem o 9 na frente, é o mesmo telefone. */
function telefoneCerto(digitos: string): string {
  let d = digitos.replace(/^0+/, "");
  if (d.length >= 12 && d.startsWith("55")) d = d.slice(2);
  if (d.length === 11 && d[2] === "9") return d.slice(0, 2) + d.slice(3);
  if (d.length === 9 && d[0] === "9") return d.slice(1);
  return d;
}

type Pronta = { chave: string; /** Palavras da máquina sem número (o modelo tem regra própria). */ maquina: Palavra[]; nomes: Palavra[]; nomeJunto: string; somJunto: string; fone: string; foneCerto: string; obs: string };
// A lista fica a mesma enquanto se digita: prepara cada OS uma vez só.
const prontas = new WeakMap<OsDaBusca, Pronta>();
function preparar(o: OsDaBusca): Pronta {
  let p = prontas.get(o);
  if (!p) {
    const nomes = palavras(o.clienteBling || o.cliente).map(comSom), fone = (o.telefone ?? "").replace(/\D/g, "");
    p = { chave: chaveBusca(o.numero), maquina: palavras(o.maquina ?? "").filter((m) => m.length >= 6 && !/\d/.test(m)).map(comSom), nomes, nomeJunto: nomes.map((n) => n.escrita).join(""), somJunto: som(nomes.map((n) => n.escrita).join("")), fone, foneCerto: telefoneCerto(fone), obs: o.textoBusca.replace(/[\s().+-]/g, "") };
    prontas.set(o, p);
  }
  return p;
}

/** "OS 94959", "O.S. nº 94959" → "94959". */
export const semPrefixoOs = (q: string) => q.trim().replace(/^o\.?\s?s\.?\s*[-:#]?\s*(?:n[º°o.]*\s*)?(?=\d)/i, "");

/**
 * Monta a nota da busca. `direta`: a regra de antes (nº, cliente, máquina, próxima ação e observações),
 * que continua valendo inteira; aqui só se acrescenta e se põe em ordem.
 */
export function notaDaBusca<T extends OsDaBusca>(q: string, direta: (q: string) => (o: T) => boolean): (o: T) => number {
  const limpa = semPrefixoOs(q);
  if (!limpa) return () => 0;
  const antiga = direta(limpa), original = limpa === q.trim() ? antiga : direta(q);
  const digitadas = palavras(limpa).map((p) => ({ ...comSom(p), direta: direta(p) })), junto = digitadas.map((d) => d.escrita).join(""), somJunto = som(junto);
  const soNumero = /^[\d\s().+\-/]+$/.test(limpa), d = soNumero ? limpa.replace(/\D/g, "") : "";
  const fone = telefoneCerto(d), foneInteiro = fone.length === 8 || fone.length === 10, final8 = fone.slice(-8);

  return (o) => {
    const p = preparar(o);
    if (d) {
      if (p.chave === d) return 0;
      // DDD digitado tem de bater; sem DDD, bastam os 8 finais.
      if (foneInteiro && p.foneCerto.length >= 8 && p.foneCerto.endsWith(fone)) return 0;
      if (p.chave.startsWith(d)) return 2;
      if (p.chave.includes(d)) return 3;
      if (d.length === 4 ? p.fone.endsWith(d) : d.length >= 5 && p.fone.includes(d.replace(/^0+/, ""))) return 4;
      if (antiga(o) || original(o)) return 5;
      return foneInteiro && p.obs.includes(final8) ? 5 : FORA;
    }
    if (digitadas.length) {
      if (p.nomeJunto === junto) return 0;
      if (digitadas.every((x) => p.nomes.some((n) => n.escrita === x.escrita))) return 1;
      if (digitadas.every((x) => p.nomes.some((n) => n.escrita.startsWith(x.escrita)))) return 2;
    }
    if (antiga(o) || original(o)) return 3;
    if (!digitadas.length) return FORA;
    // Sem as palavras de ligação, e com o que não é nome (máquina, nº, final do telefone) batendo como sempre.
    let soma = 0, parecida = false, torta = 0;
    for (const x of digitadas) {
      if (p.nomes.some((n) => n.escrita.startsWith(x.escrita))) continue;
      const nota = Math.min(...p.nomes.map((n) => parecenca(x, n)));
      if (nota < FORA) { soma += nota; parecida = true; continue; }
      if (/^\d{4,}$/.test(x.escrita) && p.fone.includes(x.escrita)) continue;
      if (x.direta(o)) continue;
      // Máquina escrita com erro: "esmerilhadera" acha ESMERILHADEIRA. Não é dúvida de cliente, então não sai marcada.
      const maq = x.escrita.length >= 6 ? Math.min(...p.maquina.map((m) => parecenca(x, m))) : FORA;
      if (maq < FORA) { torta += maq; continue; }
      soma = FORA; break;
    }
    if (soma < FORA) return parecida ? PARECIDO + soma : Math.min(4 + torta, PARECIDO - 1);
    // Nome junto ou separado de outro jeito: "max well" e Maxwel.
    return somJunto.length >= 5 && !/\d/.test(junto) && p.somJunto.includes(somJunto) ? PARECIDO + 1 : FORA;
  };
}
