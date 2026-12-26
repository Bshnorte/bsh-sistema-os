import * as T from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { foraDaSequencia, type Arrumacao, type Lugar } from "@/lib/otimizacao-estoque";

// Desenho do estoque em 3D, pote por pote. As medidas das estantes são ilustração; a posição das estantes
// e a ordem dos potes são as do gestor (26/12/2026).

export const CORES = ["#a3121f", "#e2571f", "#f2a531", "#f7dc8a", "#bcc8d3"], COR_VAZIO = "#ffffff";
type Lado = "e" | "d" | "f";
type Estante = { id: string; nome: string; lado: Lado; pos: number; n: number };
const ESTANTES: Estante[] = [
  { id: "G", nome: "G", lado: "e", pos: 0, n: 7 }, { id: "H", nome: "H", lado: "e", pos: 1, n: 7 }, { id: "B", nome: "B", lado: "e", pos: 2, n: 7 }, { id: "A", nome: "A", lado: "e", pos: 3, n: 7 },
  { id: "P", nome: "PRAT", lado: "f", pos: 4, n: 5 },
  { id: "C", nome: "C", lado: "d", pos: 3, n: 7 }, { id: "D", nome: "D", lado: "d", pos: 2, n: 7 }, { id: "E", nome: "E", lado: "d", pos: 1, n: 7 }, { id: "L", nome: "Escaninhos", lado: "d", pos: 0, n: 7 },
];
export type Vista = "geral" | "cima" | "G" | "H" | "P" | "L";
export type Mapa = {
  dados: (lugares: Map<string, Lugar>, arrumacao: Record<string, Arrumacao>, cor: (l: Lugar) => number) => void;
  marcar: (chaves: string[], ir: boolean) => void; vista: (v: Vista) => void; frente: (prateleira: string) => void; fechar: () => void;
};

const ALTURA = 2.2, LARGURA = 1.36, LARGURA_PRAT = 1.9, FUNDO = 0.4, PASSO = 1.48, X = 0.95, Z_PRAT = -5.6;

export function criarMapa(caixa: HTMLElement, tocou: (prateleira: string, num: string) => void): Mapa {
  const R = new T.WebGLRenderer({ antialias: true });
  R.setPixelRatio(Math.min(devicePixelRatio, 2));
  caixa.prepend(R.domElement);
  const S = new T.Scene();
  S.background = new T.Color("#e4ebf1");
  S.add(new T.HemisphereLight("#ffffff", "#9fb0bf", 2.4));
  const sol = new T.DirectionalLight("#ffffff", 1.6);
  sol.position.set(3, 8, 6);
  S.add(sol);
  const cam = new T.PerspectiveCamera(48, 1, 0.03, 60), O = new OrbitControls(cam, R.domElement);
  O.maxPolarAngle = 1.55; O.minDistance = 0.5; O.maxDistance = 14;
  // Desenha só quando algo muda: a tela fica aberta o dia todo.
  let pedido = 0;
  const pede = () => { pedido ||= requestAnimationFrame(() => { pedido = 0; R.render(S, cam); }); };
  O.addEventListener("change", pede);

  const GEO = new T.BoxGeometry(1, 1, 1), PLANO = new T.PlaneGeometry(1, 1), mat = (c: string) => new T.MeshLambertMaterial({ color: c });
  const aco = mat("#5b6b7a"), tabua = mat("#8595a3"), deCor = CORES.map(mat), vazio = new T.MeshLambertMaterial({ color: COR_VAZIO, transparent: true, opacity: 0.45 });
  const cubo = (g: T.Object3D, [w, h, d]: number[], [x, y, z]: number[], m: T.Material) => { const a = new T.Mesh(GEO, m); a.scale.set(w, h, d); a.position.set(x, y, z); g.add(a); return a; };
  cubo(S, [5.6, 0.05, 8.3], [0, -0.03, -2.8], mat("#f7f9fb"));
  cubo(S, [1.25, 0.02, 6.2], [0, 0, -2], mat("#cfe3d6"));

  const etiqueta = (s: string, h: number, fundo = "#0b5cad", letra = "#ffffff", atras = false) => {
    const c = document.createElement("canvas"), x = c.getContext("2d")!, f = 80, fonte = `700 ${f}px Inter, Arial, sans-serif`;
    x.font = fonte; c.width = x.measureText(s).width + f * 0.7; c.height = f * 1.35;
    x.fillStyle = fundo; x.beginPath(); x.roundRect(0, 0, c.width, c.height, f * 0.25); x.fill();
    x.font = fonte; x.fillStyle = letra; x.textBaseline = "middle"; x.fillText(s, f * 0.35, c.height * 0.54);
    const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace;
    const p = new T.Sprite(new T.SpriteMaterial({ map: t, depthTest: atras }));
    p.scale.set((h * c.width) / c.height, h, 1);
    return p;
  };
  // O número na frente de cada pote; a mesma placa serve a todos os potes de mesmo número.
  const placas = new Map<string, T.MeshBasicMaterial>();
  const placa = (s: string) => {
    let m = placas.get(s);
    if (!m) {
      const c = document.createElement("canvas"), x = c.getContext("2d")!;
      c.width = 128; c.height = 80;
      x.fillStyle = "#fff"; x.beginPath(); x.roundRect(2, 2, 124, 76, 14); x.fill();
      x.fillStyle = "#14202e"; x.font = `700 ${s.length > 4 ? 34 : 58}px Inter, Arial, sans-serif`; x.textAlign = "center"; x.textBaseline = "middle"; x.fillText(s, 64, 43, 116);
      const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 8;
      m = new T.MeshBasicMaterial({ map: t, transparent: true });
      placas.set(s, m);
    }
    return m;
  };
  const porta = etiqueta("PORTA", 0.22, "#1b6b3a");
  porta.position.set(0, 0.2, 1.3);
  S.add(porta);

  // Estruturas fixas, uma vez só; os potes são refeitos quando os dados ou a arrumação mudam.
  const grupos = new Map<string, { g: T.Group; potes: T.Group; e: Estante }>();
  for (const e of ESTANTES) {
    const g = new T.Group(), potes = new T.Group(), larg = e.lado === "f" ? LARGURA_PRAT : LARGURA, v = ALTURA / e.n;
    if (e.lado === "f") g.position.set(0, 0, Z_PRAT);
    else { g.position.set(e.lado === "e" ? -X : X, 0, -e.pos * PASSO); g.rotation.y = e.lado === "e" ? Math.PI / 2 : -Math.PI / 2; }
    for (const x of [-1, 1]) for (const z of [-1, 1]) cubo(g, [0.03, ALTURA + 0.05, 0.03], [(x * larg) / 2, ALTURA / 2, (z * FUNDO) / 2], aco);
    for (let p = 0; p <= e.n; p++) if (e.id !== "L" || p === 0 || p === e.n) cubo(g, [larg, 0.02, FUNDO], [0, p * v + (p ? 0 : 0.015), 0], tabua);
    if (e.id !== "L") for (let p = 1; p <= e.n; p++) { const n = etiqueta(String(p), 0.1, "#ffffff", "#14202e", true); n.position.set(-larg / 2, (p - 0.5) * v, FUNDO / 2 + 0.04); g.add(n); }
    const nome = etiqueta(e.nome, e.id === "L" ? 0.17 : 0.27);
    nome.position.set(0, ALTURA + 0.26, 0);
    g.add(nome, potes);
    S.add(g);
    grupos.set(e.id, { g, potes, e });
  }

  type Dono = { prateleira: string; num: string; grupo: T.Group };
  let alvos: T.Mesh[] = [];
  const onde = new Map<string, T.Mesh>();
  const dono = (m: T.Object3D) => m.userData as Dono;

  const dados: Mapa["dados"] = (lugares, arrumacao, cor) => {
    alvos = []; onde.clear();
    const porPrateleira = new Map<string, Lugar[]>();
    for (const l of lugares.values()) porPrateleira.set(l.prateleira, [...(porPrateleira.get(l.prateleira) ?? []), l]);
    for (const { potes, g, e } of grupos.values()) {
      potes.clear();
      const larg = e.lado === "f" ? LARGURA_PRAT : LARGURA, v = ALTURA / e.n;
      const por = (prateleira: string, num: string, tam: number[], pos: number[]) => {
        const chave = `${prateleira}.${num}`, l = lugares.get(chave), m = cubo(potes, tam, pos, l ? deCor[cor(l)] : vazio);
        m.userData = { prateleira, num, grupo: g } satisfies Dono;
        alvos.push(m); onde.set(chave, m);
        if (num === "0") return;
        const a = new T.Mesh(PLANO, placa(num.replace("x", "CX"))), w = Math.min(tam[0] * 0.92, tam[1] * 1.25, 0.11);
        a.scale.set(w, w * 0.625, 1); a.position.set(pos[0], pos[1], pos[2] + tam[2] / 2 + 0.003);
        potes.add(a);
      };
      if (e.id === "L") {
        // Ao contrário dos potes, o 1 fica em cima, à esquerda, e as fileiras vêm descendo (gestor, 26/12/2026).
        const [a, z, q] = arrumacao.L, fil = Math.ceil((z - a + 1) / q), alt = ALTURA / fil, w = larg / q;
        for (let k = 0; k <= z - a; k++) por("L", String(k + a), [w - 0.015, alt - 0.03, FUNDO - 0.04], [-larg / 2 + ((k % q) + 0.5) * w, (fil - 1 - Math.floor(k / q)) * alt + alt / 2 + 0.01, 0]);
        continue;
      }
      for (let p = 1; p <= e.n; p++) {
        const k = `${e.id}${p}`, y0 = (p - 1) * v + 0.012, todos = (porPrateleira.get(k) ?? []).sort((a, b) => Number(a.num[0] === "x") - Number(b.num[0] === "x") || Number(a.num.replace("x", "")) - Number(b.num.replace("x", "")));
        const s = arrumacao[k], util = larg - 0.12, x0 = -util / 2;
        if (s) {
          // Da esquerda para a direita de quem olha de frente; a fileira seguinte por cima. O que não é da sequência fica na última.
          const [a, z, q] = s, extra = todos.filter((l) => l.num === "0" || l.num[0] === "x" || foraDaSequencia(l, arrumacao));
          const fil = Math.ceil((z - a + 1) / q), alt = (v - 0.05) / (fil + (extra.length ? 1 : 0)), w = util / q, we = util / Math.max(q, extra.length);
          for (let m = a; m <= z; m++) por(k, String(m), [w * 0.86, alt * 0.84, FUNDO * 0.8], [x0 + (((m - a) % q) + 0.5) * w, y0 + (Math.floor((m - a) / q) + 0.45) * alt, 0.02]);
          extra.forEach((l, j) => por(k, l.num, [we * 0.86, alt * 0.84, FUNDO * 0.8], [x0 + (j + 0.5) * we, y0 + (fil + 0.45) * alt, 0.02]));
          continue;
        }
        const num = todos.filter((l) => l.num !== "0"), solta = todos.some((l) => l.num === "0"), parte = num.length ? (solta ? Math.min(0.55, num.length * 0.075) : 1) : 0;
        num.forEach((l, j) => { const w = (util * parte) / num.length; por(k, l.num, [w * 0.86, v * 0.6, FUNDO * 0.75], [x0 + (j + 0.5) * w, y0 + v * 0.3, 0.02]); });
        if (solta || !num.length) por(k, "0", [util * (1 - parte) - 0.02, v * 0.55, FUNDO * 0.75], [x0 + util * parte + (util * (1 - parte)) / 2, y0 + v * 0.275, 0.02]);
      }
    }
    marcar(marcadas, false);
  };

  let marcadas: string[] = [], marcas: T.Group[] = [];
  const contorno = [new T.MeshBasicMaterial({ color: "#0050ff", depthTest: false, transparent: true }), new T.MeshBasicMaterial({ color: "#0a7d3c", depthTest: false, transparent: true })];
  const soLados = (l?: Lado) => { for (const { g, e } of grupos.values()) g.visible = !l || e.lado === l; };
  const camera = (c: number[], a: number[]) => { cam.position.set(c[0], c[1], c[2]); O.target.set(a[0], a[1], a[2]); O.update(); pede(); };
  const limpar = () => { marcas.forEach((g) => g.removeFromParent()); marcas = []; marcadas = []; };
  function marcar(chaves: string[], ir: boolean) {
    limpar();
    marcadas = chaves;
    const ms = chaves.map((k) => onde.get(k)).filter((m): m is T.Mesh => Boolean(m));
    ms.forEach((m, i) => {
      const g = new T.Group(), { x: w, y: h, z: d } = m.scale, t = 0.014, c = contorno[i ? 1 : 0];
      for (const a of [-1, 1]) for (const b of [-1, 1]) {
        cubo(g, [w + t, t, t], [0, (a * h) / 2, (b * d) / 2], c); cubo(g, [t, h + t, t], [(a * w) / 2, 0, (b * d) / 2], c); cubo(g, [t, t, d + t], [(a * w) / 2, (b * h) / 2, 0], c);
      }
      g.children.forEach((x) => { x.renderOrder = 9; });
      g.position.copy(m.position);
      dono(m).grupo.add(g);
      marcas.push(g);
    });
    if (!ir || !ms.length) return pede();
    const { e } = [...grupos.values()].find((x) => x.g === dono(ms[0]).grupo)!, c = new T.Vector3();
    ms.forEach((m) => c.add(m.getWorldPosition(new T.Vector3())));
    c.divideScalar(ms.length);
    const p = c.clone().addScaledVector(new T.Vector3(0, 0, 1).applyQuaternion(dono(ms[0]).grupo.quaternion), ms.length > 1 ? 2.1 : 1.6);
    soLados(e.lado);
    camera([p.x, Math.max(0.7, c.y + 0.35), p.z], c.toArray());
  }
  const vista = (v: Vista) => {
    const est = caixa.clientWidth < 600;
    soLados(({ G: "e", H: "e", P: "f", L: "d", geral: undefined, cima: undefined } as const)[v]);
    if (v === "geral") camera(est ? [4.6, 5.8, 7] : [2.7, 3.6, 4.7], [0, 0.7, -2]);
    else if (v === "cima") camera([0, est ? 12.6 : 10, -2.4], [0, 0, -2.5]);
    else if (v === "P") camera([0, 1.3, -2.7], [0, 1.08, Z_PRAT]);
    else camera([v === "L" ? -1.7 : 1.7, 1.3, v === "H" ? -PASSO : 0], [v === "L" ? X : -X, 1.08, v === "H" ? -PASSO : 0]);
  };
  const frente = (k: string) => {
    const { e } = grupos.get(k[0])!, h = k === "L" ? 1.08 : Math.max(0.35, ((Number(k[1]) - 0.5) * ALTURA) / e.n), z = -e.pos * PASSO;
    const d = Math.max(k === "L" ? 2.6 : 1.1, (e.id === "P" ? 2 : 1.5) / (0.89 * cam.aspect));
    limpar();
    soLados(e.lado);
    const s = e.lado === "e" ? -1 : 1;
    if (e.lado === "f") camera([0, h + 0.12, Z_PRAT + 0.2 + d], [0, h, Z_PRAT]);
    else camera([s * (X - 0.2 - d), h + 0.12, z], [s * X, h, z]);
  };

  const raio = new T.Raycaster();
  let ini = [0, 0];
  const desce = (ev: PointerEvent) => { ini = [ev.clientX, ev.clientY]; };
  const sobe = (ev: PointerEvent) => {
    if (Math.hypot(ev.clientX - ini[0], ev.clientY - ini[1]) > 6) return;
    const r = R.domElement.getBoundingClientRect();
    raio.setFromCamera(new T.Vector2(((ev.clientX - r.left) / r.width) * 2 - 1, 1 - ((ev.clientY - r.top) / r.height) * 2), cam);
    const m = raio.intersectObjects(alvos.filter((x) => dono(x).grupo.visible), false)[0]?.object;
    if (m) { marcar([`${dono(m).prateleira}.${dono(m).num}`], false); tocou(dono(m).prateleira, dono(m).num); }
  };
  R.domElement.addEventListener("pointerdown", desce);
  R.domElement.addEventListener("pointerup", sobe);
  const tamanho = () => { const w = caixa.clientWidth, h = caixa.clientHeight; if (!w || !h) return; R.setSize(w, h); cam.aspect = w / h; cam.updateProjectionMatrix(); pede(); };
  const olho = new ResizeObserver(tamanho);
  olho.observe(caixa);
  tamanho();
  vista("geral");
  return {
    dados, marcar, vista, frente,
    fechar: () => {
      cancelAnimationFrame(pedido); pedido = -1; olho.disconnect(); O.dispose();
      S.traverse((o) => { if (o instanceof T.Mesh || o instanceof T.Sprite) for (const m of [o.material].flat() as (T.Material & { map?: T.Texture | null })[]) { m.map?.dispose(); m.dispose(); } });
      GEO.dispose(); PLANO.dispose(); R.dispose(); R.forceContextLoss(); R.domElement.remove();
    },
  };
}
