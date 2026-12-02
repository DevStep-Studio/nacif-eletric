// Cálculos elétricos para letreiros/fachadas luminosas em LED (funções puras).

export const LED_TYPES = {
  fita12: { label: "Fita LED 12V", voltage: 12, unit: "m", defaultPower: 14.4 },
  fita24: { label: "Fita LED 24V", voltage: 24, unit: "m", defaultPower: 14.4 },
  modulo12: { label: "Módulo LED 12V", voltage: 12, unit: "mod", defaultPower: 0.72 },
  neon12: { label: "Neon flex 12V", voltage: 12, unit: "m", defaultPower: 9.6 },
  neon24: { label: "Neon flex 24V", voltage: 24, unit: "m", defaultPower: 9.6 },
};

export const ASSUMPTIONS = {
  margin: 0.2,
  powerFactor: 0.95,
  efficiency: 0.88,
  days: 30,
};

export const PSU_SIZES = [60, 100, 150, 200, 250, 350, 400, 500];
export const BREAKER_SIZES = [6, 10, 16, 20, 25];
// Capacidade de condução (A), cobre/PVC 70 °C, método B1, 2 condutores carregados, 30 °C (NBR 5410, tab. 36).
export const CONDUCTORS = [
  { section: 1.5, iz: 17.5 },
  { section: 2.5, iz: 24 },
  { section: 4, iz: 32 },
  { section: 6, iz: 41 },
];

const num = (v) => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : 0;
};

export function linePower(line) {
  return num(line.unitPower) * num(line.quantity);
}

export function lineDcCurrent(line) {
  const type = LED_TYPES[line.type];
  return type ? linePower(line) / type.voltage : 0;
}

export function selectPowerSupply(totalW, margin = ASSUMPTIONS.margin) {
  const required = totalW * (1 + margin);
  if (required <= 0) return { required: 0, size: 0, count: 0 };
  const max = PSU_SIZES[PSU_SIZES.length - 1];
  const count = Math.ceil(required / max);
  const perUnit = required / count;
  const size = PSU_SIZES.find((s) => s >= perUnit) || max;
  return { required, size, count };
}

export function acCurrent(totalW, gridV, pf = ASSUMPTIONS.powerFactor, eff = ASSUMPTIONS.efficiency) {
  const v = num(gridV);
  return v ? totalW / (v * pf * eff) : 0;
}

export function selectBreaker(currentA) {
  if (currentA <= 0) return null;
  return BREAKER_SIZES.find((b) => b >= currentA) || null;
}

export function selectConductor(breakerA) {
  if (!breakerA) return null;
  const c = CONDUCTORS.find((x) => x.iz >= breakerA);
  return c ? c.section : null;
}

export function monthlyEnergy(totalW, hoursPerDay, days = ASSUMPTIONS.days) {
  // Energia na rede: considera a eficiência da fonte.
  return (totalW / ASSUMPTIONS.efficiency) * num(hoursPerDay) * days / 1000;
}

export function calculateLetreiro({ lines = [], gridVoltage = 220, hoursPerDay = 0, tariff = "" }) {
  const detailed = lines.map((l) => ({ ...l, power: linePower(l), dcCurrent: lineDcCurrent(l) }));
  const totalW = detailed.reduce((s, l) => s + l.power, 0);
  const psu = selectPowerSupply(totalW);
  const ac = acCurrent(totalW, gridVoltage);
  const breaker = selectBreaker(ac);
  const conductor = selectConductor(breaker);
  const kwh = monthlyEnergy(totalW, hoursPerDay);
  const t = num(tariff);
  return {
    lines: detailed,
    totalW,
    psu,
    dcCurrent: detailed.reduce((s, l) => s + l.dcCurrent, 0),
    acCurrent: ac,
    breaker,
    conductor,
    overLimit: ac > 0 && !breaker,
    kwhMonth: kwh,
    costMonth: t ? kwh * t : null,
  };
}
