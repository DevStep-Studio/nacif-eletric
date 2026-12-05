import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { CheckCircle2, Clock, FileDown, Lock } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useAuth } from "@/lib/AuthContext";
import { formatPlanPrice, getPlanByCode } from "@/lib/subscriptionPlans";
import { TRIAL_UNLOCK_EVENT, computeTrialLimited, getTrialDaysRemaining, setTrialGateState } from "@/lib/trialGate";

/**
 * Sincroniza o estado do trial com o gate global e exibe o modal de conversão
 * sempre que uma exportação/valor bloqueado é solicitado. Montado uma vez em App.jsx.
 */
export default function TrialConversionModal() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [detail, setDetail] = useState({});

  const limited = computeTrialLimited(user);
  const daysRemaining = getTrialDaysRemaining(user?.trial_end_date);

  useEffect(() => {
    setTrialGateState({ limited, trialEndDate: user?.trial_end_date || null });
  }, [limited, user?.trial_end_date]);

  useEffect(() => {
    const handler = (event) => {
      setDetail(event?.detail || {});
      setOpen(true);
    };
    window.addEventListener(TRIAL_UNLOCK_EVENT, handler);
    return () => window.removeEventListener(TRIAL_UNLOCK_EVENT, handler);
  }, []);

  const plan = getPlanByCode("completo");
  const priceLabel = plan ? `${formatPlanPrice(plan, "monthly")}/mês` : "";
  const isValues = detail.reason === "values";
  const projectName = detail.projectName ? String(detail.projectName) : "";
  const itemCount = Number(detail.itemCount || 0);

  const headline = isValues ? "Seu orçamento está pronto" : detail.label ? `${detail.label} pronto para baixar` : "Seu documento está pronto";
  const built = [
    projectName ? `Projeto: ${projectName}` : null,
    itemCount > 0 ? `${itemCount} ${itemCount === 1 ? "item" : "itens"} levantados` : null,
  ].filter(Boolean);

  const handleSubscribe = () => {
    setOpen(false);
    navigate("/subscription?highlight=completo");
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent
        data-preview-allow="true"
        className="max-w-[440px] rounded-2xl border border-[#E5EBF1] bg-white p-0 shadow-sm"
      >
        <div className="p-6">
          <div className="mb-4 flex h-10 w-10 items-center justify-center rounded-xl bg-[#DDFCF0] text-[#006F51]">
            {isValues ? <Lock className="h-5 w-5" /> : <FileDown className="h-5 w-5" />}
          </div>
          <DialogHeader className="space-y-2 text-left">
            <DialogTitle className="text-xl font-semibold text-[#031923]">{headline}</DialogTitle>
            <DialogDescription className="text-sm leading-relaxed text-slate-600">
              {isValues
                ? "No período de teste você monta o orçamento completo. Os valores ficam visíveis ao assinar."
                : "No período de teste tudo funciona. O download de PDFs e exportações é liberado com a assinatura."}
            </DialogDescription>
          </DialogHeader>

          {built.length > 0 && (
            <ul className="mt-4 space-y-1.5 rounded-xl border border-[#E5EBF1] p-3 text-sm text-[#031923]">
              {built.map((line) => (
                <li key={line} className="flex items-center gap-2">
                  <CheckCircle2 className="h-4 w-4 text-[#00D98A]" />
                  {line}
                </li>
              ))}
            </ul>
          )}

          <div className="mt-4 flex items-center justify-between rounded-xl border border-[#E5EBF1] px-3 py-2.5 text-sm">
            <span className="flex items-center gap-2 text-slate-600">
              <Clock className="h-4 w-4 text-[#006F51]" />
              {daysRemaining === null
                ? "Teste gratuito ativo"
                : daysRemaining <= 1
                  ? "Último dia de teste"
                  : `${daysRemaining} dias restantes de teste`}
            </span>
            {priceLabel && <span className="font-semibold text-[#031923]">{priceLabel}</span>}
          </div>

          <div className="mt-5 flex flex-col gap-2">
            <button
              type="button"
              data-preview-allow="true"
              onClick={handleSubscribe}
              className="h-11 w-full rounded-xl bg-[#00D98A] text-sm font-semibold text-[#031923] transition-colors hover:bg-[#00C47C]"
            >
              Assinar e liberar PDFs e valores
            </button>
            <button
              type="button"
              data-preview-allow="true"
              onClick={() => setOpen(false)}
              className="h-10 w-full rounded-xl text-sm font-medium text-[#006F51] hover:bg-[#DDFCF0]"
            >
              Continuar explorando
            </button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
