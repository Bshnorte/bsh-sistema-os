// Formatação e validação de dados de cliente e máquina.
// As mesmas regras são conferidas de novo no banco (migração 0002).

export function soDigitos(valor: unknown): string {
  return String(valor ?? "").replace(/\D/g, "");
}

export function formatarCelular(digitos: string | null | undefined): string {
  const d = soDigitos(digitos);
  if (d.length === 11) return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
  if (d.length === 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return d;
}

export function formatarDocumento(digitos: string | null | undefined): string {
  const d = soDigitos(digitos);
  if (d.length === 11) return `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6, 9)}-${d.slice(9)}`;
  if (d.length === 14) return `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8, 12)}-${d.slice(12)}`;
  return d;
}

export function formatarCep(digitos: string | null | undefined): string {
  const d = soDigitos(digitos);
  return d.length === 8 ? `${d.slice(0, 5)}-${d.slice(5)}` : d;
}

export function celularValido(digitos: string): boolean {
  return /^\d{10,11}$/.test(digitos);
}

export function documentoValido(valor: string): boolean {
  const d = soDigitos(valor);
  if (!d) return true;
  if (/^(\d)\1+$/.test(d)) return false;
  const n = d.split("").map(Number);
  if (d.length === 11) {
    const dv = (tam: number) => {
      let soma = 0;
      for (let i = 0; i < tam; i++) soma += n[i] * (tam + 1 - i);
      const r = (soma * 10) % 11;
      return r === 10 ? 0 : r;
    };
    return dv(9) === n[9] && dv(10) === n[10];
  }
  if (d.length === 14) {
    const dv = (pesos: number[]) => {
      const soma = pesos.reduce((s, p, i) => s + n[i] * p, 0);
      const r = soma % 11;
      return r < 2 ? 0 : 11 - r;
    };
    return dv([5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]) === n[12] && dv([6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]) === n[13];
  }
  return false;
}

export function emailValido(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

export const TENSOES = [
  { valor: "127V", rotulo: "127 V" },
  { valor: "220V", rotulo: "220 V" },
  { valor: "bivolt", rotulo: "Bivolt" },
  { valor: "bateria", rotulo: "Bateria" },
  { valor: "outra", rotulo: "Outra" },
] as const;

/** Marcas com botão próprio nas telas (Skil e DeWalt: gestor, 29/12/2026). As outras entram por "Outra". */
export const MARCAS_PRINCIPAIS = ["Bosch", "Makita", "Skil", "DeWalt"];
/** Marcas com a tabela de serviços do Bling por modelo. Nas outras, o valor sai do serviço por tipo quando o modelo não tem serviço. */
export const MARCAS_COM_TABELA = ["Bosch", "Makita"];
/** A marca do jeito que o sistema escreve: "SKILL", "de walt", "Dewalt" → "Skil", "DeWalt". Outra marca fica como veio. */
export function marcaPadrao(texto: string): string {
  const t = texto.trim().replace(/\s+/g, " ");
  const k = t.toLowerCase().replace(/[\s-]/g, "");
  if (k === "skill") return "Skil";
  return MARCAS_PRINCIPAIS.find((m) => m.toLowerCase() === k) ?? t;
}

export const TIPOS_EQUIPAMENTO = [
  "Furadeira",
  "Parafusadeira",
  "Martelete",
  "Esmerilhadeira",
  "Serra circular",
  "Serra mármore",
  "Serra tico-tico",
  "Plaina",
  "Lixadeira",
  "Tupia",
  "Soprador térmico",
  "Politriz",
  "Rompedor",
];

export const CATEGORIAS_NOTA: Record<string, string> = {
  nota: "Nota",
  preferencia: "Preferência",
  reclamacao: "Reclamação",
  elogio: "Elogio",
  atencao: "Atenção",
  oportunidade: "Oportunidade",
  outra: "Nota",
};

/** Tipos para anotar no perfil do cliente (gestor, 08/12). */
export const TIPOS_NOTA = ["nota", "preferencia", "reclamacao", "elogio", "atencao", "oportunidade"] as const;

/** Situação de uma oportunidade de venda (manual, sem IA). */
export const SITUACOES_OPORTUNIDADE: Record<string, string> = {
  aberta: "Aberta",
  oferecida: "Oferecida",
  aceitou: "Aceitou",
  nao_quis: "Não quis agora",
};

export function dataHora(iso: string): string {
  return new Date(iso).toLocaleString("pt-BR", {
    timeZone: "America/Manaus",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/** Tipo de equipamento para mostrar: "Não informado" (tipo não pedido na tela) não aparece. */
export const TIPO_NAO_INFORMADO = "Não informado";
export function tipoVisivel(tipo: string | null | undefined): string {
  return tipo && tipo !== TIPO_NAO_INFORMADO ? tipo : "";
}
