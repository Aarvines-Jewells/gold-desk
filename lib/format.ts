export const inr = (n: number) => "Rs " + Math.round(n).toLocaleString("en-IN");
export const inr2 = (n: number) =>
  "Rs " + n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const when = (d: Date | string) =>
  new Date(d).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" });
