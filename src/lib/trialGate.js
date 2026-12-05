/**
 * Gate do período de teste (trial de 7 dias).
 * Durante o trial tudo fica liberado, EXCETO:
 *  (a) download/exportação de PDFs (relatórios, propostas, pranchas, memorial, orçamento PDF/CSV);
 *  (b) visualização de valores monetários de orçamentos.
 * Assinantes pagos e admins veem tudo. Usuários sem acesso mantêm o modo preview atual.
 *
 * Módulo sem React para poder ser chamado também por libs de exportação (defesa em profundidade).
 */
import { resolveEffectiveSubscription } from "./subscriptionPlans.js";

export const TRIAL_UNLOCK_EVENT = "nacif:trial-unlock-request";
export const TRIAL_EXPORT_LOCKED_CODE = "TRIAL_EXPORT_LOCKED";

let gateState = { limited: false, trialEndDate: null };

export function computeTrialLimited(user) {
  if (!user) return false;
  const sub = resolveEffectiveSubscription(user);
  return Boolean(sub.hasActiveTrial && !sub.hasPaidSubscription && !sub.isAdmin);
}

export function getTrialDaysRemaining(trialEndDate) {
  const end = Date.parse(trialEndDate || "");
  if (!Number.isFinite(end)) return null;
  return Math.max(0, Math.ceil((end - Date.now()) / 86400000));
}

export function setTrialGateState(next = {}) {
  gateState = { ...gateState, ...next };
}

export function isTrialExportLocked() {
  return Boolean(gateState.limited);
}

/** Abre o modal de conversão (montado globalmente em App.jsx). */
export function requestTrialUnlock(detail = {}) {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(TRIAL_UNLOCK_EVENT, { detail: { reason: "export", ...detail } }));
}

/**
 * Retorna true se a exportação pode prosseguir. Se o usuário está em trial,
 * abre o modal de conversão e retorna false (não gerar o arquivo).
 */
export function guardTrialExport(label = "", extra = {}) {
  if (!isTrialExportLocked()) return true;
  requestTrialUnlock({ reason: "export", label, ...extra });
  return false;
}
