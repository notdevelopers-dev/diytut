import type { AccordionItem } from '@/components/ui/Accordion'
import { getStaticPage } from '@/content/staticPages'

/**
 * Часті запитання на головній (SCRUM-134): кілька питань зі сторінки «Часті запитання»
 * (/faq, src/content/staticPages.ts), щоб текст відповіді жив в одному місці.
 */
const HOME_QUESTION_IDS = ['what', 'start', 'free', 'trust', 'hours']

const questions =
  getStaticPage('/faq')?.sections.flatMap(
    (section) => section.questions ?? [],
  ) ?? []

export const FAQ_ITEMS: AccordionItem[] = HOME_QUESTION_IDS.flatMap((id) => {
  const item = questions.find((question) => question.id === id)
  return item ? [{ id, title: item.question, content: item.answer }] : []
})
