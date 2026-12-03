import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  ArrowRight,
  Building2,
  Check,
  Compass,
  Factory,
  FileSpreadsheet,
  GitBranch,
  GraduationCap,
  HardHat,
  Home,
  LayoutGrid,
  Loader2,
  Plus,
  Sparkles,
  Sun,
  User,
  Wrench,
  Zap,
} from "lucide-react";
import { backend } from "@/api/backendClient";
import { normalizeProfession } from "@/lib/professionalAccess";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import brandMarkEnergy from "@/assets/brand-mark-principal.png";

const PROFILES = [
  { id: "engineer", profession: "engenheiro", label: "Engenheiro eletricista", icon: HardHat },
  { id: "designer", profession: "projetista", label: "Projetista", icon: Compass },
  { id: "architect", profession: "arquiteto", label: "Arquiteto / Urbanista", icon: Compass },
  { id: "technician", profession: "eletricista", label: "Técnico / Eletricista", icon: Wrench },
  { id: "company", profession: "engenheiro", label: "Empresa de Engenharia / Instalação", icon: Building2 },
  { id: "student", profession: "estudante", label: "Estudante", icon: GraduationCap },
  { id: "other", profession: "projetista", label: "Outro", icon: User },
];

const mapProfessionToOnboardingProfile = (value) => {
  const norm = normalizeProfession(value);
  if (norm === "arquiteto") return "architect";
  if (norm === "projetista") return "designer";
  if (norm === "eletricista" || norm === "tecnico") return "technician";
  if (norm === "estudante") return "student";
  return "engineer";
};

const mapProfileToProfession = (profileId) => {
  const found = PROFILES.find((item) => item.id === profileId);
  return found?.profession || "projetista";
};

const GOALS = [
  {
    id: "solar_project",
    label: "Montar um Projeto Solar",
    desc: "Demarcar telhado no satélite, posicionar módulos, obstáculos e dimensionar inversor",
    icon: Sun,
    target: "/solar-project",
  },
  {
    id: "electrical_plant",
    label: "Montar uma Planta Elétrica",
    desc: "Desenhar planta baixa, pontos TUG/TUE, iluminação e rotas de eletrodutos (NBR 5410)",
    icon: Compass,
    target: "/planta-ia",
  },
  {
    id: "electrical_panel",
    label: "Montar um Quadro Elétrico DIN",
    desc: "Organizar disjuntores, IDR, DPS, barramentos e roteamento de fiação",
    icon: LayoutGrid,
    target: "/panel-generator",
  },
  {
    id: "new_project",
    label: "Criar um novo projeto completo",
    desc: "Cadastrar cliente, obra e iniciar fluxo guiado do zero",
    icon: Plus,
    target: "/projects/new",
  },
  {
    id: "explore",
    label: "Explorar o painel geral",
    desc: "Conhecer o Dashboard, ferramentas técnicas e capacitação",
    icon: Home,
    target: "/",
  },
];

const PROJECT_TYPES = [
  { id: "residential", label: "Residencial", desc: "Casas unifamiliares e apartamentos", icon: Home },
  { id: "commercial", label: "Comercial", desc: "Salas, lojas e escritórios", icon: Building2 },
  { id: "industrial", label: "Industrial", desc: "Galpões e indústrias de pequeno/médio porte", icon: Factory },
  { id: "condo", label: "Condomínios", desc: "Edifícios e loteamentos", icon: Building2 },
];

const BUTTON_GUIDE_ITEMS = [
  {
    icon: Compass,
    title: "Planta Elétrica",
    area: "Elétrico",
    desc: "Importe ou desenhe plantas baixas, posicione tomadas, iluminação, comandos e eletrodutos.",
  },
  {
    icon: LayoutGrid,
    title: "Quadro Elétrico",
    area: "Elétrico",
    desc: "Monte trilhos DIN com disjuntores, DR, DPS, barramentos pente e fiação ortogonal automática.",
  },
  {
    icon: Sun,
    title: "Projeto Solar",
    area: "Solar",
    desc: "Mapeie telhados por satélite limpo, posicione módulos, arraste obstáculos e calcule geração.",
  },
  {
    icon: GitBranch,
    title: "Diagrama Unifilar",
    area: "Elétrico",
    desc: "Visualize e ajuste automaticamente o diagrama unifilar e trifilar dos circuitos.",
  },
  {
    icon: FileSpreadsheet,
    title: "Orçamento e Relatórios PDF",
    area: "Comercial",
    desc: "Gere propostas com sua logo e cor, lista de materiais (BOM) e memoriais executivos.",
  },
  {
    icon: GraduationCap,
    title: "Treinamentos e Cursos PDF",
    area: "Capacitação",
    desc: "Estude normas ABNT NBR 5410 e NBR 16690 com simulados avaliativos e apostilas.",
  },
];

const TOTAL_STEPS = 6;

export default function OnboardingModal({ user, open, onComplete, initialStep = 1 }) {
  const navigate = useNavigate();
  const [step, setStep] = useState(initialStep);
  const [profile, setProfile] = useState(() => mapProfessionToOnboardingProfile(user?.profession || user?.profissao));
  const [goal, setGoal] = useState("solar_project");
  const [projectType, setProjectType] = useState("residential");
  const [mode, setMode] = useState("guided"); // "guided" | "free"
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) {
      setStep(initialStep || 1);
    }
  }, [open, initialStep]);

  useEffect(() => {
    if (user?.profession || user?.profissao) {
      setProfile(mapProfessionToOnboardingProfile(user.profession || user.profissao));
    }
  }, [user?.profession, user?.profissao]);

  const handleDismiss = async () => {
    onComplete?.();
    if (user?.onboarding_completed === true) return;
    try {
      await backend.auth.updateMe({
        onboarding_completed: true,
      });
      window.dispatchEvent(new Event("voltai:user-updated"));
    } catch (err) {
      console.error("Erro ao dispensar onboarding:", err);
    }
  };

  const handleFinish = async () => {
    setSaving(true);
    try {
      const selectedGoalObj = GOALS.find((g) => g.id === goal);
      const targetUrl = selectedGoalObj?.target || "/";
      const selectedProfession = mapProfileToProfession(profile);

      await backend.auth.updateMe({
        onboarding_completed: true,
        profession: selectedProfession,
        profissao: selectedProfession,
        onboarding_profile: profile,
        onboarding_goal: goal,
        onboarding_project_type: projectType,
        onboarding_mode: mode,
        guided_mode: mode === "guided",
      });

      window.dispatchEvent(new Event("voltai:user-updated"));
      onComplete?.();
      if (initialStep === 1) {
        navigate(targetUrl);
      }
    } catch (err) {
      console.error("Erro ao salvar onboarding:", err);
      onComplete?.();
      if (initialStep === 1) {
        navigate("/");
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(isOpen) => { if (!isOpen) handleDismiss(); }}>
      <DialogContent
        closeOnClick={handleDismiss}
        closeClassName="right-3.5 top-3.5 h-8 w-8 flex items-center justify-center rounded-full bg-slate-100 hover:bg-slate-200 text-slate-600 hover:text-slate-900 border border-slate-200/80 transition-all shadow-sm"
        className="max-w-xl max-h-[90vh] overflow-y-auto rounded-[16px] border-[#E4E7EC] bg-white p-0 shadow-2xl sm:max-w-xl"
      >
        {/* Barra de Progresso Superior do Onboarding */}
        <div className="h-1.5 w-full bg-[#EAECF0]">
          <div
            className="h-full bg-[#00d8b8] transition-all duration-300"
            style={{ width: `${(step / TOTAL_STEPS) * 100}%` }}
          />
        </div>

        <div className="p-6 sm:p-8">
          {/* TELA 1: Boas-vindas */}
          {step === 1 && (
            <div className="text-center py-4 space-y-4">
              <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-[#E8FCF8] p-3 shadow-sm ring-1 ring-[#00d8b8]/30">
                <img src={brandMarkEnergy} alt="NACIF Energy" className="h-10 w-10 object-contain" />
              </div>
              <div className="space-y-1">
                <h2 className="text-2xl font-black text-[#101828]">
                  Bem-vindo ao NACIF Energy
                </h2>
                <p className="text-sm font-medium text-[#667085] max-w-md mx-auto">
                  Vamos configurar seu perfil profissional, escolher o que montar primeiro e apresentar os botões principais. Leva menos de 1 minuto.
                </p>
              </div>

              <div className="pt-4">
                <Button
                  type="button"
                  onClick={() => setStep(2)}
                  className="h-11 rounded-xl bg-[#00d8b8] px-8 text-sm font-black text-slate-950 hover:bg-[#00d8b8]/90 shadow-md"
                >
                  Começar
                  <ArrowRight className="ml-2 h-4 w-4" />
                </Button>
              </div>
            </div>
          )}

          {/* TELA 2: Perfil Profissional (migrado do cadastro para o onboarding) */}
          {step === 2 && (
            <div className="space-y-5">
              <div>
                <p className="text-xs font-black uppercase tracking-wider text-[#006F51]">Etapa 1 de 5 · Perfil Profissional</p>
                <h3 className="text-xl font-black text-[#101828] mt-1">Qual é a sua área de atuação profissional?</h3>
                <p className="text-xs font-medium text-[#667085] mt-0.5">Usamos sua profissão para personalizar o painel, atalhos e referências técnicas.</p>
              </div>

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {PROFILES.map((p) => {
                  const Icon = p.icon;
                  const isSelected = profile === p.id;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => setProfile(p.id)}
                      className={`flex items-center gap-3 rounded-xl border p-3 text-left transition ${
                        isSelected
                          ? "border-[#00d8b8] bg-[#E8FCF8] text-[#0f4f49] ring-2 ring-[#00d8b8]/30 font-bold"
                          : "border-[#EAECF0] bg-white text-[#344054] hover:bg-[#F9FAFB]"
                      }`}
                    >
                      <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${isSelected ? "bg-[#00d8b8] text-slate-950" : "bg-[#F2F4F7] text-[#475467]"}`}>
                        <Icon className="h-4 w-4" />
                      </span>
                      <span className="text-xs font-bold leading-tight">{p.label}</span>
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center justify-between pt-3 border-t border-[#EAECF0]">
                <button type="button" onClick={() => setStep(1)} className="text-xs font-bold text-[#667085] hover:text-[#101828]">
                  Voltar
                </button>
                <Button type="button" onClick={() => setStep(3)} className="h-10 rounded-xl bg-[#00d8b8] text-xs font-black text-slate-950 hover:bg-[#00d8b8]/90">
                  Próximo
                  <ArrowRight className="ml-1.5 h-3.5 w-3.5" />
                </Button>
              </div>
            </div>
          )}

          {/* TELA 3: O que você deseja montar primeiro? */}
          {step === 3 && (
            <div className="space-y-5">
              <div>
                <p className="text-xs font-black uppercase tracking-wider text-[#006F51]">Etapa 2 de 5</p>
                <h3 className="text-xl font-black text-[#101828] mt-1">O que você deseja montar primeiro?</h3>
                <p className="text-xs font-medium text-[#667085] mt-0.5">Escolha o módulo inicial para abrir automaticamente assim que concluir.</p>
              </div>

              <div className="space-y-2">
                {GOALS.map((g) => {
                  const Icon = g.icon;
                  const isSelected = goal === g.id;
                  return (
                    <button
                      key={g.id}
                      type="button"
                      onClick={() => setGoal(g.id)}
                      className={`w-full flex items-center justify-between gap-3 rounded-xl border p-3.5 text-left transition ${
                        isSelected
                          ? "border-[#00d8b8] bg-[#E8FCF8] text-[#0f4f49] ring-2 ring-[#00d8b8]/30"
                          : "border-[#EAECF0] bg-white text-[#344054] hover:bg-[#F9FAFB]"
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${isSelected ? "bg-[#00d8b8] text-slate-950" : "bg-[#F2F4F7] text-[#475467]"}`}>
                          <Icon className="h-4 w-4" />
                        </span>
                        <div className="min-w-0">
                          <p className="truncate text-xs font-extrabold text-[#101828]">{g.label}</p>
                          <p className="text-[11px] font-medium text-[#667085] leading-snug">{g.desc}</p>
                        </div>
                      </div>
                      {isSelected && <Check className="h-4 w-4 shrink-0 text-[#006F51] stroke-[3]" />}
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center justify-between pt-3 border-t border-[#EAECF0]">
                <button type="button" onClick={() => setStep(2)} className="text-xs font-bold text-[#667085] hover:text-[#101828]">
                  Voltar
                </button>
                <Button type="button" onClick={() => setStep(4)} className="h-10 rounded-xl bg-[#00d8b8] text-xs font-black text-slate-950 hover:bg-[#00d8b8]/90">
                  Próximo
                  <ArrowRight className="ml-1.5 h-3.5 w-3.5" />
                </Button>
              </div>
            </div>
          )}

          {/* TELA 4: Tipo de Projeto */}
          {step === 4 && (
            <div className="space-y-5">
              <div>
                <p className="text-xs font-black uppercase tracking-wider text-[#006F51]">Etapa 3 de 5</p>
                <h3 className="text-xl font-black text-[#101828] mt-1">Que tipo de obra você mais desenvolve?</h3>
                <p className="text-xs font-medium text-[#667085] mt-0.5">Isso ajuda a sugerir padrões e tabelas NBR adequadas.</p>
              </div>

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {PROJECT_TYPES.map((pt) => {
                  const Icon = pt.icon;
                  const isSelected = projectType === pt.id;
                  return (
                    <button
                      key={pt.id}
                      type="button"
                      onClick={() => setProjectType(pt.id)}
                      className={`flex items-start gap-3 rounded-xl border p-3.5 text-left transition ${
                        isSelected
                          ? "border-[#00d8b8] bg-[#E8FCF8] text-[#0f4f49] ring-2 ring-[#00d8b8]/30"
                          : "border-[#EAECF0] bg-white text-[#344054] hover:bg-[#F9FAFB]"
                      }`}
                    >
                      <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${isSelected ? "bg-[#00d8b8] text-slate-950" : "bg-[#F2F4F7] text-[#475467]"}`}>
                        <Icon className="h-4 w-4" />
                      </span>
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-[#101828]">{pt.label}</p>
                        <p className="text-[11px] font-medium text-[#667085] leading-tight mt-0.5">{pt.desc}</p>
                      </div>
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center justify-between pt-3 border-t border-[#EAECF0]">
                <button type="button" onClick={() => setStep(3)} className="text-xs font-bold text-[#667085] hover:text-[#101828]">
                  Voltar
                </button>
                <Button type="button" onClick={() => setStep(5)} className="h-10 rounded-xl bg-[#00d8b8] text-xs font-black text-slate-950 hover:bg-[#00d8b8]/90">
                  Próximo
                  <ArrowRight className="ml-1.5 h-3.5 w-3.5" />
                </Button>
              </div>
            </div>
          )}

          {/* TELA 5: Apresentação dos botões principais */}
          {step === 5 && (
            <div className="space-y-5">
              <div>
                <p className="text-xs font-black uppercase tracking-wider text-[#006F51]">Etapa 4 de 5 · Guia Rápido</p>
                <h3 className="text-xl font-black text-[#101828] mt-1">Apresentação dos botões e ferramentas</h3>
                <p className="text-xs font-medium text-[#667085] mt-0.5">Conheça onde fica cada botão no menu lateral para começar sem dúvidas.</p>
              </div>

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                {BUTTON_GUIDE_ITEMS.map((item) => {
                  const Icon = item.icon;
                  return (
                    <div
                      key={item.title}
                      className="flex items-start gap-3 rounded-xl border border-[#EAECF0] bg-[#F8FAFC] p-3"
                    >
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#DDFCF0] text-[#006F51]">
                        <Icon className="h-4 w-4" />
                      </span>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <p className="text-xs font-extrabold text-[#101828]">{item.title}</p>
                          <span className="rounded bg-white border border-[#E5EBF1] px-1.5 py-0.2 text-[9px] font-bold uppercase text-[#64748B]">
                            {item.area}
                          </span>
                        </div>
                        <p className="mt-0.5 text-[11px] font-medium leading-snug text-[#64748B]">
                          {item.desc}
                        </p>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="flex items-center justify-between pt-3 border-t border-[#EAECF0]">
                <button
                  type="button"
                  onClick={() => (initialStep === 5 ? handleDismiss() : setStep(4))}
                  className="text-xs font-bold text-[#667085] hover:text-[#101828]"
                >
                  {initialStep === 5 ? "Fechar" : "Voltar"}
                </button>
                {initialStep === 5 ? (
                  <Button
                    type="button"
                    onClick={handleDismiss}
                    className="h-10 rounded-xl bg-[#00D98A] text-xs font-bold text-[#031923] hover:bg-[#00C47C] px-6"
                  >
                    <Check className="mr-1.5 h-4 w-4 stroke-[3]" />
                    Entendi
                  </Button>
                ) : (
                  <Button type="button" onClick={() => setStep(6)} className="h-10 rounded-xl bg-[#00d8b8] text-xs font-black text-slate-950 hover:bg-[#00d8b8]/90">
                    Próximo
                    <ArrowRight className="ml-1.5 h-3.5 w-3.5" />
                  </Button>
                )}
              </div>
            </div>
          )}

          {/* TELA 6: Modo Guiado vs Livre */}
          {step === 6 && (
            <div className="space-y-5">
              <div>
                <p className="text-xs font-black uppercase tracking-wider text-[#006F51]">Etapa 5 de 5</p>
                <h3 className="text-xl font-black text-[#101828] mt-1">Como prefere utilizar o sistema?</h3>
                <p className="text-xs font-medium text-[#667085] mt-0.5">Você poderá alterar essa preferência a qualquer momento nas configurações.</p>
              </div>

              <div className="space-y-3">
                <button
                  type="button"
                  onClick={() => setMode("guided")}
                  className={`w-full flex items-start gap-3.5 rounded-xl border p-4 text-left transition ${
                    mode === "guided"
                      ? "border-[#00d8b8] bg-[#E8FCF8] text-[#0f4f49] ring-2 ring-[#00d8b8]/30"
                      : "border-[#EAECF0] bg-white text-[#344054] hover:bg-[#F9FAFB]"
                  }`}
                >
                  <span className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 ${mode === "guided" ? "border-[#00d8b8] bg-[#00d8b8]" : "border-[#D0D5DD]"}`}>
                    {mode === "guided" && <span className="h-2 w-2 rounded-full bg-slate-950" />}
                  </span>
                  <div>
                    <p className="text-sm font-black text-[#101828] flex items-center gap-1.5">
                      <Sparkles className="h-4 w-4 text-[#006F51]" /> Modo Guiado (Recomendado)
                    </p>
                    <p className="mt-1 text-xs font-medium text-[#667085] leading-relaxed">
                      O Nacif mostra visualmente a sequência lógica do projeto e recomenda o próximo passo em cada etapa (Planta → Pontos → Circuitos → Quadro → Diagrama).
                    </p>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setMode("free")}
                  className={`w-full flex items-start gap-3.5 rounded-xl border p-4 text-left transition ${
                    mode === "free"
                      ? "border-[#00d8b8] bg-[#E8FCF8] text-[#0f4f49] ring-2 ring-[#00d8b8]/30"
                      : "border-[#EAECF0] bg-white text-[#344054] hover:bg-[#F9FAFB]"
                  }`}
                >
                  <span className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 ${mode === "free" ? "border-[#00d8b8] bg-[#00d8b8]" : "border-[#D0D5DD]"}`}>
                    {mode === "free" && <span className="h-2 w-2 rounded-full bg-slate-950" />}
                  </span>
                  <div>
                    <p className="text-sm font-black text-[#101828] flex items-center gap-1.5">
                      <Zap className="h-4 w-4 text-[#64748B]" /> Modo Livre
                    </p>
                    <p className="mt-1 text-xs font-medium text-[#667085] leading-relaxed">
                      Tenho experiência e desejo navegar livremente entre todas as ferramentas sem sugestões contextuais de fluxo.
                    </p>
                  </div>
                </button>
              </div>

              <div className="flex items-center justify-between pt-3 border-t border-[#EAECF0]">
                <button type="button" onClick={() => setStep(5)} className="text-xs font-bold text-[#667085] hover:text-[#101828]">
                  Voltar
                </button>
                <Button
                  type="button"
                  onClick={handleFinish}
                  disabled={saving}
                  className="h-10 rounded-xl bg-[#00D98A] text-xs font-bold text-[#031923] hover:bg-[#00C47C] shadow-xs px-6"
                >
                  {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Check className="mr-1.5 h-4 w-4 stroke-[3]" />}
                  Concluir e Acessar
                </Button>
              </div>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
