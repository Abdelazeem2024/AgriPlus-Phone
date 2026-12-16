/** E106: العملاء اللي يظهروا في فواتير جديدة — الموقوف (active === false) مايظهرش */
export default function activeCustomers<T extends { active?: boolean; status?: string }>(customers: T[] | undefined): T[] {
  // A-18 (المراجع): حقلين (status وactive) كانوا بيتناقضوا: الشاشة بتعرض status
  // والقوايم كانت بتفلتر بالاتنين ⇒ عميل status='active' وactive=false يبان
  // «نشط» ومخفي من الفواتير. status هو المرجع، وactive بيتملى منه وقت الحفظ؛
  // ولو status مش موجود (بيانات قديمة) بنرجع لـactive.
  return (customers || []).filter(c => (c.status ? c.status !== 'inactive' : c.active !== false));
}
