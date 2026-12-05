import React, { useEffect, useState } from "react";
import brandLogo from "@/assets/brand-logo-principal.png";
import { cn } from "@/lib/utils";

const TIMEOUT_MS = 15000;

/**
 * Loader oficial: logo Nacif centralizado em fundo sólido, pulso lento.
 * - fullScreen / padrão: carregamento de página (timeout + "Tentar novamente").
 * - compact: indicador discreto para cargas locais.
 */
export default function BrandLoadingScreen({
  fullScreen = false,
  compact = false,
  className = "",
  timeoutMs = TIMEOUT_MS,
  onRetry,
}) {
  const [timedOut, setTimedOut] = useState(false);

  useEffect(() => {
    if (compact || !timeoutMs) return undefined;
    const id = window.setTimeout(() => setTimedOut(true), timeoutMs);
    return () => window.clearTimeout(id);
  }, [compact, timeoutMs]);

  if (compact) {
    return (
      <div role="status" aria-label="Carregando" className={cn("flex w-full items-center justify-center py-8", className)}>
        <span className="nacif-loader-dot h-2 w-2 rounded-full bg-[#00D98A]" />
      </div>
    );
  }

  const containerClass = fullScreen
    ? "fixed inset-0 z-50 flex items-center justify-center bg-[#F6F9FC]"
    : "flex min-h-[60vh] w-full items-center justify-center bg-[#F6F9FC]";

  return (
    <div role="status" aria-live="polite" aria-label={timedOut ? "Falha ao carregar" : "Carregando"} className={cn(containerClass, className)}>
      {timedOut ? (
        <div className="flex max-w-xs flex-col items-center gap-4 px-6 text-center">
          <img src={brandLogo} alt="Nacif Energy" className="h-8 w-auto select-none" draggable="false" />
          <p className="text-sm text-[#031923]">Não foi possível carregar. Verifique a conexão.</p>
          <button
            type="button"
            onClick={() => (onRetry ? onRetry() : window.location.reload())}
            className="h-10 rounded-lg bg-[#031923] px-4 text-sm font-medium text-white hover:bg-[#0b2a38] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00D98A] focus-visible:ring-offset-2"
          >
            Tentar novamente
          </button>
        </div>
      ) : (
        <img
          src={brandLogo}
          alt=""
          draggable="false"
          className="nacif-loader-logo h-9 w-auto select-none pointer-events-none"
        />
      )}
    </div>
  );
}
