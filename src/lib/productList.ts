/** E105: الأصناف اللي تظهر في فواتير جديدة — الموقوف (active === false) مايظهرش */
export default function activeProducts<T extends { active?: boolean }>(products: T[] | undefined): T[] {
  return (products || []).filter(p => p.active !== false);
}
