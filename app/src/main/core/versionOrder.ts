// The order of Focus's versions: 0.1.92 < 0.1.93-dev.1 < 0.1.93-dev.2 < 0.1.93 < 0.1.94-dev.1.

/** "0.1.93-dev.2" -> [0, 1, 93, 2]; a usual release stands after every trial build of its number. */
function rank(v: string): number[] {
  const [main, trial] = v.split("-"), n = main.split(".").map(Number);
  return [n[0] || 0, n[1] || 0, n[2] || 0, trial === undefined ? Infinity : Number(trial.split(".")[1]) || 0];
}

/** Version a comes after version b. */
export function newer(a: string, b: string): boolean {
  const x = rank(a), y = rank(b), i = x.findIndex((n, k) => n !== y[k]);
  return i >= 0 && x[i] > y[i];
}

export const isTrial = (v: string) => v.includes("-");
