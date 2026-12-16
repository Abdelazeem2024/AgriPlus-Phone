/**
 * طبقة سياق المحادثة للمساعد — Agri Plus AI
 * ==========================================
 * محرك القواعد في `aiEngine.ts` بيجاوب سؤال واحد. الطبقة دي بتخلّيه يفتكر
 * آخر عميل/صنف اتحدد بوضوح، ونوع السؤال، والفترة — فمتابعة زي «وطب الشهر
 * اللي فات؟» تغيّر الفترة بس، من غير ما المستخدم يكرر الاسم.
 *
 * قواعد ثابتة (مش قابلة للتفاوض):
 * ١. السياق بيتحفظ **بس** لما الرد يكون مفهوم وواحد بالظبط. اللبس بيتحوّل
 *    لسؤال توضيح واحد، ومفيش تخمين بيتخزن.
 * ٢. أي رقم بيتحسب في `understandAndExecute` — نفس دوال شاشات البرنامج —
 *    مش هنا. الطبقة دي بتعيد صياغة السؤال بس، مش بتحسب أرقام.
 * ٣. اللي مش موجود في البيانات بيقول «مش متاح» — مايتحوّلش لصفر.
 * ٤. مفيش موديل ذكاء اصطناعي: قواعد + سياق، وكل حاجة محلية.
 */
import type { AppData } from '../db/storage';
import { understandAndExecute, matchIntent, findMatches, normalizeArabic } from './aiEngine';
import type { AIResult, IntentType } from './aiEngine';

/** أقصى عدد رسائل محفوظة في الذاكرة (سؤال + رد) — ٣٠ رسالة زي ما المالك طلب */
export const MAX_HISTORY = 30;

export interface AssistantMessage {
  role: 'user' | 'assistant';
  text: string;
}

export interface AssistantContext {
  /** آخر ٣٠ رسالة في الشات — في الذاكرة بس، مفيش ملف ولا قاعدة بيانات */
  history?: AssistantMessage[];
  /** آخر سؤال مفهوم — بيتعاد استخدامه لما المستخدم يغيّر الفترة بس */
  intent?: IntentType;
  /** آخر عميل اتحدد بوضوح (اسم + معرّف) */
  customerId?: string;
  customerName?: string;
  /** آخر صنف اتحدد بوضوح */
  productId?: string;
  productName?: string;
  /** آخر سؤال استنى توضيح — الخيارات اللي اتعرضت على المستخدم */
  pending?: {
    kind: 'customer' | 'product' | 'rep';
    intent: IntentType;
    options: { id: string; name: string }[];
  };
}

export const emptyAssistantContext = (): AssistantContext => ({ history: [] });

/** بيضيف رسالة للنافذة وبيقصرها على آخر MAX_HISTORY */
function pushHistory(history: AssistantMessage[] | undefined, ...msgs: AssistantMessage[]): AssistantMessage[] {
  const all = [...(history || []), ...msgs];
  return all.length > MAX_HISTORY ? all.slice(all.length - MAX_HISTORY) : all;
}

export interface AssistantTurn {
  reply: AIResult;
  context: AssistantContext;
}

/** الكلمة اللي بتعيد بناء السؤال المفهوم لما المستخدم يغيّر الفترة بس */
const INTENT_PHRASE: Partial<Record<IntentType, string>> = {
  profit_summary: 'ربح',
  sales_summary: 'مبيعات',
  collections_summary: 'تحصيلات',
};

/** كلمات الفترة — وجودها معناه إن السؤال بيتكلم عن فترة */
const PERIOD_RE = /(اليوم|امس|أمس|اسبوع|أسبوع|الشهر|شهر|السنه|السنة|سنه|سنة|الفترات|من\s|الي\s|إلى\s|دلوقتي)/;

/** سؤال عن كيان معيّن من غير ما يذكر اسمه — بيتكمّل من السياق */
const PRONOUN_ONLY_RE = /^(و|وكمان|وكل|طب|طيب|كمان)?\s*(هو|هي|ده|دي|نفسه|نفسها|بتاعه|بتاعها|الرصيد|رصيده|رصيدها|حسابه|حسابها|كام|وبعدين)?\s*(كام|بقى|تاني)?[\s؟?!.]*$/;

/** «نفس الصنف» / «نفس العميل» — إشارة لكيان السياق نفسه */
const SAME_ENTITY_RE = /نفس\s*(الصنف|المنتج|العميل|العميله)/;

function words(text: string): string {
  return normalizeArabic(text).replace(/[؟?!.,،]/g, ' ').replace(/\s+/g, ' ').trim();
}

/** اختيار واحد بالظبط من خيارات التوضيح المعروضة (مش تخمين: لازم يطابق خيار معروض) */
function pickOption(text: string, options: { id: string; name: string }[]): { id: string; name: string } | null {
  const t = words(text);
  if (!t) return null;
  const hits = options.filter(o => {
    const n = words(o.name);
    return n === t || n.includes(t) || t.includes(n);
  });
  if (hits.length === 1) return hits[0];
  // مطابقة كل كلمات الاسم (مثال: «أحمد محمد» من قايمة فيها «أحمد علي» و«أحمد محمد»)
  const all = options.filter(o => words(o.name).split(' ').every(w => t.split(' ').includes(w)));
  return all.length === 1 ? all[0] : null;
}

function customerByName(text: string, data: AppData): { id: string; name: string } | null {
  const m = findMatches(text, data.customers || []);
  const list = m.exact.length ? m.exact : m.partial;
  return list.length === 1 ? { id: (list[0] as any).id, name: list[0].name } : null;
}

function productByName(text: string, data: AppData): { id: string; name: string } | null {
  const m = findMatches(text, data.products || []);
  const list = m.exact.length ? m.exact : m.partial;
  return list.length === 1 ? { id: (list[0] as any).id, name: list[0].name } : null;
}

/**
 * آخر اسم عميل/صنف اتذكر في المحادثة — بندور من الأحدث للأقدم، فالإشارة
 * الضميرية بتاخد آخر كلام المستخدم مش أوله (سياق ٣٠ رسالة).
 */
function lastMentionedName(history: AssistantMessage[] | undefined, data: AppData, kind: 'customer' | 'product'): string | null {
  if (!history || !history.length) return null;
  const pool = (kind === 'customer' ? (data.customers || []) : (data.products || [])) as { name: string }[];
  for (let i = history.length - 1; i >= 0; i--) {
    if (history[i].role !== 'user') continue;
    const m = findMatches(history[i].text, pool);
    const list = (m.exact.length ? m.exact : m.partial) as any[];
    if (list.length === 1) return list[0].name;
  }
  return null;
}

/** الرد اللي بيتقال لما الكيان مش موجود: «مش متاح» — مش صفر */
function unavailable(kind: 'عميل' | 'صنف' | 'مندوب', intent: IntentType): AIResult {
  return {
    understood: false,
    intent,
    title: 'مش متاح',
    needsClarification: `مفيش ${kind} بالاسم ده في البيانات، فالرقم ده **مش متاح** — ومش صفر. اكتب الاسم زي ما هو مسجَّل.`,
  };
}

/**
 * دور واحد في المحادثة: بياخد نص المستخدم + السياق اللي قبله، وبيرجّع الرد
 * والسياق الجديد.
 */
export function assistantTurn(rawText: string, ctx: AssistantContext, data: AppData): AssistantTurn {
  const { reply, context } = turnCore(rawText, ctx, data);
  // النافذة بتتحدّث في كل الحالات — حتى سؤال التوضيح: السؤال اللي اتسأل جزء من السياق
  const said = reply.understood
    ? (reply.summary || reply.title)
    : (reply.needsClarification || reply.title);
  const history = pushHistory(context.history ?? ctx.history,
    { role: 'user', text: (rawText || '').trim() },
    { role: 'assistant', text: said });
  return { reply, context: { ...context, history } };
}

/** الدور نفسه — من غير إدارة النافذة (اللي بتتعمل في assistantTurn) */
function turnCore(rawText: string, ctx: AssistantContext, data: AppData): AssistantTurn {
  const text = (rawText || '').trim();
  if (!text) return { reply: understandAndExecute('', data), context: ctx };

  // ── ١) في سؤال مستني توضيح؟ لو المستخدم اختار خيار معروض، نكمّل بيه ──
  if (ctx.pending) {
    const chosen = pickOption(text, ctx.pending.options);
    if (chosen) {
      const composed = ctx.pending.kind === 'product'
        ? `كام رصيد صنف ${chosen.name}`
        : `${chosen.name} عليه كام`;
      const reply = understandAndExecute(composed, data);
      const next: AssistantContext = { ...ctx, pending: undefined, intent: reply.intent };
      if (reply.understood) {
        if (ctx.pending.kind === 'product') { next.productId = chosen.id; next.productName = chosen.name; }
        else { next.customerId = chosen.id; next.customerName = chosen.name; }
      }
      return { reply, context: next };
    }
    // مش اختيار من المعروض: بنسيبه سؤال جديد، والتوضيح القديم بيتشال
  }

  const t = words(text);
  const { intent, personQuery } = matchIntent(text);
  const mentionsPeriod = PERIOD_RE.test(t);
  let composed: string | null = null;

  // ── ٢) متابعة بتغيّر الفترة بس: نفس السؤال المفهوم + كلمات الفترة الجديدة ──
  if (intent === 'unknown' && mentionsPeriod && ctx.intent && INTENT_PHRASE[ctx.intent]) {
    composed = `${INTENT_PHRASE[ctx.intent]} ${text}`;
  }

  // ── ٣) سؤال عن عميل/صنف من غير اسم، والاسم متذكر ──
  if (!composed && intent === 'customer_debt' && !personQuery && ctx.customerName) {
    composed = `${ctx.customerName} عليه كام`;
  }
  if (!composed && intent === 'product_stock' && !personQuery && !findMatches(text, data.products || []).partial.length && ctx.productName) {
    composed = `كام رصيد صنف ${ctx.productName}`;
  }
  // ── ٣ب) «نفس الصنف» / «نفس العميل» — بيرجع لنفس الكيان اللي في السياق ──
  if (!composed && SAME_ENTITY_RE.test(t)) {
    const same = SAME_ENTITY_RE.exec(t)![1];
    if (/الصنف|المنتج/.test(same)) {
      const name = ctx.productName || lastMentionedName(ctx.history, data, 'product');
      if (name) composed = `كام رصيد صنف ${name}`;
    } else {
      const name = ctx.customerName || lastMentionedName(ctx.history, data, 'customer');
      if (name) composed = `${name} عليه كام`;
    }
  }

  // ── ٤) متابعة ضميرية («وكمان؟»، «وطب؟»، «هو»، «ده»، «نفسه») على نفس السؤال ──
  if (!composed && ctx.intent && PRONOUN_ONLY_RE.test(t)) {
    if (ctx.intent === 'customer_debt') {
      const name = ctx.customerName || lastMentionedName(ctx.history, data, 'customer');
      if (name) composed = `${name} عليه كام`;
    } else if (ctx.intent === 'product_stock') {
      const name = ctx.productName || lastMentionedName(ctx.history, data, 'product');
      if (name) composed = `كام رصيد صنف ${name}`;
    }
  }

  const asked = composed ?? text;
  const reply = understandAndExecute(asked, data);

  // ── ٥) مش موجود في البيانات ⇒ «مش متاح» صريح، مش صفر ومش تخمين ──
  if (!reply.understood && /لم أتعرّف على/.test(reply.title + ' ' + (reply.needsClarification || ''))) {
    return {
      reply: unavailable(intent === 'product_stock' ? 'صنف' : 'عميل', reply.intent),
      context: { ...ctx, pending: undefined },
    };
  }

  // ── ٦) لبس: بنسجّل الخيارات ونرجّع سؤال توضيح واحد، ومن غير ما نخزّن تخمين ──
  if (!reply.understood) {
    const q = personQuery || text;
    if (/^أي عميل؟/.test(reply.title)) {
      const m = findMatches(q, data.customers || []);
      const list = (m.exact.length ? m.exact : m.partial) as any[];
      return { reply, context: { ...ctx, pending: { kind: 'customer', intent: reply.intent, options: list.map(x => ({ id: x.id, name: x.name })) } } };
    }
    if (/^أي صنف؟/.test(reply.title)) {
      const m = findMatches(q, data.products || []);
      const list = (m.exact.length ? m.exact : m.partial) as any[];
      return { reply, context: { ...ctx, pending: { kind: 'product', intent: reply.intent, options: list.map(x => ({ id: x.id, name: x.name })) } } };
    }
    if (/^أي مندوب؟/.test(reply.title) || /^مين تقصد؟/.test(reply.title)) {
      const m = findMatches(q, data.representatives || []);
      const list = (m.exact.length ? m.exact : m.partial) as any[];
      return { reply, context: { ...ctx, pending: { kind: 'rep', intent: reply.intent, options: list.map(x => ({ id: x.id, name: x.name })) } } };
    }
    // توضيح تاني (فترة ناقصة، صياغة غير مفهومة): السياق المفهوم القديم بيفضل زي ما هو
    return { reply, context: ctx };
  }

  // ── ٧) رد مفهوم: بنحدّث السياق بالكيان اللي اتحدد بوضوح بس ──
  const next: AssistantContext = { ...ctx, pending: undefined, intent: reply.intent };
  if (reply.intent === 'customer_debt') {
    const c = customerByName(asked, data);
    if (c) { next.customerId = c.id; next.customerName = c.name; }
  }
  if (reply.intent === 'product_stock') {
    const p = productByName(asked, data);
    if (p) { next.productId = p.id; next.productName = p.name; }
  }
  return { reply, context: next };
}
