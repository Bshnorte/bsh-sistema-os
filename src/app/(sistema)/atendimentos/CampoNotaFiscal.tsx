/** Nº da nota fiscal / remessa da entrada (remessa de fábrica ou nota da garantia). Opcional; dá para buscar por ele. */
export default function CampoNotaFiscal({ valor = "", aoMudar }: { valor?: string; aoMudar?: (v: string) => void }) {
  const props = aoMudar ? { value: valor, onChange: (e: React.ChangeEvent<HTMLInputElement>) => aoMudar(e.target.value) } : { defaultValue: valor };
  return (
    <div className="campo-nf">
      <label htmlFor="nota_fiscal">Nº da NF / remessa</label>
      <input id="nota_fiscal" name="nota_fiscal" maxLength={60} autoComplete="off" placeholder="Opcional" data-teste="nota-fiscal" {...props} />
    </div>
  );
}
