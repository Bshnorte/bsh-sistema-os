// Atendimento novo ainda sem OS (gestor, 15/12):
// - "Novo atendimento" começa ZERADO (máquina, defeito, acessórios, fotos, tudo);
// - se a tela tem algo preenchido, pergunta antes "Sair e perder tudo?".
// Nada aqui vai para o banco: é só o estado desta aba do navegador.

/** Campos do formulário como texto, na ordem da tela (arquivos ficam de fora). */
export type CamposTela = string;

export function lerCampos(form: { entries(): Iterable<[string, unknown]> } | null): CamposTela | null {
  if (!form) return null;
  const pares: string[] = [];
  for (const [k, v] of form.entries()) if (typeof v === "string") pares.push(`${k}=${v}`);
  return pares.join("\n");
}

/**
 * A tela tem algo preenchido pelo atendente?
 * base: como os campos estavam antes do primeiro toque do atendente (null = ninguém mexeu).
 * Foto esperando para subir conta como preenchido.
 */
export function entradaPreenchida(base: CamposTela | null, agora: CamposTela | null, fotosEsperando: boolean): boolean {
  if (fotosEsperando) return true;
  if (base === null || agora === null) return false;
  return base !== agora;
}

// "Geração" do atendimento novo: cada "Novo atendimento" sobe o número e a
// tela de entrada é montada de novo, vazia (React descarta o estado antigo).
let geracao = 0;
const ouvintes = new Set<() => void>();
/** Cliente para quem a entrada atual está sendo feita (o primeiro escolhido nesta vez). */
let clienteDaEntrada: string | null = null;
/** Cliente do atendimento que acabou de ser deixado: a tela ainda o mostra por um instante, não conta. */
let clienteDeixado: string | null = null;

/**
 * A tela de entrada agora mostra o cliente `id`. Devolve true se é OUTRO cliente
 * já escolhido nesta vez (aí o atendimento é outro e começa zerado). Escolher o
 * cliente depois de começar como "cliente novo" não zera nada.
 */
export function outroClienteNaEntrada(id: string | null): boolean {
  if (!id || id === clienteDeixado) return false;
  if (clienteDaEntrada === null) { clienteDaEntrada = id; return false; }
  return clienteDaEntrada !== id;
}

export function geracaoAtual(): number {
  return geracao;
}

export function ouvirGeracao(f: () => void): () => void {
  ouvintes.add(f);
  return () => { ouvintes.delete(f); };
}

export function novaGeracao(clienteNovo: string | null = null, deixado: string | null = null): number {
  geracao++;
  clienteDaEntrada = clienteNovo;
  clienteDeixado = deixado;
  ouvintes.forEach((f) => f());
  return geracao;
}
