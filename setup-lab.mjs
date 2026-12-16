import fs from "node:fs";
import path from "node:path";

const files = {
  "index.html": `<!doctype html>
<html lang="pt-BR">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>PAPELARIA LAB — Estúdio e Produção Gráfica</title>
    <link rel="preconnect" href="https://fonts.googleapis.com" />
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
    <link
      href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500;600&family=Newsreader:opsz,wght@6..72,500;6..72,600&display=swap"
      rel="stylesheet"
    />
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/src/main.tsx"></script>
  </body>
</html>
`,
  "src/types/lab.ts": `export type ModuleId =
  | "dashboard"
  | "files"
  | "editor"
  | "creator"
  | "planners"
  | "imposition"
  | "pdf-studio"
  | "images"
  | "ai-assistant"
  | "calculators"
  | "materials"
  | "production"
  | "projects";

export type ProductionStatus =
  | "aguardando_criacao"
  | "em_edicao"
  | "aguardando_aprovacao"
  | "pronto_impressao"
  | "em_producao"
  | "finalizado";

export type MeasurementUnit = "mm" | "cm";

export interface MaterialItem {
  id: string;
  name: string;
  category: "sulfite" | "offset" | "couche" | "fotografico" | "adesivo" | "cartao" | "personalizado";
  grammageGsm: number;
  widthMm: number;
  heightMm: number;
  unitCost: number;
  supplier: string;
  notes: string;
  available: boolean;
}

export interface ProjectAsset {
  id: string;
  name: string;
  ext: string;
  sizeBytes: number;
  pages: number;
  widthMm?: number;
  heightMm?: number;
  source: "upload" | "canva" | "generated" | "imposed";
  createdAt: string;
  warnings: string[];
}

export interface ProjectContextMemory {
  originalFiles: string[];
  derivedFiles: string[];
  pageCount: number;
  dimensionsMm: { width: number; height: number };
  bleedMm: number;
  notes: string[];
  lastActionSummary: string;
}

export interface LabProject {
  id: string;
  title: string;
  clientOrLine: string;
  category: string;
  folder: string;
  quantity: number;
  materialId: string | null;
  status: ProductionStatus;
  updatedAt: string;
  assets: ProjectAsset[];
  context: ProjectContextMemory;
}

export interface ModuleMeta {
  id: ModuleId;
  label: string;
  shortDesc: string;
  phase: number;
  group: "principal" | "criacao" | "pre-impressao" | "gestao";
}
`,
  "src/core/unitMath.ts": `import { MeasurementUnit } from "../types/lab";

export function mmToUnit(mm: number, unit: MeasurementUnit): number {
  return unit === "mm" ? mm : mm / 10;
}

export function formatMm(mm: number, unit: MeasurementUnit = "mm", decimals = 1): string {
  const val = mmToUnit(mm, unit).toFixed(decimals).replace(".", ",");
  return \`\${val} \${unit}\`;
}

export interface GridImpositionResult {
  cols: number;
  rows: number;
  itemsPerSheet: number;
  sheetsNeeded: number;
  totalProduced: number;
  wastePercent: number;
  usableWidthMm: number;
  usableHeightMm: number;
}

export function calculateSheetImposition(params: {
  sheetWidthMm: number;
  sheetHeightMm: number;
  marginMm: number;
  itemWidthMm: number;
  itemHeightMm: number;
  bleedMm: number;
  gapMm: number;
  quantityNeeded: number;
  allowRotation?: boolean;
}): GridImpositionResult {
  const {
    sheetWidthMm,
    sheetHeightMm,
    marginMm,
    itemWidthMm,
    itemHeightMm,
    bleedMm,
    gapMm,
    quantityNeeded,
    allowRotation = true,
  } = params;

  const usableWidthMm = Math.max(0, sheetWidthMm - marginMm * 2);
  const usableHeightMm = Math.max(0, sheetHeightMm - marginMm * 2);

  const pieceW = itemWidthMm + bleedMm * 2;
  const pieceH = itemHeightMm + bleedMm * 2;

  const fitGrid = (w: number, h: number) => {
    if (w <= 0 || h <= 0 || usableWidthMm < w || usableHeightMm < h) {
      return { cols: 0, rows: 0, total: 0 };
    }
    const cols = Math.floor((usableWidthMm + gapMm) / (w + gapMm));
    const rows = Math.floor((usableHeightMm + gapMm) / (h + gapMm));
    return { cols: Math.max(0, cols), rows: Math.max(0, rows), total: Math.max(0, cols) * Math.max(0, rows) };
  };

  const normal = fitGrid(pieceW, pieceH);
  let best = { ...normal, rotated: false };

  if (allowRotation) {
    const rotated = fitGrid(pieceH, pieceW);
    if (rotated.total > normal.total) {
      best = { ...rotated, rotated: true };
    }
  }

  const itemsPerSheet = best.total;
  const sheetsNeeded = itemsPerSheet > 0 ? Math.ceil(Math.max(0, quantityNeeded) / itemsPerSheet) : 0;
  const totalProduced = sheetsNeeded * itemsPerSheet;
  const wastePercent =
    totalProduced > 0 ? Math.max(0, ((totalProduced - quantityNeeded) / totalProduced) * 100) : 100;

  return {
    cols: best.cols,
    rows: best.rows,
    itemsPerSheet,
    sheetsNeeded,
    totalProduced,
    wastePercent: Number(wastePercent.toFixed(1)),
    usableWidthMm: Number(usableWidthMm.toFixed(1)),
    usableHeightMm: Number(usableHeightMm.toFixed(1)),
  };
}
`,
  "src/motion/gsapEngine.ts": `import gsap from "gsap";

let reducedMotionCached: boolean | null = null;

export function prefersReducedMotion(): boolean {
  if (typeof window === "undefined") return false;
  if (reducedMotionCached === null) {
    reducedMotionCached = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  }
  return reducedMotionCached;
}

export const LAB_EASE = {
  smooth: "power2.out",
  snappy: "power3.out",
  panel: "expo.out",
} as const;

export function createLabContext(scope: Element | string | null, callback: (self: gsap.Context) => void) {
  if (!scope) return null;
  const ctx = gsap.context((self) => {
    if (prefersReducedMotion()) {
      gsap.globalTimeline.timeScale(100);
    }
    callback(self);
  }, scope);
  return ctx;
}

export function animateModuleEntrance(container: Element | null) {
  if (!container) return;
  const targets = container.querySelectorAll("[data-gsap=\\"reveal\\"]");
  if (!targets.length) return;

  if (prefersReducedMotion()) {
    gsap.set(targets, { opacity: 1, y: 0, clearProps: "transform" });
    return;
  }

  gsap.fromTo(
    targets,
    { opacity: 0, y: 10 },
    {
      opacity: 1,
      y: 0,
      duration: 0.36,
      stagger: 0.045,
      ease: LAB_EASE.smooth,
      clearProps: "transform",
    }
  );
}
`,
  "src/styles/tokens.css": `:root {
  --bg-canvas: #f4f3ef;
  --bg-surface: #fbfaf7;
  --bg-elevated: #ffffff;
  --bg-subtle: #eceae3;
  --bg-active: #18181b;

  --text-primary: #141416;
  --text-secondary: #52525b;
  --text-muted: #71717a;
  --text-inverse: #fafafa;

  --border-subtle: rgba(20, 20, 22, 0.09);
  --border-strong: rgba(20, 20, 22, 0.18);

  --accent-primary: #b45309;
  --accent-soft: rgba(180, 83, 9, 0.1);

  --font-sans: "Inter", -apple-system, BlinkMacSystemFont, sans-serif;
  --font-serif: "Newsreader", Georgia, serif;
  --font-mono: "JetBrains Mono", monospace;

  --radius-sm: 4px;
  --radius-md: 8px;
  --radius-lg: 12px;

  --topbar-height: 54px;
  --sidebar-width: 248px;
}
`,
  "src/styles/global.css": `*,
*::before,
*::after {
  box-sizing: border-box;
}

html,
body,
#root {
  height: 100%;
  margin: 0;
  background-color: var(--bg-canvas);
  color: var(--text-primary);
  font-family: var(--font-sans);
  font-size: 14px;
  line-height: 1.45;
  -webkit-font-smoothing: antialiased;
}

.lab-shell {
  display: grid;
  grid-template-rows: var(--topbar-height) 1fr;
  height: 100vh;
  overflow: hidden;
}

.lab-topbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 0 18px;
  background: var(--bg-surface);
  border-bottom: 1px solid var(--border-subtle);
  z-index: 20;
}

.lab-brand {
  display: flex;
  align-items: baseline;
  gap: 10px;
}

.lab-brand-title {
  font-family: var(--font-serif);
  font-size: 19px;
  font-weight: 600;
  letter-spacing: -0.01em;
}

.lab-brand-tag {
  font-family: var(--font-mono);
  font-size: 10px;
  text-transform: uppercase;
  letter-spacing: 0.08em;
  color: var(--accent-primary);
  background: var(--accent-soft);
  padding: 2px 6px;
  border-radius: var(--radius-sm);
}

.lab-body {
  display: grid;
  grid-template-columns: var(--sidebar-width) 1fr;
  min-height: 0;
  overflow: hidden;
}

.lab-sidebar {
  background: var(--bg-surface);
  border-right: 1px solid var(--border-subtle);
  padding: 14px 10px;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 18px;
}

.lab-nav-group-title {
  font-family: var(--font-mono);
  font-size: 10px;
  text-transform: uppercase;
  letter-spacing: 0.08em;
  color: var(--text-muted);
  padding: 0 10px 6px;
}

.lab-nav-btn {
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 7px 10px;
  border: 1px solid transparent;
  border-radius: var(--radius-md);
  background: transparent;
  color: var(--text-secondary);
  font-size: 13px;
  font-weight: 500;
  text-align: left;
  cursor: pointer;
  transition: background-color 140ms ease, color 140ms ease;
}

.lab-nav-btn:hover {
  background: var(--bg-subtle);
  color: var(--text-primary);
}

.lab-nav-btn.is-active {
  background: var(--bg-active);
  color: var(--text-inverse);
}

.lab-nav-left {
  display: flex;
  align-items: center;
  gap: 9px;
  min-width: 0;
}

.lab-phase-pill {
  font-family: var(--font-mono);
  font-size: 10px;
  opacity: 0.65;
}

.lab-main {
  overflow-y: auto;
  padding: 24px 28px;
}

.lab-container {
  max-width: 1280px;
  margin: 0 auto;
  display: flex;
  flex-direction: column;
  gap: 20px;
}

.lab-header-row {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  justify-content: space-between;
  gap: 12px;
  padding-bottom: 14px;
  border-bottom: 1px solid var(--border-subtle);
}

.lab-h1 {
  margin: 0;
  font-family: var(--font-serif);
  font-size: 28px;
  font-weight: 600;
  letter-spacing: -0.02em;
}

.lab-subtitle {
  margin: 4px 0 0;
  color: var(--text-secondary);
  font-size: 13px;
}

.lab-panel {
  background: var(--bg-elevated);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-lg);
  padding: 18px;
}

.lab-grid-2 {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 16px;
}

.lab-grid-4 {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 14px;
}

.lab-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 7px 12px;
  border-radius: var(--radius-md);
  border: 1px solid var(--border-strong);
  background: var(--bg-elevated);
  color: var(--text-primary);
  font-size: 12.5px;
  font-weight: 500;
  cursor: pointer;
}

.lab-btn:hover {
  background: var(--bg-subtle);
}

.lab-btn-primary {
  background: var(--bg-active);
  color: var(--text-inverse);
  border-color: var(--bg-active);
}

.lab-input,
.lab-select {
  width: 100%;
  padding: 7px 10px;
  border-radius: var(--radius-md);
  border: 1px solid var(--border-strong);
  background: var(--bg-surface);
  color: var(--text-primary);
  font-size: 13px;
  font-family: inherit;
}

.lab-mono {
  font-family: var(--font-mono);
}

.lab-toast {
  position: fixed;
  bottom: 18px;
  right: 18px;
  background: var(--bg-active);
  color: var(--text-inverse);
  padding: 10px 14px;
  border-radius: var(--radius-md);
  font-size: 12.5px;
  z-index: 60;
}

@media (max-width: 960px) {
  .lab-body {
    grid-template-columns: 1fr;
  }
  .lab-sidebar {
    display: none;
  }
  .lab-grid-4,
  .lab-grid-2 {
    grid-template-columns: 1fr;
  }
}
`,
  "src/core/store.tsx": `import React, { createContext, useContext, useEffect, useState } from "react";
import {
  LabProject,
  MaterialItem,
  MeasurementUnit,
  ModuleId,
  ModuleMeta,
  ProductionStatus,
} from "../types/lab";

const STORAGE_KEY = "papelaria_lab_state_v1";

export const LAB_MODULES: ModuleMeta[] = [
  { id: "dashboard", label: "Dashboard", shortDesc: "Visão geral, atalhos e status do estúdio", phase: 2, group: "principal" },
  { id: "projects", label: "Projetos e Histórico", shortDesc: "Pastas, versões, memória e registro de ações", phase: 2, group: "principal" },
  { id: "files", label: "Central de Arquivos", shortDesc: "PDF, Canva, imagens, pacotes e análise técnica", phase: 3, group: "principal" },
  { id: "editor", label: "Editor Gráfico", shortDesc: "Pranchetas em mm/cm, grades, camadas e guias", phase: 4, group: "criacao" },
  { id: "creator", label: "Criador de Materiais", shortDesc: "Etiquetas, cartões, convites, caixas e materiais", phase: 5, group: "criacao" },
  { id: "planners", label: "Calendários e Planners", shortDesc: "Calendários BR, agendas, estudos e financeiro", phase: 5, group: "criacao" },
  { id: "imposition", label: "Imposição Gráfica", shortDesc: "2x A5 em A4, 4x A6, sangria, marcas e livretos", phase: 6, group: "pre-impressao" },
  { id: "pdf-studio", label: "PDF Studio", shortDesc: "Juntar, separar, girar, numerar e exportar páginas", phase: 6, group: "pre-impressao" },
  { id: "images", label: "Tratamento de Imagens", shortDesc: "Corte, ajustes, compressão, mosaicos e contatos", phase: 8, group: "pre-impressao" },
  { id: "calculators", label: "Calculadoras Técnicas", shortDesc: "Papel, aproveitamento, DPI, lombada e custos", phase: 8, group: "pre-impressao" },
  { id: "materials", label: "Biblioteca de Materiais", shortDesc: "Papéis, gramaturas, formatos, custos e fornecedores", phase: 8, group: "gestao" },
  { id: "production", label: "Gestão de Produção", shortDesc: "Ordens de produção, tiragens e etapas de fluxo", phase: 8, group: "gestao" },
  { id: "ai-assistant", label: "Assistente Operacional IA", shortDesc: "Comandos em linguagem natural ligados ao projeto", phase: 7, group: "principal" },
];

const INITIAL_MATERIALS: MaterialItem[] = [
  {
    id: "mat-sulfite-75-a4",
    name: "Sulfite 75g A4",
    category: "sulfite",
    grammageGsm: 75,
    widthMm: 210,
    heightMm: 297,
    unitCost: 0.08,
    supplier: "Fornecedor Padrão",
    notes: "Uso geral, miolos e rascunhos",
    available: true,
  },
  {
    id: "mat-couche-300-a4",
    name: "Couchê Brilho 300g A4",
    category: "couche",
    grammageGsm: 300,
    widthMm: 210,
    heightMm: 297,
    unitCost: 0.42,
    supplier: "Fornecedor Padrão",
    notes: "Cartões, tags e capas rígidas leves",
    available: true,
  },
  {
    id: "mat-adesivo-fotografico-a4",
    name: "Adesivo Fotográfico Brilho 135g A4",
    category: "adesivo",
    grammageGsm: 135,
    widthMm: 210,
    heightMm: 297,
    unitCost: 0.65,
    supplier: "Fornecedor Padrão",
    notes: "Etiquetas escolares, adesivos e rótulos",
    available: true,
  },
];

const INITIAL_PROJECTS: LabProject[] = [
  {
    id: "proj-init-01",
    title: "Planner Anual 2027 & Etiquetas",
    clientOrLine: "Linha Autoral",
    category: "Planner e Papelaria",
    folder: "2027 / Produção",
    quantity: 50,
    materialId: "mat-sulfite-75-a4",
    status: "em_edicao",
    updatedAt: new Date().toISOString(),
    assets: [],
    context: {
      originalFiles: [],
      derivedFiles: [],
      pageCount: 1,
      dimensionsMm: { width: 148, height: 210 },
      bleedMm: 3,
      notes: ["Formato base A5 (148 x 210 mm) com 3 mm de sangria."],
      lastActionSummary: "Projeto inicial criado no PAPELARIA LAB.",
    },
  },
];

interface LabContextValue {
  activeModule: ModuleId;
  setActiveModule: (id: ModuleId) => void;
  unit: MeasurementUnit;
  setUnit: (unit: MeasurementUnit) => void;
  projects: LabProject[];
  activeProjectId: string;
  activeProject: LabProject | undefined;
  setActiveProjectId: (id: string) => void;
  materials: MaterialItem[];
  commandOpen: boolean;
  setCommandOpen: (open: boolean) => void;
  toastMessage: string | null;
  notify: (msg: string) => void;
  createProject: (input: {
    title: string;
    clientOrLine: string;
    category: string;
    quantity: number;
    widthMm: number;
    heightMm: number;
    materialId?: string | null;
  }) => LabProject;
  updateProjectStatus: (projectId: string, status: ProductionStatus) => void;
}

const LabContext = createContext<LabContextValue | null>(null);

export const LabProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [activeModule, setActiveModule] = useState<ModuleId>("dashboard");
  const [unit, setUnit] = useState<MeasurementUnit>("mm");
  const [commandOpen, setCommandOpen] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const [projects, setProjects] = useState<LabProject[]>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed.projects) && parsed.projects.length) return parsed.projects;
      }
    } catch {}
    return INITIAL_PROJECTS;
  });

  const [materials] = useState<MaterialItem[]>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed.materials) && parsed.materials.length) return parsed.materials;
      }
    } catch {}
    return INITIAL_MATERIALS;
  });

  const [activeProjectId, setActiveProjectId] = useState<string>(() => projects[0]?.id ?? "");

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ projects, materials }));
    } catch {}
  }, [projects, materials]);

  useEffect(() => {
    if (!toastMessage) return;
    const t = setTimeout(() => setToastMessage(null), 2800);
    return () => clearTimeout(t);
  }, [toastMessage]);

  const notify = (msg: string) => setToastMessage(msg);

  const createProject: LabContextValue["createProject"] = (input) => {
    const newProj: LabProject = {
      id: \`proj-\${Date.now()}\`,
      title: input.title.trim() || "Novo Projeto Gráfico",
      clientOrLine: input.clientOrLine.trim() || "Geral",
      category: input.category.trim() || "Papelaria Personalizada",
      folder: "Projetos Ativos",
      quantity: Math.max(1, input.quantity || 1),
      materialId: input.materialId ?? materials[0]?.id ?? null,
      status: "aguardando_criacao",
      updatedAt: new Date().toISOString(),
      assets: [],
      context: {
        originalFiles: [],
        derivedFiles: [],
        pageCount: 1,
        dimensionsMm: { width: input.widthMm, height: input.heightMm },
        bleedMm: 3,
        notes: [],
        lastActionSummary: "Projeto criado e sincronizado no núcleo.",
      },
    };
    setProjects((prev) => [newProj, ...prev]);
    setActiveProjectId(newProj.id);
    notify(\`Projeto "\${newProj.title}" criado.\`);
    return newProj;
  };

  const updateProjectStatus = (projectId: string, status: ProductionStatus) => {
    setProjects((prev) =>
      prev.map((p) =>
        p.id === projectId
          ? {
              ...p,
              status,
              updatedAt: new Date().toISOString(),
              context: {
                ...p.context,
                lastActionSummary: \`Status alterado para \${status.replace("_", " ")}.\`,
              },
            }
          : p
      )
    );
    notify("Status de produção atualizado.");
  };

  const activeProject = projects.find((p) => p.id === activeProjectId) ?? projects[0];

  return (
    <LabContext.Provider
      value={{
        activeModule,
        setActiveModule,
        unit,
        setUnit,
        projects,
        activeProjectId,
        activeProject,
        setActiveProjectId,
        materials,
        commandOpen,
        setCommandOpen,
        toastMessage,
        notify,
        createProject,
        updateProjectStatus,
      }}
    >
      {children}
    </LabContext.Provider>
  );
};

export function useLab(): LabContextValue {
  const ctx = useContext(LabContext);
  if (!ctx) throw new Error("useLab deve ser usado dentro de LabProvider");
  return ctx;
}
`,
  "src/components/TopBar.tsx": `import React from "react";
import { Search, Layers } from "lucide-react";
import { useLab } from "../core/store";

export const TopBar: React.FC = () => {
  const { unit, setUnit, projects, activeProject, setActiveProjectId, setCommandOpen } = useLab();

  return (
    <header className="lab-topbar">
      <div className="lab-brand">
        <span className="lab-brand-title">PAPELARIA LAB</span>
        <span className="lab-brand-tag">Prepress &amp; Studio</span>
      </div>

      <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
          <Layers size={14} />
          <select
            aria-label="Projeto ativo"
            className="lab-select"
            style={{ width: 230, padding: "5px 8px" }}
            value={activeProject?.id ?? ""}
            onChange={(e) => setActiveProjectId(e.target.value)}
          >
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.title}
              </option>
            ))}
          </select>
        </div>

        <div style={{ display: "flex", border: "1px solid var(--border-strong)", borderRadius: "var(--radius-md)", overflow: "hidden" }}>
          {(["mm", "cm"] as const).map((u) => (
            <button
              key={u}
              type="button"
              onClick={() => setUnit(u)}
              style={{
                padding: "5px 9px",
                border: "none",
                fontSize: 11.5,
                fontFamily: "var(--font-mono)",
                cursor: "pointer",
                background: unit === u ? "var(--bg-active)" : "transparent",
                color: unit === u ? "var(--text-inverse)" : "var(--text-secondary)",
              }}
            >
              {u}
            </button>
          ))}
        </div>

        <button type="button" className="lab-btn" onClick={() => setCommandOpen(true)}>
          <Search size={14} />
          <span>Comandos</span>
          <span className="lab-mono" style={{ fontSize: 11, opacity: 0.65 }}>
            Ctrl+K
          </span>
        </button>
      </div>
    </header>
  );
};
`,
  "src/components/SideNav.tsx": `import React from "react";
import {
  LayoutDashboard,
  FolderOpen,
  PenTool,
  PackagePlus,
  CalendarRange,
  Grid,
  FileText,
  Sliders,
  Sparkles,
  Calculator,
  Library,
  Kanban,
  History,
} from "lucide-react";
import { LAB_MODULES, useLab } from "../core/store";
import { ModuleId } from "../types/lab";

const ICON_MAP: Record<ModuleId, React.ReactNode> = {
  dashboard: <LayoutDashboard size={15} />,
  projects: <History size={15} />,
  files: <FolderOpen size={15} />,
  editor: <PenTool size={15} />,
  creator: <PackagePlus size={15} />,
  planners: <CalendarRange size={15} />,
  imposition: <Grid size={15} />,
  "pdf-studio": <FileText size={15} />,
  images: <Sliders size={15} />,
  "ai-assistant": <Sparkles size={15} />,
  calculators: <Calculator size={15} />,
  materials: <Library size={15} />,
  production: <Kanban size={15} />,
};

const GROUPS: { key: "principal" | "criacao" | "pre-impressao" | "gestao"; title: string }[] = [
  { key: "principal", title: "Workspace & IA" },
  { key: "criacao", title: "Criação & Editor" },
  { key: "pre-impressao", title: "Pré-Impressão & Cálculo" },
  { key: "gestao", title: "Materiais & Produção" },
];

export const SideNav: React.FC = () => {
  const { activeModule, setActiveModule } = useLab();

  return (
    <aside className="lab-sidebar" aria-label="Navegação principal do PAPELARIA LAB">
      {GROUPS.map((group) => {
        const items = LAB_MODULES.filter((m) => m.group === group.key);
        return (
          <div key={group.key}>
            <div className="lab-nav-group-title">{group.title}</div>
            <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
              {items.map((mod) => {
                const isActive = activeModule === mod.id;
                return (
                  <button
                    key={mod.id}
                    type="button"
                    className={\`lab-nav-btn \${isActive ? "is-active" : ""}\`}
                    onClick={() => setActiveModule(mod.id)}
                  >
                    <span className="lab-nav-left">
                      {ICON_MAP[mod.id]}
                      <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                        {mod.label}
                      </span>
                    </span>
                    <span className="lab-phase-pill">F{mod.phase}</span>
                  </button>
                );
              })}
            </div>
          </div>
        );
      })}
    </aside>
  );
};
`,
  "src/components/CommandPalette.tsx": `import React, { useEffect, useState } from "react";
import { LAB_MODULES, useLab } from "../core/store";

export const CommandPalette: React.FC = () => {
  const { commandOpen, setCommandOpen, setActiveModule } = useLab();
  const [query, setQuery] = useState("");

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setCommandOpen(!commandOpen);
      } else if (e.key === "Escape" && commandOpen) {
        setCommandOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [commandOpen, setCommandOpen]);

  if (!commandOpen) return null;

  const filtered = LAB_MODULES.filter(
    (m) =>
      m.label.toLowerCase().includes(query.toLowerCase()) ||
      m.shortDesc.toLowerCase().includes(query.toLowerCase())
  );

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Busca rápida de ferramentas"
      onClick={() => setCommandOpen(false)}
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(20, 20, 22, 0.35)",
        display: "grid",
        placeItems: "start center",
        paddingTop: 80,
        zIndex: 50,
      }}
    >
      <div
        className="lab-panel"
        style={{ width: "100%", maxWidth: 520, padding: 14 }}
        onClick={(e) => e.stopPropagation()}
      >
        <input
          autoFocus
          type="text"
          className="lab-input"
          placeholder="Ir para módulo ou ferramenta..."
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <div style={{ marginTop: 10, maxHeight: 300, overflowY: "auto", display: "flex", flexDirection: "column", gap: 4 }}>
          {filtered.map((m) => (
            <button
              key={m.id}
              type="button"
              className="lab-nav-btn"
              onClick={() => {
                setActiveModule(m.id);
                setCommandOpen(false);
                setQuery("");
              }}
            >
              <div>
                <div style={{ fontWeight: 600 }}>{m.label}</div>
                <div style={{ fontSize: 11.5, color: "var(--text-muted)" }}>{m.shortDesc}</div>
              </div>
              <span className="lab-mono" style={{ fontSize: 11 }}>
                Fase {m.phase}
              </span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
};
`,
  "src/modules/DashboardModule.tsx": `import React, { useState } from "react";
import { ArrowUpRight, Plus } from "lucide-react";
import { useLab } from "../core/store";
import { calculateSheetImposition, formatMm } from "../core/unitMath";

export const DashboardModule: React.FC = () => {
  const {
    projects,
    materials,
    activeProject,
    unit,
    setActiveModule,
    createProject,
    updateProjectStatus,
  } = useLab();

  const [title, setTitle] = useState("");
  const [category, setCategory] = useState("Etiquetas & Adesivos");
  const [quantity, setQuantity] = useState(50);
  const [widthMm, setWidthMm] = useState(55);
  const [heightMm, setHeightMm] = useState(85);

  const quickCalc = calculateSheetImposition({
    sheetWidthMm: 210,
    sheetHeightMm: 297,
    marginMm: 6,
    itemWidthMm: widthMm,
    itemHeightMm: heightMm,
    bleedMm: 2,
    gapMm: 3,
    quantityNeeded: quantity,
    allowRotation: true,
  });

  const handleQuickCreate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    createProject({
      title,
      clientOrLine: "Estúdio",
      category,
      quantity,
      widthMm,
      heightMm,
    });
    setTitle("");
  };

  return (
    <div className="lab-container">
      <div className="lab-header-row" data-gsap="reveal">
        <div>
          <h1 className="lab-h1">Central Operacional</h1>
          <p className="lab-subtitle">
            Projeto ativo: <strong>{activeProject?.title}</strong> · Dimensão base:{" "}
            <span className="lab-mono">
              {activeProject
                ? \`\${formatMm(activeProject.context.dimensionsMm.width, unit)} × \${formatMm(
                    activeProject.context.dimensionsMm.height,
                    unit
                  )}\`
                : "—"}
            </span>
          </p>
        </div>

        <div style={{ display: "flex", gap: 8 }}>
          <button type="button" className="lab-btn" onClick={() => setActiveModule("imposition")}>
            <span>Imposição Gráfica</span>
            <ArrowUpRight size={14} />
          </button>
          <button type="button" className="lab-btn lab-btn-primary" onClick={() => setActiveModule("editor")}>
            <span>Abrir Editor</span>
            <ArrowUpRight size={14} />
          </button>
        </div>
      </div>

      <div className="lab-grid-4" data-gsap="reveal">
        <div className="lab-panel">
          <div style={{ fontSize: 12, color: "var(--text-muted)" }}>Projetos ativos</div>
          <div className="lab-mono" style={{ fontSize: 24, fontWeight: 600, marginTop: 4 }}>
            {projects.length}
          </div>
        </div>
        <div className="lab-panel">
          <div style={{ fontSize: 12, color: "var(--text-muted)" }}>Materiais cadastrados</div>
          <div className="lab-mono" style={{ fontSize: 24, fontWeight: 600, marginTop: 4 }}>
            {materials.length}
          </div>
        </div>
        <div className="lab-panel">
          <div style={{ fontSize: 12, color: "var(--text-muted)" }}>Aproveitamento rápido (A4)</div>
          <div className="lab-mono" style={{ fontSize: 24, fontWeight: 600, marginTop: 4 }}>
            {quickCalc.itemsPerSheet} un/fl
          </div>
        </div>
        <div className="lab-panel">
          <div style={{ fontSize: 12, color: "var(--text-muted)" }}>Folhas estimadas</div>
          <div className="lab-mono" style={{ fontSize: 24, fontWeight: 600, marginTop: 4 }}>
            {quickCalc.sheetsNeeded} fls
          </div>
        </div>
      </div>

      <div className="lab-grid-2" data-gsap="reveal">
        <form className="lab-panel" onSubmit={handleQuickCreate} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <div style={{ fontWeight: 600 }}>Novo projeto de produção</div>
          <input
            type="text"
            className="lab-input"
            placeholder="Nome do projeto (ex.: Adesivos Redondos 5cm)"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
          <div className="lab-grid-2" style={{ gap: 10 }}>
            <input
              type="text"
              className="lab-input"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              placeholder="Categoria"
            />
            <input
              type="number"
              min={1}
              className="lab-input"
              value={quantity}
              onChange={(e) => setQuantity(Number(e.target.value))}
              placeholder="Quantidade"
            />
          </div>
          <div className="lab-grid-2" style={{ gap: 10 }}>
            <label style={{ fontSize: 12, color: "var(--text-secondary)" }}>
              Largura (mm)
              <input
                type="number"
                min={5}
                className="lab-input"
                value={widthMm}
                onChange={(e) => setWidthMm(Number(e.target.value))}
              />
            </label>
            <label style={{ fontSize: 12, color: "var(--text-secondary)" }}>
              Altura (mm)
              <input
                type="number"
                min={5}
                className="lab-input"
                value={heightMm}
                onChange={(e) => setHeightMm(Number(e.target.value))}
              />
            </label>
          </div>
          <div style={{ fontSize: 12, color: "var(--text-secondary)" }}>
            Simulação em A4 (margem 6 mm, sangria 2 mm, espaço 3 mm):{" "}
            <span className="lab-mono">
              {quickCalc.cols}×{quickCalc.rows} grade · {quickCalc.sheetsNeeded} folhas · {quickCalc.wastePercent}% sobra
            </span>
          </div>
          <div>
            <button type="submit" className="lab-btn lab-btn-primary">
              <Plus size={14} />
              <span>Criar e vincular ao núcleo</span>
            </button>
          </div>
        </form>

        <div className="lab-panel" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <div style={{ fontWeight: 600 }}>Fila de projetos e status</div>
          {projects.map((proj) => (
            <div
              key={proj.id}
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 10,
                padding: "10px 12px",
                borderRadius: "var(--radius-md)",
                background: "var(--bg-surface)",
                border: "1px solid var(--border-subtle)",
              }}
            >
              <div>
                <div style={{ fontWeight: 600 }}>{proj.title}</div>
                <div style={{ fontSize: 12, color: "var(--text-muted)" }}>
                  {proj.category} · <span className="lab-mono">{proj.quantity} un</span>
                </div>
              </div>
              <select
                aria-label={\`Status de \${proj.title}\`}
                className="lab-select"
                style={{ width: 175 }}
                value={proj.status}
                onChange={(e) =>
                  updateProjectStatus(proj.id, e.target.value as typeof proj.status)
                }
              >
                <option value="aguardando_criacao">Aguardando criação</option>
                <option value="em_edicao">Em edição</option>
                <option value="aguardando_aprovacao">Aguardando aprovação</option>
                <option value="pronto_impressao">Pronto para impressão</option>
                <option value="em_producao">Em produção</option>
                <option value="finalizado">Finalizado</option>
              </select>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
`,
  "src/modules/ModulePlaceholder.tsx": `import React from "react";
import { LAB_MODULES, useLab } from "../core/store";
import { ModuleId } from "../types/lab";

export const ModulePlaceholder: React.FC<{ moduleId: ModuleId }> = ({ moduleId }) => {
  const { setActiveModule, activeProject } = useLab();
  const meta = LAB_MODULES.find((m) => m.id === moduleId);

  return (
    <div className="lab-container">
      <div className="lab-header-row" data-gsap="reveal">
        <div>
          <h1 className="lab-h1">{meta?.label ?? "Módulo"}</h1>
          <p className="lab-subtitle">{meta?.shortDesc}</p>
        </div>
        <button type="button" className="lab-btn" onClick={() => setActiveModule("dashboard")}>
          Voltar ao Dashboard
        </button>
      </div>

      <div className="lab-panel" data-gsap="reveal">
        <div className="lab-mono" style={{ fontSize: 11, color: "var(--accent-primary)" }}>
          FASE {meta?.phase} · CONECTADO AO NÚCLEO DO PROJETO
        </div>
        <h2 style={{ margin: "8px 0 6px", fontSize: 18 }}>
          Pronto para implementação funcional da Fase {meta?.phase}
        </h2>
        <p style={{ margin: 0, color: "var(--text-secondary)", maxWidth: 680 }}>
          Este módulo já está registrado na navegação, no menu de comandos (<span className="lab-mono">Ctrl+K</span>)
          e conectado ao projeto ativo (<strong>{activeProject?.title}</strong>).
        </p>
      </div>
    </div>
  );
};
`,
  "src/App.tsx": `import React, { useEffect, useRef } from "react";
import { LabProvider, useLab } from "./core/store";
import { TopBar } from "./components/TopBar";
import { SideNav } from "./components/SideNav";
import { CommandPalette } from "./components/CommandPalette";
import { DashboardModule } from "./modules/DashboardModule";
import { ModulePlaceholder } from "./modules/ModulePlaceholder";
import { animateModuleEntrance, createLabContext } from "./motion/gsapEngine";

const WorkspaceShell: React.FC = () => {
  const { activeModule, toastMessage } = useLab();
  const mainRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const el = mainRef.current;
    if (!el) return;
    const ctx = createLabContext(el, () => {
      animateModuleEntrance(el);
    });
    return () => ctx?.revert();
  }, [activeModule]);

  return (
    <div className="lab-shell">
      <TopBar />
      <div className="lab-body">
        <SideNav />
        <main ref={mainRef} className="lab-main">
          {activeModule === "dashboard" ? (
            <DashboardModule />
          ) : (
            <ModulePlaceholder moduleId={activeModule} />
          )}
        </main>
      </div>
      <CommandPalette />
      {toastMessage && (
        <div role="status" className="lab-toast">
          {toastMessage}
        </div>
      )}
    </div>
  );
};

export const App: React.FC = () => (
  <LabProvider>
    <WorkspaceShell />
  </LabProvider>
);

export default App;
`,
  "src/main.tsx": `import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import "./styles/tokens.css";
import "./styles/global.css";

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
`,
};

for (const [relPath, content] of Object.entries(files)) {
  const fullPath = path.join(process.cwd(), relPath);
  fs.mkdirSync(path.dirname(fullPath), { recursive: true });
  fs.writeFileSync(fullPath, content, "utf8");
}

console.log("PAPELARIA LAB: estrutura da Fase 1 e Fase 2 criada com sucesso!");