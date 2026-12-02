import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Lightbulb, Plus, Trash2, Zap, Info, Plug } from "lucide-react";
import PageHeader from "@/components/PageHeader";
import { LED_TYPES, ASSUMPTIONS, calculateLetreiro } from "@/lib/letreiroCalc";

const fmt = (v, d = 2) => Number(v || 0).toLocaleString("pt-BR", { minimumFractionDigits: d, maximumFractionDigits: d });

let nextId = 1;
const newLine = (n) => ({ id: nextId++, name: `Segmento ${n}`, type: "fita12", unitPower: LED_TYPES.fita12.defaultPower, quantity: 1 });

const cardCls = "p-4 sm:p-6 rounded-2xl bg-white border border-[#E5EBF1] space-y-4";

function Result({ label, value, hint }) {
  return (
    <div className="rounded-xl border border-[#E5EBF1] bg-[#F6F9FC] p-3">
      <p className="text-xs font-semibold text-[#64748B]">{label}</p>
      <p className="mt-1 text-lg font-extrabold text-[#101828] break-words">{value}</p>
      {hint && <p className="mt-0.5 text-xs text-[#64748B]">{hint}</p>}
    </div>
  );
}

export default function LetreirosPage() {
  const [lines, setLines] = useState(() => [newLine(1)]);
  const [gridVoltage, setGridVoltage] = useState("220");
  const [hoursPerDay, setHoursPerDay] = useState(12);
  const [tariff, setTariff] = useState("");

  const result = useMemo(
    () => calculateLetreiro({ lines, gridVoltage: Number(gridVoltage), hoursPerDay, tariff }),
    [lines, gridVoltage, hoursPerDay, tariff],
  );

  const update = (id, patch) => setLines((prev) => prev.map((l) => (l.id === id ? { ...l, ...patch } : l)));
  const changeType = (id, type) => update(id, { type, unitPower: LED_TYPES[type].defaultPower });

  return (
    <div className="w-full max-w-7xl mx-auto space-y-6 pb-24 px-4 sm:px-6">
      <PageHeader
        icon={Lightbulb}
        title="Letreiros LED"
        subtitle="Dimensionamento elétrico de letreiros e fachadas luminosas: fontes, correntes, proteção, condutor e consumo."
      />

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className={`lg:col-span-7 ${cardCls}`}>
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E5EBF1] pb-3">
            <div className="flex items-center gap-2">
              <Zap className="w-5 h-5 text-[#006F51]" />
              <h3 className="font-semibold text-base">Letras e segmentos</h3>
            </div>
            <Button size="sm" onClick={() => setLines((p) => [...p, newLine(p.length + 1)])}>
              <Plus className="w-4 h-4 mr-1" /> Adicionar
            </Button>
          </div>

          {lines.map((l, i) => {
            const t = LED_TYPES[l.type];
            const r = result.lines[i];
            return (
              <div key={l.id} className="rounded-xl border border-[#E5EBF1] bg-[#F6F9FC] p-3 space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <Label htmlFor={`lt-${l.id}-name`} className="text-xs">Identificação</Label>
                    <Input id={`lt-${l.id}-name`} className="h-9 mt-1 bg-white" value={l.name} onChange={(e) => update(l.id, { name: e.target.value })} />
                  </div>
                  <div>
                    <Label className="text-xs">Tipo de LED</Label>
                    <Select value={l.type} onValueChange={(v) => changeType(l.id, v)}>
                      <SelectTrigger className="h-9 mt-1 bg-white"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {Object.entries(LED_TYPES).map(([k, v]) => (
                          <SelectItem key={k} value={k}>{v.label}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div>
                    <Label htmlFor={`lt-${l.id}-power`} className="text-xs">{t.unit === "m" ? "Potência por metro (W/m)" : "Potência por módulo (W)"}</Label>
                    <Input id={`lt-${l.id}-power`} type="number" min="0" step="0.01" className="h-9 mt-1 bg-white" value={l.unitPower} onChange={(e) => update(l.id, { unitPower: e.target.value })} />
                  </div>
                  <div>
                    <Label htmlFor={`lt-${l.id}-qty`} className="text-xs">{t.unit === "m" ? "Comprimento (m)" : "Quantidade de módulos"}</Label>
                    <Input id={`lt-${l.id}-qty`} type="number" min="0" step={t.unit === "m" ? "0.1" : "1"} className="h-9 mt-1 bg-white" value={l.quantity} onChange={(e) => update(l.id, { quantity: e.target.value })} />
                  </div>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#64748B]">
                  <span>{fmt(r.power, 1)} W · {fmt(r.dcCurrent)} A em {t.voltage} V DC</span>
                  <Button variant="outline" size="sm" disabled={lines.length === 1} onClick={() => setLines((p) => p.filter((x) => x.id !== l.id))}>
                    <Trash2 className="w-4 h-4 mr-1" /> Remover
                  </Button>
                </div>
              </div>
            );
          })}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 border-t border-[#E5EBF1] pt-4">
            <div>
              <Label className="text-xs">Tensão da rede</Label>
              <Select value={gridVoltage} onValueChange={setGridVoltage}>
                <SelectTrigger className="h-9 mt-1"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="127">127 V</SelectItem>
                  <SelectItem value="220">220 V</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label htmlFor="lt-hours" className="text-xs">Horas de uso por dia</Label>
              <Input id="lt-hours" type="number" min="0" max="24" className="h-9 mt-1" value={hoursPerDay} onChange={(e) => setHoursPerDay(e.target.value)} />
            </div>
            <div>
              <Label htmlFor="lt-tariff" className="text-xs">Tarifa (R$/kWh)</Label>
              <Input id="lt-tariff" type="number" min="0" step="0.01" placeholder="Informe a tarifa" className="h-9 mt-1" value={tariff} onChange={(e) => setTariff(e.target.value)} />
            </div>
          </div>
        </div>

        <div className="lg:col-span-5 space-y-6">
          <div className={cardCls}>
            <div className="flex items-center justify-between border-b border-[#E5EBF1] pb-3">
              <div className="flex items-center gap-2">
                <Plug className="w-5 h-5 text-[#006F51]" />
                <h3 className="font-semibold text-base">Resultado</h3>
              </div>
              <Badge variant="outline" className="text-xs">NBR 5410</Badge>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Result label="Potência total" value={`${fmt(result.totalW, 1)} W`} />
              <Result
                label="Fonte recomendada"
                value={result.psu.count ? `${result.psu.count} x ${result.psu.size} W` : "-"}
                hint={`Necessário ${fmt(result.psu.required, 1)} W (margem 20%)`}
              />
              <Result label="Corrente DC (LEDs)" value={`${fmt(result.dcCurrent)} A`} hint="Soma de P/V por segmento" />
              <Result label="Corrente AC na rede" value={`${fmt(result.acCurrent)} A`} hint={`Em ${gridVoltage} V`} />
              <Result
                label="Disjuntor sugerido"
                value={result.breaker ? `${result.breaker} A` : result.overLimit ? "Acima de 25 A" : "-"}
                hint={result.overLimit ? "Dividir em mais circuitos" : "Curva B/C, In >= corrente AC"}
              />
              <Result label="Condutor mínimo" value={result.conductor ? `${fmt(result.conductor, 1)} mm²` : "-"} hint="Cobre, isolação PVC" />
              <Result label="Consumo mensal" value={`${fmt(result.kwhMonth)} kWh`} hint="30 dias" />
              <Result label="Custo mensal" value={result.costMonth == null ? "Informe a tarifa" : `R$ ${fmt(result.costMonth)}`} />
            </div>
          </div>

          <div className={cardCls}>
            <div className="flex items-center gap-2 border-b border-[#E5EBF1] pb-3">
              <Info className="w-5 h-5 text-[#006F51]" />
              <h3 className="font-semibold text-base">Premissas</h3>
            </div>
            <ul className="list-disc pl-5 space-y-1 text-sm text-[#475467]">
              <li>Fonte com margem de {ASSUMPTIONS.margin * 100}% sobre a potência total; tamanhos comerciais de 60 a 500 W. Acima disso, divide em várias fontes iguais.</li>
              <li>Corrente AC = P / (V x FP x η), com FP = {ASSUMPTIONS.powerFactor} e η = {ASSUMPTIONS.efficiency} da fonte.</li>
              <li>Disjuntores padrão 6, 10, 16, 20 e 25 A.</li>
              <li>Condutor: mínimo 1,5 mm² para iluminação (NBR 5410); capacidade cobre/PVC, método B1, 2 condutores carregados, 30 °C (1,5: 17,5 A; 2,5: 24 A; 4: 32 A). Não considera queda de tensão nem agrupamento.</li>
              <li>Consumo = P / η x horas/dia x {ASSUMPTIONS.days} dias. Potências por metro/módulo são valores típicos editáveis: confira o datasheet.</li>
            </ul>
          </div>
        </div>
      </div>
    </div>
  );
}
