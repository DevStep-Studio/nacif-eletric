import { useCallback, useMemo } from "react";
import { useAuth } from "@/lib/AuthContext";
import { computeTrialLimited, getTrialDaysRemaining, requestTrialUnlock } from "@/lib/trialGate";

/**
 * Restrições do trial: bloqueia exportação de PDFs e oculta valores monetários.
 * isTrialLimited = hasActiveTrial && !hasPaidSubscription && !isAdmin
 */
export function useTrialRestrictions() {
  const { user } = useAuth();
  const isTrialLimited = useMemo(() => computeTrialLimited(user), [user]);
  const daysRemaining = useMemo(() => getTrialDaysRemaining(user?.trial_end_date), [user]);

  const openConversion = useCallback((detail = {}) => requestTrialUnlock(detail), []);

  const guardExport = useCallback(
    (label = "", extra = {}) => {
      if (!isTrialLimited) return true;
      requestTrialUnlock({ reason: "export", label, ...extra });
      return false;
    },
    [isTrialLimited]
  );

  const revealValues = useCallback(
    (extra = {}) => requestTrialUnlock({ reason: "values", ...extra }),
    []
  );

  return {
    isTrialLimited,
    canExport: !isTrialLimited,
    canSeeValues: !isTrialLimited,
    daysRemaining,
    guardExport,
    revealValues,
    openConversion,
  };
}

export default useTrialRestrictions;
