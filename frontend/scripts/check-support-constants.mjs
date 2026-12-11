// Звіряє пошту підтримки й строк перевірки організації фронтенду з бекендом.
//
// Бекенд пише їх у сповіщеннях (app/notifications.py), а кабінет і форма організації — у
// плашках (frontend/src/features/organizations/utils.ts). Якщо змінити значення лише з
// одного боку, сповіщення й кабінет казатимуть різне, тож розбіжність валить CI.
//
// Запуск: npm run check:support-constants (потрібна вся тека репозиторію, не лише frontend).
import { readFileSync } from 'node:fs'

const repo = new URL('../../', import.meta.url)
const read = (path) => readFileSync(new URL(path, repo), 'utf8')

const backendFile = 'backend/app/notifications.py'
const frontendFile = 'frontend/src/features/organizations/utils.ts'
const NAMES = ['SUPPORT_EMAIL', 'REVIEW_TERM']

const backend = read(backendFile)
const frontend = read(frontendFile)
let failed = false
// Рядок у будь-яких лапках, з анотацією типу чи без («NAME: Final = "…"»). Значення іншого
// виду (вираз, кілька рядків) не знайдеться, і перевірка впаде, а не пройде мовчки
const STRING = `(?:"([^"\\\\\n]*)"|'([^'\\\\\n]*)')`
for (const name of NAMES) {
  const backendMatch = backend.match(
    new RegExp(
      `^${name}(?:\\s*:[^=\\n]*)?\\s*=\\s*${STRING}\\s*(?:#.*)?$`,
      'm',
    ),
  )
  const frontendMatch = frontend.match(
    new RegExp(
      `^export const ${name}(?:\\s*:[^=\\n]*)?\\s*=\\s*${STRING}`,
      'm',
    ),
  )
  const backendValue = backendMatch && (backendMatch[1] ?? backendMatch[2])
  const frontendValue = frontendMatch && (frontendMatch[1] ?? frontendMatch[2])
  if (backendValue === null || frontendValue === null) {
    console.error(
      `Не вдалося знайти ${name} у ${backendFile} чи ${frontendFile}`,
    )
    failed = true
  } else if (backendValue !== frontendValue) {
    console.error(
      `${name} різняться: «${backendValue}» у ${backendFile} і «${frontendValue}» у ${frontendFile}`,
    )
    failed = true
  }
}
if (failed) process.exit(1)
console.log(`Константи підтримки збігаються (${NAMES.length})`)
