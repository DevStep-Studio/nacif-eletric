import { useNavigate } from "react-router-dom";
import { CheckCircle2, Lock, Sparkles, ArrowRight, Eye } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { getPreviewModuleConfig } from "@/hooks/useModuleAccess";

export default function ModuleUpgradeModal({
  open,
  onOpenChange,
  moduleKey = "",
  moduleTitle = "",
  attemptedAction = "",
}) {
  const navigate = useNavigate();
  const config = getPreviewModuleConfig(moduleKey);
  const heading = moduleTitle
    ? config.unlockHeading || `Desbloqueie ${moduleTitle}`
    : config.unlockHeading;

  const handleStartTrial = () => {
    onOpenChange?.(false);
    navigate("/subscription?trial=1&highlight=completo");
  };

  const handleViewPlans = () => {
    onOpenChange?.(false);
    navigate("/subscription#compare-plans");
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        data-preview-allow="true"
        className="max-w-[500px] overflow-hidden rounded-2xl border border-[#BCEFE0] bg-white p-0 shadow-[0_24px_64px_rgba(6,78,59,0.18)]"
      >
        {/* Top Accent Header */}
        <div className="border-b border-[#D1F5E8] bg-gradient-to-br from-[#E6FBF3] via-[#F2FDF9] to-white px-6 pt-6 pb-5">
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[#9CE5CB] bg-white px-2.5 py-1 text-[11px] font-extrabold text-[#006F51] shadow-2xs">
              <Lock className="h-3 w-3 text-[#009B72]" />
              Recurso exclusivo de assinantes
            </span>
            <span className="inline-flex items-center gap-1 rounded-full bg-[#DDFCF0] px-2.5 py-1 text-[11px] font-bold text-[#006F51]">
              <Eye className="h-3 w-3" />
              Modo Visualização
            </span>
          </div>

          <DialogHeader className="space-y-1.5 text-left">
            <DialogTitle className="text-xl font-extrabold tracking-tight text-[#101828]">
              {heading}
            </DialogTitle>
            <DialogDescription className="text-xs leading-relaxed font-medium text-[#475569]">
              {config.subtitle}
            </DialogDescription>
          </DialogHeader>

          {attemptedAction && (
            <div className="mt-3.5 flex items-center gap-2 rounded-xl border border-[#A7ECCF] bg-white/90 px-3 py-2 text-xs font-semibold text-[#065F46]">
              <Sparkles className="h-3.5 w-3.5 shrink-0 text-[#00A86B]" />
              <span className="truncate">
                Ação selecionada: <strong className="font-extrabold">{attemptedAction}</strong>
              </span>
            </div>
          )}
        </div>

        {/* Benefits & CTAs */}
        <div className="space-y-5 px-6 py-5">
          <div className="space-y-2.5">
            <p className="text-[11px] font-extrabold uppercase tracking-wider text-[#64748B]">
              O que você libera ao ativar seu plano
            </p>
            <ul className="space-y-2.5">
              {config.benefits.map((benefit, idx) => (
                <li
                  key={idx}
                  className="flex items-start gap-2.5 rounded-xl border border-[#E5EBF1] bg-[#F8FAFC] p-3 text-xs leading-relaxed font-medium text-[#1E293B]"
                >
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#009B72]" />
                  <span>{benefit}</span>
                </li>
              ))}
            </ul>
          </div>

          <div className="flex flex-col gap-2.5 pt-1 sm:flex-row">
            <Button
              type="button"
              data-preview-allow="true"
              onClick={handleStartTrial}
              className="h-11 flex-1 rounded-xl bg-[#006F51] px-4 text-xs font-extrabold text-white shadow-sm transition hover:bg-[#005A42]"
            >
              <Sparkles className="mr-1.5 h-4 w-4 text-[#6EE7B7]" />
              Testar Completo por 7 dias
              <ArrowRight className="ml-1.5 h-3.5 w-3.5" />
            </Button>

            <Button
              type="button"
              variant="outline"
              data-preview-allow="true"
              onClick={handleViewPlans}
              className="h-11 rounded-xl border-[#BCEFE0] bg-[#F2FDF9] px-4 text-xs font-extrabold text-[#006F51] transition hover:border-[#009B72] hover:bg-[#DDFCF0]"
            >
              Ver planos disponíveis
            </Button>
          </div>

          <p className="text-center text-[11px] font-medium text-[#64748B]">
            Continue explorando livremente em Modo Visualização ou ative o teste de 7 dias para criar, salvar e exportar seus projetos.
          </p>
        </div>
      </DialogContent>
    </Dialog>
  );
}
